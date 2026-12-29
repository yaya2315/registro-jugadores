// Reglas del torneo: códigos, estados, edad, cupo y revisión de fichas.
import assert from 'node:assert/strict';
import * as R from '../js/reglas.js';

// Código: iniciales de los apellidos, sin contar "de", "la"…; con un solo apellido, la del primer nombre y la suya
const pre = (apellidos) => R.prefijoCodigo({ apellidos });
assert.deepEqual(['Quijano Castro', 'Mejía Rivas', 'De León Carranza', 'De la Cruz Ñurinda', 'Vda. de Ávila Peña'].map(pre), ['QC', 'MR', 'LC', 'CN', 'AP']);
assert.equal(R.prefijoCodigo({ nombres: 'Luis Alberto', apellidos: 'Solís' }), 'LS');
assert.equal(R.prefijoCodigo({ nombres: 'Ana', apellidos: 'De la Rosa' }), 'AR');
assert.equal(R.prefijoCodigo({ nombres: 'Pedro' }), 'PX');
assert.equal(R.armarCodigo('QC', 17), 'QC017');
assert.deepEqual(['mr32', 'MR-032', ' mr 0032 ', 'MR000', 'M32', 'Marcos'].map(R.leerCodigo), ['MR032', 'MR032', 'MR032', '', '', '']);
assert.deepEqual(R.codigosEn('1. MR017 Carlos\n2) az3, QC-017 y MR017. DUI 01234567-8'), ['MR017', 'AZ003', 'QC017']);

// Estado y paso de uno a otro
const libre = { id: 'a' }, activo = { id: 'b', equipo: 'Amigos', estado: 'activo' }, baja = { id: 'c', equipo: 'Amigos', estado: 'baja' };
assert.deepEqual([libre, activo, baja, { equipo: 'Viejo' }].map(R.estadoDe), ['libre', 'activo', 'baja', 'activo']); // los de antes no tenían estado
assert.deepEqual(R.transicion(null, 'Amigos'), { equipo: 'Amigos', estado: 'activo', alta: true });
assert.deepEqual(R.transicion(baja, 'AMIGOS '), { equipo: 'AMIGOS', estado: 'baja', alta: false }); // corregir la ficha no lo reinscribe
assert.deepEqual(R.transicion(activo, ''), { equipo: '', estado: '', alta: false });
assert.equal(R.transicion(activo, 'Otro').alta, true);

// Edad ya cumplida: cuenta el día exacto
const aj = R.ajustesSeguros({});
const dia = new Date(2026, 11, 29);
const ed = (f, x = {}) => R.motivoEdad({ fechaNacimiento: f, ...x }, aj, dia);
assert.equal(ed('1993-12-29'), '');
assert.match(ed('1993-12-30'), /Tiene 32 años: cumple 33 el 30\/12\/2026/);
assert.equal(ed('1992-05-01'), '');
assert.match(ed(''), /Falta la fecha/);
assert.equal(ed('2005-01-01', { funcion: 'representante' }), '');

// Entrar a un equipo
const mayor = { fechaNacimiento: '1980-01-01' };
const plantel = Array.from({ length: 20 }, (_, i) => ({ id: `j${i}`, equipo: 'Amigos', estado: 'activo', ...mayor }));
const ctx = { jugadores: plantel, ajustes: aj };
const entra = (p, equipo = 'Amigos', mas = {}) => R.motivoNoEntra({ id: 'x', ...mayor, ...p }, equipo, { ...ctx, ...mas });
assert.match(entra({}), /ya tiene sus 20/);
assert.equal(entra({}, 'Amigos', { sale: plantel[0] }), ''); // uno sale y otro entra
assert.equal(entra({ funcion: 'representante' }), ''); // no ocupa cupo
assert.equal(entra({}, 'Nuevo'), '');
assert.match(entra({ equipo: 'Obreros', estado: 'activo' }, 'Nuevo'), /Ya está inscrito en Obreros/);
assert.match(entra({ equipo: 'Obreros', estado: 'baja' }, 'Nuevo'), /solo puede volver/);
assert.equal(entra({ equipo: 'Nuevo', estado: 'baja' }, 'nuevo'), ''); // reingreso al mismo equipo
assert.match(entra({ fechaNacimiento: '2005-01-01' }, 'Nuevo'), /Tiene 2\d años/);

// Revisión
assert.deepEqual(R.problemas({ nombres: 'A', apellidos: 'B', dui: '12345678-4', inscripcion: '7', fotoV: '1', ...mayor }, aj), []);
assert.deepEqual(R.problemas({ nombres: 'A', apellidos: 'B', dui: '12345678-4', inscripcion: ' ', fotoV: '1', ...mayor }, aj), ['Falta el N.º de inscripción']); // registrado sin ficha
assert.deepEqual(R.problemas({ nombres: 'A', dui: '12345678-9' }, aj), ['Falta la foto', 'Falta la fecha de nacimiento', 'Falta el N.º de inscripción', 'Faltan los apellidos', 'El número de DUI no es válido']);
assert.deepEqual(R.problemas({ apellidos: 'B', dui: '12345678-4', inscripcion: '8', funcion: 'representante' }, aj), []);

// Carnet: pendiente al inscribirse y cuando cambia algo impreso; una nota o el teléfono no cuentan
const p = { ...activo, ...mayor, nombres: 'A', apellidos: 'B', codigo: 'BX001', fotoV: 'q' };
p.carnetDe = R.huellaCarnet(p, aj);
assert.ok(!R.carnetPendiente(p, aj) && !R.carnetPendiente({ ...p, telefono: '7' }, aj));
assert.ok(R.carnetPendiente({ ...p, fotoV: 'r' }, aj) && R.carnetPendiente({ ...p, apellidos: 'C' }, aj) && R.carnetPendiente(p, { ...aj, temporada: '2027' }));
assert.ok(!R.carnetPendiente({ ...p, estado: 'baja', carnetDe: '' }, aj));

// Ajustes raros de la base no rompen nada
assert.equal(R.ajustesSeguros({ cupo: 0, edadMinima: 'x', logo1: 'javascript:1', torneo: 5 }).cupo, 20);
assert.deepEqual(R.ajustesSeguros(null), R.AJUSTES);
console.log('reglas: todas las pruebas pasaron');

// La fecha se compara con lo leído en el DUI y con la edad escrita en la ficha
const hoy = new Date(2026, 11, 29);
assert.deepEqual(R.comprobarFecha('1985-06-14', { fechaDui: '1985-06-14', edadFicha: '41' }, hoy), []);
assert.deepEqual(R.comprobarFecha('1985-06-14', { edadFicha: '39' }, hoy), []); // ficha llenada hace un par de años
assert.match(R.comprobarFecha('1985-06-14', { fechaDui: '1995-06-14' }, hoy)[0], /DUI se leyó 14\/06\/1995/);
assert.match(R.comprobarFecha('1985-06-14', { edadFicha: '31' }, hoy)[0], /dice 31 años, y con esa fecha tendría 41/);
assert.deepEqual(R.comprobarFecha('', { edadFicha: '31' }, hoy), []);
