// Hojas para imprimir o guardar como PDF: hoja de inscripción de un equipo, acta de cambios y ficha de un jugador.
// Se arman dentro de #hoja-impresion (oculta en pantalla). Al imprimir, el CSS esconde todo lo demás.
// En el diálogo de impresión se elige "Guardar como PDF" para obtener el archivo.

import { el, CLAVES, tituloFoto, edad, fechaLegible, fechaHora, nombreCompleto, silueta, aFecha } from './util.js';
import { ESTADOS, estadoDe } from './reglas.js';

const comparar = (a, b) => `${a.apellidos} ${a.nombres}`.localeCompare(`${b.apellidos} ${b.nombres}`, 'es');

function cabecera(titulo, subtitulo) {
  return el(
    'header',
    { class: 'hi-cab' },
    el('div', {}, el('h1', { text: titulo }), subtitulo ? el('p', { text: subtitulo }) : null),
    el('p', { class: 'hi-fecha', text: `Impreso el ${fechaHora(new Date())}` }),
  );
}

const fotoJugador = (p, clase) => el('span', { class: clase }, p.foto ? el('img', { src: p.foto, alt: '' }) : silueta());

/**
 * Hoja de inscripción: una fila alta por jugador, con espacio para firmar.
 * @param {object[]} jugadores  con su foto ya cargada
 * @param {{equipo?: object|null, ajustes: object, fotos?: boolean, firma?: boolean, telefono?: boolean, blancos?: number}} opciones
 *   equipo: null = todos, y se agrega la columna Equipo · blancos: renglones vacíos al final
 */
export function construirPlanilla(jugadores, { equipo = null, ajustes, fotos = true, firma = true, telefono = false, blancos = 0 }) {
  const lista = [...jugadores].sort((a, b) => (equipo ? 0 : (a.equipo || '\uffff').localeCompare(b.equipo || '\uffff', 'es')) || comparar(a, b));
  const columnas = [
    ['N.º', 'hi-n', (p, i) => String(i + 1)],
    fotos && ['Foto', 'hi-foto', (p) => (p ? fotoJugador(p, 'hi-foto-caja') : '')],
    ['Código', 'hi-codigo', (p) => p?.codigo],
    ['Nombre completo', 'hi-jugador', (p) => p && [el('strong', { text: (p.apellidos || p.nombres || '').toUpperCase() }), p.apellidos ? el('div', { text: p.nombres }) : null, p.funcion === 'representante' ? el('div', { class: 'hi-suave', text: 'Representante' }) : null]],
    !equipo && ['Equipo', 'hi-equipo', (p) => p?.equipo],
    ['DUI', 'hi-doc', (p) => p?.dui],
    ['Nacimiento', 'hi-nac', (p) => { const e = edad(p?.fechaNacimiento); return p && [fechaLegible(p.fechaNacimiento), e != null ? el('div', { class: 'hi-suave', text: `${e} años` }) : null]; }],
    ['N.º insc.', 'hi-insc', (p) => p?.inscripcion],
    telefono && ['Teléfono', 'hi-tel', (p) => p?.telefono],
    firma && ['Firma', 'hi-firma', () => ''],
  ].filter(Boolean);
  const fila = (p, i) => el('tr', {}, columnas.map(([, clase, dato]) => el('td', { class: clase }, dato(p, i) || '')));
  const filas = [...lista.map(fila), ...Array.from({ length: blancos }, (_, i) => fila(null, lista.length + i))];
  const linea = [equipo ? equipo.nombre : 'Todos los equipos', equipo?.numero ? `Equipo n.º ${equipo.numero}` : '', equipo?.categoria || ajustes.categoria].filter(Boolean).join(' · ');

  return el(
    'div',
    { class: 'hi-planilla' },
    cabecera('Hoja de inscripción', [ajustes.torneo, linea].filter(Boolean).join(' — ')),
    el('table', { class: 'hi-tabla' }, el('thead', {}, el('tr', {}, columnas.map(([titulo, clase]) => el('th', { class: clase, text: titulo })))), el('tbody', {}, filas)),
    equipo
      ? el('footer', { class: 'hi-firmas' }, el('div', {}, el('p', { text: equipo.representante || '' }), el('span', { text: 'Representante del equipo (nombre y firma)' })), el('div', {}, el('p', { text: equipo.telefono || '' }), el('span', { text: 'Teléfono' })), el('div', {}, el('p'), el('span', { text: 'Recibido por la liga' })))
      : null,
  );
}

