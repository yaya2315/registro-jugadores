// Modo demostración: mismos métodos que backend-firebase.js pero en memoria.
// Solo se activa en localhost con ?demo (ver app.js). Sirve para probar la interfaz sin tocar la base real.

import { claveDocumento } from './parser.js';
import { compararAjustes, compararEquipo, compararEstado, compararJugador, rol } from './historial.js';
import { armarCodigo, estadoDe, mismoEquipo, prefijoCodigo, transicion } from './reglas.js';
import { nombreCompleto } from './util.js';

// Persona dibujada, sin fondo y encuadrada como las fotos que salen de un documento.
const retratoSvg = (cabello, piel) =>
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400" viewBox="0 0 300 400">` +
    `<path d="M0 400V372C30 346 80 338 106 326H194C220 338 270 346 300 372V400Z" fill="#3a4652"/><path d="M104 270H196V338C180 362 120 362 104 338Z" fill="${piel}"/>` +
    `<ellipse cx="150" cy="160" rx="112" ry="118" fill="${cabello}"/><ellipse cx="150" cy="200" rx="98" ry="124" fill="${piel}"/>` +
    `<circle cx="112" cy="192" r="8" fill="#222"/><circle cx="188" cy="192" r="8" fill="#222"/><path d="M118 262q32 18 64 0" fill="none" stroke="#7a3b2e" stroke-width="7" stroke-linecap="round"/></svg>`,
  );

const hace = (dias) => new Date(Date.now() - dias * 86400000);

const SEMILLA = [
  { nombres: 'Juan Carlos', apellidos: 'Pérez Martínez', codigo: 'PM001', inscripcion: '2101', fechaNacimiento: '1985-06-14', equipo: 'Águilas FC', estado: 'activo', dui: '12345678-4', carnet: 'FB-00123', telefono: '7777-1234', notas: '', foto: retratoSvg('#3b2417', '#e0ac82'), creadoEn: hace(1), inscritoEn: hace(1) },
  { nombres: 'Luis Alberto', apellidos: 'Ramos', codigo: 'LR001', inscripcion: '2102', fechaNacimiento: '1979-11-03', equipo: 'Halcones', estado: 'activo', dui: '05482135-1', telefono: '', notas: '', foto: retratoSvg('#1c1512', '#c68a62'), creadoEn: hace(2), inscritoEn: hace(12) },
  { nombres: 'Mario José', apellidos: 'López García', codigo: 'LG001', fechaNacimiento: '', equipo: 'Águilas FC', estado: 'activo', dui: '01234567-8', telefono: '7000-9876', notas: '', foto: '', creadoEn: hace(5), inscritoEn: hace(5) },
  { nombres: 'Óscar Iván', apellidos: 'De León Cruz', codigo: 'LC001', fechaNacimiento: '1982-02-09', equipo: 'Halcones', estado: 'baja', dui: '22222222-2', telefono: '', notas: '', foto: retratoSvg('#1c1512', '#d9a27c'), creadoEn: hace(30), bajaEn: hace(3) },
  { nombres: 'Pedro Antonio', apellidos: 'Guzmán Rivas', codigo: 'GR001', fechaNacimiento: '1990-08-21', equipo: '', estado: '', dui: '33333333-3', telefono: '', notas: '', foto: retratoSvg('#3b2417', '#b87d56'), creadoEn: hace(40) },
  { nombres: 'Rafael', apellidos: 'Sosa Alvarado', codigo: 'SA001', fechaNacimiento: '1970-01-30', equipo: 'Águilas FC', estado: 'activo', funcion: 'representante', dui: '44444444-4', telefono: '7111-2222', notas: '', foto: '', creadoEn: hace(41), inscritoEn: hace(41) },
];

export const CLAVES_FOTO = ['ficha_frente', 'dui_frente', 'dui_reverso', 'carnet_frente', 'carnet_reverso'];

