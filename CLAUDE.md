# Registros Zehirut

App para celular (PWA instalable, funciona sin señal) con módulos y permisos por usuario.
Estancias La Prudencia / La Paciencia (ZEHIRUT S.A.). Proyecto separado de `ZehirutApp`
(no se toca ZehirutApp; sus módulos se migran acá de a uno más adelante: combustible, facturas,
fondo fijo). Mismo esquema que `Registro de score confinamiento` (Lectura de Comederos):
HTML/CSS/JS planos en GitHub Pages + Apps Script propio + Google Sheet propio.

## Arquitectura (estado 01/10/2026) — leer primero

Para los usuarios hay **una sola app: Registros Zehirut**. Por dentro:

| Parte | Dónde vive |
|---|---|
| Pantallas (lo que abre el celular) | **GitHub Pages**: carpeta `docs/` de este repo |
| Servidor de Registros (stock, sanidad, horómetro, combustible, lluvias, usuarios, conexión con la estancia) | **Apps Script** ligado al Sheet "Registros Zehirut" (`apps-script/`) |
| Servidor de facturas, fondo fijo y mail diario | **Apps Script de ZehirutApp**, usado como **biblioteca** `ZA` (versión fija en `appsscript.json`) |
| Datos (planillas, comprobantes, carpetas) | **Google Drive / Sheets** |
| Sanidad por animal | App de la estancia (estancia-app, servidor propio) → manda consumos cada 15 min |

- **ZehirutApp ya no es una app**: sin pantallas (web apagada, muestra un botón a Registros). Sigue viva solo como
  biblioteca y por el disparador del mail diario. Cambiar facturas = publicar ZehirutApp + subir la versión acá.
- **Usuarios y permisos: una sola planilla, la hoja Usuarios de este Sheet** (ZehirutApp también la lee).
- Unificar ZehirutApp dentro de este Apps Script: decidido **dejarlo separado** por ahora (01/10/2026).

## Estructura

```
docs/                 la app (GitHub Pages publica esta carpeta)
  index.html, style.css, app.js   (VERSION en app.js)
  config.js           SCRIPT_URL = URL /exec del Apps Script
  sw.js               service worker (red primero 3 s, si no copia guardada). Subir CACHE en cada publicación
  manifest.webmanifest, icons/    (block con espiral + marca ZEH + lápiz, fondo blanco)
apps-script/          backend (Code.gs + appsscript.json), se sube con clasp
.clasp.json           scriptId y parentId (Sheet "Registros Zehirut")
dev/servidor-prueba.js  sirve docs/ y corre Code.gs con Sheets falsos (PIN 1111 Enrique, 2222 Osmar, 3333 solo ver);
                      CARGA_INICIAL=ruta.csv simula el CSV de carga inicial de Drive
dev/generar-iconos.js regenera docs/icons/ (usa Chrome headless)
dev/bocetos-logo.js   bocetos del logo (versiones 1-3; se eligió la 2)
```

Probar local: `node dev/servidor-prueba.js 8766` → <http://localhost:8766> (`/_hojas` muestra las hojas simuladas).

Esperas (v1.21.16): todo lo que procesa muestra la **ruedita**. Mensaje central: `espera('Cargando…')`; botón
ocupado: `rueda() + 'Guardando…'`; un `toast` cuyo texto termina en "…" la muestra solo. En Ver facturas, si ya
hay resultados y se busca de nuevo, aparece "Buscando…" arriba (`#fac-buscando`) sin borrar la lista.
Buscador de Ver facturas (v1.27.5, 10/11/2026, "tarda mucho y a veces queda girando"): al llegar la respuesta se
redibuja solo `#fac-res` (no el campo: antes se cerraba el teclado); cada búsqueda lleva turno y solo vale la última;
mínimo 2 letras, espera 700 ms de tipeo; a los 60 s sin respuesta muestra error + Reintentar. En ZA 155 los ítems se
buscan en un índice en CacheService (`leerIndiceItems`, 30 min, se invalida al guardar/corregir/eliminar ítems) y
`listarFacturas` devuelve `ms` (tiempo del lado de Google).

## Google (clasp, cuenta zehirutsa@gmail.com)

- Sheet "Registros Zehirut": `https://docs.google.com/spreadsheets/d/1a-Tl5GQCEzwBGTVMK3r3yNd0kT2p51xIn92KMkOPvmo`
- Script ligado: `https://script.google.com/d/1J2YDI-HMm_t7oaqsCM5J_V1y6RN2VqeM5karHpWWSLosB2OISY3gJcKv/edit`
- Implementación web: `AKfycbwEt6SDljH5xaH489NjFkz87Ua_-nbIT4ovi21OJUyBBMM6JhR2MWKlP0zkwiMUlshjpg` (URL en `docs/config.js`),
  ejecuta como el dueño, acceso anónimo (la seguridad es el PIN, validado en el script).

Cambiar el script: editar `apps-script/Code.gs` → `clasp push --force` →
`clasp update-deployment AKfycbwEt6SDljH5xaH489NjFkz87Ua_-nbIT4ovi21OJUyBBMM6JhR2MWKlP0zkwiMUlshjpg -d "..."`
(actualizar ESA implementación: si se crea otra, cambia la URL).
**Permisos nuevos (scopes):** abrir /exec NO alcanza si doGet no usa ese servicio. Hacer que el dueño abra el
editor, elija la función autorizar() y toque Ejecutar (usa Sheets, Drive y UrlFetch). Ojo: `clasp create-script` pisa
`appsscript.json`; si se vuelve a clonar, restaurarlo (zona Asunción, webapp anónima, scope spreadsheets).

## GitHub

- Repo público `zehirutsa-svg/registros-zehirut`; GitHub Pages publica `main` / carpeta `docs`.
- App: **https://zehirutsa-svg.github.io/registros-zehirut/**
- Push con deploy key propia (`~/.ssh/github_registros`, puesta en `core.sshCommand` del repo local).

Publicar una versión nueva: cambiar `docs/`, subir `CACHE` en `sw.js` y `VERSION` en `app.js`, commit + push.

## Regla de diseño (pedido del usuario, 28/09/2026)

**UI limpias, simples, claras y amigables. Nunca dos botones o caminos para lo mismo.**
Antes de agregar un botón, revisar que esa función no exista ya en otra parte de la pantalla.
Ej.: sincronizar/estado solo desde el cartel de arriba a la derecha; cargar solo desde la ficha del insumo.

## Primer módulo: Stock de insumos (decisiones 2026-09-28)

Insumos (editables, se pueden agregar nuevos):

| Insumo | Se carga en | kg por unidad |
|---|---|---|
| Fardos | fardo (se cuenta por unidad, sin peso) | — |
| Maíz molido | kg (a granel) | 1 |
| Concentrado Desarrollo | bolsa | 40 |
| Balanceado Pre destete | bolsa | 40 |
| Suplemento E-PRO 35 | bolsa | 30 (corregido 03/10/2026) |
| Concentrado Beef 1.000 M | bolsa | 40 |

