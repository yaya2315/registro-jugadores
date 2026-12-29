// Ayuda y validación de los campos mientras se escribe.
//
// Debajo de cada campo hay una línea. Antes de escribir dice qué va ahí; después, si está bien o qué falta. No se
// marca un error a medio escribir: eso espera a que la persona salga del campo (`dejo`).

import { normalizar, validarDUI } from './parser.js';
import { edadEn, esJugador, motivoEdad } from './reglas.js';

/** @typedef {{estado: ''|'ok'|'aviso'|'mal', texto: string}} Resultado  'mal' no deja guardar; 'aviso' sí */
const nada = (texto) => ({ estado: '', texto });
const ok = (texto) => ({ estado: 'ok', texto });
const aviso = (texto) => ({ estado: 'aviso', texto });
const mal = (texto) => ({ estado: 'mal', texto });

const cuenta = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/**
 * @param {string} campo
 * @param {string} valor
 * @param {{dejo?: boolean, persona?: object, ajustes?: object, codigo?: string, tieneOtro?: boolean}} c
 *   persona: lo que hay en el formulario · codigo: el que le tocaría · tieneOtro: ya hay otro número que la identifica
 * @returns {Resultado}
 */
export function validarCampo(campo, valor, { dejo = false, persona = {}, ajustes = {}, codigo = '', tieneOtro = false } = {}) {
  const v = String(valor ?? '').trim();
  const cifras = v.replace(/\D/g, '');
  switch (campo) {
    case 'nombres':
      if (!v) return dejo ? mal('Escribe al menos un nombre.') : nada('Como aparece en su documento.');
      return /\d/.test(v) ? mal('Los nombres no llevan números.') : ok('');
    case 'apellidos': {
      if (!v) return dejo ? aviso('Sin apellidos quedará en «Por revisar».') : nada('Los dos: de sus iniciales sale el código.');
      if (/\d/.test(v)) return mal('Los apellidos no llevan números.');
      return codigo ? ok(`Su código será ${codigo}.`) : ok('');
    }
    case 'dui':
      if (!v) return dejo && !tieneOtro ? aviso('Escribe el DUI o el N.º de inscripción.') : nada('9 números. El último comprueba a los demás.');
      if (/[^\d\s-]/.test(v)) return mal('El DUI solo lleva números.');
      if (cifras.length < 9) return dejo ? aviso(`Le ${cifras.length === 8 ? 'falta' : 'faltan'} ${cuenta(9 - cifras.length, 'número', 'números')}.`) : nada(`${cuenta(9 - cifras.length, 'número', 'números')} más.`);
      if (cifras.length > 9) return mal(`Sobran ${cuenta(cifras.length - 9, 'número', 'números')}.`);
      return validarDUI(v) ? ok('Número válido.') : aviso('No cuadra: compáralo con el documento. Así quedará en «Por revisar».');
    case 'fechaNacimiento': {
      const minima = esJugador(persona) ? ajustes.edadMinima : 0;
      if (!v) return minima ? (dejo ? mal(`Hace falta para comprobar que tenga ${minima} años.`) : nada(`Para jugar: ${minima} años cumplidos.`)) : nada('');
      const e = edadEn(v);
      if (e == null) return dejo ? mal('Esa fecha no es posible.') : nada('');
      const falta = motivoEdad(persona, ajustes);
      return falta ? mal(`${falta}.`) : ok(`${e} años cumplidos.`);
    }
    case 'inscripcion':
      if (!v) return dejo ? aviso('Sin este número quedará en «Por revisar».') : nada('El número rojo de su ficha.');
      return cifras !== v ? aviso('Normalmente son solo números.') : ok('');
    case 'telefono':
      if (!v) return nada('8 números. Es opcional.');
      if (v.startsWith('+') || cifras.length === 8 || (cifras.length === 11 && cifras.startsWith('503'))) return ok('');
      return cifras.length < 8 ? (dejo ? aviso(`Le ${cifras.length === 7 ? 'falta' : 'faltan'} ${cuenta(8 - cifras.length, 'número', 'números')}.`) : nada(`${cuenta(8 - cifras.length, 'número', 'números')} más.`)) : aviso('Tiene más de 8 números.');
    case 'correo':
      if (!v) return dejo ? mal('Escribe el correo.') : nada('');
      if (/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(v)) {
        const mala = v.toLowerCase().match(/@(gmial|gmal|gamil|gmai|gnail|hotmial|hotmal|outlok)\.|\.(con|cmo|vom)$/);
        return mala ? aviso(`¿Seguro que es «${v.slice(v.indexOf('@'))}»?`) : ok('');
      }
      return dejo ? mal(v.includes('@') ? 'Le falta el final, como «gmail.com».' : 'Le falta la arroba (@).') : nada('');
    default:
      return nada('');
  }
}

/** 12345678 -> 1234-5678 y 012345678 -> 01234567-8, mientras se escribe al final del campo. */
export function conGuion(campo, valor) {
  const cifras = valor.replace(/\D/g, '');
  if (campo === 'dui' && /^[\d\s-]*$/.test(valor) && cifras.length === 9) return `${cifras.slice(0, 8)}-${cifras[8]}`;
  if (campo === 'telefono' && /^[\d\s-]*$/.test(valor) && cifras.length === 8) return `${cifras.slice(0, 4)}-${cifras.slice(4)}`;
  return valor;
}

/** Muestra el resultado en la línea de ayuda del campo. */
export function mostrarAyuda(input, { estado, texto }) {
  const caja = input.closest('.campo');
  let linea = caja.querySelector('.campo-ayuda');
  if (!linea) { linea = document.createElement('small'); (input.closest('.con-ojo') ?? input).after(linea); }
  linea.id ||= `ayuda-${input.id}`;
  linea.className = `campo-ayuda ${estado}`;
  if (linea.textContent !== texto) linea.textContent = texto;
  linea.setAttribute('aria-live', 'polite');
  input.setAttribute('aria-describedby', linea.id);
  if (estado === 'mal') input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  caja.dataset.estado = estado;
}

/** Valida un campo suelto mientras se escribe y al salir. @returns {() => Resultado} para revisarlo al enviar */
export function vigilar(input, revisar) {
  let dejo = false;
  const pasar = () => { const r = revisar(input.value, dejo); mostrarAyuda(input, r); return r; };
  input.addEventListener('input', pasar);
  input.addEventListener('blur', () => { if (input.value.trim()) { dejo = true; pasar(); } });
  pasar();
  return Object.assign(() => { dejo = true; return pasar(); }, { limpiar() { dejo = false; pasar(); } });
}

/** Trozos de un texto con lo que coincide con la búsqueda: [[trozo, coincide]]. */
export function partirCoincidencia(texto, buscado) {
  const t = [...String(texto ?? '')];
  const plano = t.map((c) => normalizar(c)[0] ?? ' ').join('');
  const i = buscado.length > 1 ? plano.indexOf(buscado) : -1;
  if (i < 0) return [[t.join(''), false]];
  const fin = i + buscado.length;
  return [[t.slice(0, i).join(''), false], [t.slice(i, fin).join(''), true], [t.slice(fin).join(''), false]].filter(([s]) => s);
}
