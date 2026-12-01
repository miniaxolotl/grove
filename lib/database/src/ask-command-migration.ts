import type { Knex } from "knex";

export const askCommands = {
  name: "20261201_060_ask_commands",
  async up(db: Knex) {
    await db.raw(`
      DO $$ DECLARE admitted text; BEGIN
        SELECT pg_get_expr(conbin,conrelid) INTO STRICT admitted FROM pg_constraint
          WHERE conrelid='background_tasks'::regclass AND conname='background_tasks_kind_check' AND contype='c';
        ALTER TABLE background_tasks DROP CONSTRAINT background_tasks_kind_check;
        EXECUTE format('ALTER TABLE background_tasks ADD CONSTRAINT background_tasks_kind_check CHECK ((%s) OR kind=%L)',admitted,'ask_answer');
      END $$;
      ALTER TABLE background_tasks ALTER COLUMN lane SET EXPRESSION AS
        (CASE WHEN kind IN ('sentence_rewrite','import_suggestion','conversation_turn','ask_answer') THEN 'enrichment'
         WHEN kind IN ('account_cleanup','retention_cleanup','artifact_cleanup') THEN 'maintenance' ELSE 'bulk' END);
      CREATE TABLE ask_commands (
        account_id uuid NOT NULL REFERENCES accounts(id), id uuid NOT NULL,
        actor text NOT NULL CHECK(actor ~ '^[a-f0-9]{64}$'),
        principal_identity jsonb NOT NULL CHECK(jsonb_typeof(principal_identity)='object' AND octet_length(principal_identity::text)<=2048),
        grant_hash text NOT NULL CHECK(grant_hash ~ '^[a-f0-9]{64}$'),
        fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
        session_id text CHECK(length(session_id) BETWEEN 1 AND 256),
        connection_id uuid, profile text NOT NULL CHECK(length(profile) BETWEEN 1 AND 256),
        epoch bigint NOT NULL, content_version integer NOT NULL, ask_version integer NOT NULL,
        status text NOT NULL DEFAULT 'queued' CHECK(status IN
          ('queued','processing','backoff','uncertain','completed','failed','cancelled','expired')),
        provider_started_at timestamptz, created_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL CHECK(expires_at>created_at AND expires_at<=created_at+interval '15 minutes'),
        input_ciphertext bytea CHECK(octet_length(input_ciphertext)<=32768),
        result_ciphertext bytea CHECK(octet_length(result_ciphertext)<=262144),
        PRIMARY KEY(account_id,id)
      );
      CREATE INDEX ask_commands_expiry ON ask_commands(account_id,expires_at,id)
        WHERE input_ciphertext IS NOT NULL OR result_ciphertext IS NOT NULL OR session_id IS NOT NULL;
      CREATE INDEX ask_commands_connection ON ask_commands(account_id,connection_id,id)
        WHERE input_ciphertext IS NOT NULL OR result_ciphertext IS NOT NULL;
      CREATE TABLE ask_cancellations (
        account_id uuid NOT NULL REFERENCES accounts(id), id uuid NOT NULL,
        actor text NOT NULL CHECK(actor ~ '^[a-f0-9]{64}$'), created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(account_id,id)
      );
      ALTER TABLE ask_commands ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ask_commands FORCE ROW LEVEL SECURITY;
      ALTER TABLE ask_cancellations ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ask_cancellations FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant ON ask_commands
        USING(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid)
        WITH CHECK(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid);
      CREATE POLICY tenant ON ask_cancellations
        USING(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid)
        WITH CHECK(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid);
      GRANT SELECT,INSERT,UPDATE,DELETE ON ask_commands TO grove_runtime,grove_worker;
      GRANT SELECT,INSERT,DELETE ON ask_cancellations TO grove_runtime,grove_worker;
      CREATE FUNCTION grove_fence_ask_commands() RETURNS trigger LANGUAGE plpgsql
        SET search_path=pg_catalog,public,pg_temp AS $$
      DECLARE aid uuid; cid uuid;
      BEGIN
        IF TG_TABLE_NAME='connections' THEN
          IF NEW.client_id IS NOT DISTINCT FROM OLD.client_id AND NEW.authorized_after IS NOT DISTINCT FROM OLD.authorized_after
            AND NEW.capabilities IS NOT DISTINCT FROM OLD.capabilities AND NEW.personal IS NOT DISTINCT FROM OLD.personal
            AND NEW.all_projects IS NOT DISTINCT FROM OLD.all_projects AND NEW.project_ids IS NOT DISTINCT FROM OLD.project_ids
            AND NEW.revoked_at IS NOT DISTINCT FROM OLD.revoked_at AND NEW.expires_at IS NOT DISTINCT FROM OLD.expires_at THEN RETURN NEW; END IF;
          aid:=NEW.account_id; cid:=NEW.id;
        ELSE
          IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.ask_version IS NOT DISTINCT FROM OLD.ask_version
            AND NEW.admin_suspended IS NOT DISTINCT FROM OLD.admin_suspended THEN RETURN NEW; END IF;
          aid:=NEW.id;
        END IF;
        UPDATE ask_commands SET status='cancelled',input_ciphertext=NULL,result_ciphertext=NULL,session_id=NULL,principal_identity='{}'
          WHERE account_id=aid AND (cid IS NULL OR connection_id=cid)
            AND (input_ciphertext IS NOT NULL OR result_ciphertext IS NOT NULL);
        UPDATE background_tasks SET status='cancelled',lease_id=NULL,lease_until=NULL,result=NULL,updated_at=now()
          WHERE account_id=aid AND kind='ask_answer' AND status IN ('pending','running')
            AND id IN (SELECT id FROM ask_commands WHERE account_id=aid AND (cid IS NULL OR connection_id=cid) AND status='cancelled');
        UPDATE action_usage SET status=CASE WHEN worked THEN 'completed' ELSE 'released' END,updated_at=now()
          WHERE account_id=aid AND metric='ask' AND status='reserved'
            AND operation IN (SELECT 'ask:'||id::text FROM ask_commands WHERE account_id=aid AND (cid IS NULL OR connection_id=cid) AND status='cancelled');
        RETURN NEW;
      END $$;
      REVOKE ALL ON FUNCTION grove_fence_ask_commands() FROM PUBLIC;
      CREATE TRIGGER ask_command_connection_changed AFTER UPDATE OF client_id,authorized_after,capabilities,personal,all_projects,project_ids,revoked_at,expires_at
        ON connections FOR EACH ROW EXECUTE FUNCTION grove_fence_ask_commands();
      CREATE TRIGGER ask_command_account_changed AFTER UPDATE OF status,ask_version,admin_suspended
        ON accounts FOR EACH ROW EXECUTE FUNCTION grove_fence_ask_commands();
    `);
    const { rows } = await db.raw(
      "SELECT pg_get_functiondef('grove_schedule_cleanup()'::regprocedure) AS definition",
    );
    const definition = rows[0].definition as string,
      marker = "OR EXISTS(SELECT 1 FROM writing_requests w";
    if (definition.split(marker).length !== 2)
      throw new Error("ask_cleanup_baseline");
    await db.raw(
      definition.replace(
        marker,
        "OR EXISTS(SELECT 1 FROM ask_commands q WHERE q.account_id=a.id AND q.expires_at<=now() AND (q.input_ciphertext IS NOT NULL OR q.result_ciphertext IS NOT NULL OR q.session_id IS NOT NULL)) " +
          marker,
      ),
    );
  },
  async down() {
    throw new Error("Use a forward migration");
  },
};
