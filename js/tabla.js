// Lee tablas de Excel (.xlsx), CSV o celdas pegadas, y las convierte en jugadores.
// Es lógica pura (sin pantalla), para poder probarla en Node.

import { claveDocumento, formatearDUI, normalizar, validarDUI } from './parser.js';
import { armarCodigo, claveEquipo, leerCodigo, motivoEdad, motivoNoEntra, prefijoCodigo, siguienteNumero } from './reglas.js';

/* ---------- Archivos ---------- */

/** Texto separado por comas, punto y coma o tabulaciones (se detecta), con comillas. */
export function leerCsv(texto) {
  const t = texto.replace(/^\uFEFF/, '');
  const primera = t.slice(0, t.search(/[\r\n]|$/));
  const sep = ['\t', ';', ','].map((s) => [s, primera.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const filas = [];
  let fila = [], celda = '', dentro = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (dentro) {
      if (c !== '"') celda += c;
      else if (t[i + 1] === '"') { celda += '"'; i++; } else dentro = false;
    } else if (c === '"' && !celda.trim()) { dentro = true; celda = ''; }
    else if (c === sep) { fila.push(celda.trim()); celda = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      fila.push(celda.trim()); filas.push(fila); fila = []; celda = '';
    } else celda += c;
  }
  if (celda || fila.length) { fila.push(celda.trim()); filas.push(fila); }
  return filas.filter((f) => f.some(Boolean));
}

async function inflar(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
}

/** Archivos de texto dentro de un ZIP (un .xlsx lo es). @returns {Promise<(nombre: string) => Promise<string>>} */
async function abrirZip(datos) {
  const v = new DataView(datos.buffer, datos.byteOffset, datos.byteLength);
  let fin = datos.length - 22;
  while (fin >= 0 && v.getUint32(fin, true) !== 0x06054b50) fin--;
  if (fin < 0) throw new Error('El archivo no es un Excel válido');
  const entradas = new Map();
  let p = v.getUint32(fin + 16, true);
  for (let i = v.getUint16(fin + 10, true); i > 0; i--) {
    const [metodo, largo, n, extra, com, inicio] = [v.getUint16(p + 10, true), v.getUint32(p + 20, true), v.getUint16(p + 28, true), v.getUint16(p + 30, true), v.getUint16(p + 32, true), v.getUint32(p + 42, true)];
    entradas.set(new TextDecoder().decode(datos.subarray(p + 46, p + 46 + n)), { metodo, largo, inicio });
    p += 46 + n + extra + com;
  }
  return async (nombre) => {
    const e = entradas.get(nombre);
    if (!e) return '';
    const d = e.inicio + 30 + v.getUint16(e.inicio + 26, true) + v.getUint16(e.inicio + 28, true);
    const crudo = datos.subarray(d, d + e.largo);
    return new TextDecoder().decode(e.metodo ? await inflar(crudo) : crudo);
  };
}

const entidades = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[e] ?? m));
const textoDe = (xml) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => entidades(m[1])).join('');
const columnaDe = (ref) => [...ref.match(/^[A-Z]+/)[0]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** Primera hoja con datos de un .xlsx. Las fechas salen como el número que guarda Excel. */
export async function leerXlsx(datos) {
  const leer = await abrirZip(datos);
  const comunes = [...(await leer('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => textoDe(m[1] ?? ''));
  for (let h = 1; h <= 20; h++) {
    const xml = await leer(`xl/worksheets/sheet${h}.xml`);
    if (!xml) continue;
    const filas = [];
    for (const [, dentro] of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const fila = [];
      for (const [, attrs, cuerpo = ''] of (dentro ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1];
        const tipo = attrs.match(/\bt="(\w+)"/)?.[1];
        const v = entidades(cuerpo.match(/<v[^>]*>([\s\S]*?)<\/v>/)?.[1] ?? '');
        fila[ref ? columnaDe(ref) : fila.length] = (tipo === 's' ? comunes[Number(v)] ?? '' : tipo === 'inlineStr' ? textoDe(cuerpo) : v).trim();
      }
      const llena = Array.from(fila, (c) => c ?? '');
      if (llena.some(Boolean)) filas.push(llena);
    }
    if (filas.length > 1) return filas;
  }
  return [];
}

/* ---------- Columnas ---------- */

/** [campo, título en pantalla, cómo suele llamarse la columna]. El orden importa: gana el primero que coincide. */
export const COLUMNAS = [
  ['registro', 'Fecha de registro (da el orden de los códigos)', /FECHA.*(REG|INGRES|CREA)|^REGISTRAD/],
  ['tipo', 'Tipo (jugador o representante)', /^TIPO|FUNCION/],
  ['codigo', 'Código', /^COD/],
  ['dui', 'DUI', /DUI|DOCUMENTO/],
  ['nacimiento', 'Fecha de nacimiento', /NACIM|^F\.? ?NAC/],
  ['inscripcion', 'N.º de inscripción', /INSCRI/],
  ['numeroEquipo', '', /(#|N[O.º°]*|NUM\w*|COD\w*|CORR\w*).*EQUIPO/], // no se usa: está para que no se confunda con el nombre del equipo
  ['equipo', 'Equipo', /EQUIPO|CLUB/],
  ['apellidos', 'Apellidos', /^APELLIDO/],
  ['nombres', 'Nombres', /^NOMBRES$/],
  ['nombre', 'Nombre completo', /NOMBRE|JUGADOR/],
  ['telefono', 'Teléfono', /TEL|CEL/],
];

/** Busca la fila de títulos y qué columna es cada dato. @returns {{inicio: number, titulos: string[], mapa: Record<string, number>}} */
export function reconocerColumnas(filas) {
  let mejor = { inicio: 0, titulos: filas[0] ?? [], mapa: {}, n: 0 };
  filas.slice(0, 15).forEach((fila, f) => {
    const mapa = {};
    fila.forEach((t, c) => {
      const campo = COLUMNAS.find(([k, , patron]) => !(k in mapa) && patron.test(normalizar(t)))?.[0];
      if (campo && t.length < 45) mapa[campo] = c;
    });
    const n = Object.keys(mapa).length;
    if (n > mejor.n) mejor = { inicio: f, titulos: fila, mapa, n };
  });
  const { inicio, titulos, mapa } = mejor;
  delete mapa.numeroEquipo;
  // "Nombres" junto a "Apellidos" son dos datos; sola, es el nombre completo
  if ('apellidos' in mapa && !('nombres' in mapa) && 'nombre' in mapa) { mapa.nombres = mapa.nombre; delete mapa.nombre; }
  if ('nombres' in mapa && !('apellidos' in mapa)) { mapa.nombre ??= mapa.nombres; delete mapa.nombres; }
  return { inicio, titulos, mapa };
}

/* ---------- Datos ---------- */

const UNIDAS = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'SAN', 'SANTA', 'Y', 'VDA', 'VDA.']);
const mayusculas = (s) => (s !== s.toUpperCase() && s !== s.toLowerCase() ? s : s.toLowerCase().replace(/(?<!\p{L})\p{L}+/gu, (p, i) => (i && ['de', 'del', 'la', 'las', 'los', 'y'].includes(p) ? p : p[0].toUpperCase() + p.slice(1))));

/** Parte un nombre completo: dos apellidos (o uno, si solo hay dos palabras) y lo demás son nombres. */
export function separarNombre(completo, orden = 'nombres') {
  const limpio = mayusculas(String(completo ?? '').replace(/\s+/g, ' ').trim());
  if (limpio.includes(',')) { const [apellidos, nombres] = limpio.split(',').map((x) => x.trim()); return { nombres, apellidos }; }
  const trozos = []; // "de la Cruz" cuenta como una palabra
  let suelto = '';
  for (const p of limpio.split(' ')) {
    if (UNIDAS.has(normalizar(p))) suelto += `${p} `;
    else { trozos.push(suelto + p); suelto = ''; }
  }
  if (suelto) trozos.push(suelto.trim());
  const n = trozos.length <= 2 ? trozos.length - 1 : 2;
  if (orden === 'apellidos') return { apellidos: trozos.slice(0, n).join(' '), nombres: trozos.slice(n).join(' ') };
  return { nombres: trozos.slice(0, trozos.length - n).join(' '), apellidos: trozos.slice(trozos.length - n).join(' ') };
}

/** Fecha escrita de cualquier forma común (o el número de Excel) como AAAA-MM-DD, o ''. */
export function leerFecha(texto, orden = 'dma') {
  const t = String(texto ?? '').trim();
  if (/^\d{4,5}(\.\d+)?$/.test(t) && Number(t) > 3000) return new Date(Math.floor(Number(t) - 25569) * 86400000).toISOString().slice(0, 10);
  let d, m, a;
  const iso = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  const comun = t.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?!\d)/);
  if (iso) [, a, m, d] = iso.map(Number);
  else if (comun) {
    [, d, m, a] = comun.map(Number);
    if (orden === 'mda') [d, m] = [m, d];
    if (a < 100) a += a > new Date().getFullYear() % 100 ? 1900 : 2000;
  } else return '';
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCMonth() === m - 1 && f.getUTCDate() === d && a > 1900 && f < Date.now() ? f.toISOString().slice(0, 10) : '';
}

/** El 0 del inicio se pierde cuando Excel toma el DUI como número. */
export function leerDui(texto) {
  let d = String(texto ?? '').replace(/\D/g, '');
  if (d.length === 8 && !validarDUI(d) && validarDUI(`0${d}`)) d = `0${d}`;
  if (d.length === 7 && validarDUI(`00${d}`)) d = `00${d}`;
  return d.length === 9 ? formatearDUI(d) : String(texto ?? '').trim();
}

/**
 * Filas -> jugadores listos para guardar.
 * @param {{mapa: Record<string, number>, jugadores: object[], ajustes: object, orden?: string, fechas?: string, inscribir?: boolean}} o
 * @returns {{nuevos: object[], repetidos: {nombre: string, motivo: string}[], menores: {nombre: string, motivo: string}[], avisos: {nombre: string, motivo: string}[], equipos: Map<string, {nombre: string, numero: string}>}}
 */
export function armarJugadores(filas, { mapa, jugadores, ajustes, orden = 'nombres', fechas = 'dma', inscribir = true }) {
  const vistos = new Set(jugadores.map((p) => claveDocumento('dui', p.dui)).filter(Boolean));
  const codigos = new Set(jugadores.map((p) => p.codigo).filter(Boolean));
  const personas = new Map(jugadores.flatMap((p) => [p.fechaNacimiento, p.inscripcion].filter(Boolean).map((x) => [`${normalizar(`${p.nombres} ${p.apellidos}`.trim())}|${x}`, claveDocumento('dui', p.dui)]))); // seña -> DUI
  const siguiente = {};
  const conocidos = [...jugadores]; // para contar el cupo mientras se van sumando
  const salida = { nuevos: [], repetidos: [], menores: [], avisos: [], equipos: new Map() };
  const nuevoCodigo = (p) => {
    const pre = prefijoCodigo(p);
    siguiente[pre] ??= siguienteNumero(jugadores, pre);
    let c;
    do c = armarCodigo(pre, siguiente[pre]++); while (codigos.has(c));
    return c;
  };
  const leidas = filas.map((f) => {
    const v = (k) => (k in mapa ? String(f[mapa[k]] ?? '').trim() : '');
    const n = 'apellidos' in mapa ? { nombres: mayusculas(v('nombres')), apellidos: mayusculas(v('apellidos')) } : separarNombre(v('nombre'), orden);
    return { v, n, codigo: leerCodigo(v('codigo')), registro: leerFecha(v('registro'), fechas) };
  });
  // El número del código va por orden de registro; sin esa fecha, por el orden de la tabla
  if ('registro' in mapa) leidas.sort((a, b) => (a.registro || '9').localeCompare(b.registro || '9'));
  // Los códigos que ya traen se respetan antes de repartir los nuevos
  for (const x of leidas) if (x.codigo && !codigos.has(x.codigo)) codigos.add(x.codigo); else x.codigo = '';
  for (const { v, n, codigo } of leidas) {
    const nombre = `${n.nombres} ${n.apellidos}`.trim();
    if (!nombre) continue;
    const dui = leerDui(v('dui'));
    const clave = claveDocumento('dui', dui);
    if (clave && vistos.has(clave)) { salida.repetidos.push({ nombre, motivo: `El DUI ${dui} ya está registrado` }); continue; }
    // Si a uno de los dos le falta el DUI, el mismo nombre con la misma fecha o inscripción es la misma persona
    const nacio = leerFecha(v('nacimiento'), fechas), inscripcion = v('inscripcion').replace(/\.0$/, '');
    const senas = [nacio && `${normalizar(nombre)}|${nacio}`, inscripcion && `${normalizar(nombre)}|${inscripcion}`].filter(Boolean);
    if (senas.some((s) => personas.has(s) && !(clave && personas.get(s)))) { salida.repetidos.push({ nombre, motivo: 'Ya está registrado con ese nombre' }); continue; }
    if (clave) vistos.add(clave);
    senas.forEach((s) => personas.set(s, clave));
    const p = {
      ...n, dui, carnet: '', fechaNacimiento: nacio, inscripcion,
      funcion: /REPRES|DIRECT|TECNIC|DELEG/.test(normalizar(v('tipo'))) ? 'representante' : 'jugador',
      telefono: v('telefono'), posicion: '', camiseta: '', notas: '', fotoV: '', equipo: '', estado: '',
    };
    const sinEdad = p.fechaNacimiento ? motivoEdad(p, ajustes) : '';
    if (sinEdad) { salida.menores.push({ nombre, motivo: sinEdad }); continue; }
    p.codigo = codigo || nuevoCodigo(p);
    const equipo = v('equipo').replace(/\s+/g, ' ').slice(0, 60);
    const problemas = [];
    if (v('nacimiento') && !p.fechaNacimiento) problemas.push(`La fecha «${v('nacimiento')}» no se entiende`);
    if (!dui) problemas.push('No trae DUI');
    else if (!validarDUI(dui)) problemas.push(`El DUI ${dui} no es válido`);
    if (claveEquipo(equipo)) {
      if (!salida.equipos.has(claveEquipo(equipo))) salida.equipos.set(claveEquipo(equipo), { nombre: equipo });
      const no = inscribir ? motivoNoEntra(p, equipo, { jugadores: conocidos, ajustes }) : 'x';
      if (no) p.notas = `Equipo anterior: ${equipo}`;
      else { p.equipo = salida.equipos.get(claveEquipo(equipo)).nombre; p.estado = 'activo'; }
      if (no && inscribir) problemas.push(`${no}. Queda sin equipo`);
    }
    if (problemas.length) salida.avisos.push({ nombre: `${p.codigo} ${nombre}`, motivo: problemas.join('. ') });
    conocidos.push({ ...p, id: `nuevo${salida.nuevos.length}` });
    salida.nuevos.push(p);
  }
  return salida;
}
