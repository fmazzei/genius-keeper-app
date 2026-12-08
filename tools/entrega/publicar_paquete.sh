#!/usr/bin/env bash
set -euo pipefail
bash tools/entrega/archivo.sh recuperar
d=$(mktemp -d)
trap 'rm -rf -- "$d"' EXIT
mv "$RUNNER_TEMP/imagen.tar" "$d/complemento.tar"
bash tools/entrega/oras.sh "$d"
base=sha256:bfff097860080a54dae466ccff68a09a21ccfc41380a4f068de051daf4b7b883
"$d/oras" cp --from-registry-config "$d/auth" --to-oci-layout "$IMAGE_REPOSITORY@$base" "$d/base:verificada"
python3 tools/entrega/paquete_oci.py "$d/base" "$d/complemento.tar" "$RUNNER_TEMP/imagen.tar"
bash tools/entrega/publicar-oci.sh
