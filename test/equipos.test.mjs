// Colores de camiseta y guardado de equipos (contra un Firestore simulado).
import assert from 'node:assert/strict';
import { PATRONES, colorNumero, coloresPorDefecto, contraste, equipoSeguro, esRecorte } from '../js/camiseta.js';
import { crear } from '../js/backend-firebase.js';

// El mismo nombre da siempre los mismos colores, y son válidos
assert.deepEqual(coloresPorDefecto('AGUILAS FC'), coloresPorDefecto('AGUILAS FC'));
for (const n of ['AGUILAS FC', 'HALCONES', 'X', 'ÑANDU 7']) assert.match(coloresPorDefecto(n).color1, /^#[0-9a-f]{6}$/i);

// El número se lee sobre cualquier combinación: o contrasta él, o contrasta su borde
const colores = ['#ffffff', '#000000', '#c62828', '#1565c0', '#f9c80e', '#2e7d32', '#888888'];
for (const color1 of colores) for (const color2 of colores) for (const [patron] of PATRONES) {
  const n = colorNumero({ color1, color2, patron });
  const fondos = patron === 'liso' || patron === 'mangas' ? [color1] : [color1, color2];
  for (const f of fondos) assert.ok(Math.max(contraste(n.relleno, f), contraste(n.borde, f)) >= 3, `${color1} ${color2} ${patron}`);
}

// Datos raros de la base no llegan al dibujo
assert.deepEqual(equipoSeguro({ nombre: 'A', color1: 'red;x', color2: null, patron: '<svg>' }), { nombre: 'A', color1: '#e9eeeb', color2: '#9fb0a8', patron: 'liso' });
assert.equal(esRecorte('data:image/webp;base64,x'), true);
assert.equal(esRecorte('data:image/png;base64,x'), true);
assert.equal(esRecorte('data:image/jpeg;base64,x'), false); // fotos antiguas, con fondo
assert.equal(esRecorte(''), false);

// Guardar: crea, y al renombrar cambia el nombre en todos sus jugadores sin pasar de 500 escrituras por lote
const datos = new Map();
const lotes = [];
let n = 0;
const F = {
  getFirestore: () => ({}),
  collection: (_d, ...r) => ({ col: r.join('/') }),
  doc: (a, ...r) => { const ruta = a.col ? `${a.col}/a${++n}` : r.join('/'); return { ruta, id: ruta.split('/').pop() }; },
  serverTimestamp: () => 'ts',
  writeBatch: () => {
    const ops = [];
    return { set: (r, d) => ops.push(() => datos.set(r.ruta, { ...d })), update: (r, d) => ops.push(() => datos.set(r.ruta, { ...datos.get(r.ruta), ...d })), commit: async () => { lotes.push(ops.length); ops.forEach((o) => o()); } };
  },
  deleteDoc: async (r) => { datos.delete(r.ruta); },
};
const api = await crear({ sdk: { app: { initializeApp: () => ({}) }, auth: { getAuth: () => ({}) }, firestore: F } });
const id = await api.guardarEquipo({ nombre: 'Aguilas', color1: '#111111', color2: '#ffffff', patron: 'liso' });
assert.equal(datos.get(`equipos/${id}`).nombre, 'Aguilas');
assert.deepEqual(lotes, [1]);

const ids = Array.from({ length: 950 }, (_, i) => `j${i}`);
for (const j of ids) datos.set(`players/${j}`, { nombres: j, equipo: 'Aguilas', dui: 'intacto' });
datos.set('players/otro', { nombres: 'otro', equipo: 'Halcones' });
lotes.length = 0;
assert.equal(await api.guardarEquipo({ id, nombre: 'Águilas FC', color1: '#111111', color2: '#ffffff', patron: 'rayas', jugadoresIds: ids }), id);
assert.ok(lotes.every((l) => l <= 500), String(lotes));
assert.ok(ids.every((j) => datos.get(`players/${j}`).equipo === 'Águilas FC' && datos.get(`players/${j}`).dui === 'intacto'));
assert.equal(datos.get('players/otro').equipo, 'Halcones');
await api.eliminarEquipo(id);
assert.ok(!datos.has(`equipos/${id}`));

console.log('equipos: todas las pruebas pasaron');
