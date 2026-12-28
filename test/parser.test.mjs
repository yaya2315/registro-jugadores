import assert from 'node:assert/strict';
import { parsearDocumento, parsearLecturas, fechasExactas, masVotado, duiCreible, validarDUI, formatearDUI, claveDocumento } from '../js/parser.js';

// Clave de documento: la misma persona escrita de formas distintas da la misma clave
assert.equal(claveDocumento('dui', '05482135-1'), '054821351');
assert.equal(claveDocumento('dui', '0548 2135 1'), '054821351');
assert.equal(claveDocumento('dui', ' 054821351 '), '054821351');
assert.equal(claveDocumento('dui', '12345'), ''); // incompleto: no se compara
assert.equal(claveDocumento('dui', ''), '');
assert.equal(claveDocumento('carnet', ' fb-00123 '), 'FB00123');
assert.equal(claveDocumento('carnet', 'FB/00-123'), 'FB00123');
assert.equal(claveDocumento('carnet', 'ab'), '');
assert.equal(claveDocumento('carnet', undefined), '');

// Dígito verificador
assert.equal(validarDUI('12345678-4'), true);
assert.equal(validarDUI('12345678-5'), false);
assert.equal(validarDUI('00000000-0'), true);
assert.equal(validarDUI('1234'), false);
assert.equal(formatearDUI('123456784'), '12345678-4');

// DUI típico (texto tal como podría salir del OCR)
const dui = `REPUBLICA DE EL SALVADOR
DOCUMENTO UNICO DE IDENTIDAD
APELLIDOS / SURNAMES
PÉREZ MARTÍNEZ
NOMBRES / GIVEN NAMES
JUAN CARLOS
SEXO / SEX  M
FECHA DE NACIMIENTO / DATE OF BIRTH
14 JUNIO 1998
12345678-4`;
let r = parsearDocumento('DUI', dui);
assert.equal(r.numero, '12345678-4');
assert.equal(r.apellidos, 'Pérez Martínez');
assert.equal(r.nombres, 'Juan Carlos');
assert.equal(r.fechaNacimiento, '1998-06-14');

// Etiqueta y valor en la misma línea, fecha numérica, O en lugar de 0
r = parsearDocumento('DUI', `Apellidos: Lopez Garcia\nNombres: Maria Jose\nNacimiento 03/11/2001\nDUI 0123456O-7`);
assert.equal(r.apellidos, 'Lopez Garcia');
assert.equal(r.nombres, 'Maria Jose');
assert.equal(r.fechaNacimiento, '2001-11-03');
assert.match(r.numero, /^\d{8}-\d$/);

// La fecha de emisión/vencimiento no debe ganar a la de nacimiento
r = parsearDocumento('DUI', `FECHA DE NACIMIENTO 01 ENE 2000\nFECHA DE EMISION 05/05/2023\n12345678-4`);
assert.equal(r.fechaNacimiento, '2000-01-01');

// Carnet de fútbol
r = parsearDocumento('CARNET', `LIGA MAYOR\nCARNET No. FB-00123\nNOMBRE: Luis Alberto\nAPELLIDO: Ramos\nEQUIPO: Aguilas FC`);
assert.equal(r.numero, 'FB-00123');
assert.equal(r.nombres, 'Luis Alberto');
assert.equal(r.apellidos, 'Ramos');
assert.equal(r.equipo, 'Aguilas Fc');

// --- Número del DUI: casos que antes se escapaban ---
assert.equal(validarDUI('05482135-1'), true);

// Número partido en dos por el OCR
r = parsearDocumento('DUI', 'DOCUMENTO UNICO DE IDENTIDAD\n0548 2135-1\nSEXO M');
assert.equal(r.numero, '05482135-1');

// Entre dos candidatos gana el que cumple el dígito verificador
r = parsearDocumento('DUI', 'EMISION 20231105 7\nNUMERO 05482135-1');
assert.equal(r.numero, '05482135-1');

// El texto completo no trae el número, pero la lectura de dígitos sí (con espacios sueltos)
r = parsearDocumento('DUI', 'REPUBLICA DE EL SALVADOR\nAPELLIDOS\nGARCIA', '05 48 21 35 1\n1998\n');
assert.equal(r.numero, '05482135-1');

// Lectura de dígitos con guion
r = parsearDocumento('DUI', 'texto sin numero', '\n05482135-1\n');
assert.equal(r.numero, '05482135-1');

// Zona legible por máquina del reverso
r = parsearDocumento('DUI', 'IDSLV054821351<<<<<<<<<<<<<<<\n9806143M3001012SLV<<<<<<<<<<<0');
assert.equal(r.numero, '05482135-1');

// Líneas de dígitos largas (teléfonos, etc.) no se confunden con el DUI
r = parsearDocumento('DUI', 'sin numero', '2234567890123\n');
assert.equal(r.numero, '');

// Texto basura no debe romper nada
r = parsearDocumento('DUI', '###  ~~ \n\n  ');
assert.deepEqual(r, { numero: '', nombres: '', apellidos: '', fechaNacimiento: '', equipo: '' });

