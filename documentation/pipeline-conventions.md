# Shared CI/CD conventions

Bramble's website, Fern, Burrow and Grove share the release principles below.
The standalone website uses npm; the products use their pinned pnpm versions.
Keep common action pins and workflow
contracts synchronized when updating them.

| File          | Name           | Responsibility                                                                             |
| ------------- | -------------- | ------------------------------------------------------------------------------------------ |
| `ci.yml`      | CI             | Validate source or admit a frozen promotion; finish with `CI Gate`                         |
| `release.yml` | Source Release | Release Please on development; Grove automatically prepares the frozen production PR       |
| `deploy.yml`  | Deploy         | Grove production: `candidate` → `preflight` → `migrate` → `publish` → `deploy` → `website` |

Fern delivers through `stage-release.yml` (images and production services), Xcode
Cloud (eligible TestFlight), and `store-release.yml` (prepare the accepted build).

## Grove release flow

**Branch → development → Release Please → production.** Merge the feature PR,
then the coordinated Release Please PR. Source Release fetches the immutable tag,
waits for full CI on that exact source and opens `promote/production/vX.Y.Z`.
Merge that PR to deploy. There is no candidate-selection dispatch, release-scope
declaration, fingerprint refresh or separate deployment approval.

One Release Please configuration updates the product, all five packages and plugin
pins. Production publishes them together, deploys the API/worker by digest and
then builds/deploys the website. An ordinary commit without its own release tag
does not open a production PR. Retrying Source Release reuses the same frozen PR.

Automatic promotion authenticates the successful exact-source Source Release run,
not an expiring selection artifact. CI dispatched for that PR waits for Source
Release to finish if needed; Source Release never waits on production-PR CI.
Legacy selection evidence remains readable for existing production history.
Held continuation workflows remain manual, isolated recovery tools, not release
stages. Offline impact/selection tools do not gate or select normal releases.

### Before production migrations

After exact-source admission, `preflight` must succeed before the migration job
starts. First, a bounded read-only owner check validates retained migration
readiness before builds; see the [schema contract](operations/schema.md).
It then checks the existing backend topology, npm identity and all five packed
artifacts, website project/configuration, built browser downloads and immutable
image destinations. Provider tokens are step-scoped; this job has read-only GitHub
permissions. Database credentials are scoped to the readiness step only, not
builds or provider qualification. It uploads no release assets or raw provider data.
The migration owner URL is otherwise available only to the migration execution step.

