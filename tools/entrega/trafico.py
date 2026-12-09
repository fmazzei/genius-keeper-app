"""Cloud Run v2, optimistic concurrency and fixed traffic targets for one service."""
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

PROJECT = "geniuskeeper-36553"
REGION = "us-central1"
SERVICE = "mcp-chatgpt"
BASE = f"https://run.googleapis.com/v2/projects/{PROJECT}/locations/{REGION}"
API = f"{BASE}/services/{SERVICE}"
IMAGE = f"{REGION}-docker.pkg.dev/{PROJECT}/{SERVICE}/server"
SA = f"{SERVICE}@{PROJECT}.iam.gserviceaccount.com"
SLOTS = ("azul", "verde")
SHA_ENSAYO = "ac88819fabb12d97d8096a5e2f01ee5e5b853483"
DIGEST_ENSAYO = "sha256:1432f251912988ca4fce962ef3e4ccf9224928a400c3e63fccdcc7054d9c7abd"
DIGEST_BASE_AZUL = "sha256:bfff097860080a54dae466ccff68a09a21ccfc41380a4f068de051daf4b7b883"

REV = "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION"


class DeliveryCheckError(ValueError):
    """A diagnostic from a fixed string in this script, safe for the Actions summary."""


def report(message):
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if __name__ == "__main__" and path:
        with Path(path).open("a", encoding="utf-8") as summary:
            summary.write(message + "\n\n")


def require(ok, message):
    if not ok:
        raise DeliveryCheckError(message)


def google(url, payload=None, method=None):
    data = None if payload is None else json.dumps(payload).encode()
    headers = {"Authorization": "Bearer " + os.environ["ACCESS_TOKEN"], "Content-Type": "application/json"}
    with urlopen(Request(url, data=data, headers=headers, method=method), timeout=30) as result:
        return json.load(result)


def revision_id(value):
    return value.rsplit("/", 1)[-1]


def snapshot(service):
    require(not service.get("reconciling") and service.get("terminalCondition", {}).get("state") == "CONDITION_SUCCEEDED", "Servicio sin reconciliar")
    template = service.get("template", {})
    require(service.get("invokerIamDisabled") is True and template.get("serviceAccount") == SA, "Identidad o invocación inesperada")
    require(len(template.get("containers", [])) == 1, "Plantilla inesperada")
    service_scaling = service.get("scaling", {})
    revision_scaling = template.get("scaling", {})
    for settings in (service_scaling, revision_scaling):
        require(settings.get("minInstanceCount", 0) == 0, "Mínimo distinto de cero")
    limits = {settings.get("maxInstanceCount", 0) for settings in (service_scaling, revision_scaling)}
    require(3 in limits and limits <= {0, 3}, "Máximo efectivo distinto de tres")
    targets = []
    for s in service.get("trafficStatuses", []):
        revision = s.get("revision")
        if not revision and s.get("type") == "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST":
            revision = service.get("latestReadyRevision")
        require(revision, "Cloud Run no identificó una revisión de tráfico")
        t = {"type": REV, "revision": revision_id(revision), "percent": s.get("percent", 0)}
        if s.get("tag"):
            t["tag"] = s["tag"]
        targets.append(t)
    normal = [t for t in targets if t["percent"]]
    require(len(normal) == 1 and normal[0]["percent"] == 100, "Se esperaba una revisión con 100 %")
    return normal[0]["revision"], targets


def tags(targets):
    return {t["tag"]: t["revision"] for t in targets if "tag" in t}


def route(active, tagged):
    # Keep the ordinary target apart from the optional tag URLs.
    return [{"type": REV, "revision": active, "percent": 100}] + [
        {"type": REV, "revision": revision, "tag": tag, "percent": 0}
        for tag, revision in sorted(tagged.items())
    ]


def slot_origin(slot):
    origin = os.environ["ORIGIN_" + slot.upper()]
    require(re.fullmatch(r"https://" + slot + r"---mcp-chatgpt-[a-z0-9.-]+\.run\.app", origin), "Origen de etiqueta inválido")
    return origin


