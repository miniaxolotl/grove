# Verification

Use **Node 24** and **pnpm 10.33.0**. Run from the repository root unless noted.
Use synthetic identities/content and task-owned ports, temporary directories and
output paths. Never reset a retained database or weaken RLS, assertions or limits
to make a check pass. Feature-specific cases belong in that feature's topic guide,
not in a growing central test log.

## Required checks

```sh
pnpm install --frozen-lockfile
pnpm test:docs
pnpm lint
pnpm check-types
pnpm build
pnpm test:artifacts
pnpm test:website:unit
```

`test:website:unit` runs in-process app/cache/proofing contracts with the Node
runner, without starting a browser or fixture server. Website Quality owns these
checks; browser discovery excludes `packages/website/tests/unit/`. The Node
command preserves the browser runner's 30-second per-test deadline.

Run relevant backend/browser tests as well. Focused commands are alternatives to
their owning full suite, not additional suites to stack after it. For
release/workflow inputs also run:

```sh
node --test scripts/ci/*.test.mjs scripts/release/*.test.mjs tests/digitalocean.test.mjs
bash scripts/ci/run-actionlint.sh
```

`pnpm test:docs` checks local Markdown links, images and heading anchors, including
reference links and HTML image links. It does not certify external websites,
deployed configuration or the truth of prose; compare changed claims with source.
See [documentation maintenance](documentation.md).

## Disposable PostgreSQL

Choose an unused container name and loopback port for your task; do not reuse
another workstream's database. The following is an example for a **new** fixture:

```sh
docker run -d --name grove-doc-example-test -p 127.0.0.1:26432:5432 \
  -e POSTGRES_DB=grove_test -e POSTGRES_PASSWORD=grove_disposable_test pgvector/pgvector:0.8.2-pg17
export TEST_MIGRATION_DATABASE_URL=postgresql://postgres:grove_disposable_test@127.0.0.1:26432/grove_test
export TEST_DATABASE_URL=postgresql://grove_api:grove_disposable_api@127.0.0.1:26432/grove_test
export TEST_WORKER_DATABASE_URL=postgresql://grove_jobs:grove_disposable_worker@127.0.0.1:26432/grove_test
pnpm test:db:setup
pnpm test
```

Wait for PostgreSQL readiness before bootstrap. All configured test databases must
end in `_test`. The migration role needs `CREATEDB`; upgrade/recovery tests create
and remove only their own uniquely named databases. API/worker URLs must use real
**non-owner, non-superuser, non-BYPASSRLS roles**. Bootstrap applies forward schema
and creates runtime roles; rerun it after integrating new migrations, not a reset.

Bound backend test-file concurrency to local capacity when necessary:

```sh
pnpm exec tsx --test --test-concurrency=2 tests/src/*.test.ts
pnpm exec tsx --test --test-concurrency=1 tests/src/scale/*.test.ts
```

`pnpm test` runs the scale checks after the parallel suite so competing test
files do not consume their database statement deadlines.

