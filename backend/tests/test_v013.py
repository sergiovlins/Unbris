"""Testes da v0.1.3: títulos na reimportação, Neurônios Protegidos e demais itens da versão."""

import json
import unittest

import tempfile
import time
from pathlib import Path

import http.client
import threading

from unbris import config as config_module
from unbris import security
from unbris.config import SettingsStore
from unbris.portability import export_json, export_markdown, parse_import
from unbris.repository import ConflictError, NotFoundError, Repository, ValidationError
from unbris.server import App, create_server
from unbris.vault import VaultLockedError, VaultSession

PW = "Cerebro#Externo!2048"
NEW_PW = "Nova#Senha!Forte2468"


def setUpModule():
    global _N
    _N = security.SCRYPT_N
    security.SCRYPT_N = 2**14  # scrypt mais leve só nos testes (parâmetros ficam gravados)


def tearDownModule():
    security.SCRYPT_N = _N

DATA = {
    "neurons": [
        {"id": 1, "title": "Arquitetura", "subdata": [{"heading": "", "content": "Texto inicial"}, {"heading": "Camadas", "content": "Linha 1\n---\n# não é título\n## nem isto"}]},
        {"id": 2, "title": "Física", "subdata": [{"heading": "Leis", "content": "Três leis."}, {"heading": "", "content": "Bloco sem tópico depois de um com tópico"}]},
        {"id": 3, "title": "Vazio", "subdata": []},
    ],
    "connections": [{"source": 1, "target": 2}, {"source": 2, "target": 3}],
}


class ReimportTitlesTests(unittest.TestCase):
    def test_markdown_roundtrip_preserves_titles_subdata_and_connections(self):
        md = export_markdown(DATA, "2026-12-21T00:00:00Z")
        preview = parse_import("backup.md", md)
        self.assertEqual(preview["origin"], "unbris")
        self.assertEqual([i["prefill_title"] for i in preview["items"]], ["Arquitetura", "Física", "Vazio"])
        self.assertEqual(preview["items"][0]["subdata"], DATA["neurons"][0]["subdata"])
        self.assertEqual(preview["items"][1]["subdata"], DATA["neurons"][1]["subdata"])
        self.assertEqual(preview["items"][2]["subdata"], [])
        self.assertEqual(preview["connections"], [{"source": 0, "target": 1}, {"source": 1, "target": 2}])

    def test_legacy_markdown_export_without_markers(self):
        legacy = (
            "<!-- Exportado pelo U.N.B.R.I.S. em 2026-12-14T00:00:00Z -->\n\n"
            "# A\n\n## h\n\nc\n\n**Sinapses:** [[B]]\n\n---\n\n# B\n\ntexto B\n\n**Sinapses:** [[A]]\n"
        )
        preview = parse_import("antigo.md", legacy)
        self.assertEqual([i["prefill_title"] for i in preview["items"]], ["A", "B"])
        self.assertEqual(preview["items"][0]["subdata"], [{"heading": "h", "content": "c"}])
        self.assertEqual(preview["items"][1]["subdata"], [{"heading": "", "content": "texto B"}])
        self.assertEqual(preview["connections"], [{"source": 0, "target": 1}])

    def test_json_from_unbris_prefills_but_external_does_not(self):
        preview = parse_import("b.json", export_json(DATA, "agora"))
        self.assertEqual(preview["origin"], "unbris")
        self.assertEqual([i.get("prefill_title") for i in preview["items"]], ["Arquitetura", "Física", "Vazio"])
        external = parse_import("e.json", json.dumps([{"title": "Externo", "content": "x"}]))
        self.assertEqual(external["origin"], "external")
        self.assertNotIn("prefill_title", external["items"][0])
        self.assertEqual(external["items"][0]["source_title"], "Externo")

    def test_external_markdown_keeps_manual_title(self):
        preview = parse_import("resumo.md", "# Resumo externo\n\n## Parte\ntexto")
        self.assertEqual(preview["origin"], "external")
        self.assertNotIn("prefill_title", preview["items"][0])



class RepoCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = Repository(Path(self.tmp.name) / "t.duckdb")

    def tearDown(self):
        self.repo.close()
        self.tmp.cleanup()


class AtomicUpdateTests(RepoCase):
    def test_title_and_color_all_or_nothing(self):
        a = self.repo.create_neuron("A")
        self.repo.create_neuron("B")
        with self.assertRaises(ValidationError):
            self.repo.update_neuron(a["id"], title="Novo título", color="vermelho")
        self.assertEqual(self.repo.get_neuron(a["id"])["title"], "A")  # título não foi alterado
        with self.assertRaises(ConflictError):
            self.repo.update_neuron(a["id"], title="b", color="#123456")
        self.assertIsNone(self.repo.get_neuron(a["id"])["color"])  # cor não foi alterada
        updated = self.repo.update_neuron(a["id"], title="A2", color="#ABCDEF")
        self.assertEqual((updated["title"], updated["color"]), ("A2", "#abcdef"))
        with self.assertRaises(ValidationError):
            self.repo.update_neuron(a["id"])


