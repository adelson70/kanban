// Componentes de interface da aplicação (sem dependências).
// Tudo é desenhado dentro da página: nada de alert/confirm/prompt ou controles nativos sem estilo.

// ---------- Elementos e ícones
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (['className', 'value', 'checked', 'disabled', 'readOnly', 'draggable', 'type', 'tabIndex', 'hidden'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'chevron-left': '<path d="m15 18-6-6 6-6"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
  'dots-v': '<circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/>',
  'dots-h': '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  comment: '<path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12Z"/>',
  priority: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z"/>',
  kanban: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 7v7M12 7v4M16 7v10"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  sidebar: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
  whiteboard: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4M8 21h8M7 13l3-3 2 2 4-4"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
  text: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  success: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  'arrow-left': '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  'arrow-right': '<path d="M5 12h14M12 5l7 7-7 7"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  'list-checks': '<path d="m3 6 2 2 3-3M3 13l2 2 3-3M11 7h10M11 14h10M11 20h10"/>',
  columns: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8Z"/>',
  bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
  italic: '<path d="M19 4h-9M14 20H5M15 4 9 20"/>',
  strike: '<path d="M16 6a4 4 0 0 0-4-2c-2.5 0-4 1.3-4 3.2 0 1.4.8 2.3 2.2 2.8M4 12h16M8 18a4.5 4.5 0 0 0 4 2c2.6 0 4.5-1.4 4.5-3.5 0-.9-.3-1.6-.8-2.1"/>',
  'code-inline': '<path d="m8 8-4 4 4 4M16 8l4 4-4 4"/>',
  h2: '<path d="M4 6v12M12 6v12M4 12h8M16 10.5a2.5 2.5 0 0 1 5 0c0 2-5 3.5-5 7.5h5"/>',
  h3: '<path d="M4 6v12M12 6v12M4 12h8M16 8h5l-3 4a3 3 0 1 1-2 5"/>',
  'list-ul': '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  'list-ol': '<path d="M10 6h10M10 12h10M10 18h10M4 4.5h1.5V9M4 9h3M4 14.5c.5-1 2.5-1 2.5.5 0 1-2.5 2-2.5 3.5h3"/>',
  quote: '<path d="M9 7H5v6h4v-2a4 4 0 0 1-4 4M19 7h-4v6h4v-2a4 4 0 0 1-4 4"/>',
  'code-block': '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m9 10-2 2 2 2M15 10l2 2-2 2"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  draft: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/><path d="M3 3h6"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  'eye-off': '<path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.2 3.2M6.6 6.6A17.3 17.3 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/>',
  open: '<path d="M14 3h7v7M21 3l-9 9"/><path d="M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/>',
};
const SVG_NS = 'http://www.w3.org/2000/svg';
export function icon(name, className = '') {
  const s = document.createElementNS(SVG_NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', `ico ${className}`.trim());
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || '';
  return s;
}

// ---------- Avatares (cor determinística por nome; todos os tons passam contraste AA com texto branco)
const AVATAR_COLORS = ['#7C3AED', '#0E7490', '#C2410C', '#BE185D', '#1D4ED8', '#047857', '#172B63', '#9333EA', '#B45309'];
export function colorFor(name) {
  let hash = 2166136261; // FNV-1a
  for (const ch of name.trim().toLowerCase()) { hash ^= ch.charCodeAt(0); hash = Math.imul(hash, 16777619); }
  return AVATAR_COLORS[(hash >>> 0) % AVATAR_COLORS.length];
}
export const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?';
export function avatar(name, size = '') {
  return h('span', { className: `avatar ${size}`.trim(), 'data-tip': name, 'aria-label': name, role: 'img', style: { background: colorFor(name) } }, initials(name));
}

// ---------- Datas (sempre no formato local AAAA-MM-DD, sem conversão de fuso)
export const toISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const todayISO = () => toISO(new Date());
export const fmtDate = (s) => parseISO(s).toLocaleDateString('pt-BR');
export const fmtDateShort = (s) => parseISO(s).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');
export const fmtDateTime = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

// ---------- Camadas (popovers, menus, diálogos): Escape fecha a de cima, clique fora fecha popovers
const layers = [];
export const hasOpenLayer = () => layers.length > 0;
// menus, popovers e diálogos modais (o painel lateral da tarefa não bloqueia o quadro)
export const hasBlockingLayer = () => layers.some((l) => l.type !== 'panel');
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

document.addEventListener('keydown', (e) => {
  const top = layers[layers.length - 1];
  if (!top) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    // Esc dentro de um editor de texto rico só tira o foco (o rascunho fica); o próximo Esc fecha o painel
    if (top.type !== 'popover' && e.target.closest?.('.rich-input')) { e.target.blur(); return; }
    top.close();
    return;
  }
  if (e.key === 'Tab' && top.trap) {
    const f = [...top.el.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    else if (!top.el.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  }
}, true);
document.addEventListener('mousedown', (e) => {
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    if (l.type !== 'popover') break;
    if (l.el.contains(e.target) || l.anchor?.contains(e.target)) break;
    l.close();
  }
}, true);
window.addEventListener('resize', () => { for (const l of [...layers]) if (l.type === 'popover') l.close(); });
document.addEventListener('scroll', () => { for (const l of layers) if (l.type === 'popover') l.reposition?.(); }, true);

function closePopoversAbove(keepAnchorOwner) {
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    if (l.type !== 'popover') break;
    if (keepAnchorOwner && l.el.contains(keepAnchorOwner)) break;
    l.close();
  }
}

function placeNear(el, anchor, placement = 'bottom-start') {
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth;
  const ht = el.offsetHeight;
  if (placement === 'right-start') { // submenu: ao lado do item, virando para a esquerda se não couber
    let left = r.right + 4;
    if (left + w > innerWidth - 8) left = r.left - w - 4;
    const top = Math.max(8, Math.min(r.top - 6, innerHeight - ht - 8));
    el.style.left = `${Math.max(8, left)}px`;
    el.style.top = `${top}px`;
    el.style.transformOrigin = `${left < r.left ? 'right' : 'left'} top`;
    return;
  }
  const gap = r.width === 0 && r.height === 0 ? 2 : 6; // âncora pontual (posição do cursor)
  let left = placement.endsWith('end') ? r.right - w : r.left;
  let top = r.bottom + gap;
  if (top + ht > innerHeight - 8 && r.top - ht - gap > 8) top = r.top - ht - gap;
  left = Math.max(8, Math.min(left, innerWidth - w - 8));
  top = Math.max(8, Math.min(top, innerHeight - ht - 8));
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  el.style.transformOrigin = `${placement.endsWith('end') ? 'right' : 'left'} ${top < r.top ? 'bottom' : 'top'}`;
}

// Abre um popover ancorado. Se já houver um aberto para a mesma âncora, fecha (alternância).
export function openPopover(anchor, content, { className = '', placement, onClose, matchWidth = false, role = 'dialog', label } = {}) {
  const existing = layers.find((l) => l.anchor === anchor);
  if (existing) { existing.close(); return null; }
  closePopoversAbove(anchor);
  const el = h('div', { className: `popover ${className}`.trim(), role, 'aria-label': label }, content);
  document.body.append(el);
  if (matchWidth) el.style.minWidth = `${anchor.getBoundingClientRect().width}px`;
  const returnFocus = document.activeElement;
  anchor.setAttribute('aria-expanded', 'true');
  const layer = {
    type: 'popover', el, anchor,
    reposition: () => { if (anchor.isConnected) placeNear(el, anchor, placement); else layer.close(); },
    close: () => {
      const idx = layers.indexOf(layer);
      if (idx < 0) return;
      layers.splice(idx, 1);
      el.remove();
      anchor.setAttribute('aria-expanded', 'false');
      if (el.contains(document.activeElement) || document.activeElement === document.body) {
        (anchor.isConnected ? anchor : returnFocus)?.focus?.({ preventScroll: true });
      }
      onClose?.();
    },
  };
  layers.push(layer);
  placeNear(el, anchor, placement);
  return layer;
}

// Navegação por setas numa lista de itens focáveis
function arrowNav(container, selector) {
  container.addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = [...container.querySelectorAll(selector)].filter((x) => !x.disabled);
    if (!items.length) return;
    e.preventDefault();
    const i = items.indexOf(document.activeElement);
    let n = 0;
    if (e.key === 'ArrowDown') n = i < 0 ? 0 : (i + 1) % items.length;
    if (e.key === 'ArrowUp') n = i <= 0 ? items.length - 1 : i - 1;
    if (e.key === 'End') n = items.length - 1;
    items[n].focus();
  });
}

