import type { Knex } from "knex";

export const browserProofing = {
  name: "20261129_053_browser_proofing_consent",
  async up(db: Knex) {
    // Metadata-only expansion; retain all existing grants and tenant policies.
    await db.raw(`ALTER TABLE proofing_consents
      DROP CONSTRAINT proofing_consents_scope_check,
      ADD CONSTRAINT proofing_consents_scope_check CHECK (
        scope='grove-note-editor' OR
        scope ~ '^grove-browser:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{64}$'
      )`);
  },
  async down() {
    throw new Error("Use a forward migration");
  },
};
