// Bordes de la foto de papel (pegada en la ficha, suelta o engrapada) alrededor de una cara.
// Es lógica pura: recibe los puntos de una imagen ya reducida, para poder probarla en Node.
//
// Un borde es una línea recta y larga donde el color de un lado es distinto al del otro. Una raya fina (un recuadro
// impreso, o la sombra de una foto tan blanca como el papel) vale mucho menos: a los dos lados hay lo mismo.

const PASO = 6; // puntos que se comparan a cada lado de la línea al buscar
const PASO_FINO = 2; // y al afinar, para dar con el lugar exacto

/** Copia aclarada: [rojo, verde, azul], cada uno en su lista. */
function separar(d, n, luz) {
  const s = [new Uint8ClampedArray(n), new Uint8ClampedArray(n), new Uint8ClampedArray(n)];
  for (let i = 0, j = 0; i < n; i++, j += 4) { s[0][i] = d[j] * luz; s[1][i] = d[j + 1] * luz; s[2][i] = d[j + 2] * luz; }
  return s;
}

/** Borra las rayas oscuras de menos de 5 puntos en la dirección `s` (1: a lo ancho, W: a lo alto). */
function sinRayas(a, s) {
  const n = a.length, b = a.slice(), c = a.slice();
  for (let i = 2 * s; i < n - 2 * s; i++) {
    let v = a[i], q = a[i - 2 * s];
    if (q > v) v = q;
    if ((q = a[i - s]) > v) v = q;
    if ((q = a[i + s]) > v) v = q;
    if ((q = a[i + 2 * s]) > v) v = q;
    b[i] = v;
  }
  for (let i = 2 * s; i < n - 2 * s; i++) {
    let v = b[i], q = b[i - 2 * s];
    if (q < v) v = q;
    if ((q = b[i - s]) < v) v = q;
    if ((q = b[i + s]) < v) v = q;
    if ((q = b[i + 2 * s]) < v) v = q;
    c[i] = v;
  }
  return c;
}

/** Qué tan distinto es el color a un lado y otro de cada punto, de 0 a 1. */
function diferencias(canales, W, H, vertical, paso = PASO, fuerte = 45) {
  const e = new Float32Array(W * H);
  const s = vertical ? 1 : W;
  const [largo, otros] = vertical ? [W, H] : [H, W];
  for (const a of canales) for (let o = 0; o < otros; o++) {
    const base = vertical ? o * W : o;
    // Dos franjas de `paso` puntos, separadas por 2, que avanzan juntas
    let antes = 0, despues = 0;
    for (let k = 0; k < paso; k++) { antes += a[base + k * s]; despues += a[base + (k + paso + 3) * s]; }
    for (let k = paso + 1; k < largo - paso - 3; k++) {
      e[base + k * s] += Math.abs(antes - despues);
      antes += a[base + (k - 1) * s] - a[base + (k - 1 - paso) * s];
      despues += a[base + (k + 2 + paso) * s] - a[base + (k + 2) * s];
    }
  }
  for (let i = 0; i < e.length; i++) e[i] = Math.min(1, e[i] / paso / fuerte);
  return e;
}

/** Cuánto apoya cada punto que ahí pase un borde: mucho si cambia el color, poco si solo hay una raya. */
function escalones(canales, W, H, vertical) {
  const e = diferencias(canales.map((a) => sinRayas(a, vertical ? 1 : W)), W, H, vertical);
  const rayas = diferencias(canales, W, H, vertical);
  for (let i = 0; i < e.length; i++) e[i] = e[i] > 0.14 ? 0.5 + 0.5 * e[i] : rayas[i] > 0.14 ? 0.3 : 0;
  return e;
}

/** Apoyo de una línea: qué parte de su largo tiene borde y con cuánta fuerza. */
function acumularLinea(e, W, H, vertical) {
  const s = new Float32Array((W + 1) * (H + 1));
  const A = W + 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = e[y * W + x];
    if (vertical) s[(y + 1) * A + x] = s[y * A + x] + p;
    else s[y * A + x + 1] = s[y * A + x] + p;
  }
  return vertical ? (x, a, b) => (s[b * A + x] - s[a * A + x]) / (b - a) : (y, a, b) => (s[y * A + b] - s[y * A + a]) / (b - a);
}

