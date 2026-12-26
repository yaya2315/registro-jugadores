// Lee un DUI o carnet a partir de su foto.
//
// En vez de leer la foto entera de una vez, usa la cara impresa como referencia: dice hacia dónde está
// derecho el documento, cuánto está inclinado y a qué escala. En el DUI el número va siempre debajo de la
// foto y los datos a su derecha, así que cada zona se recorta de la foto original, se amplía, se le quita
// el fondo de diseño y se lee aparte. Cada dato se lee varias veces y gana el que coincide.
//
// Medidas "en caras": 1 = el ancho del cuadro de la cara, con el origen en su centro.

import { duiCreible, fechasExactas, lineasDe, masVotado, numerosDUI } from './parser.js';
import { reconocer } from './ocr.js';
import { buscarRostro } from './rostro.js';

const ZONA_NUMERO = { x: -1.7, y: 0.85, w: 3.5, h: 1.35 };
const ZONA_DATOS = { x: 0.72, y: -2.0, w: 4.0, h: 4.0 };
const ZONA_FECHA = { x: 0.85, y: 0.45, w: 1.9, h: 0.62 };
const ZONA_TARJETA = { x: -1.9, y: -2.4, w: 6.8, h: 4.9 };

/* ---------- Imagen ---------- */

function lienzo(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Foto girada en múltiplos de 90°. */
export function girar(canvas, grados) {
  const g = ((grados % 360) + 360) % 360;
  if (!g) return canvas;
  const c = g % 180 ? lienzo(canvas.height, canvas.width) : lienzo(canvas.width, canvas.height);
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((g * Math.PI) / 180);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return c;
}

/** Recorta una zona (en caras) ya derecha, con `px` pixeles por cara. */
function recortar(foto, marco, zona, px) {
  const c = lienzo(zona.w * px, zona.h * px);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  const s = px / marco.lado;
  ctx.translate(-zona.x * px, -zona.y * px);
  ctx.rotate(-marco.angulo);
  ctx.scale(s, s);
  ctx.drawImage(foto, -marco.cx, -marco.cy);
  return c;
}

/** Suma acumulada, para promediar cualquier rectángulo al instante. */
function integral(v, w, h) {
  const s = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let fila = 0;
    for (let x = 0; x < w; x++) {
      fila += v[y * w + x];
      s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + fila;
    }
  }
  return (x, y, r) => {
    const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(w, x + r + 1), y1 = Math.min(h, y + r + 1);
    return (s[y1 * (w + 1) + x1] - s[y0 * (w + 1) + x1] - s[y1 * (w + 1) + x0] + s[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
  };
}

/**
 * Deja texto oscuro sobre fondo blanco parejo: quita sombras, reflejos suaves y el diseño de color.
 * canal 'max': el más claro de rojo, verde y azul. El texto es negro en los tres; el dibujo azul y el
 * holograma no, así que casi desaparecen.
 */
function limpiar(canvas, { canal = 'max', binario = false, radio = 40 } = {}) {
  const w = canvas.width, h = canvas.height;
  const { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h);
  const v = new Float32Array(w * h);
  for (let i = 0, j = 0; i < v.length; i++, j += 4) {
    v[i] = canal === 'max' ? Math.max(data[j], data[j + 1], data[j + 2]) : 0.3 * data[j] + 0.59 * data[j + 1] + 0.11 * data[j + 2];
  }
  const media = integral(v, w, h);
  const r = new Float32Array(v.length);
  const histo = new Uint32Array(301);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      r[i] = Math.min(3, v[i] / (media(x, y, radio) + 1));
      histo[Math.round(r[i] * 100)]++;
    }
  }
  const percentil = (p) => {
    let n = 0;
    for (let i = 0; i <= 300; i++) if ((n += histo[i]) >= p * v.length) return i / 100;
    return 3;
  };
  const oscuro = percentil(0.015), claro = Math.max(percentil(0.6), oscuro + 0.15);
  const fino = binario ? integral(r, w, h) : null;
  const c = lienzo(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const img = ctx.createImageData(w, h);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const g = binario
        ? (r[i] < Math.min(fino(x, y, Math.round(radio / 2)) * 0.86, oscuro + (claro - oscuro) * 0.62) ? 0 : 255)
        : Math.max(0, Math.min(255, ((r[i] - oscuro) / (claro - oscuro)) * 255));
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = g;
      img.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Inclinación de los renglones, en radianes: el ángulo en que se separan mejor unos de otros. */
function inclinacionTexto(limpia, maximo = 12) {
  const e = Math.min(1, 520 / limpia.width);
  const c = lienzo(limpia.width * e, limpia.height * e);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(limpia, 0, 0, c.width, c.height);
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  const puntos = [];
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const o = 255 - data[(y * c.width + x) * 4];
    if (o > 90) puntos.push(x, y, o);
  }
  if (puntos.length < 900) return 0;
  const nota = (grados) => {
    const t = Math.tan((grados * Math.PI) / 180);
    const margen = Math.ceil(Math.abs(t) * c.width) + 2;
    const filas = new Float64Array(c.height + 2 * margen);
    for (let i = 0; i < puntos.length; i += 3) filas[Math.round(puntos[i + 1] - puntos[i] * t) + margen] += puntos[i + 2];
    let s = 0;
    for (let i = 1; i < filas.length; i++) s += (filas[i] - filas[i - 1]) ** 2;
    return s;
  };
  let mejor = 0, max = -1;
  const probar = (g) => { const n = nota(g); if (n > max) { max = n; mejor = g; } };
  for (let g = -maximo; g <= maximo; g += 1) probar(g);
  const centro = mejor;
  for (let g = centro - 0.8; g <= centro + 0.8; g += 0.2) probar(g);
  return (mejor * Math.PI) / 180;
}

/* ---------- Orientación ---------- */

/** Busca la cara probando los cuatro giros. @returns {{giro: number, rostro: object|null}} */
async function orientar(color) {
  const chica = lienzo(color.width * Math.min(1, 1100 / Math.max(color.width, color.height)), color.height * Math.min(1, 1100 / Math.max(color.width, color.height)));
  chica.getContext('2d').drawImage(color, 0, 0, chica.width, chica.height);
  let mejor = { giro: 0, rostro: null };
  for (const giro of [0, 90, 270, 180]) {
    const r = await buscarRostro(girar(chica, giro));
    // Una cara de cabeza no cuenta: los ojos tienen que quedar casi a nivel y arriba de la boca
    if (!r || Math.abs(r.angulo) > 0.6) continue;
    if (!mejor.rostro || r.puntaje > mejor.rostro.puntaje) mejor = { giro, rostro: r };
    if (r.puntaje > (giro ? 0.85 : 0.78)) break;
  }
  return mejor;
}

/* ---------- Lectura por zonas ---------- */

const PX_NUMERO = 230;
const PX_DATOS = 290;

async function leerNumero(foto, marco) {
  const votos = new Map();
  const sumar = (texto, peso = 1) => { for (const n of new Set(numerosDUI(texto))) votos.set(n, (votos.get(n) ?? 0) + peso); };
  const seguro = () => [...votos].some(([n, v]) => v >= 2 && duiCreible(n));
  const intentos = [
    [ZONA_NUMERO, PX_NUMERO, { }, '6'],
    [ZONA_NUMERO, PX_NUMERO * 0.75, { canal: 'luz' }, '11'],
    [ZONA_NUMERO, PX_NUMERO, { binario: true }, '6'],
    [ZONA_NUMERO, PX_NUMERO * 1.35, { }, '11'],
    [ZONA_TARJETA, 270, { }, '11'], // por si el número está en otra parte (DUI anterior)
    [ZONA_TARJETA, 330, { binario: true }, '11'],
  ];
  for (const [zona, px, op, modo] of intentos) {
    const img = limpiar(recortar(foto, marco, zona, px), { radio: Math.round(px * 0.22), ...op });
    sumar((await reconocer(img, { modo, letras: '0123456789-' })).texto);
    if (seguro()) break;
  }
  return votos;
}

async function leerFecha(foto, marco, zona) {
  const votos = [];
  for (const [px, op, modo] of [[300, {}, '6'], [230, { canal: 'luz' }, '11'], [300, { binario: true }, '6'], [400, {}, '11']]) {
    const img = limpiar(recortar(foto, marco, zona, px), { radio: Math.round(px * 0.2), ...op });
    const f = fechasExactas((await reconocer(img, { modo, letras: '0123456789/-' })).texto);
    if (f.length) votos.push(f[0]);
    if (votos.some((x, i) => votos.indexOf(x) !== i)) break;
  }
  return votos;
}

/** Zona justo debajo de "Fecha de nacimiento", si se leyó esa etiqueta. */
function zonaFecha(pasadas) {
  for (const { lineas, aCaras } of pasadas) {
    for (const l of lineas) {
      if (!/FECH|DATE/.test(l.texto.toUpperCase()) || !/NACI|BIRT/.test(l.texto.toUpperCase())) continue;
      const a = aCaras(l.x0, l.y0), b = aCaras(l.x1, l.y1);
      return { x: a.x - 0.12, y: b.y - 0.02, w: 1.7, h: 0.34 };
    }
  }
  return null;
}

async function leerDuiFrente(foto, marco, avisar) {
  const pasadas = [];
  const leer = async (zona, px, op, modo) => {
    const img = limpiar(recortar(foto, marco, zona, px), { radio: Math.round(px * 0.2), ...op });
    const r = await reconocer(img, { modo });
    pasadas.push({ ...r, aCaras: (x, y) => ({ x: zona.x + x / px, y: zona.y + y / px }) });
    return r;
  };

  avisar('texto', 0.15);
  // Los renglones dan una inclinación más exacta que los ojos
  marco.angulo += inclinacionTexto(limpiar(recortar(foto, marco, ZONA_DATOS, 160), { radio: 32 }));
  await leer(ZONA_DATOS, PX_DATOS, {}, '6');
  avisar('texto', 0.4);
  await leer(ZONA_DATOS, PX_DATOS * 0.8, { canal: 'luz' }, '4');
  avisar('texto', 0.6);
  if (!coinciden(pasadas)) {
    await leer(ZONA_DATOS, PX_DATOS, { binario: true }, '6');
    if (!coinciden(pasadas)) await leer(ZONA_DATOS, PX_DATOS * 1.3, {}, '11');
  }

  avisar('numeros', 0.7);
  const numeros = await leerNumero(foto, marco);
  avisar('numeros', 0.9);
  const zona = zonaFecha(pasadas);
  let fechas = await leerFecha(foto, marco, zona ?? ZONA_FECHA);
  if (!fechas.length && zona) fechas = await leerFecha(foto, marco, ZONA_FECHA);
  return { pasadas, numeros, fechas };
}

/** ¿Dos lecturas dan los mismos nombres y apellidos? */
function coinciden(pasadas) {
  const campos = pasadas.map((p) => lineasDe.campos(p.lineas));
  return ['apellidos', 'nombres'].every((k) => masVotado(campos.map((c) => c[k])).seguro);
}

/** Reverso, carnets y documentos sin cara: se lee la foto completa, ya derecha. */
async function leerCompleto(foto, conCara, avisar) {
  const preparar = (giro) => {
    const g = girar(foto, giro);
    const e = Math.min(1, 2300 / Math.max(g.width, g.height));
    const marco = { cx: g.width / 2, cy: g.height / 2, lado: 1 / e, angulo: 0 };
    const zona = { x: (-g.width * e) / 2, y: (-g.height * e) / 2, w: g.width * e, h: g.height * e };
    marco.angulo = inclinacionTexto(limpiar(recortar(g, marco, zona, 1), { radio: 45 }));
    return { recorte: recortar(g, marco, zona, 1), giro };
  };
  const nota = (r) => r.lineas.flatMap((l) => l.palabras).filter((p) => p.conf > 70 && p.t.length > 2).length;

  let doc = preparar(0);
  let r = await reconocer(limpiar(doc.recorte, { radio: 45 }), { modo: '3' });
  avisar('texto', 0.4);
  if (!conCara && nota(r) < 6) {
    // Casi no se entiende: puede estar de lado o al revés
    for (const giro of [90, 270, 180]) {
      const otro = preparar(giro);
      const r2 = await reconocer(limpiar(otro.recorte, { radio: 45 }), { modo: '3' });
      if (nota(r2) > nota(r)) { doc = otro; r = r2; }
      if (nota(r) >= 12) break;
    }
  }
  const pasadas = [r];
  avisar('texto', 0.6);
  pasadas.push(await reconocer(limpiar(doc.recorte, { canal: 'luz', radio: 45 }), { modo: '11' }));
  avisar('numeros', 0.8);
  const numeros = new Map();
  const digitos = await reconocer(limpiar(doc.recorte, { radio: 45 }), { modo: '11', letras: '0123456789-' });
  for (const t of [digitos.texto, ...pasadas.map((p) => p.texto)]) for (const n of new Set(numerosDUI(t))) numeros.set(n, (numeros.get(n) ?? 0) + 1);
  return { pasadas, numeros, fechas: [], giro: doc.giro };
}

/**
 * @param {{colorCanvas: HTMLCanvasElement, grande: HTMLCanvasElement}} foto  salida de procesarFoto
 * @param {'dui'|'carnet'} doc
 * @param {'frente'|'reverso'} lado
 * @param {(fase: 'texto'|'numeros', progreso: number|null) => void} avisar
 * @returns {Promise<{lectura: object, giro: number, rostro: object|null}>}
 *   lectura: datos simples para parsearLecturas · giro: cuánto hay que girar la foto para verla derecha ·
 *   rostro: la cara encontrada en colorCanvas ya girado
 */
export async function leerDocumento({ colorCanvas, grande }, doc, lado, avisar = () => {}) {
  avisar('texto', null);
  let giro = 0, rostro = null;
  if (lado === 'frente') {
    try {
      ({ giro, rostro } = await orientar(colorCanvas));
    } catch (e) {
      console.warn('Rostro:', e); // sin el detector se sigue con la lectura completa
    }
  }
  const foto = girar(grande, giro);
  let r;
  if (rostro && doc === 'dui') {
    // `rostro` viene en fracciones de la foto
    const marco = { cx: (rostro.x + rostro.w / 2) * foto.width, cy: (rostro.y + rostro.h / 2) * foto.height, lado: rostro.w * foto.width, angulo: rostro.angulo };
    r = await leerDuiFrente(foto, marco, avisar);
  }
  if (!r || (!r.numeros.size && !lineasDe.hayDatos(r.pasadas))) {
    const completo = await leerCompleto(foto, !!rostro, avisar);
    giro += completo.giro;
    r = r ? { pasadas: [...r.pasadas, ...completo.pasadas], numeros: completo.numeros, fechas: r.fechas } : completo;
  }
  return {
    lectura: {
      v: 2,
      pasadas: r.pasadas.map(({ texto, lineas }) => ({ texto, lineas })),
      numeros: [...r.numeros],
      fechas: r.fechas,
    },
    giro: giro % 360,
    rostro,
  };
}
