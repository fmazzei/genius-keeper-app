#!/usr/bin/env bash
set -euo pipefail
bash tools/entrega/archivo.sh recuperar
archive="$RUNNER_TEMP/imagen.tar"
python3 tools/entrega/oci.py "$archive" "$SOURCE_SHA" "$DIGEST"
repo="https://artifactregistry.googleapis.com/v1/projects/$PROJECT/locations/$REGION/repositories/$SERVICE"
curl -fsS -H "Authorization: Bearer $ACCESS_TOKEN" "$repo" |
  jq -e '.format=="DOCKER" and .vulnerabilityScanningConfig.enablementConfig=="DISABLED" and .vulnerabilityScanningConfig.enablementState=="SCANNING_DISABLED"' >/dev/null
# Check direct grants at the repository and project; inherited grants are reviewed during enrolment.
for url in "$repo:getIamPolicy" "https://cloudresourcemanager.googleapis.com/v1/projects/$PROJECT:getIamPolicy"; do
  args=()
  if [[ "$url" == *cloudresourcemanager* ]]; then args=(-X POST -H 'Content-Type: application/json' -d '{}'); fi
  curl -fsS "${args[@]}" -H "Authorization: Bearer $ACCESS_TOKEN" "$url" |
    jq -e 'all(.bindings[]?.members[]?; . != "allUsers" and . != "allAuthenticatedUsers")' >/dev/null
done
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
bash tools/entrega/oras.sh "$work"
"$work/oras" cp --from-oci-layout --to-registry-config "$work/auth" "$archive@$DIGEST" "$IMAGE_REPOSITORY@$DIGEST"
[[ "$("$work/oras" resolve --registry-config "$work/auth" "$IMAGE_REPOSITORY@$DIGEST")" == "$DIGEST" ]]

printf 'Imagen privada verificada `%s@%s`\n' "$IMAGE_REPOSITORY" "$DIGEST" >> "$GITHUB_STEP_SUMMARY"