/**
 * El fondo de estas fotos es de un solo color. Dice, para cada posible borde, qué tan cierto es que el fondo llega
 * justo hasta ahí: por dentro sigue siendo el color de junto a la cabeza y por fuera ya es otro.
 * `franja(k)`: color medio de la línea k, a lo largo de donde solo hay fondo. `haciaAfuera`: 1 o -1.
 */
function fondoHasta(franja, junto, tope, haciaAfuera) {
  const mediana = (l) => l.sort((a, b) => a - b)[l.length >> 1];
  const color = (desde, hasta) => { const l = []; for (let k = desde; k <= hasta; k++) if (k >= 0 && k < tope) l.push(franja(k)); return l.length > 2 ? [0, 1, 2].map((c) => mediana(l.map((v) => v[c]))) : null; };
  const lejos = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const fondo = color(junto - 3, junto + 3);
  return (k) => {
    const [dentro, fuera] = [color(...[k - haciaAfuera * 3, k - haciaAfuera * 9].sort((a, b) => a - b)), color(...[k + haciaAfuera * 4, k + haciaAfuera * 11].sort((a, b) => a - b))];
    if (!fondo || !dentro || !fuera) return 0.3;
    const d = lejos(dentro, fondo);
    // Tiene que cambiar por fuera y, sobre todo, seguir igual por dentro: así no se toma el borde de la hoja
    return Math.max(0, Math.min(1, (lejos(fuera, fondo) - 1.3 * d) / 9)) * Math.max(0, Math.min(1, 1.5 - d / 8)) - Math.max(0, Math.min(0.6, (d - 10) / 20));
  };
}

const picos = (desde, hasta, valor, cuantos = 7) => {
  const l = [];
  for (let k = Math.max(0, Math.round(desde)); k <= hasta; k++) l.push([k, valor(k)]);
  const maximos = l.filter(([, v], i) => v > 0.15 && v >= (l[i - 1]?.[1] ?? 0) && v >= (l[i + 1]?.[1] ?? 0)).sort((a, b) => b[1] - a[1]);
  const salida = [];
  for (const m of maximos) if (salida.length < cuantos && salida.every((x) => Math.abs(x[0] - m[0]) > 3)) salida.push(m);
  return salida.map(([k]) => k);
};

const HOLGURA = 7;

/**
 * Acomoda un lado que ya se encontró: puede venir algo torcido por la perspectiva. Si hay dos bordes casi juntos
 * (otra foto o papel asomando por debajo), se queda con el de adentro.
 * @param {number} haciaDentro  1 o -1
 * @returns {{a: number, b: number, desde: number, hasta: number}}  posición del borde al principio y al final del lado
 */
function ajustarLado(e, W, H, vertical, donde, desde, hasta, haciaDentro) {
  const largo = hasta - desde;
  const MUESTRAS = 70;
  const apoyo = (a, b) => {
    let s = 0;
    for (let i = 0; i < MUESTRAS; i++) {
      const t = 0.04 + (0.92 * i) / (MUESTRAS - 1);
      const p = Math.round(a + (b - a) * t), q = Math.round(desde + largo * t);
      if (p >= 0 && p < (vertical ? W : H)) s += e[vertical ? q * W + p : p * W + q];
    }
    return s / MUESTRAS;
  };
  const lineas = [];
  for (let m = -HOLGURA; m <= HOLGURA; m++) for (let g = -14; g <= 14; g++) {
    const [a, b] = [donde + m - g / 2, donde + m + g / 2];
    lineas.push({ a, b, m: m * haciaDentro, s: apoyo(a, b) - Math.abs(g) * 0.0006 - Math.abs(m) * 0.001 });
  }
  const mejor = Math.max(...lineas.map((l) => l.s));
  const buenas = lineas.filter((l) => l.s > mejor * 0.88);
  const adentro = Math.max(...buenas.map((l) => l.m));
  const { a, b } = buenas.filter((l) => l.m >= adentro - 2).sort((x, y) => y.s - x.s)[0];
  return { a, b, desde, hasta };
}

