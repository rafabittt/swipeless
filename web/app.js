import {
  GRID, CELLS, setGrid, conform, clone, kindOf, nameOf, sizeOf, locate, moveItem, placeGroup, createFolderFrom,
  dissolveFolder, renameFolder, renamePage, addPage, deletePage, movePage, sortAZ, sortByColor, unfoldAll, flowInto,
  foldersByType, optimize, swipeCost, folderOpens, usageCounts, pageMap, diffCount, hexToHsl,
} from "./engine.js";
import { buildDemo } from "./demo.js";
import { INTENT_LABELS, understand } from "./intents.js";
import { $, $$, esc } from "./util.js";

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const SPRING = "cubic-bezier(0.22, 1.2, 0.36, 1)";
const STORE = "swipeless:v1";

// ---------------------------------------------------------------- estado

const S = {
  items: {}, layout: null, initial: null, events: [], device: null,
  mode: "preserve",
  undo: [], redo: [],
  selection: new Set(),
  openFolder: null,
  server: false, serverRev: 0, app: false,
  shown: { initial: 0, current: 0 },
};

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (saved?.layout && saved?.items) {
      setGrid(saved.device?.grid);
      // rascunhos da área antiga "Só na Biblioteca de Apps": os apps voltam para a última página
      for (const L of [saved.layout, saved.initial]) {
        if (L?.library?.length) flowInto(L, saved.items, L.library, L.pages.length - 1, 0);
        if (L) delete L.library;
      }
      const untouched = JSON.stringify(saved.layout) === JSON.stringify(saved.initial);
      saved.layout = conform(saved.layout, saved.items);
      saved.initial = untouched ? clone(saved.layout) : conform(saved.initial, saved.items);
      return Object.assign(S, saved);
    }
  } catch {}
  return Object.assign(S, demoState());
}

function demoState() {
  setGrid(IPHONE_GRID);
  return fresh(buildDemo());
}

// ---------------------------------------------------------------- aparelho

// Tela em pontos e raio dos cantos, dos perfis de aparelho do Xcode. O iPhone Duo tem duas
// telas: a de fora (466×678, dobradiça à esquerda, cantos de 8 pt desse lado) e a de
// dentro, que abre como um livro: deitada, 951×669, com a dobra vertical no meio (o perfil
// do Xcode guarda 669×951 porque descreve o painel em pé). A grade (colunas, linhas, Dock,
// pasta) vem das métricas que o próprio aparelho informa na leitura.
const DUO = "iPhone19,4";
const IPHONE_GRID = { cols: 4, rows: 6, dock: 4, folderCols: 3, folderRows: 3, w: 402, h: 874, icon: 64 };
// Para ver na demonstração. A grade do Duo é estimada pelo tamanho da tela com o
// espaçamento do iPhone (ícones a cada ~93 × 100 pt); a real vem do aparelho ao ler.
const DEMO_MODELS = [
  { key: "iphone", label: "iPhone 17 Pro", model: "iPhone18,1", grid: IPHONE_GRID },
  { key: "duo-closed", label: "iPhone Duo fechado", model: DUO, grid: { ...IPHONE_GRID, rows: 4, w: 466, h: 678, estimated: true } },
  // Aberto: cada metade tem a largura do Duo fechado, então 4 colunas de cada lado da dobra.
  { key: "duo-open", label: "iPhone Duo aberto", model: DUO, grid: { ...IPHONE_GRID, cols: 8, rows: 4, w: 951, h: 669, estimated: true } },
];

function shapeOf(dev = {}) {
  const g = dev.grid || IPHONE_GRID;
  const w = g.w || 402, h = g.h || 874;
  const id = dev.modelId || dev.model || "";
  if (id === DUO) return w < 560 ? { w, h, r: 59, rh: 8, kind: "duo-closed", island: true } : { w, h, r: 55, kind: "duo-open", island: false };
  if (/^iPad/.test(id) || Math.min(w, h) >= 700) return { w, h, r: 18, kind: "ipad", island: false };
  return { w, h, r: Math.round(w * 0.154), kind: "phone", island: true }; // 62 pt no iPhone 17 Pro
}

// Medidas da Tela de Início em pontos, conferidas num print do iPhone 17 Pro (402×874):
// ícone 64, primeiro ícone a 30 da borda, linhas a cada ~100, Dock de 101 a 17,5 da borda.
function applyDevice() {
  const dev = S.device || {};
  const g = setGrid(dev.grid || IPHONE_GRID);
  const sh = shapeOf(dev);
  const icon = dev.grid?.icon || 64;
  const s = Math.min(0.62, 560 / sh.h);
  const pitchX = (sh.w - 60 - icon) / Math.max(1, g.cols - 1);
  const dockH = icon + 37, dockInset = 17.5, top = 90.4, label = 19;
  const dockTop = sh.h - dockInset - dockH;
  const pitchY = Math.max(icon + label + 6, (dockTop - 78.5 - top - icon - label) / Math.max(1, g.rows - 1));
  const fc = g.folderCols;
  const px = (pt) => `${(pt * s).toFixed(2)}px`;
  const vars = {
    "--s": s.toFixed(3), "--sw": px(sh.w), "--sh": px(sh.h), "--sr": px(sh.r), "--sr-h": px(sh.rh ?? sh.r), "--bezel": px(14),
    "--cols": g.cols, "--rows": g.rows, "--fcols": fc,
    "--icon": px(icon), "--ir": px(icon * 0.225), "--cell-w": px(pitchX), "--cell-h": px(pitchY), "--grid-top": px(top),
    "--label-font": `${Math.max(8.5, 12 * s).toFixed(2)}px`, "--label-gap": `${Math.max(2.5, 5 * s).toFixed(2)}px`,
    "--mini": px((icon * 0.63) / fc), "--mini-gap": px((icon * 0.117) / Math.max(1, fc - 1)), "--mini-r": px((icon * 0.63) / fc * 0.26), "--wr": px(icon * 0.34),
    "--dock-inset": px(dockInset), "--dock-h": px(dockH), "--dock-r": px(dockH * 0.4), "--dock-pad": px(19), "--dock-gap": px(24), "--dots-y": px(dockInset + dockH + 33.5),
    "--status-h": px(59), "--status-font": px(17), "--island-w": px(125), "--island-h": px(37), "--island-top": px(11),
  };
  const root = document.documentElement.style;
  for (const [k, v] of Object.entries(vars)) root.setProperty(k, String(v));
  const body = document.body.classList;
  body.toggle("duo-closed", sh.kind === "duo-closed");
  body.toggle("duo-open", sh.kind === "duo-open");
  body.toggle("no-island", !sh.island);
}

function setDemoModel(key) {
  const m = DEMO_MODELS.find((x) => x.key === key);
  if (!m || !S.device?.demo) return;
  S.device = { ...S.device, model: m.label, modelId: m.model, grid: m.grid };
  setGrid(m.grid);
  const untouched = JSON.stringify(S.layout) === JSON.stringify(S.initial);
  S.layout = conform(S.layout, S.items);
  S.initial = untouched ? clone(S.layout) : conform(S.initial, S.items);
  S.undo = []; S.redo = []; S.selection.clear();
  persist();
  render({ stagger: true });
}

function fresh(src) {
  return { items: src.items, layout: clone(src.layout), initial: clone(src.layout), events: src.events ?? [], device: src.device, usageSource: src.usageSource ?? null };
}

function persist() {
  const { items, layout, initial, events, device, mode, usageSource } = S;
  try { localStorage.setItem(STORE, JSON.stringify({ items, layout, initial, events, device, mode, usageSource })); } catch {}
}

// push: false quando o layout veio do servidor (devolver o eco mudaria o rev, e o próximo
// pedido do agente voltaria com 409 sem ninguém ter mexido).
function commit(next, { push = true, ...opts } = {}) {
  if (JSON.stringify(next) === JSON.stringify(S.layout)) return render(opts);
  S.undo.push(S.layout);
  if (S.undo.length > 300) S.undo.shift();
  S.redo = [];
  S.layout = next;
  for (const id of [...S.selection]) if (!locate(next, id)) S.selection.delete(id);
  if (S.openFolder && !next.folders[S.openFolder]) closeFolder();
  persist();
  render(opts);
  if (opts.label) toast(opts.label, { undo: true });
  if (push) pushDraft();
}

function undo() {
  if (!S.undo.length) return;
  S.redo.push(S.layout);
  S.layout = S.undo.pop();
  afterHistory("Desfeito");
}
function redo() {
  if (!S.redo.length) return;
  S.undo.push(S.layout);
  S.layout = S.redo.pop();
  afterHistory("Refeito");
}
function afterHistory(msg) {
  for (const id of [...S.selection]) if (!locate(S.layout, id)) S.selection.delete(id);
  if (S.openFolder && !S.layout.folders[S.openFolder]) closeFolder();
  persist();
  render({ stagger: true });
  toast(msg);
  pushDraft();
}

// ---------------------------------------------------------------- ícones

function isLight(hex) {
  const [, , l] = hexToHsl(hex || "#888888");
  return l > 0.78;
}

function iconInner(id) {
  const it = S.items[id] || {};
  const g = it.glyph ?? (it.name || "?").slice(0, 1);
  const glyph = `<span class="glyph${g.length > 1 ? " long" : ""}">${esc(g)}</span>`;
  // sem o ícone (offline, app fora da loja), cai para o glifo
  if (it.icon) return `<img src="${esc(it.icon)}" alt="" draggable="false" onerror="this.insertAdjacentHTML('afterend', this.dataset.fallback); this.remove()" data-fallback="${esc(glyph)}">`;
  return glyph;
}

function miniIcon(id, cls = "mini") {
  const it = S.items[id] || {};
  if (it.icon) return `<span class="${cls}" style="background:${it.color || "#666"}"><img src="${esc(it.icon)}" alt="" draggable="false" onerror="this.remove()"></span>`;
  return `<span class="${cls}" style="background:${it.color || "#666"}"></span>`;
}

function widgetBody(it) {
  if (it.style === "weather")
    return `<div class="wbody weather"><div><div class="w-city">São Paulo</div><div class="w-temp">24°</div></div><div class="w-cond">☀︎ Ensolarado<br>Máx 28° · Mín 17°</div></div>`;
  if (it.style === "agenda")
    return `<div class="wbody agenda"><div class="a-day">Segunda, 8 dez</div><div class="a-ev"><i></i><span>Design review<small>10:00 – 11:00</small></span></div><div class="a-ev"><i></i><span>Almoço com o time<small>12:30</small></span></div></div>`;
  const icon = it.icon ? `<img class="w-icon" src="${esc(it.icon)}" alt="" draggable="false" onerror="this.remove()">` : "";
  return `<div class="wbody generic">${icon}<div class="w-city">${esc(it.name)}</div></div>`;
}

