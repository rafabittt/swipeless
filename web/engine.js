// Regras do layout, edição e otimização. Funções puras: recebem um layout,
// devolvem um layout novo. O histórico de desfazer guarda só layouts.

// Grade da Tela de Início. Começa com a do iPhone (4×6, Dock 4, pasta 3×3); ao ler um
// aparelho, vem das métricas dele (iPhone Duo e outros têm grades próprias).
export const GRID = { cols: 4, rows: 6, dock: 4, folderCols: 3, folderRows: 3, folderPage: 9 };
export let CELLS = GRID.cols * GRID.rows;

export function setGrid(g = {}) {
  const n = (v, d, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : d);
  GRID.cols = n(g.cols, 4, 3, 10);
  GRID.rows = n(g.rows, 6, 3, 10);
  GRID.dock = n(g.dock, 4, 2, 8);
  GRID.folderCols = n(g.folderCols, 3, 2, 6);
  GRID.folderRows = n(g.folderRows, 3, 2, 6);
  GRID.folderPage = GRID.folderCols * GRID.folderRows;
  CELLS = GRID.cols * GRID.rows;
  return GRID;
}

export const clone = (x) => structuredClone(x);
const uid = (p) => `${p}${Math.random().toString(36).slice(2, 8)}`;

// ---------------------------------------------------------------- consultas

export function kindOf(L, items, id) {
  if (L.folders[id]) return "folder";
  return items[id]?.kind ?? "app";
}

export function nameOf(L, items, id) {
  if (L.folders[id]) return L.folders[id].name;
  return items[id]?.name ?? id;
}

export function sizeOf(L, items, id) {
  const it = items[id];
  return it && it.kind === "widget" && !L.folders[id] ? [it.w, it.h] : [1, 1];
}

export function occupancy(L, items, page) {
  const occ = Array(CELLS).fill(null);
  page.cells.forEach((id, i) => {
    if (!id) return;
    const [w, h] = sizeOf(L, items, id);
    const c = i % GRID.cols, r = Math.floor(i / GRID.cols);
    for (let dy = 0; dy < h; dy++)
      for (let dx = 0; dx < w; dx++)
        if (c + dx < GRID.cols && r + dy < GRID.rows) occ[(r + dy) * GRID.cols + c + dx] = id;
  });
  return occ;
}

export function fits(L, items, page, id, idx, occ = occupancy(L, items, page)) {
  const [w, h] = sizeOf(L, items, id);
  const c = idx % GRID.cols, r = Math.floor(idx / GRID.cols);
  if (c + w > GRID.cols || r + h > GRID.rows) return false;
  for (let dy = 0; dy < h; dy++)
    for (let dx = 0; dx < w; dx++) {
      const o = occ[(r + dy) * GRID.cols + c + dx];
      if (o && o !== id) return false;
    }
  return true;
}

export function locate(L, id) {
  for (let p = 0; p < L.pages.length; p++) {
    const i = L.pages[p].cells.indexOf(id);
    if (i >= 0) return { kind: "cell", p, i };
  }
  let i = L.dock.indexOf(id);
  if (i >= 0) return { kind: "dock", i };
  i = L.bank.indexOf(id);
  if (i >= 0) return { kind: "bank", i };
  for (const [fid, f] of Object.entries(L.folders)) {
    i = f.apps.indexOf(id);
    if (i >= 0) return { kind: "folder", fid, i };
  }
  return null;
}

export function pageIsEmpty(page) {
  return page.cells.every((c) => !c);
}

// ---------------------------------------------------------------- primitivas

function detach(L, id) {
  const loc = locate(L, id);
  if (!loc) return null;
  if (loc.kind === "cell") L.pages[loc.p].cells[loc.i] = null;
  else if (loc.kind === "dock") L.dock.splice(loc.i, 1);
  else if (loc.kind === "bank") L.bank.splice(loc.i, 1);
  else L.folders[loc.fid].apps.splice(loc.i, 1);
  return loc;
}

