// Reglas, generador y solucionador. Sin DOM: también se prueba con node.
const CAP = 4;
const azar = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const tope = b => b[b.length - 1];
const tramo = b => { let n = 0; for (let i = b.length - 1; i >= 0 && b[i] === tope(b); i--) n++; return n; };
const hecho = b => b.length === CAP && tramo(b) === CAP;
const cabe = (a, b) => !a.length || b.length >= CAP || (b.length && tope(a) !== tope(b)) ? 0 : Math.min(tramo(a), CAP - b.length);
const ganado = t => t.every(b => !b.length || hecho(b));

// Movimientos que hacen avanzar, los mejores primero.
function utiles(t) {
  const r = []; let vacio = false;
  t.forEach((b, j) => {
    if (!b.length) { if (vacio) return; vacio = true; }
    t.forEach((a, i) => {
      if (i === j || !a.length || hecho(a)) return;
      const n = cabe(a, b), k = tramo(a); if (!n) return;
      if (!b.length && k === a.length) return;
      r.push([i, j, n, (b.length ? 10 : 0) + (n === k ? 5 : -8) + (k === a.length ? 6 : 0) + (b.length && tramo(b) === b.length ? 3 : 0) + n]);
    });
  });
  return r.sort((x, y) => y[3] - x[3]);
}
// Devuelve la lista de jugadas, null si no hay salida, undefined si se agota el límite.
function resolver(t, limite = 60000) {
  const vistos = new Set(), camino = []; let n = 0;
  const f = t => {
    if (ganado(t)) return true;
    const k = t.map(b => b.join(',')).sort().join('|');
    if (vistos.has(k)) return false;
    vistos.add(k); if (++n > limite) return undefined;
    for (const [i, j, c] of utiles(t)) {
      const s = t.slice(); s[i] = t[i].slice(0, -c); s[j] = t[j].concat(t[i].slice(-c));
      camino.push([i, j]); const r = f(s); if (r !== false) return r; camino.pop();
    }
    return false;
  };
  const r = f(t); return r ? camino : r === false ? null : undefined;
}
// Niveles del gran frasco: g = { c: color, cap, v }. Gana quien lo llena; lo demás no hace falta ordenarlo.
const esGran = n => n >= 8 && n % 5 === 3;
function utilesGran(t, g) {
  const r = utiles(t).filter(([i]) => tope(t[i]) !== g.c); // el color del grande va siempre al grande
  for (const m of r) { const a = t[m[0]], k = tramo(a); if (m[2] === k) { const d = a.length - k - a.lastIndexOf(g.c, a.length - k); if (a.includes(g.c)) m[3] += 14 - 4 * d; } }
  return r.sort((x, y) => y[3] - x[3]);
}
function resolverGran(t, g, limite = 12000) {
  const vistos = new Set(), camino = []; let n = 0;
  const f = (t, v) => {
    const ini = camino.length; t = t.slice();
    t.forEach((b, i) => { if (b.length && tope(b) === g.c) { const k = tramo(b); t[i] = b.slice(0, -k); v += k; camino.push([i, 'g']); } });
    if (v >= g.cap) return true;
    const k = t.map(b => b.join(',')).sort().join('|');
    if (vistos.has(k)) { camino.length = ini; return false; }
    vistos.add(k); if (++n > limite) return undefined;
    for (const [i, j, c] of utilesGran(t, g)) {
      const s = t.slice(); s[i] = t[i].slice(0, -c); s[j] = t[j].concat(t[i].slice(-c));
      const m = camino.length; camino.push([i, j]); const r = f(s, v); if (r !== false) return r; camino.length = m;
    }
    camino.length = ini; return false;
  };
  const r = f(t, g.v); return r ? camino : r === false ? null : undefined;
}
function crearGran(n) {
  const e = (n - 8) / 5, m = [8, 10, 12, 14, 16, 18, 20][Math.min(6, e)] + (e > 9 ? 4 : 0), llenos = m - (e < 1 ? 2 : 1), otros = Math.min(7, 4 + (e >> 1));
  for (let v = 0; ; v++) {
    const r = azar(n * 6151 + v * 92821), mezcla = a => { for (let i = a.length - 1; i > 0; i--) { const j = r() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const cols = mezcla([...Array(12).keys()]).slice(0, otros + 1), c = cols[0], gr = Math.max(2, Math.round(llenos * .36));
    const u = mezcla([...Array(gr * CAP).fill(c), ...Array.from({ length: llenos - gr }, (_, i) => Array(CAP).fill(cols[1 + i % otros])).flat()]);
    const t = Array.from({ length: llenos }, (_, i) => u.slice(i * CAP, i * CAP + CAP)); if (c === 11 || t.filter(b => tope(b) === c).length > 2 || t.some(b => tramo(b) > 2)) continue;
    while (t.length < m) t.push([]);
    const v0 = Math.round(gr * CAP * .18), g = { c, cap: gr * CAP + v0, v: v0 }, s = resolverGran(t, g, 6000);
    if (s) return { colores: otros + 1, gran: true, t, tanque: g, oculto: t.map(b => b.map(() => false)) };
  }
}
function ficha(n) {
  const dificil = n >= 10 && n % 10 === 0, tapado = n >= 7 && n % 5 === 2;
  let c = n === 1 ? 2 : n === 2 ? 3 : n < 6 ? 4 : n < 11 ? 5 : n < 19 ? 6 : n < 30 ? 7 : n < 45 ? 8 : n < 65 ? 9 : n < 90 ? 10 : 11;
  if (dificil) c++; else if (n > 30 && n % 4 === 1) c -= 2;
  return { colores: c, vacios: n === 1 ? 1 : 2, dificil, tapado };
}
function crear(n) {
  if (esGran(n)) return crearGran(n);
  const f = ficha(n);
  for (let v = 0; ; v++) {
    const r = azar(n * 7919 + v * 104729), mezcla = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = r() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const cols = mezcla([...Array(12).keys()]).slice(0, f.colores), u = mezcla(cols.flatMap(c => Array(CAP).fill(c)));
    const t = cols.map((_, i) => u.slice(i * CAP, i * CAP + CAP));
    if (t.some(b => tramo(b) >= 3)) continue;
    for (let i = 0; i < f.vacios; i++) t.push([]);
    if (resolver(t, 20000)) return { ...f, t, oculto: t.map(b => b.map((_, i) => f.tapado && i < b.length - tramo(b))) };
  }
}
if (typeof module !== 'undefined') module.exports = { CAP, tramo, hecho, cabe, ganado, resolver, crear, utiles, resolverGran, esGran };