// O lugar em palavras, para quem ouve a tela: "página 1, linha 2, coluna 3".
function placeName({ kind, p, i }) {
  if (kind === "cell") return `página ${p + 1}, linha ${Math.floor(i / GRID.cols) + 1}, coluna ${(i % GRID.cols) + 1}`;
  return kind === "dock" ? `Dock, posição ${i + 1}` : "Banco de Apps";
}

function tileHTML(id, where, { flip = true, style = "", extra = "" } = {}) {
  const L = S.layout;
  const kind = kindOf(L, S.items, id);
  const sel = S.selection.has(id) ? " selected" : "";
  const flipAttr = flip ? ` data-flip="${esc(id)}"` : "";
  const attrs = `data-id="${esc(id)}" data-where="${where.kind}"${where.p != null ? ` data-p="${where.p}"` : ""}${where.i != null ? ` data-i="${where.i}"` : ""}${where.fid ? ` data-fid="${esc(where.fid)}"` : ""}${flipAttr}`;
  const name = esc(nameOf(L, S.items, id));
  const what = kind === "folder" ? `, pasta com ${L.folders[id].apps.length} ${L.folders[id].apps.length === 1 ? "app" : "apps"}` : kind === "widget" ? ", widget" : "";
  // dentro da pasta só o × é um botão; fora dela, um Tab por página e as setas andam nela
  const access = where.kind === "folder" ? "" : ` role="button" tabindex="-1" aria-pressed="${!!sel}" aria-label="${name}${what}, ${placeName(where)}"`;
  if (kind === "folder") {
    const minis = L.folders[id].apps.slice(0, GRID.folderPage).map((a) => miniIcon(a)).join("");
    return `<div class="tile folder${sel}" ${attrs}${access} style="${style}" title="${name} · clique duas vezes para abrir"><div class="icon">${minis}</div><span class="label">${name}</span>${extra}</div>`;
  }
  if (kind === "widget") {
    return `<div class="tile widget${sel}" ${attrs}${access} style="${style}" title="Widget ${name}">${widgetBody(S.items[id])}<span class="label">${name}</span>${extra}</div>`;
  }
  const it = S.items[id] || {};
  const light = isLight(it.color) ? " light" : "";
  return `<div class="tile app${sel}" ${attrs}${access} style="${style}" title="${name}"><div class="icon${light}" style="background:${it.color || (it.icon ? "#333" : "#555")}">${iconInner(id)}</div><span class="label">${it.offloaded ? "☁︎ " : ""}${name}</span>${extra}</div>`;
}

// ---------------------------------------------------------------- render

function render(opts = {}) {
  const before = snapshot();
  const focus = focusedPlace();
  applyDevice();
  renderCanvas();
  renderBank();
  renderSelection();
  if (S.openFolder) renderFolder();
  renderPanel();
  renderButtons();
  restoreFocus(opts.focus ?? focus);
  playFlip(before, opts);
}

function renderCanvas() {
  const L = S.layout;
  const html = L.pages.map((page, p) => {
    const tiles = page.cells.map((id, i) => {
      if (!id) return "";
      const [w, h] = sizeOf(L, S.items, id);
      const c = i % GRID.cols, r = Math.floor(i / GRID.cols);
      return tileHTML(id, { kind: "cell", p, i }, { style: `grid-column:${c + 1} / span ${w};grid-row:${r + 1} / span ${h}` });
    }).join("");
    const taken = new Set();
    page.cells.forEach((id, i) => {
      if (!id) return;
      const [w, h] = sizeOf(L, S.items, id);
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) taken.add(i + r * GRID.cols + c);
    });
    const cells = Array.from({ length: CELLS }, (_, i) => `<div class="cell${S.selection.size ? " armed" : ""}" data-drop="cell" data-p="${p}" data-i="${i}"${taken.has(i) ? "" : ` role="button" tabindex="-1" aria-label="Vazio, ${placeName({ kind: "cell", p, i })}"`}></div>`).join("");
    const dockTiles = L.dock.map((id, i) => tileHTML(id, { kind: "dock", i }, { flip: p === 0 })).join("");
    const dockEmpty = Array.from({ length: Math.max(0, GRID.dock - L.dock.length) }, (_, k) => `<div class="dock-slot" data-drop="dock" data-i="${L.dock.length + k}" role="button" tabindex="-1" aria-label="Vazio, ${placeName({ kind: "dock", i: L.dock.length + k })}"></div>`).join("");
    const dots = L.pages.map((_, k) => `<i class="${k === p ? "on" : ""}"></i>`).join("");
    return `
      <div class="page" data-flip="page:${esc(page.id)}" data-page="${p}">
        <div class="page-head">
          <span class="page-num">${String(p + 1).padStart(2, "0")}</span>
          <button class="page-name" type="button" data-act="rename-page" data-p="${p}" title="Renomear página">${esc(page.name)}</button>
          <div class="page-tools">
            <button type="button" data-act="page-left" data-p="${p}" title="Mover para a esquerda" aria-label="Mover ${esc(page.name)} para a esquerda" ${p === 0 ? "disabled" : ""}>←</button>
            <button type="button" data-act="page-right" data-p="${p}" title="Mover para a direita" aria-label="Mover ${esc(page.name)} para a direita" ${p === L.pages.length - 1 ? "disabled" : ""}>→</button>
            <button type="button" data-act="page-del" data-p="${p}" title="Apagar página (itens vão para o banco)" aria-label="Apagar ${esc(page.name)}">✕</button>
          </div>
        </div>
        <div class="phone"><div class="screen">
          <div class="status"><span class="time">9:41</span><span class="island"></span><span class="sig"><span class="bars"><b></b><b></b><b></b><b></b></span><i></i></span></div>
          <div class="cells">${cells}</div>
          <div class="grid">${tiles}</div>
          <div class="page-dots">${dots}</div>
          <div class="dock" data-drop="dock">${dockTiles}${dockEmpty}</div>
        </div></div>
      </div>`;
  }).join("");
  $("#canvas").innerHTML = html + `<button class="add-page" type="button" data-act="add-page"><b>+</b>Nova página</button>`;
}

function renderBank() {
  const L = S.layout;
  const grid = $("#bankGrid");
  grid.innerHTML = L.bank.length
    ? L.bank.map((id, i) => tileHTML(id, { kind: "bank", i })).join("")
    : "";
  $("#bank").classList.toggle("empty", !L.bank.length);
  $("#bankHint").textContent = L.bank.length
    ? "O Aplicar só libera com o banco vazio."
    : "Vazio. Arraste apps para cá enquanto decide onde vão.";
  const count = $("#bankCount");
  count.textContent = L.bank.length;
  count.classList.toggle("full", L.bank.length > 0);
  $("#bank").classList.toggle("armed", S.selection.size > 0);
}

