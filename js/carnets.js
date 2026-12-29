// Carnets de jugador: diseño (frente y reverso), hojas para recortar (PDF e impresión) y su pantalla.
//
// Cada carnet mide 8.5 x 6.8 cm. Van pegados, para que un solo corte separe dos: 20 en un tabloide, que es un
// equipo completo. Detrás de cada hoja va otra igual con los reversos.

import { $, el, claveEquipo, nombreCompleto, plural, aFecha, SILUETA } from './util.js';
import { carnetPendiente, esJugador, estadoDe, huellaCarnet, tieneFoto } from './reglas.js';
import { equipoSeguro, SIN_EQUIPO } from './colores.js';
import { crearPdf } from './pdf.js';
import { crearQr } from './qr.js';
import { descargar } from './respaldo.js';
import { normalizar } from './parser.js';

export const ANCHO = 85;
export const ALTO = 68;
/** voltear: por qué borde se voltea la hoja para que el reverso salga derecho. */
export const PAPELES = {
  tabloide: { ancho: 431.8, alto: 279.4, columnas: 5, filas: 4, css: '431.8mm 279.4mm', voltear: 'corto' },
  carta: { ancho: 279.4, alto: 215.9, columnas: 3, filas: 3, css: 'letter landscape', voltear: 'corto' },
  oficio: { ancho: 330.2, alto: 215.9, columnas: 3, filas: 3, css: '330.2mm 215.9mm', voltear: 'corto' },
  a4: { ancho: 210, alto: 297, columnas: 2, filas: 4, css: 'A4 portrait', voltear: 'largo' },
};
export const porHoja = (papel) => PAPELES[papel].columnas * PAPELES[papel].filas;

const PX = 300 / 25.4; // 300 puntos por pulgada: nítido al imprimir
const LETRA = '"Barlow Condensed", "Arial Narrow", Impact, sans-serif';
const VERDE = '#2c565c';
const BARRA = '#ccd6db';
const TINTA = '#17363b';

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
  const { ancho, alto, columnas, filas } = PAPELES[papel];
  const x0 = (ancho - columnas * ANCHO) / 2;
  const y0 = (alto - filas * ALTO) / 2;
  const cajas = Array.from({ length: cantidad }, (_, i) => ({ x: x0 + (i % columnas) * ANCHO, y: y0 + Math.floor(i / columnas) * ALTO }));
  // Marcas solo en los bordes de la hoja: guían la guillotina sin rayar los carnets
  const lineas = [];
  const [gx, gy] = [Math.min(5, x0 - 0.6), Math.min(5, y0 - 0.6)];
  const [xf, yf] = [x0 + columnas * ANCHO, y0 + filas * ALTO];
  for (let c = 0; c <= columnas; c++) { const x = x0 + c * ANCHO; lineas.push([x, y0 - gy, x, y0 - 0.4], [x, yf + 0.4, x, yf + gy]); }
  for (let f = 0; f <= filas; f++) { const y = y0 + f * ALTO; lineas.push([x0 - gx, y, x0 - 0.4, y], [xf + 0.4, y, xf + gx, y]); }
  return { ancho, alto, x0, y0, cajas, lineas };
}

/** Reparte los carnets en hojas. Con `juntar`, los equipos siguen en la misma hoja para gastar menos papel. */
export function repartir(grupos, papel, juntar = false) {
  const n = porHoja(papel);
  const partes = juntar && grupos.length > 1 ? [{ nombre: 'Varios equipos', jugadores: grupos.flatMap((g) => g.jugadores) }] : grupos;
  return partes.flatMap((g) => {
    const total = Math.ceil(g.jugadores.length / n);
    return Array.from({ length: total }, (_, h) => ({ grupo: g.nombre, numero: h + 1, total, jugadores: g.jugadores.slice(h * n, (h + 1) * n) }));
  });
}

/* ------------------------------------------------------------------ */
/* Diseño                                                              */
/* ------------------------------------------------------------------ */

let letraLista = null;
const cargarLetra = () => (letraLista ??= Promise.all([500, 600, 700, 800].map((p) => document.fonts.load(`${p} 40px "Barlow Condensed"`, 'AÑáé0'))).catch(() => {}));

