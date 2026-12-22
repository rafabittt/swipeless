// O pedido escrito, sem IA: só reconhece uma arrumação por vez.

// A ordem importa: o trecho que uma regra reconhece não conta para as seguintes
// ("tirar tudo das pastas" não é também "pastas por tipo").
const RULES = [
  [/(tira|tirar|desfa\w*|abr\w*|sem)\s.*pastas|sem pastas|unfold|ungroup/i, "unfold"],
  [/(apps (da|na) )?biblioteca( de apps)?|app library/i, "library"],
  [/desfa[zç]\w*|undo/i, "undo"],
  [/volt(a|ar) ao (in[ií]cio|come[cç]o)|reset|recome[cç]/i, "reset"],
  [/(ordem )?alfab\S*|\ba\s*(a|-|até)\s*z\b|\babc\b|alphabet/i, "az"],
  [/\bcor(es)?\b|colou?r|arco[- ]?[íi]ris/i, "color"],
  [/mant(er|endo|enha)|preserv|keep|minhas p[áa]ginas/i, "preserve"],
  [/pasta|folder|tipo|categori|type/i, "type"],
  [/mais usad|\buso\b|p[áa]gina (1|um)\b|page one|most used|swipe|otimiz|optimi|efici|r[áa]pid|menos/i, "total"],
];

export const INTENT_LABELS = {
  az: "Ordem alfabética",
  type: "Pastas por tipo",
  color: "Agrupar por cor",
  unfold: "Tirar tudo das pastas",
  total: "Mais usados na página 1",
  preserve: "Menos swipes, mantendo minhas páginas",
  library: "Trazer apps da Biblioteca",
  undo: "Desfazer",
  reset: "Voltar ao layout lido",
};

/** As arrumações citadas no pedido. Só dá para executar quando há exatamente uma. */
export function understand(text) {
  const found = [];
  let rest = text;
  for (const [re, action] of RULES) {
    if (!re.test(rest)) continue;
    found.push(action);
    rest = rest.replace(re, " | ");
  }
  // "menos swipes, mantendo minhas páginas" é um pedido só
  return found.includes("preserve") ? found.filter((a) => a !== "total") : found;
}
