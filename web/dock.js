// Swipeless · Dock do Mac: prévia, arrumações e Aplicar. Tudo fica neste Mac.

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const collator = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });
const STORE = "swipeless:dock:v1";

const S = {
  items: {},        // id -> {id, kind, label, bundle, path, icon, missing}
  base: [],         // ordem que está no Dock agora
  order: [],        // ordem da prévia
  signature: null,
  finderIcon: null,
  usage: null,      // {source, days, apps: {id: {minutes?, opens, last}}}
  colors: {},       // id -> chave de cor (0-359 cores, 1000+ neutros)
  backups: [],
  busy: false,
  demo: false,      // Dock inventado (modo demonstração): Aplicar e Voltar ficam desligados
};

// ---------------------------------------------------------------- servidor

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch { /* sem corpo */ }
  if (!res.ok || data.ok === false) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

async function readDock({ keepOrder = true } = {}) {
  const caption = $("#dockCaption");
  try {
    const d = await api("/api/dock");
    S.items = Object.fromEntries(d.items.map((it) => [it.id, it]));
    S.base = d.items.map((it) => it.id);
    S.backups = d.backups || [];
    S.finderIcon = d.finderIcon || null;
    S.demo = !!d.demo;
    const saved = keepOrder ? loadDraft(d.signature) : null;
    // os ids são posições no Dock: com outra ordem, "t0" é outro app
    if (d.signature !== S.signature) { S.colors = {}; S.usage = null; }
    S.signature = d.signature;
    S.order = saved || [...S.base];
    caption.textContent = S.demo
      ? `Dock de demonstração: ${apps().length} apps inventados. Arraste para mudar a ordem, ou use uma arrumação ao lado.`
      : `${apps().length} apps fixos no Dock. Arraste para mudar a ordem, ou use uma arrumação ao lado.`;
    render();
    loadColors();
    loadUsage();
  } catch (e) {
    S.signature = null;
    caption.textContent = `Não consegui ler o Dock: ${e.message}`;
    render();
  }
}

async function loadUsage() {
  const sig = S.signature;
  try {
    const u = await api("/api/dock/usage");
    if (u.signature === sig) S.usage = u;
  } catch {
    S.usage = null;
  }
  renderPanel();
  renderRows();
}

// ---------------------------------------------------------------- rascunho

function loadDraft(signature) {
  try {
    const d = JSON.parse(localStorage.getItem(STORE) || "null");
    if (d && d.signature === signature && Array.isArray(d.order)) return d.order;
  } catch { /* rascunho velho */ }
  return null;
}
function persist() {
  try { localStorage.setItem(STORE, JSON.stringify({ signature: S.signature, order: S.order })); } catch { /* sem espaço */ }
}

// ---------------------------------------------------------------- cores dos ícones

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

// A cor que domina o ícone (não a média: vermelho + azul não vira roxo).
// Volta 0-359 começando nos vermelhos; ícones quase sem cor ficam no fim, do claro ao escuro.
function colorKeyOf(img) {
  const N = 28;
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, N, N);
  const px = ctx.getImageData(0, 0, N, N).data;
  const bins = new Array(36).fill(0);
  let colorful = 0, opaque = 0, light = 0;
  for (let k = 0; k < px.length; k += 4) {
    if (px[k + 3] < 200) continue;
    opaque++;
    const [h, s, l] = rgbToHsl(px[k], px[k + 1], px[k + 2]);
    light += l;
    if (s < 0.3 || l < 0.14 || l > 0.9) continue;
    const w = s * (1 - Math.abs(l - 0.5));
    bins[Math.floor(h / 10) % 36] += w;
    colorful += w;
  }
  if (!opaque) return 1000;
  if (colorful / opaque < 0.12) return 1000 + (1 - light / opaque) * 100;
  let best = 0, bestW = -1;
  for (let i = 0; i < 36; i++) {
    const w = bins[(i + 35) % 36] * 0.5 + bins[i] + bins[(i + 1) % 36] * 0.5;
    if (w > bestW) { bestW = w; best = i; }
  }
  const hue = best * 10 + 5;
  return (hue + 15) % 360;
}

