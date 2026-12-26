// Botón "atrás" del teléfono o del navegador: cierra la ventana que está encima en vez de sacar de la app.
//
// Mientras hay una ventana abierta se deja una entrada extra en el historial del navegador. "Atrás" la
// consume, y aquí se decide qué hacer. `alRetroceder(ventana)` devuelve true si la ventana no debe cerrarse.

export function iniciarNavegacion({ alRetroceder }) {
  const pila = []; // ventanas abiertas, la última es la de encima
  let ignorar = false;

  const hayGuardia = () => !!history.state?.guardia;
  function sincronizar() {
    if (ignorar) return; // ya se está retrocediendo: hacerlo dos veces sacaría de la app
    if (pila.length && !hayGuardia()) history.pushState({ guardia: true }, '');
    else if (!pila.length && hayGuardia()) {
      ignorar = true; // se cerró con sus botones: se quita la entrada que sobra
      history.back();
    }
  }

  const observador = new MutationObserver((cambios) => {
    for (const { target: d } of cambios) {
      const i = pila.indexOf(d);
      if (d.open && i < 0) pila.push(d);
      else if (!d.open && i >= 0) pila.splice(i, 1);
    }
    // En el siguiente turno: al pasar de una ventana a otra (ficha -> editar) no se toca el historial
    setTimeout(sincronizar, 0);
  });
  for (const d of document.querySelectorAll('dialog')) observador.observe(d, { attributes: true, attributeFilter: ['open'] });

  window.addEventListener('popstate', () => {
    if (ignorar) {
      ignorar = false;
      sincronizar(); // por si mientras tanto se abrió otra ventana
      return;
    }
    const encima = pila.at(-1);
    if (!encima) {
      history.back(); // entrada que quedó de antes de recargar: no hay nada que cerrar, se sigue hacia atrás
      return;
    }
    if (!alRetroceder(encima)) encima.close();
    setTimeout(sincronizar, 0);
  });
}
