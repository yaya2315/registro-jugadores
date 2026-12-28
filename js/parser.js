// Interpreta el texto que devuelve el OCR de un DUI o carnet de fútbol.
// Es lógica pura (sin DOM) para poder probarla en Node.

const MESES = {
  ENE: 1, FEB: 2, MAR: 3, ABR: 4, MAY: 5, JUN: 6,
  JUL: 7, AGO: 8, SEP: 9, SET: 9, OCT: 10, NOV: 11, DIC: 12,
};

/** Mayúsculas y sin tildes, para comparar etiquetas sin importar el OCR. */
export function normalizar(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase();
}

/** Dígito verificador del DUI salvadoreño (módulo 10, pesos 9..2). */
export function validarDUI(valor) {
  const d = String(valor || '').replace(/\D/g, '');
  if (d.length !== 9) return false;
  let suma = 0;
  for (let i = 0; i < 8; i++) suma += Number(d[i]) * (9 - i);
  const verificador = (10 - (suma % 10)) % 10;
  return verificador === Number(d[8]);
}

/**
 * Clave normalizada de un documento, para saber si dos registros son la misma persona.
 *   DUI    -> sus 9 dígitos ("05482135-1", "0548 2135 1" -> "054821351"); si no hay 9, no se compara.
 *   carnet -> letras y números en mayúsculas ("fb-00123 " -> "FB00123"); mínimo 3 caracteres.
 * Devuelve '' si el número está vacío o incompleto.
 */
export function claveDocumento(tipo, numero) {
  const s = String(numero || '');
  if (tipo === 'dui') {
    const d = s.replace(/\D/g, '');
    return d.length === 9 ? d : '';
  }
  const c = normalizar(s).replace(/[^A-Z0-9]/g, '');
  return c.length >= 3 ? c : '';
}

/** "012345678" -> "01234567-8" */
export function formatearDUI(valor) {
  const d = String(valor || '').replace(/\D/g, '');
  return d.length === 9 ? `${d.slice(0, 8)}-${d[8]}` : String(valor || '').trim();
}

const aDigito = (c) => ({ O: '0', Q: '0', D: '0', I: '1', L: '1', '|': '1', S: '5', B: '8' }[c] ?? c);

const corregirDigitos = (s) => [...s].map(aDigito).join('');

/** Candidatos de 9 dígitos con forma de DUI (8 + verificador), en orden de aparición. */
function candidatosDUI(textoNorm) {
  const patrones = [
    // 12345678-9, 12345678 9, 123456789
    { re: /(?<!\d)(\d{8})\s*[-–—_.]?\s*(\d)(?!\d)/g, arma: (m) => m[1] + m[2] },
    // 1234 5678-9 (el OCR separa el número en dos)
    { re: /(?<!\d)(\d{4})\s(\d{4})\s*[-–—_]\s*(\d)(?!\d)/g, arma: (m) => m[1] + m[2] + m[3] },
    // O/0, I/1, S/5... solo se corrige cuando hay guion, para no inventar números
    { re: /(?<![A-Z0-9])([0-9OQDILSB|]{8})\s*[-–—_]\s*([0-9OQDILSB|])(?![A-Z0-9])/g, arma: (m) => corregirDigitos(m[1] + m[2]) },
  ];
  const salida = [];
  for (const { re, arma } of patrones) {
    for (const m of textoNorm.matchAll(re)) {
      const n = arma(m);
      if (/^\d{9}$/.test(n)) salida.push(n);
    }
  }
  return salida;
}

/** Ventanas de 9 dígitos de líneas "solo números" (lectura de dígitos del OCR). */
function ventanasNumeros(textoNumeros) {
  const salida = [];
  for (const linea of String(textoNumeros || '').split(/\r?\n/)) {
    const d = linea.replace(/\D/g, '');
    if (d.length < 9 || d.length > 10) continue; // más largo = teléfono, fecha pegada, etc.
    for (let i = 0; i + 9 <= d.length; i++) salida.push(d.slice(i, i + 9));
  }
  return salida;
}

