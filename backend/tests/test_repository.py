import tempfile
import unittest
from pathlib import Path

from unbris.repository import ConflictError, NotFoundError, Repository, ValidationError


class RepositoryTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "data" / "unbris.duckdb"
        self.repo = Repository(self.db_path)

    def tearDown(self):
        self.repo.close()
        self.tmp.cleanup()


class SchemaTests(RepositoryTestCase):
    def test_database_file_created_automatically(self):
        self.assertTrue(self.db_path.exists())

    def test_reopen_keeps_data(self):
        self.repo.create_neuron("Persistente")
        self.repo.close()
        self.repo = Repository(self.db_path)
        self.assertEqual(self.repo.list_neurons()["total"], 1)


class NeuronCrudTests(RepositoryTestCase):
    def test_create_requires_manual_title(self):
        for bad in (None, "", "   ", 123):
            with self.assertRaises(ValidationError):
                self.repo.create_neuron(bad)

    def test_create_and_read(self):
        n = self.repo.create_neuron("  Aula   de Cálculo ", [{"heading": "Limites", "content": "Definição ε-δ"}])
        self.assertEqual(n["title"], "Aula de Cálculo")
        self.assertEqual(len(n["subdata"]), 1)
        self.assertEqual(self.repo.get_neuron(n["id"])["subdata"][0]["heading"], "Limites")

    def test_duplicate_title_blocked_case_insensitive(self):
        self.repo.create_neuron("Física")
        with self.assertRaises(ConflictError):
            self.repo.create_neuron("  física ")

    def test_rename(self):
        a = self.repo.create_neuron("A")
        self.repo.create_neuron("B")
        self.assertEqual(self.repo.rename_neuron(a["id"], "A2")["title"], "A2")
        self.assertEqual(self.repo.rename_neuron(a["id"], "a2")["title"], "a2")  # mesmo Neurônio
        with self.assertRaises(ConflictError):
            self.repo.rename_neuron(a["id"], "b")
        with self.assertRaises(ValidationError):
            self.repo.rename_neuron(a["id"], " ")
        with self.assertRaises(NotFoundError):
            self.repo.rename_neuron(9999, "X")

    def test_rename_neuron_with_subdata_and_connections(self):
        a = self.repo.create_neuron("A", [{"content": "x"}])
        b = self.repo.create_neuron("B")
        self.repo.add_connection(a["id"], b["id"])
        self.assertEqual(self.repo.rename_neuron(a["id"], "Novo")["title"], "Novo")

    def test_delete_cascades(self):
        a = self.repo.create_neuron("A", [{"content": "1"}, {"content": "2"}])
        b = self.repo.create_neuron("B")
        c = self.repo.create_neuron("C")
        self.repo.add_connection(a["id"], b["id"])
        self.repo.add_connection(c["id"], a["id"])
        self.repo.add_connection(b["id"], c["id"])
        result = self.repo.delete_neuron(a["id"])
        self.assertEqual(result, {"subdata_removed": 2, "connections_removed": 2})
        stats = self.repo.stats()
        self.assertEqual((stats["neurons"], stats["subdata"], stats["connections"]), (2, 0, 1))
        with self.assertRaises(NotFoundError):
            self.repo.get_neuron(a["id"])
        # título liberado após exclusão
        self.repo.create_neuron("A")

    def test_list_pagination_and_excerpt(self):
        for i in range(30):
            self.repo.create_neuron(f"N{i}", [{"heading": "h", "content": "conteúdo " * 50}])
        page = self.repo.list_neurons(limit=10, offset=25)
        self.assertEqual(page["total"], 30)
        self.assertEqual(len(page["items"]), 5)
        self.assertTrue(page["items"][0]["excerpt"].endswith("…"))
        self.assertEqual(self.repo.list_neurons(limit=1000)["limit"], 100)


class SubDataTests(RepositoryTestCase):
    def test_crud(self):
        n = self.repo.create_neuron("Tema")
        s1 = self.repo.add_subdata(n["id"], "Tópico 1", "texto")
        s2 = self.repo.add_subdata(n["id"], "", "outro")
        self.assertEqual((s1["position"], s2["position"]), (0, 1))
        self.assertEqual(self.repo.update_subdata(s1["id"], "Tópico 1b", "novo")["content"], "novo")
        self.repo.delete_subdata(s2["id"])
        self.assertEqual([s["id"] for s in self.repo.get_neuron(n["id"])["subdata"]], [s1["id"]])

    def test_validation(self):
        n = self.repo.create_neuron("Tema")
        with self.assertRaises(ValidationError):
            self.repo.add_subdata(n["id"], "", "   ")
        with self.assertRaises(NotFoundError):
            self.repo.add_subdata(999, "x", "y")
        with self.assertRaises(NotFoundError):
            self.repo.update_subdata(999, "x", "y")
        with self.assertRaises(NotFoundError):
            self.repo.delete_subdata(999)


