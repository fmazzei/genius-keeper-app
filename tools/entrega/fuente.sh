#!/usr/bin/env bash
# The single unpublished candidate is reconstructed privately in the CI runner.
set -euo pipefail
source_dir=$1
if [[ "$SOURCE_SHA" == 4cc992e22306c22c059b53536d1dc25bf91b4eb5 ]]; then
  bundle=$(mktemp)
  trap 'rm -f -- "$bundle"' EXIT
  printf '%s' "${SOURCE_BUNDLE:?}" | base64 -d > "$bundle"
  git -C "$source_dir" bundle verify "$bundle" >/dev/null
  git -C "$source_dir" fetch --no-tags "$bundle" refs/heads/revision/origen-aprobacion
  [[ "$(git -C "$source_dir" rev-parse FETCH_HEAD)" == "$SOURCE_SHA" ]]
  git -C "$source_dir" checkout --quiet --detach "$SOURCE_SHA"
fi
[[ "$(git -C "$source_dir" rev-parse HEAD)" == "$SOURCE_SHA" ]]
