"""Uso real do iPhone, lido no Mac.

Com "Compartilhar entre dispositivos" ligado no Tempo de Uso, o iPhone manda
para o Mac os eventos de app em foco. Eles ficam no Biome:

    ~/Library/Biome/sync/sync.db                      quais aparelhos sincronizam (DevicePeer)
    ~/Library/Biome/streams/restricted/App.InFocus/   eventos; remote/<aparelho>/ vem de outro aparelho

O macOS só deixa ler essas pastas com Acesso Total ao Disco. Nada é gravado
nelas: o sync.db é copiado para uma pasta temporária antes de abrir, e os
eventos saem do Mac só para a tela local do Swipeless.

Os arquivos de eventos estão no formato SEGB (versão 1 ou 2) e cada registro é
uma mensagem protobuf. Os números de campo não são públicos, então o leitor
descobre pelos dados: o campo de texto com cara de bundle id, o campo double
com cara de data e o campo 0/1 que diz se o app ganhou o foco. Cada registro
passa pelo CRC32 do próprio arquivo.
"""

from __future__ import annotations

import os
import re
import shutil
import sqlite3
import struct
import tempfile
import time
import zlib
from collections import Counter
from pathlib import Path
from typing import Any, Iterator

BIOME = Path.home() / "Library" / "Biome"
SYNC_DB = BIOME / "sync" / "sync.db"
STREAMS = BIOME / "streams" / "restricted"
IN_FOCUS = STREAMS / "App.InFocus"

COCOA_EPOCH = 978307200  # 2001-01-01 em segundos Unix
WINDOW_DAYS = 30
BUNDLE = re.compile(r"^[A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z0-9_-]+){1,8}$")
# apps que não são abertos pela Tela de Início
IGNORED = {"com.apple.springboard", "com.apple.SpringBoard", "com.apple.InCallService",
           "com.apple.Spotlight", "com.apple.lockscreen", "com.apple.CarPlayApp"}


class NeedsAccess(Exception):
    """O macOS bloqueou a leitura. `folders` diz quais pastas faltam liberar (com ~ no lugar da pasta
    pessoal) e `partial` diz se outra pasta do Tempo de Uso já estava liberada: desde o macOS 27.3,
    o Acesso Total ao Disco pode ser dado só para algumas pastas."""

    def __init__(self, message: str, folders: list[str] | None = None, partial: bool = False):
        super().__init__(message)
        self.folders = folders or []
        self.partial = partial


class UsageError(Exception):
    pass


# ------------------------------------------------------------------ SEGB


def _segb1(data: bytes, rel_end: bool) -> list[tuple[float | None, bytes, bool]]:
    """SEGB v1: cabeçalho de 56 bytes ("SEGB" no byte 52); registros de 32 bytes + dados, alinhados em 8."""
    out = []
    end = struct.unpack_from("<i", data, 0)[0]
    end = min(len(data), end if end > 56 else len(data))
    off = 56
    while off + 32 <= end:
        length, state, ts1, _ts2, crc, _ = struct.unpack_from("<iiddIi", data, off)
        if length <= 0 or off + 32 + length > len(data):
            break
        payload = data[off + 32: off + 32 + length]
        if state == 1:
            out.append((ts1, payload, zlib.crc32(payload) == crc))
        off = (off + 32 + length + 7) & ~7
    return out


def _segb2(data: bytes, rel_end: bool) -> list[tuple[float | None, bytes, bool]]:
    """SEGB v2: cabeçalho de 32 bytes, tabela de entradas (fim, estado, data) no fim do arquivo,
    cada registro começa com CRC32 + 4 bytes."""
    _, count, _created = struct.unpack_from("<4sid", data, 0)
    if count <= 0 or count * 16 > len(data) - 32:
        return []
    base = len(data) - count * 16
    entries = [struct.unpack_from("<iid", data, base + 16 * k) for k in range(count)]
    entries.sort(key=lambda e: e[0])
    out, start = [], 32
    for end_off, state, ts in entries:
        end_abs = end_off + 32 if rel_end else end_off
        if end_abs <= start or end_abs > base:
            continue
        rec = data[start:end_abs]
        if len(rec) > 8 and state == 1:
            crc = struct.unpack_from("<I", rec, 0)[0]
            payload = rec[8:]
            out.append((ts, payload, zlib.crc32(payload) == crc))
        start = (end_abs + 3) & ~3
    return out


