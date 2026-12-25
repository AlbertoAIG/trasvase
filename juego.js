'use strict';
const VERSION = 5; // el mismo número que CACHE en sw.js
const $ = i => document.getElementById(i), cv = $('c'), g = cv.getContext('2d');
const quieto = matchMedia('(prefers-reduced-motion: reduce)'), oscuro = matchMedia('(prefers-color-scheme: dark)');
const COLOR = [['rojo', '#e0302f'], ['naranja', '#ff8b1c'], ['amarillo', '#ffd42a'], ['lima', '#a2d92e'], ['verde', '#15803f'], ['turquesa', '#14bfb8'], ['celeste', '#7cc4ff'], ['azul', '#2348d6'], ['morado', '#8534cf'], ['rosa', '#ff86c4'], ['marrón', '#7b4425'], ['blanco', '#f8f1e4']];
const CLAROS = new Set([1, 2, 3, 5, 6, 9, 11]);

/* ---------- Estado guardado ---------- */
const CLAVE = 'trasvase:v1';
let S = { max: 1, nivel: 1, sonido: true, numeros: false, tapadas: false, forma: 'vial', partida: null };
try { Object.assign(S, JSON.parse(localStorage.getItem(CLAVE))); } catch { /* sin guardado */ }
const guardar = () => { S.partida = { t, tanque, oculto, hist, jugadas, extra }; try { localStorage.setItem(CLAVE, JSON.stringify(S)); } catch { /* navegación privada */ } };

const G = 'g'; // el gran frasco, como destino
let tanque = null, ondaG = 0;
let t, oculto, hist, jugadas, extra, info, sel = -1, plan = null, pistaVer = null, cola = [], anims = [], fisica = [], cerrado = false;

/* ---------- Geometría: frascos de ancho 1, base en (0,0), hacia arriba y negativa ---------- */
// Perfil derecho: ['L',x,y] línea, ['Q',cx,cy,x,y] curva. `lleno` = altura de la cuarta capa.
const FORMAS = {
  vial: { nombre: 'Vial', alto: 3, lleno: 2.62, p: [['L', .1, 0], ['Q', .42, 0, .42, -.34], ['L', .42, -3]] },
  frasco: { nombre: 'Frasco', alto: 2.95, lleno: 2.3, p: [['L', .36, 0], ['Q', .5, 0, .5, -.14], ['L', .5, -2.05], ['Q', .5, -2.38, .32, -2.48], ['Q', .26, -2.52, .26, -2.64], ['L', .26, -2.95]] },
  matraz: { nombre: 'Matraz', alto: 3, lleno: 2.5, p: [['L', .4, 0], ['Q', .57, 0, .53, -.2], ['L', .29, -2.3], ['Q', .26, -2.5, .26, -2.65], ['L', .26, -3]] },
  tonel: { nombre: 'Tonel', alto: 2.9, lleno: 2.5, p: [['L', .24, 0], ['Q', .36, 0, .4, -.14], ['Q', .64, -1.25, .4, -2.4], ['Q', .36, -2.6, .36, -2.7], ['L', .36, -2.9]] },
};
function preparar(f, cap) {
  const d = [[0, 0]];
  for (const s of f.p) { const [x0, y0] = d[d.length - 1]; if (s[0] === 'L') d.push([s[1], s[2]]); else for (let i = 1; i <= 12; i++) { const k = i / 12, m = 1 - k; d.push([m * m * x0 + 2 * m * k * s[1] + k * k * s[3], m * m * y0 + 2 * m * k * s[2] + k * k * s[4]]); } }
  const der = d.slice(1), izq = der.map(([x, y]) => [-x, y]).reverse(), traza = (P, cierra) => { const q = new Path2D(); P.forEach(([x, y], i) => q[i ? 'lineTo' : 'moveTo'](x, y)); if (cierra) q.closePath(); return q; };
  f.poli = d.concat(izq); f.labio = d[d.length - 1][0]; f.ancho = Math.max(...d.map(p => p[0]));
  f.dentro = traza(f.poli, true); f.vidrio = traza([...izq, ...der]); f.svg = 'M' + [...izq, ...der].map(q => q.map(v => v.toFixed(3)).join(' ')).join('L');
  const pared = y => { for (let i = 2; i < d.length; i++) if (d[i][1] <= y) { const [x0, y0] = d[i - 1], [x1, y1] = d[i]; return y0 === y1 ? x1 : x0 + (x1 - x0) * (y - y0) / (y1 - y0); } return f.labio; };
  // reflejos: tiras que siguen la pared y se afinan en las puntas
  const tira = (lado, sep, an, y0, y1) => { const A = [], B = []; for (let i = 0; i <= 24; i++) { const k = i / 24, y = y0 + (y1 - y0) * k, w = an * Math.min(1, Math.sin(Math.PI * k) * 3.2), x = pared(y) - sep - (an - w) / 2; A.push([lado * x, y]); B.push([lado * (x - w), y]); } return traza([...A, ...B.reverse()], true); };
  const h = f.lleno; f.brillo = [tira(-1, .09, .12, -.3, -h * .97), tira(-1, .25, .035, -h * .45, -h * .93), tira(1, .055, .04, -.24, -h * .9)];
  f.unidad = area(f, 0, -f.lleno) / cap; f.cache = new Map(); return f;
}
for (const f of Object.values(FORMAS)) preparar(f, CAP);
const granForma = h => preparar({ alto: h, lleno: h - .72, p: [['L', .64, 0], ['Q', .84, 0, .84, -.2], ['L', .84, .8 - h], ['Q', .84, .44 - h, .56, .36 - h], ['Q', .48, .33 - h, .48, .2 - h], ['L', .48, -h]] }, tanque.cap);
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
  let lo = -f.alto - .3, hi = 1; for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; area(f, a, m) > v * f.unidad ? lo = m : hi = m; }
  if (k && f.cache.size < 4000) f.cache.set(k, hi); return hi;
}
function inclinacion(f, v) { // ángulo con el que v capas llegan justo al labio
  let lo = 0, hi = 2.2; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; area(f, m, f.labio * Math.sin(m) - f.alto * Math.cos(m)) > v * f.unidad ? lo = m : hi = m; }
  return lo;
}

