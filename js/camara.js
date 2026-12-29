// Cámara dentro de la app con un marco del tamaño del documento.
//
// La cámara normal del teléfono no deja dibujar nada encima, así que aquí se muestra el video de la cámara
// con el marco puesto. Al tomar la foto se guarda solo lo que está dentro del marco (con un pequeño margen):
// el documento sale grande, derecho y sin la mesa alrededor, que es como mejor se lee.
// Si el navegador no tiene cámara o no hay permiso, queda la cámara normal del teléfono.

import { $ } from './util.js';

const TARJETA = 85.6 / 54; // tamaño estándar de una tarjeta (ISO ID-1), el del DUI
const FICHA = 21.6 / 14; // media hoja carta, la ficha de inscripción
const MARGEN = 0.05; // lo que se guarda alrededor del marco, por si no quedó exacto
const TOMAS = 4; // fotos seguidas: se queda la más nítida

const ERRORES = {
  NotAllowedError: 'La app no tiene permiso para usar la cámara. Actívalo en los ajustes del navegador, o usa la cámara normal del teléfono.',
  NotFoundError: 'No se encontró ninguna cámara en este dispositivo.',
  NotReadableError: 'Otra aplicación está usando la cámara. Ciérrala e inténtalo de nuevo, o usa la cámara normal.',
};

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** Nitidez: cuánto cambia el brillo entre puntos vecinos. Solo sirve para comparar tomas del mismo encuadre. */
function nitidez(canvas) {
  const c = document.createElement('canvas');
  c.width = Math.min(900, canvas.width);
  c.height = Math.round((canvas.height * c.width) / canvas.width);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  let suma = 0;
  for (let i = 4 * c.width + 1; i < data.length - 4; i += 8) {
    const dx = data[i] - data[i + 4];
    const dy = data[i] - data[i - 4 * c.width];
    suma += dx * dx + dy * dy;
  }
  return suma;
}