def perfil_ensayo(previo, vivo, origen):
    require(origen == "https://azul---mcp-chatgpt-safjhnvxka-uc.a.run.app", "Etiqueta de ensayo inesperada")
    for key in ("CHATGPT_MCP_RESOURCE", "CHATGPT_MCP_CLIENT_ID", "CHATGPT_MCP_ISSUER"):
        require(vivo.get(key) and vivo[key] == previo.get(key), "Discrepancia OAuth antes del ensayo")
    usuarios = json.loads(previo["CHATGPT_MCP_SUBJECTS"])
    require(len(usuarios) == 1 and set(usuarios) == set(json.loads(vivo["CHATGPT_MCP_SUBJECTS"])),
            "No hay un único titular común")
    sub = next(iter(usuarios))
    modulos = json.loads(previo["CHATGPT_MCP_MODULOS"])
    require("gk" in modulos[sub] and previo.get("CHATGPT_MCP_APROBACION_CLIENT_ID"), "Perfil de partida inesperado")
    require(not any(json.loads(previo.get("CHATGPT_MCP_ESCRITURAS", "{}")).values()), "La base ya permite cambios")
    lecturas = [s for s in usuarios[sub] if s in ("lacteoca:read", "simulador:read")]
    require("lacteoca:read" in lecturas, "Falta lectura")
    config = {k: v for k,v in previo.items() if k in {
        "CHATGPT_MCP_MODULOS", "CHATGPT_MCP_GK_EXCLUSIVAS", "CHATGPT_MCP_UIDS", "CHATGPT_MCP_KROMA_HISTORICAS",
        "CHATGPT_MCP_RECURSOS_ESPECIALES", "CHATGPT_MCP_APROBACION_CLIENT_ID"}}
    return {**config, "CHATGPT_MCP_RESOURCE": origen + "/mcp",
            "CHATGPT_MCP_SUBJECTS": json.dumps({sub: lecturas}),
            "CHATGPT_MCP_ESCRITURAS": "{}"}


def image_for(revision):
    path = f"https://{REGION}-run.googleapis.com/apis/serving.knative.dev/v1/namespaces/{PROJECT}/revisions/{revision}"
    rev = google(path)
    require(rev["metadata"]["labels"]["serving.knative.dev/service"] == SERVICE, "Revisión de otro servicio")
    ref = rev["status"]["imageDigest"]
    require(ref.startswith(IMAGE + "@sha256:"), "Otro repositorio de imágenes")
    return ref


def probe(origin, resource, issuer):
    # OAuth endpoint must reject both unauthenticated and malformed Bearer requests itself.
    with urlopen(origin + "/.well-known/oauth-protected-resource/mcp", timeout=25) as response:
        metadata = json.load(response)
    require(metadata["resource"] == resource and metadata["authorization_servers"] == [issuer], "Audiencia o emisor inesperado")
    msg = b'{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
    for token, reason in [(None, "autenticacion_requerida"), ("invalid", "invalid_token")]:
        headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
        if token:
            headers["Authorization"] = "Bearer " + token
        try:
            with urlopen(Request(origin + "/mcp", data=msg, headers=headers), timeout=25):
                raise ValueError("La herramienta aceptó una petición sin autorización")
        except HTTPError as exc:
            require(exc.code == 401 and exc.headers.get("WWW-Authenticate", "").startswith("Bearer ")
                    and json.load(exc).get("error") == reason, "Rechazo OAuth inesperado")


def patch(service, fields):
    require(bool(service.get("etag")), "Falta etag")
    operation = google(API + "?updateMask=" + ",".join(fields), {**fields, "etag": service["etag"]}, "PATCH")
    require("error" not in operation, "Cloud Run rechazó la actualización")
    for _ in range(90):
        current = google(API)
        if int(current["generation"]) > int(service["generation"]):
            require(int(current["generation"]) == int(service["generation"]) + 1, "Otra operación modificó el servicio")
            if not current.get("reconciling") and current.get("observedGeneration") == current["generation"]:
                require(current["terminalCondition"]["state"] == "CONDITION_SUCCEEDED", "Falló la reconciliación de Cloud Run")
                return current
        time.sleep(3)
    raise TimeoutError("Consultar la operación antes de reintentar")


