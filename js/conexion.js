// Mantiene viva la conexión con la base de datos para que los cambios de los demás lleguen solos.
//
// Firestore avisa de cada cambio por una conexión que queda abierta. En los teléfonos esa conexión se muere
// sin avisar cuando la app pasa a segundo plano (al abrir la cámara, bloquear la pantalla o cambiar de app),
// y si una escucha falla, Firestore no la vuelve a abrir. Aquí se resuelven las dos cosas.
// Reconectar es barato: Firestore continúa donde se quedó y solo vuelve a enviar lo que cambió.

const AUSENCIA_MS = 3000; // menos que esto en segundo plano no alcanza a cortar la conexión
const ESPERA_MAX_MS = 60000;

/**
 * @param {{cortar: () => Promise<void>, reabrir: () => Promise<void>, ventana?: Window, esperaMs?: number}} p
 */
export function crearConexion({ cortar, reabrir, ventana = globalThis.window, esperaMs = 2000 }) {
  let enCamino = null;
  let vueltas = 0;
  const caidas = new Set(); // escuchas que fallaron y esperan su próximo intento

  const reintentarCaidas = () => [...caidas].forEach((abrir) => abrir());

  function reconectar() {
    enCamino ??= (async () => {
      vueltas++;
      try {
        await cortar();
      } finally {
        await reabrir();
      }
    })()
      .catch((e) => console.warn('Reconexión:', e))
      .finally(() => { enCamino = null; reintentarCaidas(); });
    return enCamino;
  }

  /**
   * Escucha que se vuelve a abrir sola si falla.
   * @param {(alRecibir: () => void, alFallar: (e: Error) => void) => (() => void)} abrir
   * @param {(e: Error) => void} [avisar]  solo en el primer fallo de cada racha
   * @returns {() => void} para dejar de escuchar
   */
  function sostener(abrir, avisar) {
    let detener = null;
    let espera;
    let fallos = 0;
    let activa = true;
    const intentar = () => {
      clearTimeout(espera);
      caidas.delete(intentar);
      if (!activa) return;
      detener = abrir(
        () => { fallos = 0; },
        (e) => {
          if (!activa) return;
          if (!fallos) avisar?.(e);
          caidas.add(intentar);
          espera = setTimeout(intentar, Math.min(ESPERA_MAX_MS, esperaMs * 2 ** fallos++));
        },
      );
    };
    intentar();
    return () => {
      activa = false;
      clearTimeout(espera);
      caidas.delete(intentar);
      detener?.();
    };
  }

  /** Lectura suelta: si justo se cruza con una reconexión, se repite una vez en lugar de fallar. */
  async function leer(fn) {
    while (enCamino) await enCamino;
    const v = vueltas;
    try {
      return await fn();
    } catch (e) {
      if (v === vueltas) throw e;
      while (enCamino) await enCamino;
      return fn();
    }
  }

  if (ventana) {
    let desde = 0;
    ventana.document.addEventListener('visibilitychange', () => {
      if (ventana.document.hidden) desde = Date.now();
      else if (desde && Date.now() - desde >= AUSENCIA_MS) reconectar();
    });
    ventana.addEventListener('pageshow', (ev) => { if (ev.persisted) reconectar(); });
    ventana.addEventListener('online', reintentarCaidas); // de las que siguen abiertas se encarga Firestore
  }

  return { reconectar, sostener, leer };
}
