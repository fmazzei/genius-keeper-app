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

from consultar import PROJECT, REQUEST, seal

POLICY = "https://cloudresourcemanager.googleapis.com/v1/" + PROJECT + ":getIamPolicy"
LOGS = "https://logging.googleapis.com/v2/entries:list"
RELEASE = ".github/lacteoca-mcp-release.json"


def post(url, body):
    req = Request(url, data=json.dumps(body).encode(), headers={
        "Content-Type":"application/json", "Authorization":"Bearer " + os.environ["IAM_READ_TOKEN"]})
    with urlopen(req, timeout=20) as response:
        return json.load(response)


def identity(key, value):
    return hmac.new(key, value.lower().encode(), sha256).hexdigest()


def report(call=post):
    key = os.urandom(32)
    policy = call(POLICY + "?fields=bindings(role,members,condition/title)",
                  {"options":{"requestedPolicyVersion":3}})
    owners = []
    for binding in policy.get("bindings", []):
        if binding.get("role") == "roles/owner":
            owners.extend({"id":identity(key, m[5:]), "condicional":"condition" in binding}
                          for m in binding.get("members", []) if m.startswith("user:"))
    result = {"comparacion":key.hex(), "propietarios_directos":owners, "eventos":[]}
    since = (datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ")
    body = {"resourceNames":[PROJECT], "pageSize":50, "orderBy":"timestamp desc",
            "filter":(f'timestamp >= "{since}" AND log_id("cloudaudit.googleapis.com/activity") '
                      'AND protoPayload.serviceName="iam.googleapis.com" '
                      'AND protoPayload.methodName:"WorkloadIdentityPoolProvider" '
                      'AND protoPayload.resourceName:"/workloadIdentityPools/lacteoca-mcp-release"')}
    fields = "entries(timestamp,protoPayload(methodName,authenticationInfo(principalEmail,principalSubject))),nextPageToken"
    try:
        page = call(LOGS + "?fields=" + fields, body)
    except HTTPError as exc:
        if exc.code != 403:
            raise
        result["lectura_auditoria"] = "403"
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


if __name__ == "__main__":
    try:
        cert = json.loads(Path(REQUEST).read_text())["certificado"]
        manifest = json.loads(Path(RELEASE).read_text())
        if manifest != {"accion":"auditar-identidades","destinatario":sha256(cert.encode()).hexdigest()}:
            raise ValueError("Destinatario inesperado")
        seal(report(), cert, Path(os.environ["RUNNER_TEMP"]) / "identidades.cms")
    except Exception:
        sys.exit("No se pudo completar la consulta privada de identidades.")
