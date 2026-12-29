import { VERSION } from './instalar.js';
import { CONFIGURADO } from './firebase-config.js';
import { procesarFoto, cargarCanvas, comprimir, notaRetrato, recorteCentrado } from './images.js';
import { iniciarCamara } from './camara.js';
import { girar, leerDocumento } from './lectura.js';
import { extraerRostro } from './rostro.js';
import { parsearLecturas, validarDUI, formatearDUI, normalizar, claveDocumento } from './parser.js';
import { $, $$, el, DOCS, ladosDe, CLAVES, tituloFoto, fechaLegible, edad, nombreCompleto, claveEquipo, fechaHora, iguales, leerFotosDe, aFecha, plural, ocupar, resaltar, versionFoto } from './util.js';
import { armarCodigo, ESTADOS, esJugador, estadoDe, inscritos, leerCodigo, mismoEquipo, comprobarFecha, motivoEdad, motivoNoEntra, ocupados, prefijoCodigo, problemas, siguienteNumero, tieneFoto } from './reglas.js';
import { datosFicha } from './ficha.js';
import { leerManuscrito } from './manuscrita.js';
import { leerEnlace, marcaDe, revisarMarca } from './marca.js';
import { construirCsv, descargar } from './respaldo.js';
import { construirActa, construirPlanilla, construirFicha, imprimir } from './impresion.js';
import { iniciarAdmin } from './admin.js';
import { iniciarEquipos } from './equipos.js';
import { iniciarCarnets } from './carnets.js';
import { iniciarRetratos } from './retratos.js';
import { iniciarTorneo } from './torneo.js';
import { iniciarPlantilla } from './plantilla.js';
import { iniciarImportar } from './importar.js';
import { iniciarLote } from './lote.js';
import { iniciarAcceso } from './acceso.js';
import { contar, iniciarSecciones } from './secciones.js';
import { conGuion, mostrarAyuda, validarCampo } from './validar.js';
import { iniciarHistorial } from './historial.js';
import { iniciarNavegacion } from './navegacion.js';
import { borrarBorrador, guardarBorrador, guardarEscrito, leerBorrador } from './borrador.js';

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

const DEMO = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('demo');

const vistas = {
  cargando: $('#vista-cargando'),
  config: $('#vista-config'),
  login: $('#vista-login'),
  app: $('#vista-app'),
};
const mostrarVista = (nombre) => {
  for (const [k, v] of Object.entries(vistas)) v.hidden = k !== nombre;
};

let toastTimer;
/** Aviso al pie. `accion`: { texto, fn } agrega un botón. Los errores duran más, y todos se pueden cerrar. */
function toast(msg, esError = false, accion = null) {
  const t = $('#toast');
  const boton = $('.toast-accion', t);
  $('.toast-texto', t).textContent = msg;
  $('use', t).setAttribute('href', esError ? '#i-mal' : '#i-bien');
  t.className = `toast${esError ? ' error' : ''}`;
  t.style.animation = '';
  boton.hidden = !accion;
  boton.textContent = accion?.texto ?? '';
  boton.onclick = accion ? () => { cerrarToast(); accion.fn(); } : null;
  // Dentro de una ventana abierta: si no, quedaría detrás de ella
  (($$('dialog[open]').at(-1)) ?? document.body).append(t);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(cerrarToast, (esError ? 4000 : 2500) + msg.length * 55 + (accion ? 2500 : 0));
}
function cerrarToast() {
  clearTimeout(toastTimer);
  const t = $('#toast');
  t.classList.add('sale');
  toastTimer = setTimeout(() => { t.hidden = true; t.classList.remove('sale'); document.body.append(t); }, 180);
}
$('.toast-cerrar').addEventListener('click', cerrarToast);
// Se cerró la ventana donde estaba el aviso: pasa a la de abajo, para que se alcance a leer
document.addEventListener('close', (ev) => {
  const t = $('#toast');
  if (t.hidden || !ev.target.contains(t)) return;
  t.style.animation = 'none';
  (($$('dialog[open]').at(-1)) ?? document.body).append(t);
}, true);

function mostrarLoginMsg(msg) {
  const m = $('#login-msg');
  m.textContent = msg || '';
  m.hidden = !msg;
}

/** Registros guardados con el formato anterior (un documento por registro) se leen como ficha. */
function adaptar(p) {
  const q = { ...p };
  if (!q.dui && !q.carnet && q.numero) {
    if (q.tipo === 'DUI') q.dui = q.numero;
    else q.carnet = q.numero;
  }
  q.foto = q.foto || '';
  return q;
}

const SIN_EQUIPO = '__sin__'; // opción "Sin equipo" del formulario (distinta de "todavía no se eligió")

/* ------------------------------------------------------------------ */
/* Arranque                                                            */
/* ------------------------------------------------------------------ */

if (!CONFIGURADO && !DEMO) {
  mostrarVista('config');
} else {
  iniciar().catch((e) => {
    console.error(e);
    mostrarVista('login');
    mostrarLoginMsg('No se pudo iniciar la aplicación. Revisa tu conexión e inténtalo de nuevo.');
  });
}