def segb_records(data: bytes) -> list[tuple[float | None, bytes]]:
    """Registros gravados de um arquivo SEGB. Tenta as leituras possíveis e fica com a que
    passa no CRC; se nenhuma passar, fica com a que tem mais mensagens protobuf válidas."""
    if data[:4] == b"SEGB":
        reader = _segb2
    elif len(data) >= 56 and data[52:56] == b"SEGB":
        reader = _segb1
    else:
        return []
    best: list[tuple[float | None, bytes, bool]] = []
    best_score = (-1, -1)
    for rel in (True, False):
        try:
            recs = reader(data, rel)
        except struct.error:
            continue
        score = (sum(ok for *_, ok in recs), sum(_pb(p) is not None for _, p, _ in recs))
        if score > best_score:
            best, best_score = recs, score
    if best_score[0] > 0:
        return [(ts, p) for ts, p, ok in best if ok]
    return [(ts, p) for ts, p, _ in best if _pb(p) is not None]


# ------------------------------------------------------------------ protobuf


def _varint(b: bytes, i: int) -> tuple[int, int]:
    v = shift = 0
    while True:
        if i >= len(b) or shift > 63:
            raise ValueError
        c = b[i]
        i += 1
        v |= (c & 0x7F) << shift
        if c < 0x80:
            return v, i
        shift += 7


def _pb(b: bytes) -> list[tuple[int, int, Any]] | None:
    out, i = [], 0
    try:
        while i < len(b):
            key, i = _varint(b, i)
            num, wt = key >> 3, key & 7
            if num == 0:
                return None
            if wt == 0:
                v, i = _varint(b, i)
            elif wt == 1:
                if i + 8 > len(b):
                    return None
                v = b[i:i + 8]
                i += 8
            elif wt == 2:
                n, i = _varint(b, i)
                if i + n > len(b):
                    return None
                v = b[i:i + n]
                i += n
            elif wt == 5:
                if i + 4 > len(b):
                    return None
                v = b[i:i + 4]
                i += 4
            else:
                return None
            out.append((num, wt, v))
    except ValueError:
        return None
    return out or None


def _flatten(b: bytes, prefix: str = "", depth: int = 0) -> dict[str, list[Any]]:
    """Campos de uma mensagem, com submensagens como "4.1". Strings, números e doubles."""
    fields: dict[str, list[Any]] = {}
    for num, wt, v in _pb(b) or []:
        key = f"{prefix}{num}"
        if wt == 0:
            fields.setdefault(f"{key}:i", []).append(v)
        elif wt == 1:
            fields.setdefault(f"{key}:d", []).append(struct.unpack("<d", v)[0])
        elif wt == 2:
            try:
                s = v.decode("utf-8")
            except UnicodeDecodeError:
                s = None
            if s is not None and s.isprintable():
                fields.setdefault(f"{key}:s", []).append(s)
            if depth < 2 and _pb(v) is not None:
                for k, vals in _flatten(v, key + ".", depth + 1).items():
                    fields.setdefault(k, []).extend(vals)
    return fields


def _is_cocoa(x: float) -> bool:
    return 5.0e8 < x < 1.3e9  # 2016 a 2042


def _decode_generic(records: list[tuple[float | None, bytes]]) -> list[tuple[float, str, bool, str | None]]:
    """Plano B, se a Apple mudar os números dos campos: descobre bundle id, data e marca pelos dados."""
    flat = [(ts, _flatten(p)) for ts, p in records]
    n = len(flat)
    if not n:
        return []
    bundle_score: Counter[str] = Counter()
    bundle_values: dict[str, set[str]] = {}
    time_score: Counter[str] = Counter()
    int_seen: Counter[str] = Counter()
    not_flag: set[str] = set()
    for _, f in flat:
        for k, vals in f.items():
            if k.endswith(":s") and BUNDLE.match(vals[0]):
                bundle_score[k] += 1
                bundle_values.setdefault(k, set()).add(vals[0])
            elif k.endswith(":d") and _is_cocoa(vals[0]):
                time_score[k] += 1
            elif k.endswith(":i"):
                int_seen[k] += 1
                if vals[0] not in (0, 1):
                    not_flag.add(k)
    if not bundle_score:
        return []
    # o bundle id varia de registro para registro; um nome de tipo fixo ("App.InFocus") não
    top = bundle_score.most_common(1)[0][1]
    bkey = max((k for k, c in bundle_score.items() if c >= top / 2), key=lambda k: len(bundle_values[k]))
    tkey = time_score.most_common(1)[0][0] if time_score else None
    rows = []
    for ts, f in flat:
        b = (f.get(bkey) or [None])[0]
        if not b or not BUNDLE.match(b):
            continue
        t = (f.get(tkey) or [None])[0] if tkey else None
        t = t if t is not None and _is_cocoa(t) else ts
        if t is None or not _is_cocoa(t):
            continue
        rows.append((t, b, f))
    rows.sort(key=lambda r: r[0])

    # o campo "ganhou o foco" é 0/1 (ou some quando é falso) e alterna: abre A, sai de A
    def flag(f, key):
        return bool((f.get(key) or [0])[0])

    def alternation(key):
        return sum(1 for (_, b1, f1), (_, b2, f2) in zip(rows, rows[1:]) if b1 == b2 and flag(f1, key) and not flag(f2, key))

    candidates = [k for k in int_seen if k not in not_flag]
    fkey = max(candidates, key=alternation, default=None)
    if fkey is not None and alternation(fkey) == 0:
        fkey = None
    return [(t + COCOA_EPOCH, b, flag(f, fkey) if fkey else True, None) for t, b, f in rows]


