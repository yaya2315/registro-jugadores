// Carnets de jugador: diseño, hojas para recortar (PDF e impresión) y su pantalla.
//
// Cada carnet mide 54 x 85.6 mm (tamaño de tarjeta). En una hoja caben 9, pegados unos a otros para
// que un solo corte separe dos. Cada equipo empieza siempre en una hoja nueva: nunca se mezclan.

import { $, el, claveEquipo, fechaLegible, nombreCompleto } from './util.js';
import { dibujarJugador, equipoSeguro, esRecorte, SIN_EQUIPO } from './camiseta.js';
import { crearPdf } from './pdf.js';
import { descargar } from './respaldo.js';
import { normalizar } from './parser.js';

export const ANCHO = 54;
export const ALTO = 85.6;
const COLUMNAS = 3;
const FILAS = 3;
export const POR_HOJA = COLUMNAS * FILAS;
export const PAPELES = { carta: { ancho: 215.9, alto: 279.4, css: 'letter' }, a4: { ancho: 210, alto: 297, css: 'A4' } };

const PX = 340 / 25.4; // 340 puntos por pulgada: nítido al imprimir
const LETRA = '"Barlow Condensed", "Arial Narrow", Impact, sans-serif';
const TINTA = '#10150e';

/* ------------------------------------------------------------------ */
/* Orden: por equipo y, dentro, por apellido                           */
/* ------------------------------------------------------------------ */

export function agruparPorEquipo(jugadores) {
  const grupos = new Map();
  for (const p of jugadores) {
    const clave = claveEquipo(p.equipo);
    if (!grupos.has(clave)) grupos.set(clave, { clave, nombre: clave ? String(p.equipo).trim() : 'Sin equipo', jugadores: [] });
    grupos.get(clave).jugadores.push(p);
  }
  const nombre = (p) => `${p.apellidos || ''} ${p.nombres || ''}`.trim();
  for (const g of grupos.values()) g.jugadores.sort((a, b) => nombre(a).localeCompare(nombre(b), 'es'));
  return [...grupos.values()].sort((a, b) => Number(!a.clave) - Number(!b.clave) || a.nombre.localeCompare(b.nombre, 'es'));
}

/** Posición de cada carnet y líneas de corte de una hoja con `cantidad` carnets (en mm). */
export function plantilla(papel, cantidad) {
  const { ancho, alto } = PAPELES[papel];
  const x0 = (ancho - COLUMNAS * ANCHO) / 2;
  const y0 = (alto - FILAS * ALTO) / 2;
  const cajas = Array.from({ length: cantidad }, (_, i) => ({ x: x0 + (i % COLUMNAS) * ANCHO, y: y0 + Math.floor(i / COLUMNAS) * ALTO }));
  const cols = Math.min(cantidad, COLUMNAS);
  const filas = Math.ceil(cantidad / COLUMNAS);
  const xf = x0 + cols * ANCHO;
  const yf = y0 + filas * ALTO;
  const G = 4; // las líneas sobresalen 4 mm para guiar la regla o la guillotina
  const lineas = [];
  for (let c = 0; c <= cols; c++) lineas.push([x0 + c * ANCHO, y0 - G, x0 + c * ANCHO, yf + G]);
  for (let f = 0; f <= filas; f++) lineas.push([x0 - G, y0 + f * ALTO, xf + G, y0 + f * ALTO]);
  return { ancho, alto, x0, y0, cajas, lineas };
}

/* ------------------------------------------------------------------ */
/* Diseño del carnet                                                   */
/* ------------------------------------------------------------------ */

let letraLista = null;
const cargarLetra = () => (letraLista ??= Promise.all([500, 600, 700, 800].map((p) => document.fonts.load(`${p} 40px "Barlow Condensed"`, 'AÑáé0'))).catch(() => {}));

/** Escribe un texto achicándolo si hace falta para que quepa en `max` milímetros. */
function escribir(ctx, texto, x, y, { alto, peso = 600, color = TINTA, max = 99, espacio = 0 }) {
  const poner = (t) => { ctx.font = `${peso} ${t}px ${LETRA}`; if ('letterSpacing' in ctx) ctx.letterSpacing = `${espacio}px`; };
  poner(alto);
  const w = ctx.measureText(texto).width;
  if (w > max) poner((alto * max) / w);
  ctx.fillStyle = color;
  ctx.fillText(texto, x, y);
}

