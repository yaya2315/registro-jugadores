// Dibuja la camiseta de cada equipo y se la "pone" al jugador.
//
// La foto guardada es solo la cabeza, sin fondo (ver rostro.js). Aquí se compone, al momento de
// mostrarla, un SVG con: cuello del color de piel de la persona + cabeza + camiseta del equipo.
// Como no se modifica la foto, si el equipo cambia de colores o el jugador cambia de equipo,
// todas las fotos se actualizan solas.
//
// Lienzo: 300 x 400 (3:4). En la foto recortada la cara siempre queda en el mismo sitio, por eso
// las medidas pueden ser fijas.

const NS = 'http://www.w3.org/2000/svg';

export const PATRONES = [
  ['liso', 'Lisa'],
  ['rayas', 'Rayas'],
  ['franjas', 'Franjas'],
  ['mitades', 'Mitades'],
  ['banda', 'Banda'],
  ['mangas', 'Mangas'],
];

export const SIN_EQUIPO = { nombre: '', color1: '#e9eeeb', color2: '#9fb0a8', patron: 'liso' };

const PALETA = [
  ['#c62828', '#ffffff'], ['#1565c0', '#ffffff'], ['#f9c80e', '#1b3a8a'], ['#2e7d32', '#ffffff'],
  ['#111827', '#f59e0b'], ['#ffffff', '#c62828'], ['#6a1b9a', '#ffd54f'], ['#ef6c00', '#111827'],
  ['#0e7490', '#ffffff'], ['#7f1d1d', '#fbbf24'],
];

/* ---------- Colores ---------- */

export const colorValido = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ''));

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (canales) => '#' + canales.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
const oscurecer = (c, k) => hex(rgb(c).map((v) => v * k));