// Ícone desenhado (demonstração): a cor do fundo dá a chave, na mesma escala de colorKeyOf.
function colorKeyOfHex(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [h, s, l] = rgbToHsl((n >> 16) & 255, (n >> 8) & 255, n & 255);
  if (s < 0.3 || l < 0.14 || l > 0.9) return 1000 + (1 - l) * 100;
  return (Math.floor(h / 10) * 10 + 5 + 15) % 360;
}

function loadColors() {
  const colors = S.colors;
  for (const it of apps()) {
    if (it.color && colors[it.id] === undefined) colors[it.id] = colorKeyOfHex(it.color);
    if (!it.icon || colors[it.id] !== undefined) continue;
    const img = new Image();
    img.onload = () => { colors[it.id] = colorKeyOf(img); };
    img.onerror = () => { colors[it.id] = 1000; };
    img.src = it.icon;
  }
}

// ---------------------------------------------------------------- arrumações

const apps = () => S.order.map((id) => S.items[id]).filter((it) => it && it.kind === "app");

function useScore(id) {
  const u = S.usage?.apps?.[id];
  if (!u) return [-1, 0];
  return [S.usage.source === "screentime" ? (u.minutes || 0) : (u.opens || 0), u.last || 0];
}

const SORTS = {
  color: {
    label: "Dock arrumado por cor",
    ready: () => apps().every((it) => S.colors[it.id] !== undefined || !it.icon),
    cmp: (a, b) => (S.colors[a] ?? 1000) - (S.colors[b] ?? 1000),
  },
  used: {
    label: "Mais usados à esquerda",
    ready: () => !!S.usage,
    cmp: (a, b) => {
      const [ua, la] = useScore(a), [ub, lb] = useScore(b);
      return ub - ua || lb - la;
    },
  },
  az: {
    label: "Dock em ordem alfabética",
    ready: () => true,
    cmp: (a, b) => collator.compare(S.items[a].label, S.items[b].label),
  },
};

function sortDock(kind) {
  if (kind === "reverse") return setOrder([...S.order].reverse(), "Ordem invertida");
  const s = SORTS[kind];
  if (!s.ready()) {
    toast(kind === "used" ? "Ainda estou lendo o uso dos apps…" : "Ainda estou lendo as cores dos ícones…");
    return;
  }
  const appIds = S.order.filter((id) => S.items[id].kind === "app");
  const spacers = S.order.filter((id) => S.items[id].kind !== "app");
  // sort estável: empates mantêm a ordem de hoje
  setOrder([...appIds].sort(s.cmp).concat(spacers), s.label);
}

function setOrder(next, msg) {
  const before = snapshot();
  S.order = next;
  persist();
  render();
  playFlip(before);
  if (msg) toast(msg);
}

// ---------------------------------------------------------------- desenho

function letterTile(it) {
  let h = 0;
  for (const ch of it.label) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `<span class="dicon letter" style="background:hsl(${h} 55% 52%)">${esc(it.label.slice(0, 1).toUpperCase())}</span>`;
}

// Ícone de brinquedo da demonstração: cor e glifo, como no iPhone de demonstração.
function glyphTile(it) {
  const n = parseInt(it.color.slice(1), 16);
  const light = rgbToHsl((n >> 16) & 255, (n >> 8) & 255, n & 255)[2] > 0.78;
  return `<span class="dicon letter drawn${light ? " light" : ""}${it.glyph.length > 1 ? " long" : ""}" style="background:${esc(it.color)}">${esc(it.glyph)}</span>`;
}

function iconHTML(it) {
  if (it.color && it.glyph) return glyphTile(it);
  if (!it.icon) return letterTile(it);
  return `<img class="dicon" src="${esc(it.icon)}" alt="" draggable="false" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'dicon letter',textContent:${esc(JSON.stringify(it.label.slice(0, 1).toUpperCase()))}}))">`;
}