// ---------- Menu contextual
// items: { label, icon, onSelect, danger, disabled, checked } | { separator: true } | { heading: 'Texto' }
const closeAllPopovers = () => closePopoversAbove(null);
// items: { label, icon, onSelect, danger, disabled, checked, submenu: [...] } | { separator: true } | { heading: 'Texto' }
export function openMenu(anchor, items, opts = {}) {
  const list = h('div', { className: 'menu' });
  const openSub = (btn, sub, focus) => {
    if (layers.some((l) => l.anchor === btn)) { if (focus) layers.find((l) => l.anchor === btn).el.querySelector('.menu-item:not([disabled])')?.focus(); return; }
    openMenu(btn, sub, { placement: 'right-start', label: btn.textContent, focusFirst: focus, submenu: true });
  };
  for (const it of items) {
    if (!it) continue;
    if (it.separator) { list.append(h('div', { className: 'menu-sep', role: 'separator' })); continue; }
    if (it.heading) { list.append(h('div', { className: 'menu-heading' }, it.heading)); continue; }
    const hasSub = Array.isArray(it.submenu);
    const btn = h('button', {
      type: 'button', role: 'menuitem', className: `menu-item${it.danger ? ' danger' : ''}${it.checked ? ' checked' : ''}${hasSub ? ' has-sub' : ''}`,
      disabled: it.disabled, 'aria-haspopup': hasSub ? 'menu' : null, 'aria-expanded': hasSub ? 'false' : null,
      onclick: (e) => {
        if (hasSub) { openSub(e.currentTarget, it.submenu, true); return; }
        closeAllPopovers();
        it.onSelect?.();
      },
      onmouseenter: (e) => {
        if (hasSub) openSub(e.currentTarget, it.submenu, false);
        else closePopoversAbove(e.currentTarget); // fecha submenu aberto de outro item
      },
      onkeydown: (e) => {
        if (hasSub && (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openSub(e.currentTarget, it.submenu, true); }
      },
    }, it.icon ? icon(it.icon) : h('span', { className: 'ico-space' }), h('span', { className: 'menu-label' }, it.label),
    it.checked ? icon('check', 'menu-check') : null, hasSub ? icon('chevron-right', 'sub-chev') : null);
    list.append(btn);
  }
  if (opts.submenu) {
    list.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); layer?.close(); } });
  }
  const layer = openPopover(anchor, list, { placement: opts.placement || 'bottom-end', role: 'menu', className: 'popover-menu', label: opts.label, onClose: opts.onClose });
  if (!layer) return null;
  arrowNav(list, '.menu-item');
  if (opts.focusFirst !== false) list.querySelector('.menu-item:not([disabled])')?.focus();
  return layer;
}

