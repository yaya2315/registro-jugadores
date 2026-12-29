// Acceso a Firebase (login con Google + Firestore). La app solo habla con esta interfaz.
//
// Colecciones:
//   allowed/{correo}                         correos autorizados (solo desde la consola de Firebase)
//   ajustes/torneo                           nombre del torneo, reglas, logos, sello y firma del carnet
//   ajustes/sello                            clave secreta con que se calcula la marca de cada carnet
//   documentos/borrado_{id}                  jugadores borrados, para que los demás dispositivos se enteren
//   players/{id}                             datos del jugador, sin fotos
//   players/{id}/fotos/{clave}               fotos: retrato, ficha_frente, dui_frente, dui_reverso,
//                                            carnet_frente, carnet_reverso  ->  { data: dataURL }
//                                            (frente / reverso: formato anterior, se sigue leyendo)

import { firebaseConfig } from './firebase-config.js';
import { crearConexion } from './conexion.js';
import { copias } from './copia.js';
import { claveNueva } from './marca.js';
import { crearPlantel } from './plantel.js';
import { claveDocumento } from './parser.js';
import { compararAjustes, compararEquipo, compararEstado, compararJugador, rol } from './historial.js';
import { armarCodigo, estadoDe, mismoEquipo, prefijoCodigo, transicion } from './reglas.js';
import { nombreCompleto } from './util.js';

const TIPOS = ['dui', 'carnet'];

/** Error que la app reconoce (code 'repetido') cuando el DUI o carnet ya es de otro jugador. */
export function errorRepetido(tipo, jugadorId) {
  return Object.assign(new Error('DUI o carnet repetido'), { code: 'repetido', tipo, jugadorId });
}

const VERSION = '10.14.1';
const BASE = `https://www.gstatic.com/firebasejs/${VERSION}`;

/** El jugador cambió mientras se hacía un movimiento de equipo. */
export const errorCambio = () => Object.assign(new Error('El jugador cambió'), { code: 'cambio' });

export const CLAVES_FOTO = ['ficha_frente', 'dui_frente', 'dui_reverso', 'carnet_frente', 'carnet_reverso'];
const CLAVES_ANTIGUAS = ['frente', 'reverso'];

