/**
 * Registros Zehirut — script del Google Sheet "Registros Zehirut".
 *
 * Recibe lo que cargan los teléfonos (stock de insumos, lluvias) y devuelve lo que la
 * app necesita para trabajar sin señal. Cada cambio viene con un id armado en el
 * teléfono: si llega dos veces (reintento con mala señal) se guarda una sola.
 *
 * Hojas de este Sheet:
 *   Usuarios     — Nombre | PIN | Activo | un permiso por módulo. Se edita a mano.
 *   Stock        — saldo de cada insumo. Se rearma sola, no editar.
 *   Movimientos  — ingresos, consumos y conteos. Nunca se borra: una corrección anula.
 *   Insumos      — lista de insumos (se edita desde la app o a mano).
 *   Destinos     — corrales / destinos de los consumos (ídem).
 *   Registro     — todo lo que llegó de los teléfonos, con resultado. Solo se agrega.
 *   Tapfeed      — detalle por corral de cada informe de Tapfeed cargado (consumo del
 *                  confinamiento). De acá lee la tarea que arma el informe diario.
 * Lluvias se guarda en la planilla de siempre ("Registro de Lluvias Zehirut S.A."), la
 * misma que usa ZehirutApp, con el mismo formato: da igual desde cuál se cargue.
 *
 * Permisos por módulo (columnas de Usuarios): Administrar > Cargar > Ver > (vacío = nada).
 * En Facturas además "Propias" (ve y carga solo las suyas). Se chequean acá, no solo en la app.
 *
 * Nada privado vive en este archivo (el repositorio es público): los PIN están solo en la
 * hoja Usuarios.
 */

const ZONA = 'America/Asuncion';
const ESQUEMA = '30';   // subir cuando cambien hojas: la próxima llamada vuelve a preparar todo
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];

const MODULOS = ['Stock', 'Lluvias', 'Facturas', 'Combustible', 'Fondo fijo', 'Sanidad'];
const NIVELES = { '': 0, 'VER': 1, 'PROPIAS': 2, 'CARGAR': 2, 'ADMINISTRAR': 3 };
// "Configurar" (casilla): editar las listas de insumos y destinos. Aparte de los niveles
// porque quien administra Stock (conteos, anular) no necesariamente arma las listas.
const COLS_USUARIOS = ['Nombre', 'PIN', 'Activo'].concat(MODULOS, ['Configurar']);
// Una sola planilla de usuarios para todo (01/10/2026): esta. ZehirutApp (biblioteca de Facturas / Fondo fijo y
// el mail diario de comprobantes) también lee los permisos y los correos de acá. "Email" + "Recibe avisos":
// quién recibe el mail diario. Están al final de la hoja (se leen por encabezado).
// "Por estancia": el insumo lleva un stock separado para cada estancia (ej. Fardos).
// "Producción propia": se produce en la estancia; sus ingresos no llevan proveedor, remito ni factura.
// "Nombre en Tapfeed": cómo aparece el insumo en el PDF de Tapfeed (ej. "Maiz Molido DGM 1,2").
// "Módulo": en qué módulo de la app aparece el insumo (Stock, Combustible o Sanidad); los permisos son los de ese módulo.
// "Rubro" (solo Sanidad): Medicamentos, Materiales sanitarios o Semen, cada uno con su propio stock. El rubro
// dice cómo se descuenta: Medicamentos desde la app de la estancia (por animal), Materiales sanitarios a mano
// acá (Consumo). Lo de IATF no es un rubro: es la Indicación "Reproducción" (filtro 🏷 IATF en la app).
// "Contenido por unidad" / "Unidad del contenido" (solo Sanidad): ej. frasco de 500 ml, caja de 100 un.
// Ficha del producto (solo Sanidad, de la planilla "Inventario y stock de medicamentos"): principio activo,
// indicación, laboratorio, proveedor y dosis base (cantidad cada tantos kg de peso vivo).
const COLS_INSUMOS = ['Insumo', 'Unidad', 'Kg por unidad', 'Stock mínimo', 'Activo', 'Por estancia', 'Producción propia', 'Nombre en Tapfeed', 'Módulo',
  'Rubro', 'Contenido por unidad', 'Unidad del contenido',
  'Principio activo', 'Indicación', 'Laboratorio', 'Proveedor', 'Dosis base', 'Peso base (kg)'];
const CAMPOS_FICHA = ['principio', 'indicacion', 'laboratorio', 'proveedor', 'dosisBase', 'pesoBase'];
const COLS_TAPFEED = ['Fecha', 'Corral', 'Cabezas', 'Insumo', 'Nombre en Tapfeed', 'Kg tal cual', 'Kg MS', 'Archivo', 'Cargado por', 'Recibido'];
// "Uso ingrediente & premezcla" (05/10/2026): peso CARGADO al mixer por ingrediente. Con esto se descuenta el
// stock; el informe por grupo (peso ENTREGADO a los corrales) queda para el consumo por corral.
const COLS_PREMEZCLA = ['Fecha', 'Insumo', 'Nombre en Tapfeed', 'Kg recuperar peso', 'Kg cargado', 'Kg MS recuperar peso', 'Kg MS cargado',
  'Archivo', 'Cargado por', 'Recibido'];
const NOTA_TF_GRUPO = 'Tapfeed';                                   // consumo con peso entregado (informe por grupo)
const NOTA_TF_PREMEZCLA = 'Tapfeed premezcla (peso cargado)';      // consumo con peso cargado
const PREFIJO_AJUSTE = 'AJS-';   // "Ajuste de stock": peso cargado − consumo registrado, de un informe de premezcla de varios días
const COLS_DESTINOS = ['Destino', 'Activo'];
const COLS_MOV = ['ID', 'Fecha', 'Tipo', 'Insumo', 'Cantidad', 'Unidad', 'Kg', 'Destino', 'Proveedor',
  'Remito', 'Factura', 'Nota', 'Cargado por', 'Hora en el teléfono', 'Recibido', 'Anulado', 'Anulado por / motivo', 'Marca de tiempo',
  'Estancia', 'Máquina', 'Equipo', 'Trabajo', 'Finca'];
const COLS_REGISTRO = ['Recibido', 'Usuario', 'Acción', 'Detalle', 'Resultado', 'ID'];
const TIPOS_MOV = ['Ingreso', 'Consumo', 'Conteo'];

// Cargas iniciales (decididas con el usuario el 28/09/2026). Después se editan desde la app.
const INSUMOS_INICIALES = [
  ['Fardos', 'fardo', '', '', true, true, true, '', 'Stock', '', '', ''],
  ['Maíz molido', 'kg', 1, '', true, false, false, 'Maiz Molido DGM 1,2', 'Stock', '', '', ''],
  ['Concentrado Desarrollo', 'bolsa', 40, '', true, false, false, 'Concentrado Desarrollo; Concen Desarrollo', 'Stock', '', '', ''],
  ['Balanceado Pre destete', 'bolsa', 40, '', true, false, false, 'Balan Pre destete', 'Stock', '', '', ''],
  ['Suplemento E-PRO 35', 'bolsa', 30, '', true, false, false, '', 'Stock', '', '', ''],
  ['Concentrado Beef 1.000 M', 'bolsa', 40, '', true, false, false, '', 'Stock', '', '', ''],
  ['Silo micropicado Gatton', 'kg', 1, '', true, false, false, 'Micropicado Gatton', 'Stock', '', '', ''],
  ['Maíz quebrado', 'kg', 1, '', true, false, false, '', 'Stock', '', '', ''],
  ['Nafta', 'litro', '', '', true, false, false, '', 'Combustible', '', '', ''],
  ['Diesel', 'litro', '', '', true, false, false, '', 'Combustible', '', '', ''],
].map((f) => f.concat(new Array(COLS_INSUMOS.length - f.length).fill('')));
const DESTINOS_INICIALES = ['AC D Norte', 'AC Torta Frente', 'AC Torta Fondo', 'AC B Norte Frente',
  'AC B Norte Fondo', 'AC B Medio Frente', 'AC B Medio Fondo', 'Confinamiento'];
// Los PIN se completan a mano en la hoja (los mismos que en ZehirutApp).
const USUARIOS_INICIALES = [
  ['Enrique Delfante', '', true, 'Administrar', 'Administrar', 'Administrar', 'Administrar', 'Administrar', 'Administrar', true],
  ['Osmar Acosta', '', true, 'Administrar', 'Administrar', 'Propias', 'Cargar', 'Cargar', '', false],
];

// Lluvias: la planilla de siempre (compartida con ZehirutApp, ver Lluvias.js de ese proyecto).
const LLUVIAS_PLANILLA_ID = '1DXk0c3HOAsjoPwmfZzqSCUEZ9ByAOL9XlkmRdEBT7Ds';
const LLUVIAS_HOJA = 'Lluvias';
const ESTANCIAS = ['LA PRUDENCIA', 'LA PACIENCIA'];

// ---- Combustible (tanques de Nafta y Diesel). Arranca el 01/10/2026 (reemplaza al módulo de
// ZehirutApp). Las máquinas son los Bienes de Uso de las facturas (mismo código y nombre); se
// editan en la hoja Máquinas. Trabajo obligatorio solo donde "Pide trabajo" (los tractores).
const COMBUSTIBLE_DESDE = '2026-10-01';
const OTRO_DESTINO = 'OTRO';
// "Horómetro": la máquina lleva partes de horómetro (tractores y generadores, ver Horometro.gs).
const COLS_MAQUINAS = ['Código', 'Nombre', 'Combustible', 'Pide trabajo', 'Agrupa', 'Equipos (separados por coma)', 'Activo', 'Horómetro'];
const MAQUINAS_INICIALES = [
  ['TRAC-Val', 'Tractor Valtra BM110', 'Diesel', true, false, '', true, true],
  ['TRAC-Mas', 'Tractor Massey 291', 'Diesel', true, false, '', true, true],
  ['TRAC-LS', 'Tractor LS Plus100', 'Diesel', true, false, '', true, true],
  ['CAM-1', 'Camioneta Toyota Hilux 2022', 'Diesel', false, false, '', true, false],
  ['CAM-2', 'Camioneta Isuzu D-Max 2019', 'Diesel', false, false, '', true, false],
  ['CAM-3', 'Camioneta Isuzu D-Max 2023', 'Diesel', false, false, '', true, false],
  ['CAM-4', 'Camioneta Mazda BT-50 2027', 'Diesel', false, false, '', true, false],
  ['GEN-Cat', 'Generador Caterpillar', 'Diesel', false, false, '', true, true],
  ['GEN-Yan 1', 'Generador Yanmar 1 - LPA', 'Diesel', false, false, '', true, false],
  ['GEN-Yan 2', 'Generador Yanmar 2 - LPA (Confi)', 'Diesel', false, false, '', true, false],
  ['GEN-Yan 3', 'Generador Yanmar 3 - LPR (Mono)', 'Diesel', false, false, '', true, false],
  ['GEN-Lifan', 'Generador Lifan', 'Diesel', false, false, '', true, false],
  ['GEN-Depco', 'Generador DEPCO', 'Diesel', false, false, '', true, true],
  ['MOTO', 'Motos', 'Nafta', false, true, 'Yamaha, Honda, Moto carro, Kenton', true, false],
  ['HM-Ms', 'Motosierras', 'Nafta', false, true, '', true, false],
  ['HM-Mb', 'Motobombas', 'Nafta', false, true, '', true, false],
  ['HM-Des', 'Desmalezadoras Husqvarna', 'Nafta', false, true, '', true, false],
  ['HM-Fum', 'Mochilas Fumigadoras', 'Nafta', false, false, '', true, false],
  ['INF-Tc', 'Tanque Combustible (Estático)', 'Diesel', false, false, '', true, false],
];
// ---- Sanidad (medicamentos, insumos de IATF y semen). La sanidad se aplica por animal en la app de
// la estancia (app.laprudencia.com.py); acá se lleva el stock del depósito (uno solo). La lista
// inicial de productos (PRODUCTOS_SANIDAD, en Sanidad.gs) sale de la planilla "Inventario y stock de
// medicamentos" (30/09/2026). Todo va a la unidad de negocio PATRIMONIAL (decisión del contador).
const RUBROS_SANIDAD = ['Medicamentos', 'Materiales sanitarios', 'Semen'];
const RUBRO_MATERIALES = 'Materiales sanitarios';   // el único con consumo a mano
const UNIDAD_NEGOCIO_SANIDAD = 'PATRIMONIAL';

// Lista depurada por el usuario el 30/09/2026 (una sola para Combustible y Horómetro).
const TRABAJOS_INICIALES = ['Caminería', 'Trabajos varios con traila', 'Trabajos varios con niveladora', 'Cargada de corral',
  'Acarreo de fardos', 'Acarreos varios', 'Fumigación', 'Generador (energía)', 'Bombeo', 'Aviación', 'Uso general', 'Trabajos de carpida',
  'Recorrida', 'Aserraje', 'Trabajos de limpieza'];
// Carpeta "1 Tapfeed" (dentro de "Confinamiento ZEHIRUT"): ahí se guarda cada PDF subido.
const TAPFEED_CARPETA = '1ZybVBnxzMW_9OixfT_ut9GuvKtQbagH1';
// Carga inicial (una sola vez): archivo CSV en el Drive del dueño, fuera del repositorio porque
// tiene datos de la empresa. Se importa solo y se renombra "(importado)".
const CARGA_INICIAL = 'Registros Zehirut - carga inicial.csv';
// "Registros Zehirut – datos para el informe" (carpeta Confinamiento ZEHIRUT): la creó la conexión a
// Drive de Claude, que solo puede leer archivos creados por ella; esta app la mantiene al día y de
// ahí lee la tarea que arma el informe diario del confinamiento.
const INFORME_PLANILLA_ID = '18sle8JEHOrayTQhC0dX5UIf-FsW6rFm2RLpTSgQ3aEo';
const INFORME_DIAS = 10;                 // días que se publican (la tarea lee ~100 filas por hoja)
const INFORME_INICIO = '2026-09-28';      // desde acá se avisan los días sin Tapfeed
const INFORME_ACUM_DESDE = '2026-09-21';  // inicio del confinamiento (consumo acumulado)
// "Datos base confinamiento" (misma carpeta; la edita el usuario): Corrales (categoría de cada corral),
// Parámetros y "Consumo esperado" (la dieta de cada grupo, en kg tal cual por cabeza y día). Con el
// consumo esperado se calculan los días de stock (pedido del usuario 03/10/2026).
const DATOS_BASE_ID = '1N3COBD95uByGGjO72KsL8FphIiRFz9-Y0FAOaVdnceY';
const HOJA_ESPERADO = 'Consumo esperado';
const PARAM_KG_FARDO = 'Kg por fardo (estimado)';   // ya no se usa: los fardos se cuentan por unidad (03/10/2026)
const PARAM_FUERA_INFORME = 'Insumos fuera del informe (separados por ;)';
// Insumos con stock por estancia (Fardos): el informe muestra solo esta estancia (pedido 03/10/2026).
// Orden de la tabla Stock del informe (pedido 03/10/2026). Los insumos que no están acá van al final.
const ORDEN_STOCK_INFORME = ['Balanceado Pre destete', 'Concentrado Desarrollo', 'Concentrado Beef 1.000 M', 'Suplemento E-PRO 35',
  'Maíz molido', 'Maíz quebrado', 'Silo micropicado Gatton', 'Fardos'];
const PARAM_ESTANCIA_INFORME = 'Estancia de los insumos por estancia (Fardos)';
// Mezcla BEEF (01/11/2026): stock de bolsas de mezcla ya hechas, que el script calcula solo. Entra: cada consumo de maíz
// molido con destino Beef (ej. "Autoconsumo Beef"), 1.000 kg = 30 bolsas de 40 kg. Sale: lo teórico del grupo BEEF de
// Consumo esperado. Parte del parámetro (última mezcla o conteo: bolsas al empezar ese día; lo mezclado ese mismo
// día ya está contado). Días de BEEF = días de mezcla hecha + lo que alcanza el depósito (Beef o maíz, el menor).
const PARAM_MEZCLA_BEEF = 'Mezcla BEEF: última mezcla o conteo (fecha; bolsas de 40 kg)';
const MEZCLA_BOLSAS_POR_KG_MAIZ = 30 / 1000;
const MEZCLA_KG_BOLSA = 40;
const MEZCLA_INSUMO_MAIZ = 'Maíz molido';
const MEZCLA_INSUMO_BEEF = 'Concentrado Beef 1.000 M';
// Valores iniciales (Proyeccion_comida_60_dias.xlsx, hojas Dietas y Grupos, con los ajustes del usuario del 03/10/2026).
// Después se editan en la hoja. Con Categoría, las cabezas salen de Tapfeed (corrales de esa categoría en Corrales).
const ESPERADO_INSUMOS = ['Silo micropicado Gatton', 'Maíz molido', 'Maíz quebrado', 'Balanceado Pre destete', 'Concentrado Desarrollo',
  'Concentrado Beef 1.000 M', 'Suplemento E-PRO 35', 'Fardos'];
// Grupos que comen a mano (01/11/2026, hoja de reparto del 30/10 y lotes de la app de la estancia): las cabezas salen
// solas de la columna "Lotes (estancia)" (cabezas activas de esos lotes, que manda la estancia cada 15 min); si la
// estancia todavía no mandó lotes, de la columna Cabezas. Los kg por cabeza son los de la hoja de reparto.
const COL_LOTES_ESPERADO = 'Lotes (estancia)';
const BEEF_NOTA = 'Mezcla BEEF (hoja de reparto 30/10): 32,5 bolsas de 40 kg/día para 210 cab = 6,19 kg de mezcla/cab; receta ' +
  '1.000 kg de maíz MOLIDO + 200 kg de Beef (5 bolsas) = 30 bolsas. Silo: de otro lado, no cuenta';
const DESARROLLO_NOTA = 'Hoja de reparto 30/10: 25 bolsas de 40 kg/día para 509 cab (Torta 12, BM Frente 7, BM Fondo 6). ' +
  'Silo: de otro lado, no cuenta';
const EPRO_NOTA = 'Teórico de la hoja de reparto 30/10 (0,2 % del PV, sin tope); el stock baja con lo que realmente se da';
const ESPERADO_INICIAL = [
  ['Desmamantes C6O', 'C6O', '', '', 6.6, 0.5, '', 2.4, '', '', '', '', 'Dieta C6O (peso de referencia 190 kg)', ''],
  ['Machos C6P', 'C6P', '', '', 11.6, 2, '', '', 1.1, '', '', '', 'Dieta C6P (peso de referencia 277,5 kg)', ''],
  ['Toretones C4/C5 – autoconsumo BEEF', '', 210, '', '', 5.16, '', '', '', 1.03, '', '', BEEF_NOTA, 'AC BEEF CAB; AC BEEF COLA'],
  ['Toretones C4/C5 – Concentrado Desarrollo', '', 509, '', '', '', '', '', 1.96, '', '', '', DESARROLLO_NOTA,
    'AC TORTA FRENTE; AC TORTA FONDO; AC BM FRENTE; AC BM FONDO'],
  ['Hembras C6P – E-PRO 35 DH Cabecera', '', 287, '', '', '', '', '', '', '', 0.52, '', '5 bolsas de 30 kg para 287 cab. ' + EPRO_NOTA, 'DH CABECERA'],
  ['Hembras C6P – E-PRO 35 DH Media', '', 282, '', '', '', '', '', '', '', 0.47, '', '4,5 bolsas de 30 kg para 285 cab. ' + EPRO_NOTA, 'DH MEDIA'],
  ['Hembras C6P – E-PRO 35 DH Cola', '', 150, '', '', '', '', '', '', '', 0.37, '', '3,5 bolsas de 30 kg para 281 cab. ' + EPRO_NOTA, 'DH COLA'],
  // Fardos: en fardos (no kg). Esta fila es el total del grupo (Cabezas = 1).
  ['Hembras C6P – fardo', '', 1, '', '', '', '', '', '', '', '', 9, 'Fardos por día para todo el grupo (6 a 9). Todavía no se empezó a dar', ''],
];
const ESPERADO_NOTA = 'Kg tal cual por cabeza y por día; Fardos en fardos (no kg). Con Cabezas = 1 el valor es el total del grupo. Con Categoría, ' +
  'las cabezas salen del último Tapfeed (corrales de esa categoría en la hoja Corrales); con "Lotes (estancia)" (separados por ;), ' +
  'de las cabezas activas de esos lotes en la app de la estancia; si no, de la columna Cabezas. "Desde" es opcional. Los nombres ' +
  'de las columnas de insumos tienen que ser los de Registros. Los grupos sin Categoría se reparten a mano y se suman aparte de lo del mixer.';

/** Escribe la hoja "Consumo esperado" entera con los valores de arriba. */
function escribirConsumoEsperado_(h) {
  const enc = ['Grupo', 'Categoría (cabezas de Tapfeed)', 'Cabezas', 'Desde'].concat(ESPERADO_INSUMOS, ['Nota', COL_LOTES_ESPERADO]);
  h.clear();
  h.getRange(1, 1, 1, enc.length).setValues([enc]).setFontWeight('bold').setBackground('#eeeeee').setWrap(true);
  h.getRange(2, 1, ESPERADO_INICIAL.length, enc.length).setValues(ESPERADO_INICIAL);
  h.getRange(ESPERADO_INICIAL.length + 3, 1).setValue(ESPERADO_NOTA);
  h.setFrozenRows(1);
}

// Una sola vez (01/11/2026, séptimo ajuste): hoja de reparto del 30/10, BEEF con maíz molido, E-PRO por lote y columna
// "Lotes (estancia)". Se reescribe entera: hasta hoy solo la cambió el script.
function ajustarConsumoEsperado_(h) {
  const props = props_();
  if (props.getProperty('esperadoAjuste7')) return;
  escribirConsumoEsperado_(h);
  props.setProperty('esperadoAjuste7', '1');
}
const SECTORES_POR_FINCA = {
  'LA PRUDENCIA': ['A', 'C', 'D', 'F'],
  'LA PACIENCIA': ['A', 'B', 'C', 'D', 'E', 'F'],
};

// ---------------------------------------------------------------- instalación
const props_ = () => PropertiesService.getScriptProperties();

function asegurarConfigurado_() {
  if (props_().getProperty('ESQUEMA') === ESQUEMA) return;
  conLock_(() => {
    if (props_().getProperty('ESQUEMA') === ESQUEMA) return;
    configurar();
    props_().setProperty('ESQUEMA', ESQUEMA);
  });
}