function cuerda(f, a, Y) { // extremos de la superficie a la altura Y
  const c = Math.cos(a), s = Math.sin(a), P = f.poli; let m = 9, M = -9, [ux, uy] = P[P.length - 1], ax = ux * c - uy * s, ay = ux * s + uy * c;
  for (const [vx, vy] of P) { const bx = vx * c - vy * s, by = vx * s + vy * c; if ((ay > Y) !== (by > Y)) { const x = ax + (bx - ax) * (Y - ay) / (by - ay); if (x < m) m = x; if (x > M) M = x; } ax = bx; ay = by; }
  return m > M ? null : [m, M];
}

/* ---------- Disposición ---------- */
let L = { u: 40, pos: [], baldas: [] }, dpr = 1, botonG = null; const botones = [];
function colocar() {
  const f = FORMAS[S.forma], r = $('tablero').getBoundingClientRect(), n = t.length;
  dpr = Math.min(3, devicePixelRatio || 1); const w = innerWidth, h = innerHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const CW = 1.36, CH = f.alto + .78, cx = r.left + r.width / 2; let m = null;
  if (tanque) { // mitad a cada lado del gran frasco
    const nl = Math.ceil(n / 2), GW = 2.15;
    for (let q = 1; q <= 6; q++) { const c = Math.ceil(nl / q), u = Math.min(r.width / (2 * c * CW + GW), r.height / (q * CH), 92); if (!m || u > m.u + .5) m = { u, q, c }; }
    const { u, q, c } = m, sep = Math.min(r.height / q, CH * u * 1.15), top = r.top + (r.height - sep * q) / 2, paso = Math.min(CW * u * 1.2, (r.width / 2 - GW * u / 2) / c);
    L = { u, pos: [], baldas: [] }; let izq = nl, der = n - nl;
    for (let i = 0; i < q; i++) {
      const y = top + sep * (i + 1) - .3 * u, a = Math.min(c, izq), b = Math.min(c, der); izq -= a; der -= b; const x0 = GW * u / 2 + paso / 2;
      for (let k = a - 1; k >= 0; k--) L.pos.push([cx - x0 - k * paso, y]); for (let k = 0; k < b; k++) L.pos.push([cx + x0 + k * paso, y]);
      if (a) L.baldas.push([cx - x0 - (a - 1) * paso - .66 * u, cx - x0 + .6 * u, y]); if (b) L.baldas.push([cx + x0 - .6 * u, cx + x0 + (b - 1) * paso + .66 * u, y]);
    }
    const y1 = top + sep * q - .3 * u; L.gran = [cx, y1]; L.forma = granForma((y1 - (top + sep - .3 * u)) / u + f.alto); L.baldas.push([cx - 1.02 * u, cx + 1.02 * u, y1]);
  } else {
    for (let q = 1; q <= Math.min(4, n); q++) { const c = Math.ceil(n / q), u = Math.min(r.width / (c * CW), r.height / (q * CH), 92); if (!m || u > m.u + .5) m = { u, q, c }; }
    const { u, q, c } = m, base = Math.floor(n / q), sobra = n % q, sep = Math.min(r.height / q, CH * u * 1.15), top = r.top + (r.height - sep * q) / 2;
    L = { u, pos: [], baldas: [] };
    for (let i = 0; i < q; i++) { const k = base + (i < sobra ? 1 : 0), paso = Math.min(r.width / c, CW * u * 1.25), y = top + sep * (i + 1) - .3 * u, x0 = cx - (k - 1) / 2 * paso; L.baldas.push([x0 - .8 * u, x0 + (k - 1) * paso + .8 * u, y]); for (let j = 0; j < k; j++) L.pos.push([x0 + j * paso, y]); }
  }
  const u = L.u, T = $('tablero'), pon = (b, x, y, w, h) => Object.assign(b.style, { left: x - r.left - w / 2 + 'px', top: y - r.top - h + .2 * u + 'px', width: w + 'px', height: h + 'px' });
  while (botones.length < n) { const b = document.createElement('button'); b.addEventListener('click', () => tocar(botones.indexOf(b))); botones.push(b); T.append(b); } while (botones.length > n) botones.pop().remove();
  L.pos.forEach(([x, y], i) => pon(botones[i], x, y, 1.28 * u, (f.alto + .5) * u));
  if (tanque) { if (!botonG) { botonG = document.createElement('button'); botonG.addEventListener('click', () => tocar(G)); T.append(botonG); } pon(botonG, ...L.gran, 1.95 * u, (L.forma.alto + .5) * u); } else if (botonG) { botonG.remove(); botonG = null; }
  etiquetas(); pedir();
}
function etiquetas() {
  if (tanque) botonG.setAttribute('aria-label', `Gran frasco de color ${COLOR[tanque.c][0]}: ${tanque.v} de ${tanque.cap}`);
  botones.forEach((b, i) => { const q = t[i]; b.setAttribute('aria-pressed', sel === i); b.setAttribute('aria-label', `Frasco ${i + 1}: ` + (q.length ? (listo(q) ? 'completo, ' + COLOR[q[0]][0] : 'desde arriba, ' + q.map((c, k) => S.tapadas && oculto[i][k] ? 'tapado' : COLOR[c][0]).reverse().join(', ')) : 'vacío')); });
  $('cuenta').textContent = jugadas === 1 ? '1 jugada' : jugadas + ' jugadas';
  $('deshacer').disabled = !hist.length; $('extra').disabled = extra; $('reiniciar').disabled = !hist.length && !extra;
}

