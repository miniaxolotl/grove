import assert from "node:assert/strict";
import { test } from "node:test";
import relationships from "../../playwright.relationships-webkit.config";
import qualification from "../../playwright.qualification-webkit.config";
import main from "../../playwright.config";
import readers from "../../playwright.shared-reader.config";
import hosted from "../../playwright.hosted-chat-webkit.config";
import { fixtureServers } from "../../playwright.fixtures";

test("relationships WebKit starts only its dashboard fixture with matching readiness", () => {
  const servers = Array.isArray(relationships.webServer)
    ? relationships.webServer
    : [relationships.webServer];
  assert.equal(servers.length, 1);
  assert.equal(servers[0]?.command, "node tests/fixtures/dashboard-server.mjs");
  assert.equal(
    servers[0]?.url,
    `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`,
  );
  assert.equal(servers[0]?.reuseExistingServer, false);
  assert.equal(relationships.use?.browserName, "webkit");
  assert.equal(relationships.use?.isMobile, true);
  assert.equal(relationships.testMatch, "workspace.spec.ts");
});

test("browser routes use named fixture roles, unique readiness and separate unit discovery", () => {
  assert.deepEqual(main.webServer, Object.values(fixtureServers));
  assert.equal(hosted.webServer, fixtureServers.dashboard);
  assert.deepEqual(readers.webServer, [
    fixtureServers.sharing,
    fixtureServers.website,
  ]);
  assert.deepEqual(qualification.webServer, [
    fixtureServers.sharing,
    fixtureServers.website,
    fixtureServers.dashboard,
  ]);
  for (const config of [main, readers, hosted, relationships, qualification]) {
    assert.equal(config.testIgnore, "**/unit/**");
    const servers = [config.webServer]
      .flat()
      .filter((server) => server !== undefined);
    assert.equal(
      new Set(servers.map((server) => server.url)).size,
      servers.length,
    );
  }
  assert.equal(qualification.retries, 0);
  assert.equal(qualification.use?.browserName, "webkit");
  assert.deepEqual(
    qualification.projects?.map((project) => project.name),
    [
      "speech",
      "dependency-sanitizer",
      "ask-reuse",
      "writing",
      "workspace",
      "dashboard",
      "connections",
      "public-sharing",
    ],
  );
});

test("canonical WebKit runs all speech player journeys only in the speech project", () => {
  const speech = qualification.projects?.find(
    (project) => project.name === "speech",
  );
  assert.equal(speech?.testMatch, "speech-player.spec.ts");
  assert.equal(speech.grep, undefined);
  const dashboard = qualification.projects?.find(
    (project) => project.name === "dashboard",
  );
  assert.ok(Array.isArray(dashboard?.testIgnore));
  assert.ok(dashboard.testIgnore.includes("**/speech-player.spec.ts"));
});

test("canonical WebKit covers every writing correction and enhanced journey once", () => {
  const writing = qualification.projects?.find(
    (project) => project.name === "writing",
  );
  assert.deepEqual(writing?.testMatch, [
    "writing.spec.ts",
    "enhanced-writing.spec.ts",
  ]);
  assert.equal(writing?.grep, undefined);
  const dashboard = qualification.projects?.find(
    (project) => project.name === "dashboard",
  );
  assert.ok(Array.isArray(dashboard?.testIgnore));
  for (const file of writing!.testMatch as string[])
    assert.ok(dashboard.testIgnore.includes(`**/${file}`));
});

test("canonical WebKit selects the installed sanitizer regression once without dashboard duplication", () => {
  const sanitizer = qualification.projects?.find(
    (project) => project.name === "dependency-sanitizer",
  );
  assert.equal(sanitizer?.testMatch, "dependency-sanitizer.spec.ts");
  assert.equal(sanitizer.grep, undefined);
  const dashboard = qualification.projects?.find(
    (project) => project.name === "dashboard",
  );
  assert.ok(Array.isArray(dashboard?.testIgnore));
  assert.ok(dashboard.testIgnore.includes("**/dependency-sanitizer.spec.ts"));
});

test("canonical WebKit runs every Ask reuse case once without broadening other dashboard selectors", () => {
  const reuse = qualification.projects?.find(
    (project) => project.name === "ask-reuse",
  );
  assert.equal(reuse?.testMatch, "ask-reuse.spec.ts");
  assert.equal(reuse.grep, undefined);
  const dashboard = qualification.projects?.find(
    (project) => project.name === "dashboard",
  );
  assert.ok(Array.isArray(dashboard?.testIgnore));
  assert.ok(dashboard.testIgnore.includes("**/ask-reuse.spec.ts"));
});

test("canonical WebKit retains the complete public-reader qualification without dashboard duplication", () => {
  const publicReaders = qualification.projects?.find(
    (project) => project.name === "public-sharing",
  );
  assert.ok(publicReaders);
  assert.deepEqual(publicReaders.testMatch, readers.testMatch);
  assert.equal(publicReaders.grep, undefined);
  const dashboard = qualification.projects?.find(
    (project) => project.name === "dashboard",
  );
  assert.ok(Array.isArray(dashboard?.testIgnore));
  for (const file of ["shared-reader.spec.ts", "sharing.spec.ts"])
    assert.ok(dashboard.testIgnore.includes(`**/${file}`));
});

test("canonical WebKit includes malformed chat navigation recovery", () => {
  const dashboard = qualification.projects?.find(
    (project) => project.name === "dashboard",
  );
  assert.ok(dashboard?.grep instanceof RegExp);
  assert.ok(
    dashboard.grep.test("malformed chat links stay blocked after Back"),
  );
});

test("canonical WebKit retains the paused-clock regression and dirty refresh journey", () => {
  const dashboard = qualification.projects?.find(
    (project) => project.name === "dashboard",
  );
  assert.ok(dashboard?.grep instanceof RegExp);
  for (const title of [
    "paused test clocks tolerate 50ms browser delivery without advancing autosave",
    "held background revalidation keeps content and dirty conflict bases intact",
  ])
    assert.ok(dashboard.grep.test(title), title);
});
