// Marca de legitimidad del carnet: seis letras que solo se pueden calcular con la clave secreta de la liga
// (ajustes/sello, que únicamente leen las cuentas con acceso). Salen del jugador y de lo que va impreso, así que
// una marca inventada, o copiada en el carnet de otra persona, no coincide.

import { huellaCarnet } from './reglas.js';

const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I, que se confunden

export function claveNueva() {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function calcular(clave, texto) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(clave), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const b = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(texto)));
  return [...b.slice(0, 6)].map((x) => LETRAS[x % 32]).join('');
}

/** Marca del carnet que se imprimiría hoy para ese jugador (o la de una versión anterior, por su huella). */
export const marcaDe = (clave, p, ajustes, huella = huellaCarnet(p, ajustes)) => calcular(clave, `${p.id}|${p.codigo}|${huella}`);

/**
 * @returns {Promise<'vigente'|'anterior'|'falso'|'sin-marca'>}  anterior: es legítimo, pero algo cambió después de imprimirlo
 */
export async function revisarMarca(clave, p, ajustes, leida) {
  const marca = String(leida || '').toUpperCase().trim();
  if (!marca) return 'sin-marca';
  if (marca === await marcaDe(clave, p, ajustes)) return 'vigente';
  for (const h of new Set([p.carnetDe, ...(p.carnetsHechos ?? [])])) if (h && marca === await marcaDe(clave, p, ajustes, h)) return 'anterior';
  return 'falso';
}

/** Lo que lleva el QR después de "?c=": QC017.7KM2PX -> { codigo, marca } */
export function leerEnlace(texto) {
  const [codigo = '', marca = ''] = String(texto || '').split('.');
  return { codigo, marca };
}
