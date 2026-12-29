// Lista de jugadores al día gastando pocas lecturas de Firestore (se cobran por documento leído).
//
// La primera vez se leen todos. Después se parte de la copia del dispositivo y se piden solo los jugadores que
// cambiaron (`actualizadoEn`) y los borrados (documentos/borrado_{id}). Al terminar se comparan los totales: si no
// cuadran, o si la última lectura entera tiene más de un día, se vuelven a leer todos.

export const MARGEN = 10 * 60 * 1000; // por si el reloj del teléfono va algo adelantado
export const CADUCA = 24 * 60 * 60 * 1000;

/** Datos sencillos: las fechas de Firestore pasan a Date, que sí se puede guardar en el dispositivo. */
const plano = (d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v?.toDate ? v.toDate() : v]));

/**
 * @param {{F: object, db: object, correo: string, copias: object, ahora?: () => number, esperaGuardar?: number}} p
 * @param {(lista: object[], estado: {alDia: boolean}) => void} cb
 * @returns {(alRecibir: () => void, alFallar: (e: Error) => void) => () => void}  para conexion.sostener()
 */
export function crearPlantel({ F, db, correo, copias, ahora = Date.now, esperaGuardar = 1500 }, cb) {
  let mapa = null; // id -> jugador
  let hasta = 0, completa = 0;
  let guardar;

  const emitir = (alDia) => cb([...mapa.values()].sort((a, b) => (b.creadoEn ?? Infinity) - (a.creadoEn ?? Infinity) || 0), { alDia });
  const jugador = (d) => ({ id: d.id, creadoEn: null, ...plano(d.data({ serverTimestamps: 'estimate' })) });
  const guardarCopia = () => {
    clearTimeout(guardar);
    guardar = setTimeout(() => copias.guardar(correo, { lista: [...mapa.values()], hasta, completa }), esperaGuardar);
  };

  return (alRecibir, alFallar) => {
    let vivo = true;
    let paros = [];
    const soltar = () => { paros.forEach((p) => p()); paros = []; };
    const escuchar = (consulta, alLlegar) => paros.push(F.onSnapshot(consulta, { includeMetadataChanges: true }, (snap) => { if (vivo) { alRecibir(); alLlegar(snap); } }, (e) => { if (vivo) alFallar(e); }));

    function leerTodo() {
      soltar();
      escuchar(F.collection(db, 'players'), (snap) => {
        if (snap.metadata.fromCache) {
          // Sin conexión: se muestra lo que haya, sin perder lo que ya se veía
          if (!mapa) { mapa = new Map(snap.docs.map((d) => [d.id, jugador(d)])); emitir(false); mapa = null; } else emitir(false);
          return;
        }
        mapa = new Map(snap.docs.map((d) => [d.id, jugador(d)]));
        completa = ahora();
        hasta = completa - MARGEN;
        emitir(true);
        guardarCopia();
        soltar();
        seguirCambios(true);
      });
    }

    function seguirCambios(verificada) {
      const desde = F.Timestamp.fromMillis(hasta);
      const llego = [false, false];
      let verificando = false;
      const revisar = async (cambio) => {
        const alDia = llego[0] && llego[1];
        if (alDia && !verificada) {
          if (verificando) return;
          verificando = true;
          const total = await F.getCountFromServer(F.collection(db, 'players')).then((r) => r.data().count, () => null);
          if (!vivo) return;
          verificada = true;
          if (total !== null && total !== mapa.size) return leerTodo();
          cambio = true;
        }
        if (alDia && cambio) { hasta = Math.max(hasta, ahora() - MARGEN); guardarCopia(); }
        emitir(alDia && verificada);
      };
      escuchar(F.query(F.collection(db, 'players'), F.where('actualizadoEn', '>', desde)), (snap) => {
        const cambios = snap.docChanges();
        for (const { type, doc } of cambios) if (type === 'removed') mapa.delete(doc.id); else mapa.set(doc.id, jugador(doc));
        llego[0] = !snap.metadata.fromCache;
        revisar(cambios.length > 0);
      });
      escuchar(F.query(F.collection(db, 'documentos'), F.where('borradoEn', '>', desde)), (snap) => {
        const cambios = snap.docChanges().filter((c) => c.type === 'added' && mapa.delete(c.doc.data().jugadorId));
        llego[1] = !snap.metadata.fromCache;
        revisar(cambios.length > 0);
      });
    }

    (async () => {
      if (!mapa) {
        const c = await copias.leer(correo);
        if (!vivo) return;
        if (c?.lista && ahora() - c.completa < CADUCA) {
          mapa = new Map(c.lista.map((p) => [p.id, p]));
          ({ hasta, completa } = c);
          emitir(false); // se ve al instante, mientras llegan los cambios
        }
      }
      if (mapa && ahora() - completa < CADUCA) seguirCambios(false);
      else leerTodo();
    })().catch((e) => { if (vivo) alFallar(e); });

    return () => { vivo = false; clearTimeout(guardar); soltar(); };
  };
}
