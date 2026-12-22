#!/usr/bin/env python3
"""Swipeless: servidor local.

Serve a interface em web/, a ponte com o iPhone (device.py) e a API de
rascunho que agentes de IA (Claude Code, Codex…) usam para editar o layout.
Só biblioteca padrão; o pymobiledevice3 é opcional.

    python3 server.py            # modo demo
    uv run --with pymobiledevice3 python server.py   # com iPhone de verdade
"""

from __future__ import annotations

import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import urlopen

import device
import dock
import updater
import usage

# No app de Mac (PyInstaller) os arquivos ficam em sys._MEIPASS; rodando pelo código, ao lado deste arquivo.
ROOT = Path(getattr(sys, "_MEIPASS", Path(__file__).parent)).resolve()
WEB = (ROOT / "web").resolve()
PORT = next((int(a) for a in sys.argv[1:] if a.isdigit()), 5178)
APP_MODE = False  # True quando roda dentro do Swipeless.app (app.py)


def demo_dock() -> bool:
    """Modo demonstração (pelo código, sem o pymobiledevice3): a aba Dock do Mac mostra um
    Dock inventado e o Aplicar e o Voltar não fazem nada. O app de Mac sempre usa o Dock real."""
    return not APP_MODE and not device.AVAILABLE


DEMO_DOCK_REFUSED = ("Este é o Dock de demonstração, com apps inventados: nada muda no Dock deste Mac. "
                     "Abra o Swipeless.app (ou rode com o pymobiledevice3) para aplicar no Dock de verdade.")


# Rascunho compartilhado entre a interface e agentes.
DRAFT_LOCK = threading.Lock()
DRAFT: dict = {"rev": 0, "source": "none", "layout": None, "items": {}}


def _shape_problems(layout: dict) -> list[str]:
    """Os tipos de cada parte do layout, antes de conferir as regras."""
    def ids(value, where, empty=False):
        ok = isinstance(value, list) and all((isinstance(x, str) and x) or (empty and x is None) for x in value)
        return [] if ok else [f"{where} precisa ser uma lista de ids"]

    pages, folders = layout.get("pages"), layout.get("folders", {})
    if not isinstance(pages, list) or not pages:
        return ["layout.pages precisa ter ao menos uma página"]
    problems = ids(layout.get("dock", []), "dock") + ids(layout.get("bank", []), "bank")
    for p, page in enumerate(pages):
        if not isinstance(page, dict):
            problems.append(f"pages[{p}] precisa ser um objeto")
            continue
        problems += [f"pages[{p}].{key} precisa ser um texto" for key in ("id", "name") if not isinstance(page.get(key), str)]
        problems += ids(page.get("cells"), f"pages[{p}].cells", empty=True)
    if not isinstance(folders, dict):
        return problems + ["folders precisa ser um objeto"]
    for fid, folder in folders.items():
        if not isinstance(folder, dict) or not isinstance(folder.get("name"), str):
            problems.append(f"a pasta {fid} precisa de name (texto) e apps (lista)")
        else:
            problems += ids(folder.get("apps"), f"folders[{fid}].apps")
    return problems


