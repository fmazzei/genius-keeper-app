import copy
import base64
import json
import os
import unittest
from unittest.mock import patch

import evidencia
import trafico
from solicitud import validate


class Controles(unittest.TestCase):
    def setUp(self):
        self.service = {"reconciling":False, "terminalCondition":{"state":"CONDITION_SUCCEEDED"},
                        "invokerIamDisabled":True, "template":{"containers":[{}], "serviceAccount":trafico.SA,
                        "scaling":{"maxInstanceCount":3}}, "trafficStatuses":[{"type":"LATEST","revision":"mcp-chatgpt-live","percent":100},
                        {"revision":"mcp-chatgpt-older","tag":"otra"}]}

    def test_se_fija_revision_concreta(self):
        active, targets = trafico.snapshot(self.service)
        original = trafico.tags(targets)
        result = trafico.route(active, dict(original, azul="mcp-chatgpt-test"))
        self.assertEqual(result[0], {"type":trafico.REV, "revision":"mcp-chatgpt-live","percent":100})
        self.assertEqual(trafico.tags(result)["otra"], original["otra"])
        self.assertEqual(sum(r["percent"] for r in result if r["revision"] == "mcp-chatgpt-test"), 0)

    def test_detiene_trafico_dividido(self):
        self.service["trafficStatuses"][0]["percent"] = 95
        self.service["trafficStatuses"][1]["percent"] = 5
        with self.assertRaises(ValueError):
            trafico.snapshot(self.service)

    def test_maximo_definido_en_el_servicio_y_trafico_latest(self):
        self.service["scaling"] = self.service["template"].pop("scaling")
        self.service["trafficStatuses"][0] = {
            "type": "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST", "percent": 100,
        }
        self.service["latestReadyRevision"] = "mcp-chatgpt-live"
        self.assertEqual(trafico.snapshot(self.service)[0], "mcp-chatgpt-live")
        self.service["scaling"]["maxInstanceCount"] = 0
        with self.assertRaisesRegex(ValueError, "Máximo efectivo"):
            trafico.snapshot(self.service)

    def test_identidad_o_minimo(self):
        for k, value in [("serviceAccount","unexpected"), ("scaling", {"minInstanceCount":1, "maxInstanceCount":3})]:
            with self.subTest(k=k), self.assertRaises(ValueError):
                s = copy.deepcopy(self.service)
                s["template"][k] = value
                trafico.snapshot(s)

    def test_falta_control_concurrencia(self):
        with patch("trafico.google") as api, self.assertRaises(ValueError):
            trafico.patch(self.service, {"traffic":[]})
        api.assert_not_called()

    def test_solicitud_no_admite_shell_o_imagen_libre(self):
        for req in [{"accion":"compilar","sha":"$(id)"}, {"accion":"publicar","sha":"a"*40,"digest":"sha256:"+"0"*64,"archivo":"0"*64,"url":"https://otro"}]:
            with self.subTest(req=req), self.assertRaises(ValueError):
                validate(req)

    def test_promocion_rechaza_evidencia_de_otra_rama(self):
        with patch("evidencia.github",return_value={"conclusion":"success","head_branch":"main"}), self.assertRaises(ValueError):
            evidencia.check({"evidencia":"https://github.com/fmazzei/genius-keeper-app/actions/runs/1"})

    def test_fallo_antes_de_cambiar_si_la_activa_difiere(self):
        from io import StringIO
        with patch("builtins.open", return_value=StringIO('{"accion":"candidata","actual":"otra"}')), patch("trafico.google", return_value=self.service), patch("trafico.patch") as mutate, self.assertRaises(ValueError):
            trafico.main()
        mutate.assert_not_called()

    def test_verificacion_de_revision_es_solo_lectura(self):
        from io import StringIO
        active = "mcp-chatgpt-live"
        revision_path = trafico.BASE + f"/services/{trafico.SERVICE}/revisions/{active}"
        responses = [self.service, {"bindings": []}, {"name": revision_path}]
        request = json.dumps({"accion": "verificar", "actual": active, "digest": "sha256:" + "b" * 64})
        with patch("builtins.open", return_value=StringIO(request)), patch("trafico.google", side_effect=responses) as api, patch("trafico.image_for") as digest, patch("trafico.patch") as mutate:
            trafico.main()
        self.assertEqual(api.call_args.args, (revision_path,))
        digest.assert_called_once_with(active)
        mutate.assert_not_called()

    def test_fallo_de_sonda_retira_la_etiqueta_sin_cambiar_produccion(self):
        from io import StringIO
        sha, digest = "a"*40, "sha256:"+"b"*64
        req = {"accion":"candidata", "actual":"mcp-chatgpt-live","sha":sha,"digest":digest}
        live = {"serviceAccount":trafico.SA, "containers":[{"env":[{"name":"CHATGPT_MCP_RESOURCE","value":"https://example.invalid/mcp"},{"name":"CHATGPT_MCP_ISSUER","value":"https://id.invalid/"}]}]}
        self.service["etag"] = "1"
        def api(url):
            if url == trafico.API:
                return self.service
            if url.endswith("getIamPolicy"):
                return {"bindings":[]}
            return live
        def update(service, fields):
            status = copy.deepcopy(service)
            status["trafficStatuses"] = copy.deepcopy(fields["traffic"])
            for target in status["trafficStatuses"]:
                if target.get("tag") == "azul":
                    target["uri"] = "https://azul---mcp-chatgpt-test.a.run.app"
            return status
        env = {"ORIGIN_AZUL":"https://azul---mcp-chatgpt-test.a.run.app","GITHUB_RUN_ID":"123","GITHUB_RUN_ATTEMPT":"1"}
        with patch("builtins.open", return_value=StringIO(json.dumps(req))), patch.dict(os.environ,env), patch("trafico.google", side_effect=api), patch("trafico.patch", side_effect=update) as ops, patch("trafico.image_for", return_value=trafico.IMAGE+"@"+digest), patch("trafico.probe",side_effect=ValueError("sonda")), self.assertRaisesRegex(ValueError,"sonda"):
            trafico.main()
        self.assertEqual(len(ops.call_args_list),2)
        before, after = [call.args[1]["traffic"] for call in ops.call_args_list]
        self.assertEqual(before[0],after[0])
        self.assertNotIn("azul",trafico.tags(after))
        self.assertEqual(trafico.tags(after),{"otra":"mcp-chatgpt-older"})

    def test_promocion_y_restauracion_solo_cambian_trafico(self):
        from io import StringIO
        active, candidate = "mcp-chatgpt-live", "mcp-chatgpt-c12-1"
        sha, digest = "a"*40, "sha256:"+"b"*64
        url = "https://azul---mcp-chatgpt-test.a.run.app"
        self.service["trafficStatuses"].append({"tag":"azul","uri":url,"revision":candidate})
        env = {"ORIGIN_AZUL":url,"ORIGIN_VERDE":url.replace("azul","verde")}
        def api(path):
            if path == trafico.API:
                return self.service
            if path.endswith("getIamPolicy"):
                return {"bindings":[]}
            return {"containers":[{"env":[{"name":"CHATGPT_MCP_RESOURCE","value":"https://example.invalid/mcp"},{"name":"CHATGPT_MCP_ISSUER","value":"https://id.invalid/"}]}]}
        def update(service, fields):
            self.assertEqual(set(fields),{"traffic"})
            self.service["trafficStatuses"] = copy.deepcopy(fields["traffic"])
            return self.service
        for action, current, dest in [("promover",active,candidate),("restaurar",candidate,active)]:
            req = {"accion":action,"actual":current,"destino":dest,"sha":sha,"digest":digest}
            with patch("builtins.open",return_value=StringIO(json.dumps(req))), patch.dict(os.environ,env), patch("trafico.google",side_effect=api), patch("trafico.image_for",return_value=trafico.IMAGE+"@"+digest), patch("trafico.patch",side_effect=update), patch("trafico.probe"), patch("builtins.print"):
                trafico.main()
            actual, targets = trafico.snapshot(self.service)
            self.assertEqual(actual,dest)
            self.assertEqual(trafico.tags(targets)["anterior"],current)
            self.assertEqual(trafico.tags(targets)["otra"],"mcp-chatgpt-older")

    def test_no_se_sustituye_la_imagen_autorizada(self):
        with self.assertRaisesRegex(ValueError,"autorización"):
            validate({"accion":"candidata","sha":"4cc992e22306c22c059b53536d1dc25bf91b4eb5","actual":"mcp-chatgpt-live","digest":"sha256:"+"0"*64})

    def test_bypass_sin_voto_del_titular_no_concede_trafico(self):
        reviews = [{"state":"approved","user":{"id":123},"environments":[{"name":"lacteoca-mcp-produccion"}]}]
        with patch.dict(os.environ, {"GITHUB_RUN_ID":"1"}), patch("evidencia.github", return_value=reviews), self.assertRaises(ValueError):
            evidencia.explicit_approval()

    def test_promocion_exige_evidencia_exacta(self):
        req={"accion":"candidata","sha":"a"*40,"digest":"sha256:"+"0"*64,"actual":"mcp-chatgpt-live"}
        run={"conclusion":"success","head_branch":"ops/lacteoca-release","head_sha":"b"*40,"event":"push","head_repository":{"id":1035550668},"path":".github/workflows/lacteoca-mcp-release.yml","run_attempt":1}
        calls=[run,{"jobs":[{"name":"candidata","conclusion":"success"}]},{"content":base64.b64encode(json.dumps(req).encode()).decode()}]
        promote=dict(req, accion="promover", destino="mcp-chatgpt-c12-1", evidencia="https://github.com/fmazzei/genius-keeper-app/actions/runs/12")
        with patch("evidencia.github",side_effect=calls):
            evidencia.check(promote)
        with patch("evidencia.github",side_effect=calls), self.assertRaises(ValueError):
            evidencia.check(dict(promote, destino="mcp-chatgpt-c13-1"))


if __name__ == "__main__":
    unittest.main()
