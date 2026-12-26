// OCR en el navegador con Tesseract.js (se descarga solo la primera vez que se usa).
// Las fotos no salen del dispositivo para ser leídas: el reconocimiento es local.
// Qué zonas leer y cómo prepararlas se decide en lectura.js.

const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

let cargaLib = null;
let worker = null;

function cargarLibreria() {
  if (window.Tesseract) return Promise.resolve();
  cargaLib ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = TESSERACT_URL;
    s.onload = resolve;
    s.onerror = () => {
      cargaLib = null;
      reject(new Error('No se pudo cargar el lector de texto. Revisa tu conexión a internet.'));
    };
    document.head.appendChild(s);
  });
  return cargaLib;
}

async function obtenerWorker() {
  if (worker) return worker;
  await cargarLibreria();
  worker = await window.Tesseract.createWorker('spa', 1);
  return worker;
}

/**
 * Lee una imagen ya preparada.
 * @param {HTMLCanvasElement} canvas
 * @param {{modo?: string, letras?: string}} opciones  modo: segmentación de Tesseract (3 automático,
 *   4 columna, 6 bloque, 11 texto suelto) · letras: únicos caracteres permitidos
 * @returns {Promise<{texto: string, lineas: object[]}>}
 */
export async function reconocer(canvas, { modo = '3', letras = '' } = {}) {
  const w = await obtenerWorker();
  await w.setParameters({ tessedit_char_whitelist: letras, tessedit_pageseg_mode: modo, user_defined_dpi: '300' });
  const { data } = await w.recognize(canvas);
  const lineas = (data.lines ?? []).map((l) => ({
    texto: l.text.trim(), ...l.bbox,
    palabras: l.words.map((p) => ({ t: p.text, conf: Math.round(p.confidence), ...p.bbox })),
  }));
  return { texto: data.text || '', lineas };
}
