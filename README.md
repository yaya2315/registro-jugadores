# Registro de jugadores

Aplicación web (instalable en el celular) para llevar los jugadores de una liga: se registran con la foto de su **ficha de inscripción**, **DUI** o **carnet**, cada uno recibe un **código único**, se inscriben en su equipo y se imprimen sus **carnets**. Todo queda en **Firebase (Firestore)**. Solo pueden entrar las cuentas que el administrador autorice.

- Inicio de sesión: correo con contraseña propia, o Google (Firebase Authentication)
- Base de datos: Cloud Firestore
- Lectura de fotos: Tesseract.js, y detección de rostro con MediaPipe. Ambos se ejecutan en el propio navegador: las fotos no se envían a ningún servicio de OCR
- Letra a mano: modelo TrOCR con ONNX Runtime, también en el navegador
- Hosting: GitHub Pages (sitio estático, sin compilación)

## Cómo funciona

1. La persona autorizada entra con su correo y contraseña, o con Google. La primera vez escribe su correo, toca **Crear mi contraseña** y la elige con el enlace que le llega.
2. Pulsa **Nuevo jugador** y toma la foto de la **ficha**, el **DUI** o el **carnet** (o la sube de la galería). **Tomar foto** abre la cámara dentro de la app con un marco del tamaño del documento (`js/camara.js`); si no hay permiso, queda el botón **Cámara normal**. De la ficha se saca la foto del jugador, el número de inscripción impreso (`js/ficha.js`) y también lo escrito a mano (ver abajo).
3. La app rellena número de documento, nombres, apellidos y fecha de nacimiento, y **saca la foto del jugador** del documento, con su fondo: si es una foto de papel pegada en la ficha, la recorta justo por sus bordes (`js/marco-foto.js`); si no, como retrato 3:4. Si ya hay fotos de documento en el formulario, el botón «Sacar del documento» repite el recorte. Para leer mejor, endereza la foto usando la cara impresa, amplía cada zona del documento y lee cada dato varias veces (`js/lectura.js`); lo que no se pudo confirmar queda marcado, y «Leer la foto otra vez» repite la lectura. **Siempre hay que revisar los datos**: el OCR puede equivocarse. En el DUI se valida además el dígito verificador. Si la foto del rostro no sale bien, se puede tomar o subir otra.
4. Al guardar, el jugador recibe su **código** y aparece en el **Plantel** con su foto, equipo y estado: inscrito, de baja o sin equipo.
5. Desde el plantel: búsqueda por código, nombre, DUI, inscripción o equipo; filtros por estado y por equipo, orden, ficha completa, edición, borrado y exportación a Excel. **Por revisar** reúne a quienes les falta la foto, el DUI, la fecha o el número de inscripción, o tienen un dato que no cuadra, y dice cuál.
6. **Hoja de inscripción** (por equipo, con espacio amplio para firmar y renglones en blanco hasta el cupo), **Acta de cambios** (quién entró y quién salió entre dos fechas) y **ficha** de cada jugador. En el diálogo de impresión se elige «Guardar como PDF».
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

## Estructura de datos

```
allowed/{correo}                 -> usuarios autorizados: nombre, admin (true/false), agregadoPor, agregadoEn
historial/{id}                   -> accion, tipo, objetivoId, nombre, correo, cuando, cambios [{campo, antes, despues}]
                                    (solo los administradores pueden cambiarla)
players/{id}                     -> codigo, nombres, apellidos, fechaNacimiento, dui, carnet, inscripcion,
                                    funcion (jugador | representante), equipo, estado ('activo' | 'baja' | ''),
                                    inscritoEn, bajaEn, posicion, camiseta, telefono, notas,
                                    fotoV y fotoNota (versión y problema de la foto),
                                    carnetDe y carnetEn (último carnet impreso), creadoEn, creadoPor
players/{id}/fotos/{clave}       -> { data: "data:image/...;base64,..." }
                                    clave: retrato | ficha_frente | dui_frente | dui_reverso | carnet_frente | carnet_reverso
ajustes/sello                    -> clave de los carnets (la crea el primer administrador que entra)
ajustes/torneo                   -> reglas, textos e imágenes del carnet (solo los cambia un administrador)
equipos/{id}                     -> { nombre, representante, telefono, color1, color2, patron }
documentos/{tipo}_{numero}       -> { jugadorId, tipo, creadoEn }: "llave" única de cada DUI (9 dígitos)
                                    y carnet registrado. También codigo_{código}, que nunca se borra,
                                    y borrado_{id}, que avisa a los demás dispositivos
```

