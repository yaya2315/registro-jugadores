// Lee lo escrito a mano en la ficha de inscripción: nombre, equipo, fecha, edad y DUI.
//
// Aquí se prepara cada recorte (solo los trazos, sin el renglón impreso) y se le pasa al lector, que trabaja en
// un hilo aparte (letra-trabajador.js). Siempre puede equivocarse: la app lo dice junto a cada dato.

import { limpiar } from './lectura.js';
import { palabrasConBono, fechaConEdad } from './letra.js';
import { APELLIDOS, NOMBRES, NOMBRES_MUJER } from './nombres.js';

const LADO = 384; // tamaño de imagen que espera el modelo

/** Borra las manchas que no son letra: pedazos de texto impreso que asoman por arriba y restos del renglón. */
function quitarManchas(d, W, H) {
  const vista = new Uint8Array(W * H);
  const pila = [];
  for (let s = 0; s < W * H; s++) {
    if (vista[s] || d[s * 4] >= 170) continue;
    const puntos = [];
    let x0 = W, x1 = 0, y0 = H, y1 = 0;
    vista[s] = 1;
    pila.push(s);
    while (pila.length) {
      const i = pila.pop();
      puntos.push(i);
      const x = i % W, y = (i - x) / W;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let f = Math.max(0, y - 1); f <= Math.min(H - 1, y + 1); f++) for (let k = Math.max(0, x - 1); k <= Math.min(W - 1, x + 1); k++) {
        const v = f * W + k;
        if (!vista[v] && d[v * 4] < 170) { vista[v] = 1; pila.push(v); }
      }
    }
    const [ancho, alto] = [x1 - x0 + 1, y1 - y0 + 1];
    const impreso = y0 <= 1 && alto < H * 0.3;
    const renglon = y1 > H * 0.85 && alto < H * 0.1 && ancho > W * 0.07; // un guion es más corto
    const mota = puntos.length < 6;
    if (impreso || renglon || mota) for (const i of puntos) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255;
  }
}

/** Deja solo la tinta: fondo blanco, sin lo impreso y recortado a lo escrito. Devuelve null si no hay nada. */
export function prepararTrazos(canvas, { canal = 'rojo', aire = 0.18 } = {}) {
  const c = limpiar(canvas, { canal, radio: Math.round(canvas.height * 0.45) }); // la tinta azul es la más oscura en el canal rojo
  const W = c.width, H = c.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const tinta = (x, y) => y >= 0 && y < H && d[(y * W + x) * 4] < 150;
  // Renglón: tramo horizontal muy largo. Se borra salvo donde lo cruza una letra.
  for (let y = 0; y < H; y++) {
    let ini = -1, hueco = 0;
    for (let x = 0; x <= W; x++) {
      if (x < W && (tinta(x, y) || tinta(x, y - 1) || tinta(x, y + 1))) { if (ini < 0) ini = x; hueco = 0; continue; }
      if (ini < 0 || (++hueco <= 4 && x < W)) continue;
      if (x - ini > Math.max(H, W * (y > H * 0.8 ? 0.13 : 0.16))) {
        for (let j = ini; j < x; j++) for (const f of [y - 1, y, y + 1]) {
          if (f < 0 || f >= H || tinta(j, f - 4)) continue;
          const i = (f * W + j) * 4;
          d[i] = d[i + 1] = d[i + 2] = 255;
        }
      }
      ini = -1;
      hueco = 0;
    }
  }
  quitarManchas(d, W, H);
  // El papel queda gris con manchas suaves: se blanquea todo lo que no es trazo
  for (let i = 0; i < W * H * 4; i += 4) if (d[i] > 205) d[i] = d[i + 1] = d[i + 2] = 255;
  ctx.putImageData(img, 0, 0);
  const columnas = new Array(W).fill(0), renglones = new Array(H).fill(0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4] < 120) { columnas[x]++; renglones[y]++; }
  const minimo = Math.max(2, W * 0.006);
  let x0 = 0, x1 = W - 1, y0 = 0, y1 = H - 1;
  while (y0 < y1 && renglones[y0] < minimo) y0++;
  while (y1 > y0 && renglones[y1] < minimo) y1--;
  while (x0 < x1 && columnas[x0] < 2) x0++;
  while (x1 > x0 && columnas[x1] < 2) x1--;
  if (y1 - y0 < 8 || x1 - x0 < 8) return null;
  const m = Math.round((y1 - y0) * aire);
  [x0, y0, x1, y1] = [Math.max(0, x0 - m), Math.max(0, y0 - m), Math.min(W, x1 + m), Math.min(H, y1 + m)];
  const s = document.createElement('canvas');
  s.width = s.height = LADO;
  const sc = s.getContext('2d', { willReadFrequently: true });
  sc.imageSmoothingQuality = 'high';
  sc.drawImage(c, x0, y0, x1 - x0, y1 - y0, 0, 0, LADO, LADO);
  return s;
}

/** El nombre y la fecha, que son lo más difícil, se miran de dos formas; lo demás, de una, para tardar menos. */
const miradas = (c, k) => [{}, ...(['nombre', 'fecha'].includes(k) ? [{ canal: 'luz', aire: 0.34 }] : [])].map((op) => prepararTrazos(c, op)).filter(Boolean).map(aPixeles);

function aPixeles(canvas) {
  const { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, LADO, LADO);
  const n = LADO * LADO;
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) p[c * n + i] = data[i * 4 + c] / 127.5 - 1;
  return p;
}