function renderButtons() {
  $("#undoBtn").disabled = !S.undo.length;
  $("#redoBtn").disabled = !S.redo.length;
  $("#resetBtn").disabled = JSON.stringify(S.layout) === JSON.stringify(S.initial);
  const apply = $("#applyBtn"), demo = !!S.device?.demo;
  const nothing = !diffCount(S.initial, S.layout);
  apply.disabled = nothing;
  apply.title = nothing ? "Nada mudou ainda" : "";
  apply.textContent = demo ? "Ver o que mudaria" : "Aplicar no iPhone";
  apply.classList.toggle("accent", !demo);
  apply.classList.toggle("ghost", demo);
  $$("#modeSeg button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === S.mode)));
  $("#modeDesc").textContent = S.mode === "preserve"
    ? "Mantém os apps de cada página juntos. Reordena as páginas e leva os mais usados para baixo, onde o polegar alcança."
    : "Move qualquer app para qualquer página e junta páginas. Os mais usados vão para a página 1; widgets ficam por último.";
  $("#optimizeBtn").disabled = !S.events.length;
  const dev = S.device || {};
  const pill = $("#devicePill");
  pill.classList.toggle("demo", !!dev.demo);
  pill.classList.toggle("live", !dev.demo && !!dev.name);
  $("#deviceLabel").textContent = dev.demo ? `${dev.model} · demonstração` : dev.name ? `${dev.name} · iOS ${dev.ios}` : "Nenhum aparelho";
}

function renderSelection() {
  const bar = $("#selectionBar");
  const n = S.selection.size;
  bar.hidden = n === 0;
  if (n) $("#selectionText").innerHTML = `<b>${n}</b> ${n === 1 ? "item" : "itens"} na mão · clique onde devem ir`;
  updateCarry();
}

// ---------------------------------------------------------------- painel

// Guardar apps em pastas baixa os swipes, mas cada abertura passa a pedir um toque a mais.
function extraFolderOpens() {
  return Math.max(0, folderOpens(S.layout, S.events) - folderOpens(S.initial, S.events));
}
const folderWarning = (n) => n === 1
  ? "1 abertura agora pede abrir uma pasta."
  : `${n.toLocaleString("pt-BR")} aberturas agora pedem abrir uma pasta.`;

function renderPanel() {
  const ev = S.events;
  const init = swipeCost(S.initial, ev);
  const cur = swipeCost(S.layout, ev);
  const max = Math.max(init ?? 0, cur ?? 0, 1);
  $("#barInitial").style.height = init == null ? "0" : `${Math.max(4, (init / max) * 100)}%`;
  $("#barCurrent").style.height = cur == null ? "0" : `${Math.max(4, (cur / max) * 100)}%`;
  tween("#numInitial", "initial", init);
  tween("#numCurrent", "current", cur);
  const d = $("#delta");
  d.className = "delta";
  if (!ev.length) { d.classList.add("muted"); d.textContent = "Sem dados de uso. Importe o uso para estimar."; }
  else if (cur == null) { d.classList.add("muted"); d.textContent = "Tire do banco os apps que você usa para estimar."; }
  else if (cur <= init && extraFolderOpens()) {
    d.classList.add("muted");
    d.textContent = `${cur < init ? "Menos páginas para passar" : "Mesmo número de swipes do início"}, mas ${folderWarning(extraFolderOpens())}`;
  }
  else if (init === cur) { d.classList.add("muted"); d.textContent = "Mesmo número de swipes do início"; }
  else {
    let pct = Math.round((1 - cur / init) * 100);
    if (cur > 0 && pct === 100) pct = 99;
    const less = cur < init, amount = pct === 0 ? "Menos de 1%" : `${Math.abs(pct)}%`;
    d.classList.add(less ? "good" : "bad");
    d.textContent = init === 0 ? "Mais swipes do que no início" : `${amount} ${less ? "menos" : "mais"} swipes estimados`;
  }
  $("#usageRange").textContent = ev.length ? `${ev.length.toLocaleString("pt-BR")} aberturas` : "sem dados";
  renderSync();

  const list = $("#topApps");
  if (!ev.length) {
    list.innerHTML = `<li><button class="btn ghost small" type="button" data-act="import-usage">Importar uso (.json)</button></li>`;
    return;
  }
  const counts = [...usageCounts(ev)].filter(([id]) => S.items[id]).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const where = pageMap(S.layout);
  list.innerHTML = counts.map(([id, n], k) => {
    const it = S.items[id];
    const w = where.get(id);
    const label = w === -1 ? "Dock" : w === "bank" ? "banco" : w == null ? "–" : `pág. ${w + 1}`;
    const inner = it.icon ? `<img src="${esc(it.icon)}" alt="">` : esc(it.glyph ?? it.name[0]);
    return `<li><span class="rank">${k + 1}</span><span class="ti${!it.icon && isLight(it.color) ? " light" : ""}" style="background:${it.color || "#555"}">${inner}</span><span class="tn">${esc(it.name)}</span><span class="tw">${label}</span><span class="tc">${n.toLocaleString("pt-BR")}</span></li>`;
  }).join("");
}

// ---------------------------------------------------------------- uso real do iPhone (Tempo de Uso no Mac)

const dayFmt = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" });
const timeFmt = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

function renderSync() {
  const src = S.usageSource, meta = $("#syncMeta");
  $("#syncBtn").hidden = !!S.device?.demo;
  if (S.device?.demo) {
    meta.textContent = "Uso simulado, só para experimentar. Leia o seu iPhone para usar o uso real.";
    return;
  }
  if (!src) {
    meta.innerHTML = S.events.length
      ? `Uso importado de um arquivo. Sincronize para usar o uso real.`
      : `Usa o Tempo de Uso que o iPhone manda para este Mac. Nada sai do seu Mac.`;
    return;
  }
  const from = dayFmt.format(src.from * 1000), to = dayFmt.format(src.to * 1000);
  const scope = src.homeOnly ? `<br>Conta só o que você abre pela Tela de Início (${S.events.length.toLocaleString("pt-BR")} de ${src.all.toLocaleString("pt-BR")} aberturas).` : "";
  meta.innerHTML = `<span class="dot-ok"></span><b>${esc(src.name)}</b> · sincronizado às ${timeFmt.format(src.at)}<br>Uso de ${from} a ${to} · ${src.days} ${src.days === 1 ? "dia" : "dias"}${scope}`;
}

async function syncUsage() {
  if (!S.server) return showConnectHelp("O servidor local não está rodando.");
  if (S.device?.demo) return toast("Leia o seu iPhone primeiro: o uso real vale para os apps dele");
  const btn = $("#syncBtn");
  btn.disabled = true;
  btn.classList.add("busy");
  try {
    const res = await fetch(`/api/usage${S.device?.build ? `?build=${encodeURIComponent(S.device.build)}` : ""}`);
    const data = await res.json().catch(() => ({}));
    if (data.needsAccess) return showUsageAccess(data.host, data.app, data.partial ? data.folders : null);
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    const byBundle = new Map(Object.values(S.items).filter((i) => i.bundleId).map((i) => [i.bundleId, i.id]));
    const events = data.events.map((e) => (S.items[e] ? e : byBundle.get(e))).filter(Boolean);
    if (!events.length) return toast("O uso sincronizado não tem nenhum app deste iPhone");
    S.events = events;
    S.usageSource = { name: S.device?.name || data.device.name, from: data.from, to: data.to, days: data.days, at: Date.now(), homeOnly: data.onlyHomeScreen, all: data.allOpens };
    persist();
    render();
    toast(`${events.length.toLocaleString("pt-BR")} aberturas ${data.onlyHomeScreen ? "pela Tela de Início " : ""}em ${data.days} dias`);
  } catch (err) {
    modal(`<div class="sheet-body"><h3>Não deu para sincronizar</h3><div class="note">${esc(err.message)}</div></div><div class="sheet-actions"><button class="btn primary" data-act="close-modal" type="button">Ok</button></div>`);
  } finally {
    btn.disabled = false;
    btn.classList.remove("busy");
  }
}

// `missing`: pastas que faltam quando o Acesso Total ao Disco foi dado só para algumas (macOS 27.3).
// Desde o macOS 27.3, o link de "Abrir Ajustes" para em Privacidade e Segurança, uma tela antes.
function showUsageAccess(host, inApp = S.app, missing = null) {
  const app = host || "Terminal";
  const partial = Array.isArray(missing) && missing.length > 0;
  const d = modal(`
    <div class="sheet-body">
      <h3>Liberar o Tempo de Uso</h3>
      ${partial
        ? `<p>O <b>${esc(app)}</b> tem Acesso Total ao Disco só para algumas pastas, e o Tempo de Uso fica numa que não foi liberada: ${missing.map((f) => `<code>${esc(f)}</code>`).join(", ")}. O Swipeless só lê: nada é gravado e nada sai do seu Mac.</p>`
        : `<p>O iPhone manda para o Mac quais apps você abre e quando. O macOS só deixa ler isso com <b>Acesso Total ao Disco</b>. O Swipeless só lê: nada é gravado e nada sai do seu Mac.</p>`}
      <ol class="steps">
        <li>Clique em <b>Abrir Ajustes</b>. Se parar em <b>Privacidade e Segurança</b>, role a tela e clique em <b>Acesso Total ao Disco</b>.</li>
        ${partial
          ? `<li>Ache o <b>${esc(app)}</b> na lista e libere todas as pastas, ou inclua a pasta <code>~/Library/Biome</code>.</li>`
          : `<li>Ligue o <b>${esc(app)}</b> na lista (use + se ele não estiver lá).</li>`}
        ${inApp
          ? `<li>Feche o Swipeless (⌘Q) e abra de novo.</li>
             <li>Clique em <b>Sincronizar uso do iPhone</b> de novo.</li>
      </ol>`
          : `${host
          ? `<li>Feche o ${esc(app)} por completo (⌘Q), abra de novo e rode o Swipeless outra vez:</li>`
          : `<li>Abra o Swipeless pelo Terminal, para ele herdar o acesso:</li>`}
      </ol>
      <pre>sh ~/.swipeless/run.sh</pre>
      <ol class="steps" start="4"><li>Clique em <b>Sincronizar uso do iPhone</b> de novo.</li></ol>`}
      <p class="muted">No iPhone, deixe ligado Ajustes → Tempo de Uso → Compartilhar entre dispositivos.</p>
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" type="button" data-act="close-modal">Agora não</button>
      <button class="btn primary" type="button" id="openPrivacy">Abrir Ajustes</button>
    </div>`);
  $("#openPrivacy", d).onclick = () => api("/api/open-privacy", {}).catch(() => toast("Abra Ajustes do Sistema → Privacidade e Segurança → Acesso Total ao Disco"));
}

$("#syncBtn").onclick = syncUsage;

function tween(sel, key, to) {
  const el = $(sel);
  if (to == null) { el.textContent = "–"; S.shown[key] = 0; return; }
  const from = S.shown[key] ?? 0;
  S.shown[key] = to;
  if (reduced || from === to) { el.textContent = to.toLocaleString("pt-BR"); return; }
  const t0 = performance.now(), dur = 700;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.round(from + (to - from) * e).toLocaleString("pt-BR");
    if (k < 1 && S.shown[key] === to) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------------------------------------------------------------- FLIP

let firstPaint = true;
function snapshot() {
  const m = new Map();
  $$("[data-flip]").forEach((el) => m.set(el.dataset.flip, el.getBoundingClientRect()));
  return m;
}

function playFlip(before, { stagger = false, from = null } = {}) {
  if (reduced || firstPaint) { firstPaint = false; return; }
  let k = 0;
  const nodes = $$("[data-flip]").filter((el) => !el.dataset.flip.startsWith("page:"));
  nodes.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left || a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  for (const el of $$("[data-flip]")) {
    const id = el.dataset.flip;
    const a = from?.get(id) ?? before.get(id);
    if (!a) {
      if (!id.startsWith("page:")) el.animate([{ opacity: 0, transform: "scale(0.6)" }, { opacity: 1, transform: "none" }], { duration: 360, easing: SPRING });
      continue;
    }
    const b = el.getBoundingClientRect();
    const dx = a.left - b.left, dy = a.top - b.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    const delay = stagger ? Math.min(nodes.indexOf(el) * 6, 420) : 0;
    const scale = from?.has(id) ? a.width / b.width : 1;
    el.animate(
      [{ transform: `translate(${dx}px, ${dy}px) scale(${scale})` }, { transform: "none" }],
      { duration: stagger ? 640 : 460, delay, easing: SPRING, fill: "backwards" },
    );
    k++;
  }
}

// ---------------------------------------------------------------- toque, arraste, laço

let press = null;   // {id, x, y, el, where, kind:'tile'|'bg'}
let drag = null;    // {ids, ghost, offX, offY, target, hoverEl}
let lasso = null;   // {x0, y0, base:Set}
let pointer = { x: -100, y: -100 };

function whereOf(el) {
  const d = el.dataset;
  return { kind: d.where, p: d.p != null ? +d.p : undefined, i: d.i != null ? +d.i : undefined, fid: d.fid };
}

document.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  if (e.target.closest("button, input, .page-head, dialog .folder-foot, .toast, .selection-bar")) return;
  const tile = e.target.closest(".tile[data-id]");
  if (tile && !tile.closest(".drag-ghost")) {
    press = { kind: "tile", id: tile.dataset.id, x: e.clientX, y: e.clientY, el: tile, where: whereOf(tile), shift: e.shiftKey || e.metaKey };
    return;
  }
  if (e.target.closest(".canvas, .bank, .canvas-wrap")) {
    press = { kind: "bg", x: e.clientX, y: e.clientY, target: e.target, shift: e.shiftKey || e.metaKey };
  }
});

document.addEventListener("pointermove", (e) => {
  pointer = { x: e.clientX, y: e.clientY };
  if (drag) return moveDrag(e);
  if (lasso) return moveLasso(e);
  if (press) {
    const dist = Math.hypot(e.clientX - press.x, e.clientY - press.y);
    if (dist > 5) {
      if (press.kind === "tile") startDrag(e);
      else if (press.target.closest(".canvas-wrap, .bank-grid") && !press.target.closest(".dock")) startLasso(e);
      else press = null;
      return;
    }
  }
  updateCarry();
});

