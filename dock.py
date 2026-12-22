"""Dock do Mac: ler, reordenar e voltar atrás.

O Dock guarda os apps fixos na preferência `persistent-apps` do domínio
com.apple.dock. O Swipeless só muda a ORDEM desses apps: não tira, não põe,
não mexe nas pastas, no Lixo nem nos apps recentes.

Antes de gravar, o domínio inteiro vai para ~/.swipeless/dock-backups/, e
"Desfazer" devolve essa cópia. Depois de gravar, o Dock é reiniciado pelo
launchd (com.apple.Dock.agent), que é o jeito de ele ler a preferência nova.

Tudo fica neste Mac: nomes, ícones e uso dos apps não saem daqui.
"""

from __future__ import annotations

import hashlib
import os
import plistlib
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

import usage

HOME = Path.home() / ".swipeless"
BACKUPS = HOME / "dock-backups"
ICONS = HOME / "dock-icons"
DOMAIN = os.environ.get("SWIPELESS_DOCK_DOMAIN", "com.apple.dock")  # outro domínio só nos testes
KEEP_BACKUPS = 30
FINDER = "/System/Library/CoreServices/Finder.app"  # sempre o primeiro do Dock, fora da lista
SPACERS = {"spacer-tile", "small-spacer-tile", "flex-spacer-tile"}


class DockError(Exception):
    pass


# ------------------------------------------------------------------ leitura


def _export() -> dict[str, Any]:
    try:
        out = subprocess.run(["defaults", "export", DOMAIN, "-"], capture_output=True, check=True, timeout=10).stdout
        return plistlib.loads(out)
    except (OSError, subprocess.SubprocessError, plistlib.InvalidFileException) as e:
        raise DockError("Não consegui ler o Dock deste Mac.") from e


def _path_of(tile: dict) -> str | None:
    url = ((tile.get("tile-data") or {}).get("file-data") or {}).get("_CFURLString")
    if not url:
        return None
    if url.startswith("file://"):
        return unquote(urlparse(url).path).rstrip("/") or None
    return url.rstrip("/")


def _signature(apps: list[dict]) -> str:
    """Identifica a lista atual: se o Dock mudar entre ler e aplicar, o Aplicar recusa."""
    h = hashlib.sha256()
    for t in apps:
        h.update(f"{t.get('GUID')}|{t.get('tile-type')}|{_path_of(t)}\n".encode())
    return h.hexdigest()[:16]


def _icon_key(path: str) -> str:
    return hashlib.sha1(path.encode()).hexdigest()[:16]


def read() -> dict[str, Any]:
    prefs = _export()
    apps = prefs.get("persistent-apps") or []
    items = []
    for i, t in enumerate(apps):
        data = t.get("tile-data") or {}
        kind = "spacer" if t.get("tile-type") in SPACERS else "app"
        path = _path_of(t)
        item = {
            "id": f"t{i}",
            "kind": kind,
            "label": data.get("file-label") or (Path(path).stem if path else "Espaço"),
            "bundle": data.get("bundle-identifier"),
            "path": path,
            "missing": bool(kind == "app" and path and not Path(path).exists()),
        }
        if kind == "app" and path:
            item["icon"] = f"/dock/icon/{_icon_key(path)}.png"
        items.append(item)
    return {
        "ok": True,
        "items": items,
        "signature": _signature(apps),
        "finderIcon": f"/dock/icon/{_icon_key(FINDER)}.png",
        "others": len(prefs.get("persistent-others") or []),
        "recents": bool(prefs.get("show-recents", True)),
        "backups": backups(),
    }


# ------------------------------------------------------------------ ícones


def _write_icon_appkit(path: str, dest: Path) -> bool:
    try:
        from AppKit import NSBitmapImageRep, NSPNGFileType, NSWorkspace  # type: ignore
    except Exception:
        return False
    try:
        img = NSWorkspace.sharedWorkspace().iconForFile_(path)
        best = None
        for rep in img.representations():
            if rep.pixelsWide() >= 128 and (best is None or rep.pixelsWide() < best.pixelsWide()):
                best = rep
        rep = best if best is not None and best.isKindOfClass_(NSBitmapImageRep) else None
        if rep is None:
            img.setSize_((128, 128))
            rep = NSBitmapImageRep.imageRepWithData_(img.TIFFRepresentation())
        data = rep.representationUsingType_properties_(NSPNGFileType, {})
        if not data:
            return False
        dest.write_bytes(bytes(data))
        return True
    except Exception:
        return False


