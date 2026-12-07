// Facturas y Fondo fijo — pantallas de la app. Todo lo hace el script de ZehirutApp (agregado
// como biblioteca en el Apps Script de esta app, acción "za"): misma planilla de Facturas, mismas
// carpetas de Drive, misma lectura con Gemini y mismos permisos. Necesita señal (Gemini y Drive).
// Mientras se prueba lo ve solo quien tiene tildado Configurar (ver FACTURAS_BETA en Code.gs).
'use strict';

// Listas de ZehirutApp (Index.html): mismo texto y mismos códigos que se guardan en la planilla.
const UNIDADES_NEGOCIO = ['ADMINISTRACIÓN', 'CRÍA', 'ESTRUCTURA', 'FEEDLOT', 'FINANCIERO', 'MAQUINARIA', 'PATRIMONIAL', 'RECRÍA', 'ZP - BPY'];
const BIENES_USO = [
  ['CAM-1', 'Camioneta Toyota Hilux 2022'], ['CAM-2', 'Camioneta Isuzu D-Max 2019'], ['CAM-3', 'Camioneta Isuzu D-Max 2023'],
  ['CAM-4', 'Camioneta Mazda BT-50 2027'], ['MOTO', 'Motos'], ['TRAC-Val', 'Tractor Valtra BM110'], ['TRAC-Mas', 'Tractor Massey 291'],
  ['TRAC-LS', 'Tractor LS Plus100'], ['IMPL-Mix', 'Mixer Banman 10m3'], ['IMPL-Niv', 'Implemento Niveladora Siemmens'],
  ['IMPL-Tra', 'Implemento Traila'], ['IMPL-Rol 1', 'Implemento Rollo Aireador'], ['IMPL-Rol 2', 'Implemento Rollo Aireador chico'],
  ['IMPL-Ras', 'Implemento Rastrillo frontal'], ['IMPL-Pal 1', 'Implemento Pala Frontal'], ['IMPL-Pal 2', 'Implemento Palita Tatu'],
  ['IMPL-Hoy', 'Implemento Hoyadora de Postes'], ['IMPL-Fum', 'Implemento Yumbo'], ['IMPL-Cac 1', 'Implemento Cachape 1'],
  ['IMPL-Cac 2', 'Implemento Cachape 2'], ['IMPL-Mez', 'Implemento Mezcladora Tracto'], ['GEN-Cat', 'Generador Caterpillar'],
  ['GEN-Yan 1', 'Generador Yanmar 1 - LPA'], ['GEN-Yan 2', 'Generador Yanmar 2 - LPA (Confi)'], ['GEN-Yan 3', 'Generador Yanmar 3 - LPR (Mono)'],
  ['GEN-Lifan', 'Generador Lifan'], ['GEN-Depco', 'Generador DEPCO'],
  ['HM-Ms', 'Motosierras'], ['HM-Fum', 'Mochilas Fumigadoras'], ['HM-Mb', 'Motobombas'],
  ['HM-Des', 'Desmalezadoras Husqvarna'], ['INF-Tc', 'Tanque Combustible (Estático)'], ['BPY', 'Beechcraft Bonanza A36'], ['VARIOS', 'Varios'],
];
const FORMAS_PAGO_BASE = ['Fondo Fijo', 'Contado', 'Tarjeta de Crédito', 'Transferencia Bancaria', 'Pago QR'];
const FORMAS_PAGO_PAGOS = ['Transferencia Bancaria', 'Cheque', 'Contado', 'Tarjeta de Crédito', 'Pago QR'];   // al marcar pagada una factura a crédito
const TIPOS_ASOCIADO = [['Nota de Crédito', '📄 Nota de crédito'], ['Comprobante de Transferencia', '🏦 Transferencia'], ['Recibo', '🧾 Recibo']];
const FF_INICIO = '2026-09-01';
const FOTO_MAX_PX = 2400;      // las fotos se achican solo si pasan de esto (queda bien legible)
const FOTO_CALIDAD = 0.88;

// ---------------------------------------------------------------- llamada al script
/** Llama a una función de ZehirutApp. "__PIN__" en los argumentos lo completa el script. Las que
 *  guardan algo van una sola vez (un reintento podría cargar dos veces la misma factura). */
async function za(fn, args, repetible, msLimite) {
  if (!navigator.onLine) throw new Error('Sin señal: Facturas y Fondo fijo necesitan señal.');
  const payload = { accion: 'za', pin: sesion.pin, fn, args };
  const r = repetible ? await llamar(payload, msLimite) : await llamarUnaVez(payload);
  if (!r.ok) throw new Error(r.error || 'error del servidor');
  zaStock = r.stock || null;
  return r.resultado;
}
// Lo que pasó con el stock de Sanidad en la última llamada (guardar / corregir una factura; ver FacturasStock.gs).
let zaStock = null;

/** Permisos de ZehirutApp de esta persona (vienen con los datos), o null si no lo ve. */
function zaP() {
  return datos && datos.za && datos.za.ok ? datos.za : null;
}

// ---------------------------------------------------------------- montos (mismo criterio que ZehirutApp)
const esGs = (moneda) => /PYG|GUARAN/i.test(moneda || '');
function fmtMonto(valor, moneda) {
  const n = parseFloat(valor);
  if (isNaN(n)) return '';
  if (esGs(moneda)) return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const p = n.toFixed(2).split('.');
  return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + p[1];
}
const montoParaGuardar = (texto) => (texto ? String(texto).replace(/\./g, '').replace(',', '.') : '');
function monedaNormal(m) {
  const x = String(m || '').toUpperCase();
  if (/USD|DOLAR|U\$S/.test(x)) return 'USD';
  if (/PYG|GUARAN|GS/.test(x)) return 'PYG';
  return x ? 'OTRA' : 'PYG';
}
const isoADdmm = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

// ---------------------------------------------------------------- archivos (foto o PDF)
function blobABase64(blob) {
  return new Promise((ok, mal) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1]);
    r.onerror = () => mal(new Error('no se pudo leer el archivo'));
    r.readAsDataURL(blob);
  });
}

/** Foto o PDF listo para mandar. Las fotos grandes se achican a FOTO_MAX_PX del lado más largo
 *  (JPEG de calidad alta); las chicas y los PDF van tal cual. */
