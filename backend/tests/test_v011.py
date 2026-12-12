"""Testes da v0.1.1: duplicados, cores, histórico, marcos, exportação protegida e migração do esquema v1 → v2."""

import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path

import duckdb

from unbris import security
from unbris.config import SettingsStore
from unbris.repository import ConflictError, Repository, ValidationError
from unbris.server import App, create_server

STRONG = "Cerebro#Externo!2048"  # 12+ caracteres, com sinal, sem sequência numérica


def setUpModule():
    # scrypt mais leve só nos testes (os parâmetros ficam gravados no verificador/arquivo).
    global _ORIGINAL_N
    _ORIGINAL_N = security.SCRYPT_N
    security.SCRYPT_N = 2**14


def tearDownModule():
    security.SCRYPT_N = _ORIGINAL_N


class RepoCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = Path(self.tmp.name) / "unbris.duckdb"
        self.repo = Repository(self.db)

    def tearDown(self):
        self.repo.close()
        self.tmp.cleanup()


class MigrationTests(unittest.TestCase):
    def test_v1_database_is_migrated_without_data_loss(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "v1.duckdb"
            c = duckdb.connect(str(path))
            c.execute("CREATE SEQUENCE neuron_id_seq START 1; CREATE SEQUENCE subdata_id_seq START 1; CREATE SEQUENCE connection_id_seq START 1")
            c.execute("CREATE TABLE schema_meta (key VARCHAR PRIMARY KEY, value VARCHAR NOT NULL)")
            c.execute("INSERT INTO schema_meta VALUES ('schema_version', '1')")
            c.execute("CREATE TABLE neuron (id BIGINT PRIMARY KEY DEFAULT nextval('neuron_id_seq'), title VARCHAR NOT NULL, title_key VARCHAR NOT NULL UNIQUE, created_at TIMESTAMP NOT NULL, updated_at TIMESTAMP NOT NULL)")
            c.execute("CREATE TABLE subdata (id BIGINT PRIMARY KEY DEFAULT nextval('subdata_id_seq'), neuron_id BIGINT NOT NULL, heading VARCHAR NOT NULL DEFAULT '', content VARCHAR NOT NULL DEFAULT '', position INTEGER NOT NULL, created_at TIMESTAMP NOT NULL, updated_at TIMESTAMP NOT NULL)")
            c.execute("CREATE TABLE connection (id BIGINT PRIMARY KEY DEFAULT nextval('connection_id_seq'), source_id BIGINT NOT NULL, target_id BIGINT NOT NULL, created_at TIMESTAMP NOT NULL, UNIQUE (source_id, target_id), CHECK (source_id < target_id))")
            c.execute("INSERT INTO neuron (title, title_key, created_at, updated_at) VALUES ('A', 'a', TIMESTAMP '2026-12-01 10:00', TIMESTAMP '2026-12-01 10:00'), ('B', 'b', TIMESTAMP '2026-12-02 10:00', TIMESTAMP '2026-12-02 10:00')")
            c.execute("INSERT INTO subdata (neuron_id, heading, content, position, created_at, updated_at) VALUES (1, 'h', 'c', 0, now(), now())")
            c.execute("INSERT INTO connection (source_id, target_id, created_at) VALUES (1, 2, TIMESTAMP '2026-12-03 10:00')")
            c.close()
            repo = Repository(path)
            try:
                self.assertEqual(repo._one("SELECT value FROM schema_meta")[0], "2")
                stats = repo.stats()
                self.assertEqual((stats["neurons"], stats["subdata"], stats["connections"]), (2, 1, 1))
                hist = repo.history(days=30)["totals"]
                self.assertEqual((hist["neurons_created"], hist["connections_created"]), (2, 1))
                self.assertEqual(repo.events()["items"][0]["label"], "A ↔ B")
                repo.set_color(1, "#FF0000")
                self.assertEqual(repo.get_neuron(1)["color"], "#ff0000")
            finally:
                repo.close()
            repo = Repository(path)  # reabrir não repete a migração
            try:
                self.assertEqual(repo.history(days=30)["totals"]["neurons_created"], 2)
            finally:
                repo.close()


class ColorTests(RepoCase):
    def test_color_persists_and_validates(self):
        n = self.repo.create_neuron("Cor")
        self.assertIsNone(n["color"])
        before = n["updated_at"]
        self.assertEqual(self.repo.set_color(n["id"], "#AbCdEf")["color"], "#abcdef")
        self.repo.close()
        self.repo = Repository(self.db)  # sobrevive à reinicialização
        neuron = self.repo.get_neuron(n["id"])
        self.assertEqual(neuron["color"], "#abcdef")
        self.assertEqual(neuron["updated_at"], before)
        self.assertEqual(self.repo.graph()["nodes"][0]["color"], "#abcdef")
        self.assertEqual(self.repo.list_neurons()["items"][0]["color"], "#abcdef")
        for bad in ("red", "#fff", "#gggggg", 5):
            with self.assertRaises(ValidationError):
                self.repo.set_color(n["id"], bad)
        self.assertIsNone(self.repo.set_color(n["id"], None)["color"])


class DuplicateTests(RepoCase):
    def test_conflict_reports_existing_and_lookup(self):
        n = self.repo.create_neuron("Física")
        with self.assertRaises(ConflictError) as ctx:
            self.repo.create_neuron("  FÍSICA ")
        self.assertEqual(ctx.exception.extra["existing"], {"id": n["id"], "title": "Física"})
        self.assertEqual(self.repo.lookup_title("física"), {"exists": True, "id": n["id"], "title": "Física"})
        self.assertEqual(self.repo.lookup_title("Química"), {"exists": False})

    def test_import_can_merge_into_existing(self):
        n = self.repo.create_neuron("Aula", [{"content": "primeiro"}])
        other = self.repo.create_neuron("Outro")
        result = self.repo.import_neurons(
            [{"target_id": n["id"], "subdata": [{"heading": "Novo", "content": "anexado"}]}, {"title": "Nova", "subdata": []}],
            [{"source": 0, "target": 1}],
        )
        self.assertEqual(result["merged"], [{"id": n["id"], "title": "Aula", "subdata_added": 1}])
        self.assertEqual([c["title"] for c in result["created"]], ["Nova"])
        neuron = self.repo.get_neuron(n["id"])
        self.assertEqual([s["content"] for s in neuron["subdata"]], ["primeiro", "anexado"])
        self.assertEqual(neuron["connections"][0]["title"], "Nova")
        self.assertEqual(self.repo.stats()["neurons"], 3)
        with self.assertRaises(ValidationError):
            self.repo.import_neurons([{"target_id": other["id"], "subdata": []}])


class HistoryTests(RepoCase):
    def test_counts_creations_including_deleted(self):
        a = self.repo.create_neuron("A")
        b = self.repo.create_neuron("B")
        conn = self.repo.add_connection(a["id"], b["id"])
        self.repo.delete_connection(conn["id"])
        self.repo.add_connection(a["id"], b["id"])
        self.repo.delete_neuron(b["id"])
        h = self.repo.history(days=7, tz_offset_minutes=180)
        t = h["totals"]
        self.assertEqual((t["neurons_created"], t["connections_created"]), (2, 2))
        self.assertEqual((t["neurons_deleted"], t["connections_deleted"]), (1, 2))
        self.assertEqual((t["neurons_existing"], t["connections_existing"]), (1, 0))
        self.assertEqual(len(h["series"]), 7)
        self.assertEqual(h["series"][-1]["cumulative_neurons"], 2)
        self.assertEqual(sum(d["neurons"] for d in h["series"]), 2)
        kinds = [e["kind"] for e in self.repo.events(limit=50)["items"]]
        self.assertEqual(kinds.count("neuron_deleted"), 1)
        self.assertEqual(self.repo.events(kind="connections")["total"], 4)
        with self.assertRaises(ValidationError):
            self.repo.history(days=0)
        with self.assertRaises(ValidationError):
            self.repo.events(kind="x")

    def test_import_events_marked(self):
        self.repo.import_neurons([{"title": "I1"}, {"title": "I2"}], [{"source": 0, "target": 1}])
        sources = {e["source"] for e in self.repo.events()["items"]}
        self.assertEqual(sources, {"import"})


class MilestoneTests(RepoCase):
    def test_no_thresholds_no_notifications(self):
        self.repo.create_neuron("A")
        self.assertEqual(self.repo.notifications()["items"], [])

    def test_thresholds_notify_once(self):
        limits = {"neurons": [2, 3], "connections": [1]}
        self.repo.milestones_provider = lambda: limits
        a = self.repo.create_neuron("A")
        self.assertEqual(self.repo.notifications()["unread"], 0)
        b = self.repo.create_neuron("B")
        self.assertEqual([n["threshold"] for n in self.repo.notifications()["items"]], [2])
        self.repo.delete_neuron(b["id"])
        self.repo.create_neuron("B2")  # total criado = 3, mesmo com exclusão
        self.repo.add_connection(a["id"], self.repo.lookup_title("B2")["id"])
        notes = self.repo.notifications()
        self.assertEqual(notes["unread"], 3)
        self.assertIn("Marco alcançado: 1 Sinapse criada.", [n["message"] for n in notes["items"]])
        self.repo.create_neuron("C")
        self.assertEqual(self.repo.notifications()["unread"], 3)  # não repete
        first = notes["items"][0]["id"]
        self.repo.mark_notifications_read(first)
        self.assertEqual(self.repo.notifications()["unread"], 2)
        self.repo.mark_notifications_read()
        self.assertEqual(self.repo.notifications()["unread"], 0)

    def test_new_threshold_already_reached(self):
        self.repo.create_neuron("A")
        self.repo.milestones_provider = lambda: {"neurons": [1], "connections": []}
        self.assertEqual(self.repo.evaluate_milestones(), 1)
        self.assertEqual(self.repo.evaluate_milestones(), 0)


class SecurityTests(unittest.TestCase):
    def test_password_policy(self):
        self.assertEqual(security.password_problems(STRONG), [])
        self.assertTrue(security.password_problems("Curta#1"))  # < 12
        self.assertTrue(security.password_problems("SemSinalNenhum2048"))  # sem sinal
        for seq in ("Senha#forte123x", "Senha#forte987x", "abc#defgh4567"):
            self.assertTrue(any("sequência" in p for p in security.password_problems(seq)), seq)
        self.assertEqual(security.password_problems("Senha#forte13579"), [])  # dígitos sem sequência

    def test_verifier_never_contains_password(self):
        v = security.make_verifier(STRONG)
        self.assertNotIn(STRONG, json.dumps(v))
        self.assertTrue(security.check_verifier(STRONG, v))
        self.assertFalse(security.check_verifier(STRONG + "x", v))
        with self.assertRaises(ValidationError):
            security.make_verifier("fraca")

    def test_encrypt_decrypt_and_tamper(self):
        envelope_text = security.encrypt_export('{"neurons": []}', "json", STRONG)
        self.assertNotIn("neurons", envelope_text)
        env = security.parse_envelope(envelope_text)
        self.assertEqual(security.decrypt_export(env, STRONG), ('{"neurons": []}', "json"))
        with self.assertRaises(ValidationError):
            security.decrypt_export(env, "Outra#Senha!2048")
        tampered = dict(env, inner_format="md")  # cabeçalho é autenticado (AAD)
        with self.assertRaises(ValidationError):
            security.decrypt_export(tampered, STRONG)
        self.assertIsNone(security.parse_envelope('{"neurons": []}'))


class ApiV011Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        root = Path(cls.tmp.name)
        cls.repo = Repository(root / "data" / "unbris.duckdb")
        cls.settings_dir = root / "config"
        cls.server = create_server(App(cls.repo, SettingsStore(cls.settings_dir), None), port=0)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.repo.close()
        cls.tmp.cleanup()

    def req(self, method, path, body=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        headers = {"Host": f"127.0.0.1:{self.port}"}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        conn.request(method, path, body=data, headers=headers)
        resp = conn.getresponse()
        raw = resp.read()
        ctype = resp.getheader("Content-Type", "")
        disposition = resp.getheader("Content-Disposition", "")
        conn.close()
        payload = json.loads(raw) if ctype.startswith("application/json") else raw.decode()
        return resp.status, payload, disposition

    def test_protected_export_import_flow(self):
        self.req("POST", "/api/neurons", {"title": "Segredo", "subdata": [{"heading": "", "content": "conteúdo sigiloso"}]})
        status, body, _ = self.req("POST", "/api/export", {"format": "json", "password": STRONG})
        self.assertEqual(status, 400)  # nenhuma senha cadastrada
        status, body, _ = self.req("PUT", "/api/security/export-password", {"new_password": "fraca"})
        self.assertEqual(status, 400)
        status, settings, _ = self.req("PUT", "/api/security/export-password", {"new_password": STRONG})
        self.assertEqual((status, settings["export_password_set"]), (200, True))
        stored = (self.settings_dir / "settings.json").read_text(encoding="utf-8")
        self.assertNotIn(STRONG, stored)
        self.assertNotIn("export_password", self.req("GET", "/api/settings")[1])
        status, _, _ = self.req("POST", "/api/export", {"format": "json", "password": "Errada#Senha!2048"})
        self.assertEqual(status, 403)
        status, envelope, disposition = self.req("POST", "/api/export", {"format": "json", "password": STRONG})
        self.assertEqual(status, 200)
        self.assertIn(".unbris", disposition)
        self.assertNotIn("sigiloso", envelope)
        status, preview, _ = self.req("POST", "/api/import/preview", {"filename": "x.unbris", "content": envelope})
        self.assertEqual(preview, {"encrypted": True})
        status, err, _ = self.req("POST", "/api/import/preview", {"filename": "x.unbris", "content": envelope, "password": "Errada#Senha!2048"})
        self.assertEqual(status, 400)
        status, preview, _ = self.req("POST", "/api/import/preview", {"filename": "x.unbris", "content": envelope, "password": STRONG})
        self.assertEqual(status, 200)
        item = next(i for i in preview["items"] if i["source_title"] == "Segredo")
        self.assertEqual(item["subdata"][0]["content"], "conteúdo sigiloso")
        status, _, _ = self.req("PUT", "/api/security/export-password", {"current_password": "Errada#Senha!2048", "new_password": "Nova#Senha!Forte"})
        self.assertEqual(status, 403)
        status, settings, _ = self.req("POST", "/api/security/export-password/remove", {"current_password": STRONG})
        self.assertFalse(settings["export_password_set"])
        status, policy, _ = self.req("POST", "/api/security/password-policy", {"password": "abc123"})
        self.assertGreaterEqual(len(policy["problems"]), 3)

    def test_conflict_payload_color_history_notifications(self):
        _, n, _ = self.req("POST", "/api/neurons", {"title": "Marco"})
        status, err, _ = self.req("POST", "/api/neurons", {"title": "marco"})
        self.assertEqual((status, err["existing"]["id"]), (409, n["id"]))
        _, look, _ = self.req("GET", "/api/neurons/lookup?title=MARCO")
        self.assertTrue(look["exists"])
        status, updated, _ = self.req("PUT", f"/api/neurons/{n['id']}", {"color": "#123abc"})
        self.assertEqual(updated["color"], "#123abc")
        self.assertEqual(self.req("PUT", f"/api/neurons/{n['id']}", {})[0], 400)
        status, hist, _ = self.req("GET", "/api/history?days=7&tz_offset=180")
        self.assertEqual((status, len(hist["series"])), (200, 7))
        status, _, _ = self.req("GET", "/api/history?days=9999")
        self.assertEqual(status, 400)
        status, events, _ = self.req("GET", "/api/history/events?kind=neurons")
        self.assertGreaterEqual(events["total"], 1)
        status, s, _ = self.req("PUT", "/api/settings", {"milestones": {"neurons": [1, 1], "connections": []}})
        self.assertEqual(s["milestones"]["neurons"], [1])
        _, notes, _ = self.req("GET", "/api/notifications")
        self.assertGreaterEqual(notes["unread"], 1)
        _, notes, _ = self.req("POST", "/api/notifications/read", {})
        self.assertEqual(notes["unread"], 0)
        self.assertEqual(self.req("PUT", "/api/settings", {"milestones": {"neurons": [0]}})[0], 400)
        self.assertEqual(self.req("PUT", "/api/settings", {"milestones": {"neurons": [True]}})[0], 400)


if __name__ == "__main__":
    unittest.main()