/** Arma las hojas y las listas iniciales. Se puede repetir: no pisa nada que ya exista. */
function configurar() {
  const ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(ZONA);
  const stock = hoja_(ss, 'Stock', null);
  const mov = hoja_(ss, 'Movimientos', COLS_MOV);
  const ins = hoja_(ss, 'Insumos', COLS_INSUMOS);
  const des = hoja_(ss, 'Destinos', COLS_DESTINOS);
  const usu = hoja_(ss, 'Usuarios', COLS_USUARIOS);
  const reg = hoja_(ss, 'Registro', COLS_REGISTRO);
  mov.getRange('B:B').setNumberFormat('@');
  usu.getRange('B:B').setNumberFormat('@');   // PIN como texto: no pierde ceros adelante
  if (ins.getLastRow() < 2) ins.getRange(2, 1, INSUMOS_INICIALES.length, COLS_INSUMOS.length).setValues(INSUMOS_INICIALES);
  if (des.getLastRow() < 2) des.getRange(2, 1, DESTINOS_INICIALES.length, 2).setValues(DESTINOS_INICIALES.map((d) => [d, true]));
  if (usu.getLastRow() < 2) {
    usu.getRange(2, 1, USUARIOS_INICIALES.length, COLS_USUARIOS.length).setValues(USUARIOS_INICIALES);
    const opciones = SpreadsheetApp.newDataValidation()
      .requireValueInList(['Administrar', 'Cargar', 'Ver', 'Propias'], true).setAllowInvalid(false).build();
    usu.getRange(2, 4, 200, MODULOS.length).setDataValidation(opciones);
    usu.getRange(2, 3, 200, 1).insertCheckboxes();
  }
  asegurarColumnaConfigurar_(usu);
  asegurarColumnasEstancia_(ins, mov);
  asegurarColumnaPropia_(ins);
  asegurarTapfeed_(ss, ins);
  asegurarCombustible_(ss, ins, mov);
  asegurarSanidad_(ss, ins, usu);
  asegurarHorometro_(ss);
  asegurarRecorrida_(ss);
  agregarNombreTapfeed_(ins, 'Concentrado Desarrollo', 'Concen Desarrollo');   // Tapfeed lo renombró (02/10/2026)
  asegurarFichaSanidad_(ss, ins);
  migrarRubrosSanidad_(ss, ins);
  desactivarSemenEnCero_(ss, ins);
  cargarFacturaGenetyx_(ss, ins);
  ecgenContenido_(ss, ins);
  principioBuserelina_(ss, ins);
  agregarTrabajos_(ss, 'TRABAJOS_V10', ['Aserraje', 'Trabajos de limpieza']);
  asegurarMarcaPagos_(ss, usu);
  asegurarAvisoVencimientos_(ss, usu);
  avisoVencimientosSoloUno_(ss, usu);
  marcaPagosSinDonEnrique_(ss, usu);
  renombrarQuique_(ss, usu);
  avisoVencimientosTres_(ss, usu);
  asegurarVeTambienProveedor_(ss, usu);
  bajaJose_(ss, usu);
  ins.getRange(2, 5, 200, 1).insertCheckboxes();
  des.getRange(2, 2, 200, 1).insertCheckboxes();
  [stock, mov, ins, des, usu, reg].forEach((h, i) => { ss.setActiveSheet(h); ss.moveActiveSheet(i + 1); });
  ss.getSheets().forEach((h) => {
    if (['Stock', 'Movimientos', 'Insumos', 'Destinos', 'Usuarios', 'Registro'].indexOf(h.getName()) === -1 && h.getLastRow() === 0) ss.deleteSheet(h);
  });
  reconstruirStock_(ss);
  ss.setActiveSheet(stock);
}

/** Versión 2: la columna "Configurar" en una hoja Usuarios ya existente. Queda tildada solo
 *  para Enrique (el que decidió que la configuración sea solo suya, 28/09/2026). */
function asegurarColumnaConfigurar_(usu) {
  const ancho = usu.getLastColumn();
  const enc = usu.getRange(1, 1, 1, ancho).getValues()[0].map(String);
  let col = enc.indexOf('Configurar') + 1;
  if (!col) {
    col = ancho + 1;
    usu.getRange(1, col).setValue('Configurar').setFontWeight('bold').setBackground('#eeeeee');
    const n = usu.getLastRow();
    if (n > 1) {
      usu.getRange(2, col, n - 1, 1).setValues(usu.getRange(2, 1, n - 1, 1).getValues()
        .map((f) => [String(f[0]).trim() === 'Enrique Delfante']));
    }
  }
  usu.getRange(2, col, 200, 1).insertCheckboxes();
}

/** Versión 3: stock por estancia. En hojas ya existentes agrega "Por estancia" en Insumos
 *  (tildada solo en Fardos, pedido del 28/09/2026) y "Estancia" al final de Movimientos. */
function asegurarColumnasEstancia_(ins, mov) {
  const colIns = COLS_INSUMOS.indexOf('Por estancia') + 1;
  if (String(ins.getRange(1, colIns).getValue()) !== 'Por estancia') {
    ins.getRange(1, colIns).setValue('Por estancia').setFontWeight('bold').setBackground('#eeeeee');
    const n = ins.getLastRow();
    if (n > 1) {
      ins.getRange(2, colIns, n - 1, 1).setValues(ins.getRange(2, 1, n - 1, 1).getValues()
        .map((f) => [String(f[0]).trim() === 'Fardos']));
    }
  }
  ins.getRange(2, colIns, 200, 1).insertCheckboxes();
  const colMov = COLS_MOV.indexOf('Estancia') + 1;
  if (String(mov.getRange(1, colMov).getValue()) !== 'Estancia') {
    mov.getRange(1, colMov).setValue('Estancia').setFontWeight('bold').setBackground('#eeeeee');
  }
}

/** Versión 4: columna "Producción propia" en una hoja Insumos ya existente (tildada solo en
 *  Fardos, que se producen en la estancia: pedido del 28/09/2026). */
function asegurarColumnaPropia_(ins) {
  const col = COLS_INSUMOS.indexOf('Producción propia') + 1;
  if (String(ins.getRange(1, col).getValue()) !== 'Producción propia') {
    ins.getRange(1, col).setValue('Producción propia').setFontWeight('bold').setBackground('#eeeeee');
    const n = ins.getLastRow();
    if (n > 1) {
      ins.getRange(2, col, n - 1, 1).setValues(ins.getRange(2, 1, n - 1, 1).getValues()
        .map((f) => [String(f[0]).trim() === 'Fardos']));
    }
  }
  ins.getRange(2, col, 200, 1).insertCheckboxes();
}

/** Versión 5: Tapfeed. Columna "Nombre en Tapfeed" en Insumos (con los nombres conocidos),
 *  insumos nuevos (Silo micropicado Gatton, Maíz quebrado) y la hoja Tapfeed. */
function asegurarTapfeed_(ss, ins) {
  const col = COLS_INSUMOS.indexOf('Nombre en Tapfeed') + 1;
  if (String(ins.getRange(1, col).getValue()) !== 'Nombre en Tapfeed') {
    ins.getRange(1, col).setValue('Nombre en Tapfeed').setFontWeight('bold').setBackground('#eeeeee');
  }
  const n = ins.getLastRow();
  const actuales = n > 1 ? ins.getRange(2, 1, n - 1, COLS_INSUMOS.length).getValues() : [];
  actuales.forEach((f, i) => {
    const ini = INSUMOS_INICIALES.find((x) => x[0] === String(f[0]).trim());
    if (ini && ini[7] && !String(f[col - 1]).trim()) ins.getRange(i + 2, col).setValue(ini[7]);
  });
  const faltan = INSUMOS_INICIALES.filter((x) => !actuales.some((f) => String(f[0]).trim() === x[0]));
  if (faltan.length) ins.getRange(ins.getLastRow() + 1, 1, faltan.length, COLS_INSUMOS.length).setValues(faltan);
  hoja_(ss, 'Tapfeed', COLS_TAPFEED).getRange('A:A').setNumberFormat('@');
  hoja_(ss, 'Tapfeed premezcla', COLS_PREMEZCLA).getRange('A:A').setNumberFormat('@');
}

/** Importa una sola vez el CSV de carga inicial (ingresos y consumos anteriores a la app).
 *  Formato: id;AAAA-MM-DD;Tipo;Insumo;Cantidad;Destino;Nota (con encabezado). */
function importarCargaInicial_(ss) {
  const archivos = DriveApp.getFilesByName(CARGA_INICIAL);
  if (!archivos.hasNext()) return;
  const archivo = archivos.next();
  conLock_(() => {
    const movs = leerMovimientos_(ss);
    const insumos = {};
    leerInsumos_(ss).forEach((i) => { insumos[i.nombre] = i; });
    const ahora = new Date();
    const filas = [];
    archivo.getBlob().getDataAsString('UTF-8').split(/\r?\n/).slice(1).forEach((l) => {
      const c = l.split(';');
      if (c.length < 5 || !c[0] || movs.some((m) => m.id === c[0])) return;
      const ins = insumos[c[3]];
      if (!ins || !esFecha_(c[1]) || TIPOS_MOV.indexOf(c[2]) === -1) throw new Error('carga inicial: fila inválida: ' + l);
      const cant = Number(c[4]);
      filas.push([c[0], c[1], c[2], ins.nombre, cant, ins.unidad, ins.kgUnidad ? Math.round(cant * ins.kgUnidad * 100) / 100 : '',
        c[5] || '', '', '', '', c[6] || '', 'Carga inicial', '', ahora, false, '', ahora.getTime() + filas.length, '']);
    });
    const sh = ss.getSheetByName('Movimientos');
    if (filas.length) sh.getRange(sh.getLastRow() + 1, 1, filas.length, COLS_MOV.length).setValues(filas.map(filaMov_));
    registrar_(ss, [[ahora, 'Carga inicial', 'Importar ' + CARGA_INICIAL, filas.length + ' movimientos', 'Aplicado', '']]);
    reconstruirStock_(ss);
    publicarDatosInforme_(ss);
  });
  archivo.setName(CARGA_INICIAL.replace('.csv', ' (importado).csv'));
}

/** Una sola vez (pedido 03/10/2026): el ajuste para sincerar el stock de Fardos se cargó como Consumo el
 *  02/10. Se anula y en su lugar queda un Conteo por estancia con el mismo saldo de ese día. */
function fardosAjusteAConteo_(ss) {
  const props = props_();
  if (props.getProperty('fardosConteo1')) return;
  conLock_(() => {
    const fecha = '2026-10-02';
    const movs = leerMovimientos_(ss).filter((m) => !m.anulado);
    const ajustes = movs.filter((m) => m.insumo === 'Fardos' && m.tipo === 'Consumo' && m.fecha === fecha);
    if (!ajustes.length) { props.setProperty('fardosConteo1', 'sin consumos'); return; }
    const insumos = leerInsumos_(ss);
    const saldos = calcularStock_(insumos, movs.filter((m) => m.fecha <= fecha));
    const ahora = new Date();
    let ts = Math.max.apply(null, movs.map((m) => m.ts).concat([ahora.getTime()]));
    const sh = ss.getSheetByName('Movimientos');
    ajustes.forEach((m) => sh.getRange(m.fila, 16, 1, 2).setValues([[true, 'Pasado a conteo (ajuste de stock, no fue consumo)']]));
    const filas = ESTANCIAS.map((e) => {
      const x = saldos[claveStock_('Fardos', e)];
      return filaMov_(['AJ-' + fecha + '-Fardos-' + e, fecha, 'Conteo', 'Fardos', x ? x.cantidad : 0, 'fardo', '', '', '', '', '',
        'Ajuste de stock (antes cargado como consumo)', ajustes[0].usuario, '', ahora, false, '', ++ts, e]);
    });
    sh.getRange(sh.getLastRow() + 1, 1, filas.length, COLS_MOV.length).setValues(filas);
    registrar_(ss, [[ahora, 'Sistema', 'Fardos: ajuste a conteo', ajustes.length + ' consumos anulados; conteos ' +
      filas.map((f) => nombreEstancia_(f[18]) + ' ' + f[4]).join(', '), 'Aplicado', '']]);
    reconstruirStock_(ss);
    props.setProperty('fardosConteo1', ahora.toISOString());
  });
}

/** Saca de Movimientos los consumos de Tapfeed / ajustes que otro informe reemplazó (16/10/2026, pedido del usuario:
 *  no son errores de nadie y llenaban el historial de anulados). No se pierden: pasan a la hoja oculta
 *  "Movimientos reemplazados" con el motivo. Se borran de abajo hacia arriba para no correr los números de fila. */
function moverReemplazados_(ss, movs, quien, motivo) {
  if (!movs.length) return;
  const shM = ss.getSheetByName('Movimientos');
  const shR = hoja_(ss, 'Movimientos reemplazados', COLS_MOV);
  if (!shR.isSheetHidden()) shR.hideSheet();
  const filas = movs.map((m) => {
    const f = shM.getRange(m.fila, 1, 1, COLS_MOV.length).getValues()[0];
    f[15] = true;
    f[16] = f[16] || (quien + ': ' + motivo);
    return f;
  });
  shR.getRange(shR.getLastRow() + 1, 1, filas.length, COLS_MOV.length).setValues(filas);
  movs.map((m) => m.fila).sort((a, b) => b - a).forEach((n) => shM.deleteRow(n));
}

/** Una sola vez (16/10/2026): los consumos de Tapfeed y ajustes que ya habían quedado anulados por un reemplazo
 *  pasan a "Movimientos reemplazados". Desde ahora los reemplazos van directo ahí, sin anular en Movimientos. */
function limpiarReemplazosTapfeed_(ss) {
  const props = props_();
  if (props.getProperty('limpiezaReemplazosTF1')) return;
  conLock_(() => {
    const viejos = leerMovimientos_(ss).filter((m) => m.anulado && (m.id.indexOf('TF-') === 0 || esAjusteStock_(m)) && /reemplazado/.test(m.anuladoPor));
    moverReemplazados_(ss, viejos, 'Sistema', '');
    const ahora = new Date();
    registrar_(ss, [[ahora, 'Sistema', 'Tapfeed', 'Limpieza: ' + viejos.length + ' consumos de Tapfeed anulados por reemplazo pasados a "Movimientos reemplazados"', 'Aplicado', '']]);
    reconstruirStock_(ss);
    props.setProperty('limpiezaReemplazosTF1', ahora.toISOString() + ' (' + viejos.length + ')');
  });
}

/** Una sola vez (03/10/2026, pedido del usuario): a la papelera las versiones reemplazadas del informe del 02/10
 *  (las creó la conexión de la tarea; la de Claude no las puede borrar). Solo si el nombre empieza con "(reemplazado". */
function papeleraInformesViejos_() {
  const props = props_();
  if (!props.getProperty('papeleraInf0210d')) {
  // 1AJY…: fardos en kg; 1hzQ…: fardos de las dos estancias (reemplazados; solo La Paciencia desde 03/10).
  ['1Nza1NT4Zg31IE2OaFJAkefPkukoMZ-wa', '11TNiKi3JOgsVRJR5RRNAkZ5KW10CEQ9R', '1AJYInHIJJfi2d_l_n5c7ffhuA1mQ4uVH',
    '1hzQsruV3-XAAq0DOzZEmjQiFhICdW3qR', '1mrxn0Ebq5UfwUB-27_w_z5XssNPwDBj1'].forEach((id) => {
    try {
      const f = DriveApp.getFileById(id);
      if (!f.isTrashed() && /02 OCT 26\.pdf$/.test(f.getName())) f.setTrashed(true);
    } catch (e) { console.error('No se pudo mandar a la papelera ' + id + ': ' + e); }
  });
  props.setProperty('papeleraInf0210d', '1');
  }
  // 20/10/2026: informes del 16 al 18/10 hechos antes de "esperado ≥ consumo real" y de corregir los ingresos.
  if (props.getProperty('papeleraInf1618')) return;
  ['1odiKtA8GPQ5pbT9EmgFZXCQbKnOG0XX1', '1Pt6hKb-nBu7rZAJzVKRooxLaPu-4rKLo', '1mPTZuWpW86XNK9GbneuJmqnMJ03Bjfd_'].forEach((id) => {
    try {
      const f = DriveApp.getFileById(id);
      if (!f.isTrashed() && /1[678] OCT 26\.pdf$/.test(f.getName())) f.setTrashed(true);
    } catch (e) { console.error('No se pudo mandar a la papelera ' + id + ': ' + e); }
  });
  props.setProperty('papeleraInf1618', '1');
}

/** 01/11/2026: los informes del 31/10 y 01/11 salieron antes de anular las 5 bolsas de Beef repetidas y con la mezcla
 *  BEEF en dos filas confusas: a la papelera para que la tarea los rehaga. Una sola vez. */
function papeleraInformes3110_() {
  const props = props_();
  if (props.getProperty('papeleraInf3110')) return;
  ['1qxLpR0EVh8FF5LaGKt-nU4acwqnYg5Iy', '1D4JEbpggnKMQhKbFP6CD131CPAFmqq-N'].forEach((id) => {
    try {
      const f = DriveApp.getFileById(id);
      if (!f.isTrashed() && /(31 OCT|01 NOV) 26\.pdf$/.test(f.getName())) f.setTrashed(true);
    } catch (e) { console.error('No se pudo mandar a la papelera ' + id + ': ' + e); }
  });
  props.setProperty('papeleraInf3110', '1');
}

/** Una sola vez (03/10/2026): la bolsa de E-PRO 35 es de 30 kg, no de 40. Corrige Insumos y los kg de sus movimientos. */
function eproBolsa30_(ss) {
  const props = props_();
  if (props.getProperty('eproBolsa30')) return;
  conLock_(() => {
    const insumo = 'Suplemento E-PRO 35';
    const ins = ss.getSheetByName('Insumos');
    const n = ins.getLastRow();
    const fila = n > 1 ? ins.getRange(2, 1, n - 1, 1).getValues().findIndex((f) => String(f[0]).trim() === insumo) : -1;
    if (fila !== -1) ins.getRange(fila + 2, COLS_INSUMOS.indexOf('Kg por unidad') + 1).setValue(30);
    const sh = ss.getSheetByName('Movimientos');
    const movs = leerMovimientos_(ss).filter((m) => m.insumo === insumo);
    movs.forEach((m) => sh.getRange(m.fila, COLS_MOV.indexOf('Kg') + 1).setValue(Math.round(m.cantidad * 30 * 100) / 100));
    registrar_(ss, [[new Date(), 'Sistema', 'E-PRO 35: bolsa de 30 kg', movs.length + ' movimientos recalculados', 'Aplicado', '']]);
    reconstruirStock_(ss);
    props.setProperty('eproBolsa30', '1');
  });
}

/** Versión 6: Combustible. Columna "Módulo" en Insumos (Stock para los de antes), Nafta y
 *  Diesel (los agrega asegurarTapfeed_ desde INSUMOS_INICIALES), columnas nuevas de Movimientos
 *  y las hojas Máquinas y Trabajos con sus listas iniciales. */
function asegurarCombustible_(ss, ins, mov) {
  const col = COLS_INSUMOS.indexOf('Módulo') + 1;
  if (String(ins.getRange(1, col).getValue()) !== 'Módulo') {
    ins.getRange(1, col).setValue('Módulo').setFontWeight('bold').setBackground('#eeeeee');
  }
  const n = ins.getLastRow();
  if (n > 1) {
    const vals = ins.getRange(2, 1, n - 1, col).getValues();
    vals.forEach((f, i) => { if (f[0] && !String(f[col - 1]).trim()) ins.getRange(i + 2, col).setValue('Stock'); });
  }
  ['Máquina', 'Equipo', 'Trabajo', 'Finca'].forEach((t) => {
    const c = COLS_MOV.indexOf(t) + 1;
    if (String(mov.getRange(1, c).getValue()) !== t) mov.getRange(1, c).setValue(t).setFontWeight('bold').setBackground('#eeeeee');
  });
  const maq = hoja_(ss, 'Máquinas', COLS_MAQUINAS);
  if (maq.getLastRow() < 2) maq.getRange(2, 1, MAQUINAS_INICIALES.length, COLS_MAQUINAS.length).setValues(MAQUINAS_INICIALES);
  // Altas posteriores a la carga inicial (14/10/2026: Generador DEPCO), solo si no está en la hoja.
  ['GEN-Depco'].forEach((cod) => {
    const n = maq.getLastRow();
    const ya = n > 1 && maq.getRange(2, 1, n - 1, 1).getValues().some((f) => String(f[0]).trim() === cod);
    if (!ya) maq.appendRow(MAQUINAS_INICIALES.find((m) => m[0] === cod));
  });
  // 14/10/2026: los Yanmar salen del horómetro (una sola vez, por si después se vuelven a tildar a mano).
  if (props_().getProperty('YANMAR_SIN_HOROMETRO') !== '1') {
    const n = maq.getLastRow(), col = COLS_MAQUINAS.indexOf('Horómetro') + 1;
    if (n > 1) maq.getRange(2, 1, n - 1, 1).getValues().forEach((f, i) => {
      if (/^GEN-Yan /.test(String(f[0]).trim())) maq.getRange(i + 2, col).setValue(false);
    });
    props_().setProperty('YANMAR_SIN_HOROMETRO', '1');
  }
  // 14/10/2026: nombres nuevos de los Yanmar (con la estancia); una sola vez.
  if (props_().getProperty('YANMAR_NOMBRES') !== '1') {
    const n = maq.getLastRow();
    if (n > 1) maq.getRange(2, 1, n - 1, 1).getValues().forEach((f, i) => {
      const m = MAQUINAS_INICIALES.find((x) => /^GEN-Yan /.test(x[0]) && x[0] === String(f[0]).trim());
      if (m) maq.getRange(i + 2, 2).setValue(m[1]);
    });
    props_().setProperty('YANMAR_NOMBRES', '1');
  }
  maq.getRange(2, 4, 200, 2).insertCheckboxes();
  maq.getRange(2, 7, 200, 1).insertCheckboxes();
  const tra = hoja_(ss, 'Trabajos', ['Trabajo']);
  if (tra.getLastRow() < 2) tra.getRange(2, 1, TRABAJOS_INICIALES.length, 1).setValues(TRABAJOS_INICIALES.map((t) => [t]));
}

/** Versión 7: Sanidad. Columnas Rubro / Contenido por unidad / Unidad del contenido en Insumos, la
 *  lista inicial de productos (PRODUCTOS_SANIDAD, una sola vez) y la columna Sanidad en Usuarios
 *  (Administrar solo para Enrique; a los demás se les da el permiso a mano en la hoja). */
function asegurarSanidad_(ss, ins, usu) {
  ['Rubro', 'Contenido por unidad', 'Unidad del contenido'].forEach((t) => {
    const c = COLS_INSUMOS.indexOf(t) + 1;
    if (String(ins.getRange(1, c).getValue()) !== t) ins.getRange(1, c).setValue(t).setFontWeight('bold').setBackground('#eeeeee');
  });
  if (!leerInsumos_(ss).some((i) => i.modulo === 'Sanidad')) {
    const filas = PRODUCTOS_SANIDAD.map((p) => [p[0], p[2], '', '', true, false, false, '', 'Sanidad', p[1], p[3], p[4]].concat(p.slice(5, 11)));
    ins.getRange(ins.getLastRow() + 1, 1, filas.length, COLS_INSUMOS.length).setValues(filas);
  }
  const ancho = usu.getLastColumn();
  const enc = usu.getRange(1, 1, 1, ancho).getValues()[0].map(String);
  if (enc.indexOf('Sanidad') === -1) {
    const col = ancho + 1;
    usu.getRange(1, col).setValue('Sanidad').setFontWeight('bold').setBackground('#eeeeee');
    const n = usu.getLastRow();
    if (n > 1) {
      usu.getRange(2, col, n - 1, 1).setValues(usu.getRange(2, 1, n - 1, 1).getValues()
        .map((f) => [String(f[0]).trim() === 'Enrique Delfante' ? 'Administrar' : '']));
    }
    usu.getRange(2, col, 200, 1).setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList(['Administrar', 'Cargar', 'Ver'], true).setAllowInvalid(false).build());
  }
}

/** Esquema 23 (31/10/2026): casilla "Marca pagos" en Usuarios = quién marca las facturas a crédito como
 *  pagadas (tarjeta Facturas a pagar). Pedido del usuario: Enrique, Natalia y Raquel. Además completa una vez
 *  el vencimiento de las facturas a crédito ya cargadas (ZA.completarColumnasPago). Resultado en Registro. */