async function iniciar() {
  const modulo = DEMO ? await import('./backend-demo.js') : await import('./backend-firebase.js');
  const api = await modulo.crear();

  let usuario = null;
  let cancelarEscucha = null;
  let players = [];
  const filtro = { seccion: 'jugadores', estado: '', equipo: '', orden: 'recientes' };

  const retratos = iniciarRetratos({ api });
  const alCambiarAlgo = () => {
    if (!usuario) return;
    pintarLista();
    carnets.refrescar();
    plantilla.refrescar(equipos.lista());
    if (dlgForm.open) { pintarOpcionesEquipo(); revisarReglas(); }
  };
  const torneo = iniciarTorneo({ api, toast, alCambiar: alCambiarAlgo });
  const { ajustes } = torneo;
  const equipos = iniciarEquipos({ api, getJugadores: () => players, getAjustes: ajustes, toast, alCambiar: alCambiarAlgo, verPlantilla: (e) => plantilla.abrir(e), verCarnets: (nombre) => carnets.abrir(nombre) });
  const getClave = () => api.claveCarnets(!!usuario?.admin);
  const carnets = iniciarCarnets({ api, getClave, getJugadores: () => players, getAjustes: ajustes, retratos, equipoDe: equipos.equipoDe, toast });
  const plantilla = iniciarPlantilla({
    api, getUsuario: () => usuario, getJugadores: () => players, getAjustes: ajustes, retratos, toast,
    abrirJugador: (id) => abrirDetalle(id),
    imprimirHoja: (nombre) => abrirPlanilla(claveEquipo(nombre)),
    verCarnets: (nombre) => carnets.abrir(nombre),
  });
  const retratoDe = retratos.nodo;

  /* ---------- Sesión ---------- */

  const acceso = iniciarAcceso({ api });
  const historial = iniciarHistorial({ api });
  $('#btn-salir').addEventListener('click', async () => {
    if (usuario) await borrarBorrador(usuario.email);
    await api.cerrarSesion();
  });

  api.alCambiarSesion((user, aviso) => {
    cancelarEscucha?.();
    cancelarEscucha = null;
    equipos.dejarDeEscuchar();
    torneo.dejarDeEscuchar();
    usuario = user;
    players = [];
    cargando = true;
    if (!user) {
      mostrarVista('login');
      if (aviso) acceso.mensaje(aviso);
      return;
    }
    $('#usuario-email').textContent = user.email;
    $('#btn-admin').hidden = !user.admin; // solo los administradores ven "Administrar"
    mostrarVista('app');
    $('#lista').replaceChildren(...Array.from({ length: 5 }, () => el('li', { class: 'esqueleto', 'aria-hidden': 'true' }))); // mientras llegan los datos
    $('#vacio').hidden = true;
    $('#resumen').textContent = 'Cargando la liga…';
    secciones.ajustar();
    torneo.escuchar();
    equipos.escuchar();
    let primera = true;
    cancelarEscucha = api.escuchar(
      (lista, { alDia = true } = {}) => {
        avisarConexion(alDia);
        if (!alDia && lista.length < players.length) return; // sin conexión puede venir incompleta: se deja la que ya se ve
        const cambio = recibirJugadores(lista);
        if (lista.length || alDia) cargando = false;
        if (cambio || primera) pintarLista();
        if (cambio && !primera) actualizarAbiertas();
        if (primera && alDia) {
          primera = false;
          recuperarBorrador().then(abrirDelEnlace);
          ponerCodigosQueFaltan();
          if (user.admin) getClave().catch((e) => console.warn('Clave de los carnets:', e.code || e)); // la primera vez, la crea
        }
      },
      (e) => {
        console.error(e);
        toast(players.length ? 'Se perdió la conexión con los datos. Reintentando…' : 'No se pudieron cargar los jugadores. Reintentando…', true);
      },
    );
  });

  /** El QR del carnet trae ?c=QC017.7KM2PX: abre la ficha de ese jugador y dice si el carnet es legítimo. */
  function abrirDelEnlace() {
    const q = new URLSearchParams(location.search);
    const enlace = leerEnlace(q.get('c'));
    const codigo = leerCodigo(enlace.codigo);
    if (!codigo) return;
    q.delete('c');
    history.replaceState(history.state, '', location.pathname + (q.size ? `?${q}` : '')); // al recargar ya no se vuelve a abrir
    const p = players.find((x) => x.codigo === codigo);
    if (!p) return toast(`Carnet no reconocido: no hay ningún jugador con el código ${codigo}.`, true);
    if (dlgForm.open) return;
    abrirDetalle(p.id);
    revisarCarnet(p, enlace.marca);
  }

  let revisado = null; // { id, resultado } del carnet que se acaba de escanear
  async function revisarCarnet(p, marca) {
    let resultado;
    try {
      const clave = await getClave();
      if (!clave) return;
      resultado = await revisarMarca(clave, p, ajustes(), marca);
    } catch (e) {
      console.warn('Carnet:', e.code || e);
      resultado = 'sin-revisar';
    }
    revisado = { id: p.id, resultado };
    if (detalleP?.id === p.id) renderFicha(detalleP, detalleFotos);
  }
  const CARNET = {
    vigente: ['ok', 'Carnet legítimo', 'Lo hizo esta app y sus datos están al día. Compara la foto con la persona.'],
    anterior: ['aviso', 'Carnet legítimo, pero anterior', 'Lo hizo esta app, y después cambió algún dato, la foto o el equipo. Conviene imprimirlo otra vez.'],
    falso: ['error', 'Carnet no legítimo', 'Su marca no coincide con ningún carnet que esta app haya hecho para este jugador.'],
    'sin-marca': ['error', 'Carnet sin marca', 'No trae la marca de seguridad: es de una versión anterior o no salió de esta app.'],
    'sin-revisar': ['aviso', 'No se pudo revisar el carnet', 'Revisa tu conexión y vuelve a escanearlo.'],
  };
  function avisoCarnet(p) {
    if (revisado?.id !== p.id) return null;
    const [tono, titulo, texto] = CARNET[revisado.resultado];
    const estado = estadoDe(p) === 'activo' ? '' : ` Ojo: ahora está ${estadoDe(p) === 'baja' ? `de baja en ${p.equipo}` : 'sin equipo'}.`;
    return el('div', { class: `carnet-aviso ${tono}`, role: 'status' }, el('strong', { text: titulo }), el('p', { text: texto + (revisado.resultado === 'falso' ? '' : estado) }));
  }

  /** Los registrados antes de que hubiera códigos reciben el suyo, por orden de llegada. */
  async function ponerCodigosQueFaltan() {
    if (!usuario.admin) return; // con que lo haga un administrador basta
    const sin = players.filter((p) => !p.codigo && p.creadoEn).sort((a, b) => a.creadoEn - b.creadoEn);
    try {
      for (const p of sin) {
        if (!usuario) return;
        await api.ponerCodigo(p, siguienteNumero(players, prefijoCodigo(p)), usuario.email);
      }
    } catch (e) {
      console.warn('Códigos:', e.code || e);
    }
  }

  /* ---------- Cambios en vivo ---------- */

  /** Guarda la lista nueva. Los jugadores que no cambiaron conservan su mismo objeto. @returns {boolean} si algo cambió */
  function recibirJugadores(lista) {
    const antes = new Map(players.map((p) => [p.id, p]));
    const nuevos = lista.map((x) => {
      const p = adaptar(x);
      const viejo = antes.get(p.id);
      return viejo && iguales(viejo, p) ? viejo : p;
    });
    const cambio = nuevos.length !== players.length || nuevos.some((p, i) => p !== players[i]);
    players = nuevos;
    return cambio;
  }

  /** Además de la lista, se ponen al día las ventanas que estén abiertas. */
  function actualizarAbiertas() {
    plantilla.refrescar(equipos.lista());
    carnets.refrescar();
    historial.refrescar();
    if (dlgPlanilla.open) resumenPlanilla();
    if (dlgActa.open) resumenActa();
    if (dlgDetalle.open) actualizarFicha();
    if (dlgForm.open && !guardando) {
      if (editando) sincronizarEdicion();
      revisarReglas();
      evaluarRepetido(); // otro teléfono pudo registrar ese DUI/carnet mientras se llenaba el formulario
    }
  }

  let esperaConexion;
  function avisarConexion(alDia) {
    clearTimeout(esperaConexion);
    if (alDia) {
      if (!$('#sin-conexion').hidden) toast('Volvió la conexión. La lista está al día.');
      $('#sin-conexion').hidden = true;
    } else esperaConexion = setTimeout(() => { $('#sin-conexion').hidden = false; }, 4000); // un corte breve no se avisa
  }

  /** Lo recién guardado debe llegar enseguida; si no llega, la conexión se quedó muda y se vuelve a abrir. */
  function confirmarEnLista(yaLlego) {
    setTimeout(() => { if (usuario && !yaLlego()) api.reconectar?.(); }, 2500);
  }

  /* ---------- Lista (plantel) ---------- */

  const comparar = {
    recientes: (a, b) => (b.creadoEn?.getTime?.() ?? Infinity) - (a.creadoEn?.getTime?.() ?? Infinity),
    nombre: (a, b) => `${a.apellidos} ${a.nombres}`.localeCompare(`${b.apellidos} ${b.nombres}`, 'es'),
    codigo: (a, b) => (a.codigo || '\uffff').localeCompare(b.codigo || '\uffff'),
    equipo: (a, b) => (a.equipo || '￿').localeCompare(b.equipo || '￿', 'es') || comparar.nombre(a, b),
    edad: (a, b) => (b.fechaNacimiento || '').localeCompare(a.fechaNacimiento || '') || comparar.nombre(a, b),
  };
  // En "edad" los que no tienen fecha van al final.
  const ordenar = (lista) => {
    const f = comparar[filtro.orden];
    if (filtro.orden !== 'edad') return lista.sort(f);
    const con = lista.filter((p) => p.fechaNacimiento).sort(f);
    return [...con, ...lista.filter((p) => !p.fechaNacimiento).sort(comparar.nombre)];
  };

  /** [clave, nombre] de todos los equipos, ordenados por nombre. */
  const equiposActuales = () => equipos.lista().map((e) => [e.clave, e.nombre]);

  function pintarStats(equipos) {
    if (cargando) return; // todavía no llega la lista: contar desde ahí sería mentir
    const jugadores = players.filter(esJugador).length;
    const n = { total: jugadores, representantes: players.length - jugadores, equipos: equipos.length, revisar: players.filter((p) => problemas(p, ajustes()).length).length };
    for (const [k, v] of Object.entries(n)) contar($(`#st-${k}`), v);
  }

  function pintarEquipos(equipos) {
    const sel = $('#sel-equipo');
    const pintado = JSON.stringify(equipos);
    if (sel.dataset.pintado === pintado) return; // sin cambios: no se cierra si la persona la tiene desplegada
    sel.dataset.pintado = pintado;
    if (filtro.equipo && !equipos.some(([k]) => k === filtro.equipo)) filtro.equipo = '';
    sel.replaceChildren(
      el('option', { value: '', text: 'Todos los equipos' }),
      ...equipos.map(([k, nombre]) => el('option', { value: k, text: nombre, selected: k === filtro.equipo })),
    );
    sel.value = filtro.equipo;
  }

  const ESTADO_FILTRO = { activo: 'Inscritos', libre: 'Sin equipo', baja: 'De baja' };

  /** Filtros puestos: el número en el botón y, debajo del buscador, cada uno con su forma de quitarlo. */
  function pintarFiltros() {
    const enEquipos = filtro.seccion === 'equipos';
    const puestos = enEquipos ? [] : [
      filtro.estado && { texto: ESTADO_FILTRO[filtro.estado], quitar: () => ponerEstado('') },
      filtro.equipo && { texto: equiposActuales().find(([k]) => k === filtro.equipo)?.[1] ?? 'Equipo', quitar: () => { filtro.equipo = $('#sel-equipo').value = ''; pintarLista(); } },
    ].filter(Boolean);
    const marca = $('#filtros-activos');
    marca.textContent = puestos.length;
    marca.hidden = !puestos.length;
    const boton = $('#btn-filtros');
    boton.hidden = enEquipos;
    if (enEquipos) { $('#panel-filtros').hidden = true; boton.setAttribute('aria-expanded', 'false'); }
    boton.classList.toggle('con-filtros', puestos.length > 0);
    boton.setAttribute('aria-label', puestos.length ? `Filtros, ${plural(puestos.length, 'puesto', 'puestos')}` : 'Filtros');
    const caja = $('#filtros-puestos');
    caja.hidden = !puestos.length;
    caja.replaceChildren(...puestos.map((f) => el('button', { type: 'button', class: 'puesto', 'aria-label': `Quitar el filtro ${f.texto}`, onclick: f.quitar }, el('span', { text: f.texto }), icono('i-cerrar'))));
  }
  const icono = (id) => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#${id}"/></svg>`; return t.content.firstChild; };

  function ponerEstado(estado) {
    filtro.estado = estado;
    $$('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.estado === estado)));
    pintarLista();
  }
  function quitarFiltros() {
    $('#buscar').value = '';
    filtro.equipo = $('#sel-equipo').value = '';
    ponerEstado('');
  }

  /**
   * ¿Va en la sección que se está viendo? Los representantes no se mezclan con los jugadores: tienen la suya, y
   * además salen al buscar y al filtrar por un equipo.
   */
  function enSeccion(p, seccion, buscando) {
    if (seccion === 'revisar') return problemas(p, ajustes()).length > 0;
    if (seccion === 'representantes') return !esJugador(p);
    return esJugador(p) || buscando || !!filtro.equipo;
  }

  const SECCIONES = {
    jugadores: { titulo: 'Jugadores', buscar: 'Buscar por código, nombre, DUI o equipo', nuevo: 'Nuevo jugador' },
    representantes: { titulo: 'Representantes', buscar: 'Buscar un representante por nombre, código o equipo', nuevo: 'Nuevo representante' },
    equipos: { titulo: 'Equipos', buscar: 'Buscar un equipo por su nombre o su representante', nuevo: 'Nuevo equipo' },
    revisar: { titulo: 'Por revisar', buscar: 'Buscar entre los que faltan por revisar', nuevo: 'Nuevo jugador' },
  };
  function mostrarSeccionLista(seccion) {
    filtro.seccion = seccion;
    const s = SECCIONES[seccion];
    $('#titulo-seccion').textContent = s.titulo;
    $('#buscar').setAttribute('aria-label', s.buscar);
    $('#buscar').placeholder = seccion === 'equipos' ? 'Equipo o representante' : 'Buscar';
    $('#btn-nuevo span').textContent = s.nuevo;
    $('#sec-equipos').hidden = seccion !== 'equipos';
    $('#lista').hidden = seccion === 'equipos';
    pasando = true;
    pintarLista();
    pasando = false;
  }

  let cargando = true; // hasta que llega la primera lista

  function pintarLista() {
    if (cargando) return;
    const equiposTodos = equiposActuales();
    pintarStats(equiposTodos);
    pintarEquipos(equiposTodos);
    pintarFiltros();
    const texto = normalizar($('#buscar').value.trim()).replace(/\s+/g, ' ');
    if (filtro.seccion === 'equipos') return pintarSeccionEquipos(texto);

    const codigo = leerCodigo(texto); // «mr 32» encuentra a MR032
    const partes = texto.split(' ').filter(Boolean);
    const coincide = (p) => {
      if (!texto || (codigo && p.codigo === codigo)) return true;
      const donde = normalizar([p.codigo, p.nombres, p.apellidos, p.dui, p.inscripcion, p.carnet, p.equipo, p.posicion, p.telefono].join(' '));
      return partes.every((x) => donde.includes(x));
    };
    const pasa = (p) => (!filtro.estado || estadoDe(p) === filtro.estado) && (!filtro.equipo || claveEquipo(p.equipo) === filtro.equipo);
    const filtrados = ordenar(players.filter((p) => enSeccion(p, filtro.seccion, !!texto) && pasa(p) && coincide(p)));

    if (filtro.equipo) filtrados.sort((a, b) => Number(esJugador(a)) - Number(esJugador(b))); // en un equipo, el representante arriba
    ponerFilas(filtrados, texto);
    const n = filtrados.length;
    const [j, r] = [filtrados.filter(esJugador).length, filtrados.filter((p) => !esJugador(p)).length];
    $('#resumen').textContent = !n ? '' : filtro.seccion === 'revisar' ? `${n} por revisar. Debajo de cada nombre dice qué le falta.`
      : [j || !r ? plural(j, 'jugador', 'jugadores') : '', r ? plural(r, 'representante', 'representantes') : ''].filter(Boolean).join(' y ');
    if (n) { $('#vacio').hidden = true; return; }

    // Nada que mostrar: se dice por qué y se ofrece por dónde seguir
    const conFiltros = !!(filtro.estado || filtro.equipo);
    const enOtras = texto ? players.filter((p) => coincide(p)).length : 0;
    const acciones = [];
    if (enOtras) acciones.push(['Buscar en todos', () => { filtro.equipo = $('#sel-equipo').value = ''; ponerEstado(''); secciones.ir('jugadores'); }]);
    else if (conFiltros || texto) acciones.push([texto ? 'Borrar la búsqueda' : 'Quitar los filtros', quitarFiltros]);
    mostrarVacio(
      texto ? (enOtras ? `Aquí no está, pero hay ${plural(enOtras, 'coincidencia', 'coincidencias')} en el resto de la liga.` : `Nadie coincide con «${$('#buscar').value.trim()}».`)
        : conFiltros ? 'Nadie cumple esos filtros.'
        : filtro.seccion === 'revisar' ? 'Todo en orden: no hay nadie por revisar.'
        : filtro.seccion === 'representantes' ? 'Todavía no hay representantes.'
        : 'Todavía no hay jugadores. Empieza con la foto de su ficha o de su DUI.',
      acciones,
    );
  }

  function pintarSeccionEquipos(texto) {
    const { total, vistos, pasados } = equipos.pintar(texto);
    $('.equipos-acciones').hidden = !total;
    $('#resumen').textContent = !vistos ? '' : `${plural(vistos, 'equipo', 'equipos')}${pasados && !texto ? `, ${pasados} con más jugadores que el cupo` : ''}`;
    if (vistos) { $('#vacio').hidden = true; return; }
    mostrarVacio(total ? `Ningún equipo coincide con «${$('#buscar').value.trim()}».` : 'Todavía no hay equipos. Crea el primero para inscribir jugadores.', total ? [['Borrar la búsqueda', quitarFiltros]] : []);
  }

  function mostrarVacio(texto, acciones) {
    $('#vacio').hidden = false;
    $('#vacio-texto').textContent = texto;
    $('#vacio-acciones').replaceChildren(...acciones.map(([t, fn]) => el('button', { type: 'button', class: 'btn secundario', text: t, onclick: fn })));
  }

  // Solo se tocan las filas que cambiaron: así las fotos no parpadean ni se pierde el lugar al llegar un cambio.
  const filas = new Map(); // id -> { p, nodo }
  const PRIMERAS = 30;
  let porCompletar;
  let pasando = false; // se está cambiando de sección
  function ponerFilas(lista, texto = '') {
    clearTimeout(porCompletar);
    if (pasando && lista.length > PRIMERAS + 40) {
      // Al cambiar de sección se ponen primero las que caben a la vista, para que el paso sea fluido con más de mil
      const resto = lista;
      lista = lista.slice(0, PRIMERAS);
      porCompletar = setTimeout(() => ponerFilas(resto, texto), 480);
    }
    const ul = $('#lista');
    const visibles = new Set();
    const nodos = lista.map((p) => {
      const avisos = filtro.seccion === 'revisar' ? problemas(p, ajustes()).join('. ') : '';
      const marca = texto.length > 1 ? texto : '';
      let f = filas.get(p.id);
      if (f?.p !== p || f.avisos !== avisos || f.marca !== marca) filas.set(p.id, (f = { p, avisos, marca, nodo: crearFila(p, avisos, marca) }));
      visibles.add(f.nodo);
      return f.nodo;
    });
    for (const n of [...ul.children]) if (!visibles.has(n)) n.remove();
    nodos.forEach((n, i) => { if (ul.children[i] !== n) ul.insertBefore(n, ul.children[i] ?? null); });
    if (filas.size > players.length) {
      const ids = new Set(players.map((p) => p.id));
      for (const id of filas.keys()) if (!ids.has(id)) filas.delete(id);
    }
  }

  function crearFila(p, avisos = '', buscado = '') {
    const e = edad(p.fechaNacimiento);
    const estado = estadoDe(p);
    const meta = [e != null ? `${e} años` : '', esJugador(p) ? p.posicion : 'Representante', p.camiseta ? `N.º\u00a0${p.camiseta}` : ''].filter(Boolean).join(' · ');
    return el(
      'li',
      {},
      el(
        'button',
        { type: 'button', class: 'fila', onclick: () => abrirDetalle(p.id) },
        retratoDe(p, 'fila-foto'),
        el(
          'div',
          { class: 'fila-info' },
          el('div', { class: 'fila-equipo' }, p.equipo ? resaltar(p.equipo, buscado) : 'Sin equipo'),
          el('div', { class: 'fila-apellidos' }, resaltar(p.apellidos || p.nombres || '(sin nombre)', buscado)),
          p.apellidos ? el('div', { class: 'fila-nombres' }, resaltar(p.nombres, buscado)) : null,
          avisos ? el('div', { class: 'fila-avisos', text: avisos }) : meta ? el('div', { class: 'fila-meta', text: meta }) : null,
        ),
        el('div', { class: 'fila-docs' }, p.codigo ? el('span', { class: 'codigo' }, resaltar(p.codigo, buscado)) : null, el('span', { class: `estado ${estado}`, text: ESTADOS[estado] })),
      ),
    );
  }

  $('#btn-filtros').addEventListener('click', () => {
    const panel = $('#panel-filtros');
    panel.hidden = !panel.hidden;
    $('#btn-filtros').setAttribute('aria-expanded', String(!panel.hidden));
  });

  $('#buscar').addEventListener('input', pintarLista);
  $('#sel-equipo').addEventListener('change', (ev) => { filtro.equipo = ev.target.value; pintarLista(); });
  $('#sel-orden').addEventListener('change', (ev) => { filtro.orden = ev.target.value; pintarLista(); });
  $$('.chip').forEach((chip) => chip.addEventListener('click', () => ponerEstado(chip.dataset.estado)));

  const secciones = iniciarSecciones({ alCambiar: mostrarSeccionLista, puede: () => !$('dialog[open]') });

  /** Lleva la vista a alguien que se acaba de guardar y lo resalta un momento, para que se vea dónde quedó. */
  function destacar(id, intentos = 12) {
    const f = filas.get(id);
    if (!f?.nodo.isConnected || $('#lista').hidden) { if (intentos) setTimeout(() => destacar(id, intentos - 1), 150); return; }
    const caja = f.nodo.getBoundingClientRect();
    if (caja.top < 90 || caja.bottom > innerHeight - 90) f.nodo.scrollIntoView({ block: 'center' });
    f.nodo.classList.add('recien');
    setTimeout(() => f.nodo.classList.remove('recien'), 1800);
  }

  /* ---------- Exportar a Excel ---------- */

  $('#btn-csv').addEventListener('click', () => {
    if (!players.length) return toast('No hay jugadores para exportar.');
    const csv = construirCsv(ordenar([...players]));
    descargar(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `jugadores-${new Date().toISOString().slice(0, 10)}.csv`);
  });

  /* ---------- Fotos de documentos (lectura) ---------- */

  /** @returns {Promise<{fotos: Record<string,string>, deAntiguas: Set<string>}>} */
  async function cargarFotosDe(p) {
    try {
      return await leerFotosDe(api, p);
    } catch (e) {
      console.error(e);
      toast('No se pudieron cargar las fotos.', true);
      return { fotos: {}, deAntiguas: new Set() };
    }
  }

  /* ---------- Ficha del jugador ---------- */

  const dlgDetalle = $('#dlg-detalle');
  const dlgImg = $('#dlg-img');
  $('#version').textContent = `Versión ${VERSION}`;
  let detalleId = null;
  let detalleP = null; // jugador tal como se ve en la ficha
  let detalleFotos = null; // sus fotos de documentos, o null mientras cargan
  let borrando = null; // id del que se está eliminando desde esta pantalla

  function abrirVisor(src, alt) {
    const img = el('img', { src, alt });
    $('.visor-marco', dlgImg).replaceChildren(img);
    escala = 1;
    acercar(1);
    dlgImg.showModal();
  }

  let escala = 1;
  const ESCALA_MAX = 6;

  /** Acerca o aleja la foto del visor dejando quieto el punto indicado (o el centro). Acercada, se mueve con el dedo. */
  function acercar(nueva, punto = null) {
    const marco = $('.visor-marco', dlgImg);
    const img = $('img', marco);
    const e = Math.min(ESCALA_MAX, Math.max(1, nueva));
    const antes = img.getBoundingClientRect();
    const m = marco.getBoundingClientRect();
    const x = punto?.clientX ?? m.left + m.width / 2;
    const y = punto?.clientY ?? m.top + m.height / 2;
    const base = antes.width / escala;
    dlgImg.classList.toggle('acercada', e > 1);
    img.style.width = e > 1 ? `${base * e}px` : '';
    $('#img-zoom').textContent = e > 1 ? 'Alejar' : 'Acercar';
    if (e > 1 && antes.width) {
      const ahora = img.getBoundingClientRect();
      marco.scrollLeft += ahora.left + ((x - antes.left) / antes.width) * ahora.width - x;
      marco.scrollTop += ahora.top + ((y - antes.top) / antes.height) * ahora.height - y;
    }
    escala = e;
  }
  $('#img-zoom').addEventListener('click', () => acercar(escala > 1 ? 1 : 2.8));
  {
    const marco = $('.visor-marco', dlgImg);
    let pellizco = null; // dos dedos: distancia y escala al empezar
    let ultimo = 0;
    const separacion = ([a, b]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    marco.addEventListener('touchstart', (ev) => {
      if (ev.touches.length === 2) pellizco = { d: separacion(ev.touches), escala };
    }, { passive: true });
    marco.addEventListener('touchmove', (ev) => {
      if (!pellizco || ev.touches.length !== 2) return;
      ev.preventDefault();
      const [a, b] = ev.touches;
      acercar((pellizco.escala * separacion(ev.touches)) / pellizco.d, { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 });
    }, { passive: false });
    marco.addEventListener('touchend', () => { if (pellizco) ultimo = Date.now(); pellizco = null; });
    marco.addEventListener('click', (ev) => {
      if (ev.target.tagName !== 'IMG' || Date.now() - ultimo < 400) return; // soltar los dedos no es un toque
      acercar(escala > 1 ? 1 : 2.8, ev);
    });
  }

  /** Foto del formulario que se amplía al tocarla. */
  const fotoAmpliable = (src, alt) =>
    el('button', { type: 'button', class: 'foto-ver', 'aria-label': `Ampliar: ${alt}`, onclick: () => abrirVisor(src, alt) }, el('img', { src, alt }), el('span', { class: 'foto-ampliar', 'aria-hidden': 'true', text: 'Ampliar' }));

  dlgImg.addEventListener('click', (ev) => { if (ev.target === dlgImg) dlgImg.close(); });

  function bloqueDoc(clave, titulo, numero) {
    const hay = !!numero;
    let sello = null;
    if (hay && clave === 'dui') {
      const ok = validarDUI(numero);
      sello = el('span', { class: `sello ${ok ? 'ok' : 'warn'}`, text: ok ? 'Número válido' : 'Revisar número' });
    }
    return el(
      'div',
      { class: `doc-card ${hay ? '' : 'falta'}` },
      el('span', { class: 'doc-card-t', text: titulo }),
      el('strong', { class: 'doc-card-n', text: hay ? numero : 'Sin registrar' }),
      sello,
    );
  }

  /** Lo que se puede hacer con el equipo de este jugador. */
  function accionEquipo(p) {
    if (estadoDe(p) === 'libre') return null; // se inscribe desde el equipo, buscando su código
    const e = equipos.lista().find((x) => mismoEquipo(x.nombre, p.equipo));
    return e && el('button', { type: 'button', class: 'btn secundario', text: 'Ver su equipo', onclick: () => { dlgDetalle.close(); plantilla.abrir(e); } });
  }

  /** Marca que debe traer el carnet de ese jugador en el QR y, escondida, en el reverso. */
  const marcas = new WeakMap();
  async function ponerMarca(p) {
    if (marcas.has(p) || !esJugador(p) || estadoDe(p) !== 'activo') return;
    try {
      const clave = await getClave();
      if (!clave) return;
      marcas.set(p, await marcaDe(clave, p, ajustes()));
      if (detalleP === p) renderFicha(p, detalleFotos);
    } catch (e) { console.warn('Marca:', e.code || e); }
  }

  function renderFicha(p, fotos) {
    const e = edad(p.fechaNacimiento);
    const estado = estadoDe(p);
    const avisos = problemas(p, ajustes());
    const chips = [esJugador(p) ? p.posicion : 'Representante', p.camiseta ? `N.º\u00a0${p.camiseta}` : '', e != null ? `${e} años` : ''].filter(Boolean);
    const cuando = (v) => fechaHora(aFecha(v));
    const datos = [
      ['Nacimiento', fechaLegible(p.fechaNacimiento)],
      ['Teléfono', p.telefono ? el('a', { href: `tel:${p.telefono.replace(/[^\d+]/g, '')}`, text: p.telefono }) : ''],
      ['Carnet anterior', p.carnet],
      ['Notas', p.notas],
      ['Inscrito', estado === 'activo' ? cuando(p.inscritoEn) : ''],
      ['De baja', estado === 'baja' ? cuando(p.bajaEn) : ''],
      ['Marca del carnet', marcas.get(p) ?? ''],
      ['Carnet impreso', p.carnetDe ? cuando(p.carnetEn) : ''],
      ['Registrado', cuando(p.creadoEn)],
    ].filter(([, v]) => v);

    let seccionFotos;
    if (fotos === null) {
      seccionFotos = el('p', { class: 'cargando', text: 'Cargando fotos de los documentos…' });
    } else {
      const items = CLAVES.filter((c) => fotos[c]).map((c) => {
        const titulo = tituloFoto(c);
        return el(
          'figure',
          {},
          el('button', { type: 'button', class: 'miniatura-doc', 'aria-label': `Ampliar ${titulo}`, onclick: () => abrirVisor(fotos[c], titulo) }, el('img', { src: fotos[c], alt: titulo })),
          el('figcaption', { text: titulo }),
        );
      });
      seccionFotos = items.length ? el('div', { class: 'fotos-doc' }, items) : el('p', { class: 'cargando', text: 'Sin fotos de documentos.' });
    }

    $('#det-contenido').replaceChildren(...[
      avisoCarnet(p),
      el(
        'div',
        { class: 'ficha-cab' },
        retratoDe(p, 'ficha-foto'),
        el(
          'div',
          { class: 'ficha-id' },
          el('div', { class: 'fila-equipo', text: p.equipo || 'Sin equipo' }),
          el('h3', { class: 'ficha-apellidos', text: p.apellidos || p.nombres || '(sin nombre)' }),
          p.apellidos ? el('div', { class: 'ficha-nombres', text: p.nombres }) : null,
          el('div', { class: 'ficha-codigo' }, p.codigo ? el('span', { class: 'codigo', text: p.codigo }) : null, el('span', { class: `estado ${estado}`, text: ESTADOS[estado] })),
          chips.length ? el('div', { class: 'etiquetas' }, chips.map((c) => el('span', { class: 'etiqueta', text: c }))) : null,
        ),
      ),
      avisos.length ? el('div', { class: 'aviso revisar' }, el('strong', { text: 'Por revisar' }), el('ul', {}, avisos.map((a) => el('li', { text: a })))) : null,
      el(
        'div',
        { class: 'ficha-acciones' },
        esJugador(p) ? el('button', { type: 'button', class: 'btn secundario', text: 'Ver carnet', onclick: () => carnets.abrirUno(p) }) : null,
        accionEquipo(p),
        el('button', { type: 'button', class: 'btn secundario', text: 'Imprimir ficha', onclick: () => imprimirFicha(p) }),
        usuario?.admin ? el('button', { type: 'button', class: 'btn secundario', text: 'Ver cambios', onclick: () => historial.abrir({ id: p.id, nombre: nombreCompleto(p) }) }) : null,
      ),
      el('div', { class: 'doc-cards' }, bloqueDoc('dui', 'DUI', p.dui), bloqueDoc('inscripcion', 'N.º de inscripción', p.inscripcion)),
      datos.length
        ? el('dl', { class: 'datos' }, datos.map(([k, v]) => el('div', {}, el('dt', { text: k }), el('dd', {}, v))))
        : null,
      el('h4', { class: 'sub-titulo', text: 'Fotos de los documentos' }),
      seccionFotos,
    ].filter(Boolean));
  }

  async function abrirDetalle(id) {
    const p = players.find((x) => x.id === id);
    if (!p) return;
    detalleId = id;
    detalleP = p;
    detalleFotos = null;
    renderFicha(p, null);
    if (revisado?.id !== id) revisado = null;
    if (!dlgDetalle.open) dlgDetalle.showModal();
    ponerMarca(p);
    await cargarFotosFicha(p);
  }

  async function cargarFotosFicha(p) {
    const { fotos } = await cargarFotosDe(p);
    if (detalleP !== p) return; // cerraron la ficha, o cambió y ya se están cargando las nuevas
    detalleFotos = fotos;
    renderFicha(p, fotos);
  }

  /** Llegó un cambio con la ficha abierta. */
  function actualizarFicha() {
    const p = players.find((x) => x.id === detalleId);
    if (!p) {
      if (borrando === detalleId) return; // lo está borrando esta misma pantalla, que ya avisa
      toast(`Otra persona eliminó a ${nombreCompleto(detalleP) || 'este jugador'}.`);
      dlgDetalle.close();
      return;
    }
    if (p === detalleP) return;
    // Las fotos de documentos van aparte y solo cambian al guardar la ficha
    const otrasFotos = p.actualizadoEn?.valueOf() !== detalleP.actualizadoEn?.valueOf();
    detalleP = p;
    renderFicha(p, detalleFotos);
    if (otrasFotos || !detalleFotos) cargarFotosFicha(p);
  }

  /** Jugadores con su foto cargada; si no se pueden bajar, se imprime sin ellas. */
  const conFotos = (lista) => retratos.conFotos(lista).catch((e) => { console.error(e); toast('No se pudieron cargar las fotos.', true); return lista; });

  async function imprimirFicha(p) {
    const [{ fotos }, [conFoto]] = await Promise.all([cargarFotosDe(p), conFotos([p])]);
    await imprimir(construirFicha(conFoto, fotos));
  }

  $('#det-editar').addEventListener('click', async () => {
    const p = players.find((x) => x.id === detalleId);
    if (!p) return;
    dlgDetalle.close();
    await abrirFormulario(p);
  });

  $('#det-eliminar').addEventListener('click', async () => {
    const p = players.find((x) => x.id === detalleId);
    if (!p) return;
    if (!confirm(`¿Eliminar a ${nombreCompleto(p) || 'este jugador'}?\nSe borrarán también sus fotos y no se puede deshacer.`)) return;
    borrando = p.id;
    try {
      await api.eliminar(p.id);
      dlgDetalle.close();
      toast('Jugador eliminado.');
      confirmarEnLista(() => !players.some((x) => x.id === p.id));
    } catch (e) {
      console.error(e);
      toast('No se pudo eliminar.', true);
    } finally {
      borrando = null;
    }
  });
  dlgDetalle.addEventListener('close', () => { detalleId = null; detalleP = null; detalleFotos = null; });

  /* ---------- Formulario ---------- */

  const dlgForm = $('#dlg-form');
  const form = $('#form');
  const campos = {
    dui: $('#f-dui'),
    carnet: $('#f-carnet'),
    nombres: $('#f-nombres'),
    apellidos: $('#f-apellidos'),
    fechaNacimiento: $('#f-nacimiento'),
    equipo: $('#f-equipo'),
    posicion: $('#f-posicion'),
    camiseta: $('#f-camiseta'),
    telefono: $('#f-telefono'),
    notas: $('#f-notas'),
    inscripcion: $('#f-inscripcion'),
    funcion: $('#f-funcion'),
  };
  /** Campo con el número que trae cada documento. */
  const NUMERO = { ficha: 'inscripcion', dui: 'dui', carnet: 'carnet' };
  const NOMBRE_NUMERO = { ficha: 'el número de inscripción', dui: 'el número de DUI', carnet: 'el número de carnet' };
  const VACIOS = { funcion: 'jugador' }; // valor de un campo sin tocar, si no es ''

  // Lo que la persona escribió a mano nunca se pisa con lo que lee el OCR.
  const tocados = new Set();
  // Qué documento llenó cada campo compartido (para poder mejorarlo con otra foto del mismo documento).
  const origen = {};
  for (const [nombre, campo] of Object.entries(campos)) {
    campo.addEventListener('input', () => {
      tocados.add(nombre);
      marcarDudoso(nombre, false);
      delete origen[nombre];
      actualizarMarcas();
      if (nombre === 'dui' || nombre === 'carnet') evaluarRepetido();
      if (['fechaNacimiento', 'funcion', 'equipo'].includes(nombre)) revisarReglas();
    });
  }

  let editando = null;
  let fotosDoc = {}; // clave -> {dataUrl, cambiada}
  let textos = {}; // clave -> {texto, numeros}
  let retrato = null; // {dataUrl, cambiada, manual, origen?, nota?}
  let sinRetrato = false; // se pulsó Quitar en la foto del jugador
  let colaOcr = Promise.resolve();
  let guardando = false;
  let inicial = ''; // cómo estaba el formulario al abrirlo: si ya no es igual, hay algo que se puede perder
  let abriendo = false;
  let cierreOk = false; // se cierra a propósito (guardado o "Salir")
  const guardadas = new Set(); // fotos de documento que este jugador ya tiene en la base
  const quitadas = new Set(); // de esas, las que se quitaron en el formulario
  let existente = null; // jugador ya registrado con el mismo DUI/carnet: al guardar se actualiza, no se crea otro
  let conflicto = ''; // motivo por el que no se puede guardar (número de otro jugador, o DUI y carnet de dos distintos)

  const docActual = () => form.elements.doc.value;

  function mostrarSeccion() {
    mostrarReleer();
    for (const d of Object.keys(DOCS)) $(`#sec-${d}`).hidden = d !== docActual();
  }
  $$('input[name="doc"]').forEach((r) => r.addEventListener('change', mostrarSeccion));

  function actualizarMarcas() {
    for (const d of Object.keys(DOCS)) {
      const completo = ladosDe(d).some((l) => fotosDoc[`${d}_${l}`]);
      $(`#seg-${d}`).classList.toggle('completo', !!completo);
    }
  }

  /* --- Ayuda y validación mientras se llena --- */

  const visitados = new Set(); // campos de los que ya se salió: ahí sí se dice qué falta
  const VALIDADOS = ['nombres', 'apellidos', 'dui', 'fechaNacimiento', 'inscripcion', 'telefono'];

  function resultadoDe(k) {
    const persona = personaDelForm();
    const nuevos = { nombres: campos.nombres.value, apellidos: campos.apellidos.value };
    const codigo = editando?.codigo || existente?.codigo ? '' : armarCodigo(prefijoCodigo(nuevos), siguienteNumero(players, prefijoCodigo(nuevos)));
    return validarCampo(k, campos[k].value, { dejo: visitados.has(k), persona, ajustes: ajustes(), codigo: campos.nombres.value.trim() || /\S\s+\S/.test(nuevos.apellidos.trim()) ? codigo : '', tieneOtro: !!(campos.inscripcion.value.trim() || campos.carnet.value.trim()) });
  }

  /** Pone al día la línea de cada campo y, al pie, lo que falta para poder guardar. */
  function validarDuiUI() {
    const malos = [];
    for (const k of VALIDADOS) {
      const r = resultadoDe(k);
      mostrarAyuda(campos[k], r);
      if (r.estado === 'mal') malos.push(k);
    }
    const falta = queFalta();
    const pie = $('#form-falta');
    pie.textContent = conflicto ? '' : falta.length ? `Falta: ${falta.map(([, t]) => t).join(', ')}` : malos.length ? 'Hay un dato por corregir' : 'Listo para guardar';
    pie.classList.toggle('listo', !falta.length && !malos.length && !conflicto);
  }
  /** Lo indispensable que todavía no está: [[campo, nombre], ...] */
  function queFalta() {
    const quien = existente ?? {};
    const vacio = (k) => !campos[k].value.trim() && !quien[k];
    return [
      vacio('nombres') && ['nombres', 'nombre'],
      vacio('dui') && vacio('inscripcion') && vacio('carnet') && ['dui', 'DUI o N.º de inscripción'],
      vacio('fechaNacimiento') && !editando && esJugador(personaDelForm()) && ajustes().edadMinima && ['fechaNacimiento', 'fecha de nacimiento'],
      !existente && !campos.equipo.value && ['equipo', 'equipo'],
    ].filter(Boolean);
  }
  /** Lleva a un campo y lo marca. */
  function irACampo(k) {
    visitados.add(k);
    validarDuiUI();
    campos[k].closest('.campo').scrollIntoView({ block: 'center', behavior: 'smooth' });
    campos[k].focus({ preventScroll: true });
  }
  for (const k of ['dui', 'telefono']) {
    campos[k].addEventListener('input', () => {
      const c = campos[k];
      if (c.selectionStart === c.value.length) { const v = conGuion(k, c.value); if (v !== c.value) c.value = v; }
    });
  }
  for (const k of VALIDADOS) campos[k].addEventListener('blur', () => { visitados.add(k); setTimeout(validarDuiUI); });
  campos.dui.addEventListener('blur', () => { const f = formatearDUI(campos.dui.value); if (f !== campos.dui.value) campos.dui.value = f; });
  form.addEventListener('input', () => setTimeout(validarDuiUI)); // después de que cada campo haga lo suyo
  form.addEventListener('change', () => setTimeout(validarDuiUI));

  /* --- Jugador ya registrado: se avisa y se actualiza, nunca se duplica --- */

  /** Equipo elegido, edad y cupo: se avisa mientras se llena, antes de guardar. */
  function revisarReglas() {
    const quien = editando ?? existente;
    const ligado = quien && estadoDe(quien) !== 'libre';
    const nota = $('#f-equipo-nota');
    campos.equipo.disabled = !!ligado;
    $('#f-equipo-nuevo').hidden = !!ligado;
    if (ligado) campos.equipo.value = opcionEquipo(quien.equipo);
    const p = { funcion: funcionDelForm(), fechaNacimiento: campos.fechaNacimiento.value };
    for (const k of ['posicion', 'camiseta']) campos[k].closest('.campo').hidden = !esJugador(p); // un representante no juega
    validarDuiUI();
    aplicarTextosForm();

    let texto = '';
    if (ligado) texto = `${estadoDe(quien) === 'baja' ? 'Está de baja en' : 'Está inscrito en'} ${quien.equipo}. Las altas, bajas y cambios se hacen en Equipos > Ver plantilla.`;
    else if (campos.equipo.value && campos.equipo.value !== SIN_EQUIPO) {
      const no = impedimento();
      const [n, cupo] = [ocupados(players, campos.equipo.value), ajustes().cupo];
      texto = no && (campos.fechaNacimiento.value || n >= cupo) ? `No puede entrar a este equipo. ${no}.` : `${n} de ${cupo} jugadores inscritos.`;
    }
    nota.textContent = texto;
    nota.hidden = !texto;
  }

  /* --- Edad: se avisa en pantalla y no se deja ingresar a quien no la cumple --- */

  const dlgEdad = $('#dlg-edad');
  let edadAvisada = ''; // para no repetir el mismo aviso; al guardar sale siempre
  let fechaRevisada = ''; // la persona dijo que ya comparó esa fecha con el documento

  /** Si ya está registrado y aquí no se ha elegido otra cosa, sigue siendo lo que era. */
  const funcionDelForm = () => (existente?.funcion && !tocados.has('funcion') && !origen.funcion ? existente.funcion : campos.funcion.value);
  const personaDelForm = () => ({ funcion: funcionDelForm(), fechaNacimiento: campos.fechaNacimiento.value || existente?.fechaNacimiento || '' });

  /** Fecha y edad que se leyeron en los documentos de este formulario. */
  function leidoEnDocumentos() {
    const dui = ['dui_frente', 'dui_reverso'].map((c) => textos[c]).filter(Boolean);
    const ficha = textos.ficha_frente;
    return {
      fechaDui: dui.length ? parsearLecturas('DUI', dui).fechaNacimiento : '',
      // La letra a mano se lee con errores: si la persona ya la corrigió, vale lo que escribió
      fechaFicha: ficha && !tocados.has('fechaNacimiento') ? datosFicha(ficha).fechaNacimiento : '',
      edadFicha: ficha?.mano?.edadEscrita ?? '',
    };
  }

  /** @returns {Promise<string>} 'corregir' o el valor del otro botón */
  function preguntarEdad(titulo, lineas, valor, texto) {
    $('#ed-titulo').textContent = titulo;
    $('#ed-texto').replaceChildren(...lineas.map((l) => el('p', { text: l })));
    Object.assign($('#ed-otro'), { value: valor, textContent: texto });
    dlgEdad.returnValue = '';
    if (!dlgEdad.open) dlgEdad.showModal();
    return new Promise((ok) => dlgEdad.addEventListener('close', () => {
      const r = dlgEdad.returnValue || 'corregir';
      if (r === 'corregir') { campos.fechaNacimiento.scrollIntoView({ block: 'center' }); campos.fechaNacimiento.focus(); }
      ok(r);
    }, { once: true }));
  }

  /**
   * Revisa la edad y que la fecha cuadre con los documentos.
   * @param {boolean} alGuardar  si no, solo avisa una vez por cada fecha
   * @returns {Promise<boolean>} true si se puede seguir
   */
  async function revisarEdad(alGuardar = false) {
    const p = personaDelForm();
    const clave = `${p.fechaNacimiento}|${p.funcion}`;
    if (!p.fechaNacimiento || dlgEdad.open || (!alGuardar && edadAvisada === clave)) return !dlgEdad.open;
    const falta = motivoEdad(p, ajustes());
    const deLetra = origen.fechaNacimiento === 'ficha' ? ['La fecha se leyó de letra a mano: compárala primero con la ficha.'] : [];
    const noCuadra = comprobarFecha(p.fechaNacimiento, leidoEnDocumentos());
    if (falta) {
      edadAvisada = clave;
      const r = await preguntarEdad('No cumple la edad', [`${falta}.`, `Nació el ${fechaLegible(p.fechaNacimiento)}. Para jugar hay que tener ${ajustes().edadMinima} años cumplidos: no se puede ingresar como jugador.`, ...noCuadra, ...deLetra], 'representante', 'Es representante');
      if (r !== 'representante') return false;
      campos.funcion.value = 'representante';
      campos.funcion.dispatchEvent(new Event('input', { bubbles: true }));
      revisarReglas();
      return true;
    }
    if (noCuadra.length && fechaRevisada !== p.fechaNacimiento) {
      edadAvisada = clave;
      const r = await preguntarEdad('Revisa la fecha de nacimiento', [`Aquí dice ${fechaLegible(p.fechaNacimiento)} (${edad(p.fechaNacimiento)} años).`, ...noCuadra, 'Compárala con el documento antes de guardar.'], 'revisada', 'Ya la revisé');
      if (r !== 'revisada') return false;
      fechaRevisada = p.fechaNacimiento;
    }
    return true;
  }
  for (const k of ['fechaNacimiento', 'funcion']) campos[k].addEventListener('change', () => { if (campos.fechaNacimiento.value >= '1900') revisarEdad(); });

  /** Por qué no puede entrar al equipo elegido, o ''. */
  const impedimento = () =>
    motivoNoEntra({ id: (editando ?? existente)?.id, equipo: '', estado: '', ...personaDelForm() }, campos.equipo.value, { jugadores: players, ajustes: ajustes() });

  function aplicarTextosForm() {
    const quien = esJugador(personaDelForm()) ? 'jugador' : 'representante';
    $('#form-titulo').textContent = `${editando ? 'Editar' : existente ? 'Actualizar' : 'Nuevo'} ${quien}`;
    $('#btn-guardar').textContent = editando ? 'Guardar cambios' : existente ? 'Actualizar ficha' : 'Guardar';
  }

  /** Jugadores (distintos del que se edita) que ya tienen el DUI o el carnet que hay en el formulario. */
  function buscarRepetidos() {
    const kd = claveDocumento('dui', campos.dui.value);
    const kc = claveDocumento('carnet', campos.carnet.value);
    const otros = players.filter((p) => p.id !== editando?.id);
    return {
      porDui: kd ? otros.find((p) => claveDocumento('dui', p.dui) === kd) : null,
      porCarnet: kc ? otros.find((p) => claveDocumento('carnet', p.carnet) === kc) : null,
      // El número de inscripción solo sirve de pista mientras no se tenga el DUI (se anota a mano y puede repetirse)
      porNumero: !kd && !kc && campos.inscripcion.value.trim() && !editando ? otros.find((p) => p.inscripcion === campos.inscripcion.value.trim()) : null,
    };
  }

  let avisoVisto = '';
  function evaluarRepetido() {
    const aviso = $('#aviso-repetido');
    const { porDui, porCarnet, porNumero } = buscarRepetidos();
    existente = null;
    conflicto = '';
    const eliminado = editando && !players.some((p) => p.id === editando.id);

    if (eliminado) {
      conflicto = `Otra persona eliminó a ${nombreCompleto(editando) || 'este jugador'} mientras lo editabas. Ya no se puede guardar.`;
    } else if (porDui && porCarnet && porDui.id !== porCarnet.id) {
      // Dos jugadores distintos: no hay a cuál actualizar, así que no se deja guardar.
      conflicto = `El DUI es de ${nombreCompleto(porDui)} y el carnet es de ${nombreCompleto(porCarnet)}. Son jugadores distintos: revisa los números.`;
    } else if (porDui || porCarnet || porNumero) {
      const p = porDui || porCarnet || porNumero;
      if (editando) conflicto = `Ese ${porDui ? 'DUI' : 'carnet'} ya pertenece a ${nombreCompleto(p)}. No se puede repetir.`;
      else existente = p;
    }

    if (conflicto) {
      aviso.className = 'repetido error';
      aviso.replaceChildren(
        el('div', { class: 'repetido-icono', 'aria-hidden': 'true', text: '!' }),
        el('div', { class: 'repetido-texto' }, el('strong', { text: eliminado ? 'Este jugador ya no existe' : 'No se puede repetir' }), el('p', { text: conflicto })),
      );
    } else if (existente) {
      const p = existente;
      aviso.className = 'repetido';
      aviso.replaceChildren(
        retratoDe(p, 'fila-foto'),
        el(
          'div',
          { class: 'repetido-texto' },
          el('strong', { text: 'Este jugador ya está registrado' }),
          el('p', { class: 'repetido-quien', text: [p.codigo, nombreCompleto(p)].filter(Boolean).join(' · ') }),
          el('p', { text: { activo: `Está inscrito en ${p.equipo}: no puede entrar a otro equipo.`, baja: `Está de baja en ${p.equipo}: solo puede volver a ese equipo.`, libre: 'No está en ningún equipo.' }[estadoDe(p)] }),
          el('p', { text: 'Si guardas, se actualiza su ficha con lo que escribiste o leíste. Lo que dejes en blanco se conserva. No se crea otro jugador.' }),
        ),
      );
    }
    aviso.hidden = !conflicto && !existente;
    aplicarTextosForm();
    revisarReglas();

    // Si el aviso aparece o cambia, se lleva a la vista (el formulario puede estar desplazado hacia abajo).
    const marca = conflicto || existente?.id || '';
    if (marca && marca !== avisoVisto) aviso.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    avisoVisto = marca;
  }

  /* --- Fotos de documentos --- */

  const tomarDocumento = iniciarCamara();

  function crearSlot(doc, lado) {
    const clave = `${doc}_${lado}`;
    const inCam = el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
    const inGal = el('input', { type: 'file', accept: 'image/*', hidden: true });
    const quitar = el('button', { type: 'button', class: 'btn texto peq peligro', hidden: true, text: 'Quitar' });
    for (const inp of [inCam, inGal]) {
      inp.addEventListener('change', async () => {
        const archivo = inp.files[0];
        inp.value = '';
        if (archivo) await alElegirFoto(clave, archivo);
      });
    }
    const tomar = () => tomarDocumento({
      titulo: doc === 'ficha' ? 'Ficha de inscripción' : `${DOCS[doc]}, ${lado}`,
      doc,
      lado,
      alTomar: (archivo) => { if (dlgForm.open) alElegirFoto(clave, archivo); },
      camaraNormal: () => inCam.click(),
    });
    quitar.addEventListener('click', () => {
      if (guardadas.has(clave)) quitadas.add(clave);
      delete fotosDoc[clave];
      delete textos[clave];
      pintarSlot(clave);
      pintarRecortes();
      actualizarMarcas();
    });
    return el(
      'div',
      { class: 'foto', 'data-clave': clave },
      el('div', { class: 'foto-marco' }, el('span', { class: 'foto-vacio', text: doc === 'ficha' ? 'Ficha' : lado === 'frente' ? 'Frente' : 'Reverso' })),
      el('div', { class: 'foto-acciones' }, 
        el('button', { type: 'button', class: `btn ${lado === 'frente' ? 'primario' : 'secundario'} peq`, onclick: tomar }, 'Tomar foto'), inCam,
         el('label', { class: 'btn texto peq' }, 'Galería', inGal), quitar),
    );
  }

  for (const doc of Object.keys(DOCS)) $(`#sec-${doc} .fotos`).append(...ladosDe(doc).map((l) => crearSlot(doc, l)));

  function pintarSlot(clave) {
    const cont = $(`.foto[data-clave="${clave}"]`);
    const marco = $('.foto-marco', cont);
    const f = fotosDoc[clave];
    $('.foto-ver', marco)?.remove();
    marco.classList.toggle('con-foto', !!f);
    $('.foto-vacio', marco).hidden = !!f;
    if (f) {
      marco.prepend(fotoAmpliable(f.dataUrl, `Foto: ${tituloFoto(clave)}`));
    }
    $('[class*="peligro"]', cont).hidden = !f;
    mostrarReleer();
    anotarBorrador(true);
  }

  function mostrarReleer() {
    $('#btn-releer').hidden = !ladosDe(docActual()).some((l) => fotosDoc[`${docActual()}_${l}`]);
  }

  /* --- Estado de lectura --- */

  function estadoOcr(visible, texto = '', progreso = null) {
    const caja = $('#ocr-estado');
    caja.hidden = !visible;
    caja.classList.toggle('indeterminado', visible && progreso === null);
    $('#ocr-progreso').style.width = progreso === null ? '' : `${Math.round(progreso * 100)}%`;
    $('#ocr-texto').textContent = texto;
  }

  async function alElegirFoto(clave, archivo) {
    if (!archivo.type.startsWith('image/')) return toast('Elige un archivo de imagen.', true);
    let proc;
    try {
      proc = await procesarFoto(archivo);
    } catch (e) {
      console.error(e);
      return toast('No se pudo leer esa imagen.', true);
    }
    // `original` se conserva hasta terminar de leerla, por si se recarga la página a la mitad
    fotosDoc[clave] = { dataUrl: proc.dataUrl, cambiada: true, original: archivo };
    quitadas.delete(clave);
    delete textos[clave];
    pintarSlot(clave);
    actualizarMarcas();
    // Se procesan de una en una para no saturar el teléfono.
    colaOcr = colaOcr.then(() => procesar(clave, proc));
  }

  const debeBuscarRostro = (clave) =>
    !retrato?.manual && (!retrato || (retrato.origen?.endsWith('reverso') && clave.endsWith('frente')));

  async function procesar(clave, proc) {
    const [doc, lado] = clave.split('_');
    const nombre = tituloFoto(clave);
    let leyoDatos = false;
    let leyoRostro = false;
    let ocrOk = false;
    let derecha = proc.colorCanvas;
    let grande = proc.grande; // la misma foto con más detalle
    let rostro = null;

    try {
      estadoOcr(true, 'Preparando el lector de texto… la primera vez tarda un poco.');
      const mia = fotosDoc[clave];
      const r = await leerDocumento(proc, doc, lado, (fase, p) => {
        const txt = fase === 'texto' ? `Leyendo ${nombre}` : `Buscando el número en ${nombre}`;
        estadoOcr(true, p == null ? `${txt}…` : `${txt}… ${Math.round(p * 100)}%`, p);
      });
      ocrOk = true;
      if (mia && fotosDoc[clave] === mia) {
        rostro = r.rostro;
        if (r.giro) {
          // La foto venía de lado o al revés: se guarda derecha
          derecha = girar(proc.colorCanvas, r.giro);
          grande = girar(proc.grande, r.giro);
          mia.dataUrl = comprimir(derecha);
          pintarSlot(clave);
        }
        textos[clave] = r.lectura;
        leyoDatos = aplicarOcr(doc);
      }
    } catch (e) {
      console.error(e);
      toast(e.message || 'No se pudo leer el texto de la foto.', true);
    }

    if (fotosDoc[clave] && debeBuscarRostro(clave)) {
      try {
        estadoOcr(true, 'Buscando la foto del jugador…');
        const url = await extraerRostro(derecha, { rostro, grande, bordes: doc !== 'dui' });
        if (url && fotosDoc[clave] && debeBuscarRostro(clave)) {
          await ponerRetrato({ dataUrl: url, manual: false, origen: clave });
          leyoRostro = true;
        }
      } catch (e) {
        console.warn('Rostro:', e);
      }
    }
    estadoOcr(false);
    if (fotosDoc[clave]) {
      fotosDoc[clave].leida = true;
      delete fotosDoc[clave].original;
    }
    anotarBorrador(true);
    // Quitaron la foto o ya cerraron el formulario (p. ej. guardaron antes de que terminara la lectura): no se avisa nada.
    if (!fotosDoc[clave] || !dlgForm.open) return;

    const partes = [leyoDatos ? 'datos' : '', leyoRostro ? 'foto del jugador' : ''].filter(Boolean);
    let msg = partes.length ? `Leído: ${partes.join(' y ')}. Revísalo antes de guardar.` : 'No se pudo leer nada claro; escribe los datos a mano.';
    const faltan = [[NUMERO[doc], NOMBRE_NUMERO[doc]], ['nombres', 'los nombres'], ['apellidos', 'los apellidos'], ['fechaNacimiento', 'la fecha de nacimiento']]
      .filter(([k]) => !campos[k].value.trim()).map(([, t]) => t);
    if (ocrOk && leyoDatos && faltan.length) msg = `No se alcanzó a leer ${faltan.join(', ')}. Toma otra foto más cerca y sin reflejos, o escríbelo a mano.`;
    if (doc === 'ficha' && partes.length) msg = 'Se leyó lo impreso de la ficha. Ahora se lee la letra a mano…';
    if (conflicto) msg = conflicto;
    else if (existente) msg = `Este jugador ya está registrado (${nombreCompleto(existente)}). Si guardas, se actualiza su ficha; no se crea otro.`;
    toast(msg, Boolean(conflicto) || (!partes.length && !existente));
    if (doc === 'ficha' && ocrOk) await leerLetra(clave);
    if (dlgForm.open && fotosDoc[clave]) revisarEdad();
  }

  /** Segunda parte de la ficha: lo escrito a mano. Tarda más, así que se puede seguir llenando mientras tanto. */
  async function leerLetra(clave) {
    const mia = fotosDoc[clave];
    const lectura = textos[clave];
    const sigue = () => dlgForm.open && fotosDoc[clave] === mia && textos[clave] === lectura;
    const leidos = [];
    try {
      await leerManuscrito(lectura, {
        jugadores: players,
        equipos: equiposActuales().map(([, nombre]) => nombre),
        sigue,
        progreso: (texto, parte) => { if (sigue()) estadoOcr(true, texto, parte); },
        avisar: (dato, otras) => {
          if (!sigue()) return;
          lectura.mano = { ...lectura.mano, ...dato };
          lectura.otras = { ...lectura.otras, ...otras };
          leidos.push(...Object.keys(dato));
          aplicarOcr('ficha');
          anotarBorrador(true);
        },
      });
      if (sigue()) toast(existente ? `Este jugador ya está registrado (${nombreCompleto(existente)}). Si guardas, se actualiza su ficha.` : leidos.length ? 'Letra a mano leída. Puede tener errores: compara cada dato con lo escrito.' : 'No se entendió la letra a mano. Escribe los datos como aparecen en los recortes.');
    } catch (e) {
      console.error(e);
      if (sigue()) toast('No se pudo leer la letra a mano. Escribe los datos como aparecen en los recortes.', true);
    } finally {
      if (sigue()) estadoOcr(false);
    }
  }

  /** Aviso junto a un dato que solo se leyó una vez: se quita al corregirlo. */
  function marcarDudoso(campo, duda) {
    const caja = campos[campo].closest('.campo');
    if (!caja) return;
    caja.classList.toggle('dudoso', duda);
    $('.campo-duda', caja)?.remove();
    $('.campo-otras', caja)?.remove();
    const otras = duda && origen[campo] === 'ficha' ? textos.ficha_frente?.otras?.[campo] ?? [] : [];
    if (otras.length) {
      caja.append(el('span', { class: 'campo-otras' }, 'También podría decir: ', otras.map((v) => el('button', { type: 'button', class: 'btn secundario peq', text: campo === 'fechaNacimiento' ? fechaLegible(v) : v, onclick: (ev) => {
        ev.preventDefault();
        campos[campo].value = v;
        campos[campo].dispatchEvent(new Event('input', { bubbles: true })); // cuenta como escrito a mano por la persona
      } }))));
    }
    if (duda) caja.append(el('span', { class: 'campo-duda', text: origen[campo] === 'ficha' && campo !== 'inscripcion' ? 'Leído de letra a mano: puede estar mal. Compáralo con lo escrito.' : 'No se leyó claro: compáralo con la foto.' }));
  }

  /** "Leer otra vez": repite la lectura de las fotos que ya están y reemplaza los datos que salen del documento. */
  const reemplazar = new Set(); // datos que la próxima lectura puede cambiar aunque ya tengan algo
  $('#btn-releer').addEventListener('click', () => {
    const doc = docActual();
    const claves = ladosDe(doc).map((l) => `${doc}_${l}`).filter((c) => fotosDoc[c]);
    if (!claves.length) return toast(`Primero agrega la foto del ${DOCS[doc]}.`, true);
    for (const k of [NUMERO[doc], ...(doc === 'ficha' ? ['nombres', 'apellidos', 'equipo', 'dui', 'fechaNacimiento', 'funcion'] : ['nombres', 'apellidos', 'fechaNacimiento'])]) { tocados.delete(k); reemplazar.add(k); }
    for (const clave of claves) {
      const f = fotosDoc[clave];
      colaOcr = colaOcr.then(async () => {
        try {
          if (fotosDoc[clave] === f) await procesar(clave, await procesarFoto(await (await fetch(f.dataUrl)).blob()));
        } catch (e) {
          console.error(e);
          toast('No se pudo leer la foto otra vez.', true);
        }
      });
    }
  });

  /** Rellena el formulario con lo leído. Devuelve true si cambió algo. */
  function aplicarOcr(doc) {
    const claves = ladosDe(doc).map((l) => `${doc}_${l}`).filter((c) => textos[c]);
    if (!claves.length) return false;
    const r = doc === 'ficha' ? datosFicha(textos.ficha_frente) : parsearLecturas(doc === 'dui' ? 'DUI' : 'CARNET', claves.map((c) => textos[c]));
    let cambio = false;
    const poner = (campo, valor, compartido, dudoso = r.dudosos.includes(campo)) => {
      if (tocados.has(campo) || campos[campo].disabled) return;
      const actual = campos[campo].value === VACIOS[campo] ? '' : campos[campo].value;
      if (!valor) {
        // Lo había llenado la foto anterior de este documento, que ya se cambió por otra
        if (actual && origen[campo] === doc) { campos[campo].value = VACIOS[campo] ?? ''; delete origen[campo]; marcarDudoso(campo, false); }
        return;
      }
      if (compartido && actual && origen[campo] !== doc && !reemplazar.has(campo)) return; // lo llenó otro documento: se respeta
      if (campo === 'equipo') valor = opcionEquipo(valor);
      if (actual !== valor) { campos[campo].value = valor; cambio = true; }
      origen[campo] = doc;
      reemplazar.delete(campo);
      marcarDudoso(campo, dudoso);
    };
    if (doc === 'ficha') {
      poner('inscripcion', r.inscripcion, false);
      poner('dui', r.dui, true, r.dudosos.includes('numero'));
      poner('funcion', r.funcion, true);
      for (const k of ['nombres', 'apellidos', 'fechaNacimiento', 'equipo']) poner(k, r[k], true);
      pintarRecortes();
    } else {
      poner(doc, r.numero, false, r.dudosos.includes('numero'));
      poner('nombres', r.nombres, true);
      poner('apellidos', r.apellidos, true);
      poner('fechaNacimiento', r.fechaNacimiento, true);
      poner('equipo', r.equipo, true);
    }
    validarDuiUI();
    actualizarMarcas();
    evaluarRepetido(); // ¿ya existe un jugador con el DUI o carnet que se acaba de leer?
    if (doc === 'ficha' && existente) {
      // Ya está registrado: lo que se leyó de letra a mano no debe cambiar lo que ya se tenía bien
      for (const k of ['nombres', 'apellidos', 'fechaNacimiento']) if (origen[k] === 'ficha' && existente[k]) { campos[k].value = ''; delete origen[k]; marcarDudoso(k, false); }
      revisarReglas();
    }
    return cambio;
  }

  /** Lo escrito a mano en la ficha, junto al campo donde se pasa. */
  const RECORTES = { nombre: 'nombres', equipo: 'equipo', fecha: 'fechaNacimiento', dui: 'dui', inscripcion: 'inscripcion' };
  function pintarRecortes() {
    const recortes = textos.ficha_frente?.recortes ?? {};
    for (const [zona, campo] of Object.entries(RECORTES)) {
      const caja = campos[campo].closest('.campo');
      $('.recorte', caja)?.remove();
      if (recortes[zona]) $('span', caja).after(el('img', { class: 'recorte', src: recortes[zona], alt: `Así está escrito en la ficha: ${$('span', caja).textContent}` }));
    }
  }

  /* --- Retrato del jugador --- */

  /** Foto nueva del jugador: se mide si se ve bien antes de mostrarla. */
  async function ponerRetrato(r, nota) {
    try { nota ??= await notaRetrato(r.dataUrl); } catch (e) { console.warn('Calidad de la foto:', e); }
    retrato = { ...r, cambiada: true, nota: nota ?? '' };
    sinRetrato = false;
    pintarRetrato();
  }
  $('#ret-aceptar').addEventListener('click', () => { if (retrato) { retrato = { ...retrato, nota: '', notaVista: true }; pintarRetrato(); } });

  function pintarRetrato() {
    const marco = $('#retrato-marco');
    $('.foto-ver', marco)?.remove();
    marco.classList.toggle('con-foto', !!retrato);
    $('.retrato-vacio', marco).toggleAttribute('hidden', !!retrato); // es un SVG: la propiedad .hidden no le hace efecto
    if (retrato) marco.prepend(fotoAmpliable(retrato.dataUrl, 'Foto del jugador'));
    $('#ret-quitar').hidden = !retrato;
    $('#ret-nota').hidden = !retrato?.nota;
    $('#ret-nota p').textContent = retrato?.nota ? `${retrato.nota}. Toma otra o confirma que se ve bien.` : '';
    anotarBorrador(true);
  }

  /* --- Equipo del jugador --- */

  function pintarOpcionesEquipo() {
    const valor = campos.equipo.value;
    campos.equipo.replaceChildren(
      el('option', { value: '', text: 'Elige el equipo…' }),
      ...equiposActuales().map(([, nombre]) => el('option', { value: nombre, text: nombre })),
      el('option', { value: SIN_EQUIPO, text: 'Sin equipo' }),
    );
    campos.equipo.value = valor && valor !== SIN_EQUIPO ? opcionEquipo(valor) : valor;
  }

  /** Valor de la lista que corresponde a ese nombre (sin importar tildes ni mayúsculas); si no está, lo agrega. */
  function opcionEquipo(nombre) {
    const clave = claveEquipo(nombre);
    const opcion = [...campos.equipo.options].find((o) => o.value && o.value !== SIN_EQUIPO && claveEquipo(o.value) === clave);
    if (opcion) return opcion.value;
    campos.equipo.append(el('option', { value: nombre, text: `${nombre} (nuevo)` }));
    return nombre;
  }

  $('#f-equipo-nuevo').addEventListener('click', () =>
    equipos.abrirEditor({
      alGuardar: (nombre) => {
        campos.equipo.value = opcionEquipo(nombre);
        tocados.add('equipo');
        anotarBorrador();
      },
    }),
  );

  async function alElegirRetrato(archivo) {
    if (!archivo.type.startsWith('image/')) return toast('Elige un archivo de imagen.', true);
    try {
      estadoOcr(true, 'Preparando la foto del jugador…');
      const canvas = await cargarCanvas(archivo, 1800);
      let url = null;
      try { url = await extraerRostro(canvas, { persona: true }); } catch (e) { console.warn('Rostro:', e); }
      await ponerRetrato({ dataUrl: url || recorteCentrado(canvas), manual: true }, url ? undefined : 'No se distingue una cara en la foto');
    } catch (e) {
      console.error(e);
      toast('No se pudo leer esa imagen.', true);
    } finally {
      estadoOcr(false);
    }
  }
  for (const id of ['#ret-cam', '#ret-gal']) {
    $(id).addEventListener('change', async (ev) => {
      const archivo = ev.target.files[0];
      ev.target.value = '';
      if (archivo) await alElegirRetrato(archivo);
    });
  }
  $('#ret-quitar').addEventListener('click', () => {
    retrato = null;
    sinRetrato = true;
    pintarRetrato();
  });

  /** Vuelve a sacar la foto del jugador de las fotos de documento que ya están en el formulario. */
  $('#ret-doc').addEventListener('click', async () => {
    const clave = ['ficha_frente', 'dui_frente', 'carnet_frente', 'dui_reverso', 'carnet_reverso'].find((c) => fotosDoc[c]);
    if (!clave) return toast('Primero agrega la foto de la ficha, el DUI o el carnet.', true);
    try {
      estadoOcr(true, 'Buscando la foto del jugador…');
      const img = new Image();
      img.src = fotosDoc[clave].dataUrl;
      await img.decode();
      const canvas = el('canvas', { width: img.naturalWidth, height: img.naturalHeight });
      canvas.getContext('2d').drawImage(img, 0, 0);
      const url = await extraerRostro(canvas, { bordes: !clave.startsWith('dui') });
      if (!url) return toast('No se encontró un rostro en esa foto. Toma o sube la foto del jugador.', true);
      await ponerRetrato({ dataUrl: url, manual: false, origen: clave });
      toast('Foto del jugador actualizada.');
    } catch (e) {
      console.error(e);
      toast('No se pudo sacar la foto del documento.', true);
    } finally {
      estadoOcr(false);
    }
  });

  /* --- Abrir / guardar --- */

  async function abrirFormulario(registro = null, borrador = null, funcion = 'jugador') {
    abriendo = true;
    guardadas.clear();
    quitadas.clear();
    reemplazar.clear();
    for (const k of Object.keys(campos)) marcarDudoso(k, false);
    editando = registro;
    existente = null;
    conflicto = '';
    avisoVisto = '';
    fotosDoc = {};
    textos = {};
    retrato = null;
    sinRetrato = false;
    tocados.clear();
    edadAvisada = fechaRevisada = '';
    for (const k of Object.keys(origen)) delete origen[k];
    form.reset();
    errorForm('');
    estadoOcr(false);
    visitados.clear();
    $('#btn-guardar').textContent = registro ? 'Guardar cambios' : 'Guardar';

    pintarOpcionesEquipo();
    if (registro) {
      for (const [k, campo] of Object.entries(campos)) {
        campo.value = valorEnFormulario(registro, k);
        if (registro[k]) tocados.add(k);
      }
    } else if (filtro.equipo) {
      // Si se está viendo un solo equipo, lo normal es que el nuevo jugador sea de ese.
      campos.equipo.value = equiposActuales().find(([k]) => k === filtro.equipo)?.[1] ?? '';
    }
    if (!registro && funcion === 'representante') { campos.funcion.value = funcion; tocados.add('funcion'); }
    form.elements.doc.value = 'ficha';
    inicial = instantanea();
    ficha = borrador?.ficha ?? `${Date.now()}-${Math.random()}`;
    if (borrador) aplicarBorrador(borrador);
    mostrarSeccion();
    CLAVES.forEach(pintarSlot);
    pintarRecortes();
    pintarRetrato();
    validarDuiUI();
    actualizarMarcas();
    evaluarRepetido();
    dlgForm.showModal();
    abriendo = false;
    if (borrador) releerPendientes();

    if (registro) {
      cargarRetrato(registro);
      const { fotos, deAntiguas } = await cargarFotosDe(registro);
      if (editando?.id !== registro.id) return;
      for (const c of CLAVES) {
        if (!fotos[c]) continue;
        guardadas.add(c);
        if (!fotosDoc[c] && !quitadas.has(c)) {
          // Las del formato anterior se vuelven a guardar con las claves nuevas.
          fotosDoc[c] = { dataUrl: fotos[c], cambiada: deAntiguas.has(c), antigua: deAntiguas.has(c) };
          pintarSlot(c);
        }
      }
      actualizarMarcas();
    }
  }

  /** Foto que ya tiene guardada el jugador que se edita, si aquí no se ha puesto otra. */
  async function cargarRetrato(p) {
    let url = '';
    try { url = await retratos.de(p); } catch (e) { console.warn('Foto:', e.code || e); }
    if (!url || editando?.id !== p.id || retrato?.cambiada || sinRetrato) return;
    retrato = { dataUrl: url, cambiada: false, manual: true, nota: p.fotoNota || '' };
    pintarRetrato();
  }

  $('#btn-nuevo').addEventListener('click', () => {
    if (filtro.seccion === 'equipos') equipos.abrirEditor({ alGuardar: () => pintarLista() });
    else abrirFormulario(null, null, filtro.seccion === 'representantes' ? 'representante' : 'jugador');
  });

  /** Cómo se ve en el formulario ese dato del jugador. */
  const valorEnFormulario = (p, k) => (k !== 'equipo' ? p[k] || VACIOS[k] || '' : p.equipo ? opcionEquipo(p.equipo) : SIN_EQUIPO);

  /**
   * Otra persona cambió al jugador que se está editando: se ponen al día los datos que aquí no se han tocado,
   * para no deshacer su cambio al guardar. Lo que ya se modificó en este formulario se respeta.
   */
  async function sincronizarEdicion() {
    const antes = editando;
    const ahora = players.find((p) => p.id === antes.id);
    if (!ahora || ahora === antes) return; // si lo borraron, avisa evaluarRepetido
    let cambios = 0;
    pintarOpcionesEquipo();
    for (const [k, campo] of Object.entries(campos)) {
      const [viejo, nuevo] = [valorEnFormulario(antes, k), valorEnFormulario(ahora, k)];
      if (viejo === nuevo || campo.value !== viejo) continue;
      campo.value = nuevo;
      if (ahora[k]) tocados.add(k);
      marcarDudoso(k, false);
      cambios++;
    }
    const otraFoto = (antes.fotoV || antes.foto || '') !== (ahora.fotoV || ahora.foto || '') && !retrato?.cambiada && !sinRetrato;
    if (otraFoto) { retrato = null; cambios++; }
    editando = ahora;
    if (otraFoto) cargarRetrato(ahora);
    // El punto de partida pasa a ser lo nuevo: "sin guardar" es solo lo que se cambió aquí
    const base = JSON.parse(inicial);
    base[0] = Object.keys(campos).map((k) => valorEnFormulario(ahora, k));
    inicial = JSON.stringify(base);
    pintarRetrato();
    validarDuiUI();
    actualizarMarcas();
    if (cambios) toast('Otra persona cambió a este jugador. Se actualizaron los datos que no habías tocado.');

    if (antes.actualizadoEn?.valueOf() === ahora.actualizadoEn?.valueOf()) return;
    const { fotos } = await cargarFotosDe(ahora);
    if (editando !== ahora || !dlgForm.open) return;
    for (const c of CLAVES) {
      if (fotos[c]) guardadas.add(c);
      else guardadas.delete(c);
      if (fotosDoc[c]?.cambiada || quitadas.has(c) || fotosDoc[c]?.dataUrl === fotos[c]) continue;
      if (fotos[c]) fotosDoc[c] = { dataUrl: fotos[c], cambiada: false };
      else delete fotosDoc[c];
      pintarSlot(c);
    }
    actualizarMarcas();
  }

  /* --- No perder lo escrito: borrador y aviso al salir --- */

  /** Todo lo que se perdería al salir, resumido en un texto para comparar. */
  function instantanea() {
    return JSON.stringify([
      Object.values(campos).map((c) => c.value),
      CLAVES.map((c) => (fotosDoc[c]?.cambiada && !fotosDoc[c].antigua ? 'nueva' : quitadas.has(c) ? 'quitada' : '')),
      retrato?.cambiada ? 'nuevo' : retrato?.notaVista ? 'vista' : sinRetrato && editando && tieneFoto(editando) ? 'quitado' : '',
    ]);
  }
  const haySinGuardar = () => dlgForm.open && instantanea() !== inicial;

  let ficha = ''; // identifica esta apertura del formulario
  let esperaBorrador;
  const escrito = () => ({
    ficha,
    id: editando?.id ?? null,
    valores: Object.fromEntries(Object.entries(campos).map(([k, c]) => [k, c.value])),
    doc: docActual(),
    quitadas: [...quitadas],
    sinRetrato,
    tocados: [...tocados],
    origen: { ...origen },
  });
  const sePuedeAnotar = () => dlgForm.open && !abriendo && !guardando && !!usuario;

  /** Lo escrito se guarda al instante; las fotos, enseguida (`ya`) o cuando se deja de escribir. */
  function anotarBorrador(ya = false) {
    if (!sePuedeAnotar()) return;
    clearTimeout(esperaBorrador);
    if (!haySinGuardar()) { borrarBorrador(usuario.email); return; }
    guardarEscrito(usuario.email, escrito());
    if (ya) escribirBorrador();
    else esperaBorrador = setTimeout(escribirBorrador, 350);
  }
  function escribirBorrador() {
    clearTimeout(esperaBorrador);
    if (!sePuedeAnotar() || !haySinGuardar()) return;
    guardarBorrador(usuario.email, escrito(), {
      fotos: Object.fromEntries(Object.entries(fotosDoc).filter(([, f]) => f.cambiada && !f.antigua)),
      retrato: retrato?.cambiada ? retrato : null,
      textos: { ...textos },
    });
  }
  form.addEventListener('input', () => anotarBorrador());
  form.addEventListener('change', () => anotarBorrador());
  document.addEventListener('visibilitychange', () => { if (document.hidden) escribirBorrador(); });

  function aplicarBorrador(b) {
    for (const [k, v] of Object.entries(b.valores)) if (campos[k]) campos[k].value = k === 'equipo' && v && v !== SIN_EQUIPO ? opcionEquipo(v) : v;
    form.elements.doc.value = b.doc;
    fotosDoc = { ...b.fotos };
    textos = { ...b.textos };
    b.quitadas.forEach((c) => quitadas.add(c));
    if (b.retrato) retrato = b.retrato;
    sinRetrato = !!b.sinRetrato;
    tocados.clear();
    b.tocados.forEach((c) => tocados.add(c));
    Object.assign(origen, b.origen);
  }

  /** Fotos que se estaban leyendo cuando se recargó la página: se leen de nuevo. */
  function releerPendientes() {
    for (const [clave, f] of Object.entries(fotosDoc)) {
      if (!f.cambiada || f.leida) continue;
      colaOcr = colaOcr.then(async () => {
        try {
          await procesar(clave, await procesarFoto(f.original ?? (await (await fetch(f.dataUrl)).blob())));
        } catch (e) {
          console.warn('Relectura:', e);
        }
      });
    }
  }

  async function recuperarBorrador() {
    const b = await leerBorrador(usuario.email);
    if (!b || dlgForm.open) return;
    const registro = b.id ? players.find((p) => p.id === b.id) : null;
    if (b.id && !registro) { borrarBorrador(usuario.email); return; } // ese jugador ya lo borraron
    await abrirFormulario(registro, b);
    toast('Recuperamos lo que estabas llenando.');
  }

  const dlgSalir = $('#dlg-salir');
  function cerrarFormulario() {
    cierreOk = true;
    dlgForm.close();
  }
  /** Cerrar, Cancelar, Esc o "atrás": si hay algo sin guardar, pregunta antes. */
  function pedirCierre() {
    if (guardando || dlgSalir.open) return;
    if (!haySinGuardar()) { cerrarFormulario(); return; }
    $('#sa-texto').textContent = editando ? 'Se perderán los cambios que hiciste a este jugador.' : 'Se perderá lo que llevas de este jugador, incluidas las fotos.';
    dlgSalir.returnValue = '';
    dlgSalir.showModal();
  }
  dlgSalir.addEventListener('close', () => { if (dlgSalir.returnValue === 'salir') cerrarFormulario(); });
  dlgForm.addEventListener('cancel', (ev) => {
    if (ev.target !== dlgForm) return; // cancelar el selector de fotos también avisa con "cancel"
    ev.preventDefault();
    pedirCierre();
  });
  dlgForm.addEventListener('close', () => {
    // Chrome cierra a la fuerza si se insiste con "atrás": se vuelve a abrir tal como estaba y se pregunta
    if (!cierreOk) {
      dlgForm.showModal();
      pedirCierre();
      return;
    }
    cierreOk = false;
    clearTimeout(esperaBorrador);
    if (usuario) borrarBorrador(usuario.email);
  });

  iniciarNavegacion({
    alRetroceder: (ventana) => {
      if (ventana !== dlgForm) return false;
      pedirCierre();
      return true;
    },
  });

  function errorForm(msg) {
    const e = $('#form-error');
    e.textContent = msg;
    e.hidden = !msg;
    if (msg) e.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (guardando) return;
    errorForm('');

    const datos = {
      nombres: campos.nombres.value.trim(),
      apellidos: campos.apellidos.value.trim(),
      fechaNacimiento: campos.fechaNacimiento.value,
      equipo: campos.equipo.value === SIN_EQUIPO ? '' : campos.equipo.value.trim(),
      posicion: campos.posicion.value,
      camiseta: campos.camiseta.value.replace(/\D/g, ''),
      telefono: campos.telefono.value.trim(),
      notas: campos.notas.value.trim(),
      dui: formatearDUI(campos.dui.value.trim()),
      carnet: campos.carnet.value.trim(),
      inscripcion: campos.inscripcion.value.trim(),
      funcion: campos.funcion.value,
    };

    // Nunca se crea un jugador repetido: si el DUI o carnet ya existe, se actualiza esa ficha.
    evaluarRepetido();
    if (conflicto) return errorForm(conflicto);
    if (existente) {
      // Lo nuevo reemplaza a lo anterior (por si estaba mal); lo que se deja en blanco se conserva.
      for (const k of Object.keys(datos)) if (datos[k] === '' || (k === 'funcion' && !tocados.has(k) && !origen[k])) datos[k] = existente[k] ?? '';
      if (estadoDe(existente) !== 'libre') datos.equipo = existente.equipo;
    }

    const falta = queFalta();
    if (falta.length) {
      falta.forEach(([k]) => visitados.add(k));
      errorForm(`Para guardar falta: ${falta.map(([, t]) => t).join(', ')}.`);
      return irACampo(falta[0][0]);
    }
    const malo = VALIDADOS.find((k) => k !== 'fechaNacimiento' && resultadoDe(k).estado === 'mal'); // la fecha tiene su propio aviso
    if (malo) return irACampo(malo);
    const quien = editando ?? existente;
    if (!(await revisarEdad(true))) return;
    datos.funcion = funcionDelForm(); // pudo cambiar en el aviso
    if (!esJugador(datos)) datos.posicion = datos.camiseta = '';
    if (datos.equipo && (!quien || estadoDe(quien) === 'libre')) {
      const no = impedimento();
      if (no) return errorForm(`No se puede inscribir en ${datos.equipo}. ${no}. Para guardarlo en la base sin inscribirlo, elige «Sin equipo».`);
    }

    const fotos = {};
    for (const clave of CLAVES) {
      const f = fotosDoc[clave];
      if (f?.cambiada) fotos[clave] = f.dataUrl;
      else if (!f && quitadas.has(clave)) fotos[clave] = null;
    }

    // La foto del jugador va aparte; `fotoV` cambia con ella para que las demás pantallas la vuelvan a pedir
    if (retrato?.cambiada) {
      fotos.retrato = retrato.dataUrl;
      Object.assign(datos, { fotoV: versionFoto(), fotoNota: retrato.nota || '' });
    } else if (sinRetrato && editando) {
      fotos.retrato = null;
      Object.assign(datos, { fotoV: '', fotoNota: '' });
    } else if (editando?.foto) {
      fotos.retrato = editando.foto; // formato anterior: se muda de lugar
      datos.fotoV = versionFoto();
    } else if (retrato?.notaVista) datos.fotoNota = '';

    guardando = true;
    const btn = $('#btn-guardar');
    ocupar(btn, true);
    btn.textContent = 'Guardando…';
    try {
      const actualizando = !!existente;
      const faltan = problemas({ ...(editando ?? existente), ...datos }, ajustes());
      const resultado = await api.guardar({ id: editando?.id ?? existente?.id, datos, fotos, usuario: usuario.email, borrarAntiguas: !!editando?.tipo, codigoDesde: siguienteNumero(players, prefijoCodigo(datos)) });
      cerrarFormulario();
      const hecho = actualizando ? 'Ficha actualizada. No se creó otro registro.' : editando ? 'Cambios guardados.' : `Se guardó a ${nombreCompleto(datos)}.`;
      toast(`${hecho}${faltan.length ? ` Por revisar: ${faltan.map((f) => f[0].toLowerCase() + f.slice(1)).join(', ')}.` : ''}`, false, { texto: 'Ver', fn: () => abrirDetalle(resultado.id) });
      const { id } = resultado;
      destacar(id);
      confirmarEnLista(() => {
        const p = players.find((x) => x.id === id);
        return !!p && Object.keys(datos).every((k) => (p[k] ?? '') === datos[k]);
      });
      if ((resultado?.sinLlaves || resultado?.sinHistorial) && usuario.admin) {
        // Solo a los administradores: son quienes pueden publicar las reglas en Firebase.
        toast('Guardado, pero sin anotarlo en el historial: falta publicar las reglas nuevas de Firebase (firestore.rules).', true);
      }
    } catch (e) {
      console.error(e);
      if (e.code === 'repetido') {
        // Otra persona acaba de registrar ese DUI o carnet y esta pantalla todavía no lo sabía.
        const otro = players.find((p) => p.id === e.jugadorId);
        errorForm(`Ese ${e.tipo === 'dui' ? 'DUI' : 'carnet'} ya está registrado${otro ? ` (${nombreCompleto(otro)})` : ''}. Revisa el aviso de arriba y vuelve a intentar.`);
        evaluarRepetido();
      } else {
        errorForm(
          e.code === 'not-found'
            ? 'Otra persona eliminó a este jugador. Ya no se puede guardar.'
            : e.code === 'permission-denied'
            ? 'No tienes permiso para guardar. Vuelve a iniciar sesión.'
            : 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.',
        );
      }
    } finally {
      guardando = false;
      ocupar(btn, false);
      aplicarTextosForm();
    }
  });

  /* ---------- Hoja de inscripción ---------- */

  const dlgPlanilla = $('#dlg-planilla');

  function jugadoresDePlanilla() {
    const clave = $('#pl-equipo').value;
    const activos = players.filter((p) => estadoDe(p) === 'activo');
    return clave ? inscritos(activos, $('#pl-equipo').selectedOptions[0].text) : activos;
  }

  function resumenPlanilla() {
    const n = jugadoresDePlanilla().length;
    const uno = !!$('#pl-equipo').value;
    $('#pl-blancos').closest('label').hidden = !uno;
    $('#pl-resumen').textContent = `${plural(n, 'inscrito', 'inscritos')} en la hoja.`;
    $('#pl-imprimir').disabled = n === 0 && !(uno && $('#pl-blancos').checked);
  }

  function abrirPlanilla(clave = filtro.equipo) {
    const lista = equiposActuales();
    if (!lista.length) return toast('Todavía no hay equipos.');
    const sel = $('#pl-equipo');
    sel.replaceChildren(el('option', { value: '', text: 'Todos los equipos' }), ...lista.map(([k, nombre]) => el('option', { value: k, text: nombre })));
    sel.value = clave; // empieza con el equipo que se está viendo
    resumenPlanilla();
    dlgPlanilla.showModal();
  }
  $('#btn-planilla').addEventListener('click', () => abrirPlanilla());
  $('#pl-equipo').addEventListener('change', resumenPlanilla);
  $('#pl-blancos').addEventListener('change', resumenPlanilla);

  $('#form-planilla').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const clave = $('#pl-equipo').value;
    const lista = jugadoresDePlanilla();
    const fotos = $('#pl-fotos').checked;
    dlgPlanilla.close();
    if (fotos && lista.length > 40) toast('Cargando las fotos…');
    await imprimir(
      construirPlanilla(fotos ? await conFotos(lista) : lista, {
        equipo: clave ? equipos.lista().find((e) => e.clave === clave) : null,
        ajustes: ajustes(),
        fotos,
        firma: $('#pl-firma').checked,
        telefono: $('#pl-telefono').checked,
        blancos: clave && $('#pl-blancos').checked ? Math.max(0, ajustes().cupo - lista.filter(esJugador).length) : 0,
      }),
    );
  });

  /* ---------- Acta de cambios ---------- */

  const dlgActa = $('#dlg-acta');
  const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  /** Altas y bajas entre las dos fechas, por equipo. */
  function cambiosDelActa() {
    const [desde, hasta] = [$('#ac-desde').value, $('#ac-hasta').value];
    const dentro = (v) => { const d = aFecha(v); return !!d && isoLocal(d) >= desde && isoLocal(d) <= hasta; };
    return equipos.lista().map((e) => {
      const suyos = players.filter((p) => mismoEquipo(p.equipo, e.nombre)).sort(comparar.nombre);
      return { equipo: e.nombre, altas: suyos.filter((p) => estadoDe(p) === 'activo' && dentro(p.inscritoEn)), bajas: suyos.filter((p) => estadoDe(p) === 'baja' && dentro(p.bajaEn)) };
    }).filter((g) => g.altas.length || g.bajas.length);
  }
  function resumenActa() {
    const grupos = cambiosDelActa();
    const [a, b] = ['altas', 'bajas'].map((k) => grupos.reduce((n, g) => n + g[k].length, 0));
    $('#ac-resumen').textContent = grupos.length ? `${plural(a, 'entra', 'entran')} y ${plural(b, 'sale', 'salen')}, en ${plural(grupos.length, 'equipo', 'equipos')}.` : 'No hubo cambios en esas fechas.';
    $('#ac-imprimir').disabled = !grupos.length;
  }
  $('#btn-acta').addEventListener('click', () => {
    $('#ac-desde').value = $('#ac-hasta').value = isoLocal(new Date());
    resumenActa();
    dlgActa.showModal();
  });
  for (const id of ['#ac-desde', '#ac-hasta']) $(id).addEventListener('change', resumenActa);
  $('#form-acta').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    dlgActa.close();
    await imprimir(construirActa(cambiosDelActa(), { desde: $('#ac-desde').value, hasta: $('#ac-hasta').value, ajustes: ajustes() }));
  });

  /* ---------- Administrar (solo administradores) ---------- */

  const comun = { api, getUsuario: () => usuario, getJugadores: () => players, getAjustes: ajustes, getEquipos: () => equipos.lista(), retratos, toast };
  iniciarAdmin(comun);
  iniciarImportar(comun);
  iniciarLote(comun);

  /* ---------- Cerrar diálogos ---------- */
  $$('[data-cerrar]').forEach((b) => b.addEventListener('click', () => {
    const d = b.closest('dialog');
    if (d === dlgForm) pedirCierre();
    else d.close();
  }));
}