document.addEventListener("pointerup", (e) => {
  if (drag) { endDrag(e); press = null; return; }
  if (lasso) { endLasso(); press = null; return; }
  if (!press) return;
  const p = press;
  press = null;
  if (p.kind === "tile") return clickTile(p);
  clickBackground(p);
});

document.addEventListener("pointercancel", () => { cancelDrag(); press = null; endLasso(); });

let lastClick = { id: null, t: 0 };
function clickTile(p, { focus } = {}) {
  const { id, where } = p;
  if (where.kind === "folder" && !S.selection.size) return; // dentro da pasta: só arrastar
  // duplo clique numa pasta abre (feito à mão: o primeiro clique redesenha a tela)
  const now = performance.now();
  const double = lastClick.id === id && now - lastClick.t < 420;
  lastClick = { id, t: now };
  if (double && S.layout.folders[id]) { lastClick.id = null; return openFolder(id); }
  if (p.shift) {
    S.selection.has(id) ? S.selection.delete(id) : S.selection.add(id);
    return render();
  }
  if (S.selection.size && !S.selection.has(id)) {
    // "clique onde devem ir"
    const ids = orderedSelection();
    let target;
    if (where.kind === "cell") {
      const kind = kindOf(S.layout, S.items, id);
      target = kind === "folder" ? { kind: "folder", fid: id } : { kind: "cell", p: where.p, i: where.i };
    } else if (where.kind === "dock") target = { kind: "dock", i: where.i };
    else if (where.kind === "folder") target = { kind: "folder", fid: where.fid };
    else target = { kind: "bank" };
    return placeSelection(ids, target, { focus });
  }
  if (S.selection.size === 1 && S.selection.has(id)) S.selection.clear();
  else { S.selection.clear(); S.selection.add(id); }
  render();
}

function clickBackground(p, { focus } = {}) {
  const cell = p.target.closest?.(".cell");
  const slot = p.target.closest?.(".dock-slot, .dock");
  if (S.selection.size) {
    const ids = orderedSelection();
    if (cell) return placeSelection(ids, { kind: "cell", p: +cell.dataset.p, i: +cell.dataset.i }, { focus });
    if (slot) return placeSelection(ids, { kind: "dock", i: slot.dataset.i != null ? +slot.dataset.i : S.layout.dock.length }, { focus });
    if (p.target.closest(".bank")) return placeSelection(ids, { kind: "bank" });
    S.selection.clear();
    return render();
  }
}

function placeSelection(ids, target, { focus } = {}) {
  const res = ids.length === 1 && target.kind !== "cell"
    ? moveItem(S.layout, S.items, ids[0], target)
    : placeGroup(S.layout, S.items, ids, target);
  if (!res.ok) { if (res.msg) toast(res.msg); return; }
  S.selection.clear();
  commit(res.layout, { stagger: true, focus, label: res.msg || `${ids.length} ${ids.length === 1 ? "item movido" : "itens movidos"}` });
}

function orderedSelection() {
  const L = S.layout;
  const key = (id) => {
    const l = locate(L, id);
    if (!l) return 9e9;
    if (l.kind === "cell") return l.p * 100 + l.i;
    if (l.kind === "dock") return 90000 + l.i;
    if (l.kind === "bank") return 100000 + l.i;
    return 200000 + l.i;
  };
  return [...S.selection].filter((id) => locate(L, id)).sort((a, b) => key(a) - key(b));
}

// ---- arraste

function startDrag(e) {
  const p = press;
  press = null;
  let ids = [p.id];
  if (S.selection.has(p.id) && S.selection.size > 1) ids = orderedSelection();
  else if (!S.selection.has(p.id)) S.selection.clear();
  const rect = p.el.getBoundingClientRect();
  const ghost = document.createElement("div");
  ghost.className = "drag-ghost";
  const extras = ids.length > 1
    ? ids.slice(1, 3).map((id, k) => `<span class="under u${k + 1}" style="background:${S.items[id]?.color || "#666"}"></span>`).join("") + `<span class="badge">${ids.length}</span>`
    : "";
  ghost.innerHTML = `<div style="position:relative;width:${rect.width}px;height:${rect.height}px;display:flex">${p.el.outerHTML.replace(/ data-flip="[^"]*"/, "").replace(" selected", "")}${extras}</div>`;
  const inner = ghost.firstElementChild.firstElementChild;
  inner.style.width = rect.width + "px";
  inner.style.height = rect.height + "px";
  ($("dialog[open]") ?? document.body).appendChild(ghost);
  drag = { ids, ghost, offX: p.x - rect.left, offY: p.y - rect.top, target: null, hoverEl: null, origin: [] };
  for (const id of ids) $$(`.tile[data-id="${CSS.escape(id)}"]`).forEach((t) => { t.classList.add("origin"); drag.origin.push(t); });
  $("#carry").hidden = true;
  document.body.style.cursor = "grabbing";
  if (!reduced) inner.animate([{ transform: "scale(1)" }, { transform: "scale(1.1) rotate(-2deg)" }], { duration: 220, easing: SPRING, fill: "forwards" });
  moveDrag(e);
}

function moveDrag(e) {
  const { ghost, offX, offY } = drag;
  ghost.style.transform = `translate(${e.clientX - offX}px, ${e.clientY - offY}px)`;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const t = resolveTarget(el, e.altKey, e.clientX, e.clientY);
  if (drag.hoverEl && drag.hoverEl !== t?.el) drag.hoverEl.classList.remove("hover", "merge");
  drag.target = t;
  drag.hoverEl = t?.el ?? null;
  if (t?.el) t.el.classList.add(t.merge ? "merge" : "hover");
}

function resolveTarget(el, alt, x, y) {
  if (!el) return null;
  const L = S.layout;
  const moving = drag.ids;
  const single = moving.length === 1 ? moving[0] : null;
  const movingKind = single ? kindOf(L, S.items, single) : "group";

  const sheet = el.closest("#folderSheet");
  if (sheet && el === sheet) {
    const r = sheet.getBoundingClientRect();
    const outside = x < r.left || x > r.right || y < r.top || y > r.bottom;
    if (outside) return { el: null, target: { kind: "bank" } };
  }
  if (sheet) {
    const t = el.closest(".tile[data-id]");
    return { el: t ?? $(".folder-grid", sheet), target: { kind: "folder", fid: S.openFolder, i: t ? +t.dataset.i : undefined } };
  }
  const tile = el.closest(".tile[data-id]");
  if (tile && !moving.includes(tile.dataset.id)) {
    const w = whereOf(tile);
    const occKind = kindOf(L, S.items, tile.dataset.id);
    if (w.kind === "cell") {
      if (occKind === "folder" && movingKind !== "widget" && movingKind !== "folder")
        return { el: tile, merge: true, target: { kind: "folder", fid: tile.dataset.id }, mergeIntoFolder: true };
      if (alt && occKind === "app" && movingKind === "app")
        return { el: tile, merge: true, target: { kind: "cell", p: w.p, i: w.i }, mergeApps: true };
      return { el: tile, target: { kind: "cell", p: w.p, i: w.i } };
    }
    if (w.kind === "dock") {
      if (occKind === "folder" && movingKind === "app") return { el: tile, merge: true, target: { kind: "folder", fid: tile.dataset.id } };
      return { el: tile, target: { kind: "dock", i: w.i } };
    }
    if (w.kind === "bank") return { el: $("#bank"), target: { kind: "bank" } };
  }
  const cell = el.closest(".cell");
  if (cell) return { el: cell, target: { kind: "cell", p: +cell.dataset.p, i: +cell.dataset.i } };
  const slot = el.closest(".dock-slot");
  if (slot) return { el: slot, target: { kind: "dock", i: +slot.dataset.i, insert: true } };
  const dock = el.closest(".dock");
  if (dock) return { el: dock, target: { kind: "dock", i: L.dock.length, insert: true } };
  if (el.closest("#bank")) return { el: $("#bank"), target: { kind: "bank" } };
  return null;
}

function endDrag() {
  const { ids, ghost, target: t } = drag;
  const ghostRect = ghost.firstElementChild.firstElementChild.getBoundingClientRect();
  cleanupDrag();
  if (!t) return render();
  let res;
  if (ids.length === 1) res = moveItem(S.layout, S.items, ids[0], t.target, { merge: !!t.mergeApps });
  else res = placeGroup(S.layout, S.items, ids, t.target);
  if (!res.ok) {
    render();
    if (res.msg) toast(res.msg);
    $$(`.tile[data-id="${CSS.escape(ids[0])}"]`).forEach((el) => el.classList.add("refuse"));
    return;
  }
  if (ids.length > 1) S.selection.clear();
  const from = new Map([[ids[0], ghostRect]]);
  commit(res.layout, { from, stagger: ids.length > 1, label: res.msg });
}

function cleanupDrag() {
  if (!drag) return;
  drag.ghost.remove();
  drag.hoverEl?.classList.remove("hover", "merge");
  drag.origin.forEach((t) => t.classList.remove("origin"));
  document.body.style.cursor = "";
  drag = null;
}
function cancelDrag() { if (drag) { cleanupDrag(); render(); } }

// ---- laço (selecionar vários)

function startLasso(e) {
  lasso = { x0: press.x, y0: press.y, base: press.shift ? new Set(S.selection) : new Set() };
  press = null;
  $("#marquee").hidden = false;
  moveLasso(e);
}

function moveLasso(e) {
  const x1 = Math.min(lasso.x0, e.clientX), y1 = Math.min(lasso.y0, e.clientY);
  const x2 = Math.max(lasso.x0, e.clientX), y2 = Math.max(lasso.y0, e.clientY);
  Object.assign($("#marquee").style, { left: x1 + "px", top: y1 + "px", width: x2 - x1 + "px", height: y2 - y1 + "px" });
  const sel = new Set(lasso.base);
  $$(".canvas .tile[data-flip], .bank .tile[data-id]").forEach((t) => {
    const r = (t.querySelector(".icon, .wbody") || t).getBoundingClientRect();
    if (r.right > x1 && r.left < x2 && r.bottom > y1 && r.top < y2) sel.add(t.dataset.id);
  });
  $$(".tile[data-id]").forEach((t) => t.classList.toggle("selected", sel.has(t.dataset.id)));
  lasso.sel = sel;
}

function endLasso() {
  if (!lasso) return;
  $("#marquee").hidden = true;
  S.selection = lasso.sel ?? lasso.base;
  lasso = null;
  render();
}