def main():
    with open(".github/lacteoca-mcp-release.json") as f:
        request = json.load(f)
    action = request["accion"]
    report("Referencia privada verificada. Consultando Cloud Run.")
    service = google(API)
    active, targets = snapshot(service)
    require(active == request["actual"], "La revisión activa cambió")
    report("Tráfico activo y límites verificados. Consultando la política del servicio.")
    policy = google(API + ":getIamPolicy")
    require(not any(m in ("allUsers", "allAuthenticatedUsers") for b in policy.get("bindings", []) for m in b["members"]), "Política de invocación inesperada")
    original_tags = tags(targets)
    tagged = dict(original_tags)
    image = IMAGE + "@" + request["digest"]
    template = service["template"]
    container = template["containers"][0]
    slot = next((s for s in SLOTS if tagged.get(s) == active), None)
    if action in ("candidata", "verificar"):
        # Base new candidate on the live revision. The service template can belong to a rejected candidate.
        report("Política del servicio verificada. Consultando la revisión activa.")
        live = google(BASE + f"/services/{SERVICE}/revisions/{active}")
        if action == "verificar":
            require(revision_id(live.get("name", "")) == active, "La API devolvió una revisión inesperada")
            image_for(active)
            report("La identidad federada leyó la revisión activa por ambas API. Comprobación de solo lectura completada.")
            return
        slot = "verde" if slot == "azul" else "azul"
        target = SERVICE + "-c" + os.environ["GITHUB_RUN_ID"] + "-" + os.environ["GITHUB_RUN_ATTEMPT"]
        allowed = {"serviceAccount", "scaling", "containers", "volumes", "timeout", "maxInstanceRequestConcurrency",
                   "executionEnvironment", "vpcAccess", "sessionAffinity", "encryptionKey", "serviceMesh", "nodeSelector",
                   "gpuZonalRedundancyDisabled", "encryptionKeyRevocationAction", "encryptionKeyShutdownDuration",
                   "ambientNetworking", "sandboxes", "workloadIdentityConfig"}
        if service["template"].get("healthCheckDisabled"):
            raise ValueError("Revisar la configuración de salud antes de desplegar")
        # Preserve user revision labels/annotations independently from system metadata.
        template = {k: v for k, v in live.items() if k in allowed}
        for key in ("annotations", "labels"):
            template[key] = {k:v for k,v in live.get(key, {}).items()
                             if not any(k.startswith(p) for p in ("run.googleapis.com/", "serving.knative.dev/", "cloud.googleapis.com/", "client.knative.dev/"))}
        require(template["serviceAccount"] == SA and len(template["containers"]) == 1, "Identidad activa inesperada")
        container = template["containers"][0]
        # Revision GET can return a generated buildInfo field, which is output only.
        container.pop("buildInfo", None)
        container["image"] = image
        profile = json.loads(os.environ.get("CANDIDATE_PROFILE") or "{}")
        permitted = {"CHATGPT_MCP_MODULOS", "CHATGPT_MCP_GK_EXCLUSIVAS", "CHATGPT_MCP_UIDS", "CHATGPT_MCP_KROMA_HISTORICAS",
                     "CHATGPT_MCP_RECURSOS_ESPECIALES", "CHATGPT_MCP_ESCRITURAS", "CHATGPT_MCP_APROBACION_CLIENT_ID", "CHATGPT_MCP_SUBJECTS"}
        require(isinstance(profile, dict) and set(profile) <= permitted and all(isinstance(v, str) for v in profile.values()), "Perfil de despliegue inválido")
        if request["sha"] == SHA_ENSAYO or request["digest"] == DIGEST_ENSAYO:
            require(request["sha"] == SHA_ENSAYO and request["digest"] == DIGEST_ENSAYO and slot == "azul",
                    "Artefacto o etiqueta del ensayo inesperados")
            anterior = tagged.get(slot)
            require(anterior and anterior != active and image_for(anterior) == IMAGE + "@" + DIGEST_BASE_AZUL,
                    "La candidata de partida cambió")
            base = google(BASE + f"/services/{SERVICE}/revisions/{anterior}")
            def valores(rev_container):
                return {v["name"]: v.get("value") for v in rev_container["env"]}
            profile = perfil_ensayo(valores(base["containers"][0]), valores(container), slot_origin(slot))
        profile["CHATGPT_MCP_ORIGEN_APROBACION"] = slot_origin(slot)
        container["env"] = [v for v in container["env"] if v["name"] not in profile]
        container["env"].extend({"name": k, "value": v} for k,v in profile.items())
        template["revision"] = target
        template["scaling"] = {**template.get("scaling", {}), "minInstanceCount": 0, "maxInstanceCount": 3}
        tagged[slot] = target
        report("Plantilla candidata preparada. Solicitando la revisión sin tráfico normal.")
        service = patch(service, {"template": template, "traffic": route(active, tagged)})
        expected_active = active
    else:
        target = request["destino"]
        require(request["digest"] != DIGEST_ENSAYO, "El ensayo no recibe tráfico normal")
        require(image_for(target) == image, "El digest no corresponde a la revisión")
        if action == "promover":
            require(target in [tagged.get(s) for s in SLOTS], "El destino carece de etiqueta de validación")
            slot = next(s for s in SLOTS if tagged.get(s) == target)
            actual_uri = next(s["uri"] for s in service["trafficStatuses"] if s.get("tag") == slot)
            require(actual_uri == slot_origin(slot), "URL de candidata inesperada")
            env = {v["name"]: v.get("value") for v in google(BASE + f"/services/{SERVICE}/revisions/{target}")["containers"][0]["env"]}
            probe(actual_uri, env["CHATGPT_MCP_RESOURCE"], env["CHATGPT_MCP_ISSUER"])
        else:
            require(action == "restaurar" and tagged.get("anterior") == target, "El destino no es la revisión de respaldo")
            env = {v["name"]: v.get("value") for v in google(BASE + f"/services/{SERVICE}/revisions/{target}")["containers"][0]["env"]}
            for s in SLOTS:
                if env.get("CHATGPT_MCP_ORIGEN_APROBACION") == slot_origin(s):
                    tagged[s] = target
        tagged["anterior"] = active
        service = patch(service, {"traffic": route(target, tagged)})
        expected_active = target
    current, effective = snapshot(service)
    require(current == expected_active and tags(effective) == tagged, "Las asignaciones finales difieren")
    if action == "candidata":
        report("Cloud Run confirmó las asignaciones. Verificando imagen, etiqueta y OAuth.")
        try:
            require(image_for(target) == image, "Digest desplegado inesperado")
            uri = next(s["uri"] for s in service["trafficStatuses"] if s.get("tag") == slot)
            require(uri == slot_origin(slot), "URL de retorno inesperada")
            env = {v["name"]: v.get("value") for v in container["env"]}
            probe(uri, env["CHATGPT_MCP_RESOURCE"], env["CHATGPT_MCP_ISSUER"])
        except Exception:
            # Use the same etag: never undo a concurrent operator's change.
            restored = patch(service, {"traffic": route(active, original_tags)})
            restored_active, restored_targets = snapshot(restored)
            require(restored_active == active and tags(restored_targets) == original_tags, "Verificar la retirada de la etiqueta")
            raise
    result = f"Revisión verificada {target}, digest {request['digest']}, tráfico normal 100 % en {current}"
    report(result)
    print(result)


if __name__ == "__main__":
    try:
        main()
    except DeliveryCheckError as error:
        report(f"Entrega detenida. {error}.")
        sys.exit(1)
    except HTTPError as error:
        report(f"Entrega detenida. La API devolvió HTTP {error.code}.")
        sys.exit(1)
    except Exception:
        report("Entrega detenida por un error de configuración o reconciliación. Consultar el último paso confirmado.")
        raise
