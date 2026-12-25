'use strict';
const VERSION = 4; // el mismo número que CACHE en sw.js
const $ = i => document.getElementById(i), cv = $('c'), g = cv.getContext('2d');
const quieto = matchMedia('(prefers-reduced-motion: reduce)'), oscuro = matchMedia('(prefers-color-scheme: dark)');
const COLOR = [['rojo', '#e0302f'], ['naranja', '#ff8b1c'], ['amarillo', '#ffd42a'], ['lima', '#a2d92e'], ['verde', '#15803f'], ['turquesa', '#14bfb8'], ['celeste', '#7cc4ff'], ['azul', '#2348d6'], ['morado', '#8534cf'], ['rosa', '#ff86c4'], ['marrón', '#7b4425'], ['blanco', '#f8f1e4']];
const CLAROS = new Set([1, 2, 3, 5, 6, 9, 11]);

/* ---------- Estado guardado ---------- */
const CLAVE = 'trasvase:v1';
let S = { max: 1, nivel: 1, sonido: true, numeros: false, tapadas: false, forma: 'vial', partida: null };
try { Object.assign(S, JSON.parse(localStorage.getItem(CLAVE))); } catch { /* sin guardado */ }
const guardar = () => { S.partida = { t, oculto, hist, jugadas, extra }; try { localStorage.setItem(CLAVE, JSON.stringify(S)); } catch { /* navegación privada */ } };

let t, oculto, hist, jugadas, extra, info, sel = -1, plan = null, pistaVer = null, cola = [], anims = [], fisica = [], cerrado = false;

/* ---------- Geometría: frascos de ancho 1, base en (0,0), hacia arriba y negativa ---------- */
// Perfil derecho: ['L',x,y] línea, ['Q',cx,cy,x,y] curva. `lleno` = altura de la cuarta capa.
const FORMAS = {
  vial: { nombre: 'Vial', alto: 3, lleno: 2.62, p: [['L', .1, 0], ['Q', .42, 0, .42, -.34], ['L', .42, -3]] },
  frasco: { nombre: 'Frasco', alto: 2.95, lleno: 2.3, p: [['L', .36, 0], ['Q', .5, 0, .5, -.14], ['L', .5, -2.05], ['Q', .5, -2.38, .32, -2.48], ['Q', .26, -2.52, .26, -2.64], ['L', .26, -2.95]] },
  matraz: { nombre: 'Matraz', alto: 3, lleno: 2.5, p: [['L', .4, 0], ['Q', .57, 0, .53, -.2], ['L', .29, -2.3], ['Q', .26, -2.5, .26, -2.65], ['L', .26, -3]] },
  tonel: { nombre: 'Tonel', alto: 2.9, lleno: 2.5, p: [['L', .24, 0], ['Q', .36, 0, .4, -.14], ['Q', .64, -1.25, .4, -2.4], ['Q', .36, -2.6, .36, -2.7], ['L', .36, -2.9]] },
};
for (const f of Object.values(FORMAS)) {
  const d = [[0, 0]];
  for (const s of f.p) { const [x0, y0] = d[d.length - 1]; if (s[0] === 'L') d.push([s[1], s[2]]); else for (let i = 1; i <= 12; i++) { const k = i / 12, m = 1 - k; d.push([m * m * x0 + 2 * m * k * s[1] + k * k * s[3], m * m * y0 + 2 * m * k * s[2] + k * k * s[4]]); } }
  f.poli = d.concat(d.slice(1).reverse().map(([x, y]) => [-x, y]));
  f.labio = d[d.length - 1][0];
  f.dentro = new Path2D(); f.poli.forEach(([x, y], i) => f.dentro[i ? 'lineTo' : 'moveTo'](x, y)); f.dentro.closePath();
  f.vidrio = new Path2D(); const der = d.slice(1), izq = der.map(([x, y]) => [-x, y]).reverse(); [...izq, ...der].forEach(([x, y], i) => f.vidrio[i ? 'lineTo' : 'moveTo'](x, y));
  f.svg = 'M' + [...izq, ...der].map(q => q.map(v => v.toFixed(3)).join(' ')).join('L');
  f.unidad = area(f, 0, -f.lleno) / CAP; f.cache = new Map();
}
// Área del interior que queda por debajo de la horizontal Y con el frasco girado `a`.
function area(f, a, Y) {
  const c = Math.cos(a), s = Math.sin(a), P = f.poli; let A = 0, px = 0, py = 0, x0, y0, hay = false;
  const pon = (x, y) => { if (hay) A += px * y - x * py; else { x0 = x; y0 = y; hay = true; } px = x; py = y; };
  let [ux, uy] = P[P.length - 1], ax = ux * c - uy * s, ay = ux * s + uy * c;
  for (const [vx, vy] of P) { const bx = vx * c - vy * s, by = vx * s + vy * c; if ((ay > Y) !== (by > Y)) { const k = (Y - ay) / (by - ay); pon(ax + (bx - ax) * k, Y); } if (by > Y) pon(bx, by); ax = bx; ay = by; }
  if (hay) A += px * y0 - x0 * py; return Math.abs(A) / 2;
}
function altura(f, a, v) { // superficie que deja debajo v capas
  const k = Math.abs(a) < 1e-4 ? v.toFixed(3) : null; if (k && f.cache.has(k)) return f.cache.get(k);
  let lo = -3.3, hi = 1; for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; area(f, a, m) > v * f.unidad ? lo = m : hi = m; }
  if (k && f.cache.size < 4000) f.cache.set(k, hi); return hi;
}
function inclinacion(f, v) { // ángulo con el que v capas llegan justo al labio
  let lo = 0, hi = 2.2; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; area(f, m, f.labio * Math.sin(m) - f.alto * Math.cos(m)) > v * f.unidad ? lo = m : hi = m; }
  return lo;
}