// Menu de contexto na posição do cursor (clique direito)
export function openContextMenu(x, y, items, opts = {}) {
  closeAllPopovers();
  const point = h('span', { className: 'ctx-point', 'aria-hidden': 'true', style: { left: `${x}px`, top: `${y}px` } });
  document.body.append(point);
  const layer = openMenu(point, items, { ...opts, placement: 'bottom-start', onClose: () => { point.remove(); opts.onClose?.(); } });
  if (!layer) point.remove();
  return layer;
}

// ---------- Select próprio (listbox)
export function createSelect({ options, value = '', placeholder = 'Selecione', onChange, clearable = false, ariaLabel, className = '', renderValue }) {
  let current = value;
  let opts = options;
  const labelEl = h('span', { className: 'select-value' });
  const trigger = h('button', {
    type: 'button', className: `select ${className}`.trim(), 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': ariaLabel,
    onclick: () => open(),
    onkeydown: (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); } },
  }, labelEl, icon('chevron-down', 'select-chev'));

  function paint() {
    const o = opts.find((x) => x.value === current);
    labelEl.replaceChildren(o ? (renderValue ? renderValue(o) : o.label) : h('span', { className: 'placeholder' }, placeholder));
    trigger.classList.toggle('has-value', !!o && o.value !== '');
  }
  function open() {
    const list = h('div', { className: 'listbox', role: 'listbox', 'aria-label': ariaLabel });
    let layer;
    const choose = (v) => { layer?.close(); if (v !== current) { current = v; paint(); onChange?.(v); } };
    for (const o of opts) {
      list.append(h('button', {
        type: 'button', role: 'option', className: 'option', 'aria-selected': String(o.value === current), tabIndex: -1,
        onclick: () => choose(o.value),
      }, o.render ? o.render() : h('span', {}, o.label), o.value === current ? icon('check', 'option-check') : null));
    }
    if (clearable && current) {
      list.append(h('div', { className: 'menu-sep' }), h('button', { type: 'button', className: 'option clear', tabIndex: -1, onclick: () => choose('') }, icon('x'), 'Limpar seleção'));
    }
    // busca por digitação
    let typed = '';
    let typedTimer;
    list.addEventListener('keydown', (e) => {
      if (e.key.length === 1 && /\S/.test(e.key)) {
        typed += e.key.toLowerCase();
        clearTimeout(typedTimer);
        typedTimer = setTimeout(() => { typed = ''; }, 600);
        const hit = [...list.querySelectorAll('.option')].find((b) => b.textContent.trim().toLowerCase().startsWith(typed));
        hit?.focus();
      }
    });
    layer = openPopover(trigger, list, { matchWidth: true, role: 'presentation', className: 'popover-list' });
    if (!layer) return;
    arrowNav(list, '.option');
    (list.querySelector('[aria-selected="true"]') || list.querySelector('.option'))?.focus();
  }
  paint();
  trigger.setValue = (v) => { current = v; paint(); };
  trigger.setOptions = (o) => { opts = o; paint(); };
  trigger.getValue = () => current;
  return trigger;
}