/* ---------- Dibujo ---------- */
let pedido = 0, antes = 0;
const pedir = () => { if (!pedido) pedido = requestAnimationFrame(cuadro); };
const suave = k => k < .5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2;
const lim = k => k < 0 ? 0 : k > 1 ? 1 : k;

// Los degradados se crean una vez por tema: valen para todos los frascos porque van en sus coordenadas.
let tema = null, temaOsc = null;
function vidrios() {
  const o = oscuro.matches; if (tema && temaOsc === o) return tema; temaOsc = o;
  const lin = (x0, y0, x1, y1, ...p) => { const q = g.createLinearGradient(x0, y0, x1, y1); p.forEach(([k, c]) => q.addColorStop(k, c)); return q; };
  const cil = w => lin(-w, 0, w, 0, [0, '#00101a73'], [.1, '#00101a33'], [.24, '#ffffff1f'], [.4, '#ffffff00'], [.7, '#00101a0a'], [.9, '#00101a3d'], [1, '#00101a80']);
  const aire = w => o ? lin(-w, 0, w, 0, [0, '#cfeaf24d'], [.16, '#cfeaf217'], [.5, '#cfeaf208'], [.84, '#cfeaf212'], [1, '#cfeaf247']) : lin(-w, 0, w, 0, [0, '#ffffffb3'], [.16, '#ffffff4d'], [.5, '#ffffff1f'], [.84, '#ffffff40'], [1, '#ffffff99']);
  return tema = { cil: new Map(), hazCil: cil, aire: new Map(), hazAire: aire, borde: o ? '#a9cbd573' : '#3a677673', filo: o ? '#e3f5fabf' : '#2f5a68a6', luz: lin(0, -3, 0, 0, [0, '#ffffffd9'], [.45, '#ffffff8c'], [1, '#ffffff40']), fina: o ? '#ffffff66' : '#ffffff99', base: o ? '#d6eef533' : '#ffffff8c' };
}
const memo = (m, k, f) => { let v = m.get(k); if (!v) m.set(k, v = f(k)); return v; };

