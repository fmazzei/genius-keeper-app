import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from urllib.error import HTTPError

import alta
from confianza import AMBAS, DIAGNOSTICO, ENTREGA
from consultar import classify, collect, criteria, seal, PROJECT, ENV, FIELDS, REASONS

REQUEST = {"inicio":"2026-01-01T00:00:00Z", "fin":"2026-01-01T00:01:00Z", "tipo":"mcp",
           "ubicacion":"global", "certificado":"-----BEGIN CERTIFICATE-----\n"+"A"*128+"\n-----END CERTIFICATE-----\n"}


def entry(log, **fields):
    return {"resource":{"type":"cloud_run_revision", "labels":{"project_id":"geniuskeeper-36553",
            "revision_name":"mcp-chatgpt-prueba", "location":"us-central1", "service_name":"mcp-chatgpt"}},
            "logName": PROJECT+"/logs/run.googleapis.com%2F"+log, **fields}


def forbidden(code=403, reason="IAM_PERMISSION_DENIED"):
    return HTTPError("url", code, "", {}, io.BytesIO(json.dumps({"error":{"status":"PERMISSION_DENIED",
        "details":[{"reason": reason}]}}).encode()))


class Diagnostico(unittest.TestCase):
    def test_denials_pagination_and_minimization(self):
        calls = []
        def read(body, fields=None):
            calls.append(body["resourceNames"][0])
            if not calls[-1].endswith("/"+ENV):
                raise forbidden()
            if "jsonPayload.razon=" in body["filter"]:
                if body["filter"].endswith('jsonPayload.razon="invalid_token"'):
                    return {"entries":[entry("stderr")]}
                return {}
            if "pageToken" not in body:
                return {"nextPageToken":"next"}
            return {"entries":[entry("stderr", jsonPayload={"evento":"mcp_oauth_rechazo","razon":"secret-value"}),
                entry("requests", httpRequest={"status":401, "requestUrl":"never emit this"})]}
        result = collect(REQUEST, read)
        self.assertEqual(result["conteos"], [["mcp-chatgpt-prueba","401",1],["mcp-chatgpt-prueba","invalid_token",1],["mcp-chatgpt-prueba","stderr_total",1]])
        self.assertEqual([k.rsplit("/",1)[-1] for k in calls], [ENV,"geniuskeeper-36553","_AllLogs","_Default",ENV]+[ENV]*len(REASONS))
        self.assertNotIn("jsonPayload", FIELDS)

    def test_broad_read_fails_even_when_empty(self):
        with self.assertRaises(ValueError):
            collect(REQUEST, lambda *args: {})

    def test_scope_or_api_failure_is_not_a_denial(self):
        def read(body, fields=None):
            if fields:
                raise forbidden(reason="SERVICE_DISABLED")
            return {}
        with self.assertRaises(ValueError):
            collect(REQUEST, read)

    def test_bounds(self):
        for update in ({"fin":REQUEST["inicio"]},{"fin":"2026-01-01T00:16:00Z"},{"tipo":"custom"},
                       {"ubicacion":"global/views/_AllLogs"},{"inicio":'x" OR true'}):
            with self.assertRaises(ValueError):
                criteria({**REQUEST, **update})

    def test_outside_view(self):
        for field, value in [("service_name", "otro"), ("project_id","otro"), ("location","otro")]:
            e = entry("requests")
            e["resource"]["labels"][field] = value
            with self.assertRaises(ValueError):
                classify(e)

    def test_wif_paths_are_paired(self):
        self.assertEqual(AMBAS, f"({ENTREGA}) || ({DIAGNOSTICO})")
        self.assertNotIn(ENV, ENTREGA)
        for clause in (ENTREGA, DIAGNOSTICO):
            self.assertIn("assertion.ref_protected", clause)
            self.assertIn("assertion.repository_owner_id", clause)
            self.assertIn("assertion.event_name=='push'", clause)
        self.assertIn("assertion.environment=='"+ENV+"'", DIAGNOSTICO)
        self.assertNotIn("lacteoca-mcp-deploy", DIAGNOSTICO)

    def test_report_encryption(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            key, cert, cipher = (root / n for n in ("key", "cert", "report"))
            subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-subj","/CN=test",
                            "-keyout",key,"-out",cert],stderr=subprocess.DEVNULL,check=True)
            seal({"conteos":["solo-pruebas"]}, cert.read_text(), cipher)
            self.assertNotIn(b"solo-pruebas",cipher.read_bytes())
            result = subprocess.check_output(["openssl","cms","-decrypt","-binary","-inform","DER","-in",cipher,
                                              "-recip",cert,"-inkey",key])
            self.assertEqual(json.loads(result), {"conteos":["solo-pruebas"]})

    def test_provision_is_retryable_and_rejects_policy_drift(self):
        from unittest.mock import patch
        state = {"role":None, "view":None, "bindings":[], "trust":ENTREGA}
        changes = []
        def fake(*args):
            verb = args[2] if args[0] in ("logging","iam") else "project"
            if verb == "project":
                return {"projectNumber":alta.NUMBER}
            if args[1] == "buckets":
                return [{"name":PROJECT+"/locations/global/buckets/_Default","lifecycleState":"ACTIVE"}]
            if args[1] == "workload-identity-pools":
                if args[3] == "list":
                    return [{"name":"pool/providers/github-release"}]
                if args[3] == "update-oidc":
                    changes.append("trust")
                    state["trust"] = AMBAS
                    return
                return {"state":"ACTIVE","attributeMapping":alta.MAPPING,"attributeCondition":state["trust"],
                        "oidc":{"issuerUri":"https://token.actions.githubusercontent.com"}}
            key = {"roles":"role","views":"view"}[args[1]]
            if verb == "list":
                return [state[key]] if state[key] else []
            if verb == "describe":
                return state[key]
            if verb == "create":
                changes.append(key)
                state[key] = ({"name":PROJECT+"/roles/"+alta.ROLE,"stage":"GA","includedPermissions":[alta.PERMISSION]}
                              if key == "role" else {"name":PROJECT+"/locations/global/buckets/_Default/views/"+ENV,"filter":alta.FILTER})
                return
            if verb == "get-iam-policy":
                return {"bindings": state["bindings"]}
            if verb == "add-iam-policy-binding":
                changes.append("binding")
                state["bindings"] = [{"role":PROJECT+"/roles/"+alta.ROLE, "members":[alta.MEMBER]}]
                return
            self.fail(str(args))
        with patch("sys.argv",["alta.py","--aplicar"]), patch.object(alta,"g",fake), patch.object(alta,"protections"), patch("builtins.print"):
            alta.main()
            alta.main()
            self.assertEqual(changes, ["view","role","binding","trust"])
            state["view"]["filter"] = 'resource.type="cloud_run_revision"'
            with self.assertRaises(ValueError):
                alta.main()
            self.assertEqual(len(changes),4)