def _write_icon_sips(path: str, dest: Path) -> bool:
    """Sem AppKit (rodando pelo código com o Python do sistema): o .icns do app, convertido pelo sips."""
    try:
        info = plistlib.loads((Path(path) / "Contents" / "Info.plist").read_bytes())
    except Exception:
        return False
    name = info.get("CFBundleIconFile") or info.get("CFBundleIconName")
    if not name:
        return False
    icns = Path(path) / "Contents" / "Resources" / name
    if icns.suffix != ".icns":
        icns = icns.with_name(icns.name + ".icns")
    if not icns.is_file():
        return False
    try:
        subprocess.run(["sips", "-s", "format", "png", "-Z", "128", str(icns), "--out", str(dest)],
                       capture_output=True, check=True, timeout=15)
        return dest.is_file()
    except (OSError, subprocess.SubprocessError):
        return False


def icon(key: str) -> Path | None:
    """O PNG do ícone de um app do Dock (só de apps que estão no Dock agora)."""
    paths = {_icon_key(p): p for p in (_path_of(t) for t in (_export().get("persistent-apps") or [])) if p}
    paths[_icon_key(FINDER)] = FINDER
    path = paths.get(key)
    if not path or not Path(path).exists():
        return None
    ICONS.mkdir(parents=True, exist_ok=True)
    dest = ICONS / f"{key}.png"
    try:
        if dest.is_file() and dest.stat().st_mtime >= Path(path).stat().st_mtime:
            return dest
    except OSError:
        pass
    tmp = dest.with_suffix(".tmp")
    if _write_icon_appkit(path, tmp) or _write_icon_sips(path, tmp):
        # 128 px bastam para o Dock da prévia (o ícone original pode ter 1 MB)
        try:
            subprocess.run(["sips", "-s", "format", "png", "-Z", "128", str(tmp), "--out", str(tmp)],
                           capture_output=True, timeout=15)
        except (OSError, subprocess.SubprocessError):
            pass  # fica o PNG no tamanho original
        tmp.replace(dest)
        return dest
    return None


# ------------------------------------------------------------------ uso


def _spotlight(path: str) -> tuple[int, float | None]:
    """Quantas vezes o app foi aberto e quando, pelo Spotlight (não precisa de permissão)."""
    try:
        out = subprocess.run(["mdls", "-name", "kMDItemUseCount", "-name", "kMDItemLastUsedDate", path],
                             capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.SubprocessError):
        return 0, None
    values = dict(line.split(" = ", 1) for line in out.splitlines() if " = " in line)
    values = {k.strip(): v.strip() for k, v in values.items()}
    try:
        count = int(values.get("kMDItemUseCount", "0"))
    except ValueError:
        count = 0
    last = None
    try:
        last = datetime.strptime(values.get("kMDItemLastUsedDate", ""), "%Y-%m-%d %H:%M:%S %z").timestamp()
    except ValueError:
        pass
    return count, last


def _screen_time(window_days: int) -> dict[str, dict[str, float]] | None:
    """Minutos em primeiro plano por app neste Mac, pelo Tempo de Uso (Biome, eventos locais).

    Precisa de Acesso Total ao Disco. Sem permissão ou sem dados, devolve None e o Swipeless usa o Spotlight."""
    local = usage.IN_FOCUS / "local"
    try:
        events = usage._folder_events(local) if local.is_dir() else []
    except Exception:  # sem permissão ou formato desconhecido: fica com o Spotlight
        return None
    since = time.time() - window_days * 86400
    events = sorted((e for e in events if e[0] >= since), key=lambda e: e[0])
    if len(events) < 20:
        return None
    out: dict[str, dict[str, float]] = {}
    for k, (ts, bundle, gained, _reason) in enumerate(events):
        if not gained or bundle in usage.IGNORED:
            continue
        nxt = events[k + 1][0] if k + 1 < len(events) else time.time()
        seconds = max(0.0, min(nxt - ts, 3600.0))  # Mac dormindo ou tela travada não conta como uso
        row = out.setdefault(bundle, {"minutes": 0.0, "opens": 0, "last": ts})
        row["minutes"] += seconds / 60
        row["opens"] += 1
        row["last"] = max(row["last"], ts)
    return out or None


