import type { Knex } from "knex";

export const noteComments = {
  name: "20261205_062_note_comments",
  async up(db: Knex) {
    await db.raw(`
      CREATE TABLE note_comment_threads (
        account_id uuid NOT NULL, memory_id uuid NOT NULL, id uuid NOT NULL,
        version integer NOT NULL DEFAULT 1, resolved boolean NOT NULL DEFAULT false,
        origin_version integer NOT NULL, origin_start integer NOT NULL, origin_end integer NOT NULL,
        excerpt text NOT NULL, mapped_version integer NOT NULL, range_start integer, range_end integer,
        deleted_at timestamptz, PRIMARY KEY(account_id,memory_id,id),
        FOREIGN KEY(account_id,memory_id) REFERENCES memories(account_id,id),
        CHECK(origin_start >= 0 AND origin_end > origin_start),
        CHECK ((range_start IS NULL) = (range_end IS NULL) AND range_start >= 0 AND range_end > range_start)
      );
      CREATE TABLE note_comment_messages (
        account_id uuid NOT NULL, memory_id uuid NOT NULL, thread_id uuid NOT NULL, id uuid NOT NULL,
        body text NOT NULL CHECK(length(body) BETWEEN 1 AND 4000),
        root boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz, PRIMARY KEY(account_id,memory_id,thread_id,id),
        FOREIGN KEY(account_id,memory_id,thread_id) REFERENCES note_comment_threads(account_id,memory_id,id)
      );
      CREATE UNIQUE INDEX comment_root ON note_comment_messages(account_id,memory_id,thread_id) WHERE root;
      CREATE FUNCTION grove_delete_comment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
        SET search_path=pg_catalog,public,pg_temp AS $$
        BEGIN
          IF TG_TABLE_NAME='note_comment_messages' THEN
            UPDATE public.note_comment_messages SET deleted_at=now()
              WHERE account_id=OLD.account_id AND memory_id=OLD.memory_id AND thread_id=OLD.thread_id AND id=OLD.id AND deleted_at IS NULL;
          ELSE
            UPDATE public.note_comment_threads SET deleted_at=now()
              WHERE account_id=OLD.account_id AND memory_id=OLD.memory_id AND id=OLD.id AND deleted_at IS NULL;
          END IF;
          RETURN NULL;
        END $$;
      REVOKE ALL ON FUNCTION grove_delete_comment() FROM PUBLIC;
    `);
    for (const table of ["note_comment_threads", "note_comment_messages"]) {
      await db.raw(
        `
        ALTER TABLE ?? ENABLE ROW LEVEL SECURITY;
        ALTER TABLE ?? FORCE ROW LEVEL SECURITY;
        CREATE POLICY tenant ON ?? USING(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid);
        GRANT SELECT, INSERT, UPDATE, DELETE ON ?? TO grove_runtime;
        GRANT SELECT ON ?? TO grove_worker;
        CREATE TRIGGER export_version AFTER INSERT OR UPDATE ON ?? FOR EACH ROW EXECUTE FUNCTION grove_export_version();
        CREATE TRIGGER soft_delete BEFORE DELETE ON ?? FOR EACH ROW EXECUTE FUNCTION grove_delete_comment()
      `,
        Array(7).fill(table),
      );
      await db.raw(
        `CREATE POLICY visible_note ON ?? AS RESTRICTIVE USING
        (deleted_at IS NULL AND EXISTS (SELECT 1 FROM memories n WHERE n.account_id=??.account_id AND n.id=??.memory_id AND n.deleted_at IS NULL))
        WITH CHECK (true)`,
        [table, table, table],
      );
    }
    await db.raw(`CREATE POLICY visible_thread ON note_comment_messages AS RESTRICTIVE USING
      (EXISTS (SELECT 1 FROM note_comment_threads t WHERE t.account_id=note_comment_messages.account_id
        AND t.memory_id=note_comment_messages.memory_id AND t.id=note_comment_messages.thread_id))
      WITH CHECK (true);
      -- Archive/restore can insert revisions in bulk, outside the JS writer.
      CREATE FUNCTION grove_comment_metadata_revision() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS(SELECT 1 FROM note_comment_threads WHERE account_id=NEW.account_id AND memory_id=NEW.memory_id AND mapped_version=NEW.version-1)
          AND EXISTS(SELECT 1 FROM memory_revisions WHERE memory_id=NEW.memory_id AND version=NEW.version-1 AND content=NEW.content) THEN
          UPDATE note_comment_threads SET mapped_version=NEW.version WHERE account_id=NEW.account_id AND memory_id=NEW.memory_id AND mapped_version=NEW.version-1;
        END IF;
        RETURN NULL;
      END $$;
      GRANT UPDATE(mapped_version, range_start, range_end) ON note_comment_threads TO grove_worker;
      CREATE TRIGGER comment_metadata_revision AFTER INSERT ON memory_revisions FOR EACH ROW EXECUTE FUNCTION grove_comment_metadata_revision()
    `);
  },
  async down() {
    throw new Error("Use a forward migration");
  },
};