`TEST_AMQP_URL` enables disposable broker checks. Optional source-store S3 tests
are described in [media verification](../media.md#storage-implementation-and-verification); export-store tests
use `TEST_STORAGE_ENDPOINT`, `TEST_STORAGE_BUCKET`, `TEST_STORAGE_KEY` and
`TEST_STORAGE_SECRET` against owned fixtures. Record missing-service skips explicitly.
Never use application buckets for tests that create/remove objects.

## Website and browsers

Build **before**, never during, browser execution. The dashboard fixture captures
production CSS filenames at startup; restart it after rebuilding. Run type generation
and the build serially because both write `.next`.

```sh
pnpm lint:website
pnpm check-types:website
VERCEL_ENV=production NEXT_PUBLIC_POSTHOG_ENABLED=true \
  NEXT_PUBLIC_POSTHOG_KEY=phc_playwright_only NEXT_PUBLIC_SENTRY_ENABLED=true \
  NEXT_PUBLIC_SENTRY_DSN=https://00000000000000000000000000000000@o0.ingest.us.sentry.io/1 \
  pnpm build:website
node scripts/performance/website-bundles.mjs --check
pnpm --filter website exec playwright install chromium
pnpm test:website
```

The Chromium suite uses two workers locally. GitHub Actions uses up to four
for the website suite. The Website and Browser Extension jobs each allow 30 minutes
for setup and tests. Even on a Playwright cache hit, the runner still installs
Chromium's system dependencies from Ubuntu. If a job times out, check the download
duration before diagnosing a slow test. To compare worker contention locally, use
`pnpm --filter website exec playwright test --workers=4` against the same build.

The telemetry identifiers above are synthetic; the suites intercept SDK traffic.
Fixtures use actual components with synthetic HTTP responses, not production auth
bypasses. Real API/parser/worker journeys are separate evidence. Expected error-path
server logs do not imply failure; inspect the final exit code and test counts.

For a fresh paused browser clock, use `tests/fixtures/clock.ts`'s `pauseClock(page)`
before editing. `pauseAt` installs the clock itself; installing a running clock
first can let it pass the host-sampled pause target during command delivery. Advance
only the time the assertion needs with `runFor`, and resume before awaiting timers
that should run normally. Do not replace timer isolation with sleeps or larger retries.

Review relevant desktop, 390px and 320px states, short windows, keyboard/focus,
accessibility, overflow and errors. Run the canonical iPhone/WebKit qualification
once rather than stacking overlapping task configs:

```sh
pnpm --filter website exec playwright install webkit
pnpm test:website:webkit
```

If Linux lacks WebKit libraries, use the image matching the locked Playwright version:

```sh
docker run --rm --ipc=host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$(node -p 'process.execPath'):/usr/local/bin/node:ro" \
  -v "$PWD:$PWD" -w "$PWD/packages/website" \
  mcr.microsoft.com/playwright:v1.64.1-noble \
  node node_modules/@playwright/test/cli.js test --config playwright.qualification-webkit.config.ts
```

The read-only runtime mount keeps Node 24 even when the matching browser image
bundles a newer Node release. Use the actual Node executable, not a version-manager
shim.

Concurrent suites need distinct `WEBSITE_TEST_PORT`, `SHARING_TEST_PORT`,
`DASHBOARD_TEST_PORT`, `ROUTER_TEST_PORT` **and** `--output` directories; runners clear their outputs.
Use a task-owned `TMPDIR` when shared scratch is constrained. The canonical WebKit
config selects each retained case/device pair once; the older focused configs
remain convenient subsets, not extra aggregate coverage. Servers are selected by
named role; public readers need both the website and sharing upstream.

Normal tests retain failure screenshots/traces in test output, not documentation
galleries. To refresh reviewed synthetic gallery images explicitly, use
`CAPTURE_STRUCTURED_DOCUMENTS=1` or `CAPTURE_ASK_DOCUMENTS=1` with the relevant
focused specs. Set `GROVE_TEST_GALLERY_DIR` to an owned output directory to review
those captures outside source first; images are grouped by topic below it.
Shared-reader galleries use `CAPTURE_READER=1`. Review the resulting
images and their provenance before including them in a change.

Native downloads bypass Playwright page routing; use an owned upstream and `saveAs`
to inspect bytes.
Emulation does not qualify physical keyboards, microphone permissions, file delivery,
back-edge gestures or touch/pen feel. Filtered dialog accessibility and full-catalog
functional checks must be reported separately.

## Packaged and live integrations

After `pnpm build`, `pnpm test:artifacts` packs distributables and tests them away
from workspace source. `pnpm test:agents` uses isolated temporary homes and the
integrity-locked Linux x64 OpenCode/Claude/Codex binaries in
`scripts/testing/hosts/package-lock.json`; it does not qualify other host versions
or operating systems. Never use your normal agent credential/config directory.

Live Clerk, hosted-chat, Stripe, storage and model checks require separate approval
and disposable identities/content. Mocked OAuth/provider success is not live-host
or payment acceptance. Keep request/token/spend bounds explicit for paid evaluations.
Record exact source, commands, failures/skips and acceptance limits in the PR or
topic evidence, as described in [delivery](../delivery.md).
