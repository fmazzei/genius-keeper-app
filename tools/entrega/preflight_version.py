"""Consultas de solo lectura. El informe cifrado solo contiene resultados agregados."""
import base64
import json
import os
from pathlib import Path
import re
import ssl
import sys
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "diagnostico"))
from consultar import seal

PROJECT = "geniuskeeper-36553"
PARENT = f"projects/{PROJECT}/databases/(default)"
TOKEN = os.environ["ACCESS_TOKEN"]


def get(url):
    request = Request(url, headers={"Authorization": "Bearer " + TOKEN})
    try:
        with urlopen(request, timeout=20) as response:
            return response.status, json.load(response)
    except HTTPError as error:
        try:
            doc = json.load(error)["error"]
            reason = next((x.get("reason") for x in doc.get("details", []) if x.get("reason")), doc.get("status"))
        except (TypeError, ValueError, KeyError):
            reason = None
        whitelist = {"PERMISSION_DENIED", "IAM_PERMISSION_DENIED", "ACCESS_TOKEN_SCOPE_INSUFFICIENT", "SERVICE_DISABLED", "NOT_FOUND"}
        return error.code, {"reason": reason if reason in whitelist else "OTRO"}


def inspect():
    request = json.loads(Path(".github/lacteoca-mcp-release.json").read_text())
    if request["accion"] == "verificar-etiqueta":
        assert request["etiqueta"] == "azul"
        collection, doc = "lacteoca_ai_pruebas_azul", "edicion_azul"
    elif request["accion"] == "auditar-ruta":
        collection = request["coleccion_prueba"]
        assert re.fullmatch(r"lacteoca_ai_pruebas_[a-z]{4,8}", collection)
        doc = "edicion_azul"
    else:
        source = Path(os.environ["RUNNER_TEMP"], "contrato-privado.js").read_text()
        collection = re.search(r'^const COLECCION_ENSAYO = "([a-z_/]+)";$', source, re.M)[1]
        doc = re.search(r'^const DOCUMENTO_ENSAYO = COLECCION_ENSAYO \+ "/([a-z_]+)";$', source, re.M)[1]
        assert collection == "lacteoca_ai_pruebas_azul"
    fs = "https://firestore.googleapis.com/v1/" + PARENT
    root = fs + "/documents/" + quote(collection)
    report = {}
    for name, url, key in [
        ("ficha", root + "/" + doc + "?mask.fieldPaths=__name__&fields=name", "name"),
        ("coleccion", root + "?pageSize=1&showMissing=true&mask.fieldPaths=__name__&fields=documents%2Fname,nextPageToken", "documents"),
        ("funciones_v1", f"https://cloudfunctions.googleapis.com/v1/projects/{PROJECT}/locations/-/functions?pageSize=1&fields=functions%2Fname,nextPageToken,unreachable", "functions"),
        ("funciones_v2", f"https://cloudfunctions.googleapis.com/v2/projects/{PROJECT}/locations/-/functions?pageSize=1&fields=functions%2Fname,nextPageToken,unreachable", "functions"),
        ("eventarc", f"https://eventarc.googleapis.com/v1/projects/{PROJECT}/locations/-/triggers?pageSize=1&fields=triggers%2Fname,nextPageToken,unreachable", "triggers"),
        ("ttl", fs + "/collectionGroups/" + collection.rsplit("/", 1)[-1] + "/fields?" + urlencode({"filter":"ttlConfig:*","pageSize":1,"fields":"fields/name,nextPageToken"}), "fields"),
    ]:
        status, data = get(url)
        report[name] = {"http": status, "hay_resultados": bool(data.get(key)) if status == 200 else None,
                        "incompleto": bool(data.get("unreachable") or data.get("nextPageToken")) if status == 200 else None,
                        "motivo": data.get("reason")}
    return report


if __name__ == "__main__":
    with open(".github/lacteoca-mcp-release.json") as f:
        cert = ssl.DER_cert_to_PEM_cert(base64.b64decode(json.load(f)["certificado_der"], validate=True))
    seal(inspect(), cert, Path(os.environ["RUNNER_TEMP"]) / "preflight.cms")