function put(L, items, id, loc) {
  if (loc.kind === "cell") L.pages[loc.p].cells[loc.i] = id;
  else if (loc.kind === "dock") L.dock.splice(loc.i, 0, id);
  else if (loc.kind === "folder" && kindOf(L, items, id) === "app") L.folders[loc.fid].apps.splice(loc.i, 0, id);
  else L.bank.splice(loc.kind === "bank" ? loc.i : L.bank.length, 0, id);
}

export function newPage(L, name) {
  const page = { id: uid("p"), name: name ?? `Página ${L.pages.length + 1}`, cells: Array(CELLS).fill(null) };
  L.pages.push(page);
  return page;
}

// Pastas vazias somem, como no iOS; pasta com um app só continua (é válida).
function cleanFolders(L) {
  for (const [fid, f] of Object.entries(L.folders)) {
    if (f.apps.length) continue;
    const loc = locate(L, fid);
    if (loc) detach(L, fid);
    delete L.folders[fid];
  }
}

const ok = (L, msg) => ({ ok: true, layout: L, msg });
const no = (msg) => ({ ok: false, msg });

// ---------------------------------------------------------------- edição

// Move um item para um alvo: {kind:'cell',p,i} | {kind:'dock',i} | {kind:'bank'} | {kind:'folder',fid}
// opts.merge: soltar sobre um app cria pasta (⌥ arrastando).
export function moveItem(layout, items, id, target, opts = {}) {
  const L = clone(layout);
  const kind = kindOf(L, items, id);
  const src = locate(L, id);
  if (!src) return no("Item não encontrado");

  if (target.kind === "bank") {
    detach(L, id);
    L.bank.push(id);
    cleanFolders(L);
    return ok(L);
  }

  if (target.kind === "folder") {
    if (target.fid === id) return no();
    if (kind !== "app") return no("Pastas guardam só apps");
    const apps = L.folders[target.fid].apps;
    if (src.kind === "folder" && src.fid === target.fid) {
      if (target.i == null || target.i === src.i) return no();
      apps.splice(src.i, 1);
      apps.splice(Math.min(target.i, apps.length), 0, id);
      return ok(L);
    }
    detach(L, id);
    apps.splice(Math.min(target.i ?? apps.length, apps.length), 0, id);
    cleanFolders(L);
    return ok(L);
  }

  if (target.kind === "dock") {
    if (kind === "widget") return no("Widgets não vão no Dock");
    const occupant = L.dock[target.i];
    if (src.kind === "dock") {
      L.dock.splice(src.i, 1);
      L.dock.splice(Math.min(target.i, L.dock.length), 0, id);
      return ok(L);
    }
    if (occupant && !target.insert) return swap(L, items, id, src, occupant, { kind: "dock", i: target.i });
    if (L.dock.length >= GRID.dock) return no("O Dock está cheio");
    detach(L, id);
    L.dock.splice(Math.min(target.i ?? L.dock.length, L.dock.length), 0, id);
    cleanFolders(L);
    return ok(L);
  }

  // célula de uma página
  const page = L.pages[target.p];
  if (!page) return no();
  if (kind === "widget") {
    detach(L, id);
    const occ = occupancy(L, items, page);
    if (!fits(L, items, page, id, target.i, occ)) return no("O widget não cabe aí");
    page.cells[target.i] = id;
    return ok(L);
  }
  const occ = occupancy(L, items, page);
  const occupant = occ[target.i];
  if (!occupant || occupant === id) {
    detach(L, id);
    page.cells[target.i] = id;
    cleanFolders(L);
    return ok(L);
  }
  const occKind = kindOf(L, items, occupant);
  if (occKind === "widget") return no("Já tem um widget aí");
  if (occKind === "folder" && kind === "app" && opts.merge) {
    detach(L, id);
    L.folders[occupant].apps.push(id);
    cleanFolders(L);
    return ok(L, `Adicionado a ${L.folders[occupant].name}`);
  }
  if (occKind === "app" && kind === "app" && opts.merge) {
    detach(L, id);
    const anchor = page.cells.indexOf(occupant);
    const fid = uid("fold-");
    L.folders[fid] = { name: suggestFolderName(items, [occupant, id]), apps: [occupant, id] };
    page.cells[anchor] = fid;
    cleanFolders(L);
    return ok(L, "Pasta criada");
  }
  const anchor = page.cells.indexOf(occupant);
  return swap(L, items, id, src, occupant, { kind: "cell", p: target.p, i: anchor });
}

