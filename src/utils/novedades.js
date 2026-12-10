// RUTA: src/utils/novedades.js — NOVEDADES DE LA APP (pedido del dueño, 27-oct-2026).
//
// Cada cambio que se publica deja aquí una entrada corta, en lenguaje de quien
// usa la app. El servidor la anuncia UNA vez por teléfono (✨ Novedades) y la
// app la muestra en su tarjeta dorada hasta que la persona la ve.
//
// Reglas para escribir una novedad:
//   · `id` único y fijo (nunca se reutiliza): fecha + palabra.
//   · `roles`: a quién le sirve (vacío = a todos). Roles: master, gerencia,
//     vendedor, merchandiser, administrador.
//   · Decisión del dueño (3-nov-2026): lo que es de administración —usuarios y
//     accesos, configuración, correcciones de datos, Kroma, comisiones y
//     pagos— va SOLO a `['master']`. Otros roles solo reciben una novedad si
//     cambia algo que ellos mismos ven o hacen en su pantalla. Ante la duda,
//     `['master']`.
//   · `titulo` de pocas palabras; `resumen` de una o dos frases: qué cambia para
//     esa persona, no cómo se hizo.
//   · Las más nuevas van ARRIBA.
//
// Se empaqueta para el servidor en `functions/handlers/generado/novedades.cjs`.

