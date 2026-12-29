// Marca del carnet: solo la reconoce la app, y cambia con el jugador, los datos y la clave.
import assert from 'node:assert/strict';
import { claveNueva, leerEnlace, marcaDe, revisarMarca } from '../js/marca.js';
import { ajustesSeguros, huellaCarnet } from '../js/reglas.js';

const aj = ajustesSeguros({ torneo: 'Prueba' });
const clave = claveNueva();
assert.match(clave, /^[0-9a-f]{64}$/);
const p = { id: 'a', codigo: 'MR001', nombres: 'Ana', apellidos: 'Mora Ruiz', equipo: 'Leones', fotoV: '1' };
const m = await marcaDe(clave, p, aj);
assert.match(m, /^[A-HJ-NP-Z2-9]{6}$/);
assert.equal(await revisarMarca(clave, p, aj, m.toLowerCase()), 'vigente');
assert.equal(await revisarMarca(clave, p, aj, ''), 'sin-marca');
assert.equal(await revisarMarca(clave, p, aj, 'AAAAAA'), 'falso');
assert.equal(await revisarMarca(clave, { ...p, id: 'b', codigo: 'MR002' }, aj, m), 'falso'); // copiada en otro jugador
assert.equal(await revisarMarca(claveNueva(), p, aj, m), 'falso'); // hecha con otra clave
// Cambió de foto después de imprimirse: legítimo si la app dejó constancia
const q = { ...p, fotoV: '2' };
assert.equal(await revisarMarca(clave, q, aj, m), 'falso');
assert.equal(await revisarMarca(clave, { ...q, carnetsHechos: [huellaCarnet(p, aj)] }, aj, m), 'anterior');
assert.deepEqual(leerEnlace('MR001.7KM2PX'), { codigo: 'MR001', marca: '7KM2PX' });
assert.deepEqual(leerEnlace('MR001'), { codigo: 'MR001', marca: '' });
console.log('marca: todas las pruebas pasaron');
