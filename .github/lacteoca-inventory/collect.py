"""Consulta exclusivamente metadatos de gestión. La salida se cifra en el workflow."""

import http.client
import json
import os
from urllib.parse import urlencode

PROJECT = "geniuskeeper-36553"
NUMBER = "362565450545"
REGION = "us-central1"


def fetch(host, path, params, token):
    connection = http.client.HTTPSConnection(host, timeout=15)
    try:
        connection.request("GET", f"{path}?{urlencode(params)}", headers={
            "Authorization": f"Bearer {token}", "Accept": "application/json",
        })
        response = connection.getresponse()
        if response.status != 200:
            return response.status, {}
        return response.status, json.load(response)
    except (OSError, http.client.HTTPException, ValueError):
        return 0, {}
    finally:
        connection.close()


def field_mask(fields):
    return ",".join(f"{key}({field_mask(children)})" if children else key for key, children in fields.items())


def project(data, fields):
    return {
        key: project(data[key], children) if children else data[key]
        for key, children in fields.items() if key in data
    }


def list_resources(host, path, key, fields, token, **params):
    items = []
    for _ in range(20):
        status, data = fetch(
            host, path, {**params, "fields": f"nextPageToken,{key}({field_mask(fields)})"}, token,
        )
        if status != 200:
            return {"http": status, "completo": False}
        items.extend(project(item, fields) for item in data.get(key, []))
        next_page = data.get("nextPageToken")
        if not next_page:
            return {"http": 200, "completo": True, "resultados": items}
        params["pageToken"] = next_page
    return {"http": 200, "completo": False, "resultados": items}


def collect(token):
    project_fields = dict.fromkeys(["name", "projectId", "state"])
    status, project_data = fetch(
        "cloudresourcemanager.googleapis.com", f"/v3/projects/{NUMBER}",
        {"fields": field_mask(project_fields)}, token,
    )
    inventory = {
        "sha": os.environ.get("GITHUB_SHA"),
        "proyecto": {"http": status, "datos": project(project_data, project_fields)},
    }
    if status != 200 or project_data.get("projectId") != PROJECT:
        return inventory

    inventory["apis"] = list_resources(
        "serviceusage.googleapis.com", f"/v1/projects/{NUMBER}/services", "services",
        {"config": {"name": None}, "state": None}, token, filter="state:ENABLED", pageSize=200,
    )
    inventory["cloudRun"] = list_resources(
        "run.googleapis.com", f"/v2/projects/{PROJECT}/locations/{REGION}/services", "services",
        {
            "name": None, "ingress": None, "invokerIamDisabled": None,
            "scaling": dict.fromkeys(["minInstanceCount", "maxInstanceCount"]),
        }, token,
        pageSize=100,
    )
    inventory["artifactRegistry"] = list_resources(
        "artifactregistry.googleapis.com", f"/v1/projects/{PROJECT}/locations/{REGION}/repositories",
        "repositories", {
            "name": None, "format": None, "mode": None,
            "vulnerabilityScanningConfig": dict.fromkeys(["enablementState", "enablementConfig"]),
        }, token, pageSize=100,
    )
    inventory["cuentasDeServicio"] = list_resources(
        "iam.googleapis.com", f"/v1/projects/{PROJECT}/serviceAccounts", "accounts",
        dict.fromkeys(["email", "disabled"]), token, pageSize=100,
    )
    database_fields = dict.fromkeys(["name", "locationId", "type", "databaseEdition"])
    status, database = fetch(
        "firestore.googleapis.com", f"/v1/projects/{PROJECT}/databases/(default)",
        {"fields": field_mask(database_fields)}, token,
    )
    inventory["firestore"] = {"http": status, "datos": project(database, database_fields)}
    return inventory


if __name__ == "__main__":
    # El token no se imprime, ni se incluye el cuerpo de errores HTTP.
    print(json.dumps(collect(os.environ["INVENTORY_ACCESS_TOKEN"]), separators=(",", ":")))
