// Lousa: mostra o agente (MCP) trabalhando. Cada alteração dele chega pelo tempo real com os elementos finais;
// aqui ela é encenada com o cursor "Claude" do próprio Excalidraw (colaborador remoto): vai até o lugar,
// desenha a forma crescendo, a seta se estendendo, o texto sendo digitado, e some depois de um tempo parado.
// Nada disso entra no desfazer nem é salvo no meio: no fim fica a cena final e quem chamou salva.

const CURSOR_ID = 'claude-agent';
const COLOR = { background: '#D97757', stroke: '#D97757' };
const IDLE_MS = 2500;
const CANCEL = Symbol('cancelado');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise(requestAnimationFrame);
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const lerp = (a, b, t) => a + (b - a) * t;
const center = (e) => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 });
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const FAMILIES = { 1: 'Virgil', 2: 'Helvetica', 3: 'Cascadia', 5: 'Excalifont', 6: 'Nunito', 7: 'Lilita One', 8: 'Comic Shanns', 9: 'Liberation Sans' };

// Carrega as fontes dos textos antes de medi-los: o Excalidraw só baixa uma fonte quando já há texto dela
// na cena, e medir com a fonte reserva deixa a caixa estreita (o texto aparece cortado)
export async function loadFonts(elements) {
  const chars = new Map();
  for (const e of elements) {
    if (e.type !== 'text' || !FAMILIES[e.fontFamily]) continue;
    chars.set(e.fontFamily, (chars.get(e.fontFamily) || '') + e.text);
  }
  await Promise.all([...chars].map(([f, text]) => document.fonts.load(`20px "${FAMILIES[f]}"`, text.replace(/\s+/g, '') || 'a').catch(() => {})));
}