class ConnectionTests(RepositoryTestCase):
    def test_connections(self):
        a = self.repo.create_neuron("A")
        b = self.repo.create_neuron("B")
        c = self.repo.add_connection(b["id"], a["id"])
        self.assertLess(c["source_id"], c["target_id"])
        with self.assertRaises(ConflictError):
            self.repo.add_connection(a["id"], b["id"])
        with self.assertRaises(ValidationError):
            self.repo.add_connection(a["id"], a["id"])
        with self.assertRaises(NotFoundError):
            self.repo.add_connection(a["id"], 999)
        self.assertEqual(self.repo.get_neuron(a["id"])["connections"][0]["title"], "B")
        graph = self.repo.graph()
        self.assertEqual(len(graph["nodes"]), 2)
        self.assertEqual(len(graph["edges"]), 1)
        self.assertNotIn("subdata", graph["nodes"][0])  # grafo leve: sem textos dos Sub-dados
        self.repo.delete_connection(c["id"])
        with self.assertRaises(NotFoundError):
            self.repo.delete_connection(c["id"])


class SearchTests(RepositoryTestCase):
    def setUp(self):
        super().setUp()
        self.aula = self.repo.create_neuron("Aula 3 — Termodinâmica", [{"heading": "Resumo", "content": "Entropia sempre aumenta."}])
        self.outro = self.repo.create_neuron("Receitas", [{"heading": "Bolo", "content": "Resumo da aula de culinária: 100% manteiga"}])

    def test_search_by_title(self):
        res = self.repo.search("termodin")
        self.assertEqual([i["id"] for i in res["items"]], [self.aula["id"]])
        self.assertTrue(res["items"][0]["title_match"])

    def test_search_by_subdata_content(self):
        res = self.repo.search("entropia")
        self.assertEqual(res["total"], 1)
        self.assertIn("Entropia", res["items"][0]["snippet"])
        self.assertEqual(res["items"][0]["subdata_match"]["heading"], "Resumo")

    def test_title_matches_first(self):
        res = self.repo.search("aula")
        self.assertEqual([i["id"] for i in res["items"]], [self.aula["id"], self.outro["id"]])

    def test_wildcards_are_literal(self):
        self.assertEqual(self.repo.search("100%")["total"], 1)
        self.assertEqual(self.repo.search("%")["total"], 1)
        self.assertEqual(self.repo.search("_")["total"], 0)

    def test_empty_query(self):
        self.assertEqual(self.repo.search("   ")["total"], 0)


class ImportTests(RepositoryTestCase):
    def test_import_requires_titles_and_creates_connections(self):
        items = [{"title": "X", "subdata": [{"heading": "", "content": "a"}]}, {"title": "Y", "subdata": []}]
        result = self.repo.import_neurons(items, [{"source": 0, "target": 1}])
        self.assertEqual(len(result["created"]), 2)
        self.assertEqual(self.repo.stats()["connections"], 1)
        with self.assertRaises(ValidationError):
            self.repo.import_neurons([{"title": "", "subdata": []}])

    def test_import_is_atomic(self):
        self.repo.create_neuron("Existe")
        with self.assertRaises(ConflictError):
            self.repo.import_neurons([{"title": "Novo"}, {"title": "existe"}])
        self.assertEqual(self.repo.stats()["neurons"], 1)
        with self.assertRaises(ConflictError):
            self.repo.import_neurons([{"title": "Z"}, {"title": "z"}])

    def test_export_roundtrip_structure(self):
        a = self.repo.create_neuron("A", [{"heading": "h", "content": "c"}])
        b = self.repo.create_neuron("B")
        self.repo.add_connection(a["id"], b["id"])
        data = self.repo.export_data()
        self.assertEqual([n["title"] for n in data["neurons"]], ["A", "B"])
        self.assertEqual(data["connections"], [{"source": a["id"], "target": b["id"]}])
        single = self.repo.export_data([a["id"]])
        self.assertEqual(single["connections"], [])


if __name__ == "__main__":
    unittest.main()