/** Escribe un texto achicándolo si hace falta para que quepa en `max` milímetros. Devuelve lo que ocupa. */
function escribir(ctx, texto, x, y, { alto, peso = 600, color = TINTA, max = 99, centro = false }) {
  const poner = (t) => { ctx.font = `${peso} ${t}px ${LETRA}`; return ctx.measureText(texto).width; };
  let w = poner(alto);
  if (w > max) w = poner((alto * max) / w);
  ctx.fillStyle = color;
  ctx.fillText(texto, centro ? x - w / 2 : x, y);
  return w;
}

function barra(ctx, x, y, w, h, r = 1.5, color = BARRA) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

/** Etiqueta en negrita y su valor, en la misma línea. */
function dato(ctx, etiqueta, valor, x, y, max) {
  const w = escribir(ctx, etiqueta, x, y, { alto: 3.6, peso: 700, max });
  escribir(ctx, valor || '', x + w + 1.2, y, { alto: 4.3, peso: 600, color: '#0c1214', max: max - w - 1.2 });
}

const cargarImagen = async (src) => { const i = new Image(); i.src = src; await i.decode(); return i; };

/** Dibuja una imagen completa dentro de una caja, sin deformarla. */
async function encajar(ctx, src, x, y, w, h) {
  const img = await cargarImagen(src);
  const k = Math.min(w / img.naturalWidth, h / img.naturalHeight);
  const [a, b] = [img.naturalWidth * k, img.naturalHeight * k];
  ctx.drawImage(img, x + (w - a) / 2, y + (h - b) / 2, a, b);
}

/** Sello redondo con el nombre del torneo y el código del jugador: es distinto en cada carnet. */
function selloPropio(ctx, texto, codigo, x, y, r) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.16);
  ctx.strokeStyle = ctx.fillStyle = '#1c4fa0';
  ctx.lineWidth = 0.45;
  for (const k of [r, r - 3.1]) { ctx.beginPath(); ctx.arc(0, 0, k, 0, Math.PI * 2); ctx.stroke(); }
  // Texto alrededor, repartido en toda la vuelta
  const frase = `${texto.toUpperCase()} · `;
  let alto = 2.5;
  ctx.font = `700 ${alto}px ${LETRA}`;
  const vuelta = 2 * Math.PI * (r - 2.4);
  const largo = [...frase].reduce((s, c) => s + ctx.measureText(c).width, 0);
  const veces = Math.max(1, Math.floor(vuelta / largo));
  if (largo * veces > vuelta) { alto *= vuelta / largo; ctx.font = `700 ${alto}px ${LETRA}`; }
  const letras = [...frase.repeat(veces)];
  const anchos = letras.map((c) => ctx.measureText(c).width);
  const aire = (vuelta - anchos.reduce((a, b) => a + b, 0)) / letras.length;
  let recorrido = 0;
  letras.forEach((c, i) => {
    ctx.save();
    ctx.rotate(((recorrido + anchos[i] / 2) / vuelta) * Math.PI * 2);
    ctx.fillText(c, -anchos[i] / 2, -(r - 2.4));
    ctx.restore();
    recorrido += anchos[i] + aire;
  });
  escribir(ctx, codigo, 0, 1.3, { alto: 4.2, peso: 800, color: '#1c4fa0', max: (r - 3.8) * 2, centro: true });
  ctx.restore();
}

function lienzo() {
  const c = document.createElement('canvas');
  c.width = Math.round(ANCHO * PX);
  c.height = Math.round(ALTO * PX);
  const ctx = c.getContext('2d');
  ctx.scale(c.width / ANCHO, c.height / ALTO); // desde aquí, todo en milímetros
  ctx.textBaseline = 'alphabetic';
  ctx.imageSmoothingQuality = 'high';
  return { c, ctx };
}

/** Enlace que lleva el QR: abre la ficha en la app (hay que tener acceso). No lleva ningún dato personal. */
const enlaceDe = (codigo) => `${location.origin}${location.pathname.replace(/index\.html$/, '')}?c=${codigo}`;