export const NOVEDADES = [
    {
        id: '2026-12-09-comision-por-cobranza',
        fecha: '2026-12-09',
        roles: ['master'],
        titulo: 'Comisión por cobranza separada de los bonos',
        resumen: 'En el Constructor, la nueva pieza calcula la gestión sobre cada pago registrado en Zoho y la puntualidad sobre los pagos dentro del plazo, incluidos los abonos. Antes, la comisión seguía el esquema del mes en que se emitió la factura. El perfil del vendedor y la liquidación muestran ambos importes por separado. Los bonos siguen midiendo las unidades facturadas.',
    },
    {
        id: '2026-11-25-liquidacion-mes-congelado',
        fecha: '2026-11-25',
        roles: ['master', 'administrador'],
        titulo: 'Pagar a un vendedor: un monto y listo',
        resumen: 'En Liquidaciones se escribe lo que se transfirió y el sistema lo reparte entre los meses (descontando lo pagado de más), lo verifica y lo registra. Un mes cerrado ya no se bloquea por cifras de hoy.',
    },
    {
        id: '2026-11-23-zoho-reintentos',
        fecha: '2026-11-23',
        roles: ['master'],
        titulo: 'Zoho: una lectura que se corta se reintenta',
        resumen: 'Cuando Zoho corta una lectura o tarda demasiado, GK lo intenta otra vez (hasta 3) antes de dar el barrido por fallido. Así el robot deja de avisar por cortes pasajeros de Zoho.',
    },
    {
        id: '2026-11-22-trazabilidad',
        fecha: '2026-11-22',
        roles: ['master', 'administrador'],
        titulo: 'Trazabilidad: de la leche al anaquel',
        resumen: 'Escribe la fecha de vencimiento del empaque o el lote y ves de qué leche salió (productores y parámetros), cómo se produjo, cuánto se guardó antes de envasar, a dónde se despachó, a qué clientes pudo llegar y cuánto queda en anaqueles. En GK está en «Trazabilidad» y en Kroma, en Administración. Se puede bajar en PDF.',
    },
    {
        id: '2026-11-21-mano-bolsas-1kg',
        fecha: '2026-11-21',
        roles: ['master', 'administrador'],
        titulo: 'En la mano: las bolsas de 1 kg en bolsas',
        resumen: 'Lo que el mercaderista retira y entrega en bolsas de 1 kg se muestra como «1 bolsa de 1 kg», no como 4 unidades, en «En la mano», en la alerta roja y en el reporte de la visita. Cada bolsa sale de su propio retiro.',
    },
    {
        id: '2026-11-21-competencia-reporte',
        fecha: '2026-11-21',
        roles: ['merchandiser', 'master'],
        titulo: 'Competencia en el reporte: sin trampas',
        resumen: 'En el paso de competencia ahora puedes marcar «No hay competencia» si el anaquel no tiene ninguna, y un nuevo entrante declarado ya cuenta para continuar. El precio del nuevo entrante acepta coma (9,50). No hace falta anotar un competidor con precio de $1.',
    },
    {
        id: '2026-11-20-recepcion-retiro-mercaderista',
        fecha: '2026-11-20',
        roles: ['master', 'administrador'],
        titulo: 'Recibir el camión cuando el mercaderista se queda con una parte',
        resumen: 'Al recibir un despacho en Frimaca ahora puedes decir con cuánto se quedó el mercaderista para despacharlo de una vez. Todo se recibe y eso sale como picking a su nombre. En «En la mano» cada retiro dice si ya lo entregó, completo o en parte, y es alerta roja si pasan 2 días sin entregarlo o si entrega sin retiro anotado.',
    },
    {
        id: '2026-11-19-vencimiento-conteo-viejo',
        fecha: '2026-11-19',
        roles: ['master', 'gerencia'],
        titulo: 'El aviso de «por vencer» ya no usa conteos viejos',
        resumen: 'El robot solo dice «N unidades por vencer» si el punto se contó hace poco (su frecuencia de visita + 3 días). Si el último conteo es más viejo, el aviso dice «sin visita desde…» y no suma unidades, porque no se sabe cuántas quedan.',
    },
    {
        id: '2026-11-19-facturado-sin-entrega',
        fecha: '2026-11-19',
        roles: ['master', 'gerencia', 'administrador'],
        titulo: 'Alerta roja también por lo facturado de más',
        resumen: 'Si una factura lleva más unidades de las que el mercaderista entregó, o ninguna visita registra su entrega, Administración ve la franja roja igual que con una entrega sin factura, y en «En la mano» se dice cuántas sobran.',
    },
    {
        id: '2026-11-19-factura-recien-llegada',
        fecha: '2026-11-19',
        roles: ['master'],
        titulo: 'Una factura recién emitida ya no sale como «borrada en Zoho»',
        resumen: 'Si María José emitía una factura justo mientras GK revisaba Zoho, GK la marcaba como «ya no existe en Zoho» y la sacaba de la cartera hasta la siguiente revisión. Ahora espera a la siguiente revisión antes de juzgarla.',
    },
    {
        id: '2026-11-19-en-la-mano',
        fecha: '2026-11-19',
        roles: ['master', 'gerencia', 'administrador'],
        titulo: 'Lo que el mercaderista tiene en la mano',
        resumen: 'Nueva pantalla «En la mano» (Mercaderistas, y pestaña en Administración): cruza lo retirado de Frimaca, lo entregado según sus visitas y lo facturado en Zoho, y lista las entregas que faltan por facturar; si una entrega de un día anterior no tiene factura, Administración ve una alerta roja. Un retiro del mercaderista ya no se anota con «Descontar»: se registra como picking, diciendo quién lo retiró.',
    },
    {
        id: '2026-11-19-retiro-destino',
        fecha: '2026-11-19',
        roles: ['merchandiser'],
        titulo: 'Qué hiciste con lo que retiraste',
        resumen: 'Cuando retiras producto de un anaquel, la visita te pregunta si te lo llevas para devolver (va al camión) o si lo pusiste en otro punto de venta.',
    },
    {
        id: '2026-11-19-kroma-fluido',
        fecha: '2026-11-19',
        roles: ['master'],
        titulo: 'Kroma: inicio sin repetidos y botones abajo',
        resumen: 'Arriba, una alerta por cada producción en proceso que la abre en su paso; «por envasar» es un renglón que se despliega. En el teléfono, botones abajo con las pantallas de cada oficio y «Más».',
    },
    {
        id: '2026-11-19-kroma-facil',
        fecha: '2026-11-19',
        roles: ['master'],
        titulo: 'Kroma más fácil para la planta',
        resumen: 'En Producción y Leche, dejar el dedo en + o − hace correr la cantidad y tocar el número abre el teclado (acepta coma). Cada paso dice en una línea lo que pide la ficha y el resto queda plegado. El pH y la temperatura de la cuajada se anotan al sacarla, con el tiempo que midió la app (se puede corregir). A la quesera ya no le aparecen avisos de insumos (siguen llegando a administración), y el teléfono recuerda quién entró.',
    },
    {
        id: '2026-11-18-pdf-rapido',
        fecha: '2026-11-18',
        roles: [],
        titulo: 'Los PDF salen al instante y con nombre',
        resumen: 'El botón «Descargar PDF» arma el archivo en segundos y en el teléfono abre el menú para guardarlo, mandarlo por WhatsApp o imprimirlo. Cada archivo lleva su nombre, por ejemplo «Lacteoca - Estado de cuenta - 18-11-2026.pdf».',
    },
    {
        id: '2026-11-18-cxp-pdf',
        fecha: '2026-11-18',
        roles: ['master', 'gerencia'],
        titulo: 'Cuentas por pagar en PDF',
        resumen: 'En el Tablero, tarjeta Cuentas por pagar, el botón «Exportar en PDF» descarga la lista completa: personal y proveedores, cada uno con sus facturas, lo vencido y la próxima nómina.',
    },
    {
        id: '2026-11-18-cxp-numero-repetido',
        fecha: '2026-11-18',
        roles: ['master'],
        titulo: 'Cuentas por pagar: números repetidos',
        resumen: 'Si dos proveedores usan el mismo número de factura en Zoho, GK ya muestra las dos. Antes la segunda no aparecía en la lista.',
    },
    {
        id: '2026-11-18-conciliar-por-comando',
        fecha: '2026-11-18',
        roles: ['master'],
        titulo: 'Claude puede conciliar con Zoho por ti',
        resumen: 'Cuando le pidas actualizar GK con Zoho, Claude corre la misma conciliación del botón de Integraciones y te dice el resultado, sin que tengas que abrir la app.',
    },
    {
        id: '2026-11-17-cxp-por-proveedor',
        fecha: '2026-11-17',
        roles: ['master'],
        titulo: 'Cuentas por pagar: un renglón por proveedor',
        resumen: 'En el Tablero, Cuentas por pagar muestra cada proveedor o persona una sola vez con lo que se le debe en total. Al tocarlo se abren sus facturas.',
    },
    {
        id: '2026-11-16-campanita-reportes-quiebres',
        fecha: '2026-11-16',
        roles: ['master'],
        titulo: 'Avisos según tus políticas, y tu teléfono no se pierde',
        resumen: 'Los avisos de reportes llegan a los roles que marcaste en Alertas → «Nuevo reporte», y los quiebres quedan también en la campanita. Entrar a Kroma en el mismo teléfono ya no le quita los avisos al máster.',
    },
    {
        id: '2026-11-16-editar-reporte-completo',
        fecha: '2026-11-16',
        roles: ['master'],
        titulo: 'Corriges todo el reporte de visita',
        resumen: 'En Reportes de anaquel → Editar cambias lotes y cantidades, quiebre, entregas con su factura, retiro, PVP, hora real de la visita, punto de venta, mercaderista, competencia y notas. Cada corrección queda anotada con lo que decía antes.',
    },
    {
        id: '2026-11-16-alertas-agente-detalle',
        fecha: '2026-11-16',
        roles: ['master', 'gerencia'],
        titulo: 'Las alertas del agente se abren completas',
        resumen: 'Al tocar una alerta del agente sobre el anaquel (sin salida, vencimiento, surtir más, entregas) se abre su detalle: el punto de venta, las visitas, los lotes y qué hacer.',
    },
    {
        id: '2026-11-13-leche-factura',
        fecha: '2026-11-13',
        roles: ['master'],
        titulo: 'La leche se revisa contra su factura de Zoho',
        resumen: 'Cada noche Kroma busca la factura de cada recepción de leche (Los Gilgares y Masparrito). Si el precio por litro es otro, lo anota en el reporte diario; en modo real corrige la recepción y el costo del lote, y se puede revertir. Empieza en simulación.',
    },
    {
        id: '2026-11-12-asiento-permisos-zoho',
        fecha: '2026-11-12',
        roles: ['master'],
        titulo: 'El asiento mensual dice qué permiso de Zoho falta',
        resumen: 'Si Kroma no puede leer de Zoho las facturas de proveedor, los gastos o los diarios del mes, la simulación lo dice con el permiso que hay que agregar. En real, el asiento no se crea hasta que se lea todo.',
    },
    {
        id: '2026-11-12-asiento-correo-aprobacion',
        fecha: '2026-11-12',
        roles: ['master'],
        titulo: 'El asiento mensual avisa por correo',
        resumen: 'Cuando el asiento de inventario quede en Zoho como borrador, Kroma escribe al correo de aprobación (con copia a quien pongas) con las líneas, el inventario final y la diferencia con Zoho. Si no se crea, escribe el motivo. Hay un botón «Correo de prueba» en Inventario valorado → Zoho.',
    },
    {
        id: '2026-11-12-asiento-mensual',
        fecha: '2026-11-12',
        roles: ['master'],
        titulo: 'Asiento mensual de inventario a Zoho',
        resumen: 'Inventario valorado → Zoho: un solo asiento por mes, en borrador, con lo producido, lo vendido, las mermas, la mano de obra y los materiales. Arranca en simulación; se crea en Zoho cuando lo actives.',
    },
    {
        id: '2026-11-12-bobina-ajuste-peso',
        fecha: '2026-11-12',
        roles: ['master'],
        titulo: 'Ajustar un rollo por su peso',
        resumen: 'Inventario valorado → Materiales: la bobina abre marcada «pendiente de ajuste». Con el peso del rollo empezado y el de uno nuevo, «Ajustar» calcula los metros que quedan y corrige su valor.',
    },
    {
        id: '2026-11-12-mano-de-obra-lote',
        fecha: '2026-11-12',
        roles: ['master'],
        titulo: 'Mano de obra en el costo del queso',
        resumen: 'Inventario valorado → Mano de obra: lo pagado a la gente de planta en Zoho se reparte entre los kg producidos y envasados del mes. Durante el mes con la tasa del mes anterior; al cierre, con lo real.',
    },
    {
        id: '2026-11-12-materiales-valorados',
        fecha: '2026-11-12',
        roles: ['master'],
        titulo: 'Insumos y empaques con su valor',
        resumen: 'Inventario valorado → Materiales: cada compra, consumo y corrección de insumos, empaques y consumibles queda con su valor (promedio de compras). Ahí se fija también el flete de la leche por viaje según el productor, que se suma al costo de cada lote.',
    },
    {
        id: '2026-11-12-reposiciones-inventario',
        fecha: '2026-11-12',
        roles: ['master'],
        titulo: 'Reposiciones de Caracas en el inventario',
        resumen: 'Lo que el mercaderista repone en un punto de venta (devolución con reposición en GK) sale de la bodega Caracas como reposición, no como venta, junto con las facturas de cada noche.',
    },
    {
        id: '2026-11-12-facturas-inventario',
        fecha: '2026-11-12',
        roles: ['master'],
        titulo: 'Las facturas de Zoho descuentan el inventario',
        resumen: 'En Inventario valorado → Facturas se simula y se activa el descuento de la bodega Caracas con cada factura, primero lo que vence antes. Lo que no alcanza queda pendiente y a la vista. El reporte diario avisa los lotes a 15 días o menos de vencer.',
    },
    {
        id: '2026-11-12-bodega-caracas',
        fecha: '2026-11-12',
        roles: ['master'],
        titulo: 'Bodega Caracas y consumo interno',
        resumen: 'El inventario valorado junta lo que va en camino, lo de ACC y lo entregado sin factura en una sola bodega Caracas. El picking ya no es venta: la venta será la factura. El autoconsumo y las muestras salen como consumo interno, cada uno a su cuenta.',
    },
    {
        id: '2026-11-12-presentacion-con-tamano',
        fecha: '2026-11-12',
        roles: ['master'],
        titulo: 'Envasados con su tamaño',
        resumen: 'Al envasar, cada partida se guarda como «… · 250 g» o «… · 1 kg». El inventario valorado ya no mezcla las bolsas de 1 kg con las de 250 g. Se corrigieron los envasados del 5, 10 y 11 de noviembre.',
    },
    {
        id: '2026-11-12-inventario-caracas-admin',
        fecha: '2026-11-12',
        roles: ['administrador', 'master'],
        titulo: 'Almacén en Administración',
        resumen: 'Administración tiene la pestaña «Almacén», como el máster, gerencia y el vendedor: recibe el camión, da entradas, descuenta, corrige (también lotes cerrados) y registra pickings, igual que el máster. Corregir o borrar el historial de movimientos sigue siendo solo del máster, desde la pista del lote.',
    },
    {
        id: '2026-11-04-liquidacion-verificada',
        fecha: '2026-11-04',
        roles: ['master'],
        titulo: 'Pagar comisiones y bonos con cruces de verificación',
        resumen: 'Antes de pagar, Liquidaciones vuelve a sumar cada cifra por otro camino: lo que ve el vendedor, factura por factura, escalones, semanas y pagos. Si algo no cuadra no deja pagar, y el comprobante guarda la foto del cálculo con su firma.',
    },
    {
        id: '2026-11-04-vendedor-ordenado',
        fecha: '2026-11-04',
        roles: ['vendedor', 'master'],
        titulo: 'Tu página, más ordenada',
        resumen: 'Mi Semana es tu gestión, la segunda pestaña es lo que ganas (se llama «Mis bonos», «Mis comisiones» o «Comisión y bonos» según tu plan) y Mis KPIs son tus indicadores. El botón Nuevo pedido está ahora en la pestaña Pedidos.',
    },
    {
        id: '2026-11-04-plan-vendedor',
        fecha: '2026-11-04',
        roles: ['vendedor', 'master'],
        titulo: 'Tu plan de comisiones, en tu inicio',
        resumen: 'Tu inicio muestra ahora tu plan tal como es: lo que llevas ganado este mes, lo que ganas al cumplir tu meta y una tarjeta por cada forma en que ganas, con lo que te falta para el siguiente premio.',
    },
    {
        id: '2026-11-04-constructor-piezas',
        fecha: '2026-11-04',
        roles: ['master'],
        titulo: 'Constructor de comisiones por piezas',
        resumen: 'El esquema de cada vendedor se arma con piezas que agregas y quitas (sueldo, comisión, premios en dólares, foodservice…), con tres preguntas para empezar, un simulador que muestra de dónde sale cada dólar y avisos que no dejan guardar un error como un bono de 80 %. La propuesta en PDF muestra solo lo que el vendedor tiene.',
    },
    {
        id: '2026-11-03-remuneracion-bloques',
        fecha: '2026-11-03',
        roles: ['master'],
        titulo: 'Comisiones por bloques y traspaso de cartera',
        resumen: 'El esquema de cada vendedor se arma por bloques: fijo, comisión %, bono por nivel en USD, Activación (en % o en dólares) y crecimiento, y foodservice con sus propios bonos y su meta en kg, con plantillas y vista previa. Nuevo en Comercial: "Traspasar cartera" (toda o algunos clientes) sin duplicados, y al desactivar un vendedor se pide su fecha de cese.',
    },
    {
        id: '2026-11-03-kroma-hold-consumibles',
        fecha: '2026-11-03',
        roles: ['master'],
        titulo: 'Kroma: hold con un botón y consumibles en ml y g',
        resumen: 'El cuajado se cierra con el botón naranja "Hold": eliges la fecha, OK, y el botón dice hasta cuándo. En el cierre del día los consumibles se anotan en ml o g (o L y kg) y se pueden escribir.',
    },
    {
        id: '2026-11-03-entrada-sin-lectura',
        fecha: '2026-11-03',
        roles: ['master'],
        titulo: 'Entrar con señal lenta ya no dice "sin rol"',
        resumen: 'Si al entrar no se puede leer el perfil, GK lo intenta tres veces y, si no lo logra, dice que fue la conexión y ofrece Reintentar, en vez de decir que la cuenta no tiene rol.',
    },
    {
        id: '2026-11-03-liberar-correo',
        fecha: '2026-11-03',
        roles: ['master'],
        titulo: 'Reusar el correo de quien se fue',
        resumen: 'Si un correo ya está en uso, GK dice de quién es y, si esa persona está inactiva, lo libera para la cuenta nueva. Sus comisiones y pagos quedan para liquidarle.',
    },
    {
        id: '2026-10-29-planilla-fecha',
        fecha: '2026-10-29',
        roles: ['master'],
        titulo: 'Fecha de la planilla',
        resumen: 'Al cargar una planilla en Kroma, la fecha se lee en palabras ("29 de septiembre de 2026") y no se puede guardar una fecha posterior a hoy. Si corriges la fecha, el lote y el vencimiento de su queso en cava cambian con ella.',
    },
    {
        id: '2026-10-29-rotacion-sin-vencido',
        fecha: '2026-10-29',
        roles: ['master', 'gerencia', 'vendedor'],
        titulo: 'Rotación sin vencidos',
        resumen: 'La rotación ya no cuenta como venta el producto vencido que desapareció del anaquel, las devoluciones ni una entrega anotada dos veces. El reporte dice cuántas unidades se descontaron y por qué.',
    },
    {
        id: '2026-10-29-entrega-repetida',
        fecha: '2026-10-29',
        roles: ['merchandiser'],
        titulo: 'Entregas sin repetir',
        resumen: 'Si anotaste una entrada "sin factura", el teléfono ya no te vuelve a pedir esa misma factura en la visita siguiente. Y si ves producto vencido, declara el retiro en la visita.',
    },
    {
        id: '2026-10-27-centro-notificaciones',
        fecha: '2026-10-27',
        roles: [],
        titulo: 'Notificaciones por tipo',
        resumen: 'Cada notificación empieza con su tipo: 🔴 Anaquel bajo, 📋 Reporte, 🤖 Agente, 📦 Operación y ✨ Novedades. Ya no llegan repetidas.',
    },
    {
        id: '2026-10-27-centro-notificaciones-master',
        fecha: '2026-10-27',
        roles: ['master'],
        titulo: 'Centro de notificaciones',
        resumen: 'En Configuraciones → Sistema eliges qué tipo de notificación recibe cada rol y cada persona.',
    },
    {
        id: '2026-10-24-anaquel-bajo',
        fecha: '2026-10-24',
        roles: ['master', 'gerencia', 'vendedor', 'merchandiser'],
        titulo: 'Alerta de anaquel bajo',
        resumen: 'Si un punto queda con 6 unidades o menos y no se repone en la visita, verás un renglón rojo arriba hasta que se reponga (o 72 h).',
    },
];

// Las novedades que le tocan a un rol ('sales_manager' y 'director' = gerencia).
export const novedadesDelRol = (role, lista = NOVEDADES) => {
    const r = (role === 'sales_manager' || role === 'director') ? 'gerencia' : role;
    return lista.filter(n => !n.roles?.length || n.roles.includes(r));
};