function swap(L, items, id, src, occupant, dest) {
  detach(L, id);
  detach(L, occupant);
  put(L, items, id, dest);
  // o item deslocado vai para onde o outro estava (uma pasta não entra em pasta)
  let back = src;
  if (src.kind === "folder" && kindOf(L, items, occupant) !== "app") back = { kind: "bank", i: L.bank.length };
  put(L, items, occupant, back);
  cleanFolders(L);
  return ok(L);
}

export function suggestFolderName(items, ids) {
  const cats = ids.map((i) => items[i]?.cat).filter(Boolean);
  if (cats.length && cats.every((c) => c === cats[0])) return cats[0];
  return "Pasta";
}

// Vários itens de uma vez: "selecione e clique onde vão".
export function placeGroup(layout, items, ids, target) {
  let L = clone(layout);
  ids = ids.filter((id) => locate(L, id));
  if (!ids.length) return no();
  if (target.kind === "bank") {
    ids.forEach((id) => { detach(L, id); L.bank.push(id); });
  } else if (target.kind === "folder") {
    const apps = ids.filter((id) => kindOf(L, items, id) === "app" && id !== target.fid);
    if (!apps.length) return no("Pastas guardam só apps");
    apps.forEach((id) => { detach(L, id); L.folders[target.fid].apps.push(id); });
  } else if (target.kind === "dock") {
    let at = target.i ?? L.dock.length;
    const going = ids.filter((id) => kindOf(L, items, id) !== "widget" && !L.dock.includes(id));
    if (!going.length) return no(ids.some((id) => kindOf(L, items, id) === "widget") ? "Widgets não vão no Dock" : undefined);
    const free = Math.max(0, GRID.dock - L.dock.length);
    if (!free) return no("O Dock está cheio");
    for (const id of going.slice(0, free)) {
      detach(L, id);
      L.dock.splice(Math.min(at++, L.dock.length), 0, id);
    }
    if (going.length > free) {
      cleanFolders(L);
      return ok(L, `Só ${free === 1 ? "coube 1" : `couberam ${free}`} de ${going.length} no Dock`);
    }
  } else {
    ids.forEach((id) => detach(L, id));
    flowInto(L, items, ids, target.p, target.i);
  }
  cleanFolders(L);
  return ok(L);
}

// Põe ids em ordem de leitura a partir de (p, i), pulando ocupados; cria páginas se faltar.
export function flowInto(L, items, ids, p = 0, start = 0) {
  let cp = p, ci = start;
  const limit = L.pages.length + ids.length + 2;
  for (const id of ids) {
    const [w, h] = sizeOf(L, items, id);
    if (w > GRID.cols || h > GRID.rows) { L.bank.push(id); continue; } // widget maior que a grade deste aparelho
    let placed = false;
    for (let pp = cp; !placed; pp++) {
      if (pp >= L.pages.length) newPage(L);
      const page = L.pages[pp];
      const occ = occupancy(L, items, page);
      const from = pp === cp ? ci : 0;
      for (let i = from; i < CELLS; i++) {
        if (fits(L, items, page, id, i, occ)) {
          page.cells[i] = id;
          placed = true;
          if (w === 1 && h === 1) { cp = pp; ci = i + 1; }
          break;
        }
      }
      if (pp > limit) break; // segurança
    }
  }
}

export function createFolderFrom(layout, items, ids) {
  const L = clone(layout);
  const apps = ids.filter((id) => kindOf(L, items, id) === "app" && locate(L, id));
  if (!apps.length) return no("Selecione apps para criar uma pasta");
  const first = locate(L, apps[0]);
  apps.forEach((id) => detach(L, id));
  const fid = uid("fold-");
  L.folders[fid] = { name: suggestFolderName(items, apps), apps };
  let dest = first;
  if (first.kind === "folder") dest = { kind: "bank", i: L.bank.length };
  if (first.kind === "dock") dest = { kind: "dock", i: Math.min(first.i, L.dock.length) };
  if (first.kind === "bank") dest = { kind: "bank", i: Math.min(first.i, L.bank.length) };
  put(L, items, fid, dest);
  cleanFolders(L);
  return { ...ok(L, "Pasta criada"), fid };
}

