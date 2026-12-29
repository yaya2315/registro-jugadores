// Reglas del torneo: código de cada jugador, estado (inscrito, de baja, sin equipo), edad mínima, cupo por
// equipo y qué le falta a cada ficha. Es lógica pura (sin DOM ni base de datos): la usan la app, los dos
// backends y las pruebas.

import { normalizar, validarDUI } from './parser.js';

export const claveEquipo = (e) => normalizar(String(e || '').trim());
export const mismoEquipo = (a, b) => claveEquipo(a) === claveEquipo(b);

/* ---------- Ajustes del torneo ---------- */

export const AJUSTES = {
  torneo: '', deporte: 'Papi Fútbol', categoria: '', lugar: '', temporada: '', autoriza: '',
  edadMinima: 33, cupo: 20, logo1: '', logo2: '', sello: '', firma: '',
};
export const IMAGENES_AJUSTES = ['logo1', 'logo2', 'sello', 'firma'];

/** Ajustes completos y con valores posibles, venga lo que venga de la base. */
export function ajustesSeguros(d) {
  const a = { ...AJUSTES };
  for (const [k, v] of Object.entries(d ?? {})) if (k in a && typeof v === typeof a[k]) a[k] = v;
  if (!(a.edadMinima >= 0 && a.edadMinima <= 99)) a.edadMinima = AJUSTES.edadMinima;
  if (!(a.cupo >= 1 && a.cupo <= 99)) a.cupo = AJUSTES.cupo;
  for (const k of IMAGENES_AJUSTES) if (!/^data:image\/(png|jpeg|webp);base64,/.test(a[k])) a[k] = '';
  return a;
}

/* ---------- Código del jugador: QC017 ---------- */

const PARTICULAS = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y', 'SAN', 'SANTA', 'VDA']);

/** Iniciales de los dos apellidos: Mejía Rivas -> MR. Con uno solo, la del primer nombre y la del apellido: Luis Solís -> LS. */
export function prefijoCodigo({ apellidos = '', nombres = '' } = {}) {
  const palabras = (s) => normalizar(s).replace(/[^A-Z\s]/g, ' ').split(/\s+/).filter(Boolean);
  const utiles = (s) => { const p = palabras(s); const u = p.filter((x) => !PARTICULAS.has(x)); return u.length ? u : p; };
  const [a, n] = [utiles(apellidos), utiles(nombres)];
  const [x, y] = a.length > 1 ? a : a.length ? [n[0], a[0]] : n;
  return `${x?.[0] ?? 'X'}${y?.[0] ?? 'X'}`;
}
export const armarCodigo = (prefijo, n) => `${prefijo}${String(n).padStart(3, '0')}`;

/** Primer número libre para ese prefijo, según los jugadores que se conocen. */
export const siguienteNumero = (jugadores, prefijo) =>
  1 + jugadores.reduce((n, p) => (p.codigo?.startsWith(prefijo) ? Math.max(n, Number(p.codigo.slice(2)) || 0) : n), 0);

/** "mr 32", "MR-032" y "MR032" son el mismo código. Devuelve '' si no parece un código. */
export function leerCodigo(texto) {
  const m = normalizar(texto).trim().match(/^([A-Z]{2})[\s-]?0*(\d{1,5})$/);
  return m && Number(m[2]) ? armarCodigo(m[1], Number(m[2])) : '';
}
/** Todos los códigos que hay en un texto pegado (lista, mensaje de WhatsApp…), sin repetir. */
export const codigosEn = (texto) =>
  [...new Set([...normalizar(texto).matchAll(/(?<![A-Z0-9])([A-Z]{2})-?0*(\d{1,5})(?![A-Z0-9])/g)].filter((m) => Number(m[2])).map((m) => armarCodigo(m[1], Number(m[2]))))];

/* ---------- Estado ---------- */

/** 'activo': inscrito en un equipo · 'baja': salió, pero sigue ligado a ese equipo · 'libre': sin equipo. */
export const estadoDe = (p) => (!claveEquipo(p?.equipo) ? 'libre' : p.estado === 'baja' ? 'baja' : 'activo');
export const ESTADOS = { activo: 'Inscrito', baja: 'De baja', libre: 'Sin equipo' };
/** Los representantes no juegan: no ocupan cupo ni tienen edad mínima. */
export const esJugador = (p) => p?.funcion !== 'representante';
export const tieneFoto = (p) => Boolean(p?.fotoV || p?.foto);

export const inscritos = (jugadores, equipo) => jugadores.filter((p) => estadoDe(p) === 'activo' && mismoEquipo(p.equipo, equipo));
export const ocupados = (jugadores, equipo) => inscritos(jugadores, equipo).filter(esJugador).length;

/**
 * Campos de equipo que se guardan junto con una ficha, según lo que había antes.
 * @returns {{equipo: string, estado: string, alta: boolean}}  alta: entra ahora a ese equipo
 */
