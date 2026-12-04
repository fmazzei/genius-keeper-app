#!/usr/bin/env bash
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
bash tools/entrega/oras.sh "$work"
oras="$work/oras"
"$oras" manifest fetch --registry-config "$work/auth" "$IMAGE_REPOSITORY@$DIGEST" > "$work/manifest"
[[ "sha256:$(sha256sum < "$work/manifest" | cut -d' ' -f1)" == "$DIGEST" ]]
config=$(jq -er '.config.digest | select(test("^sha256:[a-f0-9]{64}$"))' "$work/manifest")
"$oras" blob fetch --registry-config "$work/auth" "$IMAGE_REPOSITORY@$config" -o "$work/config"
[[ "sha256:$(sha256sum < "$work/config" | cut -d' ' -f1)" == "$config" ]]
jq -e --arg sha "$SOURCE_SHA" '.os=="linux" and .architecture=="amd64" and .config.Labels["org.opencontainers.image.revision"]==$sha' "$work/config" >/dev/null
