import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path

from unbris.config import SettingsStore
from unbris.portability import export_json, export_markdown, parse_import
from unbris.repository import Repository, ValidationError
from unbris.server import App, create_server


class ParseImportTests(unittest.TestCase):
    def test_markdown_never_applies_title(self):
        md = "# Título do arquivo\n\nIntro\n\n## Parte A\nTexto A\n```\n## não é título\n```\n## Parte B\nTexto B\n"
        preview = parse_import("resumo.md", md)
        item = preview["items"][0]
        self.assertEqual(item["source_title"], "Título do arquivo")
        self.assertNotIn("title", item)
        self.assertEqual([s["heading"] for s in item["subdata"]], ["", "Parte A", "Parte B"])
        self.assertIn("## não é título", item["subdata"][1]["content"])

    def test_txt(self):
        preview = parse_import("a.TXT", "  linha 1\nlinha 2 ")
        self.assertEqual(preview["items"][0]["subdata"][0]["content"], "linha 1\nlinha 2")
        with self.assertRaises(ValidationError):
            parse_import("a.txt", "   ")

    def test_json_export_roundtrip(self):
        exported = export_json(
            {
                "neurons": [
                    {"id": 7, "title": "A", "subdata": [{"heading": "h", "content": "c"}]},
                    {"id": 9, "title": "B", "subdata": []},
                ],
                "connections": [{"source": 7, "target": 9}],
            },
            "2026-12-11T00:00:00Z",
        )
        preview = parse_import("x.json", exported)
        self.assertEqual([i["source_title"] for i in preview["items"]], ["A", "B"])
        self.assertEqual(preview["connections"], [{"source": 0, "target": 1}])

    def test_unsupported_and_invalid(self):
        with self.assertRaises(ValidationError):
            parse_import("a.pdf", "x")
        with self.assertRaises(ValidationError):
            parse_import("a.json", "{nope")

    def test_markdown_export(self):
        md = export_markdown(
            {
                "neurons": [
                    {"id": 1, "title": "A", "subdata": [{"heading": "h", "content": "c"}]},
                    {"id": 2, "title": "B", "subdata": []},
                ],
                "connections": [{"source": 1, "target": 2}],
            },
            "agora",
        )
        self.assertIn("# A", md)
        self.assertIn("## h", md)
        self.assertIn("[[B]]", md)


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        root = Path(cls.tmp.name)
        static = root / "dist"
        static.mkdir()
        (static / "index.html").write_text("<!doctype html><title>UNBRIS</title>", encoding="utf-8")
        (root / "segredo.txt").write_text("não deve vazar", encoding="utf-8")
        cls.repo = Repository(root / "data" / "unbris.duckdb")
        cls.settings_dir = root / "config"
        cls.server = create_server(App(cls.repo, SettingsStore(cls.settings_dir), static), port=0)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.repo.close()
        cls.tmp.cleanup()

    def request(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        hdrs = {"Host": f"127.0.0.1:{self.port}"}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            hdrs["Content-Type"] = "application/json"
        hdrs.update(headers or {})
        conn.request(method, path, body=data, headers=hdrs)
        resp = conn.getresponse()
        raw = resp.read()
        conn.close()
        ctype = resp.getheader("Content-Type", "")
        return resp.status, (json.loads(raw) if ctype.startswith("application/json") else raw.decode())

    def test_full_flow(self):
        status, _ = self.request("GET", "/api/health")
        self.assertEqual(status, 200)
        status, a = self.request("POST", "/api/neurons", {"title": "API A", "subdata": [{"heading": "x", "content": "busca-api"}]})
        self.assertEqual(status, 201)
        status, err = self.request("POST", "/api/neurons", {"title": "api a"})
        self.assertEqual(status, 409)
        self.assertIn("Já existe", err["error"])
        status, _ = self.request("POST", "/api/neurons", {"title": ""})
        self.assertEqual(status, 400)
        _, b = self.request("POST", "/api/neurons", {"title": "API B"})
        status, conn = self.request("POST", "/api/connections", {"source_id": a["id"], "target_id": b["id"]})
        self.assertEqual(status, 201)
        status, sub = self.request("POST", f"/api/neurons/{b['id']}/subdata", {"heading": "t", "content": "c"})
        self.assertEqual(status, 201)
        status, sub = self.request("PUT", f"/api/subdata/{sub['id']}", {"heading": "t2", "content": "c2"})
        self.assertEqual(sub["heading"], "t2")
        status, res = self.request("GET", "/api/search?q=busca-api")
        self.assertEqual([i["id"] for i in res["items"]], [a["id"]])
        status, graph = self.request("GET", "/api/graph")
        self.assertEqual(len(graph["edges"]), 1)
        status, exported = self.request("GET", "/api/export?format=md")
        self.assertEqual(status, 200)
        self.assertIn("# API A", exported)
        status, renamed = self.request("PUT", f"/api/neurons/{a['id']}", {"title": "API A renomeado"})
        self.assertEqual(renamed["title"], "API A renomeado")
        status, deleted = self.request("DELETE", f"/api/neurons/{a['id']}")
        self.assertEqual(deleted, {"subdata_removed": 1, "connections_removed": 1})
        status, _ = self.request("GET", f"/api/neurons/{a['id']}")
        self.assertEqual(status, 404)
        status, _ = self.request("DELETE", f"/api/subdata/{sub['id']}")
        self.assertEqual(status, 200)

    def test_import_flow(self):
        status, preview = self.request("POST", "/api/import/preview", {"filename": "aula.md", "content": "# Aula\n## A\ntexto"})
        self.assertEqual(status, 200)
        items = [{"title": "Importado manualmente", "subdata": preview["items"][0]["subdata"]}]
        status, result = self.request("POST", "/api/import/commit", {"items": items, "connections": []})
        self.assertEqual(status, 201)
        status, _ = self.request("POST", "/api/import/commit", {"items": [{"title": "  ", "subdata": []}]})
        self.assertEqual(status, 400)

    def test_settings_json(self):
        status, s = self.request("GET", "/api/settings")
        self.assertEqual(s, {"user_name": "", "interface": {"theme": "dark", "scale": "auto", "high_contrast": False, "effects": {"dark": "normal", "light": "normal"}}, "export_password_set": False})
        status, s = self.request("PUT", "/api/settings", {"user_name": "  Ana   Souza "})
        self.assertEqual(s["user_name"], "Ana Souza")
        stored = json.loads((self.settings_dir / "settings.json").read_text(encoding="utf-8"))
        self.assertEqual(stored["user_name"], "Ana Souza")
        status, _ = self.request("PUT", "/api/settings", {"user_name": "x"})
        self.assertEqual(status, 400)
        status, _ = self.request("PUT", "/api/settings", {"senha": "x"})
        self.assertEqual(status, 400)

    def test_errors_and_security(self):
        self.assertEqual(self.request("GET", "/api/nope")[0], 404)
        self.assertEqual(self.request("PATCH", "/api/neurons")[0], 501)
        self.assertEqual(self.request("DELETE", "/api/neurons")[0], 405)
        self.assertEqual(self.request("GET", "/api/neurons", headers={"Host": "evil.example"})[0], 403)
        status, _ = self.request("POST", "/api/neurons", None, headers={"Content-Type": "text/plain"})
        self.assertEqual(status, 415)
        status, body = self.request("GET", "/../segredo.txt")
        self.assertNotIn("não deve vazar", body)
        status, body = self.request("GET", "/biblioteca")  # fallback SPA
        self.assertIn("UNBRIS", body)
        self.assertEqual(self.request("GET", "/api/export?format=pdf")[0], 400)
        self.assertEqual(self.request("GET", "/api/neurons?limit=abc")[0], 400)


if __name__ == "__main__":
    unittest.main()