function liquido(f, capas, a, inc, onda, T) { // a = giro del frasco, inc = inclinación de la superficie (vaivén)
  if (!capas.length) return; const rel = a - inc, n = capas.length, ys = [], H = f.alto + 2; let v = 0;
  for (const q of capas) ys.push(altura(f, rel, v += q.v));
  g.save(); g.clip(f.dentro); g.rotate(-rel);
  for (let i = n - 1; i >= 0; i--) { // de arriba abajo: cada capa pisa a la anterior con su borde curvo
    const q = capas[i], y = ys[i], w = cuerda(f, rel, y); if (!w) continue;
    const cx = (w[0] + w[1]) / 2, rx = (w[1] - w[0]) / 2, ry = Math.min(.1, rx * .22), col = q.o ? (oscuro.matches ? '#4b626b' : '#8ba3ab') : COLOR[q.c][1];
    g.fillStyle = col; g.beginPath(); g.moveTo(-H, H); g.lineTo(-H, y); g.lineTo(w[0], y); g.ellipse(cx, y, rx, ry, 0, Math.PI, 0, true); g.lineTo(H, y); g.lineTo(H, H); g.closePath(); g.fill();
    if (q.o) { g.save(); g.clip(); g.strokeStyle = '#ffffff1f'; g.lineWidth = .09; g.beginPath(); for (let x = -5; x < 5; x += .26) { g.moveTo(x, 0); g.lineTo(x + 3.2, -3.2); } g.stroke(); g.restore(); }
    if (i === n - 1) {
      g.beginPath(); g.ellipse(cx, y, rx, ry, 0, 0, 7); g.fillStyle = col; g.fill(); g.fillStyle = '#ffffff5c'; g.fill();
      if (onda > .003) for (let k = 0; k < 2; k++) { const e = (T / 420 + k / 2) % 1; g.beginPath(); g.ellipse(cx, y, rx * e, ry * e, 0, 0, 7); g.strokeStyle = '#ffffff'; g.globalAlpha = (1 - e) * Math.min(1, onda * 26); g.lineWidth = .03; g.stroke(); g.globalAlpha = 1; }
    }
  }
  g.restore();
}
function numerar(f, capas) { // «?» y números, encima del sombreado
  let v = 0; for (const q of capas) { v += q.v; if (q.v > .6 && (q.o || S.numeros)) for (let k = 0; k < Math.round(q.v); k++) {
    const m = (altura(f, 0, v - q.v + k) + altura(f, 0, v - q.v + k + 1)) / 2 + .08;
    g.fillStyle = q.o ? '#ffffffd9' : CLAROS.has(q.c) ? '#10262ecc' : '#ffffffe6'; g.save(); g.translate(0, m); g.scale(.01, .01); g.font = '700 40px ui-rounded,system-ui,sans-serif'; g.textAlign = 'center'; g.fillText(q.o ? '?' : q.c + 1, 0, 14); g.restore();
  } }
}
function fondoCristal(f) { // grosor del vidrio, por fuera del líquido, y borde trasero de la boca
  const V = vidrios(); g.lineJoin = g.lineCap = 'round';
  g.strokeStyle = V.borde; g.lineWidth = .15; g.lineCap = 'butt'; g.stroke(f.vidrio); g.lineCap = 'round';
  g.fillStyle = memo(V.aire, f.ancho, V.hazAire); g.fill(f.dentro);
  g.beginPath(); g.ellipse(0, -f.alto, f.labio + .05, .075, 0, Math.PI, 0); g.strokeStyle = V.filo; g.lineWidth = .03; g.stroke();
}
function cristal(f, marca) {
  const V = vidrios(), o = oscuro.matches; g.lineJoin = g.lineCap = 'round';
  g.fillStyle = memo(V.cil, f.ancho, V.hazCil); g.save(); g.clip(f.dentro); g.globalAlpha = o ? .85 : .6; g.fillRect(-f.ancho, -f.lleno - .08, 2 * f.ancho, f.lleno + .1); g.globalAlpha = 1;
  // fondo grueso que refracta la luz
  g.beginPath(); g.ellipse(0, -.03, f.ancho * .74, .055, 0, 0, 7); g.fillStyle = V.base; g.fill(); g.restore();
  g.fillStyle = V.luz; g.fill(f.brillo[0]); g.fillStyle = V.fina; g.fill(f.brillo[1]); g.fill(f.brillo[2]);
  g.strokeStyle = marca ? (o ? '#fff' : '#12333d') : V.filo; g.lineWidth = marca ? .075 : .028; g.save(); g.lineCap = 'butt'; g.scale(1 + .06 / f.ancho, 1); g.stroke(f.vidrio); g.restore();
  // labio: anillo con el borde delantero
  const y = -f.alto, w = f.labio + .09; g.beginPath(); g.moveTo(-w, y); g.ellipse(0, y, w, .085, 0, Math.PI, 0, true); g.lineTo(w, y + .1); g.ellipse(0, y + .1, w, .085, 0, 0, Math.PI); g.closePath();
  g.fillStyle = o ? '#d3ecf34d' : '#ffffffa6'; g.fill(); g.strokeStyle = marca ? (o ? '#fff' : '#12333d') : V.filo; g.lineWidth = marca ? .06 : .025; g.stroke();
  g.beginPath(); g.ellipse(0, y + .045, w * .86, .08, 0, 2.7, 1.9, true); g.strokeStyle = '#ffffffd9'; g.lineWidth = .035; g.stroke();
}
const hilo = (c, w, y0, y1) => { g.fillStyle = COLOR[c][1]; g.fillRect(-w / 2, y0, w, y1 - y0); g.fillStyle = '#ffffff66'; g.fillRect(-w * .3, y0, w * .22, y1 - y0); };
function corcho(f, k) {
  const y = -f.alto - .5 * (1 - k) ** 2, w = f.labio; g.globalAlpha = Math.min(1, k * 3); g.fillStyle = '#b98352'; g.beginPath(); g.moveTo(-w * .86, y + .24); g.lineTo(-w * 1.02, y - .2); g.lineTo(w * 1.02, y - .2); g.lineTo(w * .86, y + .24); g.ellipse(0, y + .24, w * .86, .06, 0, 0, Math.PI); g.fill();
  const V = vidrios(); g.fillStyle = memo(V.cil, w * 1.02, V.hazCil); g.globalAlpha *= .6; g.fill(); g.globalAlpha = Math.min(1, k * 3);
  g.fillStyle = '#dcae7b'; g.beginPath(); g.ellipse(0, y - .2, w * 1.02, .075, 0, 0, 7); g.fill(); g.globalAlpha = 1;
}
// Luz de color que el líquido proyecta sobre la balda.
function luz(x, y, u, capas) {
  const vis = capas.filter(q => !q.o); let tot = 0; vis.forEach(q => tot += q.v);
  vis.slice(0, 4).forEach((q, i) => { g.save(); g.translate(x + u * (.1 + i * .17), y + u * .13); g.scale(1, .17); const r = u * .78, G = g.createRadialGradient(0, 0, 0, 0, 0, r), c = COLOR[q.c][1]; G.addColorStop(0, c + 'a6'); G.addColorStop(1, c + '00'); g.globalAlpha = Math.min(1, q.v / tot + .25); g.fillStyle = G; g.fillRect(-r, -r, 2 * r, 2 * r); g.restore(); });
}
const capasDe = i => { const r = []; t[i].forEach((c, k) => { const o = S.tapadas && !!oculto[i][k], u = r[r.length - 1]; if (u && u.c === c && u.o === o) u.v++; else r.push({ c, v: 1, o }); }); return r; };
const encima = (capas, c, v) => { if (v < .001) return capas; const u = capas[capas.length - 1]; if (u && u.c === c && !u.o) u.v += v; else capas.push({ c, v, o: false }); return capas; };