export function transicion(previo, equipo) {
  const nuevo = String(equipo ?? '').trim();
  if (!nuevo) return { equipo: '', estado: '', alta: false };
  if (previo && estadoDe(previo) !== 'libre' && mismoEquipo(previo.equipo, nuevo)) return { equipo: nuevo, estado: estadoDe(previo), alta: false };
  return { equipo: nuevo, estado: 'activo', alta: true };
}

/* ---------- Edad ---------- */

/** Años cumplidos en una fecha (hoy si no se dice). */
export function edadEn(iso, dia = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return null;
  const [y, m, d] = iso.split('-').map(Number);
  let e = dia.getFullYear() - y;
  if (dia.getMonth() + 1 < m || (dia.getMonth() + 1 === m && dia.getDate() < d)) e--;
  return e >= 0 && e < 110 ? e : null;
}
/** Día en que cumple esos años, como dd/mm/aaaa. */
export const cumple = (iso, anios) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${Number(y) + anios}`; };

export function motivoEdad(p, ajustes, dia) {
  if (!esJugador(p) || !ajustes.edadMinima) return '';
  if (!p.fechaNacimiento) return 'Falta la fecha de nacimiento';
  const e = edadEn(p.fechaNacimiento, dia);
  if (e == null) return 'La fecha de nacimiento no es posible';
  return e < ajustes.edadMinima ? `Tiene ${e} años: cumple ${ajustes.edadMinima} el ${cumple(p.fechaNacimiento, ajustes.edadMinima)}` : '';
}

/**
 * Compara la fecha que se va a guardar con lo que se leyó en los documentos.
 * @param {{fechaDui?: string, fechaFicha?: string, edadFicha?: string}} leido
 * @returns {string[]}  lo que no cuadra, en frases para mostrar
 */
export function comprobarFecha(fecha, { fechaDui = '', fechaFicha = '', edadFicha = '' }, dia = new Date()) {
  const e = edadEn(fecha, dia);
  if (e == null) return [];
  const ver = (iso) => iso.split('-').reverse().join('/');
  const no = [];
  if (fechaDui && fechaDui !== fecha) no.push(`En el DUI se leyó ${ver(fechaDui)}.`);
  if (fechaFicha && fechaFicha !== fecha) no.push(`En la ficha se leyó ${ver(fechaFicha)}.`);
  // La ficha pudo llenarse antes: hoy puede tener hasta tres años más de los que dice
  const escrita = Number(edadFicha);
  if (escrita && (e < escrita || e > escrita + 3)) no.push(`La ficha dice ${escrita} años, y con esa fecha tendría ${e}.`);
  return no;
}

/* ---------- ¿Puede entrar a un equipo? ---------- */

/** Motivo por el que no se le puede inscribir en ese equipo, o '' si sí se puede. `sale`: jugador que deja su lugar. */
export function motivoNoEntra(p, equipo, { jugadores, ajustes, sale = null }) {
  const estado = estadoDe(p);
  if (estado === 'activo') return mismoEquipo(p.equipo, equipo) ? 'Ya está inscrito en este equipo' : `Ya está inscrito en ${p.equipo}`;
  if (estado === 'baja' && !mismoEquipo(p.equipo, equipo)) return `Salió de ${p.equipo}: solo puede volver a ese equipo, a menos que un administrador lo libere`;
  const edad = motivoEdad(p, ajustes);
  if (edad) return edad;
  if (esJugador(p) && ocupados(jugadores.filter((x) => x.id !== sale?.id), equipo) >= ajustes.cupo) return `El equipo ya tiene sus ${ajustes.cupo} jugadores`;
  return '';
}

/* ---------- Revisión: qué le falta o está mal ---------- */

export function problemas(p, ajustes) {
  const lista = [];
  if (esJugador(p)) {
    if (!tieneFoto(p)) lista.push('Falta la foto');
    else if (p.fotoNota) lista.push(p.fotoNota);
    const edad = motivoEdad(p, ajustes);
    if (edad) lista.push(edad);
  }
  if (!String(p.inscripcion ?? '').trim()) lista.push('Falta el N.º de inscripción'); // se registró sin su ficha
  if (!p.apellidos) lista.push('Faltan los apellidos');
  if (!p.dui) lista.push('Falta el DUI');
  else if (!validarDUI(p.dui)) lista.push('El número de DUI no es válido');
  return lista;
}

/* ---------- Carnets pendientes ---------- */

/** Resumen de lo que va impreso en el carnet. Si cambia, hay que imprimirlo otra vez. */
export function huellaCarnet(p, ajustes) {
  // 'v3': diseño con marcas. Al cambiar el diseño, los impresos con el anterior vuelven a quedar pendientes
  const texto = ['v3', p.codigo, p.nombres, p.apellidos, claveEquipo(p.equipo), p.fotoV || (p.foto || '').length, ajustes.torneo, ajustes.categoria, ajustes.temporada].join('|');
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 16777619) >>> 0;
  return h.toString(36);
}
export const carnetPendiente = (p, ajustes) => estadoDe(p) === 'activo' && esJugador(p) && p.carnetDe !== huellaCarnet(p, ajustes);