async function prepararArchivo(file) {
  let blob = file;
  let tipo = file.type || 'application/octet-stream';
  let nombre = file.name || 'archivo';
  if (/^image\/(jpeg|png|webp)$/i.test(tipo)) {
    try {
      const img = await createImageBitmap(file);
      const lado = Math.max(img.width, img.height);
      if (lado > FOTO_MAX_PX) {
        const k = FOTO_MAX_PX / lado;
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', FOTO_CALIDAD));
        tipo = 'image/jpeg';
        nombre = nombre.replace(/\.[^.]+$/, '') + '.jpg';
      }
    } catch (e) { /* si no se puede achicar (formato raro), va el original */ }
  }
  return { base64: await blobABase64(blob), tipo, nombre, vista: /^image\//.test(tipo) ? URL.createObjectURL(blob) : '' };
}

/** Botones para sacar una foto o elegir una foto/PDF. El archivo queda en archivos[clave] de la pantalla
 *  (Facturas o Fondo fijo; a Fondo fijo se puede entrar sin haber abierto Facturas). */
function htmlElegirArchivo(clave, texto) {
  const a = ((ui.pantalla === 'fondofijo' ? estadoFF() : estadoFac()).archivos || {})[clave];
  return '<div class="elegir-archivo">' +
    '<label class="btn sec">📷 Sacar foto<input type="file" accept="image/*" capture="environment" data-archivo="' + clave + '" hidden></label>' +
    '<label class="btn sec">📎 ' + (texto || 'Elegir foto o PDF') + '<input type="file" accept="image/*,application/pdf" data-archivo="' + clave + '" hidden></label>' +
    (a ? '<div class="archivo-elegido">✅ ' + esc(a.name) + (/^image\//.test(a.type) ? '<img src="' + URL.createObjectURL(a) + '" alt="">' : '') + '</div>' : '') +
    '</div>';
}

function descargarBase64(r, nombreSugerido) {
  const bin = atob(r.base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: r.mimeType || 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url; a.download = r.nombre || nombreSugerido || 'archivo';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function copiar(texto) {
  try { await navigator.clipboard.writeText(texto); } catch (e) {
    const t = document.createElement('textarea'); t.value = texto; document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); } catch (e2) { /* nada */ }
    t.remove();
  }
  toast('✓ Copiado', 1200);
}

// ================================================================ FACTURAS
function estadoFac() {
  if (!ui.fac) ui.fac = { vista: 'lista', raiz: 'lista', lista: null, q: '', mes: '', archivos: {} };
  return ui.fac;
}

function htmlFacturas() {
  const f = estadoFac();
  const p = zaP();
  const titulos = { lista: 'Ver facturas', tipo: 'Comprobantes', carga: 'Cargar factura', form: f.form && f.form.modo === 'editar' ? 'Corregir factura' : 'Revisá los datos',
    detalle: 'Factura', stockItem: 'Ítem al stock', comprobante: 'Agregar comprobante', vincular: 'Vincular anticipo', anticipo: 'Anticipo a proveedor', pagoSF: 'Pago sin factura',
    pagos: 'Facturas a crédito', pagar: f.marca && f.marca.ids ? 'Marcar pagadas' : 'Marcar pagada' };
  let cuerpo;
  if (!p) cuerpo = '<div class="aviso amarillo">' + esc((datos && datos.za && datos.za.error) || 'No se pudo conectar con los permisos de ZehirutApp.') + '</div>';
  else cuerpo = ({ lista: htmlFacLista, tipo: htmlFacTipo, carga: htmlFacCarga, form: htmlFacForm, detalle: htmlFacDetalle,
    stockItem: htmlFacStockItem, comprobante: htmlFacComprobante, vincular: htmlFacVincular, anticipo: htmlFacAnticipo, pagoSF: htmlFacPagoSF,
    pagos: htmlFacPagos, pagar: htmlFacPagar }[f.vista] || htmlFacLista)();
  return barra(titulos[f.vista] || 'Comprobantes', true) + '<div class="contenido"><div class="form">' + cuerpo + '</div></div>';
}

/** Flecha de arriba: un paso atrás. Devuelve true si se quedó dentro (en la pantalla de entrada vuelve al grupo). */
function atrasFacturas() {
  const f = estadoFac();
  if (f.vista === f.raiz) return false;
  const antes = { carga: 'tipo', anticipo: 'tipo', pagoSF: 'tipo', detalle: f.raiz === 'pagos' ? 'pagos' : 'lista', comprobante: 'detalle', stockItem: 'detalle', vincular: 'detalle', pagar: f.marca && f.marca.ids ? 'pagos' : 'detalle' };
  if (f.vista === 'form') {
    if (f.form && f.form.modo === 'editar') { f.vista = 'detalle'; render(); return true; }
    descartarCargaFac(); return true;
  }
  if (antes[f.vista]) { f.vista = antes[f.vista]; f.archivos = {}; render(); window.scrollTo(0, 0); return true; }
  return false;
}

// ---- lista
// 10/11/2026 (el buscador tardaba y a veces quedaba girando): al llegar la respuesta se redibujan solo
// los resultados (#fac-res), no el campo de búsqueda (antes se cerraba el teclado y se perdía lo tipeado);
// cada búsqueda lleva un número y solo vale la última (una respuesta vieja ya no pisa a la nueva); si
// Google no contesta en 60 s se avisa con "Reintentar" en vez de quedar girando.
const FAC_MIN_LETRAS = 2;
const FAC_ESPERA_MAX = 60000;

function facFiltroActivo(f) {
  return !!(f.mes || (f.q && f.q.length >= FAC_MIN_LETRAS));
}

function htmlFacLista() {
  const f = estadoFac();
  // 03/12/2026: la misma pantalla muestra también los anticipos a proveedores (un selector arriba, no otro botón).
  const lado = '<div class="filtros">' + [['facturas', 'Facturas'], ['anticipos', '💸 Anticipos']].map(([v, t]) =>
    '<button class="chip-filtro' + ((f.lado || 'facturas') === v ? ' activo' : '') + '" data-a="fac" data-x="lado" data-v="' + v + '">' + t + '</button>').join('') + '</div>';
  if (f.lado === 'anticipos') return lado + htmlFacAnticipos();
  // No se trae nada hasta que se busca algo o se elige un mes (antes cargaba todas al entrar).
  if (facFiltroActivo(f) && !f.lista && !f.cargando && !f.error) setTimeout(() => cargarListaFac(true), 0);
  return lado + '<div class="filtros"><input class="txt" id="fac-q" placeholder="Buscar N°, proveedor, RUC o ítem" value="' + esc(f.q) + '" autocomplete="off">' +
    '<input class="txt" type="month" id="fac-mes" value="' + esc(f.mes) + '" style="flex:0 1 170px"></div>' +
    '<p class="buscando-mas" id="fac-buscando"' + (f.cargando && f.lista ? '' : ' hidden') + '>' + rueda() + 'Buscando…</p>' +
    '<div id="fac-res">' + htmlFacResultados() + '</div>';
}

function htmlFacResultados() {
  const f = estadoFac();
  if (!facFiltroActivo(f)) {
    return '<p class="vacio" style="padding:20px 8px">' + (f.q ? 'Escribí al menos ' + FAC_MIN_LETRAS + ' letras' : 'Escribí un N°, proveedor, RUC o lo que se compró (ej. adaptador)') + ', o elegí un mes.</p>';
  }
  if (f.error) {
    return '<p class="vacio">⚠️ ' + esc(f.error) + '</p><button class="btn sec" data-a="fac" data-x="reintentar">Reintentar</button>';
  }
  if (!f.lista) return espera('Buscando…');
  let h = '';
  if (!f.lista.filas.length) h += '<p class="vacio">No hay facturas con ese filtro.</p>';
  h += f.lista.filas.map((x) =>
    '<button class="mov factura' + (x.cargadoAlbor ? ' albor' : '') + '" data-a="fac" data-x="abrir" data-id="' + esc(x.id) + '">' +
    '<span class="cuerpo"><b>' + esc(x.proveedor || '(sin proveedor)') + '</b><small>' + esc(x.numeroFactura) + ' · ' + esc(x.fecha) +
    (x.detalle ? ' · ' + esc(x.detalle) : '') + ' · ' + esc(String(x.usuario || '').split(' ')[0]) +
    (x.cargadoAlbor ? ' <span class="chip verde">✓ Albor</span>' : '') + '</small>' +
    (x.itemCoincidente ? '<small class="item-buscado">🔎 ' + esc(x.itemCoincidente) + '</small>' : '') + '</span>' +
    '<span class="num">' + fmtMonto(x.monto, x.moneda) + '<br><small style="font-weight:600;color:var(--gris)">' + esc(x.moneda) + '</small></span></button>').join('');
  if (f.lista.hayMas) h += '<button class="btn sec" data-a="fac" data-x="mas"' + (f.cargando ? ' disabled' : '') + '>Ver más (' + (f.lista.total - f.lista.filas.length) + ')</button>';
  if (f.lista.filas.length) h += '<div class="pie-stock"><button class="btn sec chico" data-a="fac" data-x="excel">📥 Bajar Excel (con este filtro)</button></div>';
  return h;
}

/** Redibuja solo los resultados si la lista está a la vista (el campo de búsqueda queda como está). */
function refrescarResultadosFac() {
  const f = estadoFac();
  if (ui.pantalla !== 'facturas' || f.vista !== 'lista') return;
  const res = $('#fac-res');
  if (!res) { render(); return; }
  res.innerHTML = htmlFacResultados();
  const aviso = $('#fac-buscando');
  if (aviso) aviso.hidden = !(f.cargando && f.lista);
}

async function cargarListaFac(reiniciar) {
  const f = estadoFac();
  const turno = (f.turnoBusqueda || 0) + 1;
  f.turnoBusqueda = turno;
  if (!facFiltroActivo(f)) { f.cargando = false; f.lista = null; f.error = ''; refrescarResultadosFac(); return; }
  const filtro = { q: f.q, mes: f.mes };
  const sumar = !reiniciar && f.lista && f.listaFiltro && f.listaFiltro.q === filtro.q && f.listaFiltro.mes === filtro.mes;
  f.cargando = true;
  f.error = '';
  refrescarResultadosFac(); // si ya hay resultados, se quedan a la vista y se avisa arriba
  try {
    const offset = sumar ? f.lista.filas.length : 0;
    let reloj;
    const limite = new Promise((_, mal) => { reloj = setTimeout(() => mal(new Error('Google tardó demasiado en contestar.')), FAC_ESPERA_MAX); });
    let r;
    try {
      r = await Promise.race([za('listarFacturas', ['__PIN__', { query: filtro.q, mes: filtro.mes, offset, limite: 30 }], true), limite]);
    } finally { clearTimeout(reloj); }
    if (turno !== f.turnoBusqueda) return; // llegó tarde: ya se pidió otra búsqueda
    f.lista = sumar ? { filas: f.lista.filas.concat(r.filas), total: r.total, hayMas: r.hayMas } : r;
    f.listaFiltro = filtro;
  } catch (e) {
    if (turno !== f.turnoBusqueda) return;
    f.error = e.message;
    f.lista = null;
  }
  f.cargando = false;
  refrescarResultadosFac();
}

// ---- anticipos (03/12/2026): sin factura (del más viejo al más nuevo, con total) o ya vinculados.
function htmlFacAnticipos() {
  const f = estadoFac();
  const a = f.ants || (f.ants = { vinculados: false, res: null, cargando: false, error: '' });
  if (!a.res && !a.cargando && !a.error) setTimeout(cargarAnticiposFac, 0);
  let h = '<div class="filtros">' + [[false, 'Sin factura'], [true, 'Vinculados']].map(([v, t]) =>
    '<button class="chip-filtro' + (a.vinculados === v ? ' activo' : '') + '" data-a="fac" data-x="antFiltro" data-v="' + v + '">' + t + '</button>').join('') + '</div>';
  if (a.error) return h + '<p class="vacio">⚠️ ' + esc(a.error) + '</p><button class="btn sec" data-a="fac" data-x="antReintentar">Reintentar</button>';
  if (!a.res) return h + espera('Buscando anticipos…');
  const filas = a.res.filas || [];
  if (!filas.length) return h + '<p class="vacio">' + (a.vinculados ? 'No hay anticipos vinculados.' : 'No hay anticipos esperando factura.') + '</p>';
  const totales = Object.keys(a.res.totales || {}).map((m) => fmtMonto(a.res.totales[m], m) + ' ' + esc(m));
  if (!a.vinculados) h += '<div class="aviso">💸 ' + filas.length + (filas.length === 1 ? ' anticipo espera' : ' anticipos esperan') + ' factura' +
    (totales.length ? ': <b>' + totales.join(' + ') + '</b>' : '') + '. Se vinculan al cargar la factura del proveedor, o desde el detalle de la factura.</div>';
  h += filas.map((x) => {
    const espera = x.dias === null ? '' : x.dias <= 0 ? 'hoy' : 'hace ' + x.dias + (x.dias === 1 ? ' día' : ' días');
    const chip = a.vinculados ? '' : '<span class="chip ' + (x.dias > 30 ? 'naranja' : 'azul') + '">Espera factura ' + espera + '</span>';
    const facts = (x.facturas || []).map((v) => '<button class="btn sec chico" data-a="fac" data-x="abrir" data-id="' + esc(v.id) + '">🧾 ' + esc(v.numero) + '</button>').join(' ');
    return '<div class="mov factura"><span class="cuerpo"><b>' + esc(x.proveedor || '(sin proveedor)') + '</b><small>' + esc(x.fecha) +
      (x.motivo ? ' · ' + esc(x.motivo) : '') + ' · ' + esc(String(x.usuario || '').split(' ')[0]) + '</small>' +
      '<span class="ant-extra">' + chip + (facts ? '<small>Vinculado a:</small>' + facts : '') +
      (x.archivoId ? '<button class="btn sec chico" data-a="fac" data-x="bajarArchivo" data-id="' + esc(x.archivoId) + '" data-n="' + esc((x.proveedor || 'anticipo') + ' - anticipo') + '">📥 Comprobante</button>' : '') +
      '</span></span><span class="num">' + fmtMonto(x.monto, x.moneda) + '<br><small style="font-weight:600;color:var(--gris)">' + esc(x.moneda) + '</small></span></div>';
  }).join('');
  return h;
}

async function cargarAnticiposFac() {
  const a = estadoFac().ants;
  a.cargando = true; a.error = '';
  try { a.res = await za('listarAnticipos', ['__PIN__', { vinculados: a.vinculados }], true); }
  catch (e) { a.error = e.message; a.res = null; }
  a.cargando = false;
  if (ui.pantalla === 'facturas' && estadoFac().vista === 'lista') render();
}

// ---- elegir qué cargar
function htmlFacTipo() {
  return '<h3 style="margin:0 0 10px">Carga de comprobantes</h3>' +
    '<input type="file" id="fac-elegir" accept="image/*,application/pdf" hidden>' +
    '<div class="opciones-grandes">' +
    '<button class="modulo" data-a="fac" data-x="elegir" data-v="carga"><span class="ico">🧾</span><span><b>Factura</b><small>Sacale una foto o elegí el archivo: la lee Gemini y revisás los datos</small></span></button>' +
    '<button class="modulo" data-a="fac" data-x="elegir" data-v="anticipo"><span class="ico">💸</span><span><b>Anticipo a proveedor</b><small>Foto o archivo del comprobante del adelanto</small></span></button>' +
    '<button class="modulo" data-a="fac" data-x="ir" data-v="pagoSF"><span class="ico">💵</span><span><b>Pago sin factura</b><small>Gastos que nunca van a tener factura</small></span></button></div>';
}

// ---- cargar factura (Gemini)
function htmlFacCarga() {
  const f = estadoFac();
  if (f.leyendo) {
    return (f.leyendo.vista ? '<img class="vista-factura" src="' + f.leyendo.vista + '" alt="">' : '') +
      espera('Subiendo y leyendo la factura…', '<br><small>Puede tardar unos segundos.</small>');
  }
  return '<div class="aviso">Sacale una foto a la factura o elegí la foto/PDF. Gemini lee los datos y después los revisás antes de guardar.</div>' +
    htmlElegirArchivo('factura', 'Elegir foto o PDF');
}

async function leerFacturaElegida(file) {
  const f = estadoFac();
  f.leyendo = { vista: /^image\//.test(file.type) ? URL.createObjectURL(file) : '' };
  render();
  let r;
  try {
    const a = await prepararArchivo(file);
    r = await za('procesarFactura', [a.base64, a.tipo, a.nombre, '__PIN__']);
  } catch (e) {
    f.leyendo = null; f.archivos = {};
    render();
    cartel({ icono: '⚠️', titulo: 'No se pudo leer la factura', html: '<p>' + esc(e.message) + '</p>', si: 'Entendido', no: '' });
    return;
  }
  f.leyendo = null;
  f.archivos = {};
  render();
  const descartar = () => { za('descartarArchivo', [r.archivoId, '__PIN__']).catch(() => {}); toast('Carga descartada'); };
  // Mismos avisos que ZehirutApp, de a uno.
  // Solo facturas: un recibo (u otro documento) no se carga, salvo los de peaje. El archivo ya lo
  // borró el servidor.
  if (r.noEsFactura) {
    const doc = r.documentoDetectado || 'Otro';
    await cartel({ icono: '🚫', titulo: 'Esto no es una factura',
      si: 'Entendido', no: '',
      html: (doc !== 'Otro' ? '<p>Se leyó como: <b>' + esc(doc) + '</b>.</p>' : '') + '<p>Acá solo se cargan facturas (los recibos se aceptan únicamente para peajes). No se guardó nada.</p>' +
        (doc === 'Recibo' ? '<p>Si es el recibo de una factura ya cargada, agregalo desde el detalle de esa factura (Ver facturas).</p>' : '') +
        '<p>Sacale una foto a la factura y cargala de nuevo.</p>' });
    return;
  }
  if (!r.clienteCoincide) {
    const ok = await cartel({ icono: '⚠️', titulo: 'Esta factura no parece ser de Zehirut S.A.', si: 'Sí, es de Zehirut', no: 'No, descartar',
      html: '<p>Cliente detectado: "<b>' + esc(r.clienteDetectado) + '</b>".</p><p>Puede ser un error de lectura (por ejemplo, en facturas manuscritas).</p>' });
    if (!ok) { descartar(); return; }
  }
  if (r.duplicado && r.facturaExistente) {
    const d = r.facturaExistente;
    // Desde 06/11/2026 no se puede cargar dos veces (el N° se compara sin guiones; ver ZehirutApp).
    await cartel({ icono: '🚫', titulo: 'Esta factura ya está cargada', si: 'Entendido', no: '',
      html: '<p>N° <b>' + esc(d.numeroFactura) + '</b> de ' + esc(d.proveedor) + ', cargada el ' + esc(d.fechaCarga) + ' por ' + esc(d.usuario) + '.</p><p>No se carga de nuevo.</p>' });
    descartar();
    return;
  }
  const elegidos = [];
  if (r.anticiposPendientes && r.anticiposPendientes.length) {
    const promesa = cartel({ icono: '💸', titulo: 'Este proveedor tiene anticipos', si: 'Continuar', no: '',
      html: '<p>Tildá los que correspondan a esta factura (podés no tildar ninguno).</p>' + r.anticiposPendientes.map((a) =>
        '<label class="check-linea"><input type="checkbox" value="' + esc(a.id) + '"><span>' + fmtMonto(a.monto, a.moneda) + ' ' + esc(a.moneda) + ' — ' +
        esc(a.motivo || '(sin motivo)') + ' · cargado el ' + esc(a.fechaCarga) + (a.facturasVinculadas ? ' (ya vinculado a ' + a.facturasVinculadas + ')' : '') + '</span></label>').join('') });
    document.querySelectorAll('#modal .check-linea input').forEach((c) => c.addEventListener('change', () => {
      const i = elegidos.indexOf(c.value);
      if (c.checked && i === -1) elegidos.push(c.value); else if (!c.checked && i !== -1) elegidos.splice(i, 1);
    }));
    await promesa;
  }
  const d = r.datos || {};
  const moneda = monedaNormal(d.moneda);
  f.form = {
    modo: 'nueva', archivoUrl: r.archivoUrl, archivoId: r.archivoId, anticipos: elegidos,
    unidadNegocio: '', bienUso: '', formaPago: '', detalle: d.detalle || '',
    tipoComprobante: d.tipo_comprobante === 'Factura Crédito' ? 'Factura Crédito' : 'Factura Contado', diasCredito: d.dias_credito || '30 días',
    fecha: d.fecha_factura || '', numeroFactura: d.numero_factura || '', proveedor: d.proveedor || '', ruc: d.ruc || '',
    electronico: d.electronico || 'No', timbrado: d.timbrado || '', vtoTimbrado: d.vto_timbrado || '',
    moneda, monto: fmtMonto(d.monto, moneda), iva5: fmtMonto(d.iva5, moneda), iva10: fmtMonto(d.iva10, moneda), items: d.items || [],
    avisos: d.avisos || [],   // lo que el servidor corrigió solo de lo leído (año de la fecha, proveedor ya conocido)
  };
  f.vista = 'form';
  render();
  window.scrollTo(0, 0);
}

function descartarCargaFac() {
  const f = estadoFac();
  // El servidor no borra la foto de una factura ya guardada: avisa que la factura sí quedó (07/12/2026).
  if (f.form && f.form.modo === 'nueva' && f.form.archivoId) {
    za('descartarArchivo', [f.form.archivoId, '__PIN__']).then((r) => {
      if (r && r.conservado) toast('Esa factura ya estaba guardada (N° ' + r.numeroFactura + '): no se borró nada', 5000);
    }).catch(() => {});
  }
  f.form = null;
  f.vista = f.raiz;
  render();
  toast('Carga descartada');
}

// ---- formulario (nueva o corregir)
const opcion = (valor, texto, elegido) => '<option value="' + esc(valor) + '"' + (valor === elegido ? ' selected' : '') + '>' + esc(texto) + '</option>';

function htmlFacForm() {
  const x = estadoFac().form;
  const credito = x.tipoComprobante === 'Factura Crédito';
  const campo = (id, label, valor, extra) => '<div class="campo"><label for="ff-' + id + '">' + label + '</label><input class="txt" id="ff-' + id + '" value="' + esc(valor) + '"' + (extra || '') + '></div>';
  let h = x.modo === 'nueva' && x.anticipos.length ? '<div class="aviso">💸 Se van a vincular ' + x.anticipos.length + ' anticipo(s) a esta factura.</div>' : '';
  if (x.modo === 'nueva') (x.avisos || []).forEach((t) => { h += '<div class="aviso">⚠️ ' + esc(t) + '</div>'; });
  h += '<div class="tarjeta"><h3 class="subt">Datos contables</h3>' +
    '<div class="campo"><label for="ff-unidadNegocio">Unidad de negocio</label><select class="txt" id="ff-unidadNegocio">' + opcion('', 'Elegí…', x.unidadNegocio) +
    UNIDADES_NEGOCIO.map((u) => opcion(u, u, x.unidadNegocio)).join('') + '</select></div>' +
    '<div class="campo"><label for="ff-bienUso">Bien de uso</label><select class="txt" id="ff-bienUso">' + opcion('', 'No aplica', x.bienUso) +
    BIENES_USO.map(([c, n]) => opcion(c, n, x.bienUso)).join('') + '</select></div>' +
    '<div class="campo"><label for="ff-formaPago">Forma de pago</label>' + (credito ? '<input class="txt" value="Crédito" disabled>' :
      '<select class="txt" id="ff-formaPago">' + opcion('', 'Elegí…', x.formaPago) + FORMAS_PAGO_BASE.map((p) => opcion(p, p, x.formaPago)).join('') + '</select>') + '</div>' +
    campo('detalle', 'Detalle <small>(resumen corto)</small>', x.detalle, ' placeholder="Ej: Desayuno, Peaje, Repuestos"') + '</div>';
  h += '<div class="tarjeta"><h3 class="subt">Datos de la factura</h3>' +
    '<div class="campo"><div class="segmento">' + ['Factura Contado', 'Factura Crédito'].map((t) =>
      '<button class="neutro' + (x.tipoComprobante === t ? ' activo' : '') + '" data-a="fac" data-x="tipoComp" data-v="' + t + '">' + t.replace('Factura ', '') + '</button>').join('') + '</div></div>' +
    (credito ? campo('diasCredito', 'Días de crédito', x.diasCredito) : '') +
    campo('fecha', 'Fecha de la factura', x.fecha, ' placeholder="DD/MM/AAAA" inputmode="numeric"') +
    campo('numeroFactura', 'N° de factura', x.numeroFactura) + campo('proveedor', 'Proveedor', x.proveedor) + campo('ruc', 'RUC proveedor', x.ruc) +
    '<div class="campo"><label for="ff-monto">Monto</label><div class="fila-monto"><select class="txt" id="ff-moneda">' +
    ['PYG', 'USD', 'OTRA'].map((m) => opcion(m, m, x.moneda)).join('') + '</select><input class="txt" id="ff-monto" inputmode="decimal" value="' + esc(x.monto) + '"></div></div>';
  if (x.modo === 'editar') {
    h += '<div class="fila2">' + campo('iva5', 'IVA 5%', x.iva5, ' inputmode="decimal"') + campo('iva10', 'IVA 10%', x.iva10, ' inputmode="decimal"') + '</div>' +
      '<div class="fila2">' + campo('timbrado', 'Timbrado', x.timbrado) + campo('vtoTimbrado', 'Vto. timbrado', x.vtoTimbrado) + '</div>';
  }
  h += '</div>';
  if (x.modo === 'editar') {
    h += '<div class="tarjeta"><h3 class="subt">Ítems</h3>' + (x.items || []).map((it, i) =>
      '<div class="item-edit"><input class="txt" data-item="' + i + '" data-k="descripcion" value="' + esc(it.descripcion) + '" placeholder="Descripción">' +
      '<div class="fila4"><input class="txt" data-item="' + i + '" data-k="cantidad" value="' + esc(it.cantidad) + '" placeholder="Cant.">' +
      '<input class="txt" data-item="' + i + '" data-k="precioUnitario" value="' + esc(fmtMonto(it.precioUnitario, x.moneda)) + '" placeholder="P. unit.">' +
      '<input class="txt" data-item="' + i + '" data-k="subtotal" value="' + esc(fmtMonto(it.subtotal, x.moneda)) + '" placeholder="Subtotal">' +
      '<input class="txt" data-item="' + i + '" data-k="iva" value="' + esc(fmtMonto(it.iva, x.moneda)) + '" placeholder="IVA"></div>' +
      '<button class="btn sec chico rojo-txt" data-a="fac" data-x="quitarItem" data-i="' + i + '">✕ Quitar</button></div>').join('') +
      '<button class="btn sec chico" data-a="fac" data-x="agregarItem">+ Agregar ítem</button></div>';
  }
  h += '<div class="acciones"><button class="btn" data-a="fac" data-x="guardarForm"' + (x.guardando ? ' disabled' : '') + '>' +
    (x.guardando ? rueda() + 'Guardando…' : x.modo === 'editar' ? 'Guardar cambios' : 'Confirmar y guardar') + '</button>' +
    '<button class="btn sec" data-a="fac" data-x="cancelarForm">Cancelar</button></div>';
  return h;
}

function leerFormFac() {
  const x = estadoFac().form;
  if (!x) return;
  ['unidadNegocio', 'bienUso', 'formaPago', 'detalle', 'diasCredito', 'fecha', 'numeroFactura', 'proveedor', 'ruc', 'moneda', 'monto',
    'iva5', 'iva10', 'timbrado', 'vtoTimbrado'].forEach((k) => { const el = $('#ff-' + k); if (el) x[k] = el.value; });
  document.querySelectorAll('[data-item]').forEach((el) => {
    const it = x.items[Number(el.dataset.item)];
    if (!it) return;
    it[el.dataset.k] = /precioUnitario|subtotal|iva/.test(el.dataset.k) ? montoParaGuardar(el.value) : el.value;
  });
}

async function guardarFormFac() {
  leerFormFac();
  const f = estadoFac();
  const x = f.form;
  const credito = x.tipoComprobante === 'Factura Crédito';
  if (x.modo === 'nueva' && !x.unidadNegocio) { toast('Elegí la Unidad de negocio.', 3000); return; }
  if (x.modo === 'nueva' && !credito && !x.formaPago) { toast('Elegí la Forma de pago.', 3000); return; }
  if (!x.numeroFactura.trim() || !x.proveedor.trim()) { toast('N° de factura y Proveedor son obligatorios.', 3000); return; }
  // 03/12/2026: una fecha a futuro o de hace más de 3 meses casi siempre es un año mal leído.
  const diasFecha = diasHastaFac(x.fecha.trim());
  if (x.modo === 'nueva' && diasFecha !== null && (diasFecha > 7 || diasFecha < -90)) {
    const ok = await cartel({ icono: '📅', titulo: '¿La fecha es correcta?', si: 'Sí, es correcta', no: 'Corregir',
      html: '<p>La factura tiene fecha <b>' + esc(x.fecha.trim()) + '</b> (' + (diasFecha > 0 ? 'dentro de ' + diasFecha + ' días' : 'hace ' + (-diasFecha) + ' días') +
        ').</p><p>Fijate el año en la factura.</p>' });
    if (!ok) { const el = $('#ff-fecha'); if (el) el.focus(); return; }
  }
  const d = {
    unidadNegocio: x.unidadNegocio, bienUso: x.bienUso, formaPago: credito ? 'Crédito' : x.formaPago, detalle: x.detalle.trim(),
    tipoComprobante: x.tipoComprobante, diasCredito: x.diasCredito, fecha: x.fecha.trim(), numeroFactura: x.numeroFactura.trim(),
    proveedor: x.proveedor.trim(), ruc: x.ruc.trim(), electronico: x.electronico, timbrado: x.timbrado, vtoTimbrado: x.vtoTimbrado,
    moneda: x.moneda, monto: montoParaGuardar(x.monto), iva5: montoParaGuardar(x.iva5), iva10: montoParaGuardar(x.iva10), items: x.items || [],
  };
  x.guardando = true;
  render();
  try {
    if (x.modo === 'editar') {
      await za('actualizarFactura', ['__PIN__', x.id, d]);
      toast('✓ Factura corregida');
      if (zaStock && !zaStock.error) sincronizar();
      f.form = null;
      await abrirDetalleFac(x.id);
    } else {
      d.archivoUrl = x.archivoUrl;
      d.anticiposVinculados = x.anticipos;
      await za('guardarFactura', [d, '__PIN__']);
      const st = zaStock;
      toast('✓ Factura guardada', 3000);
      f.form = null;
      f.lista = null;
      f.vista = f.raiz;
      render();
      window.scrollTo(0, 0);
      if (st) avisoStockFac(st);
    }
  } catch (e) {
    // Con mala señal el servidor puede haberla guardado aunque la respuesta no llegó (07/12/2026: así quedaron
    // facturas sin foto al tocar Cancelar después). Antes de decir que no se guardó, se pregunta.
    if (x.modo !== 'editar' && x.archivoId) {
      let ya = null;
      try { ya = await za('buscarFacturaPorArchivo', ['__PIN__', x.archivoId], true, 30000); } catch (e2) { ya = undefined; }
      if (ya) {
        toast('✓ La factura ya había quedado guardada', 4000);
        f.form = null; f.lista = null; f.vista = f.raiz;
        render(); window.scrollTo(0, 0);
        return;
      }
      if (ya === undefined) x.sinConfirmar = true;   // no se pudo comprobar: Cancelar no borra la foto
    }
    x.guardando = false;
    render();
    cartel({ icono: '⚠️', titulo: 'No se pudo guardar', html: '<p>' + esc(e.message) + '</p>' +
      (x.sinConfirmar ? '<p>No se pudo comprobar si quedó guardada. Volvé a tocar Guardar cuando tengas señal: si ya estaba, te avisa.</p>' : ''),
      si: 'Entendido', no: '' });
  }
}

// ---- facturas a pagar (las "Factura Crédito" con su vencimiento; ver Pagos.js de ZehirutApp)
function estadoPag() {
  const f = estadoFac();
  if (!f.pag) f.pag = { pagadas: false, res: null, cargando: false, error: '', abiertos: {}, cerrados: {}, sel: {} };
  return f.pag;
}

/** Días de hoy a una fecha DD/MM/AAAA (negativo = ya pasó), o null. */
function diasHastaFac(ddmm) {
  const m = String(ddmm || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const h = hoyISO().split('-').map(Number);
  return Math.round((Date.UTC(+m[3], +m[2] - 1, +m[1]) - Date.UTC(h[0], h[1] - 1, h[2])) / 86400000);
}

/** "Vence en 3 días", "Vencida hace 2 días"... y el color del chip. */
function estadoVenc(dias) {
  if (dias === null || dias === undefined) return ['Sin vencimiento', 'pend'];
  if (dias < 0) return ['Vencida hace ' + (-dias) + (dias === -1 ? ' día' : ' días'), 'alerta'];
  if (dias === 0) return ['Vence hoy', 'alerta'];
  if (dias === 1) return ['Vence mañana', 'naranja'];
  return ['Vence en ' + dias + ' días', dias <= 7 ? 'naranja' : 'azul'];
}

function htmlFacPagos() {
  const g = estadoPag();
  if (!g.res && !g.cargando && !g.error) setTimeout(cargarPagosFac, 0);
  let h = '<div class="filtros">' + [[false, 'Pendientes'], [true, 'Pagadas']].map(([v, t]) =>
    '<button class="chip-filtro' + (g.pagadas === v ? ' activo' : '') + '" data-a="fac" data-x="pagFiltro" data-v="' + v + '">' + t + '</button>').join('') + '</div>';
  if (g.error) return h + '<p class="vacio">⚠️ ' + esc(g.error) + '</p>';
  if (!g.res) return h + espera('Cargando…');
  const filas = g.res.filas;
  if (!filas.length) return h + '<p class="vacio">' + (g.pagadas ? 'Todavía no hay facturas marcadas como pagadas.' : 'No hay facturas a crédito pendientes de pago. 🎉') + '</p>';
  // Una línea por proveedor (con su total); tocándola se despliegan sus facturas.
  const provs = agruparPorProveedor(filas, g.pagadas);
  const totales = sumarPorMoneda(filas);
  h += '<div class="tarjeta"><b>' + (g.pagadas ? 'Total pagado' : 'Total a pagar') + '</b> <small>(' + provs.length + (provs.length === 1 ? ' proveedor · ' : ' proveedores · ') +
    filas.length + (filas.length === 1 ? ' factura' : ' facturas') + ')</small>' +
    Object.keys(totales).map((m) => '<div class="monto-grande">' + fmtMonto(totales[m], m) + ' <small>' + esc(m) + '</small></div>').join('') + '</div>';
  if (!g.pagadas && g.res.puedeMarcar) h += '<p class="ayuda-sel">Tildá las facturas que pagaste (o el proveedor entero) y tocá <b>✓ Marcar pagadas</b> abajo.</p>';
  h += provs.map((p) => htmlProveedorPago(p, g)).join('');
  const elegidas = filas.filter((x) => g.sel[x.id]);
  if (!g.pagadas && elegidas.length) {
    const t = sumarPorMoneda(elegidas);
    h += '<div class="barra-sel"><div><b>' + elegidas.length + (elegidas.length === 1 ? ' factura' : ' facturas') + '</b><br><small>' +
      Object.keys(t).map((m) => fmtMonto(t[m], m) + ' ' + esc(m)).join(' · ') + '</small></div>' +
      '<button class="btn sec chico" data-a="fac" data-x="pagSelLimpiar">Quitar</button>' +
      '<button class="btn chico" data-a="fac" data-x="pagSelMarcar">✓ Marcar pagadas</button></div>';
  }
  if (g.pagadas && g.res.total > filas.length) h += '<p class="vacio">Se muestran las últimas ' + filas.length + ' de ' + g.res.total + ' pagadas.</p>';
  return h;
}

/** Total por moneda (guaraníes y dólares no se suman entre sí). */
function sumarPorMoneda(filas) {
  const t = {};
  filas.forEach((x) => { const m = monedaNormal(x.moneda); t[m] = (t[m] || 0) + (parseFloat(x.monto) || 0); });
  return t;
}

/** Facturas agrupadas por proveedor (mismo RUC o, sin RUC, mismo nombre). Pendientes: primero el que tiene algo
 *  vencido, después el que vence antes. Pagadas: el pagado más recientemente primero. */
function agruparPorProveedor(filas, pagadas) {
  const clave = (x) => String(x.ruc || '').replace(/\D/g, '') ||
    String(x.proveedor || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  const mapa = {};
  filas.forEach((x) => {
    const k = clave(x) || '(sin proveedor)';
    (mapa[k] = mapa[k] || { clave: k, nombre: x.proveedor || '(sin proveedor)', filas: [] }).filas.push(x);
  });
  const lista = Object.values(mapa);
  if (pagadas) {
    const orden = (f) => { const p = String(f || '').split('/'); return p.length === 3 ? +p[2] * 10000 + +p[1] * 100 + +p[0] : 0; };
    lista.forEach((p) => { p.filas.sort((a, b) => orden(b.fechaPago) - orden(a.fechaPago)); p.ultimo = p.filas[0].fechaPago; p.orden = orden(p.ultimo); });
    return lista.sort((a, b) => b.orden - a.orden);
  }
  const dias = (x) => (x.dias === null || x.dias === undefined ? 1e9 : x.dias);
  lista.forEach((p) => { p.filas.sort((a, b) => dias(a) - dias(b)); p.min = dias(p.filas[0]); });
  return lista.sort((a, b) => a.min - b.min);
}

function htmlProveedorPago(p, g) {
  // Pendientes: abiertos salvo que se cierren (para tildar sin entrar a nada). Pagadas: cerrados salvo que se abran.
  const abierto = g.pagadas ? !!g.abiertos[p.clave] : !g.cerrados[p.clave];
  const conCasilla = !g.pagadas && g.res.puedeMarcar;
  const tot = sumarPorMoneda(p.filas);
  const n = p.filas.length;
  let aviso;
  if (g.pagadas) aviso = ['Último pago ' + (p.ultimo || '—'), 'verde'];
  else {
    const vencidas = p.filas.filter((x) => x.dias !== null && x.dias < 0);
    if (vencidas.length) aviso = [vencidas.length + (vencidas.length === 1 ? ' vencida' : ' vencidas') + ' · hace ' + (-vencidas[0].dias) + (vencidas[0].dias === -1 ? ' día' : ' días'), 'alerta'];
    else {
      const x = p.filas[0];
      const [txt, cls] = estadoVenc(x.dias);
      aviso = [(x.vencimiento ? 'Próximo pago ' + x.vencimiento.slice(0, 5) + ' · ' : '') + txt.replace(/^Vence /, ''), cls];
    }
  }
  let h = '<button class="mov factura prov-pago' + (abierto ? ' abierto' : '') + '" data-a="fac" data-x="pagProv" data-k="' + esc(p.clave) + '">' +
    '<span class="cuerpo"><b>' + (abierto ? '▾ ' : '▸ ') + esc(p.nombre) + '</b><small>' + n + (n === 1 ? ' factura' : ' facturas') + '</small>' +
    '<small style="display:block;margin-top:4px"><span class="chip ' + aviso[1] + '">' + esc(aviso[0]) + '</span></small></span>' +
    '<span class="num">' + Object.keys(tot).map((m) => fmtMonto(tot[m], m) + '<br><small style="font-weight:600;color:var(--gris)">' + esc(m) + '</small>').join('<br>') + '</span></button>';
  // Casilla del proveedor: tilda o destilda todas sus facturas pendientes.
  if (conCasilla) {
    const todas = p.filas.every((x) => g.sel[x.id]);
    h = '<div class="fila-check"><label class="check-fac" aria-label="Elegir todas las facturas de este proveedor"><input type="checkbox" data-selgrupo="' +
      esc(p.filas.map((x) => x.id).join(',')) + '"' + (todas ? ' checked' : '') + '></label>' + h + '</div>';
  }
  if (!abierto) return h;
  const factura = (x) => (conCasilla ? '<div class="fila-check"><label class="check-fac" aria-label="Elegir para marcar pagada"><input type="checkbox" data-selpago="' +
    esc(x.id) + '"' + (g.sel[x.id] ? ' checked' : '') + '></label>' + botonFactura(x) + '</div>' : botonFactura(x));
  const botonFactura = (x) => {
    const [txt, cls] = g.pagadas ? ['Pagada' + (x.fechaPago ? ' el ' + x.fechaPago : '') + (x.pagadaCon ? ' · ' + x.pagadaCon : ''), 'verde'] : estadoVenc(x.dias);
    return '<button class="mov factura sub" data-a="fac" data-x="abrir" data-id="' + esc(x.id) + '"><span class="cuerpo"><b>' + esc(x.numeroFactura || '(sin número)') +
      '</b><small>' + esc(x.fecha) + ' · vence ' + esc(x.vencimiento || '—') + ' · ' + esc(String(x.usuario || '').split(' ')[0]) + '</small>' +
      (x.detalle ? '<small style="display:block">' + esc(x.detalle) + '</small>' : '') +
      '<small style="display:block;margin-top:4px"><span class="chip ' + cls + '">' + esc(txt) + '</span></small></span>' +
      '<span class="num">' + fmtMonto(x.monto, x.moneda) + '<br><small style="font-weight:600;color:var(--gris)">' + esc(x.moneda) + '</small></span></button>';
  };
  // Crédito por mes (Chaco Poty): las pendientes se ven por fecha de pago, con lo que hay que pagar ese día.
  if (!g.pagadas && p.filas[0].creditoPorMes) {
    const porFecha = [];
    p.filas.forEach((x) => {
      let gr = porFecha.find((q) => q.venc === x.vencimiento);
      if (!gr) porFecha.push(gr = { venc: x.vencimiento, filas: [] });
      gr.filas.push(x);
    });
    return h + '<div class="prov-facturas">' + porFecha.map((q) => {
      const t = sumarPorMoneda(q.filas);
      const todas = q.filas.every((x) => g.sel[x.id]);
      return '<div class="pago-fecha"><span>' + (conCasilla ? '<label class="check-grupo"><input type="checkbox" data-selgrupo="' + esc(q.filas.map((x) => x.id).join(',')) + '"' +
        (todas ? ' checked' : '') + '> </label>' : '') + 'Pago del ' + esc(q.venc || '—') + '</span><span>' + Object.keys(t).map((m) => fmtMonto(t[m], m) + ' ' + esc(m)).join(' · ') + '</span></div>' +
        q.filas.map(factura).join('');
    }).join('') + '</div>';
  }
  return h + '<div class="prov-facturas">' + p.filas.map(factura).join('') + '</div>';
}

async function cargarPagosFac() {
  const g = estadoPag();
  g.cargando = true;
  g.error = '';
  try {
    g.res = await za('listarFacturasAPagar', ['__PIN__', { pagadas: g.pagadas }], true);
  } catch (e) {
    g.error = e.message;
  } finally {
    g.cargando = false;
    if (ui.pantalla === 'facturas' && estadoFac().vista === 'pagos') render();
  }
}

/** Formulario para marcar pagada la factura abierta: fecha de pago y con qué se pagó. */
function htmlFacPagar() {
  const f = estadoFac();
  const m = f.marca || (f.marca = { fecha: hoyISO(), forma: '' });
  let cab;
  if (m.ids) {
    const t = sumarPorMoneda(m.facturas);
    cab = '<div class="tarjeta"><b>' + m.facturas.length + ' facturas</b>' + m.facturas.map((x) => '<div class="item-det"><div>' + esc(x.proveedor) + '<br><small>N° ' +
      esc(x.numeroFactura) + ' · vence ' + esc(x.vencimiento || '—') + '</small></div><div>' + fmtMonto(x.monto, x.moneda) + ' <small>' + esc(x.moneda) + '</small></div></div>').join('') +
      Object.keys(t).map((k) => '<div class="monto-grande">' + fmtMonto(t[k], k) + ' <small>' + esc(k) + '</small></div>').join('') + '</div>';
  } else {
    const x = f.det && f.det.factura;
    if (!x) return espera('Cargando…');
    cab = '<div class="tarjeta"><b>' + esc(x.proveedor) + '</b><br><small>N° ' + esc(x.numeroFactura) + ' · vence ' + esc(x.vencimiento || '—') + '</small>' +
      '<div class="monto-grande">' + fmtMonto(x.monto, x.moneda) + ' <small>' + esc(x.moneda) + '</small></div></div>';
  }
  return cab +
    '<div class="campo"><label for="fpag-fecha">Fecha de pago</label><input class="txt" type="date" id="fpag-fecha" value="' + esc(m.fecha) + '" max="' + hoyISO() + '"></div>' +
    '<div class="campo"><span class="etq">¿Cómo se pagó?</span><div class="opciones">' + FORMAS_PAGO_PAGOS.map((v) =>
      '<button class="' + (m.forma === v ? 'activo' : '') + '" data-a="fac" data-x="pagForma" data-v="' + esc(v) + '">' + esc(v) + '</button>').join('') + '</div></div>' +
    '<button class="btn" data-a="fac" data-x="pagGuardar"' + (m.guardando ? ' disabled' : '') + '>' + (m.guardando ? rueda() + 'Guardando…' : m.ids ? '✓ Marcar pagadas las ' + m.ids.length : '✓ Marcar pagada') + '</button>';
}

async function guardarPagoFac(pagada) {
  const f = estadoFac();
  const m = f.marca || {};
  if (pagada) {
    m.fecha = ($('#fpag-fecha') || {}).value || m.fecha;
    if (!m.fecha) { toast('Elegí la fecha de pago.', 3000); return; }
    if (!m.forma) { toast('Elegí cómo se pagó.', 3000); return; }
    m.guardando = true; render();
  }
  try {
    const datosPago = { pagada, fecha: pagada ? isoADdmm(m.fecha) : '', formaPago: pagada ? m.forma : '' };
    if (m.ids) {
      await za('marcarFacturasPagadas', ['__PIN__', m.ids, datosPago]);
      toast('✓ ' + m.ids.length + ' facturas marcadas como pagadas', 3000);
      f.marca = null;
      const g = estadoPag(); g.res = null; g.sel = {};
      f.vista = 'pagos'; render(); window.scrollTo(0, 0);
      return;
    }
    await za('marcarFacturaPagada', ['__PIN__', f.detId, datosPago]);
    toast(pagada ? '✓ Factura marcada como pagada' : 'Factura desmarcada: vuelve a pendientes', 3000);
    f.marca = null;
    if (f.pag) f.pag.res = null;   // la lista se vuelve a pedir al volver
    await abrirDetalleFac(f.detId);
  } catch (e) {
    m.guardando = false; render();
    cartel({ icono: '⚠️', titulo: 'No se pudo guardar', html: '<p>' + esc(e.message) + '</p>', si: 'Entendido', no: '' });
  }
}

// ---- detalle
async function abrirDetalleFac(id) {
  const f = estadoFac();
  f.vista = 'detalle';
  f.det = null;
  f.detId = id;
  render();
  window.scrollTo(0, 0);
  try {
    f.det = await za('obtenerDetalleFactura', ['__PIN__', id], true, 60000);
  } catch (e) {
    f.det = { error: e.message };
  }
  if (ui.pantalla === 'facturas' && f.vista === 'detalle') { render(); bajarAItemsFac(); }
}

function htmlFacDetalle() {
  const f = estadoFac();
  const p = zaP();
  if (!f.det) return espera('Cargando…');
  if (f.det.error) return '<p class="vacio">⚠️ ' + esc(f.det.error) + '</p>';
  const x = f.det.factura;
  f.copiables = [];
  const fila = (etq, valor) => {
    if (valor === '' || valor == null) return '';
    f.copiables.push(etq + ': ' + valor);
    return '<tr><td>' + esc(etq) + '</td><td>' + esc(valor) + '</td><td><button class="copiar" data-a="fac" data-x="copiar" data-i="' + (f.copiables.length - 1) + '" aria-label="Copiar">📋</button></td></tr>';
  };
  const bien = (BIENES_USO.find((b) => b[0] === x.bienUso) || [x.bienUso, x.bienUso])[1];
  let h = '<div class="tarjeta' + (x.cargadoAlbor ? ' albor' : '') + '"><div class="cab-factura"><div><b>' + esc(x.proveedor) + '</b><br><small>N° ' + esc(x.numeroFactura) + ' · ' + esc(x.fecha) + '</small></div>' +
    '<div class="monto-grande">' + fmtMonto(x.monto, x.moneda) + ' <small>' + esc(x.moneda) + '</small></div></div>' +
    '<label class="check-linea albor-check"><input type="checkbox" data-albor="1"' + (x.cargadoAlbor ? ' checked' : '') + '><span>Cargado a Albor</span></label></div>';
  if (x.tipoComprobante === 'Factura Crédito') {
    const [txt, cls] = x.pagada ? ['✓ Pagada', 'verde'] : estadoVenc(diasHastaFac(x.vencimiento));
    h += '<div class="tarjeta' + (x.pagada ? ' albor' : '') + '"><h3 class="subt">Pago</h3><p style="margin:0 0 8px">Vence el <b>' + esc(x.vencimiento || '—') + '</b> <span class="chip ' + cls + '">' + esc(txt) + '</span></p>' +
      (x.pagada ? '<p style="margin:0 0 8px">' + (x.fechaPago ? 'Pagada el <b>' + esc(x.fechaPago) + '</b>' : 'Pagada') + (x.pagadaCon ? ' con ' + esc(x.pagadaCon) : '') +
        (x.pagadaPor ? '<br><small>Marcada por ' + esc(x.pagadaPor) + '</small>' : '') + '</p>' : '') +
      (p.puedeMarcarPagos ? (x.pagada ? '<button class="btn sec chico" data-a="fac" data-x="pagDesmarcar">Desmarcar pagada</button>'
        : '<button class="btn" data-a="fac" data-x="ir" data-v="pagar">✓ Marcar pagada</button>') : '') + '</div>';
  }
  h += '<div class="tarjeta"><h3 class="subt">Datos contables</h3><table class="detalle copiable">' +
    fila('Unidad de negocio', x.unidadNegocio) + fila('Bien de uso', x.bienUso ? bien + ' (' + x.bienUso + ')' : '') + fila('Forma de pago', x.formaPago) + fila('Detalle', x.detalle || '—') + '</table>';
  h += '<h3 class="subt">Datos de la factura</h3><table class="detalle copiable">' +
    fila('Tipo de comprobante', x.tipoComprobante) + fila('Días de crédito', x.diasCredito) + fila('Vencimiento', x.vencimiento) + fila('Fecha de la factura', x.fecha) +
    fila('N° de factura', x.numeroFactura) + fila('Proveedor', x.proveedor) + fila('RUC proveedor', x.ruc) + fila('Factura electrónica', x.electronico) +
    fila('Timbrado', x.timbrado) + fila('Vto. timbrado', x.vtoTimbrado) + fila('Monto', fmtMonto(x.monto, x.moneda) + ' ' + x.moneda) +
    fila('IVA 5%', fmtMonto(x.iva5, x.moneda)) + fila('IVA 10%', fmtMonto(x.iva10, x.moneda)) + fila('Cargado por', x.usuario) + fila('Fecha de carga', x.fechaCarga) +
    '</table><button class="btn sec chico" data-a="fac" data-x="copiarTodo">📋 Copiar todos los datos</button></div>';
  const items = f.det.items || [];
  if (items.length) {
    f.itemsTexto = items.map((it) => [it.descripcion || '', it.cantidad || '', fmtMonto(it.precioUnitario, x.moneda), fmtMonto(it.subtotal, x.moneda)].join('\t'));
    const st = f.det.stock;
    h += '<div class="tarjeta" id="fac-items"><h3 class="subt">Ítems</h3>' + (st ? htmlStockCabecera(st) : '') + items.map((it, i) =>
      '<div class="item-det"><div><b>' + esc(it.descripcion || '(sin descripción)') + '</b><br><small>Cant: ' + esc(it.cantidad || '-') + ' · P. unit: ' +
      fmtMonto(it.precioUnitario, x.moneda) + ' · Subtotal: ' + fmtMonto(it.subtotal, x.moneda) + '</small>' + (st ? htmlStockItem(st, i) : '') + '</div>' +
      '<button class="copiar" data-a="fac" data-x="copiarItem" data-i="' + i + '" aria-label="Copiar">📋</button></div>').join('') +
      '<button class="btn sec chico" data-a="fac" data-x="copiarItems">📋 Copiar todos los ítems</button></div>';
  }
  const archivos = f.det.archivos || [];
  h += '<div class="tarjeta"><h3 class="subt">Archivos</h3>' +
    (f.det.faltaFoto ? '<div class="aviso rojo-fondo">⚠️ <b>Falta la foto de la factura.</b> No está en Drive: hay que volver a sacarle una foto a la factura en papel.</div>' : '') +
    (archivos.length ? archivos.map((a) =>
    '<div class="item-det"><div><b>' + esc(a.nombre) + '</b><br><small>' + a.tamanioKB + ' KB</small></div>' +
    '<button class="btn sec chico" data-a="fac" data-x="bajarArchivo" data-id="' + esc(a.id) + '" data-n="' + esc(a.nombre) + '">📥</button></div>').join('')
    : '<p class="vacio">Sin archivos.</p>');
  const docs = f.det.documentos || [];
  h += '<h3 class="subt">Comprobantes asociados</h3>' + (docs.length ? docs.map((d) =>
    '<div class="item-det"><div><b>' + esc(d.tipo) + '</b><br><small>Cargado el ' + esc(d.fechaCarga) + ' por ' + esc(d.usuario) + '</small></div></div>').join('')
    : '<p class="vacio">Sin comprobantes asociados.</p>') + '</div>';
  const acciones = [];
  if (p.puedeFacturas) {
    if (f.det.puedeCorregir !== false) acciones.push('<button class="btn" data-a="fac" data-x="editar">✏️ Corregir datos</button>');
    acciones.push('<button class="btn sec" data-a="fac" data-x="ir" data-v="comprobante">📎 Agregar comprobante (NC, transferencia, recibo)</button>',
      '<button class="btn sec" data-a="fac" data-x="ir" data-v="vincular">💸 Vincular anticipo</button>');
  }
  if (p.puedeEliminarFacturas) acciones.push('<button class="btn sec rojo-txt" data-a="fac" data-x="eliminar">🗑️ Eliminar factura</button>');
  return h + (acciones.length ? '<div class="acciones">' + acciones.join('') + '</div>' : '');
}

// ---- agregar comprobante asociado
function htmlFacComprobante() {
  const f = estadoFac();
  const c = f.comp || (f.comp = { tipo: '', otras: null, verOtras: false, elegidas: [] });
  const x = f.det && f.det.factura;
  let h = '<div class="campo"><span class="etq">¿Qué comprobante es?</span><div class="opciones">' + TIPOS_ASOCIADO.map(([v, t]) =>
    '<button class="' + (c.tipo === v ? 'activo' : '') + '" data-a="fac" data-x="compTipo" data-v="' + v + '">' + t + '</button>').join('') + '</div></div>' +
    '<div class="campo"><span class="etq">Archivo</span>' + htmlElegirArchivo('comprobante') + '</div>';
  h += '<label class="check-linea"><input type="checkbox" data-otras="1"' + (c.verOtras ? ' checked' : '') + '><span>Este comprobante paga también otras facturas de ' + esc(x ? x.proveedor : 'este proveedor') + '</span></label>';
  if (c.verOtras) {
    if (!c.otras) h += '<p class="vacio">Buscando facturas del proveedor…</p>';
    else if (!c.otras.length) h += '<p class="vacio">No hay otras facturas cargadas de este proveedor.</p>';
    else h += c.otras.map((o) => '<label class="check-linea"><input type="checkbox" data-otra="' + esc(o.id) + '"' + (c.elegidas.indexOf(String(o.id)) !== -1 ? ' checked' : '') + '><span><b>' +
      esc(o.numeroFactura || '(sin número)') + '</b> · ' + esc(o.fecha) + ' · ' + fmtMonto(o.monto, o.moneda) + ' ' + esc(o.moneda) + '</span></label>').join('');
  }
  return h + '<button class="btn" data-a="fac" data-x="guardarComp" style="margin-top:14px"' + (c.guardando ? ' disabled' : '') + '>' + (c.guardando ? rueda() + 'Subiendo…' : 'Guardar comprobante') + '</button>';
}

async function guardarCompFac() {
  const f = estadoFac();
  const c = f.comp;
  const file = f.archivos.comprobante;
  if (!c.tipo) { toast('Elegí qué comprobante es.', 3000); return; }
  if (!file) { toast('Elegí el archivo.', 3000); return; }
  c.guardando = true;
  render();
  try {
    const a = await prepararArchivo(file);
    const ids = [f.detId].concat(c.verOtras ? c.elegidas : []);
    await za('procesarComprobanteAsociado', [a.base64, a.tipo, a.nombre, ids, c.tipo, '__PIN__']);
    toast(ids.length > 1 ? '✓ Comprobante cargado en ' + ids.length + ' facturas' : '✓ Comprobante cargado', 3000);
    const d = f.det && f.det.factura;
    const ofrecerPago = c.tipo !== 'Nota de Crédito' && d && d.tipoComprobante === 'Factura Crédito' && !d.pagada && zaP().puedeMarcarPagos;
    f.comp = null;
    f.archivos = {};
    await abrirDetalleFac(f.detId);
    if (ofrecerPago && await cartel({ icono: '✓', titulo: '¿Marcar la factura como pagada?', html: '<p>Es una factura a crédito que todavía figura sin pagar.</p>', si: 'Sí, marcar pagada', no: 'Ahora no' })) {
      f.marca = { fecha: hoyISO(), forma: c.tipo === 'Comprobante de Transferencia' ? 'Transferencia Bancaria' : '' };
      f.vista = 'pagar'; render(); window.scrollTo(0, 0);
    }
  } catch (e) {
    c.guardando = false;
    render();
    cartel({ icono: '⚠️', titulo: 'No se pudo subir', html: '<p>' + esc(e.message) + '</p>', si: 'Entendido', no: '' });
  }
}

// ---- vincular anticipo a mano
function htmlFacVincular() {
  const f = estadoFac();
  const v = f.vinc || (f.vinc = { q: '', res: null });
  return '<div class="aviso">Buscá el anticipo por proveedor, motivo o RUC (mínimo 3 letras) y tocalo para vincularlo a esta factura.</div>' +
    '<input class="txt" id="fac-vinc" placeholder="Buscar anticipo…" value="' + esc(v.q) + '" autocomplete="off" style="margin-bottom:12px">' +
    (v.buscando ? espera('Buscando…') : !v.res ? '' : !v.res.length ? '<p class="vacio">Sin resultados.</p>' :
      v.res.map((a) => '<button class="mov" data-a="fac" data-x="vincular" data-id="' + esc(a.id) + '"><span class="cuerpo"><b>' + esc(a.proveedor || '(sin proveedor)') +
        '</b><small>' + esc(a.motivo || '(sin motivo)') + ' · cargado el ' + esc(a.fechaCarga) + (a.facturasVinculadas ? ' · ya vinculado a ' + a.facturasVinculadas : '') +
        '</small></span><span class="num">' + fmtMonto(a.monto, a.moneda) + '<br><small style="color:var(--gris)">' + esc(a.moneda) + '</small></span></button>').join(''));
}

let timerVinc = null;
function buscarAnticipoFac(q) {
  const v = estadoFac().vinc;
  v.q = q;
  clearTimeout(timerVinc);
  if (q.trim().length < 3) { v.res = null; return; }
  timerVinc = setTimeout(async () => {
    v.buscando = true; render();
    try { v.res = await za('buscarAnticiposPendientes', [q, '__PIN__'], true); } catch (e) { v.res = []; toast(e.message, 3000); }
    v.buscando = false;
    render();
    const i = $('#fac-vinc'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }, 400);
}

// ---- anticipo y pago sin factura
function htmlFacAnticipo() {
  const a = estadoFac().ant || (estadoFac().ant = { fecha: hoyISO(), moneda: 'PYG' });
  return '<div class="aviso">Para un adelanto pagado sin tener todavía la factura. Cuando llegue la factura, se vincula.</div>' +
    '<div class="campo"><label for="fa-proveedor">Proveedor</label><input class="txt" id="fa-proveedor" value="' + esc(a.proveedor || '') + '"></div>' +
    '<div class="campo"><label for="fa-ruc">RUC proveedor <small>(opcional, recomendado)</small></label><input class="txt" id="fa-ruc" value="' + esc(a.ruc || '') + '"></div>' +
    '<div class="campo"><label for="fa-fecha">Fecha del anticipo</label><input class="txt" type="date" id="fa-fecha" value="' + esc(a.fecha) + '" max="' + hoyISO() + '"></div>' +
    '<div class="campo"><label for="fa-monto">Monto</label><div class="fila-monto"><select class="txt" id="fa-moneda">' + ['PYG', 'USD', 'OTRA'].map((m) => opcion(m, m, a.moneda)).join('') +
    '</select><input class="txt" id="fa-monto" inputmode="decimal" value="' + esc(a.monto || '') + '"></div></div>' +
    '<div class="campo"><label for="fa-motivo">Motivo</label><input class="txt" id="fa-motivo" value="' + esc(a.motivo || '') + '" placeholder="Ej: Adelanto repuestos camioneta"></div>' +
    '<div class="campo"><span class="etq">Comprobante</span>' + htmlElegirArchivo('anticipo') + '</div>' +
    '<button class="btn" data-a="fac" data-x="guardarAnticipo"' + (a.guardando ? ' disabled' : '') + '>' + (a.guardando ? rueda() + 'Guardando…' : 'Guardar anticipo') + '</button>';
}

function htmlFacPagoSF() {
  const a = estadoFac().psf || (estadoFac().psf = { fecha: hoyISO(), moneda: 'PYG' });
  return '<div class="aviso">Para gastos que nunca van a tener factura. Se guarda con las facturas, con un N° automático "SinFC".</div>' +
    '<div class="campo"><label for="fp-proveedor">Proveedor o beneficiario</label><input class="txt" id="fp-proveedor" value="' + esc(a.proveedor || '') + '"></div>' +
    '<div class="campo"><label for="fp-fecha">Fecha</label><input class="txt" type="date" id="fp-fecha" value="' + esc(a.fecha) + '" max="' + hoyISO() + '"></div>' +
    '<div class="campo"><label for="fp-item">Ítem / descripción</label><input class="txt" id="fp-item" value="' + esc(a.item || '') + '" placeholder="Ej: Compra de repuestos varios"></div>' +
    '<div class="campo"><label for="fp-monto">Monto</label><div class="fila-monto"><select class="txt" id="fp-moneda">' + ['PYG', 'USD', 'OTRA'].map((m) => opcion(m, m, a.moneda)).join('') +
    '</select><input class="txt" id="fp-monto" inputmode="decimal" value="' + esc(a.monto || '') + '"></div></div>' +
    '<div class="campo"><label for="fp-unidad">Unidad de negocio</label><select class="txt" id="fp-unidad">' + opcion('', 'Elegí…', a.unidad || '') + UNIDADES_NEGOCIO.map((u) => opcion(u, u, a.unidad)).join('') + '</select></div>' +
    '<div class="campo"><label for="fp-forma">Forma de pago</label><select class="txt" id="fp-forma">' + opcion('', 'Elegí…', a.forma || '') + FORMAS_PAGO_BASE.map((u) => opcion(u, u, a.forma)).join('') + '</select></div>' +
    '<div class="campo"><span class="etq">Comprobante <small>(opcional)</small></span>' + htmlElegirArchivo('pagoSF') + '</div>' +
    '<button class="btn" data-a="fac" data-x="guardarPagoSF"' + (a.guardando ? ' disabled' : '') + '>' + (a.guardando ? rueda() + 'Guardando…' : 'Guardar pago sin factura') + '</button>';
}

function leerCampos(prefijo, obj, claves) {
  claves.forEach((k) => { const el = $('#' + prefijo + k); if (el) obj[k] = el.value; });
}

async function guardarAnticipoFac() {
  const f = estadoFac();
  const a = f.ant;
  leerCampos('fa-', a, ['proveedor', 'ruc', 'fecha', 'moneda', 'monto', 'motivo']);
  if (!String(a.proveedor || '').trim()) { toast('Ingresá el proveedor.', 3000); return; }
  if (!String(a.monto || '').trim()) { toast('Ingresá el monto.', 3000); return; }
  if (!f.archivos.anticipo) { toast('Elegí el comprobante.', 3000); return; }
  a.guardando = true; render();
  try {
    const x = await prepararArchivo(f.archivos.anticipo);
    await za('guardarAnticipo', [x.base64, x.tipo, x.nombre, { proveedor: a.proveedor.trim(), ruc: String(a.ruc || '').trim(), fecha: isoADdmm(a.fecha),
      moneda: a.moneda, monto: montoParaGuardar(a.monto), motivo: String(a.motivo || '').trim() }, '__PIN__']);
    toast('✓ Anticipo guardado', 3000);
    f.ant = null; f.archivos = {}; f.vista = f.raiz; f.lista = null;
    render();
  } catch (e) {
    a.guardando = false; render();
    cartel({ icono: '⚠️', titulo: 'No se pudo guardar', html: '<p>' + esc(e.message) + '</p>', si: 'Entendido', no: '' });
  }
}

async function guardarPagoSFFac() {
  const f = estadoFac();
  const a = f.psf;
  leerCampos('fp-', a, ['proveedor', 'fecha', 'item', 'moneda', 'monto']);
  a.unidad = ($('#fp-unidad') || {}).value || a.unidad;
  a.forma = ($('#fp-forma') || {}).value || a.forma;
  if (!String(a.proveedor || '').trim()) { toast('Ingresá el proveedor.', 3000); return; }
  if (!a.fecha) { toast('Ingresá la fecha.', 3000); return; }
  if (!String(a.monto || '').trim()) { toast('Ingresá el monto.', 3000); return; }
  a.guardando = true; render();
  try {
    const x = f.archivos.pagoSF ? await prepararArchivo(f.archivos.pagoSF) : { base64: '', tipo: '', nombre: '' };
    await za('guardarPagoSinFactura', [x.base64, x.tipo, x.nombre, { proveedor: a.proveedor.trim(), fecha: isoADdmm(a.fecha), item: String(a.item || '').trim(),
      moneda: a.moneda, monto: montoParaGuardar(a.monto), unidadNegocio: a.unidad || '', formaPago: a.forma || '' }, '__PIN__']);
    toast('✓ Pago sin factura guardado', 3000);
    f.psf = null; f.archivos = {}; f.vista = f.raiz; f.lista = null;
    render();
  } catch (e) {
    a.guardando = false; render();
    cartel({ icono: '⚠️', titulo: 'No se pudo guardar', html: '<p>' + esc(e.message) + '</p>', si: 'Entendido', no: '' });
  }
}

// ---- acciones (botones con data-a="fac")
async function accionFac(b) {
  const f = estadoFac();
  const x = b.dataset.x;
  if (x === 'elegir') {
    // Se abre el selector en el mismo toque (si no, el navegador lo bloquea): en el celular ofrece sacar
    // foto o elegir archivo; en la compu, el explorador. Al elegir, sigue en la pantalla que corresponde.
    const inp = $('#fac-elegir');
    inp.dataset.destino = b.dataset.v;
    inp.value = '';
    inp.click();
    return;
  }
  if (x === 'ir') {
    if (b.dataset.v === 'comprobante') f.comp = null;
    if (b.dataset.v === 'vincular') f.vinc = null;
    if (b.dataset.v === 'pagar') f.marca = null;
    f.archivos = {};
    f.vista = b.dataset.v; render(); window.scrollTo(0, 0);
    if (b.dataset.v === 'carga') setTimeout(() => { /* el usuario elige cámara o archivo */ }, 0);
    return;
  }
  if (x === 'abrir') { abrirDetalleFac(b.dataset.id); return; }
  if (x === 'lado') { f.lado = b.dataset.v; if (f.lado === 'anticipos') f.ants = null; render(); return; }
  if (x === 'antFiltro') { f.ants = { vinculados: b.dataset.v === 'true', res: null, cargando: false, error: '' }; render(); return; }
  if (x === 'antReintentar') { f.ants = null; render(); return; }
  if (x === 'mas') { if (!estadoFac().cargando) cargarListaFac(false); return; }
  if (x === 'reintentar') { cargarListaFac(true); return; }
  if (x === 'excel') {
    toast('Armando el Excel…', 15000);
    try { descargarBase64(await za('exportarFacturasExcel', ['__PIN__', { query: f.q, mes: f.mes }], true), 'Facturas.xlsx'); toast('✓ Excel descargado'); }
    catch (e) { toast('No se pudo: ' + e.message, 4000); }
    return;
  }
  if (x === 'tipoComp') { leerFormFac(); f.form.tipoComprobante = b.dataset.v; if (b.dataset.v === 'Factura Crédito' && !f.form.diasCredito) f.form.diasCredito = '30 días'; render(); return; }
  if (x === 'agregarItem') { leerFormFac(); f.form.items.push({ codigo: '', descripcion: '', cantidad: '', precioUnitario: '', subtotal: '', iva: '' }); render(); return; }
  if (x === 'quitarItem') { leerFormFac(); f.form.items.splice(Number(b.dataset.i), 1); render(); return; }
  if (x === 'guardarForm') { guardarFormFac(); return; }
  if (x === 'cancelarForm') { if (f.form && f.form.modo === 'editar') { f.form = null; f.vista = 'detalle'; render(); } else descartarCargaFac(); return; }
  if (x === 'copiar') { copiar(String(f.copiables[Number(b.dataset.i)] || '').replace(/^[^:]+: /, '')); return; }
  if (x === 'copiarTodo') { copiar(f.copiables.join('\n')); return; }
  if (x === 'copiarItem') { copiar(f.itemsTexto[Number(b.dataset.i)]); return; }
  if (x === 'copiarItems') { copiar(f.itemsTexto.join('\n')); return; }
  if (x === 'bajarArchivo') {
    toast('Bajando…', 10000);
    try { descargarBase64(await za('descargarArchivoAdjunto', ['__PIN__', b.dataset.id], true), b.dataset.n); toast('✓ Descargado'); }
    catch (e) { toast('No se pudo: ' + e.message, 4000); }
    return;
  }
  if (x === 'editar') {
    const d = f.det.factura;
    f.form = Object.assign({ modo: 'editar', id: d.id, anticipos: [] }, d, {
      moneda: monedaNormal(d.moneda), monto: fmtMonto(d.monto, d.moneda), iva5: fmtMonto(d.iva5, d.moneda), iva10: fmtMonto(d.iva10, d.moneda),
      diasCredito: d.diasCredito || '30 días', items: (f.det.items || []).map((it) => Object.assign({}, it)),
    });
    f.vista = 'form'; render(); window.scrollTo(0, 0);
    return;
  }
  if (x === 'eliminar') {
    const d = f.det.factura;
    const ok = await cartel({ icono: '🗑️', titulo: 'Eliminar factura', si: 'Eliminar', peligro: true,
      html: '<p>Se borra la factura N° <b>' + esc(d.numeroFactura) + '</b> de ' + esc(d.proveedor) + ', sus ítems, sus comprobantes asociados y su carpeta de Drive (va a la papelera).</p>' });
    if (!ok) return;
    try { await za('eliminarFactura', ['__PIN__', d.id]); toast('Factura eliminada'); f.vista = f.raiz; f.lista = null; f.pag = null; render(); if (f.raiz === 'lista') cargarListaFac(true); }
    catch (e) { toast('No se pudo: ' + e.message, 4000); }
    return;
  }
  if (x === 'compTipo') { f.comp.tipo = b.dataset.v; render(); return; }
  if (x === 'guardarComp') { guardarCompFac(); return; }
  if (x === 'vincular') {
    const ok = await cartel({ icono: '💸', titulo: 'Vincular este anticipo', html: '<p>Se vincula a la factura N° ' + esc(f.det.factura.numeroFactura) + '.</p>', si: 'Vincular' });
    if (!ok) return;
    try { await za('vincularAnticipoManual', ['__PIN__', f.detId, b.dataset.id]); toast('✓ Anticipo vinculado'); f.vinc = null; abrirDetalleFac(f.detId); }
    catch (e) { toast('No se pudo: ' + e.message, 4000); }
    return;
  }
  if (x === 'pagProv') {
    const g = estadoPag(); const k = b.dataset.k;
    if (g.pagadas) g.abiertos[k] = !g.abiertos[k]; else g.cerrados[k] = !g.cerrados[k];
    render(); return;
  }
  if (x === 'pagFiltro') { const g = estadoPag(); g.pagadas = b.dataset.v === 'true'; g.res = null; g.error = ''; g.sel = {}; render(); return; }
  if (x === 'pagSelLimpiar') { estadoPag().sel = {}; render(); return; }
  if (x === 'pagSelMarcar') {
    const g = estadoPag();
    const elegidas = g.res.filas.filter((r) => g.sel[r.id]);
    f.marca = { ids: elegidas.map((r) => r.id), facturas: elegidas, fecha: hoyISO(), forma: '' };
    f.vista = 'pagar'; render(); window.scrollTo(0, 0);
    return;
  }
  if (x === 'pagForma') { f.marca.fecha = ($('#fpag-fecha') || {}).value || f.marca.fecha; f.marca.forma = b.dataset.v; render(); return; }
  if (x === 'pagGuardar') { guardarPagoFac(true); return; }
  if (x === 'pagDesmarcar') {
    const ok = await cartel({ icono: '↩️', titulo: 'Desmarcar pagada', html: '<p>La factura N° <b>' + esc(f.det.factura.numeroFactura) + '</b> vuelve a quedar pendiente de pago.</p>', si: 'Desmarcar' });
    if (ok) guardarPagoFac(false);
    return;
  }
  if (/^stk/.test(x)) { accionStockFac(b); return; }
  if (x === 'guardarAnticipo') { guardarAnticipoFac(); return; }
  if (x === 'guardarPagoSF') { guardarPagoSFFac(); return; }
}

// ---- ítems → stock de Sanidad (16/11/2026; servidor en FacturasStock.gs)
// Cada ítem dice a qué producto del stock fue. La primera vez que aparece un ítem de un proveedor, quien
// tiene Sanidad ≥ Cargar lo asigna acá (o marca "no es stock"); desde ahí ese ítem entra solo al guardar.
const NO_ES_STOCK = '(no es stock)';

/** Al abrir la factura para asignar (desde Sanidad o el aviso) y al volver de elegir: directo a los ítems. */
function bajarAItemsFac() {
  const f = estadoFac();
  if (!f.irItems) return;
  f.irItems = false;
  const el = $('#fac-items');
  if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70);   // que no quede bajo la barra de arriba
}

/** Presentación del producto en ml (o null) y si choca con la del ítem de la factura. */
/** Presentación { n, u }: ml por frasco (Sanidad) o kg por bolsa (insumos). Igual que presProducto_ del script. */
function presProd(p) {
  if (!p) return null;
  if (p.contenido && p.unidadContenido === 'ml') return { n: Number(p.contenido), u: 'ml' };
  if (p.kgUnidad && p.unidad !== 'kg' && p.kgUnidad !== 1) return { n: Number(p.kgUnidad), u: 'kg' };
  return null;
}
function fmtPres(x) {
  if (!x) return '';
  if (x.u === 'ml' && x.n >= 1000 && x.n % 100 === 0) return String(x.n / 1000).replace('.', ',') + ' L';
  return String(x.n).replace('.', ',') + ' ' + x.u;
}
const presIgual = (a, b) => !!(a && b && a.u === b.u && a.n === b.n);
function presDistinta(pres, p) { const b = presProd(p); return !!(pres && b && pres.u === b.u && pres.n !== b.n); }
const nombreStock = (p) => p.rubro || (p.modulo === 'Stock' ? 'Insumos' : p.modulo);

/** Insumo que va por bolsa (o bidón…) con kg por unidad: la factura puede contar kg o bolsas (25/11/2026: Baris
 *  factura en kg y "✓ Es Balanceado Pre destete" había cargado 33.000 kg como 33.000 bolsas). */
const porBolsaFac = (p) => !!(p && p.modulo === 'Stock' && p.unidad !== 'kg' && Number(p.kgUnidad) > 1);
function cantFacCli(v) {
  if (typeof v === 'number') return v;
  let t = String(v || '').trim().replace(/\s/g, '');
  if (t.indexOf(',') !== -1) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return Number(t) || 0;
}
/** ¿La factura cuenta kg? Si el ítem dice "X 40 KG" cuenta bolsas; si no, cantidades grandes (5+ bolsas en kg) son kg. */
function adivinaEnKg(cant, pres, prod) {
  if (pres && pres.u === 'kg') return false;
  return cant >= Number(prod.kgUnidad) * 5;
}
function fmtCantStock(n) { return String(Math.round(n * 1000) / 1000).replace('.', ','); }

function avisoStockFac(st) {
  if (st.error) { toast('La factura se guardó, pero no se pudo pasar al stock: ' + st.error, 5000); return; }
  const partes = [];
  if (st.cargados) partes.push('<li><b>' + st.cargados + '</b> ítem(s) entraron solos al stock</li>');
  if (st.aMano) partes.push('<li><b>' + st.aMano + '</b> ya estaban cargados a mano (no se duplicaron)</li>');
  if (st.porAsignar) partes.push('<li><b>' + st.porAsignar + '</b> para confirmar a qué producto del stock van. Es la primera vez que vienen en una factura de este proveedor; después entran solos.</li>');
  if (st.cargados || st.aMano) sincronizar();
  if (!st.porAsignar) { if (st.cargados) toast('📦 ' + st.cargados + ' ítem(s) al stock', 3500); return; }
  cartel({ icono: '📦', titulo: 'Stock', html: '<ul>' + partes.join('') + '</ul>', si: 'Asignar ahora', no: 'Después' })
    .then((ok) => { if (ok) { estadoFac().irItems = true; abrirDetalleFac(st.facturaId); } });
}

function htmlStockCabecera(st) {
  if (st.activo) {
    return '<p class="nota-estancia">📦 Ingresó al depósito el <b>' + esc(isoADdmm(st.fechaIngreso)) + '</b>' +
      (st.puede ? ' <button class="link" data-a="fac" data-x="stkFecha">cambiar</button>' : '') + '</p>';
  }
  if (!st.puede) return '';
  return '<div class="aviso">📦 Los ítems de esta factura no se pasaron al stock.' +
    '<br><button class="btn sec chico" data-a="fac" data-x="stkActivar" style="margin-top:8px">Pasar ítems al stock</button></div>';
}

function htmlStockItem(st, i) {
  const it = (st.items || []).find((x) => x.i === i);
  if (!it) return '';
  const cambiar = (txt) => (st.puede ? ' <button class="link" data-a="fac" data-x="stkElegir" data-i="' + i + '">' + txt + '</button>' : '');
  if (!st.activo) return it.estado === 'cargado' ? '<div class="stk-linea gris">📦 Iría a ' + esc(it.insumo) + '</div>' : '';
  if (it.estado === 'cargado') {
    return '<div class="stk-linea"><span class="chip verde">📦 ' + esc(it.insumo) + ' +' + fmtCantStock(it.cantidad) + ' ' + esc(it.unidad) + '</span>' + cambiar('cambiar') + '</div>';
  }
  if (it.estado === 'aMano') {
    return '<div class="stk-linea"><span class="chip azul">📦 ' + esc(it.insumo) + ': ya estaba cargado</span>' + cambiar('cambiar') + '<br><small>' + esc(it.nota) + '</small></div>';
  }
  if (it.estado === 'porAsignar') {
    if (!st.puede) return '<div class="stk-linea"><span class="chip pend">📦 ¿Va al stock?</span></div>';
    return '<div class="stk-linea"><span class="chip pend">📦 ¿Va al stock?</span><div class="stk-botones">' +
      (it.sugerido ? '<button class="btn chico" data-a="fac" data-x="stkSi" data-i="' + i + '">✓ Es ' + esc(it.sugerido) + '</button>' +
        '<button class="btn sec chico" data-a="fac" data-x="stkElegir" data-i="' + i + '">Otro…</button>'
        : '<button class="btn chico" data-a="fac" data-x="stkElegir" data-i="' + i + '">Asignar</button>') + '</div></div>';
  }
  if (it.estado === 'noStock') return '<div class="stk-linea gris">No va al stock' + cambiar('cambiar') + '</div>';
  return st.puede ? '<div class="stk-linea">' + cambiar('📦 Al stock') + '</div>' : '';
}

/** Productos del stock donde se puede cargar desde una factura: Sanidad e insumos (no los de producción propia ni
 *  por estancia, como Fardos), con permiso de cargar. Igual que productosFacStock_ del script. */
function productosStockFac() {
  return stockDatos().insumos.filter((i) => (i.modulo === 'Sanidad' || i.modulo === 'Stock') && !i.propia && !i.porEstancia && nivel(i.modulo) >= NIVELES.CARGAR);
}

function htmlFacStockItem() {
  const f = estadoFac();
  const k = f.stk;
  if (!k || !f.det) return '<p class="vacio">—</p>';
  const it = f.det.items[k.i] || {};
  const prod = k.insumo && productosStockFac().find((p) => p.nombre === k.insumo);
  let h = '<div class="tarjeta"><small>Ítem de la factura</small><p style="margin:4px 0 0"><b>' + esc(it.descripcion || '') + '</b><br><small>Cant: ' + esc(it.cantidad || '-') +
    (k.pres ? ' · Presentación: <b>' + fmtPres(k.pres) + '</b>' : '') + ' · ' + esc(f.det.factura.proveedor) + '</small></p></div>';
  if (prod) {
    h += '<div class="tarjeta"><small>Producto del stock</small><p style="margin:4px 0 8px"><b>' + esc(prod.nombre) + '</b> <small>(' + esc(nombreStock(prod)) + ')</small> ' +
      '<button class="link" data-a="fac" data-x="stkOtro">cambiar</button></p>' +
      (presDistinta(k.pres, prod) ? '<div class="aviso amarillo">⚠️ La factura dice <b>' + fmtPres(k.pres) + '</b> y este producto es de <b>' + fmtPres(presProd(prod)) +
        '</b>. Revisá que sea el producto correcto (o el factor).</div>' : '') +
      (porBolsaFac(prod) ? htmlFacEnKg(k, it, prod) :
      '<div class="campo"><label for="stk-factor">1 en la factura equivale a</label><div class="fila-monto"><input class="txt" id="stk-factor" inputmode="decimal" value="' +
      esc(String(k.factor).replace('.', ',')) + '"><span style="align-self:center">' + esc(prod.unidad) + '</span></div>' +
      '<small>Casi siempre 1. Ej.: si la factura cuenta vainas sueltas y el stock va por caja de 100, poné 0,01.</small></div>') + '</div>' +
      '<div class="acciones"><button class="btn" data-a="fac" data-x="stkGuardar"' + (k.guardando ? ' disabled' : '') + '>' + (k.guardando ? rueda() + 'Guardando…' : 'Guardar') + '</button></div>';
  } else {
    h += '<div class="campo"><label for="stk-q">¿Qué producto del stock es?</label><input class="txt" id="stk-q" type="search" autocomplete="off" placeholder="🔍 Buscar producto…" value="' + esc(k.q || '') + '"></div>' +
      '<div id="stk-res">' + htmlStockResultados() + '</div>';
  }
  h += '<div class="acciones"><button class="btn sec" data-a="fac" data-x="stkNo"' + (k.guardando ? ' disabled' : '') + '>🚫 No es stock (no preguntar más)</button></div>' +
    '<p class="nota-estancia">Se recuerda para este proveedor: la próxima factura con este ítem entra sola.</p>';
  return h;
}

function htmlFacEnKg(k, it, prod) {
  const cant = cantFacCli(it.cantidad);
  const kgU = Number(prod.kgUnidad);
  const n = k.enKg ? cant / kgU : cant;
  const u = prod.unidad;
  return '<div class="campo"><span class="etq">La factura cuenta…</span><div class="segmento">' +
    '<button class="' + (k.enKg ? 'activo neutro' : '') + '" data-a="fac" data-x="stkEnKg" data-v="1">kg</button>' +
    '<button class="' + (!k.enKg ? 'activo neutro' : '') + '" data-a="fac" data-x="stkEnKg" data-v="0">' + esc(u) + 's de ' + fmtCantStock(kgU) + ' kg</button></div>' +
    '<p style="margin:8px 0 0">Entran <b>' + num(n) + ' ' + esc(u) + (n === 1 ? '' : 's') + '</b>' +
    (k.enKg ? ' (' + num(cant) + ' kg ÷ ' + fmtCantStock(kgU) + ')' : '') + '</p></div>';
}

function htmlStockResultados() {
  const k = estadoFac().stk;
  const q = String(k.q || '').trim().toUpperCase();
  const coincide = (p) => (presIgual(k.pres, presProd(p)) ? 1 : 0);
  const lista = productosStockFac().filter((p) => (q ? [p.nombre, p.principio, p.laboratorio, p.proveedor].join(' ').toUpperCase().indexOf(q) !== -1 : p.nombre === k.sugerido))
    .sort((a, b) => (coincide(b) - coincide(a)) || (b.activo - a.activo) || a.nombre.localeCompare(b.nombre, 'es')).slice(0, 30);
  if (!lista.length) return '<p class="vacio">' + (q ? 'Ningún producto con "' + esc(k.q.trim()) + '". Si es nuevo, crealo primero en su stock (en Sanidad: ➕ Nuevo producto) y volvé.' : 'Escribí parte del nombre.') + '</p>';
  return (!q ? '<p class="nota-estancia">Sugerido:</p>' : '') + '<div class="lista-san">' + lista.map((p) =>
    '<button class="fila-san" data-a="fac" data-x="stkProd" data-n="' + esc(p.nombre) + '"><span class="nom">' + esc(p.nombre) +
    (!p.activo ? ' <span class="chip">Desactivado</span>' : '') +
    (k.pres && presProd(p) && k.pres.u === presProd(p).u ? (presIgual(k.pres, presProd(p)) ? ' <span class="chip verde">' + fmtPres(presProd(p)) + ' ✓</span>' : ' <span class="chip naranja">' + fmtPres(presProd(p)) + '</span>') : '') +
    '<small>' + esc([nombreStock(p), p.contenido ? p.unidad + ' de ' + p.contenido + ' ' + p.unidadContenido : p.kgUnidad && p.unidad !== 'kg' ? p.unidad + ' de ' + p.kgUnidad + ' kg' : p.unidad, lindo(p.proveedor)].filter(Boolean).join(' · ')) +
    '</small></span></button>').join('') + '</div>';
}

async function llamarStockFac(extra) {
  const f = estadoFac();
  const r = await llamarUnaVez(Object.assign({ accion: 'facturaStock', pin: sesion.pin, facturaId: f.detId }, extra));
  if (!r.ok) throw new Error(r.error || 'error del servidor');
  if (f.det) f.det.stock = r.stock;
  sincronizar();
  return r.stock;
}

async function accionStockFac(b) {
  const f = estadoFac();
  const x = b.dataset.x;
  if (!navigator.onLine) { toast('Sin señal: hace falta señal para pasar ítems al stock.', 3000); return; }
  if (x === 'stkElegir') {
    const i = Number(b.dataset.i);
    const it = (f.det.stock.items || []).find((y) => y.i === i) || {};
    f.stk = { i, q: '', insumo: it.insumo && it.insumo !== NO_ES_STOCK ? it.insumo : '', factor: it.factor || 1, sugerido: it.sugerido || '', pres: it.presentacion || null };
    const prod = f.stk.insumo && productosStockFac().find((p) => p.nombre === f.stk.insumo);
    if (porBolsaFac(prod)) f.stk.enKg = it.insumo ? (it.factor || 1) < 1 : adivinaEnKg(cantFacCli((f.det.items[i] || {}).cantidad), f.stk.pres, prod);
    f.vista = 'stockItem'; render(); window.scrollTo(0, 0);
    return;
  }
  if (x === 'stkSi') {
    const i = Number(b.dataset.i);
    const it = (f.det.stock.items || []).find((y) => y.i === i) || {};
    const prodSug = productosStockFac().find((p) => p.nombre === it.sugerido);
    if (porBolsaFac(prodSug)) {
      // Va por bolsa: hay que confirmar si la factura cuenta kg o bolsas (pantalla del ítem, ya con el producto elegido).
      f.stk = { i, q: '', insumo: it.sugerido, factor: 1, sugerido: it.sugerido, pres: it.presentacion || null,
        enKg: adivinaEnKg(cantFacCli((f.det.items[i] || {}).cantidad), it.presentacion || null, prodSug) };
      f.vista = 'stockItem'; render(); window.scrollTo(0, 0);
      return;
    }
    b.disabled = true;
    b.innerHTML = rueda() + 'Guardando…';
    try {
      const st = await llamarStockFac({ op: 'asignar', item: i, insumo: it.sugerido, factor: 1 });
      const n = (st.items || []).find((y) => y.i === i) || {};
      toast(n.estado === 'aMano' ? '📦 Ya estaba cargado a mano: no se duplicó' : '✓ ' + it.sugerido + ' +' + fmtCantStock(n.cantidad || 0) + ' ' + (n.unidad || ''), 3500);
    } catch (e) { cartel({ icono: '⚠️', titulo: 'No se pudo', html: '<p>' + esc(e.message) + '</p>', si: 'Entendido', no: '' }); }
    const y = window.scrollY;
    render(); window.scrollTo(0, y);
    return;
  }
  if (x === 'stkProd') {
    f.stk.insumo = b.dataset.n; f.stk.factor = 1;
    const prod = productosStockFac().find((p) => p.nombre === b.dataset.n);
    if (porBolsaFac(prod)) f.stk.enKg = adivinaEnKg(cantFacCli((f.det.items[f.stk.i] || {}).cantidad), f.stk.pres, prod);
    render(); return;
  }
  if (x === 'stkEnKg') { f.stk.enKg = b.dataset.v === '1'; render(); return; }
  if (x === 'stkOtro') { f.stk.insumo = ''; f.stk.q = ''; render(); return; }
  if (x === 'stkGuardar' || x === 'stkNo') {
    const k = f.stk;
    const insumo = x === 'stkNo' ? NO_ES_STOCK : k.insumo;
    const prodB = x === 'stkGuardar' && productosStockFac().find((p) => p.nombre === insumo);
    const factor = x === 'stkNo' ? 1 : porBolsaFac(prodB) ? (k.enKg ? 1 / Number(prodB.kgUnidad) : 1)
      : Number(String(($('#stk-factor') || {}).value || '1').replace(',', '.'));
    if (!(factor > 0)) { toast('El factor tiene que ser un número mayor que 0.', 3000); return; }
    const prod = x === 'stkGuardar' && productosStockFac().find((p) => p.nombre === insumo);
    if (prod && presDistinta(k.pres, prod)) {
      k.factor = factor;
      const ok = await cartel({ icono: '⚠️', titulo: 'La presentación no coincide', si: 'Guardar igual',
        html: '<p>La factura dice <b>' + fmtPres(k.pres) + '</b> y <b>' + esc(prod.nombre) + '</b> es de <b>' + fmtPres(presProd(prod)) + '</b>.</p>' +
          '<p>Va a quedar así para las próximas facturas de este proveedor con este ítem.</p>' });
      if (!ok) return;
    }
    k.guardando = true; render();
    try {
      const st = await llamarStockFac({ op: 'asignar', item: k.i, insumo, factor });
      const it = (st.items || []).find((y) => y.i === k.i) || {};
      toast(insumo === NO_ES_STOCK ? 'Listo: no va al stock' : it.estado === 'aMano' ? '📦 Ya estaba cargado a mano: no se duplicó' : '✓ ' + insumo + ' +' + fmtCantStock(it.cantidad || 0) + ' ' + (it.unidad || ''), 3500);
      f.stk = null; f.vista = 'detalle'; f.irItems = true; render(); bajarAItemsFac();
    } catch (e) { k.guardando = false; render(); cartel({ icono: '⚠️', titulo: 'No se pudo', html: '<p>' + esc(e.message) + '</p>', si: 'Entendido', no: '' }); }
    return;
  }
  if (x === 'stkActivar') {
    const ok = await cartel({ icono: '📦', titulo: 'Pasar ítems al stock', si: 'Pasar',
      html: '<p>Los ítems que se reconocen entran como <b>ingreso</b> al stock, con la fecha de la factura (se puede cambiar).</p>' +
        '<p>Si ya los cargaste a mano con este N° de factura (o sin factura, misma cantidad y fecha cercana), no se duplican.</p>' });
    if (!ok) return;
    toast('Pasando al stock…', 15000);
    try { const st = await llamarStockFac({ op: 'activar' }); toast('📦 ' + st.items.filter((y) => y.estado === 'cargado').length + ' ítem(s) al stock', 3000); render(); }
    catch (e) { toast('No se pudo: ' + e.message, 4000); }
    return;
  }
  if (x === 'stkFecha') {
    const v = await cartel({ icono: '📅', titulo: 'Fecha de ingreso al depósito', html: '<p>Día en que la mercadería llegó (DD/MM/AAAA).</p>',
      input: { valor: isoADdmm(f.det.stock.fechaIngreso), placeholder: 'DD/MM/AAAA' }, si: 'Guardar',
      validar: (t) => (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(t) ? '' : 'Escribila como DD/MM/AAAA') });
    if (!v) return;
    const [d, m, a] = v.split('/');
    toast('Guardando…', 15000);
    try { await llamarStockFac({ op: 'fecha', fecha: a + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2) }); toast('✓ Fecha cambiada', 2500); render(); }
    catch (e) { toast('No se pudo: ' + e.message, 4000); }
  }
}

// ================================================================ FONDO FIJO
function estadoFF() {
  if (!ui.ff) ui.ff = { vista: 'resumen', res: null, archivos: {} };
  return ui.ff;
}

function htmlFondoFijo() {
  const f = estadoFF();
  const cuerpo = !zaP() ? '<div class="aviso amarillo">No se pudo conectar con ZehirutApp.</div>'
    : f.vista === 'fondeo' ? htmlFFFondeo() : f.vista === 'excel' ? htmlFFExcel() : htmlFFResumen();
  return barra({ fondeo: 'Registrar fondeo', excel: 'Bajar Excel' }[f.vista] || 'Fondo fijo', true) + '<div class="contenido"><div class="form">' + cuerpo + '</div></div>';
}

function atrasFondoFijo() {
  const f = estadoFF();
  if (f.vista !== 'resumen') { f.vista = 'resumen'; f.archivos = {}; render(); return true; }
  return false;
}

async function cargarFF() {
  const f = estadoFF();
  f.cargando = true;
  try { f.res = await za('obtenerResumenFondoFijo', ['__PIN__'], true); f.error = ''; } catch (e) { f.error = e.message; }
  f.cargando = false;
  if (ui.pantalla === 'fondofijo') render();
}

function htmlFFResumen() {
  const f = estadoFF();
  if (!f.res && !f.cargando && !f.error) setTimeout(cargarFF, 0);
  if (!f.res) return f.error ? '<p class="vacio">⚠️ ' + esc(f.error) + '</p>' : espera('Cargando…');
  const s = f.res.saldo;
  let h = '<div class="saldo ' + (s < 0 ? 'negativo' : '') + '" style="margin-bottom:14px"><h3>Saldo de la caja chica</h3><div class="cant">' +
    (s < 0 ? '−' : '') + fmtMonto(Math.abs(s), 'PYG') + '<small>Gs.</small></div></div>' +
    // Con "Ver" en Fondo fijo (hoja Usuarios) no se registran ni eliminan fondeos.
    (puede('Fondo fijo', 'CARGAR') ? '<button class="btn" data-a="ff" data-x="fondeo" style="margin-bottom:16px">➕ Registrar fondeo</button>' : '') +
    '<h3 class="subt">Últimos movimientos</h3>';
  h += (f.res.ultimos || []).map((m, i) => '<button class="mov" data-a="ff" data-x="mov" data-i="' + i + '"><span class="tipo ' + (m.tipo === 'fondeo' ? 'Ingreso' : 'Consumo') + '">' +
    (m.tipo === 'fondeo' ? '⬇' : '⬆') + '</span><span class="cuerpo"><b>' + esc(m.tipo === 'fondeo' ? 'Fondeo' : (m.proveedor || '')) + '</b><small>' + esc(m.fecha) +
    (m.detalle ? ' · ' + esc(m.detalle) : '') + (m.numero ? ' · ' + esc(m.numero) : '') + '</small></span><span class="num">' + (m.tipo === 'fondeo' ? '+' : '−') +
    fmtMonto(m.haber || m.debe, 'PYG') + (m.moneda && m.moneda !== 'PYG' ? '<br><small>' + esc(m.moneda) + '</small>' : '') + '</span></button>').join('') || '<p class="vacio">Sin movimientos.</p>';
  return h + '<div class="pie-stock"><button class="btn sec chico" data-a="ff" data-x="excel">📥 Bajar Excel</button></div>';
}

function htmlFFFondeo() {
  const f = estadoFF();
  const a = f.fon || (f.fon = { fecha: hoyISO(), descripcion: 'Reposición FF' });
  return '<div class="campo"><label for="fo-fecha">Fecha</label><input class="txt" type="date" id="fo-fecha" value="' + esc(a.fecha) + '" max="' + hoyISO() + '"></div>' +
    '<div class="campo"><label for="fo-monto">Monto (Gs.)</label><input class="txt" id="fo-monto" inputmode="decimal" value="' + esc(a.monto || '') + '"></div>' +
    '<div class="campo"><label for="fo-descripcion">Descripción</label><input class="txt" id="fo-descripcion" value="' + esc(a.descripcion) + '"></div>' +
    '<div class="campo"><span class="etq">Comprobante de la transferencia <small>(opcional)</small></span>' + htmlElegirArchivo('fondeo') + '</div>' +
    '<button class="btn" data-a="ff" data-x="guardarFondeo"' + (a.guardando ? ' disabled' : '') + '>' + (a.guardando ? rueda() + 'Guardando…' : 'Guardar fondeo') + '</button>';
}

function htmlFFExcel() {
  const f = estadoFF();
  const e = f.xls || (f.xls = { desde: hoyISO().slice(0, 8) + '01' < FF_INICIO ? FF_INICIO : hoyISO().slice(0, 8) + '01', hasta: hoyISO() });
  return '<div class="aviso">Mismo formato que la planilla del Fondo Fijo: saldo anterior, gastos (debe), fondeos (haber) y saldo con fórmula.</div>' +
    '<div class="fila2"><div class="campo"><label for="fx-desde">Desde</label><input class="txt" type="date" id="fx-desde" value="' + e.desde + '" min="' + FF_INICIO + '"></div>' +
    '<div class="campo"><label for="fx-hasta">Hasta</label><input class="txt" type="date" id="fx-hasta" value="' + e.hasta + '" min="' + FF_INICIO + '"></div></div>' +
    '<button class="btn" data-a="ff" data-x="bajarExcel">📥 Bajar Excel</button>';
}

async function accionFF(b) {
  const f = estadoFF();
  const x = b.dataset.x;
  if (x === 'fondeo') { f.fon = null; f.archivos = {}; f.vista = 'fondeo'; render(); return; }
  if (x === 'excel') { f.vista = 'excel'; render(); return; }
  if (x === 'bajarExcel') {
    f.xls.desde = $('#fx-desde').value; f.xls.hasta = $('#fx-hasta').value;
    toast('Armando el Excel…', 15000);
    try { descargarBase64(await za('exportarFondoFijoExcel', ['__PIN__', f.xls.desde, f.xls.hasta], true), 'Fondo Fijo.xlsx'); toast('✓ Excel descargado'); }
    catch (e) { toast('No se pudo: ' + e.message, 4000); }
    return;
  }
  if (x === 'guardarFondeo') {
    const a = f.fon;
    leerCampos('fo-', a, ['fecha', 'monto', 'descripcion']);
    const monto = montoParaGuardar(a.monto);
    if (!a.fecha) { toast('Ingresá la fecha.', 3000); return; }
    if (!(Number(monto) > 0)) { toast('Ingresá el monto.', 3000); return; }
    a.guardando = true; render();
    try {
      const arch = f.archivos.fondeo ? await prepararArchivo(f.archivos.fondeo) : { base64: '', tipo: '', nombre: '' };
      await za('registrarFondeoFondoFijo', [arch.base64, arch.tipo, arch.nombre, { fecha: isoADdmm(a.fecha), monto, descripcion: String(a.descripcion || '').trim() || 'Reposición FF' }, '__PIN__']);
      toast('✓ Fondeo registrado', 3000);
      f.fon = null; f.archivos = {}; f.vista = 'resumen'; f.res = null;
      render();
    } catch (e) {
      a.guardando = false; render();
      cartel({ icono: '⚠️', titulo: 'No se pudo guardar', html: '<p>' + esc(e.message) + '</p>', si: 'Entendido', no: '' });
    }
    return;
  }
  if (x === 'mov') {
    const m = f.res.ultimos[Number(b.dataset.i)];
    if (m.tipo !== 'fondeo') { toast('Es un gasto: se corrige desde la factura, en Facturas.', 3000); return; }
    if (!puede('Fondo fijo', 'CARGAR')) return;
    const ok = await cartel({ icono: '🗑️', titulo: 'Eliminar fondeo', si: 'Eliminar', peligro: true,
      html: '<p>Fondeo del ' + esc(m.fecha) + ' por <b>' + fmtMonto(m.haber, 'PYG') + ' Gs.</b>' + (m.usuario ? ', cargado por ' + esc(m.usuario) : '') + '.</p>' });
    if (!ok) return;
    try { await za('eliminarFondeoFondoFijo', ['__PIN__', m.id]); toast('Fondeo eliminado'); f.res = null; render(); }
    catch (e) { toast('No se pudo: ' + e.message, 4000); }
  }
}

// ---------------------------------------------------------------- campos que se leen al escribir
function despuesDeRenderFac() {
  document.querySelectorAll('[data-archivo]').forEach((inp) => inp.addEventListener('change', () => {
    const file = inp.files && inp.files[0];
    if (!file) return;
    const clave = inp.dataset.archivo;
    if (ui.pantalla === 'facturas' && clave === 'factura') { estadoFac().vista = 'carga'; leerFacturaElegida(file); return; }
    const st = ui.pantalla === 'fondofijo' ? estadoFF() : estadoFac();
    // Antes de redibujar, se guarda lo escrito en el formulario de la pantalla.
    if (st.ant) leerCampos('fa-', st.ant, ['proveedor', 'ruc', 'fecha', 'moneda', 'monto', 'motivo']);
    if (st.psf) { leerCampos('fp-', st.psf, ['proveedor', 'fecha', 'item', 'moneda', 'monto']); st.psf.unidad = ($('#fp-unidad') || {}).value; st.psf.forma = ($('#fp-forma') || {}).value; }
    if (st.fon) leerCampos('fo-', st.fon, ['fecha', 'monto', 'descripcion']);
    st.archivos = st.archivos || {};
    st.archivos[clave] = file;
    render();
  }));
  const elegir = $('#fac-elegir');
  if (elegir) elegir.addEventListener('change', () => {
    const file = elegir.files && elegir.files[0];
    if (!file) return;
    const f = estadoFac();
    f.archivos = {};
    if (elegir.dataset.destino === 'anticipo') { f.ant = null; f.archivos.anticipo = file; f.vista = 'anticipo'; render(); window.scrollTo(0, 0); }
    else { f.vista = 'carga'; render(); leerFacturaElegida(file); }
  });
  const q = $('#fac-q');
  if (q) {
    let t = null;
    q.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const f = estadoFac();
        const nuevo = q.value.trim();
        if (nuevo === f.q && (f.lista || f.cargando)) return;
        f.q = nuevo;
        cargarListaFac(true);
      }, 700);
    });
  }
  const mes = $('#fac-mes');
  if (mes) mes.addEventListener('change', () => { estadoFac().mes = mes.value; cargarListaFac(true); });
  document.querySelectorAll('[data-selpago]').forEach((c) => c.addEventListener('change', () => {
    const g = estadoPag(); if (c.checked) g.sel[c.dataset.selpago] = true; else delete g.sel[c.dataset.selpago]; render();
  }));
  document.querySelectorAll('[data-selgrupo]').forEach((c) => c.addEventListener('change', () => {
    const g = estadoPag(); c.dataset.selgrupo.split(',').forEach((id) => { if (c.checked) g.sel[id] = true; else delete g.sel[id]; }); render();
  }));
  const albor = document.querySelector('[data-albor]');
  if (albor) albor.addEventListener('change', async () => {
    const f = estadoFac();
    const valor = albor.checked;
    f.det.factura.cargadoAlbor = valor;
    if (f.lista) f.lista.filas.forEach((r) => { if (String(r.id) === String(f.detId)) r.cargadoAlbor = valor; });
    try { await za('marcarCargadoAlbor', ['__PIN__', f.detId, valor]); toast(valor ? '✓ Marcada como cargada a Albor' : 'Desmarcada de Albor'); }
    catch (e) { f.det.factura.cargadoAlbor = !valor; toast('No se pudo: ' + e.message, 4000); }
    render();
  });
  const otras = document.querySelector('[data-otras]');
  if (otras) otras.addEventListener('change', async () => {
    const c = estadoFac().comp;
    c.verOtras = otras.checked;
    render();
    if (c.verOtras && !c.otras) {
      try { c.otras = await za('listarFacturasMismoProveedor', ['__PIN__', estadoFac().detId], true); } catch (e) { c.otras = []; toast(e.message, 3000); }
      render();
    }
  });
  document.querySelectorAll('[data-otra]').forEach((c) => c.addEventListener('change', () => {
    const l = estadoFac().comp.elegidas;
    const i = l.indexOf(c.dataset.otra);
    if (c.checked && i === -1) l.push(c.dataset.otra); else if (!c.checked && i !== -1) l.splice(i, 1);
  }));
  const stq = $('#stk-q');
  if (stq) stq.addEventListener('input', () => { const k = estadoFac().stk; if (k) { k.q = stq.value; $('#stk-res').innerHTML = htmlStockResultados(); } });
  const vinc = $('#fac-vinc');
  if (vinc) vinc.addEventListener('input', () => buscarAnticipoFac(vinc.value));
  // Montos: al salir del campo se muestran con el formato de la moneda.
  [['ff-monto', 'ff-moneda'], ['ff-iva5', 'ff-moneda'], ['ff-iva10', 'ff-moneda'], ['fa-monto', 'fa-moneda'], ['fp-monto', 'fp-moneda'], ['fo-monto', null]].forEach(([c, m]) => {
    const el = $('#' + c);
    if (el) el.addEventListener('blur', () => { el.value = fmtMonto(montoParaGuardar(el.value), m && $('#' + m) ? $('#' + m).value : 'PYG'); });
  });
}