/** @returns {Promise<HTMLCanvasElement>} el frente, listo para imprimir. `p.foto` debe venir cargada. */
export async function dibujarCarnet(p, equipo, ajustes) {
  await cargarLetra();
  const { c, ctx } = lienzo();
  const e = equipoSeguro(equipo || SIN_EQUIPO);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, ANCHO, ALTO);
  // Marco verde escalonado, arriba y a la derecha
  ctx.fillStyle = VERDE;
  ctx.fillRect(25, 0, ANCHO - 25, 3.4);
  ctx.fillRect(74, 0, 11, 4.6);
  ctx.fillRect(83.2, 0, 1.8, ALTO);
  ctx.fillRect(81.8, 4, 3.2, 3);
  ctx.fillRect(81.6, 23, 3.4, 45);

  // Foto
  const F = { x: 1.8, y: 1.8, w: 21, h: 25.6 };
  ctx.save();
  ctx.beginPath();
  ctx.rect(F.x, F.y, F.w, F.h);
  ctx.clip();
  ctx.fillStyle = '#cfe1ea';
  ctx.fillRect(F.x, F.y, F.w, F.h);
  if (p.foto) {
    const img = await cargarImagen(p.foto);
    const k = Math.max(F.w / img.naturalWidth, F.h / img.naturalHeight);
    const [w, h] = [img.naturalWidth * k, img.naturalHeight * k];
    ctx.drawImage(img, F.x + (F.w - w) / 2, F.y + F.h - h, w, h);
  } else {
    ctx.translate(F.x, F.y + F.h - (F.w * 4) / 3);
    ctx.scale(F.w / 300, F.w / 300);
    ctx.fillStyle = '#93a6ae';
    ctx.fill(new Path2D(SILUETA));
  }
  ctx.restore();

  // Logos
  const logos = [ajustes.logo1, ajustes.logo2].filter(Boolean);
  const paso = 36.5 / (logos.length || 1);
  for (const [i, l] of logos.entries()) await encajar(ctx, l, 25.5 + i * paso, 5.6, paso - 1.5, 19.5);
  if (!logos.length && ajustes.deporte) escribir(ctx, ajustes.deporte.toUpperCase(), 45.5, 17.6, { alto: 7, peso: 800, color: VERDE, max: 30, centro: true });

  // QR, con su margen blanco
  if (p.codigo) {
    const qr = crearQr(enlaceDe(p.codigo));
    const px = Math.floor((17.4 * PX) / qr.length); // cuadros de puntos enteros: bordes limpios
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, Math.round(62.4 * PX), Math.round(7.4 * PX));
    ctx.fillStyle = '#000000';
    qr.forEach((fila, f) => fila.forEach((v, k) => { if (v) ctx.fillRect(k * px, f * px, px, px); }));
    ctx.restore();
  }

  // Datos
  const D = 1.8, W = 79.2;
  barra(ctx, D, 28.3, W, 4.6);
  escribir(ctx, (ajustes.torneo || 'Carnet de jugador').toUpperCase(), D + 2, 31.9, { alto: 3.9, peso: 800, max: W - 4 });
  barra(ctx, D, 33.8, W, 5.2);
  dato(ctx, 'Nombre:', nombreCompleto(p), D + 2, 37.8, W - 4);
  barra(ctx, D, 39.9, W, 5.2);
  dato(ctx, 'Nombre de equipo:', p.equipo || 'Sin equipo', D + 2, 43.9, W - 12);
  barra(ctx, D, 46, W, 5.2);
  dato(ctx, 'Deporte:', ajustes.deporte, D + 2, 50, 36);
  dato(ctx, 'Categoría:', equipo?.categoria || ajustes.categoria, 43, 50, 36);
  barra(ctx, D, 52.1, W, 5.2);
  dato(ctx, 'Lugar:', ajustes.lugar, D + 2, 56.1, 36);
  const dia = aFecha(p.inscritoEn) ?? new Date();
  dato(ctx, 'Fecha:', dia.toLocaleDateString('es-SV', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-'), 43, 56.1, 36);
  // Colores del equipo, al final de su renglón
  if (equipo) {
    ctx.fillStyle = e.color1;
    ctx.fillRect(73.6, 40.9, 6, 3.2);
    ctx.fillStyle = e.color2;
    ctx.fillRect(77.6, 40.9, 2, 3.2);
    ctx.strokeStyle = '#7f949b';
    ctx.lineWidth = 0.15;
    ctx.strokeRect(73.6, 40.9, 6, 3.2);
  }

  // Autorizado, código y participante
  barra(ctx, D, 58.2, W, 8.6);
  barra(ctx, 3.4, 59, 24, 4.6, 0.8, '#ffffff');
  barra(ctx, 54.4, 59, 24, 4.6, 0.8, '#ffffff');
  if (ajustes.firma) await encajar(ctx, ajustes.firma, 4, 58.6, 22.8, 5.2);
  escribir(ctx, ajustes.autoriza ? `Autorizado: ${ajustes.autoriza}` : 'Autorizado', 15.4, 66.1, { alto: 2.8, peso: 700, max: 24, centro: true });
  escribir(ctx, 'Participante', 66.4, 66.1, { alto: 2.8, peso: 700, max: 24, centro: true });
  escribir(ctx, p.codigo || '', 41, 64.3, { alto: 6.6, peso: 800, max: 24, centro: true });
  escribir(ctx, 'Código', 41, 66.4, { alto: 2.2, peso: 700, centro: true });

  // Sello, a caballo entre la foto y el papel: si cambian la foto, se nota
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.85;
  if (ajustes.sello) await encajar(ctx, ajustes.sello, 13.5, 11.5, 17, 17);
  else if (ajustes.torneo && p.codigo) selloPropio(ctx, ajustes.torneo, p.codigo, 21.5, 20, 7.6);
  ctx.restore();
  return c;
}

/** Reverso, igual para todos: amonestaciones, expulsiones y observaciones, para llenar a mano. */
export async function dibujarReverso() {
  await cargarLetra();
  const { c, ctx } = lienzo();
  ctx.fillStyle = VERDE;
  ctx.fillRect(0, 0, ANCHO, ALTO);
  const X = 3.5, W = 78;
  const titulo = (t, y) => { barra(ctx, X, y, 25, 4.6); escribir(ctx, t, X + 2, y + 3.5, { alto: 3.7, peso: 700, max: 21 }); };
  const linea = (x1, y1, x2, y2) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
  ctx.strokeStyle = VERDE;
  ctx.lineWidth = 0.25;
  const tabla = (y, color) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(X, y, W, 14);
    linea(X, y + 7, X + W, y + 7);
    for (let i = 0; i < 11; i++) { const x = X + 12 + (i * (W - 12)) / 11; linea(x, y, x, y + 14); }
    escribir(ctx, 'N.º', X + 1.4, y + 4.8, { alto: 3.7, peso: 700 });
    ctx.fillStyle = color;
    ctx.fillRect(X + 7.3, y + 1.5, 2.9, 4);
    escribir(ctx, 'Fecha', X + 1.4, y + 11.7, { alto: 3.7, peso: 700 });
  };
  titulo('Amonestaciones', 2.6);
  tabla(8, '#f2c500');
  titulo('Expulsiones', 24);
  tabla(29.4, '#c92a35');
  titulo('Observaciones', 45.4);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(X, 50.8, W, 14);
  linea(X, 57.8, X + W, 57.8);
  return c;
}

