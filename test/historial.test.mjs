// Historial (qué se anota y cuándo) y contraseñas propias, contra un Firebase simulado.
import assert from 'node:assert/strict';
import { compararJugador, compararEquipo } from '../js/historial.js';
import { crear } from '../js/backend-firebase.js';

/* --- Qué cambió --- */
const ana = { nombres: 'Ana', apellidos: 'Paz', equipo: 'Tigres', fechaNacimiento: '2001-06-14', dui: '05482135-1', foto: 'A' };
assert.deepEqual(compararJugador(ana, { ...ana }), []);
assert.deepEqual(compararJugador(ana, { ...ana, equipo: 'Águilas', fechaNacimiento: '2002-06-14' }), [
  { campo: 'Nacimiento', antes: '14/06/2001', despues: '14/06/2002' },
  { campo: 'Equipo', antes: 'Tigres', despues: 'Águilas' },
]);
const conFotos = compararJugador(ana, { ...ana }, { retrato: 'data:X', dui_frente: 'data:SECRETO', carnet_frente: null });
assert.deepEqual(conFotos.map((c) => `${c.campo}: ${c.despues}`), ['Foto del jugador: agregada o cambiada', 'Foto DUI frente: agregada o cambiada', 'Foto carnet frente: quitada']);
assert.ok(!JSON.stringify(conFotos).includes('SECRETO'), 'las fotos no se copian al historial');
assert.deepEqual(compararJugador(null, { nombres: 'Leo', apellidos: '', foto: '' }), [{ campo: 'Nombres', antes: '', despues: 'Leo' }]);
assert.ok(compararJugador(ana, null).some((c) => c.campo === 'DUI' && c.antes === '05482135-1' && c.despues === ''));
assert.deepEqual(compararJugador({ nombres: 'V', tipo: 'DUI', numero: '1' }, { nombres: 'V', dui: '1' }), []); // formato anterior
assert.deepEqual(compararEquipo({ nombre: 'A', color1: '#1', color2: '#2' }, { nombre: 'B', color1: '#1', color2: '#2' }, 3).map((c) => c.campo), ['Nombre', 'Jugadores actualizados']);

/* --- Firestore simulado --- */
const datos = new Map();
const reglas = { historial: true };
let n = 0;
const negado = () => Object.assign(new Error('permission-denied'), { code: 'permission-denied' });
function escritor() {
  const ops = [];
  return {
    ops,
    set: (r, d) => { ops.push([r, () => datos.set(r.ruta, { ...d })]); },
    update: (r, d) => { ops.push([r, () => datos.set(r.ruta, { ...datos.get(r.ruta), ...d })]); },
    delete: (r) => { ops.push([r, () => datos.delete(r.ruta)]); },
    aplicar() {
      if (!reglas.historial && ops.some(([r]) => r.ruta.startsWith('historial/'))) throw negado();
      ops.forEach(([, f]) => f());
    },
  };
}
const F = {
  getFirestore: () => ({}), serverTimestamp: () => 'HORA', deleteField: () => undefined,
  collection: (_d, ...r) => ({ col: r.join('/') }),
  doc: (a, ...r) => { const ruta = a.col ? `${a.col}/a${++n}` : r.join('/'); return { ruta, id: ruta.split('/').pop() }; },
  writeBatch: () => { const w = escritor(); return { ...w, commit: async () => w.aplicar() }; },
  runTransaction: async (_d, fn) => { const w = escritor(); await fn({ ...w, get: async (r) => ({ exists: () => datos.has(r.ruta), data: () => datos.get(r.ruta) }) }); w.aplicar(); },
};
const cuentas = new Map();
const llamadas = [];
const auth = { currentUser: { email: 'Admin@Correo.com' } };
const A = {
  getAuth: () => auth, inMemoryPersistence: 'memoria',
  initializeAuth: (app, op) => ({ aparte: app.nombre, ...op }),
  createUserWithEmailAndPassword: async (a, correo, clave) => {
    llamadas.push(['crear', a, clave]);
    if (cuentas.has(correo)) throw Object.assign(new Error('ya'), { code: 'auth/email-already-in-use' });
    cuentas.set(correo, clave);
  },
  signOut: async (a) => { llamadas.push(['salir', a]); },
  sendPasswordResetEmail: async (a, correo, op) => { llamadas.push(['enlace', a, correo, op.url]); },
};
globalThis.location = { origin: 'https://sitio', pathname: '/app/' };
const api = await crear({ sdk: { app: { initializeApp: (_c, nombre) => ({ nombre }) }, auth: A, firestore: F } });
const registros = () => [...datos].filter(([k]) => k.startsWith('historial/')).map(([, v]) => v);
const ultimo = () => registros().at(-1);

