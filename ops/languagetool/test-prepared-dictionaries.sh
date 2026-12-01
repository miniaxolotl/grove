#!/usr/bin/env bash
# Compile/run the real-engine invariant in Docker, without copying LT into host scratch.
set -euo pipefail
cd "$(dirname "$0")/../.."
image=${1:?Pass the checker image to test}
scratch=$(mktemp -d "${TMPDIR:-/tmp}/grove-lt-prepared.XXXXXXXX")
engine="grove-lt-prepared-engine:$$"
fixture="grove-lt-prepared-fixture:$$"
cleanup() {
  docker image rm "$fixture" "$engine" >/dev/null 2>&1 || true
  rm -rf -- "$scratch"
}
trap cleanup EXIT
docker tag "$image" "$engine"
cp ops/languagetool/startup-test/{PreparedDictionaryTest,DictionaryComparison,DictionaryBoundaryTest}.java "$scratch/"
cat > "$scratch/Dockerfile" <<'DOCKER'
ARG CHECKER_IMAGE=grove-lt-prepared-engine:fixture
FROM ${CHECKER_IMAGE} AS engine
FROM maven:3.9-eclipse-temurin-17@sha256:1a352420f7aba21f5ad08df31bab55f74c013fb491f1ae8ab1dd7ff9ed698584
COPY --from=engine /opt/lt/ /test/lt/
COPY PreparedDictionaryTest.java DictionaryComparison.java DictionaryBoundaryTest.java /source/
WORKDIR /test/lt
RUN javac -proc:none -cp '.:languagetool-server.jar:libs/*' -d /test/classes /source/*.java grove-runtime-source/GroveBuildDictionaries.java
RUN run_java() { run_classpath=$1; shift; java -Xms64m -Xmx1024m -XX:+UseSerialGC -XX:ActiveProcessorCount=1 \
       -Djna.nounpack=true -Djna.boot.library.path=/test/lt/native/com/sun/jna/linux-x86-64 \
       -Djna.library.path=/test/lt/native/linux-x86-64 \
       -cp "$run_classpath" "$@"; }; \
    classpath='/test/classes:.:languagetool-server.jar:libs/*'; \
    run_java "$classpath" org.languagetool.PreparedDictionaryTest \
    && for mode in missing corrupt truncated oversized metadata path engine unknown-key missing-index null-index trailing-index large-index duplicate-index; do \
         run_java "$classpath" org.languagetool.rules.spelling.morfologik.DictionaryBoundaryTest "$mode" || exit 1; \
       done \
    && run_java "libs/languagetool-core.jar:$classpath" org.languagetool.DictionaryComparison > /test/native.jsonl \
    && run_java "$classpath" org.languagetool.DictionaryComparison > /test/prepared.jsonl \
    && test "$(wc -l < /test/native.jsonl)" -eq 102 \
    && cmp /test/native.jsonl /test/prepared.jsonl \
    && echo 'All 102 cases across 13 locales match native rule IDs, offsets and ordered replacements.' \
    && run_java "$classpath" org.languagetool.rules.spelling.morfologik.GroveBuildDictionaries /test/rebuilt-a \
    && run_java "$classpath" org.languagetool.rules.spelling.morfologik.GroveBuildDictionaries /test/rebuilt-b \
    && diff -r grove-prepared-dictionaries /test/rebuilt-a \
    && diff -r /test/rebuilt-a /test/rebuilt-b \
    && echo 'All ten dictionary binaries and their index reproduce byte-for-byte in independent JVMs.'
DOCKER
docker build --network none --no-cache --build-arg "CHECKER_IMAGE=$engine" -t "$fixture" "$scratch"
