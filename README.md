# Registro de jugadores

Aplicación web (instalable en el celular) para registrar jugadores tomando fotos de su **DUI** o **carnet de fútbol**. La app lee el texto de la foto (OCR), extrae la foto del rostro del documento, rellena la ficha, y al guardar todo queda en **Firebase (Firestore)**. Solo pueden entrar las cuentas que el administrador autorice.

- Inicio de sesión: correo con contraseña propia, o Google (Firebase Authentication)
- Base de datos: Cloud Firestore
- Lectura de fotos: Tesseract.js, y detección de rostro con MediaPipe. Ambos se ejecutan en el propio navegador: las fotos no se envían a ningún servicio de OCR
- Hosting: GitHub Pages (sitio estático, sin compilación)

## Cómo funciona

1. La persona autorizada entra con su correo y contraseña, o con Google. La primera vez escribe su correo, toca **Crear mi contraseña** y la elige con el enlace que le llega.
2. Pulsa **Nuevo jugador** y toma foto del frente y reverso del **DUI** y/o del **carnet** (o las sube de la galería). **Tomar foto** abre la cámara dentro de la app con un marco del tamaño del documento y guarda solo lo que queda dentro (`js/camara.js`); si no hay permiso, queda el botón **Cámara normal**. Un mismo jugador puede tener los dos documentos.
3. La app rellena número de documento, nombres, apellidos y fecha de nacimiento, y **saca la foto del jugador** del documento, como foto de carnet y sin fondo. Si ya hay fotos de documento en el formulario, el botón «Sacar del documento» repite el recorte. Para leer mejor, endereza la foto usando la cara impresa, amplía cada zona del documento y lee cada dato varias veces (`js/lectura.js`); lo que no se pudo confirmar queda marcado, y «Leer la foto otra vez» repite la lectura. **Siempre hay que revisar los datos**: el OCR puede equivocarse. En el DUI se valida además el dígito verificador. Si la foto del rostro no sale bien, se puede tomar o subir otra.
4. Al guardar, el jugador aparece en el **Plantel**: una fila por jugador con su foto a la izquierda y su nombre, equipo, edad y posición a la derecha, más marcas de qué documentos ya tiene registrados.
5. Desde el plantel: búsqueda (sin importar tildes), filtros (con DUI, con carnet, falta documento, por equipo), orden, ficha completa con fotos ampliables, edición, borrado y exportación a Excel.
6. **Imprimir planilla:** una hoja horizontal por equipo (o de todos) con foto, nombre, DUI, carnet, nacimiento, posición, camiseta y columna de firma. En el diálogo de impresión se elige «Guardar como PDF». La **ficha** de cada jugador también se imprime, con las fotos de sus documentos.
7. **Administrar** (solo administradores): agregar o quitar usuarios, hacer a otros administradores, ver el **historial** de cambios y descargar el **respaldo completo**: un ZIP con una carpeta por jugador (su cara y las fotos de sus documentos como archivos), una tabla para Excel (`jugadores.csv`) y todos los datos (`respaldo.json`). Contiene DUI y fotos: hay que guardarlo con cuidado. Por ahora la app no tiene botón para restaurarlo.
8. **Cambios en vivo:** lo que una persona agrega, edita o borra aparece solo en las demás pantallas (lista, ficha abierta, formulario, equipos, carnets e historial), sin recargar. `js/conexion.js` vuelve a abrir la conexión cuando el teléfono sale de la app y regresa, o si una escucha falla.

Las fotos de los documentos se reducen y comprimen (JPEG) y se guardan en Firestore, así no hace falta Firebase Storage (que exige plan de pago).

## Puesta en marcha (una sola vez)

### 1. Crear el proyecto de Firebase
1. Entra a <https://console.firebase.google.com> y crea un proyecto (puedes desactivar Google Analytics).
2. **Compilación > Firestore Database > Crear base de datos**. Elige una región cercana (por ejemplo `us-east1`) y modo **producción**.
3. **Compilación > Authentication > Comenzar**. Habilita **Google** (pon un correo de soporte) y también **Correo electrónico/contraseña**.
4. **Authentication > Configuración > Dominios autorizados > Agregar dominio**: `yaya2315.github.io`.
5. **Configuración del proyecto (engrane) > Tus apps > Web (`</>`)**: registra una app y copia el objeto `firebaseConfig`.

