// iPhone de demonstração: uma Tela de Início bagunçada de propósito, com uso
// simulado de 30 dias. Os ícones vêm da App Store (ou do seu iPhone, se já foi lido);
// sem internet, cada app vira um ladrilho com cor e glifo.

import { CELLS, GRID } from "./engine.js";

// nome, categoria, cor, glifo, peso de uso (aberturas/mês aproximadas), bundle id
const APPS = [
  ["WhatsApp", "Social", "#25D366", "✆", 1400, "net.whatsapp.WhatsApp"],
  ["Instagram", "Social", "#E1306C", "◎", 900, "com.burbn.instagram"],
  ["TikTok", "Entretenimento", "#111111", "♪", 1100, "com.zhiliaoapp.musically"],
  ["X", "Social", "#1A1A1A", "✕", 620, "com.atebits.Tweetie2"],
  ["Telegram", "Social", "#2AABEE", "➤", 240, "ph.telegra.Telegraph"],
  ["Discord", "Social", "#5865F2", "◉", 380, "com.hammerandchisel.discord"],
  ["Reddit", "Social", "#FF4500", "◕", 210, "com.reddit.Reddit"],
  ["Threads", "Social", "#2B2B2B", "@", 90, "com.burbn.barcelona"],
  ["LinkedIn", "Social", "#0A66C2", "in", 70, "com.linkedin.LinkedIn"],
  ["Gmail", "Produtividade", "#EA4335", "✉", 520, "com.google.Gmail"],
  ["Notion", "Produtividade", "#F2F0EA", "N", 260, "notion.id"],
  ["Calendário", "Produtividade", "#F4F4F4", "31", 300, "com.apple.mobilecal"],
  ["Notas", "Produtividade", "#F7C948", "✎", 190, "com.apple.mobilenotes"],
  ["Lembretes", "Produtividade", "#FFFFFF", "☑", 120, "com.apple.reminders"],
  ["Slack", "Produtividade", "#4A154B", "#", 340, "com.tinyspeck.chatlyio"],
  ["Drive", "Produtividade", "#1FA463", "△", 60, "com.google.Drive"],
  ["Docs", "Produtividade", "#4285F4", "≡", 40, "com.google.Docs"],
  ["Zoom", "Produtividade", "#2D8CFF", "▶", 25, "us.zoom.videomeetings"],
  ["Teams", "Produtividade", "#5B5FC7", "T", 18, "com.microsoft.skype.teams"],
  ["Nubank", "Finanças", "#8A05BE", "nu", 260, "com.nu.iphone"],
  ["Itaú", "Finanças", "#EC7000", "it", 90, "com.itau.iphone.varejo"],
  ["Inter", "Finanças", "#FF7A00", "in", 70, "br.com.intermedium"],
  ["PicPay", "Finanças", "#21C25E", "P$", 80, "com.picpay.PicPay"],
  ["Mercado Pago", "Finanças", "#00B1EA", "mp", 60, "com.mercadopago.MercadoPago"],
  ["Binance", "Finanças", "#F3BA2F", "◆", 12, "com.czzhao.binance"],
  ["Netflix", "Entretenimento", "#E50914", "N", 140, "com.netflix.Netflix"],
  ["YouTube", "Entretenimento", "#FF0000", "▶", 640, "com.google.ios.youtube"],
  ["Prime Video", "Entretenimento", "#1A98FF", "P", 30, "com.amazon.aiv.AIVApp"],
  ["Twitch", "Entretenimento", "#9146FF", "◧", 45, "tv.twitch"],
  ["Disney+", "Entretenimento", "#113CCF", "D+", 20, "com.disney.disneyplus"],
  ["Spotify", "Música", "#1DB954", "≋", 560, "com.spotify.client"],
  ["Shazam", "Música", "#0088FF", "S", 30, "com.shazam.Shazam"],
  ["SoundCloud", "Música", "#FF5500", "☁", 15, "com.soundcloud.TouchApp"],
  ["Fotos", "Fotos e Vídeo", "#FFFFFF", "✿", 410, "com.apple.mobileslideshow"],
  ["Câmera", "Fotos e Vídeo", "#3A3A3C", "◉", 360, "com.apple.camera"],
  ["CapCut", "Fotos e Vídeo", "#0D0D0D", "✂", 70, "com.lemon.lvoverseas"],
  ["Lightroom", "Fotos e Vídeo", "#31A8FF", "Lr", 35, "com.adobe.lrmobilephone"],
  ["VSCO", "Fotos e Vídeo", "#F2F2F2", "◯", 10, "co.visualsupply.cam"],
  ["Uber", "Viagem", "#000000", "U", 110, "com.ubercab.UberClient"],
  ["99", "Viagem", "#FFDD00", "99", 60, "com.99taxis"],
  ["Waze", "Viagem", "#33CCFF", "☺", 150, "com.waze.iphone"],
  ["Mapas", "Viagem", "#5AC85A", "⌖", 130, "com.apple.Maps"],
  ["Airbnb", "Viagem", "#FF5A5F", "⌂", 12, "com.airbnb.app"],
  ["Booking", "Viagem", "#003580", "B.", 8, "com.booking.BookingApp"],
  ["iFood", "Comida", "#EA1D2C", "if", 220, "br.com.brainweb.ifood"],
  ["Rappi", "Comida", "#FF441F", "R", 40, "com.grability.rappi"],
  ["Zé Delivery", "Comida", "#FFC600", "Zé", 25, "com.modelonow"],
  ["Mercado Livre", "Compras", "#FFE600", "ML", 120, "com.3mosquitos.MercadoLibre"],
  ["Amazon", "Compras", "#FF9900", "a", 80, "com.amazon.Amazon"],
  ["Shopee", "Compras", "#EE4D2D", "S", 65, "com.beeasy.shopee.br"],
  ["Shein", "Compras", "#222222", "SH", 30, "zzkko.com.ZZKKO"],
  ["Saúde", "Saúde", "#FF2D55", "♥", 40, "com.apple.Health"],
  ["Strava", "Saúde", "#FC4C02", "⋀", 55, "com.strava.stravaride"],
  ["Headspace", "Saúde", "#FF7E1D", "●", 14, "com.getsomeheadspace.headspace"],
  ["Ajustes", "Utilidades", "#8E8E93", "⚙", 150, "com.apple.Preferences"],
  ["Relógio", "Utilidades", "#1C1C1E", "◷", 90, "com.apple.mobiletimer"],
  ["Calculadora", "Utilidades", "#FF9F0A", "±", 70, "com.apple.calculator"],
  ["Arquivos", "Utilidades", "#1E88E5", "▤", 45, "com.apple.DocumentsApp"],
  ["Senhas", "Utilidades", "#34C759", "⚿", 35, "com.apple.Passwords"],
  ["Tradutor", "Utilidades", "#0A84FF", "文", 20, "com.apple.Translate"],
  ["App Store", "Utilidades", "#0D84FF", "A", 50, "com.apple.AppStore"],
  ["Duolingo", "Educação", "#58CC02", "◔", 95, "com.duolingo.DuolingoMobile"],
  ["Kindle", "Educação", "#1F2B3A", "K", 40, "com.amazon.Lassen"],
  ["Clash Royale", "Jogos", "#2E6BD6", "♛", 75, "com.supercell.scroll"],
  ["NYT Games", "Jogos", "#6AAA64", "W", 30, "com.magmic.NYTCrosswords09"],
  ["Chess.com", "Jogos", "#769656", "♞", 35, "com.chess.iphone"],
  ["g1", "Notícias", "#C4170C", "g1", 60, "com.globo.iG1"],
  ["Folha", "Notícias", "#111111", "F", 20, "br.com.folha.app"],
];

