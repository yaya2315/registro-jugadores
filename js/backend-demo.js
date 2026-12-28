// Modo demostración: mismos métodos que backend-firebase.js pero en memoria.
// Solo se activa en localhost con ?demo (ver app.js). Sirve para probar la interfaz sin tocar la base real.

import { claveDocumento } from './parser.js';
import { compararEquipo, compararJugador, rol } from './historial.js';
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
  { nombres: 'Juan Carlos', apellidos: 'Pérez Martínez', fechaNacimiento: '2001-06-14', equipo: 'Águilas FC', posicion: 'Delantero', camiseta: '9', dui: '12345678-4', carnet: 'FB-00123', telefono: '7777-1234', notas: '', foto: retratoSvg('#3b2417', '#e0ac82'), creadoEn: hace(1) },
  { nombres: 'Luis Alberto', apellidos: 'Ramos', fechaNacimiento: '1998-11-03', equipo: 'Halcones', posicion: 'Portero', camiseta: '1', dui: '05482135-1', carnet: '', telefono: '', notas: 'Falta entregar el carnet.', foto: retratoSvg('#1c1512', '#c68a62'), creadoEn: hace(2) },
  { nombres: 'María José', apellidos: 'López García', fechaNacimiento: '2004-02-21', equipo: 'Águilas FC', posicion: 'Mediocampista', camiseta: '8', dui: '', carnet: 'FB-00456', telefono: '7000-9876', notas: '', foto: '', creadoEn: hace(5) },
];

export const CLAVES_FOTO = ['dui_frente', 'dui_reverso', 'carnet_frente', 'carnet_reverso'];

export async function crear() {
  let jugadores = SEMILLA.map((p, i) => ({ id: `demo${i + 1}`, ...p }));
  // ?demo&jugadores=40 agrega jugadores inventados, para probar listas y hojas de carnets grandes
  const extra = Math.min(300, Number(new URLSearchParams(location.search).get('jugadores')) || 0);
  for (let i = 0; i < extra; i++) {
    jugadores.push({
      id: `extra${i}`, nombres: ['Mario', 'Kevin', 'Óscar', 'Diego'][i % 4], apellidos: `${['Alfaro', 'Bonilla', 'Cruz', 'Núñez', 'Zepeda'][i % 5]} ${i + 1}`,
      equipo: ['Águilas FC', 'Halcones', 'Tigres del Sur'][i % 3], posicion: 'Defensa', camiseta: String((i % 40) + 2), dui: '', carnet: `EX-${1000 + i}`,
      fechaNacimiento: '2003-05-10', telefono: '', notas: '', foto: retratoSvg('#241a14', ['#d9a27c', '#b87d56', '#8a5a3c'][i % 3]), creadoEn: hace(6 + i),
    });
  }
  const fotosDoc = new Map(); // `${id}/${clave}` -> dataURL
  for (const p of jugadores) fotosDoc.set(`${p.id}/${p.dui ? 'dui' : 'carnet'}_frente`, p.foto || retratoSvg('#3b2417', '#e0ac82')); // editar exige al menos una foto
  const oyentes = new Set();
  const avisar = () => oyentes.forEach((cb) => cb(jugadores.map((p) => ({ ...p }))));
  // Varias pestañas en demostración comparten los datos, como si fueran dos teléfonos con la misma base
  const canal = new BroadcastChannel('jugadores-demo');
  const emitir = () => { avisar(); canal.postMessage({ jugadores, equipos, historial, fotos: [...fotosDoc] }); };
  canal.onmessage = ({ data }) => {
    ({ jugadores, equipos, historial } = data);
    fotosDoc.clear();
    for (const [k, v] of data.fotos) fotosDoc.set(k, v);
    oyentesEquipos.forEach((cb) => cb(equipos.map((e) => ({ ...e }))));
    avisar();
  };

  let usuarios = [
    { email: 'demo@local', nombre: 'Tú (demostración)', admin: true, agregadoPor: '', agregadoEn: new Date() },
    { email: 'entrenador@gmail.com', nombre: 'Carlos Entrenador', admin: false, agregadoPor: 'demo@local', agregadoEn: new Date() },
  ];
  let equipos = [{ id: 'eq1', nombre: 'Águilas FC', color1: '#1565c0', color2: '#ffffff', patron: 'rayas' }];
  const oyentesEquipos = new Set();
  const emitirEquipos = () => oyentesEquipos.forEach((cb) => cb(equipos.map((e) => ({ ...e }))));

  let historial = [];
  const anotar = (accion, tipo, objetivoId, nombre, cambios = []) => {
    if (accion !== 'editar' || cambios.length) historial = [{ id: `h${historial.length}`, accion, tipo, objetivoId, nombre, cambios, correo: 'demo@local', cuando: new Date() }, ...historial];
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
    async guardarEquipo({ id, nombre, color1, color2, patron, jugadoresIds = [], antes = null }) {
      const e = { id: id || `eq${Date.now()}`, nombre, color1, color2, patron };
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
    async guardar({ id, datos, fotos, usuario }) {
      const nuevoId = id || `demo${Date.now()}`;
      // Misma regla que Firestore: un DUI o carnet no puede estar en dos jugadores distintos.
      for (const tipo of ['dui', 'carnet']) {
        const clave = claveDocumento(tipo, datos[tipo]);
        const otro = clave && jugadores.find((p) => p.id !== nuevoId && claveDocumento(tipo, p[tipo]) === clave);
        if (otro) throw Object.assign(new Error('DUI o carnet repetido'), { code: 'repetido', tipo, jugadorId: otro.id });
      }
      const previo = jugadores.find((p) => p.id === nuevoId);
      const reg = { ...previo, ...datos, id: nuevoId, creadoEn: previo?.creadoEn ?? new Date(), creadoPor: previo?.creadoPor ?? usuario, actualizadoEn: new Date() };
      anotar(previo ? 'editar' : 'crear', 'jugador', nuevoId, nombreCompleto(datos), compararJugador(previo, datos, fotos));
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
    async cargarFotos(id) {
      const out = {};
      for (const c of CLAVES_FOTO) if (fotosDoc.has(`${id}/${c}`)) out[c] = fotosDoc.get(`${id}/${c}`);
      return out;
    },
  };
}
