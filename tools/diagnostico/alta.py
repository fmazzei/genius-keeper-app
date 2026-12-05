"""Alta administrativa repetible. No modifica políticas de cuentas de servicio."""
import argparse
import json
import os
import subprocess
from urllib.request import Request, urlopen

from confianza import AMBAS, ENTREGA

PROJECT = "geniuskeeper-36553"
NUMBER = "362565450545"
POOL = "lacteoca-mcp-release"
ENV = "lacteoca-mcp-diagnostico"
BRANCH = "ops/lacteoca-release"
ROLE = "lacteocaMcpDiagnostico"
PERMISSION = "logging.views.access"
MEMBER = (f"principalSet://iam.googleapis.com/projects/{NUMBER}/locations/global/"
          f"workloadIdentityPools/{POOL}/attribute.lacteoca_delivery/{ENV}")
FILTER = ('source("projects/geniuskeeper-36553") AND resource.type="cloud_run_revision" '
          'AND resource.labels.service_name="mcp-chatgpt" AND resource.labels.location="us-central1" '
          'AND (log_id("run.googleapis.com/requests") OR log_id("run.googleapis.com/stderr"))')
MAPPING = {"google.subject": "assertion.sub", "attribute.lacteoca_delivery": "assertion.environment"}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def g(*args):
    out = subprocess.check_output(["gcloud", "--project=" + PROJECT, "--quiet", "--format=json", *args])
    return json.loads(out or b"null")


def protections():
    def get(path):
        request = Request("https://api.github.com/repos/fmazzei/genius-keeper-app/" + path)
        token = os.environ.get("DIAG_GITHUB_TOKEN")
        if token:
            request.add_header("Authorization", "Bearer " + token)
        with urlopen(request, timeout=20) as response:
            return json.load(response)
    require(get("branches/ops%2Flacteoca-release")["protected"], "La rama debe estar protegida")
    rules = {r["type"] for r in get("rules/branches/ops%2Flacteoca-release")}
    require({"deletion", "non_fast_forward"} <= rules and bool({"update", "pull_request"} & rules),
            "Revisar las restricciones de la rama")
    path = "environments/" + ENV
    require(get(path)["deployment_branch_policy"] == {"custom_branch_policies": True, "protected_branches": False},
            "Restringir primero el entorno de diagnóstico en GitHub")
    policies = get(path + "/deployment-branch-policies")
    require(policies["total_count"] == 1 and [(p["type"], p["name"]) for p in policies["branch_policies"]]
            == [("branch", BRANCH)], "El entorno necesita la rama exacta de entrega")


def provider(flags):
    providers = g("iam", "workload-identity-pools", "providers", "list", *flags)
    require(len(providers) == 1 and providers[0]["name"].endswith("/providers/github-release"),
            "Revisar los proveedores del pool antes de confiar en el principal")
    p = g("iam", "workload-identity-pools", "providers", "describe", "github-release", *flags)
    require(p.get("state") == "ACTIVE" and not p.get("disabled") and p.get("attributeMapping") == MAPPING
            and p["oidc"].get("issuerUri") == "https://token.actions.githubusercontent.com"
            and not p["oidc"].get("allowedAudiences") and p["attributeCondition"] in (ENTREGA, AMBAS),
            "La confianza actual difiere de las dos configuraciones revisadas")
    return p["attributeCondition"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--aplicar", action="store_true")
    apply = parser.parse_args().aplicar
    if not apply:
        print("Vista:", ENV, "\nFiltro:", FILTER, "\nPermiso:", PERMISSION, "\nPrincipal:", MEMBER)
        return
    protections()
    require(str(g("projects", "describe", PROJECT)["projectNumber"]) == NUMBER, "Proyecto inesperado")
    flags = ["--location=global", "--workload-identity-pool=" + POOL]
    provider(flags)
    buckets = [b["name"] for b in g("logging", "buckets", "list")
               if b["name"].endswith("/buckets/_Default") and b.get("lifecycleState") == "ACTIVE"]
    require(len(buckets) == 1, "Ubicación de _Default indeterminada")
    location = buckets[0].split("/")[3]
    scope = ["--bucket=_Default", "--location=" + location]
    views = g("logging", "views", "list", *scope)
    if not any(v["name"].endswith("/views/" + ENV) for v in views):
        g("logging", "views", "create", ENV, *scope, "--log-filter=" + FILTER)
    view = g("logging", "views", "describe", ENV, *scope)
    require(view["filter"] == FILTER, "Revisar el filtro de la vista")
    role_name = f"projects/{PROJECT}/roles/{ROLE}"
    roles = g("iam", "roles", "list", "--show-deleted")
    if not any(r["name"] == role_name for r in roles):
        g("iam", "roles", "create", ROLE, "--title="+ROLE,
          "--stage=GA", "--permissions="+PERMISSION)
    role = g("iam", "roles", "describe", ROLE)
    require(role.get("includedPermissions") == [PERMISSION] and not role.get("deleted")
            and role.get("stage") == "GA", "El rol existente difiere del aprobado")
    def policy():
        bindings = g("logging", "views", "get-iam-policy", ENV, *scope).get("bindings", [])
        require(all(b["role"] == role_name and b["members"] == [MEMBER] and not b.get("condition")
                    for b in bindings), "Vínculos previos inesperados en la vista dedicada")
        return bindings
    if not policy():
        g("logging", "views", "add-iam-policy-binding", ENV, *scope,
          "--member=" + MEMBER, "--role=" + role_name, "--condition=None")
    require(bool(policy()), "Falta el vínculo de lectura")
    if provider(flags) == ENTREGA:
        g("iam", "workload-identity-pools", "providers", "update-oidc", "github-release",
          *flags, "--attribute-condition=" + AMBAS)
    require(provider(flags) == AMBAS, "La confianza no quedó activa")
    print("Alta verificada. Ubicación de la vista:", location)


if __name__ == "__main__":
    main()
