#!/usr/bin/env bash
# Local/CI runtime qualification. Never publishes or contacts a live application.
set -euo pipefail
cd "$(dirname "$0")/../.."
components=("$@")
if (( $# == 0 )); then components=(api mcp website); fi
# Validate the entire request before building or removing any Docker image.
seen=" "
for component in "${components[@]}"; do
  case "$component" in
    api|mcp|website) ;;
    *) echo 'Unknown runtime target' >&2; exit 1 ;;
  esac
  if [[ "$seen" == *" $component "* ]]; then
    echo 'Duplicate runtime target' >&2; exit 1
  fi
  seen+="$component "
done
prefix="grove-runtime-fixture-$$"
images=()
cleanup() {
  local status=$? failed=0 image existing
  for image in "${images[@]}"; do
    # A failed build can already have exported its tag. Earlier failures may
    # leave no image. A successful empty listing means absent; a Docker error
    # does not prove absence and must not silently pass cleanup.
    if existing=$(docker image ls --quiet --filter "reference=$image"); then
      if [[ -n "$existing" ]]; then
        docker image rm "$image" >/dev/null || failed=1
      fi
    else
      echo 'Unable to verify fixture image cleanup' >&2
      failed=1
    fi
  done
  if (( status != 0 )); then return "$status"; fi
  return "$failed"
}
trap cleanup EXIT
for component in "${components[@]}"; do
  image="$prefix-$component:local"
  images+=("$image")
  docker build --platform linux/amd64 --target "$component" --tag "$image" \
    --build-arg SITE_URL=https://grovenote.app \
    --build-arg NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_Y2xlcmstaXNvbGF0aW9uLmNsZXJrLmFjY291bnRzLmRldiQ= .
  node scripts/testing/container-images.mjs "$component" "$image"
done
