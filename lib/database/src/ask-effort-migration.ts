import type { Knex } from "knex";

export const askEffort = {
  name: "20261201_061_ask_effort",
  async up(db: Knex) {
    await db.raw(`ALTER TABLE conversation_turns ADD COLUMN effort text
      CHECK(effort IN ('quick','balanced','thorough'));`);
  },
  async down() {
    throw new Error("Use a forward migration");
  },
};
