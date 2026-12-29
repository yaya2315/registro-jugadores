// Saca la foto de la persona de una ficha, un DUI o un carnet, con su fondo y tal como es.
//
//   1. BlazeFace (MediaPipe) encuentra la cara.
//   2. Si es una foto de papel (pegada en la ficha o suelta), se buscan sus cuatro bordes (marco-foto.js), se
//      endereza y se recorta justo por ahí.
//   3. Si no tiene bordes, como la del DUI, se recorta un retrato 3:4 alrededor de la cara.
//
// Todo corre en el navegador: la foto no se envía a ningún servidor.
// Si no se puede cargar o no hay rostro, devuelve null y la app deja tomar la foto a mano.

import { buscarMarco, perspectiva } from './marco-foto.js';

const VERSION = '0.10.14';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODELOS = 'https://storage.googleapis.com/mediapipe-models';
const MODELO_ROSTRO = `${MODELOS}/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite`;


/* ------------------------------------------------------------------ */
/* Carga perezosa de los modelos                                       */
/* ------------------------------------------------------------------ */

let vision = null;
let detector = null;


function cargarVision() {
  vision ??= (async () => {
    const lib = await import(`${BASE}/vision_bundle.mjs`);
    const archivos = await lib.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    return { lib, archivos };
  })();
  vision.catch(() => { vision = null; }); // permite reintentar si falló la descarga
  return vision;
}

function obtenerDetector() {
  detector ??= (async () => {
    const { lib, archivos } = await cargarVision();
    return lib.FaceDetector.createFromOptions(archivos, {
      baseOptions: { modelAssetPath: MODELO_ROSTRO, delegate: 'CPU' },
      runningMode: 'IMAGE',
      minDetectionConfidence: 0.5,
    });
  })();
  detector.catch(() => { detector = null; });
  return detector;
}

/* ------------------------------------------------------------------ */
/* Búsqueda del rostro                                                 */
/* ------------------------------------------------------------------ */

/** Posiciones de ventanas de lado `lado` que cubren `total` con 50 % de solapamiento. */
function posiciones(total, lado) {
  if (lado >= total) return [0];
  const paso = lado / 2;
  const salida = [];
  for (let p = 0; p + lado < total; p += paso) salida.push(p);
  salida.push(total - lado);
  return salida;
}

/**
 * El modelo reduce cada imagen a 128 px, así que un rostro pequeño (como el de un DUI,
 * que ocupa ~15 % de la foto) se le ve mejor si se le pasan recortes cuadrados más chicos.
 * Se prueba la imagen completa y mosaicos a dos escalas.
 */
function zonasDeBusqueda(W, H) {
  const zonas = [{ x: 0, y: 0, w: W, h: H }];
  const lado0 = Math.min(W, H);
  for (const lado of [lado0, lado0 * 0.6]) {
    for (const y of posiciones(H, lado)) {
      for (const x of posiciones(W, lado)) zonas.push({ x, y, w: Math.min(lado, W), h: Math.min(lado, H) });
    }
  }
  return zonas;
}

/** Inclinación de la cara, en radianes, según la línea de los ojos (los dos primeros puntos del modelo). */
function inclinacion(puntos, { width, height }) {
  if (!puntos || puntos.length < 2) return 0;
  return Math.atan2((puntos[1].y - puntos[0].y) * height, (puntos[1].x - puntos[0].x) * width);
}

async function detectarRostros(det, canvas) {
  const W = canvas.width, H = canvas.height;
  const encontrados = [];
  const tmp = document.createElement('canvas');
  for (const z of zonasDeBusqueda(W, H)) {
    tmp.width = Math.round(z.w);
    tmp.height = Math.round(z.h);
    tmp.getContext('2d').drawImage(canvas, z.x, z.y, z.w, z.h, 0, 0, tmp.width, tmp.height);
    await new Promise((r) => setTimeout(r)); // deja respirar a la pantalla: si no, el teléfono no responde a los toques
    const { detections } = det.detect(tmp);
    for (const d of detections) {
      const b = d.boundingBox;
      encontrados.push({
        x: b.originX + z.x, y: b.originY + z.y, w: b.width, h: b.height,
        puntaje: d.categories?.[0]?.score ?? 0.5,
        angulo: inclinacion(d.keypoints, tmp),
      });
    }
  }
  return encontrados;
}

