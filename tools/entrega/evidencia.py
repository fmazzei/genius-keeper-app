"""Require a successful candidate run covering the exact revision before promotion."""
import base64
import json
import os
import urllib.request

from solicitud import validate


def github(path):
    url = "https://api.github.com/repos/fmazzei/genius-keeper-app/" + path
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + os.environ["GH_TOKEN"]})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


def check(req):
    run_id = req["evidencia"].rsplit("/", 1)[1]
    run = github("actions/runs/" + run_id)
    if not (run["conclusion"] == "success" and run["head_branch"] == "ops/lacteoca-release"
            and run["event"] == "push" and run["path"] == ".github/workflows/lacteoca-mcp-release.yml"
            and run["head_repository"]["id"] == 1035550668):
        raise ValueError("Ejecución previa no válida")
    job_url = f"actions/runs/{run_id}/attempts/{run['run_attempt']}/jobs"
    if not any(j["name"] == "candidata" and j["conclusion"] == "success" for j in github(job_url)["jobs"]):
        raise ValueError("Falta la comprobación en vivo de la candidata")
    data = github("contents/.github/lacteoca-mcp-release.json?ref=" + run["head_sha"])
    source = validate(json.loads(base64.b64decode(data["content"])))
    revision = f"mcp-chatgpt-c{run_id}-{run['run_attempt']}"
    if source != {"accion":"candidata", "sha":req["sha"], "digest":req["digest"], "actual":req["actual"]} or revision != req["destino"]:
        raise ValueError("La evidencia no corresponde a esta promoción")


def explicit_approval():
    reviews = github("actions/runs/" + os.environ["GITHUB_RUN_ID"] + "/approvals")
    if not any(r["state"] == "approved" and r["user"]["id"] == 219898578 and
               any(e["name"] == "lacteoca-mcp-produccion" for e in r["environments"]) for r in reviews):
        raise ValueError("Falta el voto explícito del titular para esta ejecución")


if __name__ == "__main__":
    explicit_approval()
    with open(".github/lacteoca-mcp-release.json") as f:
        req = validate(json.load(f))
        if req["accion"] == "promover":
            check(req)
