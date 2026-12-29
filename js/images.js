// Utilidades de imagen: corrige orientación, reduce tamaño y recorta retratos.
// Las fotos se guardan comprimidas (JPEG) para caber en Firestore (máx. 1 MB por documento).

async function cargarBitmap(archivo) {
  try {
    return await createImageBitmap(archivo, { imageOrientation: 'from-image' });
  } catch {
    const url = URL.createObjectURL(archivo);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function dibujar(fuente, maxLado) {
  const w = fuente.width || fuente.naturalWidth;
  const h = fuente.height || fuente.naturalHeight;
  const escala = Math.min(1, maxLado / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * escala);
  canvas.height = Math.round(h * escala);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(fuente, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const aJpeg = (canvas, calidad) => canvas.toDataURL('image/jpeg', calidad);

/**
 * Foto de un documento lista para usar.
 * @returns {{dataUrl: string, grande: HTMLCanvasElement, colorCanvas: HTMLCanvasElement}}
 *   dataUrl: versión comprimida para guardar · grande: con todo el detalle, para leer el texto ·
 *   colorCanvas: a color y en buena resolución, para buscar el rostro.
 */
export async function procesarFoto(archivo) {
  const bmp = await cargarBitmap(archivo);
  const grande = dibujar(bmp, 3200);
  if (bmp.close) bmp.close();
  const colorCanvas = dibujar(grande, 1800);
  return { dataUrl: comprimir(colorCanvas), grande, colorCanvas };
}

/** Versión comprimida de un documento, la que se guarda. */
export const comprimir = (canvas) => aJpeg(dibujar(canvas, 1400), 0.74);

/** Canvas a color (máx. 1200 px) de una foto cualquiera, p. ej. un retrato tomado con la cámara. */
export async function cargarCanvas(archivo, maxLado = 1200) {
  const bmp = await cargarBitmap(archivo);
  const canvas = dibujar(bmp, maxLado);
  if (bmp.close) bmp.close();
  return canvas;
}

export const RETRATO_W = 360;
export const RETRATO_H = 480;

/** Recorta la caja {x, y, w, h} del canvas y la deja como retrato 3:4 en JPEG. */
export function recortarRetrato(canvas, caja) {
  const salida = document.createElement('canvas');
  salida.width = RETRATO_W;
  salida.height = RETRATO_H;
  const ctx = salida.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, RETRATO_W, RETRATO_H);
  ctx.drawImage(canvas, caja.x, caja.y, caja.w, caja.h, 0, 0, RETRATO_W, RETRATO_H);
  return aJpeg(salida, 0.78);
}

/** Retrato 3:4 recortado del centro (cuando no se encuentra un rostro). */
export function recorteCentrado(canvas) {
  const W = canvas.width, H = canvas.height;
  let w = W, h = (W * 4) / 3;
  if (h > H) { h = H; w = (H * 3) / 4; }
  return recortarRetrato(canvas, { x: (W - w) / 2, y: (H - h) / 2, w, h });
}

/** Luz y nitidez de la parte central de un retrato, sin contar el fondo transparente. */
export async function medirRetrato(dataUrl) {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const c = document.createElement('canvas');
  [c.width, c.height] = [180, 240];
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, 180, 240);
  const [x0, y0, w, h] = [40, 50, 100, 120]; // la cara, sin pelo ni ropa
  const { data } = ctx.getImageData(x0, y0, w, h);
  const gris = new Float32Array(w * h);
  let suma = 0, n = 0;
  for (let i = 0; i < gris.length; i++) {
    gris[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
    if (data[i * 4 + 3] > 200) { suma += gris[i]; n++; }
  }
  // Nitidez: cuánto sobresale cada punto de sus cuatro vecinos
  let borde = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (data[i * 4 + 3] > 200) borde += Math.abs(4 * gris[i] - gris[i - 1] - gris[i + 1] - gris[i - w] - gris[i + w]);
  }
  return { luz: n ? suma / n : 0, nitidez: n ? borde / n : 0 };
}

/** Problema de la foto del jugador, o '' si se ve bien. */
export async function notaRetrato(dataUrl) {
  const { luz, nitidez } = await medirRetrato(dataUrl);
  if (luz < 55) return 'La foto está muy oscura';
  if (luz > 225) return 'La foto tiene demasiada luz';
  return nitidez / luz < 0.0125 ? 'La foto se ve borrosa' : '';
}
