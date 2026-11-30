# Regional writing qualification — 30 November 2026

## Scope

Local Linux/amd64 qualification of `feat/writing-languages-regions`, with source
and this evidence committed together. Node 24.21.0, pnpm 10.33.0, Harper 3.2.0,
bundled Hunspell WASM/dictionaries pinned by the
[asset manifest](../../lib/shared/data/writing/manifest.json), and LanguageTool 6.8.
Only synthetic text, identities and disposable services were used. This is not a
production rollout or a general language-accuracy benchmark.

| Locales                       | Local coverage                              | Reviewed private profile                                            |
| ----------------------------- | ------------------------------------------- | ------------------------------------------------------------------- |
| en-US / en-CA / en-GB / en-AU | Harper spelling and basic grammar           | Native regional spelling plus six reviewed English grammar IDs      |
| en-NZ / en-ZA                 | Bundled regional spelling; no local grammar | Native regional spelling plus the same reviewed English grammar IDs |
| fr-FR / fr-CA / fr-BE / fr-CH | Shared French spelling; no local grammar    | `FR_SPELLING_RULE`, `ILS_ONT`                                       |
| de-DE / de-AT / de-CH         | Regional spelling; no local grammar         | Native regional speller, `DE_AGREEMENT`                             |

Private French excludes `DOUBLER_UNE_CLASSE`, including in regions that disable it
upstream. Swiss data preserves the regional `ss` convention; no global source-text
normalization is performed. India and Ireland remain unselectable because the
pinned private engine has no separate registered region; neither is silently
aliased to British English. French regional selection does not claim four
independent dictionaries or exhaustive regional vocabulary.

## Browser and preference evidence

- The writing regression suite passes 200 cases covering native regional forms,
  compounds/Swiss orthography, exact brands, personal words, integrity failures,
  serialized workers and stale-reply fencing. These are curated controls, not a
  held-out regional accuracy estimate.
- Installed Chrome/Edge package journeys and self-only-CSP web/extension worker
  checks exercise real browser messaging and bundled engines. Edge-package tests
  run in Chromium, not a physical branded Edge installation.
- Native Firefox 160.0 temporarily installs the actual Firefox ZIP in an isolated
  profile. All thirteen regional spelling selections correct their synthetic typo
  offline, including Swiss `Straße` → `Strasse`. Separate enhanced consent, native
  sidebar and capture/search/reader paths use synthetic HTTP/auth responses.
- The integrated website run passes 72 cases, including French enhanced-only grammar,
  exact Apply/Undo, migration confirmation, concurrent tabs, opt-out/word restoration,
  blocked persistence, product copy/discovery and 1440/390/320px controls. Captures
  were refreshed after integrating the current base and accurately label the dark
  system preference.
- Web and extension preferences remain independent. Format-2 migration retains
  English keys and deletion tombstones. Older loaded web tabs require explicit
  retirement confirmation; cooperating tabs use Web Locks. Failed persistence or
  lock acquisition retains honest tab-local choices, not a claimed durable save.

The [web gallery](../design/screenshots/webapp-writing/README.md#languages-and-regions--30-november-2026)
contains reviewed synthetic controls and guest-result crops. No real note appears.

## Capacity and privacy method

The owner approved **2 GiB container / 1 GiB Java heap in source**, not a paid resize
or deployment. A smaller heap exhausted memory with regional spellers. The runtime
retains one admitted check, no executor draft queue, a 2.5-second API timeout,
10-second engine limit, no added swap, read-only root and 32 MiB noexec temporary
storage. Only fixed synthetic initialization runs before readiness, within the
joined startup bound; user text never bypasses the interactive deadline.

`ops/languagetool/verify.sh` builds the real image and tests English load, all
thirteen regional spelling/grammar profiles, restart, native Swiss correction,
malformed/oversized requests, busy admission and disconnect. The deterministic
startup fixture checks transient recovery and permanent/final-region failure.
The separate fresh-JVM stress check constrains CPU to 0.25 with the same memory
and privacy restrictions. Output suppression stays enabled in the shipping image.

The complete rehearsal passed, including cold regional readiness at 0.25 CPU
within the existing 240-second health window. At one CPU, 300 English checks
returned complete successful responses (combined p95 **93.5 ms**). The 117
regional/profile checks had p95/max **112.4/317.0 ms** before restart and
**166.0/307.3 ms** after restart, under the 2,500 ms client deadline. Recorded
cgroup peak was **1,271,541,760 bytes**; process high-water RSS was **1,254,772 KiB**.
The native Swiss probe initialized in one attempt and passed warm checks. Malformed
input, busy admission, disconnect, zero output, no writable-layer changes and
temporary-storage marker checks passed. These short synthetic runs do not predict
provider latency, prolonged load or first-use behavior on untested machines.

The [operator guide](languagetool-operations.md) owns current configuration, source
retention and rollout approval. An existing undersized or unknown provider size
is rejected during regional image replacement rather than silently resized.

## Limits requiring separate acceptance

No held-out, competent-speaker-reviewed accuracy result, physical phone/tablet or
branded Edge result, other CPU architecture, hosted checker/ingress privacy,
provider capacity, production deployment or paid-resource acceptance is claimed.
Deterministic corrections and source attribution do not establish universal grammar
quality. AI sentence tools remain English-only; language selection grants no
permission to transmit paragraphs or start paid work.
