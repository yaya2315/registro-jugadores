// Ficha de inscripción de papel: dónde está cada casilla y qué dicen los números escritos en ella.
// Es lógica pura (sin DOM), para poder probarla en Node.

import { duiCreible, formatearDUI, normalizar } from './parser.js';

const letras = (p) => normalizar(p.t).replace(/[^A-Z]/g, '');

/**
 * Busca las etiquetas impresas en lo que leyó el OCR.
 * @returns {Record<string, {x0, y0, x1, y1, letra}>}  letra: ancho de una letra, para medir la ficha
 */
export function etiquetasFicha(lineas) {
  const salida = {};
  const caja = (ps) => {
    const x0 = Math.min(...ps.map((p) => p.x0)), x1 = Math.max(...ps.map((p) => p.x1));
    return { x0, x1, y0: Math.min(...ps.map((p) => p.y0)), y1: Math.max(...ps.map((p) => p.y1)), letra: (x1 - x0) / (ps.reduce((n, p) => n + p.t.length + 1, -1) || 1) };
  };
  const poner = (k, ps) => { salida[k] ??= caja(ps); };
  for (const { palabras } of lineas) {
    const n = palabras.map(letras);
    /** Palabras desde `a` hasta `b`, si están las dos y en ese orden. */
    const tramo = (a, b) => { const i = n.findIndex((x) => a.test(x)), j = n.findIndex((x, k) => k >= i && b.test(x)); return i >= 0 && j >= i ? palabras.slice(i, j + 1) : null; };
    const dui = tramo(/^NUMERO$|^UMERO$/, /^DU[IL1]?$/); if (dui) poner('dui', dui);
    const fecha = tramo(/^FECH/, /^NACIMI/); if (fecha) poner('fecha', fecha);
    const equipo = tramo(/^N?OMBRE$/, /^EQUIPO$/); if (equipo) poner('equipo', equipo);
    const nombre = tramo(/^N?OMBRE$/, /^JUGADOR$/); if (nombre) poner('nombre', nombre);
    const anios = palabras.findIndex((_, i) => /^(ANOS|EDAD)$/.test(n[i])); if (anios >= 0 && (fecha || dui)) poner('edad', [palabras[anios]]);
    // Las dos casillas de la derecha: "JUGADOR" y "REPRESENTANTE" (sin "nombre completo del…" ni "firma del…")
    n.forEach((x, i) => {
      if (/^(DE|DEL|O|FIRMA)$/.test(n[i - 1] ?? '')) return;
      if (x === 'JUGADOR') poner('jugador', [palabras[i]]);
      if (x === 'REPRESENTANTE') poner('representante', [palabras[i]]);
    });
    const i = n.findIndex((x) => /^INSCRIPCI/.test(x));
    // Arriba dice "Solicitud de inscripción": la que lleva el número es la de más abajo
    if (i >= 0 && !n.some((x) => /^SOLICIT/.test(x)) && (!salida.inscripcion || palabras[i].y0 > salida.inscripcion.y0)) salida.inscripcion = caja([palabras[i]]);
  }
  return salida;
}