function asegurarMarcaPagos_(ss, usu) {
  const ancho = usu.getLastColumn();
  const enc = usu.getRange(1, 1, 1, ancho).getValues()[0].map(String);
  let col = enc.indexOf('Marca pagos') + 1;
  if (!col) {
    col = ancho + 1;
    usu.getRange(1, col).setValue('Marca pagos').setFontWeight('bold').setBackground('#eeeeee');
    const n = usu.getLastRow();
    if (n > 1) {
      const iFac = enc.indexOf('Facturas');
      const filas = usu.getRange(2, 1, n - 1, ancho).getValues();
      const primerNombre = (f) => String(f[0]).trim().split(/\s+/)[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const marcados = filas.map((f) => [['enrique', 'natalia', 'raquel'].indexOf(primerNombre(f)) !== -1]);
      usu.getRange(2, col, n - 1, 1).setValues(marcados);
      const quienes = filas.filter((f, i) => marcados[i][0]).map((f) => String(f[0]).trim() + ' (Facturas: ' + (String(f[iFac] || '').trim() || 'sin permiso') + ')');
      registrar_(ss, [[new Date(), 'Sistema', 'Marca pagos', 'Casilla tildada para: ' + (quienes.join(', ') || 'nadie'), 'Aplicado', '']]);
    }
  }
  usu.getRange(2, col, 200, 1).insertCheckboxes();
  if (!props_().getProperty('PAGOS_COLUMNAS')) {
    try {
      const r = ZA.completarColumnasPago();
      registrar_(ss, [[new Date(), 'Sistema', 'Facturas a pagar', 'Vencimientos completados: ' + r, 'Aplicado', '']]);
      props_().setProperty('PAGOS_COLUMNAS', r);
    } catch (e) {
      registrar_(ss, [[new Date(), 'Sistema', 'Facturas a pagar', 'No se pudieron completar los vencimientos: ' + e, 'Error', '']]);
    }
  }
}

/** Esquema 24 (31/10/2026): casilla "Aviso vencimientos" en Usuarios = quién recibe el mail de facturas a crédito
 *  por vencer (ZA.avisarVencimientos). Pedido del usuario: solo Enrique. Resultado en Registro. */
function asegurarAvisoVencimientos_(ss, usu) {
  const ancho = usu.getLastColumn();
  const enc = usu.getRange(1, 1, 1, ancho).getValues()[0].map(String);
  let col = enc.indexOf('Aviso vencimientos') + 1;
  if (!col) {
    col = ancho + 1;
    usu.getRange(1, col).setValue('Aviso vencimientos').setFontWeight('bold').setBackground('#eeeeee');
    const n = usu.getLastRow();
    if (n > 1) {
      const filas = usu.getRange(2, 1, n - 1, ancho).getValues();
      const iMail = enc.indexOf('Email');
      const marcados = filas.map((f) => [String(f[0]).trim() === 'Enrique Delfante']);
      usu.getRange(2, col, n - 1, 1).setValues(marcados);
      const quienes = filas.filter((f, i) => marcados[i][0]).map((f) => String(f[0]).trim() + ' (' + (String(f[iMail] || '').trim() ? 'con email' : 'SIN email') + ')');
      registrar_(ss, [[new Date(), 'Sistema', 'Aviso vencimientos', 'Casilla tildada para: ' + (quienes.join(', ') || 'nadie'), 'Aplicado', '']]);
    }
  }
  usu.getRange(2, col, 200, 1).insertCheckboxes();
}

/** Esquema 25 (31/10/2026): el aviso de vencimientos salió también al correo de la segunda fila "Enrique Delfante"
 *  (Facturas = Ver, correo de laprudencia.com.py) y el usuario lo quiere solo para él: queda tildado solo en la fila
 *  con Facturas = Administrar. Una sola vez; el resultado va a Registro. */
function avisoVencimientosSoloUno_(ss, usu) {
  if (props_().getProperty('AVISO_VENC_UNO')) return;
  const valores = usu.getDataRange().getValues();
  const enc = valores[0].map(String);
  const iAv = enc.indexOf('Aviso vencimientos'), iFac = enc.indexOf('Facturas');
  if (iAv === -1) return;
  const quitados = [];
  valores.forEach((f, i) => {
    if (i === 0 || f[iAv] !== true || String(f[iFac]).trim() === 'Administrar') return;
    usu.getRange(i + 1, iAv + 1).setValue(false);
    quitados.push(String(f[0]).trim() + ' (Facturas: ' + (String(f[iFac]).trim() || 'sin permiso') + ')');
  });
  registrar_(ss, [[new Date(), 'Sistema', 'Aviso vencimientos', 'Destildado en: ' + (quitados.join(', ') || 'nadie'), 'Aplicado', '']]);
  props_().setProperty('AVISO_VENC_UNO', quitados.join(', ') || 'nadie');
}

/** Esquema 26 (31/10/2026): hay dos usuarios "Enrique Delfante": el usuario de la app (Quique, Facturas = Administrar)
 *  y su papá (Facturas = Ver). Marca pagos se había tildado por nombre en los dos; marcan pagos solo Quique, Natalia y
 *  Raquel. Se destilda en la fila con Facturas = Ver. Una sola vez; el resultado va a Registro. */
function marcaPagosSinDonEnrique_(ss, usu) {
  if (props_().getProperty('MARCA_PAGOS_UNO')) return;
  const valores = usu.getDataRange().getValues();
  const enc = valores[0].map(String);
  const iMp = enc.indexOf('Marca pagos'), iFac = enc.indexOf('Facturas');
  if (iMp === -1) return;
  const quitados = [];
  valores.forEach((f, i) => {
    if (i === 0 || f[iMp] !== true || String(f[0]).trim() !== 'Enrique Delfante' || String(f[iFac]).trim() === 'Administrar') return;
    usu.getRange(i + 1, iMp + 1).setValue(false);
    quitados.push(String(f[0]).trim() + ' (Facturas: ' + (String(f[iFac]).trim() || 'sin permiso') + ')');
  });
  registrar_(ss, [[new Date(), 'Sistema', 'Marca pagos', 'Destildado en: ' + (quitados.join(', ') || 'nadie'), 'Aplicado', '']]);
  props_().setProperty('MARCA_PAGOS_UNO', quitados.join(', ') || 'nadie');
}

/** Esquema 27 (31/10/2026, pedido del usuario): la fila "Enrique Delfante" de Quique (Facturas = Administrar, con
 *  Configurar) pasa a llamarse "Quique Delfante", para no confundirla con la de su papá. Lo ya cargado sigue con el
 *  nombre viejo. Una sola vez; el resultado va a Registro. */
function renombrarQuique_(ss, usu) {
  if (props_().getProperty('RENOMBRE_QUIQUE')) return;
  const valores = usu.getDataRange().getValues();
  const enc = valores[0].map(String);
  const iFac = enc.indexOf('Facturas'), iConf = enc.indexOf('Configurar');
  const filas = [];
  valores.forEach((f, i) => {
    if (i > 0 && String(f[0]).trim() === 'Enrique Delfante' && String(f[iFac]).trim() === 'Administrar' && f[iConf] === true) filas.push(i + 1);
  });
  let r = 'no se encontró la fila (' + filas.length + ')';
  if (filas.length === 1) { usu.getRange(filas[0], 1).setValue('Quique Delfante'); r = 'fila ' + filas[0] + ': Enrique Delfante → Quique Delfante'; }
  registrar_(ss, [[new Date(), 'Sistema', 'Usuarios', r, filas.length === 1 ? 'Aplicado' : 'Error', '']]);
  props_().setProperty('RENOMBRE_QUIQUE', r);
}

/** Esquema 28 (31/10/2026, OK del usuario): el aviso de vencimientos les llega a Quique, Enrique (su papá) y Natalia.
 *  Se tilda "Aviso vencimientos" en las filas Enrique Delfante y Natalia Fernández. Una sola vez; resultado en Registro. */
function avisoVencimientosTres_(ss, usu) {
  if (props_().getProperty('AVISO_VENC_TRES')) return;
  const valores = usu.getDataRange().getValues();
  const iAv = valores[0].map(String).indexOf('Aviso vencimientos');
  if (iAv === -1) return;
  const tildados = [];
  valores.forEach((f, i) => {
    const nombre = String(f[0]).trim();
    if (i === 0 || ['Enrique Delfante', 'Natalia Fernández'].indexOf(nombre) === -1) return;
    usu.getRange(i + 1, iAv + 1).setValue(true);
    tildados.push(nombre);
  });
  registrar_(ss, [[new Date(), 'Sistema', 'Aviso vencimientos', 'Tildado para: ' + (tildados.join(', ') || 'nadie'), 'Aplicado', '']]);
  props_().setProperty('AVISO_VENC_TRES', tildados.join(', ') || 'nadie');
}

/** Esquema 29 (01/11/2026, pedido del usuario): columna "Ve también proveedor" en Usuarios. Con Facturas = Propias,
 *  además de las suyas ve las facturas de esos proveedores (texto, varios separados por coma; sin importar mayúsculas
 *  ni espacios) y les adjunta comprobantes; la regla está en ZA.facturaVisiblePara. Al crearla: CHACO POTY para Osmar. */
function asegurarVeTambienProveedor_(ss, usu) {
  const ancho = usu.getLastColumn();
  const enc = usu.getRange(1, 1, 1, ancho).getValues()[0].map(String);
  if (enc.indexOf('Ve también proveedor') !== -1) return;
  const col = ancho + 1;
  usu.getRange(1, col).setValue('Ve también proveedor').setFontWeight('bold').setBackground('#eeeeee');
  const n = usu.getLastRow();
  const puestos = [];
  if (n > 1) {
    const filas = usu.getRange(2, 1, n - 1, 1).getValues();
    usu.getRange(2, col, n - 1, 1).setValues(filas.map((f) => {
      if (String(f[0]).trim() !== 'Osmar Acosta') return [''];
      puestos.push('Osmar Acosta');
      return ['CHACO POTY'];
    }));
  }
  registrar_(ss, [[new Date(), 'Sistema', 'Usuarios', 'Ve también proveedor = CHACO POTY para: ' + (puestos.join(', ') || 'nadie'), 'Aplicado', '']]);
}

/** Esquema 30 (23/12/2026, pedido del usuario): baja de un usuario. Se destilda Activo, se
 *  borra su PIN y se destildan sus avisos y Marca pagos. La fila y todo lo que cargó quedan. Una sola vez, solo si hay
 *  exactamente una fila con ese nombre; el resultado va a Registro. */
function bajaJose_(ss, usu) {
  if (props_().getProperty('BAJA_JOSE')) return;
  const valores = usu.getDataRange().getValues();
  const enc = valores[0].map((h) => String(h).trim());
  const norm = (t) => String(t).trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
  const filas = [];
  valores.forEach((f, i) => { if (i > 0 && norm(f[0]) === 'jose velazquez') filas.push(i + 1); });
  let r = 'Baja de José Velázquez: no se hizo (' + filas.length + ' filas con ese nombre)';
  if (filas.length === 1) {
    usu.getRange(filas[0], enc.indexOf('Activo') + 1).setValue(false);
    usu.getRange(filas[0], enc.indexOf('PIN') + 1).setValue('');
    ['Configurar', 'Marca pagos', 'Aviso vencimientos', 'Recibe avisos'].forEach((c) => {
      const i = enc.indexOf(c);
      if (i !== -1) usu.getRange(filas[0], i + 1).setValue(false);
    });
    r = 'Baja de José Velázquez (fila ' + filas[0] + '): sin Activo, sin PIN, sin avisos';
  }
  registrar_(ss, [[new Date(), 'Sistema', 'Usuarios', r, filas.length === 1 ? 'Aplicado' : 'Error', '']]);
  props_().setProperty('BAJA_JOSE', r);
}

/** Agrega un nombre de Tapfeed a un insumo (sin borrar los que ya tiene), si todavía no lo tiene. */
function agregarNombreTapfeed_(ins, insumo, nombreTf) {
  const col = COLS_INSUMOS.indexOf('Nombre en Tapfeed') + 1;
  const n = ins.getLastRow();
  if (n < 2) return;
  const nombres = ins.getRange(2, 1, n - 1, 1).getValues();
  const fila = nombres.findIndex((f) => String(f[0]).trim() === insumo);
  if (fila === -1) return;
  const celda = ins.getRange(fila + 2, col);
  const actuales = String(celda.getValue() || '').split(';').map((x) => x.trim()).filter(Boolean);
  if (actuales.some((x) => x.toUpperCase() === nombreTf.toUpperCase())) return;
  celda.setValue(actuales.concat([nombreTf]).join('; '));
}

function leerMaquinas_(ss) {
  const sh = ss.getSheetByName('Máquinas');
  const n = sh ? sh.getLastRow() : 0;
  if (n < 2) return [];
  const si = (v) => v === true || /^(SI|SÍ|TRUE)$/i.test(String(v).trim());
  return sh.getRange(2, 1, n - 1, COLS_MAQUINAS.length).getValues().filter((f) => String(f[0]).trim()).map((f) => ({
    codigo: String(f[0]).trim(), nombre: String(f[1]).trim(), combustible: String(f[2]).trim(),
    pideTrabajo: si(f[3]), agrupa: si(f[4]),
    equipos: String(f[5] || '').split(',').map((x) => x.trim()).filter(Boolean), activo: si(f[6]), horometro: si(f[7]),

  }));
}

function leerTrabajos_(ss) {
  const sh = ss.getSheetByName('Trabajos');
  const n = sh ? sh.getLastRow() : 0;
  return n < 2 ? [] : sh.getRange(2, 1, n - 1, 1).getValues().map((f) => String(f[0]).trim()).filter(Boolean);
}

function hoja_(ss, nombre, encabezado) {
  let h = ss.getSheetByName(nombre);
  if (!h) h = ss.insertSheet(nombre);
  if (encabezado && h.getLastRow() === 0) {
    h.getRange(1, 1, 1, encabezado.length).setValues([encabezado]).setFontWeight('bold').setBackground('#eeeeee');
    h.setFrozenRows(1);
  }
  return h;
}

// Una sola vez (01/11/2026, pedido del usuario): los consumos de la mezcla BEEF (maíz quebrado y Beef, desde el 28/09)
// estaban con destino "Autoconsumos" o "AC D Norte"; pasan al destino nuevo "Autoconsumo BEEF". Queda en Registro.
const DESTINO_BEEF = 'Autoconsumo BEEF';
const IDS_DESTINO_BEEF = ['muo6xce4nv03gf', 'muv8r03py5rzu6', 'muvvoelf5dxd73', 'muvvolcs7g9qqr', 'muvwxu8fe4etr4', 'muvwy61dpzit13',
  'muxav1cosdygv0', 'muxavdddo8h4va', 'mv198o3ndp9i3f', 'mv199h6epb1r98', 'mv8ttjkzyhe34t', 'mv8tu7znvzupne', 'mvgqjzyul6vq4u',
  'mvgqkfhjgjy0lk', 'mvpadn3vnf6qm1', 'mvpaehhsizs2l9', 'mvyhluwi4blwev', 'mvyhnog64g8u1f'];
function destinoBeefUnaVez_(ss) {
  const props = props_();
  if (props.getProperty('destinoBeef1')) return;
  conLock_(() => {
    const sh = ss.getSheetByName('Movimientos');
    const col = COLS_MOV.indexOf('Destino') + 1;
    const ahora = new Date();
    const log = [];
    leerMovimientos_(ss).filter((m) => IDS_DESTINO_BEEF.indexOf(m.id) !== -1 && m.destino !== DESTINO_BEEF).forEach((m) => {
      sh.getRange(m.fila, col).setValue(DESTINO_BEEF);
      log.push([ahora, 'Claude (pedido de Quique Delfante)', 'Cambio de destino',
        m.insumo + ' ' + m.cantidad + ' ' + m.unidad + ' (' + ddmmaaaa_(m.fecha) + '): ' + (m.destino || '(vacío)') + ' → ' + DESTINO_BEEF, 'aplicado', m.id]);
    });
    registrar_(ss, log);
    props.setProperty('destinoBeef1', String(log.length));
  });
}

// Una sola vez (01/11/2026, pedido del usuario): la mezcla BEEF cargada con fecha 19/09/2025 era del 19/10/2026, y las
// 5 bolsas de Beef sin destino del 31/10 quedaron de una carga que se repitió bien (15 bolsas): se anulan. Queda en Registro.
function correccionesBeefUnaVez_(ss) {
  const props = props_();
  if (props.getProperty('correccionBeef1')) return;
  conLock_(() => {
    const sh = ss.getSheetByName('Movimientos');
    const ahora = new Date();
    const quien = 'Claude (pedido de Quique Delfante)';
    const log = [];
    leerMovimientos_(ss).forEach((m) => {
      if (['mvgqjzyul6vq4u', 'mvgqkfhjgjy0lk'].indexOf(m.id) !== -1 && m.fecha === '2025-09-19') {
        const celda = sh.getRange(m.fila, COLS_MOV.indexOf('Fecha') + 1);
        const v = celda.getValue();
        if (v instanceof Date) { const d = new Date(v.getTime()); d.setFullYear(2026, 9, 19); celda.setValue(d); }
        else celda.setValue(String(v).replace('2025-09-19', '2026-10-19').replace('19/09/2025', '19/10/2026'));
        log.push([ahora, quien, 'Cambio de fecha', m.insumo + ' ' + m.cantidad + ' ' + m.unidad + ': 19/09/2025 → 19/10/2026', 'aplicado', m.id]);
      }
      if (m.id === 'mvyick1ovi7n1q' && !m.anulado) {
        sh.getRange(m.fila, 16, 1, 2).setValues([[true, quien + ': repetido, la mezcla del 31/10 lleva 15 bolsas (ya cargadas)']]);
        log.push([ahora, quien, 'Anula', 'Consumo ' + m.insumo + ' ' + m.cantidad + ' (' + ddmmaaaa_(m.fecha) + ')', 'aplicado', m.id]);
      }
    });
    registrar_(ss, log);
    if (log.length) reconstruirStock_(ss);
    props.setProperty('correccionBeef1', String(log.length));
  });
}

/** 11/11/2026, una sola vez (pedido de Quique): el conteo de Brangus Negro Robusto (193) quedó con fecha 03/11 y la
 *  IATF PRIMAVERA 2026 de L5-L7 es del 02/11, así que no se descontaba (el stock cuenta desde el primer conteo).
 *  Se pasa el conteo al 01/11; la próxima llamada de la estancia escribe el consumo del 02/11. */
function conteoRobustoUnaVez_(ss) {
  const props = props_();
  if (props.getProperty('conteoRobusto1')) return;
  conLock_(() => {
    const sh = ss.getSheetByName('Movimientos');
    const ahora = new Date();
    const log = [];
    leerMovimientos_(ss).forEach((m) => {
      if (m.id !== 'mw0nr93hcp365y' || m.fecha !== '2026-11-03' || m.tipo !== 'Conteo') return;
      const celda = sh.getRange(m.fila, COLS_MOV.indexOf('Fecha') + 1);
      const v = celda.getValue();
      if (v instanceof Date) { const d = new Date(v.getTime()); d.setFullYear(2026, 10, 1); celda.setValue(d); }
      else celda.setValue(String(v).replace('2026-11-03', '2026-11-01').replace('03/11/2026', '01/11/2026'));
      log.push([ahora, 'Claude (pedido de Quique Delfante)', 'Cambio de fecha', 'Conteo ' + m.insumo + ' ' + m.cantidad +
        ': 03/11/2026 → 01/11/2026 (para que se descuente la IATF del 02/11)', 'aplicado', m.id]);
    });
    registrar_(ss, log);
    if (log.length) reconstruirStock_(ss);
    props.setProperty('conteoRobusto1', String(log.length));
  });
}

/** Una sola vez (25/11/2026, pedido de Quique Delfante): las facturas de Baris de Balanceado Pre destete vienen en kg
 *  y el ítem se asignó con factor 1 → 33.000 kg entraron como 33.000 bolsas. Equivalencia a 1/40 y los ingresos
 *  FAC- corregidos en el lugar (cantidad e ID nuevo, el mismo que calcularía sincronizarFacturaStock_). */
function preDesteteKgUnaVez_(ss) {
  const props = props_();
  if (props.getProperty('preDesteteKg1')) return;
  conLock_(() => {
    const ins = leerInsumos_(ss).find((i) => i.nombre === 'Balanceado Pre destete');
    const factor = 1 / ins.kgUnidad;
    const ahora = new Date();
    const quien = 'Claude (pedido de Quique Delfante)';
    const log = [];
    const shE = ss.getSheetByName(HOJA_EQUIV);
    const shF = ss.getSheetByName(HOJA_FACSTOCK);
    if (!ins || !shE || !shF || shE.getLastRow() < 2 || shF.getLastRow() < 2) { props.setProperty('preDesteteKg1', 'nada'); return; }
    const ve = shE.getRange(2, 1, shE.getLastRow() - 1, COLS_EQUIV.length).getValues();
    ve.forEach((f, i) => {
      if (f[4] !== ins.nombre || Number(f[5]) !== 1 || !/BARIS/i.test(String(f[2]))) return;
      shE.getRange(i + 2, 6).setValue(factor);
      log.push([ahora, quien, 'Factura al stock', 'Equivalencia ' + f[1] + ' → ' + ins.nombre + ': factor 1 → ' + factor + ' (la factura viene en kg)', 'Aplicado', '']);
    });
    const vf = shF.getRange(2, 1, shF.getLastRow() - 1, COLS_FACSTOCK.length).getValues();
    const shM = ss.getSheetByName('Movimientos');
    const movs = leerMovimientos_(ss);
    vf.forEach((f, i) => {
      if (f[8] !== ins.nombre || Number(f[9]) !== 1 || f[11] !== ESTADOS_FAC.cargado) return;
      const m = movs.find((x) => x.id === String(f[12]) && !x.anulado);
      if (!m) return;
      const cant = redondeoFac_(cantFac_(f[7]) * factor);
      const fecha = esFecha_(iso_(f[13])) ? iso_(f[13]) : m.fecha;
      const id = PREFIJO_FAC + f[0] + '-' + f[4] + '-' + marcaFac_(ins.nombre + '|' + cant + '|' + fecha);
      shM.getRange(m.fila, 1).setValue(id);
      shM.getRange(m.fila, 5).setValue(cant);
      shF.getRange(i + 2, 10, 1, 2).setValues([[factor, cant]]);
      shF.getRange(i + 2, 13).setValue(id);
      log.push([ahora, quien, 'Factura al stock', 'Ingreso ' + ins.nombre + ' de la factura ' + f[2] + ': ' + m.cantidad + ' → ' + cant + ' ' + ins.unidad +
        ' (' + cantFac_(f[7]) + ' kg ÷ ' + ins.kgUnidad + ')', 'Aplicado', id]);
    });
    registrar_(ss, log);
    if (log.length) { reconstruirStock_(ss); publicarDatosInforme_(ss); }
    props.setProperty('preDesteteKg1', ahora.toISOString() + ' (' + log.length + ')');
  });
}

/** Una sola vez (02/12/2026, pedido de Quique Delfante): "INDUSCIO" (sin presentación, frasco de 20 ml) se creó de más.
 *  Su único movimiento (Ingreso de 50 frascos del 17/11, José Velázquez) pasa a "INDUSCIO 20 ml" y se borra la fila
 *  del producto. INDUSCIO 50 ml e INDUSCIO 20 ml no se tocan. */
function induscioUnaVez_(ss) {
  const props = props_();
  if (props.getProperty('induscio1')) return;
  conLock_(() => {
    const ahora = new Date();
    const quien = 'Claude (pedido de Quique Delfante)';
    const log = [];
    const destino = 'INDUSCIO 20 ml';
    if (!leerInsumos_(ss).some((i) => i.nombre === destino)) { props.setProperty('induscio1', 'falta ' + destino); return; }
    const shM = ss.getSheetByName('Movimientos');
    const colIns = COLS_MOV.indexOf('Insumo') + 1;
    leerMovimientos_(ss).forEach((m) => {
      if (m.insumo.trim() !== 'INDUSCIO') return;
      shM.getRange(m.fila, colIns).setValue(destino);
      log.push([ahora, quien, 'Cambio de producto', m.tipo + ' ' + m.cantidad + ' ' + m.unidad + ' del ' + m.fecha + ': INDUSCIO → ' + destino, 'aplicado', m.id]);
    });
    const shI = ss.getSheetByName('Insumos');
    const nombres = shI.getRange(1, 1, shI.getLastRow(), 1).getValues();
    for (let i = nombres.length - 1; i >= 1; i--) {
      if (String(nombres[i][0]).trim() !== 'INDUSCIO') continue;
      shI.deleteRow(i + 1);
      log.push([ahora, quien, 'Producto eliminado', 'INDUSCIO (Sanidad, frasco de 20 ml, duplicado de ' + destino + ')', 'aplicado', '']);
    }
    registrar_(ss, log);
    if (log.length) reconstruirStock_(ss);
    props.setProperty('induscio1', ahora.toISOString() + ' (' + log.length + ')');
  });
}

/** Una sola vez (03/12/2026, pedido de Quique Delfante): facturas Genetyx 001-001-0006553 (15/10) y 001-001-0007011
 *  (16/11) ya estaban en el stock por ingresos a mano (José Velázquez 22/10 con "7338", y 17/11 sin N°; Maxrelin con
 *  "7011"). Se les pone el N° completo para que, al cargar las facturas, sus ítems queden "Ya cargado a mano" y no
 *  sumen. Además se aprenden los ítems de Genetyx por código (los kits, conservadoras y nitrógeno no son stock). */
const GENETYX_FAC_A_MANO = {
  '001-001-0006553': ['mw0i6qeqv0ecpi', 'mw0ibmcxaieyxg', 'mw0imzk9t2h11v', 'mw0vw6filsdkob', 'mw0vx2ckden762', 'mw0vxsolcn1fey',
    'mw0vyl4dceyabj', 'mw0vz319cn6pzo'],
  '001-001-0007011': ['mwr2aftnerh5jt', 'mwr2e9si60qjhw', 'mwr2ernx4yon5b', 'mwr2f5sxb0u9kr', 'mwr2fs3egquj7t', 'mx6u0unxbu269y'],
};
const GENETYX_EQUIV = [   // '(no es stock)' = NO_ES_STOCK (está en FacturasStock.gs, que carga después)
  ['GG00005', 'REPRO ONE 0,5G', 'REPRO ONE 0,5 g (DISPOSITIVO)'],
  ['GG00001', 'SYNCROGEN 100 ML', 'SYNCROGEN 100 ml'],
  ['GG00002', 'CIPION 10 ML', 'CIPION 10 ml'],
  ['GG00003', 'INDUSCIO 20 ML', 'INDUSCIO 20 ml'],
  ['GG000100', 'INDUSCIO 50 ML', 'INDUSCIO 50 ml'],
  ['GG00008', 'ECGEN PO 5000 UI', 'ECGEN 5000 UI'],
  ['GG00006', 'MAXRELIN 50 ML', 'MAXRELIN 50 ml'],
  ['K0000001', 'KIT REPRODUCTIVO 2 ml', '(no es stock)'],
  ['K0000011', 'KIT REPRODUCTIVO 1,5 ml', '(no es stock)'],
  ['MT00061', 'CONSERVADORA 29 LTS', '(no es stock)'],
  ['MT00044', 'CONSERVADORA 8 LTS', '(no es stock)'],
  ['11NITRO', 'NITROGENO', '(no es stock)'],
];
function genetyxFacturasUnaVez_(ss) {
  const props = props_();
  if (props.getProperty('genetyx3fac')) return;
  conLock_(() => {
    const ahora = new Date();
    const quien = 'Claude (pedido de Quique Delfante)';
    const log = [];
    const shM = ss.getSheetByName('Movimientos');
    const colFac = COLS_MOV.indexOf('Factura') + 1;
    const porId = {};
    leerMovimientos_(ss).forEach((m) => { porId[m.id] = m; });
    Object.keys(GENETYX_FAC_A_MANO).forEach((num) => {
      GENETYX_FAC_A_MANO[num].forEach((id) => {
        const m = porId[id];
        if (!m || m.anulado || m.tipo !== 'Ingreso') { log.push([ahora, quien, 'Factura al stock', 'No encontrado: ' + id, 'Rechazado', id]); return; }
        shM.getRange(m.fila, colFac).setValue(num);
        log.push([ahora, quien, 'Factura al stock', 'Factura "' + num + '" asociada al ingreso a mano de ' + m.insumo + ' ' + m.cantidad +
          ' (' + ddmmaaaa_(m.fecha) + ', antes "' + m.factura + '")', 'Aplicado', id]);
      });
    });
    const nombres = {};
    leerInsumos_(ss).forEach((i) => { nombres[i.nombre] = true; });
    const factura = { ruc: '80090332-3', proveedor: 'GENETYX S.A.' };
    GENETYX_EQUIV.forEach(([codigo, desc, insumo]) => {
      if (insumo !== NO_ES_STOCK && !nombres[insumo]) { log.push([ahora, quien, 'Equivalencia', 'Falta el producto ' + insumo, 'Rechazado', codigo]); return; }
      aprenderEquivalencia_(ss, { nombre: quien }, factura, { codigo, descripcion: desc }, insumo, 1);
      log.push([ahora, quien, 'Equivalencia', 'Genetyx ' + codigo + ' (' + desc + ') → ' + insumo, 'Aplicado', codigo]);
    });
    registrar_(ss, log);
    props.setProperty('genetyx3fac', ahora.toISOString() + ' (' + log.length + ')');
  });
}

/** Una sola vez (16/12/2026, pedido de Quique Delfante): productos que se aplican a ojo, sin dosis por caravana, pasan
 *  de Medicamentos a Materiales sanitarios: la baja se carga a mano acá (Consumo) y la estancia deja de ofrecerlos.
 *  Solo cambia la columna Rubro; saldos y movimientos quedan igual. */
const A_OJO_A_MATERIALES = ['BERTAC', 'BERTAC 500ml', 'CIDENTAL 250 ml', 'CIDENTAL 500 ml', 'GALMETRIN PLUS SPRY', 'NOPIETIN',
  'TINTURA DE YODO', 'UMBICURA'];
function aOjoAMaterialesUnaVez_(ss, marca, productos) {
  const props = props_();
  if (props.getProperty(marca)) return;
  conLock_(() => {
    const ahora = new Date();
    const sh = ss.getSheetByName('Insumos');
    const cRubro = COLS_INSUMOS.indexOf('Rubro');
    const cModulo = COLS_INSUMOS.indexOf('Módulo');
    const filas = sh.getRange(2, 1, sh.getLastRow() - 1, COLS_INSUMOS.length).getValues();
    const log = productos.map((nombre) => {
      const k = filas.findIndex((f) => String(f[0]).trim().toUpperCase() === nombre.toUpperCase() && String(f[cModulo]).trim() === 'Sanidad');
      if (k !== -1) sh.getRange(k + 2, cRubro + 1).setValue(RUBRO_MATERIALES);
      return [ahora, 'Claude (pedido de Quique Delfante)', 'Editar producto', nombre + (k === -1 ? ': no encontrado' :
        ': ' + filas[k][cRubro] + ' → ' + RUBRO_MATERIALES + ' (se aplica a ojo, baja a mano)'), k === -1 ? 'Rechazado' : 'Aplicado', ''];
    });
    registrar_(ss, log);
    reconstruirStock_(ss);
    props.setProperty(marca, ahora.toISOString() + ' (' + log.filter((l) => l[4] === 'Aplicado').length + ')');
  });
}

function conLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(); } finally { lock.releaseLock(); }
}