/* ---------- Disposición ---------- */
let L = { u: 40, pos: [], filas: [] }, dpr = 1;
function colocar() {
  const f = FORMAS[S.forma], r = $('tablero').getBoundingClientRect(), n = t.length;
  dpr = Math.min(3, devicePixelRatio || 1); const w = innerWidth, h = innerHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const CW = 1.36, CH = f.alto + .78; let m = null;
  for (let q = 1; q <= Math.min(4, n); q++) { const c = Math.ceil(n / q), u = Math.min(r.width / (c * CW), r.height / (q * CH), 92); if (!m || u > m.u + .5) m = { u, q, c }; }
  const { u, q, c } = m, base = Math.floor(n / q), sobra = n % q, sep = Math.min(r.height / q, CH * u * 1.15), top = r.top + (r.height - sep * q) / 2;
  L = { u, pos: [], filas: [] };
  for (let i = 0; i < q; i++) { const k = base + (i < sobra ? 1 : 0), paso = Math.min(r.width / c, CW * u * 1.25), y = top + sep * (i + 1) - .3 * u; L.filas.push(y); for (let j = 0; j < k; j++) L.pos.push([r.left + r.width / 2 + (j - (k - 1) / 2) * paso, y]); }
  const T = $('tablero'); while (T.children.length < n) { const b = document.createElement('button'); b.addEventListener('click', () => tocar([...T.children].indexOf(b))); T.append(b); } while (T.children.length > n) T.lastChild.remove();
  L.pos.forEach(([x, y], i) => Object.assign(T.children[i].style, { left: x - r.left - .64 * u + 'px', top: y - r.top - (f.alto + .3) * u + 'px', width: 1.28 * u + 'px', height: (f.alto + .5) * u + 'px' }));
  etiquetas(); pedir();
}
function etiquetas() {
  [...$('tablero').children].forEach((b, i) => { const q = t[i]; b.setAttribute('aria-pressed', sel === i); b.setAttribute('aria-label', `Frasco ${i + 1}: ` + (q.length ? (hecho(q) ? 'completo, ' + COLOR[q[0]][0] : 'desde arriba, ' + q.map((c, k) => S.tapadas && oculto[i][k] ? 'tapado' : COLOR[c][0]).reverse().join(', ')) : 'vacío')); });
  $('cuenta').textContent = jugadas === 1 ? '1 jugada' : jugadas + ' jugadas';
  $('deshacer').disabled = !hist.length; $('extra').disabled = extra; $('reiniciar').disabled = !hist.length && !extra;
}

/* ---------- Dibujo ---------- */
let pedido = 0, antes = 0;
const pedir = () => { if (!pedido) pedido = requestAnimationFrame(cuadro); };
const suave = k => k < .5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2;
const lim = k => k < 0 ? 0 : k > 1 ? 1 : k;

