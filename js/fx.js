/* Site-wide motion: countdown loader, scroll progress, reveals, text scramble,
   counters, custom cursor, magnetic buttons, parallax section numerals. */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touch = matchMedia('(hover: none)').matches;

/* ---------- countdown loader ---------- */
export function loader(readyPromise) {
  const el = $('#loader'); if (!el) return;
  const num = $('#ldNum'), bar = $('#ldBar'), msg = $('#ldMsg');
  const steps = [['T−3', 'LOADING CAD MESHES'], ['T−2', 'SPINNING UP GYROS'], ['T−1', 'ARMING TVC'], ['IGNITION', '']];
  let i = 0, ready = false, minDone = false;
  readyPromise.finally(() => { ready = true; });
  const tick = () => {
    if (i < 3 || (ready && minDone)) {
      const [n, m] = steps[Math.min(i, 3)]; num.textContent = n; msg.textContent = m;
      num.classList.remove('pop'); void num.offsetWidth; num.classList.add('pop');
      bar.style.width = Math.min(100, (i + 1) * 25) + '%';
      if (i >= 3) { setTimeout(() => { el.classList.add('gone'); document.body.classList.add('ready'); setTimeout(() => el.remove(), 900); }, 450); return; }
      i++;
    }
    setTimeout(tick, reduce ? 60 : 480);
  };
  setTimeout(() => minDone = true, reduce ? 100 : 1500);
  setTimeout(() => { ready = true; }, 9000);             // never hang on a slow CDN
  tick();
}

/* ---------- scroll progress + parallax numerals ---------- */
function scroll() {
  const bar = $('#scrollBar'), nums = $$('.chapter[data-n]');
  const on = () => {
    const h = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${h > 0 ? scrollY / h : 0})`;
    if (!reduce) nums.forEach(c => { const r = c.getBoundingClientRect(); c.style.setProperty('--py', `${(r.top + r.height / 2 - innerHeight / 2) * -0.18}px`); });
  };
  addEventListener('scroll', on, { passive: true }); on();
}

/* ---------- reveal on scroll (staggered) ---------- */
function reveals() {
  $$('.chapter').forEach((c, ci) => {
    const n = c.querySelector('.num'); if (n) c.dataset.n = n.textContent.trim().slice(0, 2);
    c.querySelectorAll('.copy > .num, .copy > h2, .copy > .lead, .copy > h4, .feat > li, .spec, .viz, .warn, .kpis, .sim, .chart, .filters, .timeline, .checklist, .tabs, pre.code, .game')
      .forEach((el, i) => { el.classList.add('rv'); el.style.setProperty('--d', `${Math.min(i, 10) * 55}ms`); });
  });
  $$('.idx-row').forEach((el, i) => { el.classList.add('rv'); el.style.setProperty('--d', `${(i % 6) * 45}ms`); });
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; e.target.classList.add('in'); io.unobserve(e.target);
    if (e.target.tagName === 'H2') scramble(e.target);
  }), { threshold: .12, rootMargin: '0px 0px -6% 0px' });
  $$('.rv').forEach(el => io.observe(el));
}

/* ---------- text scramble ---------- */
const GLYPHS = '!<>-_\\/[]{}—=+*^?#ΔΣΩ01';
export function scramble(el) {
  if (reduce || el.dataset.scr) return; el.dataset.scr = 1;
  const final = el.textContent; const n = final.length; let f = 0;
  const q = [...final].map((ch, i) => ({ ch, start: Math.floor(Math.random() * 14) + i * .6, end: Math.floor(Math.random() * 14) + 18 + i * .8 }));
  const run = () => {
    let out = '', done = 0;
    q.forEach(c => {
      if (f >= c.end || c.ch === ' ') { out += c.ch; done++; }
      else if (f >= c.start) out += `<span class="glyph">${GLYPHS[Math.floor(Math.random() * GLYPHS.length)]}</span>`;
      else out += '<span class="glyph dim">' + c.ch + '</span>';
    });
    el.innerHTML = out; f++;
    if (done < n) requestAnimationFrame(run); else el.textContent = final;
  };
  run();
}

/* ---------- count-up stats ---------- */
function counters() {
  const els = $$('.stats b, .kpis b');
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; io.unobserve(e.target);
    const el = e.target, txt = el.textContent, m = txt.match(/-?\d+(\.\d+)?/g); if (!m || reduce) return;
    const nums = m.map(Number), dec = m.map(s => (s.split('.')[1] || '').length), t0 = performance.now(), D = 1400;
    const step = now => {
      const k = Math.min(1, (now - t0) / D), e2 = 1 - Math.pow(1 - k, 3); let i = 0;
      el.textContent = txt.replace(/-?\d+(\.\d+)?/g, () => { const v = nums[i] * e2; return v.toFixed(dec[i++]); });
      if (k < 1) requestAnimationFrame(step); else el.textContent = txt;
    };
    requestAnimationFrame(step);
  }), { threshold: .6 });
  els.forEach(el => io.observe(el));
}

/* ---------- cursor + magnetic buttons ---------- */
function cursor() {
  if (touch || reduce) return;
  const dot = $('#cDot'), ring = $('#cRing'); if (!dot) return;
  document.body.classList.add('has-cursor');
  let x = innerWidth / 2, y = innerHeight / 2, rx = x, ry = y;
  addEventListener('pointermove', e => { x = e.clientX; y = e.clientY; dot.style.transform = `translate(${x}px,${y}px)`; }, { passive: true });
  const hov = 'a, button, input, .ck, .tl, .idx-row, canvas, .callout, .blk, .zone, th';
  addEventListener('pointerover', e => { const t = e.target.closest(hov); ring.classList.toggle('big', !!t && t.tagName !== 'CANVAS'); ring.classList.toggle('cv', !!t && t.tagName === 'CANVAS'); });
  addEventListener('pointerdown', () => ring.classList.add('down')); addEventListener('pointerup', () => ring.classList.remove('down'));
  const loop = () => { rx += (x - rx) * .18; ry += (y - ry) * .18; ring.style.transform = `translate(${rx}px,${ry}px)`; requestAnimationFrame(loop); };
  loop();
  // magnetic pills
  $$('.pill, .topbar nav a, .launch-btn').forEach(b => {
    b.addEventListener('pointermove', e => { const r = b.getBoundingClientRect(); const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); b.style.transform = `translate(${dx * .22}px,${dy * .3}px)`; });
    b.addEventListener('pointerleave', () => b.style.transform = '');
  });
}

/* ---------- tilt cards ---------- */
function tilts() {
  if (touch || reduce) return;
  $$('.viewer, .photo, .sim, .chart').forEach(el => {
    el.addEventListener('pointermove', e => {
      if (e.buttons) return;
      const r = el.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5;
      el.style.setProperty('--gx', `${(px + .5) * 100}%`); el.style.setProperty('--gy', `${(py + .5) * 100}%`);
    });
  });
}

export function initFX() { scroll(); reveals(); counters(); cursor(); tilts(); }
