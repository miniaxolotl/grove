# Local spelling data

These are separately licensed spelling assets, not an assertion of release-ready
regional grammar. See [NOTICES.txt](NOTICES.txt) and the licenses/source archives
in this directory. Grove code remains MIT. No build or runtime downloads data.

`manifest.json` pins every shipped compressed file, source archive and license by
SHA-256 and byte length. Dictionary entries also pin the decoded UTF-8 bytes. The
asset revision hashes the engine identifier followed by newline-separated
`file:sha256` entries in `files` then `binaries` manifest order. The build verifies
the pinned Harper and Hunspell binary inputs too. Both distributions package the same files
under `dictionaries/<revision>/`, including corresponding source and notices.
Runtime requests are fixed same-origin paths; compressed and decoded sizes and
hashes are checked before a dictionary enters WASM. Main page bundles contain no
dictionary or WASM bytes. A fresh web page still needs its first-party assets;
an installed extension carries the complete set offline.

## Recreate dictionary files

The `sources` entries identify pinned original URLs, hashes and archive members.
The French npm archive's `package/index.aff` and `package/index.dic` are source;
the other URLs identify raw AFF/DIC files. Original source is also available
locally: gzip-decode the runtime files, except for NZ where `sources/*.original.gz`
preserves the pre-conversion bytes. Do not modify licensed data without recording
the change and supplying the preferred form for further modification.

All originals already declare UTF-8 except NZ. Decode NZ using its declared
ISO8859-1 encoding, replace the AFF line `SET ISO8859-1` with `SET UTF-8`, and
encode as UTF-8. Preserve line endings and all other text. Compress with gzip,
level 9 and timestamp 0 (Python 3.12 `gzip.compress(data, compresslevel=9, mtime=0)`
was used for this import). Record both raw and compressed hashes in the manifest.
Other dictionaries are unmodified before deterministic gzip compression.

The older NZ data lacks macron forms. `en-NZ-supplement.json` supplies ten explicit
forms of six words, with references to the Te Ara glossary and NZ History's Māori
word list. It accepts exact NFC forms only in NZ English; it is neither a full
Māori dictionary nor blanket accent folding. French regions share the classique
data; German regions use the separate upstream DE/AT/CH data, including Swiss `ss`.

## Native source and replacement

The full Hunspell 1.6.2 archive, the original WASM build repository and the MIT
wrapper source are included under `sources/`. The build repository's Dockerfile,
`build/build.sh`, `build/preprocessor.js` and `.circleci/config.yml` describe the
compiler environment, preprocessing, exports and `ENVIRONMENT=web` build used by
the distributed native binary. The pinned native commit is listed in the notices.
Grove makes no native-code modifications. The package's browser map selects its
embedded browser binary; Node tests select the equivalent Node binary.

Only the self-contained native entry is imported. Version-scoped pnpm overrides
exclude the unused wrapper's Nanoid and loader dependencies, including the loader's
indirect vulnerable Nanoid dependency, from the production graph; bundle and
dependency tests enforce that boundary. Original wrapper source
remains in the source archive for provenance, not as an executable loader. Review
the overrides if the engine version or entry point changes; do not suppress audits.

To replace/relink the native engine, build modified native source with that recipe
and replace `hunspell-asm/dist/cjs/lib/{browser,node}/hunspell.js` in a local
dependency installation. Rebuild with `node scripts/build-web-proofing.mjs` and
`node scripts/build-browser-extension.mjs`; the editable Grove adapter is
`lib/shared/src/writing-hunspell.ts`. Do not copy the package's wrapper loader into
the bundle. Run the regional and packaged-worker tests with the replacement.
These scripts describe the original toolchain, not a claim that its historical
external compiler image has been reproduced on the current host.

## Maintenance and verification

Update sources deliberately, with license/source review, bounded real-engine
regional controls and browser-worker/CSP tests. Never fetch updates from drafts
or at request time. Run the `writing-assets`, `writing-spelling-locales` and
`writing-local-worker` tests, full writing regressions and artifact tests after
an update. Regional quality and private-checker qualification remain separate.