/** @returns {Promise<HTMLCanvasElement>} el carnet, listo para imprimir */
export async function dibujarCarnet(p, equipo, { liga = '', temporada = '' } = {}) {
  await cargarLetra();
  const e = equipoSeguro(equipo || SIN_EQUIPO);
  const c = document.createElement('canvas');
  c.width = Math.round(ANCHO * PX);
  c.height = Math.round(ALTO * PX);
  const ctx = c.getContext('2d');
  ctx.scale(c.width / ANCHO, c.height / ALTO); // desde aquí, todo en milímetros
  ctx.textBaseline = 'alphabetic';
  const M = 4; // margen

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, ANCHO, ALTO);

  // Zona de la foto: gris piedra con las líneas de la cancha
  ctx.fillStyle = '#dfe2d8';
  ctx.fillRect(0, 13, ANCHO, 39);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 13, ANCHO, 39);
  ctx.clip();
  ctx.strokeStyle = '#c9cdc0';
  ctx.lineWidth = 0.45;
  ctx.beginPath();
  ctx.moveTo(0, 36);
  ctx.lineTo(ANCHO, 36);
  ctx.moveTo(ANCHO / 2 + 18, 36);
  ctx.arc(ANCHO / 2, 36, 18, 0, Math.PI * 2);
  ctx.stroke();
  const alto = 40.5;
  if (p.foto && !esRecorte(p.foto)) {
    // Foto antigua, con su fondo: se pone tal cual, centrada
    const img = new Image();
    img.src = p.foto;
    await img.decode();
    const h = 39, w = Math.min(ANCHO, (h * img.naturalWidth) / img.naturalHeight);
    ctx.drawImage(img, (ANCHO - w) / 2, 13, w, h);
  } else {
    await dibujarJugador(ctx, p, equipo, (ANCHO - (alto * 3) / 4) / 2, 52 - alto, (alto * 3) / 4);
  }
  ctx.restore();

  // Cabecera: liga y equipo, con los colores del equipo debajo
  ctx.fillStyle = TINTA;
  ctx.fillRect(0, 0, ANCHO, 11.6);
  escribir(ctx, (liga || 'Carnet de jugador').toUpperCase(), M, 4.3, { alto: 2.5, peso: 600, color: '#c4cbb8', max: ANCHO - 2 * M, espacio: 0.18 });
  escribir(ctx, (p.equipo || 'Sin equipo').toUpperCase(), M, 9.4, { alto: 5.4, peso: 800, color: '#ffffff', max: ANCHO - 2 * M });
  ctx.fillStyle = e.color1;
  ctx.fillRect(0, 11.6, ANCHO * 0.7, 1.4);
  ctx.fillStyle = e.color2;
  ctx.fillRect(ANCHO * 0.7, 11.6, ANCHO * 0.3, 1.4);

  // Nombre
  escribir(ctx, (p.apellidos || p.nombres || '').toUpperCase(), M, 58, { alto: 6, peso: 800, max: ANCHO - 2 * M });
  if (p.apellidos) escribir(ctx, p.nombres || '', M, 62.2, { alto: 4, peso: 500, max: ANCHO - 2 * M });
  ctx.fillStyle = TINTA;
  ctx.fillRect(M, 64.3, ANCHO - 2 * M, 0.25);

  // Datos registrados, en dos columnas; lo que falta no ocupa espacio
  const datos = [
    ['DUI', p.dui], ['Carnet', p.carnet],
    ['Nacimiento', fechaLegible(p.fechaNacimiento)], ['Posición', p.posicion],
    ['Camiseta', p.camiseta ? `N.º ${p.camiseta}` : ''], ['Temporada', temporada],
  ].filter(([, v]) => v);
  datos.forEach(([titulo, valor], i) => {
    const x = i % 2 ? 29 : M;
    const y = 67.6 + Math.floor(i / 2) * 6.1;
    escribir(ctx, titulo.toUpperCase(), x, y, { alto: 2.1, peso: 600, color: '#5d6456', max: 21, espacio: 0.1 });
    escribir(ctx, valor, x, y + 3.2, { alto: 3.7, peso: 700, max: 21 });
  });
  return c;
}

