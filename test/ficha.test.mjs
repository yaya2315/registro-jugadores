// Ficha de inscripción: casillas y números escritos a mano, y de quién es cada ficha. Datos inventados.
import assert from 'node:assert/strict';
import { datosFicha, duisAMano, etiquetasFicha, fechaAMano, zonasFicha } from '../js/ficha.js';
import { buscarDueno } from '../js/lote.js';

const linea = (y, ...ps) => ({ palabras: ps.map(([t, x]) => ({ t, x0: x, x1: x + t.length * 10, y0: y, y1: y + 14 })) });
const lineas = [
  linea(20, ['SOLICITUD', 100], ['DE', 200], ['INSCRIPCIÓN', 230]),
  linea(200, ['Nombre', 300], ['de', 370], ['Equipo', 400]),
  linea(300, ['Nombre', 200], ['completo', 270], ['del', 360], ['Jugador', 400], ['o', 480], ['Representante', 500]),
  linea(300, ['JUGADOR', 800], ['REPRESENTANTE', 900]),
  linea(400, ['Fecha', 100], ['de', 160], ['Nacimiento', 190], ['Número', 500], ['de', 570], ['DUI', 600]),
  linea(600, ['INSCRIPCIÓN', 100], ['Nº', 220]),
];
const e = etiquetasFicha(lineas);
assert.equal(e.inscripcion.y0, 600); // no la del título
assert.deepEqual([e.dui.x0, e.dui.x1], [500, 630]);
assert.equal(e.jugador.x0, 800); // la casilla, no "nombre completo del jugador"
const z = zonasFicha(e, 1100);
for (const k of ['dui', 'fecha', 'nombre', 'equipo', 'inscripcion', 'jugador', 'representante']) assert.ok(z[k]?.w > 0 && z[k].h > 0 && z[k].x >= 0 && z[k].x + z[k].w <= 1100.01, k);
assert.ok(z.dui.y + z.dui.h <= e.dui.y0); // lo escrito va encima de su etiqueta
assert.deepEqual(zonasFicha({}, 1100), {});

assert.deepEqual(duisAMano('0548 2135 / 1'.replace('/ ', '')), ['054821351']);
assert.deepEqual(duisAMano('05482135-/'), ['054821351']); // el 1 como barra
assert.deepEqual(duisAMano('05482135-2'), []); // dígito verificador
assert.equal(fechaAMano('5 - 11 - 85'), '1985-11-05');
assert.equal(fechaAMano('45-11-85'), '');

assert.deepEqual(datosFicha({ dui: ['05482135-1', 'x'], fecha: [''], inscripcion: ['4512', ' 4512', '451'], funcion: 'jugador' }), { nombres: '', apellidos: '', equipo: '', dui: '05482135-1', fechaNacimiento: '', inscripcion: '4512', funcion: 'jugador', dudosos: ['numero'] });
assert.deepEqual(datosFicha({}), { nombres: '', apellidos: '', equipo: '', dui: '', fechaNacimiento: '', inscripcion: '', funcion: '', dudosos: [] });

assert.deepEqual(datosFicha({ dui: ['05482135-1'], mano: { nombres: 'Ana', apellidos: 'Mora', dui: '12345678-4' } }).dui, '12345678-4');
assert.deepEqual(datosFicha({ mano: { nombres: 'Ana', apellidos: 'Mora' } }).dudosos, ['nombres', 'apellidos']);

// De quién es: seguro solo si nada se contradice
const [a, b] = [{ id: 'a', nombres: 'Ana', dui: '05482135-1', inscripcion: '0100' }, { id: 'b', nombres: 'Beto', dui: '12345678-4', inscripcion: '200' }];
const de = (l) => { const r = buscarDueno(l, [a, b]); return [r.jugador?.id, r.seguro]; };
assert.deepEqual(de({ dui: '05482135-1', inscripcion: '100' }), ['a', true]);
assert.deepEqual(de({ dui: '', inscripcion: '200' }), ['b', true]);
assert.deepEqual(de({ dui: '', inscripcion: '200', dudosos: ['inscripcion'] }), ['b', false]);
assert.deepEqual(de({ dui: '00000000-0', inscripcion: '200' }), ['b', false]);
assert.deepEqual(de({ dui: '05482135-1', inscripcion: '200' }), [undefined, false]);
assert.deepEqual(de({ dui: '', inscripcion: '' }), [undefined, false]);
console.log('ficha: todas las pruebas pasaron');
