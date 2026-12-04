#!/usr/bin/env bash
# Private CMS file, approved archive, one-time recipient certificate and private key.
set -euo pipefail
umask 077
[[ -s $1 ]]
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
openssl cms -decrypt -binary -inform DER -in "$1" -recip "$3" -inkey "$4" -out "$work/sesion"
sha=d827953d2cd57daa0c4bc113c551309300956b892075730fe3ef7b970852f6cf
python3 "$(dirname "$0")/subir.py" "$2" "$sha" "${BUCKET:?}" "stage/$sha.tar" "$work/sesion"