const boca = j => j === G ? [L.gran[0], L.gran[1] - L.forma.alto * L.u] : [L.pos[j][0], L.pos[j][1] - FORMAS[S.forma].alto * L.u];
function postura(A, ahora) { // fase del trasvase: ir, verter, volver
  const e = ahora - A.t0, { ir, ver, vol } = A.d, f = FORMAS[S.forma], u = L.u, [ox, oy0] = L.pos[A.i], [dx, dy] = boca(A.j), oy = oy0 - .28 * u;
  const p = lim((e - ir) / ver), v = A.v0 - A.n * p, ang = inclinacion(f, v) * A.dir;
  const lx = f.labio * A.dir, X = Math.cos(ang) * lx + Math.sin(ang) * f.alto, Y = Math.sin(ang) * lx - Math.cos(ang) * f.alto;
  const bx = dx - X * u, by = dy - .2 * u - Y * u;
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
  L.baldas.forEach(([a, b, y]) => { const o = oscuro.matches; g.fillStyle = o ? '#ffffff24' : '#ffffffcc'; g.beginPath(); g.roundRect(a, y + u * .02, b - a, u * .13, u * .05); g.fill(); g.fillStyle = o ? '#ffffff40' : '#fff'; g.fillRect(a + u * .05, y + u * .02, b - a - u * .1, Math.max(1, u * .018)); g.fillStyle = o ? '#0004' : '#12333d1a'; g.beginPath(); g.roundRect(a + u * .1, y + u * .15, b - a - u * .2, u * .09, u * .045); g.fill(); });
  if (tanque) {
    const F = L.forma, [x, y] = L.gran, D = anims.filter(A => A.j === G); let v = tanque.v; D.forEach(A => v -= A.n * (1 - A.po.p));
    const cae = D.filter(A => A.po.chorro), capas = v > .002 ? [{ c: tanque.c, v, o: false }] : []; ondaG += ((cae.length && !quieto.matches ? .035 : 0) - ondaG) * (1 - Math.exp(-dt * 7)); if (ondaG > .002) sigue = true;
    luz(x, y, u, capas); g.save(); g.translate(x, y); g.scale(u, u); fondoCristal(F);
    liquido(F, capas, 0, 0, ondaG, T); const s = altura(F, 0, v); cae.forEach(A => hilo(A.c, .11 * Math.min(1, A.po.p * 12 + .3, (1 - A.po.p) * 10 + .25), -F.alto - .2, s + .03));
    cristal(F, sel !== -1 && puede(sel, G) > 0 || !!pistaVer && pistaVer.includes(G)); g.restore();
  }
  const orden = t.map((_, i) => i).sort((a, b) => (anims.some(A => A.i === a) ? 1 : 0) - (anims.some(A => A.i === b) ? 1 : 0));
  for (const i of orden) {
    const S0 = anims.find(A => A.i === i), D = anims.find(A => A.j === i), F = fisica[i] || (fisica[i] = { inc: 0, vi: 0, alza: 0, onda: 0, cork: listo(t[i]) ? 1 : 0, x: null });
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
    g.rotate(a); fondoCristal(f); liquido(f, capas, a, F.inc, F.onda, T); g.rotate(-a);
    if (D && D.po.chorro) { let v = 0; capas.forEach(q => v += q.v); const p = D.po.p; hilo(D.c, .1 * Math.min(1, p * 12 + .3, (1 - p) * 10 + .25), -f.alto - .2, altura(f, 0, v) + .03); }
    g.rotate(a); cristal(f, sel === i || (pistaVer && pistaVer.includes(i))); if (!S0) numerar(f, capas);
    const fin = listo(t[i]) && !D && !S0; if (fin && F.cork < 1) { F.cork = quieto.matches ? 1 : Math.min(1, F.cork + dt * 4); sigue = true; } if (!fin) F.cork = 0; if (F.cork) corcho(f, F.cork);
    g.restore();
  }
  gotas = gotas.filter(q => q.y < innerHeight + 20); for (const q of gotas) { q.vy += 900 * dt; q.x += q.vx * dt; q.y += q.vy * dt; g.fillStyle = q.c; g.beginPath(); g.arc(q.x, q.y, q.r, 0, 7); g.fill(); sigue = true; }
  if (cola.length) atender(); if (sigue) pedir();
}
let gotas = [];
const salpicar = (x, y, c, n) => { if (!quieto.matches) for (let i = 0; i < n; i++) gotas.push({ x, y, c, r: 2 + Math.random() * L.u * .08, vx: (Math.random() - .5) * 420, vy: -180 - Math.random() * 420 }); };

