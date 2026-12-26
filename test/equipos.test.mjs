// Colores y guardado de equipos (contra un Firestore simulado).
import assert from 'node:assert/strict';
import { coloresPorDefecto, equipoSeguro } from '../js/colores.js';
import { crear } from '../js/backend-firebase.js';

// El mismo nombre da siempre los mismos colores, y son válidos
assert.deepEqual(coloresPorDefecto('AGUILAS FC'), coloresPorDefecto('AGUILAS FC'));
for (const n of ['AGUILAS FC', 'HALCONES', 'X', 'ÑANDU 7']) assert.match(coloresPorDefecto(n).color1, /^#[0-9a-f]{6}$/i);

// Datos raros de la base no llegan al dibujo
assert.deepEqual(equipoSeguro({ nombre: 'A', color1: 'red;x', color2: null }), { nombre: 'A', color1: '#10150e', color2: '#8f9688' });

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
    return { set: (r, d) => ops.push(() => datos.set(r.ruta, { ...d })), update: (r, d) => ops.push(() => datos.set(r.ruta, { ...datos.get(r.ruta), ...d })), delete: (r) => ops.push(() => datos.delete(r.ruta)), commit: async () => { lotes.push(ops.length); ops.forEach((o) => o()); } };
  },
};
const api = await crear({ sdk: { app: { initializeApp: () => ({}) }, auth: { getAuth: () => ({}) }, firestore: F } });
const id = await api.guardarEquipo({ nombre: 'Aguilas', color1: '#111111', color2: '#ffffff', patron: 'liso' });
assert.equal(datos.get(`equipos/${id}`).nombre, 'Aguilas');
assert.deepEqual(lotes, [2]); // el equipo y su registro en el historial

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
