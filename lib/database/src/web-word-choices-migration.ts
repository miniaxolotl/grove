import type { Knex } from "knex";

export const webWordChoices = {
  name: "20261205_062_web_word_choices",
  async up(db: Knex) {
    // A NULL connection belongs only to the signed-in web app. Existing
    // extension rows retain their connection FKs and revocation triggers.
    await db.raw(`
      ALTER TABLE writing_consents DROP CONSTRAINT writing_consents_pkey;
      ALTER TABLE writing_consents ALTER COLUMN connection_id DROP NOT NULL,
        ADD UNIQUE NULLS NOT DISTINCT (account_id, connection_id),
        ADD FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;
      ALTER TABLE writing_requests ALTER COLUMN connection_id DROP NOT NULL,
        ADD COLUMN web_session_id text,
        ADD COLUMN web_session_expires_at timestamptz,
        ADD FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
        ADD CHECK ((connection_id IS NOT NULL AND web_session_id IS NULL AND web_session_expires_at IS NULL)
          OR (connection_id IS NULL AND web_session_id IS NOT NULL AND web_session_expires_at IS NOT NULL
              AND tool IN ('synonyms','antonyms')));
      ALTER TABLE writing_cancellations ALTER COLUMN connection_id DROP NOT NULL,
        ADD COLUMN web_session_id text,
        ADD CHECK (num_nonnulls(connection_id,web_session_id)=1),
        ADD FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;
    `);
  },
  async down() {
    throw new Error("Use a forward migration");
  },
};
