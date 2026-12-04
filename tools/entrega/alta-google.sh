#!/usr/bin/env bash
# Emit the proposed admin commands. Mutations require --aplicar and completed preflight.
set -euo pipefail
project=geniuskeeper-36553
number=362565450545
region=us-central1
repo=mcp-chatgpt
pool=lacteoca-mcp-release
bucket=${BUCKET:-gk-mcp-stage-362565450545}
[[ $bucket =~ ^[a-z0-9][a-z0-9-]{2,61}[a-z0-9]$ ]]
mode=${1:---plan}
[[ $mode == --plan || $mode == --aplicar ]]
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
run() {
  if [[ $mode == --plan ]]; then printf '%q ' "$@"; printf '\n'; else "$@"; fi
}
g() { run gcloud --project="$project" --quiet "$@"; }
sa() { printf '%s@%s.iam.gserviceaccount.com' "$1" "$project"; }
member() { printf 'serviceAccount:%s' "$(sa "$1")"; }
role_id() { printf 'projects/%s/roles/%s' "$project" "$1"; }
# Existing resources must match exactly. Do not rewrite a role shared with another application.
role() {
  local id=$1 perms=$2
  if [[ $mode == --aplicar ]] && gcloud iam roles describe "$id" --project="$project" --format=json > "$tmp/role" 2>/dev/null; then
    jq -e --arg p "$perms" '.deleted != true and ((.includedPermissions|sort) == ($p|split(",")|sort))' "$tmp/role" >/dev/null
  else
    g iam roles create "$id" --title="$id" --permissions="$perms" --stage=GA
  fi
}
bind_repo() { g artifacts repositories add-iam-policy-binding "$repo" --location="$region" --member="$(member "$1")" --role="$2"; }
bind_project() { g projects add-iam-policy-binding "$project" --member="$(member "$1")" --role="$2" --condition=None; }
if [[ $mode == --aplicar ]]; then
  [[ "${ALTA_REVISADA:-}" == "$project" ]] || { echo "Completar la revisión administrativa descrita en la guía."; exit 1; }
  python3 "$(dirname "$0")/protecciones.py"
  [[ "$(gcloud projects describe "$project" --format='value(projectNumber)')" == "$number" ]]
  gcloud iam service-accounts describe "$(sa mcp-chatgpt-build)" --project="$project" >/dev/null
  gcloud iam service-accounts describe "$(sa mcp-chatgpt)" --project="$project" >/dev/null
fi
for account in mcp-chatgpt-stage mcp-chatgpt-deploy mcp-chatgpt-traffic; do
  if [[ $mode == --aplicar ]] && gcloud iam service-accounts describe "$(sa "$account")" --project="$project" --format=json > "$tmp/sa" 2>/dev/null; then
    jq -e '.disabled != true' "$tmp/sa" >/dev/null
  else
    g iam service-accounts create "$account" --display-name="$account"
  fi
done
condition="assertion.repository_id=='1035550668' && assertion.repository_owner_id=='219898578' && assertion.ref=='refs/heads/ops/lacteoca-release' && string(assertion.ref_protected)=='true' && assertion.ref_type=='branch' && assertion.workflow_ref=='fmazzei/genius-keeper-app/.github/workflows/lacteoca-mcp-release.yml@refs/heads/ops/lacteoca-release' && assertion.event_name=='push' && assertion.environment in ['lacteoca-mcp-stage','lacteoca-mcp-publish','lacteoca-mcp-deploy','lacteoca-mcp-produccion']"
mapping="google.subject=assertion.sub,attribute.lacteoca_delivery=assertion.environment"
if [[ $mode == --aplicar ]] && gcloud iam workload-identity-pools describe "$pool" --location=global --project="$project" --format=json > "$tmp/pool" 2>/dev/null; then
  jq -e '.state=="ACTIVE" and .disabled!=true' "$tmp/pool" >/dev/null
  gcloud iam workload-identity-pools providers list --workload-identity-pool="$pool" --location=global --project="$project" --format=json > "$tmp/providers"
  jq -e 'all(.[]; .name|endswith("/github-release"))' "$tmp/providers" >/dev/null
else
  g iam workload-identity-pools create "$pool" --location=global --display-name="Lacteoca MCP Release"