## Letra a mano de la ficha

- `js/manuscrita.js` limpia cada recorte y `js/letra-trabajador.js` lo lee en un hilo aparte. El modelo (unos 70 MB) se descarga la primera vez y queda guardado en el dispositivo; las fichas no se envían a ningún servicio.
- `js/letra.js` solo acepta textos posibles: nombres y apellidos de `js/nombres.js` y de los jugadores ya registrados, equipos existentes, fechas reales y un DUI cuyo dígito verificador cuadre. La edad escrita ayuda a decidir el año.
- **Puede equivocarse según la letra de cada quien.** La app lo dice siempre, muestra el recorte junto a cada dato y ofrece otras lecturas posibles. Un nombre que no esté en ninguna lista no se puede leer bien hasta que haya un jugador registrado con él.

## Códigos, equipos y plantillas

- **Código:** inicial de cada apellido y tres cifras (`QC017`). El número sigue el orden en que se ingresaron los que comparten iniciales: Mejía Rivas es `MR001` y Mora Ruiz, registrado después, `MR002`. Con un solo apellido se usa la inicial del primer nombre y la del apellido (Luis Solís es `LS001`); no cuentan «de», «del», «la». Un código nunca se vuelve a usar, ni al borrar al jugador. Los jugadores registrados antes de esta versión reciben el suyo la primera vez que entra un administrador.
- **Plantilla** (Equipos > Ver plantilla): se inscribe escribiendo el código o el nombre, o pegando una lista de códigos. **Cambiar por otro** da de baja a uno e inscribe al otro en un solo paso.
- **Reglas** (`js/reglas.js`): edad mínima en años cumplidos (33) y cupo por equipo (20); se cambian en **Administrar > Ajustes del torneo**. Los representantes no cuentan para el cupo ni la edad. A quien no cumple la edad **no se le puede ingresar** como jugador, ni a mano ni al importar: sale un aviso en pantalla. La fecha se compara además con la leída en el DUI y con la edad escrita en la ficha, y si no cuadran se pide revisarla. Un jugador inscrito no puede entrar a otro equipo. Quien está de baja solo puede volver al suyo, salvo que un administrador lo **libere**.
- Estas reglas las aplica la app. La base de datos solo impide repetir DUI, carnet y código.
- Cada equipo tiene nombre, representante (se elige de los ya registrados, o se escribe), teléfono y dos colores. Cambiar el nombre lo cambia en todos sus jugadores. Solo se puede eliminar un equipo sin jugadores.

## Pasar datos del sistema anterior

En **Administrar**:
1. **Importar de Excel** (`js/tabla.js`): un `.xlsx`, un CSV o celdas pegadas. Reconoce las columnas por su título y deja corregirlas. Muestra el resultado antes de guardar, omite a quienes ya están registrados y respeta los códigos que ya traigan ese formato. Si la tabla trae la fecha de registro, los códigos nuevos se dan en ese orden.
2. **Subir fichas en lote** (`js/lote.js`): hasta 40 fotos por tanda. Busca de quién es cada una por el DUI o el número de inscripción y saca su foto. Las que no se reconocen se asignan escribiendo el código.

## Carnets para imprimir

