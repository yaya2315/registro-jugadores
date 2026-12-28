import { VERSION } from './instalar.js';
import { CONFIGURADO } from './firebase-config.js';
import { procesarFoto, cargarCanvas, comprimir, recorteCentrado } from './images.js';
import { iniciarCamara } from './camara.js';
import { girar, leerDocumento } from './lectura.js';
import { extraerRostro } from './rostro.js';
import { parsearLecturas, validarDUI, formatearDUI, normalizar, claveDocumento } from './parser.js';
import { $, $$, el, DOCS, LADOS, CLAVES, fechaLegible, edad, nombreCompleto, claveEquipo, fechaHora, iguales, leerFotosDe, silueta } from './util.js';
import { construirCsv, descargar } from './respaldo.js';
import { construirPlanilla, construirFicha, imprimir } from './impresion.js';
import { iniciarAdmin } from './admin.js';
import { iniciarEquipos } from './equipos.js';
import { iniciarCarnets } from './carnets.js';
import { iniciarAcceso } from './acceso.js';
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
function toast(msg, esError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (esError ? ' error' : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 4500);
}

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
  const filtro = { doc: 'todos', equipo: '', orden: 'recientes' };

  const equipos = iniciarEquipos({
    api,
    getJugadores: () => players,
    toast,
    alCambiar: () => {
      if (!usuario) return;
      pintarLista();
      if (dlgForm.open) pintarOpcionesEquipo();
    },
  });
  const carnets = iniciarCarnets({ getJugadores: () => players, equipoDe: equipos.equipoDe, toast });
  const retratoDe = (p, clase) => el('div', { class: clase }, p.foto ? el('img', { src: p.foto, alt: '', loading: 'lazy' }) : silueta());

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
    usuario = user;
    players = [];
    if (!user) {
      mostrarVista('login');
      if (aviso) acceso.mensaje(aviso);
      return;
    }
    $('#usuario-email').textContent = user.email;
    $('#btn-admin').hidden = !user.admin; // solo los administradores ven "Administrar"
    mostrarVista('app');
    equipos.escuchar();
    let primera = true;
    cancelarEscucha = api.escuchar(
      (lista, { alDia = true } = {}) => {
        avisarConexion(alDia);
        if (!alDia && lista.length < players.length) return; // sin conexión puede venir incompleta: se deja la que ya se ve
        const cambio = recibirJugadores(lista);
        if (cambio || primera) pintarLista();
        if (cambio && !primera) actualizarAbiertas();
        if (primera && alDia) {
          primera = false;
          recuperarBorrador();
        }
      },
      (e) => {
        console.error(e);
        toast(players.length ? 'Se perdió la conexión con los datos. Reintentando…' : 'No se pudieron cargar los jugadores. Reintentando…', true);
      },
    );
  });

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
    equipos.refrescar();
    carnets.refrescar();
    historial.refrescar();
    if (dlgPlanilla.open) resumenPlanilla();
    if (dlgDetalle.open) actualizarFicha();
    if (dlgForm.open && !guardando) {
      if (editando) sincronizarEdicion();
      evaluarRepetido(); // otro teléfono pudo registrar ese DUI/carnet mientras se llenaba el formulario
    }
  }

  let esperaConexion;
  function avisarConexion(alDia) {
    clearTimeout(esperaConexion);
    if (alDia) $('#sin-conexion').hidden = true;
    else esperaConexion = setTimeout(() => { $('#sin-conexion').hidden = false; }, 4000); // un corte breve no se avisa
  }

  /** Lo recién guardado debe llegar enseguida; si no llega, la conexión se quedó muda y se vuelve a abrir. */
  function confirmarEnLista(yaLlego) {
    setTimeout(() => { if (usuario && !yaLlego()) api.reconectar?.(); }, 2500);
  }

  /* ---------- Lista (plantel) ---------- */

  const comparar = {
    recientes: (a, b) => (b.creadoEn?.getTime?.() ?? Infinity) - (a.creadoEn?.getTime?.() ?? Infinity),
    nombre: (a, b) => `${a.apellidos} ${a.nombres}`.localeCompare(`${b.apellidos} ${b.nombres}`, 'es'),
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
    $('#st-total').textContent = players.length;
    $('#st-dui').textContent = players.filter((p) => p.dui).length;
    $('#st-carnet').textContent = players.filter((p) => p.carnet).length;
    $('#st-equipos').textContent = equipos.length;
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

  /** Cuántos filtros distintos del valor por defecto hay puestos (se ve en el botón aunque el panel esté plegado). */
  function actualizarContadorFiltros() {
    const activos = (filtro.doc !== 'todos') + Boolean(filtro.equipo) + (filtro.orden !== 'recientes');
    const marca = $('#filtros-activos');
    marca.textContent = activos;
    marca.hidden = activos === 0;
    $('#btn-filtros').classList.toggle('con-filtros', activos > 0);
    $('#btn-filtros').setAttribute('aria-label', activos ? `Filtros, ${activos} activo${activos === 1 ? '' : 's'}` : 'Filtros');
  }

  function pintarLista() {
    actualizarContadorFiltros();
    const equipos = equiposActuales();
    pintarStats(equipos);
    pintarEquipos(equipos);

    const texto = normalizar($('#buscar').value.trim());
    const filtrados = ordenar(
      players.filter((p) => {
        if (filtro.doc === 'dui' && !p.dui) return false;
        if (filtro.doc === 'carnet' && !p.carnet) return false;
        if (filtro.doc === 'incompletos' && p.dui && p.carnet) return false;
        if (filtro.equipo && claveEquipo(p.equipo) !== filtro.equipo) return false;
        if (!texto) return true;
        return normalizar([p.nombres, p.apellidos, p.dui, p.carnet, p.equipo, p.posicion, p.telefono].join(' ')).includes(texto);
      }),
    );

    ponerFilas(filtrados);
    $('#resumen').textContent = players.length
      ? `${filtrados.length} de ${players.length} jugador${players.length === 1 ? '' : 'es'}`
      : '';
    const vacio = $('#vacio');
    vacio.hidden = filtrados.length > 0;
    $('#vacio-texto').textContent = players.length
      ? 'Ningún jugador coincide con tu búsqueda.'
      : 'Aún no hay jugadores. Pulsa «Nuevo jugador» y toma la foto de un DUI o carnet.';
  }

  // Solo se tocan las filas que cambiaron: así las fotos no parpadean ni se pierde el lugar al llegar un cambio.
  const filas = new Map(); // id -> { p, nodo }
  function ponerFilas(lista) {
    const ul = $('#lista');
    const visibles = new Set();
    const nodos = lista.map((p) => {
      let f = filas.get(p.id);
      if (f?.p !== p) filas.set(p.id, (f = { p, nodo: crearFila(p) }));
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

  const chipDoc = (nombre, hay) =>
    el('span', { class: `doc-chip ${hay ? 'ok' : 'falta'}`, 'aria-label': hay ? `${nombre} registrado` : `Falta ${nombre}` }, hay ? '✓ ' : 'Falta ', nombre);

  function crearFila(p) {
    const e = edad(p.fechaNacimiento);
    const meta = [e != null ? `${e} años` : '', p.posicion, p.camiseta ? `N.º\u00a0${p.camiseta}` : ''].filter(Boolean).join(' · ');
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
          el('div', { class: 'fila-equipo', text: p.equipo || 'Sin equipo' }),
          el('div', { class: 'fila-apellidos', text: p.apellidos || p.nombres || '(sin nombre)' }),
          p.apellidos ? el('div', { class: 'fila-nombres', text: p.nombres }) : null,
          meta ? el('div', { class: 'fila-meta', text: meta }) : null,
        ),
        el('div', { class: 'fila-docs' }, chipDoc('DUI', !!p.dui), chipDoc('Carnet', !!p.carnet)),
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
  $$('.chip').forEach((chip) =>
    chip.addEventListener('click', () => {
      filtro.doc = chip.dataset.filtro;
      $$('.chip').forEach((c) => c.classList.toggle('activo', c === chip));
      pintarLista();
    }),
  );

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
    let estado = null;
    if (hay && clave === 'dui') {
      const ok = validarDUI(numero);
      estado = el('span', { class: `sello ${ok ? 'ok' : 'warn'}`, text: ok ? 'Número válido' : 'Revisar número' });
    }
    return el(
      'div',
      { class: `doc-card ${hay ? '' : 'falta'}` },
      el('span', { class: 'doc-card-t', text: titulo }),
      el('strong', { class: 'doc-card-n', text: hay ? numero : 'Sin registrar' }),
      estado,
    );
  }

  function renderFicha(p, fotos) {
    const e = edad(p.fechaNacimiento);
    const chips = [p.posicion, p.camiseta ? `N.º\u00a0${p.camiseta}` : '', e != null ? `${e} años` : ''].filter(Boolean);
    const datos = [
      ['Nacimiento', fechaLegible(p.fechaNacimiento)],
      ['Teléfono', p.telefono ? el('a', { href: `tel:${p.telefono.replace(/[^\d+]/g, '')}`, text: p.telefono }) : ''],
      ['Notas', p.notas],
      ['Registrado', p.creadoEn ? p.creadoEn.toLocaleString('es-SV', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''],
    ].filter(([, v]) => v);

    let seccionFotos;
    if (fotos === null) {
      seccionFotos = el('p', { class: 'cargando', text: 'Cargando fotos de los documentos…' });
    } else {
      const items = CLAVES.filter((c) => fotos[c]).map((c) => {
        const [doc, lado] = c.split('_');
        const titulo = `${DOCS[doc]} · ${lado}`;
        return el(
          'figure',
          {},
          el('button', { type: 'button', class: 'miniatura-doc', 'aria-label': `Ampliar ${titulo}`, onclick: () => abrirVisor(fotos[c], titulo) }, el('img', { src: fotos[c], alt: titulo })),
          el('figcaption', { text: titulo }),
        );
      });
      seccionFotos = items.length ? el('div', { class: 'fotos-doc' }, items) : el('p', { class: 'cargando', text: 'Sin fotos de documentos.' });
    }

    $('#det-contenido').replaceChildren(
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
          chips.length ? el('div', { class: 'etiquetas' }, chips.map((c) => el('span', { class: 'etiqueta', text: c }))) : null,
        ),
      ),
      el(
        'div',
        { class: 'ficha-acciones' },
        el('button', { type: 'button', class: 'btn secundario', text: 'Ver carnet', onclick: () => carnets.abrirUno(p) }),
        el('button', { type: 'button', class: 'btn secundario', text: 'Imprimir ficha', onclick: () => imprimirFicha(p) }),
        usuario?.admin ? el('button', { type: 'button', class: 'btn secundario', text: 'Ver cambios', onclick: () => historial.abrir({ id: p.id, nombre: nombreCompleto(p) }) }) : null,
      ),
      el('div', { class: 'doc-cards' }, bloqueDoc('dui', 'DUI', p.dui), bloqueDoc('carnet', 'Carnet de fútbol', p.carnet)),
      datos.length
        ? el('dl', { class: 'datos' }, datos.map(([k, v]) => el('div', {}, el('dt', { text: k }), el('dd', {}, v))))
        : null,
      el('h4', { class: 'sub-titulo', text: 'Fotos de los documentos' }),
      seccionFotos,
    );
  }

  async function abrirDetalle(id) {
    const p = players.find((x) => x.id === id);
    if (!p) return;
    detalleId = id;
    detalleP = p;
    detalleFotos = null;
    renderFicha(p, null);
    dlgDetalle.showModal();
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

  async function imprimirFicha(p) {
    const { fotos } = await cargarFotosDe(p);
    await imprimir(construirFicha(p, fotos));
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
  };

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
    });
  }

  let editando = null;
  let fotosDoc = {}; // clave -> {dataUrl, cambiada}
  let textos = {}; // clave -> {texto, numeros}
  let retrato = null; // {dataUrl, cambiada, manual, origen?}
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
      const completo = campos[d].value.trim() || LADOS.some((l) => fotosDoc[`${d}_${l}`]);
      $(`#seg-${d}`).classList.toggle('completo', !!completo);
    }
  }

  function validarDuiUI() {
    const ayuda = $('#dui-ayuda');
    const v = campos.dui.value.trim();
    ayuda.className = 'campo-ayuda';
    ayuda.textContent = '';
    if (!v) return;
    const ok = validarDUI(v);
    ayuda.textContent = ok ? 'Dígito verificador correcto' : 'El dígito verificador no coincide: revisa el número contra la foto.';
    ayuda.classList.add(ok ? 'ok' : 'warn');
  }
  campos.dui.addEventListener('input', validarDuiUI);
  campos.dui.addEventListener('blur', () => {
    const f = formatearDUI(campos.dui.value);
    if (f !== campos.dui.value) campos.dui.value = f;
    validarDuiUI();
  });

  /* --- Jugador ya registrado: se avisa y se actualiza, nunca se duplica --- */

  function aplicarTextosForm() {
    $('#form-titulo').textContent = editando ? 'Editar jugador' : existente ? 'Actualizar jugador' : 'Nuevo jugador';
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
    };
  }

  let avisoVisto = '';
  function evaluarRepetido() {
    const aviso = $('#aviso-repetido');
    const { porDui, porCarnet } = buscarRepetidos();
    existente = null;
    conflicto = '';
    const eliminado = editando && !players.some((p) => p.id === editando.id);

    if (eliminado) {
      conflicto = `Otra persona eliminó a ${nombreCompleto(editando) || 'este jugador'} mientras lo editabas. Ya no se puede guardar.`;
    } else if (porDui && porCarnet && porDui.id !== porCarnet.id) {
      // Dos jugadores distintos: no hay a cuál actualizar, así que no se deja guardar.
      conflicto = `El DUI es de ${nombreCompleto(porDui)} y el carnet es de ${nombreCompleto(porCarnet)}. Son jugadores distintos: revisa los números.`;
    } else if (porDui || porCarnet) {
      const p = porDui || porCarnet;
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
      const docs = [p.dui ? 'DUI' : '', p.carnet ? 'carnet' : ''].filter(Boolean).join(' y ');
      aviso.className = 'repetido';
      aviso.replaceChildren(
        retratoDe(p, 'fila-foto'),
        el(
          'div',
          { class: 'repetido-texto' },
          el('strong', { text: 'Este jugador ya está registrado' }),
          el('p', { class: 'repetido-quien', text: `${nombreCompleto(p)}${p.equipo ? ` · ${p.equipo}` : ''}` }),
          el('p', { text: `Documentos guardados: ${docs || 'ninguno'}.` }),
          el('p', { text: 'Si guardas, se actualiza su ficha con lo que escribiste o leíste. Lo que dejes en blanco se conserva. No se crea otro jugador.' }),
        ),
      );
    }
    aviso.hidden = !conflicto && !existente;
    aplicarTextosForm();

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
      titulo: `${DOCS[doc]}, ${lado}`,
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
      actualizarMarcas();
    });
    return el(
      'div',
      { class: 'foto', 'data-clave': clave },
      el('div', { class: 'foto-marco' }, el('span', { class: 'foto-vacio', text: lado === 'frente' ? 'Frente' : 'Reverso' })),
      el('div', { class: 'foto-acciones' }, 
        el('button', { type: 'button', class: `btn ${lado === 'frente' ? 'primario' : 'secundario'} peq`, onclick: tomar }, 'Tomar foto'), inCam,
         el('label', { class: 'btn texto peq' }, 'Galería', inGal), quitar),
    );
  }

  for (const doc of Object.keys(DOCS)) $(`#sec-${doc} .fotos`).append(...LADOS.map((l) => crearSlot(doc, l)));

  function pintarSlot(clave) {
    const cont = $(`.foto[data-clave="${clave}"]`);
    const marco = $('.foto-marco', cont);
    const f = fotosDoc[clave];
    $('.foto-ver', marco)?.remove();
    marco.classList.toggle('con-foto', !!f);
    $('.foto-vacio', marco).hidden = !!f;
    if (f) {
      const [doc, lado] = clave.split('_');
      marco.prepend(fotoAmpliable(f.dataUrl, `Foto del ${DOCS[doc]}, ${lado}`));
    }
    $('[class*="peligro"]', cont).hidden = !f;
    mostrarReleer();
    anotarBorrador(true);
  }

  function mostrarReleer() {
    $('#btn-releer').hidden = !LADOS.some((l) => fotosDoc[`${docActual()}_${l}`]);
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
    const nombre = `${DOCS[doc]} (${lado})`;
    let leyoDatos = false;
    let leyoRostro = false;
    let ocrOk = false;
    let derecha = proc.colorCanvas;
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
        const url = await extraerRostro(derecha, rostro);
        if (url && fotosDoc[clave] && debeBuscarRostro(clave)) {
          retrato = { dataUrl: url, cambiada: true, manual: false, origen: clave };
          pintarRetrato();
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
    const faltan = [[doc, `el número de ${DOCS[doc]}`], ['nombres', 'los nombres'], ['apellidos', 'los apellidos'], ['fechaNacimiento', 'la fecha de nacimiento']]
      .filter(([k]) => !campos[k].value.trim()).map(([, t]) => t);
    if (ocrOk && leyoDatos && faltan.length) msg = `No se alcanzó a leer ${faltan.join(', ')}. Toma otra foto más cerca y sin reflejos, o escríbelo a mano.`;
    if (conflicto) msg = conflicto;
    else if (existente) msg = `Este jugador ya está registrado (${nombreCompleto(existente)}). Si guardas, se actualiza su ficha; no se crea otro.`;
    toast(msg, Boolean(conflicto) || (!partes.length && !existente));
  }

  /** Aviso junto a un dato que solo se leyó una vez: se quita al corregirlo. */
  function marcarDudoso(campo, duda) {
    const caja = campos[campo].closest('.campo');
    if (!caja) return;
    caja.classList.toggle('dudoso', duda);
    $('.campo-duda', caja)?.remove();
    if (duda) caja.append(el('span', { class: 'campo-duda', text: 'No se leyó claro: compáralo con la foto.' }));
  }

  /** "Leer otra vez": repite la lectura de las fotos que ya están y reemplaza los datos que salen del documento. */
  const reemplazar = new Set(); // datos que la próxima lectura puede cambiar aunque ya tengan algo
  $('#btn-releer').addEventListener('click', () => {
    const doc = docActual();
    const claves = LADOS.map((l) => `${doc}_${l}`).filter((c) => fotosDoc[c]);
    if (!claves.length) return toast(`Primero agrega la foto del ${DOCS[doc]}.`, true);
    for (const k of [doc, 'nombres', 'apellidos', 'fechaNacimiento']) { tocados.delete(k); reemplazar.add(k); }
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
    const claves = LADOS.map((l) => `${doc}_${l}`).filter((c) => textos[c]);
    if (!claves.length) return false;
    const r = parsearLecturas(doc === 'dui' ? 'DUI' : 'CARNET', claves.map((c) => textos[c]));
    let cambio = false;
    const poner = (campo, valor, compartido) => {
      if (tocados.has(campo)) return;
      const actual = campos[campo].value;
      if (!valor) {
        // Lo había llenado la foto anterior de este documento, que ya se cambió por otra
        if (actual && origen[campo] === doc) { campos[campo].value = ''; delete origen[campo]; marcarDudoso(campo, false); }
        return;
      }
      if (compartido && actual && origen[campo] !== doc && !reemplazar.has(campo)) return; // lo llenó otro documento: se respeta
      if (campo === 'equipo') valor = opcionEquipo(valor);
      if (actual !== valor) { campos[campo].value = valor; cambio = true; }
      origen[campo] = doc;
      reemplazar.delete(campo);
      marcarDudoso(campo, r.dudosos.includes(campo === doc ? 'numero' : campo));
    };
    poner(doc, r.numero, false);
    poner('nombres', r.nombres, true);
    poner('apellidos', r.apellidos, true);
    poner('fechaNacimiento', r.fechaNacimiento, true);
    poner('equipo', r.equipo, true);
    validarDuiUI();
    actualizarMarcas();
    evaluarRepetido(); // ¿ya existe un jugador con el DUI o carnet que se acaba de leer?
    return cambio;
  }

  /* --- Retrato del jugador --- */

  function pintarRetrato() {
    const marco = $('#retrato-marco');
    $('.foto-ver', marco)?.remove();
    marco.classList.toggle('con-foto', !!retrato);
    $('.retrato-vacio', marco).toggleAttribute('hidden', !!retrato); // es un SVG: la propiedad .hidden no le hace efecto
    if (retrato) marco.prepend(fotoAmpliable(retrato.dataUrl, 'Foto del jugador'));
    $('#ret-quitar').hidden = !retrato;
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
      const canvas = await cargarCanvas(archivo);
      let url = null;
      try { url = await extraerRostro(canvas); } catch (e) { console.warn('Rostro:', e); }
      retrato = { dataUrl: url || recorteCentrado(canvas), cambiada: true, manual: true };
      pintarRetrato();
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
    pintarRetrato();
  });

  /** Vuelve a sacar la cara (sin fondo) de las fotos de documento que ya están en el formulario. */
  $('#ret-doc').addEventListener('click', async () => {
    const clave = ['dui_frente', 'carnet_frente', 'dui_reverso', 'carnet_reverso'].find((c) => fotosDoc[c]);
    if (!clave) return toast('Primero agrega la foto del DUI o del carnet.', true);
    try {
      estadoOcr(true, 'Buscando la foto del jugador…');
      const img = new Image();
      img.src = fotosDoc[clave].dataUrl;
      await img.decode();
      const canvas = el('canvas', { width: img.naturalWidth, height: img.naturalHeight });
      canvas.getContext('2d').drawImage(img, 0, 0);
      const url = await extraerRostro(canvas);
      if (!url) return toast('No se encontró un rostro en esa foto. Toma o sube la foto del jugador.', true);
      retrato = { dataUrl: url, cambiada: true, manual: false, origen: clave };
      pintarRetrato();
      toast('Foto del jugador actualizada.');
    } catch (e) {
      console.error(e);
      toast('No se pudo sacar la foto del documento.', true);
    } finally {
      estadoOcr(false);
    }
  });

  /* --- Abrir / guardar --- */

  async function abrirFormulario(registro = null, borrador = null) {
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
    tocados.clear();
    for (const k of Object.keys(origen)) delete origen[k];
    form.reset();
    errorForm('');
    estadoOcr(false);
    $('#form-titulo').textContent = registro ? 'Editar jugador' : 'Nuevo jugador';
    $('#btn-guardar').textContent = registro ? 'Guardar cambios' : 'Guardar';

    pintarOpcionesEquipo();
    if (registro) {
      for (const [k, campo] of Object.entries(campos)) {
        campo.value = valorEnFormulario(registro, k);
        if (registro[k]) tocados.add(k);
      }
      if (registro.foto) retrato = { dataUrl: registro.foto, cambiada: false, manual: true };
    } else if (filtro.equipo) {
      // Si se está viendo un solo equipo, lo normal es que el nuevo jugador sea de ese.
      campos.equipo.value = equiposActuales().find(([k]) => k === filtro.equipo)?.[1] ?? '';
    }
    form.elements.doc.value = registro && !registro.dui && registro.carnet ? 'carnet' : 'dui';
    inicial = instantanea();
    ficha = borrador?.ficha ?? `${Date.now()}-${Math.random()}`;
    if (borrador) aplicarBorrador(borrador);
    mostrarSeccion();
    CLAVES.forEach(pintarSlot);
    pintarRetrato();
    validarDuiUI();
    actualizarMarcas();
    evaluarRepetido();
    dlgForm.showModal();
    abriendo = false;
    if (borrador) releerPendientes();

    if (registro) {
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

  $('#btn-nuevo').addEventListener('click', () => abrirFormulario());

  /** Cómo se ve en el formulario ese dato del jugador. */
  const valorEnFormulario = (p, k) => (k !== 'equipo' ? p[k] ?? '' : p.equipo ? opcionEquipo(p.equipo) : SIN_EQUIPO);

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
    if ((antes.foto || '') !== (ahora.foto || '') && !retrato?.cambiada && !!retrato === !!antes.foto) {
      retrato = ahora.foto ? { dataUrl: ahora.foto, cambiada: false, manual: true } : null;
      cambios++;
    }
    editando = ahora;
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
      retrato?.cambiada ? 'nuevo' : editando?.foto && !retrato ? 'quitado' : '',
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
    sinRetrato: !retrato,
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
    else if (b.sinRetrato) retrato = null;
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
      foto: retrato ? retrato.dataUrl : '',
    };

    // Nunca se crea un jugador repetido: si el DUI o carnet ya existe, se actualiza esa ficha.
    evaluarRepetido();
    if (conflicto) return errorForm(conflicto);
    if (existente) {
      // Lo nuevo reemplaza a lo anterior (por si estaba mal); lo que se deja en blanco se conserva.
      for (const k of Object.keys(datos)) if (datos[k] === '') datos[k] = existente[k] ?? '';
    }

    if (!datos.nombres) return errorForm('Escribe los nombres del jugador.');
    if (!existente && !campos.equipo.value) return errorForm('Elige el equipo del jugador (o «Sin equipo»).');
    if (!datos.dui && !datos.carnet) return errorForm('Escribe el número del DUI o del carnet.');
    if (!existente && !Object.keys(fotosDoc).length) return errorForm('Agrega al menos una foto del DUI o del carnet.');

    const fotos = {};
    for (const clave of CLAVES) {
      const f = fotosDoc[clave];
      if (f?.cambiada) fotos[clave] = f.dataUrl;
      else if (!f && quitadas.has(clave)) fotos[clave] = null;
    }

    guardando = true;
    const btn = $('#btn-guardar');
    btn.disabled = true;
    btn.textContent = 'Guardando…';
    try {
      const actualizando = !!existente;
      const resultado = await api.guardar({ id: editando?.id ?? existente?.id, datos, fotos, usuario: usuario.email, borrarAntiguas: !!editando?.tipo });
      cerrarFormulario();
      toast(actualizando ? 'Ficha actualizada. No se creó otro jugador.' : editando ? 'Cambios guardados.' : 'Jugador guardado.');
      const { id } = resultado;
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
      btn.disabled = false;
      aplicarTextosForm();
    }
  });

  /* ---------- Imprimir planilla ---------- */

  const dlgPlanilla = $('#dlg-planilla');

  function jugadoresDePlanilla() {
    const clave = $('#pl-equipo').value;
    return players.filter((p) => !clave || claveEquipo(p.equipo) === clave);
  }

  function resumenPlanilla() {
    const n = jugadoresDePlanilla().length;
    $('#pl-resumen').textContent = `${n} jugador${n === 1 ? '' : 'es'} en la planilla.`;
    $('#pl-imprimir').disabled = n === 0;
  }

  $('#btn-planilla').addEventListener('click', () => {
    if (!players.length) return toast('Todavía no hay jugadores para imprimir.');
    const equipos = equiposActuales();
    const sel = $('#pl-equipo');
    sel.replaceChildren(
      el('option', { value: '', text: 'Todos los equipos' }),
      ...equipos.map(([k, nombre]) => el('option', { value: k, text: nombre })),
    );
    sel.value = filtro.equipo; // empieza con el equipo que se está viendo en la lista
    resumenPlanilla();
    dlgPlanilla.showModal();
  });
  $('#pl-equipo').addEventListener('change', resumenPlanilla);

  $('#form-planilla').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const clave = $('#pl-equipo').value;
    const opcion = $('#pl-equipo').selectedOptions[0];
    const lista = jugadoresDePlanilla();
    if (!lista.length) return;
    dlgPlanilla.close();
    await imprimir(
      construirPlanilla(lista, {
        equipo: clave ? opcion.text : '',
        fotos: $('#pl-fotos').checked,
        firma: $('#pl-firma').checked,
        telefono: $('#pl-telefono').checked,
      }),
    );
  });

  /* ---------- Administrar (solo administradores) ---------- */

  iniciarAdmin({ api, getUsuario: () => usuario, getJugadores: () => players, getEquipos: () => equipos.lista(), toast });

  /* ---------- Cerrar diálogos ---------- */
  $$('[data-cerrar]').forEach((b) => b.addEventListener('click', () => {
    const d = b.closest('dialog');
    if (d === dlgForm) pedirCierre();
    else d.close();
  }));
}
