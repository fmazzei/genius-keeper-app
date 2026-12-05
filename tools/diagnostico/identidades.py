"""Compara identidades sin exportar correos, políticas IAM ni registros."""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import hmac
import json
import os
from pathlib import Path
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from urllib.parse import urlencode

from consultar import PROJECT, REQUEST, seal
from confianza import AMBAS, ENTREGA

POLICY = "https://cloudresourcemanager.googleapis.com/v1/" + PROJECT + ":getIamPolicy"
LOGS = "https://logging.googleapis.com/v2/entries:list"
RELEASE = ".github/lacteoca-mcp-release.json"


def post(url, body):
    req = Request(url, data=None if body is None else json.dumps(body).encode(), headers={
        "Content-Type":"application/json", "Authorization":"Bearer " + os.environ["IAM_READ_TOKEN"]})
    with urlopen(req, timeout=20) as response:
        return json.load(response)


def identity(key, value):
    return hmac.new(key, value.lower().encode(), sha256).hexdigest()


def report(call=post):
    key = os.urandom(32)
    policy = call(POLICY, {"options":{"requestedPolicyVersion":3}})
    owners = []
    for binding in policy.get("bindings", []):
        if binding.get("role") == "roles/owner":
            owners.extend({"id":identity(key, m[5:]), "condicional":"condition" in binding}
                          for m in binding.get("members", []) if m.startswith("user:"))
    result = {"comparacion":key.hex(), "propietarios_directos":owners, "eventos":[]}
    result["usuarios_roles"] = [
        {"id":identity(key, m[5:]), "rol":b["role"], "condicional":"condition" in b}
        for b in policy.get("bindings", []) for m in b.get("members", []) if m.startswith("user:")
    ]
    known_accounts = ("mcp-chatgpt-stage", "mcp-chatgpt-build", "mcp-chatgpt-deploy",
                      "mcp-chatgpt-traffic", "mcp-chatgpt-inventory", "mcp-chatgpt")
    result["roles_proyecto"] = {
        account: [b["role"] for b in policy.get("bindings", []) if
                  f"serviceAccount:{account}@geniuskeeper-36553.iam.gserviceaccount.com" in b.get("members", [])]
        for account in known_accounts
    }
    since = (datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ")
    body = {"resourceNames":[PROJECT], "pageSize":50, "orderBy":"timestamp desc",
            "filter":(f'timestamp >= "{since}" AND log_id("cloudaudit.googleapis.com/activity") '
                      'AND protoPayload.serviceName="iam.googleapis.com" '
                      'AND protoPayload.methodName:"WorkloadIdentityPoolProvider" '
                      'AND protoPayload.resourceName:"/workloadIdentityPools/lacteoca-mcp-release"')}
    fields = "entries(timestamp,protoPayload),nextPageToken"
    result["ambitos"] = {}
    for label, resource in [("proyecto", PROJECT),
                            ("vista_required_global", PROJECT+"/locations/global/buckets/_Required/views/_AllLogs")]:
        try:
            page = call(LOGS + "?" + urlencode({"fields":fields}), {**body, "resourceNames":[resource]})
            result["ambitos"][label] = "200"
            break
        except HTTPError as exc:
            result["ambitos"][label] = f"{exc.code} {error_category(exc)}"
            result["lectura_auditoria"] = str(exc.code)
    else:
        return result
    result["lectura_auditoria"] = "parcial" if page.get("nextPageToken") else "completa"
    for e in page.get("entries", []):
        payload = e.get("protoPayload", {})
        actor = payload.get("authenticationInfo", {})
        method = payload.get("methodName","").rsplit(".",1)[-1]
        if method in ("CreateWorkloadIdentityPoolProvider","UpdateWorkloadIdentityPoolProvider"):
            email = actor.get("principalEmail")
            result["eventos"].append({"metodo":method,"hora":e.get("timestamp"),
                                      "id":identity(key,email) if email else None})
    return result


def error_category(exc):
    try:
        error = json.load(exc).get("error", {})
    except (ValueError, AttributeError, TypeError):
        return "HTTP_ERROR"
    safe_reasons = {"IAM_PERMISSION_DENIED", "ACCESS_TOKEN_SCOPE_INSUFFICIENT", "SERVICE_DISABLED",
                    "PERMISSION_DENIED", "UNAUTHENTICATED", "INVALID_ARGUMENT", "NOT_FOUND"}
    return next((d["reason"] for d in error.get("details", []) if d.get("reason") in safe_reasons),
                error.get("status") if error.get("status") in safe_reasons else "HTTP_ERROR")


def verificar_acceso(call=post):
    permissions = ["resourcemanager.projects.getIamPolicy", "logging.logEntries.list"]
    result = {}
    try:
        test = POLICY.replace(":getIamPolicy", ":testIamPermissions")
        result["permisos"] = call(test, {"permissions":permissions}).get("permissions", [])
    except HTTPError as exc:
        result["permisos"] = f"{exc.code} {error_category(exc)}"
    url = ("https://iam.googleapis.com/v1/projects/362565450545/locations/global/"
           "workloadIdentityPools/lacteoca-mcp-release/providers/github-release?fields=attributeCondition")
    try:
        condition = call(url, None)["attributeCondition"]
        result["proveedor"] = ("entrega_y_diagnostico" if condition == AMBAS else
                               "solo_entrega" if condition == ENTREGA else "otra_condicion")
    except HTTPError as exc:
        result["proveedor"] = f"{exc.code} {error_category(exc)}"
    return result


if __name__ == "__main__":
    cert = json.loads(Path(REQUEST).read_text())["certificado"]
    manifest = json.loads(Path(RELEASE).read_text())
    if manifest != {"accion":"auditar-identidades","destinatario":sha256(cert.encode()).hexdigest()}:
        sys.exit("El certificado no coincide con la solicitud.")
    try:
        resultado = report()
    except HTTPError as exc:
        resultado = {"http_politica": exc.code, "error_politica": error_category(exc)}
    except Exception as exc:
        resultado = {"error_local": type(exc).__name__}
    resultado.update(verificar_acceso())
    seal(resultado, cert, Path(os.environ["RUNNER_TEMP"]) / "identidades.cms")