export async function crear() {
  const fotosDoc = new Map(); // `${id}/${clave}` -> dataURL
  const sembrar = ({ foto, ...p }) => {
    if (foto) fotosDoc.set(`${p.id}/retrato`, foto);
    return { ...p, fotoV: foto ? 'demo' : '' };
  };
  let jugadores = SEMILLA.map((p, i) => sembrar({ id: `demo${i + 1}`, ...p }));
  // ?demo&jugadores=40 agrega jugadores inventados, para probar listas y hojas de carnets grandes
  const extra = Math.min(2000, Number(new URLSearchParams(location.search).get('jugadores')) || 0);
  for (let i = 0; i < extra; i++) {
    const apellidos = `${['Alfaro', 'Bonilla', 'Cruz', 'Núñez', 'Zepeda'][i % 5]} ${['Mejía', 'Portillo', 'Reyes'][i % 3]}`;
    const equipo = extra > 100 && i % 9 === 0 ? '' : `Equipo ${String.fromCharCode(65 + (i % Math.max(3, Math.ceil(extra / 20))) % 26)}${extra > 520 ? Math.floor(i / 520) + 1 : ''}`;
    jugadores.push(sembrar({
      id: `extra${i}`, nombres: ['Mario', 'Kevin', 'Óscar', 'Diego'][i % 4], apellidos, codigo: armarCodigo(prefijoCodigo({ apellidos }), i + 1), equipo, estado: equipo ? 'activo' : '',
      dui: '', carnet: `EX-${1000 + i}`, inscripcion: String(3000 + i), fechaNacimiento: `19${70 + (i % 20)}-05-10`, telefono: '', notas: '',
      foto: retratoSvg('#241a14', ['#d9a27c', '#b87d56', '#8a5a3c'][i % 3]), creadoEn: hace(6 + i), inscritoEn: hace(6 + i),
    }));
  }
  const oyentes = new Set();
  const avisar = () => oyentes.forEach((cb) => cb(jugadores.map((p) => ({ ...p }))));
  // Varias pestañas en demostración comparten los datos, como si fueran dos teléfonos con la misma base
  const canal = new BroadcastChannel('jugadores-demo');
  const emitir = () => { avisar(); canal.postMessage({ jugadores, equipos, historial, ajustes, fotos: [...fotosDoc] }); };
  canal.onmessage = ({ data }) => {
    ({ jugadores, equipos, historial, ajustes } = data);
    fotosDoc.clear();
    for (const [k, v] of data.fotos) fotosDoc.set(k, v);
    oyentesEquipos.forEach((cb) => cb(equipos.map((e) => ({ ...e }))));
    avisar();
  };

  let usuarios = [
    { email: 'demo@local', nombre: 'Tú (demostración)', admin: true, agregadoPor: '', agregadoEn: new Date() },
    { email: 'entrenador@gmail.com', nombre: 'Carlos Entrenador', admin: false, agregadoPor: 'demo@local', agregadoEn: new Date() },
  ];
  let equipos = [{ id: 'eq1', nombre: 'Águilas FC', representante: 'Rafael Sosa Alvarado', telefono: '7111-2222', color1: '#1565c0', color2: '#ffffff' }];
  let ajustes = { torneo: 'Torneo de demostración', categoria: '33 años', lugar: 'Sonsonate', temporada: '2027', edadMinima: 33, cupo: 20 };
  const oyentesAjustes = new Set();
  const oyentesEquipos = new Set();
  const emitirEquipos = () => oyentesEquipos.forEach((cb) => cb(equipos.map((e) => ({ ...e }))));

  let historial = [];
  const anotar = (accion, tipo, objetivoId, nombre, cambios = []) => {
    if (accion !== 'editar' || cambios.length) historial = [{ id: `h${historial.length}`, accion, tipo, objetivoId, nombre, cambios, correo: 'demo@local', cuando: new Date() }, ...historial];
  };
  const codigos = new Set(jugadores.map((p) => p.codigo)); // los de jugadores borrados siguen aquí: no se repiten
  const nuevoCodigo = (datos, desde) => {
    for (let n = Math.max(1, desde); ; n++) {
      const c = armarCodigo(prefijoCodigo(datos), n);
      if (!codigos.has(c)) { codigos.add(c); return c; }
    }
  };
  let avisarSesion = () => {};
  const params = new URLSearchParams(location.search);

  const oyentesUsuarios = new Set();
  const emitirUsuarios = () => oyentesUsuarios.forEach((cb) => cb(usuarios.map((u) => ({ ...u }))));

  return {
    alCambiarSesion(cb) {
      // ?demo&rol=normal entra como usuario sin permisos de administrador
      // ?demo&acceso muestra primero la pantalla de acceso (sirve cualquier correo y contraseña inventados)
      const admin = params.get('rol') !== 'normal';
      avisarSesion = () => cb({ email: 'demo@local', admin }, '');
      setTimeout(() => (params.has('acceso') ? cb(null, '') : avisarSesion()), 50);
      return () => {};
    },

    escucharEquipos(cb) {
      oyentesEquipos.add(cb);
      setTimeout(emitirEquipos, 30);
      return () => oyentesEquipos.delete(cb);
    },
    async guardarEquipo({ id, jugadoresIds = [], antes = null, ...datos }) {
      const { nombre } = datos;
      const e = { id: id || `eq${Date.now()}`, ...datos };
      equipos = [...equipos.filter((x) => x.id !== e.id), e];
      jugadores = jugadores.map((p) => (jugadoresIds.includes(p.id) ? { ...p, equipo: nombre } : p));
      anotar(antes ? 'editar' : 'crear', 'equipo', e.id, nombre, compararEquipo(antes, e, jugadoresIds.length));
      emitirEquipos();
      emitir();
      return e.id;
    },
    async eliminarEquipo(id, nombre = '') {
      anotar('eliminar', 'equipo', id, nombre);
      equipos = equipos.filter((e) => e.id !== id);
      emitirEquipos();
    },

    escucharUsuarios(cb) {
      oyentesUsuarios.add(cb);
      setTimeout(emitirUsuarios, 30);
      return () => oyentesUsuarios.delete(cb);
    },
    async crearUsuario({ email, nombre, admin, por }) {
      usuarios = [...usuarios, { email, nombre, admin: !!admin, agregadoPor: por, agregadoEn: new Date() }];
      anotar('crear', 'usuario', email, email, [{ campo: 'Rol', antes: '', despues: rol(admin) }]);
      emitirUsuarios();
    },
    async cambiarRol(email, admin) {
      usuarios = usuarios.map((u) => (u.email === email ? { ...u, admin } : u));
      anotar('editar', 'usuario', email, email, [{ campo: 'Rol', antes: rol(!admin), despues: rol(admin) }]);
      emitirUsuarios();
    },
    async quitarUsuario(email, admin = false) {
      anotar('eliminar', 'usuario', email, email, [{ campo: 'Rol', antes: rol(admin), despues: '' }]);
      usuarios = usuarios.filter((u) => u.email !== email);
      emitirUsuarios();
    },
    async leerHistorial({ objetivoId, desde = 0 } = {}) {
      const l = historial.filter((a) => !objetivoId || a.objetivoId === objetivoId);
      const hasta = (desde || 0) + 40;
      return { asientos: l.slice(desde || 0, hasta), cursor: !objetivoId && l.length > hasta ? hasta : null };
    },
    async iniciarSesion() { avisarSesion(); },
    async entrarConClave(_correo, clave) {
      if (clave.length < 6) throw Object.assign(new Error('demo'), { code: 'auth/invalid-credential' });
      avisarSesion();
    },
    async pedirClave() {},
    async cerrarSesion() { location.reload(); },
    escuchar(cb) {
      oyentes.add(cb);
      setTimeout(avisar, 50);
      return () => oyentes.delete(cb);
    },
    async guardar({ id, datos, fotos, usuario, codigoDesde = 1 }) {
      const nuevoId = id || `demo${Date.now()}`;
      // Misma regla que Firestore: un DUI o carnet no puede estar en dos jugadores distintos.
      for (const tipo of ['dui', 'carnet']) {
        const clave = claveDocumento(tipo, datos[tipo]);
        const otro = clave && jugadores.find((p) => p.id !== nuevoId && claveDocumento(tipo, p[tipo]) === clave);
        if (otro) throw Object.assign(new Error('DUI o carnet repetido'), { code: 'repetido', tipo, jugadorId: otro.id });
      }
      const previo = jugadores.find((p) => p.id === nuevoId);
      const { alta, ...lugar } = transicion(previo, datos.equipo);
      const codigo = previo?.codigo || nuevoCodigo(datos, codigoDesde);
      const reg = { ...previo, ...datos, ...lugar, codigo, ...(alta ? { inscritoEn: new Date() } : {}), id: nuevoId, creadoEn: previo?.creadoEn ?? new Date(), creadoPor: previo?.creadoPor ?? usuario, actualizadoEn: new Date() };
      anotar(previo ? 'editar' : 'crear', 'jugador', nuevoId, nombreCompleto(datos), compararJugador(previo, { ...datos, codigo }, fotos));
      jugadores = previo ? jugadores.map((p) => (p.id === nuevoId ? reg : p)) : [reg, ...jugadores];
      for (const [clave, data] of Object.entries(fotos)) {
        if (data) fotosDoc.set(`${nuevoId}/${clave}`, data);
        else fotosDoc.delete(`${nuevoId}/${clave}`);
      }
      emitir();
      return { id: nuevoId, sinLlaves: false, sinHistorial: false };
    },
    async eliminar(id) {
      const p = jugadores.find((x) => x.id === id);
      anotar('eliminar', 'jugador', id, nombreCompleto(p), compararJugador(p, null));
      if (p) jugadores = jugadores.filter((x) => x.id !== id);
      emitir();
    },
    async mover(movimientos) {
      for (const m of movimientos) {
        const p = jugadores.find((x) => x.id === m.id);
        if (!p || estadoDe(p) !== estadoDe(m.antes) || !mismoEquipo(p.equipo, m.antes.equipo)) throw Object.assign(new Error('El jugador cambió'), { code: 'cambio' });
      }
      for (const { id, equipo, estado } of movimientos) {
        const p = jugadores.find((x) => x.id === id);
        const q = { ...p, equipo, estado, [estado === 'activo' ? 'inscritoEn' : 'bajaEn']: new Date(), actualizadoEn: new Date() };
        anotar('editar', 'jugador', id, nombreCompleto(p), compararEstado(p, q));
        jugadores = jugadores.map((x) => (x.id === id ? q : x));
      }
      emitir();
    },
    async marcarCarnets(lista) {
      const m = new Map(lista.map((x) => [x.id, x.huella]));
      jugadores = jugadores.map((p) => (m.has(p.id) ? { ...p, carnetDe: m.get(p.id), carnetEn: new Date() } : p));
      emitir();
    },
    async anotarCarnets(lista) {
      const m = new Map(lista.map((x) => [x.id, x.huella]));
      jugadores = jugadores.map((p) => (m.has(p.id) ? { ...p, carnetsHechos: [...new Set([...(p.carnetsHechos ?? []), m.get(p.id)])] } : p));
      emitir();
    },
    async claveCarnets() { return 'clave-de-demostracion'; },
    async ponerCodigo(p, desde) {
      jugadores = jugadores.map((x) => (x.id === p.id && !x.codigo ? { ...x, codigo: nuevoCodigo(x, desde) } : x));
      emitir();
    },
    async importar(lista, usuario, progreso = () => {}) {
      jugadores = [...jugadores, ...lista.map((d, i) => { codigos.add(d.codigo); return { ...d, id: `imp${Date.now()}${i}`, creadoEn: new Date(), creadoPor: usuario, ...(d.estado ? { inscritoEn: new Date() } : {}) }; })];
      anotar('crear', 'jugador', 'importacion', `${lista.length} jugadores importados`);
      progreso(lista.length, lista.length);
      emitir();
      return { guardados: lista.length, fallidos: [] };
    },
    escucharAjustes(cb) {
      oyentesAjustes.add(cb);
      setTimeout(() => cb(ajustes), 20);
      return () => oyentesAjustes.delete(cb);
    },
    async guardarAjustes(nuevos, antes) {
      anotar('editar', 'torneo', 'torneo', 'los ajustes del torneo', compararAjustes(antes, nuevos));
      ajustes = nuevos;
      oyentesAjustes.forEach((cb) => cb(ajustes));
    },
    async cargarRetrato(id) {
      return fotosDoc.get(`${id}/retrato`) ?? '';
    },
    async cargarFotos(id) {
      const out = {};
      for (const c of CLAVES_FOTO) if (fotosDoc.has(`${id}/${c}`)) out[c] = fotosDoc.get(`${id}/${c}`);
      return out;
    },
  };
}
