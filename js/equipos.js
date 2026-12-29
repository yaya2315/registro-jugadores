// Equipos: nombre, representante, teléfono y dos colores. Lista, editor y consulta.
//
// Un jugador guarda el NOMBRE de su equipo. Los colores salen en la franja de su carnet; si el equipo
// todavía no los tiene elegidos, se le asignan unos fijos según su nombre.

import { $, el, claveEquipo, nombreCompleto, ocupar, resaltar } from './util.js';
import { vigilar } from './validar.js';
import { normalizar } from './parser.js';
import { esJugador, estadoDe } from './reglas.js';
import { coloresPorDefecto, equipoSeguro } from './colores.js';

const DATOS = ['representante', 'telefono'];

export function iniciarEquipos({ api, getJugadores, getAjustes, toast, alCambiar, verPlantilla, verCarnets }) {
  const dlgEditor = $('#dlg-equipo');
  const form = $('#form-equipo');
  let guardados = []; // documentos de la colección "equipos"
  let detener = null;
  let editando = null; // equipo de la lista que se edita, o null si es nuevo
  let alGuardar = null;
  let guardando = false;

  const completo = (g) => ({ ...equipoSeguro(g), ...Object.fromEntries(DATOS.map((k) => [k, String(g[k] ?? '')])) });

  /** Todos los equipos: los guardados y los que solo aparecen escritos en algún jugador. */
  function lista() {
    const mapa = new Map();
    for (const g of guardados) {
      const clave = claveEquipo(g.nombre);
      if (clave && !mapa.has(clave)) mapa.set(clave, { ...completo(g), id: g.id, clave, jugadores: 0, inscritos: 0 });
    }
    for (const p of getJugadores()) {
      const clave = claveEquipo(p.equipo);
      if (!clave) continue;
      if (!mapa.has(clave)) mapa.set(clave, { nombre: String(p.equipo).trim(), ...coloresPorDefecto(clave), id: null, clave, jugadores: 0, inscritos: 0 });
      const e = mapa.get(clave);
      e.jugadores++;
      if (estadoDe(p) === 'activo' && esJugador(p)) e.inscritos++;
    }
    return [...mapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  /** Equipo (con colores) a partir de su nombre; null si el jugador no tiene equipo. */
  function equipoDe(nombre) {
    const clave = claveEquipo(nombre);
    if (!clave) return null;
    const g = guardados.find((x) => claveEquipo(x.nombre) === clave);
    return g ? completo(g) : { nombre, ...coloresPorDefecto(clave) };
  }

  function escuchar() {
    dejarDeEscuchar();
    detener = api.escucharEquipos(
      (l) => { guardados = l; avisarCambio(); },
      (e) => {
        // Reglas nuevas sin publicar: la app sigue funcionando con colores automáticos.
        console.warn('Equipos:', e.code || e);
        guardados = [];
        avisarCambio();
      },
    );
  }
  function dejarDeEscuchar() {
    detener?.();
    detener = null;
    guardados = [];
  }
  const avisarCambio = () => alCambiar();

  /* ---------- Lista ---------- */

  /**
   * Pinta los equipos que coinciden con lo buscado.
   * @returns {{total: number, vistos: number, pasados: number}}
   */
  function pintar(buscado = '') {
    const todos = lista();
    const equipos = todos.filter((e) => !buscado || normalizar(`${e.nombre} ${e.representante ?? ''}`).includes(buscado));
    const { cupo } = getAjustes();
    $('#lista-de-equipos').replaceChildren(
      ...equipos.map((e) =>
        el(
          'li',
          { class: 'equipo' },
          el(
            'button',
            { type: 'button', class: 'equipo-abrir', 'aria-label': `Ver la plantilla de ${e.nombre}`, onclick: () => verPlantilla(e) },
            el('span', { class: 'equipo-colores', 'aria-hidden': 'true' }, el('span', { style: `background:${e.color1}` }), el('span', { style: `background:${e.color2}` })),
            el(
              'span',
              { class: 'equipo-info' },
              el('strong', {}, resaltar(e.nombre, buscado)),
              el('span', { class: e.inscritos > cupo ? 'pasado' : '', text: `${e.inscritos} de ${cupo} jugadores${e.inscritos > cupo ? ': pasado del cupo' : ''}` }),
              el('span', {}, e.representante ? resaltar(e.representante, buscado) : 'Sin representante'),
            ),
          ),
          el(
            'div',
            { class: 'usuario-acciones' },
            e.inscritos ? el('button', { type: 'button', class: 'btn texto peq', text: 'Carnets', 'aria-label': `Carnets de ${e.nombre}`, onclick: () => verCarnets(e.nombre) }) : null,
            el('button', { type: 'button', class: 'btn texto peq', text: 'Editar', 'aria-label': `Editar ${e.nombre}`, onclick: () => abrirEditor({ equipo: e }) }),
            // Solo se puede borrar un equipo vacío: así ningún jugador se queda sin equipo por accidente.
            e.id && !e.jugadores ? el('button', { type: 'button', class: 'btn texto peq peligro', text: 'Eliminar', onclick: () => eliminar(e) }) : null,
          ),
        ),
      ),
    );
    return { total: todos.length, vistos: equipos.length, pasados: todos.filter((e) => e.inscritos > cupo).length };
  }

  async function eliminar(e) {
    if (!confirm(`¿Eliminar el equipo ${e.nombre}?`)) return;
    try {
      await api.eliminarEquipo(e.id, e.nombre);
      toast('Equipo eliminado.');
    } catch (err) {
      console.error(err);
      toast('No se pudo eliminar el equipo.', true);
    }
  }

  /* ---------- Editor ---------- */

  const leer = () => ({
    nombre: $('#eq-nombre').value.trim().replace(/\s+/g, ' ').slice(0, 60),
    color1: $('#eq-color1').value,
    color2: $('#eq-color2').value,
    ...Object.fromEntries(DATOS.map((k) => [k, $(`#eq-${k}`).value.trim()])),
    patron: 'liso', // las reglas de Firebase ya publicadas piden este campo
  });

  form.addEventListener('input', () => errorEditor(''));
  /** Nombre del equipo, mientras se escribe: si ya existe se dice antes de guardar. */
  const revisarNombre = vigilar($('#eq-nombre'), (v, dejo) => {
    const clave = claveEquipo(v);
    if (!clave) return dejo ? { estado: 'mal', texto: 'Escribe el nombre del equipo.' } : { estado: '', texto: 'Como saldrá en los carnets.' };
    if (clave !== editando?.clave && lista().some((e) => e.clave === clave)) return { estado: 'mal', texto: 'Ya existe un equipo con ese nombre.' };
    return { estado: 'ok', texto: editando?.jugadores && v.trim() !== editando.nombre ? `Se cambiará también en ${editando.jugadores === 1 ? 'su jugador' : `sus ${editando.jugadores} integrantes`}.` : '' };
  });

  function errorEditor(msg) {
    const e = $('#eq-error');
    e.textContent = msg;
    e.hidden = !msg;
  }

  /* Representante: se elige de los ya registrados, o se escribe si todavía no está */
  const rep = $('#eq-representante');
  const opciones = $('#eq-representantes');
  function pintarRepresentantes(abierta) {
    opciones.hidden = !abierta;
    $('#eq-rep-ayuda').hidden = true;
    if (!abierta) return;
    const todos = getJugadores().filter((p) => !esJugador(p));
    const partes = normalizar(rep.value.trim()).split(/\s+/).filter(Boolean);
    const suyo = (p) => Boolean(editando && claveEquipo(p.equipo) === editando.clave);
    const lista = todos
      .filter((p) => { const donde = normalizar(`${nombreCompleto(p)} ${p.codigo ?? ''} ${p.dui ?? ''}`); return partes.every((x) => donde.includes(x)); })
      .sort((a, b) => Number(suyo(b)) - Number(suyo(a)) || nombreCompleto(a).localeCompare(nombreCompleto(b), 'es')); // primero los de este equipo
    opciones.hidden = !lista.length;
    opciones.replaceChildren(...lista.map((p) => el('li', {}, el('button', { type: 'button', onclick: () => elegirRepresentante(p) },
      el('strong', { text: nombreCompleto(p) }), el('span', { text: [p.codigo, p.equipo || 'Sin equipo'].filter(Boolean).join(' · ') })))));
    const ayuda = $('#eq-rep-ayuda');
    ayuda.textContent = !todos.length ? 'Todavía no hay representantes registrados. Se registran en «Nuevo jugador», eligiendo Representante. Mientras tanto puedes escribir el nombre.' : 'Nadie registrado coincide. Se guardará el nombre como lo escribas.';
    ayuda.hidden = lista.length > 0;
  }
  function elegirRepresentante(p) {
    rep.value = nombreCompleto(p);
    // Se pone su teléfono; si no tiene, se quita el que era de otra persona
    const tel = $('#eq-telefono');
    if (p.telefono || getJugadores().some((x) => x.id !== p.id && x.telefono && x.telefono === tel.value.trim())) tel.value = p.telefono || '';
    pintarRepresentantes(false);
  }
  // Al abrir la lista se ven todos, aunque ya haya un nombre puesto; al escribir se filtra
  rep.addEventListener('focus', () => { const v = rep.value; rep.value = ''; pintarRepresentantes(true); rep.value = v; rep.select(); });
  rep.addEventListener('input', () => pintarRepresentantes(true));
  rep.addEventListener('blur', () => pintarRepresentantes(false));
  opciones.addEventListener('pointerdown', (ev) => ev.preventDefault()); // que el campo no pierda el foco antes del toque

  /** @param {{equipo?: object, alGuardar?: (nombre: string) => void}} [opciones] */
  function abrirEditor({ equipo = null, alGuardar: fn = null } = {}) {
    editando = equipo;
    alGuardar = fn;
    errorEditor('');
    const e = equipo ?? { nombre: '', color1: '#1565c0', color2: '#ffffff' };
    $('#eq-titulo').textContent = equipo ? 'Editar equipo' : 'Nuevo equipo';
    $('#eq-nombre').value = e.nombre;
    for (const k of DATOS) $(`#eq-${k}`).value = e[k] ?? '';
    $('#eq-color1').value = e.color1;
    $('#eq-color2').value = e.color2;
    pintarRepresentantes(false);
    revisarNombre.limpiar();
    dlgEditor.showModal();
  }

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (guardando) return;
    errorEditor('');
    const datos = leer();
    const clave = claveEquipo(datos.nombre);
    if (revisarNombre().estado === 'mal') { $('#eq-nombre').focus(); return; }

    // Si cambió el nombre, se cambia también en sus jugadores.
    const jugadoresIds = editando
      ? getJugadores().filter((p) => claveEquipo(p.equipo) === editando.clave && p.equipo !== datos.nombre).map((p) => p.id)
      : [];
    guardando = true;
    ocupar($('#eq-guardar'), true);
    try {
      await api.guardarEquipo({ id: editando?.id, ...datos, jugadoresIds, antes: editando });
      dlgEditor.close();
      toast('Equipo guardado.');
      alGuardar?.(datos.nombre);
    } catch (e) {
      console.error(e);
      const sinPermiso = e.code === 'permission-denied';
      if (sinPermiso && alGuardar) {
        // Se estaba registrando a un jugador: que pueda seguir aunque falte publicar las reglas.
        dlgEditor.close();
        alGuardar(datos.nombre);
        toast('El equipo se usará con colores automáticos: falta publicar las reglas nuevas de Firebase.', true);
      } else {
        errorEditor(sinPermiso ? 'Firebase no dejó guardar: falta publicar las reglas nuevas (firestore.rules).' : 'No se pudo guardar. Revisa tu conexión.');
      }
    } finally {
      guardando = false;
      ocupar($('#eq-guardar'), false);
    }
  });

  return { lista, pintar, equipoDe, escuchar, dejarDeEscuchar, abrirEditor };
}
