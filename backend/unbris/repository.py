"""Persistência e regras de domínio dos Neurônios, Sub-dados e Sinapses (DuckDB).

Decisões de modelagem:
- Metadados leves (`neuron`: id e título) ficam separados dos blocos de texto extensos
  (`subdata`) e da tabela de relações (`connection`), evitando leituras desnecessárias.
- Não são usadas chaves estrangeiras do DuckDB: as limitações atuais do motor impedem
  atualizar linhas referenciadas. A integridade (exclusão em cascata, existência dos
  Neurônios ligados) é garantida aqui, dentro de transações.
- Títulos são únicos sem diferenciar maiúsculas/minúsculas (`title_key` UNIQUE).
- Sinapses são não direcionadas: armazenadas com `source_id < target_id`.
- Esquema v2: cor opcional por Neurônio, registro de eventos
  estruturais e notificações de marcos. Bancos v1 são migrados no
  primeiro uso; o histórico anterior é reconstruído pelas datas de criação.
"""

from __future__ import annotations

import re
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path

import duckdb

SCHEMA_VERSION = "2"
MAX_TITLE_LENGTH = 200
MAX_HEADING_LENGTH = 200
MAX_CONTENT_LENGTH = 1_000_000
MAX_QUERY_LENGTH = 200
MAX_PAGE_SIZE = 100
EXCERPT_LENGTH = 180
SNIPPET_RADIUS = 80

_SCHEMA = [
    "CREATE SEQUENCE IF NOT EXISTS neuron_id_seq START 1",
    "CREATE SEQUENCE IF NOT EXISTS subdata_id_seq START 1",
    "CREATE SEQUENCE IF NOT EXISTS connection_id_seq START 1",
    "CREATE SEQUENCE IF NOT EXISTS event_id_seq START 1",
    "CREATE SEQUENCE IF NOT EXISTS notification_id_seq START 1",
    """CREATE TABLE IF NOT EXISTS schema_meta (
        key VARCHAR PRIMARY KEY,
        value VARCHAR NOT NULL
    )""",
    """CREATE TABLE IF NOT EXISTS neuron (
        id BIGINT PRIMARY KEY DEFAULT nextval('neuron_id_seq'),
        title VARCHAR NOT NULL,
        title_key VARCHAR NOT NULL UNIQUE,
        created_at TIMESTAMP NOT NULL,
        updated_at TIMESTAMP NOT NULL,
        color VARCHAR
    )""",
    """CREATE TABLE IF NOT EXISTS subdata (
        id BIGINT PRIMARY KEY DEFAULT nextval('subdata_id_seq'),
        neuron_id BIGINT NOT NULL,
        heading VARCHAR NOT NULL DEFAULT '',
        content VARCHAR NOT NULL DEFAULT '',
        position INTEGER NOT NULL,
        created_at TIMESTAMP NOT NULL,
        updated_at TIMESTAMP NOT NULL
    )""",
    "CREATE INDEX IF NOT EXISTS idx_subdata_neuron ON subdata(neuron_id)",
    """CREATE TABLE IF NOT EXISTS connection (
        id BIGINT PRIMARY KEY DEFAULT nextval('connection_id_seq'),
        source_id BIGINT NOT NULL,
        target_id BIGINT NOT NULL,
        created_at TIMESTAMP NOT NULL,
        UNIQUE (source_id, target_id),
        CHECK (source_id < target_id)
    )""",
    "CREATE INDEX IF NOT EXISTS idx_connection_target ON connection(target_id)",
    """CREATE TABLE IF NOT EXISTS structure_event (
        id BIGINT PRIMARY KEY DEFAULT nextval('event_id_seq'),
        kind VARCHAR NOT NULL,
        entity_id BIGINT,
        label VARCHAR NOT NULL DEFAULT '',
        source VARCHAR NOT NULL DEFAULT 'manual',
        occurred_at TIMESTAMP NOT NULL
    )""",
    """CREATE TABLE IF NOT EXISTS notification (
        id BIGINT PRIMARY KEY DEFAULT nextval('notification_id_seq'),
        kind VARCHAR NOT NULL,
        metric VARCHAR NOT NULL,
        threshold BIGINT NOT NULL,
        message VARCHAR NOT NULL,
        created_at TIMESTAMP NOT NULL,
        read_at TIMESTAMP,
        UNIQUE (kind, metric, threshold)
    )""",
]

EVENT_KINDS = ("neuron_created", "neuron_deleted", "connection_created", "connection_deleted")
_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
MAX_HISTORY_DAYS = 366


class DomainError(Exception):
    status = 400

    def __init__(self, message: str, extra: dict | None = None):
        super().__init__(message)
        self.extra = extra or {}


class ValidationError(DomainError):
    status = 400


class NotFoundError(DomainError):
    status = 404


class ConflictError(DomainError):
    status = 409


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    return value.replace(microsecond=0).isoformat() + "Z"


