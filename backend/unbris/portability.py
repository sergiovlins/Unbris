"""Importação e exportação — formatos suportados: .json, .md e .txt (e .unbris, protegido).

A importação é feita em duas etapas:
1. `parse_import` interpreta o arquivo e devolve uma prévia para cada Neurônio.
   - Arquivos externos: prévia **sem título**; o título encontrado no arquivo (se houver) é
     apenas uma referência visual (`source_title`) e nunca é aplicado automaticamente.
   - Arquivos exportados pelo próprio UNBRIS (`.json`, `.md` ou `.unbris`): os títulos são
     preservados e devolvidos em `prefill_title`, para pré-preenchimento (decisão do
     responsável); o usuário ainda pode alterá-los antes de salvar.
2. O usuário confirma (ou digita) o título de cada Neurônio e a gravação é feita por
   `Repository.import_neurons`.
"""

from __future__ import annotations

import json
import re

from .repository import ValidationError

EXPORT_FORMAT = "unbris-export"
EXPORT_VERSION = 1
MAX_IMPORT_BYTES = 10 * 1024 * 1024
SUPPORTED_EXTENSIONS = (".json", ".md", ".markdown", ".txt")

_HEADING = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
MD_EXPORT_HEADER = "<!-- Exportado pelo U.N.B.R.I.S."
MD_NEURON_MARK = "<!-- unbris:neuron -->"
MD_SUBDATA_MARK = "<!-- unbris:subdata -->"
_LINKS = re.compile(r"\[\[(.+?)\]\]")


def _extension(filename: str) -> str:
    name = (filename or "").lower().strip()
    for ext in SUPPORTED_EXTENSIONS:
        if name.endswith(ext):
            return ext
    raise ValidationError("Formato não suportado. Use arquivos .json, .md ou .txt.")


def parse_import(filename: str, content: str) -> dict:
    if not isinstance(content, str):
        raise ValidationError("Conteúdo do arquivo inválido.")
    if len(content.encode("utf-8")) > MAX_IMPORT_BYTES:
        raise ValidationError("Arquivo grande demais (limite de 10 MB).")
    ext = _extension(filename)
    if ext == ".json":
        return _parse_json(content)
    if ext == ".txt":
        return _parse_text(content)
    if content.lstrip("\ufeff \n\r\t").startswith(MD_EXPORT_HEADER):
        return _parse_unbris_markdown(content)
    return _parse_markdown(content)


def _parse_text(content: str) -> dict:
    text = content.strip()
    if not text:
        raise ValidationError("O arquivo está vazio.")
    return {"format": "txt", "origin": "external", "items": [{"source_title": "", "subdata": [{"heading": "", "content": text}]}], "connections": []}


def _parse_markdown(content: str) -> dict:
    """Um arquivo Markdown vira um Neurônio. Títulos de nível 2+ delimitam os Sub-dados.

    Um título de nível 1 no início é exibido apenas como referência (não é aplicado).
    """
    lines = content.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    source_title = ""
    blocks: list[dict] = []
    current = {"heading": "", "lines": []}
    in_fence = False
    for line in lines:
        if line.lstrip().startswith("```"):
            in_fence = not in_fence
        match = None if in_fence else _HEADING.match(line)
        if match and len(match.group(1)) == 1 and not source_title and not blocks and not "".join(current["lines"]).strip():
            source_title = match.group(2).strip()
            continue
        if match and len(match.group(1)) <= 2:
            blocks.append(current)
            current = {"heading": match.group(2).strip(), "lines": []}
            continue
        current["lines"].append(line)
    blocks.append(current)
    subdata = []
    for b in blocks:
        body = "\n".join(b["lines"]).strip("\n").rstrip()
        if b["heading"] or body.strip():
            subdata.append({"heading": b["heading"], "content": body})
    if not subdata:
        raise ValidationError("O arquivo não possui conteúdo para importar.")
    return {"format": "md", "origin": "external", "items": [{"source_title": source_title, "subdata": subdata}], "connections": []}


def _split_headed_blocks(lines: list[str]) -> list[dict]:
    """Divide linhas em Sub-dados por títulos `##` (respeitando blocos de código)."""
    blocks, current, in_fence = [], {"heading": "", "lines": []}, False
    for line in lines:
        if line.lstrip().startswith("```"):
            in_fence = not in_fence
        match = None if in_fence else _HEADING.match(line)
        if match and len(match.group(1)) >= 2:
            blocks.append(current)
            current = {"heading": match.group(2).strip(), "lines": []}
            continue
        current["lines"].append(line)
    blocks.append(current)
    return blocks