export function iniciarCamara() {
  const dlg = $('#dlg-camara');
  const escena = $('.cam-escena', dlg);
  const video = $('video', dlg);
  const marco = $('.cam-marco', dlg);
  const btnFoto = $('#cam-foto');
  const btnLuz = $('#cam-luz');
  const btnGiro = $('#cam-giro');
  let flujo = null;
  let pedido = null; // { titulo, doc, lado, alTomar, camaraNormal }
  let vertical = false;
  let turno = 0; // cambia al cerrar: lo que estaba en camino ya no cuenta
  let tomando = false;

  /**
   * Coloca el video y el marco. El video se ve completo o a todo el ancho (lo que sobra arriba y abajo no
   * hace falta): se elige lo que deje más puntos de imagen dentro del marco.
   */
  function colocarMarco() {
    const [W, H, vw, vh] = [escena.clientWidth, escena.clientHeight, video.videoWidth, video.videoHeight];
    if (!dlg.open || !flujo || !vw || !W || !H) return;
    const forma = pedido.doc === 'ficha' ? FICHA : TARJETA;
    const p = vertical ? 1 / forma : forma;
    const opciones = [W / vw, Math.min(W / vw, H / vh)].map((e) => {
      const ancho = Math.min(Math.min(W, vw * e) * 0.92, Math.min(H, vh * e) * 0.9 * p);
      return { e, ancho, detalle: ancho / e };
    });
    const { e, ancho } = opciones[0].detalle >= opciones[1].detalle * 0.99 ? opciones[0] : opciones[1];
    const centrar = (nodo, w, h) => Object.assign(nodo.style, { left: `${(W - w) / 2}px`, top: `${(H - h) / 2}px`, width: `${w}px`, height: `${h}px` });
    centrar(video, vw * e, vh * e);
    centrar(marco, ancho, ancho / p);
    marco.hidden = false;
  }
  new ResizeObserver(colocarMarco).observe(escena);
  video.addEventListener('resize', colocarMarco); // al girar el teléfono cambia el tamaño del video

  function mensaje(texto) {
    $('#cam-error').hidden = !texto;
    $('#cam-error p').textContent = texto;
    dlg.classList.toggle('con-error', !!texto);
    btnFoto.disabled = true;
    if (texto) marco.hidden = true;
  }

  function apagar() {
    turno++;
    flujo?.getTracks().forEach((t) => t.stop());
    flujo = null;
    video.srcObject = null;
    btnFoto.disabled = true;
    btnLuz.hidden = true;
    marco.hidden = true;
  }

  async function encender() {
    apagar();
    mensaje('');
    const mio = turno;
    try {
      const nuevo = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
      });
      if (mio !== turno) return nuevo.getTracks().forEach((t) => t.stop()); // la cerraron mientras se pedía permiso
      flujo = nuevo;
      video.srcObject = nuevo;
      await video.play();
      if (mio !== turno) return;
      const pista = nuevo.getVideoTracks()[0];
      pista.addEventListener('ended', () => { if (mio === turno) { apagar(); mensaje('La cámara se detuvo. Cierra e inténtalo de nuevo.'); } });
      const puede = pista.getCapabilities?.() ?? {};
      if (puede.focusMode?.includes('continuous')) pista.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      btnLuz.hidden = !puede.torch;
      btnLuz.setAttribute('aria-pressed', 'false');
      colocarMarco();
      btnFoto.disabled = false;
    } catch (e) {
      if (mio !== turno) return;
      console.warn('Cámara:', e);
      apagar();
      mensaje(ERRORES[e.name] || 'No se pudo abrir la cámara. Usa la cámara normal del teléfono.');
    }
  }

  /** Lo que hay ahora dentro del marco, con todo el detalle del video. */
  function recorte() {
    const v = video.getBoundingClientRect();
    const r = marco.getBoundingClientRect();
    const e = v.width / video.videoWidth;
    const w = r.width / e;
    const h = r.height / e;
    const m = w * MARGEN;
    const x = Math.max(0, (r.left - v.left) / e - m);
    const y = Math.max(0, (r.top - v.top) / e - m);
    const c = document.createElement('canvas');
    c.width = Math.round(Math.min(video.videoWidth - x, w + 2 * m));
    c.height = Math.round(Math.min(video.videoHeight - y, h + 2 * m));
    c.getContext('2d').drawImage(video, x, y, c.width, c.height, 0, 0, c.width, c.height);
    return c;
  }

  btnFoto.addEventListener('click', async () => {
    if (tomando || !flujo) return;
    tomando = true;
    btnFoto.disabled = true;
    const mio = turno;
    try {
      let mejor = null;
      for (let i = 0; i < TOMAS; i++) {
        if (i) await espera(80);
        if (mio !== turno) return; // la cerraron
        const c = recorte();
        const n = nitidez(c);
        if (!mejor || n > mejor.n) mejor = { c, n };
      }
      video.pause(); // la imagen queda quieta: se nota que ya se tomó
      const blob = await new Promise((r) => mejor.c.toBlob(r, 'image/jpeg', 0.95));
      if (mio !== turno) return;
      if (!blob) throw new Error('sin imagen');
      const { alTomar } = pedido;
      dlg.close();
      alTomar(new File([blob], 'documento.jpg', { type: 'image/jpeg' }));
    } catch (e) {
      console.error('Foto:', e);
      apagar();
      mensaje('No se pudo tomar la foto. Usa la cámara normal del teléfono.');
    } finally {
      tomando = false;
    }
  });

  btnLuz.addEventListener('click', async () => {
    const si = btnLuz.getAttribute('aria-pressed') !== 'true';
    try {
      await flujo?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: si }] });
      btnLuz.setAttribute('aria-pressed', String(si));
    } catch {
      btnLuz.hidden = true;
    }
  });

  btnGiro.addEventListener('click', () => {
    vertical = !vertical;
    btnGiro.textContent = vertical ? 'Horizontal' : 'Vertical';
    colocarMarco();
  });

  $('#cam-normal').addEventListener('click', () => {
    const { camaraNormal } = pedido;
    dlg.close();
    camaraNormal();
  });

  dlg.addEventListener('close', apagar);
  // Al salir de la app el teléfono corta la cámara: se vuelve a encender al regresar
  document.addEventListener('visibilitychange', () => {
    if (!dlg.open || tomando) return;
    if (document.hidden) apagar();
    else encender();
  });

  /**
   * Abre la cámara con el marco.
   * @param {{titulo: string, doc: string, lado: string, alTomar: (f: File) => void, camaraNormal: () => void}} p
   */
  return function tomarDocumento(p) {
    if (!navigator.mediaDevices?.getUserMedia) return p.camaraNormal();
    pedido = p;
    $('#cam-titulo').textContent = p.titulo;
    // La silueta de la foto muestra cómo va el DUI. Un carnet puede tener cualquier diseño, y ser vertical
    marco.classList.toggle('con-silueta', p.doc === 'dui' && p.lado === 'frente');
    btnGiro.hidden = p.doc !== 'carnet';
    vertical = false;
    btnGiro.textContent = 'Vertical';
    dlg.showModal();
    encender();
  };
}
