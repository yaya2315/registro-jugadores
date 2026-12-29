// Bordes de una foto de papel: se dibuja una sobre una hoja, con esquinas conocidas, y se comprueba que se encuentren.
import assert from 'node:assert/strict';
import { buscarMarco, perspectiva } from '../js/marco-foto.js';

const W = 440, H = 451;
const cara = { x: 165, y: 160, w: 110, h: 110 };
/** `foto`: esquinas; `fondo` y `papel`: colores; `linea`: recuadro impreso alrededor. */
function escena({ foto: [x0, y0, x1, y1], fondo, papel, linea }) {
  const d = new Uint8ClampedArray(W * H * 4);
  const poner = (x, y, c) => { const i = (y * W + x) * 4; [d[i], d[i + 1], d[i + 2], d[i + 3]] = [...c, 255]; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = papel;
    if (linea && ((Math.abs(x - linea[0]) < 1 || Math.abs(x - linea[2]) < 1) && y >= linea[1] && y <= linea[3] || (Math.abs(y - linea[1]) < 1 || Math.abs(y - linea[3]) < 1) && x >= linea[0] && x <= linea[2])) c = [70, 70, 120];
    if (x >= x0 && x < x1 && y >= y0 && y < y1) {
      c = fondo;
      if (((x - 220) / 62) ** 2 + ((y - 205) / 85) ** 2 < 1) c = [190, 140, 110];
      else if (y > 280 && Math.abs(x - 220) < 40 + (y - 280)) c = [60, 70, 95];
    }
    const ruido = ((x * 7 + y * 13) % 5) - 2;
    poner(x, y, c.map((v) => v + ruido));
  }
  return d;
}
const casos = [
  { foto: [125, 100, 315, 340], fondo: [90, 140, 200], papel: [238, 230, 222] }, // fondo celeste
  { foto: [120, 95, 320, 345], fondo: [225, 232, 240], papel: [240, 228, 218], linea: [104, 88, 338, 356] }, // casi blanco y con recuadro impreso
  { foto: [130, 105, 310, 335], fondo: [100, 20, 20], papel: [120, 115, 110] }, // fondo rojo, con poca luz
];
for (const caso of casos) {
  const m = buscarMarco(escena(caso), W, H, cara);
  assert.ok(m, 'no se encontró la foto');
  const [x0, y0, x1, y1] = caso.foto;
  const bien = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  m.afinar().forEach((q, i) => assert.ok(Math.hypot(q.x - bien[i][0], q.y - bien[i][1]) < 6, `esquina ${i}: ${q.x.toFixed(1)}, ${q.y.toFixed(1)} y era ${bien[i]}`));
}
// Sin foto de papel (la cara directamente sobre un fondo parejo) no se inventa un borde
assert.equal(buscarMarco(escena({ foto: [0, 0, W, H], fondo: [200, 205, 210], papel: [0, 0, 0] }), W, H, cara), null);
// La perspectiva lleva cada esquina a su lugar
const f = perspectiva([{ x: 10, y: 5 }, { x: 110, y: 12 }, { x: 104, y: 160 }, { x: 3, y: 150 }], 100, 140);
for (const [e, s] of [[[0, 0], [10, 5]], [[100, 0], [110, 12]], [[100, 140], [104, 160]], [[0, 140], [3, 150]]]) f(...e).forEach((v, i) => assert.ok(Math.abs(v - s[i]) < 1e-6));
console.log('marco de la foto: todas las pruebas pasaron');