def validate(layout: dict, items: dict, grid: dict | None = None) -> list[str]:
    """Regras duras do layout. Devolve a lista de problemas (vazia = ok)."""
    grid = grid or DRAFT.get("grid") or {}
    COLS, ROWS, DOCK = grid.get("cols", 4), grid.get("rows", 6), grid.get("dock", 4)
    if not isinstance(layout, dict):
        return ["layout precisa ser um objeto"]
    problems = _shape_problems(layout)
    if problems:
        return problems
    pages, folders = layout["pages"], layout.get("folders", {})
    dock, bank = layout.get("dock", []), layout.get("bank", [])
    seen: dict[str, str] = {}

    def mark(item_id, where):
        if item_id in seen:
            problems.append(f"{item_id} aparece duas vezes ({seen[item_id]} e {where})")
        seen[item_id] = where

    for p, page in enumerate(pages):
        cells = page["cells"]
        if len(cells) != COLS * ROWS:
            problems.append(f"pages[{p}].cells precisa ter {COLS * ROWS} posições")
            continue
        occupied = [None] * (COLS * ROWS)
        for i, item_id in enumerate(cells):
            if not item_id:
                continue
            mark(item_id, f"pages[{p}][{i}]")
            item = items.get(item_id, {})
            w, h = (item.get("w", 1), item.get("h", 1)) if item.get("kind") == "widget" else (1, 1)
            c, r = i % COLS, i // COLS
            if c + w > COLS or r + h > ROWS:
                problems.append(f"{item_id} sai da grade em pages[{p}][{i}]")
                continue
            for dy in range(h):
                for dx in range(w):
                    k = (r + dy) * COLS + c + dx
                    if occupied[k]:
                        problems.append(f"{item_id} sobrepõe {occupied[k]} em pages[{p}]")
                    occupied[k] = item_id
    if len(dock) > DOCK:
        problems.append(f"o Dock comporta no máximo {DOCK} itens")
    for i, item_id in enumerate(dock):
        mark(item_id, f"dock[{i}]")
        if items.get(item_id, {}).get("kind") == "widget":
            problems.append(f"widget {item_id} não pode ir no Dock")
    for i, item_id in enumerate(bank):
        mark(item_id, f"bank[{i}]")
    for fid, folder in folders.items():
        if fid not in seen:
            problems.append(f"a pasta {fid} não está em nenhuma página, Dock ou banco")
        apps = folder["apps"]
        if not apps:
            problems.append(f"a pasta {fid} está vazia")
        for app_id in apps:
            mark(app_id, f"folders[{fid}]")
            if app_id in folders or items.get(app_id, {}).get("kind") != "app":
                problems.append(f"{app_id} não pode ficar dentro de uma pasta")
    for item_id in seen:
        if item_id not in items and item_id not in folders:
            problems.append(f"item desconhecido: {item_id}")
    for item_id in items:
        if item_id not in seen:
            problems.append(f"{item_id} sumiu do layout (todo item precisa aparecer uma vez)")
    return problems


# Ícones da App Store para o iPhone de demonstração. Só busca bundle ids que
# estão em web/demo.js: a lista de apps do seu iPhone nunca sai do Mac.
STORE_ICONS = device.ICONS / "store"
BUNDLE = re.compile(r"^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$")
DEMO_BUNDLES = {b for b in re.findall(r'"([^"\s]+)"', (WEB / "demo.js").read_text(encoding="utf-8")) if BUNDLE.match(b)}
ICON_LOCK = threading.Lock()
MISS_FOR = 7 * 86400  # app fora da loja: só pergunta de novo depois disso
_store_retry_at = 0.0  # sem internet: espera um pouco antes de tentar outra vez


def store_icon(bundle: str) -> Path | None:
    global _store_retry_at
    own = device.ICONS / f"{bundle}.png"  # ícone lido do seu iPhone tem prioridade
    if own.is_file():
        return own
    if bundle not in DEMO_BUNDLES:
        return None
    dest, miss = STORE_ICONS / f"{bundle}.png", STORE_ICONS / f"{bundle}.miss"
    if dest.is_file():
        return dest
    if time.time() < _store_retry_at or (miss.is_file() and time.time() - miss.stat().st_mtime < MISS_FOR):
        return None
    STORE_ICONS.mkdir(parents=True, exist_ok=True)
    try:
        with urlopen("https://itunes.apple.com/lookup?" + urlencode({"bundleId": bundle, "country": "br"}), timeout=8) as r:
            results = json.load(r).get("results") or []
        art = results[0].get("artworkUrl512") or results[0].get("artworkUrl100") if results else None
        if not art:
            raise LookupError(bundle)
        art = re.sub(r"/\d+x\d+bb\.(?:jpg|png)$", "/256x256bb.png", art)
        with urlopen(art, timeout=8) as r:
            data = r.read()
    except LookupError:  # app fora da loja: a tela usa o glifo
        miss.touch()
        return None
    except Exception:  # sem internet: usa o glifo por enquanto, sem marcar o app como fora da loja
        _store_retry_at = time.time() + 60
        return None
    with ICON_LOCK:
        tmp = dest.with_suffix(".tmp")
        tmp.write_bytes(data)
        tmp.replace(dest)
    return dest