// ---------- Calendário (data única ou intervalo)
const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const WEEKDAYS_FULL = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export function openDatePicker(anchor, { mode = 'single', value, onChange, onClose }) {
  let single = mode === 'single' ? (value || '') : '';
  let from = mode === 'range' ? (value?.from || '') : '';
  let to = mode === 'range' ? (value?.to || '') : '';
  const base = parseISO(single || from || todayISO());
  let view = new Date(base.getFullYear(), base.getMonth(), 1);
  let focusISO = single || from || todayISO();
  let hover = '';
  const root = h('div', { className: 'calendar' });
  let layer;

  function render(focus = false, dir = 0) {
    const year = view.getFullYear();
    const month = view.getMonth();
    const title = view.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    const start = new Date(year, month, 1 - new Date(year, month, 1).getDay());
    const today = todayISO();
    const lo = mode === 'range' ? from : '';
    const hi = mode === 'range' ? (to || (from && hover && hover > from ? hover : '')) : '';
    const days = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const iso = toISO(d);
      const selected = mode === 'single' ? iso === single : (iso === from || iso === to);
      const cls = ['day',
        d.getMonth() !== month && 'outside', iso === today && 'today', selected && 'selected',
        lo && hi && iso > lo && iso < hi && 'in-range', lo && iso === lo && hi && 'range-start', hi && iso === hi && 'range-end',
      ].filter(Boolean).join(' ');
      days.push(h('button', {
        type: 'button', className: cls, tabIndex: iso === focusISO ? 0 : -1, dataset: { date: iso },
        'aria-label': d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
        'aria-pressed': String(selected),
        onclick: () => pick(iso),
        onmouseenter: mode === 'range' && from && !to ? () => { hover = iso; paintRange(); } : null,
      }, String(d.getDate())));
    }
    const hint = mode === 'range'
      ? (from && !to ? 'Selecione a data final' : from && to ? `${fmtDate(from)} – ${fmtDate(to)}` : 'Selecione a data inicial')
      : (single ? fmtDate(single) : 'Nenhuma data');
    root.replaceChildren(
      h('div', { className: 'cal-head' },
        h('button', { type: 'button', className: 'icon-btn sm', 'aria-label': 'Mês anterior', 'data-tip': 'Mês anterior', onclick: () => shift(-1) }, icon('chevron-left')),
        h('div', { className: 'cal-title', 'aria-live': 'polite' }, title.charAt(0).toUpperCase() + title.slice(1)),
        h('button', { type: 'button', className: 'icon-btn sm', 'aria-label': 'Próximo mês', 'data-tip': 'Próximo mês', onclick: () => shift(1) }, icon('chevron-right'))),
      h('div', { className: 'cal-grid', role: 'grid' },
        WEEKDAYS.map((w, i) => h('span', { className: 'cal-wd', title: WEEKDAYS_FULL[i], 'aria-hidden': 'true' }, w)), days),
      h('div', { className: 'cal-foot' },
        h('span', { className: 'cal-hint' }, hint),
        h('div', { className: 'cal-actions' },
          h('button', { type: 'button', className: 'btn ghost sm', onclick: () => { if (mode === 'single') pick(today); else { view = new Date(); focusISO = today; render(true); } } }, 'Hoje'),
          h('button', { type: 'button', className: 'btn ghost sm', onclick: clear }, 'Limpar'))),
    );
    if (focus) root.querySelector(`[data-date="${focusISO}"]`)?.focus();
    if (dir && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const k = [{ opacity: 0, transform: `translateX(${dir * 14}px)` }, { opacity: 1, transform: 'none' }];
      root.querySelector('.cal-grid').animate(k, { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' });
      root.querySelector('.cal-title').animate(k, { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
  }
  function paintRange() {
    const hi = to || (from && hover && hover > from ? hover : '');
    root.querySelectorAll('.day').forEach((b) => {
      const iso = b.dataset.date;
      b.classList.toggle('in-range', !!(from && hi && iso > from && iso < hi));
      b.classList.toggle('range-end', !!(hi && iso === hi));
      b.classList.toggle('range-start', !!(from && hi && iso === from));
    });
  }
  function shift(n) { view = new Date(view.getFullYear(), view.getMonth() + n, 1); render(false, n); }
  function pick(iso) {
    focusISO = iso;
    if (mode === 'single') { single = iso; onChange?.(iso); layer?.close(); return; }
    if (!from || (from && to)) { from = iso; to = ''; hover = ''; render(true); return; }
    if (iso < from) { to = from; from = iso; } else to = iso;
    onChange?.({ from, to });
    layer?.close();
  }
  function clear() {
    if (mode === 'single') { single = ''; onChange?.(''); } else { from = to = ''; onChange?.({ from: '', to: '' }); }
    layer?.close();
  }
  root.addEventListener('keydown', (e) => {
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in steps || e.key === 'PageUp' || e.key === 'PageDown') {
      if (!e.target.classList.contains('day')) return;
      e.preventDefault();
      const d = parseISO(focusISO);
      if (e.key in steps) d.setDate(d.getDate() + steps[e.key]);
      else d.setMonth(d.getMonth() + (e.key === 'PageUp' ? -1 : 1));
      focusISO = toISO(d);
      const dir = d.getMonth() === view.getMonth() && d.getFullYear() === view.getFullYear() ? 0 : (d > view ? 1 : -1);
      view = new Date(d.getFullYear(), d.getMonth(), 1);
      render(true, dir);
    }
  });
  render();
  layer = openPopover(anchor, root, { className: 'popover-calendar', onClose, label: 'Calendário' });
  if (layer) root.querySelector(`[data-date="${focusISO}"]`)?.focus();
  return layer;
}

// Campo de data com calendário próprio
export function createDateField({ value = '', placeholder = 'Sem data', onChange, ariaLabel }) {
  let current = value;
  const text = h('span', { className: 'date-text' });
  const clearBtn = h('button', {
    type: 'button', className: 'icon-btn xs field-clear', 'aria-label': 'Limpar data', 'data-tip': 'Limpar',
    onclick: (e) => { e.stopPropagation(); set(''); onChange?.(''); },
  }, icon('x'));
  const trigger = h('button', {
    type: 'button', className: 'date-trigger', 'aria-haspopup': 'dialog', 'aria-label': ariaLabel,
    onclick: () => openDatePicker(wrap, { mode: 'single', value: current, onChange: (v) => { set(v); onChange?.(v); } }),
  }, icon('calendar'), text);
  const wrap = h('div', { className: 'date-field' }, trigger, clearBtn);
  function set(v) {
    current = v;
    text.replaceChildren(v ? fmtDate(v) : h('span', { className: 'placeholder' }, placeholder));
    clearBtn.hidden = !v;
    wrap.classList.toggle('has-value', !!v);
  }
  set(value);
  wrap.setValue = set;
  return wrap;
}

// ---------- Seletor de pessoas (busca, marcar/desmarcar, criar nova)
export function openPeoplePicker(anchor, { people, selected, onToggle, allowCreate = true, title = 'Responsáveis', placement }) {
  const sel = new Set(selected);
  const input = h('input', { className: 'input sm', placeholder: 'Buscar ou adicionar pessoa', 'aria-label': 'Buscar pessoa', autocomplete: 'off', maxlength: 60 });
  const list = h('div', { className: 'people-list', role: 'listbox', 'aria-multiselectable': 'true' });
  const root = h('div', { className: 'people-picker' }, h('div', { className: 'pp-title' }, title), input, list);
  function render() {
    const q = input.value.trim();
    const ql = q.toLowerCase();
    const all = [...new Set([...people, ...sel])].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const shown = all.filter((p) => p.toLowerCase().includes(ql));
    const items = shown.map((p) => h('button', {
      type: 'button', role: 'option', className: 'option', 'aria-selected': String(sel.has(p)),
      onclick: () => toggle(p),
    }, avatar(p, 'sm'), h('span', { className: 'grow' }, p), sel.has(p) ? icon('check', 'option-check') : null));
    if (allowCreate && q && !all.some((p) => p.toLowerCase() === ql)) {
      items.push(h('button', { type: 'button', className: 'option create', onclick: () => { toggle(q); input.value = ''; render(); } },
        icon('plus'), h('span', {}, 'Adicionar ', h('strong', {}, `“${q}”`))));
    }
    if (!items.length) items.push(h('div', { className: 'empty-mini' }, q ? 'Ninguém encontrado.' : 'Nenhuma pessoa ainda. Digite um nome.'));
    list.replaceChildren(...items);
  }
  function toggle(p) {
    const on = !sel.has(p);
    if (on) sel.add(p); else sel.delete(p);
    onToggle?.(p, on);
    render();
  }
  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); list.querySelector('.option')?.click(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); list.querySelector('.option')?.focus(); }
  });
  arrowNav(list, '.option');
  render();
  const layer = openPopover(anchor, root, { className: 'popover-people', placement, label: title });
  if (layer) input.focus();
  return layer;
}

