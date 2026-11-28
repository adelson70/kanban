// Elementos da Lousa criados e editados pela API (usada pelo MCP): monta elementos do Excalidraw a partir de
// uma descrição simples, liga setas a formas e mantém as ligações quando algo muda de lugar.
// O tamanho dos textos é estimado aqui; o navegador que estiver com a Lousa aberta mede de verdade e regrava.
import { randomBytes, randomInt } from 'node:crypto';
import { bad } from './http.js';

export const TYPES = ['rectangle', 'ellipse', 'diamond', 'text', 'arrow', 'line', 'freedraw'];
const SHAPES = new Set(['rectangle', 'ellipse', 'diamond']);
const LINEAR = new Set(['arrow', 'line']);
const FILLS = ['solid', 'hachure', 'cross-hatch', 'zigzag'];
const STROKES = ['solid', 'dashed', 'dotted'];
const FONT = 5; // Excalifont, a fonte padrão do Excalidraw 0.18
const LINE_HEIGHT = 1.25;
const GAP = 6; // distância entre a ponta da seta e a forma
const MAX_TEXT = 2000;
const MAX_POINTS = 2000;

const newId = () => randomBytes(12).toString('base64url');
const seed = () => randomInt(1, 2 ** 31 - 1);
const num = (v, name, { min = -1e6, max = 1e6 } = {}) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) bad(`${name} inválido`);
  return v;
};
const color = (v, name) => {
  if (typeof v !== 'string' || !/^(transparent|#[0-9a-f]{3}|#[0-9a-f]{6}|#[0-9a-f]{8})$/i.test(v)) bad(`${name} inválida (use #rrggbb ou transparent)`);
  return v;
};
const oneOf = (v, list, name) => { if (!list.includes(v)) bad(`${name} inválido: use ${list.join(', ')}`); return v; };
const text = (v) => { if (typeof v !== 'string') bad('texto inválido'); return v.replace(/\r\n?/g, '\n').slice(0, MAX_TEXT); };

// Tamanho aproximado de um texto (a fonte manuscrita tem ~0,55 em de largura média)
function measure(s, fontSize) {
  const lines = s.split('\n');
  return { width: Math.max(1, ...lines.map((l) => l.length)) * fontSize * 0.55, height: lines.length * fontSize * LINE_HEIGHT };
}

function base(type, x, y, width, height) {
  return {
    id: newId(), type, x, y, width, height, angle: 0,
    strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid',
    roughness: 1, opacity: 100, groupIds: [], frameId: null, index: null,
    roundness: type === 'rectangle' ? { type: 3 } : type === 'ellipse' || type === 'text' || type === 'freedraw' ? null : { type: 2 },
    seed: seed(), version: 1, versionNonce: seed(), isDeleted: false, boundElements: null,
    updated: Date.now(), link: null, locked: false,
  };
}
const bump = (el) => { el.version = (el.version || 0) + 1; el.versionNonce = seed(); el.updated = Date.now(); return el; };

// Estilo comum (cor, fundo, preenchimento, traço)
function applyStyle(el, s) {
  if (s.strokeColor !== undefined) el.strokeColor = color(s.strokeColor, 'cor');
  if (s.backgroundColor !== undefined) el.backgroundColor = color(s.backgroundColor, 'cor de fundo');
  if (s.fillStyle !== undefined) el.fillStyle = oneOf(s.fillStyle, FILLS, 'preenchimento');
  if (s.strokeWidth !== undefined) el.strokeWidth = num(s.strokeWidth, 'espessura', { min: 0.5, max: 20 });
  if (s.strokeStyle !== undefined) el.strokeStyle = oneOf(s.strokeStyle, STROKES, 'traço');
}

function newText(s, x, y, container) {
  const fontSize = s.fontSize === undefined ? 20 : num(s.fontSize, 'tamanho da fonte', { min: 4, max: 400 });
  const value = text(s.text);
  const { width, height } = measure(value, fontSize);
  const el = Object.assign(base('text', x, y, width, height), {
    text: value, originalText: value, fontSize, fontFamily: FONT, lineHeight: LINE_HEIGHT, autoResize: true,
    textAlign: container ? 'center' : 'left', verticalAlign: container ? 'middle' : 'top', containerId: container?.id ?? null,
  });
  if (s.strokeColor !== undefined) el.strokeColor = color(s.strokeColor, 'cor');
  return el;
}

// Pontos absolutos [[x, y], ...] -> origem + pontos relativos (o primeiro é sempre [0, 0])
function setPoints(el, points, min) {
  if (!Array.isArray(points) || points.length < min || points.length > MAX_POINTS) bad(`pontos inválidos (de ${min} a ${MAX_POINTS} pares [x, y])`);
  const abs = points.map((p) => {
    if (!Array.isArray(p) || p.length !== 2) bad('cada ponto deve ser [x, y]');
    return [num(p[0], 'ponto'), num(p[1], 'ponto')];
  });
  const [x0, y0] = abs[0];
  el.x = x0;
  el.y = y0;
  el.points = abs.map(([x, y]) => [x - x0, y - y0]);
  const xs = el.points.map((p) => p[0]);
  const ys = el.points.map((p) => p[1]);
  el.width = Math.max(...xs) - Math.min(...xs);
  el.height = Math.max(...ys) - Math.min(...ys);
}

const center = (el) => [el.x + el.width / 2, el.y + el.height / 2];
// Ponto da borda da forma na direção (dx, dy) a partir do centro, afastado GAP
function edge(el, dx, dy) {
  const [cx, cy] = center(el);
  const len = Math.hypot(dx, dy) || 1;
  const hw = Math.max(el.width / 2, 1);
  const hh = Math.max(el.height / 2, 1);
  const ax = Math.abs(dx) / hw;
  const ay = Math.abs(dy) / hh;
  const t = el.type === 'ellipse' ? 1 / (Math.hypot(ax, ay) || 1) : el.type === 'diamond' ? 1 / ((ax + ay) || 1) : 1 / (Math.max(ax, ay) || 1);
  return [cx + dx * t + (dx / len) * GAP, cy + dy * t + (dy / len) * GAP];
}

// Recalcula as pontas de uma seta ligada a formas (as pontas soltas ficam onde estão)
function routeArrow(arrow, byId) {
  const from = arrow.startBinding && byId.get(arrow.startBinding.elementId);
  const to = arrow.endBinding && byId.get(arrow.endBinding.elementId);
  if (!from && !to) return;
  const last = arrow.points[arrow.points.length - 1];
  let a = [arrow.x, arrow.y];
  let b = [arrow.x + last[0], arrow.y + last[1]];
  const ca = from ? center(from) : a;
  const cb = to ? center(to) : b;
  if (from) a = edge(from, cb[0] - ca[0], cb[1] - ca[1]);
  if (to) b = edge(to, ca[0] - cb[0], ca[1] - cb[1]);
  setPoints(arrow, [a, b], 2);
}

function addBound(el, id, type) {
  el.boundElements = [...(el.boundElements || []).filter((b) => b.id !== id), { id, type }];
}

// Rótulo de forma ou seta: texto ligado, centralizado no meio
function placeLabel(label, container) {
  if (LINEAR.has(container.type)) {
    const mid = container.points[Math.floor((container.points.length - 1) / 2)];
    const next = container.points[Math.ceil((container.points.length - 1) / 2)];
    label.x = container.x + (mid[0] + next[0]) / 2 - label.width / 2;
    label.y = container.y + (mid[1] + next[1]) / 2 - label.height / 2;
  } else {
    const [cx, cy] = center(container);
    label.x = cx - label.width / 2;
    label.y = cy - label.height / 2;
  }
}

// Cena atual (só elementos visíveis) com índice por id
export function sceneIndex(scene) {
  const elements = (scene?.elements || []).filter((e) => e && !e.isDeleted);
  return { elements, byId: new Map(elements.map((e) => [e.id, e])) };
}

// Cria elementos a partir de especificações. `ref` dá um nome provisório para ligar setas a formas do mesmo lote.
// Devolve os elementos novos e os já existentes que mudaram (formas que ganharam setas).
export function addElements(scene, specs) {
  if (!Array.isArray(specs) || !specs.length || specs.length > 200) bad('envie de 1 a 200 elementos');
  const { byId } = sceneIndex(scene);
  const refs = new Map();
  const created = [];
  const touched = new Map();
  const resolve = (v) => {
    const el = refs.get(v) || byId.get(v);
    if (!el) bad(`elemento não encontrado para ligar a seta: ${v}`);
    if (!SHAPES.has(el.type) && el.type !== 'text') bad(`seta só liga a formas ou textos: ${v}`);
    return el;
  };
  for (const s of specs) {
    if (!s || typeof s !== 'object') bad('elemento inválido');
    const type = oneOf(s.type, TYPES, 'tipo');
    let el;
    if (SHAPES.has(type)) {
      el = base(type, num(s.x, 'x'), num(s.y, 'y'), num(s.width ?? 160, 'largura', { min: 1 }), num(s.height ?? 80, 'altura', { min: 1 }));
    } else if (type === 'text') {
      if (!s.text) bad('texto vazio');
      el = newText(s, num(s.x, 'x'), num(s.y, 'y'));
    } else if (type === 'freedraw') {
      el = Object.assign(base(type, 0, 0, 0, 0), { pressures: [], simulatePressure: true, lastCommittedPoint: null });
      setPoints(el, s.points, 2);
    } else {
      el = Object.assign(base(type, 0, 0, 0, 0), {
        lastCommittedPoint: null, startBinding: null, endBinding: null,
        startArrowhead: null, endArrowhead: type === 'arrow' ? 'arrow' : null, ...(type === 'arrow' && { elbowed: false }),
      });
      const from = s.start != null ? resolve(s.start) : null;
      const to = s.end != null ? resolve(s.end) : null;
      if (type === 'line' && (from || to)) bad('linha não liga a formas; use seta');
      if (s.points !== undefined) setPoints(el, s.points, 2);
      else if (from && to) setPoints(el, [center(from), center(to)], 2);
      else bad('seta/linha precisa de pontos ou de início e fim');
      if (from) { el.startBinding = { elementId: from.id, focus: 0, gap: GAP }; addBound(from, el.id, 'arrow'); }
      if (to) { el.endBinding = { elementId: to.id, focus: 0, gap: GAP }; addBound(to, el.id, 'arrow'); }
      for (const t of [from, to]) if (t && !created.includes(t)) touched.set(t.id, bump(t));
      routeArrow(el, new Map([...byId, ...[...refs.values()].map((e) => [e.id, e])]));
    }
    applyStyle(el, s);
    if (type === 'text' && s.strokeColor === undefined) el.strokeColor = '#1e1e1e';
    created.push(el);
    if (s.ref != null) {
      if (typeof s.ref !== 'string' || refs.has(s.ref)) bad(`ref inválida ou repetida: ${s.ref}`);
      refs.set(s.ref, el);
    }
    // rótulo dentro da forma ou sobre a seta
    if (s.text && (SHAPES.has(type) || type === 'arrow')) {
      const label = newText({ text: s.text, fontSize: s.fontSize, strokeColor: s.strokeColor }, 0, 0, el);
      placeLabel(label, el);
      addBound(el, label.id, 'text');
      created.push(label);
    }
  }
  const elements = [...(scene?.elements || []).map((e) => touched.get(e.id) || e), ...created];
  return { elements, changed: [...created, ...touched.values()], created, refs };
}

// Edita elementos existentes (posição, tamanho, texto, estilo, pontos). Setas ligadas acompanham as formas.
export function updateElements(scene, changes) {
  if (!Array.isArray(changes) || !changes.length || changes.length > 200) bad('envie de 1 a 200 alterações');
  const all = (scene?.elements || []).map((e) => ({ ...e }));
  const byId = new Map(all.filter((e) => !e.isDeleted).map((e) => [e.id, e]));
  const changed = new Map();
  const added = [];
  for (const c of changes) {
    const el = c && byId.get(c.id);
    if (!el) bad(`elemento não encontrado: ${c?.id}`);
    if (c.x !== undefined || c.y !== undefined) {
      const dx = c.x === undefined ? 0 : num(c.x, 'x') - el.x;
      const dy = c.y === undefined ? 0 : num(c.y, 'y') - el.y;
      el.x += dx;
      el.y += dy;
      // o rótulo vai junto
      for (const b of el.boundElements || []) {
        const t = b.type === 'text' && byId.get(b.id);
        if (t) { t.x += dx; t.y += dy; changed.set(t.id, t); }
      }
    }
    if (c.width !== undefined || c.height !== undefined) {
      if (!SHAPES.has(el.type)) bad('só formas mudam de largura/altura');
      if (c.width !== undefined) el.width = num(c.width, 'largura', { min: 1 });
      if (c.height !== undefined) el.height = num(c.height, 'altura', { min: 1 });
    }
    if (c.points !== undefined) {
      if (!LINEAR.has(el.type) && el.type !== 'freedraw') bad('só setas, linhas e desenhos têm pontos');
      setPoints(el, c.points, 2);
    }
    applyStyle(el, c);
    if (c.fontSize !== undefined && el.type !== 'text') {
      const label = (el.boundElements || []).map((b) => b.type === 'text' && byId.get(b.id)).find(Boolean);
      if (label) { label.fontSize = num(c.fontSize, 'tamanho da fonte', { min: 4, max: 400 }); Object.assign(label, measure(label.text, label.fontSize)); changed.set(label.id, label); }
    }
    if (el.type === 'text') {
      if (c.fontSize !== undefined) el.fontSize = num(c.fontSize, 'tamanho da fonte', { min: 4, max: 400 });
      if (c.text !== undefined) { if (!c.text) bad('texto vazio; para tirar, apague o elemento'); el.text = el.originalText = text(c.text); }
      if (c.text !== undefined || c.fontSize !== undefined) Object.assign(el, measure(el.text, el.fontSize));
    } else if (c.text !== undefined) {
      if (!SHAPES.has(el.type) && el.type !== 'arrow') bad('este elemento não tem rótulo');
      const label = (el.boundElements || []).map((b) => b.type === 'text' && byId.get(b.id)).find(Boolean);
      if (label && c.text) { label.text = label.originalText = text(c.text); Object.assign(label, measure(label.text, label.fontSize)); changed.set(label.id, label); }
      else if (label) { label.isDeleted = true; el.boundElements = el.boundElements.filter((b) => b.id !== label.id); changed.set(label.id, label); }
      else if (c.text) {
        const nl = newText({ text: c.text, fontSize: c.fontSize, strokeColor: el.strokeColor }, 0, 0, el);
        addBound(el, nl.id, 'text');
        added.push(nl);
        byId.set(nl.id, nl);
        changed.set(nl.id, nl);
      }
    }
    changed.set(el.id, el);
  }
  // formas que mudaram arrastam as setas ligadas; rótulos voltam para o centro
  for (const el of [...changed.values()]) {
    for (const b of el.boundElements || []) {
      const a = b.type === 'arrow' && byId.get(b.id);
      if (a) { routeArrow(a, byId); changed.set(a.id, a); }
    }
  }
  for (const el of [...changed.values()]) {
    if (el.type === 'text' || el.isDeleted) continue;
    for (const b of el.boundElements || []) {
      const t = b.type === 'text' && byId.get(b.id);
      if (t) { placeLabel(t, el); changed.set(t.id, t); }
    }
  }
  for (const el of changed.values()) bump(el);
  const elements = [...all, ...added].filter((e) => !e.isDeleted || !changed.has(e.id));
  return { elements, changed: [...changed.values()].filter((e) => !e.isDeleted), removed: [...changed.values()].filter((e) => e.isDeleted).map((e) => e.id) };
}

// Apaga elementos (com os rótulos) e desfaz as ligações das setas que apontavam para eles
export function removeElements(scene, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 1000) bad('envie de 1 a 1000 ids');
  const all = (scene?.elements || []).map((e) => ({ ...e }));
  const byId = new Map(all.filter((e) => !e.isDeleted).map((e) => [e.id, e]));
  const gone = new Set();
  for (const id of ids) {
    const el = byId.get(id);
    if (!el) bad(`elemento não encontrado: ${id}`);
    gone.add(id);
    for (const b of el.boundElements || []) if (b.type === 'text') gone.add(b.id);
  }
  const changed = new Map();
  for (const el of all) {
    if (gone.has(el.id) || el.isDeleted) continue;
    let dirty = false;
    if (el.boundElements?.some((b) => gone.has(b.id))) { el.boundElements = el.boundElements.filter((b) => !gone.has(b.id)); dirty = true; }
    if (el.startBinding && gone.has(el.startBinding.elementId)) { el.startBinding = null; dirty = true; }
    if (el.endBinding && gone.has(el.endBinding.elementId)) { el.endBinding = null; dirty = true; }
    if (el.type === 'text' && el.containerId && gone.has(el.containerId)) { gone.add(el.id); continue; }
    if (dirty) changed.set(el.id, bump(el));
  }
  return { elements: all.filter((e) => !gone.has(e.id)), changed: [...changed.values()].filter((e) => !gone.has(e.id)), removed: [...gone] };
}

// Cor de fundo do canvas (appState.viewBackgroundColor); devolve o appState novo
export function setBackground(scene, value) {
  return { ...(scene?.appState || {}), viewBackgroundColor: color(value, 'cor de fundo') };
}
