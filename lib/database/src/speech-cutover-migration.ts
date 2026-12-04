import type { Knex } from "knex";

export const speechCutover = {
  name: "20261130_054_speech_cutover",
  async up(db: Knex) {
    await db.raw(`
      -- Voice preferences and retained audio remain historical identities. Never
      -- map a MiniMax voice to MiMo or change the shared generation credential.
      ALTER TABLE accounts DROP CONSTRAINT accounts_read_aloud_voice_id_check,
        ADD CONSTRAINT accounts_read_aloud_voice_id_check CHECK
          (read_aloud_voice_id IN ('reed','willow','cedar','brook','mimo'));
      UPDATE speech_configuration SET synthesis_profiles=synthesis_profiles-'willow'-'cedar'-'brook';
      ALTER TABLE speech_configuration ADD CONSTRAINT speech_no_retired_profiles CHECK
        (NOT jsonb_exists_any(synthesis_profiles, ARRAY['willow','cedar','brook']));
      UPDATE background_tasks SET status='cancelled', error_code='speech_voice_retired',
        lease_id=NULL, lease_until=NULL, finished_at=now(), updated_at=now()
        WHERE kind='speech_synthesize' AND payload->>'voiceId' IN ('willow','cedar','brook')
          AND status IN ('pending','running');
      -- Old APIs may not re-register profiles or admit new/replayed legacy work.
      ALTER TABLE background_tasks ADD CONSTRAINT speech_no_retired_work CHECK
        (kind<>'speech_synthesize' OR status NOT IN ('pending','running') OR
          coalesce(payload->>'voiceId','') NOT IN ('willow','cedar','brook'));
    `);
  },
  async down() {
    throw new Error("Use a forward migration");
  },
};