fi
flags=(--workload-identity-pool="$pool" --location=global)
if [[ $mode == --aplicar ]] && gcloud iam workload-identity-pools providers describe github-release "${flags[@]}" --project="$project" --format=json > "$tmp/provider" 2>/dev/null; then
  jq -e --arg c "$condition" '.state=="ACTIVE" and .disabled!=true and .oidc.issuerUri=="https://token.actions.githubusercontent.com" and ((.oidc.allowedAudiences//[])|length)==0 and .attributeCondition==$c and .attributeMapping=={"google.subject":"assertion.sub","attribute.lacteoca_delivery":"assertion.environment"}' "$tmp/provider" >/dev/null
else
  g iam workload-identity-pools providers create-oidc github-release "${flags[@]}" --issuer-uri=https://token.actions.githubusercontent.com --attribute-mapping="$mapping" --attribute-condition="$condition"
fi
# Existing bucket must be dedicated, private, have the exact short-lived lifecycle and belong to this project.
uri="gs://$bucket"
life='{"rule":[{"action":{"type":"Delete"},"condition":{"age":3,"matchesPrefix":["stage/"]}}]}'
printf '%s\n' "$life" > "$tmp/lifecycle.json"
if [[ $mode == --aplicar ]] && gcloud storage buckets describe "$uri" --raw --format=json > "$tmp/bucket" 2>/dev/null; then
  jq -e --arg number "$number" --argjson life "$life" '(.projectNumber|tostring)==$number and .location=="US-CENTRAL1" and .storageClass=="STANDARD" and .iamConfiguration.publicAccessPrevention=="enforced" and .iamConfiguration.uniformBucketLevelAccess.enabled and ((.softDeletePolicy.retentionDurationSeconds//0)|tonumber)==0 and .versioning.enabled!=true and .retentionPolicy==null and .lifecycle==$life' "$tmp/bucket" >/dev/null
else
  g storage buckets create "$uri" --location="$region" --default-storage-class=STANDARD --uniform-bucket-level-access --public-access-prevention --soft-delete-duration=0s
  g storage buckets update "$uri" --lifecycle-file="$tmp/lifecycle.json"
fi
role lacteocaStageCreate storage.objects.create
role lacteocaStageRead storage.objects.get
role lacteocaReleaseRepoPolicy artifactregistry.repositories.getIamPolicy
role lacteocaReleaseProjectPolicy resourcemanager.projects.getIamPolicy
role lacteocaRunService run.services.get,run.services.getIamPolicy,run.services.update
role lacteocaRunRevision run.revisions.get
prefix="expression=resource.name.startsWith('projects/_/buckets/$bucket/objects/stage/'),title=LacteocaStage"
for pair in 'mcp-chatgpt-stage lacteocaStageCreate' 'mcp-chatgpt-build lacteocaStageRead'; do
  read -r account id <<< "$pair"
  g storage buckets add-iam-policy-binding "$uri" --member="$(member "$account")" --role="$(role_id "$id")" --condition="$prefix"
done
# The publisher already has Artifact Registry Writer on this specific repository.
bind_repo mcp-chatgpt-build "$(role_id lacteocaReleaseRepoPolicy)"
bind_project mcp-chatgpt-build "$(role_id lacteocaReleaseProjectPolicy)"
for account in mcp-chatgpt-deploy mcp-chatgpt-traffic; do
  bind_repo "$account" roles/artifactregistry.reader
  g run services add-iam-policy-binding "$repo" --region="$region" --member="$(member "$account")" --role="$(role_id lacteocaRunService)"
done
# Revision reads for deployment inherit the policy of this service.
g run services add-iam-policy-binding "$repo" --region="$region" --member="$(member mcp-chatgpt-deploy)" --role="$(role_id lacteocaRunRevision)" --condition=None
g projects add-iam-policy-binding "$project" --member="$(member mcp-chatgpt-traffic)" --role="$(role_id lacteocaRunRevision)" \
  --condition="expression=resource.name.startsWith('projects/$project/locations/$region/services/$repo/revisions/') || resource.name.startsWith('projects/$number/locations/$region/services/$repo/revisions/'),title=LacteocaRevision"
g iam service-accounts add-iam-policy-binding "$(sa mcp-chatgpt)" --member="$(member mcp-chatgpt-deploy)" --role=roles/iam.serviceAccountUser
for pair in 'stage stage' 'publish build' 'deploy deploy' 'produccion traffic'; do
  read -r environment suffix <<< "$pair"
  principal="principalSet://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/$pool/attribute.lacteoca_delivery/lacteoca-mcp-$environment"
  g iam service-accounts add-iam-policy-binding "$(sa "mcp-chatgpt-$suffix")" --member="$principal" --role=roles/iam.workloadIdentityUser
done
