# Swipeless: organize os apps do iPhone pelo Mac

O Swipeless é um app de Mac grátis e open source para organizar a Tela de Início do iPhone. Veja
todas as páginas lado a lado, arrume os apps do iPhone pelo computador, à mão ou automaticamente
(por cor, ordem alfabética ou uso), veja quantos swipes você economiza e mande o layout novo para o
iPhone pelo cabo quando quiser.

Precisa de um Mac com Apple silicon (M1 ou mais novo) e de um cabo USB de dados. Sem conta e sem
instalar nada no iPhone.

![Swipeless com o iPhone de demonstração](docs/screenshot.png)

**Site:** [rafabitt.com.br/swipeless](https://rafabitt.com.br/swipeless/) · [Mais apps grátis](https://rafabitt.com.br/)

[Read in English](README.md)

## Baixar

Baixe o `.dmg` em [Releases](https://github.com/rafabittt/swipeless/releases/latest), abra e arraste o **Swipeless** para Aplicativos.
Precisa de um Mac com Apple silicon (M1 ou mais novo).

O app é assinado com Developer ID e notarizado, então abre normalmente. Na primeira vez, o macOS
só pergunta se você quer abrir um app baixado da internet: clique em **Abrir**.

Para sincronizar o uso real, ligue o **Swipeless** em **Ajustes do Sistema → Privacidade e
Segurança → Acesso Total ao Disco**, depois feche e abra o app de novo.

Para gerar o app a partir do código: `sh scripts/build-mac.sh 0.1.8` (só precisa do
[uv](https://docs.astral.sh/uv/)).

## Rodar pelo código

```bash
python3 server.py
```

Abre `http://127.0.0.1:5178` com um iPhone de demonstração (uso simulado de 30 dias).
Sem dependências.

Com um iPhone de verdade (cabo USB de dados, toque em Confiar):

```bash
uv run --with pymobiledevice3 python server.py
```

Depois clique em **Ler iPhone**. Nada muda no aparelho até **Aplicar no iPhone**, e o
layout atual é salvo antes em `~/.swipeless/backups/`.

## O que dá para fazer

- Arrastar apps, pastas e widgets entre páginas, Dock e **Banco de Apps** (troca de lugar ao soltar em cima).
- **Selecionar vários**: arraste um laço em volta, depois clique onde devem ir (ou arraste o grupo).
  Shift/⌘-clique adiciona à seleção. Delete manda para o banco.
- **Pastas**: solte um app sobre uma pasta para pôr dentro; segure ⌥ ao soltar sobre um app para criar
  uma pasta; ou selecione vários e clique em Criar pasta. Clique duas vezes para abrir, renomear, reordenar.
- **Páginas**: nova, apagar (itens vão para o banco), mover, renomear.
- **Clique direito** em app, pasta ou página: selecionar, criar pasta, mandar para o Banco,
  desfazer pasta, renomear, mover ou apagar página.
- **Ícones reais**: lidos do seu iPhone. No iPhone de demonstração vêm da App Store (busca pública
  por bundle id, só para os apps da demo; ficam em `~/.swipeless/icons/store`). Sem internet, cada
  app vira um ladrilho com cor e glifo.
- **Arrumação rápida**: ordem alfabética, agrupar por cor, **tirar tudo das pastas**
  (cada app ocupa o lugar da pasta, na ordem; pastas do Dock vão para o fim das páginas).
- **Trazer apps da Biblioteca**: grava o layout (mesmo sem mudanças) para o iOS pôr na Tela de Início
  todos os apps que estão só na Biblioteca de Apps. Depois de gravar, o Swipeless lê o iPhone de novo e
  lista o que veio, para você arrumar.
- **Otimizar** pelo uso: *Manter páginas* (só reordena) ou *Eficiência total*.
- **Swipes estimados**: leitura inicial × layout atual.
- **Uso real do iPhone**: *Sincronizar uso do iPhone* lê, no Mac, o Tempo de Uso que o iPhone
  sincroniza (últimos 30 dias, na ordem). Conta só as aberturas pela Tela de Início, que são as que custam swipe. Precisa de *Compartilhar entre dispositivos*
  ligado no iPhone e de Acesso Total ao Disco para o app que abre o Swipeless (ex.: Terminal,
  com `sh ~/.swipeless/run.sh`). Só lê; nada sai do Mac. Detalhes em `usage.py`.
- **Pedido em texto** ("mais usados na página 1"…) e uma **API para agentes**
  (Claude Code, Codex) em `AGENTS.md`.
- **Dock do Mac** (novo): a aba *Dock do Mac* mostra o Dock do seu Mac e ordena os apps por cor
  (arco-íris), mais usados primeiro, A–Z ou invertido, ou à mão, arrastando. *Aplicar no Dock*
  guarda uma cópia antes e só muda a ordem dos apps: Finder, pastas, Lixeira e apps recentes
  ficam onde estão. *Voltar o Dock à ordem anterior* desfaz a última mudança. "Mais usados" vem
  do Tempo de Uso do Mac quando o Swipeless tem Acesso Total ao Disco; senão, das aberturas
  contadas pelo Spotlight. No modo demonstração (`python3 server.py` sem o pymobiledevice3), a aba
  mostra um Dock inventado, com uso simulado, e o *Aplicar no Dock* e o Voltar ficam desligados.
- Desfazer/Refazer (⌘Z / ⇧⌘Z), Voltar ao início, Exportar JSON, Importar uso (.json).

## Privacidade e segurança

- Tudo roda no seu Mac, em `127.0.0.1`. Seus apps, layout e uso não saem dele. Os únicos pedidos
  para fora são a busca pública da App Store pelos ícones dos apps da demonstração e, no app de Mac,
  a consulta da última versão no GitHub (`releases/latest`, ao abrir e a cada poucas horas).
- **Atualização (app de Mac):** quando sai uma versão nova, um aviso oferece "Atualizar e reiniciar".
  Ele baixa o `.dmg` do GitHub Releases, confere o SHA-256 com o que o GitHub publica, confere a
  assinatura, o bundle id e a versão, troca o app no lugar e abre de novo. Se a pasta do app não
  aceitar gravação ou alguma conferência falhar, nada é trocado e a página da versão abre no navegador.
- O servidor recusa pedidos vindos de outros sites abertos no navegador.
- Todo Aplicar salva antes um backup do layout da Tela de Início (a posição dos apps, não os dados
  deles). Para restaurar, com o iPhone conectado (no app de Mac, troque a porta `5178` por `5188`):

  ```bash
  curl -s http://127.0.0.1:5178/api/backups
  curl -s -X POST http://127.0.0.1:5178/api/restore -H 'Content-Type: application/json' -d '{"name": "2026-12-08_18-42-39.plist"}'
  ```

## Limites

- A escrita no iPhone (`setIconState`) foi testada num aparelho real (iOS 27.2.1): aplicar e
  restaurar o backup funcionam. O iOS empacota os ícones em ordem: lacunas entre apps não são mantidas.
- **Ao gravar, o iOS coloca na Tela de Início os apps que estavam só na Biblioteca de Apps.**
  Eles entram no fim, depois do layout enviado, e o Swipeless lista quais foram. Para devolvê-los,
  segure cada um → Remover App → Remover da Tela de Início. Restaurar o backup não resolve isso.
- **Tirar um app da Tela de Início não dá pelo cabo.** O serviço do SpringBoard só lê e grava o
  layout inteiro; não tem comando de "Remover da Tela de Início". Mandar o layout sem o app não
  adianta: no iPhone testado o iOS o pôs de volta (Dicas e Starbucks), mesmo com *Apps Recém-Baixados*
  em *Somente Biblioteca de Apps*. Só no iPhone: segurar o app → Remover App → Remover da Tela de Início.
- O uso real foi conferido com um iPhone no iOS 27.2.1. Se a Apple mudar o formato, o leitor tenta
  descobrir os campos pelos dados. Sem acesso ao Tempo de Uso, dá para importar um JSON
  (`{"com.burbn.instagram": 812, ...}` ou uma lista de aberturas).
- A grade vem do próprio aparelho na leitura (colunas, linhas, Dock e pastas), então o iPhone Duo
  funciona fechado ou aberto, cada um com a grade que ele informar. O desenho segue as telas do
  Duo nos perfis do Xcode (fechado 466 × 678 pt com a dobradiça à esquerda, aberto 951 × 669 pt deitado,
  com a dobra no meio). Na demonstração dá para ver o Duo, com a grade estimada pelo tamanho da tela.
  Ainda não foi testado num Duo de verdade.

## Arquivos

```
server.py      servidor (stdlib), API de rascunho e validação
device.py      ponte com o iPhone via pymobiledevice3 (opcional)
web/engine.js  regras do layout, edição, arrumações, otimização e swipes
web/app.js     interface: arrastar, laço, pastas, painel, modais
web/demo.js    iPhone de demonstração
app.py         o mesmo servidor numa janela própria (app de Mac)
scripts/       build-mac.sh: gera o Swipeless.app e o .dmg
usage.py       uso real: Tempo de Uso que o iPhone sincroniza com o Mac (só leitura)
```

## Licença

[MIT](LICENSE). Sem vínculo com a Apple. iPhone é marca registrada da Apple Inc.
