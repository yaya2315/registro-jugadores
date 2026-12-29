// Fotos de fichas en lote: de cada una se lee el número de inscripción y el DUI, se busca de qué jugador es
// y se saca su foto. Nada se guarda hasta que la persona lo revisa. Solo administradores.

import { $, el, datosDe, nombreCompleto, plural, versionFoto } from './util.js';
import { comprimir, notaRetrato, procesarFoto } from './images.js';
import { girar, leerDocumento } from './lectura.js';
import { extraerRostro } from './rostro.js';
import { datosFicha } from './ficha.js';
import { identificar } from './manuscrita.js';
import { leerCodigo, tieneFoto } from './reglas.js';
import { claveDocumento } from './parser.js';

const MAXIMO = 40;

/**
 * De quién es una ficha según lo leído. Solo se da por segura si nada se contradice.
 * @returns {{jugador: object|null, seguro: boolean, motivo: string}}
 */
export function buscarDueno({ dui, inscripcion, dudosos = [] }, jugadores) {
  const kd = claveDocumento('dui', dui);
  const porDui = kd ? jugadores.find((p) => claveDocumento('dui', p.dui) === kd) : null;
  const n = String(inscripcion || '').replace(/^0+/, '');
  const porNumero = n ? jugadores.filter((p) => String(p.inscripcion || '').replace(/^0+/, '') === n) : [];
  if (porDui && porNumero.length && !porNumero.includes(porDui)) return { jugador: null, seguro: false, motivo: `El DUI es de ${nombreCompleto(porDui)} y el número ${inscripcion} es de ${nombreCompleto(porNumero[0])}` };
  if (porDui) return { jugador: porDui, seguro: true, motivo: porNumero.length ? 'Coinciden el DUI y el número de inscripción' : 'Coincide el DUI' };
  if (porNumero.length === 1) return { jugador: porNumero[0], seguro: !dudosos.includes('inscripcion') && !kd, motivo: kd ? `Coincide el número ${inscripcion}, pero el DUI leído es otro` : `Coincide el número ${inscripcion}` };
  return { jugador: null, seguro: false, motivo: porNumero.length ? `Hay ${porNumero.length} jugadores con el número ${inscripcion}` : inscripcion || dui ? `Nadie tiene ${[inscripcion && `el número ${inscripcion}`, dui && `el DUI ${dui}`].filter(Boolean).join(' ni ')}` : 'No se pudo leer el número ni el DUI' };
}