function luminancia(c) {
  const [r, g, b] = rgb(c).map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contraste(a, b) {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Colores fijos para un equipo que todavía no los tiene elegidos: el mismo nombre da siempre los mismos. */
export function coloresPorDefecto(clave) {
  let h = 0;
  for (const c of String(clave)) h = (h * 31 + c.codePointAt(0)) >>> 0;
  const [color1, color2] = PALETA[h % PALETA.length];
  // El diseño también sale del nombre: así es raro que dos equipos queden iguales
  return { color1, color2, patron: PATRONES[(h >>> 7) % PATRONES.length][0] };
}

/** Color del número y de su borde, para que siempre se lea sobre la camiseta. */
export function colorNumero({ color1, color2, patron }) {
  const unSoloFondo = patron === 'liso' || patron === 'mangas';
  if (unSoloFondo && contraste(color1, color2) >= 3) return { relleno: color2, borde: oscurecer(color1, 0.6) };
  const fondos = unSoloFondo ? [color1] : [color1, color2];
  const peor = (c) => Math.min(...fondos.map((f) => contraste(c, f)));
  return peor('#ffffff') >= peor('#111111') ? { relleno: '#ffffff', borde: '#111111' } : { relleno: '#111111', borde: '#ffffff' };
}

/** Descarta valores raros que pudieran venir de la base de datos. */
export const equipoSeguro = (e) => ({
  nombre: String(e?.nombre ?? ''),
  color1: colorValido(e?.color1) ? e.color1 : SIN_EQUIPO.color1,
  color2: colorValido(e?.color2) ? e.color2 : SIN_EQUIPO.color2,
  patron: PATRONES.some(([p]) => p === e?.patron) ? e.patron : 'liso',
});

/* ---------- Dibujo ---------- */

function s(tag, attrs = {}, ...hijos) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  n.append(...hijos.filter(Boolean));
  return n;
}

const CUERPO = 'M106 220C92 236 58 240 40 248C14 260 2 290 -4 330V404H304V330C298 290 286 260 260 248C242 240 208 236 194 220C186 252 114 252 106 220Z';
const MANGA_IZQ = 'M56 242C48 246 44 246 40 248C14 260 2 290 -4 330V404H58C64 350 62 300 56 242Z';
const MANGA_DER = 'M244 242C252 246 256 246 260 248C286 260 298 290 304 330V404H242C236 350 238 300 244 242Z';
const INTERIOR = 'M106 220C118 207 182 207 194 220C186 252 114 252 106 220Z';
const CUELLO_CAMISETA = 'M104 218C112 256 188 256 196 218';

const CUELLO = 'M112 170V222C120 254 180 254 188 222V170Z';
const SOMBRA_CUELLO = 'M112 192C124 230 176 230 188 192V224C178 242 122 242 112 224Z';
const MANDIBULA = 'M20 -10H280V146L226 162C218 184 204 200 188 211C176 219 162 222 150 222C138 222 124 219 112 211C96 200 82 184 74 162L20 146Z';
const CABEZA = { x: 48, y: -4, width: 204, height: 272 };

let contador = 0;

function dibujoPatron(patron, c2) {
  const f = (attrs) => s('rect', { fill: c2, ...attrs });
  switch (patron) {
    case 'rayas': return [18, 72, 126, 180, 234, 288].map((x) => f({ x: x - 3, y: 200, width: 27, height: 210 }));
    case 'franjas': return [262, 314, 366].map((y) => f({ x: -10, y, width: 320, height: 26 }));
    case 'mitades': return [f({ x: 150, y: 200, width: 160, height: 210 })];
    case 'banda': return [s('path', { fill: c2, d: 'M44 236L98 226L262 404H176Z' })];
    case 'mangas': return [s('path', { fill: c2, d: MANGA_IZQ }), s('path', { fill: c2, d: MANGA_DER })];
    default: return [];
  }
}

/** Degradado lineal negro (posición 0-1, opacidad). */
const sombreado = (id, dir, paradas) =>
  s('linearGradient', { id, ...dir }, ...paradas.map(([pos, op, color = '#000']) => s('stop', { offset: pos, 'stop-color': color, 'stop-opacity': op })));

/**
 * Grupo SVG con la camiseta de frente. Sin contornos: el volumen sale de sombras suaves
 * (costados, caída de la tela y pliegues desde las axilas), para que parezca tela y no un dibujo.
 */
function camiseta(equipo, numero, id) {
  const { color1, color2, patron } = equipo;
  const texto = textoNumero(numero);
  return s(
    'g',
    {},
    s('clipPath', { id: `cm${id}` }, s('path', { d: CUERPO })),
    sombreado(`ch${id}`, { x1: 0, y1: 0, x2: 1, y2: 0 }, [[0, 0.32], [0.16, 0.1], [0.36, 0.02], [0.5, 0.05, '#fff'], [0.66, 0.02], [0.84, 0.11], [1, 0.34]]),
    sombreado(`cv${id}`, { x1: 0, y1: 0, x2: 0, y2: 1 }, [[0, 0.02], [0.35, 0], [1, 0.26]]),
    s('filter', { id: `cf${id}`, x: '-20%', y: '-20%', width: '140%', height: '140%' }, s('feGaussianBlur', { stdDeviation: 5 })),
    s(
      'g',
      { 'clip-path': `url(#cm${id})` },
      s('rect', { x: -10, y: 200, width: 320, height: 210, fill: color1 }),
      ...dibujoPatron(patron, color2),
      s(
        'g',
        { filter: `url(#cf${id})`, fill: 'none', 'stroke-linecap': 'round' },
        s('path', { d: 'M58 262C86 286 104 300 112 334M242 262C214 286 198 304 190 340M52 322C60 350 60 380 56 412M248 322C240 350 240 380 244 412', stroke: '#000', 'stroke-opacity': 0.2, 'stroke-width': 9 }),
        s('path', { d: 'M74 254C104 272 124 288 130 316M228 254C200 272 178 290 172 318M20 290C12 320 16 360 20 404', stroke: '#fff', 'stroke-opacity': 0.16, 'stroke-width': 7 }),
        s('path', { d: 'M96 222C108 274 192 274 204 222', stroke: '#000', 'stroke-opacity': 0.3, 'stroke-width': 9 }),
      ),
      s('path', { d: 'M56 242C62 300 64 350 58 404M244 242C238 300 236 350 242 404', fill: 'none', stroke: '#000', 'stroke-opacity': 0.16, 'stroke-width': 1.5 }),
      s('rect', { x: -4, y: 200, width: 308, height: 210, fill: `url(#ch${id})` }),
      s('rect', { x: -4, y: 220, width: 308, height: 184, fill: `url(#cv${id})` }),
    ),
    s('path', { d: CUELLO_CAMISETA, fill: 'none', stroke: oscurecer(color2, 0.72), 'stroke-width': 8 }),
    s('path', { d: 'M105 216.500C113 253 187 253 195 216.500', fill: 'none', stroke: oscurecer(color2, 0.94), 'stroke-width': 5 }),
    texto ? numeroSvg(texto, colorNumero(equipo)) : null,
  );
}

const textoNumero = (n) => String(n || '').replace(/\D/g, '').slice(0, 3);
const LETRA_NUMERO = '"Barlow Condensed", "Arial Narrow", Impact, sans-serif';
const tamanoNumero = (texto) => (texto.length > 2 ? 88 : 108);

function numeroSvg(texto, { relleno, borde }) {
  const t = s('text', {
    x: 150, y: 372, 'text-anchor': 'middle', 'font-family': LETRA_NUMERO, 'font-weight': 700, 'font-size': tamanoNumero(texto),
    fill: relleno, stroke: borde, 'stroke-width': 5, 'stroke-linejoin': 'round', 'paint-order': 'stroke',
  });
  t.textContent = texto;
  return t;
}

/** Solo la camiseta (para la lista de equipos y el editor). */
export function camisetaSvg(equipo, { numero = '' } = {}) {
  const e = equipoSeguro(equipo);
  return s('svg', { viewBox: '-6 198 312 206', 'aria-hidden': 'true', class: 'camiseta' }, s('path', { d: INTERIOR, fill: oscurecer(e.color1, 0.45) }), camiseta(e, numero, ++contador));
}

/** true si la foto es una cabeza recortada sin fondo (las antiguas en JPEG tienen fondo y se muestran tal cual). */
export const esRecorte = (foto) => /^data:image\/(webp|png|svg)/.test(foto || '');

/* ---------- Tono de piel para el cuello ---------- */

const PIEL_BASE = '#b98a68';
const pieles = new Map();

/** Mediana del color en las mejillas: así un reflejo o el holograma del DUI no la alteran. */
function tonoDePiel(foto) {
  if (!pieles.has(foto)) {
    pieles.set(
      foto,
      (async () => {
        const img = new Image();
        img.src = foto;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = 75;
        c.height = 100;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, 75, 100);
        const canales = [[], [], []];
        for (const x of [24, 43]) {
          const d = ctx.getImageData(x, 57, 8, 10).data;
          for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) for (let k = 0; k < 3; k++) canales[k].push(d[i + k]);
        }
        if (canales[0].length < 20) return PIEL_BASE;
        return hex(canales.map((v) => v.sort((a, b) => a - b)[v.length >> 1]));
      })().catch(() => PIEL_BASE),
    );
  }
  return pieles.get(foto);
}