class Handler(BaseHTTPRequestHandler):
    server_version = "Swipeless/0.1"

    def log_message(self, fmt, *args):  # silencioso
        pass

    def end_headers(self):
        # nenhum outro site pode mostrar o Swipeless dentro dele
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    # ------------------------------------------------------------- utilidades
    def send_json(self, payload, status=HTTPStatus.OK):
        body = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def foreign(self) -> bool:
        """Pedido de outro site aberto no navegador (CSRF) ou de um domínio que aponta para
        este Mac (DNS rebinding). A própria página, curl e agentes locais passam."""
        host = self.headers.get("Host") or ""
        if host.rsplit(":", 1)[0].lower() not in ("127.0.0.1", "localhost", "[::1]"):
            return True
        origin = self.headers.get("Origin")
        return bool(origin) and urlparse(origin).netloc.lower() != host.lower()

    def read_json(self):
        """O corpo do pedido. ValueError se não for um objeto JSON."""
        length = int(self.headers.get("Content-Length") or 0)
        if length < 0:
            raise ValueError("Content-Length inválido")
        body = json.loads(self.rfile.read(length)) if length else {}
        if not isinstance(body, dict):
            raise ValueError("o corpo precisa ser um objeto JSON")
        return body

    def send_file(self, path: Path):
        if not path.is_file():
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        data = path.read_bytes()
        ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if path.suffix == ".js":
            ctype = "text/javascript"
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def fail(self, message, status=HTTPStatus.BAD_REQUEST, **extra):
        self.send_json({"ok": False, "error": message, **extra}, status)

    # ------------------------------------------------------------- rotas
    def do_GET(self):
        if self.foreign():
            return self.send_error(HTTPStatus.FORBIDDEN)
        path = urlparse(self.path).path
        if path == "/api/status":
            return self.send_json({**device.status(), "app": APP_MODE})
        if path == "/api/backups":
            return self.send_json({"backups": device.backups()})
        if path == "/api/update":
            return self.send_json(updater.info())
        if path == "/api/draft":
            with DRAFT_LOCK:
                return self.send_json(DRAFT)
        if path == "/api/draft/rev":
            with DRAFT_LOCK:
                return self.send_json({"rev": DRAFT["rev"], "source": DRAFT["source"]})
        if path == "/api/usage":
            try:
                build = (parse_qs(urlparse(self.path).query).get("build") or [None])[0]
                return self.send_json(usage.read(build=build))
            except usage.NeedsAccess as e:
                return self.fail(str(e), HTTPStatus.FORBIDDEN, needsAccess=True, host=terminal_host(), app=APP_MODE,
                                 folders=e.folders, partial=e.partial)
            except usage.UsageError as e:
                return self.fail(str(e), HTTPStatus.NOT_FOUND)
        if path == "/api/dock" and demo_dock():
            return self.send_json(dock.demo_read())
        if path == "/api/dock/usage" and demo_dock():
            return self.send_json(dock.demo_usage())
        if path.startswith("/dock/icon/") and demo_dock():  # os ícones da demonstração são desenhados na tela
            return self.send_error(HTTPStatus.NOT_FOUND)
        if path == "/api/dock":
            try:
                return self.send_json(dock.read())
            except dock.DockError as e:
                return self.fail(str(e), HTTPStatus.SERVICE_UNAVAILABLE)
        if path == "/api/dock/usage":
            try:
                return self.send_json(dock.usage_by_app())
            except dock.DockError as e:
                return self.fail(str(e), HTTPStatus.SERVICE_UNAVAILABLE)
        if path.startswith("/dock/icon/"):
            key = Path(path).stem
            try:
                found = dock.icon(key) if re.fullmatch(r"[0-9a-f]{16}", key) else None
            except dock.DockError:
                found = None
            return self.send_file(found) if found else self.send_error(HTTPStatus.NOT_FOUND)
        if path.startswith("/icons/store/"):
            bundle = Path(path).stem
            found = store_icon(bundle) if BUNDLE.match(bundle) else None
            return self.send_file(found) if found else self.send_error(HTTPStatus.NOT_FOUND)
        if path.startswith("/icons/"):
            return self.send_file(device.ICONS / Path(path).name)
        rel = "index.html" if path in ("", "/") else path.lstrip("/")
        target = (WEB / rel).resolve()
        if WEB not in target.parents and target != WEB / "index.html":
            return self.send_error(HTTPStatus.FORBIDDEN)
        return self.send_file(target)

    def do_PUT(self):
        if self.foreign():
            return self.send_error(HTTPStatus.FORBIDDEN)
        path = urlparse(self.path).path
        if path != "/api/draft":
            return self.send_error(HTTPStatus.NOT_FOUND)
        try:
            body = self.read_json()
        except ValueError:
            return self.fail("JSON inválido")
        source = "ui" if body.get("source") == "ui" else "agent"
        with DRAFT_LOCK:
            base = body.get("baseRev")
            if source == "agent" and base is not None and base != DRAFT["rev"]:
                return self.fail("O layout mudou desde a sua leitura. Leia /api/draft de novo.", HTTPStatus.CONFLICT, rev=DRAFT["rev"])
            # a lista de itens é a do aparelho lido: só a interface manda
            items = body.get("items") or DRAFT["items"] if source == "ui" else DRAFT["items"]
            layout = body.get("layout")
            if source == "agent":
                problems = validate(layout, items)
                if problems:
                    return self.fail("LAYOUT_REJECTED", HTTPStatus.UNPROCESSABLE_ENTITY, problems=problems)
            DRAFT.update(rev=DRAFT["rev"] + 1, source=source, layout=layout, items=items)
            if source == "ui" and isinstance(body.get("grid"), dict):
                DRAFT["grid"] = body["grid"]
            if "note" in body:
                DRAFT["note"] = body["note"]
            else:
                DRAFT.pop("note", None)
            return self.send_json({"ok": True, "rev": DRAFT["rev"]})

    def do_POST(self):
        if self.foreign():
            return self.send_error(HTTPStatus.FORBIDDEN)
        path = urlparse(self.path).path
        if path.startswith("/api/dock/") and demo_dock():  # nunca mexe no Dock real na demonstração
            return self.fail(DEMO_DOCK_REFUSED, HTTPStatus.FORBIDDEN, demo=True)
        try:
            body = self.read_json()
        except ValueError:
            return self.fail("JSON inválido")
        try:
            if path == "/api/open-privacy":
                subprocess.run(["open", "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles"], check=False)
                return self.send_json({"ok": True})
            if path == "/api/validate":
                problems = validate(body.get("layout"), body.get("items") or DRAFT["items"])
                return self.send_json({"ok": not problems, "problems": problems})
            if path == "/api/update/install":  # baixa a versão nova do Swipeless.app; não mexe no iPhone
                res = updater.install()
                return self.send_json(res, HTTPStatus.OK if res.get("ok") else HTTPStatus.CONFLICT)
            if path == "/api/read":
                return self.send_json({"ok": True, **device.read()})
            if path == "/api/apply":
                return self.send_json(device.apply(body["layout"]))
            if path == "/api/restore":
                return self.send_json(device.restore(body["name"]))
            if path == "/api/dock/apply":  # muda a ordem do Dock deste Mac (guarda cópia antes)
                return self.send_json(dock.apply(body.get("order"), body.get("signature") or ""))
            if path == "/api/dock/restore":  # volta o Dock para a última cópia
                return self.send_json(dock.restore(body.get("name")))
        except (device.DeviceError, dock.DockError) as exc:
            return self.fail(str(exc))
        except Exception as exc:  # erros do aparelho viram mensagem legível
            return self.fail(f"{exc.__class__.__name__}: {exc}", HTTPStatus.INTERNAL_SERVER_ERROR)
        return self.send_error(HTTPStatus.NOT_FOUND)