// ---------------------------------------------------------------- web (lo que llama la app)
function doGet() {
  asegurarConfigurado_();
  importarCargaInicial_(SpreadsheetApp.getActive());
  fardosAjusteAConteo_(SpreadsheetApp.getActive());
  eproBolsa30_(SpreadsheetApp.getActive());
  papeleraInformesViejos_();
  papeleraInformes3110_();
  limpiarReemplazosTapfeed_(SpreadsheetApp.getActive());
  destinoBeefUnaVez_(SpreadsheetApp.getActive());
  correccionesBeefUnaVez_(SpreadsheetApp.getActive());
  conteoRobustoUnaVez_(SpreadsheetApp.getActive());
  preDesteteKgUnaVez_(SpreadsheetApp.getActive());
  induscioUnaVez_(SpreadsheetApp.getActive());
  genetyxFacturasUnaVez_(SpreadsheetApp.getActive());
  aOjoAMaterialesUnaVez_(SpreadsheetApp.getActive(), 'aOjoMateriales1', A_OJO_A_MATERIALES);
  aOjoAMaterialesUnaVez_(SpreadsheetApp.getActive(), 'aOjoMateriales2', ['GALMETRIN POMADA']);   // pedido del mismo día
  sinFotoUnaVez_();
  borrarCalendarioUnaVez_();
  publicarDatosInforme_(SpreadsheetApp.getActive());
  const pagos = marcarPagadasViejas_() + recalcularVencChaco_();
  const url = SpreadsheetApp.getActive().getUrl();
  return HtmlService.createHtmlOutput(
    '<div style="font-family:sans-serif;font-size:20px;padding:24px">' +
    '<p>✓ <b>Registros Zehirut</b> está funcionando.</p>' + (pagos ? '<p>' + pagos + '</p>' : '') +
    '<p>Esquema ' + ESQUEMA + (/sin Activo/.test(props_().getProperty('BAJA_JOSE') || '') ? ' aplicado' : ' con error (ver Registro)') + '</p>' +
    '<p><a href="' + url + '" target="_blank">Abrir la planilla</a></p></div>')
    .setTitle('Registros Zehirut');
}

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); }
  catch (err) { return json_({ ok: false, error: 'pedido inválido' }); }
  try {
    asegurarConfigurado_();
    limpiarObsoletos_();
    avisoFacturasDiario_();
    switch (body.accion) {
      case 'entrar': return json_(entrar_(body));
      case 'guardar': return json_(guardar_(body));
      case 'datos': return json_(datos_(body));
      case 'catalogo': return json_(guardarCatalogo_(body));
      case 'tapfeed': return json_(cargarTapfeed_(body));
      case 'premezcla': return json_(cargarPremezcla_(body));
      case 'excel': return json_(exportarExcel_(body));
      case 'za': return json_(zehirut_(body));
      case 'estancia': return json_(estancia_(body));
      case 'correoEstancia': return json_(correoEstancia_(body));
      case 'claveEstancia': return json_(fijarClaveEstancia_(body));
      case 'producto': return json_(guardarProducto_(body));
      case 'facturaStock': return json_(facturaStockConRegistro_(body));
      default: return json_({ ok: false, error: 'acción desconocida' });
    }
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------- usuarios y permisos
// Freno contra probar PIN al azar: después de 15 errores en 10 minutos no se acepta ninguno.
const MAX_FALLOS = 15;

function leerUsuarios_(ss) {
  const sh = ss.getSheetByName('Usuarios');
  const n = sh.getLastRow();
  if (n < 2) return [];
  const enc = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  return sh.getRange(2, 1, n - 1, enc.length).getValues().map((f) => {
    const permisos = {};
    MODULOS.forEach((m) => {
      const i = enc.indexOf(m);
      permisos[m] = i === -1 ? '' : String(f[i] || '').trim();
    });
    const activo = f[2] === true || /^(SI|SÍ|TRUE)$/i.test(String(f[2]).trim());
    const iConf = enc.indexOf('Configurar');
    const configura = iConf !== -1 && (f[iConf] === true || /^(SI|SÍ|TRUE)$/i.test(String(f[iConf]).trim()));
    return { nombre: String(f[0]).trim(), pin: String(f[1]).trim(), activo, permisos, configura };
  }).filter((u) => u.nombre && u.pin && u.activo);
}

/** Usuario dueño de ese PIN, o error. Dos usuarios con el mismo PIN: no se adivina cuál es. */
function usuarioDe_(ss, pin) {
  pin = String(pin || '').trim();
  const cache = CacheService.getScriptCache();
  const fallos = Number(cache.get('fallos') || 0);
  if (fallos >= MAX_FALLOS) throw new Error('demasiados intentos con PIN equivocado; esperá 10 minutos');
  const encontrados = pin ? leerUsuarios_(ss).filter((u) => u.pin === pin) : [];
  if (encontrados.length > 1) throw new Error('ese PIN lo tienen dos usuarios; avisale al administrador');
  if (!encontrados.length) {
    cache.put('fallos', String(fallos + 1), 600);
    throw Object.assign(new Error('PIN incorrecto'), { pinInvalido: true });
  }
  return encontrados[0];
}

function nivel_(u, modulo) {
  return NIVELES[String(u.permisos[modulo] || '').toUpperCase()] || 0;
}

function exigir_(u, modulo, minimo) {
  if (nivel_(u, modulo) < NIVELES[minimo]) {
    throw new Error('no tenés permiso para ' + (minimo === 'VER' ? 'ver ' : minimo === 'CARGAR' ? 'cargar en ' : 'administrar ') + modulo);
  }
}

function publico_(u) {
  return { nombre: u.nombre, permisos: u.permisos, configura: !!u.configura };
}

function entrar_(body) {
  const ss = SpreadsheetApp.getActive();
  try {
    return { ok: true, usuario: publico_(usuarioDe_(ss, body.pin)) };
  } catch (e) {
    if (e.pinInvalido) return { ok: true, usuario: null };
    throw e;
  }
}

// ---------------------------------------------------------------- utilidades de fechas
function iso_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, ZONA, 'yyyy-MM-dd');
  const s = String(v || '');
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? m[3] + '-' + m[2] + '-' + m[1] : s;
}

function ddmmaaaa_(isoFecha) {
  const p = isoFecha.split('-');
  return p[2] + '/' + p[1] + '/' + p[0];
}

function sumarDias_(isoFecha, n) {
  const p = isoFecha.split('-');
  const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + n);
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}

const esFecha_ = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const texto_ = (v, max) => String(v == null ? '' : v).trim().slice(0, max || 120);

// ---------------------------------------------------------------- catálogos (insumos / destinos)
function leerInsumos_(ss) {
  const sh = ss.getSheetByName('Insumos');
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, COLS_INSUMOS.length).getValues()
    .filter((f) => String(f[0]).trim())
    .map((f) => ({
      nombre: String(f[0]).trim(),
      unidad: String(f[1]).trim() || 'kg',
      kgUnidad: f[2] === '' ? null : Number(f[2]),
      minimo: f[3] === '' ? null : Number(f[3]),
      activo: f[4] === true || String(f[4]).toUpperCase() === 'TRUE',
      porEstancia: f[5] === true || String(f[5]).toUpperCase() === 'TRUE',
      propia: f[6] === true || String(f[6]).toUpperCase() === 'TRUE',
      tapfeed: String(f[7] || '').trim(),
      modulo: String(f[8] || '').trim() || 'Stock',
      rubro: String(f[9] || '').trim(),
      contenido: f[10] === '' || f[10] == null ? null : Number(f[10]),
      unidadContenido: String(f[11] || '').trim(),
      principio: String(f[12] || '').trim(),
      indicacion: String(f[13] || '').trim(),
      laboratorio: String(f[14] || '').trim(),
      proveedor: String(f[15] || '').trim(),
      dosisBase: f[16] === '' || f[16] == null ? null : Number(f[16]),
      pesoBase: f[17] === '' || f[17] == null ? null : Number(f[17]),
    }));
}

function leerDestinos_(ss) {
  const sh = ss.getSheetByName('Destinos');
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, 2).getValues()
    .filter((f) => String(f[0]).trim())
    .map((f) => ({ nombre: String(f[0]).trim(), activo: f[1] === true || String(f[1]).toUpperCase() === 'TRUE' }));
}

/** Reemplaza la lista de insumos o de destinos (solo quien tiene tildado Configurar). Nunca se borra
 *  uno que tenga movimientos: se desactiva, para que el historial siga mostrando su nombre. */
function guardarCatalogo_(body) {
  const ss = SpreadsheetApp.getActive();
  const u = usuarioDe_(ss, body.pin);
  if (!u.configura) throw new Error('no tenés permiso para cambiar las listas (insumos, destinos, trabajos)');
  return conLock_(() => {
    const usados = {};
    leerMovimientos_(ss).forEach((m) => { usados[m.insumo] = true; usados['D:' + m.destino] = true; });
    let filas, sh, ancho;
    if (body.tipo === 'insumos') {
      // La lista de Stock (los de Combustible y Sanidad se conservan: Sanidad se edita de a un producto).
      const enAlcance = (i) => i.modulo === 'Stock';
      const vistos = {};
      const previos = leerInsumos_(ss);   // una sola lectura de la hoja (antes se leía una vez por insumo)
      filas = (Array.isArray(body.lista) ? body.lista : []).map((x) => {
        const nombre = texto_(x.nombre, 60);
        const unidad = texto_(x.unidad, 20) || 'kg';
        const kg = x.kgUnidad === '' || x.kgUnidad == null ? '' : Number(x.kgUnidad);
        const minimo = x.minimo === '' || x.minimo == null ? '' : Number(x.minimo);
        if (!nombre) throw new Error('hay un insumo sin nombre');
        if (vistos[nombre.toUpperCase()]) throw new Error('el insumo "' + nombre + '" está repetido');
        vistos[nombre.toUpperCase()] = true;
        if (kg !== '' && !(kg > 0)) throw new Error('kg por unidad inválido en ' + nombre);
        if (minimo !== '' && !(minimo >= 0)) throw new Error('stock mínimo inválido en ' + nombre);
        // El nombre en Tapfeed no se edita desde la app: se conserva el de la hoja.
        const antes = previos.find((i) => i.nombre.toUpperCase() === nombre.toUpperCase());
        return [nombre, unidad, kg, minimo, x.activo !== false, x.porEstancia === true, x.propia === true, antes ? antes.tapfeed : '', 'Stock', '', '', '',
          '', '', '', '', '', ''];
      });
      const filaDe = (i, activo) => [i.nombre, i.unidad, i.kgUnidad == null ? '' : i.kgUnidad, i.minimo == null ? '' : i.minimo, activo, !!i.porEstancia, !!i.propia, i.tapfeed, i.modulo,
        i.rubro, i.contenido == null ? '' : i.contenido, i.unidadContenido]
        .concat(CAMPOS_FICHA.map((k) => (i[k] == null ? '' : i[k])));
      previos.forEach((i) => {
        if (!enAlcance(i)) {
          if (vistos[i.nombre.toUpperCase()]) throw new Error('"' + i.nombre + '" ya existe en ' + (i.modulo === 'Sanidad' ? i.rubro : 'el módulo ' + i.modulo));
          filas.push(filaDe(i, i.activo));
        } else if (usados[i.nombre] && !vistos[i.nombre.toUpperCase()]) filas.push(filaDe(i, false));
      });
      sh = ss.getSheetByName('Insumos'); ancho = COLS_INSUMOS.length;
    } else if (body.tipo === 'trabajos') {
      // Lista de trabajos (Combustible y Horómetro). Sacar uno no toca lo ya cargado: solo deja de
      // aparecer en el desplegable.
      const vistos = {};
      filas = (Array.isArray(body.lista) ? body.lista : []).map((x) => {
        const nombre = texto_(x, 60);
        if (!nombre) throw new Error('hay un trabajo sin nombre');
        if (vistos[nombre.toUpperCase()]) throw new Error('el trabajo "' + nombre + '" está repetido');
        vistos[nombre.toUpperCase()] = true;
        return [nombre];
      });
      sh = ss.getSheetByName('Trabajos'); ancho = 1;
    } else if (body.tipo === 'destinos') {

      const vistos = {};
      filas = (Array.isArray(body.lista) ? body.lista : []).map((x) => {
        const nombre = texto_(x.nombre, 60);
        if (!nombre) throw new Error('hay un destino sin nombre');
        if (vistos[nombre.toUpperCase()]) throw new Error('el destino "' + nombre + '" está repetido');
        vistos[nombre.toUpperCase()] = true;
        return [nombre, x.activo !== false];
      });
      leerDestinos_(ss).forEach((d) => {
        if (usados['D:' + d.nombre] && !vistos[d.nombre.toUpperCase()]) filas.push([d.nombre, false]);
      });
      sh = ss.getSheetByName('Destinos'); ancho = 2;
    } else {
      throw new Error('catálogo desconocido');
    }
    if (!filas.length) throw new Error('la lista quedó vacía');
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, ancho).clearContent();
    sh.getRange(2, 1, filas.length, ancho).setValues(filas);
    registrar_(ss, [[new Date(), u.nombre, 'Editar ' + body.tipo, filas.map((f) => f[0]).join(', '), 'Aplicado', '']]);
    reconstruirStock_(ss);
    return { ok: true };
  });
}

// ---------------------------------------------------------------- movimientos y stock
/** Completa una fila de Movimientos hasta el ancho de la hoja: si se agregan columnas, las que
 *  armaban filas más cortas siguen andando (la carga de Tapfeed se rompió así al sumar Combustible). */
function filaMov_(f) {
  return f.length >= COLS_MOV.length ? f : f.concat(new Array(COLS_MOV.length - f.length).fill(''));
}

function leerMovimientos_(ss) {
  const sh = ss.getSheetByName('Movimientos');
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, COLS_MOV.length).getValues().map((f, i) => ({
    fila: i + 2,
    id: String(f[0]),
    fecha: iso_(f[1]),
    tipo: String(f[2]),
    insumo: String(f[3]),
    cantidad: Number(f[4]) || 0,
    unidad: String(f[5]),
    kg: f[6] === '' ? null : Number(f[6]),
    destino: String(f[7]),
    proveedor: String(f[8]),
    remito: String(f[9]),
    factura: String(f[10]),
    nota: String(f[11]),
    usuario: String(f[12]),
    anulado: f[15] === true || String(f[15]).toUpperCase() === 'TRUE',
    anuladoPor: String(f[16]),
    ts: Number(f[17]) || 0,
    estancia: String(f[18] || ''),
    maquina: String(f[19] || ''),
    equipo: String(f[20] || ''),
    trabajo: String(f[21] || ''),
    finca: String(f[22] || ''),
  })).filter((m) => m.id);
}

/** Clave del saldo: el insumo, o insumo|ESTANCIA si lleva stock por estancia. */
function claveStock_(insumo, estancia) {
  return estancia ? insumo + '|' + estancia : insumo;
}

/** Saldo de cada insumo (y estancia): en orden de fecha (y de carga dentro del día), un conteo
 *  fija el saldo y ingresos/consumos suman o restan. Los anulados no cuentan. */
