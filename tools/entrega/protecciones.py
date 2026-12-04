"""Read GitHub's public protection settings before enabling Google trust."""
import json
from urllib.request import urlopen

BASE = "https://api.github.com/repos/fmazzei/genius-keeper-app/"
BRANCH = "ops/lacteoca-release"


def get(path):
    with urlopen(BASE + path, timeout=20) as response:
        return json.load(response)


def verify():
    branch = get("branches/" + BRANCH)
    if not branch["protected"]:
        raise ValueError("Proteger primero la rama operativa")
    rules = {r["type"] for r in get("rules/branches/ops%2Flacteoca-release")}
    if not {"deletion", "non_fast_forward"} <= rules or not rules.intersection({"update", "pull_request"}):
        raise ValueError("Restringir primero las actualizaciones de la rama operativa")
    for stage in ("test","stage","publish","deploy","produccion"):
        path = "environments/lacteoca-mcp-" + stage
        env = get(path)
        if env["deployment_branch_policy"] != {"protected_branches":False,"custom_branch_policies":True}:
            raise ValueError("Restringir las ramas de " + stage)
        policy = get(path + "/deployment-branch-policies")
        if policy["total_count"] != 1 or not all(r["name"] == BRANCH and r.get("type") == "branch" for r in policy["branch_policies"]):
            raise ValueError("Revisar la rama autorizada en " + stage)
        if stage == "produccion":
            reviewers = [r["reviewer"]["id"] for rule in env["protection_rules"] if rule["type"] == "required_reviewers" for r in rule["reviewers"]]
            if reviewers != [219898578]:
                raise ValueError("Se requiere la aprobación del titular")


if __name__ == "__main__":
    verify()
