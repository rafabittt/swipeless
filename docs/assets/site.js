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

    const phones = $("[data-phones]", toy);
    const tileEl = (id, color, label) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "tile"; b.dataset.id = id;
      const glyph = label.slice(0, 2);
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