function calcularStock_(insumos, movs) {
  const s = {};
  const nuevo = (insumo, estancia) => ({ insumo, estancia: estancia || '', cantidad: 0, ultimoConteo: null, ultimo: null });
  insumos.forEach((i) => {
    if (i.porEstancia) ESTANCIAS.forEach((e) => { s[claveStock_(i.nombre, e)] = nuevo(i.nombre, e); });
    else s[i.nombre] = nuevo(i.nombre, '');
  });
  movs.filter((m) => !m.anulado)
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.ts - b.ts))
    .forEach((m) => {
      const k = claveStock_(m.insumo, m.estancia);
      const x = s[k] || (s[k] = nuevo(m.insumo, m.estancia));
      if (m.tipo === 'Conteo') { x.cantidad = m.cantidad; x.ultimoConteo = m.fecha; }
      else if (m.tipo === 'Ingreso') x.cantidad += m.cantidad;
      else if (m.tipo === 'Consumo') x.cantidad -= m.cantidad;
      x.cantidad = Math.round(x.cantidad * 1000) / 1000;
      x.ultimo = m.fecha;
    });
  return s;
}

function nombreEstancia_(e) {
  return e === 'LA PRUDENCIA' ? 'La Prudencia' : e === 'LA PACIENCIA' ? 'La Paciencia' : e;
}

function reconstruirStock_(ss, movs) {
  movs = movs || leerMovimientos_(ss);
  const insumos = leerInsumos_(ss);
  const saldos = calcularStock_(insumos, movs);
  const sh = ss.getSheetByName('Stock');
  const hoy = Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd');
  const desde7 = sumarDias_(hoy, -6);
  const consumo7 = {};
  movs.forEach((m) => {
    const k = claveStock_(m.insumo, m.estancia);
    if (!m.anulado && m.tipo === 'Consumo' && !esAjusteStock_(m) && m.fecha >= desde7 && m.fecha <= hoy) consumo7[k] = (consumo7[k] || 0) + m.cantidad;
  });
  // "Equivale a": en kg (bolsas), o en ml / unidades sueltas en Sanidad (frascos, cajas).
  const valores = [['Insumo', 'Stock', 'Unidad', 'Equivale a', 'Consumo últimos 7 días', 'Promedio por día', 'Alcanza para (días)', 'Stock mínimo', 'Último conteo', 'Último movimiento']];
  const fondos = [valores[0].map(() => '#eeeeee')];
  insumos.forEach((i) => {
    // Un renglón por estancia si el insumo lleva stock por estancia (más uno "sin estancia"
    // solo si quedó algo cargado antes de separarlo).
    const claves = Object.keys(saldos).filter((k) => saldos[k].insumo === i.nombre &&
      (!i.porEstancia ? !saldos[k].estancia : (saldos[k].estancia || saldos[k].ultimo)));
    claves.forEach((k) => {
      const x = saldos[k];
      if (!i.activo && !x.ultimo) return;
      const c7 = consumo7[k] || 0;
      const prom = Math.round((c7 / 7) * 100) / 100;
      const bajo = i.minimo != null && x.cantidad < i.minimo;
      valores.push([
        i.nombre + (i.porEstancia ? ' – ' + (x.estancia ? nombreEstancia_(x.estancia) : 'sin estancia') : ''),
        x.cantidad, i.unidad, i.contenido ? Math.round(x.cantidad * i.contenido) + ' ' + i.unidadContenido
          : i.kgUnidad ? x.cantidad * i.kgUnidad : (i.unidad === 'kg' ? x.cantidad : ''),

        c7, prom, prom > 0 ? Math.floor(x.cantidad / prom) : '', i.minimo == null ? '' : i.minimo,
        x.ultimoConteo ? ddmmaaaa_(x.ultimoConteo) : '', x.ultimo ? ddmmaaaa_(x.ultimo) : '',
      ]);
      fondos.push(valores[0].map(() => (bajo ? '#F7C1C1' : '#ffffff')));
    });
  });
  sh.clear();
  sh.getRange(1, 1, valores.length, valores[0].length).setValues(valores).setBackgrounds(fondos).setVerticalAlignment('middle');
  sh.getRange(1, 1, 1, valores[0].length).setFontWeight('bold');
  sh.setFrozenRows(1);
  sh.getRange('A1').setNote('Se rearma sola con cada carga. No editar: los cambios se hacen desde la app o en Movimientos.');
}

function registrar_(ss, filas) {
  if (!filas.length) return;
  const sh = ss.getSheetByName('Registro');
  sh.getRange(sh.getLastRow() + 1, 1, filas.length, COLS_REGISTRO.length).setValues(filas);
}

// ---------------------------------------------------------------- guardar (cola del teléfono)
// Cada op: { id, ts, tipo: 'mov' | 'anular' | 'factura' | 'lluvia', ... }.
// Respuesta por op: aplicado | duplicado (ya había llegado) | rechazado (con motivo).
function guardar_(body) {
  const ss = SpreadsheetApp.getActive();
  const u = usuarioDe_(ss, body.pin);
  const ops = Array.isArray(body.ops) ? body.ops : [];
  return conLock_(() => {
    const ahora = new Date();
    const hoy = Utilities.formatDate(ahora, ZONA, 'yyyy-MM-dd');
    const shM = ss.getSheetByName('Movimientos');
    const movs = leerMovimientos_(ss);
    const porId = {};
    movs.forEach((m) => { porId[m.id] = m; });
    const insumos = {};
    leerInsumos_(ss).forEach((i) => { insumos[i.nombre] = i; });
    const destinos = {};
    leerDestinos_(ss).forEach((d) => { destinos[d.nombre] = d; });
    const maquinas = {};
    leerMaquinas_(ss).forEach((q) => { maquinas[q.codigo] = q; });
    const moduloDe = (insumo) => (insumos[insumo] ? insumos[insumo].modulo : 'Stock');
    // Partes de horómetro (hoja propia): se leen solo si llega alguno o una anulación.
    let partes = null;
    const parteDe = (id) => {
      if (!partes) { partes = {}; leerPartes_(ss).forEach((p) => { partes[p.id] = p; }); }
      return partes[id];
    };
    const shH = ss.getSheetByName('Horómetro');
    const nuevasHoras = [];
    let trabajos = null;
    const yaProcesados = idsRegistro_(ss);
    const nuevas = [];
    const log = [];
    const resultados = [];
    const lluvias = [];
    let tocoStock = false;

    ops.forEach((op) => {
      const id = texto_(op.id, 40);
      const ts = Number(op.ts);
      const horaTel = isFinite(ts) ? Utilities.formatDate(new Date(ts), ZONA, 'dd/MM/yyyy HH:mm:ss') : '';
      const res = (estado, detalle, motivo) => {
        resultados.push({ id, estado, motivo: motivo || '' });
        if (estado === 'aplicado') yaProcesados[id] = true;
        if (estado !== 'duplicado') log.push([ahora, u.nombre, accionTexto_(op), detalle, estado === 'aplicado' ? 'Aplicado' : 'Rechazado: ' + motivo, id]);
      };
      if (!id || !isFinite(ts)) return res('rechazado', '', 'dato inválido');
      if (porId[id] || yaProcesados[id] || (op.tipo === 'horas' && parteDe(id))) return res('duplicado');
      try {
        if (op.tipo === 'mov') {
          exigir_(u, moduloDe(texto_(op.insumo, 60)), 'CARGAR');
          trabajos = trabajos || leerTrabajos_(ss);
          const m = validarMov_(op, u, insumos, destinos, hoy, maquinas, trabajos);
          const fila = [id, m.fecha, m.tipo, m.insumo, m.cantidad, m.unidad, m.kg == null ? '' : m.kg, m.destino,
            m.proveedor, m.remito, m.factura, m.nota, u.nombre, horaTel, ahora, false, '', ts, m.estancia,
            m.maquina, m.equipo, m.trabajo, m.finca];
          nuevas.push(fila);
          porId[id] = { id, fecha: m.fecha, tipo: m.tipo, insumo: m.insumo, estancia: m.estancia, cantidad: m.cantidad, usuario: u.nombre, anulado: false, ts };
          movs.push(porId[id]);
          tocoStock = true;
          res('aplicado', m.tipo + ' ' + m.insumo + (m.estancia ? ' (' + nombreEstancia_(m.estancia) + ')' : '') + ' ' + m.cantidad + ' ' + m.unidad + ' (' + ddmmaaaa_(m.fecha) + ')' + (m.destino ? ' → ' + m.destino : ''));
        } else if (op.tipo === 'horas') {
          exigir_(u, MODULO_HORAS, 'CARGAR');
          trabajos = trabajos || leerTrabajos_(ss);
          const p = validarParte_(op, u, maquinas, trabajos, hoy);
          nuevasHoras.push([id, p.fecha, p.codigo, p.maquina, p.trabajo, p.cantidad, p.unidadCantidad, p.unidadNegocio,
            p.inicio, p.fin, p.horas, p.nota, u.nombre, horaTel, ahora, false, '', ts]);
          parteDe(id);
          partes[id] = Object.assign({ id, usuario: u.nombre, anulado: false, ts }, p);
          res('aplicado', 'Horómetro ' + p.maquina + ' ' + p.inicio + ' → ' + p.fin + ' (' + p.horas + ' h, ' + ddmmaaaa_(p.fecha) + ') ' + p.trabajo);
        } else if (op.tipo === 'anular' && !porId[texto_(op.ref, 40)] && parteDe(texto_(op.ref, 40))) {
          // Anular un parte de horómetro: mismas reglas que un movimiento (permisos de Combustible).
          const ref = parteDe(texto_(op.ref, 40));
          exigir_(u, MODULO_HORAS, 'CARGAR');
          if (ref.anulado) return res('duplicado');
          if (nivel_(u, MODULO_HORAS) < NIVELES.ADMINISTRAR && (ref.usuario !== u.nombre || ref.fecha < sumarDias_(hoy, -7))) {
            throw new Error('solo quien administra Combustible puede anular horas cargadas por otros o de hace más de 7 días');
          }
          const motivo = texto_(op.motivo, 200);
          ref.anulado = true;
          if (ref.fila) shH.getRange(ref.fila, 16, 1, 2).setValues([[true, u.nombre + (motivo ? ': ' + motivo : '')]]);
          else nuevasHoras.forEach((f) => { if (f[0] === ref.id) { f[15] = true; f[16] = u.nombre + (motivo ? ': ' + motivo : ''); } });
          res('aplicado', 'Anula horas de ' + ref.maquina + ' (' + ddmmaaaa_(ref.fecha) + ')');
        } else if (op.tipo === 'anular' || op.tipo === 'factura') {
          const ref = porId[texto_(op.ref, 40)];
          if (!ref) throw new Error('ese movimiento no existe');
          const mod = moduloDe(ref.insumo);
          exigir_(u, mod, 'CARGAR');
          const admin = nivel_(u, mod) >= NIVELES.ADMINISTRAR;
          if (op.tipo === 'anular') {
            if (ref.anulado) return res('duplicado');
            // Quien carga corrige lo suyo de los últimos 7 días; lo demás, quien administra.
            if (!admin && (ref.usuario !== u.nombre || ref.fecha < sumarDias_(hoy, -7))) {
              throw new Error('solo quien administra ' + mod + ' puede anular movimientos de otros o de hace más de 7 días');
            }
            const motivo = texto_(op.motivo, 200);
            ref.anulado = true;
            if (ref.fila) shM.getRange(ref.fila, 16, 1, 2).setValues([[true, u.nombre + (motivo ? ': ' + motivo : '')]]);
            else marcarNuevaAnulada_(nuevas, ref.id, u.nombre, motivo);
            tocoStock = true;
            res('aplicado', 'Anula ' + ref.tipo + ' ' + ref.insumo + ' ' + ref.cantidad + ' (' + ddmmaaaa_(ref.fecha) + ')');
          } else {
            if (ref.tipo !== 'Ingreso') throw new Error('solo se asocia factura a un ingreso');
            const factura = texto_(op.factura, 60);
            if (ref.fila) shM.getRange(ref.fila, 11).setValue(factura);
            else nuevas.forEach((f) => { if (f[0] === ref.id) f[10] = factura; });
            res('aplicado', 'Factura "' + factura + '" para ingreso ' + ref.insumo + ' (' + ddmmaaaa_(ref.fecha) + ')');
          }
        } else if (op.tipo === 'lluvia') {
          exigir_(u, 'Lluvias', 'CARGAR');
          const l = validarLluvia_(op, hoy);
          lluvias.push(l);
          res('aplicado', 'Lluvia ' + l.finca + ' ' + ddmmaaaa_(l.fecha) + ': ' + l.registros.map((r) => r.sector + '=' + r.mm).join(' '));
        } else {
          throw new Error('tipo desconocido');
        }
      } catch (e) {
        res('rechazado', '', String(e.message || e));
      }
    });

    if (nuevas.length) shM.getRange(shM.getLastRow() + 1, 1, nuevas.length, COLS_MOV.length).setValues(nuevas.map(filaMov_));
    if (nuevasHoras.length) shH.getRange(shH.getLastRow() + 1, 1, nuevasHoras.length, COLS_HORAS.length).setValues(nuevasHoras);
    if (lluvias.length) guardarLluvias_(lluvias, u.nombre);
    registrar_(ss, log);
    if (tocoStock) { reconstruirStock_(ss); publicarDatosInforme_(ss); }
    return { ok: true, resultados };
  });
}

function accionTexto_(op) {
  return { mov: 'Movimiento', anular: 'Anular', factura: 'Asociar factura', lluvia: 'Lluvia', horas: 'Horómetro' }[op.tipo] || String(op.tipo);
}

/** IDs de anulaciones/facturas/lluvias ya recibidas (esas no dejan fila propia en Movimientos). */
function idsRegistro_(ss) {
  const sh = ss.getSheetByName('Registro');
  const n = sh.getLastRow();
  const ids = {};
  if (n < 2) return ids;
  sh.getRange(2, 5, n - 1, 2).getValues().forEach((f) => {
    if (f[1] && String(f[0]).indexOf('Aplicado') === 0) ids[String(f[1])] = true;
  });
  return ids;
}

function marcarNuevaAnulada_(nuevas, id, quien, motivo) {
  nuevas.forEach((f) => { if (f[0] === id) { f[15] = true; f[16] = quien + (motivo ? ': ' + motivo : ''); } });
}

function validarMov_(op, u, insumos, destinos, hoy, maquinas, trabajos) {
  const tipo = TIPOS_MOV.indexOf(op.clase) === -1 ? null : op.clase;
  if (!tipo) throw new Error('tipo de movimiento inválido');
  const fecha = String(op.fecha || '');
  if (!esFecha_(fecha)) throw new Error('fecha inválida');
  if (fecha > sumarDias_(hoy, 1)) throw new Error('fecha futura');
  const ins = insumos[texto_(op.insumo, 60)];
  if (!ins) throw new Error('insumo desconocido: ' + op.insumo);
  const comb = ins.modulo === 'Combustible';
  // Sanidad: la baja (consumo) llega solo desde la app de la estancia; acá, ingresos y conteos.
  if (ins.modulo === 'Sanidad' && tipo === 'Consumo' && ins.rubro !== RUBRO_MATERIALES) throw new Error('el uso de ' + ins.nombre + ' se carga en la app de la estancia');


  if (tipo === 'Conteo' && nivel_(u, ins.modulo) < NIVELES.ADMINISTRAR) throw new Error('solo quien administra ' + ins.modulo + ' carga conteos');
  if (comb && fecha < COMBUSTIBLE_DESDE) throw new Error('el registro de combustible arranca el ' + ddmmaaaa_(COMBUSTIBLE_DESDE));
  const cantidad = Number(op.cantidad);
  if (!isFinite(cantidad) || cantidad < 0 || (tipo !== 'Conteo' && cantidad === 0)) throw new Error('cantidad inválida');
  const estancia = ins.porEstancia ? String(op.estancia || '') : '';
  if (ins.porEstancia && ESTANCIAS.indexOf(estancia) === -1) throw new Error('falta elegir la estancia (' + ins.nombre + ' lleva stock por estancia)');
  // Sanidad no usa destinos (corrales): el detalle por animal queda en la app de la estancia.
  let destino = tipo === 'Consumo' && ins.modulo !== 'Sanidad' ? texto_(op.destino, 60) : '';
  let maquina = '', equipo = '', trabajo = '', finca = '';
  if (comb && tipo === 'Consumo') {
    // Combustible: el consumo va a una máquina (o a otro destino escrito a mano).
    maquina = texto_(op.maquina, 30);
    if (maquina === OTRO_DESTINO) {
      if (!destino) throw new Error('escribí el destino del combustible');
    } else {
      const q = (maquinas || {})[maquina];
      if (!q) throw new Error('elegí la máquina');
      if (q.combustible && q.combustible !== ins.nombre) throw new Error(q.nombre + ' usa ' + q.combustible.toLowerCase() + ', no ' + ins.nombre.toLowerCase());
      destino = q.nombre;
      if (q.agrupa) equipo = texto_(op.equipo, 60);
      trabajo = texto_(op.trabajo, 60);
      // Solo de la lista (hoja Trabajos, la edita quien tiene Configurar): nada escrito a mano.
      if (trabajo && (trabajos || []).indexOf(trabajo) === -1) throw new Error('el trabajo "' + trabajo + '" no está en la lista');
      if (q.pideTrabajo && !trabajo) throw new Error('en los tractores hay que cargar el trabajo que se hizo');
    }
    finca = ESTANCIAS.indexOf(String(op.finca || '')) !== -1 ? String(op.finca) : '';
  } else if (destino && !destinos[destino]) throw new Error('destino desconocido: ' + destino);
  return {
    tipo, fecha, insumo: ins.nombre, estancia, cantidad, unidad: ins.unidad,
    kg: ins.kgUnidad ? Math.round(cantidad * ins.kgUnidad * 1000) / 1000 : (ins.unidad === 'kg' ? cantidad : null),
    destino,
    proveedor: tipo === 'Ingreso' && !ins.propia ? texto_(op.proveedor, 80) : '',
    remito: tipo === 'Ingreso' && !ins.propia ? texto_(op.remito, 40) : '',
    factura: tipo === 'Ingreso' && !ins.propia ? texto_(op.factura, 60) : '',
    nota: texto_(op.nota, 200),
    maquina, equipo, trabajo, finca,
  };
}

// ---------------------------------------------------------------- lluvias
function validarLluvia_(op, hoy) {
  const finca = String(op.finca || '');
  const sectores = SECTORES_POR_FINCA[finca];
  if (!sectores) throw new Error('estancia inválida');
  const fecha = String(op.fecha || '');
  if (!esFecha_(fecha) || fecha > sumarDias_(hoy, 1)) throw new Error('fecha inválida');
  const registros = (Array.isArray(op.registros) ? op.registros : [])
    .filter((r) => sectores.indexOf(r.sector) !== -1 && r.mm !== '' && r.mm != null && isFinite(Number(r.mm)) && Number(r.mm) >= 0)
    .map((r) => ({ sector: r.sector, mm: Number(r.mm) }));
  if (!registros.length) throw new Error('no hay ningún sector con mm cargados');
  return { finca, fecha, registros };
}

function codigoFinca_(finca) {
  return finca === 'LA PRUDENCIA' ? 'LPR' : 'LPA';
}

/** Mismo formato y misma regla que ZehirutApp: ID AAAAMMDD+FINCA+SECTOR; si ya existe, se pisa. */
function guardarLluvias_(lista, usuario) {
  const hoja = SpreadsheetApp.openById(LLUVIAS_PLANILLA_ID).getSheetByName(LLUVIAS_HOJA);
  const fechaCarga = Utilities.formatDate(new Date(), ZONA, 'dd/MM/yyyy');
  const valores = hoja.getDataRange().getValues();
  const filaPorId = {};
  for (let i = 1; i < valores.length; i++) if (valores[i][0]) filaPorId[String(valores[i][0])] = i + 1;
  const filasNuevas = [];
  lista.forEach((l) => {
    const fechaTxt = ddmmaaaa_(l.fecha);
    l.registros.forEach((r) => {
      const id = l.fecha.replace(/-/g, '') + codigoFinca_(l.finca) + r.sector;
      if (filaPorId[id]) {
        hoja.getRange(filaPorId[id], 5, 1, 3).setValues([[r.mm, usuario, fechaCarga]]);
      } else {
        filaPorId[id] = -1;   // si vuelve a venir en este mismo envío, se actualiza la fila nueva
        const existente = filasNuevas.find((f) => f[0] === id);
        if (existente) { existente[4] = r.mm; } else filasNuevas.push([id, l.finca, r.sector, fechaTxt, r.mm, usuario, fechaCarga]);
      }
    });
  });
  if (filasNuevas.length) {
    const primera = hoja.getLastRow() + 1;
    hoja.getRange(primera, 1, filasNuevas.length, 7).setValues(filasNuevas);
    hoja.getRange(primera, 1, filasNuevas.length, 1).setNumberFormat('@');
  }
}

function datosLluvias_(desde) {
  const hoja = SpreadsheetApp.openById(LLUVIAS_PLANILLA_ID).getSheetByName(LLUVIAS_HOJA);
  const valores = hoja.getDataRange().getValues();
  const hoy = Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd');
  const anio = hoy.slice(0, 4);
  const mes = Number(hoy.slice(5, 7));
  const inicioTemp = (mes >= 9 ? Number(anio) : Number(anio) - 1) + '-09-01';
  const finTemp = (Number(inicioTemp.slice(0, 4)) + 1) + '-08-31';
  // Temporada anterior completa (set-ago), para comparar con la actual.
  const inicioAnt = (Number(inicioTemp.slice(0, 4)) - 1) + '-09-01';
  const finAnt = inicioTemp.slice(0, 4) + '-08-31';
  const resumen = {};
  const registros = [];
  for (let i = 1; i < valores.length; i++) {
    const f = valores[i];
    if (!f[0]) continue;
    const fecha = iso_(f[3]);
    if (!esFecha_(fecha)) continue;
    const mm = Number(f[4]) || 0;
    const k = f[1] + '|' + f[2];
    if (!resumen[k]) resumen[k] = { finca: String(f[1]), sector: String(f[2]), anio: 0, temporada: 0, anterior: 0 };
    if (fecha.slice(0, 4) === anio) resumen[k].anio += mm;
    if (fecha >= inicioTemp && fecha <= finTemp) resumen[k].temporada += mm;
    if (fecha >= inicioAnt && fecha <= finAnt) resumen[k].anterior += mm;
    if (fecha >= desde) registros.push({ finca: String(f[1]), sector: String(f[2]), fecha, mm, usuario: String(f[5]) });
  }
  const yy = (a) => String(a).slice(-2);
  return {
    sectores: SECTORES_POR_FINCA,
    registros,
    resumen: Object.keys(resumen).map((k) => resumen[k])
      .sort((a, b) => (a.finca !== b.finca ? (a.finca < b.finca ? -1 : 1) : (a.sector < b.sector ? -1 : 1))),
    anio: Number(anio),
    temporada: 'SET' + yy(inicioTemp.slice(0, 4)) + '/AGO' + yy(finTemp.slice(0, 4)),
    // Rótulos cortos para la app: 26-27 (actual) y 25-26 (anterior).
    temporadaCorta: yy(inicioTemp.slice(0, 4)) + '-' + yy(finTemp.slice(0, 4)),
    temporadaAnterior: yy(inicioAnt.slice(0, 4)) + '-' + yy(inicioTemp.slice(0, 4)),
  };
}

