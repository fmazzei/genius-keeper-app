import json
import re
import subprocess
import sys


SHA_PRIVADO = "ac88819fabb12d97d8096a5e2f01ee5e5b853483"
DIGEST_PRIVADO = "sha256:1432f251912988ca4fce962ef3e4ccf9224928a400c3e63fccdcc7054d9c7abd"
ARCHIVO_PRIVADO = "b0a948e5ed2c2d1ec6423b7fde94147f9d3ea0fbd28c2f3ecd08052513c1eeaa"


def validate(request):
    if request.get("accion") == "auditar-ruta":
        if (set(request) != {"accion", "coleccion_prueba", "certificado_der"}
                or not re.fullmatch(r"lacteoca_ai_pruebas_[a-z]{4,8}", request["coleccion_prueba"])
                or not re.fullmatch(r"[A-Za-z0-9+/]{100,4000}={0,2}", request["certificado_der"])):
            raise ValueError("Solicitud de inventario inválida")
        return request
    if request.get("accion") in ("recibir-version", "publicar-version", "auditar-version"):
        fields = {"accion", "sha", "digest", "archivo"}
        if request["accion"] == "recibir-version":
            fields |= {"bytes", "md5", "certificado_der"}
            if request.get("bytes") != 81920 or request.get("md5") != "Bp+hypXBCPYgk88R1mMXQQ==":
                raise ValueError("Paquete de recepción inesperado")
            if not re.fullmatch("[A-Za-z0-9+/]{100,4000}={0,2}", request.get("certificado_der", "")):
                raise ValueError("Certificado inválido")
        if request["accion"] == "auditar-version":
            fields.add("certificado_der")
            if not re.fullmatch("[A-Za-z0-9+/]{100,4000}={0,2}", request.get("certificado_der", "")):
                raise ValueError("Certificado inválido")
        if (set(request) != fields or request["sha"] != SHA_PRIVADO or request["digest"] != DIGEST_PRIVADO
                or request["archivo"] != ARCHIVO_PRIVADO):
            raise ValueError("El paquete no corresponde al artefacto aprobado")
        return request
    if request.get("accion") == "auditar-identidades":
        if set(request) != {"accion", "destinatario"} or not re.fullmatch("[0-9a-f]{64}", request["destinatario"]):
            raise ValueError("Destinatario inválido")
        return request
    actions = {
        "recibir": {"sha"}, "compilar": {"sha"}, "publicar": {"sha", "digest", "archivo"},
        "candidata": {"sha", "digest", "actual"},
        "verificar-etiqueta": {"sha", "digest", "actual", "destino", "etiqueta"},
        "verificar": {"sha", "digest", "actual"},
        "promover": {"sha", "digest", "actual", "destino", "evidencia"},
        "restaurar": {"sha", "digest", "actual", "destino"},
    }
    action = request["accion"]
    if action == "verificar-etiqueta" and "certificado_der" in request:
        actions[action].add("certificado_der")
    if set(request) != actions[action] | {"accion"}:
        raise ValueError("Campos inesperados o ausentes")
    patterns = {"etiqueta": "(azul|verde)", "sha": "[0-9a-f]{40}", "digest": "sha256:[0-9a-f]{64}", "archivo": "[0-9a-f]{64}",
                "actual": "mcp-chatgpt-[a-z0-9-]{1,45}", "destino": "mcp-chatgpt-[a-z0-9-]{1,45}",
                "evidencia": r"https://github\.com/fmazzei/genius-keeper-app/actions/runs/[1-9][0-9]*"}
    patterns["certificado_der"] = "[A-Za-z0-9+/]{100,4000}={0,2}"
    for key in actions[action]:
        if not re.fullmatch(patterns[key], request[key]):
            raise ValueError("Valor inválido: " + key)
    if request.get("actual") and request.get("actual") == request.get("destino"):
        raise ValueError("La revisión actual ya es el destino")
    approved_sha = "4cc992e22306c22c059b53536d1dc25bf91b4eb5"
    if action == "recibir" and request["sha"] != approved_sha:
        raise ValueError("La recepción excepcional corresponde a 4cc992e")
    if request["sha"] == approved_sha and "digest" in request and request["digest"] != "sha256:bfff097860080a54dae466ccff68a09a21ccfc41380a4f068de051daf4b7b883":
        raise ValueError("El digest de la primera candidata requiere una autorización nueva")
    if request["sha"] == SHA_PRIVADO or request.get("digest") == DIGEST_PRIVADO:
        if (request["sha"] != SHA_PRIVADO or request.get("digest") != DIGEST_PRIVADO
                or action not in ("candidata", "verificar-etiqueta")
                or request.get("etiqueta", "azul") != "azul"):
            raise ValueError("Artefacto exclusivo del ensayo Azul")
    return request


if __name__ == "__main__":
    with open(".github/lacteoca-mcp-release.json") as source:
        values = validate(json.load(source))
    if values["accion"] not in ("auditar-ruta", "restaurar", "auditar-identidades", "recibir-version", "publicar-version", "auditar-version") and values["sha"] not in (SHA_PRIVADO, "4cc992e22306c22c059b53536d1dc25bf91b4eb5"):
        subprocess.run(["git", "merge-base", "--is-ancestor", values["sha"], "origin/feature/chatgpt-mcp-oauth"], check=True)
    with open(sys.argv[1], "a") as output:
        for key, value in values.items():
            if key != "certificado_der":
                print(f"{key}={value}", file=output)
