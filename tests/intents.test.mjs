// Testes do pedido escrito: node --test tests/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { INTENT_LABELS, understand } from "../web/intents.js";

test("cada sugestão do topo é entendida como ela mesma", () => {
  for (const [action, label] of Object.entries(INTENT_LABELS)) if (action !== "reset") assert.deepEqual(understand(label), [action], label);
});

test("pedidos simples", () => {
  for (const [q, action] of [
    ["pastas por tipo", "type"], ["ordem alfabética", "az"], ["de a a z", "az"], ["mais usados na página 1", "total"],
    ["desfaz as pastas", "unfold"], ["desfaz", "undo"], ["volta ao início", "reset"], ["por cores", "color"], ["menos swipes", "total"],
  ]) assert.deepEqual(understand(q), [action], q);
});

test("pedido combinado mostra as duas partes, e o desconhecido nenhuma", () => {
  assert.deepEqual(understand("jogos numa pasta e o resto por uso"), ["type", "total"]);
  assert.deepEqual(understand("ordem alfabética e depois por cor"), ["az", "color"]);
  assert.deepEqual(understand("tira tudo das pastas e agrupa por cor"), ["unfold", "color"]);
  assert.deepEqual(understand("faz um café"), []);
});