function liquido(f, capas, a, inc, onda, T) { // a = giro del frasco, inc = inclinación de la superficie (vaivén)
  if (!capas.length) return; const rel = a - inc;
  g.save(); g.clip(f.dentro); g.rotate(-rel); let v = 0, y0 = 4; const total = capas.length;
  capas.forEach((q, i) => {
    v += q.v; const y = altura(f, rel, v), ult = i === total - 1;
    g.fillStyle = q.o ? (oscuro.matches ? '#4b626b' : '#8ba3ab') : COLOR[q.c][1];
    g.beginPath(); g.moveTo(-4, y0 + .02); g.lineTo(4, y0 + .02);
    if (ult && onda > .002) for (let x = 40; x >= -40; x--) g.lineTo(x / 10, y + Math.sin(x * .9 + T / 55) * onda); else { g.lineTo(4, y); g.lineTo(-4, y); }
    g.fill();
    if (q.o) { g.save(); g.clip(); g.strokeStyle = '#ffffff1f'; g.lineWidth = .09; g.beginPath(); for (let x = -5; x < 5; x += .26) { g.moveTo(x, 0); g.lineTo(x + 3.2, -3.2); } g.stroke(); g.restore(); }
    if (ult) { g.fillStyle = '#ffffff55'; g.fillRect(-4, y, 8, .05); }
    if (Math.abs(a) < .01 && q.v > .6 && (q.o || S.numeros)) for (let k = 0; k < Math.round(q.v); k++) {
      const m = (altura(f, 0, v - q.v + k) + altura(f, 0, v - q.v + k + 1)) / 2;
      g.fillStyle = q.o ? '#ffffffd9' : CLAROS.has(q.c) ? '#10262ecc' : '#ffffffe6'; g.save(); g.translate(0, m); g.scale(.01, .01); g.font = '700 40px ui-rounded,system-ui,sans-serif'; g.textAlign = 'center'; g.fillText(q.o ? '?' : q.c + 1, 0, 14); g.restore();
    }
    y0 = y;
  });
  g.restore();
}
function cristal(f, marca) {
  const osc = oscuro.matches; g.lineJoin = g.lineCap = 'round';
  g.fillStyle = osc ? '#ffffff0d' : '#ffffff12'; g.fill(f.dentro);
  g.strokeStyle = marca ? (osc ? '#fff' : '#12333d') : osc ? '#b9d5dc8c' : '#3f6975a6'; g.lineWidth = marca ? .085 : .055; g.stroke(f.vidrio);
  g.beginPath(); g.moveTo(-f.labio - .07, -f.alto); g.lineTo(f.labio + .07, -f.alto); g.lineWidth = .1; g.stroke();
  g.save(); g.clip(f.dentro); g.translate(.11, 0); g.strokeStyle = '#ffffff70'; g.lineWidth = .075; g.setLineDash([1.25, .2, .28, 9]); g.lineDashOffset = 0;
  const x = f.poli.filter(p => p[0] < 0 && p[1] < -.5 && p[1] > -f.lleno), q = x[0] ? x : [[-.42, -.6], [-.42, -2.2]]; g.beginPath(); (q.length > 1 ? q : [[-.42, -.6], [-.42, -2.2]]).slice().reverse().forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0], p[1])); g.stroke(); g.restore();
}
function corcho(f, k) {
  const y = -f.alto - .5 * (1 - k) ** 2, w = f.labio; g.globalAlpha = Math.min(1, k * 3); g.fillStyle = '#b98352'; g.beginPath(); g.moveTo(-w * .86, y + .22); g.lineTo(w * .86, y + .22); g.lineTo(w * 1.02, y - .2); g.lineTo(-w * 1.02, y - .2); g.closePath(); g.fill(); g.fillStyle = '#d9a873'; g.fillRect(-w * 1.02, y - .24, w * 2.04, .1); g.globalAlpha = 1;
}
// Luz de color que el líquido proyecta sobre la balda.
function luz(x, y, u, capas) {
  const vis = capas.filter(q => !q.o); let tot = 0; vis.forEach(q => tot += q.v);
  vis.slice(0, 4).forEach((q, i) => { g.save(); g.translate(x + u * (.1 + i * .17), y + u * .13); g.scale(1, .17); const r = u * .78, G = g.createRadialGradient(0, 0, 0, 0, 0, r), c = COLOR[q.c][1]; G.addColorStop(0, c + 'a6'); G.addColorStop(1, c + '00'); g.globalAlpha = Math.min(1, q.v / tot + .25); g.fillStyle = G; g.fillRect(-r, -r, 2 * r, 2 * r); g.restore(); });
}
const capasDe = i => { const r = []; t[i].forEach((c, k) => { const o = S.tapadas && !!oculto[i][k], u = r[r.length - 1]; if (u && u.c === c && u.o === o) u.v++; else r.push({ c, v: 1, o }); }); return r; };
const encima = (capas, c, v) => { if (v < .001) return capas; const u = capas[capas.length - 1]; if (u && u.c === c && !u.o) u.v += v; else capas.push({ c, v, o: false }); return capas; };

