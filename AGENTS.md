# Grove agent guidance

## Layout and verification

Grove is a memory API/worker with a Next.js website and prebuilt CLI, OpenCode,
Claude and Codex integrations. Shared code lives under `lib/`; the server is
`packages/api`, CLI/MCP under `packages/mcp`, and website under `packages/website`.
Use pnpm 10.33 and Node 24. Preserve package paths and user worktrees.

For UI work, read [DESIGN.md](DESIGN.md) for design tokens, visual scope and
component owners. It complements the product-copy and feature contracts below;
update it with the owning styles when shared design rules change.

Read `~/Development/bramble-labs/plans/README.md`, Grove's active `plan.md`,
`notes.md` and `status.md` under `~/Development/bramble-labs/plans/grove/`, related
tickets and `documentation/delivery.md` before work. Use a clean worktree under
`~/Development/bramble-labs/worktrees/`; do not take over another workstream's
checkout. Keep local execution plans outside source and update status as work
progresses. Create minimally labelled PRs assigned to `miniaxolotl`. After a PR
is merged, remove only its stale clean worktree, preserving unrelated user work.

Run `pnpm lint`, `pnpm check-types`, `pnpm build`, `pnpm test:artifacts` and the
relevant tests. `documentation/development/testing.md` describes disposable
PostgreSQL/RLS and browser verification. Release changes also require
`node --test scripts/release/*.test.mjs` and workflow lint. Never weaken tenant
isolation, delete retained provider data or reset an existing database to pass CI.

Documentation is a concise source of current contracts, not a task log. Follow
`documentation/development/documentation.md`: edit the owning topic's behavior,
rollout and verification together. Do not append routine feature summaries to
`delivery.md`, `deploy.md` or `development/testing.md`. Keep exact-head checks in
the PR and local plans outside Git; preserve dated evidence separately. Run
`pnpm test:docs` after documentation changes. Only change indexes/shared guides
when navigation or the shared process actually changes.

## User-facing language

Follow `documentation/development/product-copy.md` for all user-facing messages.
Keep toasts, alerts, status text and labels short, plain and useful: show what
happened and the next action, not how the system works. Put optional technical
detail behind a disclosure or in operator documentation. Do not hide uncertainty,
privacy consequences or essential warnings to make a message shorter. Review the
rendered copy on narrow screens; simplify it before shrinking or truncating it.
Remove narration that repeats a control, heading or result; do not preserve it in
new tooltips or disclosures. Use the guide's terminology and state/action wording,
and keep target/count context in shortened accessible names. Never route or branch
on display text: reuse domain identities or add missing semantic string enums to
`@lib/shared`. Verify affected behavior with alternate labels and safe error cases.

## Release contract

- Follow `documentation/release-conventions.md` for the shared patch-first policy:
  routine features/fixes bump patch; minor/major and breaking changes need an
  explicit higher `Release-As: X.Y.Z` decision in actual merged history. Use
  upstream/common helpers instead of duplicate version logic; retain current runners.
- Branches use `type/scope-short-description`; commits and concise PR titles use
  `type(scope): imperative summary`. Parent-workspace plans/<project> holds plan.md,
  notes.md and status.md outside Git; task worktrees live in worktrees/<project>.
  Relevant screenshots belong in documentation with max four PR previews per row.
  Remove only clean stale task worktrees after confirmed merge; preserve other stacks.
- Feature PR → protected `development` → Release Please → automatically prepared
  frozen `promote/production/vX.Y.Z` PR →
  protected `production`. Promotion uses a merge commit. No direct protected-branch
  pushes, forced candidates, moved tags or automatic moving-head promotion.
- Release Please owns one product version, root changelog, all five shipped
  package versions and native/marketplace pins. Shared CLI/library changes must
  release every bundled consumer together. Historical component changelogs/tags
  are retained; the first coordinated release converged at 1.2.0.
- Development performs CI and Release Please only. Production publishes npm and
  images, deploys API/worker and builds the Vercel site. Existing preview resources
  need an explicit separate retirement decision.
- `CI Gate` validates the full job inventory and requires classification, admission
  and every selected job; unselected jobs must be skipped. Push/manual source CI
  remains full. Frozen selection requires independent exact
  source CI, Release Please provenance, matching trees and successful Source Release
  run evidence (legacy selections retain their original operator evidence).
  `GITHUB_TOKEN` automation explicitly dispatches generated-PR CI; no PAT is used.
- Check every package's registry integrity and provider configuration before
  publication. Missing DigitalOcean configuration is an error. Deploy the admitted
  source image by digest, never infer source identity from the production merge SHA.
- Auto-merge waits for strict required CI and resolved conversations. It is not
  a bypass. Retry partial releases without overwriting published versions.
- Follow `documentation/deploy.md`; schema migrations are explicit, forward-only
  owner operations before incompatible rollout. Keep secrets out of source/plans.
