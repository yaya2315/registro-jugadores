// La versión que se muestra debe ser la misma del service worker, y todos sus archivos deben existir.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const sw = readFileSync('sw.js', 'utf8');
const [, enSw] = sw.match(/VERSION = 'v(\d+)'/);
const [, visible] = readFileSync('js/instalar.js', 'utf8').match(/VERSION = (\d+)/);
assert.equal(visible, enSw);
for (const [, f] of sw.matchAll(/'((?:js|css|icons)\/[^']+)'/g)) assert.ok(existsSync(f), `falta ${f}`);
for (const f of readdirSync('js')) if (f !== 'backend-demo.js') assert.ok(sw.includes(`'js/${f}'`), `js/${f} no está en sw.js`);
console.log('versión: todas las pruebas pasaron');
