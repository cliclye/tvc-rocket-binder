/* Quiet motion layer: a thin scroll progress bar and gentle fade-up reveals. Nothing else. */
const $$ = s => [...document.querySelectorAll(s)];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

function progress() {
  const bar = document.querySelector('#scrollBar'); if (!bar) return;
  let queued = false;
  const on = () => { queued = false; const h = document.documentElement.scrollHeight - innerHeight; bar.style.transform = `scaleX(${h > 0 ? scrollY / h : 0})`; };
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(on); } }, { passive: true }); on();
}
function reveals() {
  if (reduce || !('IntersectionObserver' in window)) return;
  const els = $$('.chapter .copy > h2, .chapter .copy > .lead, .chapter .feat, .chapter .spec, .sim, .chart, .game, .timeline, .checklist, pre.code');
  els.forEach(el => el.classList.add('rv'));
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .08, rootMargin: '0px 0px -4% 0px' });
  els.forEach(el => io.observe(el));
}
/* scroll-linked progress for [data-scrub] blocks → CSS var --p (0..1). pin: progress through a tall pinned block; pass: enter → leave */
function scrub() {
  if (!reduce) $$('.chapter .viz').forEach(el => { el.dataset.scrub = 'pass'; el.classList.add('scrubviz'); });
  const els = $$('[data-scrub]'); if (!els.length) return;
  let queued = false;
  const on = () => { queued = false; const vh = innerHeight;
    for (const el of els) { const r = el.getBoundingClientRect(); if (r.bottom < -vh || r.top > 2 * vh) continue;
      const p = el.dataset.scrub === 'pin' ? -r.top / Math.max(1, r.height - vh) : (vh - r.top) / (vh + r.height);
      el.style.setProperty('--p', Math.min(1, Math.max(0, p)).toFixed(4)); } };
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(on); } }, { passive: true }); addEventListener('resize', on); on();
}
export function initFX() { progress(); reveals(); scrub(); }