### 2. Pegar la configuración
Abre `js/firebase-config.js`, reemplaza los `PEGAR_AQUI` por tus valores y súbelo a GitHub. (Estos valores no son secretos; lo que protege los datos son las reglas del paso siguiente.)

### 3. Publicar las reglas de seguridad
En **Firestore Database > Reglas**, pega el contenido de `firestore.rules` y pulsa **Publicar**.
(Con Firebase CLI: `firebase deploy --only firestore:rules`.)

### 4. Crear el primer administrador
Hay dos niveles de acceso: **usuario** (ve y edita jugadores) y **administrador** (además maneja usuarios y respaldos).
Solo el primer administrador se crea desde la consola; después se manejan desde la app.

En **Firestore Database > Datos**:
1. Si no existe, **Iniciar colección** con ID `allowed`.
2. Abre (o crea) el documento cuyo **ID es tu correo de Gmail en minúsculas** (ej. `cliente@gmail.com`).
3. **Agregar campo**: nombre `admin`, tipo **boolean**, valor **true**.

Desde ese momento, al entrar a la app aparece el botón **Administrar** (arriba), donde se agregan o quitan usuarios, se hacen otros administradores y se descarga el respaldo.
Un administrador no puede quitarse a sí mismo el acceso ni el rol, así que siempre queda al menos uno.
Quien no esté en la lista no puede leer ni escribir nada, aunque tenga cuenta.

> Si ya habías publicado las reglas anteriores, vuelve a pegar `firestore.rules` y publícalas: las reglas nuevas son las que validan los roles.

### 5. Publicar en GitHub Pages
En el repositorio: **Settings > Pages > Build and deployment > Source: Deploy from a branch > Branch: `main` / `/ (root)` > Save**.
Al cabo de un minuto la app queda en <https://yaya2315.github.io/registro-jugadores/>.

## Probar en tu computadora
```
npx serve .
```
y abre `http://localhost:3000` (agrega también `localhost` en los dominios autorizados de Firebase si no aparece; normalmente ya viene).

Pruebas del lector de datos:
```
node test/parser.test.mjs
```

## Estructura de datos

```
allowed/{correo}                 -> usuarios autorizados: nombre, admin (true/false), agregadoPor, agregadoEn
historial/{id}                   -> accion, tipo, objetivoId, nombre, correo, cuando, cambios [{campo, antes, despues}]
                                    (solo los administradores pueden cambiarla)
players/{id}                     -> nombres, apellidos, fechaNacimiento, equipo, posicion, camiseta,
                                    telefono, notas, dui, carnet, foto (retrato 3:4),
                                    creadoEn, creadoPor
players/{id}/fotos/{clave}       -> { data: "data:image/jpeg;base64,..." }
                                    clave: dui_frente | dui_reverso | carnet_frente | carnet_reverso
equipos/{id}                     -> { nombre, color1, color2, patron }: patron ya no se usa (siempre 'liso')
documentos/{tipo}_{numero}       -> { jugadorId, tipo, creadoEn }: "llave" única de cada DUI (9 dígitos)
                                    y carnet registrado; la usa la app para no repetir jugadores
```

## Equipos

- Al registrar a un jugador hay que **elegir su equipo** (o «Sin equipo»). Desde ahí mismo se puede crear uno nuevo.
- En **Equipos** (cabecera del plantel) se define el nombre y dos colores, que salen en la franja de sus carnets. Un equipo sin colores elegidos usa unos automáticos según su nombre.
- Cambiar el nombre de un equipo lo cambia en todos sus jugadores. Solo se puede eliminar un equipo sin jugadores.
- La foto de cada jugador es la de su documento, recortada como foto de carnet y sin fondo. Para volver a sacarla: **Editar > Sacar del documento**.

## Carnets para imprimir

