"""Ponte com o iPhone/iPad pelo USB.

Usa o serviço de lockdown `com.apple.springboardservices` (getIconState,
setIconState, getIconPNGData, getHomeScreenIconMetrics) pelo pymobiledevice3,
que é opcional: sem ele o app roda em modo demo.
"""

from __future__ import annotations

import asyncio
import inspect
import plistlib
import re
import threading
import time
from pathlib import Path
from typing import Any

HOME = Path.home() / ".swipeless"
ICONS = HOME / "icons"
BACKUPS = HOME / "backups"
LAST_READ = HOME / "last_read.plist"  # plist preserva datas e tipos do SpringBoard
BUSY = threading.Lock()  # uma leitura ou gravação por vez

try:  # pymobiledevice3 é opcional
    from pymobiledevice3 import usbmux
    from pymobiledevice3.lockdown import create_using_usbmux
    from pymobiledevice3.services.springboard import SpringBoardServicesService

    AVAILABLE = True
    IMPORT_ERROR = ""
except Exception as exc:  # pragma: no cover - depende do ambiente
    AVAILABLE = False
    IMPORT_ERROR = str(exc)

COLS, ROWS = 4, 6  # padrão do iPhone; a leitura usa a grade que o próprio aparelho informa
WIDGET_SIZES = {
    "small": (2, 2),
    "medium": (4, 2),
    "large": (4, 4),
    "extraLarge": (4, 6),
}


class DeviceError(Exception):
    pass


async def _maybe(value):
    return await value if inspect.isawaitable(value) else value


def run(coro):
    return asyncio.run(coro)


def safe_name(bundle_id: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]", "_", bundle_id)


# --------------------------------------------------------------------------- status


async def _status() -> dict[str, Any]:
    if not AVAILABLE:
        return {"bridge": False, "reason": "pymobiledevice3 não instalado", "devices": []}
    try:
        devices = await _maybe(usbmux.list_devices())
    except Exception as exc:
        return {"bridge": True, "devices": [], "reason": f"usbmuxd indisponível: {exc}"}
    out = [{"serial": d.serial, "connection": getattr(d, "connection_type", "USB")} for d in devices]
    info: dict[str, Any] = {"bridge": True, "devices": out}
    if out:
        try:
            ld = await _maybe(create_using_usbmux(autopair=False))
            try:
                info["device"] = {
                    "name": await _maybe(ld.get_value(key="DeviceName")),
                    "model": await _maybe(ld.get_value(key="ProductType")),
                    "ios": await _maybe(ld.get_value(key="ProductVersion")),
                }
            finally:
                await _maybe(ld.close())
        except Exception as exc:
            info["reason"] = f"Toque em Confiar no iPhone e tente de novo ({exc.__class__.__name__})"
    return info


def status() -> dict[str, Any]:
    return run(_status())


# --------------------------------------------------------------------------- conversão


def _kind(entry: Any) -> str:
    # Ordem importa: no iOS real o widget TAMBÉM tem iconLists (vazio, ou vários numa pilha).
    if not isinstance(entry, dict):
        return "unknown"
    if entry.get("elementType") == "widget" or "gridSize" in entry or entry.get("iconType") == "custom":
        return "widget"
    if entry.get("listType") == "folder" or "iconLists" in entry:
        return "folder"
    if "bundleIdentifier" in entry or "displayIdentifier" in entry:
        return "app"  # só displayIdentifier = app descarregado (offloaded)
    return "unknown"


def _clean(name: Any) -> str:
    return re.sub(r"[\u200e\u200f\u202a-\u202e]", "", str(name or "")).strip()