// ---------- Diálogos
let dialogCount = 0;
export function openDialog({ title, header, size = 'md', content, actions = [], dismissable = true, modal = true, beforeClose, onClose, initialFocus, className = '' }) {
  const id = `dlg-${++dialogCount}`;
  const titleEl = header || h('h2', { className: 'dialog-title' }, title);
  titleEl.id = titleEl.id || `${id}-title`;
  const body = h('div', { className: 'dialog-body' }, content);
  const footer = actions.length ? h('div', { className: 'dialog-footer' }) : null;
  const dialog = h('div', { className: `dialog ${size} ${className}`.trim(), role: 'dialog', 'aria-modal': String(modal), 'aria-labelledby': titleEl.id },
    h('div', { className: 'dialog-header' }, titleEl,
      h('button', { type: 'button', className: 'icon-btn', 'aria-label': 'Fechar', 'data-tip': 'Fechar (Esc)', onclick: () => api.close() }, icon('x'))),
    body, footer);
  const overlay = h('div', { className: `${modal ? 'overlay' : 'panel-host'} ${className ? `${className}-overlay` : ''}`.trim() }, dialog);
  const returnFocus = document.activeElement;
  let closing = false;
  const layer = { type: modal ? 'dialog' : 'panel', el: dialog, trap: modal };
  const api = {
    el: dialog, body, footer,
    // Fecha na hora quando não há confirmação pendente; com beforeClose assíncrono, espera a resposta.
    close(force = false) {
      if (closing) return Promise.resolve();
      if (!force && beforeClose) {
        const ok = beforeClose();
        if (ok instanceof Promise) return ok.then((yes) => { if (yes) api.close(true); });
        if (!ok) return Promise.resolve();
      }
      closing = true;
      const idx = layers.indexOf(layer);
      if (idx >= 0) layers.splice(idx, 1);
      // fecha popovers que pertençam a este diálogo
      for (const l of [...layers]) if (l.type === 'popover' && dialog.contains(l.anchor)) l.close();
      overlay.classList.add('leaving');
      setTimeout(() => overlay.remove(), 120);
      if (!layers.some((l) => l.type === 'dialog')) document.body.classList.remove('no-scroll');
      if (modal || dialog.contains(document.activeElement)) returnFocus?.focus?.({ preventScroll: true });
      onClose?.();
      return Promise.resolve();
    },
    setActions(list) {
      if (!footer) return;
      footer.replaceChildren(...list.map((a) => h('button', {
        type: 'button', className: `btn ${a.variant || 'secondary'}`,
        onclick: (e) => a.onClick?.(e, api),
      }, a.icon ? icon(a.icon) : null, a.label)));
    },
  };
  layer.close = () => api.close();
  overlay.addEventListener('mousedown', (e) => { if (modal && e.target === overlay && dismissable) api.close(); });
  api.setActions(actions);
  document.body.append(overlay);
  if (modal) document.body.classList.add('no-scroll');
  layers.push(layer);
  requestAnimationFrame(() => {
    const target = typeof initialFocus === 'string' ? dialog.querySelector(initialFocus) : initialFocus;
    (target || body.querySelector(FOCUSABLE) || dialog.querySelector(FOCUSABLE))?.focus();
  });
  return api;
}

