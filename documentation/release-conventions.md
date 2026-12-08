# Release and contribution conventions

## One release structure

All five products use one root Release Please manifest and changelog, action
5.0.0 pinned by SHA, library/schema 17.6.0 and the upstream `node` strategy with
`versioning: always-bump-patch`. Root `package.json` and the manifest agree;
product-specific `extra-files` keep Go, Flutter and bundled package versions in sync.
Historical bootstrap SHAs, existing versions and published tags are preserved.

- Routine `fix`, `feat`/`feature`, `perf` and `revert` changes produce patch releases.
- Minor/major versions require a deliberate `Release-As: X.Y.Z` commit footer.
- Breaking `!`/`BREAKING CHANGE` commits block source automation until an explicit
  higher version is selected. Conflicting/malformed/non-increasing decisions fail.
- Docs/tests/chores/CI/refactoring alone do not create releases. An explicit release
  decision can be a separate reviewed `chore(release)` commit.
- Put the footer in the **actual merged commit**, including the squash message;
  a PR comment or an unmerged commit is not release intent.
- Tags and release names are plain `vX.Y.Z`, with no component prefix. Pre-1
  releases carry GitHub's prerelease flag without a semantic-version suffix.
- Release Please owns version/changelog updates. Do not hand-edit a feature's
  version, repeat bootstrap overrides, force tags or overwrite published artifacts.

Refresh pending release PRs created under the old policy through Source Release
before merging them. An old minor/major proposal cannot bypass the explicit
decision: publication checks the merged manifest against the released version.

Grove's one-time v1.11.16 → v1.11.19 history reconciliation is pinned to the
original source and decision commit IDs. It does not accept new conflicting
footers or change what Release Please tags. Do not move tags or rewrite merged
history to resolve a conflict.

Source Release runs only on protected `development`, serially without cancellation.
It checks release intent before invoking Release Please. Website/Burrow/Grove/InkByte use
job-scoped `GITHUB_TOKEN` plus explicit generated-PR CI dispatch. Fern retains its
dedicated release credential and manifest-format normalizer. Apple builds start
only on protected staging/production updates; source validation uses Linux/Android.