def _parse_unbris_markdown(content: str) -> dict:
    """Markdown exportado pelo UNBRIS: vários Neurônios, títulos preservados e Sinapses.

    Exportações atuais usam marcadores invisíveis (`<!-- unbris:neuron -->` e
    `<!-- unbris:subdata -->`); exportações da v0.1 a v0.1.2 são separadas por `---`.
    """
    text = content.replace("\r\n", "\n").replace("\r", "\n").lstrip("\ufeff")
    body = text.split("-->", 1)[1] if text.lstrip().startswith(MD_EXPORT_HEADER) else text
    if MD_NEURON_MARK in body:
        parts = body.split(MD_NEURON_MARK)[1:]
    else:
        parts = re.split(r"\n---[ \t]*\n", body)
    items, links = [], []
    for part in parts:
        lines = part.strip("\n").split("\n")
        while lines and lines[-1].strip() in ("", "---"):
            lines.pop()
        while lines and not lines[0].strip():
            lines.pop(0)
        if not lines:
            continue
        first = _HEADING.match(lines[0])
        if not first or len(first.group(1)) != 1:
            raise ValidationError("Arquivo Markdown do UNBRIS inválido: cada Neurônio deve começar com um título “# ”.")
        title = first.group(2).strip()
        rest = lines[1:]
        neuron_links: list[str] = []
        for i in range(len(rest) - 1, -1, -1):
            if not rest[i].strip():
                continue
            if rest[i].startswith("**Sinapses:**"):
                neuron_links = [t.strip() for t in _LINKS.findall(rest[i])]
                rest = rest[:i]
            break
        if MD_SUBDATA_MARK in "\n".join(rest):
            raw_blocks = []
            for chunk in "\n".join(rest).split(MD_SUBDATA_MARK)[1:]:
                chunk_lines = chunk.strip("\n").split("\n")
                match = _HEADING.match(chunk_lines[0]) if chunk_lines else None
                if match and len(match.group(1)) == 2:
                    raw_blocks.append({"heading": match.group(2).strip(), "lines": chunk_lines[1:]})
                else:
                    raw_blocks.append({"heading": "", "lines": chunk_lines})
        else:
            raw_blocks = _split_headed_blocks(rest)
        subdata = []
        for b in raw_blocks:
            body_text = "\n".join(b["lines"]).strip("\n").rstrip()
            if b["heading"] or body_text.strip():
                subdata.append({"heading": b["heading"], "content": body_text})
        items.append({"source_title": title, "prefill_title": title, "subdata": subdata})
        links.append(neuron_links)
    if not items:
        raise ValidationError("O arquivo não possui Neurônios para importar.")
    index = {}
    for i, item in enumerate(items):
        index.setdefault(item["source_title"].casefold(), i)
    pairs = set()
    for i, titles in enumerate(links):
        for t in titles:
            j = index.get(t.casefold())
            if j is not None and j != i:
                pairs.add((min(i, j), max(i, j)))
    return {"format": "md", "origin": "unbris", "items": items, "connections": [{"source": a, "target": b} for a, b in sorted(pairs)]}


def _parse_json(content: str) -> dict:
    try:
        data = json.loads(content)
    except json.JSONDecodeError:
        raise ValidationError("Arquivo JSON inválido.") from None
    if isinstance(data, dict) and isinstance(data.get("neurons"), list):
        raw_neurons = data["neurons"]
        raw_connections = data.get("connections") or []
    elif isinstance(data, list):
        raw_neurons, raw_connections = data, []
    elif isinstance(data, dict):
        raw_neurons, raw_connections = [data], []
    else:
        raise ValidationError("Estrutura JSON não reconhecida.")
    from_unbris = isinstance(data, dict) and data.get("format") == EXPORT_FORMAT
    items = []
    id_to_index = {}
    for index, raw in enumerate(raw_neurons):
        if not isinstance(raw, dict):
            raise ValidationError("Estrutura JSON não reconhecida.")
        title = raw.get("title")
        subdata = []
        raw_sub = raw.get("subdata")
        if isinstance(raw_sub, list):
            for s in raw_sub:
                if isinstance(s, dict):
                    heading = s.get("heading") if isinstance(s.get("heading"), str) else ""
                    body = s.get("content") if isinstance(s.get("content"), str) else ""
                elif isinstance(s, str):
                    heading, body = "", s
                else:
                    continue
                if heading.strip() or body.strip():
                    subdata.append({"heading": heading.strip(), "content": body})
        elif isinstance(raw.get("content"), str) and raw["content"].strip():
            subdata.append({"heading": "", "content": raw["content"]})
        if "id" in raw:
            id_to_index[raw["id"]] = index
        item = {"source_title": title.strip() if isinstance(title, str) else "", "subdata": subdata}
        if from_unbris and item["source_title"]:
            item["prefill_title"] = item["source_title"]  # Backup do próprio UNBRIS
        if isinstance(raw.get("color"), str):
            item["color"] = raw["color"]  # Preserva a cor exportada (validada na gravação)
        items.append(item)
    if not items:
        raise ValidationError("O arquivo não possui Neurônios para importar.")
    connections = []
    if isinstance(raw_connections, list):
        for c in raw_connections:
            if isinstance(c, dict) and c.get("source") in id_to_index and c.get("target") in id_to_index:
                a, b = id_to_index[c["source"]], id_to_index[c["target"]]
                if a != b:
                    connections.append({"source": a, "target": b})
    return {"format": "json", "origin": "unbris" if from_unbris else "external", "items": items, "connections": connections}


def export_json(data: dict, exported_at: str) -> str:
    payload = {"format": EXPORT_FORMAT, "version": EXPORT_VERSION, "exported_at": exported_at, **data}
    return json.dumps(payload, ensure_ascii=False, indent=2) + "\n"


def export_markdown(data: dict, exported_at: str) -> str:
    titles = {n["id"]: n["title"] for n in data["neurons"]}
    links: dict[int, list[str]] = {}
    for c in data["connections"]:
        links.setdefault(c["source"], []).append(titles[c["target"]])
        links.setdefault(c["target"], []).append(titles[c["source"]])
    parts = []
    for n in data["neurons"]:
        section = [MD_NEURON_MARK, f"# {n['title']}", ""]
        for s in n["subdata"]:
            section.append(MD_SUBDATA_MARK)  # marcador invisível: delimita o Sub-dado na reimportação
            if s["heading"]:
                section += [f"## {s['heading']}", ""]
            if s["content"].strip():
                section += [s["content"].rstrip(), ""]
        if links.get(n["id"]):
            section += ["**Sinapses:** " + ", ".join(f"[[{t}]]" for t in sorted(links[n["id"]], key=str.casefold)), ""]
        parts.append("\n".join(section).rstrip() + "\n")
    header = f"<!-- Exportado pelo U.N.B.R.I.S. em {exported_at} -->\n\n"
    return header + "\n---\n\n".join(parts)