export function dissolveFolder(layout, items, fid) {
  const L = clone(layout);
  const loc = locate(L, fid);
  const apps = [...L.folders[fid].apps];
  detach(L, fid);
  delete L.folders[fid];
  if (loc?.kind === "cell") flowInto(L, items, apps, loc.p, loc.i);
  else L.bank.push(...apps);
  return ok(L);
}

// Desfaz todas as pastas: cada app ocupa o lugar da pasta, na ordem de leitura, e o resto
// anda para frente (widgets ficam na página deles). Pastas do Dock vão para o fim das páginas.
export function unfoldAll(layout, items) {
  const L = clone(layout);
  const fids = Object.keys(L.folders);
  if (!fids.length) return no("Não há pastas para desfazer");
  const apps = fids.reduce((n, f) => n + L.folders[f].apps.length, 0);
  const ordered = [];
  const expand = (id) => (L.folders[id] ? L.folders[id].apps : [id]);
  L.pages.forEach((page) => page.cells.forEach((id, i) => {
    if (!id || kindOf(L, items, id) === "widget") return;
    page.cells[i] = null;
    ordered.push(...expand(id));
  }));
  L.dock = L.dock.filter((id) => { if (!L.folders[id]) return true; ordered.push(...L.folders[id].apps); return false; });
  L.bank = L.bank.flatMap(expand);
  L.folders = {};
  reflow(L, items, ordered);
  return ok(L, `${fids.length} ${fids.length === 1 ? "pasta desfeita" : "pastas desfeitas"}: ${apps} apps nas páginas`);
}

// Rascunho salvo com outra grade: refaz as páginas na ordem de leitura (widgets na página deles).
export function conform(layout, items) {
  if (!layout || (layout.pages.every((p) => p.cells.length === CELLS) && layout.dock.length <= GRID.dock)) return layout;
  const L = clone(layout);
  const widgets = [], loose = [];
  L.pages.forEach((page, p) => {
    page.cells.forEach((id) => { if (id) (kindOf(L, items, id) === "widget" ? widgets.push({ id, p }) : loose.push(id)); });
    page.cells = Array(CELLS).fill(null);
  });
  for (const w of widgets) flowInto(L, items, [w.id], w.p, 0);
  flowInto(L, items, [...loose, ...L.dock.splice(GRID.dock)], 0, 0);
  trimPages(L);
  return L;
}

export function renameFolder(layout, fid, name) {
  const L = clone(layout);
  L.folders[fid].name = name.trim() || "Pasta";
  return ok(L);
}

export function renamePage(layout, p, name) {
  const L = clone(layout);
  L.pages[p].name = name.trim() || `Página ${p + 1}`;
  return ok(L);
}

export function addPage(layout) {
  const L = clone(layout);
  newPage(L);
  return ok(L);
}

export function deletePage(layout, p) {
  const L = clone(layout);
  if (L.pages.length <= 1) return no("Precisa ficar ao menos uma página");
  const [page] = L.pages.splice(p, 1);
  page.cells.forEach((id) => id && L.bank.push(id));
  renumber(L);
  return ok(L);
}

export function movePage(layout, p, dir) {
  const L = clone(layout);
  const q = p + dir;
  if (q < 0 || q >= L.pages.length) return no();
  [L.pages[p], L.pages[q]] = [L.pages[q], L.pages[p]];
  renumber(L);
  return ok(L);
}

// ---------------------------------------------------------------- arrumações

const collator = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });

// Tira apps e pastas das páginas (widgets ficam) e devolve-os.
function liftLoose(L, items) {
  const loose = [];
  L.pages.forEach((page) =>
    page.cells.forEach((id, i) => {
      if (id && kindOf(L, items, id) !== "widget") { loose.push(id); page.cells[i] = null; }
    }),
  );
  return loose;
}

