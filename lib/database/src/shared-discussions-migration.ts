import type { Knex } from "knex";

export const sharedDiscussions = {
  name: "20261206_063_shared_discussions",
  async up(db: Knex) {
    await db.raw(`
      ALTER TABLE public_shares ADD COLUMN permission text NOT NULL DEFAULT 'view'
        CHECK (permission IN ('view','discuss','comment'));
      CREATE TABLE shared_messages (
        account_id uuid NOT NULL, memory_id uuid NOT NULL, id uuid NOT NULL, thread_id uuid NOT NULL,
        author_id uuid NOT NULL REFERENCES accounts(id), display_name text NOT NULL CHECK(length(display_name) BETWEEN 1 AND 60),
        body text NOT NULL CHECK(length(body) BETWEEN 1 AND 4000), created_at timestamptz NOT NULL DEFAULT now(),
        version integer NOT NULL DEFAULT 1, resolved boolean NOT NULL DEFAULT false,
        note_version integer, excerpt text, passage jsonb, removed_at timestamptz, deleted_at timestamptz,
        PRIMARY KEY(memory_id,id), FOREIGN KEY(account_id,memory_id) REFERENCES memories(account_id,id) ON DELETE CASCADE,
        FOREIGN KEY(memory_id,thread_id) REFERENCES shared_messages(memory_id,id) ON DELETE CASCADE
      );
      CREATE INDEX shared_message_order ON shared_messages(memory_id,thread_id,created_at,id);
      CREATE INDEX shared_message_author ON shared_messages(author_id) WHERE removed_at IS NULL;
      CREATE TABLE shared_discussion_operations (
        memory_id uuid NOT NULL REFERENCES memories(id) ON DELETE CASCADE, actor_id uuid NOT NULL,
        id uuid NOT NULL, fingerprint text NOT NULL, PRIMARY KEY(memory_id,actor_id,id)
      );
      ALTER TABLE shared_messages ENABLE ROW LEVEL SECURITY;
      ALTER TABLE shared_discussion_operations ENABLE ROW LEVEL SECURITY;
      REVOKE ALL ON shared_messages,shared_discussion_operations FROM PUBLIC,grove_runtime,grove_worker;
      CREATE FUNCTION grove_remove_shared_author() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
        SET search_path=pg_catalog,public,pg_temp AS $$
        BEGIN
          UPDATE shared_messages SET removed_at=now() WHERE author_id=NEW.id AND removed_at IS NULL;
          RETURN NULL;
        END $$;
      REVOKE ALL ON FUNCTION grove_remove_shared_author() FROM PUBLIC;
      CREATE TRIGGER remove_shared_author AFTER UPDATE OF status ON accounts FOR EACH ROW
        WHEN (NEW.status IN ('deleting','deleted') AND OLD.status IS DISTINCT FROM NEW.status)
        EXECUTE FUNCTION grove_remove_shared_author();
    `);
    // Extend the existing live projection in place, retaining lifecycle checks,
    // capability locks and the exact response shape for old/view-only links.
    const { rows } = await db.raw(
      "SELECT pg_get_functiondef('grove_public_share(text,text,uuid,uuid,uuid,integer,integer)'::regprocedure) AS definition",
    );
    const fragment = "'updatedAt', note.updated_at, 'linkedNoteIds', page));";
    if (!rows[0].definition.includes(fragment))
      throw new Error("Missing shared note projection");
    await db.raw(
      rows[0].definition.replace(
        fragment,
        `
      'updatedAt', note.updated_at, 'linkedNoteIds', page) ||
      CASE WHEN link.permission='view' THEN '{}'::jsonb ELSE jsonb_build_object('discussion',
        jsonb_build_object('permission',link.permission,'version',note.version)) END);`,
      ),
    );
    await db.raw(`
      CREATE FUNCTION grove_shared_discussion(secret_digest text, note_id uuid, input jsonb, fingerprint text, quote text)
      RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
      DECLARE checked jsonb; permission text; saved_version integer; owner_id uuid;
        actor uuid := nullif(current_setting('grove.account_id',true),'')::uuid;
        command text := input->>'action'; selected uuid := (input->>'threadId')::uuid;
        op uuid := (input->>'operationId')::uuid; prior text; root shared_messages;
        idx jsonb; result jsonb; amount integer; page integer := coalesce((input->>'page')::integer,0);
      BEGIN
        -- Serialize posts across *all* covering links. Take this before the live
        -- scope check so a lock wait cannot authorize an expired capability.
        IF command = 'read' THEN PERFORM pg_advisory_xact_lock_shared(hashtextextended(note_id::text,6381));
        ELSE PERFORM pg_advisory_xact_lock(hashtextextended(note_id::text,6381)); END IF;
        checked := grove_public_share(secret_digest,'note',note_id,NULL,NULL,NULL,1);
        IF checked IS NULL OR checked->'limited' IS NOT NULL THEN RETURN checked; END IF;
        permission := checked #>> '{note,discussion,permission}';
        IF permission IS NULL THEN RETURN NULL; END IF;
        saved_version := (checked #>> '{note,discussion,version}')::integer;
        SELECT account_id INTO STRICT owner_id FROM public_shares WHERE id=(checked->>'shareId')::uuid;
        IF command <> 'read' THEN
          IF actor IS NULL OR (permission <> 'comment' AND NOT (actor=owner_id AND command IN ('remove','resolve','delete')))
            THEN RETURN '{"denied":true}'; END IF;
          IF command='create' THEN selected := op; END IF;
          SELECT o.fingerprint INTO prior FROM shared_discussion_operations o
            WHERE o.memory_id=note_id AND o.actor_id=actor AND o.id=op;
          IF FOUND AND prior IS DISTINCT FROM fingerprint THEN RETURN '{"conflict":true}'; END IF;
          IF prior IS NULL THEN
            IF command='create' THEN
              IF saved_version <> (input->>'noteVersion')::integer THEN RETURN '{"conflict":true}'; END IF;
              IF (SELECT count(*) FROM shared_messages WHERE memory_id=note_id AND id=thread_id AND deleted_at IS NULL)>=100
                THEN RETURN '{"full":true}'; END IF;
            ELSE
              SELECT * INTO root FROM shared_messages WHERE memory_id=note_id AND id=selected AND thread_id=selected AND deleted_at IS NULL;
              IF NOT FOUND THEN RETURN '{"conflict":true}'; END IF;
              IF root.version <> (input->>'version')::integer THEN RETURN '{"conflict":true}'; END IF;
            END IF;
            IF command IN ('create','reply') THEN
              IF root.resolved THEN RETURN '{"conflict":true}'; END IF;
              IF (SELECT count(*) FROM shared_messages WHERE memory_id=note_id AND thread_id=selected)>=100 THEN RETURN '{"full":true}'; END IF;
              INSERT INTO shared_messages(account_id,memory_id,id,thread_id,author_id,display_name,body,note_version,excerpt,passage)
                VALUES(owner_id,note_id,op,selected,actor,input->>'displayName',input->>'body',saved_version,quote,
                  CASE WHEN quote IS NOT NULL THEN jsonb_build_object('from',input#>'{selection,from}','to',input#>'{selection,to}') END);
            ELSIF command='resolve' OR command='delete' THEN
              IF actor <> owner_id THEN RETURN '{"denied":true}'; END IF;
              UPDATE shared_messages SET resolved=coalesce((input->>'resolved')::boolean,resolved),
                deleted_at=CASE WHEN command='delete' THEN now() END WHERE memory_id=note_id AND id=selected;
            ELSIF command IN ('edit','remove') THEN
              UPDATE shared_messages SET body=coalesce(input->>'body',body),
                removed_at=CASE WHEN command='remove' THEN now() END
                WHERE memory_id=note_id AND thread_id=selected AND id=(input->>'messageId')::uuid AND removed_at IS NULL
                  AND (author_id=actor OR (command='remove' AND owner_id=actor));
              IF NOT FOUND THEN RETURN '{"denied":true}'; END IF;
            ELSE RETURN '{"denied":true}';
            END IF;
            IF command <> 'create' THEN UPDATE shared_messages SET version=version+1 WHERE memory_id=note_id AND id=selected; END IF;
            INSERT INTO shared_discussion_operations VALUES(note_id,actor,op,fingerprint);
          END IF;
        END IF;
        SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'version',version,'resolved',resolved,
          'opening',CASE WHEN removed_at IS NULL THEN left(body,120) ELSE '' END,
          'excerpt',excerpt,'range',CASE WHEN note_version=saved_version THEN passage END) ORDER BY created_at,id),'[]') INTO idx
          FROM shared_messages WHERE memory_id=note_id AND id=thread_id AND deleted_at IS NULL;
        IF selected IS NULL OR NOT EXISTS(SELECT 1 FROM shared_messages WHERE memory_id=note_id AND id=selected AND thread_id=selected AND deleted_at IS NULL)
          THEN selected := NULL; END IF;
        IF selected IS NULL AND jsonb_array_length(idx)=1 THEN selected := (idx#>>'{0,id}')::uuid; END IF;
        SELECT count(*) INTO amount FROM shared_messages WHERE memory_id=note_id AND thread_id=selected;
        IF command='reply' THEN page := greatest(0,(amount-1)/20); END IF;
        SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'body',CASE WHEN m.removed_at IS NULL THEN m.body END,
          'displayName',CASE WHEN m.removed_at IS NULL THEN m.display_name END,'createdAt',m.created_at,
          'mine',coalesce(m.author_id=actor,false)) ORDER BY (m.id=m.thread_id) DESC,m.created_at,m.id),'[]') INTO result FROM
          (SELECT * FROM shared_messages WHERE memory_id=note_id AND thread_id=selected ORDER BY (id=thread_id) DESC,created_at,id
            LIMIT 20 OFFSET page*20) m;
        RETURN jsonb_build_object('permission',permission,'signedIn',actor IS NOT NULL,'owner',coalesce(owner_id=actor,false),
          'noteVersion',saved_version,'threads',idx,'threadId',selected,'messages',result,'page',page,'hasMore',amount>(page+1)*20);
      END $$;
      REVOKE ALL ON FUNCTION grove_shared_discussion(text,uuid,jsonb,text,text) FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION grove_shared_discussion(text,uuid,jsonb,text,text) TO grove_runtime;
    `);
  },
  async down() {
    throw new Error("Use a forward migration");
  },
};
