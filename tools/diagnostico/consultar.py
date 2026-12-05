"""Consulta acotada y entrega de contadores cifrados a su destinatario."""
from collections import Counter
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from urllib.error import HTTPError
from urllib.request import Request, urlopen

PROJECT = "projects/geniuskeeper-36553"
ENV = "lacteoca-mcp-diagnostico"
REQUEST = ".github/lacteoca-mcp-diagnostico.json"
REASONS = {"autenticacion_requerida", "invalid_token", "usuario_no_autorizado", "insufficient_scope",
           "origen_no_permitido", "url_invalida", "herramienta_no_autorizada"}
LOGS = {"run.googleapis.com%2Frequests": "http", "run.googleapis.com%2Fstderr": "stderr"}
FIELDS = "nextPageToken,entries(logName,resource(type,labels),timestamp,httpRequest/status,jsonPayload(razon,evento))"
UTC = r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z"


def criteria(data):
    if set(data) != {"inicio", "fin", "ubicacion", "tipo", "certificado"}:
        raise ValueError("Solicitud inválida")
    times = []
    for name in ("inicio", "fin"):
        if not re.fullmatch(UTC, data[name]):
            raise ValueError("Fecha UTC inválida")
        times.append(datetime.strptime(data[name], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc))
    if not timedelta(0) < times[1] - times[0] <= timedelta(minutes=15):
        raise ValueError("Se admiten hasta 15 minutos")
    if not re.fullmatch(r"[a-z][a-z0-9-]{0,29}", data["ubicacion"]):
        raise ValueError("Ubicación inválida")
    if data["tipo"] not in ("mcp", "servicio"):
        raise ValueError("Tipo inválido")
    if not re.fullmatch(r"-----BEGIN CERTIFICATE-----\n[A-Za-z0-9+/=\n]{100,4000}-----END CERTIFICATE-----\n?", data["certificado"]):
        raise ValueError("Certificado inválido")
    filt = f'timestamp >= "{data["inicio"]}" AND timestamp < "{data["fin"]}"'
    if data["tipo"] == "mcp":
        filt += ' AND (httpRequest.requestUrl =~ "^https://[^/?]+/mcp([?].*)?$" OR jsonPayload.evento="mcp_oauth_rechazo")'
    return filt


def listing(body, fields=FIELDS):
    request = Request("https://logging.googleapis.com/v2/entries:list?fields=" + fields,
                      data=json.dumps(body).encode(), headers={"Authorization": "Bearer " + os.environ["DIAG_TOKEN"],
                                                              "Content-Type": "application/json"})
    with urlopen(request, timeout=20) as response:
        return json.load(response)


def denied(resource, filt, call):
    try:
        call({"resourceNames": [resource], "filter": filt, "pageSize": 1}, "nextPageToken")
    except HTTPError as exc:
        error = json.load(exc).get("error", {})
        reasons = [d.get("reason") for d in error.get("details", []) if d.get("reason")]
        if exc.code == 403 and error.get("status") == "PERMISSION_DENIED" and all(
                reason == "IAM_PERMISSION_DENIED" for reason in reasons):
            return
        raise ValueError("Denegación IAM sin confirmar") from None
    raise ValueError("Acceso fuera de la vista autorizada")


def classify(entry):
    resource = entry["resource"]
    labels = resource["labels"]
    rev = labels.get("revision_name", "")
    log = entry.get("logName", "").removeprefix(PROJECT + "/logs/")
    if (resource["type"] != "cloud_run_revision" or labels.get("service_name") != "mcp-chatgpt"
            or labels.get("location") != "us-central1" or labels.get("project_id") != PROJECT.split("/")[1]
            or not re.fullmatch(r"mcp-chatgpt-[a-z0-9-]{1,51}", rev) or log not in LOGS):
        raise ValueError("Registro fuera de los límites de la vista")
    if LOGS[log] == "http":
        status = entry.get("httpRequest", {}).get("status")
        return rev, str(status) if type(status) is int and 100 <= status <= 599 else "http_otro"
    payload = entry.get("jsonPayload", {})
    reason = payload.get("razon")
    return rev, reason if payload.get("evento") == "mcp_oauth_rechazo" and reason in REASONS else "stderr_otro"


def collect(data, call=listing):
    filt = criteria(data)
    base = f'{PROJECT}/locations/{data["ubicacion"]}/buckets/_Default/views/'
    body = {"resourceNames": [base + ENV], "filter": filt, "pageSize": 100}
    page = call(body)
    for outside in (PROJECT, base + "_AllLogs", base + "_Default"):
        denied(outside, filt, call)
    counts = Counter()
    for _ in range(20):
        counts.update(classify(entry) for entry in page.get("entries", []))
        if not page.get("nextPageToken"):
            return {"aislamiento": "verificado", "conteos": [[*k, v] for k, v in sorted(counts.items())]}
        body["pageToken"] = page["nextPageToken"]
        if _ < 19:
            page = call(body)
    raise ValueError("Reducir la ventana de consulta")


def seal(report, cert, target):
    with tempfile.TemporaryDirectory() as temp:
        recipient = Path(temp) / "recipient.pem"
        recipient.write_text(cert)
        subprocess.run(["openssl", "cms", "-encrypt", "-binary", "-aes-256-gcm", "-outform", "DER",
                        "-out", str(target), str(recipient)], input=json.dumps(report).encode(), check=True)


if __name__ == "__main__":
    try:
        request = json.loads(Path(REQUEST).read_text())
        seal(collect(request), request["certificado"], Path(os.environ["RUNNER_TEMP"]) / "informe.cms")
    except Exception:
        sys.exit("No se pudo verificar el acceso y producir el informe privado.")
