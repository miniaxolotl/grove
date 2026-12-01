#!/usr/bin/env bash
# Compare the production rule cache with the pinned native regional engines.
set -euo pipefail
cd "$(dirname "$0")/../.."
image=${1:?Pass the checker image to test}
builder=maven:3.9-eclipse-temurin-17@sha256:1a352420f7aba21f5ad08df31bab55f74c013fb491f1ae8ab1dd7ff9ed698584
scratch=$(mktemp -d "${TMPDIR:-/tmp}/grove-lt-rules.XXXXXXXX")
mkdir "$scratch/classes"
container=$(docker create --network none --entrypoint /bin/sh "$image")
cleanup() {
  docker rm -f "$container" >/dev/null
  rm -rf -- "$scratch"
}
trap cleanup EXIT
docker cp "$container:/opt/lt" "$scratch/lt"
docker run --rm --network none --read-only --memory 2g --memory-swap 2g --cpus 1 \
  --tmpfs /tmp:rw,nosuid,nodev,noexec,size=32m --user "$(id -u):$(id -g)" \
  -v "$PWD/ops/languagetool:/source:ro" -v "$scratch:/test:rw" \
  --workdir /test --entrypoint /bin/sh "$builder" -ec '
    javac --release 17 -proc:none -cp "/test/lt:/test/lt/languagetool-server.jar:/test/lt/libs/*" -d /test/classes /source/GroveSelectedRules.java /source/startup-test/SelectedRulesTest.java
    cd /test/lt
    java -Xms64m -Xmx1024m -XX:+UseSerialGC -XX:ActiveProcessorCount=1 -cp "/test/classes:/test/lt:/test/lt/languagetool-server.jar:/test/lt/libs/*" org.languagetool.SelectedRulesTest
  '