const aBlob = (canvas, tipo, calidad) => new Promise((ok, mal) => canvas.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo crear la imagen'))), tipo, calidad));
const aBytes = async (blob) => new Uint8Array(await blob.arrayBuffer());

/* ------------------------------------------------------------------ */
/* Hojas                                                               */
/* ------------------------------------------------------------------ */

const rotulo = (h) => `${h.grupo} · hoja ${h.numero} de ${h.total}`;
const AVISO = 'Imprimir al 100 %';

/** Páginas en el orden en que salen: frente de una hoja y, detrás, sus reversos. */
const paginasDe = (hojas, reverso, papel) =>
  hojas.flatMap((h) => [{ ...h, imagenes: h.carnets }, ...(reverso ? [{ ...h, imagenes: new Array(porHoja(papel)).fill(reverso), dorso: true }] : [])]);

async function hojasAPdf(hojas, reverso, papel, titulo) {
  const bytes = new Map();
  const leer = async (blob) => { if (!bytes.has(blob)) bytes.set(blob, await aBytes(blob)); return bytes.get(blob); };
  const paginas = [];
  for (const h of paginasDe(hojas, reverso, papel)) {
    const pl = plantilla(papel, h.imagenes.length);
    const imagenes = [];
    for (const [i, blob] of h.imagenes.entries()) imagenes.push({ jpeg: await leer(blob), px: Math.round(ANCHO * PX), py: Math.round(ALTO * PX), ...pl.cajas[i], w: ANCHO, h: ALTO });
    const y = pl.y0 - 1.1;
    paginas.push({ ancho: pl.ancho, alto: pl.alto, imagenes, lineas: pl.lineas, textos: [{ x: pl.x0 + 2, y, pt: 6, texto: rotulo(h) + (h.dorso ? ' · reverso' : '') }, { x: pl.x0 + PAPELES[papel].columnas * ANCHO - 20, y, pt: 6, texto: AVISO }] });
  }
  return crearPdf(paginas, titulo);
}

async function imprimirHojas(hojas, reverso, papel) {
  const NS = 'http://www.w3.org/2000/svg';
  const hoja = $('#hoja-impresion');
  const urls = new Map();
  const urlDe = (b) => { if (!urls.has(b)) urls.set(b, URL.createObjectURL(b)); return urls.get(b); };
  hoja.replaceChildren(
    ...paginasDe(hojas, reverso, papel).map((h) => {
      const pl = plantilla(papel, h.imagenes.length);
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
        h.imagenes.map((b, i) => el('img', { src: urlDe(b), alt: '', style: `left:${pl.cajas[i].x}mm;top:${pl.cajas[i].y}mm;width:${ANCHO}mm;height:${ALTO}mm` })),
        svg,
        el('p', { style: `left:${pl.x0 + 2}mm;top:${pl.y0 - 3.1}mm;width:${PAPELES[papel].columnas * ANCHO - 4}mm` }, el('span', { text: rotulo(h) + (h.dorso ? ' · reverso' : '') }), el('span', { text: AVISO })),
      );
    }),
  );
  await Promise.all([...hoja.querySelectorAll('img')].map((i) => i.decode()));
  // Solo mientras se imprimen carnets: hoja sin márgenes y del papel elegido
  const estilo = el('style', { text: `@media print { @page { size: ${PAPELES[papel].css}; margin: 0; } }` });
  document.head.append(estilo);
  window.addEventListener('afterprint', () => { hoja.replaceChildren(); estilo.remove(); urls.forEach((u) => URL.revokeObjectURL(u)); }, { once: true });
  window.print();
}