def from_icon_state(state: list[Any], cols: int = COLS, rows: int = ROWS) -> dict[str, Any]:
    """iconState do SpringBoard -> {items, layout, raw}."""
    items: dict[str, Any] = {}
    raw: dict[str, Any] = {}
    folders: dict[str, Any] = {}
    counter = {"f": 0, "w": 0, "u": 0}

    def new_id(prefix: str) -> str:
        counter[prefix] += 1
        return f"{prefix}{counter[prefix]}"

    def convert(entry: Any) -> str:
        kind = _kind(entry)
        if kind == "folder":
            fid = new_id("f")
            apps = [convert(e) for page in entry.get("iconLists", []) for e in page]
            folders[fid] = {"name": _clean(entry.get("displayName")) or "Pasta", "apps": apps}
            raw[fid] = {k: v for k, v in entry.items() if k != "iconLists"}
            return fid
        if kind == "widget":
            wid = new_id("w")
            w, h = WIDGET_SIZES.get(entry.get("gridSize", "small"), (2, 2))
            container = entry.get("containerBundleIdentifier") or ""
            name = _clean(entry.get("displayName")) or (container.split(".")[-1].capitalize() if container else "Widget")
            items[wid] = {"id": wid, "kind": "widget", "name": name, "w": w, "h": h}
            if container:
                items[wid]["bundleId"] = container
                items[wid]["icon"] = f"/icons/{safe_name(container)}.png"
            if len(entry.get("iconLists") or []) > 1:
                items[wid]["name"] = "Pilha"
            raw[wid] = entry
            return wid
        if kind == "app":
            bid = entry.get("bundleIdentifier") or entry["displayIdentifier"]
            aid = bid if bid not in items else f"{bid}#{new_id('u')}"
            items[aid] = {
                "id": aid,
                "kind": "app",
                "name": _clean(entry.get("displayName")) or bid.split(".")[-1],
                "bundleId": bid,
                "icon": f"/icons/{safe_name(bid)}.png",
            }
            if "bundleIdentifier" not in entry:
                items[aid]["offloaded"] = True
            raw[aid] = entry
            return aid
        uid = new_id("u")
        name = entry.get("displayName", "Item") if isinstance(entry, dict) else "Item"
        items[uid] = {"id": uid, "kind": "app", "name": name, "locked": True}
        raw[uid] = entry
        return uid

    dock = [convert(e) for e in (state[0] if state else [])]
    pages = []
    for index, page_entries in enumerate(state[1:]):
        ids = [convert(e) for e in page_entries]
        cells: list[str | None] = [None] * (cols * rows)
        occupied = [False] * (cols * rows)
        overflow: list[str] = []
        for item_id in ids:
            w, h = (items[item_id]["w"], items[item_id]["h"]) if items.get(item_id, {}).get("kind") == "widget" else (1, 1)
            spot = _first_fit(occupied, w, h, cols, rows)
            if spot is None:
                overflow.append(item_id)
                continue
            cells[spot] = item_id
            c, r = spot % cols, spot // cols
            for dy in range(h):
                for dx in range(w):
                    occupied[(r + dy) * cols + c + dx] = True
        pages.append({"id": f"p{index + 1}", "name": f"Página {index + 1}", "cells": cells})
        if overflow:
            pages[-1]["overflow"] = overflow
    bank: list[str] = []
    for page in pages:
        bank.extend(page.pop("overflow", []))
    layout = {"pages": pages or [{"id": "p1", "name": "Página 1", "cells": [None] * (cols * rows)}], "dock": dock, "bank": bank, "folders": folders}
    return {"items": items, "layout": layout, "raw": raw}


def _first_fit(occupied: list[bool], w: int, h: int, cols: int = COLS, rows: int = ROWS) -> int | None:
    for r in range(rows - h + 1):
        for c in range(cols - w + 1):
            if all(not occupied[(r + dy) * cols + c + dx] for dy in range(h) for dx in range(w)):
                return r * cols + c
    return None


def grid_from_metrics(m: dict[str, Any] | None) -> dict[str, Any]:
    """getHomeScreenIconMetrics -> grade da Tela de Início em pontos (iPhone, iPhone Duo, iPad)."""
    m = m or {}

    def num(key, default, lo, hi, cast=int):
        try:
            v = cast(m.get(key, default))
        except (TypeError, ValueError):
            return default
        return v if lo <= v <= hi else default

    return {
        "cols": num("homeScreenIconColumns", COLS, 3, 10),
        "rows": num("homeScreenIconRows", ROWS, 3, 10),
        "dock": num("homeScreenIconDockMaxCount", 4, 2, 8),
        "folderCols": num("homeScreenIconFolderColumns", 3, 2, 6),
        "folderRows": num("homeScreenIconFolderRows", 3, 2, 6),
        "w": num("homeScreenWidth", 402.0, 200, 1600, float),
        "h": num("homeScreenHeight", 874.0, 200, 1600, float),
        "icon": num("homeScreenIconWidth", 64.0, 30, 120, float),
        "source": "device" if m else "default",
    }