// --- Diseño nuevo del DUI ---
const nuevo = (ap, no) => `Apellidos/ Surname\n${ap}\nNombres/ Given names\n${no}\nConocido por/ Known as\nGénero/ Gender\nM\nLugar de nacimiento/ Place of birth\nSONSONATE\nFecha de nacimiento/ Date of birth\n18/03/1987\nFecha de expedición/ Date of issue\n11/05/2015`;
r = parsearDocumento('DUI', nuevo('MUÑOZ PEÑATE', 'JOSÉ ANTONIO'));
assert.deepEqual([r.apellidos, r.nombres, r.fechaNacimiento], ['Muñoz Peñate', 'José Antonio', '1987-03-18']);
r = parsearDocumento('DUI', nuevo('HERNÁNDEZ DE LA O', '~~').replace('Apellidos/ Surname', 'Apeltidos/ Surnarne'));
assert.deepEqual([r.apellidos, r.nombres], ['Hernández De La O', '']); // "Conocido por" nunca es un nombre
r = parsearDocumento('DUI', nuevo('IRMA', 'ENDER JAMES')); // nombres parecidos a "Firma", "Gender" y "Names"
assert.deepEqual([r.apellidos, r.nombres], ['Irma', 'Ender James']);
// Expedición y vencimiento no pueden ser la fecha de nacimiento
assert.equal(parsearDocumento('DUI', 'Date of issue 11/05/2015\n10/05/2023').fechaNacimiento, '');
assert.deepEqual(fechasExactas('2510712001'), ['2001-07-25']); // las barras leídas como 1 y 7
assert.deepEqual(fechasExactas('11/05/2023'), []);
assert.deepEqual(masVotado(['MUÑOZ PENATE', 'MUNOZ PEÑATE', 'OTRA']), { valor: 'MUÑOZ PEÑATE', seguro: true });
assert.deepEqual(masVotado(['JOSÉ AN TONIO', 'JOSÉ ANTONIO', 'JOSE ANTONIO']), { valor: 'JOSÉ ANTONIO', seguro: true });
assert.equal(parsearDocumento('DUI', nuevo('HERNANDEZDE LAO', 'ANA')).apellidos, 'Hernandez De La O');
// Lecturas con posiciones: la etiqueta mal leída no debe hacer perder el primer apellido, ni dejarlo vacío
{
  const fila = (y, ...ps) => { const palabras = ps.map(([t, x0, conf = 95]) => ({ t, conf, x0, x1: x0 + t.length * 12, y0: y, y1: y + 20 })); return { texto: ps.map((p) => p[0]).join(' '), x0: palabras[0].x0, x1: palabras.at(-1).x1, y0: y, y1: y + 20, palabras }; };
  const leer = (...lineas) => { const p = { texto: lineas.map((l) => l.texto).join('\n'), lineas }; return parsearLecturas('DUI', [{ pasadas: [p, p], numeros: [], fechas: [] }]); };
  const nombres = [fila(80, ['Nombres/', 100], ['Given', 210], ['names', 280]), fila(110, ['WILLIAM', 100], ['ERNESTO', 200])];
  const a = leer(fila(10, ['Apeibdos/', 100, 27], ['Sumame', 220, 90]), fila(40, ['VÁSQUEZ', 100, 55], ['QUINTANILLA', 200]), ...nombres);
  assert.equal(a.apellidos, 'Vásquez Quintanilla');
  assert.equal(a.nombres, 'William Ernesto');
  const b = leer(fila(0, ['EL', 100], ['SALVADOR', 140]), fila(40, ['HERNÁNDEZ', 100], ['DE', 220], ['LA', 250], ['O', 280]), ...nombres);
  assert.equal(b.apellidos, 'Hernández De La O');
  const c = leer(fila(10, ['Apellidos/', 100], ['Surname', 230]), fila(40, ['VÁSQUEZ', 100, 12], ['QUINTANILLA', 200]), ...nombres);
  assert.ok(c.dudosos.includes('apellidos'), 'si se pierde una palabra, se avisa');
  assert.equal(leer(fila(20, ['EL', 100], ['SALVADOR', 140]), ...nombres).apellidos, '', 'el encabezado no es un apellido');
}
assert.equal(parsearDocumento('DUI', nuevo('HERNANDEZDELAO', 'ANA')).apellidos, 'Hernandez De La O');
assert.equal(parsearDocumento('DUI', nuevo('FLORES DE LA ROSA', 'ANA')).apellidos, 'Flores De La Rosa');
assert.equal(duiCreible('117052023'), false);
// Zona codificada del reverso
r = parsearDocumento('DUI', 'IDSLV054821351<<<<<<<<<<<<<<<<\n8703184M3105105SLV<<<<<<<<<<<0\nMUNOZ<PENATE<<JOSE<ANTONIO<<<<');
assert.deepEqual(r, { numero: '05482135-1', nombres: 'Jose Antonio', apellidos: 'Munoz Penate', fechaNacimiento: r.fechaNacimiento, equipo: '' });
// Lo que solo se leyó una vez queda marcado para revisar
assert.deepEqual(parsearLecturas('DUI', [{ numeros: [['054821351', 1]] }]).dudosos, ['numero']);
assert.deepEqual(parsearLecturas('DUI', [{ numeros: [['054821351', 2]] }]).dudosos, []);
assert.deepEqual(parsearLecturas('DUI', [{ texto: 'borrador anterior', numeros: undefined }]).numero, '');

console.log('parser: todas las pruebas pasaron');
