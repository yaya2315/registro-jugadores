// Borrador del registro que se está llenando. Vive solo en este dispositivo y se borra al guardar,
// al salir sin guardar, al cerrar sesión o después de un día.
//
// Va en dos partes: las fotos, que pesan, en IndexedDB; y lo escrito, además, en sessionStorage, que
// guarda al instante. Así no se pierde nada aunque la página se recargue en ese mismo momento.
// `ficha` identifica cada vez que se abre el formulario, para no mezclar fotos de una con datos de otra.

const BASE = 'registro-jugadores';
const ALMACEN = 'borradores';
const RAPIDO = 'borrador';
const CADUCA = 24 * 60 * 60 * 1000;

let conexion = null;
const abrir = () =>
  (conexion ??= new Promise((ok, mal) => {
    const p = indexedDB.open(BASE, 1);
    p.onupgradeneeded = () => p.result.createObjectStore(ALMACEN);
    p.onsuccess = () => {
      p.result.onclose = () => { conexion = null; };
      ok(p.result);
    };
    p.onerror = () => { conexion = null; mal(p.error); };
  }));

async function operar(modo, fn) {
  try {
    const db = await abrir();
    return await new Promise((ok, mal) => {
      const tx = db.transaction(ALMACEN, modo);
      const r = fn(tx.objectStore(ALMACEN));
      tx.oncomplete = () => ok(r.result);
      tx.onerror = tx.onabort = () => mal(tx.error);
    });
  } catch (e) {
    console.warn('Borrador:', e); // navegación privada o sin espacio: la app sigue, solo que sin las fotos del borrador
    return undefined;
  }
}

const llave = (correo) => String(correo).toLowerCase();

/** Guarda al instante lo escrito (sin fotos). */
export function guardarEscrito(correo, escrito) {
  try {
    sessionStorage.setItem(RAPIDO, JSON.stringify({ ...escrito, correo: llave(correo), cuando: Date.now() }));
  } catch { /* sin almacenamiento */ }
}

/** Guarda todo: lo escrito y las fotos. */
export function guardarBorrador(correo, escrito, fotos) {
  guardarEscrito(correo, escrito);
  return operar('readwrite', (a) => a.put({ ...escrito, ...fotos, cuando: Date.now() }, llave(correo)));
}

export function borrarBorrador(correo) {
  try { sessionStorage.removeItem(RAPIDO); } catch { /* igual */ }
  return operar('readwrite', (a) => a.delete(llave(correo)));
}

export async function leerBorrador(correo) {
  let escrito = null;
  try { escrito = JSON.parse(sessionStorage.getItem(RAPIDO)); } catch { /* dañado o sin almacenamiento */ }
  if (escrito?.correo !== llave(correo)) escrito = null;
  let completo = (await operar('readonly', (a) => a.get(llave(correo)))) ?? null;
  if (escrito && completo?.ficha !== escrito.ficha) completo = null;
  const b = escrito || completo ? { fotos: {}, textos: {}, retrato: null, ...completo, ...escrito } : null;
  if (!b) return null;
  if (Date.now() - b.cuando < CADUCA) return b;
  await borrarBorrador(correo);
  return null;
}
