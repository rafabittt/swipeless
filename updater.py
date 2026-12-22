"""Atualização do Swipeless.app pelo próprio app.

Só funciona no app de Mac (PyInstaller, app.py). Ao abrir e depois a cada poucas
horas, pergunta ao GitHub qual é a última versão publicada. Se houver uma mais nova,
a interface mostra um aviso com "Atualizar e reiniciar", que:

1. baixa o .dmg desta arquitetura e confere o SHA-256 com o que o GitHub informa;
2. monta o .dmg, copia o Swipeless.app para uma pasta oculta ao lado do app atual e
   confere a assinatura, o bundle id e a versão;
3. deixa um script pequeno esperando o app fechar: ele troca o app velho pelo novo,
   tira a quarentena, abre o novo e apaga o velho.

Se algo falhar (pasta sem permissão de escrita, sem internet, hash diferente…), nada
é trocado: o Swipeless abre a página da versão no navegador e explica o que fazer.

SWIPELESS_FAKE_UPDATE=0.9.9 finge que essa versão existe, sem rede, para testes e
prints. Nesse modo "instalar" só simula o progresso e não mexe em nada.
Só biblioteca padrão.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import platform
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from urllib.request import Request, urlopen

REPO = "rafabittt/swipeless"
API_LATEST = f"https://api.github.com/repos/{REPO}/releases/latest"
RELEASES = f"https://github.com/{REPO}/releases"
DOWNLOAD_PREFIX = f"{RELEASES}/download/"
BUNDLE_ID = "io.github.rafabittt.swipeless"
SIGNED_BY = ('anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists '
             'and certificate leaf[field.1.2.840.113635.100.6.1.13] exists '
             'and certificate leaf[subject.OU] = "2V59R8969W"')
USER_AGENT = "Swipeless-updater"
CHECK_EVERY = 6 * 3600  # segundos entre uma busca e outra, com o app aberto
MAX_DMG = 1024 ** 3  # recusa instaladores acima de 1 GB
LOG = Path.home() / ".swipeless" / "app.log"
FAKE = os.environ.get("SWIPELESS_FAKE_UPDATE", "").strip().lstrip("v")

# Estados: off (fora do app), idle (sem novidade), checking, available, downloading,
# installing, restarting, error.
_lock = threading.Lock()
_state: dict = {"state": "off", "current": None, "latest": None, "notesUrl": None,
                "progress": None, "message": None, "detail": None}
_release: dict | None = None  # {"version", "asset", "notesUrl"} da versão nova
_quit = None  # fecha a janela do app (vem do app.py)
_started = False


class UpdateError(Exception):
    """Falha que vira mensagem para a pessoa."""


def log(msg: str) -> None:
    print(f"{time.strftime('%Y-%m-%d %H:%M:%S')} [atualização] {msg}", flush=True)


# ---------------------------------------------------------------- partes puras (testadas)

def parse_version(text: str) -> tuple[int, ...]:
    """'v0.1.10' -> (0, 1, 10). Cada parte vale pelos dígitos do começo ('2-beta' -> 2)."""
    parts = []
    for piece in str(text or "").strip().lstrip("vV").split("."):
        m = re.match(r"\d+", piece)
        parts.append(int(m.group()) if m else 0)
    while len(parts) > 1 and parts[-1] == 0:
        parts.pop()
    return tuple(parts)


def is_newer(latest: str, current: str) -> bool:
    return parse_version(latest) > parse_version(current)


def pick_asset(assets: list, machine: str) -> dict | None:
    """O .dmg desta arquitetura: Swipeless-<versão>-mac-<arm64|x86_64>.dmg."""
    suffix = f"-mac-{machine}.dmg"
    for asset in assets or []:
        name = asset.get("name") or ""
        if name.startswith("Swipeless-") and name.endswith(suffix):
            return asset
    return None


def expected_sha256(digest: str | None) -> str:
    """'sha256:<64 hex>' do GitHub -> hex. Sem digest ou em outro formato: recusa."""
    m = re.fullmatch(r"sha256:([0-9a-fA-F]{64})", (digest or "").strip())
    if not m:
        raise UpdateError("o GitHub não informou o SHA-256 do instalador")
    return m.group(1).lower()


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_digest(path: Path, digest: str | None) -> None:
    want = expected_sha256(digest)
    if not hmac.compare_digest(file_sha256(path), want):
        raise UpdateError("o instalador baixado não bate com o SHA-256 publicado")


# ---------------------------------------------------------------- o app em execução

def verify_signature(app: Path) -> None:
    """A assinatura está inteira e é de quem faz o Swipeless, não de outro desenvolvedor."""
    _run(["codesign", "--verify", "--deep", "--strict", f"-R={SIGNED_BY}", str(app)], timeout=300)


def bundle_path() -> Path | None:
    """…/Swipeless.app quando roda empacotado; None rodando pelo código."""
    if not getattr(sys, "frozen", False):
        return None
    for parent in Path(sys.executable).resolve().parents:
        if parent.suffix == ".app":
            return parent
    return None


def bundle_info(app: Path) -> dict:
    with open(app / "Contents" / "Info.plist", "rb") as f:
        return plistlib.load(f)


def current_version() -> str | None:
    app = bundle_path()
    if not app:
        return None
    try:
        return str(bundle_info(app).get("CFBundleShortVersionString") or "") or None
    except (OSError, plistlib.InvalidFileException):
        return None


def _set(**changes) -> None:
    with _lock:
        _state.update(changes)


def info() -> dict:
    """Resposta do GET /api/update."""
    with _lock:
        st = dict(_state)
    st["available"] = st["state"] in ("available", "downloading", "installing", "restarting") or (
        st["state"] == "error" and bool(st["latest"]))
    st["fake"] = bool(FAKE)
    return st


# ---------------------------------------------------------------- busca

def fetch_latest() -> dict:
    req = Request(API_LATEST, headers={"User-Agent": USER_AGENT, "Accept": "application/vnd.github+json"})
    with urlopen(req, timeout=10) as r:
        return json.load(r)


def check() -> None:
    """Pergunta ao GitHub pela última versão. Silencioso se falhar."""
    global _release
    with _lock:
        if _state["state"] in ("downloading", "installing", "restarting"):
            return
        before = _state["state"]
        if before not in ("available", "error"):  # com o aviso na tela, ele fica lá durante a busca
            _state["state"] = "checking"
    current = _state["current"]
    try:
        data = fetch_latest()
        latest = str(data.get("tag_name") or "").lstrip("vV")
        notes = data.get("html_url") or ""
        if not notes.startswith(RELEASES + "/"):
            notes = f"{RELEASES}/latest"
        asset = pick_asset(data.get("assets"), platform.machine())
        if not latest or not current or not is_newer(latest, current):
            _set(state="idle", latest=latest or None)
            log(f"em dia ({current}; última publicada {latest or '?'})")
            return
        if not asset:
            _set(state="idle", latest=latest)
            log(f"{latest} publicada, mas sem instalador para {platform.machine()}")
            return
        _release = {"version": latest, "asset": asset, "notesUrl": notes}
        _set(state="available", latest=latest, notesUrl=notes, message=None, progress=None)
        log(f"versão nova disponível: {latest} (atual {current})")
    except Exception as exc:  # sem internet, limite da API, JSON estranho: tenta de novo mais tarde
        _set(state=before if before not in ("checking", "off") else "idle")
        log(f"não deu para buscar a última versão: {exc.__class__.__name__}: {exc}")


def _loop() -> None:
    while True:
        check()
        time.sleep(CHECK_EVERY)


def start(quit_app) -> None:
    """Chamado pelo app.py. quit_app() fecha a janela (o app sai em seguida)."""
    global _quit, _started
    _quit = quit_app
    if _started:
        return
    _started = True
    if FAKE:
        _set(state="available", current=current_version(), latest=FAKE, notesUrl=f"{RELEASES}/latest")
        log(f"modo de teste: fingindo que a {FAKE} existe")
        return
    if not bundle_path():
        return
    _set(state="idle", current=current_version())
    threading.Thread(target=_loop, name="updater", daemon=True).start()


def enable_fake() -> None:
    """Pelo código (server.py), o aviso só aparece no modo de teste."""
    if FAKE and _state["state"] == "off":
        _set(state="available", current=current_version(), latest=FAKE, notesUrl=f"{RELEASES}/latest")
        log(f"modo de teste: fingindo que a {FAKE} existe")


# ---------------------------------------------------------------- instalação

def install() -> dict:
    """POST /api/update/install: começa em segundo plano e responde na hora."""
    with _lock:
        state = _state["state"]
        if state in ("downloading", "installing", "restarting"):
            return {"ok": True, **_state}
        if state not in ("available", "error") or not _state["latest"]:
            return {"ok": False, "error": "Nenhuma versão nova para instalar."}
        _state.update(state="downloading", progress=0, message=None, detail=None)
    target = _fake_install if FAKE else _install
    threading.Thread(target=target, name="updater-install", daemon=True).start()
    return {"ok": True, **info()}


def _fake_install() -> None:
    log("modo de teste: simulando a atualização (nada é baixado nem trocado)")
    for p in range(0, 101, 5):
        _set(progress=p)
        time.sleep(0.12)
    _set(state="installing", progress=None)
    time.sleep(1.2)
    _set(state="restarting")
    time.sleep(1.5)
    _set(state="available", message="Modo de teste: nada foi instalado.")
    log("modo de teste: fim da simulação")


def _run(cmd: list[str], **kw) -> subprocess.CompletedProcess:
    res = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if res.returncode != 0:
        raise UpdateError(f"{Path(cmd[0]).name} falhou: {(res.stderr or res.stdout).strip()[:300]}")
    return res


def _download(url: str, dest: Path, size: int) -> None:
    req = Request(url, headers={"User-Agent": USER_AGENT})
    got = 0
    with urlopen(req, timeout=30) as r, open(dest, "wb") as f:
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            got += len(chunk)
            if got > MAX_DMG:
                raise UpdateError("o instalador é maior do que o esperado")
            f.write(chunk)
            if size:
                _set(progress=min(99, got * 100 // size))
    if size and got != size:
        raise UpdateError(f"download incompleto ({got} de {size} bytes)")


def writable_location(app: Path) -> bool:
    """Dá para trocar o app no lugar? Fora de imagem de disco e da translocação do macOS."""
    path = str(app)
    if "/AppTranslocation/" in path or path.startswith("/Volumes/"):
        return False
    return os.access(app.parent, os.W_OK) and os.access(app, os.W_OK)


HELPER = r"""#!/bin/sh
# Troca o Swipeless.app pela versão nova depois que o app fecha. Gerado pelo Swipeless.
PID="$1"; APP="$2"; NEW="$3"; OLD="$4"; LOG="$5"
exec >>"$LOG" 2>&1
say() { echo "$(date '+%Y-%m-%d %H:%M:%S') [atualização] $*"; }
n=0
while kill -0 "$PID" 2>/dev/null; do
  n=$((n + 1))
  if [ "$n" -gt 600 ]; then say "o app não fechou em 60 s: atualização cancelada"; rm -rf "$NEW"; exit 1; fi
  sleep 0.1