def title_key(title: str) -> str:
    return " ".join(title.split()).casefold()


def validate_title(title) -> str:
    """O título é obrigatório, manual e nunca gerado automaticamente."""
    if not isinstance(title, str):
        raise ValidationError("O título do Neurônio é obrigatório.")
    clean = " ".join(title.split())
    if not clean:
        raise ValidationError("O título do Neurônio é obrigatório.")
    if len(clean) > MAX_TITLE_LENGTH:
        raise ValidationError(f"O título deve ter no máximo {MAX_TITLE_LENGTH} caracteres.")
    return clean


def _validate_subdata(heading, content) -> tuple[str, str]:
    heading = "" if heading is None else heading
    content = "" if content is None else content
    if not isinstance(heading, str) or not isinstance(content, str):
        raise ValidationError("Sub-dado inválido.")
    heading = " ".join(heading.split())
    if len(heading) > MAX_HEADING_LENGTH:
        raise ValidationError(f"O tópico do Sub-dado deve ter no máximo {MAX_HEADING_LENGTH} caracteres.")
    if len(content) > MAX_CONTENT_LENGTH:
        raise ValidationError("O conteúdo do Sub-dado é grande demais.")
    if not heading and not content.strip():
        raise ValidationError("Informe um tópico ou um conteúdo para o Sub-dado.")
    return heading, content


def validate_color(color) -> str | None:
    """Cor no formato #rrggbb, ou None para voltar à cor padrão."""
    if color is None:
        return None
    if not isinstance(color, str) or not _COLOR_RE.match(color.strip()):
        raise ValidationError("Cor inválida. Use o formato #rrggbb.")
    return color.strip().lower()


def _like_pattern(term: str) -> str:
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _page(limit, offset) -> tuple[int, int]:
    try:
        limit = int(limit)
        offset = int(offset)
    except (TypeError, ValueError):
        raise ValidationError("Paginação inválida.")
    return max(1, min(limit, MAX_PAGE_SIZE)), max(0, offset)


def _excerpt(text: str, length: int = EXCERPT_LENGTH) -> str:
    text = " ".join((text or "").split())
    return text if len(text) <= length else text[: length - 1].rstrip() + "…"


def _snippet(text: str, term: str) -> str:
    flat = " ".join((text or "").split())
    idx = flat.casefold().find(term.casefold())
    if idx < 0:
        return _excerpt(flat)
    start = max(0, idx - SNIPPET_RADIUS)
    end = min(len(flat), idx + len(term) + SNIPPET_RADIUS)
    return ("…" if start > 0 else "") + flat[start:end] + ("…" if end < len(flat) else "")


