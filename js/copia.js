// Copia del plantel en este dispositivo. Sirve para que, al abrir la app, solo se pidan los cambios y no los más
// de mil jugadores otra vez. No lleva fotos. Se borra al cerrar sesión.

const BASE = 'registro-plantel';
const ALMACEN = 'copias';

let conexion = null;
const abrir = () =>
  (conexion ??= new Promise((ok, mal) => {
    const p = indexedDB.open(BASE, 1);
    p.onupgradeneeded = () => p.result.createObjectStore(ALMACEN);
    p.onsuccess = () => { p.result.onclose = () => { conexion = null; }; ok(p.result); };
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
    console.warn('Copia del plantel:', e); // navegación privada o sin espacio: se lee todo cada vez
    return undefined;
  }
}

/** Cada copia: { lista, hasta, completa }. `hasta`: desde cuándo hay que pedir cambios · `completa`: última lectura entera. */
export const copias = {
  leer: (correo) => operar('readonly', (a) => a.get(correo)),
  guardar: (correo, copia) => operar('readwrite', (a) => a.put(copia, correo)),
  borrar: () => operar('readwrite', (a) => a.clear()),
};
