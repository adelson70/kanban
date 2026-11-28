// Texto rico (Tiptap) para descrição e comentários.
// O conteúdo é guardado como JSON do Tiptap; textos antigos (texto puro) continuam funcionando.
// O pacote do Tiptap só é baixado quando um editor ou um texto rico é usado pela primeira vez.
import { h, icon, openPopover, hasOpenLayer } from './ui.js';

let tiptap = null;
export async function loadTiptap() {
  if (!tiptap) tiptap = await import('./vendor/tiptap.js');
  return tiptap;
}

const SAFE_HREF = /^(https?:|mailto:)/i;
function extensions(t, placeholder = '') {
  return [
    t.StarterKit.configure({
      heading: { levels: [2, 3] },
      link: {
        openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: 'https',
        protocols: ['http', 'https', 'mailto'],
        isAllowedUri: (url) => SAFE_HREF.test(url) || !/^[a-z][a-z0-9+.-]*:/i.test(url),
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
      },
    }),
    t.Placeholder.configure({ placeholder }),
  ];
}

// Valor guardado (JSON do Tiptap ou texto puro) -> documento do Tiptap
export function toDoc(value) {
  if (value && typeof value === 'object' && value.type === 'doc') return value;
  const s = typeof value === 'string' ? value : '';
  if (s.startsWith('{')) {
    try { const d = JSON.parse(s); if (d && d.type === 'doc') return d; } catch { /* texto puro */ }
  }
  const lines = s.split('\n');
  return { type: 'doc', content: lines.map((l) => (l ? { type: 'paragraph', content: [{ type: 'text', text: l }] } : { type: 'paragraph' })) };
}
export function docText(doc) {
  const out = [];
  (function walk(n) {
    if (!n) return;
    if (n.type === 'text') out.push(n.text || '');
    if (n.type === 'hardBreak') out.push('\n');
    (n.content || []).forEach(walk);
    if (['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote'].includes(n.type)) out.push('\n');
  })(doc);
  return out.join('').replace(/\n{3,}/g, '\n\n').trim();
}
export const isEmptyValue = (value) => !docText(toDoc(value));

// Renderiza para leitura. O HTML sai do schema do Tiptap (só nós e marcas conhecidos) e os links
// passam por uma checagem extra de protocolo; além disso o CSP bloqueia qualquer script em linha.
export async function renderRich(value, className = 'rich') {
  const el = h('div', { className });
  const doc = toDoc(value);
  try {
    const t = await loadTiptap();
    el.innerHTML = t.generateHTML(doc, extensions(t));
    el.querySelectorAll('a').forEach((a) => {
      if (!SAFE_HREF.test(a.getAttribute('href') || '')) a.removeAttribute('href');
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer nofollow');
    });
  } catch {
    el.textContent = docText(doc); // fallback seguro
  }
  return el;
}