const DOCK = ["Telefone", "Safari", "Mensagens", "Spotify"];
const DOCK_APPS = [
  ["Telefone", "Utilidades", "#34C759", "✆", 260, "com.apple.mobilephone"],
  ["Safari", "Utilidades", "#0A84FF", "⊕", 480, "com.apple.mobilesafari"],
  ["Mensagens", "Social", "#30D158", "✉", 700, "com.apple.MobileSMS"],
];

const WIDGETS = [
  { id: "w-clima", name: "Clima", w: 2, h: 2, color: "#3B82F6", style: "weather" },
  { id: "w-agenda", name: "Agenda", w: 4, h: 2, color: "#F97316", style: "agenda" },
];

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const slug = (s) => "app." + s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");

export function buildDemo() {
  const rand = rng(20261208);
  const items = {};
  const weights = new Map();
  for (const [name, cat, color, glyph, w, bundleId] of [...APPS, ...DOCK_APPS]) {
    const id = slug(name);
    items[id] = { id, kind: "app", name, cat, color, glyph, bundleId, icon: `/icons/store/${bundleId}.png` };
    weights.set(id, w);
  }
  for (const w of WIDGETS) items[w.id] = { ...w, kind: "widget" };

  const dock = DOCK.map(slug);
  // pasta "Utilidades" pré-existente com alguns apps
  const folderApps = ["Calculadora", "Relógio", "Tradutor", "Senhas", "Arquivos"].map(slug);
  const folders = { "fold-util": { name: "Utilidades", apps: folderApps } };

  // embaralha o resto (bagunça proposital): usados de verdade caem nas últimas páginas
  const pool = Object.keys(items).filter(
    (id) => items[id].kind === "app" && !dock.includes(id) && !folderApps.includes(id),
  );
  pool.sort((a, b) => (weights.get(a) ?? 0) * (0.4 + rand()) - (weights.get(b) ?? 0) * (0.4 + rand()));
  // um pouco de aleatoriedade extra
  for (let i = pool.length - 1; i > 0; i--) {
    if (rand() < 0.35) {
      const j = Math.floor(rand() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  }

  const pages = [];
  const mk = (n) => ({ id: `p${n}`, name: `Página ${n}`, cells: Array(CELLS).fill(null) });
  for (let n = 1; n <= 4; n++) pages.push(mk(n));
  pages[0].cells[0] = "w-clima";
  pages[1].cells[0] = "w-agenda";
  pages[2].cells[5] = "fold-util";

  const queue = [...pool];
  for (const page of pages) {
    const blocked = new Set();
    const cover = (w, h) => { for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) blocked.add(r * GRID.cols + c); };
    if (page.cells[0] === "w-clima") cover(2, 2);
    if (page.cells[0] === "w-agenda") cover(4, 2);
    for (let i = 0; i < CELLS && queue.length; i++) {
      if (blocked.has(i) || page.cells[i]) continue;
      if (rand() < 0.08) continue; // algumas lacunas, como na vida real
      page.cells[i] = queue.shift();
    }
  }
  const bank = [];
  while (queue.length) bank.push(queue.shift());
  if (bank.length) {
    // o que sobrar vira uma 5ª página
    const p5 = mk(5);
    bank.splice(0).forEach((id, i) => (p5.cells[i] = id));
    pages.push(p5);
  }

  const layout = { pages, dock, bank, folders };
  const events = simulateUsage(items, weights, rand);
  return { items, layout, events, device: { name: "iPhone de demonstração", model: "iPhone 17 Pro", ios: "27.2", demo: true } };
}

// 30 dias de aberturas: amostra pelo peso, com "próximo app" correlacionado.
function simulateUsage(items, weights, rand) {
  const ids = [...weights.keys()];
  const total = ids.reduce((s, id) => s + weights.get(id), 0);
  const pick = () => {
    let r = rand() * total;
    for (const id of ids) {
      r -= weights.get(id);
      if (r <= 0) return id;
    }
    return ids[ids.length - 1];
  };
  const pairs = new Map([
    [slug("Instagram"), slug("WhatsApp")],
    [slug("Gmail"), slug("Calendário")],
    [slug("Slack"), slug("Notion")],
    [slug("Uber"), slug("Waze")],
    [slug("Câmera"), slug("Fotos")],
    [slug("iFood"), slug("Nubank")],
  ]);
  const events = [];
  let last = null;
  for (let k = 0; k < 9000; k++) {
    const next = last && pairs.has(last) && rand() < 0.45 ? pairs.get(last) : pick();
    events.push(next);
    last = next;
  }
  return events;
}