# Formato visto no iOS 27 (App.InFocus remoto): 6 = bundle id, 4 = data (double Cocoa),
# 3 = 1 ganhou o foco / 0 perdeu, 1 = transação do SpringBoard com o motivo
# ("…, com.apple.SpringBoard.transitionReason.homescreen"), 14 = para onde foi ao perder o foco.
# No mesmo arquivo há registros de controle da sincronização (5 = "biomesyncd"…), que não são foco.
REASON = re.compile(r"transitionReason\.([A-Za-z]+)")


def decode_focus(records: list[tuple[float | None, bytes]]) -> list[tuple[float, str, bool, str | None]]:
    """(data Unix, bundle id, ganhou o foco?, motivo) de cada registro de App.InFocus."""
    out = []
    for _ts, p in records:
        fields = {(num, wt): v for num, wt, v in reversed(_pb(p) or [])}
        b, t, flag = fields.get((6, 2)), fields.get((4, 1)), fields.get((3, 0))
        if b is None or t is None or flag not in (0, 1):
            continue
        try:
            bundle = b.decode("utf-8")
        except UnicodeDecodeError:
            continue
        when = struct.unpack("<d", t)[0]
        if not BUNDLE.match(bundle) or not _is_cocoa(when):
            continue
        reason = None
        if (1, 2) in fields:
            m = REASON.search(fields[(1, 2)].decode("utf-8", "replace"))
            reason = m.group(1) if m else None
        out.append((when + COCOA_EPOCH, bundle, bool(flag), reason))
    if len(out) < max(10, len(records) // 50):  # quase nada bateu: formato diferente
        return _decode_generic(records)
    out.sort(key=lambda e: e[0])
    return out


# ------------------------------------------------------------------ aparelhos


def _copy_db() -> Path:
    tmp = Path(tempfile.mkdtemp(prefix="swipeless-biome-"))
    for suffix in ("", "-wal", "-shm"):
        src = SYNC_DB.with_name(SYNC_DB.name + suffix)
        if src.exists():
            shutil.copy2(src, tmp / src.name)
    return tmp


def devices() -> dict[str, dict[str, Any]]:
    """Aparelhos que sincronizam com este Mac, sem Macs/Watch (plataformas 3 a 8)."""
    if not SYNC_DB.exists():
        return {}
    tmp = _copy_db()
    try:
        con = sqlite3.connect(tmp / SYNC_DB.name)
        try:
            cols = [r[1] for r in con.execute("PRAGMA table_info('DevicePeer')")]
            if "device_identifier" not in cols:
                return {}
            want = [c for c in ("device_identifier", "name", "model", "platform", "me", "last_sync_date") if c in cols]
            rows = con.execute(f"SELECT {', '.join(want)} FROM DevicePeer").fetchall()
        finally:
            con.close()
    except sqlite3.DatabaseError:
        return {}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    out = {}
    for row in rows:
        d = dict(zip(want, row))
        if isinstance(d.get("platform"), int) and 3 <= d["platform"] <= 8:
            continue
        out[str(d["device_identifier"])] = {k: v for k, v in d.items() if isinstance(v, (str, int, float))}
    return out


def _stream_dirs() -> list[tuple[str, Path]]:
    remote = IN_FOCUS / "remote"
    if not remote.is_dir():
        return []
    return [(p.name, p) for p in sorted(remote.iterdir()) if p.is_dir()]


def _raise(err: OSError) -> None:
    raise err


def _files(folder: Path) -> Iterator[Path]:
    # os.walk em vez de rglob: o rglob pula em silêncio as subpastas sem permissão, e aí o uso
    # sumiria sem aviso. Assim a falta de permissão chega até read() e vira um pedido de acesso.
    for root, _dirs, names in os.walk(folder, onerror=_raise):
        for name in names:
            p = Path(root, name)
            if not name.startswith(".") and p.is_file() and p.stat().st_size >= 32:
                yield p


# ------------------------------------------------------------------ leitura


def _tilde(path: Path) -> str:
    try:
        return "~/" + str(path.relative_to(Path.home()))
    except ValueError:
        return str(path)


def blocked_folders() -> tuple[list[Path], bool]:
    """(pastas que o macOS não deixa ler, alguma outra pasta do Tempo de Uso está liberada?).

    O Swipeless lê duas pastas do Biome: a dos eventos e a da lista de aparelhos. Com o Acesso
    Total ao Disco dado só para algumas pastas (macOS 27.3), uma pode abrir e a outra não."""
    blocked, readable = [], False
    for folder in (STREAMS, SYNC_DB.parent):
        try:
            os.listdir(folder)
            readable = True
        except PermissionError:
            blocked.append(folder)
        except OSError:
            pass  # ainda não existe: o Mac nunca sincronizou
    return blocked, readable


def check_access() -> bool:
    return not blocked_folders()[0]


def _needs_access(blocked: list[Path], partial: bool) -> NeedsAccess:
    if partial:
        names = ", ".join(_tilde(p) for p in blocked)
        message = f"O macOS liberou só parte do Tempo de Uso. Falta liberar: {names}."
    else:
        message = "O macOS não deixa ler o Tempo de Uso sem Acesso Total ao Disco."
    return NeedsAccess(message, [_tilde(p) for p in blocked], partial)


def _folder_events(folder: Path) -> list[tuple[float, str, bool, str | None]]:
    recs: list[tuple[float | None, bytes]] = []
    for f in _files(folder):
        try:
            recs.extend(segb_records(f.read_bytes()))
        except PermissionError:
            raise
        except OSError:
            continue
    return decode_focus(recs)


def read(build: str | None = None, window_days: int = WINDOW_DAYS) -> dict[str, Any]:
    """Aberturas do iPhone nos últimos `window_days` dias.

    `build` é o build do iOS do iPhone conectado (ex.: "24B156"). O DevicePeer guarda o build de
    cada aparelho na coluna `model`, e é assim que achamos o iPhone certo. Um mesmo iPhone pode
    aparecer com mais de um identificador (ele troca, por exemplo, depois de restaurar): pastas do
    mesmo build com períodos que não se sobrepõem são juntadas.
    """
    blocked, partial = blocked_folders()
    if blocked:
        raise _needs_access(blocked, partial)
    try:
        return _read(build, window_days)
    except PermissionError as e:
        # uma subpasta ou arquivo ficou de fora do que foi liberado
        raise _needs_access([_folder_of(e.filename)], True) from e


def _folder_of(filename: str | None) -> Path:
    """A pasta a liberar para um caminho bloqueado (um arquivo vira a pasta onde ele está)."""
    if not filename:
        return BIOME
    path = Path(filename)
    try:
        return path if path.is_dir() else path.parent
    except OSError:
        return path.parent


def _read(build: str | None, window_days: int) -> dict[str, Any]:
    peers = {k.lower(): v for k, v in devices().items()}
    since = time.time() - window_days * 86400
    found = []
    for ident, folder in _stream_dirs():
        peer = peers.get(ident.lower())
        if peers and peer is None:
            continue  # Mac, Watch ou aparelho desconhecido
        events = [e for e in _folder_events(folder) if e[0] >= since]
        if events:
            found.append({"id": ident, "peer": peer or {}, "events": events, "start": events[0][0], "end": events[-1][0]})
    if not found:
        raise UsageError(
            "Não achei uso recente do iPhone neste Mac. No iPhone, abra Ajustes → Tempo de Uso e ligue "
            "Compartilhar entre dispositivos (mesma conta Apple do Mac). O uso aparece depois da próxima sincronização.")
    same = [d for d in found if build and d["peer"].get("model") == build]
    pool = same or found
    main = max(pool, key=lambda d: d["end"])
    model = main["peer"].get("model")
    group = [main]
    for d in sorted(pool, key=lambda d: d["end"], reverse=True):
        if d is main or (model and d["peer"].get("model") != model):
            continue
        if all(d["end"] <= g["start"] + 3600 or d["start"] >= g["end"] - 3600 for g in group):
            group.append(d)
    events = sorted((e for d in group for e in d["events"]), key=lambda e: e[0])
    gains = [e for e in events if e[2] and e[1] not in IGNORED]
    has_reason = any(e[3] for e in gains)
    # para estimar swipes só contam as aberturas feitas pela Tela de Início (inclui Dock e pastas)
    opens = [e[1] for e in gains if e[3] == "homescreen"] if has_reason else [e[1] for e in gains]
    first, last = events[0][0], events[-1][0]
    return {
        "ok": True,
        "device": {"name": main["peer"].get("name") or "iPhone", "build": model, "matched": bool(same), "ids": len(group)},
        "from": int(first), "to": int(last), "now": int(time.time()),
        "days": max(1, round((last - first) / 86400)),
        "opens": len(opens),
        "allOpens": len(gains),
        "onlyHomeScreen": has_reason,
        "events": opens,
        "counts": dict(Counter(opens).most_common()),
    }
