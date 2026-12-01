import type { Knex } from "knex";

export const conversationCommands = {
  name: "20261201_059_conversation_commands",
  async up(db: Knex) {
    await db.raw(`
      DO $$ DECLARE admitted text; BEGIN
        SELECT pg_get_expr(conbin,conrelid) INTO STRICT admitted FROM pg_constraint
          WHERE conrelid='background_tasks'::regclass AND conname='background_tasks_kind_check' AND contype='c';
        ALTER TABLE background_tasks DROP CONSTRAINT background_tasks_kind_check;
        EXECUTE format('ALTER TABLE background_tasks ADD CONSTRAINT background_tasks_kind_check CHECK ((%s) OR kind=%L)',admitted,'conversation_turn');
      END $$;
      ALTER TABLE background_tasks ALTER COLUMN lane SET EXPRESSION AS
        (CASE WHEN kind IN ('sentence_rewrite','import_suggestion','conversation_turn') THEN 'enrichment'
         WHEN kind IN ('account_cleanup','retention_cleanup','artifact_cleanup') THEN 'maintenance' ELSE 'bulk' END);
      CREATE TABLE conversation_commands (
        account_id uuid NOT NULL REFERENCES accounts(id), id uuid NOT NULL, conversation_id uuid NOT NULL,
        session_id text CHECK(length(session_id) BETWEEN 1 AND 256),
        profile text NOT NULL CHECK(length(profile) BETWEEN 1 AND 256),
        epoch bigint NOT NULL, content_version integer NOT NULL, ask_version integer NOT NULL,
        conversation_version integer NOT NULL, tools_version integer NOT NULL, documents_version integer NOT NULL,
        requested_documents_version integer,
        status text NOT NULL DEFAULT 'queued' CHECK(status IN
          ('queued','processing','backoff','uncertain','completed','failed','cancelled','expired')),
        provider_started_at timestamptz, created_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL CHECK(expires_at>created_at AND expires_at<=created_at+interval '15 minutes'),
        PRIMARY KEY(account_id,id)
      );
      CREATE INDEX conversation_commands_expiry ON conversation_commands(account_id,expires_at,id)
        WHERE session_id IS NOT NULL OR status IN ('queued','processing','backoff');
      ALTER TABLE conversation_commands ENABLE ROW LEVEL SECURITY;
      ALTER TABLE conversation_commands FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant ON conversation_commands
        USING(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid)
        WITH CHECK(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid);
      GRANT SELECT,INSERT,UPDATE,DELETE ON conversation_commands TO grove_runtime,grove_worker;
      ALTER FUNCTION grove_session_revoked(text) SET search_path=pg_catalog,public,pg_temp;
      GRANT EXECUTE ON FUNCTION grove_session_revoked(text) TO grove_worker;
      CREATE TABLE conversation_command_cancellations (
        account_id uuid NOT NULL REFERENCES accounts(id), id uuid NOT NULL, conversation_id uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(account_id,id)
      );
      ALTER TABLE conversation_command_cancellations ENABLE ROW LEVEL SECURITY;
      ALTER TABLE conversation_command_cancellations FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant ON conversation_command_cancellations
        USING(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid)
        WITH CHECK(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid);
      GRANT SELECT,INSERT,DELETE ON conversation_command_cancellations TO grove_runtime,grove_worker;
      CREATE FUNCTION grove_fence_conversation_commands() RETURNS trigger LANGUAGE plpgsql
        SET search_path=pg_catalog,public,pg_temp AS $$
      DECLARE aid uuid; cid uuid;
      BEGIN
        IF TG_TABLE_NAME='accounts' THEN
          IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.ask_version IS NOT DISTINCT FROM OLD.ask_version
            AND NEW.admin_suspended IS NOT DISTINCT FROM OLD.admin_suspended THEN RETURN NEW; END IF;
          aid:=NEW.id;
        ELSE
          aid:=OLD.account_id; cid:=OLD.id;
          IF TG_OP='UPDATE' AND NEW.tools_version IS NOT DISTINCT FROM OLD.tools_version
            AND NEW.documents_version IS NOT DISTINCT FROM OLD.documents_version THEN RETURN NEW; END IF;
        END IF;
        UPDATE conversation_commands SET status='cancelled',session_id=NULL
          WHERE account_id=aid AND (cid IS NULL OR conversation_id=cid) AND status IN ('queued','processing','backoff');
        UPDATE conversation_turns SET status='failed',error='Reply cancelled.',lease_id=NULL,lease_until=NULL
          WHERE account_id=aid AND status='pending' AND id IN
            (SELECT id FROM conversation_commands WHERE account_id=aid AND status='cancelled');
        UPDATE background_tasks SET status='cancelled',lease_id=NULL,lease_until=NULL,updated_at=now()
          WHERE account_id=aid AND kind='conversation_turn' AND status IN ('pending','running') AND id IN
            (SELECT id FROM conversation_commands WHERE account_id=aid AND status='cancelled');
        IF TG_OP='DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
      END $$;
      REVOKE ALL ON FUNCTION grove_fence_conversation_commands() FROM PUBLIC;
      CREATE TRIGGER conversation_command_account_changed AFTER UPDATE OF status,ask_version,admin_suspended
        ON accounts FOR EACH ROW EXECUTE FUNCTION grove_fence_conversation_commands();
      CREATE TRIGGER conversation_command_settings_changed AFTER UPDATE OF tools_version,documents_version
        ON conversations FOR EACH ROW EXECUTE FUNCTION grove_fence_conversation_commands();
      CREATE TRIGGER conversation_command_deleted BEFORE DELETE ON conversations
        FOR EACH ROW EXECUTE FUNCTION grove_fence_conversation_commands();
    `);
    const definition = (
      await db.raw(
        "SELECT pg_get_functiondef('grove_schedule_cleanup()'::regprocedure) AS definition",
      )
    ).rows[0].definition as string;
    const marker = "OR EXISTS(SELECT 1 FROM writing_requests w";
    if (definition.split(marker).length !== 2)
      throw new Error("conversation_cleanup_baseline");
    await db.raw(
      definition.replace(
        marker,
        "OR EXISTS(SELECT 1 FROM conversation_commands c WHERE c.account_id=a.id AND c.expires_at<=now() AND (c.session_id IS NOT NULL OR c.status IN ('queued','processing','backoff'))) " +
          marker,
      ),
    );
  },
  async down() {
    throw new Error("Use a forward migration");
  },
};