function render() {
  renderDock();
  renderRows();
  renderPanel();
  renderButtons();
}

function renderDock() {
  const dock = $("#macDock");
  if (!S.signature) { dock.innerHTML = ""; return; }
  const tiles = S.order.map((id) => {
    const it = S.items[id];
    if (it.kind !== "app") return `<div class="dtile spacer" data-id="${id}" title="Espaço"></div>`;
    return `<button class="dtile${it.missing ? " missing" : ""}" type="button" data-id="${id}" aria-label="${esc(it.label)}">
      ${iconHTML(it)}<span class="dlabel">${esc(it.label)}</span></button>`;
  }).join("");
  dock.innerHTML = `
    <div class="dtile fixed" title="O Finder fica sempre no começo">${S.finderIcon ? `<img class="dicon" src="${esc(S.finderIcon)}" alt="" draggable="false">` : `<span class="dicon finder" aria-hidden="true"></span>`}<span class="dlabel">Finder</span></div>
    ${tiles}
    <span class="ddivider" aria-hidden="true"></span>
    <div class="dtile fixed" title="Pastas e Lixo não mudam"><span class="dicon trash" aria-hidden="true"></span><span class="dlabel">Pastas e Lixo</span></div>`;
  fitDock();
}

// Ícones menores quando o Dock tem muitos apps, para caber inteiro na prévia (como o Dock de verdade faz).
function fitDock() {
  const dock = $("#macDock");
  const room = dock.parentElement.clientWidth - 40 - 18;
  const n = S.order.length + 2;
  const size = Math.max(30, Math.min(58, Math.floor((room - 12) / n) - 6));
  dock.style.setProperty("--dt", `${size}px`);
}
addEventListener("resize", () => { if (S.signature) fitDock(); });

