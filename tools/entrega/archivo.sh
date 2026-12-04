#!/usr/bin/env bash
# Intercambio privado de bytes. El depósito y sus políticas se validan en el alta.
set -euo pipefail
object="https://storage.googleapis.com/storage/v1/b/${BUCKET}/o/stage%2F${ARCHIVE_SHA}.tar"
auth=(-H "Authorization: Bearer $ACCESS_TOKEN")
work="$RUNNER_TEMP/imagen.tar"
case "$1" in
  guardar)
    # Un objeto ya existente es verificable por su SHA-256 en el trabajo de publicación.
    code=$(curl --silent --show-error --output "$RUNNER_TEMP/storage-response" --write-out '%{http_code}' \
      "${auth[@]}" -H 'Content-Type: application/x-tar' --data-binary "@$work" \
      "https://storage.googleapis.com/upload/storage/v1/b/$BUCKET/o?uploadType=media&ifGenerationMatch=0&name=stage%2F$ARCHIVE_SHA.tar")
    [[ "$code" == 200 || "$code" == 201 || "$code" == 412 ]]
    ;;
  recuperar)
    curl --fail --silent --show-error --retry 3 "${auth[@]}" "$object?alt=media" -o "$work"
    printf '%s  %s\n' "$ARCHIVE_SHA" "$work" | sha256sum --check
    ;;
  *) exit 2 ;;
esac