Silo micropicado Gatton: se suma como insumo (kg) para la integración con Tapfeed (28/09).
**PENDIENTE para más adelante (no complicar ahora):** su stock inicial está mal (hoy "estimado 3.000.000
kg" en Datos base confinamiento) y en realidad son **varios silos**, no uno. Revisarlo con el usuario.

Destinos (editables; los dados de baja no se borran):
AC D Norte, AC Torta Frente, AC Torta Fondo, AC B Norte Frente, AC B Norte Fondo,
AC B Medio Frente, AC B Medio Fondo, y **Confinamiento** (sin corral).
Hembras C6P: el usuario las agrega después (todavía no tienen ubicación).

- Confinamiento (Desmamantes C6O, Machos C6P) se registra en **Tap Feed**: no se carga acá
  corral por corral. El usuario carga a mano solo el Concentrado Desarrollo que consume el
  confinamiento, con destino "Confinamiento".
- **Ingresos a mano** (los insumos llegan antes que la factura): quedan "sin factura" y después
  se les asocia una factura. Foto del remito opcional.
- Stock guardado en kg, mostrado en bolsas (fardos: en unidades).
- **Stock por estancia** (casilla "Por estancia" en Insumos; hoy solo Fardos, pedido 28/09): un saldo para
  La Prudencia y otro para La Paciencia; al cargar hay que elegir la estancia (sin preselección).
  Columna "Estancia" al final de Movimientos. El resto de los insumos: stock único.
- **Producción propia** (casilla en Insumos; hoy solo Fardos): sus ingresos no piden proveedor, remito ni
  factura y nunca cuentan como "sin factura".
- **Corregir** un movimiento: abre el formulario con sus datos; al guardar anula el viejo (motivo
  "Corregido") y carga el nuevo. Si el viejo no se había enviado, se reemplaza en la cola.
- **Navegación de Stock (pedido 28/09, "menos botones")**: sin pestañas. Tarjetas → ficha del insumo
  (saldo, Consumo/Ingreso/Conteo, sus movimientos) → formulario de UN tipo con el insumo ya elegido
  (fecha, cantidad, destino en desplegable). La flecha vuelve un paso. Configurar = botón chico al pie,
  solo con la casilla Configurar. No volver a agregar pestañas ni grillas de botones.
- **Destino opcional** en los consumos: lo importante es cuánto se usó por día (ej. "tantos
  fardos hoy" sin destino). Facilitar la carga por sobre el detalle.
- Stock inicial y primeros consumos los carga el usuario (Enrique) cuando la app esté lista.

## Tapfeed: consumo del confinamiento (decidido 28/09/2026)

Reparto acordado: **la app solo registra** (no hace informes); **la tarea diaria de Claude solo hace
informes** leyendo la planilla **"Registros Zehirut – datos para el informe"** (Drive id
18sle8JEHOrayTQhC0dX5UIf-FsW6rFm2RLpTSgQ3aEo, carpeta Confinamiento ZEHIRUT), que el script reescribe
entera con cada cambio de stock (publicarDatosInforme_). **Datos YA CALCULADOS y cortos (últimos 10 días)**:
Resumen, Stock por día, Corrales por día, Ingredientes por día, Stock actual. Motivo: read_file_content de la
conexión devuelve solo ~100 filas por hoja; con el historial completo la tarea se trababa bajando el xlsx. **Por qué una planilla aparte:** la conexión a Drive de Claude (la que usa
la tarea) solo ve archivos creados por ella misma; esa planilla la creó esa conexión y el script le
escribe. De "Datos base confinamiento" la tarea solo usa Corrales y Parámetros.
La tarea (Cowork, "Informe confinamiento ZEHIRUT", trig_014qydevJNGPz1BWHB7ZbT1v, 8:45 diario) busca las
instrucciones **por título exacto** "Instrucciones tarea diaria - Informe confinamiento" (ignora "VIEJO…").
Para cambiarlas: crear un doc nuevo con ese título y renombrar el anterior "VIEJO - NO USAR - … vN"
(no editar la tarea: reenviarla por RemoteTrigger exige mandar ~90 KB de config, riesgoso).
Instrucciones de la tarea (v5, 03/10/2026): Google Doc id 1RME5v8S-HfgmIbqv-i_nnp2DJI8NDwjZAMUbN5v5Ulg (v1 a v4
quedaron renombrados "VIEJO - NO USAR…"; la conexión no puede editar el texto de un doc existente, solo crear).

**Stock del informe (pedido 03/10/2026):** "Stock por día" trae TODOS los insumos activos de Stock (no solo los de
Tapfeed) y los **días de stock = saldo ÷ consumo esperado** (ya no ÷ promedio 7 días; el promedio queda como
referencia y se sacó "Consumo últimos 7 días"). Consumo esperado = hoja **"Consumo esperado"** de Datos base
confinamiento (la edita el usuario; la creó el script con ESPERADO_INICIAL, de Proyeccion_comida_60_dias.xlsx): un
grupo por fila, kg tal cual por cabeza y día por insumo (columnas = nombre exacto del insumo). Con "Categoría", las
cabezas salen del último Tapfeed (corrales de esa categoría en la hoja Corrales); si no, columna Cabezas; "Desde"
opcional. Valores fijos por cabeza (no se escalan por peso). **Fardos por UNIDAD, nunca en kg** (columna Unidad en Stock por día; fila de fardo = total del grupo con Cabezas 1, 9 fardos/día). Silo del autoconsumo de toretones: sale de otro lado, NO va (03/10). Hembras separadas en E-PRO y fardo (fardo ~9 fardos/día = 3,17 kg/cab). Toretones BEEF comen maíz QUEBRADO (no molido). Parámetro "Insumos fuera del informe" (hoy Semilla de Gatton). Parámetro "Estancia de los insumos por estancia (Fardos)" = La Paciencia: el informe muestra solo esos fardos. Orden de la tabla Stock: ORDEN_STOCK_INFORME (Pre destete, Desarrollo, Beef, E-PRO, Maíz molido, Maíz quebrado, Silo, Fardos). (El parámetro "Kg por fardo" se eliminó el 03/10.)
**Esperado ≥ consumo real (20/10/2026, v1.21.8):** en Stock por día el consumo esperado es el mayor entre la dieta y el consumo real de Tapfeed del día (IDs TF-; lo cargado a mano, ej. Beef y maíz quebrado, no cuenta: queda la dieta; v1.21.9) (si el día todavía no tiene Tapfeed, el del último día con Tapfeed); los días de stock usan ese valor.
**Mixer + a mano (01/11/2026, v1.25.9):** se terminó el maíz quebrado; la mezcla BEEF se hace con maíz MOLIDO (hoja de reparto del 30/10: 210 cab, 32,5 bolsas de 40 kg/día, receta 1.000 kg maíz + 200 kg Beef → 5,16 kg maíz y 1,03 kg Beef por cabeza; fila BEEF de "Consumo esperado" corregida una vez, propiedad esperadoAjuste4). Como el molido va al mixer y a mano, el esperado = máx(dieta de grupos CON Categoría, real Tapfeed) + dieta de grupos SIN Categoría (a mano). Vale también para Concentrado Desarrollo. **v1.25.10 (01/11):** el Desarrollo de toretones lo comen solo los 230 de AC TORTA FRENTE (103) + AC TORTA FONDO (127): 12 bolsas/día = 2,09 kg/cab (propiedad esperadoAjuste5). Lotes BEEF en estancia-app: AC BEEF CAB (100) + AC BEEF COLA (110). (v1.25.11 corrigió: Desarrollo = AC TORTA + AC BM, 509 cab, 25 bolsas.)
**v1.26.0 (01/11/2026) — Consumo esperado reescrito (esperadoAjuste7) con la hoja de reparto del 30/10:**
- Columna **"Lotes (estancia)"** (al final, separados por ;): las cabezas de los grupos a mano salen de las activas en
  esos lotes de estancia-app, que las manda en la misma llamada de sanidad (`lotes: [{lote, ubicacion, cabezas}]`,
  registros_lib.lotes) → propiedad LOTES_ESTANCIA. Sin lotes, columna Cabezas. Resumen dice cuál usó.
- E-PRO por lote (DH Cabecera 0,52 / Media 0,47 / Cola 0,37 kg/cab: teórico de la hoja, el stock baja con lo real).
- **Mezcla BEEF hecha** (bolsas de 40 kg): parámetro "Mezcla BEEF: última mezcla o conteo (fecha; bolsas…)" (hoy
  31/10/2026; 90 = bolsas al empezar ese día) + 30 bolsas por cada 1.000 kg de Maíz molido con destino que diga
  "beef" (destino "Autoconsumo Beef") − lo teórico del grupo con BEEF en el nombre ((maíz+Beef)×cab÷40 = 32,5/día).
  Filas extra en Stock por día: "Mezcla BEEF hecha" (bolsas, días) y "BEEF total (mezcla hecha + depósito)" (días =
  días de mezcla + mín(días Beef, días maíz molido)). Para corregir con un conteo: cambiar el parámetro.
- Stock por día y Corrales por día van **del día más nuevo al más viejo**: read_file_content muestra ~65 filas.
- v1.26.1: los 18 consumos de la mezcla BEEF (maíz quebrado y Beef, 28/09 al 30/10) pasaron de "Autoconsumos"/"AC D Norte"
  al destino **"Autoconsumo BEEF"** (destinoBeefUnaVez_, propiedad destinoBeef1, anotado en Registro). Quedan para revisar
  con el usuario: mvgqjzyul6vq4u / mvgqkfhjgjy0lk con fecha 19/09/**2025** y mvyick1ovi7n1q (Beef 5 bolsas 31/10 sin destino).
- v1.26.2 (correccionesBeefUnaVez_, propiedad correccionBeef1, en Registro): esas dos pasaron al 19/10/2026 y las 5 bolsas
  sin destino del 31/10 se anularon (carga repetida; la mezcla lleva 15). Beef quedó en 4.180 kg.
- v1.26.3: la mezcla va en UNA fila "Mezcla BEEF preparada (días = mezcla + depósito)", unidad "bolsas de mezcla" (las
  dos filas anteriores con 32,5 "bolsas" se leían como bolsas de Beef). Informes 31/10 y 01/11 a la papelera
  (papeleraInformes3110_) y rehechos con RemoteTrigger run.
Parámetros (300). Código: leerDatosBase_ y publicarDatosInforme_.

- Botón "Subir informe Tapfeed" al pie de Stock (solo casilla Configurar). El PDF "Uso de ingredientes
  por grupo" se lee EN LA APP con pdf.js (cdnjs, se baja al usarlo): período, corrales (cabezas) y kg
  tal cual / MS por ingrediente; controla que la suma de corrales = TOTAL. **Solo informes de un día**
  (uno de varios días se rechaza: no trae el detalle diario).
- El script registra un Consumo por ingrediente del TOTAL (destino Confinamiento, "Cargado por"
  = "Tapfeed (usuario)", ID `TF-AAAA-MM-DD-<insumo>`), guarda el detalle por corral en la hoja
  **Tapfeed** y el PDF en la carpeta "1 Tapfeed" (Drive id 1ZybVBnxzMW_9OixfT_ut9GuvKtQbagH1).
  Si el día ya estaba: la app avisa y "Reemplazar" saca los consumos anteriores del día.
- **Reemplazos SIN anular (16/10/2026, pedido del usuario: "que en el stock haya constantemente anulaciones está
  mal").** Todo consumo de Tapfeed o ajuste de stock que otro informe reemplaza (premezcla sobre por grupo, informe
  repetido, ajuste nuevo) NO se marca anulado: se mueve a la hoja oculta **"Movimientos reemplazados"** (mismas
  columnas, con motivo) y se borra de Movimientos (moverReemplazados_). Los ~32 anulados viejos se movieron una vez
  (limpiarReemplazosTapfeed_, propiedad limpiezaReemplazosTF1). Anular a mano sigue igual.
- Diagnóstico sin acceso a la planilla principal (la conexión Drive de Claude no la ve): una función temporal en
  doGet que escriba en la planilla del informe (DESPUÉS de publicarDatosInforme_, que borra hojas extra), clasp push
  + update-deployment y `curl -sL` al /exec; leerla con read_file_content (muestra ~30 filas por hoja: agrupar).
- **Fecha del período en formato EE.UU. (20/11/2026, v1.29.1).** A veces TAP Feed exporta "Desde 11-17-2026 a 11-17-2026" (mes-día con guiones) en vez de "Desde 17/11/2026 a …". periodoTapfeed (app.js) acepta los dos: con "/" es día/mes, con "-" es mes-día, y si un número pasa de 12 ese es el día.
- **Stock con peso CARGADO (05/10/2026, v1.21.0).** Tapfeed da dos números distintos: "Uso ingrediente & premezcla"
  = peso **cargado** al mixer (lo que sale del depósito) y "Uso de ingredientes por grupo" = peso **entregado** a los
  corrales (menor: residuo en el mixer, balanza en movimiento; 04/10: 19.512 vs 19.456 kg). **Stock = cargado;
  consumo por corral / MS = entregado.** Cada día se suben los DOS PDF por el mismo botón (la app reconoce el informe
  por el título; el "Informe carga" de ~6 páginas se descartó: difícil de leer). Premezcla de un día (`accion:
  'premezcla'`, cargarPremezcla_): anula los consumos `TF-<fecha>-*` del día y registra `TF-<fecha>-<insumo>-P`
  (Nota "Tapfeed premezcla (peso cargado)"); el detalle va a la hoja **Tapfeed premezcla**. El informe por grupo de
  un día que ya tiene premezcla solo carga el detalle por corral (no toca stock); sin premezcla descuenta con el
  entregado (Nota "Tapfeed") y Resumen avisa "Stock del DD/MM/AAAA descontado con peso entregado (falta informe de
  premezcla)". Columnas del PDF de premezcla (pdf.js): Ingrediente, Real recuperar / cargado, Unidad, Seca
  recuperar / cargado, desviación, precio; control: suma = Total.
- **Ajuste de stock**: un PDF de premezcla del 21/09 a un día X = ajuste. Por insumo: cargado − consumo de
  Confinamiento registrado en el período (sin ajustes anteriores); la app muestra la cuenta (simular) antes de
  confirmar. Movimiento Consumo (positivo o negativo) con ID `AJS-<X>-…`, fecha X, destino Confinamiento; suma al
  acumulado y al saldo pero NO al consumo del día ni al promedio 7 días (esAjusteStock_). Un ajuste nuevo anula el
  anterior. Una premezcla diaria de un día ≤ X se rechaza (rehacer el ajuste). Referencia 21–26/09: Pre destete 6 kg,
  maíz 1 kg, silo 17 kg.
- Insumos ↔ Tapfeed por la columna "Nombre en Tapfeed" de la hoja Insumos (solo se edita en la hoja). **Puede
  tener varios nombres separados por punto y coma** (Tapfeed renombra: el 01/10 "Concentrado Desarrollo" pasó a
  "Concen Desarrollo"; agregado solo con agregarNombreTapfeed_). La coma no sirve de separador ("Maiz Molido DGM 1,2").
- **Cargar PDF de Tapfeed desde Claude (14/11/2026):** con el pedido del usuario se recargaron 11–13/11 por la app
  misma: servidor node en el scratchpad que sirve `docs/` + los PDF en 127.0.0.1 (la página pública no puede leer
  localhost), el usuario entra con su PIN en el panel del navegador y Claude llama `tfLeer(File)` + `tfConfirmar()`
  por javascript_tool (premezcla primero, después por grupo; un informe por llamada). Una acción temporal en doPost
  sin PIN la frenó el clasificador: no intentarlo. Para rehacer el PDF del informe diario: la conexión Drive de
  Claude SÍ pudo mandarlo a la papelera (trash_file) + borrar los "FALTA INFORME TAPFEED <día>.txt" del día y
  RemoteTrigger run de la tarea.
- Carga inicial (ingresos 2025/2026 y consumo del 21/09, sin PDF: acumulado de la tarea menos los PDF
  22–27): CSV "Registros Zehirut - carga inicial.csv" en la carpeta "Confinamiento ZEHIRUT"; el script
  lo importa solo en doGet y lo renombra "(importado)". Los datos no van al repo (es público).
- El script necesita el permiso de Drive (scope drive): tras agregarlo, el dueño reautoriza abriendo /exec.

## Tercer módulo: Combustible (desde 01/10/2026, reemplaza al de ZehirutApp)

Mismo motor y mismo recorrido que Stock: los insumos Nafta y Diesel (litro) tienen Módulo = "Combustible"
(columna nueva en Insumos) y los permisos son los de la columna Combustible de Usuarios. Consumo: Máquina
(hoja Máquinas = Bienes de Uso de las facturas, filtradas por combustible; u "Otro destino" con texto),
"¿Cuál?" si la máquina agrupa (Motos, Motosierras…), Trabajo (hoja Trabajos; obligatorio si "Pide
trabajo" = tractores), Estancia opcional (columna Finca). Columnas nuevas en Movimientos: Máquina, Equipo,
Trabajo, Finca. No se migró nada de ZehirutApp (arranca en cero el 01/10; stock inicial con Conteo).
Configurar (insumos de Stock) no toca los de Combustible. Sin Excel propio (la app solo registra).

## Horómetro (partes de tractores y generadores, 30/09/2026)

Tarjeta en Stocks debajo de Combustible; permisos = columna Combustible. Código: `apps-script/Horometro.gs` +
`docs/horometro.js` (mismo recorrido que Stock: lista de máquinas → ficha → formulario). Hoja **Horómetro**.
- Parte: fecha, máquina, trabajo (hoja Trabajos, lista cerrada), cantidad opcional en **ha o km**, unidad de
  negocio **CRÍA / RECRÍA**, horómetro inicio y final; horas = final − inicio (se ven al tipear). El inicio
  viene con el final del último parte de esa máquina; si no coincide (horas sin parte o superposición) o
  pasa de 24 h, pide confirmar. Corregir = anular + nuevo (mismas reglas que Movimientos).
- Máquinas: columna "Horómetro" de la hoja Máquinas (tractores Valtra, Massey, LS; generadores Caterpillar
  y DEPCO; los Yanmar salieron el 14/10/2026). No mueve stock: el control es litros ÷ horas con lo cargado en Combustible a la misma
  máquina (ficha: horas del mes por unidad de negocio, litros del mes, l/h).
- Trabajos (lista depurada por el usuario, única para Combustible y Horómetro): Caminería, Trabajos varios
  con traila, Trabajos varios con niveladora, Cargada de corral, Acarreo de fardos, Acarreos varios,
  Fumigación, Generador (energía), Bombeo, Aviación, Uso general, Trabajos de carpida, Recorrida, Aserraje,
  Trabajos de limpieza (agregados 30/09 con migraciones de una vez: agregarTrabajos_). **Solo desplegable, también en Combustible** (el script rechaza un trabajo que no esté en la lista);
  la edita solo quien tiene Configurar: "⚙ Configurar trabajos" al pie de Horómetro (catálogo tipo 'trabajos').
- Excel: Resumen (horas por unidad de negocio, litros, l/h por máquina) + una hoja por máquina con el
  formato de "Hora Tractor" de la planilla de rendición.

## Cuarto módulo: Sanidad (armado 30/09/2026; stocks reorganizados 01/10/2026)

Stock del depósito sanitario (uno solo, sin estancia). **Tres stocks = columna "Rubro" de Insumos, y el rubro dice
CÓMO se descuenta** (decisión 01/10: nunca mezclar en un stock ítems que bajan de formas distintas):
- 🧴 **Medicamentos** (ícono `docs/icons/vacuna.svg`): todo lo que se aplica a animales, incluidas hormonas y
  Progestar. El uso llega solo desde la app de la estancia; acá no hay Consumo (el script lo rechaza).
- **Materiales sanitarios** (`icons/materiales.svg`): alcohol, jeringas, guantes (latex y de tacto), Bagodryl,
  vainas, aplicador DIB. Consumo a mano acá; no se ofrecen en la app de la estancia (se mandan inactivos).
- 🧬 **Semen** (pajuelas): ingresos y conteos; el descuento por Servicios de IATF queda para más adelante.
- **IATF no es un stock: es la Indicación "Reproducción"** (planilla de inventario). Botón "🏷 IATF" al lado del
  buscador y chip IATF en la tarjeta; columna "Uso" en el Excel. "Insumos IATF" y la casilla "Baja en
  Registros" existieron 30/09 y se migraron una vez (migrarRubrosSanidad_, esquema 13).
Permisos: columna **Sanidad** de Usuarios (hoy solo Enrique = Administrar).
- Mismo motor que Stock (Módulo = "Sanidad"). Cada presentación es un producto distinto (CIDENTAL 250 ml ≠
  500 ml). Columnas "Contenido por unidad" + "Unidad del contenido" (frasco de 500 ml, caja de 100 un):
  el saldo se guarda en frascos **con decimales** y se muestra también en ml/un. Sin destinos (corrales).
- **Alta y edición de productos, de a uno** (pedido 30/09, la lista larga de Configurar era engorrosa): "➕ Nuevo
  producto" al pie de cada stock y "✏️ Editar datos del producto" en la ficha (acción
  'producto' → guardarProducto_ en Sanidad.gs, escribe solo esa fila).
  Permisos (03/11/2026, v1.27.0, pedido para Jose): **agrega productos nuevos quien tiene Sanidad = Cargar o más**;
  editar uno existente, Sanidad = Administrar o Configurar (`puedeProducto` en app.js, mismo control en el script). Cambio de nombre con movimientos (03/10):
  en Semen y Materiales sanitarios se renombran también sus movimientos (columna Insumo); en Medicamentos no
  (la app de la estancia lo nombra así): se desactiva y se crea otro.
- Lista inicial: `apps-script/Sanidad.gs` (PRODUCTOS_SANIDAD, 98 productos de la hoja INVENTARIO de la
  planilla "Inventario y stock de medicamentos"), se agrega una sola vez (esquema 7). Después se edita
  desde la app (ver "Alta y edición de productos"); cambiar "Stock" pasa un producto a otro rubro.
- **Dispositivos en unidades** (v1.20.8, 04/10/2026): un producto que viene en paquetes/cajas de
  unidades (`contenido` + `unidadContenido` = un, sin ser semen; ej. REPRO ONE de a 10) muestra el saldo
  en unidades sueltas ("378 un") y la presentación abajo ("37,8 paquetes"), porque se usa de a uno.
  Ingresos y conteos se siguen cargando por presentación (`enUnidades`, `infoInsumo().ver`).
- **Principio activo = desplegable** (v1.20.7, 04/10/2026): en el alta/edición de producto se elige de los
  principios que ya existen, o "+ Nuevo…" para escribir uno de verdad nuevo; al guardar, si es igual o muy
  parecido a uno de la lista (sin acentos ni espacios, hasta 2 letras de diferencia, o uno contiene al otro)
  ofrece usar el existente (`principioParecido`). Motivo: la app de la estancia agrupa las hormonas de IATF
  por principio activo — un "Bucerelina" mal escrito quedaría fuera de la fila "Buserelina GnRH". El
  principio "GnRH" pasó a "Buserelina GnRH" en el esquema 18 (mismo día).
- Ficha del producto (columnas Principio activo, Indicación, Laboratorio, Proveedor, Dosis base, Peso base
  en Insumos, de la hoja INVENTARIO; esquema 11). Pantalla (v1.20.0, 03/10; antes solo se veía lo buscado y al
  usuario le resultó incómodo, sobre todo en Semen): **lista corta de lo que hay en stock** (saldo ≠ 0, incluye
  negativos), una línea por producto (nombre, en gris principio activo · proveedor, saldo), alfabética; tocándola se abre
  la ficha. Los que están en cero, detrás de "Ver también sin stock (N)". El buscador (nombre comercial,
  principio activo, laboratorio, proveedor o indicación) filtra y, buscando, muestra también los en cero y los
  desactivados (chip "Desactivado", para reactivarlos desde la ficha). Desactivado y en cero = no aparece.
  Esquema 15 (03/10, una sola vez, propiedad SEMEN_CERO_V15): se desactivaron los Semen con stock 0.
  Esquema 16 (03/10, una sola vez, propiedad GENETYX_V16): factura Genetyx 001-001-0005446 (kit IATF entregado
  22/09/2026): 7 productos nuevos (FACTURA_GENETYX en Sanidad.gs) con Conteo 0 + Ingreso del 22/09 (IDs GTX5446-n-C/I).
  Unidad "paquete" (Repro One, paquete de 10 dispositivos) agregada a UNIDADES_SAN.
  Esquema 17: ECGEN 5000 UI = frasco de 25 ml (polvo + 25 ml de diluyente, 200 UI/ml, ficha GlobalGen).
  **En Semen** (v1.20.1/.4) la línea gris es cabaña · proveedor (columna Laboratorio, que en Semen se llama "Cabaña" en la
  ficha y el formulario), y un producto nuevo arranca en pajuela / un (en los otros stocks, frasco / ml).
  El Ingreso trae el proveedor de la ficha.
- Excel por rubro: Resumen +
  Movimientos, con Unidad de negocio **PATRIMONIAL** (decisión del contador), sin hoja por producto.
- **Conexión con la app de la estancia** (`Proyectos Claude\estancia-app`, sección "Sanidad ↔ Registros
  Zehirut" de su CLAUDE.md): su servidor llama cada 15 min `accion: 'estancia'` con la clave compartida
  (propiedad CLAVE_ESTANCIA; se fija una sola vez con `accion: 'claveEstancia'`). Manda el total por
  día × producto de 30 días y recibe la lista de productos (Registros es el dueño de la lista; allá no
  se crean productos). Acá queda un Consumo por día × producto, ID `SAN-AAAA-MM-DD-<producto>`,
  "Cargado por" = "App de la estancia", reescrito en cada llamada (en el lugar; si ya no hay
  aplicaciones, anulado). Cuenta desde el primer conteo de cada producto; si el producto nunca se
  contó, desde su primer ingreso (04/10/2026: Adaptadores y semen tenían solo ingresos y no se les
  descontaba nada). Esos consumos no se corrigen
  ni anulan desde la app (se corrigen allá). Lo que no se pudo descontar (producto desconocido, unidad
  distinta) se ve arriba de la lista y en la hoja Registro. Código en `apps-script/Sanidad.gs`.
- **Más adelante (verlo aparte):** descontar semen y hormonas al cargar un Servicio de IATF.
- **Etiqueta del consumo por categoría (24/12/2026, v1.30.7):** la nota dice "1.855 ml · 200 vacas, 3 terneros hembra" en vez
  de "203 animales". La estancia manda `categorias: {VACA: 200}` en cada consumo (la categoría que tenía cada animal ese día);
  sin eso, sigue "N animales" (`textoAnimales_`). Los consumos de más de 30 días quedaron con la etiqueta vieja.
- **INDUSCIO duplicado (02/12/2026, v1.29.6, implementación @164):** José creó "INDUSCIO" (sin presentación, 20 ml) con un
  Ingreso de 50 frascos del 17/11. induscioUnaVez_ (propiedad induscio1) pasó ese ingreso a INDUSCIO 20 ml y borró la fila;
  INDUSCIO 50 ml e INDUSCIO 20 ml quedan. Borrar un producto = tarea única (la app solo desactiva).
- **Productos que se aplican a ojo (16/12/2026, v1.30.3):** Cidental 250/500, Bertac (1 L y 500 ml), Umbicura, Galmetrin Plus spray,
  Tintura de yodo y Nopietin pasaron de Medicamentos a Materiales sanitarios (aOjoAMaterialesUnaVez_, propiedad aOjoMateriales1; corrió con la @194, la @191 salió sin esta función):
  no se sabe cuánto va a cada caravana, la baja se carga a mano acá. Quique llama "Insumos veterinarios" a ese stock.
  Galmetrin pomada pasó después, el mismo día (v1.30.5, propiedad aOjoMateriales2).
- **Ojo con la fecha de los conteos (11/11/2026):** el stock arranca en el primer conteo; un consumo de la estancia con
  fecha anterior no se descuenta. Caso: conteo de Brangus Negro Robusto (193, cargado 03/11 9:22 con fecha 03/11) y la
  IATF PRIMAVERA 2026 de L5-L7 con fecha 02/11 → no se descontaba. conteoRobustoUnaVez_ (propiedad conteoRobusto1)
  pasó el conteo al 01/11.
- **Resumen del confinamiento para la estancia (28/10/2026, `apps-script/Confinamiento.gs`):** `estancia_` devuelve además
  `confinamiento`: lo que `publicarDatosInforme_` ya calculó (stock de insumos con consumo esperado y días de stock, último
  Tapfeed, días sin Tapfeed, avisos de premezcla, alerta de stock y la hoja Corrales de Datos base), guardado en la propiedad
  RESUMEN_ESTANCIA, más los días sin PDF de informe (títulos de la carpeta de informes). Lo usa el conector de IA de la estancia
  (stock_actual, insumos_a_pedir, dias_faltantes_informe, diferencias_confinamiento). Registros sigue siendo el dueño de esos
  números; no cambia ninguna planilla ni la tarea del informe.
- Arranque: cuando el usuario actualice su planilla, se carga el stock inicial como Conteo.
- **Ítems de facturas → stock (16/11/2026, v1.28.0, `apps-script/FacturasStock.gs`; pantalla en `docs/facturas.js`).**
  Pedido del usuario: la foto de una factura de veterinaria carga sola los ingresos de Sanidad. Sin cambios en ZehirutApp:
  `zehirut_` llama a `facturaStockTrasZA_` después de guardarFactura / actualizarFactura / eliminarFactura /
  obtenerDetalleFactura (al detalle le agrega `stock`). Hojas nuevas (se crean solas):
  **"Equivalencias de facturas"** (clave proveedor = RUC sin DV, o nombre normalizado; clave ítem = `C:`código y
  `D:`descripción normalizada → Insumo + Factor; `(no es stock)` también se aprende) y **"Facturas al stock"** (una
  fila por ítem de cada factura que participa; que tenga filas = participa; guarda la fecha de ingreso cambiada).
  - Al guardar: si algún ítem tiene equivalencia, se parece a un producto (`sugerirProducto_`: nombre seguido o
    todas sus palabras) o el proveedor es "sanitario" (tiene equivalencias o figura como proveedor de un producto),
    la factura participa: lo conocido entra como Ingreso `FAC-<facturaId>-<ítem>-<marca>` (fecha = la de la factura,
    "Cargado por" = quien la cargó), lo demás queda "Por asignar". guardarFactura no devuelve el ID: se busca con
    listarFacturas (N° sin guiones + proveedor). Facturas sin nada de stock no hacen ninguna consulta extra.
  - Fletes y servicios (`SERVICIO_FAC`: flete, servicio, transporte, envío, acarreo, honorarios, mano de obra,
    consulta) sin equivalencia aprendida → "No es stock" directo, sin preguntar (v1.29.2, 20/11/2026). Las filas
    viejas "Por asignar" de fletes se pasan a "No es stock" al armar el aviso (facturasPorAsignar_, v1.29.3).
  - Detalle de la factura (Sanidad ≥ Cargar): cada ítem muestra su estado; "✓ Es X" (sugerido) u "Otro…" abre el
    selector (buscador + factor "1 en la factura = N unidades del stock") o "No es stock". Acción `facturaStock`
    (op asignar / fecha / activar), que pasa por ZA.obtenerDetalleFactura (controla que pueda ver la factura).
  - Corregir la factura recalcula (lo distinto se anula y se carga de nuevo); eliminarla anula sus FAC-.
  - **Genetyx (03/12/2026, `genetyxFacturasUnaVez_` en Code.gs, propiedad `genetyx3fac`, implementación @178):** las facturas
    001-001-0006553 (15/10) y 001-001-0007011 (16/11) ya estaban en el stock por ingresos a mano (José 22/10 con "7338" y
    17/11 sin N°): a esos 14 ingresos se les puso el N° completo, así al cargar las facturas quedan "Ya cargado a mano".
    Ítems de Genetyx aprendidos por código (GG… → su producto, factor 1; kits K…, conservadoras MT… y 11NITRO = no es stock).
    Ojo: una `const` global de Code.gs NO puede usar constantes de FacturasStock.gs (carga después): rompe todo el script.
    04/12: Claude cargó las 3 (0006553, 0006883 nitrógeno, 0007011) con autorización de Quique, a su nombre, PATRIMONIAL,
    crédito 30 días (acceso temporal, ya borrado; implementación @180). Resultado: 6 + 6 "Ya cargado a mano", 0 ingresos nuevos.
  - No duplica: Ingreso a mano del producto con el mismo N° de factura, o "sin factura" con igual cantidad y ±20 días
    (a ese se le pone el N°) → estado "Ya cargado a mano".
  - Facturas cargadas ANTES del 16/11 no se tocan solas (su stock ya se contó): en su detalle, "Pasar ítems al stock".
  - Aviso en Sanidad (`facturasPorAsignar` en datos_) con botón a la factura. Solo módulo Sanidad (MODULOS_FAC_STOCK);
    para sumar Stock de insumos alcanza con agregarlo ahí y en `productosStockFac` (app).
  - Prueba local: `dev/servidor-prueba.js` + llamadas a /api (guardar, asignar, corregir, fecha, eliminar, a mano).
  - **Presentación (17/11/2026, v1.28.2, pedido del usuario):** `presentacionFac_` lee los ml del ítem ("50 ML", "250 ML-50 DS",
    "2,5 L", "500 CC"). La sugerencia nunca propone un producto de otra presentación y, con la misma, acepta solo la marca
    ("BOVISAN 250 ML" → "BOVISAN TOTAL 250 ml"; si dos empatan solo por marca, no sugiere). En el selector: chip verde/naranja
    con la presentación de cada producto, aviso amarillo y confirmación si se guarda uno que no coincide.
  - 16/11/2026, con OK del usuario, se borraron para recargarlas como prueba real: Consultpec 001-001-0023685 (Id
    261115085754) y Market 001-001-0019156 (Id 261116155813), sin pago, Albor ni comprobantes (función temporal, ya sacada).
    Recargada, Market quedó Id 261116175929; el usuario dijo haber asignado B12 y Suiferro, pero en el servidor no quedó NADA
    (sin equivalencias, ingresos ni Registro) → causa sin aclarar. Se borró de nuevo (17/11, pedido del usuario). Desde entonces
    cada pedido `facturaStock` (también los rechazados) queda en Registro (`facturaStockConRegistro_`).
  - **Primera prueba real OK (16/11/2026, 18:22-18:26):** Market 001-001-0019156 (Id 261116182237: B12 y Suiferro +12) y
    Consultpec 001-001-0023685 (Id 261116182613: Adaptador Vit/Min +6, Bovisan Total 250 +10 y 100 +2, Curacef Duo +10),
    asignadas a mano la primera vez. Consultpec trae código de producto (02-144…) → equivalencia por código.
  - **Lote y vencimiento (17/11/2026):** `descSinLote_` saca "L: …", "RS…" y "V: dd/mm/aaaa" de la clave D: (cambian en cada
    compra). Las equivalencias viejas (clave con lote) valen también sin lote al leerlas (entradas `virtual`).
  - **Stock de insumos (17/11/2026, v1.29.0, pedido del usuario):** MODULOS_FAC_STOCK = Sanidad + Stock (Semen ya estaba: es
    un rubro de Sanidad). Fuera: Combustible, producción propia y por estancia (Fardos) → `productosFacStock_` / `productosStockFac`.
    Presentación generalizada a { n, u }: ml por frasco (Sanidad) o kg por bolsa (`kgUnidad` si la unidad no es kg; "X 40 KG").
    Los insumos llegan antes que la factura y se cargan a mano: un Ingreso "sin factura" del mismo insumo, ±20 días y hasta 5%
    de diferencia de cantidad (el más parecido) se toma como "Ya cargado a mano" y se le pone el N° de factura (no suma).
    Aviso de facturas por asignar también en la pantalla de insumos; asigna quien tiene Stock o Sanidad ≥ Cargar (Osmar incluido).
  - **kg o bolsas (25/11/2026, v1.29.5).** Baris factura en kg y "✓ Es Balanceado Pre destete" guardaba factor 1 → 33.000 kg
    entraron como 33.000 bolsas (facturas 001-001-0001101 y 0001139). Para insumos de Stock por bolsa (kgUnidad > 1,
    `porBolsaFac`) el "✓ Es X" ya no guarda directo: abre el ítem con "La factura cuenta… kg | bolsas de N kg" (adivina kg si el
    ítem no dice "X 40 KG" y la cantidad es ≥ 5 bolsas) y muestra cuántas entran; el factor es 1/kgUnidad o 1. Los dos ingresos y
    la equivalencia de Baris se corrigieron en el lugar (preDesteteKgUnaVez_, propiedad preDesteteKg1: 33.000 → 825, ID nuevo
    igual al que calcula sincronizarFacturaStock_, sin anulados).
  - **Revisión de Concentrado Desarrollo (25/11/2026):** las 4 facturas de Baris (938, 970, 995, 1022 = 115.000 kg = 2.875 bolsas)
    están todas como ingreso; ninguna de noviembre (el ingreso de 1022 se cargó el 10/11 con fecha 21/10). Nada borrado ni
    reemplazado. Saldo −64 bolsas al 25/11 → falta cargar algún ingreso (camión de noviembre sin factura, o carga offline).

## Excel (Stock y Combustible; Sanidad ver arriba)

Bajar lo registrado NO es un reporte (aclarado por el usuario 28/09): botón "📥 Bajar Excel" al pie de las
tarjetas (todos los que ven el módulo), período desde/hasta. exportarExcel_: Resumen (saldo inicial,
entradas, salidas, saldo final, kg), una hoja por insumo/estancia con el formato de las planillas de
siempre (Fecha | Destino | Cód. bien de uso | Trabajo | Estancia | Salida | Entrada | Saldo con fórmula; el
primer conteo = "Stock inicial", los demás = "Ajuste por conteo" con la diferencia) y Movimientos (tabla
plana). **Cód. bien de uso = código de Bienes de Uso de ZehirutApp, el que usa Albor** (en combustible
sale de la máquina). Se arma en un Sheet temporal y se exporta a xlsx (scope script.external_request).

## Segundo módulo: Lluvias

Una sola pantalla (sin pestañas): el día (‹ › entre días con lluvia; ambas estancias con barras),
botón "Compartir por WhatsApp" (navigator.share en el celular, wa.me en la PC; día + acumulados de
temporada y año con barras ▓░ entre ``` como en ZehirutApp), acumulados con barras (mes actual, temporada
actual "26-27" y total de la temporada anterior "25-26" para comparar; sin el año, pedido 28/09; el
rótulo va al lado de cada barra, sin leyenda). WhatsApp: día + temporada actual y anterior, misma escala. "Cargar lluvia" abre el formulario y vuelve al día cargado. Sectores con su
referencia (C Central, D Retiro / B Retiro, D Confi, E Central). La Paciencia tiene sectores A, B, C, D (pluviómetro nuevo, 05/10/2026), E, F.

Ya existe en ZehirutApp (`Lluvias.js`: planilla "Registro de Lluvias Zehirut S.A.", sectores por
estancia, ID AAAAMMDDFINCASECTOR, resumen año / temporada set-ago). Se integra acá; Osmar con
acceso total.

## Facturas y Fondo fijo (abiertos a todos desde 01/10/2026; en ZehirutApp quedaron ocultos)

- **Navegación (pedido 01/10/2026):** en el inicio el grupo se llama **Registros contables** (antes Comprobantes) y
  tiene tres tarjetas: **Comprobantes** (abre "Carga de comprobantes": Factura, Anticipo a proveedor, Pago sin
  factura), **Ver facturas** (buscador; **no carga nada hasta que se busca algo o se elige un mes**; el texto busca en
  N°, proveedor, RUC y **los ítems** —cada palabra en la descripción o el código, sin importar tildes— y muestra
  el ítem encontrado; el Excel usa el mismo filtro: `ZA.facturasQueCoinciden`, desde ZA 142) y Fondo
  fijo. Factura y Anticipo abren el selector de archivo en el mismo toque (`#fac-elegir`, sin `capture`:
  el celular ofrece sacar foto o elegir archivo; la compu, el explorador). `ui.fac.raiz` = pantalla de
  entrada (tipo | lista): la flecha vuelve ahí y después al grupo; al guardar se vuelve a la raíz.

- No se copia la lógica: el script usa **ZehirutApp como biblioteca** (símbolo `ZA`, versión fija en
  `appsscript.json`, hoy 160). Misma planilla, carpetas de Drive y clave de Gemini; los permisos
  salen de la hoja Usuarios de ESTE Sheet (ver "Una sola planilla de usuarios"). La web de ZehirutApp quedó
  apagada (v137: solo muestra un botón a Registros); el proyecto sigue como biblioteca y para el mail diario.
  v138 (01/10): sin Index.html ni Combustible.js; la planilla vieja de usuarios y la hoja "Combustible
  Movimientos" se mandaron a la papelera (ZA.limpiarObsoletos, llamada una vez desde limpiarObsoletos_). Lo que se carga acá aparece en ZehirutApp y al revés.
- El cliente llama `accion:"za"` con `fn` + `args`; el script solo deja pasar las funciones de
  `ZA_PERMITIDAS` y reemplaza `"__PIN__"` por el PIN de la sesión. UI en `docs/facturas.js`.
- **Abierto a todos (01/10/2026)**: sin modo prueba. Ve los módulos quien tiene Facturas o Fondo fijo en
  Usuarios; lo que puede hacer lo deciden los permisos de ZehirutApp. En ZehirutApp (v135) los botones de
  Comprobantes y Fondo fijo quedaron ocultos con un aviso que manda acá (su código sigue: es la biblioteca).
- **Una sola planilla de usuarios (01/10/2026): la hoja Usuarios de este Sheet.** ZehirutApp (biblioteca,
  versión 136+) lee de acá los permisos (Facturas: Ver / Cargar / Propias / Administrar = además eliminar;
  Fondo fijo: Ver; Lluvias: Cargar) y los correos del aviso diario (columnas **Email** y **Recibe avisos**).
  La planilla vieja "Usuarios - Zehirut S.A." ya no da permisos; se leyó una vez (migrarUsuariosZehirut_) para
  traer correos, avisos y usuarios activos que faltaban. El alta automática desde ZehirutApp se sacó.
- **Cada vez que ZehirutApp publica versión nueva** que toque facturas/FF: subir el número de versión
  de la biblioteca en `appsscript.json`, `clasp push --force` + update-deployment.
- Scopes nuevos (calendar.events, send_mail, scriptapp, que usa la biblioteca): el dueño corre
  `autorizar()` desde el editor.
- **Mail diario de facturas (26/10/2026, v1.21.11): lo dispara Registros.** El disparador propio de ZehirutApp
  dejó de mandarlo después del 02/10 (no se puede ver desde acá: ScriptApp no está autorizado). Ahora el primer
  doPost desde las 8:00 (Asunción) de cada día llama a `ZA.revisarYNotificarComprobantesNuevos` (avisoFacturasDiario_,
  propiedad AVISO_FACTURAS_REVISADO); la idempotencia real es ULTIMO_AVISO_ENVIADO en las propiedades de la biblioteca,
  así que si el disparador viejo revive no hay mails dobles. Un error queda en la hoja Registro.
  "Nuevas" = cargadas ayer u hoy **menos los Ids que ya salieron en el último mail** (propiedad ULTIMO_AVISO_IDS,
  03/11/2026, v1.27.1, ZA 152): antes, lo cargado un día antes del mail salía ese día y otra vez al siguiente.
  Requiere el permiso send_mail autorizado en Registros (autorizar() lo pide; el dueño lo aceptó el 26/10/2026).
  **Ojo con fechas a través de la biblioteca:** si Registros abre la planilla y le pasa la hoja a ZA, los Date llegan
  de otro contexto y `instanceof Date` falla en ZA (salen como "Fri Oct 23 2026…"); que ZA abra la planilla él mismo.
- Fotos: se achican solo si pasan de 2400 px de lado mayor (JPEG 0,88) para que Gemini lea bien; los
  PDF no se tocan. Pendiente fase 2: cola offline de fotos ("pendiente de leer").
- **Facturas a crédito (31/10/2026, v1.22.0, ZA 143; código en `ZehirutApp/Pagos.js`; tarjeta 📅 "Facturas a crédito"
  desde v1.22.3, antes 💳 "Facturas a pagar")**: cuarta tarjeta de Registros
  contables. Solo "Factura Crédito"; vencimiento = fecha + días de crédito (sin días: 30 por defecto, sin marcar
  nada aparte, pedido del usuario). Pendientes en 3 grupos (vencidas / próximos 7 días / más adelante) con total por
  moneda; filtro Pagadas (últimas 300). **Vista por proveedor (v1.23.0, pedido del usuario):** una línea por proveedor
  (mismo RUC o, sin RUC, mismo nombre) con su total y aviso (vencidas / próximo pago), ordenados por urgencia; se
  despliega con sus facturas; los de crédito por mes (creditoPorMes) muestran sus facturas por "Pago del DD/MM" con
  subtotal. Pagadas: también por proveedor, el último pagado primero. **Varias juntas (v1.24.0, ZA 146):** quien marca pagos ve una
  casilla al lado de cada factura pendiente (y "todas" en cada "Pago del"); con alguna tildada aparece abajo la barra
  "✓ Marcar pagadas" → una fecha y forma de pago para todas (ZA.marcarFacturasPagadas, todo o nada). v1.24.1: en Pendientes los proveedores
  arrancan **abiertos** (casillas a la vista sin tocar nada; se pueden cerrar) y cada proveedor tiene su casilla para
  tildar todas sus facturas (antes, cerrados: el usuario no encontraba las casillas). Ve la lista quien ve facturas; con "Propias" (Osmar) solo las suyas. **Marca
  pagada** (fecha + cómo se pagó) o desmarca solo quien tiene la casilla **"Marca pagos"** en Usuarios (esquema 23:
  Enrique, Natalia, Raquel; nunca con Propias); se hace desde el detalle de la factura, y al subir una transferencia
  o recibo a una factura a crédito pendiente la app ofrece marcarla. Columnas nuevas en Facturas (24-28):
  Vencimiento, Pagada, Fecha de pago, Pagada con, Pagada por → salen solas en el Excel de Ver facturas. El evento del
  calendario se renombra "✓ PAGADA - …" (sin recordatorios) y se mueve si se corrige fecha/días (se busca por título).
  **Mail de vencimientos (v1.25.0, ZA 147, `ZehirutApp/AvisoVencimientos.js`):** aparte del mail de facturas cargadas
  (que ya no lleva vencimientos), solo a quien tiene la casilla **"Aviso vencimientos"** en Usuarios (esquema 24: solo
  Enrique; esquema 25 la destildó en su segunda fila, Facturas = Ver, correo laprudencia.com.py: llega solo a su
  Gmail; **esquema 28: lo reciben Quique, Enrique y Natalia**, OK del usuario). Sale cuando una factura pendiente entra en los 7 días antes de vencer (una vez por fecha de vencimiento,
  propiedad AVISO_VENC_FECHAS de la biblioteca; si un día no corrió, sale al siguiente); arriba el total pendiente y las vencidas, después lo que vence, abajo
  todo lo pendiente por proveedor (sin saludo ni botón, v1.25.1). Lo dispara avisoFacturasDiario_ (primer doPost desde las 8). Limpieza
  inicial: `ZA.marcarPagadasAnterioresA(fecha)` = vencidas antes de esa fecha quedan pagadas con "Carga inicial". **Hecho 31/10/2026 (v1.22.1,
  marcarPagadasViejas_, propiedad PAGOS_CORTE):** corte = vencidas antes del 31/10/2026 → 51 de 87 quedaron pagadas.
  **Crédito por mes (31/10/2026, v1.22.2, ZA 144):** Chaco Poty SACI cobra lo facturado en un mes el **5 del mes +2**
  (enero → 5/3), sin importar los días de crédito; se reconoce por el nombre (REGLAS_VENCIMIENTO_PROVEEDOR en
  ZehirutApp/Calendario.js; otro proveedor así = agregar una línea + ZA.recalcularVencimientosProveedores). Una vez
  (recalcularVencChaco_, propiedad VENC_CHACO): 43 vencimientos recalculados, 8 "Carga inicial" volvieron a pendientes.

- **Facturas repetidas (06/11/2026, v1.27.4, ZA 154):** el N° se compara normalizado (sin guiones, espacios ni ceros de
  relleno: "001-001-0001234" = "0010010001234" = "1-1-1234"; RUC igual) — `normalizarNumeroFactura` / `buscarFacturaDuplicada`
  en `ZehirutApp/Código.js`. Si las dos tienen timbrado distinto, no es la misma. **Ya no se puede "cargar igual"**: al leer
  avisa y descarta; `guardarFactura` (con LockService) y `actualizarFactura` lo vuelven a chequear y rechazan.
  Al 06/11 había 2 cargadas dos veces (Chortitzer 006-001-0034030 y Tonina 010-001-0012087, la segunda de cada una por Osmar); el 09/11/2026, con OK
  del usuario, se borraron las de Osmar (Ids 261009170313 y 261019081251, sin comprobantes ni anticipos; carpetas a la papelera).

- **Año mal leído y proveedor único (03/12/2026, v1.29.7, ZA 156):** aunque el prompt le da la fecha de hoy, Gemini siguió
  leyendo 2024 por 2026 (13 facturas, casi todas de Osmar, una de 2020 y dos de 2023). Ahora en `ZehirutApp/Código.js`:
  `revisarFechaLeida` (año que no es este ni el anterior → se cambia solo, con aviso amarillo en el formulario),
  `validarFechaFacturaNueva` en guardarFactura (rechaza otro año o fecha a futuro) y en facturas.js un cartel "¿La fecha es
  correcta?" si queda a futuro o de hace más de 90 días. Proveedor: `resolverProveedorLeido` busca en catálogo Proveedores +
  facturas anteriores: RUC conocido → su nombre; mismo RUC sin dígito verificador → RUC y nombre más usados; mismo nombre sin
  puntuación ni forma societaria (`claveNombreProveedor`: "S.A.C.I." = "SACI" = "SAECI") → RUC y nombre más usados; si cambia
  el RUC, avisa. Pasó con Chaco Poty (RUC leído 80029756-1, 80029754-3, 80028756-3). El catálogo ya compara RUC normalizado.
  Corrección única (función temporal en doGet, ya sacada; propiedad FIX_FACTURAS_0312): 16 facturas (13 fechas + Chaco Poty →
  "CHACO POTY SACI" 80029756-3, Cacique y Covepa al nombre más usado), ítems, vencimientos, calendario, archivo y carpeta en
  Drive (nombre y mes). Chaco 001-005-0101361 y 001-006-0117627 volvieron a pendientes (la limpieza del 31/10 las había dado
  por pagadas por el año mal leído). GENETYX 001-001-0005446 (26/06/2026, cargada 03/10) se dejó: la fecha es real.

- **RUC con dígito verificador y repetidas (16/12/2026, v1.30.2, ZA 159):** Chaco Poty volvió a partirse ("SA COMERCIAL INDUSTRIAL"
  80029758-3 ×4, "S.A.C.I." 80029754-3 ×1): un RUC mal leído guardado una vez quedaba en el catálogo como proveedor conocido, y con
  otro RUC la repetida no se detectaba (las 5 eran facturas ya cargadas). Ahora `rucValido` (módulo 11) en `ZehirutApp/Código.js`:
  un RUC inválido nunca es "conocido" si hay otro mejor ni entra a la hoja Proveedores; se busca por RUC base, nombre
  (`claveNombreProveedor` también corta "SA COMERCIAL INDUSTRIAL") o RUC a 1-2 dígitos + nombre que empieza igual; si no, avisa.
  `corregirProveedorConRucMalo` lo repite al guardar y corregir. `buscarFacturaDuplicada(hoja, datos, excluirId)`: también es repetida
  con mismo N° + fecha + monto (aunque cambie proveedor o timbrado), mismos últimos 7 dígitos + proveedor + fecha + monto, o timbrado
  que difiere en 1-2 dígitos. Único RUC inválido que queda: GOMERIA JAKARE 7549578-8. Corrección única hecha (propiedad fixChaco1612).
  Con el OK de Quique se borraron 6 repetidas de Osmar (fila, ítems y carpeta a la papelera; propiedad borrarRep1612; quedó la primera
  carga): Chaco Poty 0106044, 0159174, 0126419 (×2) y 0159667, y Gestion de Servicios 065-001-0095015.

- **Calendario de vencimientos (16/12/2026, v1.30.4, ZA 160; `ZehirutApp/Calendario.js`):** hasta ese día **nunca** se había creado un
  evento en zehirutsa@gmail.com (comprobado: calendario sin eventos de vencimiento, ni borrados). Dos causas: `calendar.events` estaba en
  el manifiesto pero el dueño nunca lo había aceptado, y `CalendarApp.getCalendarById` pide el permiso más amplio `calendar`; el error se
  tragaba. Ahora se usa la API (servicio avanzado `Calendar`, en los dos `appsscript.json`) y alcanza `calendar.events` (aceptado el
  16/12 con autorizar()). **No volver a CalendarApp.** `sincronizarEvento(f, anterior)` deja el evento como la planilla (crea si está
  pendiente, corrige, marca "✓ PAGADA", borra si deja de ser a crédito); cada evento guarda el Id de la factura (propiedad privada
  `facturaId`). `eliminarFactura` borra el evento (si queda otra copia de la misma factura, se lo pasa). Un fallo no frena nada y queda en la
  hoja Registro: Acción "Calendario de vencimientos", Resultado "Error". `ZA.completarEventosVencimiento(simular)` crea los que faltan y
  corrige los demás sin duplicar (true = solo cuenta): correrla si aparecen errores en Registro. El 16/12 creó los 50 pendientes.
  **APAGADO el 21/12/2026 (v1.30.6, ZA 161), pedido de Quique:** un evento por factura era demasiado; alcanza el mail de
  vencimientos (sin cambios). `CALENDARIO_ACTIVO = false` en Calendario.js hace que `conCalendario` no haga nada.
  `ZA.borrarEventosVencimiento()` borró todos los eventos (una vez, borrarCalendarioUnaVez_, propiedad borrarCalendario2112;
  comprobado: quedaron 0). Para volver a prenderlo: true + `ZA.completarEventosVencimiento()`. No prenderlo sin que lo pida.
- **Varias sesiones publicando a la vez (16/12/2026):** `clasp push` pisa todo HEAD y `update-deployment` congela lo que haya en HEAD en ese
  momento: la @191 "v1.30.3" salió sin su propio cambio (entró en v1.30.4). Antes de publicar, bajar HEAD y comparar; después de publicar,
  bajar la versión (`clasp pull --versionNumber N` en otra carpeta) y comparar con el repo.

- **Facturas sin foto (07/12/2026, v1.30.1, ZA 158; `ZehirutApp/FacturasSinFoto.js`):** con mala señal guardarFactura
  guardaba pero la respuesta no llegaba; la app decía "No se pudo guardar" y al tocar Cancelar/flecha `descartarArchivo`
  mandaba la foto a la papelera (CHACO POTY 002-003-0099942, MOPC 7211, TOBIANO 001-001-0004366; recuperadas el 07/12).
  Ahora: `descartarArchivo` nunca borra la foto de una factura guardada (por link o carpeta; avisa "ya estaba guardada");
  después de un error al guardar, facturas.js pregunta `buscarFacturaPorArchivo` y si quedó, sigue como guardada; el
  detalle muestra la foto por el link si no está en la carpeta y `faltaFoto` → aviso rojo; avisoFacturasDiario_ llama
  `ZA.avisarFacturasSinFoto` (avisoSinFotoConRegistro_): lo cargado en 40 días, foto en papelera de factura guardada → la
  recupera; sin foto → mail SOLO a edelfante@gmail.com (pedido del usuario; `AVISO_SIN_FOTO_PARA`), una vez por factura
  (propiedad AVISO_SIN_FOTO_IDS de la biblioteca). Pago sin factura (SinFC_) sin archivo no cuenta. Sin foto y sin
  recuperar (borradas de la papelera): MOPC 50166, Ferreventas 004-003-0056628, Ecoservice 001-001-0005544 (ago-set).

- **Anticipos en Ver facturas (03/12/2026, v1.30.0, ZA 157):** selector "Facturas / 💸 Anticipos" arriba de Ver facturas (no
  hay otro botón). Anticipos: "Sin factura" (Estado ≠ "Vinculado", del más viejo al más nuevo, total por moneda, chip
  "Espera factura hace N días", naranja pasados 30) y "Vinculados" (últimos 100, con botón a cada factura). Cada uno con
  📥 Comprobante (descargarArchivoAdjunto). Servidor: `listarAnticipos(pin, {vinculados})` en ZehirutApp/Código.js, permiso
  verFacturas y misma regla Propias que las facturas (facturaVisiblePara con usuario y proveedor del anticipo).

## Usuarios (inicio)

- **Quique y Don Enrique** (31/10/2026): el que usa y pide cambios en la app es **Quique Delfante** (su fila se llamaba
  "Enrique Delfante" hasta el esquema 27, que la renombró; lo cargado antes sigue con el nombre viejo)
  (Gmail, todo en Administrar, Configurar) y el otro es **su papá, Don Enrique** (correo laprudencia.com.py, todo en Ver,
  recibe el mail diario de facturas cargadas). Nunca tildar algo "para Enrique" por nombre: usar la fila con
  Facturas = Administrar (esquemas 25 y 26 corrigieron Aviso vencimientos y Marca pagos tildados en las dos).
- **Quique Delfante**: todo. **Enrique Delfante** = su papá, solo Ver.
- **Configurar** (casilla en Usuarios): editar listas de insumos y destinos. Solo Enrique (pedido 28/09).
- **Osmar Acosta**: todos los registros (stocks, lluvias, combustible, fondo fijo) con las mismas
  limitaciones que tiene en ZehirutApp para facturas (ver solo las propias, no eliminar).
- **Regla de "Propias" + columna "Ve también proveedor" (01/11/2026, v1.25.6, ZA 149, esquema 29):** con Facturas =
  Propias, la persona ve una factura si **la cargó ella O si el proveedor está en su "Ve también proveedor"** (texto en
  Usuarios, varios separados por coma; se compara sin tildes, mayúsculas ni espacios, así "CHACO POTY" vale para
  "Chaco Poty SACI"). Vale para todo: Ver facturas, detalle, buscar, Excel, Facturas a crédito, comprobantes del mismo
  proveedor, Albor, **adjuntar NC/recibos/transferencias** (procesarComprobanteAsociado) y vincular anticipos. Sigue sin
  poder eliminar ni marcar pagadas, y **"Corregir datos" solo en lo que cargó ella** (v1.25.7, ZA 150:
  facturaCorregiblePara; el detalle trae `puedeCorregir` y la app oculta el botón). Una sola función: `facturaVisiblePara(sesion, fila)` en `ZehirutApp/Usuarios.js` (no repetir el
  chequeo en otro lado). Osmar: CHACO POTY. Otro proveedor = escribirlo en la hoja, sin tocar código.
- PINs: nunca en el código (el repo de GitHub es público); viven en la planilla.

Referencia de grupos y dietas: `Zehirut S.A\CONFINAMIENTO 2026\Dietas y otros\Proyeccion_comida_60_dias.xlsx`.