def to_icon_state(layout: dict[str, Any], raw: dict[str, Any], folder_page: int = 9) -> list[Any]:
    """{layout} do editor -> iconState. As páginas vão em ordem de leitura (o iOS
    empacota os ícones; lacunas não são preservadas neste MVP).
    `folder_page`: quantos apps cabem numa página de pasta deste aparelho."""
    folders = layout.get("folders", {})
    if layout.get("bank"):
        raise DeviceError("Esvazie o Banco de Apps antes de aplicar.")

    def encode(item_id: str) -> Any:
        if item_id in folders:
            folder = folders[item_id]
            base = dict(raw.get(item_id) or {"listType": "folder"})
            base["listType"] = "folder"
            base["displayName"] = folder["name"]
            apps = [encode(a) for a in folder["apps"]]
            base["iconLists"] = [apps[i : i + folder_page] for i in range(0, len(apps), folder_page)] or [[]]
            return base
        if item_id not in raw:
            raise DeviceError(f"Item desconhecido: {item_id}")
        return raw[item_id]

    dock = [encode(i) for i in layout["dock"]]
    pages = []
    for page in layout["pages"]:
        ids = [i for i in page["cells"] if i]
        if ids:
            pages.append([encode(i) for i in ids])
    return [dock, *pages]


# --------------------------------------------------------------------------- leitura / escrita


async def _read() -> dict[str, Any]:
    if not AVAILABLE:
        raise DeviceError("Instale o pymobiledevice3 para ler um iPhone (veja o README).")
    devices = await _maybe(usbmux.list_devices())
    if not devices:
        raise DeviceError("Nenhum iPhone conectado. Use um cabo USB de dados e toque em Confiar.")
    ld = await _maybe(create_using_usbmux())
    try:
        meta = {
            "name": await _maybe(ld.get_value(key="DeviceName")),
            "model": await _maybe(ld.get_value(key="ProductType")),
            "ios": await _maybe(ld.get_value(key="ProductVersion")),
            "build": await _maybe(ld.get_value(key="BuildVersion")),
        }
        async with SpringBoardServicesService(ld) as sb:
            state = await sb.get_icon_state(format_version="2")
            try:
                metrics = await sb.get_homescreen_icon_metrics()
            except Exception:
                metrics = None
            meta["grid"] = grid_from_metrics(metrics)
            result = from_icon_state(state, meta["grid"]["cols"], meta["grid"]["rows"])
            ICONS.mkdir(parents=True, exist_ok=True)
            for item in result["items"].values():
                bid = item.get("bundleId")
                if not bid:
                    continue
                target = ICONS / f"{safe_name(bid)}.png"
                if target.exists():
                    continue
                try:
                    png = await sb.get_icon_pngdata(bid)
                    if png:
                        target.write_bytes(png)
                except Exception:
                    item.pop("icon", None)
    finally:
        await _maybe(ld.close())
    HOME.mkdir(parents=True, exist_ok=True)
    LAST_READ.write_bytes(plistlib.dumps({"meta": meta, "raw": result["raw"], "state": state, "at": time.time()}, fmt=plistlib.FMT_BINARY))
    return {"items": result["items"], "layout": result["layout"], "meta": meta}


def read() -> dict[str, Any]:
    with BUSY:
        return run(_read())


def _identity(entry: Any) -> str:
    if not isinstance(entry, dict):
        return repr(entry)
    kind = _kind(entry)
    if kind == "folder":
        return "folder:" + _clean(entry.get("displayName"))
    if kind == "widget":
        return f"widget:{entry.get('widgetIdentifier')}:{entry.get('gridSize')}:{entry.get('displayIdentifier')}"
    return entry.get("bundleIdentifier") or entry.get("displayIdentifier") or repr(sorted(entry))


def signature(state: list[Any]) -> list[Any]:
    """Estrutura comparável: páginas -> itens (pastas com o conteúdo), sem datas/versões."""
    def enc(e):
        if isinstance(e, dict) and _kind(e) == "folder":
            return [_identity(e), [[enc(x) for x in page] for page in e.get("iconLists", [])]]
        return _identity(e)
    return [[enc(e) for e in page] for page in state]


def _all_apps(state: list[Any]) -> set[str]:
    out: set[str] = set()
    def walk(e):
        if isinstance(e, dict) and _kind(e) == "folder":
            for page in e.get("iconLists", []):
                for x in page:
                    walk(x)
        else:
            out.add(_identity(e))
    for page in state:
        for e in page:
            walk(e)
    return out


