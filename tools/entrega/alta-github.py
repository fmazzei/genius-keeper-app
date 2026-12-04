"""Set up new release environments only. Refuse to replace conflicting settings."""
import json
import subprocess
import sys

REPO = "repos/fmazzei/genius-keeper-app/"
BRANCH = "ops/lacteoca-release"


def api(path, method="GET", data=None):
    command = ["gh", "api", "--method", method, (REPO+path).rstrip("/")]
    if data is not None:
        command += ["--input", "-"]
    result = subprocess.run(command, input=json.dumps(data) if data is not None else None,
                            capture_output=True, text=True)
    if result.returncode:
        if "(HTTP 404)" in result.stderr and method == "GET":
            return None
        raise RuntimeError(result.stderr.strip())
    return json.loads(result.stdout or "null")


def main():
    if sys.argv[1:] != ["--aplicar"]:
        print("Plan: proteger ops/lacteoca-release y cinco entornos. Revisor de producción: fmazzei.")
        return
    repo = api("")
    if repo["id"] != 1035550668 or repo["owner"]["id"] != 219898578 or not repo["permissions"]["admin"]:
        raise ValueError("Se necesita administración del repositorio previsto")
    # Repository-role 5 = repository administrator. Scope is solely the new release branch.
    spec = {"name":"Lacteoca entregas","target":"branch","enforcement":"active",
            "conditions":{"ref_name":{"include":["refs/heads/"+BRANCH],"exclude":[]}},
            "bypass_actors":[{"actor_id":5,"actor_type":"RepositoryRole","bypass_mode":"always"}],
            "rules":[{"type":"deletion"},{"type":"non_fast_forward"},{"type":"update"}]}
    matches = [r for r in api("rulesets") if r["name"] == spec["name"]]
    if not matches:
        api("rulesets", "POST", spec)
    else:
        current = api("rulesets/"+str(matches[0]["id"]))
        if any(current.get(k) != v for k,v in spec.items()):
            raise ValueError("Revisar manualmente la regla existente antes de reutilizarla")
    for stage in ("test","stage","publish","deploy","produccion"):
        path = "environments/lacteoca-mcp-" + stage
        spec = {"deployment_branch_policy":{"protected_branches":False,"custom_branch_policies":True}}
        if stage == "produccion":
            spec.update(reviewers=[{"type":"User","id":219898578}])
        current = api(path)
        if current is None:
            api(path,"PUT",spec)
        elif current["deployment_branch_policy"] != spec["deployment_branch_policy"]:
            raise ValueError("Configuración previa diferente en " + stage)
        policies = api(path+"/deployment-branch-policies")
        if policies["total_count"] == 0:
            api(path+"/deployment-branch-policies","POST",{"type":"branch","name":BRANCH})
        elif policies["total_count"] != 1 or policies["branch_policies"][0]["name"] != BRANCH:
            raise ValueError("Ramas previas diferentes en " + stage)


if __name__ == "__main__":
    main()
