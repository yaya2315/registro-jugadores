// Lista al día con pocas lecturas: Firestore simulado que cuenta los documentos leídos.
import assert from 'node:assert/strict';
import { crearPlantel, CADUCA, MARGEN } from '../js/plantel.js';

let reloj = Date.UTC(2027, 0, 10);
const datos = { players: new Map(), documentos: new Map() };
let lecturas = 0;
const oyentes = new Set();
const ts = (ms) => ({ toDate: () => new Date(ms), ms });
const doc = (id, d) => ({ id, data: () => d });
const cumple = (c, d) => !c.donde || (d[c.donde[0]]?.ms ?? -1) > c.donde[1].ms;
function avisar(o) {
  const ahora = new Map([...datos[o.c.col]].filter(([, d]) => cumple(o.c, d)));
  const cambios = [];
  for (const [id, d] of ahora) if (o.vistos.get(id) !== d) { cambios.push({ type: o.vistos.has(id) ? 'modified' : 'added', doc: doc(id, d) }); lecturas++; }
  for (const [id, d] of o.vistos) if (!ahora.has(id)) cambios.push({ type: 'removed', doc: doc(id, d) });
  if (!cambios.length && o.abierto) return;
  o.vistos = ahora; o.abierto = true;
  o.cb({ metadata: { fromCache: false }, docs: [...ahora].map(([id, d]) => doc(id, d)), docChanges: () => cambios });
}
const F = {
  Timestamp: { fromMillis: ts },
  collection: (_d, col) => ({ col }),
  where: (campo, _op, v) => [campo, v],
  query: (c, donde) => ({ ...c, donde }),
  onSnapshot(c, _o, cb) { const o = { c, cb, vistos: new Map() }; oyentes.add(o); queueMicrotask(() => oyentes.has(o) && avisar(o)); return () => oyentes.delete(o); },
  getCountFromServer: async (c) => { lecturas++; return { data: () => ({ count: datos[c.col].size }) }; },
};
const escribir = (id, d) => { datos.players.set(id, { ...datos.players.get(id), ...d, actualizadoEn: ts(reloj) }); [...oyentes].forEach(avisar); };
const borrar = (id) => { datos.players.delete(id); datos.documentos.set(`borrado_${id}`, { jugadorId: id, borradoEn: ts(reloj) }); [...oyentes].forEach(avisar); };
const guardadas = new Map();
const copias = { leer: async (c) => structuredClone(guardadas.get(c)), guardar: async (c, x) => guardadas.set(c, structuredClone(x)) };
const espera = (ms = 15) => new Promise((r) => setTimeout(r, ms));

/** Abre la app en un dispositivo. */
async function abrir() {
  const d = { lista: [], alDia: false };
  lecturas = 0;
  d.cerrar = crearPlantel({ F, db: {}, correo: 'u', copias, ahora: () => reloj, esperaGuardar: 1 }, (lista, e) => Object.assign(d, { lista, ...e }))(() => {}, (e) => { throw e; });
  await espera();
  return d;
}
const ids = (d) => d.lista.map((p) => p.id).sort().join();

// 1500 jugadores, casi todos registrados hace días
for (let i = 0; i < 1500; i++) datos.players.set(`p${i}`, { nombres: `N${i}`, creadoEn: ts(reloj - 9e8 + i) });

// Primera vez: se leen todos, en orden de llegada (el más nuevo primero) y con fechas normales
let d = await abrir();
assert.deepEqual([d.lista.length, d.alDia, d.lista[0].id], [1500, true, 'p1499']);
assert.ok(d.lista[0].creadoEn instanceof Date);
assert.ok(lecturas >= 1500);
// En vivo: alta, cambio y borrado, sin volver a leer lo demás
lecturas = 0;
reloj += MARGEN * 3;
escribir('nuevo', { nombres: 'Nuevo', creadoEn: ts(reloj) });
escribir('p3', { nombres: 'Cambiado' });
borrar('p7'); // uno que no había cambiado: se sabe por la nota de borrado
await espera();
assert.deepEqual([d.lista.length, d.lista[0].id, d.lista.find((p) => p.id === 'p3').nombres, d.lista.some((p) => p.id === 'p7')], [1500, 'nuevo', 'Cambiado', false]);
assert.ok(lecturas <= 3, `${lecturas} lecturas`);
d.cerrar();

// Con la app cerrada, otro teléfono cambia tres cosas
reloj += 3 * 3600e3;
escribir('p5', { nombres: 'De lejos' });
escribir('otro', { nombres: 'Otro', creadoEn: ts(reloj) });
borrar('p9');
d = await abrir();
assert.deepEqual([d.lista.length, d.alDia, d.lista.find((p) => p.id === 'p5').nombres, d.lista.some((p) => p.id === 'p9')], [1500, true, 'De lejos', false]);
assert.ok(lecturas < 12, `abrir costó ${lecturas} lecturas`);
assert.equal(ids(d), [...datos.players.keys()].sort().join());
d.cerrar();

// Alguien borra desde la consola (sin nota): no cuadran los totales y se lee todo
datos.players.delete('p20');
d = await abrir();
assert.deepEqual([d.lista.length, d.lista.some((p) => p.id === 'p20')], [1499, false]);
d.cerrar();

// Un cambio hecho desde la consola (sin fecha) aparece a más tardar al día siguiente
datos.players.set('p30', { ...datos.players.get('p30'), nombres: 'Consola' });
reloj += CADUCA + 1;
d = await abrir();
assert.equal(d.lista.find((p) => p.id === 'p30').nombres, 'Consola');
d.cerrar();
console.log('plantel: todas las pruebas pasaron');