export function createAgentPlayer() {
  let ptr = null; // posição do cursor (coordenadas da cena)
  let hideTimer = null;

  // Cena final do evento: elementos tocados (restaurados e com o texto medido de verdade) e removidos
  async function finalOf(a, lib, d) {
    await loadFonts(d.elements);
    const merged = new Map(a.getSceneElementsIncludingDeleted().map((e) => [e.id, e]));
    for (const e of d.elements) merged.set(e.id, e);
    for (const id of d.removed) merged.delete(id);
    const restored = lib.restoreElements([...merged.values()], null, { repairBindings: true, refreshDimensions: true });
    const fin = new Map(restored.map((e) => [e.id, e]));
    // rótulos (texto ligado) voltam para o centro da forma ou da seta depois de medidos
    for (const e of d.elements) {
      const t = fin.get(e.id);
      const c = t?.type === 'text' && t.containerId && fin.get(t.containerId);
      if (!c) continue;
      let mid = center(c);
      if (c.points?.length > 1) {
        const i = (c.points.length - 1) / 2;
        const p = c.points[Math.floor(i)];
        const q = c.points[Math.ceil(i)];
        mid = { x: c.x + (p[0] + q[0]) / 2, y: c.y + (p[1] + q[1]) / 2 };
      }
      t.x = mid.x - t.width / 2;
      t.y = mid.y - t.height / 2;
    }
    const over = new Map();
    for (const e of d.elements) if (fin.has(e.id)) over.set(e.id, fin.get(e.id));
    for (const id of d.removed) over.set(id, null);
    return over;
  }

  // Aplica substituições (id -> elemento, ou null para tirar) sobre a cena atual, preservando o resto
  // (inclusive o que a pessoa estiver desenhando ao mesmo tempo)
  function paint(a, lib, over, cursor) {
    const out = [];
    const seen = new Set();
    for (const e of a.getSceneElementsIncludingDeleted()) {
      if (!over.has(e.id)) { out.push(e); continue; }
      seen.add(e.id);
      const v = over.get(e.id);
      if (v) out.push(v);
    }
    for (const [id, v] of over) if (v && !seen.has(id)) out.push(v);
    const scene = { elements: out, captureUpdate: lib.CaptureUpdateAction.NEVER };
    if (cursor) scene.collaborators = collaborators(cursor);
    a.updateScene(scene);
  }

  const collaborators = (c) => new Map([[CURSOR_ID, {
    id: CURSOR_ID, socketId: CURSOR_ID, username: 'Claude', color: COLOR,
    pointer: { x: c.x, y: c.y, tool: 'pointer' }, button: c.button || 'up',
  }]]);

  function hideLater(a) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { try { a.updateScene({ collaborators: new Map() }); } catch { /* desmontada */ } }, IDLE_MS);
  }

  // Leva a vista até o elemento se ele estiver fora da tela
  async function reveal(a, els, cancelled) {
    const s = a.getAppState();
    const z = s.zoom.value;
    const left = -s.scrollX;
    const top = -s.scrollY;
    const right = left + s.width / z;
    const bottom = top + s.height / z;
    const m = 40 / z;
    const inside = els.every((e) => e.x >= left + m && e.y >= top + m && e.x + e.width <= right - m && e.y + e.height <= bottom - m);
    if (inside) return;
    a.scrollToContent(els, { animate: true, duration: 450 });
    await sleep(480);
    if (cancelled()) throw CANCEL;
  }

  async function tween(ms, cancelled, fn) {
    const t0 = performance.now();
    for (;;) {
      if (cancelled()) throw CANCEL;
      const t = Math.min(1, (performance.now() - t0) / ms);
      fn(ease(t), t);
      if (t >= 1) return;
      await frame();
    }
  }

  // Encena um evento whiteboard.agent. `fast`: só aplica o resultado (fila grande ou movimento reduzido).
  async function play(a, lib, d, { cancelled = () => false, fast = false } = {}) {
    clearTimeout(hideTimer);
    const fin = await finalOf(a, lib, d);
    if (cancelled()) throw CANCEL;
    const before = new Map(a.getSceneElementsIncludingDeleted().map((e) => [e.id, e]));
    if (fast || reduced()) { paint(a, lib, fin); return; }

    const over = new Map();
    const draw = (cursor) => paint(a, lib, over, cursor);
    const moveTo = async (x, y) => {
      if (!ptr) ptr = { x: x - 140, y: y - 90 };
      const from = { ...ptr };
      const ms = Math.min(700, Math.max(250, Math.hypot(x - from.x, y - from.y) * 0.9));
      await tween(ms, cancelled, (k) => { ptr = { x: lerp(from.x, x, k), y: lerp(from.y, y, k) }; draw({ ...ptr }); });
    };
    const labelsOf = (el) => (el.boundElements || []).map((b) => b.type === 'text' && fin.get(b.id)).filter(Boolean);
    const isLabel = (e) => e.type === 'text' && e.containerId && fin.get(e.containerId);

    async function type(t) {
      const n = t.text.length;
      await moveTo(t.x, t.y + t.height / 2);
      await tween(Math.min(1600, 40 * n), cancelled, (_k, raw) => {
        const k = Math.max(1, Math.ceil(n * raw));
        over.set(t.id, { ...t, text: t.text.slice(0, k), originalText: t.text.slice(0, k) });
        ptr = { x: t.x + t.width * (k / n), y: t.y + t.height * 0.85 };
        draw({ ...ptr });
      });
      over.set(t.id, t);
    }

    async function add(f) {
      await reveal(a, [f], cancelled);
      if (f.type === 'text') { await type(f); return; }
      if (f.points?.length > 1) {
        const pts = f.points;
        const start = { x: f.x + pts[0][0], y: f.y + pts[0][1] };
        await moveTo(start.x, start.y);
        // comprimento acumulado, para a ponta avançar em velocidade constante
        const acc = [0];
        for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        const total = acc[acc.length - 1] || 1;
        await tween(f.type === 'freedraw' ? 900 : 500, cancelled, (k) => {
          const L = total * k;
          let i = 1;
          while (i < pts.length - 1 && acc[i] < L) i++;
          const seg = acc[i] - acc[i - 1] || 1;
          const u = Math.min(1, Math.max(0, (L - acc[i - 1]) / seg));
          const tip = [lerp(pts[i - 1][0], pts[i][0], u), lerp(pts[i - 1][1], pts[i][1], u)];
          const part = [...pts.slice(0, i), tip];
          const xs = part.map((p) => p[0]);
          const ys = part.map((p) => p[1]);
          over.set(f.id, { ...f, points: part, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys), ...(f.pressures && { pressures: [] }) });
          ptr = { x: f.x + tip[0], y: f.y + tip[1], button: 'down' };
          draw({ ...ptr });
        });
      } else if (f.type === 'rectangle' || f.type === 'ellipse' || f.type === 'diamond') {
        await moveTo(f.x, f.y);
        await tween(550, cancelled, (k) => {
          const w = Math.max(1, f.width * k);
          const h = Math.max(1, f.height * k);
          over.set(f.id, { ...f, width: w, height: h });
          ptr = { x: f.x + w, y: f.y + h, button: 'down' };
          draw({ ...ptr });
        });
      } else {
        const c = center(f);
        await moveTo(c.x, c.y);
      }
      over.set(f.id, f);
      ptr = { x: ptr.x, y: ptr.y };
      draw({ ...ptr });
      for (const t of labelsOf(f)) if (!before.has(t.id)) await type(t);
    }

    if (d.action === 'add') {
      // formas que só ganharam ligações com setas novas: sem animação
      for (const [id, f] of fin) if (f && before.has(id)) over.set(id, f);
      for (const [id, f] of fin) if (f && !before.has(id) && !isLabel(f)) await add(f);
      for (const [id, f] of fin) if (f && !before.has(id) && isLabel(f) && !over.has(id)) await type(f);
    } else if (d.action === 'update') {
      // tudo o que mudou se move junto (forma, rótulo e setas ligadas); o cursor segue a forma principal
      const changed = [...fin].filter(([, f]) => f);
      const main = changed.map(([, f]) => f).find((f) => !isLabel(f) && f.type !== 'arrow') || changed[0]?.[1];
      if (main) {
        const old = before.get(main.id) || main;
        await reveal(a, [old, main], cancelled);
        const c0 = center(old);
        await moveTo(c0.x, c0.y);
        await tween(500, cancelled, (k) => {
          for (const [id, f] of changed) {
            const o = before.get(id);
            if (!o) { if (k >= 1) over.set(id, f); continue; }
            const v = { ...f, x: lerp(o.x, f.x, k), y: lerp(o.y, f.y, k), width: lerp(o.width, f.width, k), height: lerp(o.height, f.height, k) };
            if (f.points && o.points?.length === f.points.length) v.points = f.points.map((p, i) => [lerp(o.points[i][0], p[0], k), lerp(o.points[i][1], p[1], k)]);
            if (f.type === 'text' && k < 1) { v.text = o.text; v.originalText = o.originalText; }
            over.set(id, v);
          }
          const m = over.get(main.id) || main;
          const c = center(m);
          ptr = { x: c.x, y: c.y, button: 'down' };
          draw({ ...ptr });
        });
        for (const [id, f] of changed) {
          const o = before.get(id);
          if (f.type === 'text' && (!o || o.text !== f.text)) await type(f);
        }
      }
    } else if (d.action === 'delete') {
      for (const [id, f] of fin) if (f) over.set(id, f);
      const gone = d.removed.map((id) => before.get(id)).filter((e) => e && !(e.type === 'text' && e.containerId && d.removed.includes(e.containerId)));
      for (const e of gone) {
        await reveal(a, [e], cancelled);
        const c = center(e);
        await moveTo(c.x, c.y);
        const group = [e, ...d.removed.map((id) => before.get(id)).filter((t) => t?.containerId === e.id)];
        await tween(350, cancelled, (k) => {
          for (const g of group) over.set(g.id, { ...g, opacity: (g.opacity ?? 100) * (1 - k) });
          ptr = { x: c.x, y: c.y, button: 'down' };
          draw({ ...ptr });
        });
        for (const g of group) over.set(g.id, null);
      }
    }
    paint(a, lib, fin, ptr ? { x: ptr.x, y: ptr.y } : null);
  }

  return {
    // `apply`: encerra de imediato com a cena final (ex.: Lousa fechando no meio da encenação)
    apply: async (a, lib, d) => paint(a, lib, await finalOf(a, lib, d)),
    async play(a, lib, d, opts) {
      try { await play(a, lib, d, opts); } catch (e) { if (e !== CANCEL) throw e; }
    },
    idle: (a) => hideLater(a),
    reset: () => { clearTimeout(hideTimer); ptr = null; },
    CANCEL,
  };
}
