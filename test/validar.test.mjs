// Ayuda y validación en vivo: neutral mientras se escribe, y clara al salir del campo.
import assert from 'node:assert/strict';
import { conGuion, partirCoincidencia, validarCampo } from '../js/validar.js';
import { ajustesSeguros } from '../js/reglas.js';

const v = (campo, valor, c = {}) => { const r = validarCampo(campo, valor, { ajustes: ajustesSeguros(null), ...c }); return [r.estado, r.texto]; };
// Antes de escribir hay ayuda y no hay error; al salir sin llenarlo, sí
assert.equal(v('nombres', '')[0], '');
assert.equal(v('nombres', '', { dejo: true })[0], 'mal');
assert.equal(v('nombres', 'Ana 3')[0], 'mal');
assert.deepEqual(v('apellidos', 'Mora Ruiz', { codigo: 'MR001' }), ['ok', 'Su código será MR001.']);
// DUI a medias: cuenta lo que falta, sin regañar
assert.deepEqual(v('dui', '0548213'), ['', '2 números más.']);
assert.deepEqual(v('dui', '05482135'), ['', '1 número más.']);
assert.deepEqual(v('dui', '05482135', { dejo: true }), ['aviso', 'Le falta 1 número.']);
assert.equal(v('dui', '05482135-1')[0], 'ok');
assert.equal(v('dui', '05482135-2')[0], 'aviso'); // se puede guardar, pero queda por revisar
assert.equal(v('dui', '05482135-12')[0], 'mal');
assert.equal(v('dui', '', { dejo: true, tieneOtro: true })[0], '');
// Edad
const nacio = (f, funcion) => v('fechaNacimiento', f, { dejo: true, persona: { fechaNacimiento: f, funcion } });
assert.match(nacio('1980-01-01')[1], /años cumplidos/);
assert.equal(nacio('2015-01-01')[0], 'mal');
assert.equal(nacio('2005-01-01', 'representante')[0], 'ok');
assert.equal(nacio('')[0], 'mal');
assert.equal(nacio('', 'representante')[0], '');
// Teléfono y correo
assert.deepEqual([v('telefono', '7000-1234')[0], v('telefono', '+503 7000 1234')[0], v('telefono', '7000', { dejo: true })[0]], ['ok', 'ok', 'aviso']);
assert.deepEqual([v('correo', 'ana')[0], v('correo', 'ana', { dejo: true })[0], v('correo', 'ana@gmail.com')[0], v('correo', 'ana@gmial.com')[0], v('correo', 'ana@gmail.con')[0]], ['', 'mal', 'ok', 'aviso', 'aviso']);
// Guion solo, sin estorbar
assert.deepEqual([conGuion('dui', '054821351'), conGuion('dui', '05482'), conGuion('telefono', '70001234'), conGuion('telefono', '+50370001234')], ['05482135-1', '05482', '7000-1234', '+50370001234']);
// Coincidencia marcada aunque se busque sin tildes
assert.deepEqual(partirCoincidencia('Ibáñez Núñez', 'NUNEZ'), [['Ibáñez ', false], ['Núñez', true]]);
assert.deepEqual(partirCoincidencia('Ana', 'X'), [['Ana', false]]);
console.log('validación: todas las pruebas pasaron');