`node scripts/release/container-images.mjs qualify` checks every component's
registry conflicts first. It verifies existing immutable images by digest; missing
manifests require an explicit absence response for the inspected reference (including
Docker Hub's `docker.io/` normalization). Missing credential helpers, proxy failures
and ambiguous registry errors stop qualification, not trigger local builds. Missing
images build locally with the same source, labels, targets and public build inputs
used by publication. Each local image runs the existing isolated runtime probes
and is removed, including tags exported by a failed build. Build/probe failure
remains the primary error if cleanup also fails; cleanup-only failure rejects the
job. No source, release or latest tag is pushed or mirrored by qualification.

Download preflight verifies built ZIP inventories/checksums and existing release
bytes/owned-note markers without uploading files or changing notes. Missing assets
remain pending. It rechecks the current production ref after remote reads before
reporting success. Publication repeats those checks, preserves owner notes and keeps
its existing uncertain-upload reconciliation and immutable-byte contract.
Each missing-asset upload and release-notes patch rechecks production after its last
remote conflict read, immediately before the write. Publication also rechecks after
final verification before reporting success, including no-op replays. These fences
are not atomic provider locks; uncertain writes still require reconciliation.

Preflight is not a lock or proof of later write permissions. Production publication
still rebuilds/rechecks artifacts, verifies the migrated schema and rechecks
provider configuration, registry conflicts and current production before effects.
The local image exporter omits registry attestations; it does not qualify the later
push, SBOM/provenance export, diagnostics upload or Vercel deployment. No image or
package bytes cross jobs as trusted preflight output. Duplicate builds are intentional
until same-source artifact/cache reuse is separately qualified; no speedup is claimed.
Website runtime qualification compares the served release source with the image's
revision label, rejecting stale or development identities in release images.

`scripts/release/early-preflight.test.mjs` checks the dependency and credential
boundaries. Image and download tests include actual CLI runs against synthetic
executables for failures, retries, conflicts, supersession and cleanup. These do
not establish live provider permissions or production rollout acceptance.

### Pending release operations

Grove uses GitHub's [native pending-run queue](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)
with `queue: max` and `cancel-in-progress: false`. Source Release has its own group;
Deploy and both manual held continuations share `production-release`. One workflow
owns production mutations at a time. Up to **100 pending runs per group** are retained
instead of replacing the previous pending run. Additional runs at capacity are
canceled by GitHub; this is bounded retention, not an unlimited queue.

Waiting-entry order is not guaranteed dispatch order. No release request is
intentionally coalesced. Source Release rejects superseded source runs before
Release Please using the explicit `current-ref.mjs source-release` mode, restricted
to its protected development workflow. The default mutation guard still rejects
development. Production operations retain their current-ref and exact-source
fences. A retained or retried run is not permission to publish an obsolete source.
Inspect canceled, failed and stale runs before dispatching a replacement from the
appropriate protected ref; reconcile uncertain provider effects before retrying.
Do not cancel an active mutation to make space or bypass admission.

`scripts/ci/source-release-fence.test.mjs` executes the command configured in the
actual workflow against synthetic GitHub reads, covering current/stale sources
and rejected workflow authority. After a guard fix lands, use Source Release on
updated `development`; rerunning an old revision still executes its old guard.
Passing CI fixtures does not establish live Release Please or publication success.

The checksum-pinned actionlint 1.7.12 binary predates `queue`. Its launcher validates
only the complete literal workflow-level queue blocks used here, then blanks that
one validated line for linting. All remaining input and line numbers are preserved.
Unknown groups, values, aliases, duplicate fields and cancellation combinations are
passed through unchanged and rejected. No diagnostic category is suppressed. Remove
the adapter when a reviewed pinned upstream release supports the field. Local
contracts cover that boundary; hosted sandbox bursts and retries qualify GitHub's
retention/serialization, not production effects or the 100-run overflow boundary.

### Failure evidence and credential boundaries

Migration receipts are uploaded on success or failure. A failed migration receipt
contains only validated source/tag, a fixed stage, safe code and attempt count, with
`status: unverified`. It never claims rollback or completion: an interrupted commit
still needs read-only reconciliation. Success receipts retain their existing applied
migration inventory and 90-day retention.
Publication also retains any already-written source/digest manifests on failure;
their presence alone never certifies complete publication or authorizes a retry.

Preflight, migration, publication, backend and website failures retain a 14-day
`failure-receipt.json` with run/attempt, source, job and bounded step conclusions.
Contract failures also capture only the three disposable services' names, state,
health and exit codes **before teardown**. Unavailable service evidence is `null`,
not healthy. No raw service logs, SQL, environment, provider responses, app specs or
step outputs are uploaded. A terminated runner or failed checkout can prevent a
receipt; artifacts supplement GitHub's job history, not guarantee recovery evidence.

Provider/publication tokens and GitHub CLI tokens are scoped to consuming steps,
not install, artifact-test or job environments. Production builds receive only their
required public telemetry inputs. Backend, npm, website and asset rechecks stay
separate so each receives only its own credentials. Held recorders receive Vercel
credentials only for the website phase; all held admission jobs have a 50-minute
deadline, and record jobs retain their 40-minute limit. Manual entry, actor, phase
and source fences are unchanged. Workflow scoping reduces accidental exposure; it
does not sandbox trusted code or remove the job's GitHub token permissions.

### Exact-source CI waits and retries

Source Release and `promotion.mjs wait-ci <SHA>` poll every 20 seconds for at most
45 minutes only while independent CI is absent or queued/running. Any already
qualified success remains usable; an active independent rerun keeps the wait open
despite an older failure. PR-only, foreign, self or wrong-source/workflow runs
cannot qualify. Success still requires every policy job from the exact run attempt.

When eligible runs are terminal without a qualified success, the wait fails with
the run link and attempt. A completed success with incomplete or mismatched job
evidence also fails closed. The existing bounded GitHub read helper handles
transient errors; exhausted reads, authentication and malformed collections stop
the wait instead of starting another 45-minute polling loop. The optional custom
CI verifier retains its arguments and exit contract; a nonzero exit stops the wait.
When used by the wait command, its subprocess is limited to the remaining wait
budget, so a stalled verifier cannot block indefinitely. Direct `verifyCi` calls
retain the verifier's existing execution contract.

Inspect the linked attempt or read failure, repair/rerun CI on the same source,
then retry the waiting workflow. Do not substitute a newer source or bypass the
required jobs. A timeout rejects late success and starts no new poll, pagination
request or job lookup after its deadline; an already-started bounded read can
finish later. No automatic CI rerun, promotion or publication is authorized by a
wait failure.

`scripts/release/ci-wait.test.mjs` covers state/attempt eligibility, pending reruns,
deadlines and the actual CLI with synthetic GitHub reads. These fixtures do not
establish live provider recovery or production rollout.

### Bot merge rehearsal

`Promotion preview` observes native CI on the frozen PR. It reports the Release
Please PR, source, tree, production base and the proposed merge-commit request
bound to the frozen head OID. It cannot submit that request. A successful
generated-PR dispatch is not a substitute for the native PR run. The observer
reads protected default-branch tooling and never waits inside Source Release.

Before enabling a writer, use a separate repository with equivalent effective
protections, no bypass, no production credentials and a no-write Deploy. Use
the intended workflow identity, not an operator's CLI token:

1. Merge the generated Release Please PR; record the source/tag and successful
   exact-source CI. Retry selection and confirm the same frozen PR and head.
2. Record any approval prompts on **both** generated PRs. Require native checks
   and resolved conversations. Verify that a changed head or production base
   stops the request. In `miniaxolotl/grove-promotion-rehearsal` only, set the
   sandbox copy's policy and workflow repository guards to its own identity.
   Use the protected observer job's own `GITHUB_TOKEN` with `contents: write`
   and `pull-requests: write`; replace its preview command with
   `bash scripts/release/rehearse-auto-merge.sh "$CI_RUN"`. This requests
   `enablePullRequestAutoMerge` with the verified `pullRequestId`,
   `expectedHeadOid` and `MERGE`; it has no direct-merge fallback.
3. Capture the actual merge SHA and two independent **push** runs: full CI and
   no-write Deploy on that SHA. Make CI fail once and verify no deployment effect.
   A green dispatch cannot prove the merge emitted these events. If suppressed,
   rehearse a repository-scoped App or an exact-SHA dispatch with duplicate-run
   protection; keep the current route until proved.
4. Before production cutover, define routine scope (unknown changes, schema
   operations and recovery stay manual), finish in-flight releases on the old
   route, and verify the Bramble pilot. On the first intended Grove release,
   count human interactions and verify all five packages, the API/worker digest
   and readiness, and the website's live identity. Browser store submissions
   remain separate.

## Common baseline

- Node **24.21.0**, frozen lockfile installs, full action SHA pins with version comments.
- Checkout **7.0.1**, setup-node **7.1.0**, upload-artifact **7.0.2**, Release Please
  action **5.0.0** / library **17.6.0**, Docker setup-buildx **4.4.1**, login
  **4.6.0**, build-push **7.4.0**, OpenTofu setup **2.0.2** / CLI **1.12.6** where used.
- Read-only default tokens, job-scoped writes/OIDC, nonpersistent checkout
  credentials and independent immutable publication source identities.
- Shared `Promotion Admission`, `Website` and `CI Gate` names; source evidence
  requires every stack-specific job listed by the release policy.
- Development PRs classify dependency families and strictly require selected jobs;
  full source push/manual evidence qualifies frozen promotion reuse. Unknown diffs
  select all; malformed/missing selected results never count as successful skips.
- Grove's `CI Gate` also requires successful documentation validation on every CI run,
  including docs-only PRs and source-file deletions. Documentation is a mandatory
  control dependency, not a selectable runtime lane.
- Browser/Next cache saves are limited to successful non-PR protected-ref runs.
  Common action pins, checkout credentials and bounded read/bootstrap behavior
  are enforced by `scripts/ci` contracts shared across the four repositories.
- CI cancels superseded PR runs only. Release/selection/deployment operations
  serialize without cancellation. Every job has a timeout.
- The checksum-verified actionlint **1.7.12** launcher validates workflows, with
  Grove's narrowly validated native-queue compatibility adapter described above.
- Artifact preflight → publication → service rollout; immutable digest reuse,
  strict registry integrity, retained source/tag/digest evidence, readiness checks.
- Protected PRs, strict `CI Gate`, resolved conversations and frozen refs.
  Auto-merge grants no bypass.

## Stack-specific choices

- Burrow/Grove: `pnpm/action-setup` **6.1.0** supports their pnpm 10 manifests.
  Fern: `pnpm/setup` **3.1.1** requires pnpm 11+ and installs its pinned runtime.
- Burrow: Go/GoReleaser and real HTTPS tunnel checks. Grove: PostgreSQL/RLS, packed
  agent clients and API/worker readiness. Fern: Flutter/Android, Apple iOS tests,
  provider/migration acceptance and owner App Review.
- Burrow/Grove: `GITHUB_TOKEN` with explicit generated-PR CI dispatch. Fern: its
  dedicated release credential supports Apple-triggered source automation.
- Burrow/Grove: protected-push/PR validation on GitHub runners. Fern: classified
  PR/merge-group CI, complete exact-tag dispatch, Blacksmith sizing and coverage.
- Grove CI and Deploy use ONNX Runtime's bundled CPU binaries, matching the
  production container and avoiding optional CUDA downloads on fresh runners.

The workflow files contain authoritative SHA pins and job details.

### Grove container qualification

Website paths select `Container Build` as well as website build/browser and quality
checks. This includes website configuration, public assets and deleted inputs;
package manifests remain a full-validation fallback. The gate requires successful
selected container qualification, never an intentional skip.

Only a validated website-only selection narrows `Container Build` to the standalone
website runtime. Mixed, shared, unknown and full push/manual source selections keep
the complete API, MCP, website and LanguageTool checks. Scope comes from the existing
job selection, not a separate path map. Website images retain their shared API build
stage; narrowing does not remove that prerequisite or change production publication.

`bash scripts/testing/verify-images.sh website` builds and exercises that runtime
with the existing non-root, read-only, network-isolated readiness, home/static-asset
and release-identity probes. Without arguments, the harness still qualifies API,
MCP and website; LanguageTool has its separate rehearsal. Invalid or duplicate
targets fail before Docker effects, and fixture images are removed after checks.
Cleanup includes tags exported by failed builds, attempts each image independently
and preserves the original build or probe failure if discovery or removal also
fails. An image is considered absent only after a successful empty Docker listing;
failed discovery fails qualification rather than silently skipping cleanup.
`scripts/ci/image-selection.test.mjs` verifies selection, real diff handling,
workflow wiring and shell dispatch/cleanup. Synthetic dispatch tests do not replace
actual container runtime qualification or establish production readiness.

## Dependency security resolution

Scoped pnpm overrides select `minimatch` 11.0.10 for affected 7–11.0.7 consumers,
`glob` 14.0.6 for affected 9–14.0.5 consumers, `cross-spawn` 7.1.0 for affected
7.x consumers, and `brace-expansion` 5.0.12 for
affected 4.x/5.x consumers. Safe legacy majors keep their existing API. Parent
ranges currently prevent Dependabot from resolving these fixes on its own.
Builds use esbuild 0.28.2; TypeScript runners use tsx 4.23.15 and esbuild 0.28.x.

`ws` 8.x consumers resolve to 8.23.1, including bounded automatic pong responses.
PostHog's declared DOMPurify dependency resolves to 3.5.1. The 3.4.18 advisory
backport still reconstructs a nested-form expression; use the complete upstream
string-input fix. The template-safety
regression uses the installed sanitizer in real Chromium/WebKit DOMs and checks
that reparsing cannot reconstruct removed template expressions. It does not execute
a template engine or claim this advisory was reachable in Grove.
`tar` resolves to 7.5.24 for its non-finite PAX-size backport only. Other tar
advisories remain unresolved: their v8 fixes remove Node stream APIs used by the
installed ONNX, pacote and node-gyp consumers. Do not force v8, suppress advisories
or treat the scoped gate as a clean audit. A full repair needs compatible upstream
consumer migrations and fresh install, native-runtime and archive qualification.

Workspace overrides apply to this repository's installs and bundled code, not to
dependencies installed separately from a published package. The OpenCode plugin
bundles the used runtime of its pinned SDK and has no consumer runtime dependencies;
SDK and Zod declarations are build-only. This avoids reinstalling the SDK's broader,
unpatched transitive graph in the user's host. Artifact tests install the actual
tarball offline with an empty cache, require no transitive consumer dependencies,
check included SDK license notices and exercise setup, skills and private-session
hooks. Pinned native hosts separately verify loader/runtime compatibility. Continue auditing installed
artifacts as well as the workspace; bundling is not a clean-audit claim for other
products or proof of live-host acceptance.

TypeScript Quality runs `scripts/dependencies/*.test.mjs` after frozen dependency
installation. The security gate parses YAML and SemVer for every locked copy,
including quoted keys, prereleases and siblings; unverifiable versions fail.
Regression fixtures execute the actual gate, while runtime cases resolve the
installed consumers rather than independent test copies. Promotion Admission
remains dependency-free. This gate covers the named advisory ranges, not a clean bill
of health for every dependency: continue running `pnpm audit` and reviewing its
separate findings. Remove overrides only after upstream ranges resolve safely
and frozen installation, builds, packed artifacts and agent-host tests pass.
Roll back matching manifests/lockfile together and record renewed exposure.

## Hardening status

The [historical Grove review](archive/README.md) and
[shared review](https://github.com/bramble-labs/website/pull/38) record the original
investigation. Current source CI uses GitHub Ubuntu for
website/Burrow/Grove and Blacksmith for Fern. The owner explicitly retained runner
placement, superseding the older vendor-reallocation proposal. Selected PR gates,
authenticated promotion reuse and protected caches retain independent full source
validation and frozen artifacts.

Rollout rechecks provider configuration and deployment identity before writes and
requires the actual active generation plus both component digests before success.
The pre-write readback compares active, pending and in-progress deployment IDs and
phases. Completion rejects a pending successor even when the requested generation
is still active. `tests/digitalocean.test.mjs` exercises both boundaries through
the provider CLI with synthetic transport.
These fences are not atomic provider locks or automatic rollback. Automatic
last-good recovery, desired-state reconciliation, alerts and hosted failure/drain
drills remain unqualified; use the explicit [operator recovery](deploy.md).

Grove CI calls the reusable `documentation.yml` checker with a read-only token. Ordinary
development/production PRs and pushes have one documentation invocation through CI;
there is no separate path-filtered required check that can remain absent. Standalone
documentation events cover relevant stacked PRs outside those base branches and
manual checks. They do not authorize publication or replace source/provenance checks.

`scripts/ci/documentation-gate.test.mjs` verifies docs-only gate failure, the actual
gate CLI, reusable-workflow wiring and nonduplicated standalone triggers. Existing
parser tests still verify files, images and anchors; a successful link check does
not establish that the prose or deployed behavior is correct.

## Grove feature-stack admission

Same-repository PRs targeting `feat/`, `feature/`, `fix/`, `docs/` or `perf/`
branches are ordinary source CI. `Promotion Admission` does not interpret them
as production candidates. Configured downstream branches, `promote/` heads,
explicit promotion dispatches, foreign repositories and unknown target names
retain the existing frozen-candidate validation. A passing feature-stack run
does not authorize publication or deployment.

Ordinary workflow triggers still select development/production; explicitly dispatch
source CI for stacked heads as needed. Retarget to development after the parent
merges and verify integration checks again.
