// Plantilla de un equipo: inscribir por código, dar de baja, cambiar a uno por otro y reinscribir.
//
// Un jugador inscrito no puede entrar a otro equipo. Al darlo de baja sigue ligado al suyo (puede volver) hasta
// que un administrador lo libera. Las reglas están en reglas.js.

import { $, el, compartir, edad, nombreCompleto, plural } from './util.js';
import { codigosEn, esJugador, estadoDe, inscritos, mismoEquipo, motivoNoEntra, ocupados } from './reglas.js';
import { normalizar } from './parser.js';

const VISIBLES = 8;

export function iniciarPlantilla({ api, getUsuario, getJugadores, getAjustes, retratos, toast, abrirJugador, imprimirHoja, verCarnets }) {
  const dlg = $('#dlg-plantilla');
  const buscar = $('#pt-buscar');
  let equipo = null; // { nombre, representante, ... } de la lista de equipos
  let sale = null; // en un cambio: el que deja su lugar
  let ocupado = false;

  const actual = (p) => p && getJugadores().find((x) => x.id === p.id);
  const porNombre = (a, b) => `${a.apellidos} ${a.nombres}`.localeCompare(`${b.apellidos} ${b.nombres}`, 'es');

  async function mover(movimientos, aviso) {
    if (ocupado) return;
    ocupado = true;
    try {
      await api.mover(movimientos, getUsuario().email);
      toast(aviso);
      sale = null;
      buscar.value = '';
      pintar();
    } catch (e) {
      console.error(e);
      toast(e.code === 'cambio' ? 'Otra persona acaba de mover a ese jugador. Revisa la plantilla y vuelve a intentarlo.' : 'No se pudo guardar el cambio. Revisa tu conexión.', true);
    } finally {
      ocupado = false;
    }
  }
  const baja = (p) => ({ id: p.id, antes: p, equipo: p.equipo, estado: 'baja' });
  const alta = (p) => ({ id: p.id, antes: p, equipo: equipo.nombre, estado: 'activo' });
  const motivo = (p, jugadores = getJugadores()) => motivoNoEntra(p, equipo.nombre, { jugadores, ajustes: getAjustes(), sale });

  function inscribir(p) {
    if (sale) mover([baja(sale), alta(p)], `Entra ${nombreCompleto(p)} en lugar de ${nombreCompleto(sale)}.`);
    else mover([alta(p)], `${nombreCompleto(p)} quedó inscrito en ${equipo.nombre}.`);
  }

  function fila(p, { nota = '', clase = '', acciones = [] } = {}) {
    const e = edad(p.fechaNacimiento);
    const datos = [e != null ? `${e} años` : '', esJugador(p) ? '' : 'Representante'].filter(Boolean).join(' · ');
    return el(
      'li',
      { class: `pt-fila ${clase}` },
      el('button', { type: 'button', class: 'pt-quien', 'aria-label': `Ver a ${nombreCompleto(p)}`, onclick: () => abrirJugador(p.id) },
        retratos.nodo(p, 'fila-foto'),
        el('div', {}, el('span', { class: 'codigo', text: p.codigo || 'Sin código' }), el('strong', { text: nombreCompleto(p) || '(sin nombre)' }), datos ? el('span', { class: 'pt-meta', text: datos }) : null, nota ? el('span', { class: 'pt-nota', text: nota }) : null)),
      acciones.length ? el('div', { class: 'usuario-acciones' }, acciones) : null,
    );
  }
  const boton = (text, clase, onclick) => el('button', { type: 'button', class: `btn ${clase} peq`, text, onclick });

  /* ---------- Buscar para inscribir ---------- */

  function pintarResultados() {
    const texto = buscar.value.trim();
    const lista = $('#pt-resultados');
    const ayuda = $('#pt-ayuda');
    ayuda.textContent = 'También puedes pegar una lista de códigos.';
    if (!texto) return lista.replaceChildren();

    const codigos = codigosEn(texto);
    if (codigos.length > 1) return pintarVarios(codigos);

    const t = normalizar(texto).replace(/\s+/g, ' ');
    const partes = t.split(' ');
    const encontrados = getJugadores()
      .filter((p) => {
        if (codigos[0] && p.codigo === codigos[0]) return true;
        const donde = normalizar(`${p.codigo ?? ''} ${p.nombres} ${p.apellidos} ${p.dui ?? ''}`);
        return partes.every((x) => donde.includes(x));
      })
      .sort((a, b) => Number(b.codigo === codigos[0]) - Number(a.codigo === codigos[0]) || Number(!!motivo(a)) - Number(!!motivo(b)) || porNombre(a, b)); // primero quienes pueden entrar
    ayuda.textContent = encontrados.length > VISIBLES ? `${encontrados.length} coincidencias: escribe un poco más para encontrarlo.` : encontrados.length ? '' : 'No hay ningún jugador con ese código o nombre. Si es nuevo, regístralo primero.';
    lista.replaceChildren(...encontrados.slice(0, VISIBLES).map((p) => {
      const no = motivo(p);
      return fila(p, { nota: no, acciones: no ? [] : [boton(estadoDe(p) === 'baja' ? 'Reinscribir' : 'Inscribir', 'primario', () => inscribir(p))] });
    }));
  }

  /** Lista pegada: se ve quién puede entrar, contando el cupo conforme se van sumando. */
  function pintarVarios(codigos) {
    let jugadores = getJugadores();
    const entran = [];
    const filas = codigos.map((c) => {
      const p = getJugadores().find((x) => x.codigo === c);
      if (!p) return el('li', { class: 'pt-fila' }, el('div', { class: 'pt-quien' }, el('div', {}, el('span', { class: 'codigo', text: c }), el('span', { class: 'pt-nota', text: 'Ese código no existe' }))));
      const no = motivo(p, jugadores);
      if (!no) {
        entran.push(p);
        jugadores = jugadores.map((x) => (x === p ? { ...p, equipo: equipo.nombre, estado: 'activo' } : x));
      }
      return fila(p, { nota: no });
    });
    $('#pt-ayuda').textContent = `${plural(codigos.length, 'código', 'códigos')} en la lista; ${entran.length === 1 ? 'puede entrar 1' : `pueden entrar ${entran.length}`}.`;
    const todos = entran.length && !sale ? el('li', {}, boton(`Inscribir a ${plural(entran.length, 'jugador', 'jugadores')}`, 'primario', () => mover(entran.map(alta), `${plural(entran.length, 'jugador inscrito', 'jugadores inscritos')} en ${equipo.nombre}.`))) : null;
    $('#pt-resultados').replaceChildren(...[todos, ...filas].filter(Boolean));
  }
  buscar.addEventListener('input', pintarResultados);
  // Pegar varios renglones en un campo de una línea los junta sin espacio: se separan aquí
  buscar.addEventListener('paste', (ev) => {
    const t = ev.clipboardData?.getData('text') ?? '';
    if (!/[\r\n]/.test(t)) return;
    ev.preventDefault();
    buscar.value = t.replace(/\s+/g, ' ').trim();
    pintarResultados();
  });

  /* ---------- Pantalla ---------- */

  function pintar() {
    const jugadores = getJugadores();
    const ajustes = getAjustes();
    sale = actual(sale);
    if (sale && !(estadoDe(sale) === 'activo' && mismoEquipo(sale.equipo, equipo.nombre))) sale = null;
    const n = ocupados(jugadores, equipo.nombre);
    $('#pt-titulo').textContent = equipo.nombre;
    $('#pt-cupo').textContent = `${n} de ${ajustes.cupo} jugadores inscritos`;
    $('#pt-cupo').classList.toggle('lleno', n >= ajustes.cupo);
    $('#pt-datos').textContent = [ajustes.categoria, equipo.telefono ? `Tel. ${equipo.telefono}` : ''].filter(Boolean).join(' · ');

    $('#pt-agregar').textContent = sale ? 'Hacer un cambio' : 'Inscribir jugadores';
    const cambio = $('#pt-cambio');
    cambio.hidden = !sale;
    if (sale) cambio.replaceChildren(el('span', { text: `Sale ${nombreCompleto(sale)}. Busca a quien entra en su lugar.` }), boton('Cancelar cambio', 'secundario', () => { sale = null; pintar(); }));
    pintarResultados();

    const activos = inscritos(jugadores, equipo.nombre).sort(porNombre);
    const bajas = jugadores.filter((p) => estadoDe(p) === 'baja' && mismoEquipo(p.equipo, equipo.nombre)).sort(porNombre);
    const [suyos, representantes] = [activos.filter(esJugador), activos.filter((p) => !esJugador(p))];
    $('#pt-vacio').hidden = suyos.length > 0;
    $('#pt-sin-rep').hidden = representantes.length > 0;
    $('#pt-sin-rep').textContent = equipo.representante ? `${equipo.representante}. No está inscrito en este equipo: búscalo abajo para agregarlo.` : 'Este equipo todavía no tiene representante.';
    const filaInscrito = (p) => fila(p, {
      clase: p === sale ? 'sale' : '',
      acciones: [
        esJugador(p) ? boton('Cambiar por otro', 'secundario', () => { sale = p; pintar(); $('#pt-agregar').scrollIntoView({ block: 'start' }); buscar.focus(); }) : null,
        boton('Dar de baja', 'texto peligro', () => {
          if (confirm(`¿Dar de baja a ${nombreCompleto(p)}?\nDeja libre su lugar y no podrá entrar a otro equipo, pero puede volver a este.`)) mover([baja(p)], `${nombreCompleto(p)} quedó de baja.`);
        }),
      ].filter(Boolean),
    });
    $('#pt-representantes').replaceChildren(...representantes.map(filaInscrito));
    $('#pt-inscritos').replaceChildren(...suyos.map(filaInscrito));
    $('#pt-sec-bajas').hidden = !bajas.length;
    $('#pt-bajas').replaceChildren(...bajas.map((p) => {
      const no = motivo(p);
      return fila(p, {
        clase: 'baja',
        nota: no,
        acciones: [
          no ? null : boton('Reinscribir', 'secundario', () => inscribir(p)),
          getUsuario().admin ? boton('Liberar', 'texto', () => {
            if (confirm(`¿Liberar a ${nombreCompleto(p)}?\nQueda sin equipo y podrá inscribirse en cualquiera.`)) mover([{ id: p.id, antes: p, equipo: '', estado: '' }], `${nombreCompleto(p)} quedó libre.`);
          }) : null,
        ].filter(Boolean),
      });
    }));
  }

  $('#pt-codigos').addEventListener('click', () => {
    const lista = inscritos(getJugadores(), equipo.nombre).filter(esJugador).sort(porNombre);
    if (!lista.length) return toast('Este equipo todavía no tiene jugadores inscritos.');
    compartir(`${equipo.nombre}\nCódigos de los jugadores:\n${lista.map((p) => `${p.codigo || 'sin código'}  ${nombreCompleto(p)}`).join('\n')}`, toast);
  });
  $('#pt-carnets').addEventListener('click', () => verCarnets(equipo.nombre));
  $('#pt-hoja').addEventListener('click', () => imprimirHoja(equipo.nombre));

  /** @param {object} e  equipo de la lista */
  function abrir(e) {
    equipo = e;
    sale = null;
    buscar.value = '';
    pintar();
    dlg.showModal();
  }
  /** Llegó un cambio (de esta u otra pantalla). `equipos`: la lista al día, por si le cambiaron el nombre. */
  function refrescar(equipos) {
    if (!dlg.open) return;
    equipo = equipos.find((e) => (equipo.id ? e.id === equipo.id : e.clave === equipo.clave)) ?? equipos.find((e) => e.clave === equipo.clave) ?? equipo;
    pintar();
  }
  return { abrir, refrescar };
}