function fmtUse(id) {
  const u = S.usage?.apps?.[id];
  if (!S.usage) return "";
  if (!u) return "–";
  if (S.usage.source === "screentime") {
    const m = u.minutes || 0;
    return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}` : `${m} min`;
  }
  return `${u.opens || 0}×`;
}

function renderRows() {
  const ol = $("#dockRows");
  const list = apps();
  ol.innerHTML = list.map((it, i) => {
    const was = S.base.filter((id) => S.items[id].kind === "app").indexOf(it.id);
    const moved = was !== i;
    return `<li data-id="${it.id}" class="${moved ? "moved" : ""}">
      <span class="rank mono">${i + 1}</span>
      <span class="ti">${iconHTML(it)}</span>
      <span class="tn">${esc(it.label)}${it.missing ? ` <em class="warn">app não encontrado</em>` : ""}</span>
      ${moved ? `<span class="was mono" title="Posição no Dock de hoje">era ${was + 1}</span>` : ""}
      <span class="tc">${fmtUse(it.id)}</span>
      <span class="row-move">
        <button type="button" class="mv" data-mv="-1" aria-label="Mover ${esc(it.label)} para a esquerda" ${i === 0 ? "disabled" : ""}>↑</button>
        <button type="button" class="mv" data-mv="1" aria-label="Mover ${esc(it.label)} para a direita" ${i === list.length - 1 ? "disabled" : ""}>↓</button>
      </span>
    </li>`;
  }).join("");
  const moved = list.filter((it, i) => S.base.filter((id) => S.items[id].kind === "app").indexOf(it.id) !== i).length;
  $("#changedMeta").textContent = !S.signature ? "" : moved ? `${moved} ${moved === 1 ? "app muda" : "apps mudam"} de lugar` : "igual ao Dock de hoje";
}

function renderPanel() {
  const meta = $("#usageMeta");
  const top = $("#topApps");
  if (!S.usage) {
    meta.textContent = S.signature ? "lendo…" : "";
    top.innerHTML = "";
  } else {
    meta.textContent = S.usage.demo ? `uso simulado, ${S.usage.days} dias`
      : S.usage.source === "screentime" ? `tempo de uso, ${S.usage.days} dias` : "aberturas (Spotlight)";
    const ranked = apps().filter((it) => useScore(it.id)[0] > 0).sort((a, b) => SORTS.used.cmp(a.id, b.id)).slice(0, 8);
    top.innerHTML = ranked.length ? ranked.map((it, i) => `<li>
        <span class="rank">${i + 1}</span><span class="ti">${iconHTML(it)}</span>
        <span class="tn">${esc(it.label)}</span><span class="tc">${fmtUse(it.id)}</span></li>`).join("")
      : `<li class="empty">O macOS ainda não tem dados de uso desses apps.</li>`;
  }
  const n = S.backups.length;
  $("#backupMeta").textContent = n ? `${n} ${n === 1 ? "cópia" : "cópias"}` : "nenhuma cópia ainda";
}

function renderButtons() {
  const changed = S.order.join() !== S.base.join();
  $("#applyBtn").disabled = !S.signature || !changed || S.busy;
  $("#resetBtn").disabled = !changed || S.busy;
  $("#restoreBtn").disabled = S.demo || !S.backups.length || S.busy;
}

// ---------------------------------------------------------------- animação (FLIP)

function snapshot() {
  return new Map($$("#macDock .dtile[data-id], #dockRows li").map((el) => [el.closest("#dockRows") ? "r" + el.dataset.id : el.dataset.id, el.getBoundingClientRect()]));
}
function playFlip(before, skip = null) {
  if (reduced) return;
  for (const el of $$("#macDock .dtile[data-id], #dockRows li")) {
    if (el === skip) continue;
    const key = el.closest("#dockRows") ? "r" + el.dataset.id : el.dataset.id;
    const a = before.get(key);
    if (!a) continue;
    const b = el.getBoundingClientRect();
    const dx = a.left - b.left, dy = a.top - b.top;
    if (!dx && !dy) continue;
    el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
      { duration: 380, easing: "cubic-bezier(0.22, 1.2, 0.36, 1)" });
  }
}

// ---------------------------------------------------------------- arrastar no Dock

let press = null;
$("#macDock").addEventListener("pointerdown", (e) => {
  const el = e.target.closest(".dtile[data-id]");
  if (!el || e.button !== 0 || S.busy) return;
  press = { el, x: e.clientX, dragging: false, offset: 0 };
  el.setPointerCapture(e.pointerId);
});
$("#macDock").addEventListener("pointermove", (e) => {
  if (!press) return;
  const dx = e.clientX - press.x;
  if (!press.dragging) {
    if (Math.abs(dx) < 4) return;
    press.dragging = true;
    press.el.classList.add("dragging");
    document.body.classList.add("dock-dragging");
  }
  press.el.style.translate = `${dx - press.offset}px 0`;
  const others = $$("#macDock .dtile[data-id]").filter((t) => t !== press.el);
  const after = others.find((t) => {
    const r = t.getBoundingClientRect();
    return e.clientX < r.left + r.width / 2;
  });
  const next = press.el.nextElementSibling;
  const target = after || $("#macDock .ddivider");
  if (target === next) return;
  const before = snapshot();
  const old = press.el.getBoundingClientRect().left - (parseFloat(press.el.style.translate) || 0);
  $("#macDock").insertBefore(press.el, target);
  const now = press.el.getBoundingClientRect().left - (parseFloat(press.el.style.translate) || 0);
  press.offset += now - old;
  press.el.style.translate = `${dx - press.offset}px 0`;
  playFlip(before, press.el);
});
function endPress() {
  if (!press) return;
  const { el, dragging } = press;
  press = null;
  document.body.classList.remove("dock-dragging");
  if (!dragging) return;
  el.classList.remove("dragging");
  el.style.translate = "";
  const next = $$("#macDock .dtile[data-id]").map((t) => t.dataset.id);
  if (next.join() !== S.order.join()) { S.order = next; persist(); renderRows(); renderButtons(); }
}
$("#macDock").addEventListener("pointerup", endPress);
$("#macDock").addEventListener("pointercancel", endPress);

$("#dockRows").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mv]");
  if (!b) return;
  const id = b.closest("li").dataset.id;
  const appIds = S.order.filter((x) => S.items[x].kind === "app");
  const i = appIds.indexOf(id), j = i + Number(b.dataset.mv);
  if (j < 0 || j >= appIds.length) return;
  const next = [...S.order];
  const a = next.indexOf(appIds[i]), c = next.indexOf(appIds[j]);
  [next[a], next[c]] = [next[c], next[a]];
  setOrder(next);
  $(`#dockRows li[data-id="${id}"] [data-mv="${b.dataset.mv}"]`)?.focus();
});