def _names(state: list[Any]) -> dict[str, str]:
    out: dict[str, str] = {}
    def walk(e):
        if isinstance(e, dict) and _kind(e) == "folder":
            for page in e.get("iconLists", []):
                for x in page:
                    walk(x)
        elif isinstance(e, dict):
            out[_identity(e)] = _clean(e.get("displayName") or _identity(e))
    for page in state:
        for e in page:
            walk(e)
    return out


def _report(sent: list[Any], after: list[Any]) -> dict[str, Any]:
    """Compara o que foi enviado com o que o iPhone ficou.

    O setIconState faz o iOS pôr na Tela de Início os apps que estavam só na
    Biblioteca de Apps (eles não aparecem no iconState). Eles entram no fim da
    última página e em páginas novas, depois do layout enviado.
    """
    sig_sent, sig_after = signature(sent), signature(after)
    names = _names(after)
    added_ids = sorted(_all_apps(after) - _all_apps(sent))
    added = sorted((names.get(i, i) for i in added_ids), key=str.lower)
    arranged = len(sig_after) >= len(sig_sent) and all(
        sig_after[p][: len(sig_sent[p])] == sig_sent[p] for p in range(len(sig_sent)))
    return {"verified": sig_after == sig_sent, "arranged": arranged, "addedFromLibrary": added, "addedIds": added_ids}


async def _send_state(state: list[Any]) -> None:
    ld = await _maybe(create_using_usbmux())
    try:
        async with SpringBoardServicesService(ld) as sb:
            try:
                # o SpringBoard pode não responder ao setIconState; não esperamos para sempre
                await asyncio.wait_for(sb.set_icon_state(state), 12)
            except asyncio.TimeoutError:
                pass
    finally:
        await _maybe(ld.close())


async def _read_state() -> list[Any]:
    ld = await _maybe(create_using_usbmux())
    try:
        async with SpringBoardServicesService(ld) as sb:
            return await sb.get_icon_state(format_version="2")
    finally:
        await _maybe(ld.close())


async def _write(state: list[Any], read_state: list[Any] | None = None) -> dict[str, Any]:
    """Guarda uma cópia do layout atual, grava `state` e confere. Com `read_state`, recusa se o
    iPhone mudou desde aquela leitura."""
    current = await _read_state()
    if read_state is not None and _all_apps(current) != _all_apps(read_state):
        raise DeviceError("O iPhone mudou desde a leitura (apps instalados, removidos ou widgets alterados). Clique em Ler iPhone de novo.")
    BACKUPS.mkdir(parents=True, exist_ok=True)
    name = time.strftime("%Y-%m-%d_%H-%M-%S") + ".plist"
    (BACKUPS / name).write_bytes(plistlib.dumps(current, fmt=plistlib.FMT_BINARY))
    await _send_state(state)
    await asyncio.sleep(1.5)
    after = await _read_state()
    return {"ok": True, "backup": name, "pages": len(state) - 1, **_report(state, after)}


def apply(layout: dict[str, Any]) -> dict[str, Any]:
    if not AVAILABLE:
        raise DeviceError("Instale o pymobiledevice3 para aplicar no iPhone.")
    if not LAST_READ.exists():
        raise DeviceError("Leia o iPhone antes de aplicar.")
    with BUSY:
        last = plistlib.loads(LAST_READ.read_bytes())
        grid = last["meta"].get("grid") or {}
        state = to_icon_state(layout, last["raw"], grid.get("folderCols", 3) * grid.get("folderRows", 3))
        missing = _all_apps(last["state"]) - _all_apps(state)
        if missing:
            raise DeviceError(f"O rascunho não tem {len(missing)} item(ns) que estão no iPhone. Clique em Ler iPhone de novo.")
        return run(_write(state, last["state"]))


def backups() -> list[dict[str, Any]]:
    if not BACKUPS.exists():
        return []
    return [{"name": p.name, "size": p.stat().st_size} for p in sorted(BACKUPS.glob("*.plist"), reverse=True)]


def restore(name: str) -> dict[str, Any]:
    if not AVAILABLE:
        raise DeviceError("Instale o pymobiledevice3 para restaurar.")
    path = BACKUPS / Path(name).name
    if not path.exists():
        raise DeviceError("Backup não encontrado.")
    with BUSY:
        return run(_write(plistlib.loads(path.read_bytes())))
