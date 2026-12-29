// Escritor de PDF mínimo, sin dependencias: páginas con fotos JPEG, líneas y texto corto.
// Las medidas se dan en milímetros desde la esquina superior izquierda, así lo impreso sale a tamaño real.

const PT = 72 / 25.4; // puntos por milímetro
const n = (v) => (Math.round(v * 1000) / 1000).toString();

/** Texto para PDF en Latin-1 (tildes y ñ incluidas); lo que no exista ahí se cambia por "?". */
const literal = (t) =>
  '(' + [...String(t)].map((c) => {
    const k = c.codePointAt(0);
    if (k > 255) return '?';
    if (c === '(' || c === ')' || c === '\\') return '\\' + c;
    return k < 32 || k > 126 ? '\\' + k.toString(8).padStart(3, '0') : c;
  }).join('') + ')';

// Anchos de Helvetica (milésimas) de lo que se usa en renglones ajustados: mayúsculas, cifras y punto medio
const ANCHOS = Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c, i) => [c, [667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611][i]]));
/** Ancho de un texto con letra de tamaño 1. */
const anchoTexto = (t) => [...t].reduce((s, c) => s + (ANCHOS[c] ?? (/\d/.test(c) ? 556 : 278)), 0) / 1000;

/**
 * @param {{ancho: number, alto: number, imagenes?: {jpeg: Uint8Array, px: number, py: number, x: number, y: number, w: number, h: number}[],
 *          lineas?: [number, number, number, number][], textos?: {x: number, y: number, pt: number, texto: string, color?: number[], ancho?: number, angulo?: number}[]}[]} paginas
 *   textos: `color` RGB de 0 a 1 · `ancho` en mm al que se ajusta el renglón · `angulo` en grados
 * @returns {Blob}
 */
export function crearPdf(paginas, titulo = '') {
  const enc = new TextEncoder();
  const partes = [];
  const posiciones = [0];
  let largo = 0;
  const poner = (d) => { const b = typeof d === 'string' ? enc.encode(d) : d; partes.push(b); largo += b.length; };
  const objeto = (num, dic, flujo) => {
    posiciones[num] = largo;
    poner(`${num} 0 obj\n`);
    if (flujo) {
      poner(`<< ${dic} /Length ${flujo.length} >>\nstream\n`);
      poner(flujo);
      poner('\nendstream');
    } else poner(`<< ${dic} >>`);
    poner('\nendobj\n');
  };

  // 1 catálogo, 2 páginas, 3 letra, 4 información; después: página, contenido e imágenes de cada hoja
  let sig = 5;
  const yaEsta = new Map(); // jpeg -> número de objeto: el reverso, igual en todos los carnets, se guarda una vez
  const plan = paginas.map((p) => ({
    p, pagina: sig++, contenido: sig++,
    imgs: (p.imagenes ?? []).map((i) => {
      const nueva = !yaEsta.has(i.jpeg);
      if (nueva) yaEsta.set(i.jpeg, sig++);
      return { i, num: yaEsta.get(i.jpeg), nueva };
    }),
  }));

  poner('%PDF-1.4\n');
  poner(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  objeto(1, '/Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >>');
  objeto(2, `/Type /Pages /Count ${plan.length} /Kids [${plan.map((x) => `${x.pagina} 0 R`).join(' ')}]`);
  objeto(3, '/Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding');
  objeto(4, `/Title ${literal(titulo)} /Producer (Registro de jugadores)`);

  for (const { p, pagina, contenido, imgs } of plan) {
    const Y = (y) => p.alto - y;
    const ops = [
      ...imgs.map(({ i }, k) => `q ${n(i.w * PT)} 0 0 ${n(i.h * PT)} ${n(i.x * PT)} ${n(Y(i.y + i.h) * PT)} cm /I${k} Do Q`),
      '0.55 G 0.3 w',
      ...(p.lineas ?? []).map(([x1, y1, x2, y2]) => `${n(x1 * PT)} ${n(Y(y1) * PT)} m ${n(x2 * PT)} ${n(Y(y2) * PT)} l S`),
      ...(p.textos ?? []).map((t) => {
        const a = ((t.angulo ?? 0) * Math.PI) / 180;
        const estirar = t.ancho ? ((t.ancho * PT) / (anchoTexto(t.texto) * t.pt)) * 100 : 100;
        return `BT ${(t.color ?? [0.3, 0.3, 0.3]).map(n).join(' ')} rg /F1 ${n(t.pt)} Tf ${n(estirar)} Tz ${n(Math.cos(a))} ${n(Math.sin(a))} ${n(-Math.sin(a))} ${n(Math.cos(a))} ${n(t.x * PT)} ${n(Y(t.y) * PT)} Tm ${literal(t.texto)} Tj ET`;
      }),
    ].join('\n');
    objeto(
      pagina,
      `/Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(p.ancho * PT)} ${n(p.alto * PT)}] /Contents ${contenido} 0 R ` +
        `/Resources << /Font << /F1 3 0 R >> /XObject << ${imgs.map(({ num }, k) => `/I${k} ${num} 0 R`).join(' ')} >> >>`,
    );
    objeto(contenido, '', enc.encode(ops));
    for (const { i, num, nueva } of imgs) {
      if (!nueva) continue;
      objeto(num, `/Type /XObject /Subtype /Image /Width ${i.px} /Height ${i.py} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, i.jpeg);
    }
  }

  const inicioTabla = largo;
  poner(`xref\n0 ${sig}\n0000000000 65535 f \n`);
  for (let k = 1; k < sig; k++) poner(`${String(posiciones[k]).padStart(10, '0')} 00000 n \n`);
  poner(`trailer\n<< /Size ${sig} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${inicioTabla}\n%%EOF\n`);
  return new Blob(partes, { type: 'application/pdf' });
}