// ---------------------------------------------------------------- datos para la app
function datos_(body) {
  const ss = SpreadsheetApp.getActive();
  const u = usuarioDe_(ss, body.pin);
  const desde = esFecha_(body.desde) ? body.desde : '0000-00-00';
  const r = { ok: true, usuario: publico_(u) };
  const mods = ['Stock', 'Combustible', 'Sanidad'].filter((m) => nivel_(u, m) >= NIVELES.VER);
  if (mods.length) {
    const insumos = leerInsumos_(ss).filter((i) => mods.indexOf(i.modulo) !== -1);
    const deModulo = {};
    insumos.forEach((i) => { deModulo[i.nombre] = true; });
    const movs = leerMovimientos_(ss).filter((m) => deModulo[m.insumo]);
    const saldos = calcularStock_(insumos, movs);
    const propias = {};
    insumos.forEach((i) => { if (i.propia) propias[i.nombre] = true; });
    r.stock = {
      insumos,
      destinos: leerDestinos_(ss),
      saldos: Object.keys(saldos).map((k) => saldos[k]).filter((x) => deModulo[x.insumo]),
      movimientos: movs.filter((m) => m.fecha >= desde || (m.tipo === 'Ingreso' && !m.factura && !m.anulado && !propias[m.insumo]))
        .map((m) => {
          const x = Object.assign({}, m);
          delete x.fila;
          return x;
        }),
      proveedores: movs.map((m) => m.proveedor).filter((p, i, a) => p && a.indexOf(p) === i).sort(),
    };
    if (mods.indexOf('Sanidad') !== -1) r.stock.estancia = estadoEstancia_();
    if (mods.indexOf('Sanidad') !== -1 || mods.indexOf('Stock') !== -1) r.stock.facturasPorAsignar = facturasPorAsignar_(ss);
    if (mods.indexOf('Combustible') !== -1) {
      r.horometro = datosHorometro_(ss, desde);
      r.stock.maquinas = leerMaquinas_(ss).filter((q) => q.activo);
      r.stock.trabajos = leerTrabajos_(ss);
    }
  }
  if (u.configura) {
    r.tapfeedDias = diasTapfeed_(ss).filter((f) => f >= desde);
    r.premezclaDias = diasPremezcla_(ss).filter((f) => f >= desde);
    r.ajusteHasta = ajusteHasta_(leerMovimientos_(ss));
  }
  if (facturasVisibles_(u)) {
    try { r.za = sesionZA_(body.pin); } catch (e) { r.za = { ok: false, error: String(e.message || e) }; }
  }
  if (nivel_(u, 'Lluvias') >= NIVELES.VER) r.lluvias = datosLluvias_(desde);
  return r;
}

// ---------------------------------------------------------------- Tapfeed (consumo del confinamiento)
// El PDF "Uso de ingredientes por grupo" se lee en la app (pdf.js) y llega ya interpretado:
// { fecha, corrales: [{ nombre, cabezas, items: [{ nombre, kg, ms }] }], total: [{ nombre, kg, ms }] }
// más el PDF en base64 para guardarlo en "1 Tapfeed". Por cada ingrediente del total se registra
// un consumo con destino Confinamiento; el detalle por corral va a la hoja Tapfeed.

function diasTapfeed_(ss) {
  const sh = ss.getSheetByName('Tapfeed');
  const n = sh.getLastRow();
  if (n < 2) return [];
  const dias = {};
  sh.getRange(2, 1, n - 1, 1).getValues().forEach((f) => { if (f[0]) dias[iso_(f[0])] = true; });
  return Object.keys(dias).sort();
}

function cargarTapfeed_(body) {
  const ss = SpreadsheetApp.getActive();
  const u = usuarioDe_(ss, body.pin);
  if (!u.configura) throw new Error('solo quien configura puede cargar informes de TAP Feed');
  const d = body.datos || {};
  const fecha = String(d.fecha || '');
  const hoy = Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd');
  if (!esFecha_(fecha) || fecha > hoy) throw new Error('fecha del informe inválida');
  const total = Array.isArray(d.total) ? d.total : [];
  const corrales = Array.isArray(d.corrales) ? d.corrales : [];
  if (!total.length || !corrales.length) throw new Error('el informe no trae datos');
  const porTapfeed = {};
  // Varios nombres por insumo, separados por punto y coma (Tapfeed a veces renombra los ingredientes).
  leerInsumos_(ss).forEach((i) => String(i.tapfeed || '').split(';').forEach((n) => { if (n.trim()) porTapfeed[n.trim().toUpperCase()] = i; }));
  const desconocidos = total.filter((t) => !porTapfeed[String(t.nombre).trim().toUpperCase()]).map((t) => t.nombre);
  if (desconocidos.length) {
    throw new Error('no sé a qué insumo corresponde: ' + desconocidos.join(', ') + '. Agregá ese nombre en la columna "Nombre en Tapfeed" de la hoja Insumos (varios, separados por punto y coma).');
  }
  return conLock_(() => {
    const ya = diasTapfeed_(ss).indexOf(fecha) !== -1;
    if (ya && !body.reemplazar) return { ok: true, yaCargado: true };
    // Si ese día ya tiene el informe de premezcla, el stock ya está descontado con el peso cargado:
    // el informe por grupo solo aporta el detalle por corral.
    const conPremezcla = diasPremezcla_(ss).indexOf(fecha) !== -1;
    const ahora = new Date();
    const movs = leerMovimientos_(ss);
    const shM = ss.getSheetByName('Movimientos');
    const shT = ss.getSheetByName('Tapfeed');
    const log = [];
    if (ya) {
      // Reemplazo: los consumos de ese día (los del informe por grupo) pasan a "Movimientos reemplazados" y se saca su detalle.
      moverReemplazados_(ss, movs.filter((m) => m.id.indexOf('TF-' + fecha + '-') === 0 && !m.anulado && m.nota === NOTA_TF_GRUPO),
        u.nombre, 'reemplazado por otro informe de Tapfeed');
      const n = shT.getLastRow();
      const quedan = shT.getRange(2, 1, n - 1, COLS_TAPFEED.length).getValues().filter((f) => iso_(f[0]) !== fecha);
      shT.getRange(2, 1, n - 1, COLS_TAPFEED.length).clearContent();
      if (quedan.length) shT.getRange(2, 1, quedan.length, COLS_TAPFEED.length).setValues(quedan);
      log.push([ahora, u.nombre, 'Tapfeed', 'Reemplazo del ' + ddmmaaaa_(fecha), 'Aplicado', '']);
    }
    let url = '';
    try {
      const pdf = Utilities.newBlob(Utilities.base64Decode(String(body.pdf || '')), 'application/pdf',
        texto_(body.nombreArchivo, 120) || ('Uso de ingredientes ' + fecha + '.pdf'));
      url = DriveApp.getFolderById(TAPFEED_CARPETA).createFile(pdf).getUrl();
    } catch (e) {
      log.push([ahora, u.nombre, 'Tapfeed', 'No se pudo guardar el PDF: ' + e, 'Aviso', '']);
    }
    const sufijo = ya ? '-' + ahora.getTime() : '';
    const filasMov = conPremezcla ? [] : total.map((t, k) => {
      const ins = porTapfeed[String(t.nombre).trim().toUpperCase()];
      const kg = Math.round(Number(t.kg) * 100) / 100;
      const cant = ins.kgUnidad && ins.unidad !== 'kg' ? Math.round((kg / ins.kgUnidad) * 1000) / 1000 : kg;
      const id = 'TF-' + fecha + '-' + ins.nombre.replace(/[^A-Za-z0-9]+/g, '') + sufijo;
      log.push([ahora, u.nombre, 'Tapfeed', 'Consumo ' + ins.nombre + ' ' + kg + ' kg (' + ddmmaaaa_(fecha) + ', peso entregado)', 'Aplicado', id]);
      return [id, fecha, 'Consumo', ins.nombre, cant, ins.unidad, kg, 'Confinamiento', '', '', '', NOTA_TF_GRUPO,
        'Tapfeed (' + u.nombre + ')', '', ahora, false, '', ahora.getTime() + k, ''];
    });
    if (conPremezcla) log.push([ahora, u.nombre, 'Tapfeed', 'Informe por grupo del ' + ddmmaaaa_(fecha) + ': solo detalle por corral (el stock ya está descontado con el informe de premezcla)', 'Aplicado', '']);
    if (filasMov.length) shM.getRange(shM.getLastRow() + 1, 1, filasMov.length, COLS_MOV.length).setValues(filasMov.map(filaMov_));
    const filasT = [];
    corrales.forEach((c) => {
      (Array.isArray(c.items) ? c.items : []).forEach((it) => {
        const ins = porTapfeed[String(it.nombre).trim().toUpperCase()];
        filasT.push([fecha, texto_(c.nombre, 60), Number(c.cabezas) || '', ins ? ins.nombre : '', texto_(it.nombre, 60),
          Number(it.kg) || 0, Number(it.ms) || 0, url, u.nombre, ahora]);
      });
    });
    if (filasT.length) shT.getRange(shT.getLastRow() + 1, 1, filasT.length, COLS_TAPFEED.length).setValues(filasT);
    registrar_(ss, log);
    reconstruirStock_(ss);
    publicarDatosInforme_(ss);
    return { ok: true, fecha, consumos: filasMov.length, conPremezcla, archivo: url };
  });
}

// ------ "Uso ingrediente & premezcla": peso CARGADO al mixer (05/10/2026)
// Lo cargado sale del depósito: con esto se descuenta el stock. Lo entregado (informe por grupo) es menor
// (residuo en el mixer, balanza en movimiento) y queda solo para el consumo por corral.
// Llega leído por la app: { desde, hasta, items: [{ nombre, recuperar, cargado, recuperarMs, cargadoMs }] }.
//  - De un día: reemplaza los consumos de Tapfeed de ese día por los del peso cargado.
//  - Del 21/09 a un día: "Ajuste de stock" por insumo = peso cargado − consumo de Confinamiento registrado
//    en ese período (corrige lo descontado con el peso entregado). Con simular: true solo devuelve la cuenta.

function diasPremezcla_(ss) {
  const sh = ss.getSheetByName('Tapfeed premezcla');
  const n = sh ? sh.getLastRow() : 0;
  if (n < 2) return [];
  const dias = {};
  sh.getRange(2, 1, n - 1, 1).getValues().forEach((f) => { if (f[0]) dias[iso_(f[0])] = true; });
  return Object.keys(dias).sort();
}

const esAjusteStock_ = (m) => String(m.id).indexOf(PREFIJO_AJUSTE) === 0;

/** Último día cubierto por el ajuste de stock vigente ('' si no hay). */
function ajusteHasta_(movs) {
  return movs.filter((m) => esAjusteStock_(m) && !m.anulado).reduce((a, m) => (m.fecha > a ? m.fecha : a), '');
}

function cargarPremezcla_(body) {
  const ss = SpreadsheetApp.getActive();
  const u = usuarioDe_(ss, body.pin);
  if (!u.configura) throw new Error('solo quien configura puede cargar informes de TAP Feed');
  const d = body.datos || {};
  const desde = String(d.desde || '');
  const hasta = String(d.hasta || '');
  const hoy = Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd');
  if (!esFecha_(desde) || !esFecha_(hasta) || hasta < desde || hasta > hoy) throw new Error('período del informe inválido');
  const ajuste = desde !== hasta;
  if (ajuste && desde !== INFORME_ACUM_DESDE) {
    throw new Error('un informe de premezcla de varios días tiene que empezar el ' + ddmmaaaa_(INFORME_ACUM_DESDE) + ' (es para el ajuste de stock). Si no, exportalo de a un día.');
  }
  const items = (Array.isArray(d.items) ? d.items : []).filter((t) => Number(t.cargado) || Number(t.recuperar));
  if (!items.length) throw new Error('el informe no trae datos');
  const porTapfeed = {};
  leerInsumos_(ss).forEach((i) => String(i.tapfeed || '').split(';').forEach((n) => { if (n.trim()) porTapfeed[n.trim().toUpperCase()] = i; }));
  const desconocidos = items.filter((t) => !porTapfeed[String(t.nombre).trim().toUpperCase()]).map((t) => t.nombre);
  if (desconocidos.length) {
    throw new Error('no sé a qué insumo corresponde: ' + desconocidos.join(', ') + '. Agregá ese nombre en la columna "Nombre en Tapfeed" de la hoja Insumos (varios, separados por punto y coma).');
  }
  // Kg cargados por insumo (un insumo puede venir con dos nombres de Tapfeed).
  const cargado = {};
  items.forEach((t) => {
    const ins = porTapfeed[String(t.nombre).trim().toUpperCase()];
    cargado[ins.nombre] = (cargado[ins.nombre] || 0) + (Number(t.cargado) || 0);
  });
  const r2 = (n) => Math.round(n * 100) / 100;
  const insumoDe = (nombre) => leerInsumos_(ss).find((i) => i.nombre === nombre);
  const cantDe = (ins, kg) => (ins.kgUnidad && ins.unidad !== 'kg' ? Math.round((kg / ins.kgUnidad) * 1000) / 1000 : kg);
  const guardarPdf = (log, ahora) => {
    try {
      const pdf = Utilities.newBlob(Utilities.base64Decode(String(body.pdf || '')), 'application/pdf',
        texto_(body.nombreArchivo, 120) || ('Uso premezcla ingrediente ' + desde + '.pdf'));
      return DriveApp.getFolderById(TAPFEED_CARPETA).createFile(pdf).getUrl();
    } catch (e) {
      log.push([ahora, u.nombre, 'Tapfeed', 'No se pudo guardar el PDF: ' + e, 'Aviso', '']);
      return '';
    }
  };

  if (ajuste) {
    // Consumo de Confinamiento registrado en el período, sin contar un ajuste anterior (se reemplaza).
    const cuenta = () => {
      const movs = leerMovimientos_(ss);
      const reg = {};
      movs.filter((m) => !m.anulado && m.tipo === 'Consumo' && m.destino === 'Confinamiento' && !esAjusteStock_(m) &&
        m.fecha >= desde && m.fecha <= hasta).forEach((m) => {
        const ins = insumoDe(m.insumo) || {};
        const kg = m.kg != null ? m.kg : ins.kgUnidad ? m.cantidad * ins.kgUnidad : m.cantidad;
        reg[m.insumo] = (reg[m.insumo] || 0) + kg;
      });
      const filas = Object.keys(cargado).map((n) => ({ insumo: n, cargado: r2(cargado[n]), registrado: r2(reg[n] || 0), ajuste: r2(cargado[n] - (reg[n] || 0)) }));
      // Un conteo en el período ya fijó el saldo con lo que había: el ajuste igual corrige el acumulado.
      const conteos = movs.filter((m) => !m.anulado && m.tipo === 'Conteo' && cargado[m.insumo] != null && m.fecha >= desde && m.fecha <= hasta)
        .map((m) => m.insumo + ' (' + ddmmaaaa_(m.fecha) + ')');
      const anterior = movs.filter((m) => esAjusteStock_(m) && !m.anulado);
      return { movs, filas, conteos, anterior };
    };
    if (body.simular) {
      const c = cuenta();
      return { ok: true, ajuste: true, desde, hasta, filas: c.filas, conteos: c.conteos, anteriorHasta: ajusteHasta_(c.anterior) };
    }
    return conLock_(() => {
      const c = cuenta();
      const ahora = new Date();
      const log = [];
      const shM = ss.getSheetByName('Movimientos');
      moverReemplazados_(ss, c.anterior, u.nombre, 'reemplazado por el ajuste del ' + ddmmaaaa_(desde) + ' al ' + ddmmaaaa_(hasta));
      if (c.anterior.length) log.push([ahora, u.nombre, 'Tapfeed', 'Ajuste de stock anterior reemplazado (' + c.anterior.length + ' movimientos)', 'Aplicado', '']);
      const url = guardarPdf(log, ahora);
      const nota = 'Ajuste de stock: peso cargado (premezcla ' + ddmmaaaa_(desde) + ' al ' + ddmmaaaa_(hasta) + ') − consumo registrado';
      const filasMov = c.filas.filter((f) => Math.abs(f.ajuste) >= 0.5).map((f, k) => {
        const ins = insumoDe(f.insumo);
        let id = PREFIJO_AJUSTE + hasta + '-' + ins.nombre.replace(/[^A-Za-z0-9]+/g, '') + '-' + ahora.getTime();
        if (c.movs.some((m) => m.id === id)) id += '-' + k;
        log.push([ahora, u.nombre, 'Tapfeed', 'Ajuste de stock ' + ins.nombre + ' ' + (f.ajuste > 0 ? '+' : '') + f.ajuste + ' kg (cargado ' + f.cargado +
          ' − registrado ' + f.registrado + ', ' + ddmmaaaa_(desde) + ' al ' + ddmmaaaa_(hasta) + ')', 'Aplicado', id]);
        return filaMov_([id, hasta, 'Consumo', ins.nombre, cantDe(ins, f.ajuste), ins.unidad, f.ajuste, 'Confinamiento', '', '', '', nota,
          'Tapfeed (' + u.nombre + ')', '', ahora, false, '', ahora.getTime() + k, '']);
      });
      if (filasMov.length) shM.getRange(shM.getLastRow() + 1, 1, filasMov.length, COLS_MOV.length).setValues(filasMov);
      registrar_(ss, log);
      reconstruirStock_(ss);
      publicarDatosInforme_(ss);
      return { ok: true, ajuste: true, desde, hasta, movimientos: filasMov.length, archivo: url };
    });
  }

  // Informe de un día.
  const fecha = desde;
  return conLock_(() => {
    const movs = leerMovimientos_(ss);
    const hastaAj = ajusteHasta_(movs);
    if (hastaAj && fecha <= hastaAj) {
      throw new Error('el ' + ddmmaaaa_(fecha) + ' ya está corregido por el ajuste de stock (del ' + ddmmaaaa_(INFORME_ACUM_DESDE) + ' al ' + ddmmaaaa_(hastaAj) +
        '). Para cambiarlo, volvé a subir el informe de premezcla del ' + ddmmaaaa_(INFORME_ACUM_DESDE) + ' al ' + ddmmaaaa_(hastaAj) + '.');
    }
    const ya = diasPremezcla_(ss).indexOf(fecha) !== -1;
    if (ya && !body.reemplazar) return { ok: true, yaCargado: true };
    const ahora = new Date();
    const shM = ss.getSheetByName('Movimientos');
    const shP = ss.getSheetByName('Tapfeed premezcla');
    const log = [];
    // Los consumos de Tapfeed de ese día (del informe por grupo o de una premezcla anterior) se reemplazan:
    // pasan a "Movimientos reemplazados" (no quedan anulados en el historial de stock).
    const antes = movs.filter((m) => m.id.indexOf('TF-' + fecha + '-') === 0 && !m.anulado);
    moverReemplazados_(ss, antes, u.nombre, 'reemplazado por el informe de premezcla (peso cargado)');
    if (antes.length) log.push([ahora, u.nombre, 'Tapfeed', 'Premezcla del ' + ddmmaaaa_(fecha) + ': reemplazados ' + antes.length + ' consumos anteriores de Tapfeed', 'Aplicado', '']);
    if (ya) {
      const n = shP.getLastRow();
      const quedan = shP.getRange(2, 1, n - 1, COLS_PREMEZCLA.length).getValues().filter((f) => iso_(f[0]) !== fecha);
      shP.getRange(2, 1, n - 1, COLS_PREMEZCLA.length).clearContent();
      if (quedan.length) shP.getRange(2, 1, quedan.length, COLS_PREMEZCLA.length).setValues(quedan);
    }
    const url = guardarPdf(log, ahora);
    const ids = {};
    movs.forEach((m) => { ids[m.id] = true; });
    const filasMov = Object.keys(cargado).filter((n) => cargado[n] > 0).map((n, k) => {
      const ins = insumoDe(n);
      const kg = r2(cargado[n]);
      let id = 'TF-' + fecha + '-' + ins.nombre.replace(/[^A-Za-z0-9]+/g, '') + '-P';
      if (ids[id]) id += '-' + ahora.getTime();
      log.push([ahora, u.nombre, 'Tapfeed', 'Consumo ' + ins.nombre + ' ' + kg + ' kg (' + ddmmaaaa_(fecha) + ', peso cargado)', 'Aplicado', id]);
      return filaMov_([id, fecha, 'Consumo', ins.nombre, cantDe(ins, kg), ins.unidad, kg, 'Confinamiento', '', '', '', NOTA_TF_PREMEZCLA,
        'Tapfeed (' + u.nombre + ')', '', ahora, false, '', ahora.getTime() + k, '']);
    });
    if (filasMov.length) shM.getRange(shM.getLastRow() + 1, 1, filasMov.length, COLS_MOV.length).setValues(filasMov);
    const filasP = items.map((t) => {
      const ins = porTapfeed[String(t.nombre).trim().toUpperCase()];
      return [fecha, ins.nombre, texto_(t.nombre, 60), Number(t.recuperar) || 0, Number(t.cargado) || 0, Number(t.recuperarMs) || 0, Number(t.cargadoMs) || 0,
        url, u.nombre, ahora];
    });
    shP.getRange(shP.getLastRow() + 1, 1, filasP.length, COLS_PREMEZCLA.length).setValues(filasP);
    registrar_(ss, log);
    reconstruirStock_(ss);
    publicarDatosInforme_(ss);
    return { ok: true, fecha, consumos: filasMov.length, archivo: url };
  });
}