/* ---------- Jugador con camiseta ---------- */

/**
 * @param {{foto?: string, camiseta?: string}} jugador
 * @param {object|null} equipo   equipo con sus colores (null = sin equipo, camiseta neutra)
 * @returns {SVGElement} su propiedad `listo` es una promesa que termina cuando ya se puede imprimir
 */
export function jugadorSvg(jugador, equipo) {
  const e = equipoSeguro(equipo || SIN_EQUIPO);
  const id = ++contador;
  const conFoto = esRecorte(jugador.foto);
  const cuello = s('path', { d: CUELLO, fill: conFoto ? PIEL_BASE : 'currentColor' });

  const cabeza = conFoto
    ? s('image', { href: jugador.foto, ...CABEZA, preserveAspectRatio: 'xMidYMid meet', 'clip-path': `url(#cb${id})` })
    : s('ellipse', { cx: 150, cy: 128, rx: 56, ry: 72, fill: 'currentColor' });

  const svg = s(
    'svg',
    { viewBox: '0 0 300 400', 'aria-hidden': 'true', class: 'jugador-svg' },
    // Bajo la mandíbula se estrecha hasta el cuello: deja fuera restos de la camisa o del holograma
    conFoto ? s('clipPath', { id: `cb${id}` }, s('path', { d: MANDIBULA })) : null,
    s('path', { d: INTERIOR, fill: oscurecer(e.color1, 0.45) }),
    cuello,
    s('path', { d: SOMBRA_CUELLO, fill: '#000', 'fill-opacity': 0.2 }),
    cabeza,
    camiseta(e, jugador.camiseta, id),
  );
  svg.listo = conFoto ? tonoDePiel(jugador.foto).then((c) => cuello.setAttribute('fill', oscurecer(c, 0.92))) : Promise.resolve();
  return svg;
}

/* ---------- El mismo jugador, en un canvas (para los carnets) ---------- */

/** Dibuja un SVG suelto (sin fotos dentro: Safari no siempre las pinta) ocupando 300 x 400 del canvas. */
async function pintarSvg(ctx, ...hijos) {
  const svg = s('svg', { viewBox: '0 0 300 400', width: 900, height: 1200 }, ...hijos);
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
  await img.decode();
  ctx.drawImage(img, 0, 0, 300, 400);
}

/** Dibuja al jugador con su camiseta en la caja 3:4 que empieza en (x, y) y mide `ancho`. */
export async function dibujarJugador(ctx, jugador, equipo, x, y, ancho) {
  const e = equipoSeguro(equipo || SIN_EQUIPO);
  const conFoto = esRecorte(jugador.foto);
  const piel = conFoto ? oscurecer(await tonoDePiel(jugador.foto), 0.92) : '#8f9688';
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(ancho / 300, ancho / 300);
  await pintarSvg(ctx, s('path', { d: INTERIOR, fill: oscurecer(e.color1, 0.45) }), s('path', { d: CUELLO, fill: piel }), s('path', { d: SOMBRA_CUELLO, fill: '#000', 'fill-opacity': 0.2 }));
  if (conFoto) {
    const img = new Image();
    img.src = jugador.foto;
    await img.decode();
    ctx.save();
    ctx.clip(new Path2D(MANDIBULA));
    ctx.drawImage(img, CABEZA.x, CABEZA.y, CABEZA.width, CABEZA.height);
    ctx.restore();
  } else {
    ctx.fillStyle = piel;
    ctx.beginPath();
    ctx.ellipse(150, 128, 56, 72, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  await pintarSvg(ctx, camiseta(e, '', ++contador));
  const texto = textoNumero(jugador.camiseta);
  if (texto) {
    const { relleno, borde } = colorNumero(e);
    ctx.font = `700 ${tamanoNumero(texto)}px ${LETRA_NUMERO}`;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = borde;
    ctx.fillStyle = relleno;
    ctx.strokeText(texto, 150, 372);
    ctx.fillText(texto, 150, 372);
  }
  ctx.restore();
}
