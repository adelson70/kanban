// Lousa: mostra o agente (MCP) trabalhando. Cada alteração dele chega pelo tempo real com os elementos finais;
// aqui ela é encenada com cursores "Claude" do próprio Excalidraw (colaboradores remotos): vão até o lugar,
// desenham a forma crescendo, a seta se estendendo, o texto sendo digitado, e somem depois de um tempo parados.
// Pedidos com vários elementos ganham um cursor por elemento, todos desenhando ao mesmo tempo.
// Nada disso entra no desfazer nem é salvo no meio: no fim fica a cena final e quem chamou salva.

// Sem limite de cursores: os quatro primeiros têm cores fixas; os seguintes giram o matiz pelo ângulo áureo
const COLORS = ['#D97757', '#6A9BCC', '#788C5D', '#B0569B'];
const hsl = (h, s, l) => {
  const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};
const cursors = [];
const cursor = (i) => {
  if (!cursors[i]) {
    const c = COLORS[i] || hsl((i * 137.508) % 360, 0.45, 0.55);
    cursors[i] = { id: i ? `claude-agent-${i + 1}` : 'claude-agent', username: i ? `Claude ${i + 1}` : 'Claude', color: { background: c, stroke: c } };
  }
  return cursors[i];
};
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
  const ptrs = new Map(); // posição de cada cursor (índice do cursor -> coordenadas da cena)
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
  function paint(a, lib, over, cursors) {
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
    if (cursors && ptrs.size) scene.collaborators = collaborators();
    a.updateScene(scene);
  }

  const collaborators = () => new Map([...ptrs].map(([i, p]) => {
    const c = cursor(i);
    return [c.id, { id: c.id, socketId: c.id, username: c.username, color: c.color, pointer: { x: p.x, y: p.y, tool: 'pointer' }, button: p.button || 'up' }];
  }));

  function hideLater(a) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { ptrs.clear(); try { a.updateScene({ collaborators: new Map() }); } catch { /* desmontada */ } }, IDLE_MS);
  }

  // Leva a vista até os elementos se algum estiver fora da tela
  async function reveal(a, els, cancelled) {
    if (!els.length) return;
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
  async function play(a, lib, d, { cancelled: outer = () => false, fast = false } = {}) {
    clearTimeout(hideTimer);
    const fin = await finalOf(a, lib, d);
    if (outer()) throw CANCEL;
    const before = new Map(a.getSceneElementsIncludingDeleted().map((e) => [e.id, e]));
    if (fast || reduced()) { paint(a, lib, fin); return; }

    let failed = false; // um cursor falhou: os outros param também
    const cancelled = () => failed || outer();
    const over = new Map();
    // vários cursores animam ao mesmo tempo: junta os quadros num só desenho por frame
    let queued = false;
    const draw = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; if (!cancelled()) paint(a, lib, over, true); });
    };
    const point = (i, p) => { ptrs.set(i, p); draw(); };
    const moveTo = async (i, x, y) => {
      if (!ptrs.has(i)) ptrs.set(i, { x: x - 140 + (i % 6) * 60, y: y - 90 - (i % 6) * 40 });
      const from = { ...ptrs.get(i) };
      const ms = Math.min(700, Math.max(250, Math.hypot(x - from.x, y - from.y) * 0.9));
      await tween(ms, cancelled, (k) => point(i, { x: lerp(from.x, x, k), y: lerp(from.y, y, k) }));
    };
    const lift = (i) => { const p = ptrs.get(i); if (p) point(i, { x: p.x, y: p.y }); };
    const labelsOf = (el) => (el.boundElements || []).map((b) => b.type === 'text' && fin.get(b.id)).filter(Boolean);
    const isLabel = (e) => e.type === 'text' && e.containerId && fin.get(e.containerId);

    // Um cursor por item, todos ao mesmo tempo
    async function crew(items, fn) {
      const queue = [...items];
      const n = queue.length;
      await Promise.all(Array.from({ length: n }, async (_, i) => {
        try {
          while (queue.length) { if (cancelled()) throw CANCEL; await fn(i, queue.shift()); }
        } catch (e) { failed = true; throw e; }
      }));
    }

    async function type(i, t) {
      const n = t.text.length;
      await moveTo(i, t.x, t.y + t.height / 2);
      await tween(Math.min(1600, 40 * n), cancelled, (_k, raw) => {
        const k = Math.max(1, Math.ceil(n * raw));
        over.set(t.id, { ...t, text: t.text.slice(0, k), originalText: t.text.slice(0, k) });
        point(i, { x: t.x + t.width * (k / n), y: t.y + t.height * 0.85 });
      });
      over.set(t.id, t);
    }

    async function add(i, f) {
      if (f.type === 'text') { await type(i, f); return; }
      if (f.points?.length > 1) {
        const pts = f.points;
        await moveTo(i, f.x + pts[0][0], f.y + pts[0][1]);
        // comprimento acumulado, para a ponta avançar em velocidade constante
        const acc = [0];
        for (let j = 1; j < pts.length; j++) acc.push(acc[j - 1] + Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]));
        const total = acc[acc.length - 1] || 1;
        await tween(f.type === 'freedraw' ? 900 : 500, cancelled, (k) => {
          const L = total * k;
          let j = 1;
          while (j < pts.length - 1 && acc[j] < L) j++;
          const seg = acc[j] - acc[j - 1] || 1;
          const u = Math.min(1, Math.max(0, (L - acc[j - 1]) / seg));
          const tip = [lerp(pts[j - 1][0], pts[j][0], u), lerp(pts[j - 1][1], pts[j][1], u)];
          const part = [...pts.slice(0, j), tip];
          const xs = part.map((p) => p[0]);
          const ys = part.map((p) => p[1]);
          over.set(f.id, { ...f, points: part, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys), ...(f.pressures && { pressures: [] }) });
          point(i, { x: f.x + tip[0], y: f.y + tip[1], button: 'down' });
        });
      } else if (f.type === 'rectangle' || f.type === 'ellipse' || f.type === 'diamond') {
        await moveTo(i, f.x, f.y);
        await tween(550, cancelled, (k) => {
          const w = Math.max(1, f.width * k);
          const h = Math.max(1, f.height * k);
          over.set(f.id, { ...f, width: w, height: h });
          point(i, { x: f.x + w, y: f.y + h, button: 'down' });
        });
      } else {
        const c = center(f);
        await moveTo(i, c.x, c.y);
      }
      over.set(f.id, f);
      lift(i);
      for (const t of labelsOf(f)) if (!before.has(t.id)) await type(i, t);
    }

    if (d.action === 'add') {
      // formas que só ganharam ligações com setas novas: sem animação
      for (const [id, f] of fin) if (f && before.has(id)) over.set(id, f);
      const fresh = [...fin].filter(([id, f]) => f && !before.has(id)).map(([, f]) => f);
      const top = fresh.filter((f) => !isLabel(f));
      await reveal(a, top, cancelled);
      // primeiro formas, textos e traços; depois as setas, que se ligam a eles
      await crew(top.filter((f) => f.type !== 'arrow'), add);
      await crew(top.filter((f) => f.type === 'arrow'), add);
      await crew(fresh.filter((f) => isLabel(f) && !over.has(f.id)), type);
    } else if (d.action === 'update') {
      // tudo o que mudou se move junto (forma, rótulo e setas ligadas); o cursor segue a forma principal
      const changed = [...fin].filter(([, f]) => f);
      const main = changed.map(([, f]) => f).find((f) => !isLabel(f) && f.type !== 'arrow') || changed[0]?.[1];
      if (main) {
        const old = before.get(main.id) || main;
        await reveal(a, [old, main], cancelled);
        const c0 = center(old);
        await moveTo(0, c0.x, c0.y);
        await tween(500, cancelled, (k) => {
          for (const [id, f] of changed) {
            const o = before.get(id);
            if (!o) { if (k >= 1) over.set(id, f); continue; }
            const v = { ...f, x: lerp(o.x, f.x, k), y: lerp(o.y, f.y, k), width: lerp(o.width, f.width, k), height: lerp(o.height, f.height, k) };
            if (f.points && o.points?.length === f.points.length) v.points = f.points.map((p, j) => [lerp(o.points[j][0], p[0], k), lerp(o.points[j][1], p[1], k)]);
            if (f.type === 'text' && k < 1) { v.text = o.text; v.originalText = o.originalText; }
            over.set(id, v);
          }
          const c = center(over.get(main.id) || main);
          point(0, { x: c.x, y: c.y, button: 'down' });
        });
        await crew(changed.map(([id, f]) => [before.get(id), f]).filter(([o, f]) => f.type === 'text' && (!o || o.text !== f.text)).map(([, f]) => f), type);
      }
    } else if (d.action === 'delete') {
      for (const [id, f] of fin) if (f) over.set(id, f);
      const gone = d.removed.map((id) => before.get(id)).filter((e) => e && !(e.type === 'text' && e.containerId && d.removed.includes(e.containerId)));
      await reveal(a, gone, cancelled);
      await crew(gone, async (i, e) => {
        const c = center(e);
        await moveTo(i, c.x, c.y);
        const group = [e, ...d.removed.map((id) => before.get(id)).filter((t) => t?.containerId === e.id)];
        await tween(350, cancelled, (k) => {
          for (const g of group) over.set(g.id, { ...g, opacity: (g.opacity ?? 100) * (1 - k) });
          point(i, { x: c.x, y: c.y, button: 'down' });
        });
        for (const g of group) over.set(g.id, null);
        lift(i);
      });
    }
    for (const i of ptrs.keys()) ptrs.set(i, { x: ptrs.get(i).x, y: ptrs.get(i).y });
    paint(a, lib, fin, true);
  }

  return {
    // `apply`: encerra de imediato com a cena final (ex.: Lousa fechando no meio da encenação)
    apply: async (a, lib, d) => paint(a, lib, await finalOf(a, lib, d)),
    async play(a, lib, d, opts) {
      try { await play(a, lib, d, opts); } catch (e) { if (e !== CANCEL) throw e; }
    },
    idle: (a) => hideLater(a),
    reset: () => { clearTimeout(hideTimer); ptrs.clear(); },
    CANCEL,
  };
}