- En **Carnets** se descargan en **PDF** o se imprimen los **pendientes** (nuevos o con cambios desde la última impresión), los de **un equipo** o **todos los equipos** de una vez. Con más de 60, «Imprimir» arma un PDF y se imprime desde ahí. En la ficha de cada jugador, **Ver carnet** permite uno solo o guardarlo como imagen.
- Cada carnet mide 8.5 × 6.8 cm, con reverso para amonestaciones y expulsiones. Caben 20 por tabloide, 9 por carta u oficio y 8 por A4. Cada equipo empieza en una hoja nueva, salvo que se elija juntarlos.
- Lleva foto, código, sello y un **QR** que abre la ficha del jugador en la app (hay que tener acceso). El QR solo contiene el código.
- **Marca de legitimidad** (`js/marca.js`): seis letras calculadas con una clave secreta (`ajustes/sello`), distintas para cada jugador y cada versión de su carnet. Va en el QR y en las marcas del papel. Al escanear el QR con la cuenta abierta, la app dice si el carnet es legítimo, anterior o no legítimo. Una fotocopia exacta llevaría la misma marca: por eso siempre hay que comparar la foto con la persona.
- **No borres `ajustes/sello`** en la consola: sin esa clave ningún carnet impreso se podría reconocer. Va incluida en el respaldo.
- Los logos, el sello y la firma se suben en **Ajustes del torneo**. Sin sello propio, se imprime uno con el nombre del torneo y el código.
- Hay que imprimir **al 100 % (tamaño real)** y a doble cara, volteando por el borde que indica la app.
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
for t in test/*.test.mjs; do node $t; done
```

Los registros guardados con la primera versión (un documento por registro, campos `tipo` y `numero`) se siguen leyendo y se convierten al formato nuevo la primera vez que se editan.

## Pantalla

- **Menú de secciones** (`js/secciones.js`): Jugadores, Representantes, Equipos y Por revisar. Queda fijo al bajar; un punto de luz se desliza hasta la sección que se toca y el contenido corre de lado. En el teléfono también se pasa deslizando el dedo. Carnets, hoja de inscripción y acta están dentro de Equipos. Con «reducir movimiento» activado en el dispositivo, todo cambia sin correr.
- **Validación** (`js/validar.js`): cada campo dice qué va ahí antes de escribir y, mientras se llena, si va bien o qué falta. Al pie del formulario se lee lo que falta para poder guardar.
- **Búsqueda**: marca lo que coincide, muestra los filtros puestos con su forma de quitarlos y, si no hay resultados, ofrece por dónde seguir.

## Con más de mil jugadores

- La lista no lleva fotos: se piden al verse en pantalla.
- Cada dispositivo guarda una copia de los datos (`js/copia.js`), que se borra al cerrar sesión. Al abrir la app solo se leen los cambios (`js/plantel.js`) y una vez al día se vuelve a leer todo. Así, abrir la app cuesta unas pocas lecturas de Firestore y no una por jugador.
- Lo que se cambie a mano en la consola de Firebase puede tardar hasta un día en verse, salvo que cambie la cantidad de jugadores.

## Modo demostración (solo en tu computadora)

Con `npx serve .` abre `http://localhost:3000/?demo`. Con `?demo&jugadores=40` se agregan jugadores inventados. Usa datos de ejemplo en memoria, sin iniciar sesión y sin tocar Firebase, útil para probar la interfaz. Solo funciona en `localhost`; en la página publicada se ignora.

## Privacidad

El DUI es un dato personal sensible. Recomendaciones:
- El historial se escribe junto con cada cambio hecho desde la app. Las reglas exigen el correo de quien está conectado y la hora del servidor, y no dejan editarlo ni borrarlo. Lo que se cambie directo en la consola de Firebase no queda anotado.
- Lo que se está llenando en un registro se guarda en ese dispositivo (máximo un día) para no perderlo al recargar. Se borra al guardar, al salir sin guardar o al cerrar sesión.
- Autoriza solo a quien lo necesite y revisa la colección `allowed` de vez en cuando.
- Descarga (CSV) y comparte los datos con cuidado.
- Los datos de Firestore están cifrados por Google en tránsito y en reposo.
