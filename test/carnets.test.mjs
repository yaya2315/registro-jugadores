// Carnets: orden por equipo, hojas para recortar y estructura del PDF.
import assert from 'node:assert/strict';
import { agruparPorEquipo, plantilla, ANCHO, ALTO, porHoja, PAPELES } from '../js/carnets.js';
import { crearPdf } from '../js/pdf.js';

// Equipos separados aunque el nombre venga escrito distinto; "Sin equipo" al final; orden por apellido
const js = [
  { apellidos: 'Zelaya', equipo: 'Tigres' }, { apellidos: 'Ñurinda', equipo: 'Águilas FC' }, { apellidos: 'Solo', equipo: '' },
  { apellidos: 'Álvarez', equipo: 'aguilas fc ' }, { apellidos: 'Mena', equipo: 'Águilas FC' },
];
const g = agruparPorEquipo(js);
assert.deepEqual(g.map((x) => x.nombre), ['Águilas FC', 'Tigres', 'Sin equipo']);
assert.deepEqual(g[0].jugadores.map((p) => p.apellidos), ['Álvarez', 'Mena', 'Ñurinda']);
assert.equal(g.reduce((t, x) => t + x.jugadores.length, 0), js.length);

// Medida pedida, y los que caben por hoja, sin encimarse y con margen para la impresora
assert.deepEqual([ANCHO, ALTO], [140, 70]);
assert.deepEqual(Object.fromEntries(Object.keys(PAPELES).map((p) => [p, porHoja(p)])), { carta: 3, oficio: 4, a4: 4 });
for (const papel of Object.keys(PAPELES)) {
  const n = porHoja(papel);
  const p = plantilla(papel, n);
  assert.equal(p.cajas.length, n);
  p.cajas.forEach((c, i) => {
    assert.ok(c.x >= 6 && c.y >= 6 && c.x + ANCHO <= p.ancho - 6 && c.y + ALTO <= p.alto - 6, papel);
    if (i) assert.ok(Math.abs(c.y - p.cajas[i - 1].y - ALTO) < 1e-6);
  });
  assert.equal(p.lineas.length, 2 + n + 1); // 2 cortes verticales y uno horizontal entre cada carnet
  assert.equal(plantilla(papel, 1).lineas.length, 4);
}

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