/**
 * Caja 3:4 alrededor de la cara. En un documento termina poco después de la barbilla, porque más abajo ya hay
 * texto impreso; en una foto de la persona entran también los hombros. (El detector va de las cejas a la barbilla.)
 */
function cajaRetrato(rostro, W, H, persona) {
  const cx = rostro.x + rostro.w / 2;
  const cy = rostro.y + rostro.h * (persona ? 0.55 : 0.39);
  let h = rostro.h * (persona ? 2.3 : 1.7);
  let w = (h * 3) / 4;
  const ajuste = Math.min(1, W / w, H / h);
  w *= ajuste;
  h *= ajuste;
  return { x: Math.min(Math.max(cx - w / 2, 0), W - w), y: Math.min(Math.max(cy - h / 2, 0), H - h), w, h };
}

/* ------------------------------------------------------------------ */
/* Foto de papel                                                       */
/* ------------------------------------------------------------------ */

const CARA = 110; // ancho de la cara, en puntos, en la imagen donde se buscan los bordes

/** Zona alrededor de la cara, girada `grados` y reducida. */
function zonaDeBusqueda(canvas, f, grados) {
  const e = CARA / f.w;
  const [W, H] = [CARA * 4, Math.round(f.h * e * 4.1)];
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  const cara = { x: W / 2 - CARA / 2, y: f.h * e * 1.45, w: CARA, h: f.h * e };
  const centro = { x: W / 2, y: cara.y + cara.h / 2 };
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, W, H);
  ctx.translate(centro.x, centro.y);
  ctx.rotate((-grados * Math.PI) / 180);
  ctx.scale(e, e);
  ctx.drawImage(canvas, -(f.x + f.w / 2), -(f.y + f.h / 2));
  return { datos: ctx.getImageData(0, 0, W, H).data, W, H, cara, centro, e };
}

/** Las cuatro esquinas de la foto donde está esa cara, o null si no se distinguen sus bordes. */
async function bordesDeFoto(canvas, f) {
  let mejor = null;
  const probar = async (grados) => {
    await new Promise((r) => setTimeout(r)); // deja respirar a la pantalla
    const z = zonaDeBusqueda(canvas, f, grados);
    const m = buscarMarco(z.datos, z.W, z.H, z.cara);
    if (m && (!mejor || m.puntaje > mejor.puntaje)) mejor = { ...m, grados, centro: z.centro, e: z.e };
  };
  for (let g = -9; g <= 9; g += 3) await probar(g);
  if (!mejor) return null;
  const base = mejor.grados;
  for (const g of [-1.5, -0.75, 0.75, 1.5]) await probar(base + g);
  // Las esquinas, de vuelta en medidas de `canvas`
  const r = (mejor.grados * Math.PI) / 180;
  return mejor.afinar().map(({ x, y }) => {
    const [u, v] = [(x - mejor.centro.x) / mejor.e, (y - mejor.centro.y) / mejor.e];
    return { x: f.x + f.w / 2 + u * Math.cos(r) - v * Math.sin(r), y: f.y + f.h / 2 + u * Math.sin(r) + v * Math.cos(r) };
  });
}