let hilo = null;
let siguiente = 1;
const esperando = new Map();
let alBajar = () => {};

function pedir(tipo, datos = {}) {
  if (!hilo) {
    hilo = new Worker(new URL('./letra-trabajador.js', import.meta.url), { type: 'module' });
    hilo.onmessage = ({ data }) => {
      if ('bajando' in data) return alBajar(data.bajando);
      const e = esperando.get(data.id);
      esperando.delete(data.id);
      if (data.error) e.mal(new Error(data.error)); else e.ok(data.resultado);
    };
    hilo.onerror = (ev) => {
      hilo.terminate();
      hilo = null;
      for (const { mal } of esperando.values()) mal(new Error(ev.message || 'El lector de letra no pudo iniciar'));
      esperando.clear();
    };
  }
  const id = siguiente++;
  return new Promise((ok, mal) => { esperando.set(id, { ok, mal }); hilo.postMessage({ id, tipo, ...datos }, (datos.pixeles ?? []).map((p) => p.buffer)); });
}

async function aCanvas(src) {
  const i = new Image();
  i.src = src;
  await i.decode();
  const c = document.createElement('canvas');
  c.width = i.naturalWidth;
  c.height = i.naturalHeight;
  c.getContext('2d').drawImage(i, 0, 0);
  return c;
}

// Con menos que esto, lo elegido no se parece a lo escrito. Entre pocas opciones cerradas se exige menos.
const creible = (tipo) => (x) => x.puntos > (tipo === 'lista' ? -7.5 : -5.5);

/**
 * Lee los recortes de una ficha y va avisando lo que encuentra.
 * @param {{recortes: Record<string, string>}} ficha  lo que devuelve leerDocumento
 * @param {{jugadores: object[], equipos: string[], avisar: (dato: object, otras: Record<string, string[]>) => void, progreso: (texto: string, parte: number|null) => void, sigue: () => boolean}} o
 *   avisar: además de lo más probable recibe `otras`, lo que también podría decir · recibe { nombres, apellidos }, { fechaNacimiento }, { dui }, { edadEscrita } o { equipo } · sigue: false para dejar de leer
 */
export async function leerManuscrito({ recortes }, { jugadores = [], equipos = [], avisar, progreso = () => {}, sigue = () => true }) {
  alBajar = (parte) => progreso('Descargando el lector de letra a mano (solo la primera vez)…', parte);
  progreso('Preparando el lector de letra a mano…', null);
  await pedir('preparar');
  const tareas = ['dui', 'nombre', 'edad', 'fecha', 'equipo'].filter((k) => recortes[k] && (k !== 'equipo' || equipos.length));
  let edades = [];
  for (const [i, k] of tareas.entries()) {
    if (!sigue()) return;
    progreso('Leyendo la letra a mano… puedes seguir llenando mientras tanto.', i / tareas.length);
    const pixeles = miradas(await aCanvas(recortes[k]), k);
    if (!pixeles.length) continue;
    const listas = k === 'nombre' ? [palabrasConBono(NOMBRES, jugadores.map((p) => p.nombres), NOMBRES_MUJER), palabrasConBono(APELLIDOS, jugadores.map((p) => p.apellidos))] : k === 'equipo' ? [equipos.map((e) => [e, 0])] : null;
    let r = (await pedir(k === 'equipo' ? 'lista' : k, { pixeles, listas })).filter(creible(k === 'equipo' ? 'lista' : k));
    if (k === 'edad') { edades = r; if (r[0]?.p > 0.5) avisar({ edadEscrita: r[0].texto }, {}); continue; }
    if (k === 'fecha') r = fechaConEdad(r, edades);
    const mejor = r[0];
    if (!mejor || !sigue()) continue;
    const posibles = r.filter((x) => x.p > 0.02).map((x) => x.texto);
    const distintos = (lista) => [...new Set(lista)].slice(0, 4);
    if (k === 'nombre') {
      const [nombres, apellidos] = [0, 1].map((n) => distintos(posibles.map((t) => t.split('|')[n])));
      avisar({ nombres: nombres[0], apellidos: apellidos[0] }, { nombres: nombres.slice(1), apellidos: apellidos.slice(1) });
    } else {
      const campo = k === 'fecha' ? 'fechaNacimiento' : k;
      avisar({ [campo]: mejor.texto }, { [campo]: distintos(posibles).slice(1) });
    }
  }
}

/**
 * De quién es una ficha, entre los jugadores que ya existen: por el DUI escrito o por el nombre.
 * @returns {Promise<{dui: string, jugador: object|null}>}  jugador: el de nombre más parecido, si se parece de verdad
 */
export async function identificar({ recortes }, jugadores) {
  const leer = async (k, tipo, listas) => {
    const pixeles = recortes[k] ? miradas(await aCanvas(recortes[k]), k) : [];
    return pixeles.length ? (await pedir(tipo, { pixeles, listas })).filter(creible(tipo)) : [];
  };
  const dui = (await leer('dui', 'dui'))[0]?.texto ?? '';
  const nombres = new Map();
  for (const p of jugadores) { const n = `${p.nombres} ${p.apellidos}`.replace(/\s+/g, ' ').trim(); if (n) nombres.set(n, nombres.has(n) ? null : p); } // dos con el mismo nombre: no se adivina
  const r = nombres.size ? (await leer('nombre', 'lista', [[...nombres.keys()].map((n) => [n, 0])]))[0] : null;
  return { dui, jugador: r && r.p > 0.6 ? nombres.get(r.texto) : null };
}