/* ---------- Juego ---------- */
const listo = b => hecho(b) && !(tanque && b[0] === tanque.c); // el color del gran frasco nunca se tapona
const puede = (i, j) => j !== G ? cabe(t[i], t[j]) : tanque && t[i].length && tope(t[i]) === tanque.c ? Math.min(tramo(t[i]), tanque.cap - tanque.v) : 0;
const superado = () => tanque ? tanque.v >= tanque.cap : ganado(t);
const quedan = () => tanque ? t.some((_, i) => puede(i, G)) || utilesGran(t, tanque).length : utiles(t).length;
const ocupado = i => i !== G && anims.some(A => A.i === i || A.j === i);
function tocar(i) { if (cerrado) return; despertar(); if (cola.length < 6) cola.push(i); atender(); pedir(); }
function atender() {
  while (cola.length && !cerrado) {
    const i = cola[0]; if (ocupado(i)) return; cola.shift(); pistaVer = null;
    if (sel < 0) { if (i === G) decir(`Aquí solo entra el ${COLOR[tanque.c][0]}. Elige antes un frasco.`); else if (t[i].length && !listo(t[i])) { sel = i; nota(520, .05, .05); if (!tanque) decir(''); } }
    else if (sel === i) sel = -1;
    else if (puede(sel, i)) { const s = sel; sel = -1; verter(s, i); }
    else if (i === G) { decir(`En el grande solo entra el ${COLOR[tanque.c][0]}.`); sel = -1; nota(300, .05, .05); }
    else { sel = t[i].length && !listo(t[i]) ? i : -1; if (sel < 0) decir('Ese frasco está completo.'); else if (S.nivel < 4) decir(t[i].length >= CAP ? 'Ese frasco está lleno.' : 'Solo se vierte sobre el mismo color.'); nota(300, .05, .05); }
    etiquetas();
  }
}
function verter(i, j) {
  const n = puede(i, j), c = tope(t[i]), v0 = t[i].length;
  t[i] = t[i].slice(0, -n); oculto[i] = oculto[i].slice(0, -n); if (j === G) tanque.v += n; else { t[j] = t[j].concat(Array(n).fill(c)); oculto[j] = oculto[j].concat(Array(n).fill(false)); }
  hist.push([i, j, n]); jugadas++; if (plan && plan.length && plan[0][0] === i && plan[0][1] === j) plan.shift(); else plan = null;
  const xi = L.pos[i][0], xj = boca(j)[0], dir = Math.abs(xi - xj) < 4 ? (xj > innerWidth / 2 ? 1 : -1) : xi < xj ? 1 : -1, k = quieto.matches ? .5 : 1;
  const A = { i, j, n, c, v0, dir, t0: performance.now(), d: { ir: 260 * k, ver: (150 + 130 * n) * k, vol: 260 * k } }; anims.push(A); chorro(A); guardar(); pedir();
}
function destapar(i) { const b = t[i], o = oculto[i]; for (let k = tramo(b); k > 0; k--) o[b.length - k] = false; }
function cerrar(A) {
  destapar(A.i); if (fisica[A.i]) fisica[A.i].x = null;
  if (A.j === G) { const [x, y] = boca(G); salpicar(x, y, COLOR[A.c][1], 5); } else if (listo(t[A.j])) { const [x, y] = L.pos[A.j]; salpicar(x, y - FORMAS[S.forma].alto * L.u, COLOR[A.c][1], 12); acorde(false); }
  guardar(); etiquetas();
  if (anims.length) return;
  if (superado()) return victoria();
  if (!quedan()) decir(extra ? 'No quedan jugadas útiles. Deshaz alguna o reinicia.' : 'No quedan jugadas útiles. Deshaz alguna o añade un frasco.');
}
const zanjar = () => { cola = []; const v = anims; anims = []; v.forEach(A => destapar(A.i)); };
function victoria() {
  cerrado = true; const n = S.nivel; S.max = Math.max(S.max, n + 1); guardar(); acorde(true); decir('');
  L.pos.forEach(([x, y], i) => t[i].length && salpicar(x, y - FORMAS[S.forma].alto * L.u, COLOR[t[i][0]][1], 14)); pedir();
  if (tanque) { const [x, y] = boca(G); salpicar(x, y, COLOR[tanque.c][1], 70); }
  $('finT').textContent = `Nivel ${n} completado`; $('finP').textContent = tanque ? `Has llenado el gran frasco en ${jugadas} jugadas.` : `Lo has ordenado en ${jugadas} jugadas.`; setTimeout(() => { if (cerrado) $('fin').showModal(); }, quieto.matches ? 100 : 850);
}
function empezar(n, de) {
  info = crear(n); S.nivel = n; const p = de || { t: info.t, oculto: info.oculto, hist: [], jugadas: 0, extra: false };
  ({ t, oculto, hist, jugadas, extra } = p); tanque = (de ? de.tanque : info.tanque) || null; ondaG = 0; sel = -1; plan = pistaVer = null; cola = []; anims = []; fisica = []; gotas = []; cerrado = false;
  $('nivel').textContent = 'Nivel ' + n; tipo();
  decir(tanque ? `Llena el gran frasco de ${COLOR[tanque.c][0]}.` : n === 1 ? 'Toca un frasco y después otro para verter.' : n === 2 ? 'Solo se vierte sobre el mismo color o en un frasco vacío.' : S.tapadas && info.tapado ? 'Cada capa tapada se descubre al quedar arriba.' : '');
  colocar(); guardar(); if (superado()) victoria();
}
const tipo = () => $('tipo').textContent = [tanque && 'Gran frasco', !tanque && info.dificil && 'Difícil', !tanque && S.tapadas && info.tapado && 'Capas tapadas'].filter(Boolean).join(' · ');
const decir = s => $('aviso').textContent = s;
$('deshacer').onclick = () => { if (cerrado) return; zanjar(); const m = hist.pop(); if (!m) return; const [i, j, n] = m; t[i] = t[i].concat(j === G ? Array(n).fill(tanque.c) : t[j].slice(-n)); oculto[i] = oculto[i].concat(Array(n).fill(false)); if (j === G) tanque.v -= n; else { t[j] = t[j].slice(0, -n); oculto[j] = oculto[j].slice(0, -n); } jugadas--; sel = -1; plan = pistaVer = null; decir(''); guardar(); etiquetas(); pedir(); };
$('extra').onclick = () => { if (cerrado || extra) return; zanjar(); extra = true; t.push([]); oculto.push([]); plan = pistaVer = null; sel = -1; decir('Tienes un frasco vacío más.'); guardar(); colocar(); };
$('reiniciar').onclick = () => { if (!cerrado) empezar(S.nivel); };
$('pista').onclick = () => {
  if (cerrado) return; zanjar(); sel = -1; if (!plan || !plan.length) plan = tanque ? resolverGran(t, tanque) : resolver(t);
  if (plan && plan.length) { pistaVer = plan[0].slice(); decir(`Vierte el frasco ${pistaVer[0] + 1} en el ${pistaVer[1] === G ? 'grande' : pistaVer[1] + 1}.`); }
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
$('abrirNiveles').onclick = () => { $('irN').value = ''; $('lista').replaceChildren(...Array.from({ length: S.max }, (_, i) => { const b = document.createElement('button'); b.textContent = i + 1; if (esGran(i + 1)) { const s = document.createElement('small'); s.textContent = 'grande'; b.append(s); } b.setAttribute('aria-label', 'Nivel ' + (i + 1) + (esGran(i + 1) ? ', gran frasco' : '')); if (i + 1 === S.nivel) b.setAttribute('aria-current', 'true'); b.onclick = () => { $('niveles').close(); if (i + 1 !== S.nivel) empezar(i + 1); }; return b; })); $('niveles').showModal(); const q = $('lista').querySelector('[aria-current]'); if (q) q.scrollIntoView({ block: 'center' }); };

/* ---------- Sonido ---------- */
let ac = null, ruido = null;
function despertar() { if (!S.sonido) return; try { ac = ac || new AudioContext(); if (ac.state !== 'running') ac.resume(); } catch { ac = null; } }
function nota(f, vol, dur, cuando = 0) { if (!ac || !S.sonido) return; const o = ac.createOscillator(), v = ac.createGain(), T = ac.currentTime + cuando; o.type = 'sine'; o.frequency.value = f; v.gain.setValueAtTime(0, T); v.gain.linearRampToValueAtTime(vol, T + .008); v.gain.exponentialRampToValueAtTime(.0001, T + dur + .05); o.connect(v).connect(ac.destination); o.start(T); o.stop(T + dur + .1); }
function chorro(A) { // borboteo: el tono sube a medida que se llena
  if (!ac || !S.sonido) return; const T = A.d.ir / 1000, D = A.d.ver / 1000, lleno = A.j === G ? 4 * tanque.v / tanque.cap : t[A.j].length, m = Math.round(D * 26);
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
