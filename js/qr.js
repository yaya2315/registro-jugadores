// Código QR del carnet. Tamaño fijo (versión 4, corrección media): caben enlaces de hasta 62 letras.

const LADO = 33;
const CAPACIDAD = 62;

// Aritmética de Reed-Solomon en GF(256)
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
const por = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function correccion(datos, n) {
  let g = [1];
  for (let i = 0; i < n; i++) g = [...g, 0].map((c, k) => c ^ (k ? por(g[k - 1], EXP[i]) : 0));
  const r = [...datos, ...new Array(n).fill(0)];
  for (let i = 0; i < datos.length; i++) { const f = r[i]; for (let k = 1; k <= n; k++) r[i + k] ^= por(g[k], f); }
  return r.slice(datos.length);
}

function codigos(texto) {
  const bytes = new TextEncoder().encode(texto);
  if (bytes.length > CAPACIDAD) throw new Error('El enlace es muy largo para el código QR');
  const bits = [];
  const poner = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  poner(4, 4);
  poner(bytes.length, 8);
  bytes.forEach((b) => poner(b, 8));
  poner(0, 4);
  const d = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) d.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let i = 0; d.length < 64; i++) d.push(i % 2 ? 17 : 236);
  const [a, b] = [d.slice(0, 32), d.slice(32)];
  const [ea, eb] = [correccion(a, 18), correccion(b, 18)];
  return [...a.flatMap((x, i) => [x, b[i]]), ...ea.flatMap((x, i) => [x, eb[i]])];
}

const MASCARAS = [
  (f, c) => (f + c) % 2, (f) => f % 2, (f, c) => c % 3, (f, c) => (f + c) % 3,
  (f, c) => ((f >> 1) + Math.floor(c / 3)) % 2, (f, c) => ((f * c) % 2) + ((f * c) % 3),
  (f, c) => (((f * c) % 2) + ((f * c) % 3)) % 2, (f, c) => (((f + c) % 2) + ((f * c) % 3)) % 2,
];

/** Cuánto le costaría a una cámara: rachas largas, bloques lisos y desequilibrio de negros. */
function costo(m) {
  let s = 0, negros = 0;
  for (let i = 0; i < LADO; i++) {
    for (const de of [(k) => m[i][k], (k) => m[k][i]]) {
      let racha = 1;
      for (let k = 1; k <= LADO; k++) {
        if (k < LADO && de(k) === de(k - 1)) racha++;
        else { if (racha >= 5) s += racha - 2; racha = 1; }
      }
    }
    for (let k = 0; k < LADO; k++) {
      negros += m[i][k];
      if (i && k && m[i][k] === m[i - 1][k] && m[i][k] === m[i][k - 1] && m[i][k] === m[i - 1][k - 1]) s += 3;
    }
  }
  return s + Math.floor(Math.abs((negros * 100) / LADO ** 2 - 50) / 5) * 10;
}

/** @returns {number[][]} cuadros del código: 1 negro, 0 blanco (sin el margen blanco, que debe medir 4 cuadros) */
export function crearQr(texto) {
  const base = Array.from({ length: LADO }, () => new Array(LADO).fill(null));
  const fijar = (f, c, v) => { if (f >= 0 && c >= 0 && f < LADO && c < LADO) base[f][c] = v; };
  for (const [y, x] of [[0, 0], [0, LADO - 7], [LADO - 7, 0]]) {
    for (let i = -1; i <= 7; i++) for (let j = -1; j <= 7; j++) {
      const anillo = Math.max(Math.abs(i - 3), Math.abs(j - 3));
      fijar(y + i, x + j, Number(anillo !== 2 && anillo !== 4));
    }
  }
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) fijar(26 + i, 26 + j, Number(Math.max(Math.abs(i), Math.abs(j)) !== 1));
  for (let i = 8; i < LADO - 8; i++) { base[6][i] = base[i][6] = Number(i % 2 === 0); }
  // Lugar del formato (se llena después) y el cuadro que siempre es negro
  const formato = [];
  for (let i = 0; i < 15; i++) {
    const a = i < 6 ? [i, 8] : i < 8 ? [i + 1, 8] : i === 8 ? [8, 7] : [8, 14 - i];
    const b = i < 8 ? [8, LADO - 1 - i] : [LADO - 15 + i, 8];
    formato.push([a, b]);
    for (const [f, c] of [a, b]) base[f][c] = 0;
  }
  base[LADO - 8][8] = 1;

  const libre = base.map((f) => f.map((v) => v === null));
  const datos = codigos(texto);
  let k = 0;
  for (let col = LADO - 1, sube = true; col > 0; col -= 2, sube = !sube) {
    if (col === 6) col--;
    for (let i = 0; i < LADO; i++) {
      const f = sube ? LADO - 1 - i : i;
      for (const c of [col, col - 1]) if (libre[f][c]) { base[f][c] = ((datos[k >> 3] ?? 0) >> (7 - (k & 7))) & 1; k++; }
    }
  }

  const opciones = MASCARAS.map((mascara, n) => {
    const m = base.map((fila, f) => fila.map((v, c) => (libre[f][c] && mascara(f, c) === 0 ? 1 - v : v)));
    let r = n << 10; // corrección media = 00
    for (let i = 14; i >= 10; i--) if ((r >> i) & 1) r ^= 0x537 << (i - 10);
    const bits = ((n << 10) | r) ^ 0x5412;
    formato.forEach((par, i) => { for (const [f, c] of par) m[f][c] = (bits >> i) & 1; });
    return m;
  });
  return opciones.reduce((mejor, m) => (costo(m) < costo(mejor) ? m : mejor));
}
