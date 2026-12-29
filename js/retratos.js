// Fotos de los jugadores. No vienen con la lista: con más de mil jugadores, cada entrada a la app bajaría
// decenas de megas. Se piden al verse en pantalla (o al imprimir) y se recuerdan mientras la app esté abierta.
//
// La foto vive en players/{id}/fotos/retrato, y `fotoV` en la ficha cambia cada vez que la foto cambia.
// Las fichas antiguas la tienen dentro, en `foto`, hasta que se vuelven a guardar.

import { el, enParalelo, silueta } from './util.js';
import { tieneFoto } from './reglas.js';

const MAXIMO = 400; // fotos que se recuerdan a la vez

export function iniciarRetratos({ api }) {
  const guardadas = new Map(); // "id@version" -> { promesa, url }

  /** @returns {Promise<string>} data URL, o '' si no tiene */
  function de(p) {
    if (p?.foto) return Promise.resolve(p.foto);
    if (!p?.fotoV) return Promise.resolve('');
    const clave = `${p.id}@${p.fotoV}`;
    let g = guardadas.get(clave);
    if (g) guardadas.delete(clave); // se vuelve a poner al final: salen primero las que hace más que no se usan
    else {
      g = { url: '' };
      g.promesa = api.cargarRetrato(p.id).then((url) => (g.url = url || ''), (e) => { guardadas.delete(clave); throw e; });
    }
    guardadas.set(clave, g);
    if (guardadas.size > MAXIMO) guardadas.delete(guardadas.keys().next().value);
    return g.promesa;
  }

  const vigilados = new WeakMap(); // nodo -> jugador
  const alVerse = new IntersectionObserver((entradas) => {
    for (const { isIntersecting, target } of entradas) {
      if (!isIntersecting) continue;
      alVerse.unobserve(target);
      de(vigilados.get(target)).then((url) => { if (url) target.replaceChildren(imagen(url)); }, (e) => console.warn('Foto:', e.code || e));
    }
  }, { rootMargin: '300px' });
  const imagen = (src) => el('img', { src, alt: '' });

  /** Cuadro con la foto; mientras llega (o si no hay) se ve la silueta. */
  function nodo(p, clase) {
    const lista = p.foto || guardadas.get(`${p.id}@${p.fotoV}`)?.url;
    const caja = el('div', { class: clase }, lista ? imagen(lista) : silueta());
    if (!lista && tieneFoto(p)) { vigilados.set(caja, p); alVerse.observe(caja); }
    return caja;
  }

  /** Copias de los jugadores con su foto ya cargada en `foto`, para imprimir. */
  async function conFotos(jugadores, progreso = () => {}) {
    const salida = new Array(jugadores.length);
    let hechos = 0;
    await enParalelo(jugadores, 8, async (p, i) => { salida[i] = { ...p, foto: await de(p) }; progreso(++hechos, jugadores.length); });
    return salida;
  }

  return { de, nodo, conFotos };
}
