// Rascunhos locais (localStorage): texto pequeno, leitura síncrona ao abrir o painel.
// IndexedDB só valeria para volumes grandes ou binários; aqui não compensa a complexidade.
const PREFIX = 'kanban.draft.v1.';
const MAX_AGE = 30 * 24 * 60 * 60 * 1000; // 30 dias

export function getDraft(key) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d.v !== 'string' || Date.now() - d.t > MAX_AGE) { localStorage.removeItem(PREFIX + key); return null; }
    return d; // { v: valor, t: quando foi salvo }
  } catch { return null; }
}
export function setDraft(key, value) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify({ v: value, t: Date.now() })); return true; } catch { return false; } // cota cheia ou modo privado
}
export function clearDraft(key) {
  try { localStorage.removeItem(PREFIX + key); } catch { /* ignora */ }
}
// Apaga rascunhos vencidos; com `all`, apaga todos (ao sair da conta)
export function purgeDrafts({ all = false } = {}) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k?.startsWith(PREFIX)) continue;
      if (all) { localStorage.removeItem(k); continue; }
      try { const d = JSON.parse(localStorage.getItem(k)); if (!d || Date.now() - d.t > MAX_AGE) localStorage.removeItem(k); } catch { localStorage.removeItem(k); }
    }
  } catch { /* ignora */ }
}

// Gravação com debounce: no máximo uma escrita a cada `wait` ms enquanto a pessoa digita
export function draftSaver(key, wait = 600, onSaved) {
  let timer = null;
  let pending = null;
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    if (pending === null) return;
    const v = pending;
    pending = null;
    if (setDraft(key, v)) onSaved?.();
  };
  return {
    save(value) { pending = value; clearTimeout(timer); timer = setTimeout(flush, wait); },
    flush,
    cancel() { clearTimeout(timer); timer = null; pending = null; },
  };
}

export function timeAgo(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'agora há pouco';
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const hr = Math.round(m / 60);
  if (hr < 24) return `há ${hr} h`;
  return `há ${Math.round(hr / 24)} dia(s)`;
}