/** Todos los números con forma de DUI que hay en un texto (9 dígitos), incluida la zona codificada del reverso. */
export function numerosDUI(texto) {
  const norm = normalizar(texto);
  const mrz = [...norm.matchAll(/SLV\s*([0-9OIL]{9})/g)].map((m) => corregirDigitos(m[1]));
  return [...candidatosDUI(norm), ...mrz, ...(/[A-Z]{3}/.test(norm) ? [] : ventanasNumeros(norm))];
}

/** Cuenta valores repetidos y los ordena por votos. */
export function ordenarVotos(valores) {
  const m = new Map();
  for (const v of valores) if (v) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m].map(([valor, votos]) => ({ valor, votos })).sort((x, y) => y.votos - x.votos);
}

/** Cumple el dígito verificador y empieza en 0, como todos los DUI emitidos (van por los 7 millones). */
export const duiCreible = (n) => validarDUI(n) && String(n).startsWith('0');

/** El número más creíble y, entre iguales, el más votado. */
function elegirDUI(votos) {
  const nota = (n) => validarDUI(n) * 2 + String(n).startsWith('0');
  const orden = [...votos].sort((x, y) => nota(y[0]) - nota(x[0]) || y[1] - x[1]);
  if (!orden.length) return { valor: '', seguro: false };
  const [n, v] = orden[0];
  return { valor: formatearDUI(n), seguro: duiCreible(n) && v >= 2 };
}

function fechaISO(d, m, a) {
  const dia = Number(d), mes = Number(m), anio = Number(a);
  const hoy = new Date().getFullYear();
  if (anio < 1930 || anio > hoy - 3) return null;
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  return `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

function buscarFechas(textoNorm) {
  const fechas = [];
  const num = /(?<!\d)(\d{1,2})\s*[\/\-. |]\s*(\d{1,2})\s*[\/\-. |]\s*(\d{4})(?!\d)/g;
  for (const m of textoNorm.matchAll(num)) {
    const f = fechaISO(m[1], m[2], m[3]);
    if (f) fechas.push({ f, idx: m.index });
  }
  const txt = /(?<!\d)(\d{1,2})\s*(?:DE\s+)?(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|SET|OCT|NOV|DIC)[A-Z]*\.?\s*(?:DE\s+|DEL\s+)?(\d{4})/g;
  for (const m of textoNorm.matchAll(txt)) {
    const f = fechaISO(m[1], MESES[m[2]], m[3]);
    if (f) fechas.push({ f, idx: m.index });
  }
  return fechas;
}

/**
 * ¿Puede ser la fecha de nacimiento de quien tiene este documento? El DUI se saca a los 18 y dura 8 años:
 * sus fechas de expedición y vencimiento siempre son mucho más recientes, así que no se confunden.
 */
const fechaPosible = (tipo) => (f) => Boolean(f) && (tipo !== 'DUI' || Number(f.slice(0, 4)) <= new Date().getFullYear() - 17);

/** Fechas de la zona ampliada del DUI: siempre DD/MM/AAAA, aunque la barra se haya leído como 1 o 7. */
export function fechasExactas(texto) {
  const salida = [];
  for (const m of String(texto).matchAll(/(?<!\d)(\d{2})[\/\-.\s17]?(\d{2})[\/\-.\s17]?((?:19|20)\d{2})(?!\d)/g)) {
    const f = fechaISO(m[1], m[2], m[3]);
    if (fechaPosible('DUI')(f)) salida.push(f);
  }
  return salida;
}

/** La que sigue a "nacimiento"; si no se leyó esa etiqueta, la más antigua: se nace antes de sacar el documento. */
function fechaNacimientoDe(texto, tipo) {
  const norm = normalizar(texto);
  const fechas = buscarFechas(norm).filter((x) => fechaPosible(tipo)(x.f));
  for (const m of norm.matchAll(/NACIMIENTO|NACIM|BIRTH/g)) {
    const resto = norm.slice(m.index);
    const corte = resto.search(/EXPED|EMISI|EXPIR|VENCI|ISSUE|EXPIRY/);
    const despues = fechas.filter((x) => x.idx >= m.index && (corte < 0 || x.idx < m.index + corte)).sort((a, b) => a.idx - b.idx)[0];
    if (despues) return despues.f;
  }
  return fechas.map((x) => x.f).sort()[0] ?? '';
}

/* ---------- Nombres y apellidos ---------- */

const E_APELLIDOS = ['APELLIDOS', 'APELLIDO', 'SURNAME', 'SURNAMES'];
const E_NOMBRES = ['NOMBRES', 'NOMBRE', 'GIVEN', 'NAMES'];
const E_EQUIPO = ['EQUIPO', 'CLUB'];
const E_OTRAS = [
  'CONOCIDO', 'KNOWN', 'GENERO', 'GENDER', 'SEXO', 'SEX', 'LUGAR', 'RESIDENCIA', 'RESIDENCE', 'PLACE', 'FECHA', 'DATE', 'NACIMIENTO', 'BIRTH',
  'EXPEDICION', 'EMISION', 'EXPIRACION', 'VENCIMIENTO', 'ISSUE', 'EXPIRY', 'FIRMA', 'TITULAR', 'HOLDER', 'SIGNATURE', 'DOCUMENTO', 'UNICO',
  'IDENTIDAD', 'IDENTITY', 'NUMERO', 'NUMBER', 'NACIONALIDAD', 'NATIONALITY', 'SALVADORENO', 'SALVADORAN', 'ESTADO', 'PROFESION', 'DOMICILIO',
  'CATEGORIA', 'CARNET', 'CARNE', 'POSICION', 'TEMPORADA', 'TELEFONO', 'EDAD', 'LIGA', 'REPUBLICA', 'REGISTRO', 'NACIONAL', 'DUI',
];

/** Letras de diferencia entre dos palabras (hasta `max`). */
function distancia(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let fila = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nueva = [i];
    for (let j = 1; j <= b.length; j++) nueva[j] = Math.min(fila[j] + 1, nueva[j - 1] + 1, fila[j - 1] + (a[i - 1] !== b[j - 1]));
    fila = nueva;
  }
  return fila[b.length];
}

const esMayusculas = (t) => { const l = t.replace(/[^\p{L}]/gu, ''); return l.length > 0 && l === l.toLocaleUpperCase('es') && l !== l.toLocaleLowerCase('es'); };

/**
 * Qué etiqueta impresa es una palabra, aunque el OCR se coma o cambie letras ("Apeltidos").
 * En el DUI las etiquetas van en minúsculas y los datos en MAYÚSCULAS; por eso una palabra en mayúsculas
 * solo cuenta como etiqueta si es idéntica: si no, "ENDER" o "IRMA" pasarían por "Gender" y "Firma".
 */
function etiquetaDe(palabra) {
  const n = normalizar(palabra).replace(/[^A-Z]/g, '');
  if (n.length < 3) return '';
  const mayus = esMayusculas(palabra);
  const parecida = (lista) => lista.some((e) => {
    if (n === e) return true;
    if (mayus && e.length < 7) return false;
    const max = e.length >= 7 ? 2 : e.length >= 5 ? 1 : 0;
    return max > 0 && distancia(n, e, max) <= (mayus ? 1 : max);
  });
  if (parecida(E_APELLIDOS)) return 'apellidos';
  if (parecida(E_NOMBRES)) return 'nombres';
  if (parecida(E_EQUIPO)) return 'equipo';
  return parecida(E_OTRAS) ? 'otra' : '';
}

const PARTICULAS = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y', 'E', 'O', 'SAN', 'VDA']);
const A_LETRA = { 0: 'O', 1: 'I', 3: 'E', 4: 'A', 5: 'S', 6: 'G', 8: 'B', '|': 'I', '!': 'I' };

/** Deja solo letras; si el OCR metió un dígito dentro de una palabra, lo cambia por la letra parecida. */
function limpiarPalabra(t) {
  let s = String(t).replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, '');
  if ((s.match(/\p{L}/gu) ?? []).length > (s.match(/\d/g) ?? []).length) s = s.replace(/[0134568|!]/g, (c) => A_LETRA[c] ?? c);
  return s.replace(/[^\p{L}'-]/gu, '').replace(/^['-]+|['-]+$/g, '');
}

/** Palabras de una línea que forman un nombre, a partir de donde empieza la columna. `parcial`: se descartó alguna que parecía parte. */
function valorDeLinea(palabras, { x0, mixto }) {
  const salida = [];
  salida.parcial = false;
  let anterior = null;
  for (const p of palabras) {
    const t = /^[0QC]$/.test(p.t) && salida.at(-1)?.t === 'LA' ? 'O' : limpiarPalabra(p.t);
    const alto = p.y1 != null ? p.y1 - p.y0 : 0;
    const pareceNombre = t.length > 2 && esMayusculas(t);
    if (alto && x0 != null && p.x0 < x0 - alto * 1.2) { salida.parcial ||= pareceNombre; continue; } // manchas a la izquierda de la columna
    if (alto && anterior && p.x0 - anterior.x1 > alto * 2.5) break; // ya es otra columna
    if (!t || p.conf < 30) { salida.parcial ||= pareceNombre; continue; }
    if (!mixto && !esMayusculas(t)) { if (salida.length) break; continue; }
    if (t.length < 2 && !PARTICULAS.has(t.toUpperCase())) continue;
    if (t.length === 2 && !PARTICULAS.has(t.toUpperCase()) && p.conf < 75) continue;
    salida.push({ t: t.toLocaleUpperCase('es'), conf: p.conf, x0: p.x0 });
    anterior = p;
  }
  // Una letra suelta al final es ruido, menos en el apellido "De la O"
  while (salida.length && salida.at(-1).t.length < 2 && !(salida.at(-1).t === 'O' && salida.at(-2)?.t === 'LA')) salida.pop();
  return salida;
}

// Espacios que el OCR se come: "HERNANDEZDE LAO" -> "HERNANDEZ DE LA O"
const arreglos = (s) => s.replace(/(\p{L}{3}[ZS]) ?DE ?LA ?O\b/gu, '$1 DE LA O').replace(/(\p{L}{3}[ZS])DE (?=LA|EL|LOS)/gu, '$1 DE ').replace(/\bDELAO\b/g, 'DE LA O').replace(/\bDE LAO\b/g, 'DE LA O').replace(/\bDELA O\b/g, 'DE LA O').replace(/\bDE LA 0\b/g, 'DE LA O');

/** Une en una sola fila lo que el OCR separó ("NOMBRES:" por un lado y "LUIS" por otro) y ordena de arriba a abajo. */
function enFilas(lineas) {
  if (!lineas.length || lineas[0].y0 == null) return lineas;
  const filas = [];
  for (const l of [...lineas].sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1)) {
    const f = filas.at(-1);
    const comun = f ? Math.min(f.y1, l.y1) - Math.max(f.y0, l.y0) : 0;
    if (f && comun > 0.6 * Math.max(f.y1 - f.y0, l.y1 - l.y0)) {
      f.palabras = [...f.palabras, ...l.palabras].sort((a, b) => a.x0 - b.x0);
    } else filas.push({ ...l });
  }
  return filas;
}

/** Dónde empieza la columna: la etiqueta reconocida puede no ser la primera ("Apeibdos/ Surname"), así que se sigue hacia la izquierda. */
function inicioColumna(palabras, k) {
  let i = k;
  while (i > 0) {
    const [a, b] = [palabras[i - 1], palabras[i]];
    if (a.y0 == null || limpiarPalabra(a.t).length < 4 || b.x0 - a.x1 > (b.y1 - b.y0) * 2) break;
    i--;
  }
  return palabras[i].x0;
}

/**
 * Apellidos, nombres y equipo de una lectura. `parciales`: los que quedaron con alguna palabra fuera.
 * `dui`: en el DUI los apellidos siempre van justo encima de "Nombres / Given names"; si su etiqueta no se
 * entendió, se toman de ahí.
 */
function camposDe(lineas, { dui = false } = {}) {
  const salida = { apellidos: '', nombres: '', equipo: '', parciales: [] };
  const marcadas = enFilas(lineas).map((l) => ({ ...l, etiquetas: l.palabras.map((p) => etiquetaDe(p.t)) }));
  for (let i = 0; i < marcadas.length; i++) {
    const l = marcadas[i];
    const k = l.etiquetas.findIndex((e) => e && e !== 'otra');
    if (k < 0) continue;
    const campo = l.etiquetas[k];
    if (salida[campo] || (campo === 'nombres' && l.etiquetas.includes('apellidos') && l.etiquetas.indexOf('apellidos') < k)) continue;
    const poner = (v, c = campo) => { salida[c] = arreglos(v.map((p) => p.t).join(' ')); if (v.parcial) salida.parciales.push(c); };
    // En la misma línea, después de la última etiqueta: "NOMBRE: Luis Alberto"
    const ultima = l.etiquetas.findLastIndex((e) => e);
    const eti = l.palabras[ultima];
    const alLado = l.palabras.slice(ultima + 1);
    const lejos = alLado.length && eti.y0 != null && alLado[0].x0 - eti.x1 > (eti.y1 - eti.y0) * 8;
    const mismo = valorDeLinea(lejos ? [] : alLado, { mixto: /:\s*$/.test(l.palabras[ultima].t) });
    if (mismo.length && mismo.some((p) => p.t.length > 2)) { poner(mismo); continue; }
    // Debajo, hasta la siguiente etiqueta
    const x0 = inicioColumna(l.palabras, k);
    if (dui && campo === 'nombres' && !salida.apellidos && l.y0 != null) {
      for (let j = i - 1; j >= Math.max(0, i - 2); j--) {
        if (marcadas[j].etiquetas.some((e) => e)) break;
        const v = valorDeLinea(marcadas[j].palabras, { x0, mixto: false });
        const alineada = v.length && v.every((p) => p.conf >= 80) && Math.abs(v[0].x0 - x0) < (l.y1 - l.y0) * 2;
        const encabezado = v.some((p) => distancia(normalizar(p.t), 'SALVADOR', 2) <= 2); // "República de El Salvador"
        if (alineada && !encabezado && v.some((p) => p.t.length > 2)) { poner(v, 'apellidos'); break; }
      }
    }
    for (let j = i + 1; j <= i + 2 && j < marcadas.length; j++) {
      if (marcadas[j].etiquetas.some((e) => e)) break;
      const v = valorDeLinea(marcadas[j].palabras, { x0, mixto: false });
      if (v.some((p) => p.t.length > 2)) { poner(v); break; }
    }
  }
  return salida;
}

const desdeTexto = (texto) => String(texto || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
  .map((s) => ({ texto: s, palabras: s.replace(/\//g, ' / ').split(/\s+/).map((t) => ({ t, conf: 90 })) }));

/** El dato más repetido entre las lecturas completas; las que perdieron una palabra solo cuentan si no hay otra. */
function votarCampo(campos, k) {
  const v = masVotado(campos.map((c) => (c.parciales.includes(k) ? '' : c[k])));
  return v.valor ? v : { valor: masVotado(campos.map((c) => c[k])).valor, seguro: false };
}

export const lineasDe = {
  /** ¿Hay apellidos con una N entre vocales y ninguna Ñ? Puede ser una Ñ que perdió la tilde ("MUNOZ"). */
  posibleEnie: (pasadas) => {
    const a = pasadas.map((p) => camposDe(p.lineas, { dui: true }).apellidos).join(' ').normalize('NFC');
    return !a.includes('Ñ') && /[AEIOU]N[AEIOU]/.test(normalizar(a));
  },
  /** ¿Las lecturas del frente de un DUI coinciden en nombres y apellidos? */
  coinciden: (pasadas) => {
    const campos = pasadas.map((p) => camposDe(p.lineas, { dui: true }));
    return ['apellidos', 'nombres'].every((k) => votarCampo(campos, k).seguro);
  },
  hayDatos: (pasadas) => pasadas.some((p) => { const c = camposDe(p.lineas); return c.apellidos || c.nombres; }),
};

/* ---------- Zona codificada del reverso (tres líneas con <<<) ---------- */

/** Dígito de control internacional (pesos 7, 3, 1) de una serie de números. */
const control = (s) => [...s].reduce((n, c, i) => n + Number(c) * [7, 3, 1][i % 3], 0) % 10;

function parsearMRZ(texto) {
  const salida = { apellidos: '', nombres: '', fecha: '' };
  const lineas = normalizar(texto).replace(/[«‹]/g, '<').split(/\r?\n/).map((l) => l.replace(/\s/g, '')).filter((l) => l.length >= 20 && l.includes('<'));
  for (const l of lineas) {
    const n = l.match(/^(\d{6})(\d)[MFX<H]\d{6}\d/);
    if (n && control(n[1]) === Number(n[2])) {
      const aa = Number(n[1].slice(0, 2));
      const siglo = aa > new Date().getFullYear() % 100 ? 1900 : 2000;
      salida.fecha = fechaISO(n[1].slice(4), n[1].slice(2, 4), siglo + aa) ?? '';
    }
    const m = l.match(/^([A-Z]+(?:<[A-Z]+)*)<<([A-Z]+(?:<[A-Z]+)*)<*[A-Z<]{0,3}$/);
    if (m) { salida.apellidos = m[1].replace(/</g, ' '); salida.nombres = m[2].replace(/</g, ' '); }
  }
  return salida;
}

/** Capitaliza: "JUAN CARLOS" -> "Juan Carlos". */
export function capitalizar(s) {
  return String(s || '')
    .toLocaleLowerCase('es')
    .replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase('es'));
}

function buscarNumeroCarnet(texto) {
  const porEtiqueta = /(?:CARNET\s*N[O°º0]?\s*[.:]+|CARNET|CARNE|N[O°º]\.?|NUM(?:ERO)?\.?|ID|FICHA|LICENCIA)\s*[:#.\-]?\s*([A-Z0-9][A-Z0-9\-\/]{2,})/;
  for (const l of normalizar(texto).split(/\r?\n/)) {
    const m = l.match(porEtiqueta);
    if (m && /\d/.test(m[1])) return m[1];
  }
  return '';
}

/**
 * Entre valores leídos varias veces: el más repetido; si empatan, el más largo. Ni las tildes ni los espacios
 * cuentan para comparar ("AN TONIO" y "ANTONIO" son la misma lectura). Las tildes se recuperan al final, porque el OCR suele perderlas, no inventarlas: la Ñ basta con verla una
 * vez y las demás, en la mitad de las lecturas.
 */
export function masVotado(valores) {
  const grupos = new Map();
  for (const v of valores.filter(Boolean)) {
    const k = normalizar(v).replace(/ /g, '');
    grupos.set(k, [...(grupos.get(k) ?? []), v.normalize('NFC')]);
  }
  const grupo = [...grupos].sort((a, b) => b[1].length - a[1].length || b[0].length - a[0].length)[0]?.[1];
  if (!grupo) return { valor: '', seguro: false };
  // La separación más repetida; si empatan, la de menos cortes
  const base = ordenarVotos(grupo.map(normalizar)).sort((a, b) => b.votos - a.votos || a.valor.length - b.valor.length)[0].valor;
  const iguales = grupo.filter((g) => normalizar(g) === base);
  const valor = [...iguales[0]].map((c, i) => {
    const otras = ordenarVotos(iguales.map((g) => [...g][i]).filter((x) => x && normalizar(x) !== x));
    const mejor = otras[0];
    return mejor && (mejor.valor === 'Ñ' || mejor.votos >= iguales.length / 2) ? mejor.valor : normalizar(c);
  }).join('');
  return { valor, seguro: grupo.length >= 2 };
}

/**
 * Junta todas las lecturas de un documento (frente y reverso) y decide cada dato.
 * @param {'DUI'|'CARNET'} tipo
 * @param {{pasadas: {texto: string, lineas: object[]}[], numeros: [string, number][], fechas: string[]}[]} lecturas
 * @returns {{numero, nombres, apellidos, fechaNacimiento, equipo, dudosos: string[]}}
 *   dudosos: datos que no se pudieron confirmar con una segunda lectura
 */
export function parsearLecturas(tipo, lecturas) {
  const pasadas = lecturas.flatMap((l) => l.pasadas ?? []);
  const campos = pasadas.map((p) => camposDe(p.lineas, { dui: tipo === 'DUI' }));
  const mrz = pasadas.map((p) => parsearMRZ(p.texto));
  const elegir = (k) => {
    const v = votarCampo(campos, k);
    const codificado = masVotado(mrz.map((c) => c[k] ?? '')).valor;
    if (!v.valor) return { valor: codificado, seguro: false };
    return { valor: v.valor, seguro: v.seguro || normalizar(v.valor) === codificado };
  };

  const votos = new Map();
  for (const l of lecturas) for (const [n, v] of l.numeros ?? []) votos.set(n, (votos.get(n) ?? 0) + v);
  let numero = elegirDUI(votos);
  if (tipo === 'CARNET') {
    const propio = masVotado(pasadas.map((p) => buscarNumeroCarnet(enFilas(p.lineas).map((l) => l.palabras.map((x) => x.t).join(' ')).join('\n'))));
    if (propio.valor) numero = propio;
    else if (!duiCreible(numero.valor.replace('-', ''))) numero = { valor: pasadas.map((p) => normalizar(p.texto).match(/(?<![A-Z0-9])(\d{4,})(?![A-Z0-9])/)?.[1]).find(Boolean) ?? '', seguro: false };
  }

  // La zona de la fecha se lee aparte y ampliada: vale más que la misma fecha dentro del texto general
  const propias = lecturas.flatMap((l) => l.fechas ?? []);
  const fecha = masVotado([...propias, ...propias, ...pasadas.map((p) => fechaNacimientoDe(p.texto, tipo)), ...mrz.flatMap((m) => [m.fecha, m.fecha, m.fecha])]);

  const apoyos = propias.filter((f) => f === fecha.valor).length + pasadas.filter((p) => fechaNacimientoDe(p.texto, tipo) === fecha.valor).length + 2 * mrz.filter((m) => m.fecha === fecha.valor).length;

  const r = {
    numero,
    apellidos: elegir('apellidos'),
    nombres: elegir('nombres'),
    fechaNacimiento: { valor: fecha.valor, seguro: apoyos >= 2 },
    equipo: tipo === 'CARNET' ? elegir('equipo') : { valor: '', seguro: true },
  };
  return {
    numero: r.numero.valor,
    nombres: capitalizar(r.nombres.valor),
    apellidos: capitalizar(r.apellidos.valor),
    fechaNacimiento: r.fechaNacimiento.valor,
    equipo: capitalizar(r.equipo.valor),
    dudosos: Object.keys(r).filter((k) => r[k].valor && !r[k].seguro),
  };
}

/** Igual, a partir de texto simple. */
export function parsearDocumento(tipo, texto, textoNumeros = '') {
  const numeros = [...numerosDUI(texto), ...numerosDUI(textoNumeros)].map((n) => [n, 1]);
  const { dudosos, ...datos } = parsearLecturas(tipo, [{ pasadas: [{ texto, lineas: desdeTexto(texto) }], numeros, fechas: [] }]);
  return datos;
}
