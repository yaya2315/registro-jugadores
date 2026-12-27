// Pantalla de acceso: correo y contraseña, crear o recuperar la contraseña, o Google.

import { $ } from './util.js';

const CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const MENSAJES = {
  'auth/unauthorized-domain': 'Este dominio no está autorizado en Firebase (Authentication > Configuración > Dominios autorizados).',
  'auth/popup-blocked': 'El navegador bloqueó la ventana de Google. Permite las ventanas emergentes e inténtalo de nuevo.',
  'auth/operation-not-allowed': 'Falta activar «Correo electrónico/contraseña» en Firebase (Authentication > Método de acceso).',
  'auth/too-many-requests': 'Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.',
  'auth/network-request-failed': 'No hay conexión. Revisa tu internet e inténtalo de nuevo.',
  'auth/user-disabled': 'Esta cuenta está desactivada.',
};
const INCORRECTA = ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-login-credentials'];

export function iniciarAcceso({ api }) {
  const form = $('#form-login');
  const correo = $('#l-correo');
  const clave = $('#l-clave');
  const ojo = $('#btn-ojo');
  const botones = [$('#btn-entrar'), $('#btn-clave'), $('#btn-login')];

  function mensaje(texto, esError = true) {
    const m = $('#login-msg');
    m.textContent = texto || '';
    m.className = `aviso ${esError ? 'error' : 'info'}`;
    m.hidden = !texto;
  }

  /** Muestra u oculta lo escrito en la contraseña, sin mover el cursor. */
  function verClave(si) {
    const { selectionStart: a, selectionEnd: b } = clave;
    clave.type = si ? 'text' : 'password';
    if (document.activeElement === clave) clave.setSelectionRange(a, b);
    ojo.setAttribute('aria-pressed', String(si));
    ojo.title = si ? 'Ocultar contraseña' : 'Mostrar contraseña';
  }
  ojo.addEventListener('pointerdown', (ev) => ev.preventDefault()); // que no se cierre el teclado del teléfono
  ojo.addEventListener('mousedown', (ev) => ev.preventDefault());
  ojo.addEventListener('click', () => verClave(clave.type === 'password'));

  async function intentar(fn, porDefecto) {
    mensaje('');
    for (const b of botones) b.disabled = true;
    try {
      await fn();
    } catch (e) {
      if (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') return;
      console.error(e);
      mensaje(INCORRECTA.includes(e.code) ? 'Correo o contraseña incorrectos. Si es tu primera vez, toca «Crear mi contraseña».' : MENSAJES[e.code] || porDefecto);
    } finally {
      for (const b of botones) b.disabled = false;
    }
  }

  const leerCorreo = () => {
    const c = correo.value.trim().toLowerCase();
    if (CORREO.test(c)) return c;
    mensaje('Escribe tu correo completo.');
    correo.focus();
    return '';
  };

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const c = leerCorreo();
    if (!c) return;
    if (!clave.value) { mensaje('Escribe tu contraseña. Si todavía no tienes, toca «Crear mi contraseña».'); return; }
    verClave(false); // oculta otra vez: así no queda a la vista
    intentar(async () => {
      await api.entrarConClave(c, clave.value);
      clave.value = '';
    }, 'No se pudo entrar. Inténtalo de nuevo.');
  });

  $('#btn-clave').addEventListener('click', () => {
    const c = leerCorreo();
    if (!c) return;
    intentar(async () => {
      await api.pedirClave(c);
      mensaje(`Te enviamos un correo a ${c}. Ábrelo, toca el enlace y elige tu contraseña. Después vuelve aquí y entra. Si no lo ves, revisa el correo no deseado.`, false);
    }, 'No se pudo enviar el correo. Inténtalo de nuevo.');
  });

  $('#btn-login').addEventListener('click', () => intentar(() => api.iniciarSesion(), 'No se pudo entrar con Google. Inténtalo de nuevo.'));

  return { mensaje };
}