- En **Carnets** (cabecera del plantel) se descargan en **PDF** o se imprimen los carnets **de un equipo** o **de todos**. En la ficha de cada jugador, **Ver carnet** permite el PDF, imprimirlo solo o guardarlo como imagen.
- Cada carnet mide 14 × 7 cm, en horizontal. Caben 3 por hoja carta y 4 en oficio (21.6 × 33 cm) o A4, pegados y con líneas de corte. Cada equipo empieza siempre en una hoja nueva y dice su nombre arriba.
- Lleva la foto del documento, nombre, equipo, DUI, carnet, nacimiento, posición y número. Se puede agregar el nombre de la liga y la temporada (se recuerdan en ese dispositivo).
- Hay que imprimir **al 100 % (tamaño real)**, sin «ajustar a la página».
- El PDF se arma en el navegador (`js/pdf.js`), sin enviar los datos a ningún servicio.

## Un jugador nunca se repite

- **En pantalla:** apenas se lee o se escribe un DUI o carnet que ya existe, el formulario avisa de quién es (con su foto y equipo) y el botón pasa a **Actualizar ficha**. Al guardar se actualiza esa ficha con lo nuevo, por si lo anterior estaba mal; lo que se deje en blanco se conserva, y no se crea otro jugador.
- **Si no se puede fusionar** (el DUI es de un jugador y el carnet de otro, o al editar a alguien se le pone el número de otro), se muestra el aviso en rojo y no deja guardar hasta corregir el número.
- **En la base de datos:** cada DUI y carnet tiene una «llave» en `documentos/`. Se escribe en la misma transacción que el jugador y las reglas no permiten actualizarla, así que Firestore rechaza un segundo jugador con el mismo número aunque dos personas escaneen al mismo tiempo o un teléfono tenga la lista desactualizada. Al borrar un jugador o cambiarle el número, la llave se libera.
- Se compara el DUI por sus 9 dígitos (`05482135-1`, `0548 2135 1` y `054821351` son el mismo) y el carnet sin importar mayúsculas, espacios ni guiones. Un DUI incompleto no se compara.
- Los jugadores guardados antes de esta versión no tienen llave hasta que se editan por primera vez; mientras tanto la pantalla igual los detecta.
- **Importante:** hay que publicar `firestore.rules` otra vez (incluye `documentos/`). Mientras no se publiquen, la app guarda igual pero sin las llaves, y avisa a los administradores.

### Pruebas automáticas
```
node test/parser.test.mjs    # lectura de datos, dígito verificador, claves de documento
node test/zip.test.mjs       # respaldo ZIP (se extrae con tar para validar)
node test/carnets.test.mjs   # hojas de carnets, corte y PDF
node test/equipos.test.mjs   # colores y cambio de nombre de equipos
node test/backend.test.mjs   # guardado sin repetidos, contra un Firestore simulado
```

Los registros guardados con la primera versión (un documento por registro, campos `tipo` y `numero`) se siguen leyendo y se convierten al formato nuevo la primera vez que se editan.

## Modo demostración (solo en tu computadora)

Con `npx serve .` abre `http://localhost:3000/?demo`. Con `?demo&jugadores=40` se agregan jugadores inventados. Usa datos de ejemplo en memoria, sin iniciar sesión y sin tocar Firebase, útil para probar la interfaz. Solo funciona en `localhost`; en la página publicada se ignora.

## Privacidad

El DUI es un dato personal sensible. Recomendaciones:
- El historial se escribe junto con cada cambio hecho desde la app. Las reglas exigen el correo de quien está conectado y la hora del servidor, y no dejan editarlo ni borrarlo. Lo que se cambie directo en la consola de Firebase no queda anotado.
- Lo que se está llenando en un registro se guarda en ese dispositivo (máximo un día) para no perderlo al recargar. Se borra al guardar, al salir sin guardar o al cerrar sesión.
- Autoriza solo a quien lo necesite y revisa la colección `allowed` de vez en cuando.
- Descarga (CSV) y comparte los datos con cuidado.
- Los datos de Firestore están cifrados por Google en tránsito y en reposo.
