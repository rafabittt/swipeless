# Swipeless para agentes de IA

O Swipeless expõe o rascunho do layout numa API HTTP local. Um agente lê, reescreve
e devolve; a pessoa vê a mudança na tela na hora e decide se aplica no iPhone.
**Nenhuma rota de agente grava no iPhone.** Só o botão Aplicar faz isso.

Servidor: `http://127.0.0.1:5178` pelo código, ou `http://127.0.0.1:5188` no Swipeless.app (precisa estar com a página aberta).

## Ler

```bash
curl -s http://127.0.0.1:5178/api/draft
```

```jsonc
{
  "rev": 12,                       // mande de volta como baseRev
  "items": {                       // tudo que existe no aparelho (sem as pastas)
    "app.whatsapp": { "name": "WhatsApp", "kind": "app", "cat": "Social", "opens30d": 812 },
    "w-clima":      { "name": "Clima", "kind": "widget", "w": 2, "h": 2, "opens30d": 0 }
  },
  "layout": {
    "pages": [
      { "id": "p1", "name": "Página 1",
        "cells": ["w-clima", null, "app.x", "app.waze", /* … cols × rows posições, linha a linha */] }
    ],
    "dock":  ["app.telefone", "app.safari", "app.mensagens", "app.spotify"],
    "bank":  [],
    "folders": { "fold-util": { "name": "Utilidades", "apps": ["app.calculadora", "app.relogio"] } }
  },
  "grid": { "cols": 4, "rows": 6, "dock": 4, "folderCols": 3, "folderRows": 3 }  // a do aparelho lido
}
```

## Escrever

Mande o layout inteiro de volta. É tudo ou nada.

```bash
curl -s -X PUT http://127.0.0.1:5178/api/draft \
  -H 'Content-Type: application/json' \
  -d '{"baseRev": 12, "layout": { ... }, "note": "Apps por cor"}'
```

`note` aparece para a pessoa na tela. Respostas:

- `200 {"ok": true, "rev": 13}`: aceito, já está na tela (com Desfazer).
- `409`: o layout mudou desde a sua leitura. Leia de novo.
- `422 {"error": "LAYOUT_REJECTED", "problems": [...]}`: corrija tudo e reenvie.

Para conferir sem aplicar: `POST /api/validate` com `{"layout": ...}`.

## Dock do Mac

- `GET /api/dock`: apps do Dock do Mac (`items` com `id` `t0`…`tN`, `label`, `bundle`, `path`),
  `signature` e cópias de segurança (`backups`).
- `GET /api/dock/usage`: uso por app (`source` = `screentime` em minutos ou `spotlight` em aberturas).
- `POST /api/dock/apply` `{"order": [ids], "signature": "..."}`: `order` precisa ter todos os ids,
  uma vez cada. Guarda uma cópia e reinicia o Dock. Só com OK do usuário.
- `POST /api/dock/restore` `{"name"?: "dock-....plist"}`: volta a ordem da última cópia (ou da escolhida).
- Modo demonstração (`python3 server.py` sem o pymobiledevice3): `/api/dock` e `/api/dock/usage` devolvem
  um Dock inventado (`"demo": true`), e `apply`/`restore` respondem `403` sem mexer no Dock.

## Regras

- Todo item de `items` aparece **exatamente uma vez**: numa célula, no Dock, no banco ou numa pasta.
- Não dá para tirar um app da Tela de Início pelo layout: o iOS põe de volta todo app que faltar.
- `cells` tem `grid.cols × grid.rows` posições (índice = linha × cols + coluna). No iPhone é 4 × 6;
  outros aparelhos (iPhone Duo, iPad) informam a própria grade na leitura. Um widget ocupa `w × h` células a partir
  da posição onde está; as outras células que ele cobre ficam `null` e não podem ter nada.
- Dock: até `grid.dock` apps ou pastas (4 no iPhone), sem widgets.
- Pastas: só apps, nunca vazias. Para criar, invente um id (`"fold-cor-azul"`), ponha em `folders`
  e coloque esse id numa célula, no Dock ou no banco. Pasta que some de `folders` é apagada.
- Página que some de `pages` é apagada; uma página nova precisa de um `id` novo.
- O Aplicar exige o banco vazio.

## Dicas

- Menos swipes: os apps com mais `opens30d` na página 1; numa página, os mais usados
  embaixo (o polegar alcança melhor). O Dock não custa swipe.
- A interface já faz A–Z, cor, pastas por tipo e otimização sem agente. O agente serve
  para pedidos livres: "jogos numa pasta na última página", "trabalho na página 2"…