export function iniciarLote({ api, getUsuario, getJugadores, toast }) {
  const dlg = $('#dlg-lote');
  const estado = $('#lo-estado');
  const boton = $('#lo-guardar');
  let fichas = []; // { nombre, ficha, retrato, nota, jugador, motivo, usar }
  let ocupado = false;
  let turno = 0;

  const decir = (t) => { estado.hidden = !t; estado.textContent = t; };
  const listas = () => fichas.filter((f) => f.usar && f.jugador && f.retrato);

  function actualizarBoton() {
    const n = listas().length;
    boton.disabled = ocupado || !n;
    boton.textContent = n ? `Guardar ${plural(n, 'foto', 'fotos')}` : 'Guardar';
  }

  function fila(f) {
    const codigo = el('input', { value: f.jugador?.codigo ?? '', placeholder: 'QC017', autocapitalize: 'characters', autocomplete: 'off', onchange: () => {
      const c = leerCodigo(codigo.value);
      f.jugador = getJugadores().find((p) => p.codigo === c) ?? null;
      f.motivo = f.jugador ? 'Elegido a mano' : codigo.value.trim() ? 'Ese código no existe' : 'Falta el código';
      f.usar = !!f.jugador;
      pintar();
    } });
    const p = f.jugador;
    const repetido = p && fichas.some((x) => x !== f && x.usar && x.jugador?.id === p.id);
    const notas = [f.motivo, !f.retrato && 'No se encontró la foto en la ficha', f.nota, p && tieneFoto(p) && 'Ya tiene foto: se reemplaza', repetido && 'Hay otra ficha para este mismo jugador'].filter(Boolean);
    return el('li', { class: `pt-fila lo-fila ${p && f.retrato ? '' : 'baja'}` },
      el('div', { class: 'lo-fotos' }, el('div', { class: 'fila-foto' }, f.retrato ? el('img', { src: f.retrato, alt: 'Foto sacada de la ficha' }) : null), el('img', { class: 'lo-ficha', src: f.ficha, alt: `Ficha ${f.nombre}` })),
      el('div', { class: 'lo-datos' },
        el('strong', { text: p ? nombreCompleto(p) : 'Sin jugador' }), notas.map((t) => el('span', { class: 'pt-meta', text: t })),
        el('label', { class: 'campo' }, el('span', { text: 'Código del jugador' }), codigo),
        p && f.retrato ? el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: f.usar, onchange: (ev) => { f.usar = ev.target.checked; actualizarBoton(); } }), el('span', { text: 'Guardar esta foto' })) : null));
  }
  function pintar() {
    // Primero las que necesitan atención
    $('#lo-lista').replaceChildren(...[...fichas].sort((a, b) => Number(a.usar) - Number(b.usar)).map(fila));
    actualizarBoton();
  }

  $('#lo-archivos').addEventListener('change', async (ev) => {
    let archivos = [...ev.target.files];
    ev.target.value = '';
    if (!archivos.length || ocupado) return;
    if (archivos.length > MAXIMO) { toast(`Se leerán las primeras ${MAXIMO}. Sube las demás después.`, true); archivos = archivos.slice(0, MAXIMO); }
    ocupado = true;
    fichas = [];
    pintar();
    const mio = ++turno;
    let malas = 0;
    for (const [i, archivo] of archivos.entries()) {
      decir(`Leyendo ficha ${i + 1} de ${archivos.length}… puedes dejar la app abierta mientras tanto.`);
      try {
        const proc = await procesarFoto(archivo);
        const r = await leerDocumento(proc, 'ficha', 'frente');
        const derecha = r.giro ? girar(proc.colorCanvas, r.giro) : proc.colorCanvas;
        const retrato = await extraerRostro(derecha, { rostro: r.rostro, grande: r.giro ? girar(proc.grande, r.giro) : proc.grande });
        if (mio !== turno) return;
        let leido = datosFicha(r.lectura);
        let d = buscarDueno(leido, getJugadores());
        if (!d.seguro && getJugadores().length) {
          // Ni el número ni el DUI bastaron: se lee la letra a mano
          const mano = await identificar(r.lectura, getJugadores()).catch((e) => { console.warn('Letra a mano:', e); return null; });
          if (mano?.dui) { leido = { ...leido, dui: mano.dui }; d = buscarDueno(leido, getJugadores()); }
          if (!d.jugador && mano?.jugador) d = { jugador: mano.jugador, seguro: false, motivo: 'Se parece por el nombre escrito a mano: compáralo' };
        }
        fichas.push({ nombre: archivo.name, ficha: comprimir(derecha), retrato, nota: retrato ? await notaRetrato(retrato) : '', inscripcion: leido.dudosos.includes('inscripcion') ? '' : leido.inscripcion, jugador: d.jugador, motivo: d.motivo, usar: d.seguro && !!retrato && !tieneFoto(d.jugador) });
        pintar();
      } catch (e) {
        console.error(e);
        malas++;
      }
      if (mio !== turno) return;
    }
    ocupado = false;
    const n = fichas.filter((f) => f.usar).length;
    decir(`${plural(fichas.length, 'ficha leída', 'fichas leídas')}: ${n} con su jugador y ${fichas.length - n} por revisar.${malas ? ` ${plural(malas, 'archivo no se pudo abrir', 'archivos no se pudieron abrir')}.` : ''} Compara cada foto con el nombre antes de guardar.`);
    actualizarBoton();
  });

  boton.addEventListener('click', async () => {
    const lista = listas();
    if (ocupado || !lista.length) return;
    ocupado = true;
    actualizarBoton();
    let n = 0;
    try {
      for (const f of lista) {
        decir(`Guardando… ${n + 1} de ${lista.length}`);
        const p = getJugadores().find((x) => x.id === f.jugador.id);
        if (!p) throw new Error('El jugador ya no existe');
        const datos = datosDe(p);
        await api.guardar({ id: p.id, datos: { ...datos, inscripcion: datos.inscripcion || f.inscripcion, fotoV: versionFoto(), fotoNota: f.nota }, fotos: { retrato: f.retrato, ficha_frente: f.ficha }, usuario: getUsuario().email });
        fichas.splice(fichas.indexOf(f), 1);
        n++;
      }
      decir(`${plural(n, 'foto guardada', 'fotos guardadas')}.${fichas.length ? ` ${fichas.length === 1 ? 'Queda 1 ficha' : `Quedan ${fichas.length} fichas`} sin guardar.` : ''}`);
    } catch (e) {
      console.error(e);
      decir(`${plural(n, 'foto guardada', 'fotos guardadas')}. Las demás no se pudieron guardar: revisa tu conexión y vuelve a pulsar Guardar.`);
    } finally {
      ocupado = false;
      pintar();
    }
  });

  $('#btn-lote').addEventListener('click', () => { if (!fichas.length) decir(''); pintar(); dlg.showModal(); });
  dlg.addEventListener('close', () => { if (!ocupado || !fichas.some((f) => f.usar)) return; toast('Las fichas se siguen leyendo. Vuelve a «Subir fichas en lote» para revisarlas.'); });
}