// Botão com estado de carregamento; evita envio duplicado
export async function withLoading(btn, fn) {
  if (!btn || btn.getAttribute('aria-busy') === 'true') return undefined;
  btn.setAttribute('aria-busy', 'true');
  btn.disabled = true;
  btn.classList.add('loading');
  try { return await fn(); } finally {
    btn.removeAttribute('aria-busy');
    btn.disabled = false;
    btn.classList.remove('loading');
  }
}

// Confirmação interna. onConfirm (assíncrono) roda com o botão em carregamento; erro mantém o diálogo aberto.
export function confirmDialog({ title, message, confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', danger = false, onConfirm }) {
  return new Promise((resolve) => {
    let done = false;
    const dlg = openDialog({
      title, size: 'sm',
      content: h('p', { className: 'dialog-text' }, message),
      onClose: () => { if (!done) resolve(false); },
      actions: [
        { label: cancelLabel, variant: 'secondary', onClick: () => dlg.close() },
        {
          label: confirmLabel, variant: danger ? 'danger' : 'primary',
          onClick: async (e) => {
            const ok = await withLoading(e.currentTarget, async () => {
              try { await onConfirm?.(); return true; } catch (err) { toast(err.message, { type: 'error' }); return false; }
            });
            if (ok) { done = true; resolve(true); dlg.close(true); }
          },
        },
      ],
      initialFocus: '.dialog-footer .btn.secondary',
    });
  });
}

// Formulário de um campo (substitui window.prompt) com validação inline
export function promptDialog({ title, label, value = '', placeholder = '', confirmLabel = 'Salvar', maxLength = 100, onSubmit, description }) {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input', { className: 'input', value, placeholder, maxlength: maxLength, id: `f-${++dialogCount}` });
    const error = h('div', { className: 'field-error', role: 'alert' });
    const form = h('form', { className: 'form', novalidate: true },
      description ? h('p', { className: 'dialog-text' }, description) : null,
      h('div', { className: 'field' }, h('label', { className: 'label', for: input.id }, label), input, error));
    const submit = async (btn) => {
      const v = input.value.trim();
      if (!v) { error.textContent = 'Este campo é obrigatório.'; input.classList.add('invalid'); input.focus(); return; }
      error.textContent = '';
      input.classList.remove('invalid');
      const ok = await withLoading(btn, async () => {
        try { await onSubmit?.(v); return true; } catch (err) { error.textContent = err.message; return false; }
      });
      if (ok) { done = true; resolve(v); dlg.close(true); }
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); submit(dlg.footer.querySelector('.btn.primary')); });
    input.addEventListener('input', () => { if (input.value.trim()) { error.textContent = ''; input.classList.remove('invalid'); } });
    const dlg = openDialog({
      title, size: 'sm', content: form,
      onClose: () => { if (!done) resolve(null); },
      actions: [
        { label: 'Cancelar', variant: 'secondary', onClick: () => dlg.close() },
        { label: confirmLabel, variant: 'primary', onClick: (e) => submit(e.currentTarget) },
      ],
      initialFocus: input,
    });
    requestAnimationFrame(() => input.select());
  });
}