class Repository:
    """Acesso único ao arquivo DuckDB. Uma conexão, protegida por lock (aplicação local)."""

    def __init__(self, db_path: Path | str):
        self.db_path = Path(db_path)
        if str(db_path) != ":memory:":
            self.db_path.parent.mkdir(parents=True, exist_ok=True)
        # O arquivo é criado e estruturado automaticamente no primeiro uso.
        self.conn = duckdb.connect(str(db_path))
        self._lock = threading.RLock()
        self._init_schema()

    def close(self) -> None:
        with self._lock:
            self.conn.close()

    # ------------------------------------------------------------------ infraestrutura
    def _init_schema(self) -> None:
        with self._lock:
            for statement in _SCHEMA:
                self.conn.execute(statement)
            row = self._one("SELECT value FROM schema_meta WHERE key = 'schema_version'")
            if row is None:
                self.conn.execute("INSERT INTO schema_meta VALUES ('schema_version', ?)", [SCHEMA_VERSION])
            elif row[0] == "1":
                self._migrate_v1_to_v2()

    def _migrate_v1_to_v2(self) -> None:
        """Migração aditiva: nada é apagado. Reconstrói os eventos de criação existentes."""
        self.conn.execute("ALTER TABLE neuron ADD COLUMN IF NOT EXISTS color VARCHAR")
        self.conn.execute("BEGIN TRANSACTION")
        try:
            self.conn.execute(
                "INSERT INTO structure_event (kind, entity_id, label, source, occurred_at) "
                "SELECT 'neuron_created', id, title, 'backfill', created_at FROM neuron"
            )
            self.conn.execute(
                """INSERT INTO structure_event (kind, entity_id, label, source, occurred_at)
                SELECT 'connection_created', c.id, a.title || ' ↔ ' || b.title, 'backfill', c.created_at
                FROM connection c JOIN neuron a ON a.id = c.source_id JOIN neuron b ON b.id = c.target_id"""
            )
            self.conn.execute("UPDATE schema_meta SET value = '2' WHERE key = 'schema_version'")
            self.conn.execute("COMMIT")
        except Exception:
            self.conn.execute("ROLLBACK")
            raise

    def _tx(self):
        repo = self

        class _Tx:
            def __enter__(self_inner):
                repo._lock.acquire()
                repo.conn.execute("BEGIN TRANSACTION")
                return repo.conn

            def __exit__(self_inner, exc_type, exc, tb):
                try:
                    if exc_type is None:
                        repo.conn.execute("COMMIT")
                    else:
                        repo.conn.execute("ROLLBACK")
                finally:
                    repo._lock.release()
                return False

        return _Tx()

    def _one(self, sql: str, params=None):
        return self.conn.execute(sql, params or []).fetchone()

    def _all(self, sql: str, params=None):
        return self.conn.execute(sql, params or []).fetchall()

    def _require_neuron(self, neuron_id: int) -> tuple:
        row = self._one("SELECT id, title FROM neuron WHERE id = ?", [neuron_id])
        if row is None:
            raise NotFoundError("Neurônio não encontrado.")
        return row

    def _ensure_title_available(self, key: str, exclude_id: int | None = None) -> None:
        """Impede Neurônios duplicados e informa qual Neurônio já usa o título."""
        row = self._one(
            "SELECT id, title FROM neuron WHERE title_key = ? AND (? IS NULL OR id <> ?)",
            [key, exclude_id, exclude_id],
        )
        if row is not None:
            raise ConflictError(
                f"Já existe um Neurônio com o título “{row[1]}”. Escolha outro título.",
                extra={"existing": {"id": row[0], "title": row[1]}},
            )

    def lookup_title(self, title) -> dict:
        """Verifica, antes de salvar, se um título já está em uso."""
        if not isinstance(title, str) or not title.strip():
            return {"exists": False}
        with self._lock:
            row = self._one("SELECT id, title FROM neuron WHERE title_key = ?", [title_key(title)])
        return {"exists": True, "id": row[0], "title": row[1]} if row else {"exists": False}

    # ------------------------------------------------------------------ eventos e marcos
    milestones_provider = None  # definido pelo servidor: devolve os limites configurados

    def _event(self, conn, kind: str, entity_id: int | None, label: str, source: str = "manual") -> None:
        conn.execute(
            "INSERT INTO structure_event (kind, entity_id, label, source, occurred_at) VALUES (?, ?, ?, ?, ?)",
            [kind, entity_id, label, source, _now()],
        )

    def _created_totals(self) -> dict:
        row = self._one(
            "SELECT count(*) FILTER (WHERE kind = 'neuron_created'), "
            "count(*) FILTER (WHERE kind = 'connection_created') FROM structure_event"
        )
        return {"neurons": row[0], "connections": row[1]}

    def _check_milestones(self, conn) -> int:
        """Gera uma notificação por marco alcançado (uma única vez por limite)."""
        provider = self.milestones_provider
        thresholds = provider() if provider else None
        if not thresholds:
            return 0
        totals = self._created_totals()
        labels = {"neurons": ("Neurônio criado", "Neurônios criados"), "connections": ("Sinapse criada", "Sinapses criadas")}
        created = 0
        for metric, values in thresholds.items():
            if metric not in labels:
                continue
            for value in values:
                if totals[metric] < value:
                    continue
                noun = labels[metric][0 if value == 1 else 1]
                inserted = conn.execute(
                    "INSERT INTO notification (kind, metric, threshold, message, created_at) VALUES ('milestone', ?, ?, ?, ?) "
                    "ON CONFLICT DO NOTHING RETURNING id",
                    [metric, value, f"Marco alcançado: {value:,} {noun}.".replace(",", "."), _now()],
                ).fetchall()
                created += len(inserted)
        return created

    def evaluate_milestones(self) -> int:
        """Reavalia os marcos (ex.: após o usuário alterar os limites)."""
        with self._tx() as conn:
            return self._check_milestones(conn)

    def _touch(self, neuron_id: int) -> None:
        self.conn.execute("UPDATE neuron SET updated_at = ? WHERE id = ?", [_now(), neuron_id])

    # ------------------------------------------------------------------ estatísticas
    def stats(self) -> dict:
        with self._lock:
            neurons, subdata, connections = self._one(
                "SELECT (SELECT count(*) FROM neuron), (SELECT count(*) FROM subdata), "
                "(SELECT count(*) FROM connection)"
            )
        size = 0
        if self.db_path.exists():
            size = self.db_path.stat().st_size
            wal = self.db_path.with_name(self.db_path.name + ".wal")
            if wal.exists():
                size += wal.stat().st_size
        return {
            "neurons": neurons,
            "subdata": subdata,
            "connections": connections,
            "db_size_bytes": size,
            "db_path": str(self.db_path),
        }

    # ------------------------------------------------------------------ Neurônios
    def list_neurons(self, limit=24, offset=0) -> dict:
        limit, offset = _page(limit, offset)
        with self._lock:
            total = self._one("SELECT count(*) FROM neuron")[0]
            rows = self._all(
                """
                SELECT n.id, n.title, n.created_at, n.updated_at,
                       (SELECT count(*) FROM subdata s WHERE s.neuron_id = n.id),
                       (SELECT count(*) FROM connection c WHERE c.source_id = n.id OR c.target_id = n.id),
                       n.color
                FROM neuron n
                ORDER BY n.updated_at DESC, n.id DESC
                LIMIT ? OFFSET ?
                """,
                [limit, offset],
            )
            excerpts = self._first_contents([r[0] for r in rows])
        items = [
            {
                "id": r[0],
                "title": r[1],
                "created_at": _iso(r[2]),
                "updated_at": _iso(r[3]),
                "subdata_count": r[4],
                "connection_count": r[5],
                "excerpt": _excerpt(excerpts.get(r[0], "")),
                "color": r[6],
            }
            for r in rows
        ]
        return {"items": items, "total": total, "limit": limit, "offset": offset}

    def _first_contents(self, ids: list[int]) -> dict[int, str]:
        """Carrega sob demanda apenas o primeiro Sub-dado dos Neurônios da página atual."""
        if not ids:
            return {}
        placeholders = ",".join("?" for _ in ids)
        rows = self._all(
            f"""
            SELECT neuron_id, CASE WHEN content <> '' THEN content ELSE heading END
            FROM subdata
            WHERE neuron_id IN ({placeholders})
            QUALIFY row_number() OVER (PARTITION BY neuron_id ORDER BY position, id) = 1
            """,
            ids,
        )
        return {r[0]: r[1] for r in rows}

    def create_neuron(self, title, subdata=None) -> dict:
        clean = validate_title(title)
        blocks = [_validate_subdata(b.get("heading"), b.get("content")) for b in (subdata or []) if isinstance(b, dict)]
        if subdata and len(blocks) != len(subdata):
            raise ValidationError("Sub-dado inválido.")
        with self._tx() as conn:
            neuron_id = self._insert_neuron(conn, clean, blocks)
            self._check_milestones(conn)
        return self.get_neuron(neuron_id)

    def _insert_neuron(self, conn, clean_title: str, blocks: list[tuple[str, str]], source: str = "manual") -> int:
        key = title_key(clean_title)
        self._ensure_title_available(key)
        now = _now()
        neuron_id = conn.execute(
            "INSERT INTO neuron (title, title_key, created_at, updated_at) VALUES (?, ?, ?, ?) RETURNING id",
            [clean_title, key, now, now],
        ).fetchone()[0]
        for position, (heading, content) in enumerate(blocks):
            conn.execute(
                "INSERT INTO subdata (neuron_id, heading, content, position, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                [neuron_id, heading, content, position, now, now],
            )
        self._event(conn, "neuron_created", neuron_id, clean_title, source)
        return neuron_id

    def get_neuron(self, neuron_id: int) -> dict:
        with self._lock:
            row = self._one("SELECT id, title, created_at, updated_at, color FROM neuron WHERE id = ?", [neuron_id])
            if row is None:
                raise NotFoundError("Neurônio não encontrado.")
            subdata = self._all(
                "SELECT id, heading, content, position, created_at, updated_at FROM subdata "
                "WHERE neuron_id = ? ORDER BY position, id",
                [neuron_id],
            )
            connections = self._all(
                """
                SELECT c.id, n.id, n.title, n.color
                FROM connection c
                JOIN neuron n ON n.id = CASE WHEN c.source_id = ? THEN c.target_id ELSE c.source_id END
                WHERE c.source_id = ? OR c.target_id = ?
                ORDER BY lower(n.title)
                """,
                [neuron_id, neuron_id, neuron_id],
            )
        return {
            "id": row[0],
            "title": row[1],
            "created_at": _iso(row[2]),
            "updated_at": _iso(row[3]),
            "color": row[4],
            "subdata": [
                {
                    "id": s[0],
                    "heading": s[1],
                    "content": s[2],
                    "position": s[3],
                    "created_at": _iso(s[4]),
                    "updated_at": _iso(s[5]),
                }
                for s in subdata
            ],
            "connections": [{"id": c[0], "neuron_id": c[1], "title": c[2], "color": c[3]} for c in connections],
        }

    def rename_neuron(self, neuron_id: int, title) -> dict:
        clean = validate_title(title)
        key = title_key(clean)
        with self._tx() as conn:
            self._require_neuron(neuron_id)
            self._ensure_title_available(key, exclude_id=neuron_id)
            conn.execute(
                "UPDATE neuron SET title = ?, title_key = ?, updated_at = ? WHERE id = ?",
                [clean, key, _now(), neuron_id],
            )
        return self.get_neuron(neuron_id)

    def set_color(self, neuron_id: int, color) -> dict:
        """Altera a cor do Neurônio (persistida no banco). Não altera a data de atualização."""
        clean = validate_color(color)
        with self._tx() as conn:
            self._require_neuron(neuron_id)
            conn.execute("UPDATE neuron SET color = ? WHERE id = ?", [clean, neuron_id])
        return self.get_neuron(neuron_id)

    def delete_neuron(self, neuron_id: int) -> dict:
        """Exclusão em cascata: Sub-dados e Sinapses vinculadas são removidos juntos."""
        with self._tx() as conn:
            _, title = self._require_neuron(neuron_id)
            links = self._all(
                """SELECT c.id, a.title || ' ↔ ' || b.title FROM connection c
                JOIN neuron a ON a.id = c.source_id JOIN neuron b ON b.id = c.target_id
                WHERE c.source_id = ? OR c.target_id = ?""",
                [neuron_id, neuron_id],
            )
            removed_subdata = conn.execute(
                "DELETE FROM subdata WHERE neuron_id = ? RETURNING id", [neuron_id]
            ).fetchall()
            removed_connections = conn.execute(
                "DELETE FROM connection WHERE source_id = ? OR target_id = ? RETURNING id",
                [neuron_id, neuron_id],
            ).fetchall()
            conn.execute("DELETE FROM neuron WHERE id = ?", [neuron_id])
            for conn_id, label in links:
                self._event(conn, "connection_deleted", conn_id, label)
            self._event(conn, "neuron_deleted", neuron_id, title)
        return {"subdata_removed": len(removed_subdata), "connections_removed": len(removed_connections)}

    # ------------------------------------------------------------------ Sub-dados
    def add_subdata(self, neuron_id: int, heading=None, content=None) -> dict:
        heading, content = _validate_subdata(heading, content)
        with self._tx() as conn:
            self._require_neuron(neuron_id)
            position = self._one(
                "SELECT coalesce(max(position) + 1, 0) FROM subdata WHERE neuron_id = ?", [neuron_id]
            )[0]
            now = _now()
            sub_id = conn.execute(
                "INSERT INTO subdata (neuron_id, heading, content, position, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
                [neuron_id, heading, content, position, now, now],
            ).fetchone()[0]
            self._touch(neuron_id)
        return self._get_subdata(sub_id)

    def _get_subdata(self, sub_id: int) -> dict:
        with self._lock:
            row = self._one(
                "SELECT id, neuron_id, heading, content, position, created_at, updated_at FROM subdata WHERE id = ?",
                [sub_id],
            )
        if row is None:
            raise NotFoundError("Sub-dado não encontrado.")
        return {
            "id": row[0],
            "neuron_id": row[1],
            "heading": row[2],
            "content": row[3],
            "position": row[4],
            "created_at": _iso(row[5]),
            "updated_at": _iso(row[6]),
        }

    def update_subdata(self, sub_id: int, heading=None, content=None) -> dict:
        heading, content = _validate_subdata(heading, content)
        with self._tx() as conn:
            row = self._one("SELECT neuron_id FROM subdata WHERE id = ?", [sub_id])
            if row is None:
                raise NotFoundError("Sub-dado não encontrado.")
            conn.execute(
                "UPDATE subdata SET heading = ?, content = ?, updated_at = ? WHERE id = ?",
                [heading, content, _now(), sub_id],
            )
            self._touch(row[0])
        return self._get_subdata(sub_id)

    def delete_subdata(self, sub_id: int) -> None:
        with self._tx() as conn:
            row = self._one("SELECT neuron_id FROM subdata WHERE id = ?", [sub_id])
            if row is None:
                raise NotFoundError("Sub-dado não encontrado.")
            conn.execute("DELETE FROM subdata WHERE id = ?", [sub_id])
            self._touch(row[0])

    # ------------------------------------------------------------------ Sinapses
    def add_connection(self, source_id, target_id) -> dict:
        try:
            a, b = int(source_id), int(target_id)
        except (TypeError, ValueError):
            raise ValidationError("Informe os dois Neurônios da Sinapse.")
        if a == b:
            raise ValidationError("Um Neurônio não pode ser conectado a si mesmo.")
        a, b = min(a, b), max(a, b)
        with self._tx() as conn:
            _, title_a = self._require_neuron(a)
            _, title_b = self._require_neuron(b)
            if self._one("SELECT 1 FROM connection WHERE source_id = ? AND target_id = ?", [a, b]):
                raise ConflictError("Esses Neurônios já estão conectados.")
            conn_id = conn.execute(
                "INSERT INTO connection (source_id, target_id, created_at) VALUES (?, ?, ?) RETURNING id",
                [a, b, _now()],
            ).fetchone()[0]
            self._event(conn, "connection_created", conn_id, f"{title_a} ↔ {title_b}")
            self._check_milestones(conn)
        return {"id": conn_id, "source_id": a, "target_id": b}

    def delete_connection(self, conn_id: int) -> None:
        with self._tx() as conn:
            row = self._one(
                """SELECT a.title || ' ↔ ' || b.title FROM connection c
                JOIN neuron a ON a.id = c.source_id JOIN neuron b ON b.id = c.target_id WHERE c.id = ?""",
                [conn_id],
            )
            if not row:
                raise NotFoundError("Sinapse não encontrada.")
            conn.execute("DELETE FROM connection WHERE id = ?", [conn_id])
            self._event(conn, "connection_deleted", conn_id, row[0])

    # ------------------------------------------------------------------ Interface Cerebral
    def graph(self) -> dict:
        """Apenas metadados leves (sem textos dos Sub-dados) para montar o grafo."""
        with self._lock:
            nodes = self._all(
                """
                SELECT n.id, n.title,
                       (SELECT count(*) FROM subdata s WHERE s.neuron_id = n.id),
                       (SELECT count(*) FROM connection c WHERE c.source_id = n.id OR c.target_id = n.id),
                       n.color
                FROM neuron n ORDER BY n.id
                """
            )
            edges = self._all("SELECT id, source_id, target_id FROM connection ORDER BY id")
        return {
            "nodes": [{"id": n[0], "title": n[1], "subdata_count": n[2], "degree": n[3], "color": n[4]} for n in nodes],
            "edges": [{"id": e[0], "source": e[1], "target": e[2]} for e in edges],
        }

    # ------------------------------------------------------------------ Busca
    def search(self, query, limit=20, offset=0) -> dict:
        if not isinstance(query, str):
            raise ValidationError("Consulta inválida.")
        term = " ".join(query.split())
        limit, offset = _page(limit, offset)
        if not term:
            return {"items": [], "total": 0, "limit": limit, "offset": offset, "query": ""}
        if len(term) > MAX_QUERY_LENGTH:
            raise ValidationError(f"A busca deve ter no máximo {MAX_QUERY_LENGTH} caracteres.")
        pattern = _like_pattern(term)
        where = (
            "n.title ILIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM subdata s WHERE s.neuron_id = n.id "
            "AND (s.heading ILIKE ? ESCAPE '\\' OR s.content ILIKE ? ESCAPE '\\'))"
        )
        with self._lock:
            total = self._one(f"SELECT count(*) FROM neuron n WHERE {where}", [pattern] * 3)[0]
            rows = self._all(
                f"""
                SELECT n.id, n.title, n.updated_at, (n.title ILIKE ? ESCAPE '\\') AS title_match, n.color
                FROM neuron n WHERE {where}
                ORDER BY title_match DESC, n.updated_at DESC, n.id DESC
                LIMIT ? OFFSET ?
                """,
                [pattern, pattern, pattern, pattern, limit, offset],
            )
            ids = [r[0] for r in rows]
            matches: dict[int, tuple] = {}
            if ids:
                placeholders = ",".join("?" for _ in ids)
                sub_rows = self._all(
                    f"""
                    SELECT neuron_id, id, heading, content FROM subdata
                    WHERE neuron_id IN ({placeholders})
                      AND (heading ILIKE ? ESCAPE '\\' OR content ILIKE ? ESCAPE '\\')
                    QUALIFY row_number() OVER (PARTITION BY neuron_id ORDER BY position, id) = 1
                    """,
                    [*ids, pattern, pattern],
                )
                matches = {r[0]: r[1:] for r in sub_rows}
            firsts = self._first_contents([i for i in ids if i not in matches])
        items = []
        for r in rows:
            match = matches.get(r[0])
            item = {
                "id": r[0],
                "title": r[1],
                "updated_at": _iso(r[2]),
                "title_match": bool(r[3]),
                "color": r[4],
                "subdata_match": None,
                "snippet": "",
            }
            if match:
                sub_id, heading, content = match
                source = content if term.casefold() in content.casefold() else heading
                item["subdata_match"] = {"id": sub_id, "heading": heading}
                item["snippet"] = _snippet(source, term)
            else:
                item["snippet"] = _excerpt(firsts.get(r[0], ""))
            items.append(item)
        return {"items": items, "total": total, "limit": limit, "offset": offset, "query": term}

    # ------------------------------------------------------------------ Portabilidade
    def export_data(self, neuron_ids: list[int] | None = None) -> dict:
        with self._lock:
            if neuron_ids:
                placeholders = ",".join("?" for _ in neuron_ids)
                rows = self._all(
                    f"SELECT id FROM neuron WHERE id IN ({placeholders}) ORDER BY lower(title)", neuron_ids
                )
                if len(rows) != len(set(neuron_ids)):
                    raise NotFoundError("Neurônio não encontrado.")
            else:
                rows = self._all("SELECT id FROM neuron ORDER BY lower(title)")
            neurons = [self.get_neuron(r[0]) for r in rows]
        ids = {n["id"] for n in neurons}
        edges = set()
        for n in neurons:
            for c in n["connections"]:
                if c["neuron_id"] in ids:
                    edges.add((min(n["id"], c["neuron_id"]), max(n["id"], c["neuron_id"])))
        return {
            "neurons": [
                {
                    "id": n["id"],
                    "title": n["title"],
                    "created_at": n["created_at"],
                    "updated_at": n["updated_at"],
                    "color": n["color"],
                    "subdata": [{"heading": s["heading"], "content": s["content"]} for s in n["subdata"]],
                }
                for n in neurons
            ],
            "connections": [{"source": a, "target": b} for a, b in sorted(edges)],
        }

    def import_neurons(self, items: list[dict], connections: list[dict] | None = None) -> dict:
        """Grava um lote importado. Cada item exige título manual.

        Um item pode trazer `target_id` em vez de `title`; nesse caso seus blocos são
        acrescentados como Sub-dados do Neurônio existente, sem criar Neurônio novo.
        `connections` referenciam índices do lote (`source`, `target`), nunca IDs do banco.
        """
        if not isinstance(items, list) or not items:
            raise ValidationError("Nada para importar.")
        prepared = []
        keys = set()
        targets = set()
        for index, item in enumerate(items):
            if not isinstance(item, dict):
                raise ValidationError("Item de importação inválido.")
            target_id = item.get("target_id")
            clean = None
            if target_id is not None:
                if isinstance(target_id, bool) or not isinstance(target_id, int):
                    raise ValidationError(f"Item {index + 1}: Neurônio de destino inválido.")
                if target_id in targets:
                    raise ConflictError(f"Item {index + 1}: o mesmo Neurônio de destino foi escolhido mais de uma vez.")
                targets.add(target_id)
            else:
                try:
                    clean = validate_title(item.get("title"))
                except ValidationError as exc:
                    raise ValidationError(f"Item {index + 1}: {exc}") from None
                key = title_key(clean)
                if key in keys:
                    raise ConflictError(f"O título “{clean}” foi informado mais de uma vez nesta importação.")
                keys.add(key)
            try:
                color = validate_color(item.get("color"))
            except ValidationError:
                color = None
            raw_blocks = item.get("subdata") or []
            if not isinstance(raw_blocks, list):
                raise ValidationError(f"Item {index + 1}: Sub-dados inválidos.")
            blocks = []
            for b in raw_blocks:
                if not isinstance(b, dict):
                    raise ValidationError(f"Item {index + 1}: Sub-dado inválido.")
                heading = b.get("heading") or ""
                content = b.get("content") or ""
                if not (isinstance(heading, str) and heading.strip()) and not (isinstance(content, str) and content.strip()):
                    continue
                blocks.append(_validate_subdata(heading, content))
            if target_id is not None and not blocks:
                raise ValidationError(f"Item {index + 1}: não há conteúdo para adicionar como Sub-dado.")
            prepared.append({"title": clean, "target_id": target_id, "blocks": blocks, "color": color})
        pairs = set()
        for c in connections or []:
            try:
                a, b = int(c["source"]), int(c["target"])
            except (KeyError, TypeError, ValueError):
                raise ValidationError("Sinapse de importação inválida.")
            if a == b or not (0 <= a < len(prepared)) or not (0 <= b < len(prepared)):
                continue
            pairs.add((min(a, b), max(a, b)))
        ids: list[int] = []
        created, merged = [], []
        new_connections = 0
        with self._tx() as conn:
            for item in prepared:
                if item["target_id"] is not None:
                    target_id, title = self._require_neuron(item["target_id"])
                    position = self._one(
                        "SELECT coalesce(max(position) + 1, 0) FROM subdata WHERE neuron_id = ?", [target_id]
                    )[0]
                    now = _now()
                    for offset, (heading, content) in enumerate(item["blocks"]):
                        conn.execute(
                            "INSERT INTO subdata (neuron_id, heading, content, position, created_at, updated_at) "
                            "VALUES (?, ?, ?, ?, ?, ?)",
                            [target_id, heading, content, position + offset, now, now],
                        )
                    self._touch(target_id)
                    ids.append(target_id)
                    merged.append({"id": target_id, "title": title, "subdata_added": len(item["blocks"])})
                else:
                    neuron_id = self._insert_neuron(conn, item["title"], item["blocks"], source="import")
                    if item["color"]:
                        conn.execute("UPDATE neuron SET color = ? WHERE id = ?", [item["color"], neuron_id])
                    ids.append(neuron_id)
                    created.append({"id": neuron_id, "title": item["title"]})
            for a, b in sorted(pairs):
                x, y = sorted((ids[a], ids[b]))
                if x == y or self._one("SELECT 1 FROM connection WHERE source_id = ? AND target_id = ?", [x, y]):
                    continue
                conn_id = conn.execute(
                    "INSERT INTO connection (source_id, target_id, created_at) VALUES (?, ?, ?) RETURNING id", [x, y, _now()]
                ).fetchone()[0]
                titles = self._all("SELECT title FROM neuron WHERE id IN (?, ?) ORDER BY id", [x, y])
                self._event(conn, "connection_created", conn_id, " ↔ ".join(t[0] for t in titles), "import")
                new_connections += 1
            self._check_milestones(conn)
        return {"created": created, "merged": merged, "connections": new_connections}

    # ------------------------------------------------------------------ Histórico
    def history(self, days=30, tz_offset_minutes=0) -> dict:
        """Evolução quantitativa da estrutura: totais e séries diárias (sem métricas cognitivas)."""
        try:
            days = int(days)
            offset = int(tz_offset_minutes)
        except (TypeError, ValueError):
            raise ValidationError("Período inválido.")
        if not 1 <= days <= MAX_HISTORY_DAYS or not -840 <= offset <= 840:
            raise ValidationError("Período inválido.")
        # getTimezoneOffset() do navegador: minutos a somar ao horário local para obter UTC.
        local = f"CAST(occurred_at - INTERVAL ({offset}) MINUTE AS DATE)"
        today = (_now() - timedelta(minutes=offset)).date()
        start = today - timedelta(days=days - 1)
        with self._lock:
            totals = self._one(
                "SELECT count(*) FILTER (WHERE kind = 'neuron_created'), count(*) FILTER (WHERE kind = 'connection_created'), "
                "count(*) FILTER (WHERE kind = 'neuron_deleted'), count(*) FILTER (WHERE kind = 'connection_deleted'), "
                "min(occurred_at) FROM structure_event"
            )
            existing = self._one("SELECT (SELECT count(*) FROM neuron), (SELECT count(*) FROM connection)")
            before = self._one(
                f"SELECT count(*) FILTER (WHERE kind = 'neuron_created'), count(*) FILTER (WHERE kind = 'connection_created') "
                f"FROM structure_event WHERE {local} < ?",
                [start],
            )
            rows = self._all(
                f"SELECT {local} AS day, count(*) FILTER (WHERE kind = 'neuron_created'), "
                f"count(*) FILTER (WHERE kind = 'connection_created') FROM structure_event "
                f"WHERE {local} >= ? GROUP BY day",
                [start],
            )
        per_day = {r[0]: (r[1], r[2]) for r in rows}
        series = []
        cum_n, cum_c = before
        for i in range(days):
            day = start + timedelta(days=i)
            n, c = per_day.get(day, (0, 0))
            cum_n += n
            cum_c += c
            series.append({"date": day.isoformat(), "neurons": n, "connections": c, "cumulative_neurons": cum_n, "cumulative_connections": cum_c})
        return {
            "totals": {
                "neurons_created": totals[0],
                "connections_created": totals[1],
                "neurons_deleted": totals[2],
                "connections_deleted": totals[3],
                "neurons_existing": existing[0],
                "connections_existing": existing[1],
                "first_event_at": _iso(totals[4]),
            },
            "days": days,
            "series": series,
        }

    def events(self, limit=30, offset=0, kind="all") -> dict:
        limit, offset = _page(limit, offset)
        filters = {"all": None, "neurons": "neuron_%", "connections": "connection_%"}
        if kind not in filters:
            raise ValidationError("Filtro de histórico inválido.")
        pattern = filters[kind]
        where = "" if pattern is None else "WHERE kind LIKE ?"
        params = [] if pattern is None else [pattern]
        with self._lock:
            total = self._one(f"SELECT count(*) FROM structure_event {where}", params)[0]
            rows = self._all(
                f"SELECT id, kind, entity_id, label, source, occurred_at FROM structure_event {where} "
                "ORDER BY occurred_at DESC, id DESC LIMIT ? OFFSET ?",
                [*params, limit, offset],
            )
        items = [
            {"id": r[0], "kind": r[1], "entity_id": r[2], "label": r[3], "source": r[4], "occurred_at": _iso(r[5])}
            for r in rows
        ]
        return {"items": items, "total": total, "limit": limit, "offset": offset}

    # ------------------------------------------------------------------ Notificações
    def notifications(self, limit=50) -> dict:
        limit, _ = _page(limit, 0)
        with self._lock:
            unread = self._one("SELECT count(*) FROM notification WHERE read_at IS NULL")[0]
            rows = self._all(
                "SELECT id, kind, metric, threshold, message, created_at, read_at FROM notification "
                "ORDER BY created_at DESC, id DESC LIMIT ?",
                [limit],
            )
        return {
            "unread": unread,
            "items": [
                {"id": r[0], "kind": r[1], "metric": r[2], "threshold": r[3], "message": r[4], "created_at": _iso(r[5]), "read": r[6] is not None}
                for r in rows
            ],
        }

    def mark_notifications_read(self, notification_id: int | None = None) -> None:
        with self._tx() as conn:
            if notification_id is None:
                conn.execute("UPDATE notification SET read_at = ? WHERE read_at IS NULL", [_now()])
                return
            if not self._one("SELECT 1 FROM notification WHERE id = ?", [notification_id]):
                raise NotFoundError("Notificação não encontrada.")
            conn.execute("UPDATE notification SET read_at = coalesce(read_at, ?) WHERE id = ?", [_now(), notification_id])
