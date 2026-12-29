// Historial: quién agregó, cambió o borró jugadores, equipos y usuarios, cuándo y qué cambió.
//
// Cada registro se escribe junto con el cambio (misma transacción). Las reglas de Firestore exigen que
// lleve el correo de quien está conectado y la hora del servidor, y no dejan editarlo ni borrarlo.

import { $, el, fechaHora, fechaLegible } from './util.js';
import { normalizar } from './parser.js';
import { ESTADOS, estadoDe } from './reglas.js';

const CAMPOS = {
  nombres: 'Nombres', apellidos: 'Apellidos', dui: 'DUI', carnet: 'Carnet', fechaNacimiento: 'Nacimiento', equipo: 'Equipo',
  codigo: 'Código', inscripcion: 'N.º de inscripción', funcion: 'Tipo', posicion: 'Posición', camiseta: 'N.º de camiseta', telefono: 'Teléfono', notas: 'Notas',
};
const FOTOS = { retrato: 'Foto del jugador', ficha_frente: 'Foto de la ficha', dui_frente: 'Foto DUI frente', dui_reverso: 'Foto DUI reverso', carnet_frente: 'Foto carnet frente', carnet_reverso: 'Foto carnet reverso' };

const corto = (v) => String(v ?? '').slice(0, 300);

/**
 * Qué cambió en un jugador. Las fotos solo se mencionan: no se copian al historial.
 * @returns {{campo: string, antes: string, despues: string}[]}
 */
export function compararJugador(antes, despues, fotos = {}) {
  const a = { ...antes };
  if (antes && !a.dui && !a.carnet && a.numero) a[a.tipo === 'DUI' ? 'dui' : 'carnet'] = a.numero; // formato anterior
  const cambios = [];
  for (const [k, campo] of Object.entries(CAMPOS)) {
    const ver = (v) => corto(k === 'fechaNacimiento' ? fechaLegible(v) : v);
    if (despues && !(k in despues)) continue;
    const [x, y] = [ver(a[k]), ver(despues?.[k])];
    if (x !== y) cambios.push({ campo, antes: x, despues: y });
  }
  for (const [k, campo] of Object.entries(FOTOS)) if (k in fotos) cambios.push({ campo, antes: '', despues: fotos[k] ? 'agregada o cambiada' : 'quitada' });
  return cambios;
}

/** Alta, baja o liberación de un jugador, para el historial. */
export function compararEstado(antes, despues) {
  const cambios = [];
  const [x, y] = [ESTADOS[estadoDe(antes)], ESTADOS[estadoDe(despues)]];
  if (x !== y) cambios.push({ campo: 'Estado', antes: x, despues: y });
  if ((antes?.equipo || '') !== (despues.equipo || '')) cambios.push({ campo: 'Equipo', antes: corto(antes?.equipo), despues: corto(despues.equipo) });
  return cambios;
}

const AJUSTE = {
  torneo: 'Torneo', deporte: 'Deporte', categoria: 'Categoría', lugar: 'Lugar', temporada: 'Temporada', autoriza: 'Autoriza', edadMinima: 'Edad mínima',
  cupo: 'Jugadores por equipo', logo1: 'Logo 1', logo2: 'Logo 2', sello: 'Sello', firma: 'Firma',
};
export function compararAjustes(antes, despues) {
  return Object.entries(AJUSTE).filter(([k]) => (antes?.[k] ?? '') !== (despues[k] ?? '')).map(([k, campo]) =>
    (/^(logo|sello|firma)/.test(k) ? { campo, antes: '', despues: despues[k] ? 'imagen cambiada' : 'quitado' } : { campo, antes: corto(antes?.[k]), despues: corto(despues[k]) }));
}

export const rol = (admin) => (admin ? 'Administrador' : 'Usuario');

export function compararEquipo(antes, despues, jugadores = 0) {
  const cambios = [];
  for (const [k, campo] of [['nombre', 'Nombre'], ['numero', 'Número'], ['categoria', 'Categoría'], ['representante', 'Representante'], ['telefono', 'Teléfono'], ['color1', 'Color principal'], ['color2', 'Segundo color']]) {
    const [x, y] = [corto(antes?.[k]), corto(despues?.[k])];
    if (x !== y) cambios.push({ campo, antes: x, despues: y });
  }
  if (jugadores) cambios.push({ campo: 'Jugadores actualizados', antes: '', despues: String(jugadores) });
  return cambios;
}

/* ---------- Pantalla ---------- */

const FRASE = {
  jugador: { crear: 'agregó al jugador', editar: 'cambió al jugador', eliminar: 'borró al jugador' },
  usuario: { crear: 'dio acceso a', editar: 'cambió el rol de', eliminar: 'quitó el acceso a' },
  torneo: { crear: 'inició', editar: 'cambió', eliminar: 'borró' },
  equipo: { crear: 'creó el equipo', editar: 'cambió el equipo', eliminar: 'borró el equipo' },
};

