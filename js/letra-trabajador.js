// Lector de letra a mano, en un hilo aparte para no congelar la pantalla. El modelo (TrOCR, unos 75 MB) se
// descarga una vez y queda guardado en el dispositivo. Las imágenes no salen de aquí.

import * as ort from 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.mjs';
import { buscar, crearArbol, crearPartidor, gramaticaDui, gramaticaEdad, gramaticaFecha, gramaticaLista, gramaticaNombre, trozosDeNumeros } from './letra.js';

ort.env.wasm.numThreads = 1; // GitHub Pages no permite varios hilos
ort.env.logLevel = 'error';

const MODELO = 'https://huggingface.co/Xenova/trocr-small-handwritten/resolve/main/';
const ARCHIVOS = [['onnx/encoder_model_quantized.onnx', 23.1e6], ['onnx/decoder_model_merged_quantized.onnx', 40.5e6], ['tokenizer.json', 3e6]];
const TOTAL = ARCHIVOS.reduce((s, [, n]) => s + n, 0);

async function bajar() {
  const guardado = await caches.open('letra-v1').catch(() => null);
  let hecho = 0;
  return Promise.all(ARCHIVOS.map(async ([ruta]) => {
    const url = MODELO + ruta;
    const previo = await guardado?.match(url);
    if (previo) return new Uint8Array(await previo.arrayBuffer());
    const r = await fetch(url);
    if (!r.ok) throw new Error(`No se pudo descargar ${ruta}`);
    const partes = [];
    const lector = r.body.getReader();
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      partes.push(value);
      hecho += value.length;
      postMessage({ bajando: Math.min(1, hecho / TOTAL) });
    }
    const todo = new Blob(partes);
    await guardado?.put(url, new Response(todo)).catch(() => {}); // sin espacio: se baja otra vez la próxima
    return new Uint8Array(await todo.arrayBuffer());
  }));
}

let listo = null;
function preparar() {
  listo ??= (async () => {
    const [enc, dec, tok] = await bajar();
    const vocab = JSON.parse(new TextDecoder().decode(tok)).model.vocab;
    const op = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
    return { enc: await ort.InferenceSession.create(enc, op), dec: await ort.InferenceSession.create(dec, op), partir: crearPartidor(vocab), numeros: trozosDeNumeros(vocab) };
  })().catch((e) => { listo = null; throw e; });
  return listo;
}

const logSoftmax = (d, desde, largo) => {
  let mx = -Infinity, s = 0;
  for (let i = 0; i < largo; i++) mx = Math.max(mx, d[desde + i]);
  for (let i = 0; i < largo; i++) s += Math.exp(d[desde + i] - mx);
  const z = mx + Math.log(s);
  const r = new Float32Array(largo);
  for (let i = 0; i < largo; i++) r[i] = d[desde + i] - z;
  return r;
};

/** Copia las filas `cuales` de un tensor (la primera dimensión son los caminos). */
function filas(t, cuales) {
  const fila = t.data.length / t.dims[0];
  const d = new Float32Array(fila * cuales.length);
  cuales.forEach((f, i) => d.set(t.data.subarray(f * fila, (f + 1) * fila), i * fila));
  return new ort.Tensor('float32', d, [cuales.length, ...t.dims.slice(1)]);
}

/** Un paso del modelo para todos los caminos. Recuerda lo ya calculado, así cada paso cuesta lo mismo. */
function crearPaso(dec, mirada) {
  const pasados = dec.inputNames.filter((n) => n.startsWith('past_key_values'));
  const CABEZAS = 8, ANCHO = 32;
  let memoria = null;
  return async (ids, padres) => {
    const B = ids.length;
    const entradas = { input_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map((x) => BigInt(x.at(-1)))), [B, 1]), use_cache_branch: new ort.Tensor('bool', [!!memoria], [1]) };
    entradas.encoder_hidden_states = memoria ? filas(mirada, new Array(B).fill(0)) : mirada;
    for (const n of pasados) entradas[n] = !memoria ? new ort.Tensor('float32', new Float32Array(0), [B, CABEZAS, 0, ANCHO]) : filas(memoria[n], n.includes('.encoder.') ? new Array(B).fill(0) : padres);
    const r = await dec.run(entradas);
    const nueva = {};
    for (const n of pasados) nueva[n] = memoria && n.includes('.encoder.') ? memoria[n] : r[n.replace('past_key_values', 'present')];
    memoria = nueva;
    const [, largo, V] = r.logits.dims;
    return ids.map((_, i) => logSoftmax(r.logits.data, (i * largo + largo - 1) * V, V));
  };
}

onmessage = async ({ data: { id, tipo, pixeles, listas } }) => {
  try {
    const m = await preparar();
    if (tipo === 'preparar') return postMessage({ id, resultado: true });
    const g = tipo === 'nombre' ? gramaticaNombre(crearArbol(listas[0], m.partir), crearArbol(listas[1], m.partir))
      : tipo === 'lista' ? gramaticaLista(crearArbol(listas[0], m.partir))
      : { fecha: gramaticaFecha, dui: gramaticaDui, edad: gramaticaEdad }[tipo](m.numeros);
    // Se mira de varias formas y se promedia: lo que una confunde, otra lo aclara
    const pasos = [];
    for (const p of pixeles) pasos.push(crearPaso(m.dec, (await m.enc.run({ pixel_values: new ort.Tensor('float32', p, [1, 3, 384, 384]) })).last_hidden_state));
    const juntos = async (ids, padres) => {
      const r = await pasos[0](ids, padres);
      for (const paso of pasos.slice(1)) (await paso(ids, padres)).forEach((x, k) => { for (let v = 0; v < x.length; v++) r[k][v] += x[v]; });
      for (const x of r) for (let v = 0; v < x.length; v++) x[v] /= pasos.length;
      return r;
    };
    postMessage({ id, resultado: (await buscar(g, juntos, { haz: tipo === 'nombre' ? 32 : 12 })).slice(0, 5) });
  } catch (e) {
    postMessage({ id, error: String(e?.message ?? e) });
  }
};