class BulkImportTests(RepoCase):
    def test_bulk_import_is_fast_and_complete(self):
        self.repo.create_neuron("Já existe")
        n = 1500
        items = [{"title": f"Item {i}", "subdata": [{"heading": "h", "content": "c"}], "color": "#ff0000" if i % 2 else None} for i in range(n)]
        conns = [{"source": i, "target": (i + 1) % n} for i in range(n)] + [{"source": 0, "target": 1}]  # par repetido
        started = time.perf_counter()
        result = self.repo.import_neurons(items, conns)
        self.assertLess(time.perf_counter() - started, 5.0)
        stats = self.repo.stats()
        self.assertEqual((len(result["created"]), result["connections"]), (n, n))
        self.assertEqual((stats["neurons"], stats["subdata"], stats["connections"]), (n + 1, n, n))
        self.assertEqual(self.repo.history(days=1)["totals"]["connections_created"], n)
        self.assertEqual(self.repo.get_neuron(result["created"][1]["id"])["color"], "#ff0000")
        label = self.repo.events(kind="connections", limit=1)["items"][0]["label"]
        self.assertIn(" ↔ ", label)

    def test_bulk_import_rolls_back_on_duplicate(self):
        self.repo.create_neuron("Duplicado")
        with self.assertRaises(ConflictError):
            self.repo.import_neurons([{"title": "Novo 1"}, {"title": "duplicado"}])
        self.assertEqual(self.repo.stats()["neurons"], 1)

    def test_merge_and_new_with_connection_to_existing(self):
        old = self.repo.create_neuron("Antigo", [{"content": "x"}])
        result = self.repo.import_neurons([{"target_id": old["id"], "subdata": [{"content": "anexo"}]}, {"title": "Novo"}], [{"source": 0, "target": 1}])
        self.assertEqual(result["connections"], 1)
        again = self.repo.import_neurons([{"target_id": old["id"], "subdata": [{"content": "mais"}]}, {"target_id": result["created"][0]["id"], "subdata": [{"content": "y"}]}], [{"source": 0, "target": 1}])
        self.assertEqual(again["connections"], 0)  # Sinapse já existia



