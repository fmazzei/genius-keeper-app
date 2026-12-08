#!/usr/bin/env bash
set -euo pipefail
bash tools/entrega/archivo.sh recuperar
bash tools/entrega/publicar-oci.sh