def usage_by_app(window_days: int = usage.WINDOW_DAYS) -> dict[str, Any]:
    dock = read()
    apps = [it for it in dock["items"] if it["kind"] == "app" and it["path"]]
    st = _screen_time(window_days)
    result: dict[str, dict[str, Any]] = {}
    if st:
        for it in apps:
            row = st.get(it["bundle"] or "")
            result[it["id"]] = {"minutes": round(row["minutes"]) if row else 0,
                                "opens": int(row["opens"]) if row else 0,
                                "last": int(row["last"]) if row else None}
        return {"ok": True, "source": "screentime", "days": window_days, "apps": result, "signature": dock["signature"]}
    with ThreadPoolExecutor(max_workers=8) as pool:
        found = list(pool.map(lambda it: _spotlight(it["path"]), apps))
    for it, (count, last) in zip(apps, found):
        result[it["id"]] = {"opens": count, "last": int(last) if last else None}
    return {"ok": True, "source": "spotlight", "apps": result, "signature": dock["signature"]}


# ------------------------------------------------------------------ demonstração

# Dock inventado para o modo demonstração (pelo código, sem o pymobiledevice3): ordem,
# uso e ícones são de mentira. Nada vem do Dock, dos apps ou do uso deste Mac, e
# os ícones são desenhados na tela (cor + glifo), como no iPhone de demonstração.
# nome, cor, glifo, minutos de uso em 30 dias, aberturas, horas desde o último uso
DEMO_APPS = [
    ("Terminal", "#1C1C1E", ">_", 1530, 212, 1),
    ("Notas", "#F7C948", "✎", 420, 188, 5),
    ("Safari", "#0A84FF", "⊕", 2140, 640, 0),
    ("Kanbo", "#7C4DFF", "▦", 705, 133, 3),
    ("Fotos", "#FFFFFF", "✿", 95, 41, 30),
    ("Mail", "#3B8EEA", "✉", 860, 355, 2),
    ("Ajustes do Sistema", "#8E8E93", "⚙", 22, 15, 70),
    ("Música", "#FA2D48", "♪", 640, 96, 8),
    ("Mapas", "#5AC85A", "⌖", 48, 12, 120),
    ("App Store", "#0D84FF", "A", 12, 9, 200),
    ("Calendário", "#F4F4F4", "31", 310, 240, 4),
    ("Pulso", "#FF7A00", "∿", 260, 74, 26),
    ("Mensagens", "#30D158", "❝", 1210, 512, 0),
    ("Pré-Visualização", "#4FA3E0", "◩", 130, 66, 48),
]
DEMO_SIGNATURE = "demo-" + hashlib.sha256("|".join(a[0] for a in DEMO_APPS).encode()).hexdigest()[:11]


def demo_read() -> dict[str, Any]:
    """Mesmo formato de read(), com o Dock inventado e sem cópias de segurança."""
    items = [{"id": f"t{i}", "kind": "app", "label": name, "bundle": None, "path": None, "missing": False,
              "color": color, "glyph": glyph}
             for i, (name, color, glyph, *_rest) in enumerate(DEMO_APPS)]
    return {"ok": True, "demo": True, "items": items, "signature": DEMO_SIGNATURE, "finderIcon": None,
            "others": 0, "recents": False, "backups": []}


def demo_usage(window_days: int = usage.WINDOW_DAYS) -> dict[str, Any]:
    """Uso simulado no formato do Tempo de Uso (minutos), para "Mais usados" funcionar."""
    now = int(time.time())
    apps = {f"t{i}": {"minutes": minutes, "opens": opens, "last": now - hours * 3600}
            for i, (_n, _c, _g, minutes, opens, hours) in enumerate(DEMO_APPS)}
    return {"ok": True, "demo": True, "source": "screentime", "days": window_days, "apps": apps,
            "signature": DEMO_SIGNATURE}


