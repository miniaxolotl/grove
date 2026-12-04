import type { Knex } from "knex";

export const importSuggestionCommands = {
  name: "20261201_058_import_suggestion_commands",
  async up(db: Knex) {
    await db.raw(`
      DO $$
      DECLARE admitted text;
      BEGIN
        SELECT pg_get_expr(conbin,conrelid) INTO STRICT admitted FROM pg_constraint
          WHERE conrelid='background_tasks'::regclass AND conname='background_tasks_kind_check' AND contype='c';
        ALTER TABLE background_tasks DROP CONSTRAINT background_tasks_kind_check;
        EXECUTE format('ALTER TABLE background_tasks ADD CONSTRAINT background_tasks_kind_check CHECK ((%s) OR kind=%L)',
          admitted,'import_suggestion');
      END $$;
      ALTER TABLE background_tasks ALTER COLUMN lane SET EXPRESSION AS
        (CASE WHEN kind IN ('sentence_rewrite','import_suggestion') THEN 'enrichment'
         WHEN kind IN ('account_cleanup','retention_cleanup','artifact_cleanup') THEN 'maintenance' ELSE 'bulk' END);
      CREATE TABLE import_suggestion_commands (
        account_id uuid NOT NULL REFERENCES accounts(id), id uuid NOT NULL,
        batch_id uuid NOT NULL, expected_version integer NOT NULL CHECK(expected_version>0),
        fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
        session_id text CHECK(length(session_id) BETWEEN 1 AND 256),
        profile text NOT NULL CHECK(length(profile) BETWEEN 1 AND 256),
        epoch bigint NOT NULL, content_version integer NOT NULL,
        status text NOT NULL DEFAULT 'queued' CHECK(status IN
          ('queued','processing','backoff','uncertain','completed','failed','cancelled','expired')),
        provider_started_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL CHECK(expires_at>created_at AND expires_at<=created_at+interval '15 minutes'),
        PRIMARY KEY(account_id,id), FOREIGN KEY(account_id,batch_id) REFERENCES document_import_batches(account_id,id)
      );
      CREATE UNIQUE INDEX import_suggestion_active ON import_suggestion_commands(account_id,batch_id)
        WHERE status IN ('queued','processing','backoff');
      CREATE INDEX import_suggestion_expiry ON import_suggestion_commands(account_id,expires_at,id) WHERE session_id IS NOT NULL OR status IN ('queued','processing','backoff');
      ALTER TABLE import_suggestion_commands ENABLE ROW LEVEL SECURITY;
      ALTER TABLE import_suggestion_commands FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant ON import_suggestion_commands
        USING(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid)
        WITH CHECK(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid);
      GRANT SELECT,INSERT,UPDATE,DELETE ON import_suggestion_commands TO grove_runtime,grove_worker;
      CREATE FUNCTION grove_fence_import_commands() RETURNS trigger LANGUAGE plpgsql
        SET search_path=pg_catalog,public,pg_temp AS $$
      DECLARE aid uuid; bid uuid;
      BEGIN
        IF TG_TABLE_NAME='accounts' THEN
          IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.filing_enabled IS NOT DISTINCT FROM OLD.filing_enabled
            AND NEW.admin_suspended IS NOT DISTINCT FROM OLD.admin_suspended THEN RETURN NEW; END IF;
          aid:=NEW.id;
        ELSE
          IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.version IS NOT DISTINCT FROM OLD.version THEN RETURN NEW; END IF;
          aid:=NEW.account_id; bid:=NEW.id;
        END IF;
        UPDATE import_suggestion_commands SET status='cancelled',session_id=NULL
          WHERE account_id=aid AND (bid IS NULL OR batch_id=bid) AND status IN ('queued','processing','backoff');
        UPDATE background_tasks SET status='cancelled',lease_id=NULL,lease_until=NULL,updated_at=now()
          WHERE account_id=aid AND kind='import_suggestion' AND status IN ('pending','running')
            AND id IN (SELECT id FROM import_suggestion_commands WHERE account_id=aid AND status='cancelled');
        RETURN NEW;
      END $$;
      REVOKE ALL ON FUNCTION grove_fence_import_commands() FROM PUBLIC;
      CREATE TRIGGER import_suggestion_account_changed AFTER UPDATE OF status,filing_enabled,admin_suspended
        ON accounts FOR EACH ROW EXECUTE FUNCTION grove_fence_import_commands();
      CREATE TRIGGER import_suggestion_batch_changed AFTER UPDATE OF status,version
        ON document_import_batches FOR EACH ROW EXECUTE FUNCTION grove_fence_import_commands();
    `);
    const { rows } = await db.raw(
      "SELECT pg_get_functiondef('grove_schedule_cleanup()'::regprocedure) AS definition",
    );
    const definition = rows[0].definition as string;
    const marker = "OR EXISTS(SELECT 1 FROM writing_requests w";
    if (definition.split(marker).length !== 2)
      throw new Error("import_suggestion_cleanup_baseline");
    await db.raw(
      definition.replace(
        marker,
        "OR EXISTS(SELECT 1 FROM import_suggestion_commands c WHERE c.account_id=a.id AND c.expires_at<=now() AND (c.session_id IS NOT NULL OR c.status IN ('queued','processing','backoff'))) " +
          marker,
      ),
    );
  },
  async down() {
    throw new Error("Use a forward migration");
  },
};