// Editor com barra de ferramentas própria
export async function createRichEditor({ value, placeholder = '', compact = false, onUpdate, onSubmit, ariaLabel }) {
  const t = await loadTiptap();
  const mount = h('div', { className: 'rich-mount' });
  const tools = [];
  const btn = (name, label, run, isActive, extra = {}) => {
    const b = h('button', {
      type: 'button', className: 'icon-btn xs rt-btn', 'aria-label': label, 'data-tip': label, 'aria-pressed': 'false',
      onmousedown: (e) => e.preventDefault(), // mantém a seleção no editor
      onclick: (e) => run(e.currentTarget),
      ...extra,
    }, icon(name));
    tools.push({ b, isActive });
    return b;
  };
  const sep = () => h('span', { className: 'rt-sep', 'aria-hidden': 'true' });
  let editor;
  const chain = () => editor.chain().focus();
  const toolbar = h('div', { className: 'rt-toolbar', role: 'toolbar', 'aria-label': 'Formatação' },
    btn('bold', 'Negrito (Ctrl+B)', () => chain().toggleBold().run(), () => editor.isActive('bold')),
    btn('italic', 'Itálico (Ctrl+I)', () => chain().toggleItalic().run(), () => editor.isActive('italic')),
    btn('strike', 'Tachado', () => chain().toggleStrike().run(), () => editor.isActive('strike')),
    btn('code-inline', 'Código', () => chain().toggleCode().run(), () => editor.isActive('code')),
    sep(),
    compact ? null : btn('h2', 'Título', () => chain().toggleHeading({ level: 2 }).run(), () => editor.isActive('heading', { level: 2 })),
    compact ? null : btn('h3', 'Subtítulo', () => chain().toggleHeading({ level: 3 }).run(), () => editor.isActive('heading', { level: 3 })),
    btn('list-ul', 'Lista', () => chain().toggleBulletList().run(), () => editor.isActive('bulletList')),
    btn('list-ol', 'Lista numerada', () => chain().toggleOrderedList().run(), () => editor.isActive('orderedList')),
    btn('quote', 'Citação', () => chain().toggleBlockquote().run(), () => editor.isActive('blockquote')),
    compact ? null : btn('code-block', 'Bloco de código', () => chain().toggleCodeBlock().run(), () => editor.isActive('codeBlock')),
    btn('link', 'Link (Ctrl+K)', (b) => editLink(b), () => editor.isActive('link')),
    sep(),
    btn('undo', 'Desfazer (Ctrl+Z)', () => chain().undo().run(), null),
    btn('redo', 'Refazer (Ctrl+Shift+Z)', () => chain().redo().run(), null),
  );

  function editLink(anchor) {
    const current = editor.getAttributes('link').href || '';
    const input = h('input', { className: 'input sm', placeholder: 'https://…', value: current, 'aria-label': 'Endereço do link' });
    const err = h('div', { className: 'field-error', role: 'alert' });
    let layer;
    const apply = () => {
      let url = input.value.trim();
      if (!url) { chain().extendMarkRange('link').unsetLink().run(); layer?.close(); return; }
      if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = `https://${url}`;
      if (!SAFE_HREF.test(url)) { err.textContent = 'Use um endereço http(s) ou mailto.'; return; }
      chain().extendMarkRange('link').setLink({ href: url }).run();
      layer?.close();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
    const box = h('div', { className: 'link-pop' }, input, err,
      h('div', { className: 'row end' },
        current ? h('button', { type: 'button', className: 'btn ghost sm', onclick: () => { chain().extendMarkRange('link').unsetLink().run(); layer?.close(); } }, 'Remover') : null,
        h('button', { type: 'button', className: 'btn primary sm', onclick: apply }, 'Aplicar')));
    layer = openPopover(anchor, box, { label: 'Link', placement: 'bottom-start' });
    if (layer) { input.focus(); input.select(); }
  }

  const wrap = h('div', { className: `rich-editor${compact ? ' compact' : ''}` }, toolbar, mount);
  editor = new t.Editor({
    element: mount,
    extensions: extensions(t, placeholder),
    content: toDoc(value),
    injectCSS: false, // o CSP não permite <style> em linha; o estilo está em styles.css
    editorProps: {
      attributes: { class: 'rich rich-input', role: 'textbox', 'aria-multiline': 'true', 'aria-label': ariaLabel || placeholder },
      handleKeyDown: (_view, e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && onSubmit) { e.preventDefault(); onSubmit(); return true; }
        if (e.key === 'k' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); editLink(tools.find((x) => x.b.getAttribute('aria-label').startsWith('Link')).b); return true; }
        // Esc com popover aberto fecha só o popover
        if (e.key === 'Escape' && hasOpenLayer()) return false;
        return false;
      },
    },
    onUpdate: () => onUpdate?.(),
    onTransaction: () => paint(),
    onFocus: () => wrap.classList.add('focused'),
    onBlur: () => wrap.classList.remove('focused'),
  });
  function paint() {
    for (const { b, isActive } of tools) if (isActive) b.setAttribute('aria-pressed', String(!!isActive()));
  }
  paint();

  return {
    el: wrap,
    editor,
    getValue: () => JSON.stringify(editor.getJSON()),
    getDoc: () => editor.getJSON(),
    isEmpty: () => !docText(editor.getJSON()),
    setValue: (v) => { editor.commands.setContent(toDoc(v), { emitUpdate: false }); },
    clear: () => editor.commands.clearContent(false),
    focus: () => editor.commands.focus('end'),
    destroy: () => editor.destroy(),
  };
}
