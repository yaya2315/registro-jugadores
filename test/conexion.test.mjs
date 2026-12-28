// La conexión en vivo se recupera sola: escuchas que fallan, vuelta del segundo plano y lecturas cruzadas.
import assert from 'node:assert/strict';
import { crearConexion } from '../js/conexion.js';

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const pasos = [];
const ventana = Object.assign(new EventTarget(), { document: Object.assign(new EventTarget(), { hidden: false }) });
const c = crearConexion({ cortar: async () => { pasos.push('cortar'); await espera(10); }, reabrir: async () => { pasos.push('reabrir'); }, ventana, esperaMs: 20 });

// 1) Una escucha que falla se vuelve a abrir, y solo se avisa una vez por racha
const abiertas = [];
let avisos = 0;
let cerradas = 0;
const parar = c.sostener((ok, mal) => { abiertas.push({ ok, mal }); return () => cerradas++; }, () => avisos++);
abiertas[0].mal(new Error('x'));
await espera(40);
assert.equal(abiertas.length, 2);
abiertas[1].mal(new Error('x'));
assert.equal(avisos, 1);
// 2) Al volver la señal no se espera el turno
ventana.dispatchEvent(new Event('online'));
assert.equal(abiertas.length, 3);
abiertas[2].ok(); // llegaron datos: termina la racha
abiertas[2].mal(new Error('x'));
assert.equal(avisos, 2);
parar();
await espera(60);
assert.equal(abiertas.length, 3, 'al dejar de escuchar no se reintenta');
assert.equal(cerradas, 1);

// 3) Una salida corta no reconecta; una larga, sí (una sola vez aunque se pida dos)
const irse = async (ms) => {
  const real = Date.now;
  const t = real();
  Date.now = () => t;
  ventana.document.hidden = true;
  ventana.document.dispatchEvent(new Event('visibilitychange'));
  Date.now = () => t + ms;
  ventana.document.hidden = false;
  ventana.document.dispatchEvent(new Event('visibilitychange'));
  Date.now = real;
};
await irse(500);
assert.deepEqual(pasos, []);
await irse(5000);
await c.reconectar();
assert.deepEqual(pasos, ['cortar', 'reabrir']);

// 4) Una lectura que se cruza con la reconexión se repite; un error de verdad, no
let n = 0;
const cruzada = c.leer(async () => { n++; if (n === 1) { await espera(5); throw new Error('sin conexión'); } return 'bien'; });
await espera(1);
c.reconectar();
assert.equal(await cruzada, 'bien');
n = 0;
await assert.rejects(c.leer(async () => { n++; throw new Error('permiso'); }));
assert.equal(n, 1);
console.log('conexión: todas las pruebas pasaron');