function trimPages(L) {
  // remove páginas vazias (mantém ao menos uma)
  L.pages = L.pages.filter((p) => !pageIsEmpty(p));
  if (!L.pages.length) newPage(L);
  renumber(L);
}

// Páginas com nome padrão acompanham a posição ("Página 3" que virou a 2ª vira "Página 2").
export function renumber(L) {
  L.pages.forEach((page, k) => { if (/^Página \d+$/.test(page.name)) page.name = `Página ${k + 1}`; });
}

// Reposiciona tudo: widgets primeiro (na página de origem, se ainda existir espaço
// para ela), depois os itens soltos em ordem de leitura.
function reflow(L, items, ordered) {
  const widgets = [];
  L.pages.forEach((page, p) => page.cells.forEach((id, i) => {
    if (id && kindOf(L, items, id) === "widget") { widgets.push({ id, p, i }); page.cells[i] = null; }
  }));
  const cells = ordered.length + widgets.reduce((n, w) => { const [a, b] = sizeOf(L, items, w.id); return n + a * b; }, 0);
  const pagesNeeded = Math.max(1, Math.ceil(cells / CELLS));
  for (const w of widgets) {
    const start = Math.min(w.p, pagesNeeded - 1);
    while (L.pages.length <= start) newPage(L);
    const page = L.pages[start];
    if (fits(L, items, page, w.id, w.i)) page.cells[w.i] = w.id;
    else flowInto(L, items, [w.id], start, 0);
  }
  flowInto(L, items, ordered, 0, 0);
  trimPages(L);
}

export function sortAZ(layout, items) {
  const L = clone(layout);
  const loose = liftLoose(L, items).sort((a, b) => collator.compare(nameOf(L, items, a), nameOf(L, items, b)));
  Object.values(L.folders).forEach((f) => f.apps.sort((a, b) => collator.compare(nameOf(L, items, a), nameOf(L, items, b))));
  reflow(L, items, loose);
  return ok(L, "Apps em ordem alfabética");
}

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hexToHsl(hex) {
  const n = parseInt((hex || "#888888").slice(1), 16);
  return rgbToHsl((n >> 16) & 255, (n >> 8) & 255, n & 255);
}

export function colorKey(hex) {
  const [h, s, l] = hexToHsl(hex);
  if (s < 0.18 || l < 0.12 || l > 0.92) return 1000 + (1 - l) * 100; // neutros no fim, do claro ao escuro
  return (h + 345) % 360; // começa nos vermelhos
}

export function sortByColor(layout, items) {
  const L = clone(layout);
  const loose = liftLoose(L, items);
  const apps = loose.filter((id) => !L.folders[id]).sort((a, b) => colorKey(items[a]?.color) - colorKey(items[b]?.color));
  const folders = loose.filter((id) => L.folders[id]).sort((a, b) => collator.compare(nameOf(L, items, a), nameOf(L, items, b)));
  reflow(L, items, [...apps, ...folders]);
  return ok(L, "Apps agrupados por cor");
}

export function foldersByType(layout, items) {
  if (!Object.values(items).some((it) => it.cat)) return no("O iPhone não informa o tipo dos apps. Para separar por tipo, conecte um agente de IA");
  const L = clone(layout);
  const loose = liftLoose(L, items);
  const groups = new Map();
  const singles = [];
  for (const id of loose) {
    if (L.folders[id]) { singles.push(id); continue; }
    const cat = items[id]?.cat;
    if (!cat) { singles.push(id); continue; }
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(id);
  }
  const placed = [];
  let joined = 0;
  for (const [cat, ids] of groups) {
    const existing = Object.values(L.folders).find((f) => f.name === cat); // na página, no Dock ou no banco
    if (existing) {
      existing.apps.push(...ids);
      joined += ids.length;
      continue;
    }
    if (ids.length < 2) { singles.push(...ids); continue; }
    const fid = uid("fold-");
    L.folders[fid] = { name: cat, apps: ids.sort((a, b) => collator.compare(nameOf(L, items, a), nameOf(L, items, b))) };
    placed.push(fid);
  }
  const ordered = [...placed, ...singles.filter((id) => L.folders[id])]
    .sort((a, b) => collator.compare(nameOf(L, items, a), nameOf(L, items, b)))
    .concat(singles.filter((id) => !L.folders[id]).sort((a, b) => collator.compare(nameOf(L, items, a), nameOf(L, items, b))));
  reflow(L, items, ordered);
  const n = placed.length;
  if (n) return ok(L, `${n} ${n === 1 ? "pasta criada" : "pastas criadas"} por tipo`);
  if (joined) return ok(L, `${joined} ${joined === 1 ? "app guardado" : "apps guardados"} nas pastas do mesmo tipo`);
  return no("Não há apps soltos do mesmo tipo para juntar");
}