// ---------- Toasts
const toastRoot = h('div', { className: 'toasts', 'aria-live': 'polite' });
document.body.append(toastRoot);
const TOAST_ICON = { success: 'success', error: 'alert', warning: 'alert', info: 'info' };
const TOAST_MAX = 3; // no máximo 3 na tela; o mais antigo sai para dar lugar ao novo
export function toast(message, { type = 'info', duration } = {}) {
  const t = h('div', { className: `toast ${type}`, role: type === 'error' ? 'alert' : 'status' },
    icon(TOAST_ICON[type]), h('div', { className: 'toast-msg' }, message));
  t.title = 'Clique para fechar';
  const ms = duration ?? (type === 'error' ? 7000 : 3500);
  const bar = h('span', { className: 'toast-bar' });
  t.append(bar);
  const visible = [...toastRoot.children].filter((el) => !el.classList.contains('leaving'));
  for (const old of visible.slice(0, Math.max(0, visible.length - TOAST_MAX + 1))) old.dismiss();
  toastRoot.append(t);
  // A barra é o próprio relógio: quando ela chega ao fim, o toast fecha. Mouse em cima pausa os dois.
  const clock = bar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: ms, easing: 'linear', fill: 'forwards' });
  clock.onfinish = () => dismiss();
  t.addEventListener('mouseenter', () => clock.pause());
  t.addEventListener('mouseleave', () => clock.play());
  t.addEventListener('click', () => { clock.cancel(); t.remove(); }); // clique fecha na hora, sem transição
  function dismiss() { clock.onfinish = null; clock.pause(); t.classList.add('leaving'); setTimeout(() => t.remove(), 160); }
  t.dismiss = dismiss;
}