// ---------------------------------------------------------------- datos para el informe diario
// La tarea lee esta planilla con una herramienta que devuelve solo ~100 filas por hoja: por eso
// acá va todo YA CALCULADO y corto (últimos INFORME_DIAS días), no el historial completo.
//   Resumen              — actualización, último día con Tapfeed, días faltantes
//   Stock por día        — por día y por cada insumo de Stock: consumo, acumulado, promedio 7 días,
//                          consumo esperado (dietas), saldo y días de stock = saldo ÷ esperado (todo en kg)
//   Corrales por día     — por día y corral: cabezas, kg tal cual y kg MS (Tapfeed)
//   Ingredientes por día — por día e ingrediente: kg tal cual y kg MS (Tapfeed)
//   Stock actual         — saldo de hoy de todos los insumos
function publicarDatosInforme_(ss) {
  try {
    const dest = SpreadsheetApp.openById(INFORME_PLANILLA_ID);
    const movs = leerMovimientos_(ss).filter((m) => !m.anulado);
    const insumos = leerInsumos_(ss);
    const porNombre = {};
    insumos.forEach((i) => { porNombre[i.nombre] = i; });
    // Dietas y categoría de cada corral (de "Datos base confinamiento"). Si no se puede leer, el informe
    // sale igual, sin consumo esperado, y queda anotado en Resumen.
    let base = { grupos: [], categoria: {}, error: '' };
    try { base = leerDatosBase_(); } catch (e) { base.error = String(e.message || e); }
    let lotesEst = null;   // cabezas por lote que manda la app de la estancia (Sanidad.gs, estancia_)
    try { lotesEst = JSON.parse(props_().getProperty(PROP_LOTES_ESTANCIA) || 'null'); } catch (e) { lotesEst = null; }
    const kgDe = (insumo, cant) => {
      const i = porNombre[insumo] || {};
      if (i.kgUnidad) return cant * i.kgUnidad;
      return i.unidad === 'kg' ? cant : 0;
    };
    // En el informe todo va en kg, salvo lo que no tiene peso (Fardos): eso va en unidades.
    const enUnidades = (insumo) => { const i = porNombre[insumo] || {}; return !i.kgUnidad && i.unidad !== 'kg'; };
    const cantRep = (insumo, cant) => (enUnidades(insumo) ? cant : kgDe(insumo, cant));
    const unidadRep = (insumo) => (enUnidades(insumo) ? (porNombre[insumo].unidad + 's') : 'kg');
    const r0 = (n) => Math.round(n);
    const hoy = Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd');
    const desde = sumarDias_(hoy, -(INFORME_DIAS - 1));
    const escribir = (nombre, filas) => {
      let h = dest.getSheetByName(nombre);
      if (!h) h = dest.insertSheet(nombre);
      h.clear();
      h.getRange(1, 1, filas.length, filas[0].length).setValues(filas);
      h.getRange(1, 1, 1, filas[0].length).setFontWeight('bold').setBackground('#eeeeee');
      h.setFrozenRows(1);
      return h;
    };

    // Detalle de Tapfeed (hoja de la app).
    const shT = ss.getSheetByName('Tapfeed');
    const tf = shT.getLastRow() > 1 ? shT.getRange(2, 1, shT.getLastRow() - 1, COLS_TAPFEED.length).getValues()
      .map((f) => ({ fecha: iso_(f[0]), corral: String(f[1]), cabezas: Number(f[2]) || 0, insumo: String(f[3]), nombreTf: String(f[4]), kg: Number(f[5]) || 0, ms: Number(f[6]) || 0 })) : [];
    const diasTf = tf.map((t) => t.fecha).filter((f, i, a) => a.indexOf(f) === i).sort();
    const faltan = [];
    for (let f = INFORME_INICIO; f < hoy; f = sumarDias_(f, 1)) if (diasTf.indexOf(f) === -1) faltan.push(ddmmaaaa_(f));

    const corrales = [['Fecha', 'Corral', 'Cabezas', 'Kg tal cual', 'Kg MS']];
    const ingred = [['Fecha', 'Ingrediente', 'Kg tal cual', 'Kg MS']];
    // Del día más nuevo al más viejo (01/11/2026), como Stock por día: la tarea ve solo las primeras ~65 filas.
    diasTf.filter((f) => f >= desde).reverse().forEach((f) => {
      const delDia = tf.filter((t) => t.fecha === f);
      const pc = {};
      const pi = {};
      delDia.forEach((t) => {
        const c = pc[t.corral] || (pc[t.corral] = { cab: t.cabezas, kg: 0, ms: 0 });
        c.kg += t.kg; c.ms += t.ms;
        const nom = t.insumo || t.nombreTf;
        const i = pi[nom] || (pi[nom] = { kg: 0, ms: 0 });
        i.kg += t.kg; i.ms += t.ms;
      });
      Object.keys(pc).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
        .forEach((c) => corrales.push([ddmmaaaa_(f), c, pc[c].cab, r0(pc[c].kg), Math.round(pc[c].ms * 100) / 100]));
      Object.keys(pi).sort().forEach((i) => ingred.push([ddmmaaaa_(f), i, r0(pi[i].kg), r0(pi[i].ms)]));
    });

    // Insumos por estancia (Fardos): en el informe solo cuenta la estancia del parámetro (si no hay, todas).
    const deLaEstancia = (m) => !base.estancia || !(porNombre[m.insumo] || {}).porEstancia || m.estancia === base.estancia;
    const movsInf = movs.filter(deLaEstancia);
    // Stock por día de TODOS los insumos de Stock (no solo los del confinamiento).
    const ingStock = insumos.filter((i) => i.activo && i.modulo === 'Stock' && (base.fuera || []).indexOf(i.nombre) === -1).map((i) => i.nombre)
      .sort((a, b) => { const p = (n) => { const k = ORDEN_STOCK_INFORME.indexOf(n); return k === -1 ? 99 : k; }; return p(a) - p(b); });
    const consumoDia = {};   // insumo|fecha -> kg (todos los destinos)
    const ajusteDia = {};    // ídem, el "Ajuste de stock": cuenta en el acumulado y el saldo, no en el consumo del día
    const mezclaDia = {};    // ídem, solo lo que pasó por el mixer (Tapfeed): es el "consumo real" del esperado
    movsInf.filter((m) => m.tipo === 'Consumo').forEach((m) => {
      const k = m.insumo + '|' + m.fecha;
      const a = esAjusteStock_(m) ? ajusteDia : consumoDia;
      a[k] = (a[k] || 0) + cantRep(m.insumo, m.cantidad);
      if (String(m.id).indexOf('TF-') === 0) mezclaDia[k] = (mezclaDia[k] || 0) + cantRep(m.insumo, m.cantidad);
    });
    // Saldo al final de un día, sumando las estancias (Fardos lleva un stock por estancia).
    const saldosAl = (fecha) => {
      const s = calcularStock_(insumos, movsInf.filter((m) => m.fecha <= fecha));
      const r = {};
      Object.keys(s).filter((k) => !base.estancia || !s[k].estancia || s[k].estancia === base.estancia).forEach((k) => { r[s[k].insumo] = (r[s[k].insumo] || 0) + cantRep(s[k].insumo, s[k].cantidad); });
      return r;
    };
    // Consumo esperado de un día: kg por cabeza de cada grupo × cabezas. Los grupos con Categoría toman
    // las cabezas del último Tapfeed hasta ese día (corrales de esa categoría en la hoja Corrales) y son los
    // del mixer; los otros se reparten a mano (BEEF, Desarrollo de toretones, E-PRO, fardos). Devuelve
    // { mixer, mano } por insumo: el real de Tapfeed solo se compara con lo del mixer (01/11/2026: el maíz
    // molido va al mixer y a la mezcla BEEF).
    // Cabezas de un grupo que come a mano: las activas de sus lotes en la app de la estancia (si ya mandó
    // lotes); si no, la columna Cabezas.
    const cabLote = {};
    if (lotesEst) lotesEst.lotes.forEach((l) => { cabLote[l[0]] = (cabLote[l[0]] || 0) + l[1]; });
    const cabezasGrupo = (g) => (g.lotes && g.lotes.length && lotesEst ? g.lotes.reduce((t, l) => t + (cabLote[l] || 0), 0) : g.cabezas);
    const esperadoAl = (fecha) => {
      const diaTf = diasTf.filter((d) => d <= fecha).pop();
      const cabCat = {};
      const vistos = {};
      tf.filter((t) => t.fecha === diaTf).forEach((t) => {   // una fila por corral e ingrediente
        if (vistos[t.corral]) return;
        vistos[t.corral] = true;
        const cat = base.categoria[t.corral];
        if (cat) cabCat[cat] = (cabCat[cat] || 0) + t.cabezas;
      });
      // mezclaBolsas: bolsas de mezcla BEEF por día (grupos con "BEEF" en el nombre: kg de maíz + Beef ÷ 40).
      const r = { mixer: {}, mano: {}, mezclaBolsas: 0 };
      base.grupos.forEach((g) => {
        if (g.desde && fecha < g.desde) return;
        const cab = g.categoria ? (cabCat[g.categoria] || 0) : cabezasGrupo(g);
        const d = g.categoria ? r.mixer : r.mano;
        Object.keys(g.kg).forEach((ins) => { d[ins] = (d[ins] || 0) + g.kg[ins] * cab; });
        if (!g.categoria && /BEEF/i.test(g.grupo)) {
          r.mezclaBolsas += ((g.kg[MEZCLA_INSUMO_MAIZ] || 0) + (g.kg[MEZCLA_INSUMO_BEEF] || 0)) * cab / MEZCLA_KG_BOLSA;
        }
      });
      return r;
    };
    // Mezcla BEEF hecha (bolsas) al final de un día: punto de partida del parámetro + mezclas cargadas después
    // (consumo de maíz molido con destino Beef) − lo teórico de cada día desde el punto de partida (incluido).
    const mezclaHechaDia = {};   // fecha -> bolsas que entraron ese día
    movsInf.filter((m) => m.tipo === 'Consumo' && m.insumo === MEZCLA_INSUMO_MAIZ && /beef/i.test(m.destino || '') && !esAjusteStock_(m))
      .forEach((m) => { mezclaHechaDia[m.fecha] = (mezclaHechaDia[m.fecha] || 0) + kgDe(m.insumo, m.cantidad) * MEZCLA_BOLSAS_POR_KG_MAIZ; });
    const mezclaAl = (fecha) => {
      if (!base.mezcla || fecha < base.mezcla.fecha) return null;
      let bolsas = base.mezcla.bolsas;
      let comidas = 0;
      for (let d = base.mezcla.fecha; d <= fecha; d = sumarDias_(d, 1)) {
        if (d > base.mezcla.fecha) bolsas += mezclaHechaDia[d] || 0;
        const c = esperadoAl(d).mezclaBolsas;
        bolsas -= c;
        comidas += c;
      }
      return { saldo: Math.max(0, bolsas), hechas: mezclaHechaDia[fecha] || 0, comidas, porDia: esperadoAl(fecha).mezclaBolsas };
    };
    const stockDia = [['Fecha', 'Ingrediente', 'Unidad', 'Consumo del día', 'Consumo acumulado (desde 21/09/2026)',
      'Promedio diario 7 días', 'Consumo esperado por día', 'Saldo', 'Días de stock']];
    // Del día más nuevo al más viejo (01/11/2026): la conexión de la tarea muestra solo las primeras ~65 filas
    // de cada hoja, y lo que hace falta es lo último.
    const bloques = [];
    for (let f = desde; f <= hoy; f = sumarDias_(f, 1)) {
      const saldos = saldosAl(f);
      const esperado = esperadoAl(f);
      const filasDia = [];
      bloques.push(filasDia);
      const diasDe = {};   // insumo -> días de stock sin redondear (para los días de BEEF en total)
      ingStock.forEach((ins) => {
        let acum = 0;
        let siete = 0;
        Object.keys(consumoDia).forEach((k) => {
          const p = k.split('|');
          if (p[0] !== ins || p[1] > f) return;
          if (p[1] >= INFORME_ACUM_DESDE) acum += consumoDia[k];
          if (p[1] > sumarDias_(f, -7)) siete += consumoDia[k];
        });
        Object.keys(ajusteDia).forEach((k) => {
          const p = k.split('|');
          if (p[0] === ins && p[1] <= f && p[1] >= INFORME_ACUM_DESDE) acum += ajusteDia[k];
        });
        const saldo = saldos[ins] || 0;
        // Lo del mixer nunca es menor que el consumo real de Tapfeed (pedido 20/10/2026): el del día, o si ese
        // día todavía no tiene Tapfeed (hoy), el del último día con Tapfeed. Lo repartido a mano (mezcla BEEF:
        // se carga lo que se lleva, no lo que se come ese día) queda con la dieta y se suma aparte.
        const diaReal = diasTf.indexOf(f) !== -1 ? f : (diasTf.filter((d) => d <= f).pop() || f);
        const esp = Math.max(esperado.mixer[ins] || 0, mezclaDia[ins + '|' + diaReal] || 0) + (esperado.mano[ins] || 0);
        filasDia.push([ddmmaaaa_(f), ins, unidadRep(ins), r0(consumoDia[ins + '|' + f] || 0), r0(acum), r0(siete / 7), r0(esp), r0(saldo),
          esp > 0 ? Math.max(0, Math.floor(saldo / esp)) : '—']);
        diasDe[ins] = esp > 0 ? saldo / esp : null;
      });
      // Mezcla BEEF (01/11/2026; una sola fila desde v1.26.3 porque "Mezcla BEEF hecha" con 32,5 "bolsas" se leía como Beef):
      // en bolsas de MEZCLA de 40 kg. Consumo = lo teórico del grupo BEEF; acumulado = lo comido desde la última mezcla o
      // conteo del parámetro; saldo = bolsas ya preparadas; días = días de mezcla preparada + lo que alcanza el depósito
      // para seguir mezclando (Beef o maíz molido, el menor; el maíz molido ya cuenta lo del mixer).
      const mz = mezclaAl(f);
      if (mz) {
        const r1 = (n) => Math.round(n * 10) / 10;
        const diasMz = mz.porDia > 0 ? mz.saldo / mz.porDia : null;
        const deposito = [diasDe[MEZCLA_INSUMO_BEEF], diasDe[MEZCLA_INSUMO_MAIZ]].filter((x) => x !== null && x !== undefined);
        filasDia.push([ddmmaaaa_(f), 'Mezcla BEEF preparada (días = mezcla + depósito)', 'bolsas de mezcla', r1(mz.porDia), r1(mz.comidas),
          r1(mz.porDia), r1(mz.porDia), r1(mz.saldo),
          diasMz === null || !deposito.length ? '—' : Math.floor(diasMz + Math.min.apply(null, deposito))]);
      }
    }
    bloques.reverse().forEach((b) => b.forEach((fila) => stockDia.push(fila)));

    const saldos = calcularStock_(insumos, movs);
    const stock = [['Insumo', 'Estancia', 'Saldo', 'Unidad', 'Saldo kg']];
    Object.keys(saldos).map((k) => saldos[k]).forEach((x) => {
      const i = porNombre[x.insumo];
      // Solo los insumos de Stock: la tarea lee ~100 filas por hoja y Sanidad son casi cien productos.
      if (!i || !i.activo || i.modulo !== 'Stock' || (base.fuera || []).indexOf(i.nombre) !== -1) return;
      if (base.estancia && x.estancia && x.estancia !== base.estancia) return;

      stock.push([x.insumo, x.estancia ? nombreEstancia_(x.estancia) : '', Math.round(x.cantidad * 100) / 100, i.unidad, i.kgUnidad || i.unidad === 'kg' ? r0(kgDe(x.insumo, x.cantidad)) : '']);
    });

    // Stock con peso cargado (premezcla). Días con informe por grupo pero sin premezcla, después del ajuste:
    // ese día el stock se descontó con el peso entregado.
    const diasPm = diasPremezcla_(ss);
    const ajustes = movs.filter(esAjusteStock_);
    const hastaAj = ajusteHasta_(ajustes);
    const sinPremezcla = diasTf.filter((f) => f >= INFORME_ACUM_DESDE && f > hastaAj && diasPm.indexOf(f) === -1)
      .map((f) => ['Aviso', 'Stock del ' + ddmmaaaa_(f) + ' descontado con peso entregado (falta informe de premezcla)']);
    const textoAjuste = hastaAj ? ajustes.map((m) => {
      const kg = r0(cantRep(m.insumo, m.cantidad));
      return m.insumo + ' ' + (kg > 0 ? '+' : '') + kg + ' ' + unidadRep(m.insumo);
    }).join('; ') : '';
    const resumen = escribir('Resumen', [
      ['Dato', 'Valor'],
      ['Planilla', 'Registros Zehirut – datos para el informe. La actualiza sola la app con cada carga. No editar.'],
      ['Actualizada', Utilities.formatDate(new Date(), ZONA, 'dd/MM/yyyy HH:mm')],
      ['Días incluidos', 'Últimos ' + INFORME_DIAS + ' días: ' + ddmmaaaa_(desde) + ' al ' + ddmmaaaa_(hoy)],
      ['Días con Tapfeed en ese período', diasTf.filter((f) => f >= desde).map(ddmmaaaa_).join(', ') || 'ninguno'],
      ['Último día con Tapfeed', diasTf.length ? ddmmaaaa_(diasTf[diasTf.length - 1]) : 'ninguno'],
      ['Días sin Tapfeed desde ' + ddmmaaaa_(INFORME_INICIO) + ' hasta ayer', faltan.join(', ') || 'ninguno'],
      ['Unidades', 'En kg, redondeado, salvo lo que se cuenta por unidad (Fardos: en fardos); ver columna Unidad de Stock por día.' +
        (base.estancia ? ' Fardos: solo ' + nombreEstancia_(base.estancia) + '.' : '') + ' Consumo = confinamiento (Tapfeed) + otros destinos (autoconsumo, cargado en la app).'],
      ['Consumo esperado', base.error ? 'NO SE PUDO CALCULAR: ' + base.error
        : 'Según las dietas de la hoja "' + HOJA_ESPERADO + '" de Datos base confinamiento (cantidad por cabeza × cabezas; confinamiento con las cabezas de Tapfeed). La parte del mixer nunca es menor que el consumo real de Tapfeed del día (o del último día con Tapfeed); lo repartido a mano (ej. mezcla BEEF con maíz molido) va con la dieta y se suma. Días de stock = saldo ÷ consumo esperado.'],
      ['Cabezas de los grupos a mano', lotesEst ? 'Activas en los lotes de la app de la estancia (columna "Lotes (estancia)" de Consumo esperado), al ' +
        lotesEst.actualizado : 'Columna Cabezas de Consumo esperado (la app de la estancia todavía no mandó los lotes)'],
      ['Mezcla BEEF', base.mezcla ? 'Bolsas de 40 kg ya mezcladas: desde ' + ddmmaaaa_(base.mezcla.fecha) + ' (' + base.mezcla.bolsas +
        ' bolsas, parámetro "' + PARAM_MEZCLA_BEEF + '"), + 30 bolsas por cada 1.000 kg de maíz molido cargado con destino Beef, − lo teórico ' +
        'del grupo BEEF ((kg de maíz molido + kg de Beef de su dieta) × cabezas ÷ 40). Sus días = días de mezcla preparada + días del ' +
        'depósito (Beef o maíz molido, el menor).' : 'sin punto de partida'],
      ['Peso del stock', 'Stock por día: el consumo del confinamiento es el peso CARGADO al mixer (informe "Uso ingrediente & premezcla"). ' +
        'Corrales por día e Ingredientes por día: peso ENTREGADO a los corrales (informe "Uso de ingredientes por grupo").'],
      ['Ajuste de stock', hastaAj ? 'Peso cargado − consumo registrado del ' + ddmmaaaa_(INFORME_ACUM_DESDE) + ' al ' + ddmmaaaa_(hastaAj) +
        ' (suma al consumo acumulado y al saldo, no al consumo del día): ' + (textoAjuste || 'sin diferencias') : 'todavía no se hizo'],
    ].concat(sinPremezcla));
    escribir('Stock por día', stockDia);
    escribir('Corrales por día', corrales);
    escribir('Ingredientes por día', ingred);
    escribir('Stock actual', stock);
    dest.getSheets().forEach((h) => {
      if (['Resumen', 'Stock por día', 'Corrales por día', 'Ingredientes por día', 'Stock actual'].indexOf(h.getName()) === -1) dest.deleteSheet(h);
    });
    dest.setActiveSheet(resumen);
    // Lo mismo, resumido, para el conector de IA de la estancia (Confinamiento.gs, 28/10/2026).
    guardarResumenEstancia_(resumenEstancia_(hoy, stockDia, stock, diasTf, faltan, sinPremezcla, base, corrales));
  } catch (e) {
    // Nunca frena una carga: si falla, queda anotado y se reintenta con el próximo cambio.
    console.error('No se pudo actualizar la planilla del informe: ' + e);
  }
}

/** De "Datos base confinamiento": la categoría de cada corral (hoja Corrales), los kg por fardo (Parámetros)
 *  y los grupos con su dieta (hoja "Consumo esperado"). Las dos últimas se crean la primera vez. */
function leerDatosBase_() {
  const db = SpreadsheetApp.openById(DATOS_BASE_ID);
  const r = { grupos: [], categoria: {}, error: '' };

  const cor = db.getSheetByName('Corrales');
  r.corrales = [];
  if (cor && cor.getLastRow() > 1) {
    cor.getRange(2, 1, cor.getLastRow() - 1, Math.min(9, cor.getLastColumn())).getValues().forEach((f) => {
      if (String(f[0]).trim() && String(f[2]).trim()) r.categoria[String(f[0]).trim()] = String(f[2]).trim();
      // Para el resumen de la estancia (Confinamiento.gs): la fila completa, solo lectura.
      if (/^corral/i.test(String(f[0]).trim())) {
        r.corrales.push({ corral: String(f[0]).trim(), descripcion: String(f[1] || '').trim(), categoria: String(f[2] || '').trim(),
          cabezas: Number(f[3]) || null, peso: Number(f[4]) || null, fecha_peso: f[5] ? iso_(f[5]) : null,
          activo: String(f[8] || 'SI').trim().toUpperCase() !== 'NO' });
      }
    });
  }

  const par = db.getSheetByName('Parámetros');
  if (par) {
    const filas = par.getLastRow() > 0 ? par.getRange(1, 1, par.getLastRow(), 2).getValues() : [];
    // Los fardos se cuentan por unidad: el parámetro de kg por fardo ya no va.
    const iKg = filas.findIndex((f) => String(f[0]).trim() === PARAM_KG_FARDO);
    if (iKg !== -1) par.deleteRow(iKg + 1);
    // Insumos de Stock que no van en el informe (ej. Semilla de Gatton), separados por punto y coma.
    const fuera = filas.find((f) => String(f[0]).trim() === PARAM_FUERA_INFORME);
    if (fuera) r.fuera = String(fuera[1] || '').split(';').map((x) => x.trim()).filter(Boolean);
    else { par.appendRow([PARAM_FUERA_INFORME, 'Semilla de Gatton']); r.fuera = ['Semilla de Gatton']; }
    const alerta = filas.find((f) => String(f[0]).trim() === PARAM_ALERTA_STOCK);
    if (alerta && Number(alerta[1]) > 0) r.alerta = Number(alerta[1]);
    const est = filas.find((f) => String(f[0]).trim() === PARAM_ESTANCIA_INFORME);
    if (est) r.estancia = String(est[1] || '').trim().toUpperCase();
    else { par.appendRow([PARAM_ESTANCIA_INFORME, 'La Paciencia']); r.estancia = 'LA PACIENCIA'; }
    // Mezcla BEEF: punto de partida "fecha; bolsas" (la última mezcla o un conteo de bolsas). 01/11/2026: la
    // mezcla del 31/10 (3.000 kg de maíz molido + 15 bolsas de Beef = 90 bolsas).
    const mz = filas.find((f) => String(f[0]).trim() === PARAM_MEZCLA_BEEF);
    if (!mz) par.appendRow([PARAM_MEZCLA_BEEF, '31/10/2026; 90']);
    const pm = String(mz ? mz[1] : '31/10/2026; 90').split(';');
    const fm = iso_(pm[0].trim());
    if (esFecha_(fm) && Number(pm[1]) >= 0) r.mezcla = { fecha: fm, bolsas: Number(pm[1]) };
  }

  let h = db.getSheetByName(HOJA_ESPERADO);
  if (h) ajustarConsumoEsperado_(h);
  if (!h) {
    h = db.insertSheet(HOJA_ESPERADO);
    escribirConsumoEsperado_(h);
    props_().setProperty('esperadoAjuste7', '1');
  }
  const datos = h.getDataRange().getValues();
  const enc = datos[0].map((x) => String(x).trim());
  datos.slice(1).forEach((f) => {
    const grupo = String(f[0]).trim();
    const categoria = String(f[1]).trim();
    const cabezas = Number(f[2]) || 0;
    if (!grupo || (!categoria && !cabezas)) return;
    const kg = {};
    let lotes = [];
    enc.forEach((ins, c) => {
      if (c < 4 || !ins || ins === 'Nota') return;
      if (ins === COL_LOTES_ESPERADO) { lotes = String(f[c] || '').split(';').map((x) => x.trim().toUpperCase()).filter(Boolean); return; }
      const v = Number(String(f[c]).replace(',', '.'));
      if (v > 0) kg[ins] = v;
    });
    const desde = f[3] ? iso_(f[3]) : '';
    r.grupos.push({ grupo, categoria, cabezas, lotes, desde: esFecha_(desde) ? desde : '', kg });
  });
  return r;
}