/* ------------------------------------------------------------------ */
/* Pantalla                                                            */
/* ------------------------------------------------------------------ */

const archivo = (s) => normalizar(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'jugador';

export function iniciarCarnets({ api, getJugadores, getAjustes, retratos, equipoDe, toast }) {
  const dlg = $('#dlg-carnets');
  const dlgUno = $('#dlg-carnet');
  const campos = { papel: $('#ca-papel'), reverso: $('#ca-reverso'), juntar: $('#ca-juntar') };
  let ocupado = false;
  let actual = null; // jugador del carnet individual

  // Se recuerdan en este dispositivo para no elegirlos cada vez
  try {
    const g = JSON.parse(localStorage.getItem('carnets2') || '{}');
    if (PAPELES[g.papel]) campos.papel.value = g.papel;
    for (const k of ['reverso', 'juntar']) if (typeof g[k] === 'boolean') campos[k].checked = g[k];
  } catch { /* sin almacenamiento: se usan los valores por defecto */ }
  const opciones = () => ({ papel: campos.papel.value, reverso: campos.reverso.checked, juntar: campos.juntar.checked });
  for (const c of Object.values(campos)) c.addEventListener('change', () => { pintar(); try { localStorage.setItem('carnets2', JSON.stringify(opciones())); } catch { /* igual */ } });

  const conCarnet = () => getJugadores().filter((p) => estadoDe(p) === 'activo' && esJugador(p));
  const pendientes = () => conCarnet().filter((p) => carnetPendiente(p, getAjustes()));

  /** Prepara las hojas y las descarga o imprime. `grupos`: uno por equipo. */
  async function producir(modo, grupos, nombre, estado) {
    if (ocupado) return toast('Espera a que termine el anterior.');
    ocupado = true;
    estado.hidden = false;
    try {
      const op = opciones();
      const ajustes = getAjustes();
      const total = grupos.reduce((t, g) => t + g.jugadores.length, 0);
      const hojas = repartir(grupos, op.papel, op.juntar);
      const lista = hojas.flatMap((h) => h.jugadores.map((p) => ({ id: p.id, huella: huellaCarnet(p, ajustes) })));
      let hechos = 0;
      for (const h of hojas) {
        h.carnets = [];
        for (const p of await retratos.conFotos(h.jugadores)) {
          const canvas = await dibujarCarnet(p, equipoDe(p.equipo), ajustes);
          h.carnets.push(await aBlob(canvas, 'image/jpeg', 0.92));
          canvas.width = 0; // libera la memoria enseguida (importa en teléfonos)
          estado.textContent = `Preparando carnets… ${++hechos} de ${total}`;
        }
      }
      const reverso = op.reverso ? await aBlob(await dibujarReverso(), 'image/jpeg', 0.92) : null;
      const resumen = `${plural(total, 'carnet', 'carnets')} en ${plural(hojas.length, 'hoja', 'hojas')}${reverso ? ' por los dos lados' : ''}`;
      const consejo = `Imprime al 100 %${reverso ? `, a doble cara, volteando por el borde ${PAPELES[op.papel].voltear}` : ''}.`;
      const marcar = el('button', { type: 'button', class: 'btn secundario peq', text: 'Ya están impresos', onclick: () => marcarImpresos(lista, estado) });
      if (modo === 'pdf') {
        descargar(await hojasAPdf(hojas, reverso, op.papel, `Carnets ${nombre}`), `carnets-${archivo(nombre)}.pdf`);
        estado.replaceChildren(el('span', { text: `Listo: ${resumen}. Revisa tus descargas. ${consejo}` }), marcar);
      } else {
        estado.replaceChildren(el('span', { text: `${resumen}. ${consejo}` }), marcar);
        await imprimirHojas(hojas, reverso, op.papel);
      }
    } catch (e) {
      console.error(e);
      estado.textContent = 'No se pudieron preparar los carnets. Revisa tu conexión e inténtalo de nuevo.';
    } finally {
      ocupado = false;
    }
  }

  /** Los quita de la lista de pendientes. Vuelven a ella si cambia algo de lo que va impreso. */
  async function marcarImpresos(lista, estado) {
    try {
      await api.marcarCarnets(lista);
      estado.textContent = `${plural(lista.length, 'carnet marcado', 'carnets marcados')} como impreso${lista.length === 1 ? '' : 's'}.`;
    } catch (e) {
      console.error(e);
      toast('No se pudieron marcar como impresos. Revisa tu conexión.', true);
    }
  }

  /* --- Pendientes, todos y por equipo --- */

  function pintar() {
    const op = opciones();
    const [todos, pend] = [conCarnet(), pendientes()];
    const hojas = (lista) => repartir(agruparPorEquipo(lista), op.papel, op.juntar).length;
    const detalle = (lista) => `${plural(lista.length, 'carnet', 'carnets')} · ${plural(hojas(lista), 'hoja', 'hojas')}`;
    $('#ca-ayuda').textContent = `Cada carnet mide 8.5 × 6.8 cm y caben ${porHoja(op.papel)} por hoja. Al imprimir elige tamaño real (100 %)${op.reverso ? ` y doble cara, volteando por el borde ${PAPELES[op.papel].voltear}` : ''}.`;
    $('#ca-pendientes').textContent = pend.length ? `${detalle(pend)}. Son los nuevos y los que cambiaron desde la última impresión.` : 'No hay carnets pendientes.';
    $('#ca-total').textContent = todos.length ? `${detalle(todos)}, incluidos los ya impresos.` : 'Todavía no hay jugadores inscritos en un equipo.';
    for (const m of ['pdf', 'imprimir']) {
      $(`#ca-pend-${m}`).disabled = !pend.length;
      $(`#ca-todos-${m}`).disabled = !todos.length;
    }
    const porImprimir = new Set(pend);
    $('#ca-equipos').replaceChildren(
      ...agruparPorEquipo(todos).map((g) => {
        const sinFoto = g.jugadores.filter((p) => !tieneFoto(p)).length;
        const faltan = g.jugadores.filter((p) => porImprimir.has(p)).length;
        const hojasG = Math.ceil(g.jugadores.length / porHoja(op.papel));
        return el(
          'li',
          { class: 'ca-equipo' },
          el('div', {}, el('strong', { text: g.nombre }), el('span', { text: [plural(g.jugadores.length, 'carnet', 'carnets'), plural(hojasG, 'hoja', 'hojas'), faltan ? plural(faltan, 'pendiente', 'pendientes') : '', sinFoto ? `${sinFoto} sin foto` : ''].filter(Boolean).join(' · ') })),
          el('button', { type: 'button', class: 'btn secundario peq', text: 'Descargar PDF', 'aria-label': `Descargar PDF de ${g.nombre}`, onclick: () => producir('pdf', [g], g.nombre, $('#ca-estado')) }),
          el('button', { type: 'button', class: 'btn secundario peq', text: 'Imprimir', 'aria-label': `Imprimir ${g.nombre}`, onclick: () => producir('imprimir', [g], g.nombre, $('#ca-estado')) }),
        );
      }),
    );
  }
  $('#btn-carnets').addEventListener('click', () => { if (!ocupado) $('#ca-estado').hidden = true; pintar(); dlg.showModal(); });
  for (const m of ['pdf', 'imprimir']) {
    $(`#ca-pend-${m}`).addEventListener('click', () => producir(m, agruparPorEquipo(pendientes()), 'pendientes', $('#ca-estado')));
    $(`#ca-todos-${m}`).addEventListener('click', () => producir(m, agruparPorEquipo(conCarnet()), 'todos los equipos', $('#ca-estado')));
  }

  /* --- Un jugador --- */

  async function abrirUno(p) {
    $('#cu-estado').hidden = true;
    $('#cu-vista').replaceChildren(el('p', { class: 'cargando', text: 'Preparando el carnet…' }));
    dlgUno.showModal();
    await mostrarUno(p);
  }

  async function mostrarUno(p) {
    actual = p;
    const vista = $('#cu-vista');
    try {
      const [conFoto] = await retratos.conFotos([p]);
      const frente = await dibujarCarnet(conFoto, equipoDe(p.equipo), getAjustes());
      const reverso = await dibujarReverso();
      if (actual !== p) return;
      frente.setAttribute('role', 'img');
      frente.setAttribute('aria-label', `Carnet de ${nombreCompleto(p)}`);
      reverso.setAttribute('role', 'img');
      reverso.setAttribute('aria-label', 'Reverso del carnet');
      vista.replaceChildren(frente, reverso);
    } catch (e) {
      console.error(e);
      if (actual === p) vista.replaceChildren(el('p', { class: 'cargando', text: 'No se pudo preparar el carnet.' }));
    }
  }
  const uno = (modo) => actual && producir(modo, agruparPorEquipo([actual]), nombreCompleto(actual), $('#cu-estado'));
  $('#cu-pdf').addEventListener('click', () => uno('pdf'));
  $('#cu-imprimir').addEventListener('click', () => uno('imprimir'));
  $('#cu-imagen').addEventListener('click', async () => {
    const canvas = $('#cu-vista canvas');
    if (canvas) descargar(await aBlob(canvas, 'image/png'), `carnet-${archivo(nombreCompleto(actual))}.png`);
  });

  /** Cambió el plantel: se actualizan los equipos y los totales, y el carnet que se está viendo. */
  function refrescar() {
    if (dlg.open) pintar();
    if (!dlgUno.open || !actual) return;
    const p = getJugadores().find((x) => x.id === actual.id);
    if (p && p !== actual) mostrarUno(p);
  }

  return { abrirUno, refrescar, pendientes };
}
