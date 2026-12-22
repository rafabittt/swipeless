// Site do Swipeless. Sem dependências. Sem JavaScript vira uma página estática;
// com prefers-reduced-motion as animações somem, mas tudo continua funcionando.
(() => {
  const lang = document.documentElement.lang || "pt-BR";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // ---------- nav ----------
  const nav = $(".nav");
  const onScroll = () => nav && nav.classList.toggle("scrolled", scrollY > 30);
  addEventListener("scroll", onScroll, { passive: true }); onScroll();

  // ---------- tour: abas (nada troca sozinho) ----------
  const show = $(".show");
  if (show) {
    const tabs = $$(".tab", show), shots = $$(".shot", show), cap = $(".caption", show);
    const go = (i, focus) => {
      tabs.forEach((t, j) => { t.setAttribute("aria-selected", String(j === i)); t.tabIndex = j === i ? 0 : -1; });
      shots.forEach((s, x) => s.classList.toggle("on", x === i));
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
    // as outras telas só baixam quando alguém chega perto das abas
    const warm = () => $$("img", show).forEach((im) => { im.loading = "eager"; });
    ["pointerenter", "focusin", "touchstart"].forEach((e) => $(".tabs", show).addEventListener(e, warm, { once: true, passive: true }));
    // no celular o print fica em tamanho legível e dá para arrastar para o lado
    const pan = $(".pan", show);
    if (pan) {
      const edge = () => pan.classList.toggle("end", pan.scrollLeft >= pan.scrollWidth - pan.clientWidth - 4);
      pan.addEventListener("scroll", edge, { passive: true });
      addEventListener("resize", edge);
      edge();
    }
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
