// Validação do texto rico (JSON do Tiptap) no servidor: só nós, marcas e atributos conhecidos.
// Também aceita texto puro (conteúdo antigo). Devolve { stored, text } ou lança erro de validação.
const NODES = new Set(['doc', 'paragraph', 'text', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'codeBlock', 'hardBreak', 'horizontalRule']);
const MARKS = new Set(['bold', 'italic', 'strike', 'code', 'underline', 'link']);
const SAFE_HREF = /^(https?:|mailto:)/i;
const BLOCKS = new Set(['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote']);

function clean(node, depth, ctx) {
  if (depth > 40) throw new Error('documento muito aninhado');
  if (!node || typeof node !== 'object' || !NODES.has(node.type)) throw new Error('conteúdo com formato não suportado');
  if (++ctx.count > 20000) throw new Error('documento grande demais');
  const out = { type: node.type };
  if (node.type === 'text') {
    if (typeof node.text !== 'string' || !node.text) throw new Error('texto inválido');
    out.text = node.text;
    ctx.text.push(node.text);
    if (Array.isArray(node.marks)) {
      const marks = [];
      for (const m of node.marks) {
        if (!m || !MARKS.has(m.type)) continue; // marca desconhecida é descartada
        if (m.type === 'link') {
          const href = String(m.attrs?.href || '');
          if (!SAFE_HREF.test(href) || href.length > 2000) continue;
          marks.push({ type: 'link', attrs: { href } });
        } else marks.push({ type: m.type });
      }
      if (marks.length) out.marks = marks;
    }
    return out;
  }
  if (node.type === 'heading') out.attrs = { level: [2, 3].includes(node.attrs?.level) ? node.attrs.level : 2 };
  if (node.type === 'orderedList' && Number.isInteger(node.attrs?.start)) out.attrs = { start: Math.max(1, Math.min(node.attrs.start, 100000)) };
  if (node.type === 'codeBlock' && typeof node.attrs?.language === 'string' && /^[\w+-]{1,30}$/.test(node.attrs.language)) out.attrs = { language: node.attrs.language };
  if (node.type === 'hardBreak') ctx.text.push('\n');
  if (Array.isArray(node.content) && node.content.length) out.content = node.content.map((c) => clean(c, depth + 1, ctx));
  if (BLOCKS.has(node.type)) ctx.text.push('\n');
  return out;
}

export function normalizeRich(value, { maxBytes = 200_000 } = {}) {
  if (typeof value !== 'string') throw new Error('conteúdo inválido');
  if (value.length > maxBytes) throw new Error('conteúdo grande demais');
  const s = value.trim();
  if (s.startsWith('{')) {
    let doc;
    try { doc = JSON.parse(s); } catch { doc = null; }
    if (doc && doc.type === 'doc') {
      const ctx = { count: 0, text: [] };
      const cleaned = clean(doc, 0, ctx);
      const text = ctx.text.join('').replace(/\n{3,}/g, '\n\n').trim();
      return { stored: text ? JSON.stringify(cleaned) : '', text };
    }
  }
  return { stored: s, text: s }; // texto puro
}