// ---------------------------------------------------------------- uso e swipes

export function usageCounts(events) {
  const m = new Map();
  for (const e of events) m.set(e, (m.get(e) ?? 0) + 1);
  return m;
}

export function unitUsage(L, usage, id) {
  if (L.folders[id]) return L.folders[id].apps.reduce((s, a) => s + (usage.get(a) ?? 0), 0);
  return usage.get(id) ?? 0;
}

// Onde cada app "mora": índice da página, -1 no Dock, 'bank' no banco.
export function pageMap(L) {
  const m = new Map();
  const setUnit = (id, where) => {
    m.set(id, where);
    if (L.folders[id]) L.folders[id].apps.forEach((a) => m.set(a, where));
  };
  L.pages.forEach((page, p) => page.cells.forEach((id) => id && setUnit(id, p)));
  L.dock.forEach((id) => setUnit(id, -1));
  L.bank.forEach((id) => setUnit(id, "bank"));
  return m;
}

// Modelo de custo: abrir um app na página p estando na c custa |p−c| swipes
// e você fica em p. App do Dock: 0 e não muda a página. App no banco: sem estimativa.
export function swipeCost(L, events) {
  if (!events?.length) return null;
  const m = pageMap(L);
  // dentro de uma pasta, cada página de 9 apps a mais é um swipe a mais
  const inner = new Map();
  Object.values(L.folders).forEach((f) => f.apps.forEach((a, i) => inner.set(a, Math.floor(i / GRID.folderPage))));
  let cur = 0, cost = 0;
  for (const e of events) {
    const p = m.get(e);
    if (p === undefined) continue;
    if (p === "bank") return null;
    cost += inner.get(e) ?? 0;
    if (p === -1) continue;
    cost += Math.abs(p - cur);
    cur = p;
  }
  return cost;
}

// Aberturas de apps que estão dentro de pastas: cada uma pede um toque a mais, que swipeCost não conta.
export function folderOpens(L, events) {
  const inside = new Set(Object.values(L.folders).flatMap((f) => f.apps));
  return events.filter((e) => inside.has(e)).length;
}

// Quantas vezes o uso vai de uma página para outra: moves[de][para]. Com isso, o custo de
// cada ordem não depende do número de aberturas.
function pageMoves(seq, n) {
  const moves = Array.from({ length: n }, () => Array(n).fill(0));
  for (let k = 1; k < seq.length; k++) moves[seq[k - 1]][seq[k]]++;
  return moves;
}

// order[k] = página original na posição k; o uso começa na primeira posição.
function costForOrder(moves, first, order) {
  let cost = Math.max(0, order.indexOf(first));
  for (let i = 0; i < order.length; i++) {
    for (let j = i + 1; j < order.length; j++) cost += (moves[order[i]][order[j]] + moves[order[j]][order[i]]) * (j - i);
  }
  return cost;
}

function permutations(arr) {
  if (arr.length <= 1) return [arr];
  const out = [];
  arr.forEach((x, i) => permutations([...arr.slice(0, i), ...arr.slice(i + 1)]).forEach((p) => out.push([x, ...p])));
  return out;
}

