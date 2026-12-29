// Pantalla para importar jugadores de una tabla (Excel, CSV o celdas pegadas). Solo administradores.

import { $, $$, el, claveEquipo, fechaLegible, nombreCompleto, plural } from './util.js';
import { COLUMNAS, armarJugadores, leerCsv, leerXlsx, reconocerColumnas } from './tabla.js';
import { coloresPorDefecto } from './colores.js';

/** Excel guarda los CSV en la codificación de Windows; otros programas, en UTF-8. */
function decodificar(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

export function iniciarImportar({ api, getUsuario, getJugadores, getAjustes, getEquipos, toast }) {
  const dlg = $('#dlg-importar');
  const boton = $('#im-guardar');
  let filas = [];
  let tabla = null; // { inicio, titulos, mapa }
  let listo = null; // resultado de armarJugadores
  let guardando = false;

  function error(msg) {
    $('#im-error').textContent = msg;
    $('#im-error').hidden = !msg;
  }
  function limpiar() {
    filas = [];
    tabla = listo = null;
    error('');
    for (const id of ['#im-paso2', '#im-paso3']) $(id).hidden = true;
    boton.disabled = true;
    boton.textContent = 'Importar';
  }

  function recibir(nuevas) {
    limpiar();
    if (nuevas.length < 2) return error('No se encontraron jugadores en esa tabla.');
    filas = nuevas;
    tabla = reconocerColumnas(filas);
    $('#im-columnas').replaceChildren(...COLUMNAS.filter(([, titulo]) => titulo).map(([campo, titulo]) =>
      el('label', { class: 'campo' }, el('span', { text: titulo }),
        el('select', { 'data-campo': campo, onchange: calcular }, el('option', { value: '', text: 'No está en la tabla' }), tabla.titulos.map((t, i) => el('option', { value: i, text: t || `Columna ${i + 1}`, selected: tabla.mapa[campo] === i }))))));
    $('#im-paso2').hidden = false;
    calcular();
  }

  function calcular() {
    const mapa = {};
    for (const s of $$('#im-columnas select')) if (s.value !== '') mapa[s.dataset.campo] = Number(s.value);
    error('');
    $('#im-paso3').hidden = true;
    boton.disabled = true;
    if (!('nombre' in mapa) && !('nombres' in mapa && 'apellidos' in mapa)) return error('Indica en qué columna está el nombre (o los nombres y los apellidos).');
    listo = armarJugadores(filas.slice(tabla.inicio + 1), { mapa, jugadores: getJugadores(), ajustes: getAjustes(), orden: $('#im-orden').value, fechas: $('#im-fechas').value, inscribir: $('#im-inscribir').checked });
    const { nuevos, repetidos, menores, avisos, equipos } = listo;
    const inscritos = nuevos.filter((p) => p.estado).length;
    $('#im-resumen').textContent = [
      `${plural(nuevos.length, 'jugador nuevo', 'jugadores nuevos')}: ${inscritos} con equipo y ${nuevos.length - inscritos} sin equipo.`,
      equipos.size ? `${plural(equipos.size, 'equipo', 'equipos')} en la tabla.` : '',
      repetidos.length ? `${repetidos.length} ya registrados, que se omiten.` : '',
      menores.length ? `${menores.length} no ${menores.length === 1 ? 'cumple' : 'cumplen'} la edad y no se ${menores.length === 1 ? 'ingresa' : 'ingresan'}.` : '',
      avisos.length ? `${avisos.length} con algo por revisar.` : '',
    ].filter(Boolean).join(' ');
    $('#im-muestra').replaceChildren(
      el('thead', {}, el('tr', {}, ['Código', 'Nombres', 'Apellidos', 'DUI', 'Nacimiento', 'Insc.', 'Equipo'].map((t) => el('th', { text: t })))),
      el('tbody', {}, nuevos.slice(0, 8).map((p) => el('tr', {}, [p.codigo, p.nombres, p.apellidos, p.dui, fechaLegible(p.fechaNacimiento), p.inscripcion, p.equipo].map((t) => el('td', { text: t || '—' }))))),
    );
    const detalles = [...menores, ...repetidos, ...avisos];
    $('#im-detalles').hidden = !detalles.length;
    $('#im-detalles summary').textContent = `Ver los ${detalles.length} omitidos o por revisar`;
    $('#im-detalles ul').replaceChildren(...detalles.map((d) => el('li', {}, el('strong', { text: d.nombre }), ` ${d.motivo}.`)));
    $('#im-paso3').hidden = false;
    boton.disabled = !nuevos.length;
    boton.textContent = `Importar ${plural(nuevos.length, 'jugador', 'jugadores')}`;
  }

  $('#im-archivo').addEventListener('change', async (ev) => {
    const archivo = ev.target.files[0];
    ev.target.value = '';
    if (!archivo) return;
    try {
      const bytes = new Uint8Array(await archivo.arrayBuffer());
      const esZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
      if (bytes[0] === 0xd0 && bytes[1] === 0xcf) { limpiar(); return error('Ese archivo es de un Excel antiguo (.xls). Ábrelo y guárdalo como .xlsx o CSV.'); }
      recibir(esZip ? await leerXlsx(bytes) : leerCsv(decodificar(bytes)));
    } catch (e) {
      console.error(e);
      limpiar();
      error('No se pudo leer ese archivo. Guárdalo como .xlsx o CSV e inténtalo de nuevo.');
    }
  });
  $('#im-texto').addEventListener('input', (ev) => { if (ev.target.value.trim()) recibir(leerCsv(ev.target.value)); else limpiar(); });
  for (const id of ['#im-orden', '#im-fechas', '#im-inscribir']) $(id).addEventListener('change', () => { if (tabla) calcular(); });

  boton.addEventListener('click', async () => {
    if (guardando || !listo) return;
    calcular(); // con la lista de este momento, por si alguien registró a uno mientras tanto
    const { nuevos, equipos } = listo;
    if (!nuevos.length || !confirm(`¿Importar ${plural(nuevos.length, 'jugador', 'jugadores')}?`)) return;
    guardando = true;
    boton.disabled = true;
    const estado = $('#im-resumen');
    let hechos = 0;
    try {
      const r = await api.importar(nuevos, getUsuario().email, (n, total) => { hechos = n; estado.textContent = `Guardando… ${n} de ${total}. No cierres la app.`; });
      const ya = new Set(getEquipos().filter((e) => e.id).map((e) => e.clave));
      const porCrear = [...equipos].filter(([clave]) => !ya.has(clave) && nuevos.some((p) => claveEquipo(p.equipo) === clave));
      for (const [i, [clave, e]] of porCrear.entries()) {
        estado.textContent = `Creando equipos… ${i + 1} de ${porCrear.length}`;
        await api.guardarEquipo({ ...e, ...coloresPorDefecto(clave), patron: 'liso' });
      }
      limpiar();
      $('#im-texto').value = '';
      $('#im-paso3').hidden = false;
      $('#im-muestra').replaceChildren();
      $('#im-detalles').hidden = !r.fallidos.length;
      $('#im-detalles summary').textContent = `Ver los ${r.fallidos.length} que no entraron`;
      $('#im-detalles ul').replaceChildren(...r.fallidos.map((f) => el('li', {}, el('strong', { text: nombreCompleto(f.datos) }), ` ${f.motivo}.`)));
      estado.textContent = `Listo: ${plural(r.guardados, 'jugador importado', 'jugadores importados')}.${r.fallidos.length ? ` ${r.fallidos.length} no entraron.` : ''}`;
      toast('Importación terminada.');
    } catch (e) {
      console.error(e);
      const n = e.guardados ?? hechos;
      const motivo = e.code === 'resource-exhausted' ? 'Se llegó al límite diario del plan gratuito de Firebase.' : e.code === 'permission-denied' ? 'Firebase no dejó guardar: falta publicar las reglas nuevas.' : 'Se interrumpió la importación.';
      error(`${motivo} Se guardaron ${n}. Vuelve a importar la misma tabla: los que tienen DUI y ya entraron se omiten solos.`);
      boton.disabled = false;
    } finally {
      guardando = false;
    }
  });
  $('#btn-importar').addEventListener('click', () => { limpiar(); $('#im-texto').value = ''; dlg.showModal(); });
  dlg.addEventListener('cancel', (ev) => { if (guardando) ev.preventDefault(); });
}