def terminal_host() -> str | None:
    """Qual app precisa do Acesso Total ao Disco: o próprio Swipeless.app ou o terminal que abriu o servidor."""
    if APP_MODE:
        return "Swipeless"
    prog = os.environ.get("TERM_PROGRAM", "")
    return {"Apple_Terminal": "Terminal", "iTerm.app": "iTerm", "WarpTerminal": "Warp", "ghostty": "Ghostty"}.get(prog, prog or None)


def write_launcher() -> None:
    """~/.swipeless/run.sh abre o Swipeless de qualquer terminal, sem precisar saber a pasta."""
    uv = shutil.which("uv") or "uv"
    here = str(Path(__file__).resolve().parent).replace("'", "'\\''")
    script = (
        "#!/bin/sh\n"
        "# Abre o Swipeless. Gerado pelo próprio Swipeless; pode apagar.\n"
        f"cd '{here}' || exit 1\n"
        f"exec '{uv}' run --with pymobiledevice3 python server.py \"$@\"\n"
    )
    try:
        device.HOME.mkdir(parents=True, exist_ok=True)
        (device.HOME / "run.sh").write_text(script, encoding="utf-8")
    except OSError:
        pass


def start(first_port: int = PORT) -> tuple[ThreadingHTTPServer, str]:
    """Abre o servidor na primeira porta livre a partir de first_port."""
    for port in range(first_port, first_port + 10):
        try:
            return ThreadingHTTPServer(("127.0.0.1", port), Handler), f"http://127.0.0.1:{port}"
        except OSError:
            continue
    raise SystemExit(f"As portas {first_port} a {first_port + 9} estão ocupadas.")


def main():
    write_launcher()
    updater.enable_fake()  # pelo código só existe o aviso de teste (SWIPELESS_FAKE_UPDATE)
    server, url = start()
    bridge = "com ponte para iPhone" if device.AVAILABLE else "modo demo (sem pymobiledevice3)"
    print(f"Swipeless rodando em {url}  ·  {bridge}")
    if "--no-open" not in sys.argv:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
