#!/usr/bin/env bash
set -euo pipefail
work=${1:?}
curl -fsSL --retry 2 https://github.com/oras-project/oras/releases/download/v1.3.0/oras_1.3.0_linux_amd64.tar.gz -o "$work/oras.tgz"
printf '%s  %s\n' 6cdc692f929100feb08aa8de584d02f7bcc30ec7d88bc2adc2054d782db57c64 "$work/oras.tgz" | sha256sum --check
tar -xzf "$work/oras.tgz" -C "$work" oras
host=${IMAGE_REPOSITORY%%/*}
printf '%s' "$ACCESS_TOKEN" | "$work/oras" login --registry-config "$work/auth" --username oauth2accesstoken --password-stdin "$host"