/**
 * Acta: altas y bajas de unas fechas, por equipo.
 * @param {{equipo: string, altas: object[], bajas: object[]}[]} grupos
 */
export function construirActa(grupos, { desde, hasta, ajustes }) {
  const fechas = desde === hasta ? `del ${fechaLegible(desde)}` : `del ${fechaLegible(desde)} al ${fechaLegible(hasta)}`;
  const filas = (lista, tipo) => lista.map((p) => el('tr', {},
    el('td', { class: 'hi-nac', text: tipo }), el('td', { class: 'hi-codigo', text: p.codigo || '' }),
    el('td', { class: 'hi-jugador', text: `${nombreCompleto(p)}${p.funcion === 'representante' ? ' (representante)' : ''}` }),
    el('td', { class: 'hi-doc', text: p.dui || '' }), el('td', { class: 'hi-nac', text: edad(p.fechaNacimiento) != null ? `${edad(p.fechaNacimiento)} años` : '' }), el('td', { class: 'hi-insc', text: p.inscripcion || '' })));
  return el(
    'div',
    { class: 'hi-acta' },
    cabecera(`Acta de cambios ${fechas}`, ajustes.torneo),
    grupos.map((g) => el('section', {}, el('h2', { text: g.equipo }),
      el('table', { class: 'hi-tabla' }, el('thead', {}, el('tr', {}, ['Cambio', 'Código', 'Nombre completo', 'DUI', 'Edad', 'N.º insc.'].map((t) => el('th', { text: t })))), el('tbody', {}, filas(g.altas, 'Entra'), filas(g.bajas, 'Sale'))))),
    el('footer', { class: 'hi-firmas' }, el('div', {}, el('p', { text: ajustes.autoriza }), el('span', { text: 'Por la liga (nombre y firma)' })), el('div', {}, el('p'), el('span', { text: 'Fecha de entrega de los carnets' }))),
  );
}

/**
 * @param {object} p       jugador
 * @param {Record<string,string>} fotos  fotos de documentos (claves dui_frente, ...)
 */
export function construirFicha(p, fotos = {}) {
  const e = edad(p.fechaNacimiento);
  const datos = [
    ['Código', p.codigo],
    ['Se inscribe como', p.funcion === 'representante' ? 'Representante' : 'Jugador'],
    ['DUI', p.dui],
    ['N.º de inscripción', p.inscripcion],
    ['Carnet anterior', p.carnet],
    ['Fecha de nacimiento', p.fechaNacimiento ? `${fechaLegible(p.fechaNacimiento)}${e != null ? ` (${e} años)` : ''}` : ''],
    ['Equipo', p.equipo ? `${p.equipo} (${ESTADOS[estadoDe(p)].toLowerCase()})` : 'Sin equipo'],
    ['Inscrito el', p.equipo ? fechaHora(aFecha(p.inscritoEn)) : ''],
    ['Posición', p.posicion],
    ['N.º de camiseta', p.camiseta],
    ['Teléfono', p.telefono],
    ['Notas', p.notas],
    ['Registrado', fechaHora(p.creadoEn)],
  ].filter(([, v]) => v);

  const imagenes = CLAVES.filter((c) => fotos[c]).map((c) => el('figure', {}, el('img', { src: fotos[c], alt: '' }), el('figcaption', { text: tituloFoto(c) })));

  return el(
    'div',
    { class: 'hi-ficha' },
    cabecera('Ficha del jugador', p.equipo || ''),
    el(
      'section',
      { class: 'hi-ficha-cab' },
      fotoJugador(p, 'hi-retrato'),
      el('div', {}, el('h2', { text: (p.apellidos || p.nombres || '(sin nombre)').toUpperCase() }), p.apellidos ? el('p', { class: 'hi-nombres', text: p.nombres }) : null),
    ),
    el('dl', { class: 'hi-datos' }, datos.map(([k, v]) => el('div', {}, el('dt', { text: k }), el('dd', { text: v })))),
    imagenes.length ? el('section', { class: 'hi-docs' }, el('h3', { text: 'Fotos de los documentos' }), el('div', { class: 'hi-docs-grid' }, imagenes)) : null,
    el('footer', { class: 'hi-pie', text: nombreCompleto(p) }),
  );
}

/** Pone el contenido en la hoja de impresión, espera a que carguen las imágenes y abre el diálogo de imprimir. */
export async function imprimir(contenido) {
  const hoja = document.getElementById('hoja-impresion');
  hoja.replaceChildren(contenido);
  await Promise.all([...hoja.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  window.addEventListener('afterprint', () => hoja.replaceChildren(), { once: true });
  window.print();
}
