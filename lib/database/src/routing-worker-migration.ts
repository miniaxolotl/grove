import type { Knex } from "knex";

export const routingWorker = {
  name: "20261130_057_routing_worker_bounds",
  async up(db: Knex) {
    await db.raw(`
      ALTER TABLE notebook_summary_work ADD COLUMN routing_identity text
        CHECK(routing_identity IS NULL OR length(routing_identity) BETWEEN 1 AND 128);
      ALTER TABLE notebook_summary_nodes ADD COLUMN routing_identity text
        CHECK(routing_identity IS NULL OR length(routing_identity) BETWEEN 1 AND 128);
      ALTER TABLE routing_operations ADD COLUMN operation_kind text NOT NULL DEFAULT 'interactive'
        CHECK(operation_kind IN ('interactive','notebook_summary','assistance'));
      ALTER TABLE routing_operations DROP CONSTRAINT routing_operations_max_attempts_check,
        DROP CONSTRAINT routing_operations_check,
        ADD CHECK(max_attempts BETWEEN 1 AND CASE WHEN operation_kind='interactive' THEN 4 ELSE 4096 END),
        ADD CHECK(deadline>created_at AND deadline<=created_at +
          CASE WHEN operation_kind='interactive' THEN interval '180 seconds' ELSE interval '24 hours' END);
      DROP POLICY tenant ON routing_operations;
      CREATE POLICY tenant ON routing_operations
        USING(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid)
        WITH CHECK(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid AND
          (operation_kind='interactive' OR pg_has_role(current_user,'grove_worker','MEMBER')));
      ALTER TABLE routing_attempts DROP CONSTRAINT routing_attempts_stage_check,
        ADD CHECK(stage IN ('title_tags','summary','ask_planner','ask_answer','document_organization','write_preview',
          'relationship_judgment','assistance_actions','assistance_filing','assistance_cleanup','assistance_digest'));
    `);
    const result = await db.raw(
      "SELECT pg_get_functiondef('grove_routing_reserve(text,jsonb)'::regprocedure) AS definition",
    );
    let definition = result.rows[0].definition as string;
    const edits = [
      [
        "IF op.state<>'open' THEN",
        `IF (op.operation_kind='notebook_summary' AND spec->>'stage'<>'summary') OR
          (op.operation_kind='assistance' AND spec->>'stage' NOT IN ('assistance_actions','assistance_filing','assistance_cleanup','assistance_digest'))
          THEN RETURN jsonb_build_object('error','routing_task_mismatch'); END IF;
        IF op.state<>'open' THEN`,
      ],
      [
        "charge,op.deadline)",
        "charge,least(op.deadline,statement_timestamp()+interval '180 seconds'))",
      ],
    ];
    for (const [from, to] of edits) {
      if (!definition.includes(from))
        throw new Error("routing_worker_upgrade_mismatch");
      definition = definition.replaceAll(from, to);
    }
    await db.raw(definition);
  },
  async down() {
    throw new Error("Use a forward migration");
  },
};
