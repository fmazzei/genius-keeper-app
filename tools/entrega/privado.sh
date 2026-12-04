#!/usr/bin/env bash
# Untrusted test output, registry diagnostics and responses stay off the Actions log.
set -eu
if ! "$@" >/dev/null 2>&1; then
  echo 'La comprobación privada no se completó.' >&2
  exit 1
fi