function postura(A, ahora) { // fase del trasvase: ir, verter, volver
  const e = ahora - A.t0, { ir, ver, vol } = A.d, f = FORMAS[S.forma], u = L.u, [ox, oy0] = L.pos[A.i], [dx, dy] = L.pos[A.j], oy = oy0 - .28 * u;
  const p = lim((e - ir) / ver), v = A.v0 - A.n * p, ang = inclinacion(f, v) * A.dir;
  const lx = f.labio * A.dir, X = Math.cos(ang) * lx + Math.sin(ang) * f.alto, Y = Math.sin(ang) * lx - Math.cos(ang) * f.alto;
  const bx = dx - X * u, by = dy - (f.alto + .16) * u - Y * u;
  if (e < ir) { const k = suave(e / ir); return { x: ox + (bx - ox) * k, y: oy + (by - oy) * k, a: ang * k, p: 0 }; }
  if (e < ir + ver) return { x: bx, y: by, a: ang, p, chorro: true };
  const k = suave(lim((e - ir - ver) / vol)); return { x: bx + (ox - bx) * k, y: by + (oy0 - by) * k, a: ang * (1 - k), p: 1, fin: e >= ir + ver + vol };
}
function cuadro(T) {
  pedido = 0; const dt = Math.min(40, T - antes || 16) / 1000; antes = T; let sigue = false;
  for (const A of anims) A.po = postura(A, T);
  const acab = anims.filter(A => A.po.fin); if (acab.length) { anims = anims.filter(A => !A.po.fin); acab.forEach(cerrar); }
  if (anims.length) sigue = true;
  const f = FORMAS[S.forma], u = L.u; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight);
  // baldas
  L.filas.forEach(y => { const xs = L.pos.filter(p => p[1] === y).map(p => p[0]), a = Math.min(...xs) - u * .8, b = Math.max(...xs) + u * .8; g.fillStyle = oscuro.matches ? '#ffffff1f' : '#ffffffb3'; g.beginPath(); g.roundRect(a, y + u * .035, b - a, u * .1, u * .05); g.fill(); g.fillStyle = oscuro.matches ? '#0003' : '#12333d14'; g.beginPath(); g.roundRect(a + u * .1, y + u * .135, b - a - u * .2, u * .07, u * .035); g.fill(); });
  const orden = t.map((_, i) => i).sort((a, b) => (anims.some(A => A.i === a) ? 1 : 0) - (anims.some(A => A.i === b) ? 1 : 0));
  for (const i of orden) {
    const S0 = anims.find(A => A.i === i), D = anims.find(A => A.j === i), F = fisica[i] || (fisica[i] = { inc: 0, vi: 0, alza: 0, onda: 0, cork: hecho(t[i]) ? 1 : 0, x: null });
    let [x, y] = L.pos[i], a = 0, capas;
    if (S0) { capas = encima(capasDe(i), S0.c, S0.n * (1 - S0.po.p)); ({ x, y, a } = S0.po); F.alza = 0; }
    else {
      if (D) { capas = capasDe(i); let q = S0 ? 0 : D.n * (1 - D.po.p); while (q > 0 && capas.length) { const z = capas[capas.length - 1], m = Math.min(z.v, q); z.v -= m; q -= m; if (z.v < .002) capas.pop(); else break; } } else capas = capasDe(i);
      const meta = sel === i ? .28 : 0, va = F.alza; F.alza += (meta - F.alza) * (quieto.matches ? 1 : 1 - Math.exp(-dt * 22)); if (Math.abs(meta - F.alza) < .003) F.alza = meta; else sigue = true; if (va !== F.alza && Math.abs(va - F.alza) > .03) F.vi += .12; y -= F.alza * u;
      if (pistaVer && !quieto.matches && pistaVer[0] === i && sel !== i) { y -= Math.abs(Math.sin(T / 260)) * .14 * u; sigue = true; }
    }
    // vaivén del líquido
    if (!quieto.matches) { if (F.x != null && S0) F.vi += (x - F.x) / u * .35 * (S0.po.chorro ? 0 : 1); F.x = S0 ? x : null; F.vi += (-150 * F.inc - 6 * F.vi) * dt; F.inc = Math.max(-.22, Math.min(.22, F.inc + F.vi * dt)); if (S0 && S0.po.chorro) { F.inc *= .8; F.vi = 0; } if (Math.abs(F.inc) + Math.abs(F.vi) * .1 > .002) sigue = true; else F.inc = F.vi = 0; }
    F.onda += ((D && D.po.chorro ? .035 : 0) - F.onda) * (1 - Math.exp(-dt * 7)); if (F.onda > .002) sigue = true; if (quieto.matches) F.onda = 0;
    if (!S0) luz(L.pos[i][0], L.pos[i][1], u, capas);
    g.save(); g.translate(x, y); g.scale(u, u);
    if (D && D.po.chorro) { let v = 0; capas.forEach(q => v += q.v); const p = D.po.p, s = altura(f, 0, v), w = .1 * Math.min(1, p * 12 + .3, (1 - p) * 10 + .25); g.fillStyle = COLOR[D.c][1]; g.fillRect(-w / 2, -f.alto - .16, w, s + f.alto + .2); }
    g.rotate(a); liquido(f, capas, a, F.inc, F.onda, T); cristal(f, sel === i || (pistaVer && pistaVer.includes(i)));
    const listo = hecho(t[i]) && !D && !S0; if (listo && F.cork < 1) { F.cork = quieto.matches ? 1 : Math.min(1, F.cork + dt * 4); sigue = true; } if (!listo) F.cork = 0; if (F.cork) corcho(f, F.cork);
    g.restore();
  }
  gotas = gotas.filter(q => q.y < innerHeight + 20); for (const q of gotas) { q.vy += 900 * dt; q.x += q.vx * dt; q.y += q.vy * dt; g.fillStyle = q.c; g.beginPath(); g.arc(q.x, q.y, q.r, 0, 7); g.fill(); sigue = true; }
  if (cola.length) atender(); if (sigue) pedir();
}
let gotas = [];
const salpicar = (x, y, c, n) => { if (!quieto.matches) for (let i = 0; i < n; i++) gotas.push({ x, y, c, r: 2 + Math.random() * L.u * .08, vx: (Math.random() - .5) * 420, vy: -180 - Math.random() * 420 }); };