/** Foto derecha a partir de sus cuatro esquinas, aunque el papel esté torcido o visto de lado. */
function enderezar(canvas, q) {
  const lado = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const [w, h] = [(lado(q[0], q[1]) + lado(q[3], q[2])) / 2, (lado(q[0], q[3]) + lado(q[1], q[2])) / 2];
  const k = Math.min(1, ALTO_MAXIMO / h);
  const c = document.createElement('canvas');
  [c.width, c.height] = [Math.round(w * k), Math.round(h * k)];
  // Se reduce antes de leer punto por punto, para que no quede áspera
  const [ox, oy] = [Math.max(0, Math.min(...q.map((p) => p.x)) - 4), Math.max(0, Math.min(...q.map((p) => p.y)) - 4)];
  const [aw, ah] = [Math.min(canvas.width, Math.max(...q.map((p) => p.x)) + 4) - ox, Math.min(canvas.height, Math.max(...q.map((p) => p.y)) + 4) - oy];
  const o = document.createElement('canvas');
  [o.width, o.height] = [Math.round(aw * k), Math.round(ah * k)];
  const octx = o.getContext('2d', { willReadFrequently: true });
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(canvas, ox, oy, aw, ah, 0, 0, o.width, o.height);
  const { data: de } = octx.getImageData(0, 0, o.width, o.height);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(c.width, c.height);
  // Un poco hacia adentro, para que no quede una raya del papel o de la sombra
  const orilla = 0.02;
  const lugar = perspectiva(q, 1, 1);
  for (let y = 0, i = 0; y < c.height; y++) for (let x = 0; x < c.width; x++, i += 4) {
    const [px, py] = lugar(orilla + (1 - 2 * orilla) * ((x + 0.5) / c.width), orilla + (1 - 2 * orilla) * ((y + 0.5) / c.height));
    const sx = Math.min(o.width - 1.001, Math.max(0, (px - ox) * k - 0.5)), sy = Math.min(o.height - 1.001, Math.max(0, (py - oy) * k - 0.5));
    const [x0, y0] = [Math.floor(sx), Math.floor(sy)];
    const [fx, fy] = [sx - x0, sy - y0];
    const j = (y0 * o.width + x0) * 4, abajo = o.width * 4;
    for (let n = 0; n < 3; n++) img.data[i + n] = (de[j + n] * (1 - fx) + de[j + 4 + n] * fx) * (1 - fy) + (de[j + abajo + n] * (1 - fx) + de[j + abajo + 4 + n] * fx) * fy;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const ALTO_MAXIMO = 640;
/** Dibuja en un canvas nuevo de w × h puntos del original, sin agrandar. */
function lienzoFoto(w, h) {
  const k = Math.min(1, ALTO_MAXIMO / h);
  const c = document.createElement('canvas');
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(k, k);
  return { c, ctx };
}

/* ------------------------------------------------------------------ */
/* Resultado                                                           */
/* ------------------------------------------------------------------ */

/**
 * La cara principal de una foto, con su posición en fracciones de la imagen (0 a 1), o null.
 * @returns {Promise<{x: number, y: number, w: number, h: number, puntaje: number, angulo: number}|null>}
 */
export async function buscarRostro(canvas) {
  const det = await obtenerDetector();
  const W = canvas.width, H = canvas.height;
  const validos = (await detectarRostros(det, canvas)).filter((r) => r.w >= W * 0.03 && r.puntaje >= 0.6);
  if (!validos.length) return null;
  // Manda la confianza del modelo (un cuadro grande pero dudoso, como el traje o el escudo de la tarjeta,
  // no debe ganarle a una cara segura). Entre los casi igual de seguros, el más grande es el principal:
  // en un DUI también hay una imagen fantasma pequeña.
  const mejor = Math.max(...validos.map((r) => r.puntaje));
  const r = validos
    .filter((v) => v.puntaje >= mejor - 0.1)
    .sort((a, b) => b.w * b.h - a.w * a.h)[0];
  return { ...r, x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H };
}

/**
 * @param {HTMLCanvasElement} canvas  foto a color de un documento (o de una persona)
 * @param {{rostro?: object|null, grande?: HTMLCanvasElement, persona?: boolean, bordes?: boolean}} [o]
 *   rostro: la cara, si ya se buscó con buscarRostro en esta misma foto · grande: la misma foto con más detalle ·
 *   persona: no es un documento, sino la foto del jugador que alguien tomó o subió · bordes: false si la foto está
 *   impresa en la tarjeta, como en el DUI, y no hay papel que buscar
 * @returns {Promise<string|null>} la foto del jugador (JPEG, data URL), o null si no hay rostro
 */
export async function extraerRostro(canvas, { rostro = null, grande = canvas, persona = false, bordes = true } = {}) {
  const r = rostro ?? (await buscarRostro(canvas));
  if (!r) return null;
  const W = grande.width, H = grande.height;
  const f = { x: r.x * W, y: r.y * H, w: r.w * W, h: r.h * H };
  const listo = (c) => c.toDataURL('image/jpeg', 0.86);

  // Ya viene recortada, como una foto de carnet digital: se deja entera
  if (persona && r.h > 0.3 && W / H > 0.6 && W / H < 1.02) {
    const { c, ctx } = lienzoFoto(W, H);
    ctx.drawImage(grande, 0, 0);
    return listo(c);
  }
  const esquinas = bordes ? await bordesDeFoto(grande, f) : null;
  if (esquinas) return listo(enderezar(grande, esquinas));
  const caja = cajaRetrato(f, W, H, persona);
  const { c, ctx } = lienzoFoto(caja.w, caja.h);
  ctx.drawImage(grande, -caja.x, -caja.y);
  return listo(c);
}