/** Zona donde se escribe cada dato: justo encima de su etiqueta (el número de inscripción, a la derecha). */
export function zonasFicha(e, ancho) {
  const z = {};
  const encima = (c, x0, x1, alto = 5) => { const a = Math.max(0, x0), y = Math.max(0, c.y0 - c.letra * alto); return { x: a, y, w: Math.min(ancho, x1) - a, h: c.y0 - y - c.letra * 0.1 }; };
  if (e.dui) z.dui = encima(e.dui, e.dui.x0 - e.dui.letra * 13, e.dui.x1 + e.dui.letra * 5);
  if (e.fecha) z.fecha = encima(e.fecha, e.fecha.x0 - e.fecha.letra * 4, e.fecha.x1 + e.fecha.letra * 2);
  if (e.edad) z.edad = encima(e.edad, e.edad.x0 - e.edad.letra * 6, e.edad.x1 + e.edad.letra * 6);
  else if (e.fecha && e.dui && e.dui.x0 > e.fecha.x1) {
    // La etiqueta "AÑOS" es diminuta y a veces no se lee: la casilla está entre la de la fecha y la del DUI
    const hueco = e.dui.x0 - e.fecha.x1;
    z.edad = encima(e.fecha, e.fecha.x1 + hueco * 0.12, e.fecha.x1 + hueco * 0.5);
  }
  if (e.nombre) z.nombre = encima(e.nombre, e.nombre.x0 - e.nombre.letra * 8, e.nombre.x1 + e.nombre.letra * 24, 6);
  if (e.equipo) z.equipo = encima(e.equipo, e.equipo.x0 - e.equipo.letra * 28, e.equipo.x1 + e.equipo.letra * 10, 6);
  if (e.inscripcion) {
    const c = e.inscripcion, h = c.y1 - c.y0;
    z.inscripcion = { x: c.x1 + c.letra * 7, y: c.y0 - h * 0.7, w: Math.min(ancho - c.x1 - c.letra * 7, c.letra * 26), h: h * 2.6 };
  }
  if (e.jugador && e.representante && Math.abs(e.jugador.y0 - e.representante.y0) < e.jugador.letra * 2) {
    z.jugador = encima(e.jugador, e.jugador.x0 - e.jugador.letra * 2, e.jugador.x1 + e.jugador.letra * 2, 4);
    z.representante = encima(e.representante, e.representante.x0, e.representante.x1, 4);
  }
  return z;
}

/** Números que puede ser lo escrito en la casilla del DUI (el 1 a mano se lee como barra). */
export function duisAMano(texto) {
  const salida = new Set();
  for (const s of [String(texto).replace(/\//g, '1'), String(texto).replace(/\//g, '')]) {
    const d = s.replace(/\D/g, '');
    for (let i = 0; i + 9 <= d.length; i++) if (duiCreible(d.slice(i, i + 9))) salida.add(d.slice(i, i + 9));
  }
  return [...salida];
}

/** Fecha día-mes-año escrita a mano, como AAAA-MM-DD, o ''. */
export function fechaAMano(texto) {
  const hoy = new Date().getFullYear();
  for (const m of String(texto).replace(/\s/g, '').matchAll(/(?<!\d)(\d{1,2})[-/.]+(\d{1,2})[-/.]+(\d{4}|\d{2})(?!\d)/g)) {
    const [d, mes] = [Number(m[1]), Number(m[2])];
    const a = m[3].length === 2 ? 1900 + Number(m[3]) : Number(m[3]);
    if (d >= 1 && d <= 31 && mes >= 1 && mes <= 12 && a >= 1930 && a <= hoy - 10) return `${a}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return '';
}

const masRepetido = (lista) => {
  const m = new Map();
  for (const x of lista) if (x) m.set(x, (m.get(x) ?? 0) + 1);
  const [valor = '', votos = 0] = [...m].sort((a, b) => b[1] - a[1])[0] ?? [];
  return { valor, votos };
};

/**
 * Datos de una ficha ya leída. Lo escrito a mano siempre queda marcado para compararlo con el recorte.
 * `lectura.mano` es lo que encontró el lector de letra a mano (manuscrita.js); manda sobre la primera lectura.
 * @returns {{nombres, apellidos, equipo, dui, fechaNacimiento, inscripcion, funcion, dudosos: string[]}}
 */
export function datosFicha(lectura) {
  const dui = masRepetido((lectura.dui ?? []).flatMap(duisAMano));
  const fecha = masRepetido((lectura.fecha ?? []).map(fechaAMano));
  const inscripcion = masRepetido((lectura.inscripcion ?? []).map((t) => t.replace(/\D/g, '')).filter((n) => n.length >= 1 && n.length <= 6));
  const { nombres = '', apellidos = '', equipo = '', ...mano } = lectura.mano ?? {};
  const salida = { nombres, apellidos, equipo, dui: mano.dui || (dui.valor ? formatearDUI(dui.valor) : ''), fechaNacimiento: mano.fechaNacimiento || fecha.valor };
  const dudosos = Object.keys(salida).filter((k) => salida[k]).map((k) => (k === 'dui' ? 'numero' : k));
  if (inscripcion.valor && inscripcion.votos < 2) dudosos.push('inscripcion');
  return { ...salida, inscripcion: inscripcion.valor, funcion: lectura.funcion || '', dudosos };
}
