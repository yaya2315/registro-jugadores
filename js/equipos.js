// Equipos: nombre, colores y diseño de camiseta. Lista, editor y consulta de colores.
//
// Un jugador guarda el NOMBRE de su equipo. Aquí se busca la camiseta de ese nombre; si el equipo
// todavía no tiene colores elegidos (p. ej. se escribió antes de existir esta pantalla), se le
// asignan unos fijos según su nombre, así nadie se queda sin camiseta.

import { $, $$, el, claveEquipo } from './util.js';
import { PATRONES, camisetaSvg, coloresPorDefecto, equipoSeguro } from './camiseta.js';

export function iniciarEquipos({ api, getJugadores, toast, alCambiar }) {
  const dlgLista = $('#dlg-equipos');
  const dlgEditor = $('#dlg-equipo');
  const form = $('#form-equipo');
  let guardados = []; // documentos de la colección "equipos"
  let detener = null;
  let editando = null; // equipo de la lista que se edita, o null si es nuevo
  let alGuardar = null;
  let guardando = false;

  /** Todos los equipos: los guardados y los que solo aparecen escritos en algún jugador. */
  function lista() {
    const mapa = new Map();
    for (const g of guardados) {
      const clave = claveEquipo(g.nombre);
      if (clave && !mapa.has(clave)) mapa.set(clave, { ...equipoSeguro(g), id: g.id, clave, jugadores: 0 });
    }
    for (const p of getJugadores()) {
      const clave = claveEquipo(p.equipo);
      if (!clave) continue;
      if (!mapa.has(clave)) mapa.set(clave, { nombre: String(p.equipo).trim(), ...coloresPorDefecto(clave), id: null, clave, jugadores: 0 });
      mapa.get(clave).jugadores++;
    }
    return [...mapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  /** Equipo (con colores) a partir de su nombre; null si el jugador no tiene equipo. */
  function equipoDe(nombre) {
    const clave = claveEquipo(nombre);
    if (!clave) return null;
    const g = guardados.find((x) => claveEquipo(x.nombre) === clave);
    return g ? equipoSeguro(g) : { nombre, ...coloresPorDefecto(clave) };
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
  function avisarCambio() {
    if (dlgLista.open) pintarLista();
    alCambiar();
  }

  /* ---------- Lista ---------- */

  function pintarLista() {
    const equipos = lista();
    $('#equipos-vacio').hidden = equipos.length > 0;
    $('#lista-de-equipos').replaceChildren(
      ...equipos.map((e) =>
        el(
          'li',
          { class: 'equipo' },
          el('div', { class: 'equipo-camiseta' }, camisetaSvg(e)),
          el(
            'div',
            { class: 'equipo-info' },
            el('strong', { text: e.nombre }),
            el('span', { text: `${e.jugadores} jugador${e.jugadores === 1 ? '' : 'es'}${e.id ? '' : ' · colores automáticos'}` }),
            el(
              'div',
              { class: 'usuario-acciones' },
              el('button', { type: 'button', class: 'btn secundario peq', text: 'Editar camiseta', onclick: () => abrirEditor({ equipo: e }) }),
              // Solo se puede borrar un equipo vacío: así ningún jugador se queda sin equipo por accidente.
              e.id && !e.jugadores ? el('button', { type: 'button', class: 'btn texto peq peligro', text: 'Eliminar', onclick: () => eliminar(e) }) : null,
            ),
          ),
        ),
      ),
    );
  }

  async function eliminar(e) {
    if (!confirm(`¿Eliminar el equipo ${e.nombre}?`)) return;
    try {
      await api.eliminarEquipo(e.id);
      toast('Equipo eliminado.');
    } catch (err) {
      console.error(err);
      toast('No se pudo eliminar el equipo.', true);
    }
  }

  $('#btn-equipos').addEventListener('click', () => { pintarLista(); dlgLista.showModal(); });
  $('#btn-nuevo-equipo').addEventListener('click', () => abrirEditor());

  /* ---------- Editor ---------- */

  const leer = () => ({
    nombre: $('#eq-nombre').value.trim().replace(/\s+/g, ' ').slice(0, 60),
    color1: $('#eq-color1').value,
    color2: $('#eq-color2').value,
    patron: form.elements.patron.value,
  });

  function pintarVista() {
    const e = leer();
    $('#eq-vista').replaceChildren(camisetaSvg(e, { numero: '10' }));
    for (const [p] of PATRONES) $(`#eq-patrones [data-patron="${p}"]`).replaceChildren(camisetaSvg({ ...e, patron: p }));
  }

  $('#eq-patrones').append(
    ...PATRONES.map(([valor, texto]) =>
      el('label', { class: 'patron' }, el('input', { type: 'radio', name: 'patron', value: valor }), el('span', { class: 'patron-caja' }, el('span', { 'data-patron': valor }), texto)),
    ),
  );
  form.addEventListener('input', () => { errorEditor(''); pintarVista(); });

  function errorEditor(msg) {
    const e = $('#eq-error');
    e.textContent = msg;
    e.hidden = !msg;
  }

  /** @param {{equipo?: object, alGuardar?: (nombre: string) => void}} [opciones] */
  function abrirEditor({ equipo = null, alGuardar: fn = null } = {}) {
    editando = equipo;
    alGuardar = fn;
    errorEditor('');
    const e = equipo ?? { nombre: '', color1: '#1565c0', color2: '#ffffff', patron: 'liso' };
    $('#eq-titulo').textContent = equipo ? 'Editar equipo' : 'Nuevo equipo';
    $('#eq-nombre').value = e.nombre;
    $('#eq-color1').value = e.color1;
    $('#eq-color2').value = e.color2;
    form.elements.patron.value = e.patron;
    pintarVista();
    dlgEditor.showModal();
  }

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (guardando) return;
    errorEditor('');
    const datos = leer();
    const clave = claveEquipo(datos.nombre);
    if (!clave) return errorEditor('Escribe el nombre del equipo.');
    if (clave !== editando?.clave && lista().some((e) => e.clave === clave)) return errorEditor('Ya existe un equipo con ese nombre.');

    // Si cambió el nombre, se cambia también en sus jugadores.
    const jugadoresIds = editando
      ? getJugadores().filter((p) => claveEquipo(p.equipo) === editando.clave && p.equipo !== datos.nombre).map((p) => p.id)
      : [];
    guardando = true;
    $('#eq-guardar').disabled = true;
    try {
      await api.guardarEquipo({ id: editando?.id, ...datos, jugadoresIds });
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
      $('#eq-guardar').disabled = false;
    }
  });

  /** Se llama cuando cambian los jugadores: la cantidad por equipo sale de ellos. */
  const refrescar = () => { if (dlgLista.open) pintarLista(); };

  return { lista, equipoDe, refrescar, escuchar, dejarDeEscuchar, abrirEditor };
}
