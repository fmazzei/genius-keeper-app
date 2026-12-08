"""Comprobación de solo lectura de una revisión etiquetada, sin registrar su configuración."""
import json
from pathlib import Path

from solicitud import validate
from trafico import API, IMAGE, SA, google, image_for, probe, require, slot_origin, snapshot


def comprobar(request):
    require(request["accion"] == "verificar-etiqueta", "Operación inesperada")
    service = google(API)
    active, targets = snapshot(service)
    revision = request["destino"]
    tag = request["etiqueta"]
    require(active == request["actual"] and active != revision, "Tráfico normal inesperado")
    routed = [t for t in targets if t.get("tag") == tag]
    require(len(routed) == 1 and routed[0]["revision"] == revision and routed[0]["percent"] == 0,
            "Asignación de etiqueta inesperada")
    origin = slot_origin(tag)
    require(all(t["uri"] == origin for t in service["trafficStatuses"] if t.get("tag") == tag),
            "URL de etiqueta inesperada")
    require(image_for(revision) == IMAGE + "@" + request["digest"], "Digest distinto del aprobado")
    candidate = google(API + "/revisions/" + revision)
    current = google(API + "/revisions/" + active)
    scaling = candidate.get("scaling", {})
    require(candidate["serviceAccount"] == SA and scaling.get("minInstanceCount", 0) == 0
            and scaling.get("maxInstanceCount") == 3, "Configuración inesperada")
    def env(rev):
        return {v["name"]: v.get("value") for v in rev["containers"][0]["env"]}
    live, blue = env(current), env(candidate)
    for field in ("CHATGPT_MCP_RESOURCE", "CHATGPT_MCP_ISSUER", "CHATGPT_MCP_CLIENT_ID"):
        require(live.get(field) and live[field] == blue.get(field), "Configuración OAuth inesperada")
    require(blue.get("CHATGPT_MCP_ORIGEN_APROBACION") == origin, "Origen de aprobación inesperado")
    probe(origin, live["CHATGPT_MCP_RESOURCE"], live["CHATGPT_MCP_ISSUER"])


if __name__ == "__main__":
    comprobar(validate(json.loads(Path(".github/lacteoca-mcp-release.json").read_text())))
