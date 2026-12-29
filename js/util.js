// Utilidades compartidas por la app, la impresión, el respaldo y la administración.

import { claveEquipo } from './reglas.js';
import { partirCoincidencia } from './validar.js';

export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

/** Crea un elemento: el('div', {class: 'x', text: 'hola', onclick: fn}, hijo1, hijo2). */
export function el(tag, props = {}, ...hijos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...hijos.flat().filter((h) => h != null && h !== false));
  return n;
}

/** Silueta para quien todavía no tiene foto. */
export function silueta() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 300 400');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'silueta');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', SILUETA);
  p.setAttribute('fill', 'currentColor');
  svg.append(p);
  return svg;
}
export const SILUETA = 'M150 84a74 84 0 1 1 0 168a74 84 0 1 1 0-168ZM14 400C14 316 70 280 150 280S286 316 286 400Z';

export const DOCS = { ficha: 'Ficha', dui: 'DUI', carnet: 'Carnet' };
export const LADOS = ['frente', 'reverso'];
/** Lados que se fotografían de cada documento: la ficha de inscripción es una sola hoja. */
export const ladosDe = (doc) => (doc === 'ficha' ? ['frente'] : LADOS);
export const CLAVES = Object.keys(DOCS).flatMap((d) => ladosDe(d).map((l) => `${d}_${l}`));
export const tituloFoto = (clave) => { const [d, l] = clave.split('_'); return ladosDe(d).length > 1 ? `${DOCS[d]} · ${l}` : DOCS[d]; };

export const fechaLegible = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

export function edad(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const hoy = new Date();
  let e = hoy.getFullYear() - y;
  if (hoy.getMonth() + 1 < m || (hoy.getMonth() + 1 === m && hoy.getDate() < d)) e--;
  return e >= 0 && e < 110 ? e : null;
}

export const nombreCompleto = (p) => [p.nombres, p.apellidos].filter(Boolean).join(' ');
export { claveEquipo };

/** ¿Dos registros tienen los mismos datos? (las fechas se comparan por su valor) */
export function iguales(a, b) {
  const claves = Object.keys(a);
  return claves.length === Object.keys(b).length && claves.every((k) => k in b && a[k]?.valueOf() === b[k]?.valueOf());
}

/** Fecha y hora corta: 18/11/2026, 10:05 p. m. */
export const fechaHora = (d) =>
  d ? d.toLocaleString('es-SV', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

/**
 * Fotos de documentos de un jugador, con las claves actuales (dui_frente, ...).
 * Los registros del formato anterior guardaban "frente" / "reverso" de un solo documento.
 * @returns {Promise<{fotos: Record<string,string>, deAntiguas: Set<string>}>}
 */
export async function leerFotosDe(api, p) {
  const antiguo = !!p.tipo;
  const crudo = await api.cargarFotos(p.id, { incluirAntiguas: antiguo });
  const fotos = {};
  const deAntiguas = new Set();
  for (const c of CLAVES) if (crudo[c]) fotos[c] = crudo[c];
  if (antiguo) {
    const doc = p.tipo === 'DUI' ? 'dui' : 'carnet';
    for (const l of LADOS) {
      const clave = `${doc}_${l}`;
      if (crudo[l] && !fotos[clave]) {
        fotos[clave] = crudo[l];
        deAntiguas.add(clave);
      }
    }
  }
  return { fotos, deAntiguas };
}

/** Ejecuta `tarea` sobre cada elemento con un máximo de `n` a la vez. */
export async function enParalelo(lista, n, tarea) {
  let siguiente = 0;
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => {
    while (siguiente < lista.length) { const i = siguiente++; await tarea(lista[i], i); }
  }));
}

/** Abre el menú de compartir del teléfono (WhatsApp, correo…) o, si no hay, copia el texto. */
export async function compartir(text, toast, copiado = 'Copiado. Pégalo en un mensaje.') {
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast(copiado); }
  } catch (e) {
    if (e.name !== 'AbortError') toast('No se pudo compartir.', true);
  }
}

export const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
/** Fecha de Firestore, Date o nada -> Date | null */
export const aFecha = (v) => v?.toDate?.() ?? (v instanceof Date ? v : null);

/** Datos de un jugador tal como se guardan (las fotos van aparte). */
const DATOS = ['nombres', 'apellidos', 'dui', 'carnet', 'fechaNacimiento', 'inscripcion', 'funcion', 'equipo', 'posicion', 'camiseta', 'telefono', 'notas'];
export const datosDe = (p) => Object.fromEntries(DATOS.map((k) => [k, p[k] ?? '']));
/** Marca que cambia cada vez que se guarda una foto nueva del jugador. */
export const versionFoto = () => Date.now().toString(36);

/** Botón trabajando: no se puede volver a tocar y se ve que algo pasa. */
export function ocupar(boton, si, texto = '') {
  boton.disabled = si;
  if (si) { boton.setAttribute('aria-busy', 'true'); if (texto) { boton.dataset.texto = boton.textContent; boton.textContent = texto; } }
  else { boton.removeAttribute('aria-busy'); if (boton.dataset.texto) { boton.textContent = boton.dataset.texto; delete boton.dataset.texto; } }
}

/** Texto con lo buscado marcado, para ver por qué salió en la lista. */
export const resaltar = (texto, buscado) => partirCoincidencia(texto, buscado).map(([t, si]) => (si ? el('mark', { text: t }) : t));
