/* "Fly it yourself" — keep a finless, unstable rocket upright with the gimbal.
   Arcade physics: real inertia, lever arm and gimbal stop, aero instability scaled ×0.3 so a human can fly it.
   Autopilot runs the firmware PID (pid.c port) on the same model. */
import { pidNew, pidUpdate, thrust as f15, BURN } from './sim.js?v=20';

const D2R = Math.PI / 180, G = 9.80665;
export function initGame(canvas, hud) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  function resize() { dpr = Math.min(devicePixelRatio || 1, 2); W = canvas.clientWidth; H = canvas.clientHeight; canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  resize(); addEventListener('resize', resize);

  // vehicle (V5.5): 964 g, I 0.089 kg·m², pivot arm 0.379 m, CP 0.52 m ahead of CG
  const M = .964, I = .089, L = .379, CPARM = .52, AREF = Math.PI * .0381 ** 2;
  const GMAX = 6;                                        // gimbal stop (deg)
  let S, best = 0, mode = 'idle', auto = false, keys = { l: 0, r: 0 }, aim = null, rnd = mulberry(7);
  try { best = +localStorage.getItem('tvc-game-best-f15') || 0; } catch (e) {}
  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function reset() {
    rnd = mulberry(Math.floor(Math.random() * 1e9));
    S = { lift: false, apo: 0, t: 0, th: (rnd() - .5) * 1.2 * D2R, w: 0, x: 0, vx: 0, h: 0, v: 0, del: 0, cmd: 0, wind: 0, gustT: 2, gust: 0, pid: pidNew(), trail: [], parts: [], clouds: [], score: 0, maxTilt: 0, msg: '' };
    for (let i = 0; i < 26; i++) S.clouds.push({ x: (rnd() - .5) * 220, y: 30 + rnd() * 900, s: .6 + rnd() * 1.4, d: .3 + rnd() * .7 });
  }
  reset();
  const mass = () => M - .06 * Math.min(1, S.t / BURN);  // 60 g of propellant burns off

  /* ---- input ---- */
  canvas.addEventListener('pointermove', e => { const r = canvas.getBoundingClientRect(); aim = ((e.clientX - r.left) / r.width - .5) * 2; });
  canvas.addEventListener('pointerleave', () => aim = null);
  canvas.addEventListener('pointerdown', () => { if (mode !== 'fly') start(); });
  addEventListener('keydown', e => {
    if (!inView) return;
    if (e.key === 'ArrowLeft' || e.key === 'a') { keys.l = 1; e.preventDefault(); }
    if (e.key === 'ArrowRight' || e.key === 'd') { keys.r = 1; e.preventDefault(); }
    if (e.key === ' ' && mode !== 'fly') { start(); e.preventDefault(); }
  });
  addEventListener('keyup', e => { if (e.key === 'ArrowLeft' || e.key === 'a') keys.l = 0; if (e.key === 'ArrowRight' || e.key === 'd') keys.r = 0; });
  let inView = false; new IntersectionObserver(es => inView = es[0].isIntersecting, { threshold: .3 }).observe(canvas);
  function start() { reset(); mode = 'fly'; }

  /* ---- physics step (1 ms) ---- */
  const cfg = { kp: 18, ki: 2.2, kd: 2.0, ilim: .15, olim: 1, rl: 28, dcut: 20 };
  function step(dt) {
    S.t += dt;
    const T = S.t < BURN ? f15(S.t) : 0, m = mass();
    if (!S.lift) { if (T > m * G) S.lift = true; else return; }         // sits on the rail until thrust > weight (≈0.29 s)
    S.gustT -= dt; if (S.gustT < 0) { S.gust = (rnd() - .5) * 2 * (1.5 + Math.min(3.5, S.h / 12)); S.gustT = .8 + rnd() * 1.6; }
    S.wind += (S.gust - S.wind) * Math.min(1, dt * 2.2);
    const boost = S.t < BURN;
    let target = 0;
    if (boost) {
      if (keys.l || keys.r) target = (keys.r - keys.l) * GMAX;
      else if (auto) { if (Math.round(S.t * 1000) % 5 === 0) S.cmd = pidUpdate(S.pid, cfg, 0, S.th + (rnd() - .5) * .002, .005); target = S.cmd * GMAX * .78; }
      else target = aim == null ? 0 : aim * GMAX;                       // steer the nose toward the pointer
    }
    target = Math.max(-GMAX, Math.min(GMAX, target));
    const lim = 160 * dt; S.del += Math.max(-lim, Math.min(lim, target - S.del));
    const D = .5 * 1.2 * S.v * Math.abs(S.v) * .6 * AREF;
    const alpha = Math.abs(S.v) > 1 ? S.th - Math.atan2(S.wind - S.vx, Math.abs(S.v)) : 0;
    const Maero = .3 * .5 * 1.2 * (S.v * S.v + S.wind * S.wind) * AREF * 2 * alpha * CPARM;
    const Mtvc = T * Math.sin(S.del * D2R) * L;
    if (S.h < 1) S.w = 0;                                                 // 1 m launch rail
    else { S.w += (Mtvc + Maero) / I * dt; S.w *= (1 - .15 * dt); S.th += S.w * dt; }
    const acc = (T - D) / m - G * Math.cos(S.th);
    S.v += acc * dt; S.h = Math.max(0, S.h + S.v * Math.cos(S.th) * dt);
    S.vx += (Math.sin(S.th) * T / m - S.vx * .4 + (S.wind - S.vx) * .05) * dt; S.x += S.vx * dt;
    S.apo = Math.max(S.apo, S.h);
    if (boost) S.maxTilt = Math.max(S.maxTilt, Math.abs(S.th) / D2R);
    if (boost && Math.abs(S.th) > 25 * D2R && mode === 'fly') { mode = 'crash'; S.msg = 'TILT > 25° — TVC FAULT'; boom(); finish(); }
    if (!boost && S.v * Math.cos(S.th) <= 0 && mode === 'fly') { mode = 'done'; S.msg = `APOGEE ${S.apo.toFixed(1)} m`; finish(); }
  }
  function finish() { S.score = Math.round(S.apo * 10) / 10; if (!auto && S.score > best) { best = S.score; try { localStorage.setItem('tvc-game-best-f15', best); } catch (e) {} } }
  function boom() { for (let i = 0; i < 160; i++) { const a = rnd() * 6.28, s = 4 + rnd() * 14; S.parts.push({ x: S.x, y: S.h, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: 0, life: .8 + rnd() * .9, k: 'boom' }); } }

  /* ---- render ---- */
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (!inView && mode !== 'fly') return;
    if (mode === 'fly') { for (let i = 0; i < Math.round(dt * 1000); i++) step(.001); }
    // particles
    if (mode === 'fly' && S.lift && S.t < BURN) {
      const nx = S.x - Math.sin(S.th) * .55, ny = S.h - Math.cos(S.th) * .55, pa = S.th + S.del * D2R * 2.2;
      for (let i = 0; i < 6; i++) S.parts.push({ x: nx, y: ny, vx: -Math.sin(pa) * (14 + rnd() * 10) + (rnd() - .5) * 3, vy: -Math.cos(pa) * (14 + rnd() * 10) + S.v * .2, t: 0, life: .18 + rnd() * .2, k: 'fire' });
      if (rnd() < .7) S.parts.push({ x: nx, y: ny, vx: (rnd() - .5) * 2 + S.wind * .3, vy: (rnd() - .5) * 2, t: 0, life: 3 + rnd() * 2, k: 'smoke', s: .5 + rnd() });
    }
    S.parts.forEach(p => { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; if (p.k === 'smoke') { p.vx += (S.wind * .25 - p.vx) * dt * .4; p.vy += .6 * dt; } if (p.k === 'boom') p.vy -= 9 * dt; });
    S.parts = S.parts.filter(p => p.t < p.life);
    draw();
    // HUD
    hud({ mode, alt: S.h, v: S.v, tilt: S.th / D2R, gim: S.del, wind: S.wind, best, score: S.score, auto, t: S.t, msg: S.msg, phase: !S.lift ? 'ON RAIL' : S.t < BURN ? 'BOOST · TVC ON' : mode === 'fly' ? 'COAST · TVC OFF' : 'APOGEE', maxTilt: S.maxTilt });
  }
  requestAnimationFrame(frame);

  function draw() {
    const camY = Math.max(0, S.h - 6), camX = S.x, px = 26;      // px per metre
    const sx = x => W / 2 + (x - camX) * px, sy = y => H * .62 - (y - camY) * px;
    // sky: blue → indigo → space with altitude
    const k = Math.min(1, S.h / 600);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, mix('#7fb2ff', '#04060e', k)); g.addColorStop(.7, mix('#cfe1ff', '#11163a', k)); g.addColorStop(1, mix('#fde6d4', '#1d1550', k));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // stars fade in
    if (k > .15) { ctx.fillStyle = `rgba(255,255,255,${(k - .15) * .9})`; for (let i = 0; i < 120; i++) { const x = (i * 137.5 + camX * 2) % W, y = (i * 71.3 + camY * 3) % H; ctx.fillRect((x + W) % W, (y + H) % H, 1.4, 1.4); } }
    // altitude ladder
    ctx.strokeStyle = `rgba(${k > .5 ? '255,255,255' : '20,24,51'},.12)`; ctx.fillStyle = `rgba(${k > .5 ? '255,255,255' : '20,24,51'},.45)`; ctx.font = '11px JetBrains Mono, monospace'; ctx.textAlign = 'right';
    for (let m = Math.floor(camY / 5) * 5 - 10; m < camY + H / px; m += 5) { if (m < 0) continue; const y = sy(m); ctx.beginPath(); ctx.moveTo(W - 60, y); ctx.lineTo(W - 14, y); ctx.stroke(); ctx.fillText(m + ' m', W - 64, y + 4); }
    // clouds (parallax)
    S.clouds.forEach(c => { const y = H * .62 - (c.y - camY * c.d) * px * .6; if (y < -80 || y > H + 80) return; const x = ((W / 2 + (c.x - camX * c.d) * px * .5) % (W + 300) + W + 300) % (W + 300) - 150;
      ctx.fillStyle = `rgba(255,255,255,${.55 * (1 - k)})`; for (let j = 0; j < 4; j++) { ctx.beginPath(); ctx.ellipse(x + j * 22 * c.s, y + (j % 2) * 6, 34 * c.s, 15 * c.s, 0, 0, 7); ctx.fill(); } });
    // ground + pad
    const gy = sy(-.6);
    if (gy < H + 10) {
      ctx.fillStyle = '#2b3a2a'; ctx.fillRect(0, gy, W, H - gy);
      ctx.fillStyle = '#3e4c3a'; ctx.fillRect(0, gy, W, 6);
      ctx.fillStyle = '#5b6070'; ctx.fillRect(sx(-.6), gy - 6, .6 * 2 * px, 6);
      ctx.fillStyle = '#c4c8cc'; ctx.fillRect(sx(.12), sy(1.0), 3, gy - sy(1.0));
    }
    // particles
    S.parts.forEach(p => {
      const kk = p.t / p.life, x = sx(p.x), y = sy(p.y);
      if (p.k === 'smoke') { ctx.fillStyle = `rgba(${mixRGB([235, 235, 240], [160, 165, 180], kk)},${.35 * (1 - kk)})`; ctx.beginPath(); ctx.arc(x, y, (6 + kk * 26) * p.s, 0, 7); ctx.fill(); }
      else { ctx.globalCompositeOperation = 'lighter'; const r = p.k === 'boom' ? 6 * (1 - kk) + 2 : 9 * (1 - kk) + 2;
        const c = kk < .3 ? '255,245,210' : kk < .6 ? '255,170,60' : '230,80,30'; ctx.fillStyle = `rgba(${c},${1 - kk})`; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.globalCompositeOperation = 'source-over'; }
    });
    // rocket
    if (mode !== 'crash' || S.t < .1) drawRocket(sx(S.x), sy(S.h), S.th, S.del, mode === 'fly' && S.lift && S.t < BURN, px);
    // wind arrow
    const wa = S.wind; ctx.save(); ctx.translate(70, 46); ctx.fillStyle = k > .5 ? '#fff' : '#121833'; ctx.font = '600 10px JetBrains Mono, monospace'; ctx.textAlign = 'left'; ctx.fillText('WIND', -36, 4);
    ctx.strokeStyle = '#6a4cff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(10 + wa * 6, 0); ctx.stroke();
    ctx.fillStyle = '#6a4cff'; ctx.beginPath(); const tip = 10 + wa * 6, s2 = Math.sign(wa) || 1; ctx.moveTo(tip + s2 * 6, 0); ctx.lineTo(tip, -5); ctx.lineTo(tip, 5); ctx.fill(); ctx.restore();
    // aim indicator
    if (aim != null && mode === 'fly' && !auto) { ctx.strokeStyle = 'rgba(255,90,31,.6)'; ctx.setLineDash([4, 5]); ctx.beginPath(); const ax = W / 2 + aim * W / 2; ctx.moveTo(ax, 0); ctx.lineTo(ax, H); ctx.stroke(); ctx.setLineDash([]); }
  }
  function drawRocket(x, y, th, del, firing, px) {
    const len = 1.0 * px * 2.5, d = .076 * px * 3.4;
    ctx.save(); ctx.translate(x, y); ctx.rotate(th);
    // flame
    if (firing) { ctx.save(); ctx.translate(0, len * .48); ctx.rotate(-del * D2R * 2.2); const fl = len * (.55 + Math.random() * .25);
      const gr = ctx.createLinearGradient(0, 0, 0, fl); gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(.3, 'rgba(255,170,60,.9)'); gr.addColorStop(1, 'rgba(255,60,20,0)');
      ctx.fillStyle = gr; ctx.globalCompositeOperation = 'lighter'; ctx.beginPath(); ctx.moveTo(-d * .35, 0); ctx.quadraticCurveTo(0, fl * 1.1, d * .35, 0); ctx.fill(); ctx.globalCompositeOperation = 'source-over'; ctx.restore(); }
    // gimbal / motor
    ctx.save(); ctx.translate(0, len * .44); ctx.rotate(-del * D2R * 2.2); ctx.fillStyle = '#e8846b'; ctx.fillRect(-d * .28, -d * .2, d * .56, d * .55); ctx.restore();
    // body
    const bg = ctx.createLinearGradient(-d / 2, 0, d / 2, 0); bg.addColorStop(0, '#a98458'); bg.addColorStop(.45, '#e3c69e'); bg.addColorStop(1, '#8e6c45');
    ctx.fillStyle = bg; ctx.fillRect(-d / 2, -len * .38, d, len * .82);
    ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(-d / 2, -len * .38 + len * .47, d, 1.2);
    ctx.fillStyle = '#5b2a86'; ctx.fillRect(-d * .2, len * .02, d * .4, d * .5);     // avionics window glint
    // nose
    const ng = ctx.createLinearGradient(-d / 2, 0, d / 2, 0); ng.addColorStop(0, '#1d2128'); ng.addColorStop(.5, '#4a515c'); ng.addColorStop(1, '#16191f');
    ctx.fillStyle = ng; ctx.beginPath(); ctx.moveTo(-d / 2, -len * .38); ctx.bezierCurveTo(-d / 2, -len * .5, -d * .2, -len * .56, 0, -len * .56); ctx.bezierCurveTo(d * .2, -len * .56, d / 2, -len * .5, d / 2, -len * .38); ctx.fill();
    ctx.restore();
  }
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  function mix(a, b, k) { const A = hex(a), B = hex(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',')})`; }
  function mixRGB(A, B, k) { return A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(','); }

  return {
    start, setAuto(v) { auto = v; }, get auto() { return auto; },
  };
}
