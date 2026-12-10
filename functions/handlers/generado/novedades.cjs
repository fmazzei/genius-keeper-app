// GENERADO por tools/generarMotorFunciones.mjs desde src/utils/novedades.js — NO EDITAR A MANO.
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/utils/novedades.js
var novedades_exports = {};
__export(novedades_exports, {
  NOVEDADES: () => NOVEDADES,
  novedadesDelRol: () => novedadesDelRol
});
module.exports = __toCommonJS(novedades_exports);
var NOVEDADES = [
  {
    id: "2026-12-09-comision-por-cobranza",
    fecha: "2026-12-09",
    roles: ["master"],
    titulo: "Comisi\xF3n por cobranza separada de los bonos",
    resumen: "En el Constructor, la nueva pieza calcula la gesti\xF3n sobre cada pago registrado en Zoho y la puntualidad sobre los pagos dentro del plazo, incluidos los abonos. Antes, la comisi\xF3n segu\xEDa el esquema del mes en que se emiti\xF3 la factura. El perfil del vendedor y la liquidaci\xF3n muestran ambos importes por separado. Los bonos siguen midiendo las unidades facturadas."
  },
  {
    id: "2026-11-25-liquidacion-mes-congelado",
    fecha: "2026-11-25",
    roles: ["master", "administrador"],
    titulo: "Pagar a un vendedor: un monto y listo",
    resumen: "En Liquidaciones se escribe lo que se transfiri\xF3 y el sistema lo reparte entre los meses (descontando lo pagado de m\xE1s), lo verifica y lo registra. Un mes cerrado ya no se bloquea por cifras de hoy."
  },
  {
    id: "2026-11-23-zoho-reintentos",
    fecha: "2026-11-23",
    roles: ["master"],
    titulo: "Zoho: una lectura que se corta se reintenta",
    resumen: "Cuando Zoho corta una lectura o tarda demasiado, GK lo intenta otra vez (hasta 3) antes de dar el barrido por fallido. As\xED el robot deja de avisar por cortes pasajeros de Zoho."
  },
  {
    id: "2026-11-22-trazabilidad",
    fecha: "2026-11-22",
    roles: ["master", "administrador"],
    titulo: "Trazabilidad: de la leche al anaquel",
    resumen: "Escribe la fecha de vencimiento del empaque o el lote y ves de qu\xE9 leche sali\xF3 (productores y par\xE1metros), c\xF3mo se produjo, cu\xE1nto se guard\xF3 antes de envasar, a d\xF3nde se despach\xF3, a qu\xE9 clientes pudo llegar y cu\xE1nto queda en anaqueles. En GK est\xE1 en \xABTrazabilidad\xBB y en Kroma, en Administraci\xF3n. Se puede bajar en PDF."
  },
  {
    id: "2026-11-21-mano-bolsas-1kg",
    fecha: "2026-11-21",
    roles: ["master", "administrador"],
    titulo: "En la mano: las bolsas de 1 kg en bolsas",
    resumen: "Lo que el mercaderista retira y entrega en bolsas de 1 kg se muestra como \xAB1 bolsa de 1 kg\xBB, no como 4 unidades, en \xABEn la mano\xBB, en la alerta roja y en el reporte de la visita. Cada bolsa sale de su propio retiro."
  },
  {
    id: "2026-11-21-competencia-reporte",
    fecha: "2026-11-21",
    roles: ["merchandiser", "master"],
    titulo: "Competencia en el reporte: sin trampas",
    resumen: "En el paso de competencia ahora puedes marcar \xABNo hay competencia\xBB si el anaquel no tiene ninguna, y un nuevo entrante declarado ya cuenta para continuar. El precio del nuevo entrante acepta coma (9,50). No hace falta anotar un competidor con precio de $1."
  },
  {
    id: "2026-11-20-recepcion-retiro-mercaderista",
    fecha: "2026-11-20",
    roles: ["master", "administrador"],
    titulo: "Recibir el cami\xF3n cuando el mercaderista se queda con una parte",
    resumen: "Al recibir un despacho en Frimaca ahora puedes decir con cu\xE1nto se qued\xF3 el mercaderista para despacharlo de una vez. Todo se recibe y eso sale como picking a su nombre. En \xABEn la mano\xBB cada retiro dice si ya lo entreg\xF3, completo o en parte, y es alerta roja si pasan 2 d\xEDas sin entregarlo o si entrega sin retiro anotado."
  },
  {
    id: "2026-11-19-vencimiento-conteo-viejo",
    fecha: "2026-11-19",
    roles: ["master", "gerencia"],
    titulo: "El aviso de \xABpor vencer\xBB ya no usa conteos viejos",
    resumen: "El robot solo dice \xABN unidades por vencer\xBB si el punto se cont\xF3 hace poco (su frecuencia de visita + 3 d\xEDas). Si el \xFAltimo conteo es m\xE1s viejo, el aviso dice \xABsin visita desde\u2026\xBB y no suma unidades, porque no se sabe cu\xE1ntas quedan."
  },
  {
    id: "2026-11-19-facturado-sin-entrega",
    fecha: "2026-11-19",
    roles: ["master", "gerencia", "administrador"],
    titulo: "Alerta roja tambi\xE9n por lo facturado de m\xE1s",
    resumen: "Si una factura lleva m\xE1s unidades de las que el mercaderista entreg\xF3, o ninguna visita registra su entrega, Administraci\xF3n ve la franja roja igual que con una entrega sin factura, y en \xABEn la mano\xBB se dice cu\xE1ntas sobran."
  },
  {
    id: "2026-11-19-factura-recien-llegada",
    fecha: "2026-11-19",
    roles: ["master"],
    titulo: "Una factura reci\xE9n emitida ya no sale como \xABborrada en Zoho\xBB",
    resumen: "Si Mar\xEDa Jos\xE9 emit\xEDa una factura justo mientras GK revisaba Zoho, GK la marcaba como \xABya no existe en Zoho\xBB y la sacaba de la cartera hasta la siguiente revisi\xF3n. Ahora espera a la siguiente revisi\xF3n antes de juzgarla."
  },
  {
    id: "2026-11-19-en-la-mano",
    fecha: "2026-11-19",
    roles: ["master", "gerencia", "administrador"],
    titulo: "Lo que el mercaderista tiene en la mano",
    resumen: "Nueva pantalla \xABEn la mano\xBB (Mercaderistas, y pesta\xF1a en Administraci\xF3n): cruza lo retirado de Frimaca, lo entregado seg\xFAn sus visitas y lo facturado en Zoho, y lista las entregas que faltan por facturar; si una entrega de un d\xEDa anterior no tiene factura, Administraci\xF3n ve una alerta roja. Un retiro del mercaderista ya no se anota con \xABDescontar\xBB: se registra como picking, diciendo qui\xE9n lo retir\xF3."
  },
  {
    id: "2026-11-19-retiro-destino",
    fecha: "2026-11-19",
    roles: ["merchandiser"],
    titulo: "Qu\xE9 hiciste con lo que retiraste",
    resumen: "Cuando retiras producto de un anaquel, la visita te pregunta si te lo llevas para devolver (va al cami\xF3n) o si lo pusiste en otro punto de venta."
  },
  {
    id: "2026-11-19-kroma-fluido",
    fecha: "2026-11-19",
    roles: ["master"],
    titulo: "Kroma: inicio sin repetidos y botones abajo",
    resumen: "Arriba, una alerta por cada producci\xF3n en proceso que la abre en su paso; \xABpor envasar\xBB es un rengl\xF3n que se despliega. En el tel\xE9fono, botones abajo con las pantallas de cada oficio y \xABM\xE1s\xBB."
  },
  {
    id: "2026-11-19-kroma-facil",
    fecha: "2026-11-19",
    roles: ["master"],
    titulo: "Kroma m\xE1s f\xE1cil para la planta",
    resumen: "En Producci\xF3n y Leche, dejar el dedo en + o \u2212 hace correr la cantidad y tocar el n\xFAmero abre el teclado (acepta coma). Cada paso dice en una l\xEDnea lo que pide la ficha y el resto queda plegado. El pH y la temperatura de la cuajada se anotan al sacarla, con el tiempo que midi\xF3 la app (se puede corregir). A la quesera ya no le aparecen avisos de insumos (siguen llegando a administraci\xF3n), y el tel\xE9fono recuerda qui\xE9n entr\xF3."
  },
  {
    id: "2026-11-18-pdf-rapido",
    fecha: "2026-11-18",
    roles: [],
    titulo: "Los PDF salen al instante y con nombre",
    resumen: "El bot\xF3n \xABDescargar PDF\xBB arma el archivo en segundos y en el tel\xE9fono abre el men\xFA para guardarlo, mandarlo por WhatsApp o imprimirlo. Cada archivo lleva su nombre, por ejemplo \xABLacteoca - Estado de cuenta - 18-11-2026.pdf\xBB."
  },
  {
    id: "2026-11-18-cxp-pdf",
    fecha: "2026-11-18",
    roles: ["master", "gerencia"],
    titulo: "Cuentas por pagar en PDF",
    resumen: "En el Tablero, tarjeta Cuentas por pagar, el bot\xF3n \xABExportar en PDF\xBB descarga la lista completa: personal y proveedores, cada uno con sus facturas, lo vencido y la pr\xF3xima n\xF3mina."
  },
  {
    id: "2026-11-18-cxp-numero-repetido",
    fecha: "2026-11-18",
    roles: ["master"],
    titulo: "Cuentas por pagar: n\xFAmeros repetidos",
    resumen: "Si dos proveedores usan el mismo n\xFAmero de factura en Zoho, GK ya muestra las dos. Antes la segunda no aparec\xEDa en la lista."
  },
  {
    id: "2026-11-18-conciliar-por-comando",
    fecha: "2026-11-18",
    roles: ["master"],
    titulo: "Claude puede conciliar con Zoho por ti",
    resumen: "Cuando le pidas actualizar GK con Zoho, Claude corre la misma conciliaci\xF3n del bot\xF3n de Integraciones y te dice el resultado, sin que tengas que abrir la app."
  },
  {
    id: "2026-11-17-cxp-por-proveedor",
    fecha: "2026-11-17",
    roles: ["master"],
    titulo: "Cuentas por pagar: un rengl\xF3n por proveedor",
    resumen: "En el Tablero, Cuentas por pagar muestra cada proveedor o persona una sola vez con lo que se le debe en total. Al tocarlo se abren sus facturas."
  },
  {
    id: "2026-11-16-campanita-reportes-quiebres",
    fecha: "2026-11-16",
    roles: ["master"],
    titulo: "Avisos seg\xFAn tus pol\xEDticas, y tu tel\xE9fono no se pierde",
    resumen: "Los avisos de reportes llegan a los roles que marcaste en Alertas \u2192 \xABNuevo reporte\xBB, y los quiebres quedan tambi\xE9n en la campanita. Entrar a Kroma en el mismo tel\xE9fono ya no le quita los avisos al m\xE1ster."
  },
  {
    id: "2026-11-16-editar-reporte-completo",
    fecha: "2026-11-16",
    roles: ["master"],
    titulo: "Corriges todo el reporte de visita",
    resumen: "En Reportes de anaquel \u2192 Editar cambias lotes y cantidades, quiebre, entregas con su factura, retiro, PVP, hora real de la visita, punto de venta, mercaderista, competencia y notas. Cada correcci\xF3n queda anotada con lo que dec\xEDa antes."
  },
  {
    id: "2026-11-16-alertas-agente-detalle",
    fecha: "2026-11-16",
    roles: ["master", "gerencia"],
    titulo: "Las alertas del agente se abren completas",
    resumen: "Al tocar una alerta del agente sobre el anaquel (sin salida, vencimiento, surtir m\xE1s, entregas) se abre su detalle: el punto de venta, las visitas, los lotes y qu\xE9 hacer."
  },
  {
    id: "2026-11-13-leche-factura",
    fecha: "2026-11-13",
    roles: ["master"],
    titulo: "La leche se revisa contra su factura de Zoho",
    resumen: "Cada noche Kroma busca la factura de cada recepci\xF3n de leche (Los Gilgares y Masparrito). Si el precio por litro es otro, lo anota en el reporte diario; en modo real corrige la recepci\xF3n y el costo del lote, y se puede revertir. Empieza en simulaci\xF3n."
  },
  {
    id: "2026-11-12-asiento-permisos-zoho",
    fecha: "2026-11-12",
    roles: ["master"],
    titulo: "El asiento mensual dice qu\xE9 permiso de Zoho falta",
    resumen: "Si Kroma no puede leer de Zoho las facturas de proveedor, los gastos o los diarios del mes, la simulaci\xF3n lo dice con el permiso que hay que agregar. En real, el asiento no se crea hasta que se lea todo."
  },
  {
    id: "2026-11-12-asiento-correo-aprobacion",
    fecha: "2026-11-12",
    roles: ["master"],
    titulo: "El asiento mensual avisa por correo",
    resumen: "Cuando el asiento de inventario quede en Zoho como borrador, Kroma escribe al correo de aprobaci\xF3n (con copia a quien pongas) con las l\xEDneas, el inventario final y la diferencia con Zoho. Si no se crea, escribe el motivo. Hay un bot\xF3n \xABCorreo de prueba\xBB en Inventario valorado \u2192 Zoho."
  },
  {
    id: "2026-11-12-asiento-mensual",
    fecha: "2026-11-12",
    roles: ["master"],
    titulo: "Asiento mensual de inventario a Zoho",
    resumen: "Inventario valorado \u2192 Zoho: un solo asiento por mes, en borrador, con lo producido, lo vendido, las mermas, la mano de obra y los materiales. Arranca en simulaci\xF3n; se crea en Zoho cuando lo actives."
  },
  {
    id: "2026-11-12-bobina-ajuste-peso",
    fecha: "2026-11-12",
    roles: ["master"],
    titulo: "Ajustar un rollo por su peso",
    resumen: "Inventario valorado \u2192 Materiales: la bobina abre marcada \xABpendiente de ajuste\xBB. Con el peso del rollo empezado y el de uno nuevo, \xABAjustar\xBB calcula los metros que quedan y corrige su valor."
  },
  {
    id: "2026-11-12-mano-de-obra-lote",
    fecha: "2026-11-12",
    roles: ["master"],
    titulo: "Mano de obra en el costo del queso",
    resumen: "Inventario valorado \u2192 Mano de obra: lo pagado a la gente de planta en Zoho se reparte entre los kg producidos y envasados del mes. Durante el mes con la tasa del mes anterior; al cierre, con lo real."
  },
  {
    id: "2026-11-12-materiales-valorados",
    fecha: "2026-11-12",
    roles: ["master"],
    titulo: "Insumos y empaques con su valor",
    resumen: "Inventario valorado \u2192 Materiales: cada compra, consumo y correcci\xF3n de insumos, empaques y consumibles queda con su valor (promedio de compras). Ah\xED se fija tambi\xE9n el flete de la leche por viaje seg\xFAn el productor, que se suma al costo de cada lote."
  },
  {
    id: "2026-11-12-reposiciones-inventario",
    fecha: "2026-11-12",
    roles: ["master"],
    titulo: "Reposiciones de Caracas en el inventario",
    resumen: "Lo que el mercaderista repone en un punto de venta (devoluci\xF3n con reposici\xF3n en GK) sale de la bodega Caracas como reposici\xF3n, no como venta, junto con las facturas de cada noche."
  },
  {
    id: "2026-11-12-facturas-inventario",
    fecha: "2026-11-12",
    roles: ["master"],
    titulo: "Las facturas de Zoho descuentan el inventario",
    resumen: "En Inventario valorado \u2192 Facturas se simula y se activa el descuento de la bodega Caracas con cada factura, primero lo que vence antes. Lo que no alcanza queda pendiente y a la vista. El reporte diario avisa los lotes a 15 d\xEDas o menos de vencer."
  },
  {
    id: "2026-11-12-bodega-caracas",
    fecha: "2026-11-12",
    roles: ["master"],
    titulo: "Bodega Caracas y consumo interno",
    resumen: "El inventario valorado junta lo que va en camino, lo de ACC y lo entregado sin factura en una sola bodega Caracas. El picking ya no es venta: la venta ser\xE1 la factura. El autoconsumo y las muestras salen como consumo interno, cada uno a su cuenta."
  },
  {
    id: "2026-11-12-presentacion-con-tamano",
    fecha: "2026-11-12",
    roles: ["master"],
    titulo: "Envasados con su tama\xF1o",
    resumen: "Al envasar, cada partida se guarda como \xAB\u2026 \xB7 250 g\xBB o \xAB\u2026 \xB7 1 kg\xBB. El inventario valorado ya no mezcla las bolsas de 1 kg con las de 250 g. Se corrigieron los envasados del 5, 10 y 11 de noviembre."
  },
  {
    id: "2026-11-12-inventario-caracas-admin",
    fecha: "2026-11-12",
    roles: ["administrador", "master"],
    titulo: "Almac\xE9n en Administraci\xF3n",
    resumen: "Administraci\xF3n tiene la pesta\xF1a \xABAlmac\xE9n\xBB, como el m\xE1ster, gerencia y el vendedor: recibe el cami\xF3n, da entradas, descuenta, corrige (tambi\xE9n lotes cerrados) y registra pickings, igual que el m\xE1ster. Corregir o borrar el historial de movimientos sigue siendo solo del m\xE1ster, desde la pista del lote."
  },
  {
    id: "2026-11-04-liquidacion-verificada",
    fecha: "2026-11-04",
    roles: ["master"],
    titulo: "Pagar comisiones y bonos con cruces de verificaci\xF3n",
    resumen: "Antes de pagar, Liquidaciones vuelve a sumar cada cifra por otro camino: lo que ve el vendedor, factura por factura, escalones, semanas y pagos. Si algo no cuadra no deja pagar, y el comprobante guarda la foto del c\xE1lculo con su firma."
  },
  {
    id: "2026-11-04-vendedor-ordenado",
    fecha: "2026-11-04",
    roles: ["vendedor", "master"],
    titulo: "Tu p\xE1gina, m\xE1s ordenada",
    resumen: "Mi Semana es tu gesti\xF3n, la segunda pesta\xF1a es lo que ganas (se llama \xABMis bonos\xBB, \xABMis comisiones\xBB o \xABComisi\xF3n y bonos\xBB seg\xFAn tu plan) y Mis KPIs son tus indicadores. El bot\xF3n Nuevo pedido est\xE1 ahora en la pesta\xF1a Pedidos."
  },
  {
    id: "2026-11-04-plan-vendedor",
    fecha: "2026-11-04",
    roles: ["vendedor", "master"],
    titulo: "Tu plan de comisiones, en tu inicio",
    resumen: "Tu inicio muestra ahora tu plan tal como es: lo que llevas ganado este mes, lo que ganas al cumplir tu meta y una tarjeta por cada forma en que ganas, con lo que te falta para el siguiente premio."
  },
  {
    id: "2026-11-04-constructor-piezas",
    fecha: "2026-11-04",
    roles: ["master"],
    titulo: "Constructor de comisiones por piezas",
    resumen: "El esquema de cada vendedor se arma con piezas que agregas y quitas (sueldo, comisi\xF3n, premios en d\xF3lares, foodservice\u2026), con tres preguntas para empezar, un simulador que muestra de d\xF3nde sale cada d\xF3lar y avisos que no dejan guardar un error como un bono de 80 %. La propuesta en PDF muestra solo lo que el vendedor tiene."
  },
  {
    id: "2026-11-03-remuneracion-bloques",
    fecha: "2026-11-03",
    roles: ["master"],
    titulo: "Comisiones por bloques y traspaso de cartera",
    resumen: 'El esquema de cada vendedor se arma por bloques: fijo, comisi\xF3n %, bono por nivel en USD, Activaci\xF3n (en % o en d\xF3lares) y crecimiento, y foodservice con sus propios bonos y su meta en kg, con plantillas y vista previa. Nuevo en Comercial: "Traspasar cartera" (toda o algunos clientes) sin duplicados, y al desactivar un vendedor se pide su fecha de cese.'
  },
  {
    id: "2026-11-03-kroma-hold-consumibles",
    fecha: "2026-11-03",
    roles: ["master"],
    titulo: "Kroma: hold con un bot\xF3n y consumibles en ml y g",
    resumen: 'El cuajado se cierra con el bot\xF3n naranja "Hold": eliges la fecha, OK, y el bot\xF3n dice hasta cu\xE1ndo. En el cierre del d\xEDa los consumibles se anotan en ml o g (o L y kg) y se pueden escribir.'
  },
  {
    id: "2026-11-03-entrada-sin-lectura",
    fecha: "2026-11-03",
    roles: ["master"],
    titulo: 'Entrar con se\xF1al lenta ya no dice "sin rol"',
    resumen: "Si al entrar no se puede leer el perfil, GK lo intenta tres veces y, si no lo logra, dice que fue la conexi\xF3n y ofrece Reintentar, en vez de decir que la cuenta no tiene rol."
  },
  {
    id: "2026-11-03-liberar-correo",
    fecha: "2026-11-03",
    roles: ["master"],
    titulo: "Reusar el correo de quien se fue",
    resumen: "Si un correo ya est\xE1 en uso, GK dice de qui\xE9n es y, si esa persona est\xE1 inactiva, lo libera para la cuenta nueva. Sus comisiones y pagos quedan para liquidarle."
  },
  {
    id: "2026-10-29-planilla-fecha",
    fecha: "2026-10-29",
    roles: ["master"],
    titulo: "Fecha de la planilla",
    resumen: 'Al cargar una planilla en Kroma, la fecha se lee en palabras ("29 de septiembre de 2026") y no se puede guardar una fecha posterior a hoy. Si corriges la fecha, el lote y el vencimiento de su queso en cava cambian con ella.'
  },
  {
    id: "2026-10-29-rotacion-sin-vencido",
    fecha: "2026-10-29",
    roles: ["master", "gerencia", "vendedor"],
    titulo: "Rotaci\xF3n sin vencidos",
    resumen: "La rotaci\xF3n ya no cuenta como venta el producto vencido que desapareci\xF3 del anaquel, las devoluciones ni una entrega anotada dos veces. El reporte dice cu\xE1ntas unidades se descontaron y por qu\xE9."
  },
  {
    id: "2026-10-29-entrega-repetida",
    fecha: "2026-10-29",
    roles: ["merchandiser"],
    titulo: "Entregas sin repetir",
    resumen: 'Si anotaste una entrada "sin factura", el tel\xE9fono ya no te vuelve a pedir esa misma factura en la visita siguiente. Y si ves producto vencido, declara el retiro en la visita.'
  },
  {
    id: "2026-10-27-centro-notificaciones",
    fecha: "2026-10-27",
    roles: [],
    titulo: "Notificaciones por tipo",
    resumen: "Cada notificaci\xF3n empieza con su tipo: \u{1F534} Anaquel bajo, \u{1F4CB} Reporte, \u{1F916} Agente, \u{1F4E6} Operaci\xF3n y \u2728 Novedades. Ya no llegan repetidas."
  },
  {
    id: "2026-10-27-centro-notificaciones-master",
    fecha: "2026-10-27",
    roles: ["master"],
    titulo: "Centro de notificaciones",
    resumen: "En Configuraciones \u2192 Sistema eliges qu\xE9 tipo de notificaci\xF3n recibe cada rol y cada persona."
  },
  {
    id: "2026-10-24-anaquel-bajo",
    fecha: "2026-10-24",
    roles: ["master", "gerencia", "vendedor", "merchandiser"],
    titulo: "Alerta de anaquel bajo",
    resumen: "Si un punto queda con 6 unidades o menos y no se repone en la visita, ver\xE1s un rengl\xF3n rojo arriba hasta que se reponga (o 72 h)."
  }
];
var novedadesDelRol = (role, lista = NOVEDADES) => {
  const r = role === "sales_manager" || role === "director" ? "gerencia" : role;
  return lista.filter((n) => !n.roles?.length || n.roles.includes(r));
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  NOVEDADES,
  novedadesDelRol
});