Since [June 2026](https://github.blog/changelog/2026-06-11-bot-created-pull-requests-can-run-workflows-if-approved/),
`GITHUB_TOKEN`-created/updated PRs can create approval-required native workflow runs.
Review and approve those runs in GitHub, then verify the actual PR checks. A green
independent dispatch does not clear that approval or make the PR mergeable.

PR branches do not need to be updated just because the base branch advanced.
All five repositories require a passing `CI Gate`, enable auto-merge and automatic
feature-branch deletion, disable rebase merging and enable Dependabot alerts/security
updates. Public repositories enable secret scanning/push protection. Private Fern
and Website scanning requires available GitHub Secret Protection entitlement.

## Names and PR delivery

| Item                 | Convention                                       | Example                             |
| -------------------- | ------------------------------------------------ | ----------------------------------- |
| Feature branch       | `type/scope-short-description`                   | `fix/ci-admission-retry`            |
| Commit               | `type(scope): imperative summary`                | `fix(ci): reject stale evidence`    |
| Feature PR title     | Same conventional form; concise and squash-ready | `feat(albums): add cover selection` |
| Generated release PR | Release Please-owned ref and title               | `chore(release): release 1.6.1`     |
| Source tag           | Immutable `vX.Y.Z`                               | `v1.6.1`                            |
| Promotion branch     | Immutable `promote/<target>/vX.Y.Z`              | `promote/production/v1.6.1`         |

Prefer `feat`, `fix`, `perf`, `docs`, `test`, `refactor`, `ci`, `build` and `chore`;
legacy `feature` remains recognized. Do not rename automation-owned release refs
or mix unrelated fixes into a commit. Target feature PRs at `development`; a
deliberately stacked PR names its real parent and gets explicit exact-head source
CI when ordinary trigger filters do not cover that base. Retarget/revalidate after
the parent merges.

Use worktrees under `~/Development/bramble-labs/worktrees/<project>` (a distinct
task suffix when that path is occupied). Keep `plan.md`, `notes.md`, `status.md`
under `~/Development/bramble-labs/plans/<project>`, outside Git. Assign PRs to
`miniaxolotl`, use one relevant label and keep descriptions focused on changes,
verification and remaining rollout requirements. Include screenshots only for
relevant visual changes: at most four previews per row, full evidence in
`documentation/`. Require current-head CI Gate, resolved conversations and no
conflicts; auto-merge grants no bypass. After confirmed merge, remove only the
clean stale task worktree. Automatic remote feature-head deletion is enabled;
core/frozen refs remain protected.

## Promotion is separate from source release

Grove: feature PR → development → coordinated Release Please PR/tag → automatically
prepared frozen production PR → production. Merge the production PR to deploy;
there is no manual tag-selection workflow or receipt/declaration PR. The intended
single ship decision is the Release Please merge for that exact release. Until
the [bot merge rehearsal](pipeline-conventions.md#bot-merge-rehearsal) succeeds,
automatic merging is preview-only: the production PR still needs its own merge.
Website/Burrow/InkByte retain deliberately selected frozen production PRs.
Fern additionally stages the candidate
and records exact server/native/TestFlight/provider/device acceptance before
production prepares the **same accepted build** for owner App Review.

Promotions use merge commits, preserve released tree identity and require
independent exact-source validation. A source tag, green PR or documentation change
does not authorize deployment, database/provider changes or store submission.
Secrets belong in Doppler and private ignored `secrets.md`, never PRs or artifacts.

Grove Source Release retries detect the exact tag even when Release Please already
created it in an earlier attempt. They reuse the frozen ref/PR, never move it.
Production publishes and deploys one coordinated release; selective and held
publication are not normal release modes. Historical recovery contracts remain
separate from this pipeline.

### npm publication and interrupted releases

Grove preflights all five package versions and archive integrities before publishing
any package. Immediately before **each** new npm publication, the common mutation
fence rechecks the repository, protected production context and current production
SHA. Supersession or unavailable authority stops further writes; it does not undo
already accepted packages. This check is not an atomic lock on the remote branch
or an in-flight npm request.

The five packages share a 25-minute publication window. After npm accepts each
tarball, Deploy waits for its exact integrity to appear before publishing the
next package. A missing version can use the remaining window; conflicting
bytes or a registry error stop publication immediately.

A retry first compares every package with its exact expected bytes, reuses matching
versions and publishes only missing ones. Lost acknowledgements require readback,
not overwrites or changed bytes under an existing version. Dry-run and verify-only
modes perform no publication and do not require a mutation fence. The isolated
`scripts/release/publish-cli.test.mjs` fixture exercises the actual publisher/packer
and guard with synthetic executables, including supersession between packages,
unavailable authority, conflicting bytes and lost-response replay; it never publishes
to a real registry.

### Release downloads

Protected production Deploy attaches the admitted source's Chrome, Edge and Firefox
ZIPs and updates an owned **Downloads** section after coordinated publication and
image verification. Browser packages remain unsigned local-install builds, not
store releases or proof that the compatible server is deployed. CLI and plugin
installation remains through npm and their supported integrations; raw package
tarballs are not additional downloads.

`packages.build.json`, `downloads.json` and `SHA256SUMS` retain build identity and
integrity. The uploader checks versions, ZIP inventories and hashes before writing,
reuses same-byte assets, rejects conflicts without overwriting, and reconciles an
uncertain upload before continuing. It preserves authored release notes and
unrelated assets; malformed owned-section markers stop the operation. Rerun the
same current Deploy after a partial failure, never move tags or use `--clobber`.

For the held v1.11.25 downloads, **Released browser download** is a separate,
owner-dispatched production workflow. It needs a later protected tooling promotion:
do not change the frozen release tree. After successful promotion and Deploy,
review one entry per eligible browser in `scripts/release/download-approval.json`:
`source`, `production`, `promotionPr`, `deployRun`, `sourceRun`, `artifactId`,
`releaseId`, `containerDigest`, `zipDigest` (`sha256:` prefix) and store evidence.
The next patch is calculated above the previous GitHub and pre-submission store
floors. Edge and Firefox already submitted that version from this exact artifact;
the reviewed store version and submitted ZIP digest must both match. Recheck
reservations before dispatch: a newer or different submission holds that browser.
Chrome has no confirmed reservation and is excluded.
The workflow attaches only the original Edge or Firefox ZIP to the existing
release's Assets list. It does not publish an all-browser index or change notes.
Record the direct asset URL and verified digest in a per-browser receipt after
readback; do not advance the coordinated downloads baseline for a partial set.
Artifact expiry, conflicting assets and uncertain provenance require reconciliation.

Verification lives in `scripts/release/release-policy.test.mjs` (real upstream
version/update fixtures), `release-intent.test.mjs` and `release-workflow.test.mjs`.
Use the upstream strategy rather than duplicating version calculations. Common
helpers/contracts stay identical across independently runnable repositories;
only repository identity, history, version-file mappings and the Fern token
handoff differ.
