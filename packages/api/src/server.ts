import { serve } from "@hono/node-server";
import type { Server } from "node:http";
import { pathToFileURL } from "node:url";
import { probeDatabase } from "@lib/database";
import { createApp } from "./app.ts";
import { Authentication, clerkVerifier } from "./auth.ts";
import { createRuntime } from "./runtime.ts";
import { clerkDeletionRecipient } from "./deletion-recipient.ts";
import { clerkAdminDirectory } from "./system-admin.ts";
import { accountIdentity, closeTelemetry, telemetry } from "@lib/telemetry";
import { requestCollectionAllowed } from "@lib/telemetry/context";
import { releaseEntry } from "./release-hold.ts";
import { configureSpeech } from "@lib/memory";

export async function startServer() {
  return releaseEntry("api", startRuntimeServer);
}

async function startRuntimeServer() {
  const runtime = await createRuntime();
  const { env, db, memories } = runtime;
  await configureSpeech(db, runtime.speech);
  await runtime.models.publishRouting();
  const reporter = telemetry("api");
  const app = createApp({
    adminDirectory: clerkAdminDirectory(env.CLERK_SECRET_KEY),
    deletionReceipt: env.EMAIL_DELETION_RECEIPT_ENABLED
      ? {
          key: env.DELETION_RECEIPT_KEY,
          recipient: clerkDeletionRecipient(env.CLERK_SECRET_KEY),
        }
      : undefined,
    memories,
    models: runtime.models,
    artifacts: runtime.artifacts,
    media: runtime.media,
    speech: runtime.speech,
    billing: runtime.billing,
    auth: new Authentication(db, clerkVerifier(env), (account, request) =>
      reporter
        .forIdentity(
          accountIdentity(account),
          requestCollectionAllowed(request.headers),
        )
        .capture("workspace_created"),
    ),
    origin: env.API_ORIGIN,
    siteUrl: env.SITE_URL,
    openaiAppsChallenge: env.OPENAI_APPS_CHALLENGE,
    issuer: env.CLERK_ISSUER,
    webhookSecret: env.CLERK_WEBHOOK_SIGNING_SECRET,
    ready: async () => {
      await probeDatabase(db);
      await runtime.artifacts?.ready?.();
    },
    telemetry: reporter,
    shareLinkKey: env.SHARE_LINK_KEY,
    writingStagingKey: env.WRITING_STAGING_KEY,
    askStagingKey: env.ASK_STAGING_KEY,
    languageToolUrl: process.env.LANGUAGETOOL_URL,
    writingProviderNotice: env.WRITING_PROVIDER_NOTICE,
    capacity: {
      concurrency: env.API_MAX_IN_FLIGHT,
      queued: env.API_MAX_QUEUED,
      queueTimeoutMs: env.API_QUEUE_TIMEOUT_MS,
      requestTimeoutMs: env.API_REQUEST_TIMEOUT_MS,
      interactiveConcurrency: env.API_INTERACTIVE_CONCURRENCY,
      interactiveTimeoutMs: env.API_INTERACTIVE_TIMEOUT_MS,
    },
  });
  const server = serve({
    fetch: app.fetch,
    port: env.PORT,
    hostname: "0.0.0.0",
  }) as Server;
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  console.error(JSON.stringify({ status: "listening", port: env.PORT }));
  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeIdleConnections();
    });
    await runtime.close();
    await closeTelemetry();
  };
  process.once("SIGTERM", () => void close());
  process.once("SIGINT", () => void close());
  return { server, close };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await startServer();
}