/** @param {{sdk?: {app: object, auth: object, firestore: object}}} [opciones]  `sdk` solo se usa en las pruebas */
export async function crear({ sdk } = {}) {
  const [{ initializeApp }, A, F] = sdk
    ? [sdk.app, sdk.auth, sdk.firestore]
    : await Promise.all([
        import(`${BASE}/firebase-app.js`),
        import(`${BASE}/firebase-auth.js`),
        import(`${BASE}/firebase-firestore.js`),
      ]);
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);
  const conexion = crearConexion({ cortar: () => F.disableNetwork(db), reabrir: () => F.enableNetwork(db) });
  /** Escucha en tiempo real que se recupera sola. `alLlegar` recibe cada instantánea. */
  const enVivo = (consulta, opciones, alLlegar, cbError) =>
    conexion.sostener((alRecibir, alFallar) => F.onSnapshot(consulta, opciones, (snap) => { alRecibir(); alLlegar(snap); }, alFallar), cbError);

  const quien = () => (auth.currentUser?.email ?? '').toLowerCase();

  /**
   * Anota en el historial dentro de la misma transacción o lote (`w`) que hace el cambio: o quedan los
   * dos, o ninguno. Las reglas exigen el correo de quien está conectado y la hora del servidor.
   */
  const anotar = (w, { accion, tipo, objetivoId, nombre, cambios = [] }) =>
    w.set(F.doc(F.collection(db, 'historial')), { accion, tipo, objetivoId, nombre: String(nombre ?? '').slice(0, 160), cambios: cambios.slice(0, 40), correo: quien(), cuando: F.serverTimestamp() });

  /**
   * Intenta la operación completa y, si las reglas publicadas son de una versión anterior y rechazan
   * alguna colección nueva, la repite sin esa parte: mejor guardar con un aviso que no poder guardar.
   * Si lo que falta es permiso de verdad, el último intento también falla y el error llega a la app.
   */
  async function conReglasAnteriores(modos, ejecutar) {
    for (const [i, modo] of modos.entries()) {
      try {
        await ejecutar(modo);
        if (i) console.warn('Firestore rechazó una parte: falta publicar firestore.rules.');
        return modo;
      } catch (e) {
        if (e.code !== 'permission-denied' || i === modos.length - 1) throw e;
      }
    }
  }
  const MODOS = [{ llaves: true, historial: true }, { llaves: true }, {}];
  const MODOS_SIMPLES = [{ historial: true }, {}];

  let aviso = ''; // motivo del último rechazo, para mostrarlo en la pantalla de acceso

  const refFoto = (id, clave) => F.doc(db, 'players', id, 'fotos', clave);

  // "Llaves" de documentos: documentos/dui_054821351, documentos/carnet_FB00123 -> { jugadorId }.
  // Firestore no deja crear dos veces la misma llave (las reglas no permiten actualizarla), y
  // como se escribe dentro de la misma transacción que el jugador, el DUI/carnet queda único
  // aunque dos personas escaneen al mismo jugador al mismo tiempo.
  const refLlave = (tipo, clave) => F.doc(db, 'documentos', `${tipo}_${clave}`);
  // El código también tiene su llave (documentos/codigo_QC017), pero esa no se borra: un código no se vuelve a usar.
  const buscarCodigo = async (tx, datos, desde) => {
    const prefijo = prefijoCodigo(datos);
    for (let n = Math.max(1, desde); ; n++) {
      const ref = refLlave('codigo', armarCodigo(prefijo, n));
      if (!(await tx.get(ref)).exists()) return { ref, codigo: armarCodigo(prefijo, n) };
    }
  };
  const clavesDe = (d) => ({ dui: claveDocumento('dui', d.dui), carnet: claveDocumento('carnet', d.carnet) });

  return {
    /** cb(usuario | null, aviso). Solo llama con usuario si el correo está en "allowed". */
    alCambiarSesion(cb) {
      return A.onAuthStateChanged(auth, async (user) => {
        if (!user) { copias.borrar(); return cb(null, aviso); }
        let acceso = null;
        try {
          const email = (user.email || '').toLowerCase();
          if (user.emailVerified && email) {
            const snap = await conexion.leer(() => F.getDoc(F.doc(db, 'allowed', email)));
            if (snap.exists()) acceso = snap.data();
          }
        } catch (e) {
          console.warn('Verificación de acceso:', e.code || e);
        }
        if (!acceso) {
          aviso = user.emailVerified
            ? `La cuenta ${user.email} no tiene permiso para entrar. Pide que la autoricen.`
            : `Falta confirmar ${user.email}. Toca «Crear mi contraseña» y sigue el enlace que te llega al correo.`;
          await A.signOut(auth); // dispara otra vez este evento con user = null
          return;
        }
        cb({ email: user.email, admin: acceso.admin === true });
      });
    },

    async iniciarSesion() {
      aviso = '';
      await A.signInWithPopup(auth, new A.GoogleAuthProvider());
    },

    async entrarConClave(correo, clave) {
      aviso = '';
      await A.signInWithEmailAndPassword(auth, correo, clave);
    },

    /**
     * Primera vez o contraseña olvidada: envía un correo con un enlace para que la persona elija la suya.
     * Si todavía no tiene cuenta, se crea con una contraseña al azar que nadie conoce; así solo quien abre
     * ese buzón puede ponerle una, aunque otra persona escriba su correo aquí.
     */
    async pedirClave(correo) {
      aviso = '';
      auth.languageCode = 'es';
      // En una instancia aparte: crear una cuenta deja la sesión iniciada, y eso no debe pasar en la app
      const alta = initializeApp(firebaseConfig, `alta-${Date.now()}`);
      const authAlta = A.initializeAuth(alta, { persistence: A.inMemoryPersistence });
      try {
        const azar = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');
        await A.createUserWithEmailAndPassword(authAlta, correo, `${azar}Aa1!`);
        await A.signOut(authAlta);
      } catch (e) {
        if (e.code !== 'auth/email-already-in-use') throw e;
      }
      await A.sendPasswordResetEmail(auth, correo, { url: location.origin + location.pathname });
    },

    cerrarSesion: () => A.signOut(auth),

    /** Reabre la conexión: si algo recién guardado no aparece en la lista, es que se quedó muda. */
    reconectar: conexion.reconectar,

    /**
     * Escucha la lista de jugadores en tiempo real: cb(lista, { alDia }). `alDia` es false mientras no hay
     * conexión y la lista puede estar atrasada o incompleta. Devuelve la función para dejar de escuchar.
     */
    escuchar: (cb, cbError) => conexion.sostener(crearPlantel({ F, db, correo: quien(), copias }, cb), cbError),

    /**
     * @param {{id?: string, datos: object, fotos: Record<string,string|null>, usuario: string, borrarAntiguas?: boolean, codigoDesde?: number}} p
     *   fotos: clave -> dataURL (guardar) o null (borrar) · codigoDesde: primer número a probar para el código
     */
    async guardar({ id, datos, fotos, usuario, borrarAntiguas, codigoDesde = 1 }) {
      const ref = id ? F.doc(db, 'players', id) : F.doc(F.collection(db, 'players'));
      const nuevas = clavesDe(datos);

      // Todo en una transacción: o se guarda el jugador con sus llaves, o no se guarda nada.
      const modo = await conReglasAnteriores(MODOS, ({ llaves: conLlaves, historial }) =>
        F.runTransaction(db, async (tx) => {
          // 1) Lecturas (Firestore exige leer antes de escribir)
          const previo = id ? await tx.get(ref) : null;
          if (previo && !previo.exists()) throw Object.assign(new Error('Ese jugador ya no existe'), { code: 'not-found' });
          const viejas = conLlaves && previo?.exists() ? clavesDe(previo.data()) : {};
          const llaves = {};
          if (conLlaves) {
            for (const tipo of TIPOS) {
              for (const clave of new Set([nuevas[tipo], viejas[tipo]])) {
                if (clave) llaves[`${tipo}_${clave}`] = { ref: refLlave(tipo, clave), snap: await tx.get(refLlave(tipo, clave)) };
              }
            }
            // 2) Ese DUI o carnet no puede pertenecer ya a otro jugador
            for (const tipo of TIPOS) {
              const clave = nuevas[tipo];
              if (!clave) continue;
              const snap = llaves[`${tipo}_${clave}`].snap;
              if (snap.exists() && snap.data().jugadorId !== ref.id) throw errorRepetido(tipo, snap.data().jugadorId);
            }
          }

          const antes = previo?.exists() ? previo.data() : null;
          const { alta, ...lugar } = transicion(antes, datos.equipo);
          const codigo = antes?.codigo ? null : conLlaves ? await buscarCodigo(tx, datos, codigoDesde) : { codigo: armarCodigo(prefijoCodigo(datos), codigoDesde) };
          const propios = { ...lugar, ...(alta ? { inscritoEn: F.serverTimestamp() } : {}), ...(codigo ? { codigo: codigo.codigo } : {}) };

          // 3) Escrituras: jugador, llaves nuevas, llaves viejas ya sin uso y fotos
          if (codigo?.ref) tx.set(codigo.ref, { jugadorId: ref.id, tipo: 'codigo', creadoEn: F.serverTimestamp() });
          if (id) {
            tx.update(ref, { ...datos, ...propios, ...('retrato' in fotos ? { foto: F.deleteField() } : {}), miniatura: F.deleteField(), actualizadoEn: F.serverTimestamp(), actualizadoPor: usuario });
          } else {
            tx.set(ref, { ...datos, ...propios, creadoEn: F.serverTimestamp(), actualizadoEn: F.serverTimestamp(), creadoPor: usuario });
          }
          if (conLlaves) {
            for (const tipo of TIPOS) {
              const nueva = nuevas[tipo];
              const vieja = viejas[tipo];
              if (nueva) {
                const l = llaves[`${tipo}_${nueva}`];
                if (!l.snap.exists()) tx.set(l.ref, { jugadorId: ref.id, tipo, creadoEn: F.serverTimestamp() });
              }
              if (vieja && vieja !== nueva) {
                const l = llaves[`${tipo}_${vieja}`];
                if (l.snap.exists() && l.snap.data().jugadorId === ref.id) tx.delete(l.ref);
              }
            }
          }
          for (const [clave, data] of Object.entries(fotos)) {
            if (data) tx.set(refFoto(ref.id, clave), { data });
            else tx.delete(refFoto(ref.id, clave));
          }
          if (borrarAntiguas) for (const c of CLAVES_ANTIGUAS) tx.delete(refFoto(ref.id, c));

          // 4) Quién lo hizo y qué cambió (guardar sin cambiar nada no se anota)
          const anotadas = { ...fotos };
          if (antes?.foto && fotos.retrato === antes.foto) delete anotadas.retrato; // solo se mudó de lugar
          const cambios = compararJugador(antes, { ...datos, ...(codigo ? { codigo: codigo.codigo } : {}) }, anotadas);
          if (historial && cambios.length) anotar(tx, { accion: id ? 'editar' : 'crear', tipo: 'jugador', objetivoId: ref.id, nombre: nombreCompleto(datos), cambios });
        }),
      );
      return { id: ref.id, sinLlaves: !modo.llaves, sinHistorial: !modo.historial };
    },

    async eliminar(id) {
      const ref = F.doc(db, 'players', id);
      await conReglasAnteriores(MODOS, ({ llaves: conLlaves, historial }) =>
        F.runTransaction(db, async (tx) => {
          const llaves = [];
          const snap = await tx.get(ref);
          if (conLlaves) {
            const claves = snap.exists() ? clavesDe(snap.data()) : {};
            for (const tipo of TIPOS) {
              if (claves[tipo]) llaves.push({ ref: refLlave(tipo, claves[tipo]), snap: await tx.get(refLlave(tipo, claves[tipo])) });
            }
          }
          // Se libera el DUI/carnet para poder registrarlo de nuevo, pero solo si la llave era de este jugador.
          for (const l of llaves) if (l.snap.exists() && l.snap.data().jugadorId === id) tx.delete(l.ref);
          for (const c of ['retrato', ...CLAVES_FOTO, ...CLAVES_ANTIGUAS]) tx.delete(refFoto(id, c));
          tx.delete(ref);
          if (conLlaves) tx.set(refLlave('borrado', id), { jugadorId: id, tipo: 'borrado', borradoEn: F.serverTimestamp() });
          if (historial && snap.exists()) {
            const p = snap.data();
            anotar(tx, { accion: 'eliminar', tipo: 'jugador', objetivoId: id, nombre: nombreCompleto(p), cambios: compararJugador(p, null) });
          }
        }),
      );
    },

    /**
     * Altas, bajas, reingresos y cambios de equipo, todos a la vez o ninguno (en un cambio, uno sale y otro entra).
     * @param {{id: string, antes: object, equipo: string, estado: string}[]} movimientos  `antes`: el jugador como se
     *   veía en pantalla; si otra persona ya lo movió, no se toca nada (code 'cambio')
     */
    async mover(movimientos, usuario) {
      await conReglasAnteriores(MODOS_SIMPLES, ({ historial }) =>
        F.runTransaction(db, async (tx) => {
          const refs = movimientos.map((m) => F.doc(db, 'players', m.id));
          const previos = [];
          for (const r of refs) previos.push(await tx.get(r));
          movimientos.forEach((m, i) => {
            const p = previos[i].exists() ? previos[i].data() : null;
            if (!p || estadoDe(p) !== estadoDe(m.antes) || !mismoEquipo(p.equipo, m.antes.equipo)) throw errorCambio();
          });
          movimientos.forEach(({ equipo, estado }, i) => {
            const p = previos[i].data();
            tx.update(refs[i], { equipo, estado, [estado === 'activo' ? 'inscritoEn' : 'bajaEn']: F.serverTimestamp(), actualizadoEn: F.serverTimestamp(), actualizadoPor: usuario });
            if (historial) anotar(tx, { accion: 'editar', tipo: 'jugador', objetivoId: refs[i].id, nombre: nombreCompleto(p), cambios: compararEstado(p, { ...p, equipo, estado }) });
          });
        }),
      );
    },

    /** Anota que esos carnets ya se imprimieron: [{ id, huella }]. */
    async marcarCarnets(lista) {
      for (let i = 0; i < lista.length; i += 400) {
        const lote = F.writeBatch(db);
        for (const { id, huella } of lista.slice(i, i + 400)) lote.update(F.doc(db, 'players', id), { carnetDe: huella, carnetEn: F.serverTimestamp(), actualizadoEn: F.serverTimestamp() });
        await lote.commit();
      }
    },

    /** Deja constancia de los carnets que se generan, para reconocerlos aunque después cambien los datos: [{ id, huella }]. */
    async anotarCarnets(lista) {
      for (let i = 0; i < lista.length; i += 400) {
        const lote = F.writeBatch(db);
        for (const { id, huella } of lista.slice(i, i + 400)) lote.update(F.doc(db, 'players', id), { carnetsHechos: F.arrayUnion(huella), actualizadoEn: F.serverTimestamp() });
        await lote.commit();
      }
    },

    /** Clave secreta de los carnets. La crea el primer administrador que entra y ya no cambia; '' si todavía no hay. */
    async claveCarnets(admin) {
      const ref = F.doc(db, 'ajustes', 'sello');
      const s = await conexion.leer(() => F.getDoc(ref));
      if (s.exists()) return s.data().clave;
      if (!admin) return '';
      return F.runTransaction(db, async (tx) => {
        const previa = await tx.get(ref);
        if (previa.exists()) return previa.data().clave;
        const clave = claveNueva();
        tx.set(ref, { clave, torneo: '', edadMinima: 0, cupo: 1, creadoEn: F.serverTimestamp() }); // los otros campos los exigen las reglas de ajustes/
        return clave;
      });
    },

    /** Da su código a un jugador que se registró cuando no había. */
    async ponerCodigo(p, desde, usuario) {
      await conReglasAnteriores(MODOS_SIMPLES, ({ historial }) =>
        F.runTransaction(db, async (tx) => {
          const ref = F.doc(db, 'players', p.id);
          const snap = await tx.get(ref);
          if (!snap.exists() || snap.data().codigo) return;
          const c = await buscarCodigo(tx, snap.data(), desde);
          tx.set(c.ref, { jugadorId: p.id, tipo: 'codigo', creadoEn: F.serverTimestamp() });
          tx.update(ref, { codigo: c.codigo, actualizadoEn: F.serverTimestamp(), actualizadoPor: usuario });
          if (historial) anotar(tx, { accion: 'editar', tipo: 'jugador', objetivoId: p.id, nombre: nombreCompleto(p), cambios: [{ campo: 'Código', antes: '', despues: c.codigo }] });
        }),
      );
    },

    /**
     * Guarda muchos jugadores nuevos (datos ya con código, equipo y estado), en tandas.
     * @returns {Promise<{guardados: number, fallidos: {datos: object, motivo: string}[]}>}
     */
    async importar(lista, usuario, progreso = () => {}) {
      const TANDA = 100; // cada jugador son hasta 4 escrituras y Firestore admite 500 por lote
      const fallidos = [];
      let guardados = 0;
      for (let i = 0; i < lista.length; i += TANDA) {
        const parte = lista.slice(i, i + TANDA);
        try {
          await conReglasAnteriores(MODOS_SIMPLES, async ({ historial }) => {
            const lote = F.writeBatch(db);
            for (const datos of parte) {
              const ref = F.doc(F.collection(db, 'players'));
              lote.set(ref, { ...datos, ...(datos.estado ? { inscritoEn: F.serverTimestamp() } : {}), creadoEn: F.serverTimestamp(), actualizadoEn: F.serverTimestamp(), creadoPor: usuario });
              lote.set(refLlave('codigo', datos.codigo), { jugadorId: ref.id, tipo: 'codigo', creadoEn: F.serverTimestamp() });
              for (const [tipo, clave] of Object.entries(clavesDe(datos))) if (clave) lote.set(refLlave(tipo, clave), { jugadorId: ref.id, tipo, creadoEn: F.serverTimestamp() });
            }
            if (historial) anotar(lote, { accion: 'crear', tipo: 'jugador', objetivoId: 'importacion', nombre: `${parte.length} jugadores importados`, cambios: [{ campo: 'Códigos', antes: '', despues: parte.map((d) => d.codigo).join(', ').slice(0, 300) }] });
            await lote.commit();
          });
          guardados += parte.length;
        } catch (e) {
          if (e.code !== 'permission-denied') throw Object.assign(e, { guardados });
          // Alguna llave ya existía (un DUI o un código de alguien borrado): se guardan de uno en uno
          for (const { codigo, estado, ...datos } of parte) {
            try {
              await this.guardar({ datos, fotos: {}, usuario, codigoDesde: Number(codigo.slice(2)) });
              guardados++;
            } catch (e2) {
              if (e2.code !== 'repetido') throw Object.assign(e2, { guardados });
              fallidos.push({ datos, motivo: `Ese ${e2.tipo === 'dui' ? 'DUI' : 'carnet'} ya está registrado` });
            }
          }
        }
        progreso(Math.min(i + TANDA, lista.length), lista.length);
      }
      return { guardados, fallidos };
    },

    /* ---------- Ajustes del torneo ---------- */

    escucharAjustes(cb, cbError) {
      return enVivo(F.doc(db, 'ajustes', 'torneo'), {}, (snap) => cb(snap.exists() ? snap.data() : null), cbError);
    },
    async guardarAjustes(ajustes, antes) {
      const lote = F.writeBatch(db);
      lote.set(F.doc(db, 'ajustes', 'torneo'), { ...ajustes, actualizadoEn: F.serverTimestamp() });
      anotar(lote, { accion: 'editar', tipo: 'torneo', objetivoId: 'torneo', nombre: 'los ajustes del torneo', cambios: compararAjustes(antes, ajustes) });
      await lote.commit();
    },

    /* ---------- Equipos ---------- */

    escucharEquipos(cb, cbError) {
      return enVivo(F.collection(db, 'equipos'), {}, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), cbError);
    },

    /** Guarda el equipo y, si cambió de nombre, lo actualiza en sus jugadores (jugadoresIds). */
    async guardarEquipo({ id, nombre, color1, color2, patron = 'liso', numero = '', categoria = '', representante = '', telefono = '', jugadoresIds = [], antes = null }) {
      const ref = id ? F.doc(db, 'equipos', id) : F.doc(F.collection(db, 'equipos'));
      const cambios = compararEquipo(antes, { nombre, color1, color2, numero, categoria, representante, telefono }, jugadoresIds.length);
      // Firestore admite 500 escrituras por lote
      await conReglasAnteriores(MODOS_SIMPLES, async ({ historial }) => {
        const lote = F.writeBatch(db);
        lote.set(ref, { nombre, color1, color2, patron, numero, categoria, representante, telefono, actualizadoEn: F.serverTimestamp() });
        for (const j of jugadoresIds.slice(0, 400)) lote.update(F.doc(db, 'players', j), { equipo: nombre, actualizadoEn: F.serverTimestamp() });
        if (historial && cambios.length) anotar(lote, { accion: antes ? 'editar' : 'crear', tipo: 'equipo', objetivoId: ref.id, nombre, cambios });
        await lote.commit();
      });
      for (let i = 400; i < jugadoresIds.length; i += 400) {
        const lote = F.writeBatch(db);
        for (const j of jugadoresIds.slice(i, i + 400)) lote.update(F.doc(db, 'players', j), { equipo: nombre, actualizadoEn: F.serverTimestamp() });
        await lote.commit();
      }
      return ref.id;
    },

    async eliminarEquipo(id, nombre = '') {
      await conReglasAnteriores(MODOS_SIMPLES, async ({ historial }) => {
        const lote = F.writeBatch(db);
        lote.delete(F.doc(db, 'equipos', id));
        if (historial) anotar(lote, { accion: 'eliminar', tipo: 'equipo', objetivoId: id, nombre });
        await lote.commit();
      });
    },

    /* ---------- Usuarios autorizados (solo administradores; lo exigen las reglas) ---------- */

    escucharUsuarios(cb, cbError) {
      return enVivo(
        F.collection(db, 'allowed'),
        {},
        (snap) => cb(snap.docs.map((d) => {
          const x = d.data();
          return { email: d.id, nombre: x.nombre || '', admin: x.admin === true, agregadoPor: x.agregadoPor || '', agregadoEn: x.agregadoEn?.toDate?.() ?? null };
        })),
        cbError,
      );
    },

    async crearUsuario({ email, nombre, admin, por }) {
      await conReglasAnteriores(MODOS_SIMPLES, async ({ historial }) => {
        const lote = F.writeBatch(db);
        lote.set(F.doc(db, 'allowed', email), { nombre, admin: !!admin, agregadoPor: por, agregadoEn: F.serverTimestamp() });
        if (historial) anotar(lote, { accion: 'crear', tipo: 'usuario', objetivoId: email, nombre: email, cambios: [{ campo: 'Rol', antes: '', despues: rol(admin) }] });
        await lote.commit();
      });
    },

    async cambiarRol(email, admin) {
      await conReglasAnteriores(MODOS_SIMPLES, async ({ historial }) => {
        const lote = F.writeBatch(db);
        lote.update(F.doc(db, 'allowed', email), { admin });
        if (historial) anotar(lote, { accion: 'editar', tipo: 'usuario', objetivoId: email, nombre: email, cambios: [{ campo: 'Rol', antes: rol(!admin), despues: rol(admin) }] });
        await lote.commit();
      });
    },

    async quitarUsuario(email, admin = false) {
      await conReglasAnteriores(MODOS_SIMPLES, async ({ historial }) => {
        const lote = F.writeBatch(db);
        lote.delete(F.doc(db, 'allowed', email));
        if (historial) anotar(lote, { accion: 'eliminar', tipo: 'usuario', objetivoId: email, nombre: email, cambios: [{ campo: 'Rol', antes: rol(admin), despues: '' }] });
        await lote.commit();
      });
    },

    /**
     * Historial, de lo más nuevo a lo más viejo. Con `objetivoId`, solo lo de ese jugador.
     * @returns {Promise<{asientos: object[], cursor: object|null}>} cursor: se pasa como `desde` para ver más
     */
    async leerHistorial({ objetivoId, desde = null } = {}) {
      const col = F.collection(db, 'historial');
      const TANDA = 40;
      const snap = await conexion.leer(async () => {
        const s = await F.getDocs(
          objetivoId
            ? F.query(col, F.where('objetivoId', '==', objetivoId), F.limit(300)) // se ordena aquí: así no hace falta crear un índice
            : F.query(col, F.orderBy('cuando', 'desc'), ...(desde ? [F.startAfter(desde)] : []), F.limit(TANDA)),
        );
        // Sin conexión, getDocs no falla: devuelve lo que tenga en memoria, casi siempre nada
        if (s.metadata?.fromCache) throw Object.assign(new Error('sin conexión'), { code: 'unavailable' });
        return s;
      });
      const asientos = snap.docs.map((d) => ({ id: d.id, ...d.data(), cuando: d.data().cuando?.toDate?.() ?? null }));
      if (objetivoId) asientos.sort((a, b) => (b.cuando ?? 0) - (a.cuando ?? 0));
      return { asientos, cursor: !objetivoId && snap.docs.length === TANDA ? snap.docs.at(-1) : null };
    },

    /** Foto del jugador (dataURL), o '' si no tiene. */
    async cargarRetrato(id) {
      const s = await conexion.leer(() => F.getDoc(refFoto(id, 'retrato')));
      return s.exists() ? s.data().data : '';
    },

    /** @returns {Promise<Record<string,string>>} clave -> dataURL (solo las que existen) */
    async cargarFotos(id, { incluirAntiguas = false } = {}) {
      const claves = incluirAntiguas ? [...CLAVES_FOTO, ...CLAVES_ANTIGUAS] : CLAVES_FOTO;
      const out = {};
      await Promise.all(claves.map(async (c) => {
        const s = await conexion.leer(() => F.getDoc(refFoto(id, c)));
        if (s.exists()) out[c] = s.data().data;
      }));
      return out;
    },
  };
}
