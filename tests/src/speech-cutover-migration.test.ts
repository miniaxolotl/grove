import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabase, migrationSource, tenant } from "@lib/database";

test("MiMo cutover fences legacy admission and profiles without remapping choices or erasing completed audio", async () => {
  const source = process.env.TEST_MIGRATION_DATABASE_URL!;
  assert(source && new URL(source).pathname.endsWith("_test"));
  const authority = createDatabase(source);
  const name = `grove_mimo_${randomUUID().replaceAll("-", "")}_test`;
  const target = (input: string) => {
    const url = new URL(input);
    url.pathname = `/${name}`;
    return url.href;
  };
  await authority.raw("CREATE DATABASE ??", [name]);
  const owner = createDatabase(target(source)),
    runtime = createDatabase(target(process.env.TEST_DATABASE_URL!));
  try {
    const migrations = await migrationSource.getMigrations([]);
    const next = migrations.find(
      (entry) => entry.name === "20261130_054_speech_cutover",
    );
    assert(next, "register the forward-only cutover");
    await owner.migrate.latest({
      migrationSource: {
        ...migrationSource,
        getMigrations: async () =>
          migrations.filter((entry) => entry.name < next.name),
      },
    });
    const [account] = await owner("accounts")
      .insert({ clerkSubject: randomUUID(), readAloudVoiceId: "willow" })
      .returning("*");
    await owner("speech_configuration").update({
      transcription: "whisper-retained",
      synthesis: "synthesis-v2",
      synthesisProfiles: JSON.stringify({
        reed: "openai-retained",
        willow: "old-minimax",
      }),
    });
    const tasks = ["pending", "running", "succeeded"].map((status) => ({
      id: randomUUID(),
      accountId: account.id,
      kind: "speech_synthesize",
      dedupeKey: randomUUID(),
      status,
      payload: JSON.stringify({ voiceId: "willow", profile: "old-minimax" }),
      result:
        status === "succeeded"
          ? JSON.stringify({ key: "narration/retained.mp3", bytes: 203 })
          : null,
    }));
    await owner("background_tasks").insert(tasks);
    const completed = await owner("background_tasks")
      .where({ id: tasks[2].id })
      .first();
    await owner.migrate.up({ name: next.name });
    assert.deepEqual(
      await owner("accounts").where({ id: account.id }).first(),
      account,
    );
    assert.deepEqual(
      await owner("background_tasks").where({ id: tasks[2].id }).first(),
      completed,
    );
    const stopped = await owner("background_tasks").whereIn(
      "id",
      tasks.slice(0, 2).map((t) => t.id),
    );
    assert(
      stopped.every(
        (t) =>
          t.status === "cancelled" && t.errorCode === "speech_voice_retired",
      ),
    );
    const config = await owner("speech_configuration").first();
    assert.equal(config.transcription, "whisper-retained");
    assert.deepEqual(config.synthesisProfiles, { reed: "openai-retained" });
    await assert.rejects(
      runtime("speech_configuration").update({
        synthesisProfiles: JSON.stringify({ willow: "old-minimax" }),
      }),
      /check constraint/,
    );
    await assert.rejects(
      tenant(runtime, account.id, (trx) =>
        trx("background_tasks").insert({
          ...tasks[0],
          id: randomUUID(),
          dedupeKey: randomUUID(),
        }),
      ),
      /check constraint/,
    );
    await tenant(runtime, account.id, (trx) =>
      trx("accounts")
        .where({ id: account.id })
        .update({ readAloudVoiceId: "mimo" }),
    );
    assert.equal(
      (await owner("accounts").where({ id: account.id }).first())
        .readAloudVoiceId,
      "mimo",
    );
  } finally {
    await Promise.all([owner.destroy(), runtime.destroy()]);
    await authority.raw("DROP DATABASE ?? WITH (FORCE)", [name]);
    await authority.destroy();
  }
});
