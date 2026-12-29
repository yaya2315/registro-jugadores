// Menú de secciones: el punto que marca dónde se está, los números que se cuentan al aparecer y el paso de una
// sección a otra, que corre de lado como páginas contiguas. Con "reducir movimiento" activado, todo cambia sin correr.

import { $, $$ } from './util.js';

const CURVA = 'cubic-bezier(0.22, 1, 0.36, 1)';
const calma = matchMedia('(prefers-reduced-motion: reduce)');
const conMovimiento = () => !calma.matches && !document.hidden;

/** Cuenta desde lo que se ve (0 la primera vez) hasta `n`. */
export function contar(nodo, n) {
  if (nodo.dataset.n === String(n)) return;
  const primera = !('n' in nodo.dataset);
  const desde = Number(nodo.textContent) || 0;
  nodo.dataset.n = n;
  if (!conMovimiento()) { nodo.textContent = n; return; }
  const dura = primera ? 900 : 450;
  let inicio = null;
  const paso = (t) => {
    if (nodo.dataset.n !== String(n)) return; // ya va para otro número
    inicio ??= t;
    const p = Math.min(1, (t - inicio) / dura);
    nodo.textContent = Math.round(desde + (n - desde) * (1 - (1 - p) ** 3));
    if (p < 1) requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
  setTimeout(() => { if (nodo.dataset.n === String(n)) nodo.textContent = n; }, dura + 200); // por si la pantalla se apagó a la mitad
}

/**
 * @param {{alCambiar: (seccion: string) => void, puede?: () => boolean}} p
 *   alCambiar: muestra el contenido de esa sección (se llama justo en medio del cambio) · puede: false para no pasar de lado
 */
export function iniciarSecciones({ alCambiar, puede = () => true }) {
  const menu = $('#secciones');
  const punto = $('.indicador', menu);
  const contenido = $('#contenido');
  const botones = $$('button[data-ir]', menu);
  const orden = botones.map((b) => b.dataset.ir);
  let actual = orden[0];
  let paso = null; // el cambio de sección que se está viendo

  /* --- Punto --- */

  const lugarDe = (b) => { const r = $('span', b).getBoundingClientRect(); return r.left + r.width / 2 - punto.parentElement.getBoundingClientRect().left; };
  function moverPunto(animado) {
    const b = botones[orden.indexOf(actual)];
    if (!b.offsetWidth) return; // el menú todavía no se ve
    const hasta = lugarDe(b);
    const desde = new DOMMatrixReadOnly(getComputedStyle(punto).transform).m41; // donde va, aunque esté a medio camino
    for (const a of punto.getAnimations()) a.cancel();
    punto.style.transform = `translateX(${hasta}px)`;
    punto.classList.add('encendido');
    if (!animado || !conMovimiento() || Math.abs(hasta - desde) < 1) return;
    const estira = 1 + Math.abs(hasta - desde) / 34;
    punto.animate([
      { transform: `translateX(${desde}px) scaleX(1)`, easing: 'cubic-bezier(0.5, 0, 0.8, 0.6)' },
      { transform: `translateX(${desde + (hasta - desde) * 0.45}px) scaleX(${estira})`, offset: 0.35, easing: CURVA },
      { transform: `translateX(${hasta}px) scaleX(1)` },
    ], { duration: 460 });
  }
  new ResizeObserver(() => moverPunto(false)).observe(menu);
  document.fonts?.ready.then(() => moverPunto(false));

  /* --- Cambio de sección --- */

  function marcar() {
    for (const b of botones) if (b.dataset.ir === actual) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }

  function ir(seccion) {
    if (!orden.includes(seccion)) return;
    const arriba = () => { const y = menu.previousElementSibling.offsetHeight; if (scrollY > y) scrollTo(0, y); }; // la sección nueva empieza desde su principio
    if (seccion === actual) { arriba(); alCambiar(seccion); return; }
    const adelante = orden.indexOf(seccion) > orden.indexOf(actual);
    actual = seccion;
    marcar();
    moverPunto(true);
    const cambiar = () => { alCambiar(seccion); arriba(); };
    if (!conMovimiento()) return cambiar();
    document.documentElement.dataset.paso = adelante ? 'adelante' : 'atras';
    if (document.startViewTransition) {
      const t = document.startViewTransition(cambiar);
      paso = t;
      t.ready.catch(() => {}); // se tocó otra sección antes de terminar: la nueva ya está puesta
      t.finished.catch(() => {}).then(() => { if (paso === t) paso = null; });
      return;
    }
    cambiar();
    contenido.animate([{ transform: `translateX(${adelante ? 40 : -40}px)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: CURVA });
  }
  for (const b of botones) b.addEventListener('click', () => ir(b.dataset.ir));

  // Mientras corre el paso, el navegador le da los toques a la página y no al botón: se termina y se repite el toque ahí
  addEventListener('click', (ev) => {
    if (!paso || !ev.isTrusted || ev.target !== document.documentElement) return;
    const { clientX: x, clientY: y } = ev;
    const t = paso;
    t.skipTransition();
    t.finished.catch(() => {}).then(() => document.elementFromPoint(x, y)?.closest('button, a, input, select')?.click());
  }, true);

  // Con el dedo: deslizar hacia un lado pasa a la sección de al lado
  let toque = null;
  contenido.addEventListener('touchstart', (ev) => { toque = ev.touches.length === 1 ? { x: ev.touches[0].clientX, y: ev.touches[0].clientY, t: Date.now() } : null; }, { passive: true });
  contenido.addEventListener('touchend', (ev) => {
    if (!toque || !puede()) return;
    const [dx, dy] = [ev.changedTouches[0].clientX - toque.x, ev.changedTouches[0].clientY - toque.y];
    const orilla = toque.x < 24 || toque.x > innerWidth - 24; // ese gesto es del teléfono (atrás)
    if (!orilla && Math.abs(dx) > 64 && Math.abs(dx) > 2.2 * Math.abs(dy) && Date.now() - toque.t < 600) {
      const siguiente = orden[orden.indexOf(actual) + (dx < 0 ? 1 : -1)];
      if (siguiente) ir(siguiente);
    }
    toque = null;
  }, { passive: true });

  marcar();
  return { ir, actual: () => actual, ajustar: () => moverPunto(false) };
}
