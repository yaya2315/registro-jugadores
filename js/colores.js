// Colores de cada equipo (se usan en la lista de equipos y en la franja del carnet).

export const SIN_EQUIPO = { nombre: '', color1: '#10150e', color2: '#8f9688' };

const PRINCIPALES = ['#c62828', '#1565c0', '#f9c80e', '#2e7d32', '#111827', '#ffffff', '#6a1b9a', '#ef6c00', '#0e7490', '#7f1d1d', '#1b3a8a', '#7cb342'];
const SEGUNDOS = ['#ffffff', '#111827', '#f9c80e', '#c62828'];

export const colorValido = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ''));

/** Colores fijos para un equipo que todavía no los tiene elegidos: el mismo nombre da siempre los mismos. */
export function coloresPorDefecto(clave) {
  let h = 0;
  for (const c of String(clave)) h = (h * 31 + c.codePointAt(0)) >>> 0;
  const color1 = PRINCIPALES[h % PRINCIPALES.length];
  const segundos = SEGUNDOS.filter((c) => c !== color1);
  const color2 = segundos[(h >>> 6) % segundos.length];
  return { color1, color2 };
}

/** Descarta valores raros que pudieran venir de la base de datos. */
export const equipoSeguro = (e) => ({
  nombre: String(e?.nombre ?? ''),
  color1: colorValido(e?.color1) ? e.color1 : SIN_EQUIPO.color1,
  color2: colorValido(e?.color2) ? e.color2 : SIN_EQUIPO.color2,
});