# ------------------------------------------------------------------ gravar e voltar


def backups() -> list[dict[str, Any]]:
    if not BACKUPS.is_dir():
        return []
    files = sorted(BACKUPS.glob("dock-*.plist"), reverse=True)
    return [{"name": f.name, "time": int(f.stat().st_mtime)} for f in files]


def _restart_dock() -> None:
    # o launchd reinicia o Dock na hora; é assim que ele lê a preferência nova
    if DOMAIN != "com.apple.dock":
        return
    subprocess.run(["launchctl", "kickstart", "-k", f"gui/{os.getuid()}/com.apple.Dock.agent"],
                   capture_output=True, timeout=15)


def _write(prefs: dict) -> bool:
    """Grava as preferências, reinicia o Dock e diz se a lista de apps ficou como pedido."""
    BACKUPS.mkdir(parents=True, exist_ok=True)
    tmp = BACKUPS / ".next.plist"
    tmp.write_bytes(plistlib.dumps(prefs, fmt=plistlib.FMT_BINARY))
    try:
        subprocess.run(["defaults", "import", DOMAIN, str(tmp)], capture_output=True, check=True, timeout=10)
    except (OSError, subprocess.SubprocessError) as e:
        raise DockError("O macOS não aceitou a mudança no Dock.") from e
    finally:
        tmp.unlink(missing_ok=True)
    _restart_dock()
    now = _export().get("persistent-apps") or []
    return [_path_of(t) for t in now] == [_path_of(t) for t in prefs["persistent-apps"]]


def _backup(prefs: dict) -> Path:
    BACKUPS.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).astimezone().strftime("%Y%m%d-%H%M%S")
    dest = BACKUPS / f"dock-{stamp}.plist"
    n = 1
    while dest.exists():
        n += 1
        dest = BACKUPS / f"dock-{stamp}-{n}.plist"
    dest.write_bytes(plistlib.dumps(prefs, fmt=plistlib.FMT_BINARY))
    for old in sorted(BACKUPS.glob("dock-*.plist"), reverse=True)[KEEP_BACKUPS:]:
        old.unlink(missing_ok=True)
    return dest


def apply(order: list[str], signature: str) -> dict[str, Any]:
    """Grava a nova ordem dos apps fixos. `order` usa os ids de read() ("t0", "t1"…)."""
    prefs = _export()
    apps = prefs.get("persistent-apps") or []
    if signature != _signature(apps):
        raise DockError("O Dock mudou desde a leitura. Leia o Dock de novo e tente outra vez.")
    ids = [f"t{i}" for i in range(len(apps))]
    if not isinstance(order, list) or sorted(order) != sorted(ids) or len(set(order)) != len(ids):
        raise DockError("A ordem enviada não bate com os apps do Dock.")
    if order == ids:
        return {"ok": True, "changed": False, "backup": None}
    backup = _backup(prefs)
    prefs["persistent-apps"] = [apps[int(i[1:])] for i in order]
    if not _write(prefs):
        raise DockError(f"Gravei, mas o Dock não ficou na ordem nova. Para voltar: Desfazer ({backup.name}).")
    return {"ok": True, "changed": True, "backup": backup.name}


def restore(name: str | None = None) -> dict[str, Any]:
    """Devolve um backup (o mais recente, se `name` faltar) e o tira da lista: cada Desfazer volta um passo."""
    files = backups()
    if not files:
        raise DockError("Ainda não há cópia do Dock para voltar.")
    name = name or files[0]["name"]
    src = (BACKUPS / Path(name).name)
    if not src.is_file() or not src.name.startswith("dock-"):
        raise DockError("Cópia do Dock não encontrada.")
    try:
        saved = plistlib.loads(src.read_bytes())["persistent-apps"]
    except Exception as e:
        raise DockError("Essa cópia do Dock está danificada.") from e
    # só a lista de apps volta; tamanho, posição e outros ajustes do Dock ficam como estão hoje
    prefs = _export()
    prefs["persistent-apps"] = saved
    if not _write(prefs):
        raise DockError("O Dock não voltou para a ordem da cópia. A cópia continua guardada: tente de novo.")
    src.unlink()
    return {"ok": True, "restored": name}
