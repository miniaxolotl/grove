import type { Knex } from "knex";

export const routingStages = {
  name: "20261130_056_routing_stages",
  async up(db: Knex) {
    await db.raw(`ALTER TABLE routing_attempts ADD COLUMN stage_key text NOT NULL DEFAULT 'default'
      CHECK(stage_key ~ '^[a-zA-Z0-9:_-]{1,128}$'),
      ADD COLUMN manifest_key text NOT NULL DEFAULT repeat('0',64) CHECK(manifest_key ~ '^[a-f0-9]{64}$');
      ALTER TABLE routing_control ADD COLUMN manifest_key text NOT NULL DEFAULT repeat('0',64) CHECK(manifest_key ~ '^[a-f0-9]{64}$'),
        ADD COLUMN revoked_policy_revisions jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(revoked_policy_revisions)='array' AND octet_length(revoked_policy_revisions::text)<=4096);`);
    // Preserve 055's admission, accounting and lease guards. Existing attempts are
    // the default checkpoint; only the stage-local replay/input guards change.
    const { rows } = await db.raw(
      "SELECT pg_get_functiondef('grove_routing_reserve(text,jsonb)'::regprocedure) AS definition",
    );
    const definition = rows[0].definition as string;
    const edits = [
      [
        "stage=spec->>'stage' AND",
        "stage=spec->>'stage' AND stage_key=coalesce(spec->>'stageKey','default') AND",
      ],
      [
        "operation_key,stage,complexity",
        "operation_key,manifest_key,stage,stage_key,complexity",
      ],
      [
        "operation,spec->>'stage',spec->>'complexity'",
        "operation,spec->>'manifestKey',spec->>'stage',coalesce(spec->>'stageKey','default'),spec->>'complexity'",
      ],
      [
        "IF NOT control.enabled THEN",
        "IF control.manifest_key IS DISTINCT FROM spec->>'manifestKey' THEN RETURN jsonb_build_object('error','routing_policy_revoked'); END IF; IF NOT control.enabled THEN",
      ],
      [
        "IF op.state<>'open' THEN",
        "IF control.revoked_policy_revisions @> jsonb_build_array((op.snapshot->'policy'->>'revision')::integer) THEN RETURN jsonb_build_object('error','routing_policy_revoked'); END IF; IF op.state<>'open' THEN",
      ],
    ];
    let updated = definition;
    for (const [from, to] of edits) {
      if (!updated.includes(from))
        throw new Error("routing_stage_upgrade_mismatch");
      updated = updated.replaceAll(from, to);
    }
    await db.raw(updated);
    const settled = (
      await db.raw(
        "SELECT pg_get_functiondef('grove_routing_settle(uuid,uuid,jsonb)'::regprocedure) AS definition",
      )
    ).rows[0].definition as string;
    const before = "publication_allowed:=control.enabled AND";
    if (!settled.includes(before))
      throw new Error("routing_manifest_upgrade_mismatch");
    await db.raw(
      settled.replace(
        before,
        `publication_allowed:=control.enabled AND control.manifest_key=a.manifest_key AND
      NOT EXISTS(SELECT 1 FROM routing_operations o WHERE o.account_id=a.account_id AND o.key=a.operation_key
        AND control.revoked_policy_revisions @> jsonb_build_array((o.snapshot->'policy'->>'revision')::integer)) AND`,
      ),
    );
    await db.raw(`
      CREATE FUNCTION grove_routing_cleanup(erasing boolean) RETURNS integer
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
      DECLARE owner_id uuid:=NULLIF(current_setting('grove.account_id',true),'')::uuid;
        operation routing_operations; cleared integer:=0;
      BEGIN
        PERFORM pg_advisory_xact_lock(68142055);
        IF erasing AND NOT EXISTS(SELECT 1 FROM accounts WHERE id=owner_id AND status IN ('deleting','deleted'))
          THEN RAISE EXCEPTION 'routing_account_not_erasing' USING ERRCODE='22023'; END IF;
        FOR operation IN SELECT * FROM routing_operations WHERE account_id=owner_id
          AND (erasing OR (deadline<now()-interval '30 days' AND snapshot<>'{}'::jsonb))
          ORDER BY created_at,key LIMIT 100 FOR UPDATE LOOP
          DELETE FROM routing_attempts WHERE account_id=owner_id AND operation_key=operation.key;
          IF erasing THEN
            DELETE FROM routing_operations WHERE account_id=owner_id AND key=operation.key;
          ELSE
            -- A tiny replay tombstone survives compaction. Removing an expired
            -- result must never turn lost publication into another paid request.
            UPDATE routing_operations SET state='stopped',snapshot='{}'::jsonb
              WHERE account_id=owner_id AND key=operation.key;
          END IF;
          cleared:=cleared+1;
        END LOOP;
        IF erasing THEN
          DELETE FROM routing_usage WHERE scope='account' AND key=owner_id::text;
        END IF;
        RETURN cleared;
      END $$;
      REVOKE ALL ON FUNCTION grove_routing_cleanup(boolean) FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION grove_routing_cleanup(boolean) TO grove_worker;
    `);
  },
  async down() {
    throw new Error("Use a forward migration");
  },
};
