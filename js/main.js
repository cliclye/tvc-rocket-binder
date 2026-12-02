import { initHero, initStory, initTVC, initAvionics, initRecovery, REC_STEPS, REC_END } from './scene.js?v=20';
import { runAttitude, runTrajectory, thrust, BURN } from './sim.js?v=20';
import { initFX } from './fx.js?v=20';
import { initGame } from './game.js?v=20';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const tip = $('#tip');
const showTip = (e, html) => { tip.innerHTML = html; tip.style.opacity = 1; tip.style.left = Math.min(innerWidth - 300, e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 14) + 'px'; };
const hideTip = () => tip.style.opacity = 0;
addEventListener('scroll', () => hideTip(), { passive: true });
const ACC = '#ff5a1f', ACC2 = '#6a4cff', MUTED = '#868ca6', LINE = '#dfe2ec', INK = '#121833';
const svgEl = (tag, attrs = {}, parent) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent && parent.appendChild(e); return e; };
function fitCanvas(c, h) {
  const dpr = Math.min(devicePixelRatio || 1, 2), w = c.clientWidth || c.parentElement.clientWidth;
  c.width = w * dpr; c.height = h * dpr; c.style.height = h + 'px';
  const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return [ctx, w, h];
}
$('#printBtn').addEventListener('click', e => { e.preventDefault(); window.print(); });

/* ===================== index ===================== */
const IDX = [
  ['MECHANICAL', [['01', 'Airframe', 's-airframe'], ['02', 'Thrust Vector Mount', 's-tvc'], ['03', 'Avionics Bay', 's-avionics'], ['04', 'Recovery — animated ejection', 's-recovery']]],
  ['SOFTWARE', [['05', 'Flight Firmware', 's-arch'], ['06', 'Flight State Machine', 's-fsm'], ['07', 'Source', 's-code'], ['08', 'Control Loop Sandbox', 's-pid'], ['09', 'Fly It Yourself', 's-game']]],
  ['ANALYSIS', [['10', 'Flight Profile', 's-traj'], ['11', 'Motor Trade Study', 's-motor'], ['12', 'Mass & Stability', 's-mass']]],
  ['PROTOTYPING', [['13', 'Iterations', 's-iter'], ['14', 'Before First Flight', 's-open']]],
];
$('#idx').innerHTML = IDX.map(([h, rows]) => `<div class="idx-h">${h}</div>` + rows.map(([n, t, id]) => `<a class="idx-row" href="#${id}"><span>${n}</span>${t}</a>`).join('')).join('');

/* ===================== hero 3D ===================== */
const heroP = initHero($('#heroCanvas'), {
  calloutsEl: $('#heroCallouts'), linesEl: $('#heroLines'), onReady: () => $('#heroLoading').remove(),
  onLaunch: st => {
    const hud = $('#heroHud'), stage = $('#heroStage');
    if (!st) { hud.classList.remove('on'); stage.classList.remove('launching'); $('#launchBtn').disabled = false; $('#launchAbort').hidden = true; return; }
    stage.classList.add('launching'); hud.classList.add('on');
    const T = st.ts >= 0 ? `T+${st.ts.toFixed(1)} s` : `T−${(-st.ts).toFixed(1)} s`;
    const arming = st.st === 'ARMING' ? `<div class="hh-arm"><span>Pad arming · still + vertical for 3 s</span><i style="width:${st.arm * 100}%"></i></div>` : '';
    hud.innerHTML = `<div class="hh-top"><span class="hh-st">${st.st}</span><span class="hh-t">${T}</span></div>${arming}
      <div class="hh-g"><div><b>${st.alt.toFixed(1)}</b><span>altitude m</span></div><div><b>${st.vel.toFixed(1)}</b><span>speed m/s</span></div>
      <div><b>${st.thr.toFixed(1)}</b><span>thrust N</span></div><div><b>${st.tilt.toFixed(1)}°</b><span>tilt</span></div></div>
      <div class="hh-alt"><i style="height:${Math.min(100, st.alt / st.apo * 100)}%"></i><em style="bottom:100%">${st.apo.toFixed(0)} m</em></div>
      <div class="hh-note">${st.note || (st.speed > 1 ? '2× speed' : 'real time')} · F15 trajectory sim</div>`;
  }
});
heroP.then(h => {
  $('#explode').addEventListener('input', e => h.setExplode(+e.target.value));
  $('#xray').addEventListener('click', e => e.target.classList.toggle('on', h.toggleXray()));
  $('#spin').addEventListener('click', e => e.target.classList.toggle('on', h.toggleSpin()));
  $('#heroReset').addEventListener('click', () => { h.reset(); $('#explode').value = 0; h.setExplode(0); });
  $('#launchBtn').addEventListener('click', () => { $('#explode').value = 0; $('#xray').classList.remove('on'); if (h.launch()) { $('#launchBtn').disabled = true; $('#launchAbort').hidden = false; } });
  $('#launchAbort').addEventListener('click', () => h.abort());
  $$('#launchSpeed button').forEach(b => b.addEventListener('click', () => { $$('#launchSpeed button').forEach(x => x.classList.toggle('on', x === b)); h.setSpeed(+b.dataset.s); }));
}).catch(err => { $('#heroLoading').textContent = '3D needs an internet connection for three.js (' + err.message + ')'; console.error(err); });
initFX();

/* ===================== story: pinned scroll tour ===================== */
(() => {
  const sec = $('#story'); if (!sec) return;
  const beats = $$('#story .beat').map(el => ({ el, a: +el.dataset.a, b: +el.dataset.b }));
  const bar = $('#storyBar'), hint = $('#storyHint'), top = $('.topbar');
  addEventListener('scroll', () => { const r = sec.getBoundingClientRect(); top.classList.toggle('dark', r.top < 40 && r.bottom > 40); }, { passive: true });
  const render = p => {
    for (const bt of beats) {
      const span = bt.b - bt.a, fin = Math.min(1, Math.max(0, (p - bt.a) / (span * .22))), fout = bt.b > 1 ? 1 : Math.min(1, Math.max(0, (bt.b - p) / (span * .22)));
      const o = Math.min(fin, fout), y = (1 - fin) * 40 - (1 - fout) * 40;
      bt.el.style.opacity = o.toFixed(3); bt.el.style.transform = `translate3d(0,${y.toFixed(1)}px,0)`; bt.el.style.pointerEvents = o > .5 ? 'auto' : 'none';
    }
    bar.style.transform = `scaleY(${p.toFixed(4)})`;
    const r = sec.getBoundingClientRect(); top.classList.toggle('dark', r.top < 40 && r.bottom > 40); hint.style.opacity = Math.max(0, 1 - p * 25).toFixed(2);
  };
  render(0);
  // 3D loads lazily, just before the section comes into view
  const io = new IntersectionObserver(es => { if (!es[0].isIntersecting) return; io.disconnect();
    initStory($('#storyCanvas'), { section: sec, onProgress: render }).catch(err => console.error(err)); }, { rootMargin: '600px 0px' });
  io.observe(sec);
  $('#storyLaunch').addEventListener('click', e => { e.preventDefault(); scrollTo({ top: 0, behavior: 'smooth' }); setTimeout(() => $('#launchBtn').disabled || $('#launchBtn').click(), 700); });
})();

/* ===================== Fly it yourself ===================== */
(() => {
  const game = initGame($('#gameCanvas'), st => {
    $('#gHud').innerHTML = `<div><b>${st.alt.toFixed(0)}</b><span>ALT m</span></div><div><b>${st.v.toFixed(1)}</b><span>VEL m/s</span></div>
      <div class="${Math.abs(st.tilt) > 15 ? 'warn' : ''}"><b>${st.tilt.toFixed(1)}°</b><span>TILT</span><i style="width:${Math.min(100, Math.abs(st.tilt) / 25 * 100)}%"></i></div>
      <div><b>${st.gim.toFixed(1)}°</b><span>GIMBAL</span></div><div><b>${st.wind.toFixed(1)}</b><span>WIND m/s</span></div><div><b>${st.best}</b><span>BEST m</span></div><div class="ph"><b>${st.phase}</b><span>T+${st.t.toFixed(1)} s</span></div>`;
    const o = $('#gOver');
    if (st.mode === 'idle') o.innerHTML = `<h3>On the rail · F15-0 loaded</h3><p>Click, tap or press Space to launch</p>`;
    else if (st.mode === 'crash') o.innerHTML = `<h3>${st.msg}</h3><p>Lost it at <b>${st.score} m</b>. The firmware gives up past 25° and centres the gimbal.</p><p>Click or Space to fly again</p>`;
    else if (st.mode === 'done') o.innerHTML = `<h3>${st.msg}</h3><p>Max tilt in boost <b>${st.maxTilt.toFixed(1)}°</b>${st.auto ? ' · autopilot' : ` · best ${st.best} m`}</p><p>Firmware PID on the same model: 56.9 m. Click or Space to fly again.</p>`;
    o.classList.toggle('on', st.mode !== 'fly');
  });
  $('#gStart').addEventListener('click', () => game.start());
  $('#gAuto').addEventListener('click', e => { game.setAuto(!game.auto); e.target.textContent = 'Autopilot: ' + (game.auto ? 'ON (firmware PID)' : 'OFF'); e.target.classList.toggle('solid', game.auto); });
})();