class ProtectedNeuronTests(RepoCase):
    def setUp(self):
        super().setUp()
        self.plain = self.repo.create_neuron("Público", [{"content": "texto aberto"}])
        self.secret = self.repo.create_neuron("Diário secreto", [{"heading": "Tópico íntimo", "content": "conteúdo confidencial"}])
        self.repo.add_connection(self.plain["id"], self.secret["id"])
        self.repo.vault_unlock(PW)
        self.repo.protect_neuron(self.secret["id"])

    def raw_text(self) -> str:
        rows = self.repo._all("SELECT title, title_key FROM neuron") + self.repo._all("SELECT heading, content FROM subdata") + self.repo._all("SELECT label FROM structure_event")
        return " ".join(str(v) for r in rows for v in r)

    def test_content_is_encrypted_at_rest_and_history_redacted(self):
        raw = self.raw_text()
        for secret in ("Diário secreto", "diário secreto", "Tópico íntimo", "conteúdo confidencial"):
            self.assertNotIn(secret, raw)
        self.assertIn("Público", raw)
        self.assertIn("Neurônio protegido", raw)

    def test_unlocked_access(self):
        neuron = self.repo.get_neuron(self.secret["id"])
        self.assertTrue(neuron["protected"])
        self.assertEqual(neuron["title"], "Diário secreto")
        self.assertEqual(neuron["subdata"][0]["content"], "conteúdo confidencial")
        graph = self.repo.graph()
        self.assertEqual({n["title"] for n in graph["nodes"]}, {"Público", "Diário secreto"})
        self.assertEqual(len(graph["edges"]), 1)
        self.assertEqual([p["title"] for p in self.repo.list_protected()], ["Diário secreto"])
        sub = self.repo.add_subdata(self.secret["id"], "Novo", "mais segredo")
        self.assertEqual(self.repo.update_subdata(sub["id"], "Novo 2", "segredo 2")["content"], "segredo 2")
        self.assertNotIn("segredo 2", self.raw_text())
        self.assertEqual(self.repo.rename_neuron(self.secret["id"], "Diário 2")["title"], "Diário 2")
        self.assertNotIn("Diário 2", self.raw_text())

    def test_locked_isolation(self):
        self.repo.vault_lock()
        self.assertEqual([n["title"] for n in self.repo.graph()["nodes"]], ["Público"])
        self.assertEqual(self.repo.graph()["edges"], [])
        self.assertEqual(self.repo.list_neurons()["total"], 1)
        self.assertEqual(self.repo.list_neurons()["items"][0]["connection_count"], 0)
        self.assertEqual(self.repo.search("confidencial")["total"], 0)
        stats = self.repo.stats()
        self.assertEqual((stats["neurons"], stats["subdata"], stats["connections"]), (1, 1, 0))
        self.assertEqual([n["title"] for n in self.repo.export_data()["neurons"]], ["Público"])
        self.assertEqual(self.repo.get_neuron(self.plain["id"])["connections"], [])
        for action in (lambda: self.repo.get_neuron(self.secret["id"]), lambda: self.repo.list_protected(),
                       lambda: self.repo.add_subdata(self.secret["id"], "x", "y"), lambda: self.repo.delete_neuron(self.secret["id"]),
                       lambda: self.repo.set_color(self.secret["id"], "#ff0000"), lambda: self.repo.create_neuron("Novo", protected=True)):
            with self.assertRaises(VaultLockedError):
                action()
        with self.assertRaises(NotFoundError):
            self.repo.export_data([self.secret["id"]])

    def test_duplicate_titles_and_unprotect(self):
        with self.assertRaises(ConflictError):
            self.repo.create_neuron("diário SECRETO")  # desbloqueado: detecta o título protegido
        self.repo.vault_lock()
        twin = self.repo.create_neuron("Diário secreto")  # bloqueado: o título protegido não é revelado
        self.repo.vault_unlock(PW)
        with self.assertRaises(ConflictError):
            self.repo.unprotect_neuron(self.secret["id"])
        self.repo.delete_neuron(twin["id"])
        neuron = self.repo.unprotect_neuron(self.secret["id"])
        self.assertFalse(neuron["protected"])
        self.assertIn("conteúdo confidencial", self.raw_text())
        self.assertEqual(self.repo.search("confidencial")["total"], 1)

    def test_rewrap_and_reset(self):
        self.repo.vault_rewrap(PW, NEW_PW)
        self.repo.vault_lock()
        with self.assertRaises(ValidationError):
            self.repo.vault_unlock(PW)
        self.repo.vault_unlock(NEW_PW)
        self.assertEqual(self.repo.get_neuron(self.secret["id"])["title"], "Diário secreto")
        removed = self.repo.reset_protected()
        self.assertEqual(removed, {"neurons": 1, "subdata": 1, "connections": 1})
        self.assertEqual(self.repo.stats()["neurons"], 1)  # o não protegido foi preservado
        self.assertEqual(self.repo.get_neuron(self.plain["id"])["subdata"][0]["content"], "texto aberto")
        self.assertFalse(self.repo.vault_status()["exists"])
        self.assertFalse(self.repo.vault.unlocked)

    def test_session_expires_when_idle(self):
        now = [1000.0]
        session = VaultSession(idle_seconds=900, clock=lambda: now[0])
        session.open(b"k" * 32)
        now[0] += 899
        self.assertTrue(session.unlocked)
        now[0] += 902  # 902 s sem uso desde o último acesso
        self.assertFalse(session.unlocked)


