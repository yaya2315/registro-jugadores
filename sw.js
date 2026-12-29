// Service worker: permite instalar la app y abrir la "carcasa" aunque no haya señal.
// Los datos (Firestore) y el login (Google) siempre van directo a la red: no se guardan aquí.

const VERSION = 'v24';
const CACHE = `jugadores-${VERSION}`;
const CARCASA = [
  './',
  'index.html',
  'css/styles.css',
  'js/app.js',
  'js/parser.js',
  'js/images.js',
  'js/ocr.js',
  'js/lectura.js',
  'js/camara.js',
  'js/rostro.js',
  'js/marco-foto.js',
  'js/instalar.js',
  'js/util.js',
  'js/zip.js',
  'js/respaldo.js',
  'js/impresion.js',
  'js/admin.js',
  'js/colores.js',
  'js/equipos.js',
  'js/carnets.js',
  'js/pdf.js',
  'js/qr.js',
  'js/reglas.js',
  'js/retratos.js',
  'js/ficha.js',
  'js/torneo.js',
  'js/plantilla.js',
  'js/tabla.js',
  'js/importar.js',
  'js/lote.js',
  'js/marca.js',
  'js/copia.js',
  'js/plantel.js',
  'js/manuscrita.js',
  'js/letra.js',
  'js/letra-trabajador.js',
  'js/nombres.js',
  'js/acceso.js',
  'js/borrador.js',
  'js/historial.js',
  'js/navegacion.js',
  'js/secciones.js',
  'js/validar.js',
  'js/conexion.js',
  'js/backend-firebase.js',
  'js/firebase-config.js',
  'icon.svg',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CARCASA.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves.filter((k) => k.startsWith('jugadores-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Red primero; si no hay red, lo guardado. 'no-cache' pregunta siempre al servidor si el archivo cambió: sin eso,
// el navegador reutiliza hasta 10 minutos lo que ya tenía y se mezclan archivos de dos versiones.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Firebase, Google, CDN: no se tocan

  e.respondWith(
    fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copia = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copia));
        }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))),
  );
});