/* ===================== TVC viewer ===================== */
initTVC($('#tvcCanvas')).then(tv => {
  $('#tvcLoading').remove();
  const ax = $('#ax'), ay = $('#ay'); let mode = 'all', t0 = 0;
  const update = () => {
    const a = +ax.value, b = +ay.value;
    $('#axOut').textContent = a.toFixed(1) + '°'; $('#ayOut').textContent = b.toFixed(1) + '°';
    const p = tv.setPose(a, b);
    const usA = 1500 + p.ph / 0.09, usB = 1500 + p.ps / 0.09;
    const flag = us => Math.abs(us - 1500) > 250 ? ' <span style="color:#6a4cff">beyond 1250–1750 µs</span>' : '';
    const tilt = Math.hypot(a, b);
    $('#tvcReadout').innerHTML =
      `Motor tilt <b>${tilt.toFixed(2)}°</b> &nbsp;(pitch ${a.toFixed(1)}°, yaw ${b.toFixed(1)}°)<br>` +
      `Servo A horn (inner, header 1) <b>${p.ph >= 0 ? '+' : ''}${p.ph.toFixed(1)}°</b> → ≈ ${usA.toFixed(0)} µs${flag(usA)}<br>` +
      `Servo B horn (outer, header 2) <b>${p.ps >= 0 ? '+' : ''}${p.ps.toFixed(1)}°</b> → ≈ ${usB.toFixed(0)} µs${flag(usB)}<br>` +
      `<span style="color:#868ca6">Horn angles solved from link lengths (v57lib.py pose_mats). µs at 0.09°/µs; sign set by the bench tilt test.</span>`;
  };
  ax.addEventListener('input', () => { mode === 'sweep' && setMode('all'); update(); });
  ay.addEventListener('input', () => { mode === 'sweep' && setMode('all'); update(); });
  function setMode(m) {
    mode = m; $$('#tvcMode button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    const dim = m === 'links';
    tv.setSteer && tv.setSteer(m === 'steer');
    ['outer', 'inner', 'motor', 'f15', 'servoA', 'servoB'].forEach(k => { const mt = tv.parts[k].material; mt.transparent = dim; mt.opacity = dim ? 0.15 : 1; mt.depthWrite = !dim; });
  }
  $$('#tvcMode button').forEach(b => b.addEventListener('click', () => { setMode(b.dataset.m); t0 = performance.now(); }));
  $('#tvcCanvas').addEventListener('pointermove', e => {
    if (mode !== 'steer') return;
    const r = e.currentTarget.getBoundingClientRect();
    ax.value = (((e.clientY - r.top) / r.height - .5) * -13).toFixed(1); ay.value = (((e.clientX - r.left) / r.width - .5) * 13).toFixed(1); update();
  });
  tv.onFrame(t => {
    if (mode !== 'sweep') return;
    const s = (t - t0) / 1000;
    ax.value = (6 * Math.sin(s * 1.6)).toFixed(1); ay.value = (6 * Math.cos(s * 1.6)).toFixed(1); update();
  });
  update();
}).catch(e => $('#tvcLoading').textContent = 'Could not load 3D (' + e.message + ')');

/* ===================== Avionics ===================== */
initAvionics($('#avCanvas'), { onHover: (d, e) => d ? showTip(e, `<b>${d.name}</b><br>${d.desc}`) : hideTip() }).then(av => {
  $('#avLoading').remove();
  $$('#avMode button').forEach(b => b.addEventListener('click', () => {
    $$('#avMode button').forEach(x => x.classList.toggle('on', x === b));
    const photo = b.dataset.m === 'photo';
    $('#boardPhotos').classList.toggle('hidden', !photo); $('#avStage').style.display = photo ? 'none' : '';
    if (!photo) av.setView(b.dataset.m);
  }));
}).catch(e => { $('#avLoading').textContent = 'Could not load 3D (' + e.message + ')'; console.error(e); });

/* ===================== Station map ===================== */
(() => {
  const Z0 = -5, Z1 = 997.6, X0 = 30, X1 = 1070, sx = z => X0 + (z - Z0) / (Z1 - Z0) * (X1 - X0), R = 38.1 * (X1 - X0) / (Z1 - Z0), CY = 120;
  const svg = svgEl('svg', { viewBox: '0 0 1100 330' });
  const zones = [
    [0, 114, 'TVC mount', '#e8846b', 'K-9 V8 gimbal, pivots z 57.2/57.4. Motor tube 0–114, F15 nozzle at z −2.4 (2.6 mm inside the skirt). Servo A window z 18–57, Servo B z 76–107.5.'],
    [124, 128, 'Blast baffle', '#30353a', 'Solid printed baffle + Nomex disc. The F15-0 forward vent exits through the servo cut-outs.'],
    [204, 322, 'FC sled', '#5b2a86', 'Two rings + spine. EasyTVC board z 216–296, IMU ≈ z 242. XIAO ESP32-C3 z 285–306 under the V5-16 cap. Rail button + insert at z 212.'],
    [332, 414, 'Battery sled', '#3b6fb6', '2S 450 mAh LiPo in a cradle with velcro; XT30 extension to the board. Upper rail button at z 416.'],
    [417.2, 519.2, 'Coupler + pyro', '#4a5560', 'Service coupler 417.2–519.2 (tube joint at 467.2). BPS bulkhead 494.2–519.2: charge wells A → P1, B → P3; ¼″ U-bolt.'],
    [519.2, 621.2, 'Piston', '#9aa3a8', 'One-piece printed piston, 74.0 OD × 102, ribbed cap, cord through Ø5 (RTV-sealed), tethered 40 cm up the cord.'],
    [627, 743, 'Parachute', '#6a4cff', 'Estes 30″ nylon packed Ø64 × 76 inside a Nomex wrap. Descent ≈ 6.3 m/s.'],
    [743, 830, 'Shock cord', '#e3b23c', '⅛″ Kevlar Z-fold to the nose eye bolt, quick links.'],
    [830, 997.6, 'Nose', '#2c3238', 'Shoulder 830–880, ellipse 115 mm to the tip. Plug V5-06b with a forged ¼″-20 eye bolt.'],
  ];
  const g = svgEl('g', {}, svg);
  svgEl('rect', { x: sx(-5), y: CY - R, width: sx(467.2) - sx(-5), height: 2 * R, fill: '#efe4d6', stroke: '#c9a27a', 'stroke-width': 1.5, rx: 2 }, g);
  svgEl('rect', { x: sx(467.2), y: CY - R, width: sx(880) - sx(467.2), height: 2 * R, fill: '#efe4d6', stroke: '#c9a27a', 'stroke-width': 1.5 }, g);
  const nx = sx(880), nl = sx(997.6) - nx;
  svgEl('path', { d: `M${nx},${CY - R} A${nl},${R} 0 0 1 ${nx},${CY + R} Z`, fill: '#e6e8e9', stroke: '#2c3238', 'stroke-width': 1.5 }, g);
  const info = document.createElement('div'); info.className = 'readout'; info.innerHTML = 'Hover a section of the rocket.';
  zones.forEach(([a, b, name, col, txt], i) => {
    const zg = svgEl('g', { class: 'zone' }, svg);
    const w = Math.max(4, sx(b) - sx(a));
    svgEl('rect', { x: sx(a), y: CY - R + 6, width: w, height: 2 * R - 12, fill: col, opacity: .75, rx: 2 }, zg);
    const hit = svgEl('rect', { class: 'hit', x: sx(a) - 2, y: 40, width: w + 4, height: 250, fill: 'transparent' }, zg);
    const ly = i % 2 ? 230 : 250, mx = sx(a) + w / 2;
    svgEl('line', { x1: mx, y1: CY + R, x2: mx, y2: ly - 14, stroke: '#c5cad8' }, zg);
    const t = svgEl('text', { x: mx, y: ly, 'text-anchor': 'middle', 'font-size': 12, fill: '#353c5a', 'font-weight': 600 }, zg); t.textContent = name;
    const zt = svgEl('text', { x: mx, y: ly + 15, 'text-anchor': 'middle', 'font-size': 10, fill: MUTED, 'font-family': 'JetBrains Mono' }, zg); zt.textContent = `z ${a}–${b}`;
    zg.addEventListener('mouseenter', () => { info.innerHTML = `<b>${name}</b> · z ${a}–${b} mm<br>${txt}`; zg.querySelector('rect').setAttribute('opacity', 1); });
    zg.addEventListener('mouseleave', () => zg.querySelector('rect').setAttribute('opacity', .75));
  });
  // markers
  [[467.2, 'tube joint'], [57.4, 'gimbal pivot'], [436, 'CG (V5.5)'], [957, 'CP']].forEach(([z, l], i) => {
    const x = sx(z), col = l.startsWith('CG') ? ACC : l === 'CP' ? ACC2 : '#868ca6';
    svgEl('line', { x1: x, y1: CY - R - 14, x2: x, y2: CY + R + 4, stroke: col, 'stroke-dasharray': '3 3', 'stroke-width': 1.3 }, svg);
    const t = svgEl('text', { x, y: CY - R - 20 - (i % 2) * 14, 'text-anchor': 'middle', 'font-size': 11, fill: col, 'font-weight': 600 }, svg); t.textContent = l;
  });
  svgEl('text', { x: 30, y: 316, 'font-size': 11, fill: MUTED }, svg).textContent = '← tail (nozzle)';
  const tt = svgEl('text', { x: 1070, y: 316, 'font-size': 11, fill: MUTED, 'text-anchor': 'end' }, svg); tt.textContent = 'nose tip →';
  $('#stationMap').append(svg, info);
})();

/* ===================== Recovery animation ===================== */
let recApi = null;
(() => {
  $('#recSteps').innerHTML = REC_STEPS.map((s, i) => `<button data-i="${i}"><span>${String(i + 1).padStart(2, '0')} · ${s.k}</span>${s.title}</button>`).join('');
  // real-flight clock for each animation moment (the event itself is slowed way down)
  const real = t => t < 1.2 ? 5.2 * t / 1.2 : t < 2.3 ? 5.2 + (t - 1.2) / 1.1 * 0.05 : t < 4.7 ? 5.25 + (t - 2.3) / 2.4 * 1.2 : 6.45 + (t - 4.7) / (REC_END - 4.7) * 3;
  initRecovery($('#recCanvas'), {
    onStep: (st) => {
      const s = REC_STEPS[st.step];
      if (st.changed) {
        $('#recCap').innerHTML = `<div class="k">${String(st.step + 1).padStart(2, '0')} / ${REC_STEPS.length} · ${s.k}</div><h5>${s.title}</h5><p>${s.d}</p>`;
        $$('#recSteps button').forEach((b, i) => b.classList.toggle('on', i === st.step));
      }
      const T = real(st.t), slow = st.t > 1.2 && st.t < 2.3 ? 'slowed ~20×' : st.t >= 2.3 && st.t < 4.7 ? 'slowed ~2×' : 'real time';
      const state = st.t < 1.2 ? 'COAST' : st.t < 5.3 ? (st.t < 1.21 ? 'APOGEE' : 'DESCENT') : 'DESCENT';
      $('#recHud').innerHTML = `flight time <b>T+${T.toFixed(2)} s</b> <span style="color:#868ca6">(${slow})</span><br>` +
        `FSM <span class="st">${st.t < 1.2 ? 'COAST' : 'APOGEE → DESCENT'}</span><br>` +
        `chamber <b>${st.psi.toFixed(1)} psi</b><div class="bar"><i style="width:${Math.min(100, st.psi / 14 * 100)}%"></i></div>` +
        `piston force <b>${st.force.toFixed(0)} N</b> · travel <b>${Math.min(st.pist, 360).toFixed(0)} mm</b><br>` +
        `P1 ${st.t >= 1.2 ? '<b>FIRED</b>' : 'armed'} · P3 ${st.t >= 4.7 ? '<b>FIRED</b>' : 'armed'} · chute ${Math.round(st.deploy * 100)} %`;
      if (!scrubbing) $('#recScrub').value = st.t;
      $('#recPlay').textContent = st.playing ? '❚❚ Pause' : (st.t >= REC_END ? '↻ Replay' : '▶ Play');
    }
  }).then(api => {
    recApi = api; $('#recLoading').remove(); api.setPsi(+$('#psi').value);
    $('#recPlay').addEventListener('click', () => api.toggle());
    $$('#recSteps button').forEach(b => b.addEventListener('click', () => api.jump(+b.dataset.i)));
    $$('#recSpeed button').forEach(b => b.addEventListener('click', () => { $$('#recSpeed button').forEach(x => x.classList.toggle('on', x === b)); api.setSpeed(+b.dataset.s); }));
    const sc = $('#recScrub');
    sc.addEventListener('pointerdown', () => { scrubbing = true; api.pause(); });
    sc.addEventListener('input', () => api.seek(+sc.value));
    sc.addEventListener('pointerup', () => { scrubbing = false; });
    // start playing when the section scrolls into view
    new IntersectionObserver(es => { if (es[0].isIntersecting && api.t === 0) api.play(); }, { threshold: .5 }).observe($('#recStage'));
    api.pause();
  }).catch(e => { $('#recLoading').textContent = 'Could not load 3D (' + e.message + ')'; console.error(e); });
})();
var scrubbing = false;

/* ===================== Ejection calculator ===================== */
(() => {
  const A = 43.5e-4, upd = () => {
    const psi = +$('#psi').value, F = psi * 6894.76 * A;
    $('#psiOut').textContent = psi + ' psi';
    const inBand = psi >= 8 && psi <= 12;
    const nose = 9 + (psi - 8) / 4 * 2, pist = 15 + (psi - 8) / 4 * 4;
    $('#ejectOut').innerHTML = `Force on Ø74 piston (43.5 cm²): <b style="color:${ACC}">${F.toFixed(0)} N</b> (${(F / 9.81).toFixed(1)} kgf)<br>` +
      `Stack ≈ 220 g, chamber ≈ 400 cm³<br>` +
      (inBand ? `Analysis band 8–12 psi → nose ≈ <b>${nose.toFixed(1)} m/s</b>, piston ≈ <b>${pist.toFixed(1)} m/s</b> at exit`
        : `<span style="color:${ACC2}">Outside the 8–12 psi band analysed for V5.1 — ground-test, starting small.</span>`);
  };
  $('#psi').addEventListener('input', () => { upd(); recApi && recApi.setPsi(+$('#psi').value); }); upd();
})();

/* ===================== Architecture diagram ===================== */
(() => {
  const B = [
    ['imu', 20, 20, 'BMI088 IMU', 'SPI1 · gyro + accel', 'bmi088.c — 6-axis IMU on SPI1. Sensor +Z out of the component side (measured 2026-10-15). Feeds the attitude filter every tick.'],
    ['baro', 20, 110, 'Barometer', 'I²C · BMP/BME280', 'bme280.c on I²C with the STM32 internal pull-ups. Altitude and vertical speed for apogee detection.'],
    ['att', 220, 20, 'Attitude filter', 'quaternion, P/I correction', 'attitude.c — integrates gyro into a quaternion; corrects with accel as a gravity reference only on the pad (P/I gains). Rejects non-finite input and bad dt.'],
    ['nav', 220, 110, 'Nav', 'altitude · v-speed', 'nav.c — baro altitude above the pad and vertical speed for the flight FSM.'],
    ['arm', 420, 20, 'Pad arming', 'still + vertical 3 s', 'pad_arm.c — arms after 3 s still and < 10° from vertical; disarms past 20°. Requires a working SD card.'],
    ['fsm', 420, 110, 'Flight FSM', 'IDLE → … → LANDED', 'flight_fsm.c — launch detect 1.8 g / 40 ms, burnout, apogee (v ≤ 0 or 5.8 s failsafe), landed. See section 06.'],
    ['ctl', 220, 210, 'TVC controller', '2× PID + roll comp', 'controller.c — tilt errors from the quaternion, roll compensation (rotates PID state by the roll step, leads the command by roll rate), 2 axes of pid.c, fault latch past 25°.'],
    ['pwm', 20, 210, 'PWM → servos', 'TIM3 PB0/PB1 · 50 Hz', 'pwm_driver.c — 1250–1750 µs to the two MG90Ds (header 1 = CAD Servo A, header 2 = CAD Servo B).'],
    ['rec', 420, 210, 'Recovery', 'P1 / P3 · compiled out', 'pyro_seq.c, recovery_charge.c — fires P1 at apogee, P3 backup. EASYTVC_PYRO_OUTPUTS_COMPILED_IN = 0 until bench-tested.'],
    ['log', 20, 310, 'Logger', 'SD card sessions', 'data_logger.c + sd_raw.c — every flight session to microSD; Studio reads them back for charts, CSV and 3D replay.'],
    ['tel', 220, 310, 'Telemetry', 'USART2 115200', 'telemetry.c — 10 Hz CSV + 1 Hz status through a non-blocking 512 B ring. Never stalls the 200 Hz loop.'],
    ['xiao', 420, 310, 'XIAO ESP32-C3', 'DroneBridge radio', 'Wireless ground link (docs/wireless-telemetry.md): 5V, GND, TX2→D2, RX2→D3. Studio Live dashboard + radio tuning page.'],
    ['studio', 220, 410, 'EasyTVC Studio', 'Mac app · sim · DFU', 'Native Mac app: rocket setup writes vehicle_config.h, 3D sim with the real C controller in the loop, 40-flight Monte Carlo, DFU flash with read-back, live board, flight logs.'],
  ];
  const svg = svgEl('svg', { viewBox: '0 0 600 470' });
  const defs = svgEl('defs', {}, svg); const mk = svgEl('marker', { id: 'ar', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto' }, defs); svgEl('path', { d: 'M0,0L10,5L0,10z', fill: '#b3b9cb' }, mk);
  const pos = {}; B.forEach(b => pos[b[0]] = [b[1], b[2]]);
  const W = 160, H = 56;
  const E = [['imu', 'att'], ['baro', 'nav'], ['att', 'arm'], ['nav', 'fsm'], ['att', 'ctl'], ['fsm', 'ctl'], ['ctl', 'pwm'], ['fsm', 'rec'], ['fsm', 'log'], ['ctl', 'tel'], ['tel', 'xiao'], ['xiao', 'studio'], ['arm', 'fsm']];
  const cen = k => [pos[k][0] + W / 2, pos[k][1] + H / 2];
  E.forEach(([a, b]) => { const [x1, y1] = cen(a), [x2, y2] = cen(b); const dx = x2 - x1, dy = y2 - y1;
    const s = Math.min(Math.abs((W / 2 + 4) / (dx || 1e-9)), Math.abs((H / 2 + 4) / (dy || 1e-9)));
    svgEl('line', { x1: x1 + dx * s, y1: y1 + dy * s, x2: x2 - dx * s, y2: y2 - dy * s, stroke: '#c5cad8', 'stroke-width': 1.4, 'marker-end': 'url(#ar)' }, svg); });
  B.forEach(([k, x, y, t, s, d]) => {
    const g = svgEl('g', { class: 'blk' }, svg);
    svgEl('rect', { x, y, width: W, height: H, rx: 10, fill: '#fff', stroke: k === 'ctl' ? ACC : '#d3d7e3', 'stroke-width': 1.4 }, g);
    svgEl('text', { x: x + 12, y: y + 23, 'font-size': 13, 'font-weight': 700, fill: INK }, g).textContent = t;
    svgEl('text', { x: x + 12, y: y + 41, 'font-size': 10.5, fill: MUTED, 'font-family': 'JetBrains Mono' }, g).textContent = s;
    g.addEventListener('click', () => { $$('#archDiagram .blk').forEach(z => z.classList.remove('on')); g.classList.add('on'); $('#archInfo').innerHTML = `<b>${t}</b><br>${d}`; });
  });
  $('#archDiagram').appendChild(svg);
  $('#archInfo').innerHTML = '<b>Data flow</b><br>IMU → attitude → controller → servos runs at 200 Hz; the FSM decides when TVC and recovery are allowed.';
})();

/* ===================== FSM diagram ===================== */
(() => {
  const S = [
    ['IDLE', 'Power-up / disarmed. Nothing moves; logging off.', 'ARMED when sensors healthy, rocket still and vertical (< 10°) for 3 s, and SD present.'],
    ['ARMED', 'Solid green LED + chirp every second. Waiting for ignition.', 'BOOST when |a| ≥ 1.8 g and axial ≥ 0.9 g for 40 ms. Back to IDLE on any bad sample or tilt > 20°.'],
    ['BOOST', 'TVC active from 80 ms after launch. PID holds the motor under the CG.', 'COAST when axial accel drops below the burnout threshold after the minimum boost time. FAULT if arming qualification is lost or tilt > 25°.'],
    ['COAST', 'Gimbal centred — nothing to steer with after burnout.', 'APOGEE when vertical speed ≤ 0 after the minimum time, or at the failsafe (CHUTE_BACKUP_MS 5800).'],
    ['APOGEE', 'Drogue / chute deployment requested (one shot).', 'DESCENT immediately on the next tick.'],
    ['DESCENT', 'Under canopy. Main-deploy altitude check if configured.', 'LANDED when |v| stays below the landed speed for the confirm time.'],
    ['LANDED', 'Logging stops. Safe to approach.', '—'],
  ];
  const svg = svgEl('svg', { viewBox: '0 0 600 400' });
  const defs = svgEl('defs', {}, svg); const mk = svgEl('marker', { id: 'ar2', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto' }, defs); svgEl('path', { d: 'M0,0L10,5L0,10z', fill: ACC }, mk);
  const P = [[40, 30], [230, 30], [420, 30], [420, 150], [230, 150], [40, 150], [40, 270]];
  const W = 140, H = 52;
  const nodes = [];
  for (let i = 0; i < S.length - 1; i++) { const [x1, y1] = P[i], [x2, y2] = P[i + 1];
    let a, b; if (y1 === y2) { const dir = x2 > x1 ? 1 : -1; a = [x1 + (dir > 0 ? W : 0), y1 + H / 2]; b = [x2 + (dir > 0 ? 0 : W), y2 + H / 2]; } else { a = [x1 + W / 2, y1 + H]; b = [x2 + W / 2, y2]; }
    svgEl('line', { x1: a[0], y1: a[1], x2: b[0] - (b[0] - a[0]) * .03, y2: b[1] - (b[1] - a[1]) * .05, stroke: ACC, 'stroke-width': 1.6, 'marker-end': 'url(#ar2)' }, svg); }
  svgEl('path', { d: `M${P[1][0] + 30},${P[1][1]} C${P[1][0] + 10},-5 ${P[0][0] + W - 10},-5 ${P[0][0] + W - 20},${P[0][1]}`, fill: 'none', stroke: '#b3b9cb', 'stroke-dasharray': '4 3', 'marker-end': 'url(#ar)' }, svg);
  svgEl('text', { x: 185, y: 12, 'font-size': 10, fill: MUTED, 'text-anchor': 'middle' }, svg).textContent = 'disarm';
  S.forEach(([n], i) => { const [x, y] = P[i]; const g = svgEl('g', { class: 'blk' }, svg);
    svgEl('rect', { x, y, width: W, height: H, rx: 26, fill: '#fff', stroke: '#d3d7e3', 'stroke-width': 1.4 }, g);
    svgEl('text', { x: x + W / 2, y: y + 31, 'text-anchor': 'middle', 'font-size': 14, 'font-weight': 800, 'font-style': 'italic', fill: INK }, g).textContent = n;
    nodes.push(g); g.addEventListener('click', () => sel(i)); });
  const fg = svgEl('g', { class: 'blk' }, svg); svgEl('rect', { x: 330, y: 300, width: 230, height: 52, rx: 26, fill: '#efeaff', stroke: ACC2, 'stroke-width': 1.4 }, fg);
  svgEl('text', { x: 445, y: 331, 'text-anchor': 'middle', 'font-size': 14, 'font-weight': 800, 'font-style': 'italic', fill: ACC2 }, fg).textContent = 'FAULT';
  svgEl('text', { x: 445, y: 375, 'text-anchor': 'middle', 'font-size': 10.5, fill: MUTED }, svg).textContent = 'from BOOST / COAST / DESCENT on bad data';
  fg.addEventListener('click', () => { nodes.forEach(n => n.classList.remove('on')); fg.classList.add('on'); $('#fsmInfo').innerHTML = '<b>FAULT</b><br>Non-finite numbers in flight trip it at once; unhealthy sensors only after the grace time. TVC centres; the state is latched until power cycle.'; });
  function sel(i) { nodes.forEach((n, j) => n.classList.toggle('on', j === i)); fg.classList.remove('on'); $('#fsmInfo').innerHTML = `<b>${S[i][0]}</b><br>${S[i][1]}<br><span style="color:${MUTED}">Exit →</span> ${S[i][2]}`; }
  $('#fsmDiagram').appendChild(svg); sel(2);
})();

/* ===================== Source viewer ===================== */
(() => {
  const files = ['controller.c', 'pid.c', 'flight_fsm.c', 'attitude.c', 'pad_arm.c', 'vehicle_config.h', 'easytvc_safety.h'];
  const KW = /^(if|else|for|while|do|return|static|const|void|bool|float|double|unsigned|int|char|struct|typedef|switch|case|break|continue|default|true|false|sizeof|enum|inline|extern|volatile)$/;
  const TY = /^(uint8_t|uint16_t|uint32_t|int32_t|int16_t|size_t|EasyTVC\w+)$/;
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function hl(src) {
    const re = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(^[ \t]*#[ \t]*\w+)|(\b0x[0-9a-fA-F]+[uU]?\b|\b\d+\.?\d*(?:[eE][-+]?\d+)?[fFuUlL]*\b)|([A-Za-z_]\w*)/gm;
    const toks = []; let last = 0, m;
    while ((m = re.exec(src))) {
      if (m.index > last) toks.push(['', src.slice(last, m.index)]);
      let c = ''; if (m[1]) c = 'c'; else if (m[2]) c = 's'; else if (m[3]) c = 'p'; else if (m[4]) c = 'n'; else if (m[5]) c = KW.test(m[5]) ? 'k' : TY.test(m[5]) ? 't' : '';
      toks.push([c, m[0]]); last = re.lastIndex;
    }
    toks.push(['', src.slice(last)]);
    const lines = [[]];
    toks.forEach(([c, t]) => t.split('\n').forEach((part, i) => { if (i) lines.push([]); if (part) lines[lines.length - 1].push(c ? `<span class="tk-${c}">${esc(part)}</span>` : esc(part)); }));
    return lines.map(l => `<span class="ln">${l.join('') || ' '}</span>`).join('');
  }
  const cache = {};
  async function show(f) {
    $$('#codeTabs button').forEach(b => b.classList.toggle('on', b.textContent === f));
    if (!cache[f]) cache[f] = await fetch('assets/src/' + f).then(r => r.text()).catch(() => '// could not load ' + f + ' (open the binder through the local server)');
    $('#codeView').innerHTML = hl(cache[f]); $('#codeView').scrollTop = 0;
  }
  $('#codeTabs').innerHTML = files.map(f => `<button>${f}</button>`).join('');
  $$('#codeTabs button').forEach(b => b.addEventListener('click', () => show(b.textContent)));
  show(files[0]);
  fetch('assets/src/gitlog.txt').then(r => r.text()).then(t => {
    const rows = t.trim().split('\n').map(l => l.split('|'));
    $('#gitLog').innerHTML = `<h4>Firmware history · ${rows.length} commits</h4>` + rows.map(([d, s]) => `<div class="c"><time>${d}</time><span>${esc(s)}</span></div>`).join('');
  }).catch(() => {});
})();

/* ===================== PID sandbox ===================== */
(() => {
  const PRE = [['Flight (V5.3 retune)', 18, 2.2, 2.0, 28], ['Previous 16/2.2/1.5', 16, 2.2, 1.5, 28], ['Aggressive 24/2.2/3.4', 24, 2.2, 3.4, 28], ['P only', 18, 0, 0, 28], ['Soft', 8, 0.5, 0.8, 20]];
  const ids = ['kp', 'ki', 'kd', 'rl', 'wind', 'mis', 'auth'];
  const el = Object.fromEntries(ids.map(i => [i, $('#' + i)]));
  const fmt = { kp: v => v, ki: v => v, kd: v => v, rl: v => v, wind: v => v + ' m/s', mis: v => v + '°', auth: v => Math.round(v * 100) + ' %' };
  let seed = 7, res = null, playT = 0, playing = false, startTs = 0;
  $('#presets').innerHTML = PRE.map((p, i) => `<button data-i="${i}">${p[0]}</button>`).join('');
  function setPreset(i) { const p = PRE[i]; el.kp.value = p[1]; el.ki.value = p[2]; el.kd.value = p[3]; el.rl.value = p[4]; $$('#presets button').forEach((b, j) => b.classList.toggle('on', j === i)); run(); }
  $$('#presets button').forEach(b => b.addEventListener('click', () => setPreset(+b.dataset.i)));
  el.wind.value = 4; el.mis.value = 0.5; el.auth.value = 1;
  ids.forEach(i => el[i].addEventListener('input', () => { if (['kp', 'ki', 'kd', 'rl'].includes(i)) $$('#presets button').forEach(b => b.classList.remove('on')); run(); }));
  $('#simRun').addEventListener('click', () => { playing = true; startTs = performance.now(); });
  $('#simSeed').addEventListener('click', () => { seed = (seed * 31 + 11) % 100000; run(); });
  function run() {
    ids.forEach(i => $('#' + i + 'O').textContent = fmt[i](+el[i].value));
    res = runAttitude({ kp: +el.kp.value, ki: +el.ki.value, kd: +el.kd.value, rl: +el.rl.value, wind: +el.wind.value, mis: +el.mis.value, auth: +el.auth.value, seed });
    playT = 4.0; draw();
    const m = [[res.fault ? 'LOST' : res.maxTilt.toFixed(2) + '°', res.fault ? 'tilt > 25° → FAULT' : 'worst boost tilt'], [res.rms.toFixed(2) + '°', 'RMS boost tilt'], [res.activity.toFixed(1) + '°/s', 'gimbal activity'], [res.satPct.toFixed(0) + ' %', 'time saturated']];
    $('#simMetrics').innerHTML = m.map(([b, s]) => `<div><b style="${s.includes('FAULT') ? 'color:' + ACC2 : ''}">${b}</b><span>${s}</span></div>`).join('');
  }
  const plot = $('#simPlot'), rc = $('#simRocket');
  function draw() {
    const [ctx, W, H] = fitCanvas(plot, 360); ctx.clearRect(0, 0, W, H);
    const pad = { l: 48, r: 16, t: 18, b: 30 }, pw = W - pad.l - pad.r, h1 = (H - pad.t - pad.b) * 0.5 - 10;
    const tx = t => pad.l + t / 4 * pw;
    const panels = [[pad.t, h1, 'tilt (°)', p => p.th, ACC], [pad.t + h1 + 30, h1, 'gimbal (°)', p => p.del, ACC2]];
    panels.forEach(([y0, ph, lab, f, col], pi) => {
      const pts = res.pts; let mx = Math.max(pi ? 5 : 1, ...pts.map(p => Math.abs(f(p)))) * 1.15; if (pi) mx = Math.max(mx, 5.5);
      const ty = v => y0 + ph / 2 - v / mx * ph / 2;
      ctx.fillStyle = '#fff3ec'; ctx.fillRect(tx(res.tLaunch + 0.08), y0, tx(BURN) - tx(res.tLaunch + 0.08), ph);
      ctx.strokeStyle = LINE; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(pad.l, ty(0)); ctx.lineTo(W - pad.r, ty(0)); ctx.stroke();
      ctx.fillStyle = MUTED; ctx.font = '11px Inter, system-ui, -apple-system, sans-serif'; ctx.textAlign = 'right';
      [mx * 0.8, -mx * 0.8].forEach(v => { ctx.fillText(v.toFixed(1), pad.l - 6, ty(v) + 4); ctx.strokeStyle = '#eceef4'; ctx.beginPath(); ctx.moveTo(pad.l, ty(v)); ctx.lineTo(W - pad.r, ty(v)); ctx.stroke(); });
      if (pi) { [4.7 * +el.auth.value, -4.7 * +el.auth.value].forEach(v => { ctx.strokeStyle = '#d4caff'; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(pad.l, ty(v)); ctx.lineTo(W - pad.r, ty(v)); ctx.stroke(); ctx.setLineDash([]); }); }
      ctx.textAlign = 'left'; ctx.fillStyle = '#353c5a'; ctx.font = '600 11px Inter, system-ui, -apple-system, sans-serif'; ctx.fillText(lab, pad.l + 6, y0 + 12);
      ctx.strokeStyle = col; ctx.lineWidth = 1.8; ctx.beginPath();
      pts.forEach((p, i) => { if (p.t > playT) return; const x = tx(p.t), y = ty(f(p)); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
    });
    ctx.fillStyle = MUTED; ctx.font = '11px Inter, system-ui, -apple-system, sans-serif'; ctx.textAlign = 'center';
    for (let t = 0; t <= 4; t += 0.5) ctx.fillText(t.toFixed(1) + ' s', tx(t), H - 8);
    ctx.fillStyle = ACC; ctx.textAlign = 'left'; ctx.fillText('TVC active', tx(res.tLaunch + 0.1), pad.t - 4);
    ctx.fillStyle = MUTED; ctx.fillText('gust', tx(res.gustT), H - pad.b + 2);
    // rocket glyph
    const p = res.pts.reduce((a, q) => q.t <= playT ? q : a, res.pts[0]);
    const [c2, w2, h2] = fitCanvas(rc, 360); c2.clearRect(0, 0, w2, h2);
    c2.save(); c2.translate(w2 / 2, h2 * 0.52); const exag = 4; c2.rotate(p.th * exag * Math.PI / 180);
    const L = 230, D = 22;
    c2.fillStyle = '#efe4d6'; c2.strokeStyle = '#8a6b4c'; c2.lineWidth = 1.2;
    c2.beginPath(); c2.rect(-D / 2, -L / 2 + 30, D, L - 30); c2.fill(); c2.stroke();
    c2.fillStyle = '#2c3238'; c2.beginPath(); c2.moveTo(-D / 2, -L / 2 + 30); c2.quadraticCurveTo(-D / 2, -L / 2 - 8, 0, -L / 2 - 12); c2.quadraticCurveTo(D / 2, -L / 2 - 8, D / 2, -L / 2 + 30); c2.fill();
    // gimbal + flame
    c2.save(); c2.translate(0, L / 2); c2.rotate(-p.del * exag * Math.PI / 180);
    c2.fillStyle = '#e8846b'; c2.fillRect(-7, -6, 14, 14);
    if (thrust(p.t) > 0.5) { const fl = 30 + thrust(p.t) * 2.2; const gr = c2.createLinearGradient(0, 8, 0, 8 + fl); gr.addColorStop(0, '#ffd37a'); gr.addColorStop(1, 'rgba(224,102,58,0)'); c2.fillStyle = gr; c2.beginPath(); c2.moveTo(-6, 8); c2.lineTo(6, 8); c2.lineTo(0, 8 + fl); c2.fill(); }
    c2.restore();
    c2.fillStyle = ACC; c2.beginPath(); c2.arc(0, 559 / 1000 * L - L / 2, 4, 0, 7); c2.fill();
    c2.restore();
    c2.fillStyle = MUTED; c2.font = '10px Inter, system-ui, -apple-system, sans-serif'; c2.textAlign = 'center';
    c2.fillText(`t ${p.t.toFixed(2)} s · alt ${p.h.toFixed(1)} m`, w2 / 2, 16); c2.fillText(`tilt ${p.th.toFixed(2)}° (×${exag} shown)`, w2 / 2, h2 - 10);
  }
  function tick(ts) { requestAnimationFrame(tick); if (!playing) return; playT = (ts - startTs) / 1000; if (playT >= 4) { playT = 4; playing = false; } draw(); }
  requestAnimationFrame(tick);
  addEventListener('resize', () => res && draw());
  setPreset(0);
})();

/* ===================== Trajectory ===================== */
(() => {
  const tr = runTrajectory(); const c = $('#trajPlot');
  const st = [['ARMED', 0, 0.33, '#eceff6'], ['BOOST', 0.33, BURN, '#ffece3'], ['COAST', BURN, tr.tApo, '#f4f1ff'], ['DESCENT', tr.tApo, tr.pts.at(-1).t, '#efeaff']];
  let hover = null;
  function draw() {
    const [ctx, W, H] = fitCanvas(c, 380); ctx.clearRect(0, 0, W, H);
    const pad = { l: 56, r: 56, t: 28, b: 34 }, T = tr.pts.at(-1).t, hm = Math.ceil(tr.apo.h / 10) * 10 + 10, vm = 30;
    const tx = t => pad.l + t / T * (W - pad.l - pad.r), ty = h => H - pad.b - h / hm * (H - pad.t - pad.b), tv = v => H - pad.b - (v + vm) / (2 * vm) * (H - pad.t - pad.b);
    st.forEach(([n, a, b, col]) => { ctx.fillStyle = col; ctx.fillRect(tx(a), pad.t, tx(b) - tx(a), H - pad.t - pad.b); ctx.fillStyle = '#626a85'; ctx.font = '600 10px Inter, system-ui, -apple-system, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(n, tx(a) + 5, pad.t + 13); });
    ctx.strokeStyle = LINE; ctx.font = '11px Inter, system-ui, -apple-system, sans-serif'; ctx.fillStyle = MUTED;
    for (let h = 0; h <= hm; h += 10) { ctx.beginPath(); ctx.moveTo(pad.l, ty(h)); ctx.lineTo(W - pad.r, ty(h)); ctx.stroke(); ctx.textAlign = 'right'; ctx.fillText(h + ' m', pad.l - 8, ty(h) + 4); }
    for (let v = -30; v <= 30; v += 10) { ctx.textAlign = 'left'; ctx.fillText(v + ' m/s', W - pad.r + 6, tv(v) + 4); }
    ctx.textAlign = 'center'; for (let t = 0; t <= T; t += 1) ctx.fillText(t + ' s', tx(t), H - 12);
    const line = (f, y, col, w, dash) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash(dash || []); ctx.beginPath(); tr.pts.forEach((p, i) => i ? ctx.lineTo(tx(p.t), y(f(p))) : ctx.moveTo(tx(p.t), y(f(p)))); ctx.stroke(); ctx.setLineDash([]); };
    line(p => p.v, tv, ACC2, 1.6, [5, 4]); line(p => p.h, ty, ACC, 2.4);
    ctx.fillStyle = ACC; ctx.beginPath(); ctx.arc(tx(tr.apo.t), ty(tr.apo.h), 5, 0, 7); ctx.fill();
    ctx.font = '600 12px Inter, system-ui, -apple-system, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(`apogee ${tr.apo.h.toFixed(0)} m @ ${tr.apo.t.toFixed(1)} s`, tx(tr.apo.t) + 10, ty(tr.apo.h) - 6);
    ctx.fillStyle = ACC; ctx.fillRect(W - 280, 8, 14, 3); ctx.fillStyle = '#353c5a'; ctx.font = '11px Inter, system-ui, -apple-system, sans-serif'; ctx.fillText('altitude', W - 260, 13);
    ctx.fillStyle = ACC2; ctx.fillRect(W - 190, 8, 14, 3); ctx.fillStyle = '#353c5a'; ctx.fillText('vertical speed', W - 170, 13);
    if (hover != null) { const p = tr.pts.reduce((a, q) => Math.abs(q.t - hover) < Math.abs(a.t - hover) ? q : a); ctx.strokeStyle = '#121833'; ctx.globalAlpha = .4; ctx.beginPath(); ctx.moveTo(tx(p.t), pad.t); ctx.lineTo(tx(p.t), H - pad.b); ctx.stroke(); ctx.globalAlpha = 1; return p; }
  }
  draw();
  c.addEventListener('mousemove', e => { const r = c.getBoundingClientRect(), T = tr.pts.at(-1).t; hover = Math.max(0, Math.min(T, (e.clientX - r.left - 56) / (r.width - 112) * T)); const p = draw();
    const s = st.find(([, a, b]) => p.t >= a && p.t < b); showTip(e, `<b>t ${p.t.toFixed(2)} s</b> · ${s ? s[0] : ''}<br>alt ${p.h.toFixed(1)} m · v ${p.v.toFixed(1)} m/s<br>thrust ${p.F.toFixed(1)} N`); });
  c.addEventListener('mouseleave', () => { hover = null; draw(); hideTip(); });
  addEventListener('resize', draw);
})();

/* ===================== Motor study ===================== */
(() => {
  const RAW = `AeroTech|E16W|124|37.7|20.8|1.80|107|908|2.33|4.17|7.8|58
AeroTech|E23T|124|35.3|23.7|1.48|104|905|2.67|4.30|8.0|54
AeroTech|E24C|110|37.5|22.9|1.64|71|872|2.67|4.05|7.4|63
AeroTech|F20W/L|83|60.6|26.5|2.27|75|876|3.08|6.06|9.2|165
AeroTech|F22J|124|65.0|20.6|3.14|134|936|2.25|3.39|6.5|149
AeroTech|F23FJ|83|40.7|18.5|2.20|83|884|2.13|3.17|6.3|67
AeroTech|F25W|98|70.8|29.6|2.38|97|899|3.35|6.54|10.1|211
AeroTech|F26|98|62.5|25.2|2.47|101|902|2.85|4.33|7.7|159
AeroTech|F26FJ|98|62.5|25.2|2.47|101|902|2.85|4.33|7.7|159
AeroTech|F27R/L|83|49.5|24.1|2.05|80|881|2.78|4.16|7.6|108
AeroTech|F37W|99|50.7|32.6|1.55|109|910|3.66|5.21|7.9|110
AeroTech|F40W|124|78.1|40.3|1.93|126|927|4.43|7.48|10.9|242
AeroTech|F67C|112|77.4|55.2|1.40|86|887|6.34|7.89|10.8|257
AeroTech|G11|152|139.8|10.1|13.78|154|955|1.08|3.25|6.1|202
AeroTech|G12ST|156|145.8|11.7|12.44|150|951|1.25|3.35|6.2|291
AeroTech|G25W|124|117.5|24.0|4.88|120|921|2.66|4.56|8.2|433
AeroTech|G38FJ|124|86.8|34.4|2.52|126|928|3.77|5.82|9.3|282
AeroTech|G40|124|99.0|46.3|2.13|123|924|5.11|8.20|11.3|356
AeroTech|G40W|124|99.0|46.3|2.13|123|924|5.11|8.20|11.3|356
AeroTech|G53FJ|124|91.0|52.9|1.71|147|948|5.69|9.21|12.7|309
AeroTech|G54W|124|81.1|56.3|1.44|137|938|6.12|8.87|11.7|259
AeroTech|G64W|124|118.0|60.9|1.92|151|953|6.52|11.57|14.3|449
AeroTech|G75J|194|157.4|66.8|2.35|236|1037|6.56|8.11|10.8|598
AeroTech|G76G|124|115.0|73.6|1.55|147|948|7.91|16.58|16.8|438
AeroTech|G78G/L|124|133.2|78.0|1.71|128|930|8.55|11.21|13.9|534
AeroTech|G79W/L|124|106.4|63.9|1.66|124|925|7.04|9.04|10.8|395
AeroTech|G80T|124|135.6|80.6|1.68|129|930|8.83|11.72|14.1|546
AeroTech|G8ST|156|138.2|8.0|17.22|154|956|0.86|1.11|0.9|3
AeroTech|H128W|194|155.8|110.4|1.41|215|1016|11.08|15.78|16.4|602
Apogee|F10|92|76.3|10.9|7.02|84|886|1.25|3.25|6.0|129
Cesaroni|108G57-12A|142|108.1|57.4|1.88|146|947|6.17|9.47|12.2|396
Cesaroni|108G68-13A|142|108.0|66.5|1.62|156|957|7.08|9.78|11.4|390
Cesaroni|143G33-9A|187|143.3|32.9|4.34|197|998|3.36|6.41|7.4|524
Cesaroni|159G54-12A|187|159.5|53.3|2.99|198|1000|5.43|12.41|14.5|634
Cesaroni|164H90-12A|187|164.1|93.7|1.75|190|991|9.64|15.94|15.1|652
Cesaroni|53F32-12A|98|52.9|31.2|1.70|107|908|3.50|5.39|7.3|118
Cesaroni|55F29-12A|98|54.2|27.5|1.97|106|907|3.09|3.73|6.9|120
Cesaroni|56F31-12A|98|55.6|31.0|1.79|102|903|3.50|7.23|7.6|130
Estes|F15|114|49.6|14.5|3.42|103|904|1.64|2.85|5.2|69
TSP|F35|95|67.0|31.1|2.16|92|893|3.55|6.27|9.7|186`;
  const COLS = ['brand', 'motor', 'len', 'I', 'avg', 'burn', 'mm', 'lift', 'tw', 'twp', 'rail', 'apo'];
  const HEAD = ['Maker', 'Motor', 'Len mm', 'I N·s', 'Avg N', 'Burn s', 'Motor g', 'Liftoff g', 'T/W avg', 'T/W peak', 'Guide exit m/s', 'Apogee m'];
  const M = RAW.split('\n').map(l => { const a = l.split('|'); const o = {}; COLS.forEach((k, i) => o[k] = i < 2 ? a[i] : +a[i]); return o; });
  const CAND = ['F22J', 'G25W', 'G38FJ', 'F26FJ'];
  const F = [['All', () => true], ['Recommended candidates', m => CAND.includes(m.motor) || m.motor === 'F15'], ['Burn ≥ 2.5 s', m => m.burn >= 2.5], ['Apogee < 300 m', m => m.apo < 300], ['AeroTech', m => m.brand === 'AeroTech'], ['Cesaroni', m => m.brand === 'Cesaroni']];
  let filt = 0, sortK = 'apo', sortD = -1, pts = [];
  $('#motorFilters').innerHTML = F.map((f, i) => `<button class="pill${i ? '' : ' on'}" data-i="${i}">${f[0]}</button>`).join('');
  $$('#motorFilters button').forEach(b => b.addEventListener('click', () => { filt = +b.dataset.i; $$('#motorFilters button').forEach(x => x.classList.toggle('on', x === b)); draw(); table(); }));
  const c = $('#motorPlot');
  function draw() {
    const [ctx, W, H] = fitCanvas(c, 460); ctx.clearRect(0, 0, W, H);
    const pad = { l: 60, r: 20, t: 24, b: 44 }, xm = 12, ym = 700;
    const tx = x => pad.l + x / xm * (W - pad.l - pad.r), ty = y => H - pad.b - y / ym * (H - pad.t - pad.b);
    ctx.font = '11px Inter, system-ui, -apple-system, sans-serif'; ctx.fillStyle = MUTED; ctx.strokeStyle = '#eceef4';
    for (let y = 0; y <= ym; y += 100) { ctx.beginPath(); ctx.moveTo(pad.l, ty(y)); ctx.lineTo(W - pad.r, ty(y)); ctx.stroke(); ctx.textAlign = 'right'; ctx.fillText(y + ' m', pad.l - 8, ty(y) + 4); }
    for (let x = 0; x <= xm; x += 2) { ctx.textAlign = 'center'; ctx.fillText(x, tx(x), H - pad.b + 18); }
    ctx.fillStyle = '#353c5a'; ctx.font = '600 11px Inter, system-ui, -apple-system, sans-serif'; ctx.fillText('average thrust-to-weight', (W + pad.l) / 2, H - 8);
    ctx.save(); ctx.translate(16, H / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('apogee', 0, 0); ctx.restore();
    ctx.fillStyle = '#efeaff'; ctx.fillRect(tx(0), pad.t, tx(2) - tx(0), H - pad.t - pad.b);
    ctx.fillStyle = ACC2; ctx.font = '600 10px Inter, system-ui, -apple-system, sans-serif'; ctx.textAlign = 'left'; ctx.fillText('T/W < 2: sluggish off the pad', tx(0.1), pad.t + 12);
    pts = [];
    M.forEach(m => {
      const on = F[filt][1](m), x = tx(m.tw), y = ty(m.apo), r = 3 + Math.sqrt(m.burn) * 3.2;
      const cand = CAND.includes(m.motor), f15 = m.motor === 'F15';
      ctx.globalAlpha = on ? 0.9 : 0.12; ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
      ctx.fillStyle = f15 ? ACC2 : cand ? ACC : '#b9c2c6'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
      if (on && (cand || f15)) { ctx.fillStyle = INK; ctx.font = '600 11px Inter, system-ui, -apple-system, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(m.motor, x + r + 4, y + 4); }
      ctx.globalAlpha = 1; if (on) pts.push([x, y, r, m]);
    });
  }
  c.addEventListener('mousemove', e => { const rc = c.getBoundingClientRect(), mx = e.clientX - rc.left, my = e.clientY - rc.top;
    const h = pts.find(([x, y, r]) => Math.hypot(mx - x, my - y) < r + 2);
    if (h) { const m = h[3]; showTip(e, `<b>${m.brand} ${m.motor}</b><br>${m.I} N·s · ${m.avg} N avg · ${m.burn} s burn<br>liftoff ${m.lift} g · T/W ${m.tw} (peak ${m.twp})<br>guide exit ${m.rail} m/s · apogee <b>${m.apo} m</b>`); } else hideTip(); });
  c.addEventListener('mouseleave', hideTip);
  function table() {
    const rows = M.filter(F[filt][1]).sort((a, b) => (a[sortK] > b[sortK] ? 1 : a[sortK] < b[sortK] ? -1 : 0) * sortD);
    $('#motorTable').innerHTML = '<tr>' + HEAD.map((h, i) => `<th data-k="${COLS[i]}">${h}${COLS[i] === sortK ? (sortD > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('') + '</tr>' +
      rows.map(m => `<tr class="${m.motor === 'F15' ? 'hl' : CAND.includes(m.motor) ? 'cand' : ''}">` + COLS.map(k => `<td>${m[k]}</td>`).join('') + '</tr>').join('');
    $$('#motorTable th').forEach(th => th.addEventListener('click', () => { const k = th.dataset.k; sortD = k === sortK ? -sortD : -1; sortK = k; table(); }));
  }
  draw(); table(); addEventListener('resize', draw);
})();

/* ===================== Mass & CG ===================== */
(() => {
  const VER = [
    { n: 'V5.1', m: 904, L: 1062, cg: 639, cp: 83, cal: -7.3, arm: 364 },
    { n: 'V5.3', m: 952, L: 1065, cg: 615.5, cp: 83.6, cal: -6.98, arm: 387 },
    { n: 'V5.5', m: 964, L: 1000, cg: 559, cp: 38, cal: -6.8, arm: 379 },
  ];
  const svg = svgEl('svg', { viewBox: '0 0 600 260' }); $('#cgDiagram').appendChild(svg);
  const S = 540 / 1070, X0 = 30, CY = 110, R = 38.1 * S;
  const body = svgEl('rect', { y: CY - R, height: 2 * R, fill: '#efe4d6', stroke: '#c9a27a', 'stroke-width': 1.4 }, svg);
  const nose = svgEl('path', { fill: '#2c3238' }, svg);
  const mk = (col) => { const g = svgEl('g', {}, svg); svgEl('line', { y1: CY - R - 30, y2: CY + R + 30, stroke: col, 'stroke-width': 2 }, g); svgEl('circle', { cy: CY, r: 7, fill: col, stroke: '#fff', 'stroke-width': 2 }, g); const t = svgEl('text', { y: CY - R - 38, 'text-anchor': 'middle', 'font-size': 13, 'font-weight': 700, fill: col }, g); return [g, t]; };
  const [cpG, cpT] = mk(ACC2), [cgG, cgT] = mk(ACC), [pvG, pvT] = mk('#353c5a');
  const arrow = svgEl('line', { y1: CY + R + 46, y2: CY + R + 46, stroke: '#868ca6', 'stroke-width': 1.4 }, svg);
  const calT = svgEl('text', { y: CY + R + 64, 'text-anchor': 'middle', 'font-size': 13, fill: '#353c5a', 'font-weight': 600 }, svg);
  const armL = svgEl('line', { y1: CY + R + 90, y2: CY + R + 90, stroke: ACC, 'stroke-width': 1.4, 'stroke-dasharray': '4 3' }, svg);
  const armT = svgEl('text', { y: CY + R + 108, 'text-anchor': 'middle', 'font-size': 12, fill: ACC }, svg);
  function set(i) {
    const v = VER[i]; $$('#verToggle button').forEach((b, j) => b.classList.toggle('on', j === i));
    const xt = d => X0 + d * S, tail = xt(v.L), nl = (v.L === 1000 ? 115 : 180) * S;
    body.setAttribute('x', X0 + nl); body.setAttribute('width', tail - X0 - nl);
    nose.setAttribute('d', `M${X0 + nl},${CY - R} Q${X0 + (v.L === 1000 ? nl * 0.05 : nl * .3)},${CY - R} ${X0},${CY} Q${X0 + (v.L === 1000 ? nl * 0.05 : nl * .3)},${CY + R} ${X0 + nl},${CY + R}Z`);
    const pv = v.cg + v.arm;
    [[cpG, cpT, v.cp, 'CP'], [cgG, cgT, v.cg, 'CG'], [pvG, pvT, pv, 'pivot']].forEach(([g, t, d, l]) => { g.setAttribute('transform', `translate(${xt(d)},0)`); t.setAttribute('x', 0); t.textContent = l; });
    arrow.setAttribute('x1', xt(v.cp)); arrow.setAttribute('x2', xt(v.cg)); calT.setAttribute('x', xt((v.cp + v.cg) / 2)); calT.textContent = `${v.cal} cal (CP ahead of CG)`;
    armL.setAttribute('x1', xt(v.cg)); armL.setAttribute('x2', xt(pv)); armT.setAttribute('x', xt(v.cg + v.arm / 2)); armT.textContent = `TVC lever arm ${v.arm} mm`;
    $('#cgInfo').innerHTML = `<b>${v.n}</b> · ${v.m} g liftoff · ${v.L} mm<br>CG ${v.cg} mm from tip · CP ${v.cp} mm · margin ${v.cal} cal · pivot ${v.arm} mm aft of CG`;
  }
  $$('#verToggle button').forEach(b => b.addEventListener('click', () => set(+b.dataset.v))); set(2);

  const bars = (el, items, unit, max) => { el.innerHTML = items.map(([n, v, note]) => `<div class="bar" title="${note || ''}"><span>${n}</span><div class="t"><i data-w="${v / max * 100}"></i></div><span class="v">${v}${unit}</span></div>`).join(''); };
  bars($('#massBars'), [['Tubes (kraft)', 172], ['Other: chute, cord, hardware, wiring', 191], ['Estes F15-0 motor', 103], ['TVC mount + servos', 98], ['BPS bulkhead (100 %)', 77], ['Nose cone', 77], ['Avionics', 71], ['Piston', 59], ['Battery bay', 56]], ' g', 200);
  $('#massBars').insertAdjacentHTML('afterbegin', '<h4>V5.1 mass model · 904 g at liftoff</h4>');
  bars($('#windBars'), [['Calm', 1.1], ['4 m/s wind', 2.0], ['6 m/s wind', 2.8], ['8 m/s wind', 3.4]], '°', 4.7);
  $('#windBars').insertAdjacentHTML('afterbegin', '<h4>Worst boost tilt vs wind (6-DOF, firmware in the loop) · 0 % saturation</h4>');
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) e.target.querySelectorAll('i[data-w]').forEach(i => i.style.width = i.dataset.w + '%'); }), { threshold: .3 });
  io.observe($('#massBars')); io.observe($('#windBars'));
})();

/* ===================== Iterations ===================== */
(() => {
  const IT = [
    ['V2', 'Oct 30', 'K-9 V8 gimbal + MG90D', null, ['K-9 V8 envelope is 76.1 mm → airframe grows from BT-80 (66 mm) to 3.0″', 'MG90D fit measured in the V8 brackets: 1.0 mm and 0.18 mm clearance', 'Servo notch + window let the gimbal clear ±12°', 'Estes F15-0 chosen; printed 32 → 29 mm sleeve, vented blast baffle']],
    ['V3', 'Oct 31', 'Taller, EasyTVC sled, battery bay', 'v3_internals.png', ['One 870 mm Blue Tube, FC window, battery window', 'Two-ring FC sled, board vertical, terminals to the nose', 'Spring + servo-latch nose ejection, chute bay above avionics', '≈ 978 g — first sign of the F15 weight problem']],
    ['V4', 'Oct 31', 'Kraft tubes + service coupler', 'v4_full_internals.png', ['Two Apogee 10202 kraft tubes save ~200 g (0.73–0.80 kg)', 'Removable coupler: 2 screws and the upper section lifts off', 'Outer gimbal trimmed to r 37.0 for the thinner tube', 'Fusion gotchas found: saveAs drops appearances; base-feature delete kills siblings']],
    ['V5', 'Nov 1', 'BPS.space pyro piston', 'v5_full_internals.png', ['V4 latch flaw: horn pushed the pin sideways, needed 10.5 mm drop from a 9 mm horn', 'BPS coupler bulkhead (CC-BY), 2 charge wells, ¼″ U-bolt', 'Release servo, spring, latch pin deleted', 'Firmware gate: pyro stays compiled out']],
    ['V5.1', 'Nov 1', 'One-piece piston, ejection analysis', 'v5_pyro_bulkhead_detail.png', ['Piston area 43.5 cm², stack ≈ 220 g, chamber ≈ 400 cm³', '8–12 psi → nose 9–11 m/s, piston 15–19 m/s', 'Printed 74.0 × 102 piston replaces a second coupler', 'Backup charge ~25 % bigger on P3, 1.5 s later']],
    ['V5.2', 'Nov 2', 'Nose plug, sleeve fix, Studio set up', 'v5_full_assembled.png', ['Nose plug V5-06b with forged eye bolt (+50 g)', '31.8 OD sleeve jammed in a 32.02 bore → V5-10 at 31.4 OD + fit-test ring', 'Studio: 949 g, −6.96 cal, 66 m sim apogee, 40/40 Monte Carlo', '50-page build manual, drilling wrap templates']],
    ['V5.3', 'Nov 7', 'Tail skirt, smaller windows, retune', null, ['Lower tube +15 mm: nozzle now inside the tube', 'Servo windows from a ±6° sweep + 1.5 mm margin; FC and battery windows removed', 'Gain search: 18/2.2/2.0 beats 16/2.2/1.5 (worst tilt 2.35 → 2.21°)', '24/2.2/3.4 rejected: −10 % tilt but 3× gimbal motion']],
    ['V5.5', 'Nov 9', 'First-flight design review', null, ['Printed 1010 rail buttons on the 45° line', 'XIAO ESP32-C3 pocket on the sled; MTS-101 toggle through a Ø10 hole', '115 mm elliptical nose → 1000 mm rocket', 'F15 56 m / F26-6FJ ~98 m, both 40/40, worst tilt 2.2°']],
    ['V5.6', 'Nov 12', 'Real MG90D fit (a · b · c)', null, ['Measured ear 17.5 → 18.3–18.9 mm from the case back', 'Gimbals converted mesh → solid, arms lengthened, cable slots cut', '1.7 mm pilots for self-tapping servo screws', 'V5.6c: L-bracket on the motor tube for pushrod A']],
    ['V5.7', 'Nov 13–14', 'Printed pushrods + sled fixes', null, ['Music wire → printed pushrods with M2 screws, size picked by try-fit', 'Ø4.0 pivot holes + bosses for M3 inserts', 'Links trimmed against the tube over ±6.5°', 'FC sled pilots −0.8 mm, XIAO cap V5-16, XH cable plan']],
  ];
  $('#timeline').innerHTML = IT.map((it, i) => `<div class="tl" data-i="${i}"><div class="v">${it[0]}</div><div class="dot"></div><div class="d">${it[1]}</div></div>`).join('');
  function sel(i) {
    const [v, d, t, img, pts] = IT[i]; $$('.tl').forEach((x, j) => x.classList.toggle('on', j === i));
    $('#iterDetail').innerHTML = `<div><div class="sub">${v} · ${d}</div><h3>${t}</h3><ul class="feat">${pts.map(p => `<li>${p}</li>`).join('')}</ul></div>` +
      (img ? `<img src="assets/img/${img}" alt="${v} render">` : `<div class="noimg">${v === 'V5.7' ? 'The live 3D model at the top of this binder <b>is</b> V5.7 — real meshes from Fusion.<br><br><a class="pill solid" href="#s-tvc">Open the gimbal viewer</a>' : 'No render saved for this revision — see the build manual PDF for ' + v + '.'}</div>`);
  }
  $$('.tl').forEach(x => x.addEventListener('click', () => sel(+x.dataset.i))); sel(IT.length - 1);
})();

/* ===================== Checklist ===================== */
(() => {
  const L = [
    ['Motor rated for ~1 kg', 'F15-0 is rated to 539 g; rocket is 904–964 g. Candidate F26-6FJ (adult purchase) — needs retention, sleeve, ejection-charge plan, re-tuned gains and a new backup time.', 'BLOCKER'],
    ['Pyro unlock decision', 'P1/P3 arming + continuity logic, then dummy-load (194 bulb) test on the real board.', 'FIRMWARE'],
    ['Flash gains 18 / 2.2 / 2.0', 'Saved in vehicle_config.h but not yet on the board — USB-C or the radio tuning page.', 'FIRMWARE'],
    ['Nose-up sensor test says POS_Y', 'Confirms the inferred sensor +Y = terminals axis. NEG_Y is the only fallback.', 'BENCH'],
    ['Bench tilt test sets servo directions', 'CAD Servo B = header 2 = firmware servo A.', 'BENCH'],
    ['Measure real gimbal throw', 'At −40 % authority the F26FJ case leans up to 12° in gusts.', 'BENCH'],
    ['SW-terminal test', 'Decides whether the toggle goes on SW or in series with battery +.', 'ELECTRICAL'],
    ['Check XH socket + pin 1', 'Before building the XIAO cable (pins 2/3/4/7 → 5V, D2, D3, GND).', 'ELECTRICAL'],
    ['Try-fit pushrod variants', 'A: t 1.6–2.8 by horn-to-bracket gap · B: 9.65–11.65 by horn-to-arm gap.', 'BUILD'],
    ['Nose fit + ground ejection test', 'Start small with FFFF BP and commercial e-matches; follow local law and club rules.', 'TEST'],
    ['Real weight + CG into Studio', 'Update the Studio vehicle to V5.5 geometry and re-run 40 Monte Carlo flights.', 'SIM'],
    ['Confirm club rail type', '1010 rail buttons assumed.', 'OPS'],
  ];
  let done = {}; try { done = JSON.parse(localStorage.getItem('tvc-binder-check') || '{}'); } catch (e) {}
  const save = () => { try { localStorage.setItem('tvc-binder-check', JSON.stringify(done)); } catch (e) {} };
  function render() {
    $('#checklist').innerHTML = L.map(([t, s, tag], i) => `<div class="ck${done[i] ? ' done' : ''}" data-i="${i}"><div class="box">${done[i] ? '✓' : ''}</div><div class="txt"><b>${t}</b><span>${s}</span></div><div class="tag">${tag}</div></div>`).join('');
    $$('.ck').forEach(c => c.addEventListener('click', () => { const i = c.dataset.i; done[i] = !done[i]; save(); render(); }));
  }
  render();
})();
