// Movimento: FLIP, entradas e saídas, tarefa viajando entre colunas
import { $, boardEl } from './state.js';

// ---------- Movimento (FLIP, entradas e saídas). Respeita prefers-reduced-motion.
export const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
export const EASE_OUT = 'cubic-bezier(.2, .8, .2, 1)';
export const keyOf = (el) => (el.dataset.cardId ? `c${el.dataset.cardId}` : `k${el.dataset.colId}`);
export const cardEls = () => boardEl.querySelectorAll('.card[data-card-id]');
export const colEls = () => boardEl.querySelectorAll('.column[data-col-id]');
// Captura posições, aplica a mudança e anima cada elemento da posição antiga para a nova
export function flip(getEls, mutate, { duration = 260, enter = true, seed } = {}) {
  if (reduceMotion.matches) { mutate(); return; }
  const before = new Map();
  getEls().forEach((el) => { const r = el.getBoundingClientRect(); if (r.width || r.height) before.set(keyOf(el), r); });
  seed?.forEach((r, k) => before.set(k, r));
  mutate();
  getEls().forEach((el) => {
    const b = before.get(keyOf(el));
    if (!b) {
      if (enter) el.animate([{ opacity: 0, transform: 'translateY(8px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: EASE_OUT });
      return;
    }
    const a = el.getBoundingClientRect();
    const dx = b.left - a.left;
    const dy = b.top - a.top;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration, easing: EASE_OUT });
    }
  });
}
export const flipCards = (mutate, opts) => flip(cardEls, mutate, opts);
export const flipColumns = (mutate, opts) => flip(colEls, mutate, opts);
export async function animateOut(el, { duration = 180 } = {}) {
  if (!el || reduceMotion.matches) return;
  el.style.pointerEvents = 'none';
  await el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.94) translateY(-4px)' }], { duration, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {});
}
export function staggerIn() {
  if (reduceMotion.matches) return;
  colEls().forEach((col, i) => {
    col.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: i * 60, easing: EASE_OUT, fill: 'backwards' });
    col.querySelectorAll('.card').forEach((card, j) => {
      card.animate([{ opacity: 0, transform: 'translateY(10px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: i * 60 + 80 + Math.min(j, 8) * 45, easing: EASE_OUT, fill: 'backwards' });
    });
  });
}
export function flash(el, cls = 'landed') {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth; // reinicia a animação
  el.classList.add(cls);
  el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
}
export const cardEl = (id) => boardEl.querySelector(`.card[data-card-id="${id}"]`);

// Tarefa mudando de coluna: uma cópia levanta, faz um arco até o destino e pousa.
// A cópia fica fora do quadro (position: fixed) para não ser cortada pelo scroll das colunas.
export function travelCard(id, mutate) {
  const src = cardEl(id);
  if (reduceMotion.matches || !src) { flipCards(mutate, { duration: 380 }); flash(cardEl(id)); return; }
  const from = src.getBoundingClientRect();
  const ghost = src.cloneNode(true);
  ghost.classList.remove('active', 'ctx-open', 'landed', 'opening');
  ghost.classList.add('card-ghost');
  ghost.removeAttribute('data-card-id');
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });

  flipCards(mutate, { duration: 420, enter: false }); // as outras tarefas abrem e fecham espaço
  const dest = cardEl(id);
  if (!dest) return;
  dest.getAnimations().forEach((a) => a.cancel());
  dest.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const to = dest.getBoundingClientRect();
  dest.style.opacity = '0';
  document.body.append(ghost);

  const dx = to.left - from.left;
  const dy = to.top - from.top;
  const dist = Math.hypot(dx, dy);
  const dir = Math.sign(dx) || 1;
  const lift = -Math.min(56, 18 + dist * 0.08); // altura do arco
  const tilt = `${dir * 2.5}deg`;
  const shadowUp = '0 18px 40px rgba(24, 43, 85, .22), 0 4px 10px rgba(24, 43, 85, .10)';
  const anim = ghost.animate([
    { transform: 'none', boxShadow: 'var(--shadow-card)' },
    { offset: 0.16, transform: `translate(0, -6px) scale(1.05) rotate(${tilt})`, boxShadow: shadowUp },
    { offset: 0.6, transform: `translate(${dx * 0.62}px, ${dy * 0.62 + lift}px) scale(1.05) rotate(${tilt})`, boxShadow: shadowUp },
    { transform: `translate(${dx}px, ${dy}px)`, boxShadow: 'var(--shadow-card)' },
  ], { duration: Math.round(Math.min(720, 460 + dist * 0.25)), easing: 'cubic-bezier(.45, .05, .25, 1)' });

  const finish = () => {
    ghost.remove();
    const el = cardEl(id); // o quadro pode ter sido redesenhado no meio
    if (!el) return;
    el.style.opacity = '';
    flash(el, 'settle');
    flash(el.closest('.cards'), 'receive');
  };
  anim.finished.then(finish, finish);
}
export const prevCounts = new Map();
