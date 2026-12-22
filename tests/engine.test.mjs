// Testes das regras do layout: node --test tests/engine.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { buildDemo } from "../web/demo.js";
import * as E from "../web/engine.js";

const page = (...cells) => ({ id: "p1", name: "Página 1", cells: [...cells, ...Array(24 - cells.length).fill(null)] });
const apps = (cats) => Object.fromEntries(Object.entries(cats).map(([id, cat]) => [id, { kind: "app", name: id, ...(cat && { cat }) }]));
const allItems = (L) => [...L.pages.flatMap((p) => p.cells), ...L.dock, ...L.bank, ...Object.values(L.folders).flatMap((f) => f.apps)]
  .filter((id) => id && !L.folders[id]).sort();

test("melhorar o layout não perde itens e não piora", () => {
  const { layout, items, events } = buildDemo();
  for (const mode of ["preserve", "total"]) {
    const r = E.optimize(layout, items, events, mode);
    assert.deepEqual(allItems(r.layout), allItems(layout), mode);
    assert.ok(E.swipeCost(r.layout, events) <= E.swipeCost(layout, events), mode);
  }
});

test("pastas por tipo", () => {
  const { layout, items } = buildDemo();
  const r = E.foldersByType(layout, items);
  assert.deepEqual(allItems(r.layout), allItems(layout));
  assert.match(r.msg, /pastas criadas por tipo/);
});

test("pastas por tipo usa a pasta do mesmo nome que está no Dock", () => {
  const L = { pages: [page("b", "c")], dock: ["f"], bank: [], folders: { f: { name: "Jogos", apps: ["a"] } } };
  const r = E.foldersByType(L, apps({ a: "Jogos", b: "Jogos", c: "Jogos" }));
  assert.deepEqual(r.layout.folders, { f: { name: "Jogos", apps: ["a", "b", "c"] } });
  assert.equal(r.msg, "2 apps guardados nas pastas do mesmo tipo");
});

test("pastas por tipo: uma pasta no singular, e nada a fazer quando não há tipo", () => {
  const L = { pages: [page("a", "b")], dock: [], bank: [], folders: {} };
  assert.equal(E.foldersByType(L, apps({ a: "Jogos", b: "Jogos" })).msg, "1 pasta criada por tipo");
  assert.ok(!E.foldersByType(L, apps({ a: null, b: null })).layout);
  assert.ok(!E.foldersByType(L, apps({ a: "Jogos", b: "Música" })).layout);
});

test("um grupo grande não some ao ir para um Dock quase cheio", () => {
  const items = apps({ a: null, b: null, c: null, d: null, e: null });
  const L = { pages: [page("d", "e")], dock: ["a", "b", "c"], bank: [], folders: {} };
  const r = E.placeGroup(L, items, ["d", "e"], { kind: "dock" });
  assert.deepEqual(r.layout.dock, ["a", "b", "c", "d"]);
  assert.deepEqual(allItems(r.layout), allItems(L));
  assert.equal(r.msg, "Só coube 1 de 2 no Dock");
  assert.ok(!E.placeGroup(r.layout, items, ["e"], { kind: "dock" }).layout);
});

test("conta as aberturas que ficaram dentro de pastas", () => {
  const { layout, items, events } = buildDemo();
  const after = E.foldersByType(layout, items).layout;
  assert.ok(E.folderOpens(after, events) > E.folderOpens(layout, events));
  const L = { pages: [page("f", "b")], dock: [], bank: [], folders: { f: { name: "Jogos", apps: ["a"] } } };
  assert.equal(E.folderOpens(L, ["a", "b", "a"]), 2);
});