// ---------------------------------------------------------------- ações

$$("[data-sort]").forEach((b) => { b.onclick = () => sortDock(b.dataset.sort); });
$("#readBtn").onclick = () => readDock({ keepOrder: false });
$("#resetBtn").onclick = () => setOrder([...S.base], "De volta à ordem do Dock de hoje");

$("#applyBtn").onclick = () => {
  const moved = $("#changedMeta").textContent;
  modal(`
    <div class="sheet-body">
      <h3>Aplicar no Dock?</h3>
      <p>Os apps fixos do Dock vão ficar na ordem da prévia (${esc(moved)}). O Dock some e volta em um segundo: é assim que o macOS lê a ordem nova.</p>
      ${S.demo
        ? `<div class="note">Este é o Dock de demonstração, com apps inventados. Abra o Swipeless no seu Mac para aplicar no Dock de verdade.</div>`
        : `<p>Antes, o Swipeless guarda uma cópia do Dock de hoje. Para desfazer, use <b>Voltar o Dock à ordem anterior</b>.</p>`}
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-act="close" type="button">Cancelar</button>
      <button class="btn accent" data-act="apply" type="button" ${S.demo ? "disabled" : ""}>Aplicar no Dock</button>
    </div>`);
};

$("#restoreBtn").onclick = () => {
  const last = S.backups[0];
  const when = last ? new Date(last.time * 1000).toLocaleString("pt-BR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  modal(`
    <div class="sheet-body">
      <h3>Voltar à ordem anterior?</h3>
      <p>O Dock volta para a cópia guardada em ${esc(when)}, antes do último Aplicar. Tamanho, posição e os outros ajustes do Dock não mudam.</p>
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-act="close" type="button">Cancelar</button>
      <button class="btn primary" data-act="restore" type="button">Voltar o Dock</button>
    </div>`);
};

$("#modal").addEventListener("click", async (e) => {
  if (e.target.id === "modal") return e.target.close();
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (!act) return;
  $("#modal").close();
  if (act === "close") return;
  if (S.demo) return toast("Dock de demonstração: nada muda no Dock deste Mac");
  S.busy = true;
  renderButtons();
  try {
    if (act === "apply") {
      const res = await api("/api/dock/apply", { order: S.order, signature: S.signature });
      toast(res.changed ? "Pronto: o Dock está na ordem nova" : "O Dock já estava nessa ordem");
    } else {
      await api("/api/dock/restore", {});
      toast("O Dock voltou à ordem anterior");
    }
    localStorage.removeItem(STORE);
    S.busy = false;
    await readDock({ keepOrder: false });
  } catch (err) {
    toast(err.message);
  } finally {
    S.busy = false;
    renderButtons();
  }
});

function modal(html) {
  const d = $("#modal");
  d.innerHTML = html;
  if (!d.open) d.showModal();
  d.querySelector(".btn.accent, .btn.primary")?.focus();
}

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.innerHTML = `<span>${esc(msg)}</span>`;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 4200);
}

readDock();
