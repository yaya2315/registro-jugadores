// Carnets: orden por equipo, hojas para recortar y estructura del PDF.
import assert from 'node:assert/strict';
import { agruparPorEquipo, letraOculta, lugarDorso, plantilla, repartir, ANCHO, ALTO, porHoja, PAPELES } from '../js/carnets.js';
import { crearPdf } from '../js/pdf.js';
import { crearQr } from '../js/qr.js';

// Equipos separados aunque el nombre venga escrito distinto; "Sin equipo" al final; orden por apellido
const js = [
  { apellidos: 'Zelaya', equipo: 'Tigres' }, { apellidos: 'Ñurinda', equipo: 'Águilas FC' }, { apellidos: 'Solo', equipo: '' },
  { apellidos: 'Álvarez', equipo: 'aguilas fc ' }, { apellidos: 'Mena', equipo: 'Águilas FC' },
];
const g = agruparPorEquipo(js);
assert.deepEqual(g.map((x) => x.nombre), ['Águilas FC', 'Tigres', 'Sin equipo']);
assert.deepEqual(g[0].jugadores.map((p) => p.apellidos), ['Álvarez', 'Mena', 'Ñurinda']);
assert.equal(g.reduce((t, x) => t + x.jugadores.length, 0), js.length);

// Medida pedida; un equipo de 20 en un tabloide; nada encimado ni fuera del papel
assert.deepEqual([ANCHO, ALTO], [85, 68]);
assert.deepEqual(Object.fromEntries(Object.keys(PAPELES).map((p) => [p, porHoja(p)])), { tabloide: 20, carta: 9, oficio: 9, a4: 8 });
for (const papel of Object.keys(PAPELES)) {
  const p = plantilla(papel, porHoja(papel));
  assert.equal(new Set(p.cajas.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`)).size, porHoja(papel));
  for (const c of p.cajas) assert.ok(c.x >= 3 && c.y >= 3 && c.x + ANCHO <= p.ancho - 3 && c.y + ALTO <= p.alto - 3, papel);
  for (const l of p.lineas) assert.ok(l.every((v, i) => v >= 0 && v <= (i % 2 ? p.alto : p.ancho)), papel);
}

// Hojas: cada equipo en las suyas; juntos solo si se pide
const eq = (nombre, n) => ({ nombre, jugadores: Array.from({ length: n }, (_, i) => ({ id: `${nombre}${i}` })) });
const grupos = [eq('A', 20), eq('B', 21), eq('C', 3)];
assert.deepEqual(repartir(grupos, 'tabloide').map((h) => [h.grupo, h.numero, h.total, h.jugadores.length]), [['A', 1, 1, 20], ['B', 1, 2, 20], ['B', 2, 2, 1], ['C', 1, 1, 3]]);
assert.deepEqual(repartir(grupos, 'tabloide', true).map((h) => h.jugadores.length), [20, 20, 4]);

// Doble cara: al voltear la hoja, cada reverso queda justo detrás de su frente
for (const papel of Object.keys(PAPELES)) {
  const { cajas, ancho } = plantilla(papel, porHoja(papel));
  cajas.forEach((c, i) => { const d = cajas[lugarDorso(i, papel)]; assert.ok(Math.abs(ancho - d.x - ANCHO - c.x) < 1e-6 && d.y === c.y, `${papel} ${i}`); });
}
// Las marcas caben en el carnet y llevan el código y la marca de su dueño
for (const lado of ['frente', 'dorso']) for (const t of letraOculta('MR001', '7KM2PX', lado)) assert.ok(t.x >= 0 && t.x + t.ancho <= ANCHO && t.y > t.alto && t.y <= ALTO && t.texto.startsWith('MR001 7KM2PX'));

// QR: tamaño, esquinas y límite (la lectura se comprobó con un lector aparte)
const qr = crearQr('https://yaya2315.github.io/registro-jugadores/?c=QC017');
assert.equal(qr.length, 33);
for (const [f, c] of [[0, 0], [0, 26], [26, 0]]) assert.deepEqual(qr[f + 3].slice(c, c + 7), [1, 0, 1, 1, 1, 0, 1]);
assert.throws(() => crearQr('x'.repeat(63)));

// PDF: la tabla de posiciones apunta exactamente a cada objeto y los textos llevan tildes
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const hoja = { ancho: 215.9, alto: 279.4, imagenes: [{ jpeg, px: 1, py: 1, x: 10, y: 10, w: 54, h: 85.6 }], lineas: [[0, 0, 5, 5]], textos: [{ x: 1, y: 1, pt: 8, texto: 'Águilas (Ñ) \\ €' }] };
const pdf = Buffer.from(await crearPdf([hoja, hoja], 'Prueba').arrayBuffer()).toString('latin1');
const inicio = Number(pdf.match(/startxref\n(\d+)/)[1]);
assert.ok(pdf.slice(inicio).startsWith('xref'));
const filas = pdf.slice(inicio).match(/^\d{10} 00000 n $/gm);
filas.forEach((f, i) => assert.ok(pdf.slice(Number(f.slice(0, 10))).startsWith(`${i + 1} 0 obj`), `objeto ${i + 1}`));
assert.match(pdf, /\/Count 2/);
assert.match(pdf, /MediaBox \[0 0 612 792\]/); // carta exacta
assert.ok(pdf.includes('\\301guilas \\(\\321\\) \\\\ ?'));

console.log('carnets: todas las pruebas pasaron');
