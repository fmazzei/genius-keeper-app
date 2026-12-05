import json
import unittest
from urllib.error import HTTPError
from identidades import report, identity
from collections import deque


class Identidades(unittest.TestCase):
    def test_propietario_y_actor_distintos(self):
        sequence = deque([{"bindings":[{"role":"roles/owner","members":["user:owner@example.invalid"]},
            {"role":"roles/editor","members":["user:editor@example.invalid"]}]},
            {"entries":[{"timestamp":"2026-01-01T00:00:00Z","protoPayload":{
                "methodName":"iam.UpdateWorkloadIdentityPoolProvider",
                "authenticationInfo":{"principalEmail":"operator@example.invalid"}}}]}])
        result = report(lambda url,body: sequence.popleft())
        key = bytes.fromhex(result["comparacion"])
        self.assertEqual(result["propietarios_directos"],[{"id":identity(key,"OWNER@example.invalid"),"condicional":False}])
        self.assertEqual(result["eventos"][0]["id"],identity(key,"operator@example.invalid"))
        self.assertNotIn("example.invalid",json.dumps(result))

    def test_denegacion_no_borra_la_evidencia_iam(self):
        def call(url, body):
            if "getIamPolicy" in url:
                return {"bindings":[]}
            raise HTTPError(url,403,"forbidden",{},None)
        result = report(call)
        self.assertEqual(result["lectura_auditoria"],"403")
        self.assertEqual(result["eventos"],[])
