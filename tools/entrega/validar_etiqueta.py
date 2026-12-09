"""Comprobación de solo lectura de una revisión etiquetada, sin registrar su configuración."""
import base64
import json
import os
import ssl
import sys
from pathlib import Path

from solicitud import validate
from trafico import DIGEST_ENSAYO, SHA_ENSAYO, API, IMAGE, SA, google, image_for, probe, require, slot_origin, snapshot


def perfil(revision, produccion):
    def mapa(config, nombre):
        if nombre not in config:
            return {}
        # Una referencia indirecta o ilegible nunca cuenta como una concesión ausente.
        return json.loads(config[nombre])

    sujetos = mapa(revision, "CHATGPT_MCP_SUBJECTS")
    previos = mapa(produccion, "CHATGPT_MCP_SUBJECTS")
    modulos = mapa(revision, "CHATGPT_MCP_MODULOS")
    reglas = mapa(revision, "CHATGPT_MCP_ESCRITURAS")
    comunes = sujetos.keys() & previos.keys()
    grupos = []
    for sujeto in comunes:
        rutas = reglas.get(sujeto, {}).values()
        grupos.append({
            "lee": "lacteoca:read" in sujetos[sujeto],
            "gk": "gk" in modulos.get(sujeto, []),
            "kroma": "kroma" in modulos.get(sujeto, []),
            "actualiza": "lacteoca:update" in sujetos[sujeto],
            "rutas_actualizables": sum("actualizar" in acciones for acciones in rutas),
        })
    return {"sujetos_en_produccion": len(previos), "sujetos_en_candidata": len(sujetos),
            "sujetos_comunes": len(comunes), "aprobaciones": bool(revision.get("CHATGPT_MCP_APROBACION_CLIENT_ID")),
            "perfil_comun_unico": grupos[0] if len(grupos) == 1 else None}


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
    for field in ("CHATGPT_MCP_ISSUER", "CHATGPT_MCP_CLIENT_ID"):
        require(live.get(field) and live[field] == blue.get(field), "Configuración OAuth inesperada")
    require(blue.get("CHATGPT_MCP_ORIGEN_APROBACION") == origin, "Origen de aprobación inesperado")
    resource = live["CHATGPT_MCP_RESOURCE"]
    if request["digest"] == DIGEST_ENSAYO:
        require(request["sha"] == SHA_ENSAYO and tag == "azul", "Ensayo inesperado")
        resource = origin + "/mcp"
    require(blue.get("CHATGPT_MCP_RESOURCE") == resource, "Audiencia inesperada")
    probe(origin, resource, live["CHATGPT_MCP_ISSUER"])
    if "certificado_der" in request:
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "diagnostico"))
        from consultar import seal
        cert = ssl.DER_cert_to_PEM_cert(base64.b64decode(request["certificado_der"], validate=True))
        seal(perfil(blue, live), cert, Path(os.environ["RUNNER_TEMP"]) / "perfil.cms")


if __name__ == "__main__":
    comprobar(validate(json.loads(Path(".github/lacteoca-mcp-release.json").read_text())))