/* ---------- Juego ---------- */
const ocupado = i => anims.some(A => A.i === i || A.j === i);
function tocar(i) { if (cerrado) return; despertar(); if (cola.length < 6) cola.push(i); atender(); pedir(); }
function atender() {
  while (cola.length && !cerrado) {
    const i = cola[0]; if (ocupado(i)) return; cola.shift(); pistaVer = null;
    if (sel < 0) { if (t[i].length && !hecho(t[i])) { sel = i; nota(520, .05, .05); decir(''); } }
    else if (sel === i) sel = -1;
    else if (cabe(t[sel], t[i])) { const s = sel; sel = -1; verter(s, i); }
    else { const s = sel; sel = t[i].length && !hecho(t[i]) ? i : -1; if (sel < 0) { decir('Ese frasco está completo.'); } else if (S.nivel < 4) decir(t[i].length >= CAP ? 'Ese frasco está lleno.' : 'Solo se vierte sobre el mismo color.'); if (sel === s) sel = -1; nota(300, .05, .05); }
    etiquetas();
  }
}
function verter(i, j) {
  const n = cabe(t[i], t[j]), c = tope(t[i]), v0 = t[i].length;
  t[i] = t[i].slice(0, -n); oculto[i] = oculto[i].slice(0, -n); t[j] = t[j].concat(Array(n).fill(c)); oculto[j] = oculto[j].concat(Array(n).fill(false));
  hist.push([i, j, n]); jugadas++; if (plan && plan.length && plan[0][0] === i && plan[0][1] === j) plan.shift(); else plan = null;
  const xi = L.pos[i][0], xj = L.pos[j][0], dir = Math.abs(xi - xj) < 4 ? (xj > innerWidth / 2 ? 1 : -1) : xi < xj ? 1 : -1, k = quieto.matches ? .5 : 1;
  const A = { i, j, n, c, v0, dir, t0: performance.now(), d: { ir: 260 * k, ver: (150 + 130 * n) * k, vol: 260 * k } }; anims.push(A); chorro(A); guardar(); pedir();
}
function destapar(i) { const b = t[i], o = oculto[i]; for (let k = tramo(b); k > 0; k--) o[b.length - k] = false; }
function cerrar(A) {
  destapar(A.i); if (fisica[A.i]) fisica[A.i].x = null;
  if (hecho(t[A.j])) { const [x, y] = L.pos[A.j]; salpicar(x, y - FORMAS[S.forma].alto * L.u, COLOR[A.c][1], 12); acorde(false); }
  guardar(); etiquetas();
  if (anims.length) return;
  if (ganado(t)) return victoria();
  if (!utiles(t).length) decir(extra ? 'No quedan jugadas útiles. Deshaz alguna o reinicia.' : 'No quedan jugadas útiles. Deshaz alguna o añade un frasco.');
}
const zanjar = () => { cola = []; const v = anims; anims = []; v.forEach(A => destapar(A.i)); };
function victoria() {
  cerrado = true; const n = S.nivel; S.max = Math.max(S.max, n + 1); guardar(); acorde(true); decir('');
  L.pos.forEach(([x, y], i) => t[i].length && salpicar(x, y - FORMAS[S.forma].alto * L.u, COLOR[t[i][0]][1], 14)); pedir();
  $('finT').textContent = `Nivel ${n} completado`; $('finP').textContent = `Lo has ordenado en ${jugadas} jugadas.`; setTimeout(() => { if (cerrado) $('fin').showModal(); }, quieto.matches ? 100 : 850);
}
function empezar(n, de) {
  info = crear(n); S.nivel = n; const p = de || { t: info.t, oculto: info.oculto, hist: [], jugadas: 0, extra: false };
  ({ t, oculto, hist, jugadas, extra } = p); sel = -1; plan = pistaVer = null; cola = []; anims = []; fisica = []; gotas = []; cerrado = false;
  $('nivel').textContent = 'Nivel ' + n; tipo();
  decir(n === 1 ? 'Toca un frasco y después otro para verter.' : n === 2 ? 'Solo se vierte sobre el mismo color o en un frasco vacío.' : S.tapadas && info.tapado ? 'Cada capa tapada se descubre al quedar arriba.' : '');
  colocar(); guardar(); if (ganado(t)) victoria();
}
const tipo = () => $('tipo').textContent = [info.dificil && 'Difícil', S.tapadas && info.tapado && 'Capas tapadas'].filter(Boolean).join(' · ');
const decir = s => $('aviso').textContent = s;
$('deshacer').onclick = () => { if (cerrado) return; zanjar(); const m = hist.pop(); if (!m) return; const [i, j, n] = m; t[i] = t[i].concat(t[j].slice(-n)); oculto[i] = oculto[i].concat(Array(n).fill(false)); t[j] = t[j].slice(0, -n); oculto[j] = oculto[j].slice(0, -n); jugadas--; sel = -1; plan = pistaVer = null; decir(''); guardar(); etiquetas(); pedir(); };
$('extra').onclick = () => { if (cerrado || extra) return; zanjar(); extra = true; t.push([]); oculto.push([]); plan = pistaVer = null; sel = -1; decir('Tienes un frasco vacío más.'); guardar(); colocar(); };
$('reiniciar').onclick = () => { if (!cerrado) empezar(S.nivel); };
$('pista').onclick = () => {
  if (cerrado) return; zanjar(); sel = -1; if (!plan || !plan.length) plan = resolver(t);
  if (plan && plan.length) { pistaVer = plan[0].slice(); decir(`Vierte el frasco ${pistaVer[0] + 1} en el ${pistaVer[1] + 1}.`); }
  else if (plan === null) decir(extra ? 'Desde aquí no tiene solución. Deshaz alguna jugada.' : 'Desde aquí no tiene solución. Deshaz o añade un frasco.'); else { plan = null; decir('No encuentro una pista ahora. Prueba a deshacer.'); }
  etiquetas(); pedir();
};
$('siguiente').onclick = () => $('fin').close();
$('fin').addEventListener('close', () => { if (cerrado) empezar(S.nivel + 1); });
document.querySelectorAll('.cerrar').forEach(b => b.onclick = () => b.closest('dialog').close());
$('abrirAjustes').onclick = () => { $('sonido').checked = S.sonido; $('numeros').checked = S.numeros; $('tapadas').checked = S.tapadas; formas(); $('ajustes').showModal(); };
$('tapadas').onchange = e => { S.tapadas = e.target.checked; guardar(); tipo(); etiquetas(); decir(''); pedir(); };
$('sonido').onchange = e => { S.sonido = e.target.checked; guardar(); }; $('numeros').onchange = e => { S.numeros = e.target.checked; guardar(); pedir(); };
function formas() { $('formas').replaceChildren(...Object.entries(FORMAS).map(([k, f]) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-pressed', S.forma === k); b.innerHTML = `<svg viewBox="-.7 -3.15 1.4 3.3"><path d="${f.svg}"/></svg>${f.nombre}`; b.onclick = () => { zanjar(); S.forma = k; guardar(); formas(); colocar(); }; return b; })); }
$('ir').onsubmit = e => { e.preventDefault(); const n = Math.min(9999, Math.floor(+$('irN').value)); if (!(n >= 1)) return; S.max = Math.max(S.max, n); $('niveles').close(); if (n !== S.nivel) empezar(n); };
$('version').textContent = 'Versión ' + VERSION;
$('abrirNiveles').onclick = () => { $('irN').value = ''; $('lista').replaceChildren(...Array.from({ length: S.max }, (_, i) => { const b = document.createElement('button'); b.textContent = i + 1; b.setAttribute('aria-label', 'Nivel ' + (i + 1)); if (i + 1 === S.nivel) b.setAttribute('aria-current', 'true'); b.onclick = () => { $('niveles').close(); if (i + 1 !== S.nivel) empezar(i + 1); }; return b; })); $('niveles').showModal(); const q = $('lista').querySelector('[aria-current]'); if (q) q.scrollIntoView({ block: 'center' }); };

/* ---------- Sonido ---------- */
let ac = null, ruido = null;
function despertar() { if (!S.sonido) return; try { ac = ac || new AudioContext(); if (ac.state !== 'running') ac.resume(); } catch { ac = null; } }
function nota(f, vol, dur, cuando = 0) { if (!ac || !S.sonido) return; const o = ac.createOscillator(), v = ac.createGain(), T = ac.currentTime + cuando; o.type = 'sine'; o.frequency.value = f; v.gain.setValueAtTime(0, T); v.gain.linearRampToValueAtTime(vol, T + .008); v.gain.exponentialRampToValueAtTime(.0001, T + dur + .05); o.connect(v).connect(ac.destination); o.start(T); o.stop(T + dur + .1); }
function chorro(A) { // borboteo: el tono sube a medida que se llena
  if (!ac || !S.sonido) return; const T = A.d.ir / 1000, D = A.d.ver / 1000, lleno = t[A.j].length, m = Math.round(D * 26);
  for (let k = 0; k < m; k++) { const p = k / m; nota(260 + 110 * (lleno - A.n * (1 - p)) + Math.random() * 160, .035, .035, T + p * D + Math.random() * .02); }
}
const acorde = gr => (gr ? [523, 659, 784, 1047] : [784, 1047]).forEach((f, i) => nota(f, .09, gr ? .5 : .25, i * .09));

/* ---------- Arranque ---------- */
{ const p = S.partida, bien = p && Array.isArray(p.t) && p.t.length && Array.isArray(p.oculto) && p.oculto.length === p.t.length; empezar(Math.max(1, S.nivel | 0), bien ? p : null); }
if (!cerrado) { t.forEach((_, i) => destapar(i)); guardar(); etiquetas(); }
new ResizeObserver(() => colocar()).observe($('tablero')); addEventListener('resize', colocar);
oscuro.addEventListener('change', pedir); document.addEventListener('visibilitychange', () => { if (!document.hidden) pedir(); });
if ('serviceWorker' in navigator && navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => setTimeout(() => location.reload(), 1200)); // por si sw.js no pudo recargar
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => { const f = () => document.hidden || r.update().catch(() => { }); f(); document.addEventListener('visibilitychange', f); }).catch(() => { }); /* serviceWorker */