// ---------- Tooltips (atributo data-tip)
const tip = h('div', { className: 'tooltip', role: 'tooltip' });
let tipTimer;
let tipTarget;
function showTip(target) {
  const text = target.getAttribute('data-tip');
  if (!text) return;
  tip.textContent = text;
  document.body.append(tip);
  const r = target.getBoundingClientRect();
  const w = tip.offsetWidth;
  const ht = tip.offsetHeight;
  let top = r.top - ht - 8;
  if (top < 6) top = r.bottom + 8;
  tip.style.left = `${Math.max(6, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 6))}px`;
  tip.style.top = `${top}px`;
  tip.classList.add('show');
}
function hideTip() { clearTimeout(tipTimer); tipTarget = null; tip.classList.remove('show'); tip.remove(); }
document.addEventListener('pointerover', (e) => {
  const t = e.target.closest?.('[data-tip]');
  if (t === tipTarget) return;
  hideTip();
  if (!t || e.pointerType === 'touch') return;
  tipTarget = t;
  tipTimer = setTimeout(() => showTip(t), 450);
});
document.addEventListener('focusin', (e) => {
  const t = e.target.closest?.('[data-tip]');
  hideTip();
  if (t && t.matches(':focus-visible')) { tipTarget = t; tipTimer = setTimeout(() => showTip(t), 300); }
});
document.addEventListener('pointerdown', hideTip, true);
document.addEventListener('scroll', hideTip, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });
