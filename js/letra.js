// Cómo se decide qué dice un texto escrito a mano. Es lógica pura (sin pantalla ni modelo), para probarla en Node.
//
// El modelo da, letra por letra, qué tan probable es cada trozo. Aquí solo se le dejan seguir caminos que
// existen: nombres reales, fechas posibles o un DUI cuyo dígito verificador cuadra. De todos, gana el más probable.
//
// Una "gramática" es { inicial, siguiente(estado) -> [[trozo, estado, bono]], fin(estado) -> bono | null, texto(estado) }.

import { duiCreible } from './parser.js';

const sinTildes = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/* ---------- Trozos del modelo ---------- */

/** Parte un texto en los trozos del modelo (los más probables juntos). `vocab`: [[trozo, puntaje], ...] */
export function crearPartidor(vocab) {
  const mapa = new Map(vocab.map(([t, p], i) => [t, [i, p]]));
  const maximo = 16;
  return (texto) => {
    const s = `▁${texto.trim().replace(/\s+/g, '▁')}`;
    const mejor = [{ p: 0, ids: [] }];
    for (let fin = 1; fin <= s.length; fin++) {
      for (let ini = Math.max(0, fin - maximo); ini < fin; ini++) {
        const t = mapa.get(s.slice(ini, fin));
        if (!t || !mejor[ini]) continue;
        const p = mejor[ini].p + t[1];
        if (!mejor[fin] || p > mejor[fin].p) mejor[fin] = { p, ids: [...mejor[ini].ids, t[0]] };
      }
    }
    return mejor[s.length]?.ids ?? [];
  };
}

/** Trozos hechos solo de cifras y separadores: [[id, texto]]. */
export const trozosDeNumeros = (vocab) => vocab.flatMap(([t], i) => { const s = t.replace(/▁/g, ' '); return /^ ?[0-9.,\-/]+$/.test(s) || s === ' ' ? [[i, s]] : []; });

/* ---------- Gramáticas ---------- */

/** Árbol de palabras permitidas. `palabras`: [[palabra, bono]]; se aceptan también en mayúsculas y sin tildes. */
export function crearArbol(palabras, partir) {
  const raiz = { hijos: new Map(), palabra: null, bono: 0 };
  for (const [palabra, bono] of palabras) {
    const simple = sinTildes(palabra);
    for (const forma of new Set([simple, simple.toUpperCase(), palabra])) {
      const ids = partir(forma);
      if (!ids.length) continue;
      let n = raiz;
      for (const t of ids) {
        if (!n.hijos.has(t)) n.hijos.set(t, { hijos: new Map(), palabra: null, bono: 0 });
        n = n.hijos.get(t);
      }
      if (n.palabra === null || n.bono < bono) Object.assign(n, { palabra, bono });
    }
  }
  return raiz;
}

/** Uno a tres nombres y uno o dos apellidos. */
export function gramaticaNombre(nombres, apellidos) {
  const entrar = (arbol, nn, na, dichas, bono) => [...arbol.hijos].map(([t, nodo]) => [t, { nodo, nn, na, dichas }, bono]);
  return {
    inicial: null,
    siguiente(e) {
      if (!e) return entrar(nombres, 1, 0, [], 0);
      const s = [...e.nodo.hijos].map(([t, nodo]) => [t, { ...e, nodo }, 0]);
      if (e.nodo.palabra === null) return s;
      const dichas = [...e.dichas, e.nodo.palabra];
      if (!e.na && e.nn < 3) s.push(...entrar(nombres, e.nn + 1, 0, dichas, e.nodo.bono));
      if (e.na < 2) s.push(...entrar(apellidos, e.nn, e.na + 1, dichas, e.nodo.bono));
      return s;
    },
    fin: (e) => (e?.na && e.nodo.palabra !== null ? e.nodo.bono : null),
    texto: (e) => { const t = [...e.dichas, e.nodo.palabra]; return `${t.slice(0, e.nn).join(' ')}|${t.slice(e.nn).join(' ')}`; },
  };
}

/** Uno de una lista cerrada (los equipos registrados). */
export const gramaticaLista = (arbol) => ({
  inicial: null,
  siguiente: (e) => [...(e ?? arbol).hijos].map(([t, nodo]) => [t, nodo, 0]),
  fin: (e) => (e && e.palabra !== null ? e.bono : null),
  texto: (e) => e.palabra,
});

/** Números con forma fija. `parcial` acepta lo escrito hasta un punto; `leer` da el valor final, o '' si no vale. */
const gramaticaNumero = (numeros, parcial, leer) => ({
  inicial: '',
  siguiente: (e) => numeros.flatMap(([id, s]) => (parcial.test((e + s).trimStart()) ? [[id, e + s, 0]] : [])),
  fin: (e) => (leer(e) ? 0 : null),
  texto: leer,
});

const S = '[-./, ]{1,3}';
const PARCIAL_FECHA = new RegExp(`^(\\d{0,2}|\\d{1,2}${S}\\d{0,2}|\\d{1,2}${S}\\d{1,2}${S}(1|19|19\\d{1,2}|2|20|200\\d?|\\d{0,2}))$`);
export function leerFechaAMano(t) {
  const m = t.trim().match(new RegExp(`^(\\d{1,2})${S}(\\d{1,2})${S}(\\d{4}|\\d{2})$`));
  if (!m) return '';
  const [d, mes, a] = [Number(m[1]), Number(m[2]), m[3].length === 2 ? 1900 + Number(m[3]) : Number(m[3])];
  if (a < 1930 || a > 2012) return '';
  const f = new Date(Date.UTC(a, mes - 1, d));
  return mes >= 1 && mes <= 12 && f.getUTCDate() === d ? f.toISOString().slice(0, 10) : '';
}
export const gramaticaFecha = (numeros) => gramaticaNumero(numeros, PARCIAL_FECHA, leerFechaAMano);

export const gramaticaDui = (numeros) => gramaticaNumero(numeros, /^(\d{0,8}|\d{8}[- ]{0,3}\d?)$/, (t) => { const d = t.replace(/\D/g, ''); return d.length === 9 && duiCreible(d) ? `${d.slice(0, 8)}-${d[8]}` : ''; });
export const gramaticaEdad = (numeros) => gramaticaNumero(numeros, /^\d{0,2}$/, (t) => (/^[1-9]\d$/.test(t.trim()) ? t.trim() : ''));

/* ---------- Búsqueda ---------- */

/**
 * Recorre los caminos permitidos, conservando los mejores.
 * @param {(ids: number[][], padres: number[]) => Promise<Float32Array[]>} paso  probabilidades (log) del trozo que sigue
 *   en cada camino; `padres`: de qué camino del paso anterior viene cada uno
 * @returns {Promise<{texto: string, p: number, puntos: number}[]>}  p: qué parte de la confianza se lleva (0 a 1) ·
 *   puntos: qué tan bien calza con lo escrito, por trozo (cerca de 0 es mejor)
 */
export async function buscar(gramatica, paso, { ini = 2, fin = 2, haz = 32, pasos = 18 } = {}) {
  let vivos = [{ ids: [ini], e: gramatica.inicial, p: 0, crudo: 0, padre: 0 }];
  const listos = [];
  for (let n = 0; n < pasos && vivos.length; n++) {
    const log = await paso(vivos.map((v) => v.ids), vivos.map((v) => v.padre));
    const siguientes = [];
    vivos.forEach((v, i) => {
      const bono = n ? gramatica.fin(v.e) : null;
      if (bono !== null) listos.push({ ...v, p: v.p + log[i][fin] + bono, crudo: v.crudo + log[i][fin] });
      for (const [t, e, b] of gramatica.siguiente(v.e)) siguientes.push({ ids: [...v.ids, t], e, p: v.p + log[i][t] + b, crudo: v.crudo + log[i][t], padre: i });
    });
    const mejor = Math.max(...listos.map((x) => x.p));
    vivos = siguientes.sort((a, b) => b.p - a.p).slice(0, haz).filter((v) => !(v.p < mejor - 4));
  }
  // El mismo texto puede salir por varios caminos: se suman
  const juntos = new Map();
  for (const l of listos) {
    const texto = gramatica.texto(l.e);
    const j = juntos.get(texto) ?? { texto, suma: 0, puntos: -Infinity };
    j.suma += Math.exp(l.p);
    j.puntos = Math.max(j.puntos, l.crudo / l.ids.length);
    juntos.set(texto, j);
  }
  const total = [...juntos.values()].reduce((s, j) => s + j.suma, 0) || 1;
  return [...juntos.values()].map(({ texto, suma, puntos }) => ({ texto, p: suma / total, puntos })).sort((a, b) => b.p - a.p);
}

/**
 * La fecha y la edad de la ficha se confirman una a la otra: así se distingue 1960 de 1966.
 * No se sabe de qué año es la ficha; se supone reciente.
 */
export function fechaConEdad(fechas, edades, anioActual = new Date().getFullYear()) {
  if (!edades.length) return fechas;
  const calza = (f) => {
    const nacio = Number(f.slice(0, 4));
    return edades.reduce((s, e) => s + e.p * Math.max(...[0, 1].map((d) => { const atras = anioActual - (nacio + Number(e.texto) + d); return atras < 0 ? 0.01 : Math.max(0.01, 0.5 ** atras); })), 0);
  };
  const nuevas = fechas.map((f) => ({ ...f, p: f.p * calza(f.texto) }));
  const total = nuevas.reduce((s, f) => s + f.p, 0) || 1;
  return nuevas.map((f) => ({ ...f, p: f.p / total })).sort((a, b) => b.p - a.p);
}

/** Lista de palabras con su bono: las más comunes primero, y más si ya hay jugadores que se llaman así. */
export function palabrasConBono(texto, registradas = [], poco = '') {
  const m = new Map();
  [...new Set(texto.split(/\s+/).filter(Boolean))].forEach((w, i) => m.set(sinTildes(w).toUpperCase(), [w, -0.35 * Math.log(1 + i / 40)]));
  // `poco`: también son posibles, pero menos (nombres de mujer en un torneo donde casi todos son hombres)
  for (const w of poco.split(/\s+/).filter(Boolean)) { const k = sinTildes(w).toUpperCase(); if (!m.has(k)) m.set(k, [w, -4]); }
  const veces = new Map();
  for (const r of registradas) for (const w of String(r || '').split(/\s+/)) if (/^\p{L}{3,}$/u.test(w)) { const k = sinTildes(w).toUpperCase(); veces.set(k, { w: veces.get(k)?.w ?? w, n: (veces.get(k)?.n ?? 0) + 1 }); }
  for (const [k, { w, n }] of veces) { const b = Math.min(0, -0.9 + 0.25 * Math.log2(n)); const previo = m.get(k); if (!previo || previo[1] < b) m.set(k, [previo?.[0] ?? w[0].toUpperCase() + w.slice(1).toLowerCase(), b]); }
  return [...m.values()];
}