const { id, sinHistorial } = await api.guardar({ datos: ana, fotos: {}, usuario: 'x' });
assert.equal(sinHistorial, false);
assert.deepEqual([ultimo().accion, ultimo().tipo, ultimo().objetivoId, ultimo().nombre, ultimo().correo, ultimo().cuando], ['crear', 'jugador', id, 'Ana Paz', 'admin@correo.com', 'HORA']);
await api.guardar({ id, datos: { ...ana, equipo: 'Águilas' }, fotos: {}, usuario: 'x' });
assert.deepEqual([ultimo().accion, ultimo().cambios], ['editar', [{ campo: 'Equipo', antes: 'Tigres', despues: 'Águilas' }]]);
let antes = registros().length;
await api.guardar({ id, datos: { ...ana, equipo: 'Águilas' }, fotos: {}, usuario: 'x' });
assert.equal(registros().length, antes, 'guardar sin cambiar nada no se anota');

// Un guardado rechazado por repetido no deja registro
await assert.rejects(api.guardar({ datos: { nombres: 'Otra', dui: '05482135-1' }, fotos: {}, usuario: 'x' }), { code: 'repetido' });
assert.equal(registros().length, antes);

await api.eliminar(id);
assert.deepEqual([ultimo().accion, ultimo().nombre], ['eliminar', 'Ana Paz']);
assert.ok(ultimo().cambios.some((c) => c.antes === '05482135-1'), 'queda qué datos tenía');

await api.crearUsuario({ email: 'leo@correo.com', nombre: 'Leo', admin: false, por: 'x' });
assert.deepEqual([ultimo().tipo, ultimo().accion, ultimo().nombre, ultimo().cambios[0].despues], ['usuario', 'crear', 'leo@correo.com', 'Usuario']);
await api.cambiarRol('leo@correo.com', true);
assert.equal(datos.get('allowed/leo@correo.com').admin, true);
assert.deepEqual(ultimo().cambios, [{ campo: 'Rol', antes: 'Usuario', despues: 'Administrador' }]);
await api.quitarUsuario('leo@correo.com', true);
assert.ok(!datos.has('allowed/leo@correo.com') && ultimo().accion === 'eliminar');

// Reglas viejas (sin historial): se guarda igual y se avisa
reglas.historial = false;
antes = registros().length;
const r = await api.guardar({ datos: { nombres: 'Sin', carnet: 'X-999' }, fotos: {}, usuario: 'x' });
assert.deepEqual([r.sinHistorial, r.sinLlaves, registros().length], [true, false, antes]);
assert.ok(datos.has(`players/${r.id}`));

/* --- Contraseña propia --- */
await api.pedirClave('nueva@correo.com');
const [crearCuenta, salir, enlace] = llamadas;
assert.ok(crearCuenta[1].aparte?.startsWith('alta-') && crearCuenta[1].persistence === 'memoria', 'la cuenta se crea sin tocar la sesión de la app');
assert.ok(crearCuenta[2].length > 40, 'contraseña inicial imposible de adivinar');
assert.equal(salir[0], 'salir');
assert.deepEqual(enlace.slice(1), [auth, 'nueva@correo.com', 'https://sitio/app/']);
const primera = cuentas.get('nueva@correo.com');
await api.pedirClave('nueva@correo.com'); // ya existe: solo se manda otro enlace
assert.equal(cuentas.get('nueva@correo.com'), primera);
assert.equal(llamadas.filter((l) => l[0] === 'enlace').length, 2);
await api.pedirClave('otra@correo.com');
assert.notEqual(cuentas.get('otra@correo.com'), primera);

console.log('historial y contraseñas: todas las pruebas pasaron');
