import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { GroveError, type Principal } from "@lib/shared/contracts";
import { writingSettingsSchema } from "@lib/shared/writing-settings";
import { createApp, type AppDependencies } from "../../packages/api/src/app.ts";
import { capacityFixture } from "./fixtures/capacity.ts";
import { Reporter } from "@lib/telemetry";

let fixture: Awaited<ReturnType<typeof capacityFixture>>;
let app: ReturnType<typeof createApp>, deps: AppDependencies;
const principals = new Map<string, Principal>();
const site = "https://editor.example.test";
const nativeOrigin = `chrome-extension://${"a".repeat(32)}`;
const off = { enabled: false, automatic: false };
const on = { enabled: true, automatic: false };
const input = {
  site,
  mode: "manual",
  text: "I hope your well.",
  revision: 7,
  rules: { ...writingSettingsSchema.parse({}).rules, spelling: true },
};
let calls = 0;
let tokenExpired = false;
let respond: (res: ServerResponse) => void = (res) =>
  res.writeHead(200, { "content-type": "application/json" }).end(
    JSON.stringify({
      matches: [
        {
          rule: { id: "YOUR_YOU_2" },
          offset: 7,
          length: 4,
          replacements: [{ value: "you're" }],
        },
      ],
    }),
  );
const server = createServer(async (req, res) => {
  for await (const chunk of req) void chunk;
  calls++;
  respond(res);
});
const request = async (
  path: string,
  method: string,
  body: unknown,
  token = "a",
  origin = nativeOrigin,
) =>
  app.request(`/v1/browser/proofing/${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      origin,
    },
    body: JSON.stringify(body),
  });
const consent = (value: typeof off, token = "a", target = site) =>
  request("consent", "PUT", { site: target, ...value }, token);
const check = (body: unknown = input, token = "a") =>
  request("check", "POST", body, token);
const settings = async (token = "a", target = site) =>
  (await (await request("consent", "POST", { site: target }, token)).json())
    .data;

before(async () => {
  fixture = await capacityFixture({ notes: 0, pool: 1 });
  for (const [name, owner] of [
    ["a", 0],
    ["other", 0],
    ["b", 1],
  ] as const) {
    const clientId = randomUUID();
    const grant = await fixture.service.grant(
      fixture.principals[owner],
      {
        name,
        capabilities: ["memory:read", "memory:write"],
        personal: true,
        allProjects: false,
        projectIds: [],
      },
      { clientId },
    );
    principals.set(name, {
      ...fixture.principals[owner],
      type: "oauth",
      sessionId: undefined,
      clientId,
      connectionId: grant.connection.id,
      issuedAt: Date.now() + 1,
    });
  }
  principals.set("session", fixture.principals[0]);
  principals.set("key", { ...principals.get("a")!, type: "key" });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  deps = {
    memories: fixture.service,
    auth: {
      principal: async (req) => {
        if (tokenExpired) throw new GroveError("unauthorized", "Expired", 401);
        const p = principals.get(
          req.headers.get("authorization")?.slice(7) ?? "",
        );
        if (!p) throw new GroveError("unauthorized", "Sign in", 401);
        return p;
      },
    },
    origin: "http://api.example.test",
    siteUrl: "http://site.example.test",
    issuer: "http://issuer.example.test",
    webhookSecret: "unused",
    ready: async () => {},
    languageToolUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  };
  app = createApp(deps);
});
after(async () => {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
  await fixture?.close();
});

test("browser proofing grants are separate per account, connection and exact site", async () => {
  const before = calls;
  assert.deepEqual(await settings(), off);
  assert.equal((await check()).status, 403);
  assert.equal((await consent(on)).status, 200);
  assert.deepEqual(await settings(), on);
  assert.deepEqual(await settings("other"), off);
  assert.deepEqual(await settings("b"), off);
  assert.deepEqual(await settings("a", "https://sub.editor.example.test"), off);
  assert.deepEqual(await settings("a", "grove-extension-editor"), off);
  assert.equal(calls, before);
  const result = await check();
  assert.equal(result.status, 200);
  assert.equal((await result.json()).data.issues[0].replacements[0], "you're");
  const rows = await fixture.admin("proofing_consents").select();
  assert.equal(rows.length, 1);
  assert.doesNotMatch(JSON.stringify(rows), /editor\.example|I hope|your well/);
});

test("website sessions, keys, foreign origins and invalid scope cannot enroll or dispatch", async () => {
  const before = calls;
  for (const token of ["session", "key"]) {
    assert.equal((await consent(on, token)).status, 403);
    assert.equal((await check(input, token)).status, 403);
  }
  assert.equal((await request("check", "POST", input, "a", site)).status, 403);
  for (const target of [
    "https://editor.example.test/path",
    "https://user:pw@editor.example.test",
    "https://editor.example.test?draft=secret",
    "null",
    "file:///tmp/draft",
    "*",
  ]) {
    assert.equal((await consent(on, "a", target)).status, 400);
  }
  for (const body of [
    { ...input, text: "x".repeat(1501) },
    { ...input, text: "a\n\nb" },
    { ...input, mode: "invalid" },
    { ...input, url: site },
  ])
    assert.equal((await check(body)).status, 400);
  assert.equal(
    (await check({ ...input, text: "x".repeat(20000) })).status,
    413,
  );
  assert.equal(calls, before);
});

test("automatic transmission needs a separate choice and unavailable runtime permits revocation", async () => {
  await consent(on);
  const before = calls;
  assert.equal((await check({ ...input, mode: "automatic" })).status, 403);
  assert.equal((await consent({ ...on, automatic: true })).status, 200);
  assert.equal((await check({ ...input, mode: "automatic" })).status, 200);
  assert.equal(calls, before + 1);
  const configured = app;
  try {
    app = createApp({ ...deps, languageToolUrl: undefined });
    assert.deepEqual(await settings(), {
      enabled: true,
      automatic: true,
      available: false,
    });
    assert.equal((await consent(on)).status, 503);
    assert.equal((await check()).status, 503);
    assert.equal((await consent(off)).status, 200);
  } finally {
    app = configured;
  }
  assert.equal((await check()).status, 403);
});

test("revocation proceeds without holding a transaction over LT; a new grant cannot release an old check", async () => {
  await consent(on);
  let entered!: () => void, finish!: () => void;
  const arrival = new Promise<void>((r) => {
    entered = r;
  });
  const previous = respond;
  respond = (res) => {
    finish = () => previous(res);
    entered();
  };
  const pending = check();
  assert.equal(
    await Promise.race([
      arrival.then(() => "sent"),
      pending.then(() => "not sent"),
    ]),
    "sent",
  );
  try {
    assert.equal((await check()).status, 503);
    assert.equal((await consent(off)).status, 200);
    assert.equal((await consent(on)).status, 200);
  } finally {
    respond = previous;
    finish();
  }
  assert.equal((await pending).status, 403);
});

test("connection revocation and changed authorization fence pending results and all new checks", async () => {
  await consent(on);
  let entered!: () => void, finish!: () => void;
  const arrival = new Promise<void>((r) => {
    entered = r;
  });
  const previous = respond;
  respond = (res) => {
    finish = () => previous(res);
    entered();
  };
  const pending = check();
  assert.equal(
    await Promise.race([
      arrival.then(() => "sent"),
      pending.then(() => "not sent"),
    ]),
    "sent",
  );
  try {
    await fixture
      .admin("connections")
      .where({ id: principals.get("a")!.connectionId })
      .update({ revokedAt: new Date() });
  } finally {
    respond = previous;
    finish();
  }
  assert.equal((await pending).status, 403);
  const before = calls;
  assert.equal((await check()).status, 403);
  assert.equal((await consent(on)).status, 403);
  assert.equal(calls, before);
});

test("browser checks stay out of telemetry and never put drafts in SQL", async (t) => {
  await consent(on, "other");
  const marker = "PRIVATE_BROWSER_PROOFING_DRAFT",
    queries: string[] = [];
  const reporter = new Reporter({
    enabled: false,
    surface: "api",
    revision: "a".repeat(40),
    version: "1.0.0",
    identity: randomUUID(),
    allowed: () => false,
  });
  const operation = t.mock.method(reporter, "operation", () => {});
  const identity = t.mock.method(reporter, "forIdentity", () => undefined);
  const query = (value: unknown) => {
    queries.push(JSON.stringify(value));
  };
  const configured = app;
  fixture.db.on("query", query);
  try {
    app = createApp({ ...deps, telemetry: reporter });
    assert.equal(
      (await check({ ...input, text: marker }, "other")).status,
      200,
    );
    assert.equal(operation.mock.callCount(), 0);
    assert.equal(identity.mock.callCount(), 0);
    assert.doesNotMatch(queries.join(""), new RegExp(marker));
  } finally {
    app = configured;
    fixture.db.off("query", query);
  }
});

test("an OAuth token expired while the checker runs cannot release a result", async () => {
  await consent(on, "other");
  const previous = respond;
  respond = (res) => {
    tokenExpired = true;
    previous(res);
  };
  try {
    assert.equal((await check(input, "other")).status, 401);
  } finally {
    tokenExpired = false;
    respond = previous;
  }
});

test("site consent metadata is bounded per connection, without preventing existing revocation", async () => {
  const principal = principals.get("b")!;
  const rows = Array.from({ length: 200 }, (_, i) => ({
    accountId: principal.accountId,
    scope: `grove-browser:${principal.connectionId}:${i.toString(16).padStart(64, "0")}`,
    version: 1,
    generation: randomUUID(),
    automatic: false,
  }));
  await fixture.admin("proofing_consents").insert(rows);
  assert.equal((await consent(on, "b")).status, 429);
  assert.equal((await consent(off, "b")).status, 200);
});

test("reauthorizing a connection cannot revive an older enhanced grant", async () => {
  await consent(on, "other");
  const principal = principals.get("other")!;
  const row = await fixture
    .admin("proofing_consents")
    .whereLike("scope", `grove-browser:${principal.connectionId}:%`)
    .first();
  await fixture
    .admin("connections")
    .where({ id: principal.connectionId })
    .update({
      authorizedAfter: new Date(new Date(row.updatedAt).getTime() + 1),
    });
  principals.set("other", { ...principal, issuedAt: Date.now() });
  const before = calls;
  assert.deepEqual(await settings("other"), off);
  assert.equal((await check(input, "other")).status, 403);
  assert.equal(calls, before);
  assert.equal((await consent(on, "other")).status, 200);
  assert.equal((await check(input, "other")).status, 200);
});
