// Ajustes del torneo: reglas (edad mínima y cupo) y lo que va impreso en el carnet. Los lee cualquiera con
// acceso; solo los cambia un administrador (lo exige firestore.rules).

import { $, $$, el } from './util.js';
import { AJUSTES, IMAGENES_AJUSTES, ajustesSeguros } from './reglas.js';
import { cargarCanvas } from './images.js';

const TITULOS = { logo1: 'Logo', logo2: 'Segundo logo', sello: 'Sello', firma: 'Firma de quien autoriza' };
const MAX_IMAGEN = 200_000; // letras; las cuatro juntas deben caber en un documento de Firestore (1 MB)

/** Imagen lista para guardar: pequeña y conservando la transparencia. */
async function prepararImagen(archivo) {
  for (const lado of [600, 420, 300, 200]) {
    const canvas = await cargarCanvas(archivo, lado);
    const url = canvas.toDataURL('image/webp', 0.9); // donde no hay WebP sale PNG
    if (url.length <= MAX_IMAGEN) return url;
  }
  throw new Error('La imagen es muy pesada');
}

export function iniciarTorneo({ api, toast, alCambiar }) {
  const dlg = $('#dlg-torneo');
  const form = $('#form-torneo');
  let actuales = ajustesSeguros(null);
  let imagenes = {};
  let detener = null;
  let guardando = false;

  function escuchar() {
    dejarDeEscuchar();
    detener = api.escucharAjustes(
      (d) => { actuales = ajustesSeguros(d); alCambiar(); },
      (e) => console.warn('Ajustes del torneo:', e.code || e), // reglas sin publicar: se usan los de siempre
    );
  }
  function dejarDeEscuchar() {
    detener?.();
    detener = null;
    actuales = ajustesSeguros(null);
  }

  function error(msg) {
    const e = $('#to-error');
    e.textContent = msg;
    e.hidden = !msg;
    if (msg) e.scrollIntoView({ block: 'nearest' });
  }

  function pintarImagenes() {
    $('#to-imagenes').replaceChildren(...IMAGENES_AJUSTES.map((k) => {
      const entrada = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
        const archivo = entrada.files[0];
        if (!archivo) return;
        try {
          imagenes[k] = await prepararImagen(archivo);
          error('');
          pintarImagenes();
        } catch (e) {
          console.error(e);
          error('No se pudo usar esa imagen. Prueba con otra en PNG o JPG.');
        }
      } });
      return el('div', { class: 'to-imagen' },
        el('div', { class: 'to-marco' }, imagenes[k] ? el('img', { src: imagenes[k], alt: TITULOS[k] }) : el('span', { text: 'Sin imagen' })),
        el('strong', { text: TITULOS[k] }),
        el('div', { class: 'usuario-acciones' },
          el('label', { class: 'btn secundario peq' }, imagenes[k] ? 'Cambiar' : 'Subir', entrada),
          imagenes[k] ? el('button', { type: 'button', class: 'btn texto peq peligro', text: 'Quitar', onclick: () => { imagenes[k] = ''; pintarImagenes(); } }) : null));
    }));
  }

  const textos = () => $$('input[name]', form);
  $('#btn-torneo').addEventListener('click', () => {
    error('');
    for (const c of textos()) c.value = actuales[c.name];
    imagenes = Object.fromEntries(IMAGENES_AJUSTES.map((k) => [k, actuales[k]]));
    pintarImagenes();
    dlg.showModal();
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (guardando) return;
    const nuevos = { ...AJUSTES, ...imagenes };
    for (const c of textos()) nuevos[c.name] = c.type === 'number' ? Number(c.value) : c.value.trim();
    if (!$('[name=edadMinima]', form).checkValidity()) return error('La edad mínima debe ser un número entre 0 y 99.');
    if (!$('[name=cupo]', form).checkValidity()) return error('Los jugadores por equipo deben ser un número entre 1 y 99.');
    guardando = true;
    $('#to-guardar').disabled = true;
    try {
      await api.guardarAjustes(nuevos, actuales);
      dlg.close();
      toast('Ajustes guardados.');
    } catch (e) {
      console.error(e);
      error(e.code === 'permission-denied' ? 'Firebase no dejó guardar: falta publicar las reglas nuevas (firestore.rules).' : 'No se pudo guardar. Revisa tu conexión.');
    } finally {
      guardando = false;
      $('#to-guardar').disabled = false;
    }
  });

  return { ajustes: () => actuales, escuchar, dejarDeEscuchar };
}
