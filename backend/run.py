"""Inicia o U.N.B.R.I.S. localmente: python run.py [--port 8765] [--no-browser]"""

from __future__ import annotations

import argparse
import sys
import threading
import webbrowser

from unbris import __version__
from unbris.config import CONFIG_DIR, DATA_DIR, DB_FILENAME, SettingsStore
from unbris.repository import Repository
from unbris.server import App, create_server


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="U.N.B.R.I.S. — servidor local")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true", help="não abrir o navegador automaticamente")
    args = parser.parse_args(argv)

    repo = Repository(DATA_DIR / DB_FILENAME)
    app = App(repo, SettingsStore(CONFIG_DIR))
    try:
        server = create_server(app, port=args.port)
    except OSError as exc:
        print(f"Não foi possível iniciar na porta {args.port}: {exc}", file=sys.stderr)
        repo.close()
        return 1
    url = f"http://127.0.0.1:{args.port}"
    print(f"U.N.B.R.I.S. {__version__} em {url}")
    print(f"Banco de dados: {repo.db_path}")
    print("Pressione Ctrl+C para encerrar.")
    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        repo.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