/** Cruces de los cuatro lados. */
function esquinas(izq, arr, der, aba) {
  const cruce = (v, h) => {
    const [mv, mh] = [(v.b - v.a) / (v.hasta - v.desde), (h.b - h.a) / (h.hasta - h.desde)];
    // x = v.a + mv (y - v.desde) · y = h.a + mh (x - h.desde)
    const y = (h.a + mh * (v.a - mv * v.desde - h.desde)) / (1 - mh * mv);
    return { x: v.a + mv * (y - v.desde), y };
  };
  return [cruce(izq, arr), cruce(der, arr), cruce(der, aba), cruce(izq, aba)];
}

/**
 * Busca el rectángulo de la foto en una imagen ya enderezada con cierto ángulo.
 * @param {Uint8ClampedArray} d  RGBA
 * @param {{x: number, y: number, w: number, h: number}} cara  de las cejas a la barbilla
 * @returns {{puntaje: number, afinar: () => {x: number, y: number}[]}|null}  afinar: sus cuatro esquinas, desde arriba
 *   a la izquierda y como el reloj
 */
export function buscarMarco(d, W, H, cara) {
  const cx = cara.x + cara.w / 2;
  // Con poca luz las diferencias se achican: se aclara todo como si el papel fuera blanco
  const cuenta = new Uint32Array(256);
  for (let i = 1; i < d.length; i += 4) cuenta[d[i]]++;
  let claro = 255;
  for (let s = 0; claro > 40 && (s += cuenta[claro]) < W * H * 0.15; claro--);
  const luz = Math.min(5, 230 / claro);
  const canales = separar(d, W * H, luz);
  const ev = escalones(canales, W, H, true), eh = escalones(canales, W, H, false);
  const v = acumularLinea(ev, W, H, true);
  const h = acumularLinea(eh, W, H, false);
  const dentro = (n, tope) => Math.max(0, Math.min(tope, Math.round(n)));
  // Para la primera selección se mide donde seguro hay foto: a la altura de la cara y a los lados de la cabeza
  const [ya, yb] = [dentro(cara.y - cara.h * 0.25, H - 2), dentro(cara.y + cara.h * 1.1, H)];
  const [xa, xb] = [dentro(cx - cara.w * 0.75, W - 2), dentro(cx + cara.w * 0.75, W)];
  const izq = picos(cx - cara.w * 1.75, cx - cara.w * 0.62, (x) => v(x, ya, yb));
  const der = picos(cx + cara.w * 0.62, Math.min(W - 1, cx + cara.w * 1.75), (x) => v(x, ya, yb));
  const arr = picos(cara.y - cara.h * 1.3, cara.y - cara.h * 0.22, (y) => h(y, xa, xb));
  const aba = picos(cara.y + cara.h * 1.12, Math.min(H - 1, cara.y + cara.h * 2.4), (y) => h(y, xa, xb));
  // Color medio de cada columna a la altura de la cabeza, y de cada renglón a los dos lados de ella
  const media = (x0, x1, y0, y1) => { const s = [0, 0, 0]; let n = 0; for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x++) { const i = y * W + x; for (let c = 0; c < 3; c++) s[c] += canales[c][i]; n++; } return s.map((v) => v / (n || 1)); };
  const [ca, cb] = [dentro(cara.y - cara.h * 0.2, H - 2), dentro(cara.y + cara.h * 0.75, H)];
  const columnas = Array.from({ length: W }, (_, x) => media(x, x + 1, ca, cb));
  const lado = Math.round(cara.w * 0.7);
  const fi = fondoHasta((x) => columnas[x], Math.round(cx - lado), W, -1), fd = fondoHasta((x) => columnas[x], Math.round(cx + lado), W, 1);
  const renglones = [-1, 1].map((s) => { const x = dentro(cx + s * lado - 5, W - 11); return Array.from({ length: H }, (_, y) => media(x, x + 10, y, y + 1)); });
  const fa = renglones.map((r) => fondoHasta((y) => r[y], Math.round(cara.y + cara.h * 0.1), H, -1));
  const memo = (f) => { const m = new Map(); return (k) => { if (!m.has(k)) m.set(k, f(k)); return m.get(k); }; };
  const [ci, cd, cArriba] = [memo(fi), memo(fd), memo((y) => (fa[0](y) + fa[1](y)) / 2)];

  /** Qué parte de lo que queda justo afuera de un lado es del mismo color: afuera hay papel, no pelo ni ropa. */
  const parejo = (vertical, k, a, b, haciaAfuera) => {
    const tomadas = [];
    for (const lejos of [5, 9]) {
      const p = Math.round(k + haciaAfuera * lejos);
      if (p < 0 || p >= (vertical ? W : H)) continue;
      for (let i = 1; i < 24; i++) { const q = Math.round(a + ((b - a) * i) / 24); const n = vertical ? q * W + p : p * W + q; tomadas.push([canales[0][n], canales[1][n], canales[2][n]]); }
    }
    if (!tomadas.length) return 1;
    const centro = [0, 1, 2].map((c) => tomadas.map((t) => t[c]).sort((x, y) => x - y)[tomadas.length >> 1]);
    return tomadas.filter((t) => Math.abs(t[0] - centro[0]) + Math.abs(t[1] - centro[1]) + Math.abs(t[2] - centro[2]) < 75).length / tomadas.length;
  };

  let mejor = null;
  for (const x0 of izq) for (const x1 of der) {
    const w = x1 - x0;
    const descentrada = Math.abs((x0 + x1) / 2 - cx) / w;
    if (descentrada > 0.2) continue;
    for (const y0 of arr) for (const y1 of aba) {
      const forma = w / (y1 - y0);
      if (forma < 0.62 || forma > 1.02) continue;
      const lados = [v(x0, y0, y1), v(x1, y0, y1), h(y0, x0, x1), h(y1, x0, x1)];
      const peor = Math.min(...lados);
      if (peor < 0.22) continue;
      const fondo = (ci(x0) + cd(x1) + cArriba(y0)) / 3;
      let puntaje = lados.reduce((a, b) => a + b, 0) / 4 + peor * 0.4 + fondo * 1.2 - descentrada * 0.6 - Math.abs(forma - 0.8) * 0.8;
      if (mejor && puntaje <= mejor.puntaje) continue;
      for (const u of [parejo(false, y0, x0, x1, -1), parejo(false, y1, x0, x1, 1), parejo(true, x0, y0, y1, -1), parejo(true, x1, y0, y1, 1)]) puntaje -= Math.max(0, 0.8 - u) * 2;
      if (!mejor || puntaje > mejor.puntaje) mejor = { x0, y0, x1, y1, puntaje };
    }
  }
  if (!mejor || mejor.puntaje <= 0.6) return null;
  const { x0, y0, x1, y1 } = mejor;
  return {
    puntaje: mejor.puntaje,
    afinar: () => {
      const fino = (vertical) => diferencias(canales.map((a) => sinRayas(a, vertical ? 1 : W)), W, H, vertical, PASO_FINO, 120);
      const [ev, eh] = [fino(true), fino(false)];
      return esquinas(
        ajustarLado(ev, W, H, true, x0, y0, y1, 1), ajustarLado(eh, W, H, false, y0, x0, x1, 1),
        ajustarLado(ev, W, H, true, x1, y0, y1, -1), ajustarLado(eh, W, H, false, y1, x0, x1, -1),
      );
    },
  };
}

/**
 * Transformación que lleva el rectángulo w × h a esas cuatro esquinas.
 * @returns {(x: number, y: number) => [number, number]}
 */
export function perspectiva([a, b, c, d], w, h) {
  const [dx1, dx2, dx3] = [b.x - c.x, d.x - c.x, a.x - b.x + c.x - d.x];
  const [dy1, dy2, dy3] = [b.y - c.y, d.y - c.y, a.y - b.y + c.y - d.y];
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / den, k = (dx1 * dy3 - dx3 * dy1) / den;
  return (x, y) => {
    const [u, v] = [x / w, y / h];
    const z = g * u + k * v + 1;
    return [((b.x - a.x + g * b.x) * u + (d.x - a.x + k * d.x) * v + a.x) / z, ((b.y - a.y + g * b.y) * u + (d.y - a.y + k * d.y) * v + a.y) / z];
  };
}