class VaultApiTests(unittest.TestCase):  # Neurônios Protegidos via API + bloqueio por tentativas
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.repo = Repository(root / "data" / "unbris.duckdb")
        self.settings_dir = root / "config"
        self.server = create_server(App(self.repo, SettingsStore(self.settings_dir), None), port=0)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.now = [1_000_000.0]
        self._clock = SettingsStore.clock
        SettingsStore.clock = staticmethod(lambda: self.now[0])

    def tearDown(self):
        SettingsStore.clock = self._clock
        self.server.shutdown()
        self.server.server_close()
        self.repo.close()
        self.tmp.cleanup()

    def req(self, method, path, body=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        headers = {"Host": f"127.0.0.1:{self.port}"}
        data = None
        if body is not None:
            data, headers["Content-Type"] = json.dumps(body).encode(), "application/json"
        conn.request(method, path, body=data, headers=headers)
        resp = conn.getresponse()
        raw = resp.read()
        conn.close()
        return resp.status, (json.loads(raw) if raw.startswith(b"{") else raw.decode())

    def test_full_flow_with_lockout_and_reset(self):
        self.assertEqual(self.req("POST", "/api/vault/unlock", {"password": PW})[0], 400)  # sem senha global
        self.assertEqual(self.req("PUT", "/api/security/export-password", {"new_password": PW})[0], 200)
        _, plain = self.req("POST", "/api/neurons", {"title": "Aberto"})
        self.assertEqual(self.req("POST", "/api/neurons", {"title": "Segredo", "protected": True})[0], 403)  # bloqueado
        status, vault = self.req("POST", "/api/vault/unlock", {"password": PW})
        self.assertEqual((status, vault["unlocked"]), (200, True))
        status, secret = self.req("POST", "/api/neurons", {"title": "Segredo", "subdata": [{"heading": "", "content": "x"}], "protected": True})
        self.assertEqual((status, secret["protected"]), (201, True))
        self.assertEqual(self.req("GET", "/api/vault/neurons")[1]["items"][0]["title"], "Segredo")
        self.req("POST", "/api/vault/lock", {})
        self.assertEqual(self.req("GET", f"/api/neurons/{secret['id']}")[1].get("locked"), True)
        # 1ª errada → 403; 2ª errada → bloqueio de 10 min; até a correta é recusada (429)
        status, err = self.req("POST", "/api/vault/unlock", {"password": "Errada#Senha!2048"})
        self.assertEqual((status, err["locked_out"]), (403, False))
        status, err = self.req("POST", "/api/vault/unlock", {"password": "Errada#Senha!2048"})
        self.assertEqual((status, err["locked_out"], err["retry_after"]), (403, True, 600))
        status, err = self.req("POST", "/api/vault/unlock", {"password": PW})
        self.assertEqual((status, err["suggest_reset"]), (429, True))
        self.assertEqual(self.req("POST", "/api/export", {"format": "json", "password": PW})[0], 429)  # vale para toda senha global
        self.assertTrue(SettingsStore(self.settings_dir).guard_status()["locked"])  # persistido (reinício)
        self.assertNotIn("password_guard", self.req("GET", "/api/settings")[1])
        self.now[0] += 601
        self.assertEqual(self.req("POST", "/api/vault/unlock", {"password": PW})[0], 200)  # expirou: libera
        self.req("POST", "/api/vault/lock", {})
        # remover a senha é recusado com Neurônios protegidos
        self.assertEqual(self.req("POST", "/api/security/export-password/remove", {"current_password": PW})[0], 409)
        # Reset exige confirmação e nova senha válida; exclui só os protegidos
        self.req("POST", "/api/vault/unlock", {"password": "Errada#Senha!2048"}); self.req("POST", "/api/vault/unlock", {"password": "Errada#Senha!2048"})
        self.assertEqual(self.req("POST", "/api/vault/reset", {"new_password": NEW_PW})[0], 400)
        self.assertEqual(self.req("POST", "/api/vault/reset", {"confirm": True, "new_password": "fraca"})[0], 400)
        self.assertEqual(self.repo.protected_count(), 1)  # nada excluído nas tentativas inválidas
        status, result = self.req("POST", "/api/vault/reset", {"confirm": True, "new_password": NEW_PW})
        self.assertEqual((status, result["removed"]["neurons"]), (200, 1))
        self.assertFalse(result["vault"]["locked_out"])
        self.assertEqual(self.req("GET", f"/api/neurons/{plain['id']}")[0], 200)  # não protegido preservado
        self.assertEqual(self.req("POST", "/api/vault/unlock", {"password": NEW_PW})[0], 200)

    def test_change_password_rewraps_vault(self):
        self.req("PUT", "/api/security/export-password", {"new_password": PW})
        self.req("POST", "/api/vault/unlock", {"password": PW})
        _, secret = self.req("POST", "/api/neurons", {"title": "Cofre", "protected": True})
        status, _ = self.req("PUT", "/api/security/export-password", {"current_password": PW, "new_password": NEW_PW})
        self.assertEqual(status, 200)
        self.req("POST", "/api/vault/lock", {})
        self.assertEqual(self.req("POST", "/api/vault/unlock", {"password": NEW_PW})[0], 200)
        self.assertEqual(self.req("GET", f"/api/neurons/{secret['id']}")[1]["title"], "Cofre")



class KeepAliveBodyTests(VaultApiTests):  # correção: corpo não lido corrompia a requisição seguinte
    def test_unread_body_does_not_break_next_request_on_same_connection(self):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        headers = {"Host": f"127.0.0.1:{self.port}", "Content-Type": "application/json"}
        for path, body, ctype in (("/api/vault/lock", b"{}", "application/json"), ("/api/neurons", b"texto", "text/plain")):
            conn.request("POST", path, body=body, headers={**headers, "Content-Type": ctype})
            conn.getresponse().read()
            conn.request("GET", "/api/graph", headers=headers)  # mesma conexão (keep-alive)
            response = conn.getresponse()
            self.assertEqual(response.status, 200, path)
            response.read()
        conn.close()

    def test_full_flow_with_lockout_and_reset(self):  # já coberto na classe base
        pass

    def test_change_password_rewraps_vault(self):  # já coberto na classe base
        pass


if __name__ == "__main__":
    unittest.main()
