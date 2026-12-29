// Importación: archivos, títulos, nombres, fechas y reglas. Todos los datos son inventados.
import assert from 'node:assert/strict';
import { armarJugadores, leerCsv, leerDui, leerFecha, leerXlsx, reconocerColumnas, separarNombre } from '../js/tabla.js';
import { ajustesSeguros } from '../js/reglas.js';
import { crearZip } from '../js/zip.js';

// CSV: separador, comillas, saltos dentro de una celda
assert.deepEqual(leerCsv('\uFEFFa;b\r\n"x;""1""";"dos\nlineas"\r\n;\r\n'), [['a', 'b'], ['x;"1"', 'dos\nlineas']]);
assert.deepEqual(leerCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);

// XLSX armado a mano: textos compartidos, en línea, números y celdas salteadas
const xlsx = crearZip([
  { nombre: 'xl/sharedStrings.xml', datos: '<sst><si><t>Nombre</t></si><si><r><t>Ana </t></r><r><t xml:space="preserve">Ruíz &amp; Paz</t></r></si></sst>' },
  { nombre: 'xl/worksheets/sheet1.xml', datos: '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>DUI</t></is></c></row><row r="2"><c r="A2" s="1" t="s"><v>1</v></c><c r="B2"/><c r="C2"><v>54821351</v></c></row></sheetData></worksheet>' },
], new Date());
assert.deepEqual(await leerXlsx(new Uint8Array(await xlsx.arrayBuffer())), [['Nombre', '', 'DUI'], ['Ana Ruíz & Paz', '', '54821351']]);

// Títulos como los del sistema anterior, con una línea de encabezado antes
const filas = [['LISTADO DE JUGADORES'], ['Código jugador', 'Nombre', '# DUI', 'Fecha Nacimiento', '# de Inscripción', 'Edad', 'Tipo de Inscripción', 'Fecha registro', 'Equipo']];
assert.deepEqual(reconocerColumnas(filas), { inicio: 1, titulos: filas[1], mapa: { codigo: 0, nombre: 1, dui: 2, nacimiento: 3, inscripcion: 4, tipo: 6, registro: 7, equipo: 8 } });
assert.deepEqual(reconocerColumnas([['Nombres', 'Apellidos', 'N° Equipo', 'Equipo']]).mapa, { nombres: 0, apellidos: 1, numeroEquipo: 2, equipo: 3 });
assert.deepEqual(reconocerColumnas([['Nombres', 'DUI']]).mapa, { nombre: 0, dui: 1 });

assert.deepEqual(separarNombre('JUAN CARLOS PÉREZ NÚÑEZ'), { nombres: 'Juan Carlos', apellidos: 'Pérez Núñez' });
assert.deepEqual(separarNombre('Ana María de la Cruz López'), { nombres: 'Ana María', apellidos: 'de la Cruz López' });
assert.deepEqual(separarNombre('ROSA DE LA O TEJADA'), { nombres: 'Rosa', apellidos: 'de la O Tejada' });
assert.deepEqual(separarNombre('Luis Mena'), { nombres: 'Luis', apellidos: 'Mena' });
assert.deepEqual(separarNombre('Pérez Núñez Juan Carlos', 'apellidos'), { nombres: 'Juan Carlos', apellidos: 'Pérez Núñez' });
assert.deepEqual(separarNombre('PÉREZ, JUAN'), { nombres: 'Juan', apellidos: 'Pérez' });

assert.equal(leerFecha('05-11-1985'), '1985-11-05');
assert.equal(leerFecha('5/11/85'), '1985-11-05');
assert.equal(leerFecha('11/5/1985', 'mda'), '1985-11-05');
assert.equal(leerFecha('1985-11-05 00:00:00'), '1985-11-05');
assert.equal(leerFecha('31356'), '1985-11-05'); // número de Excel
assert.equal(leerFecha('31/02/1985'), '');
assert.equal(leerFecha('n/a'), '');
assert.equal(leerDui('54821351'), '05482135-1'); // Excel se comió el cero

// Armado: respeta códigos, omite repetidos, no inscribe a quien no cumple o ya no cabe
const mapa = { codigo: 0, nombre: 1, dui: 2, nacimiento: 3, equipo: 4, tipo: 5 };
const r = armarJugadores([
  ['', 'Ana Quijano Castro', '05482135-1', '01-01-1980', 'Amigos', 'Jugador'],
  ['QC001', 'Luis Quiroz Cea', '12345678-4', '01-01-1980', 'AMIGOS', 'Jugador'],
  ['', 'Otra Ana', '054821351', '', '', ''],
  ['', 'Muy Joven Mena', '', '01-01-2010', 'Amigos', ''],
  ['', 'No Cabe Soto', '00000000-0', '01-01-1980', 'Amigos', ''],
  ['', 'Don Rafa Gil', '', '', 'Amigos', 'Representante'],
], { mapa, jugadores: [{ id: 'a', codigo: 'QC002', dui: '' }], ajustes: ajustesSeguros({ cupo: 2 }) });
assert.deepEqual(r.nuevos.map((p) => [p.codigo, p.equipo, p.estado]), [['QC003', 'Amigos', 'activo'], ['QC001', 'Amigos', 'activo'], ['CS001', '', ''], ['RG001', 'Amigos', 'activo']]);
assert.equal(r.repetidos.length, 1);
assert.equal(r.nuevos[2].notas, 'Equipo anterior: Amigos');
assert.match(r.avisos[0].motivo, /ya tiene sus 2 jugadores/);
assert.deepEqual(r.menores.map((m) => m.nombre), ['Muy Joven Mena']); // no cumple la edad: no se ingresa
assert.match(r.menores[0].motivo, /cumple 33/);
assert.equal(r.equipos.size, 1);
assert.equal(new Set(r.nuevos.map((p) => p.codigo)).size, r.nuevos.length);
// El número va por orden de registro, como MR001 y MR002 en la reunión; quien no trae DUI tampoco se repite
const o = armarJugadores([['Roberto Mora Ríos', '20/03/2026', '01-01-1980'], ['Carlos Mata Ruiz', '15/01/2026', '02-02-1981'], ['CARLOS MATA RUIZ', '16/01/2026', '02-02-1981']], { mapa: { nombre: 0, registro: 1, nacimiento: 2 }, jugadores: [], ajustes: ajustesSeguros(null) });
assert.deepEqual(o.nuevos.map((p) => [p.codigo, p.nombres]), [['MR001', 'Carlos'], ['MR002', 'Roberto']]);
assert.equal(o.repetidos.length, 1);
// Mismo nombre y fecha, pero cada quien con su DUI: son dos personas
const h = armarJugadores([['Ana Mora Ruiz', '1-1-1980', '05482135-1'], ['Ana Mora Ruiz', '1-1-1980', '12345678-4'], ['Ana Mora Ruiz', '1-1-1980', '']], { mapa: { nombre: 0, nacimiento: 1, dui: 2 }, jugadores: [], ajustes: ajustesSeguros(null) });
assert.deepEqual([h.nuevos.length, h.repetidos.length], [2, 1]);
console.log('tabla: todas las pruebas pasaron');