// ---------------------------------------------------------------- Excel (Stock / Combustible)
// Bajar lo registrado en un período (para la contadora o para cargar en Albor): Resumen, una hoja
// por insumo con el formato de las planillas de siempre (saldo con fórmula) y la tabla plana de
// Movimientos. El "Cód. bien de uso" es el de Bienes de Uso de ZehirutApp (el que usa Albor).
function exportarExcel_(body) {
  const ss = SpreadsheetApp.getActive();
  const u = usuarioDe_(ss, body.pin);
  if (body.modulo === 'Horómetro') return exportarHorasExcel_(u, body);
  const modulo = ['Combustible', 'Sanidad'].indexOf(body.modulo) !== -1 ? body.modulo : 'Stock';

  exigir_(u, modulo, 'VER');
  // Sanidad: un Excel por rubro (Medicamentos, Materiales sanitarios, Semen), como la planilla de siempre:
  // Resumen + Movimientos, sin una hoja por producto (son casi cien).
  const san = modulo === 'Sanidad';
  const rubro = san ? (RUBROS_SANIDAD.indexOf(body.rubro) !== -1 ? body.rubro : RUBROS_SANIDAD[0]) : '';
  const hoy = Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd');
  const desde = esFecha_(body.desde) ? body.desde : hoy.slice(0, 8) + '01';
  const hasta = esFecha_(body.hasta) ? body.hasta : hoy;
  if (hasta < desde) throw new Error('la fecha "hasta" es anterior a "desde"');

  const insumos = leerInsumos_(ss).filter((i) => i.modulo === modulo && (!san || i.rubro === rubro));
  const porNombre = {};
  insumos.forEach((i) => { porNombre[i.nombre] = i; });
  const movs = leerMovimientos_(ss).filter((m) => !m.anulado && porNombre[m.insumo])
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.ts - b.ts));
  const maquinas = {};
  leerMaquinas_(ss).forEach((q) => { maquinas[q.codigo] = q; });
  const kgDe = (ins, c) => (ins.contenido ? Math.round(c * ins.contenido * 100) / 100 : ins.kgUnidad ? c * ins.kgUnidad : (ins.unidad === 'kg' ? c : ''));
  const aDate = (iso) => { const p = iso.split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); };

  // Cuentas por insumo (y estancia): saldo al empezar, y las filas del período. Un conteo entra
  // como "Ajuste por conteo" con la diferencia, así el saldo de la planilla cierra.
  const cuentas = {};
  const cuenta = (m) => {
    const k = claveStock_(m.insumo, m.estancia);
    return cuentas[k] || (cuentas[k] = { insumo: m.insumo, estancia: m.estancia, inicial: 0, saldo: 0, entradas: 0, salidas: 0, filas: [], antes: false });
  };
  insumos.forEach((i) => {
    if (i.porEstancia) ESTANCIAS.forEach((e) => cuenta({ insumo: i.nombre, estancia: e }));
    else cuenta({ insumo: i.nombre, estancia: '' });
  });
  const plana = san
    ? [['Fecha', 'Producto', 'Rubro', 'Uso', 'Tipo', 'Cantidad', 'Unidad', 'Equivale a', 'Unidad del contenido', 'Unidad de negocio',
      'Proveedor', 'Remito', 'Factura', 'Nota', 'Cargado por']]
    : [['Fecha', 'Insumo', 'Estancia', 'Tipo', 'Cantidad', 'Unidad', 'Kg', 'Destino', 'Cód. bien de uso', 'Equipo', 'Trabajo',
      'Finca', 'Proveedor', 'Remito', 'Factura', 'Nota', 'Cargado por']];
  movs.forEach((m) => {
    if (m.fecha > hasta) return;
    const c = cuenta(m);
    let entra = 0, sale = 0;
    if (m.tipo === 'Ingreso') entra = m.cantidad;
    else if (m.tipo === 'Consumo') { if (m.cantidad < 0) entra = -m.cantidad; else sale = m.cantidad; }   // un ajuste de stock puede ser negativo
    else if (m.tipo === 'Conteo') { const dif = m.cantidad - c.saldo; if (dif > 0) entra = dif; else sale = -dif; }
    c.saldo += entra - sale;
    // El primer movimiento de un insumo, si es un conteo, es su stock inicial.
    const esInicial = m.tipo === 'Conteo' && !c.antes;
    c.antes = true;
    if (m.fecha < desde) { c.inicial = c.saldo; return; }
    c.entradas += entra;
    c.salidas += sale;
    const codigo = m.maquina && m.maquina !== OTRO_DESTINO ? m.maquina : '';
    const destino = m.tipo === 'Consumo' ? (m.destino || '') + (m.equipo ? ' - ' + m.equipo : '')
      : m.tipo === 'Ingreso' ? (m.proveedor || 'Ingreso') + (m.factura ? ' (Fact. ' + m.factura + ')' : '') : esInicial ? 'Stock inicial' : 'Ajuste por conteo (' + m.cantidad + ')';
    c.filas.push([aDate(m.fecha), destino, codigo, m.trabajo || (m.tipo === 'Consumo' ? '' : esInicial ? 'Stock inicial' : m.tipo), m.finca ? nombreEstancia_(m.finca) : '', sale || '', entra || '']);
    if (san) {
      const i = porNombre[m.insumo];
      plana.push([aDate(m.fecha), m.insumo, rubro, esIatf_(i) ? 'IATF' : '', m.tipo, m.cantidad, m.unidad, i.contenido ? kgDe(i, m.cantidad) : '', i.unidadContenido,
        UNIDAD_NEGOCIO_SANIDAD, m.proveedor, m.remito, m.factura, m.nota, m.usuario]);
    } else {
      plana.push([aDate(m.fecha), m.insumo, m.estancia ? nombreEstancia_(m.estancia) : '', m.tipo, m.cantidad, m.unidad, m.kg == null ? '' : m.kg,
        m.destino, codigo, m.equipo, m.trabajo, m.finca ? nombreEstancia_(m.finca) : '', m.proveedor, m.remito, m.factura, m.nota, m.usuario]);
    }
  });

  const titulo = san ? 'Sanidad ' + rubro : modulo === 'Combustible' ? 'Combustible' : 'Stock insumos';
  const nombre = titulo + ' ' + ddmmaaaa_(desde).replace(/\//g, '-') + ' al ' + ddmmaaaa_(hasta).replace(/\//g, '-');
  const tmp = SpreadsheetApp.create(nombre);
  try {
    tmp.setSpreadsheetTimeZone(ZONA);
    const lista = Object.keys(cuentas).map((k) => cuentas[k]).filter((c) => porNombre[c.insumo] && (porNombre[c.insumo].activo || c.filas.length || c.inicial));
    // Resumen
    const res = tmp.getSheets()[0];
    res.setName('Resumen');
    const filasRes = san
      ? [['Producto', 'Uso', 'Unidad', 'Contenido', 'Saldo al ' + ddmmaaaa_(desde), 'Entradas', 'Salidas', 'Saldo al ' + ddmmaaaa_(hasta), 'Saldo final en ml / un', 'Unidad de negocio']]
      : [['Insumo', 'Estancia', 'Unidad', 'Saldo al ' + ddmmaaaa_(desde), 'Entradas', 'Salidas', 'Saldo al ' + ddmmaaaa_(hasta), 'Saldo final kg']];
    lista.forEach((c) => {
      const i = porNombre[c.insumo];
      const fin = c.inicial + c.entradas - c.salidas;
      if (san) {
        filasRes.push([c.insumo, esIatf_(i) ? 'IATF' : '', i.unidad, i.contenido ? i.contenido + ' ' + i.unidadContenido : '', c.inicial, c.entradas, c.salidas, fin,
          i.contenido ? kgDe(i, fin) : '', UNIDAD_NEGOCIO_SANIDAD]);
      } else {
        filasRes.push([c.insumo, c.estancia ? nombreEstancia_(c.estancia) : '', i.unidad, c.inicial, c.entradas, c.salidas, fin, kgDe(i, fin)]);
      }
    });
    res.getRange(1, 1).setValue((san ? 'SANIDAD – ' + rubro.toUpperCase() : modulo === 'Combustible' ? 'COMBUSTIBLE' : 'STOCK DE INSUMOS') +
      ' – del ' + ddmmaaaa_(desde) + ' al ' + ddmmaaaa_(hasta)).setFontSize(14).setFontWeight('bold');
    res.getRange(3, 1, filasRes.length, filasRes[0].length).setValues(filasRes).setBorder(true, true, true, true, true, true);
    res.getRange(3, 1, 1, filasRes[0].length).setFontWeight('bold').setBackground('#eeeeee');
    if (filasRes.length > 1) res.getRange(4, san ? 5 : 4, filasRes.length - 1, 5).setNumberFormat('#,##0.##;-#,##0.##;"-"');
    res.autoResizeColumns(1, filasRes[0].length);

    // Una hoja por insumo (formato de las planillas de siempre, con el saldo como fórmula).
    if (!san) lista.forEach((c) => {

      const i = porNombre[c.insumo];
      const h = tmp.insertSheet((c.insumo + (c.estancia ? ' ' + nombreEstancia_(c.estancia) : '')).slice(0, 90));
      const unidad = String(i.unidad).toUpperCase();
      h.getRange('A1:H1').merge().setValue((modulo === 'Combustible' ? 'CONSUMO DE ' : 'MOVIMIENTOS DE ') + c.insumo.toUpperCase() +
        (c.estancia ? ' – ' + nombreEstancia_(c.estancia).toUpperCase() : '') + ' (' + unidad + ')')
        .setFontSize(16).setFontWeight('bold').setHorizontalAlignment('center');
      h.getRange('A2:H2').setValues([['Fecha', 'Destino', 'Cód. bien de uso', 'Trabajo', 'Estancia', 'Salida', 'Entrada', 'Saldo']])
        .setFontWeight('bold').setHorizontalAlignment('center').setBackground('#eeeeee');
      h.getRange(3, 1, 1, 8).setValues([['', '', '', 'Saldo al ' + ddmmaaaa_(desde), '', '', '', c.inicial]]);
      const filas = c.filas.map((f, n) => f.concat(['=H' + (n + 3) + '-F' + (n + 4) + '+G' + (n + 4)]));
      if (filas.length) {
        h.getRange(4, 1, filas.length, 8).setValues(filas);
        h.getRange(4, 1, filas.length, 1).setNumberFormat('d/m/yy');
      }
      const ultima = 3 + filas.length;
      h.getRange(3, 6, ultima - 2, 3).setNumberFormat('#,##0.##;-#,##0.##;"-"');
      h.getRange(2, 1, ultima - 1, 8).setBorder(true, true, true, true, true, true);
      [80, 280, 110, 150, 100, 80, 80, 100].forEach((a, n) => h.setColumnWidth(n + 1, a));
      h.setFrozenRows(2);
    });

    // Tabla plana
    const pl = tmp.insertSheet('Movimientos');
    pl.getRange(1, 1, plana.length, plana[0].length).setValues(plana);
    pl.getRange(1, 1, 1, plana[0].length).setFontWeight('bold').setBackground('#eeeeee');
    if (plana.length > 1) pl.getRange(2, 1, plana.length - 1, 1).setNumberFormat('d/m/yy');
    pl.setFrozenRows(1);
    pl.autoResizeColumns(1, plana[0].length);

    SpreadsheetApp.flush();
    const r = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + tmp.getId() + '/export?format=xlsx', {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true,
    });
    if (r.getResponseCode() !== 200) throw new Error('no se pudo generar el Excel');
    return { ok: true, nombre: nombre + '.xlsx', base64: Utilities.base64Encode(r.getBlob().getBytes()) };
  } finally {
    DriveApp.getFileById(tmp.getId()).setTrashed(true);
  }
}

// ---------------------------------------------------------------- permisos
/** Ejecutar a mano desde el editor (elegir "autorizar" y tocar Ejecutar) cuando el script pida
 *  un permiso nuevo: usa cada servicio una vez, así Google muestra el pedido de permisos. */
function autorizar() {
  SpreadsheetApp.getActive().getName();
  DriveApp.getRootFolder().getName();
  UrlFetchApp.fetch('https://www.google.com', { muteHttpExceptions: true });
  MailApp.getRemainingDailyQuota();   // mail diario de facturas y correos de la estancia
  ScriptApp.getProjectTriggers();
  // Calendario de vencimientos (16/12/2026): calendar.events estaba en el manifiesto pero nunca se había aceptado.
  Calendar.Events.list('zehirutsa@gmail.com', { maxResults: 1 });
  try { ZA.iniciarSesion('0000'); } catch (e) { /* PIN falso: solo carga la biblioteca de ZehirutApp */ }
  return 'Permisos OK';
}

// ---------------------------------------------------------------- Facturas y Fondo fijo (ZehirutApp)
// Se usan las MISMAS funciones de ZehirutApp, que está agregado como biblioteca ("ZA", ver
// appsscript.json): misma planilla de Facturas, mismas carpetas de Drive, misma clave de Gemini y
// mismos permisos (hoja Usuarios de ZehirutApp, con el mismo PIN). Las dos apps conviven y dan lo
// mismo porque es el mismo código. Al publicar una versión nueva de ZehirutApp, subir "version" de
// la biblioteca en appsscript.json.
//
// Abierto a todos desde el 01/10/2026 (antes en prueba): lo ve quien tiene Facturas o Fondo fijo en la
// hoja Usuarios; lo que puede hacer cada uno lo deciden los permisos de ZehirutApp. En ZehirutApp esos
// módulos quedaron ocultos (su código sigue, porque es esta biblioteca).

// Funciones de ZehirutApp que la app puede usar. En los argumentos, "__PIN__" se reemplaza por el
// PIN de la sesión (cada función lo espera en una posición distinta).
const ZA_PERMITIDAS = {
  iniciarSesion: 1, procesarFactura: 1, descartarArchivo: 1, guardarFactura: 1, guardarAnticipo: 1,
  guardarPagoSinFactura: 1, listarFacturas: 1, obtenerDetalleFactura: 1, eliminarFactura: 1,
  marcarCargadoAlbor: 1, actualizarFactura: 1, descargarArchivoAdjunto: 1, exportarFacturasExcel: 1,
  buscarAnticiposPendientes: 1, vincularAnticipoManual: 1, listarAnticipos: 1, listarFacturasMismoProveedor: 1,
  procesarComprobanteAsociado: 1, obtenerResumenFondoFijo: 1, registrarFondeoFondoFijo: 1,
  eliminarFondeoFondoFijo: 1, exportarFondoFijoExcel: 1, listarFacturasAPagar: 1, marcarFacturaPagada: 1, marcarFacturasPagadas: 1,
  buscarFacturaPorArchivo: 1,   // después de un error al guardar: ¿quedó guardada? (07/12/2026)
};

function facturasVisibles_(u) {
  return nivel_(u, 'Facturas') >= NIVELES.VER || nivel_(u, 'Fondo fijo') >= NIVELES.VER;
}

/** Sesión de ZehirutApp (qué puede hacer en Facturas / Fondo fijo), guardada 10 minutos para que
 *  cada sincronización no tenga que consultar ZehirutApp. */
function sesionZA_(pin) {
  const clave = 'za:' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'zehirut-' + pin));
  const cache = CacheService.getScriptCache();
  const guardada = cache.get(clave);
  if (guardada) return JSON.parse(guardada);
  const s = ZA.iniciarSesion(pin);
  if (s && s.ok) cache.put(clave, JSON.stringify(s), 600);
  return s;
}

function zehirut_(body) {
  const ss = SpreadsheetApp.getActive();
  const u = usuarioDe_(ss, body.pin);
  if (!facturasVisibles_(u)) throw new Error('Facturas y Fondo fijo todavía no están habilitados para tu usuario');
  const fn = String(body.fn || '');
  if (!ZA_PERMITIDAS[fn] || typeof ZA[fn] !== 'function') throw new Error('función no permitida: ' + fn);
  // En ZehirutApp Fondo fijo es un solo permiso (ver y cargar); acá se separa: con "Ver" en la columna
  // Fondo fijo de Usuarios no se registran ni eliminan fondeos.
  if (/FondeoFondoFijo$/.test(fn) && nivel_(u, 'Fondo fijo') < NIVELES.CARGAR) throw new Error('tu usuario solo puede ver el Fondo fijo');
  const args = (Array.isArray(body.args) ? body.args : []).map((a) => (a === '__PIN__' ? String(body.pin) : a));
  // Lo que devuelve ZehirutApp viaja como JSON (las fechas ya vienen como texto).
  const resultado = ZA[fn].apply(null, args);
  // Ítems de la factura → stock de Sanidad (FacturasStock.gs).
  const stock = facturaStockTrasZA_(ss, u, fn, args, resultado, String(body.pin));
  return stock ? { ok: true, resultado, stock } : { ok: true, resultado };
}

// ---------------------------------------------------------------- limpieza (una sola vez)
/** 01/10/2026, pedido del usuario: manda a la papelera lo que quedó sin uso en ZehirutApp (planilla vieja de
 *  usuarios y hoja de combustible vieja; ver ZA.limpiarObsoletos). Corre una vez; el resultado va a Registro. */
function limpiarObsoletos_() {
  if (props_().getProperty('LIMPIEZA_ZEHIRUTAPP')) return;
  try {
    conLock_(() => {
      if (props_().getProperty('LIMPIEZA_ZEHIRUTAPP')) return;
      const r = ZA.limpiarObsoletos();
      registrar_(SpreadsheetApp.getActive(), [[new Date(), 'Sistema', 'Limpieza de ZehirutApp', r, 'Aplicado', '']]);
      props_().setProperty('LIMPIEZA_ZEHIRUTAPP', r);
    });
  } catch (e) { console.error('Limpieza: ' + e); }   // nunca frena la app
}

/** 31/10/2026, pedido del usuario: las facturas a crédito que vencieron antes de hoy se dan por pagadas (limpieza
 *  inicial de Facturas a pagar; ZA.marcarPagadasAnterioresA también prende la grilla de vencimientos del mail diario).
 *  Corre una sola vez; el resultado va a Registro. Devuelve el resultado solo en la corrida que lo hizo. */
function marcarPagadasViejas_() {
  if (props_().getProperty('PAGOS_CORTE')) return '';
  let r = '';
  conLock_(() => {
    if (props_().getProperty('PAGOS_CORTE')) return;
    r = ZA.marcarPagadasAnterioresA('31/10/2026');
    registrar_(SpreadsheetApp.getActive(), [[new Date(), 'Sistema', 'Facturas a pagar', r, 'Aplicado', '']]);
    props_().setProperty('PAGOS_CORTE', r);
  });
  return r;
}

/** 31/10/2026, pedido del usuario: Chaco Poty SACI cobra lo facturado en un mes el 5 del mes +2 (regla en
 *  ZA, REGLAS_VENCIMIENTO_PROVEEDOR). Recalcula una vez sus facturas ya cargadas; las que la limpieza inicial dio por
 *  pagadas y todavía no vencen vuelven a pendientes. Corre una sola vez; el resultado va a Registro. */
function recalcularVencChaco_() {
  if (props_().getProperty('VENC_CHACO')) return '';
  let r = '';
  conLock_(() => {
    if (props_().getProperty('VENC_CHACO')) return;
    r = 'Chaco Poty: ' + ZA.recalcularVencimientosProveedores('31/10/2026');
    registrar_(SpreadsheetApp.getActive(), [[new Date(), 'Sistema', 'Facturas a pagar', r, 'Aplicado', '']]);
    props_().setProperty('VENC_CHACO', r);
  });
  return r;
}

// ---------------------------------------------------------------- mail diario de facturas
/** 26/10/2026: el disparador propio de ZehirutApp dejó de mandar el aviso después del 02/10. Lo dispara
 *  Registros: el primer pedido desde las 8:00 (Asunción) de cada día llama a ZA.revisarYNotificarComprobantesNuevos
 *  (que decide si hay facturas nuevas y no manda dos veces el mismo día). Si falla queda anotado en Registro. */
function avisoSinFotoConRegistro_() {
  try {
    const r = ZA.avisarFacturasSinFoto();
    if (/^enviado/.test(r)) registrar_(SpreadsheetApp.getActive(), [[new Date(), 'Sistema', 'Aviso facturas sin foto', r, 'Aplicado', '']]);
    return r;
  } catch (e) {
    try { registrar_(SpreadsheetApp.getActive(), [[new Date(), 'Sistema', 'Aviso facturas sin foto', String(e), 'Error', '']]); }
    catch (e2) { console.error('Aviso sin foto: ' + e); }
    return String(e);
  }
}

// Una sola vez (07/12/2026): recuperar ya las 3 fotos en la papelera (CHACO POTY 0099942, MOPC 7211, TOBIANO 4366);
// la de MOPC lleva ~31 días ahí y Drive la puede vaciar en cualquier momento.
// 21/12/2026: Quique pidió sacar los eventos de vencimiento del calendario (ZA 161 dejó de crearlos; queda el mail).
function borrarCalendarioUnaVez_() {
  if (props_().getProperty('borrarCalendario2112')) return;
  props_().setProperty('borrarCalendario2112', '1');
  let res;
  try { res = 'Borrados ' + ZA.borrarEventosVencimiento() + ' eventos de vencimiento'; } catch (e) { res = 'Error: ' + e; }
  registrar_(SpreadsheetApp.getActive(), [[new Date(), 'Sistema', 'Calendario de vencimientos', res, res.indexOf('Error') === 0 ? 'Error' : 'OK', '']]);
}

function sinFotoUnaVez_() {
  if (props_().getProperty('sinFoto1')) return;
  props_().setProperty('sinFoto1', '1');
  avisoSinFotoConRegistro_();
}

function avisoFacturasDiario_() {
  const ahora = new Date();
  if (Number(Utilities.formatDate(ahora, 'America/Asuncion', 'H')) < 8) return;
  const hoy = Utilities.formatDate(ahora, 'America/Asuncion', 'yyyy-MM-dd');
  if (props_().getProperty('AVISO_FACTURAS_REVISADO') === hoy) return;
  props_().setProperty('AVISO_FACTURAS_REVISADO', hoy);   // se marca antes para no mandar dos veces
  try {
    ZA.revisarYNotificarComprobantesNuevos();
  } catch (e) {   // nunca frena la app
    try { registrar_(SpreadsheetApp.getActive(), [[new Date(), 'Sistema', 'Mail diario de facturas', String(e), 'Error', '']]); }
    catch (e2) { console.error('Aviso de facturas: ' + e); }
  }
  // Facturas sin foto (07/12/2026): recupera de la papelera las fotos de facturas guardadas y avisa SOLO a
  // edelfante@gmail.com las que quedan sin foto (ZehirutApp/FacturasSinFoto.js).
  avisoSinFotoConRegistro_();
  // Facturas a crédito por vencer (31/10/2026): otro mail, solo a quien tiene "Aviso vencimientos".
  try {
    const r = ZA.avisarVencimientos();
    if (/^enviado/.test(r)) registrar_(SpreadsheetApp.getActive(), [[new Date(), 'Sistema', 'Aviso vencimientos', r, 'Aplicado', '']]);
  } catch (e) {
    try { registrar_(SpreadsheetApp.getActive(), [[new Date(), 'Sistema', 'Aviso vencimientos', String(e), 'Error', '']]); }
    catch (e2) { console.error('Aviso vencimientos: ' + e); }
  }
}