// ---- chip que acompanha o cursor quando há itens "na mão"

function updateCarry() {
  const carry = $("#carry");
  const n = S.selection.size;
  if (!n || drag || lasso || $("dialog[open]")) { carry.hidden = true; return; }
  const overWork = document.elementFromPoint(pointer.x, pointer.y)?.closest(".canvas-wrap, .bank");
  if (!overWork) { carry.hidden = true; return; }
  const ids = [...S.selection].slice(0, 3);
  const key = ids.join("|") + n;
  if (carry.dataset.key !== key) {
    carry.dataset.key = key;
    carry.innerHTML = `<span class="stack">${ids.map((id) => { const it = S.items[id] || {}; return `<span style="background:${it.color || "#8d8a80"}">${it.icon ? `<img src="${esc(it.icon)}" alt="">` : esc(S.layout.folders[id] ? "▦" : it.glyph ?? "")}</span>`; }).join("")}</span>${n === 1 ? "Clique onde vai" : `${n} itens · clique onde vão`}`;
  }
  carry.hidden = false;
  carry.style.transform = `translate(${pointer.x + 16}px, ${pointer.y + 18}px)`;
}

// ---------------------------------------------------------------- pastas

let lastFolder = null; // ao fechar, o foco volta para ela
function openFolder(fid) {
  S.openFolder = lastFolder = fid;
  S.selection.clear();
  renderFolder();
  const d = $("#folderSheet");
  if (!d.open) d.showModal();
  render();
}

function closeFolder() {
  S.openFolder = null;
  const d = $("#folderSheet");
  if (d.open) d.close();
}

function renderFolder() {
  const fid = S.openFolder;
  const f = S.layout.folders[fid];
  if (!f) return closeFolder();
  const d = $("#folderSheet");
  const focused = document.activeElement?.classList.contains("folder-name");
  d.innerHTML = `
    <div class="sheet-body">
      <input class="folder-name" value="${esc(f.name)}" maxlength="40" aria-label="Nome da pasta">
      <div class="folder-grid">${f.apps.map((id, i) => tileHTML(id, { kind: "folder", fid, i }, { flip: false, extra: `<button class="x" type="button" data-act="folder-out" data-id="${esc(id)}" title="Tirar da pasta" aria-label="Tirar ${esc(nameOf(S.layout, S.items, id))} da pasta">×</button>` })).join("")}</div>
    </div>
    <p class="folder-tip">Arraste para reordenar. Solte fora do quadro para mandar ao banco.</p>
    <div class="folder-foot">
      <button class="btn small" type="button" data-act="folder-dissolve">Desfazer pasta</button>
      <button class="btn small primary" type="button" data-act="folder-close">Concluir</button>
    </div>`;
  const input = $(".folder-name", d);
  if (focused) input.focus();
  input.addEventListener("change", () => {
    const res = renameFolder(S.layout, fid, input.value);
    if (res.ok && res.layout.folders[fid].name !== f.name) commit(res.layout);
  });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });
}

$("#folderSheet").addEventListener("click", (e) => { if (e.target.id === "folderSheet") closeFolder(); });
$("#folderSheet").addEventListener("close", () => {
  S.openFolder = null;
  render({ focus: lastFolder && { id: lastFolder } });
});

// ---------------------------------------------------------------- ações (cliques em botões)

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  const p = b.dataset.p != null ? +b.dataset.p : null;
  switch (act) {
    case "add-page": commitResult(addPage(S.layout), "Página criada"); $(".canvas-wrap").scrollTo({ left: 1e6, behavior: "smooth" }); break;
    case "page-left": commitResult(movePage(S.layout, p, -1)); break;
    case "page-right": commitResult(movePage(S.layout, p, 1)); break;
    case "page-del": commitResult(deletePage(S.layout, p), "Página apagada; os itens foram para o banco"); break;
    case "rename-page": startRename(b, p); break;
    case "folder-out": commitResult(moveItem(S.layout, S.items, b.dataset.id, { kind: "bank" }), "Mandado para o banco"); break;
    case "folder-dissolve": { const fid = S.openFolder; closeFolder(); commitResult(dissolveFolder(S.layout, S.items, fid), "Pasta desfeita", { stagger: true }); break; }
    case "folder-close": closeFolder(); break;
    case "import-usage": importUsage(); break;
    case "close-modal": $("#modal").close(); break;
  }
});


// ---------------------------------------------------------------- menu de contexto (clique direito)

const ctx = $("#ctxMenu");
function closeCtx() { ctx.hidden = true; }

function showCtx(x, y, title, entries) {
  ctx.innerHTML = `<div class="ctx-title">${esc(title)}</div>` + entries.map((e, k) => e === "-"
    ? `<hr>`
    : `<button type="button" role="menuitem" data-k="${k}"${e.disabled ? " disabled" : ""}${e.danger ? ' class="danger"' : ""}>${esc(e.label)}${e.hint ? `<small>${esc(e.hint)}</small>` : ""}</button>`).join("");
  ctx.hidden = false;
  const r = ctx.getBoundingClientRect();
  ctx.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
  ctx.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
  ctx.onclick = (ev) => {
    const b = ev.target.closest("button[data-k]");
    if (!b || b.disabled) return;
    closeCtx();
    entries[+b.dataset.k].run();
  };
  ctx.querySelector("button:not([disabled])")?.focus({ preventScroll: true });
}

function commitResult(res, label, opts = {}) {
  if (!res.ok) { if (res.msg) toast(res.msg); return false; }
  commit(res.layout, { label: label ?? res.msg, ...opts });
  return true;
}

function folderFrom(ids) {
  const res = createFolderFrom(S.layout, S.items, ids);
  if (!res.ok) return toast(res.msg);
  S.selection.clear();
  commit(res.layout, { label: res.msg, stagger: true });
  openFolder(res.fid);
}

function tileMenu(id, where) {
  const L = S.layout, kind = kindOf(L, S.items, id);
  const sel = orderedSelection();
  const group = S.selection.has(id) && sel.length > 1 ? sel : [id];
  const toBank = { label: group.length > 1 ? `Mandar ${group.length} itens para o Banco` : "Mandar para o Banco", disabled: where === "bank", run: () => placeSelection(group, { kind: "bank" }) };
  if (kind === "folder") return [
    { label: "Abrir pasta", run: () => openFolder(id) },
    toBank,
    "-",
    { label: "Desfazer pasta", hint: "os apps ficam na página", danger: true, run: () => commitResult(dissolveFolder(L, S.items, id), "Pasta desfeita", { stagger: true }) },
  ];
  const apps = group.filter((x) => kindOf(L, S.items, x) === "app");
  return [
    { label: S.selection.has(id) ? "Tirar da seleção" : "Selecionar", run: () => { S.selection.has(id) ? S.selection.delete(id) : S.selection.add(id); render(); } },
    { label: apps.length > 1 ? `Criar pasta com ${apps.length} apps` : "Criar pasta com este app", disabled: !apps.length || where === "folder", run: () => folderFrom(apps) },
    toBank,
  ];
}

function pageMenu(p) {
  const L = S.layout, sel = orderedSelection().filter((x) => kindOf(L, S.items, x) === "app");
  return [
    { label: sel.length ? `Criar pasta com ${sel.length} ${sel.length === 1 ? "app" : "apps"}` : "Criar pasta", hint: sel.length ? "" : "selecione apps antes", disabled: !sel.length, run: () => folderFrom(sel) },
    { label: "Renomear página", run: () => { const b = $(`.page[data-page="${p}"] .page-name`); if (b) startRename(b, p); } },
    { label: "Nova página", run: () => { commitResult(addPage(L), "Página criada"); $(".canvas-wrap").scrollTo({ left: 1e6, behavior: "smooth" }); } },
    "-",
    { label: "Mover para a esquerda", disabled: p === 0, run: () => commitResult(movePage(L, p, -1)) },
    { label: "Mover para a direita", disabled: p === L.pages.length - 1, run: () => commitResult(movePage(L, p, 1)) },
    "-",
    { label: "Apagar página", hint: "os itens vão para o Banco", danger: true, run: () => commitResult(deletePage(L, p), "Página apagada; os itens foram para o banco") },
  ];
}

document.addEventListener("contextmenu", (e) => {
  if (e.target.closest("input, textarea, .ctx")) return;
  const tile = e.target.closest(".tile[data-id]");
  const page = e.target.closest(".page[data-page]");
  if (!tile && !page) return closeCtx();
  e.preventDefault();
  if (tile) {
    const id = tile.dataset.id;
    return showCtx(e.clientX, e.clientY, nameOf(S.layout, S.items, id), tileMenu(id, tile.dataset.where));
  }
  const p = +page.dataset.page;
  showCtx(e.clientX, e.clientY, S.layout.pages[p].name, pageMenu(p));
});
document.addEventListener("pointerdown", (e) => { if (!ctx.hidden && !e.target.closest(".ctx")) closeCtx(); }, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !ctx.hidden) { e.stopImmediatePropagation(); closeCtx(); } }, true);
addEventListener("resize", closeCtx);
addEventListener("blur", closeCtx);
document.addEventListener("scroll", closeCtx, true);


function startRename(btn, p) {
  const input = document.createElement("input");
  input.className = "page-name-input";
  input.value = S.layout.pages[p].name;
  input.maxLength = 30;
  btn.replaceWith(input);
  input.focus();
  input.select();
  const done = (save) => {
    if (!input.isConnected) return;
    if (save && input.value.trim() !== S.layout.pages[p].name) commit(renamePage(S.layout, p, input.value).layout);
    else render();
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); });
  input.addEventListener("blur", () => done(true));
}

$("#bank").addEventListener("click", (e) => {
  if (S.selection.size && !e.target.closest(".tile") && !drag) placeSelection(orderedSelection(), { kind: "bank" });
});

$("#selectionBar").addEventListener("click", (e) => {
  const b = e.target.closest("[data-sel]");
  if (!b) return;
  const ids = orderedSelection();
  if (b.dataset.sel === "cancel") { S.selection.clear(); return render(); }
  if (b.dataset.sel === "bank") return placeSelection(ids, { kind: "bank" });
  if (b.dataset.sel === "folder") folderFrom(ids);
});

$("#undoBtn").onclick = undo;
$("#redoBtn").onclick = redo;
$("#resetBtn").onclick = () => commit(clone(S.initial), { label: "Voltou ao layout lido", stagger: true });

$$("#modeSeg button").forEach((b) => (b.onclick = () => { S.mode = b.dataset.mode; persist(); renderButtons(); }));
$("#optimizeBtn").onclick = () => runAction(S.mode === "preserve" ? "preserve" : "total");
$$(".quick-btn").forEach((b) => (b.onclick = () => runAction(b.dataset.action)));

