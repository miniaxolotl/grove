import { expect, test, type Page } from "@playwright/test";
import { speechVoices } from "@lib/shared/speech-voices";
import { fixture, note } from "./fixtures/workspace-fixture";

const base = `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`;
const recording = "00000000-0000-4000-a000-000000000013";
const content = `# Walk by the river\n\nThe water was high at the footbridge.\n\n[Field recording](grove-media:${recording})`;
const original = "  At the bridge.\nListen again.  ";

async function setupNote(page: Page) {
  await fixture(page, [{ ...note, content }]);
  await page.route("**/api/grove/me", (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          transcriptionEnabled: true,
          readAloudEnabled: true,
          readAloudVoiceId: "reed",
          speechAvailable: { transcription: true, synthesis: true },
          speechVoices: speechVoices.map((voice) => ({
            ...voice,
            available: voice.id === "reed" || voice.id === "mimo",
          })),
        },
      },
    }),
  );
  await page.route("**/recording-lengths*", (route) =>
    route.fulfill({
      json: { success: true, data: { [recording]: 21000 } },
    }),
  );
}

for (const width of [1440, 390, 320]) {
  test(`narration restores without regeneration and shares the listening speed at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await setupNote(page);
    let generations = 0,
      reads = 0,
      downloads = 0;
    let receipt: Record<string, unknown>;
    await page.route("**/memories/*/speech", (route) => {
      generations++;
      const { id, voiceId } = route.request().postDataJSON();
      receipt = {
        id,
        voiceId,
        kind: "readAloud",
        status: "succeeded",
        error: null,
        playable: true,
        durationMs: 21000,
      };
      return route.fulfill({ json: { success: true, data: receipt } });
    });
    await page.route("**/api/grove/speech/*", (route) => {
      reads++;
      return route.fulfill({ json: { success: true, data: receipt } });
    });
    await page.route("**/speech/*/audio", (route) => {
      downloads++;
      return route.fulfill({
        path: "public/voice-samples/willow-v1.mp3",
        contentType: "audio/mpeg",
      });
    });
    await page.goto(`${base}/app/memories/${note.id}`);
    const originalPlayer = page.getByRole("group", {
      name: "Recording playback",
      exact: true,
    });
    await expect(originalPlayer).toContainText("0:00 / 0:21");
    await originalPlayer.getByRole("combobox").click();
    await page.getByRole("option", { name: "1.5×", exact: true }).click();
    await page.getByRole("button", { name: "Read aloud", exact: true }).click();
    const voice = page.getByRole("button", { name: "Change voice: Reed" });
    await voice.click();
    await expect(page.getByRole("radio", { name: /Reed/ })).toBeChecked();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(voice).toBeFocused();
    expect(generations).toBe(0);
    await page.getByRole("button", { name: "Prepare audio" }).click();
    const player = page.getByRole("group", {
      name: "Read-aloud audio playback",
    });
    const speed = player.getByRole("combobox", {
      name: "Playback speed: 1.5×",
    });
    await expect(speed).toBeVisible();
    await expect(player).toContainText("0:00 / 0:21");
    await expect(player.getByRole("slider")).toBeDisabled();
    const paper = await page.locator(".writing-paper").boundingBox();
    const box = await player.boundingBox();
    expect(box!.width).toBeCloseTo(
      (await originalPlayer.boundingBox())!.width,
      0,
    );
    expect(box!.width).toBeLessThanOrEqual(paper!.width);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    await page
      .locator(".speech-read-aloud")
      .screenshot({ path: info.outputPath("player.png") });
    await speed.click();
    await expect(
      page.getByRole("option", { name: "1.5×", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await page.screenshot({ path: info.outputPath("speed.png") });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Write", exact: true }).click();
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(speed).toBeVisible();
    expect([generations, reads, downloads]).toEqual([1, 1, 0]);
    await player.getByRole("button", { name: "Play read-aloud audio" }).click();
    const audio = player.locator("audio");
    await expect
      .poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime))
      .toBeGreaterThan(0);
    expect(
      await audio.evaluate((el: HTMLAudioElement) => el.playbackRate),
    ).toBe(1.5);
    await audio.evaluate((el: HTMLAudioElement) => {
      el.currentTime = el.duration - 0.1;
    });
    await player
      .getByRole("button", { name: "Replay read-aloud audio" })
      .click();
    await expect
      .poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime))
      .toBeLessThan(2);
    await expect(
      player.getByRole("button", { name: "Pause read-aloud audio" }),
    ).toBeVisible();
    expect(generations).toBe(1);
  });
}

test("checking an unavailable narration never prepares replacement audio", async ({
  page,
}) => {
  await setupNote(page);
  let reedId: string;
  let generations = 0;
  let reads = 0;
  await page.route("**/memories/*/speech", (route) => {
    const { id, voiceId } = route.request().postDataJSON();
    if (voiceId === "reed") reedId = id;
    generations++;
    return route.fulfill({
      json: {
        success: true,
        data: {
          id,
          kind: "readAloud",
          status: "succeeded",
          voiceId,
          playable: true,
          error: null,
        },
      },
    });
  });
  await page.route("**/api/grove/speech/*", (route) => {
    reads++;
    expect(route.request().url()).toMatch(new RegExp(`/${reedId}$`));
    if (reads === 1)
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: reedId,
            kind: "readAloud",
            status: "succeeded",
            voiceId: "reed",
            playable: true,
            error: null,
          },
        },
      });
    if (reads === 2)
      return route.fulfill({
        status: 503,
        json: {
          success: false,
          error: { code: "unavailable", message: "Temporarily unavailable" },
        },
      });
    return route.fulfill({
      json: {
        success: true,
        data: {
          id: reedId,
          kind: "readAloud",
          status: "failed",
          voiceId: "reed",
          playable: false,
          error: "speech_changed",
        },
      },
    });
  });
  await page.goto(`${base}/app/memories/${note.id}`);
  const open = page.getByRole("button", { name: "Read aloud", exact: true });
  const prepare = page.getByRole("button", { name: "Prepare audio" });
  await open.click();
  await prepare.click();
  await expect(
    page.getByRole("button", { name: "Play read-aloud audio" }),
  ).toBeVisible();
  await page.route("**/api/grove/account/settings", (route) =>
    route.fulfill({
      json: { success: true, data: route.request().postDataJSON() },
    }),
  );
  for (const [current, next] of [
    ["Reed", "Moss"],
    ["Moss", "Reed"],
  ]) {
    await page
      .getByRole("button", { name: `Change voice: ${current}`, exact: true })
      .click();
    await page.getByRole("radio", { name: new RegExp(next, "i") }).check();
    await page.getByRole("button", { name: "Use voice" }).click();
    if (next === "Moss") {
      await prepare.click();
      await expect(
        page.getByRole("button", { name: "Play read-aloud audio" }),
      ).toBeVisible();
    }
  }
  await expect(
    page.getByRole("button", { name: "Play read-aloud audio" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close read aloud" }).click();
  await page.getByRole("button", { name: "Write", exact: true }).click();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await open.click();
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(prepare).toBeVisible();
  expect([generations, reads]).toEqual([2, 3]);
});

test("transcript replacement and undo preserve the live draft and source player", async ({
  page,
}, info) => {
  await setupNote(page);
  const finish = Promise.withResolvers<void>();
  let id: string;
  const writes: unknown[] = [];
  await page.route("**/media/*/transcript", (route) => {
    if (route.request().method() !== "GET") {
      writes.push(route.request().postDataJSON());
      if (writes.length === 1) return route.abort();
      return route.fulfill({
        json: {
          success: true,
          data: { text: "The river was high.", version: 1 },
        },
      });
    }
    return route.fulfill({
      json: { success: true, data: { text: "", version: 0 } },
    });
  });
  await page.route("**/memories/*/speech", (route) => {
    id = route.request().postDataJSON().id;
    return route.fulfill({
      json: {
        success: true,
        data: {
          id,
          kind: "transcription",
          status: "pending",
          playable: false,
          error: null,
        },
      },
    });
  });
  await page.route("**/api/grove/speech/*", async (route) => {
    await finish.promise;
    await route.fulfill({
      json: {
        success: true,
        data: {
          id,
          kind: "transcription",
          status: "succeeded",
          playable: false,
          transcript: "The river was high.",
          error: null,
        },
      },
    });
  });
  await page.goto(`${base}/app/memories/${note.id}`);
  const player = page.locator(".recording-player");
  const source = await player.locator("audio").elementHandle();
  await player.getByRole("button", { name: "Transcript", exact: true }).click();
  await player.getByRole("button", { name: "Transcribe", exact: true }).click();
  await expect(player.getByText("Queued…")).toBeVisible();
  const draft = player.getByRole("textbox", { name: "Transcript" });
  await draft.fill(original);
  await player.screenshot({ path: info.outputPath("transcription.png") });
  finish.resolve();
  await player
    .getByRole("button", { name: "Replace draft with transcription" })
    .click();
  await expect(draft).toHaveValue("The river was high.");
  await player
    .getByRole("button", { name: "Undo transcript replacement" })
    .click();
  await expect(draft).toHaveValue(original);
  expect(
    await player.locator("audio").evaluate((el, first) => el === first, source),
  ).toBe(true);
  expect(writes).toHaveLength(0);
  await player.getByRole("button", { name: "Transcribe", exact: true }).click();
  await player
    .getByRole("button", { name: "Replace draft with transcription" })
    .click();
  const save = player.getByRole("button", { name: "Save transcript" });
  const undo = player.getByRole("button", {
    name: "Undo transcript replacement",
  });
  await save.click();
  await expect(player.getByRole("alert")).toBeVisible();
  await expect(undo).toBeDisabled();
  await expect(draft).toBeDisabled();
  await save.click();
  await expect(draft).toBeEnabled();
  await expect(undo).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
});