done
say "app fechado; trocando $APP"
if ! mv "$APP" "$OLD"; then say "não deu para mover o app atual"; rm -rf "$NEW"; open "$APP"; exit 1; fi
if ! mv "$NEW" "$APP"; then say "não deu para pôr o app novo; voltando o anterior"; mv "$OLD" "$APP"; open "$APP"; exit 1; fi
xattr -dr com.apple.quarantine "$APP" 2>/dev/null
say "abrindo a versão nova"
open "$APP" || say "não deu para abrir $APP"
rm -rf "$OLD"
rm -f "$0"
say "pronto"
"""


def _install() -> None:
    rel = _release or {}
    version, asset, notes = rel.get("version"), rel.get("asset") or {}, rel.get("notesUrl") or f"{RELEASES}/latest"
    work = Path(tempfile.mkdtemp(prefix="swipeless-update-"))
    mount = work / "mnt"
    mounted = False
    staging = None
    try:
        app = bundle_path()
        if not app or not version:
            raise UpdateError("o Swipeless não está rodando como app")
        if not writable_location(app):
            raise UpdateError(f"sem permissão para trocar o app em {app.parent}")
        url = asset.get("browser_download_url") or ""
        if not url.startswith(DOWNLOAD_PREFIX):
            raise UpdateError("link do instalador fora do repositório do Swipeless")
        expected_sha256(asset.get("digest"))  # recusa antes de baixar se o GitHub não deu o hash

        dmg = work / asset["name"]
        log(f"baixando {url}")
        _download(url, dmg, int(asset.get("size") or 0))
        verify_digest(dmg, asset.get("digest"))
        log("SHA-256 conferido")

        _set(state="installing", progress=None)
        mount.mkdir()
        _run(["hdiutil", "attach", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", str(mount), str(dmg)], timeout=300)
        mounted = True
        src = mount / "Swipeless.app"
        if not src.is_dir():
            raise UpdateError("o instalador não tem o Swipeless.app")
        staging = app.parent / f".Swipeless-{version}-update.app"
        shutil.rmtree(staging, ignore_errors=True)
        _run(["ditto", str(src), str(staging)], timeout=300)
        log(f"copiado para {staging}")
        _run(["hdiutil", "detach", str(mount)], timeout=60)
        mounted = False

        verify_signature(staging)
        meta = bundle_info(staging)
        if meta.get("CFBundleIdentifier") != BUNDLE_ID:
            raise UpdateError(f"bundle id inesperado: {meta.get('CFBundleIdentifier')}")
        if meta.get("CFBundleShortVersionString") != version:
            raise UpdateError(f"versão inesperada no instalador: {meta.get('CFBundleShortVersionString')}")
        log("assinatura, bundle id e versão conferidos")

        old = app.parent / f".Swipeless-{os.getpid()}-old.app"
        helper = Path(tempfile.gettempdir()) / f"swipeless-update-{os.getpid()}.sh"
        helper.write_text(HELPER, encoding="utf-8")
        LOG.parent.mkdir(parents=True, exist_ok=True)
        subprocess.Popen(
            ["/bin/sh", str(helper), str(os.getpid()), str(app), str(staging), str(old), str(LOG)],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            start_new_session=True, close_fds=True,
        )
        staging = None  # agora é do script
        _set(state="restarting")
        log(f"reiniciando para a {version}")
        time.sleep(0.8)  # a interface vê o "Reiniciando…"
        _quit_app()
    except Exception as exc:
        reason = str(exc) if isinstance(exc, UpdateError) else f"{exc.__class__.__name__}: {exc}"
        log(f"falhou: {reason}")
        if staging:
            shutil.rmtree(staging, ignore_errors=True)
        subprocess.run(["open", notes], check=False)
        _set(state="error", progress=None, detail=reason,
             message="Não deu para atualizar sozinho. Abrimos a página da versão no navegador.")
    finally:
        if mounted:
            subprocess.run(["hdiutil", "detach", "-force", str(mount)], capture_output=True, check=False)
        shutil.rmtree(work, ignore_errors=True)


def _quit_app() -> None:
    try:
        if _quit:
            _quit()
    except Exception as exc:
        log(f"não deu para fechar a janela: {exc}")
    # garante a saída mesmo se a janela não fechar: o script só troca o app depois disso
    timer = threading.Timer(8, lambda: os._exit(0))
    timer.daemon = True
    timer.start()