// asked: veio de um pedido escrito; o aviso diz o que foi entendido.
function runAction(action, { asked = false } = {}) {
  const L = S.layout, I = S.items;
  let res;
  if (action === "az") res = sortAZ(L, I);
  else if (action === "color") res = sortByColor(L, I);
  else if (action === "type") res = foldersByType(L, I);
  else if (action === "unfold") res = unfoldAll(L, I);
  else if (action === "library") return openApply({ bringLibrary: true });
  else if (action === "preserve" || action === "total") {
    res = optimize(L, I, S.events, action);
    if (res.ok) {
      const before = swipeCost(L, S.events), after = swipeCost(res.layout, S.events);
      if (before != null && after != null && before > 0) {
        const pct = Math.round((1 - after / before) * 100);
        res.msg = pct > 0 ? `${res.msg}: ${pct}% menos swipes` : "Seu layout já está perto do ideal para esse modo";
      }
    }
  } else if (action === "undo") return undo();
  else if (action === "reset") return $("#resetBtn").click();
  if (!res.ok) return toast(res.msg);
  // nas outras arrumações, a mensagem só repetiria o nome do pedido
  if (asked) res.msg = `Entendi: ${INTENT_LABELS[action].toLowerCase()}${["total", "preserve"].includes(action) ? `. ${res.msg}` : ""}`;
  S.selection.clear();
  commit(res.layout, { label: res.msg, stagger: true });
}

// ---------------------------------------------------------------- pedido em linguagem natural

const CHIPS = ["az", "type", "color", "unfold", "total", "preserve"];

// Pedido combinado: nada muda, e as sugestões dão lugar às arrumações citadas nele.
function showChips(found = null) {
  const box = $("#chips");
  box.innerHTML = (found ? `<span class="chips-note" id="chipsNote">Ainda não sei fazer pedidos combinados. Escolha um destes:</span>` : "")
    + (found ?? CHIPS).map((a) => `<button class="chip" type="button" data-chip="${a}"${found ? ` aria-describedby="chipsNote"` : ""}>${INTENT_LABELS[a]}</button>`).join("");
  if (found) $(".chip", box).focus();
}
showChips();
$("#chips").addEventListener("click", (e) => {
  const c = e.target.closest("[data-chip]");
  if (!c) return;
  $("#askInput").value = c.textContent;
  showChips();
  runAction(c.dataset.chip);
});
$("#askInput").addEventListener("input", () => { if ($("#chipsNote")) showChips(); });

$("#askForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("#askInput").value.trim();
  if (!q) return;
  const found = understand(q);
  if (found.length > 1) return showChips(found);
  if (found.length) return runAction(found[0], { asked: true });
  toast("Não entendi esse pedido. Para pedidos livres, conecte um agente de IA (clique no aparelho, lá em cima).");
});

// ---------------------------------------------------------------- teclado

const SPOT = ".tile[data-where]:not([data-where=folder]), .cell[tabindex], .dock-slot";

// O que está em foco, em termos que sobrevivem a desenhar tudo de novo.
function focusedPlace() {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const page = el.closest(".page")?.dataset.flip;
  if (el.matches("[data-act][data-p]")) return { act: el.dataset.act, page };
  if (!el.matches(SPOT)) return null;
  const { id, i } = el.dataset;
  return { id, page, p: el.closest(".page")?.dataset.page, i, dock: !!el.closest(".dock") };
}

function restoreFocus(f) {
  const spots = (sel, root = document) => $$(sel, root).filter((el) => el.matches(SPOT));
  // um ponto de Tab por página e um no banco; as setas alcançam o resto
  $$(".page").forEach((pg) => (spots(".grid .tile", pg)[0] ?? $(".cell[tabindex]", pg))?.setAttribute("tabindex", "0"));
  $(".bank .tile")?.setAttribute("tabindex", "0");
  if (!f || $("dialog[open]")) return;
  const page = f.page && $(`.page[data-flip="${CSS.escape(f.page)}"]`);
  let el;
  if (f.act) {
    el = page && $(`[data-act="${f.act}"]:not([disabled])`, page);
    el ??= page && $(".page-name", page);
  } else {
    const same = f.id ? `.tile[data-id="${CSS.escape(f.id)}"]` : null;
    el = (same && ((page && spots(same, page)[0]) || spots(same)[0])) || (f.i != null && page && spotAt(+f.p, +f.i, f.dock));
  }
  el?.focus({ preventScroll: true });
}

// O item (ou o lugar vazio) que cobre uma posição da página ou do Dock.
function spotAt(p, i, dock = false) {
  const page = $(`.page[data-page="${p}"]`);
  if (!page) return null;
  if (dock) return $$(".dock .tile, .dock-slot", page)[i] ?? null;
  const c = i % GRID.cols, r = Math.floor(i / GRID.cols);
  return $$(".grid .tile", page).find((t) => {
    const [w, h] = sizeOf(S.layout, S.items, t.dataset.id);
    const c0 = +t.dataset.i % GRID.cols, r0 = Math.floor(+t.dataset.i / GRID.cols);
    return c >= c0 && c < c0 + w && r >= r0 && r < r0 + h;
  }) ?? $(`.cell[data-i="${i}"]`, page);
}

function neighbor(el, key) {
  const step = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
  if (el.closest(".bank")) {
    const all = $$(".bank .tile");
    return step ? all[all.indexOf(el) + step] : key === "ArrowUp" ? spotAt(0, 0, true) : null;
  }
  const p = +el.closest(".page").dataset.page, i = +el.dataset.i;
  if (el.closest(".dock")) {
    if (step) return i + step < 0 ? spotAt(p - 1, GRID.dock - 1, true) : spotAt(p, i + step, true) ?? spotAt(p + 1, 0, true);
    return key === "ArrowUp" ? spotAt(p, (GRID.rows - 1) * GRID.cols + Math.min(i, GRID.cols - 1)) : $(".bank .tile");
  }
  const [w, h] = el.dataset.id ? sizeOf(S.layout, S.items, el.dataset.id) : [1, 1];
  const c = i % GRID.cols, r = Math.floor(i / GRID.cols);
  if (key === "ArrowRight") return c + w < GRID.cols ? spotAt(p, i + w) : spotAt(p + 1, r * GRID.cols);
  if (key === "ArrowLeft") return c > 0 ? spotAt(p, i - 1) : spotAt(p - 1, r * GRID.cols + GRID.cols - 1);
  if (key === "ArrowUp") return r > 0 ? spotAt(p, i - GRID.cols) : null;
  return r + h < GRID.rows ? spotAt(p, i + h * GRID.cols) : spotAt(p, Math.min(c, GRID.dock - 1), true);
}

// Espaço pega ou devolve um item (dá para pegar vários); Enter solta o que está na mão,
// abre uma pasta ou pega o item; as setas andam pela página, pelo Dock e pelo banco.
function spotKey(e) {
  const el = e.target;
  if (!el.matches?.(SPOT) || e.metaKey || e.ctrlKey || e.altKey) return false;
  if (e.key.startsWith("Arrow")) neighbor(el, e.key)?.focus();
  else if (e.key === " " || e.key === "Enter") {
    const id = el.dataset.id, hand = orderedSelection();
    const focus = hand.length ? { ...focusedPlace(), id: hand[0] } : undefined;
    if (!id) clickBackground({ target: el }, { focus });
    else if (e.key === " ") clickTile({ id, where: whereOf(el), shift: true });
    else if (!hand.length && S.layout.folders[id]) openFolder(id);
    else { lastClick.id = null; clickTile({ id, where: whereOf(el) }, { focus }); }
  } else return false;
  e.preventDefault();
  return true;
}

document.addEventListener("keydown", (e) => {
  if (spotKey(e)) return;
  const typing = e.target.closest("input, textarea");
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && e.key.toLowerCase() === "y" && !typing) { e.preventDefault(); redo(); return; }
  if (typing) return;
  if (e.key === "Escape") {
    if (drag) return cancelDrag();
    if (S.selection.size) { S.selection.clear(); render(); }
  }
  if ((e.key === "Backspace" || e.key === "Delete") && S.selection.size) {
    e.preventDefault();
    placeSelection(orderedSelection(), { kind: "bank" });
  }
  if (e.key === "/" ) { e.preventDefault(); $("#askInput").focus(); }
});

// ---------------------------------------------------------------- toast e modais

let toastTimer;
function toast(msg, { undo: withUndo = false } = {}) {
  const t = $("#toast");
  t.innerHTML = `<span>${esc(msg)}</span>${withUndo ? `<button type="button" id="toastUndo">Desfazer</button>` : ""}`;
  t.classList.add("show");
  if (withUndo) $("#toastUndo").onclick = () => { undo(); t.classList.remove("show"); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 4200);
}

function modal(html) {
  const d = $("#modal");
  d.innerHTML = html;
  if (!d.open) d.showModal();
  return d;
}
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") e.target.close(); });

$("#infoBtn").onclick = () => modal(`
  <div class="sheet-body">
    <h3>Como estimamos os swipes</h3>
    <p>Pegamos a sequência de apps que você abriu nos últimos 30 dias. Abrir um app na página 4 estando na página 1 custa 3 swipes, e você fica na 4. Apps do Dock não custam nada.</p>
    <p><b>Manter páginas</b> não tira nenhum app da página dele: só muda a ordem das páginas e a posição dentro delas. <b>Eficiência total</b> pode mover qualquer app e juntar páginas.</p>
    <p>É um modelo do seu uso, não uma medição.</p>
  </div>
  <div class="sheet-actions"><button class="btn primary" data-act="close-modal" type="button">Entendi</button></div>`);

// ---------------------------------------------------------------- aparelho

