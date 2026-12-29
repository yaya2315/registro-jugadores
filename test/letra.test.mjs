// Letra a mano: solo se aceptan textos posibles. El modelo se simula: da puntos a los trozos de un texto "escrito".
import assert from 'node:assert/strict';
import { buscar, crearArbol, crearPartidor, fechaConEdad, gramaticaDui, gramaticaFecha, gramaticaLista, gramaticaNombre, leerFechaAMano, palabrasConBono, trozosDeNumeros } from '../js/letra.js';
import { APELLIDOS, NOMBRES } from '../js/nombres.js';

const letras = ['<s>', '<pad>', '</s>', '▁', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzñáéíóúÑÁÉÍÓÚ0123456789-/.'];
const vocab = letras.map((t) => [t, -5]);
const partir = crearPartidor(vocab);
assert.equal(partir('Ana 1').map((i) => letras[i]).join(''), '▁Ana▁1');
const numeros = trozosDeNumeros(vocab);

/** Modelo de mentira: en cada lugar prefiere la letra escrita y, un poco menos, las que se le parecen. */
const modelo = (escrito, parecidas = {}) => {
  const ids = [...partir(escrito), 2];
  return async (caminos) => caminos.map((c) => { const f = new Float32Array(vocab.length).fill(-9); const k = ids[c.length - 1] ?? 2; f[k] = -0.7; for (const p of parecidas[letras[k]] ?? '') f[letras.indexOf(p)] = -0.6; return f; });
};
const arboles = [crearArbol(palabrasConBono(NOMBRES), partir), crearArbol(palabrasConBono(APELLIDOS), partir)];
const op = { pasos: 40 };
// Las letras parecidas ganarían ("Juliau Andrcs"), pero ese nombre no existe; vuelve con sus tildes
let r = await buscar(gramaticaNombre(...arboles), modelo('Julian Andres Mejia', { e: 'c', n: 'u' }), op);
assert.equal(r[0].texto, 'Julián Andrés|Mejía');
r = await buscar(gramaticaNombre(...arboles), modelo('MARIO LOPEZ RIVAS'), op);
assert.equal(r[0].texto, 'Mario|López Rivas');
r = await buscar(gramaticaLista(crearArbol([['Águilas FC', 0], ['Halcones', 0]], partir)), modelo('Halcoues'), op);
assert.equal(r[0].texto, 'Halcones');
// El dígito verificador descarta las lecturas parecidas
r = await buscar(gramaticaDui(numeros), modelo('05482135-1', { 3: '8' }), op);
assert.equal(r[0].texto, '05482135-1');
r = await buscar(gramaticaFecha(numeros), modelo('5-11-1986', { 6: '0' }), op);
assert.deepEqual(r.slice(0, 2).map((x) => x.texto).sort(), ['1980-11-05', '1986-11-05']);
assert.equal(leerFechaAMano('31-2-1980'), '');
assert.equal(leerFechaAMano('5/11/85'), '1985-11-05');
// La edad escrita decide el año dudoso
const f = [{ texto: '1972-03-08', p: 0.6 }, { texto: '1978-03-08', p: 0.4 }];
assert.equal(fechaConEdad(f, [{ texto: '48', p: 1 }], 2026)[0].texto, '1978-03-08');
assert.equal(fechaConEdad(f, [], 2026)[0].texto, '1972-03-08');
// Los apellidos de quienes ya están registrados se suman a la lista
assert.ok(palabrasConBono(APELLIDOS, ['Xolotl Pérez', 'Xolotl']).some(([w]) => w === 'Xolotl'));
console.log('letra: todas las pruebas pasaron');