const aBlob = (canvas, tipo, calidad) => new Promise((ok, mal) => canvas.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo crear la imagen'))), tipo, calidad));

/* ------------------------------------------------------------------ */
/* Hojas                                                               */
/* ------------------------------------------------------------------ */

/** @returns {Promise<{grupo: string, numero: number, total: number, carnets: {blob: Blob, px: number, py: number}[]}[]>} */
async function crearHojas(grupos, equipoDe, opciones, progreso) {
  const total = grupos.reduce((t, g) => t + g.jugadores.length, 0);
  let hechos = 0;
  const hojas = [];
  for (const g of grupos) {
    const cuantas = Math.ceil(g.jugadores.length / POR_HOJA);
    for (let h = 0; h < cuantas; h++) {
      const carnets = [];
      for (const p of g.jugadores.slice(h * POR_HOJA, (h + 1) * POR_HOJA)) {
        const canvas = await dibujarCarnet(p, equipoDe(p.equipo), opciones);
        carnets.push({ blob: await aBlob(canvas, 'image/jpeg', 0.92), px: canvas.width, py: canvas.height });
        canvas.width = 0; // libera la memoria enseguida (importa en teléfonos)
        progreso(++hechos, total);
      }
      hojas.push({ grupo: g.nombre, numero: h + 1, total: cuantas, carnets });
    }
  }
  return hojas;
}

const rotulo = (h) => `${h.grupo}  ·  hoja ${h.numero} de ${h.total}`;
const AVISO = 'Imprimir al 100 % (tamaño real) y recortar por las líneas';

async function hojasAPdf(hojas, papel, titulo) {
  const paginas = [];
  for (const h of hojas) {
    const pl = plantilla(papel, h.carnets.length);
    const imagenes = [];
    for (const [i, c] of h.carnets.entries()) {
      imagenes.push({ jpeg: new Uint8Array(await c.blob.arrayBuffer()), px: c.px, py: c.py, ...pl.cajas[i], w: ANCHO, h: ALTO });
    }
    paginas.push({ ancho: pl.ancho, alto: pl.alto, imagenes, lineas: pl.lineas, textos: [{ x: pl.x0, y: 6, pt: 8, texto: rotulo(h) }, { x: pl.x0 + 92, y: 6, pt: 7, texto: AVISO }] });
  }
  return crearPdf(paginas, titulo);
}

async function imprimirHojas(hojas, papel) {
  const NS = 'http://www.w3.org/2000/svg';
  const hoja = $('#hoja-impresion');
  const urls = [];
  hoja.replaceChildren(
    ...hojas.map((h) => {
      const pl = plantilla(papel, h.carnets.length);
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', `0 0 ${pl.ancho} ${pl.alto}`);
      for (const [x1, y1, x2, y2] of pl.lineas) {
        const l = document.createElementNS(NS, 'line');
        for (const [k, v] of Object.entries({ x1, y1, x2, y2 })) l.setAttribute(k, v);
        svg.append(l);
      }
      return el(
        'div',
        { class: 'ca-hoja', style: `width:${pl.ancho}mm;height:${pl.alto - 0.5}mm` },
        h.carnets.map((c, i) => {
          urls.push(URL.createObjectURL(c.blob));
          return el('img', { src: urls.at(-1), alt: '', style: `left:${pl.cajas[i].x}mm;top:${pl.cajas[i].y}mm;width:${ANCHO}mm;height:${ALTO}mm` });
        }),
        svg,
        el('p', { style: `left:${pl.x0}mm`, text: `${rotulo(h)}     ${AVISO}` }),
      );
    }),
  );
  await Promise.all([...hoja.querySelectorAll('img')].map((i) => i.decode()));
  // Solo mientras se imprimen carnets: hoja sin márgenes y del papel elegido
  const estilo = el('style', { text: `@media print { @page { size: ${PAPELES[papel].css} portrait; margin: 0; } }` });
  document.head.append(estilo);
  window.addEventListener('afterprint', () => { hoja.replaceChildren(); estilo.remove(); urls.forEach((u) => URL.revokeObjectURL(u)); }, { once: true });
  window.print();
}

/* ------------------------------------------------------------------ */
/* Pantalla                                                            */
/* ------------------------------------------------------------------ */

const archivo = (s) => normalizar(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'jugador';
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

export function iniciarCarnets({ getJugadores, equipoDe, toast }) {
  const dlg = $('#dlg-carnets');
  const dlgUno = $('#dlg-carnet');
  const campos = { liga: $('#ca-liga'), temporada: $('#ca-temporada'), papel: $('#ca-papel') };
  let ocupado = false;
  let actual = null; // jugador del carnet individual

  // Se recuerdan en este dispositivo para no escribirlos cada vez
  try {
    const g = JSON.parse(localStorage.getItem('carnets') || '{}');
    for (const [k, c] of Object.entries(campos)) if (typeof g[k] === 'string' && (k !== 'papel' || PAPELES[g[k]])) c.value = g[k];
  } catch { /* sin almacenamiento: se usan los valores por defecto */ }
  const opciones = () => ({ liga: campos.liga.value.trim(), temporada: campos.temporada.value.trim(), papel: campos.papel.value });
  for (const c of Object.values(campos)) c.addEventListener('change', () => { try { localStorage.setItem('carnets', JSON.stringify(opciones())); } catch { /* igual */ } });

  /** Prepara las hojas y las descarga o imprime. `grupos`: uno por equipo. */
  async function producir(modo, grupos, nombre, estado) {
    if (ocupado) return toast('Espera a que termine el anterior.');
    ocupado = true;
    estado.hidden = false;
    try {
      const op = opciones();
      const hojas = await crearHojas(grupos, equipoDe, op, (h, t) => { estado.textContent = `Preparando carnets… ${h} de ${t}`; });
      const resumen = `${plural(hojas.reduce((t, h) => t + h.carnets.length, 0), 'carnet', 'carnets')} en ${plural(hojas.length, 'hoja', 'hojas')}`;
      if (modo === 'pdf') {
        descargar(await hojasAPdf(hojas, op.papel, `Carnets ${nombre}`), `carnets-${archivo(nombre)}.pdf`);
        estado.textContent = `Listo: ${resumen}. Revisa tus descargas e imprime al 100 %.`;
      } else {
        estado.textContent = `${resumen}. En la impresora elige tamaño real (100 %).`;
        await imprimirHojas(hojas, op.papel);
      }
    } catch (e) {
      console.error(e);
      estado.textContent = 'No se pudieron preparar los carnets. Inténtalo de nuevo.';
    } finally {
      ocupado = false;
    }
  }

  /* --- Por equipo y todos --- */

  function pintar() {
    const grupos = agruparPorEquipo(getJugadores());
    const total = grupos.reduce((t, g) => t + g.jugadores.length, 0);
    const hojas = grupos.reduce((t, g) => t + Math.ceil(g.jugadores.length / POR_HOJA), 0);
    $('#ca-total').textContent = total ? `${plural(total, 'jugador', 'jugadores')} · ${plural(hojas, 'hoja', 'hojas')}, cada equipo en hojas aparte` : 'Todavía no hay jugadores registrados.';
    for (const id of ['#ca-todos-pdf', '#ca-todos-imprimir']) $(id).disabled = !total;
    $('#ca-equipos').replaceChildren(
      ...grupos.map((g) => {
        const sinFoto = g.jugadores.filter((p) => !p.foto).length;
        return el(
          'li',
          { class: 'ca-equipo' },
          el('div', {}, el('strong', { text: g.nombre }), el('span', { text: `${plural(g.jugadores.length, 'carnet', 'carnets')} · ${plural(Math.ceil(g.jugadores.length / POR_HOJA), 'hoja', 'hojas')}${sinFoto ? ` · ${sinFoto} sin foto` : ''}` })),
          el('button', { type: 'button', class: 'btn secundario peq', text: 'Descargar PDF', 'aria-label': `Descargar PDF de ${g.nombre}`, onclick: () => producir('pdf', [g], g.nombre, $('#ca-estado')) }),
          el('button', { type: 'button', class: 'btn secundario peq', text: 'Imprimir', 'aria-label': `Imprimir ${g.nombre}`, onclick: () => producir('imprimir', [g], g.nombre, $('#ca-estado')) }),
        );
      }),
    );
  }
  $('#btn-carnets').addEventListener('click', () => { $('#ca-estado').hidden = true; pintar(); dlg.showModal(); });
  $('#ca-todos-pdf').addEventListener('click', () => producir('pdf', agruparPorEquipo(getJugadores()), 'todos los equipos', $('#ca-estado')));
  $('#ca-todos-imprimir').addEventListener('click', () => producir('imprimir', agruparPorEquipo(getJugadores()), 'todos los equipos', $('#ca-estado')));

  /* --- Un jugador --- */

  async function abrirUno(p) {
    actual = p;
    $('#cu-estado').hidden = true;
    const vista = $('#cu-vista');
    vista.replaceChildren(el('p', { class: 'cargando', text: 'Preparando el carnet…' }));
    dlgUno.showModal();
    try {
      const canvas = await dibujarCarnet(p, equipoDe(p.equipo), opciones());
      if (actual !== p) return;
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `Carnet de ${nombreCompleto(p)}`);
      vista.replaceChildren(canvas);
    } catch (e) {
      console.error(e);
      vista.replaceChildren(el('p', { class: 'cargando', text: 'No se pudo preparar el carnet.' }));
    }
  }
  const uno = (modo) => actual && producir(modo, agruparPorEquipo([actual]), nombreCompleto(actual), $('#cu-estado'));
  $('#cu-pdf').addEventListener('click', () => uno('pdf'));
  $('#cu-imprimir').addEventListener('click', () => uno('imprimir'));
  $('#cu-imagen').addEventListener('click', async () => {
    const canvas = $('#cu-vista canvas');
    if (canvas) descargar(await aBlob(canvas, 'image/png'), `carnet-${archivo(nombreCompleto(actual))}.png`);
  });

  return { abrirUno };
}