async function api(path, body, method) {
  const res = await fetch(path, {
    method: method ?? (body ? "POST" : "GET"),
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

$("#readBtn").onclick = async () => {
  if (!S.server) return showConnectHelp("O servidor local não está rodando.");
  const btn = $("#readBtn");
  btn.disabled = true;
  btn.textContent = "Lendo…";
  try {
    const data = await readDevice();
    toast(`Layout de ${data.meta.name} carregado: ${data.layout.pages.length} páginas`);
  } catch (err) {
    showConnectHelp(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Ler iPhone";
  }
};

// Lê o iPhone e troca o rascunho pelo que está nele (o uso sincronizado continua).
async function readDevice({ keepEvents = false } = {}) {
  const data = await api("/api/read", {});
  const keep = !S.device?.demo && (S.usageSource || keepEvents) ? { events: S.events.filter((e) => data.items[e]), usageSource: S.usageSource } : { events: [] };
  Object.assign(S, fresh({ items: data.items, layout: data.layout, device: data.meta, ...keep }));
  S.undo = []; S.redo = []; S.selection.clear();
  persist();
  render({ stagger: true });
  extractColors();
  return data;
}

function showConnectHelp(reason) {
  modal(`
    <div class="sheet-body">
      <h3>Conectar um iPhone</h3>
      <div class="note">${esc(reason)}</div>
      <ol class="steps">
        <li>Ligue o iPhone no Mac com um cabo USB <b>de dados</b>.</li>
        <li>Desbloqueie e toque em <b>Confiar neste computador</b>.</li>
        ${S.app ? "" : `<li>Rode o Swipeless com a ponte do iPhone:</li>`}
      </ol>
      ${S.app ? "" : `<pre>uv run --with pymobiledevice3 python server.py</pre>`}
      <p>Nada muda no iPhone até você clicar em Aplicar, e o layout atual é salvo antes.</p>
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" type="button" id="useDemo">Usar o iPhone de demonstração</button>
      <button class="btn primary" type="button" data-act="close-modal">Ok</button>
    </div>`);
  $("#useDemo").onclick = () => {
    Object.assign(S, demoState());
    S.undo = []; S.redo = []; S.selection.clear();
    persist();
    $("#modal").close();
    render({ stagger: true });
    toast("iPhone de demonstração carregado");
  };
}

$("#applyBtn").onclick = () => openApply();

// bringLibrary: grava mesmo sem mudanças. Qualquer gravação faz o iOS pôr na Tela de Início
// os apps que estão só na Biblioteca de Apps (no fim, depois do layout enviado).
function openApply({ bringLibrary = false } = {}) {
  const L = S.layout;
  if (L.bank.length) {
    toast(`Esvazie o Banco de Apps antes de aplicar (${L.bank.length} ${L.bank.length === 1 ? "item" : "itens"})`);
    $("#bank").animate([{ transform: "translateX(0)" }, { transform: "translateX(-6px)" }, { transform: "translateX(6px)" }, { transform: "none" }], { duration: 320 });
    return;
  }
  const moved = diffCount(S.initial, L);
  const init = swipeCost(S.initial, S.events), cur = swipeCost(L, S.events);
  const toFolders = init != null && cur != null ? extraFolderOpens() : 0;
  const demo = !!S.device?.demo;
  const phone = esc(demo ? "iPhone" : S.device?.name || "iPhone");
  const libraryNote = bringLibrary
    ? `<div class="note" style="margin-top:10px"><span>O iOS coloca na Tela de Início <b>todos os apps que estão só na Biblioteca de Apps</b>, no fim, depois do seu layout. Depois, o Swipeless lê o iPhone de novo para você arrumar onde eles ficam.${moved ? ` As ${moved} mudanças do rascunho também vão junto.` : ""}</span></div>`
    : `<div class="note" style="margin-top:10px">Ao gravar, o iOS coloca na Tela de Início os apps que estavam só na Biblioteca de Apps. Eles entram no fim, depois do seu layout. Para tirá-los de lá, segure o app e toque em Remover App → Remover da Tela de Início.</div>`;
  const d = modal(`
    <div class="sheet-body">
      <h3>${bringLibrary ? "Trazer apps da Biblioteca" : demo ? "O que mudaria no iPhone" : `Aplicar no ${phone}`}</h3>
      <p>${bringLibrary ? `Grava o layout no ${phone} e traz para a Tela de Início o que está só na Biblioteca de Apps.` : demo ? "Um resumo das suas mudanças." : "Confira o que muda antes de gravar."}</p>
      <div class="stats">
        <div class="stat"><b>${moved}</b><span>itens mudam de lugar</span></div>
        <div class="stat"><b>${S.initial.pages.length}→${L.pages.length}</b><span>páginas</span></div>
        <div class="stat"><b>${init != null && cur != null ? `${init.toLocaleString("pt-BR")}→${cur.toLocaleString("pt-BR")}` : "–"}</b><span>swipes estimados</span></div>
      </div>
      ${toFolders ? `<p>A conta de swipes não inclui abrir pastas: ${folderWarning(toFolders)}</p>` : ""}
      ${demo
        ? `<div class="note">Este é o iPhone de demonstração. Conecte um iPhone de verdade e clique em Ler iPhone para poder aplicar.</div>`
        : `<div class="note ok">Antes de gravar, o Swipeless salva um backup do layout atual do seu iPhone.</div>
           ${libraryNote}
           <p style="margin-top:10px">O iOS empacota os ícones em ordem de leitura: espaços vazios entre apps não são mantidos.</p>`}
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" type="button" id="exportBtn">Exportar JSON</button>
      <button class="btn ghost" type="button" data-act="close-modal" autofocus>Cancelar</button>
      <button class="btn accent" type="button" id="confirmApply" ${demo || (!moved && !bringLibrary) ? "disabled" : ""}>${bringLibrary ? "Trazer agora" : "Aplicar agora"}</button>
    </div>`);
  $("#exportBtn", d).onclick = exportLayout;
  $("#confirmApply", d).onclick = async (e) => {
    e.target.disabled = true;
    e.target.textContent = "Gravando…";
    try {
      const r = await api("/api/apply", { layout: L }); // o layout desta janela, mesmo que o rascunho mude com ela aberta
      const added = r.addedFromLibrary || [];
      // o editor passa a mostrar o que ficou de fato no iPhone
      let reread = true;
      try { await readDevice({ keepEvents: true }); } catch { reread = false; S.initial = clone(S.layout); persist(); render(); }
      const ok = r.verified || r.arranged;
      const status = ok ? "Layout aplicado e conferido." : "Layout gravado, mas o iPhone não ficou igual ao enviado.";
      const libLine = added.length
        ? `<div class="note ${bringLibrary ? "ok" : ""}" style="margin-top:10px">${bringLibrary ? "Vieram" : "O iOS trouxe"} da Biblioteca de Apps ${added.length} ${added.length === 1 ? "app" : "apps"}, no fim da Tela de Início: ${added.map(esc).join(", ")}.${bringLibrary ? " Arrume onde eles ficam e aplique de novo." : " Para devolver, segure cada um e toque em Remover App → Remover da Tela de Início."}</div>`
        : bringLibrary ? `<div class="note" style="margin-top:10px">Nenhum app estava só na Biblioteca de Apps: todos já estão na Tela de Início.</div>` : "";
      modal(`<div class="sheet-body"><h3>Pronto</h3>
        <div class="note ${ok ? "ok" : ""}">${status} Backup salvo como ${esc(r.backup)}.${reread ? " O editor agora mostra o que está no iPhone." : " Clique em Ler iPhone para ver como ficou."}</div>
        ${libLine}
        </div><div class="sheet-actions"><button class="btn primary" data-act="close-modal" type="button">Fechar</button></div>`);
    } catch (err) {
      modal(`<div class="sheet-body"><h3>Não deu para aplicar</h3><div class="note">${esc(err.message)}</div><p>Nada foi gravado se o erro veio antes da escrita. Seu rascunho continua aqui.</p></div><div class="sheet-actions"><button class="btn primary" data-act="close-modal" type="button">Ok</button></div>`);
    }
  };
}

function exportLayout() {
  const blob = new Blob([JSON.stringify({ items: S.items, layout: S.layout }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "swipeless-layout.json";
  a.click();
  URL.revokeObjectURL(a.href);
}

function importUsage() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "application/json,.json";
  input.onchange = async () => {
    try {
      const data = JSON.parse(await input.files[0].text());
      // aceita uma lista de aberturas ["com.app", ...] ou contagens {"com.app": 120}
      let events = Array.isArray(data) ? data : Object.entries(data).flatMap(([k, n]) => Array(Math.min(+n || 0, 5000)).fill(k));
      const byBundle = new Map(Object.values(S.items).filter((i) => i.bundleId).map((i) => [i.bundleId, i.id]));
      events = events.map((e) => (S.items[e] ? e : byBundle.get(e))).filter(Boolean);
      if (!Array.isArray(data)) for (let i = events.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [events[i], events[j]] = [events[j], events[i]]; }
      if (!events.length) return toast("Nenhum app do arquivo bate com os apps deste iPhone");
      S.events = events;
      persist();
      render();
      toast(`${events.length.toLocaleString("pt-BR")} aberturas importadas`);
    } catch {
      toast("Não consegui ler esse arquivo");
    }
  };
  input.click();
}

// Cor média de cada ícone (para "agrupar por cor" com ícones reais).
async function extractColors() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 12;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const jobs = Object.values(S.items).filter((it) => it.icon && !it.color).map((it) => new Promise((done) => {
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, 12, 12);
      ctx.drawImage(img, 0, 0, 12, 12);
      const px = ctx.getImageData(2, 2, 8, 8).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let k = 0; k < px.length; k += 4) if (px[k + 3] > 200) { r += px[k]; g += px[k + 1]; b += px[k + 2]; n++; }
      if (n) it.color = "#" + [r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, "0")).join("");
      done();
    };
    img.onerror = done;
    img.src = it.icon;
  }));
  await Promise.all(jobs);
  persist();
  render();
}

// ---------------------------------------------------------------- agentes de IA (API de rascunho)

let pushTimer;
function pushDraft() {
  if (!S.server) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    const counts = usageCounts(S.events);
    const items = Object.fromEntries(Object.values(S.items).map((it) => [it.id, {
      name: it.name, kind: it.kind, cat: it.cat ?? null, ...(it.kind === "widget" ? { w: it.w, h: it.h } : {}), opens30d: counts.get(it.id) ?? 0,
    }]));
    try {
      const grid = { cols: GRID.cols, rows: GRID.rows, dock: GRID.dock, folderCols: GRID.folderCols, folderRows: GRID.folderRows };
      const r = await api("/api/draft", { source: "ui", layout: S.layout, items, grid }, "PUT");
      S.serverRev = r.rev;
    } catch {}
  }, 250);
}

let polling = false;
async function pollDraft() {
  if (!S.server || drag || polling) return;
  polling = true;
  try {
    const meta = await api("/api/draft/rev");
    if (meta.rev > S.serverRev && meta.source === "agent") {
      const draft = await api("/api/draft");
      S.serverRev = draft.rev;
      S.selection.clear();
      commit(draft.layout, { label: `Agente: ${draft.note || "layout atualizado"}`, stagger: true, push: false });
    }
  } catch {} finally { polling = false; }
}