export function iniciarHistorial({ api }) {
  const dlg = $('#dlg-historial');
  let asientos = [];
  let cursor = null;
  let objetivo = null; // jugador del que se ven los cambios, o null para todo
  let turno = 0;

  const fila = (a) =>
    el(
      'li',
      { class: `hist hist-${a.accion}` },
      el('p', { class: 'hist-que' }, el('strong', { text: a.correo || 'Alguien' }), ` ${a.objetivoId === 'importacion' ? 'agregó' : FRASE[a.tipo]?.[a.accion] ?? 'hizo un cambio en'} `, el('strong', { text: a.nombre || '(sin nombre)' })),
      el('p', { class: 'hist-cuando', text: a.cuando ? fechaHora(a.cuando) : 'Ahora mismo' }),
      a.cambios?.length
        ? el('ul', { class: 'hist-cambios' }, a.cambios.map((c) => el('li', {}, el('span', { text: `${c.campo}: ` }), c.antes ? el('s', { text: c.antes }) : null, c.antes ? ' → ' : null, el('span', { class: 'hist-nuevo', text: c.despues || 'vacío' }))))
        : null,
    );

  function pintar() {
    const tipo = $('#hi-tipo').value;
    const texto = normalizar($('#hi-buscar').value.trim());
    const vistos = asientos.filter((a) => (!tipo || a.tipo === tipo) && (!texto || normalizar([a.correo, a.nombre, ...(a.cambios ?? []).flatMap((c) => [c.antes, c.despues])].join(' ')).includes(texto)));
    $('#hi-lista').replaceChildren(...vistos.map(fila));
    $('#hi-mas').hidden = !cursor;
    const vacio = $('#hi-vacio');
    vacio.hidden = vistos.length > 0;
    vacio.textContent = asientos.length ? 'Nada coincide con lo que buscas en lo cargado hasta ahora.' : 'Todavía no hay cambios registrados. Se empiezan a guardar desde hoy.';
  }

  async function cargar(desde = null) {
    const mio = ++turno;
    $('#hi-mas').disabled = true;
    try {
      const r = await api.leerHistorial({ objetivoId: objetivo?.id, desde });
      if (mio !== turno) return;
      asientos = desde ? [...asientos, ...r.asientos] : r.asientos;
      cursor = r.cursor;
      pintar();
    } catch (e) {
      if (mio !== turno) return;
      console.error(e);
      const vacio = $('#hi-vacio');
      vacio.hidden = false;
      vacio.textContent = e.code === 'permission-denied' ? 'Falta publicar las reglas nuevas de Firebase (firestore.rules) para usar el historial.' : 'No se pudo leer el historial. Revisa tu conexión.';
    } finally {
      $('#hi-mas').disabled = false;
    }
  }

  /** Hubo un cambio mientras el historial está abierto: agrega arriba lo nuevo sin mover lo ya cargado. */
  let espera;
  function refrescar() {
    if (!dlg.open) return;
    clearTimeout(espera);
    espera = setTimeout(async () => {
      const mio = turno;
      try {
        const r = await api.leerHistorial({ objetivoId: objetivo?.id });
        if (!dlg.open || mio !== turno) return;
        const ya = new Set(asientos.map((a) => a.id));
        const nuevos = r.asientos.filter((a) => !ya.has(a.id));
        if (!nuevos.length) return;
        if (nuevos.length === r.asientos.length) cursor = r.cursor; // nada en común con lo que había: se empieza de nuevo
        asientos = nuevos.length === r.asientos.length ? r.asientos : [...nuevos, ...asientos];
        pintar();
      } catch (e) {
        console.warn('Historial:', e.code || e);
      }
    }, 400);
  }

  /** @param {{id: string, nombre: string}|null} [de]  jugador, o null para ver todo */
  function abrir(de = null) {
    objetivo = de;
    asientos = [];
    cursor = null;
    $('#hi-titulo').textContent = de ? `Cambios de ${de.nombre}` : 'Historial de cambios';
    $('#hi-filtros').hidden = !!de;
    $('#hi-tipo').value = '';
    $('#hi-buscar').value = '';
    $('#hi-lista').replaceChildren();
    $('#hi-mas').hidden = true;
    $('#hi-vacio').hidden = false;
    $('#hi-vacio').textContent = 'Cargando…';
    dlg.showModal();
    cargar();
  }

  $('#btn-historial').addEventListener('click', () => abrir());
  $('#hi-mas').addEventListener('click', () => cargar(cursor));
  $('#hi-tipo').addEventListener('change', pintar);
  $('#hi-buscar').addEventListener('input', pintar);
  return { abrir, refrescar };
}