// Dentro de uma página: menos usados no alto à esquerda (o polegar alcança melhor embaixo).
function arrangePage(L, items, page, usage) {
  const units = [];
  page.cells.forEach((id, i) => {
    if (id && kindOf(L, items, id) !== "widget") { units.push(id); page.cells[i] = null; }
  });
  units.sort((a, b) => unitUsage(L, usage, a) - unitUsage(L, usage, b));
  const occ = occupancy(L, items, page);
  const free = [];
  for (let i = 0; i < CELLS; i++) if (!occ[i]) free.push(i);
  // ocupa as últimas células livres, para os mais usados ficarem embaixo
  const slots = free.slice(free.length - units.length);
  units.forEach((id, k) => (page.cells[slots[k]] = id));
}

export function optimize(layout, items, events, mode = "preserve") {
  if (!events?.length) return no("Sem dados de uso para otimizar");
  const usage = usageCounts(events);
  const L = clone(layout);

  if (mode === "preserve") {
    if (L.bank.length) return no("Esvazie o Banco de Apps antes (Preservar minhas páginas)");
    const m = pageMap(L);
    const seq = events.map((e) => m.get(e)).filter((p) => typeof p === "number" && p >= 0);
    const idx = L.pages.map((_, i) => i);
    let order;
    if (L.pages.length <= 7) {
      const moves = pageMoves(seq, idx.length);
      let best = Infinity;
      for (const perm of permutations(idx)) {
        const c = costForOrder(moves, seq[0], perm);
        if (c < best) { best = c; order = perm; }
      }
    } else {
      const total = (p) => L.pages[p].cells.reduce((s, id) => s + (id ? unitUsage(L, usage, id) : 0), 0);
      order = idx.sort((a, b) => total(b) - total(a));
    }
    L.pages = order.map((i) => L.pages[i]);
    renumber(L);
    L.pages.forEach((page) => arrangePage(L, items, page, usage));
    return ok(L, "Páginas reordenadas para menos swipes");
  }

  // Eficiência total: qualquer app vai para qualquer página; widgets por último.
  const widgets = [];
  const units = [];
  L.pages.forEach((page) => page.cells.forEach((id) => {
    if (!id) return;
    (kindOf(L, items, id) === "widget" ? widgets : units).push(id);
  }));
  L.bank.forEach((id) => (kindOf(L, items, id) === "widget" ? widgets : units).push(id));
  L.bank = [];
  units.sort((a, b) => unitUsage(L, usage, b) - unitUsage(L, usage, a));
  const oldPages = L.pages;
  L.pages = [];
  for (let k = 0; k * CELLS < units.length; k++) {
    const page = oldPages[k] ?? { id: uid("p"), name: `Página ${k + 1}`, cells: [] };
    page.cells = Array(CELLS).fill(null);
    const chunk = units.slice(k * CELLS, (k + 1) * CELLS).reverse(); // menos usados primeiro
    chunk.forEach((id, j) => (page.cells[j] = id));
    L.pages.push(page);
  }
  if (!L.pages.length) newPage(L);
  // widgets: na última página onde couberem, senão numa página nova no fim
  for (const w of widgets) {
    let placed = false;
    for (let p = L.pages.length - 1; p >= 0 && !placed; p--) {
      const page = L.pages[p];
      const occ = occupancy(L, items, page);
      for (let i = 0; i < CELLS && !placed; i++) if (fits(L, items, page, w, i, occ)) { page.cells[i] = w; placed = true; }
    }
    if (!placed) newPage(L).cells[0] = w;
  }
  renumber(L);
  return ok(L, "Layout otimizado pelo seu uso");
}

// ---------------------------------------------------------------- diferenças

export function diffCount(a, b) {
  const ma = new Map(), mb = new Map();
  const index = (L, m) => {
    L.pages.forEach((p, pi) => p.cells.forEach((id, i) => id && m.set(id, `p${pi}:${i}`)));
    L.dock.forEach((id, i) => m.set(id, `d${i}`));
    L.bank.forEach((id, i) => m.set(id, `b${i}`));
    Object.entries(L.folders).forEach(([fid, f]) => f.apps.forEach((id, i) => m.set(id, `${fid}:${i}`)));
  };
  index(a, ma); index(b, mb);
  let n = 0;
  for (const [id, where] of mb) if (ma.get(id) !== where) n++;
  return n;
}