$("#devicePill").onclick = async () => {
  let st = null;
  if (S.server) try { st = await api("/api/status"); } catch {}
  const dev = S.device || {};
  const origin = location.origin;
  modal(`
    <div class="sheet-body">
      <h3>${esc(dev.demo ? "iPhone de demonstração" : dev.name || "Aparelho")}</h3>
      <p>${dev.demo ? "Dados e uso simulados. Use para experimentar à vontade." : `${esc(dev.model || "")} · iOS ${esc(dev.ios || "")}${dev.grid ? ` · grade ${dev.grid.cols}×${dev.grid.rows}, Dock ${dev.grid.dock}` : ""}`}</p>
      ${dev.demo ? `<div class="seg demo-models" role="tablist" aria-label="Modelo da demonstração">${DEMO_MODELS.map((m) => `<button type="button" role="tab" data-model="${m.key}" aria-selected="${(dev.modelId || "iPhone18,1") === m.model && (m.model !== DUO || (m.grid.w < 560) === ((dev.grid?.w || 402) < 560))}">${esc(m.label.replace("iPhone ", ""))}</button>`).join("")}</div>
      <p class="device-hint">${dev.grid?.estimated ? "Grade do Duo estimada pelo tamanho da tela. Com o aparelho ligado, a grade vem dele." : "Com um iPhone ligado, a grade (colunas, linhas, Dock) vem do próprio aparelho, inclusive no iPhone Duo."}</p>` : ""}
      <div class="note ${st?.devices?.length ? "ok" : ""}">${!S.server ? "Servidor local desligado: rodando só no navegador." : !st?.bridge ? "Não consegui falar com o iPhone neste Mac." : st.devices.length ? `${st.devices.length} aparelho(s) conectado(s)${st.device ? `: ${esc(st.device.name)}` : ""}.` : "Nenhum iPhone conectado no USB."}</div>
      ${S.server && !st?.bridge ? `<details><summary>Detalhe técnico</summary><p>${st ? "O pymobiledevice3, que fala com o iPhone pelo cabo, não está instalado." : "O servidor do Swipeless não respondeu."}</p></details>` : ""}
      <details><summary>Conectar um agente de IA</summary>
      <p>Claude Code, Codex ou qualquer agente pode ler e reescrever o rascunho. Você vê a mudança aqui na hora, e nada vai para o iPhone sem o seu Aplicar.</p>
      <pre>curl ${origin}/api/draft
curl -X PUT ${origin}/api/draft -H 'Content-Type: application/json' \\
  -d '{"baseRev": N, "layout": {...}, "note": "Apps por cor"}'</pre>
      <p>Detalhes do formato no arquivo <code>AGENTS.md</code> do projeto.</p>
      </details>
    </div>
    <div class="sheet-actions"><button class="btn primary" data-act="close-modal" type="button">Fechar</button></div>`);
  $$("#modal .demo-models button").forEach((b) => (b.onclick = () => {
    setDemoModel(b.dataset.model);
    $("#devicePill").onclick();
  }));
};

// ---------------------------------------------------------------- estrela no GitHub
// No máximo uma vez por dia, nunca no primeiro dia de uso, e para de vez quando a pessoa
// toca em "Dar uma estrela" ou "Já dei" (o Swipeless não tem como saber se ela deu a
// estrela: isso pediria o login dela no GitHub). Mesmas regras do Legroom.
// ?star-prompt no endereço mostra agora, ignorando as regras (para testar).

const REPO = "https://github.com/rafabittt/swipeless";
const STAR_KEY = "swipeless:starPrompt";
const starForced = new URLSearchParams(location.search).has("star-prompt");
let starShownThisRun = false;

function starState() {
  try { return JSON.parse(localStorage.getItem(STAR_KEY)) || {}; } catch { return {}; }
}
function saveStar(st) {
  try { localStorage.setItem(STAR_KEY, JSON.stringify(st)); } catch {}
}
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

function starDue(now = Date.now()) {
  if (starForced) return !starShownThisRun;
  const st = starState();
  if (st.done) return false;
  if (!st.firstSeen) { saveStar({ ...st, firstSeen: now }); return false; }
  if (sameDay(st.firstSeen, now)) return false;
  if (st.lastShown && sameDay(st.lastShown, now)) return false;
  return true;
}

function starPromptIfDue() {
  if (!starDue()) return;
  // um instante depois de abrir, e nunca por cima de outra janela ou no meio de um arraste
  setTimeout(() => {
    if (!starDue() || document.hidden || drag || lasso || $("dialog[open]")) return;
    starShownThisRun = true;
    saveStar({ ...starState(), lastShown: Date.now() });
    const d = modal(`
      <div class="sheet-body">
        <h3>Curtindo o Swipeless?</h3>
        <p>O Swipeless é grátis e de código aberto. Uma estrela no GitHub ajuda mais gente a encontrá-lo.</p>
      </div>
      <div class="sheet-actions">
        <button class="btn ghost" type="button" data-star="done">Já dei</button>
        <button class="btn ghost" type="button" data-star="later">Agora não</button>
        <a class="btn primary" href="${REPO}" target="_blank" rel="noopener" data-star="star" autofocus>Dar uma estrela no GitHub</a>
      </div>`);
    d.querySelectorAll("[data-star]").forEach((el) => (el.onclick = () => {
      if (el.dataset.star !== "later") saveStar({ ...starState(), done: true });
      d.close();
    }));
  }, 1500);
}

// ---------------------------------------------------------------- versão nova do app
// O servidor (updater.py) só informa versão nova dentro do Swipeless.app, ou com
// SWIPELESS_FAKE_UPDATE=0.9.9 para testar. O × esconde o aviso até fechar o app.

const UPDATE_KEY = "swipeless:updateDismissed";
const UPDATE_BUSY = ["downloading", "installing", "restarting"];
let updateTimer, lastUpdateState;

async function pollUpdate() {
  clearTimeout(updateTimer);
  let up;
  try {
    up = await api("/api/update");
  } catch {
    return; // servidor antigo ou desligado: sem aviso
  }
  if (up.state === "error" && UPDATE_BUSY.includes(lastUpdateState)) updateFailed(up);
  lastUpdateState = up.state;
  renderUpdate(up);
  const wait = UPDATE_BUSY.includes(up.state) ? 700 : up.state === "checking" ? 3000 : 10 * 60 * 1000;
  updateTimer = setTimeout(pollUpdate, wait);
}

function updateFailed(up) {
  modal(`
    <div class="sheet-body">
      <h3>Não deu para atualizar sozinho</h3>
      <div class="note">${esc(up.detail || up.message || "Erro desconhecido")}</div>
      <p>Nada foi trocado: o Swipeless continua na versão ${esc(up.current || "atual")}. Abrimos a página da versão ${esc(up.latest)} no navegador.</p>
      <ol class="steps">
        <li>Baixe o instalador <b>.dmg</b> na página.</li>
        <li>Feche o Swipeless (⌘Q).</li>
        <li>Abra o .dmg e arraste o Swipeless para a pasta <b>Aplicativos</b>, trocando o antigo.</li>
      </ol>
      <p class="muted">Seu rascunho continua salvo. Detalhes em ~/.swipeless/app.log.</p>
    </div>
    <div class="sheet-actions">
      ${up.notesUrl ? `<a class="btn ghost" href="${esc(up.notesUrl)}" target="_blank" rel="noopener">Abrir a página de novo</a>` : ""}
      <button class="btn primary" data-act="close-modal" type="button">Ok</button>
    </div>`);
}

function renderUpdate(up) {
  const bar = $("#updateBar");
  let dismissed = null;
  try { dismissed = sessionStorage.getItem(UPDATE_KEY); } catch {}
  const busy = UPDATE_BUSY.includes(up.state);
  const show = up.available && (busy || up.state === "error" || dismissed !== up.latest);
  bar.hidden = !show;
  document.body.classList.toggle("has-update", show);
  if (!show) return;
  const v = esc(up.latest);
  const notes = up.notesUrl ? `<a class="link" href="${esc(up.notesUrl)}" target="_blank" rel="noopener">Novidades</a>` : "";
  let msg, action = "";
  if (up.state === "downloading") {
    msg = `Baixando o Swipeless ${v}… <span class="muted mono">${up.progress ?? 0}%</span>`;
    action = `<button class="btn accent small" type="button" disabled>Baixando…</button>`;
  } else if (up.state === "installing") {
    msg = `Conferindo e preparando o Swipeless ${v}…`;
    action = `<button class="btn accent small" type="button" disabled>Instalando…</button>`;
  } else if (up.state === "restarting") {
    msg = `Pronto. Reiniciando o Swipeless na versão ${v}…`;
    action = `<button class="btn accent small" type="button" disabled>Reiniciando…</button>`;
  } else {
    msg = up.message
      ? esc(up.message)
      : `<b>Swipeless ${v} disponível</b>${up.current ? ` <span class="muted">· você está na ${esc(up.current)}</span>` : ""}`;
    action = `${notes}<button class="btn accent small" type="button" id="updateInstall">Atualizar e reiniciar</button>`;
  }
  bar.classList.toggle("error", up.state === "error");
  bar.title = up.message || "";
  bar.innerHTML = `
    <span class="tag">${up.state === "error" ? "Atenção" : "Novo"}</span>
    <span class="msg">${msg}</span>
    <span class="actions">${action}${busy ? "" : `<button class="close" type="button" id="updateClose" aria-label="Fechar aviso" title="Fechar até a próxima abertura">×</button>`}</span>
    ${up.state === "downloading" ? `<span class="meter" style="width:${Math.max(2, up.progress ?? 0)}%"></span>` : ""}`;
  const install = $("#updateInstall", bar);
  if (install) install.onclick = async () => {
    install.disabled = true;
    try {
      renderUpdate(await api("/api/update/install", {}));
    } catch (err) {
      toast(`Não deu para atualizar: ${err.message}`);
    }
    pollUpdate();
  };
  const close = $("#updateClose", bar);
  if (close) close.onclick = () => {
    try { sessionStorage.setItem(UPDATE_KEY, up.latest); } catch {}
    renderUpdate({ ...up, state: "available", message: null });
  };
}

// ---------------------------------------------------------------- início

load();
render();
fetch("/api/status").then((r) => r.ok && r.json()).then((st) => {
  if (!st) return;
  S.server = true;
  S.app = !!st.app;
  pushDraft();
  setInterval(pollDraft, 1500);
  pollUpdate();
}).catch(() => {});
starPromptIfDue();
// também quando a pessoa volta ao Swipeless depois de um tempo em outro app
document.addEventListener("visibilitychange", () => { if (!document.hidden) starPromptIfDue(); });
