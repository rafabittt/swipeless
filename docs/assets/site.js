// Site do Swipeless. Sem dependências. Sem JavaScript vira uma página estática;
// com prefers-reduced-motion as animações somem, mas tudo continua funcionando.
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lang = document.documentElement.lang || "pt-BR";
  const pt = lang.startsWith("pt");
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const fmt = new Intl.NumberFormat(lang);

  // ---------- nav ----------
  const nav = $(".nav");
  const onScroll = () => nav && nav.classList.toggle("scrolled", scrollY > 30);
  addEventListener("scroll", onScroll, { passive: true }); onScroll();

  // ---------- reveal + gatilhos por seção ----------
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add("in");
    e.target.dispatchEvent(new CustomEvent("enter"));
    io.unobserve(e.target);
  }), { threshold: .18 });
  $$(".rv, [data-enter]").forEach((el) => io.observe(el));

  const tween = (from, to, dur, set) => {
    if (reduce || from === to) return set(to);
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 4);
      set(Math.round(from + (to - from) * e));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  // ---------- Tela de Início de brinquedo ----------
  // [id, nome pt, nome en, cor, aberturas no mês]. Apps inventados, sem marcas.
  const APPS = [
    ["fotos", "Fotos", "Photos", "#f4f1ea", 410], ["cam", "Câmera", "Camera", "#3a3a3c", 360], ["mail", "Email", "Mail", "#2f80ed", 520],
    ["social", "Social", "Social", "#e1306c", 900], ["videos", "Vídeos", "Videos", "#ff1f3d", 640], ["mapas", "Mapas", "Maps", "#4cbf55", 150],
    ["banco", "Banco", "Bank", "#8a05be", 260], ["comida", "Comida", "Food", "#d81e2c", 220], ["news", "Notícias", "News", "#232323", 120],
    ["taxi", "Táxi", "Rides", "#111111", 110], ["pod", "Podcasts", "Podcasts", "#9b59ff", 90], ["agenda", "Agenda", "Calendar", "#ffffff", 300],
    ["notas", "Notas", "Notes", "#f7c948", 190], ["clima", "Clima", "Weather", "#4f8ff7", 80], ["trab", "Trabalho", "Work", "#4a154b", 340],
    ["reun", "Reunião", "Meetings", "#2d8cff", 25], ["treino", "Treino", "Workout", "#c6f432", 60], ["livros", "Livros", "Books", "#ff9500", 40],
    ["jogos", "Jogos", "Games", "#ff3ea5", 70], ["xadrez", "Xadrez", "Chess", "#6b8e23", 30], ["trad", "Tradutor", "Translate", "#0a6cff", 35],
    ["arq", "Arquivos", "Files", "#64a0ff", 20], ["senhas", "Senhas", "Passwords", "#8e8e93", 15], ["relogio", "Relógio", "Clock", "#1c1c1e", 45],
    ["calc", "Calculadora", "Calculator", "#ff9f0a", 50], ["lemb", "Lembretes", "Reminders", "#fbfbfb", 120], ["viagem", "Viagem", "Travel", "#ff5a5f", 12],
    ["voos", "Voos", "Flights", "#003580", 8], ["loja", "Loja", "Shop", "#ee4d2d", 65], ["cupons", "Cupons", "Coupons", "#ffe600", 18],
    ["saude", "Saúde", "Health", "#ff2d55", 40], ["meditar", "Meditar", "Meditate", "#ff7a00", 22], ["radio", "Rádio", "Radio", "#c2185b", 28],
    ["series", "Séries", "Shows", "#b20710", 140], ["filmes", "Filmes", "Movies", "#1a98ff", 30], ["forum", "Fórum", "Forum", "#ff4500", 210],
    ["docs", "Docs", "Docs", "#4285f4", 40], ["planilhas", "Planilhas", "Sheets", "#1fa463", 35], ["invest", "Investir", "Invest", "#00b386", 25],
    ["idiomas", "Idiomas", "Languages", "#58cc02", 55], ["receitas", "Receitas", "Recipes", "#ffb703", 14], ["pets", "Pets", "Pets", "#a0522d", 10],
  ];
  const DOCK = [["tel", "Telefone", "Phone", "#34c759"], ["nav", "Navegador", "Browser", "#1a8cff"], ["chat", "Chat", "Chat", "#25d366"], ["mus", "Música", "Music", "#fa2d48"]];
  const T = pt
    ? { page: "Página", moved: "Arrumação sua", same: "Mesmo número de swipes do início", less: (p) => `${p}% menos swipes`, more: (p) => `${p}% mais swipes`, live: (n, d) => `${n} swipes estimados. ${d}.`, at: (p) => `página ${p}`, acts: { messy: "Bagunçada", az: "Ordem alfabética", color: "Agrupar por cor", usage: "Mais usados na página 1" } }
    : { page: "Page", moved: "Your own arrangement", same: "Same number of swipes as the start", less: (p) => `${p}% fewer swipes`, more: (p) => `${p}% more swipes`, live: (n, d) => `${n} estimated swipes. ${d}.`, at: (p) => `page ${p}`, acts: { messy: "Messy", az: "Alphabetical", color: "Group by color", usage: "Most used on page 1" } };

  const toy = $("[data-toy]");
  if (toy) {
    const PAGES = 3, CELLS = 16, SLOTS = PAGES * CELLS;
    const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const name = (a) => (pt ? a[1] : a[2]);
    const info = new Map(APPS.map((a) => [a[0], { id: a[0], name: name(a), color: a[3], w: a[4] }]));
    const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
    const hsl = (hex) => {
      const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
      if (!d) return { h: 0, s: 0, l };
      const s = d / (1 - Math.abs(2 * l - 1));
      let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return { h: (h * 60 + 360) % 360, s, l };
    };

    // um mês de uso simulado: só as aberturas pela Tela de Início (o Dock não custa swipe)
    const rand = rng(27);
    const total = APPS.reduce((s, a) => s + a[4], 0);
    const events = Array.from({ length: 900 }, () => {
      let x = rand() * total;
      for (const a of APPS) { x -= a[4]; if (x <= 0) return a[0]; }
      return APPS[0][0];
    });
    // a mesma conta do app: cada abertura custa as páginas entre onde você está e onde o app está
    const cost = (pos) => {
      const page = new Map();
      pos.forEach((id, i) => id && page.set(id, Math.floor(i / CELLS)));
      let cur = 0, c = 0;
      for (const e of events) { const p = page.get(e); c += Math.abs(p - cur); cur = p; }
      return c;
    };
    const fill = (ids) => Array.from({ length: SLOTS }, (_, i) => ids[i] ?? null);
    const shuffled = (() => { const ids = APPS.map((a) => a[0]), r = rng(11); for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; } return ids; })();
    const ARR = {
      messy: () => fill(shuffled),
      az: () => fill(APPS.map((a) => a[0]).sort((a, b) => info.get(a).name.localeCompare(info.get(b).name, lang))),
      color: () => fill(APPS.map((a) => a[0]).sort((a, b) => {
        const A = hsl(info.get(a).color), B = hsl(info.get(b).color);
        const ga = A.s < .12, gb = B.s < .12;   // brancos, cinzas e pretos no fim
        if (ga !== gb) return ga ? 1 : -1;
        return ga ? B.l - A.l : A.h - B.h || A.l - B.l;
      })),
      usage: () => {
        // como no app: os mais usados na página 1 e, dentro da página, embaixo (onde o polegar alcança)
        const ids = APPS.map((a) => a[0]).sort((a, b) => info.get(b).w - info.get(a).w);
        const out = [];
        for (let p = 0; p < PAGES; p++) out.push(...ids.slice(p * CELLS, (p + 1) * CELLS).reverse());
        return fill(out);
      },
    };

    // um símbolo simples por app (traço de 2px, cor do texto do ícone)
    const c = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
    const p = (d) => `<path d="${d}"/>`;
    const G = {
      fotos: p("M3 18l5-6 4 4 3-3 6 5") + c(16, 8, 2), cam: p("M4 8h3l2-2h6l2 2h3v11H4z") + c(12, 13, 3.5),
      mail: p("M3 6h18v12H3zM3 7l9 6 9-6"), social: p("M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"),
      videos: `<path d="M9 7l8 5-8 5z" fill="currentColor"/>`, mapas: p("M12 21s-6-6-6-11a6 6 0 0 1 12 0c0 5-6 11-6 11z") + c(12, 10, 2),
      banco: p("M4 10h16M6 10v7M10 10v7M14 10v7M18 10v7M3 20h18M12 4l8 4H4z"), comida: p("M5 3v5a2 2 0 0 0 4 0V3M7 10v11M17 21V3c-2 1.5-3 4-3 7s1 3 3 3"),
      news: p("M4 5h16v14H4zM8 9h8M8 13h8M8 16h5"), taxi: p("M4 17v-5l2.5-5h11l2.5 5v5zM5 17v2M19 17v2M8 13.5h.01M16 13.5h.01"),
      pod: p("M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4"), agenda: p("M4 5h16v15H4zM4 10h16M8 3v4M16 3v4"),
      notas: p("M5 4h14v16H5zM8 9h8M8 13h8M8 17h5"), clima: p("M7 18h10a4 4 0 0 0 0-8 5 5 0 0 0-9.6 1.5A3.3 3.3 0 0 0 7 18z"),
      trab: p("M3 7h18v13H3zM9 7V4h6v3M3 12h18"), reun: p("M3 7h12v10H3zM15 11l6-3v8l-6-3"),
      treino: p("M6 8v8M3 10v4M18 8v8M21 10v4M6 12h12"), livros: p("M4 19V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h13"),
      jogos: p("M7 8h10a4 4 0 0 1 4 4v2a3 3 0 0 1-5.4 1.8L15 15H9l-.6.8A3 3 0 0 1 3 14v-2a4 4 0 0 1 4-4zM8 10.5v3M6.5 12h3M15.5 11.5h.01M17.5 13h.01"),
      xadrez: c(12, 6, 2.5) + p("M9.5 9.5h5l1 6.5h-7zM7 20h10l-1-4H8z"), trad: c(12, 12, 9) + p("M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"),
      arq: p("M3 6h6l2 2h10v11H3z"), senhas: c(8, 15, 4) + p("M11 12l8-8M16 7l2 2M14 9l2 2"),
      relogio: c(12, 12, 8.5) + p("M12 7v5l3 2"), calc: p("M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01"),
      lemb: p("M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M11 6h9M11 12h9M11 18h9"), viagem: p("M5 7h14v13H5zM9 7V4h6v3M9 11v5M15 11v5"),
      voos: p("M21 3L3 11l7 3 3 7zM10 14L21 3"), loja: p("M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0"),
      cupons: p("M3 12V4h8l10 10-8 8zM7.5 7.5h.01"), saude: p("M3 12h4l2-4 3 8 2-4h7"),
      meditar: p("M12 20c-5 0-8-3-8-8 5 0 8 3 8 8zm0 0c5 0 8-3 8-8-5 0-8 3-8 8zm0 0V10M12 10c-2-2-2-4.5 0-6.5 2 2 2 4.5 0 6.5"),
      radio: p("M3 9h18v11H3zM7 9l10-5M7 14.5h4") + c(16, 14.5, 2.5), series: p("M3 5h18v12H3zM8 21h8M12 17v4"),
      filmes: p("M4 10h16v10H4zM4 10l-.5-4 16-2 .5 4zM8.5 5.5l2 3.8M13.5 4.8l2 3.8"), forum: p("M4 5h16v11H9l-5 4z"),
      docs: p("M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"), planilhas: p("M4 4h16v16H4zM4 10h16M4 15h16M10 4v16"),
      invest: p("M3 17l6-6 4 4 8-8M15 7h6v6"), idiomas: p("M4 6h8M8 4v2M5 14c3-2 5-5 6-8M7 10c1 2 3 3.5 5 4.5M13 20l4-9 4 9M14.4 17h5.2"),
      receitas: p("M7 14a4 4 0 0 1-.6-7.9A5 5 0 0 1 15.6 5 4 4 0 0 1 17 12.7V14zM7 14v5h10v-5"),
      pets: c(6.5, 10, 1.6) + c(10, 6.5, 1.6) + c(14, 6.5, 1.6) + c(17.5, 10, 1.6) + p("M8 17.5c0-3 2-5.5 4-5.5s4 2.5 4 5.5c0 2-2 2.5-4 2.5s-4-.5-4-2.5z"),
      tel: p("M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"),
      nav: c(12, 12, 9) + p("M15.5 8.5l-2 5-5 2 2-5z"), chat: p("M4 19l1.4-4.1A8 8 0 1 1 9 18.6z"),
      mus: p("M9 18V5l11-2v13") + c(6, 18, 3) + c(17, 16, 3),
    };
    const phones = $("[data-phones]", toy);
    const tileEl = (id, color, label) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "tile"; b.dataset.id = id;
      const glyph = G[id] ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${G[id]}</svg>` : label.slice(0, 2);
      b.innerHTML = `<span class="ic${lum(color) > .72 ? " light" : ""}" style="background:${color}" aria-hidden="true">${glyph}</span><span class="lb" aria-hidden="true">${label}</span>`;
      b.setAttribute("aria-label", label);
      return b;
    };
    const slots = [];
    for (let p = 0; p < PAGES; p++) {
      const ph = document.createElement("div");
      ph.className = "tphone";
      ph.setAttribute("role", "group");
      ph.setAttribute("aria-label", `${T.page} ${p + 1}`);
      ph.innerHTML = `<header><small>0${p + 1}</small>${T.page} ${p + 1}</header><div class="tscreen"><span class="time" aria-hidden="true">9:41</span><div class="tgrid"></div><div class="tdots" aria-hidden="true">${[0, 1, 2].map((i) => `<i${i === p ? ' class="on"' : ""}></i>`).join("")}</div><div class="tdock"></div></div>`;
      const grid = $(".tgrid", ph);
      for (let i = 0; i < CELLS; i++) { const s = document.createElement("div"); s.className = "slot"; s.dataset.slot = p * CELLS + i; grid.appendChild(s); slots.push(s); }
      DOCK.forEach((d) => { const t = tileEl(d[0], d[3], pt ? d[1] : d[2]); t.disabled = true; t.tabIndex = -1; $(".tdock", ph).appendChild(t); });
      phones.appendChild(ph);
    }
    // no celular só cabe uma página: pontinhos embaixo mostram que dá para arrastar
    const pager = document.createElement("div");
    pager.className = "tpager"; pager.setAttribute("aria-hidden", "true");
    pager.innerHTML = Array.from({ length: PAGES }, () => "<i></i>").join("");
    phones.after(pager);
    const pdots = [...pager.children];
    const paged = () => {
      const over = phones.scrollWidth - phones.clientWidth > 4;
      phones.classList.toggle("over", over);
      pager.hidden = !over;
      if (!over) return;
      const max = phones.scrollWidth - phones.clientWidth, x = phones.scrollLeft;
      const at = Math.round((x / max) * (PAGES - 1));
      pdots.forEach((d, i) => d.classList.toggle("on", i === at));
      phones.classList.toggle("end", x >= max - 4);
    };
    phones.addEventListener("scroll", paged, { passive: true });
    addEventListener("resize", paged);
    requestAnimationFrame(paged);
    const tiles = new Map(APPS.map((a) => [a[0], tileEl(a[0], a[3], name(a))]));

    let pos = ARR.messy();
    const start = cost(pos);
    let shown = start, sel = null;
    const n0 = $("[data-n0]", toy), n1 = $("[data-n1]", toy), b0 = $("[data-b0]", toy), b1 = $("[data-b1]", toy), dl = $("[data-delta]", toy), live = $("[data-live]", toy);
    n0.textContent = fmt.format(start);

    const place = (animate, lead) => {
      const first = new Map();
      if (animate && !reduce) tiles.forEach((t, id) => first.set(id, t.getBoundingClientRect()));
      if (lead && first.size) first.set(lead.id, lead.rect);
      pos.forEach((id, i) => { if (id) { const t = tiles.get(id); if (t.parentElement !== slots[i]) slots[i].appendChild(t); } });
      tiles.forEach((t, id) => {
        const i = pos.indexOf(id);
        t.setAttribute("aria-label", `${info.get(id).name}, ${T.at(Math.floor(i / CELLS) + 1)}`);
      });
      if (!first.size) return;
      let k = 0;
      pos.forEach((id) => {
        if (!id) return;
        const t = tiles.get(id), a = first.get(id), b = t.getBoundingClientRect();
        const dx = a.left - b.left, dy = a.top - b.top;
        if (!dx && !dy) return;
        t.style.transition = "none";
        t.style.transform = `translate(${dx}px, ${dy}px)`;
        t.offsetWidth;
        t.style.transition = `transform .7s cubic-bezier(.22, 1, .36, 1) ${Math.min(k++ * 9, 380)}ms`;
        t.style.transform = "";
      });
    };
    const score = (label) => {
      const now = cost(pos);
      const max = Math.max(start, now) || 1;
      b0.style.height = (start / max) * 110 + "px";
      b1.style.height = (now / max) * 110 + "px";
      tween(shown, now, 900, (v) => (n1.textContent = fmt.format(v)));
      shown = now;
      const pct = Math.round(Math.abs(1 - now / start) * 100);
      const [cls, txt] = now < start && pct ? ["good", T.less(pct)] : now > start && pct ? ["bad", T.more(pct)] : ["muted", T.same];
      dl.className = "delta " + cls; dl.textContent = txt;
      if (label) live.textContent = `${label}: ${T.live(fmt.format(now), txt)}`;
    };
    const pressed = (act) => $$(".act", toy).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.act === act)));
    const arrange = (act) => {
      unselect();
      pos = ARR[act]();
      pressed(act);
      place(true);
      score(T.acts[act]);
    };
    $$(".act", toy).forEach((b) => b.addEventListener("click", () => arrange(b.dataset.act)));

    // mover à mão: clique num app e depois em outro lugar, ou arraste (mouse)
    const unselect = () => { if (sel) tiles.get(sel).classList.remove("sel"); sel = null; };
    const moveTo = (id, slot, lead) => {
      const from = pos.indexOf(id);
      if (from === slot) return;
      [pos[from], pos[slot]] = [pos[slot], pos[from]];
      pressed(null);
      place(true, lead);
      score(T.moved);
    };
    let drag = null, justDragged = false;
    phones.addEventListener("click", (e) => {
      if (justDragged) { justDragged = false; return; }
      const t = e.target.closest(".tile"), s = e.target.closest(".slot");
      if (!s) return;
      const id = t && t.dataset.id;
      if (!sel) { if (id) { sel = id; t.classList.add("sel"); } return; }
      if (id === sel) return unselect();
      const from = sel; unselect();
      moveTo(from, +s.dataset.slot);
    });
    addEventListener("keydown", (e) => { if (e.key === "Escape") unselect(); });
    phones.addEventListener("pointerdown", (e) => {
      const t = e.target.closest(".slot .tile");
      if (!t || e.pointerType !== "mouse" || e.button !== 0) return;
      drag = { t, id: t.dataset.id, x: e.clientX, y: e.clientY, on: false, over: null };
    });
    addEventListener("pointermove", (e) => {
      if (!drag) return;
      if (!drag.on) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
        unselect();
        const r = drag.t.getBoundingClientRect();
        drag.on = true; drag.dx = drag.x - r.left; drag.dy = drag.y - r.top;
        drag.g = drag.t.cloneNode(true); drag.g.className = "tile ghost"; drag.g.removeAttribute("aria-label");
        document.body.appendChild(drag.g);
        drag.t.classList.add("lift");
        document.body.style.cursor = "grabbing";
      }
      drag.g.style.transform = `translate(${e.clientX - drag.dx}px, ${e.clientY - drag.dy}px)`;
      const s = document.elementFromPoint(e.clientX, e.clientY)?.closest(".slot");
      if (s !== drag.over) { drag.over?.classList.remove("over"); drag.over = s; s?.classList.add("over"); }
    });
    addEventListener("pointerup", () => {
      if (!drag) return;
      const d = drag; drag = null;
      if (!d.on) return;
      justDragged = true; setTimeout(() => (justDragged = false), 0);
      document.body.style.cursor = "";
      d.over?.classList.remove("over");
      const rect = d.g.getBoundingClientRect();
      d.g.remove(); d.t.classList.remove("lift");
      if (d.over) moveTo(d.id, +d.over.dataset.slot, { id: d.id, rect });
    });

    place(false);
    b0.style.height = "110px"; b1.style.height = "110px";
    n1.textContent = fmt.format(start);
    dl.className = "delta muted"; dl.textContent = T.same;
  }

  // ---------- bento: barras de swipes contam ao entrar ----------
  $$("[data-count]").forEach((el) => {
    const to = +el.dataset.count, host = el.closest("[data-enter]");
    if (!host || reduce) return;
    el.textContent = fmt.format(0);
    host.addEventListener("enter", () => tween(0, to, 1500, (v) => (el.textContent = fmt.format(v))));
  });

  // ---------- bento: arrumação rápida acende um botão por vez ----------
  const quick = $("[data-quick]");
  if (quick && !reduce) {
    quick.addEventListener("enter", () => {
      $$(".quick span", quick).forEach((s, i) => {
        setTimeout(() => s.classList.add("on"), 400 + i * 520);
        setTimeout(() => s.classList.remove("on"), 400 + i * 520 + 700);
      });
    });
  }

  // ---------- bento: modo de otimizar ----------
  const seg = $("[data-seg]");
  if (seg) {
    const desc = $(".seg-desc", seg);
    $$("button", seg).forEach((b) => b.addEventListener("click", () => {
      $$("button", seg).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      desc.textContent = b.dataset.desc;
    }));
  }

  // ---------- bento: o pedido se escreve sozinho ----------
  const ask = $("[data-ask]");
  if (ask) {
    const typed = $(".typed", ask), text = typed.dataset.text;
    if (reduce) typed.textContent = text;
    else ask.addEventListener("enter", () => {
      let i = 0;
      const tick = () => {
        typed.textContent = text.slice(0, ++i);
        typed.insertAdjacentHTML("beforeend", '<span class="caret"></span>');
        if (i < text.length) setTimeout(tick, 55 + Math.random() * 60);
        else setTimeout(() => { typed.textContent = text; }, 2400);
      };
      setTimeout(tick, 500);
    });
  }

  // ---------- tour: abas (nada troca sozinho) ----------
  const show = $(".show");
  if (show) {
    const tabs = $$(".tab", show), imgs = $$(".screens img", show), cap = $(".caption", show);
    const go = (i, focus) => {
      tabs.forEach((t, j) => { t.setAttribute("aria-selected", String(j === i)); t.tabIndex = j === i ? 0 : -1; });
      imgs.forEach((im, j) => { im.classList.toggle("on", j === i); j === i ? im.removeAttribute("aria-hidden") : im.setAttribute("aria-hidden", "true"); });
      cap.textContent = tabs[i].dataset.caption;
      if (focus) tabs[i].focus();
    };
    tabs.forEach((t, i) => {
      t.addEventListener("click", () => go(i, true));
      t.addEventListener("keydown", (e) => {
        const n = tabs.length, k = { ArrowRight: (i + 1) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
        if (k !== undefined) { e.preventDefault(); go(k, true); }
      });
    });
    go(0);
    // no celular o print fica em tamanho legível e dá para arrastar para o lado
    const pan = $(".pan", show);
    if (pan) {
      const edge = () => pan.classList.toggle("end", pan.scrollLeft >= pan.scrollWidth - pan.clientWidth - 4);
      pan.addEventListener("scroll", edge, { passive: true });
      addEventListener("resize", edge);
      edge();
    }
  }

  // ---------- segurança: as palavras acendem no scroll ----------
  const man = $(".manifesto");
  if (man && !reduce) {
    const words = $$(".w", man);
    let ticking = false;
    const lit = () => {
      ticking = false;
      const r = man.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (innerHeight * .85 - r.top) / (r.height + innerHeight * .35)));
      const n = Math.round(p * words.length);
      words.forEach((w, i) => w.classList.toggle("lit", i < n));
    };
    addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(lit); } }, { passive: true });
    lit();
  }

  // ---------- dados ao vivo do GitHub: estrelas, versão, tamanho e link do .dmg ----------
  const REPO = "rafabittt/swipeless";
  const cache = (k, f) => {
    try { const c = JSON.parse(sessionStorage.getItem(k)); if (c && Date.now() - c.t < 6e5) return Promise.resolve(c.v); } catch {}
    return f().then((v) => { try { sessionStorage.setItem(k, JSON.stringify({ t: Date.now(), v })); } catch {} return v; });
  };
  const get = (u) => fetch(u, { headers: { Accept: "application/vnd.github+json" } }).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
  cache("sw-repo", () => get(`https://api.github.com/repos/${REPO}`).then((j) => ({ stars: j.stargazers_count })))
    .then(({ stars }) => stars >= 10 && $$("[data-stars]").forEach((el) => { el.querySelector("b").textContent = new Intl.NumberFormat(lang, { notation: "compact" }).format(stars); el.hidden = false; }))
    .catch(() => {});
  cache("sw-rel", () => get(`https://api.github.com/repos/${REPO}/releases/latest`).then((j) => {
    const dmg = (j.assets || []).find((a) => a.name.endsWith(".dmg"));
    return { tag: j.tag_name, url: dmg && dmg.browser_download_url, size: dmg && dmg.size };
  })).then(({ tag, url, size }) => {
    if (url) $$("[data-dl]").forEach((a) => (a.href = url));
    const v = (tag || "").replace(/^v/, "");
    if (v) $$("[data-version]").forEach((el) => (el.textContent = v));
    if (size) $$("[data-size]").forEach((el) => (el.textContent = (size / 1e6).toLocaleString(lang, { maximumFractionDigits: 1 }) + " MB"));
  }).catch(() => {});
})();
