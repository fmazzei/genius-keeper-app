// RUTA: functions/handlers/facturaSync.js
//
// Lógica COMPARTIDA de sincronización de una factura de Zoho Books hacia
// `facturas_vendedor`. La usan DOS caminos, para que ambos hagan exactamente lo
// mismo (una sola fuente de verdad, sin drift):
//   1. El webhook en tiempo real (`webhooks.js` → sincronizarFacturaDesdeZoho),
//      cuando Zoho empuja un evento.
//   2. La conciliación bajo demanda (`zohoReconcile.js` → reconciliarFacturasZoho),
//      cuando el admin pulsa "Actualizar facturas desde Zoho" y GK CONSULTA la
//      API de Zoho para traer el estado real de cada factura.
//
// Resolver vendedor (por cartera → salesperson), período de empleo / recuperada,
// tasa-cohorte, y la comisión al pagar viven aquí. Idempotente: mismo INV = mismo
// doc (ID determinista = número normalizado); respeta el tombstone de facturas
// bloqueadas (eliminadas/anuladas por un admin).

const functions = require("firebase-functions");
const admin = require("firebase-admin");
const { configDelVendedor, mesCohorteFromDate, periodoCohorteFromDate, diffDias, DEFAULT_COMMISSION_CONFIG } = require('./commissionEngine');
const { congelarTasaCohorte, procesarPagoFactura, normalizeCustomerKey } = require('./facturaCommissionOps');
const { vendedorDelCarnetEnFecha, tieneTraspasos } = require('./traspasoReglas');
const { getAccessToken, listInvoicePayments } = require('./zohoApi');

async function consultarPagosWebhook(invoiceId, organizationId) {
    const snap = await admin.firestore().doc('zoho_secure/creds').get();
    const creds = snap.data() || {};
    const accessToken = await getAccessToken(creds);
    return listInvoicePayments({ accessToken, organizationId, dataCenter: creds.dataCenter, invoiceId });
}

async function sincronizarPagosCobranza({ invoice, appConfig, opts, vendedor, facturaData, existingData, targetRef }) {
    if (!vendedor || facturaData.recuperada || existingData?.esReposicion || !facturaData.periodoCohorte
        || configDelVendedor(vendedor.data, facturaData.periodoCohorte).cobranzaDirecta?.activo !== true) return;
    const id = facturaData.zohoInvoiceId;
    if (!id || invoice.currency_code !== 'USD' || ['draft', 'void'].includes(invoice.status)) return;

    const anterior = existingData?.pagosCobranzaConsultadosEn?.toMillis?.() || 0;
    const consultadosEn = admin.firestore.Timestamp.now();
    const cambios = !existingData || facturaData.balance !== existingData.balance
        || facturaData.monto !== existingData.monto || facturaData.estado !== existingData.estado;
    const teniaPagos = (existingData?.pagosCobranza || []).length > 0;
    const tieneMovimientos = facturaData.estado === 'pagada' || facturaData.balance < facturaData.monto;
    if (!teniaPagos && !tieneMovimientos) return;
    if (opts.fetchInvoicePayments && !cambios && consultadosEn.toMillis() - anterior < 24 * 60 * 60 * 1000) return;

    try {
        const pagos = opts.fetchInvoicePayments
            ? await opts.fetchInvoicePayments(id)
            : await consultarPagosWebhook(id, appConfig.zohoOrgIdLacteoca);
        if (!pagos) return; // tope de la conciliación: se reintenta en la próxima pasada
        const pagosCobranza = pagos.flatMap(pago => {
            const aplicacionId = pago.invoice_payment_id || pago.payment_id;
            const fecha = String(pago.date || '');
            const monto = Number(pago.amount);
            if (!aplicacionId || !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !(monto > 0) || !Number.isFinite(monto)) return [];
            return [{ id: `${id}:${aplicacionId}`, fecha, monto }];
        });
        await admin.firestore().runTransaction(async tx => {
            const actual = (await tx.get(targetRef)).data();
            if (!actual || actual.vendedorId !== vendedor.id || actual.zohoInvoiceId !== id
                || (actual.pagosCobranzaConsultadosEn?.toMillis?.() || 0) >= consultadosEn.toMillis()) return;
            tx.update(targetRef, { pagosCobranza, pagosCobranzaConsultadosEn: consultadosEn });
        });
    } catch (e) {
        // Las facturas siguen conciliándose. Ante un error conservamos el último
        // detalle verificado, sin sustituirlo por el total de la factura.
        functions.logger.warn('No se pudieron verificar pagos de factura en Zoho', { id, codigo: e.response?.status || e.code || 'error' });
        if (opts.stats) opts.stats.pagosCobranzaErrores = (opts.stats.pagosCobranzaErrores || 0) + 1;
    }
}

const toDate = (value) => {
    if (!value) return null;
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
};

// Razón social CANÓNICA: el customer_name de Zoho SIN el paréntesis final de
// sucursal. "Central Madeirense, C.A. (Santa Marta)" → "Central Madeirense, C.A.".
// Agrupa las sucursales de una misma razón social por nombre (respaldo cuando no
// hay RIF).
function stripSucursal(name) {
    return String(name || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
}

// RIF venezolano: letra (J/G/V/E/P/C) + 7-9 dígitos + dígito verificador, con o
// sin guiones/espacios. Es la identidad REAL de la razón social. Se busca en
// cualquier campo de texto del contacto/factura (dirección fiscal, campos
// personalizados, tax_reg_no). Devuelve el RIF normalizado "J-00006275-7" o null.
const RIF_RE = /\b([JGVEPCjgvepc])[-\s]?(\d{7,9})[-\s]?(\d)\b/;
function extraerRif(...fuentes) {
    for (const f of fuentes) {
        if (!f) continue;
        const s = typeof f === 'string' ? f : JSON.stringify(f);
        const m = s.match(RIF_RE);
        if (m) return `${m[1].toUpperCase()}-${m[2]}-${m[3]}`;
    }
    return null;
}
// Clave estable del RIF para docId / índice (sin guiones, mayúsculas).
function rifKey(rif) {
    return String(rif || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// ── kg → UNIDADES ────────────────────────────────────────────────────────────
//
// La "unidad" de GK (la que cuenta a la meta y a la comisión) es la presentación
// de venta al detal — `settings/appConfig.ourProductWeight_g`, 250 g por defecto.
// Foodservice, en cambio, se factura en Zoho POR KILO (p.ej. "Chèvre Bolsa 1 Kg",
// 50.00 kg a $19,20/kg). Tomar esa cantidad tal cual contaba 50 unidades cuando
// en realidad son 200 (50 kg ÷ 0,25 kg). Se normaliza por la unidad de la línea.
const GRAMOS_POR_UNIDAD_DEFAULT = 250;

// Cuántas unidades de venta de GK equivale 1 de la unidad con que Zoho factura
// ese artículo. 1 kg = 4 uds de 250 g; "und"/vacío = 1 (ya está en unidades).
function factorUnidadZoho(unidad, gramosPorUnidad) {
    const g = Number(gramosPorUnidad) > 0 ? Number(gramosPorUnidad) : GRAMOS_POR_UNIDAD_DEFAULT;
    // Se ignoran puntos y espacios: Zoho puede traer "kg", "Kg.", "KGS", "Kg ".
    const u = String(unidad || '').trim().toLowerCase().replace(/[.\s]/g, '');
    if (/^(kg|kgs|kilo|kilos|kilogramo|kilogramos)$/.test(u)) return 1000 / g;
    if (/^(g|gr|grs|gramo|gramos)$/.test(u))                  return 1 / g;
    return 1; // und / pcs / caja / sin unidad → ya viene en unidades de venta
}

// Peso del empaque escrito en el NOMBRE del artículo ("Chèvre Original 3 Kg P3",
// "Chèvre Bolsa 1 Kg", "… 250 g"), en gramos. null si no lo trae.
function gramosDelNombre(nombre) {
    const m = String(nombre || '').match(/(\d+(?:[.,]\d+)?)\s*(kg|kgs|kilo|kilos|g|gr|grs|gramos)\b/i);
    if (!m) return null;
    const n = Number(m[1].replace(',', '.'));
    if (!(n > 0)) return null;
    return /^k/i.test(m[2]) ? n * 1000 : n;
}

// Unidades de 250 g de una línea. Si el nombre del artículo dice su peso (bolsa
// de 1 kg, de 3 kg), la cantidad es de EMPAQUES y se multiplica por su peso: la
// bolsa de 3 kg facturada "1 kg" a $57,60 (INV-001760) son 12 uds, no 4. Sin
// peso en el nombre, manda la unidad de la línea (kg → 4 uds por kg).
function unidadesDeLinea(item, gramosPorUnidad) {
    const q = Number(item?.quantity) || 0;
    if (!q) return 0;
    const g = Number(gramosPorUnidad) > 0 ? Number(gramosPorUnidad) : GRAMOS_POR_UNIDAD_DEFAULT;
    const peso = gramosDelNombre(item?.name || item?.item_name || item?.description);
    if (peso) return q * peso / g;
    return q * factorUnidadZoho(item?.unit, gramosPorUnidad);
}

/** Suma las unidades de venta de un arreglo de `line_items` de Zoho. */
function unidadesDeLineItems(items, gramosPorUnidad) {
    return (items || []).reduce((s, it) => s + unidadesDeLinea(it, gramosPorUnidad), 0);
}

/**
 * Resuelve el vendedor por CARTERA: mapea la razón social de la factura
 * (`customer_name`) al vendedor dueño de ese cliente (`zoho_customer_map`).
 * Vía PRINCIPAL de atribución; el salesperson de Zoho queda como respaldo.
 */
async function resolveVendedorPorRazonSocial(customerName) {
    const key = normalizeCustomerKey(customerName);
    if (!key) return null;
    const mapSnap = await admin.firestore().doc(`zoho_customer_map/${key}`).get();
    if (!mapSnap.exists) return null;
    const vendedorId = mapSnap.data().vendedorId;
    if (!vendedorId) return null;
    const vSnap = await admin.firestore().doc(`users_metadata/${vendedorId}`).get();
    return vSnap.exists ? { id: vendedorId, data: vSnap.data() } : null;
}

/**
 * Resuelve el vendedor SIN tocar la BD, usando datos pre-cargados una sola vez
 * (para la conciliación masiva). `preload` = { customerMap: Map(claveRazonSocial
 * → vendedorId), vendedorById: Map(id → data), vendedores: [{id, ...data}] }.
 */
function resolveVendedorFromPreload(invoice, preload) {
    // 1) POR CARNET (customer_id) — llave ESTABLE, vía principal. No depende de
    //    cómo esté escrito el nombre. Si el cliente está marcado "oficina" (sin
    //    comisión, a propósito), se resuelve como SIN vendedor sin advertir.
    const cid = invoice.customer_id != null && invoice.customer_id !== '' ? String(invoice.customer_id) : null;
    if (cid && preload.clienteMap && preload.clienteMap.has(cid)) {
        const c = preload.clienteMap.get(cid);
        // Traspaso con fecha de corte: la factura es del vendedor que tenía el
        // cliente en su fecha (el historial no se mueve con el traspaso).
        if (tieneTraspasos(c)) {
            const pago = invoice.status === 'paid' ? (invoice.last_payment_date || invoice.payment_date || null) : null;
            const { vendedorId: dueno, porTraspaso } = vendedorDelCarnetEnFecha(c, invoice.date, invoice.invoice_number, pago);
            if (porTraspaso) {
                if (dueno && preload.vendedorById.has(dueno)) return { id: dueno, data: preload.vendedorById.get(dueno) };
                if (!dueno) return null;
            }
        }
        if (c.esOficina) return null; // oficina: sin vendedor, intencional
        if (c.vendedorId && preload.vendedorById.has(c.vendedorId)) {
            return { id: c.vendedorId, data: preload.vendedorById.get(c.vendedorId) };
        }
    }
    // 2) Respaldo: por razón social (nombre) — webhook / transición.
    const key = normalizeCustomerKey(invoice.customer_name);
    const vid = key ? preload.customerMap.get(key) : null;
    if (vid && preload.vendedorById.has(vid)) {
        return { id: vid, data: preload.vendedorById.get(vid) };
    }
    // 3) Respaldo: salesperson de Zoho.
    const name = (invoice.salesperson_name || '').trim().toLowerCase();
    if (name) {
        const m = preload.vendedores.find(v => {
            const zn = (v.zohoSalespersonName || v.name || '').trim().toLowerCase();
            return zn && zn === name;
        });
        if (m) return { id: m.id, data: m };
    }
    return null;
}

/** ¿El cliente (por carnet) está marcado "oficina" (sin comisión, a propósito)? */
function esClienteOficina(invoice, preload) {
    const cid = invoice.customer_id != null && invoice.customer_id !== '' ? String(invoice.customer_id) : null;
    return !!(cid && preload.clienteMap && preload.clienteMap.get(cid)?.esOficina);
}

/** Resuelve el vendedor por `salesperson_name` de Zoho (respaldo). */
async function resolveVendedor(salespersonName) {
    const name = (salespersonName || '').trim().toLowerCase();
    if (!name) return null;
    const vendedoresSnap = await admin.firestore()
        .collection('users_metadata')
        .where('role', '==', 'vendedor')
        .get();
    const match = vendedoresSnap.docs.find(d => {
        const data = d.data();
        const zohoName = (data.zohoSalespersonName || data.name || '').trim().toLowerCase();
        return zohoName && zohoName === name;
    });
    return match ? { id: match.id, data: match.data() } : null;
}

/**
 * Verifica que la factura pertenezca a la organización de Zoho Books de
 * Lacteoca. Si no hay `zohoOrgIdLacteoca` configurado o el payload no trae
 * `organization_id`, no se bloquea (no se puede validar).
 */
function esOrganizacionLacteoca(appConfig, body, invoice) {
    const orgIdEsperado = appConfig.zohoOrgIdLacteoca;
    if (!orgIdEsperado) return true;
    const orgId = body?.organization_id || invoice?.organization_id || null;
    if (!orgId) return true;
    return String(orgId) === String(orgIdEsperado);
}

/**
 * Núcleo idempotente de sincronización de UNA factura de Zoho → `facturas_vendedor`.
 * Crea o actualiza el documento (ID determinista = número normalizado; con
 * fallback a un doc legacy de ID aleatorio). Congela la tasa-cohorte una sola
 * vez, y al pasar a PAGADA calcula la comisión (`procesarPagoFactura`).
 *
 * @param {object} invoice   - objeto factura de Zoho (webhook o API v3).
 * @param {object} appConfig - settings/appConfig (para el filtro de organización).
 * @param {object} opts      - { body } payload completo del webhook (para org id).
 * @returns {Promise<{status:'ok'|'blocked'|'foreign'|'invalid', created?:boolean,
 *   becamePaid?:boolean, estado?:string, vendedorId?:string|null, facturaId?:string}>}
 */
async function upsertFacturaFromZoho(invoice, appConfig, opts = {}) {
    if (!invoice || !invoice.invoice_number) return { status: 'invalid' };

    if (!esOrganizacionLacteoca(appConfig, opts.body || invoice, invoice)) {
        return { status: 'foreign' };
    }

    // Atribución: cartera (razón social) → salesperson (respaldo). En la
    // conciliación masiva se pasan datos PRE-CARGADOS (opts.preload) para resolver
    // en memoria y NO consultar la BD por cada factura (era el cuello de botella).
    let vendedor;
    if (opts.forzarVendedorId) {
        // Factura EMITIDA DESDE GK: el dueño es quien la creó con su sesión, sin
        // depender de que el cliente esté vinculado o del salesperson de Zoho.
        const vSnap = await admin.firestore().doc(`users_metadata/${opts.forzarVendedorId}`).get();
        vendedor = vSnap.exists ? { id: vSnap.id, data: vSnap.data() } : null;
    } else if (opts.preload) {
        vendedor = resolveVendedorFromPreload(invoice, opts.preload);
    } else {
        vendedor = await resolveVendedorPorRazonSocial(invoice.customer_name);
        if (!vendedor) vendedor = await resolveVendedor(invoice.salesperson_name);
        // Webhook: si el carnet tuvo un traspaso con fecha de corte, manda la fecha.
        const cidW = invoice.customer_id != null && invoice.customer_id !== '' ? String(invoice.customer_id) : null;
        if (cidW) {
            try {
                const cs = await admin.firestore().doc(`clientes_zoho/${cidW.replace(/\//g, '-')}`).get();
                const c = cs.exists ? cs.data() : null;
                if (tieneTraspasos(c)) {
                    const pago = invoice.status === 'paid' ? (invoice.last_payment_date || invoice.payment_date || null) : null;
                    const { vendedorId: dueno, porTraspaso } = vendedorDelCarnetEnFecha(c, invoice.date, invoice.invoice_number, pago);
                    if (porTraspaso && dueno && dueno !== vendedor?.id) {
                        const vs = await admin.firestore().doc(`users_metadata/${dueno}`).get();
                        if (vs.exists) vendedor = { id: dueno, data: vs.data() };
                    }
                }
            } catch (e) { /* sin el carnet, la resolución de siempre */ }
        }
    }

    // Conciliación POR VENDEDOR: descarta de inmediato las facturas de otros
    // vendedores ANTES de tocar la BD (tombstone/doc), para que el barrido scoped
    // sea barato (solo las del vendedor pagan lecturas/escrituras).
    if (opts.onlyVendedorId && (vendedor?.id || null) !== opts.onlyVendedorId) {
        return { status: 'other_vendor' };
    }

    // Tombstone: factura eliminada por un admin. La decisión se toma MÁS ABAJO,
    // cuando ya se sabe si el documento existe todavía en GK (ver el bloque
    // "Tombstone" junto a `existingData`).
    const blockKey = String(invoice.invoice_number).trim().replace(/\//g, '-');
    const blockSnap = await admin.firestore().doc(`facturas_bloqueadas/${blockKey}`).get();

    const estado = invoice.status === 'paid' ? 'pagada'
        : invoice.status === 'overdue' ? 'vencida'
        : 'pendiente';

    const fechaFactura  = toDate(invoice.date);
    const vencimiento   = toDate(invoice.due_date);
    const diasCredito   = diffDias(fechaFactura, vencimiento);
    const mesCohorte    = mesCohorteFromDate(fechaFactura);
    // Fecha de pago REAL de Zoho (día en que el cliente realmente pagó), NO el
    // momento en que GK procesa/concilia. Sin esto, una factura de 2025
    // conciliada en 2026 quedaba con fechaPago = "hoy" → días de pago inflados a
    // cientos de días (bug del "+77/+221 días"). `last_payment_date` viene en el
    // listado de facturas de Zoho cuando están pagadas.
    const fechaPagoZoho = toDate(invoice.last_payment_date) || toDate(invoice.payment_date) || null;

    const { periodKey: periodoCohorte, recuperada } = vendedor
        ? periodoCohorteFromDate(vendedor.data.fechaIngreso, fechaFactura)
        : { periodKey: null, recuperada: false };

    const zohoCustomerId = invoice.customer_id != null ? String(invoice.customer_id)
        : (invoice.contact_id != null ? String(invoice.contact_id) : null);

    // Categoría del cliente (retail/foodservice) — define si la comisión es flat.
    // Igual que la atribución: manda el CARNET (`clientes_zoho`, la pantalla
    // "Clientes de Zoho → Vendedor"), y el mapa por nombre (`zoho_customer_map`)
    // queda de respaldo. Antes solo se leía el mapa por nombre, así que un cliente
    // marcado foodservice desde la pantalla del carnet seguía tratado como retail.
    const custKey = normalizeCustomerKey(invoice.customer_name);
    let categoria = 'retail';
    if (opts.preload) {
        // `loadClienteMap` rellena 'retail' por defecto, así que solo un valor
        // DISTINTO de retail cuenta como marca explícita del carnet; si no, manda
        // el mapa por nombre (donde vive la marca hecha desde la Vinculación).
        const porCarnet = zohoCustomerId && opts.preload.clienteMap
            ? opts.preload.clienteMap.get(zohoCustomerId)?.categoria : null;
        categoria = (porCarnet && porCarnet !== 'retail' ? porCarnet : null)
            || (opts.preload.categoriaMap ? opts.preload.categoriaMap.get(custKey) : null)
            || 'retail';
    } else {
        if (zohoCustomerId) {
            const cl = await admin.firestore().doc(`clientes_zoho/${zohoCustomerId}`).get();
            if (cl.exists && cl.data().categoria) categoria = cl.data().categoria;
        }
        if (categoria === 'retail' && custKey) {
            const cs = await admin.firestore().doc(`zoho_customer_map/${custKey}`).get();
            categoria = (cs.exists && cs.data().categoria) || 'retail';
        }
    }

    const _diag = {
        bodyKeys:      Object.keys(opts.body || invoice || {}).join(', '),
        invoiceKeys:   Object.keys(invoice || {}).join(', '),
        customer_id:   invoice.customer_id ?? null,
        contact_id:    invoice.contact_id ?? null,
        customer_name: invoice.customer_name ?? null,
    };

    const facturasRef = admin.firestore().collection('facturas_vendedor');
    const detRef = facturasRef.doc(blockKey);
    let existing = await detRef.get();
    let targetRef = detRef;
    if (!existing.exists) {
        const legacySnap = await facturasRef.where('numero', '==', invoice.invoice_number).limit(1).get();
        if (!legacySnap.empty) { existing = legacySnap.docs[0]; targetRef = existing.ref; }
    }
    const existingData = existing.exists ? existing.data() : null;

    // Tombstone: el registro existe para NO RESUCITAR una factura que el admin
    // borró a propósito. Pero si el documento TODAVÍA está en GK, bloquear su
    // actualización no protege nada: congela un dato equivocado para siempre
    // —una factura que Zoho ya cobró y GK sigue reportando por cobrar— y el
    // barrido la reporta como "no se pudo tocar" sin que nadie lo vea.
    // Solo se bloquea lo que de verdad habría que CREAR de cero.
    if (blockSnap.exists && !existingData) return { status: 'blocked' };

    // Unidades: del detalle de la factura (line_items). El endpoint de LISTA de la
    // API de Zoho no trae line_items → en la conciliación bajo demanda no vienen;
    // en ese caso se CONSERVAN las unidades ya guardadas (la factura suele haber
    // entrado antes por webhook con sus unidades). Así conciliar el estado nunca
    // borra las unidades. La comisión al pagar se calcula sobre el MONTO, no sobre
    // las unidades, así que se computa bien aunque falten.
    const gramosPorUnidad = Number(appConfig?.ourProductWeight_g) > 0
        ? Number(appConfig.ourProductWeight_g) : GRAMOS_POR_UNIDAD_DEFAULT;

    // Precio de LISTA por unidad de venta según el canal — referencia para
    // detectar unidades mal contadas y para derivarlas cuando no hay detalle.
    const cfgVend = { ...DEFAULT_COMMISSION_CONFIG, ...(vendedor?.data?.commissionConfig || {}) };
    const precioCanal = categoria === 'foodservice'
        ? (cfgVend.precioUnidadFoodservice || DEFAULT_COMMISSION_CONFIG.precioUnidadFoodservice)
        : (cfgVend.precioUnidad || DEFAULT_COMMISSION_CONFIG.precioUnidad);
    // Base ANTES de descuentos: las unidades son mercancía física, así que se
    // derivan del subtotal a precio de lista. El `total` (neto de descuento) las
    // subestimaba — una factura con 5% de descuento daba 190 uds en vez de 200.
    // La COMISIÓN sigue calculándose sobre `total` (lo que de verdad se cobra).
    const baseBruta = Number(invoice.sub_total) > 0 ? Number(invoice.sub_total) : (Number(invoice.total) || 0);

    let unidades;
    let unidadesNormalizadas = existingData?.unidadesNormalizadas === true;
    if (Array.isArray(invoice.line_items)) {
        unidades = unidadesDeLineItems(invoice.line_items, gramosPorUnidad);
        unidadesNormalizadas = true;
    } else {
        unidades = existingData?.unidades ?? 0;
        // La factura no trae line_items (viene del listado de la conciliación) y
        // aún NO tenemos unidades (factura nueva creada por la conciliación, o
        // quedó en 0). Pedimos su DETALLE a Zoho para obtener las unidades — si no,
        // aparece en la lista pero no cuenta a la meta del vendedor. Acotado por el
        // llamador (opts.fetchLineItems trae un tope para no exceder el timeout).
        //
        // También se pide el detalle de las facturas SOSPECHOSAS de traer las
        // unidades sin convertir: si el importe por "unidad" guardada es muy
        // superior al precio de lista del canal, esa cantidad venía en KILOS
        // (Alberca: $912 ÷ 50 = $18,24 con un precio de $4,80/ud → eran 200 uds,
        // no 50). No depende de que el cliente esté marcado foodservice — el
        // propio número delata el caso — y una vez normalizada no se vuelve a
        // pedir (`unidadesNormalizadas`), así que el costo es de una sola pasada.
        const sospechosa = !unidadesNormalizadas && unidades > 0 && precioCanal > 0
            && baseBruta > 0 && (baseBruta / unidades) > precioCanal * 1.5;
        if ((!unidades || unidades <= 0 || sospechosa) && estado !== 'draft'
            && invoice.invoice_id && typeof opts.fetchLineItems === 'function') {
            try {
                const items = await opts.fetchLineItems(invoice.invoice_id);
                if (Array.isArray(items)) {
                    let u = unidadesDeLineItems(items, gramosPorUnidad);
                    // Red de seguridad: si tras leer el detalle el importe por
                    // unidad SIGUE muy por encima del precio de lista, la unidad
                    // del artículo en Zoho no se reconoció (un nombre de unidad
                    // fuera de kg/g). Se derivan del subtotal a precio de lista —
                    // el mismo método de la auditoría manual del dueño — para no
                    // quedarnos con una cantidad que sabemos que está mal.
                    if (u > 0 && precioCanal > 0 && baseBruta > 0 && (baseBruta / u) > precioCanal * 1.5) {
                        const derivadas = Math.round(baseBruta / precioCanal);
                        if (derivadas > 0) {
                            u = derivadas;
                            if (opts.stats) opts.stats.normalizadasPorPrecio = (opts.stats.normalizadasPorPrecio || 0) + 1;
                        }
                    }
                    if (u > 0) {
                        if (opts.stats && sospechosa && u !== unidades) opts.stats.normalizadas = (opts.stats.normalizadas || 0) + 1;
                        unidades = u;
                        unidadesNormalizadas = true;
                        if (opts.stats) opts.stats.detalleRellenadas++;
                    }
                }
            } catch (e) {
                // No abortar la conciliación por un detalle que falle.
            }
        }
        // Quedó sospechosa y sin poder confirmarse (se agotó el tope de detalles o
        // Zoho falló): se cuenta para avisar que hace falta otra pasada.
        if (sospechosa && !unidadesNormalizadas && opts.stats) {
            opts.stats.pendientesNormalizar = (opts.stats.pendientesNormalizar || 0) + 1;
        }
        // Respaldo: si aún no hay unidades (el detalle no vino o el fetch falló por
        // rate-limit de Zoho) las DERIVAMOS del subtotal ÷ precio por unidad del
        // canal (retail 5.6 / foodservice 4.8, o el precio configurado del
        // vendedor). Es el mismo método que usó el dueño en su auditoría manual
        // ($2.352/$5,6=420 uds). Aproximado, pero mejor que 0 (la factura contaría
        // 0 a la meta). Si luego llega el line_items real, se sobreescribe.
        if ((!unidades || unidades <= 0) && estado !== 'draft') {
            if (baseBruta > 0 && precioCanal > 0) {
                const u = Math.round(baseBruta / precioCanal);
                if (u > 0) { unidades = u; if (opts.stats) opts.stats.derivadasDeMonto = (opts.stats.derivadasDeMonto || 0) + 1; }
            }
        }
    }

    // Identidad del CLIENTE (razón social): el RIF es la llave real (varias
    // sucursales = mismo RIF). Se captura en la conciliación (opts.rif). La razón
    // social canónica (nombre sin sucursal) es respaldo cuando aún no hay RIF.
    const rifCliente = opts.rif || existingData?.rifCliente || null;
    const razonSocialCanonica = stripSucursal(invoice.customer_name);

    const facturaData = {
        numero:       invoice.invoice_number,
        clienteName:  invoice.customer_name || '',
        razonSocialCanonica,
        rifCliente,
        salespersonName: invoice.salesperson_name || '',
        categoria,
        zohoCustomerId,
        // Id interno de Zoho: permite pedir el DETALLE de esta factura sin tener
        // que buscarla por número (lo usa "Recalcular unidades").
        zohoInvoiceId: invoice.invoice_id != null ? String(invoice.invoice_id) : (existingData?.zohoInvoiceId ?? null),
        _diag,
        monto:        Number(invoice.total) || 0,
        // Saldo pendiente REAL de Zoho (total − abonado). Clave para que "Por
        // Cobrar" cuadre con Zoho cuando hay pagos PARCIALES: Zoho muestra el
        // saldo, no el total. Si el payload no lo trae, se conserva el previo o
        // cae al total (factura abierta sin abonos).
        balance:      invoice.balance != null ? Number(invoice.balance) : (existingData?.balance ?? (Number(invoice.total) || 0)),
        fecha:        fechaFactura ? admin.firestore.Timestamp.fromDate(fechaFactura) : null,
        vencimiento:  vencimiento ? admin.firestore.Timestamp.fromDate(vencimiento) : null,
        diasCredito,
        unidades,
        // Marca que `unidades` ya pasó por la conversión de unidad de venta
        // (kg → uds de 250 g). Sin ella, la conciliación vuelve a pedir el detalle.
        unidadesNormalizadas,
        estado,
        vendedorId:   vendedor?.id || null,
        reporterId:   vendedor?.data?.reporterId || null,
        mesCohorte,
        periodoCohorte,
        recuperada,
        updatedAt:    admin.firestore.FieldValue.serverTimestamp(),
    };

    // Factura de REPOSICIÓN (vinculada desde Kroma → Ventas en planta): cruza
    // con una nota de crédito, no es venta. Ni unidades a la meta ni comisión,
    // aunque Zoho la marque pagada al aplicarle la nota de crédito.
    const esReposicion = existingData?.esReposicion === true;
    const yaContabilizada = existingData?.unidadesContabilizadas === true;
    const unidadesPrevias = Number(existingData?.unidades) || 0;
    if (esReposicion) {
        facturaData.unidadesContabilizadas = false;
    } else if (vendedor && mesCohorte && unidades > 0 && !yaContabilizada) {
        const tier = await congelarTasaCohorte(vendedor, mesCohorte, unidades, periodoCohorte);
        facturaData.tasaCohorte = tier.rate * 100;
        facturaData.tierCohorte = tier.label;
        facturaData.unidadesContabilizadas = true;
    } else if (existingData) {
        // CORRECCIÓN de unidades ya contabilizadas — hoy solo la normalización
        // kg → uds de una factura foodservice. Se acumula únicamente la
        // DIFERENCIA en el mes/período del vendedor (nunca la factura entera,
        // que ya está contada) y se conserva la tasa-cohorte congelada.
        if (vendedor && mesCohorte && yaContabilizada && unidades > 0
            && unidades !== unidadesPrevias && existingData.vendedorId === vendedor.id) {
            await congelarTasaCohorte(vendedor, mesCohorte, unidades - unidadesPrevias, periodoCohorte);
        }
        facturaData.tasaCohorte = existingData.tasaCohorte ?? null;
        facturaData.tierCohorte = existingData.tierCohorte ?? null;
        facturaData.unidadesContabilizadas = existingData.unidadesContabilizadas === true;
    }

    // cobradaVigente: la factura estaba ABIERTA en GK (pendiente/vencida) y pasó a
    // pagada → el vendedor la cobró en su gestión. Una que ENTRA ya pagada (nueva,
    // sin historial abierto en GK) NO cuenta como cobrada por él (la cobró otro
    // antes). Clave para NO pagar comisión de recuperada sobre el historial viejo
    // ya pagado de sus clientes. Una vez true, se conserva.
    // Factura que volvió a borrador en Zoho y después se EMITIÓ otra vez: ya es
    // una venta viva. Se quitan las marcas del retiro; si quedaran, la comisión
    // seguiría anulada al cobrarla y varias vistas la seguirían excluyendo.
    if (existingData && (existingData.borradorEnZoho === true || existingData.estado === 'borrador') && estado !== 'borrador') {
        facturaData.borradorEnZoho = false;
        facturaData.comisionAnulada = false;
    }

    const transicionoAPagada = !!existingData && existingData.estado && existingData.estado !== 'pagada' && estado === 'pagada';
    facturaData.cobradaVigente = existingData?.cobradaVigente === true || transicionoAPagada;

    // Pasó a PAGADA (primera vez): calcular comisión. Aislado en try/catch para
    // que un fallo del cálculo NO impida persistir el estado 'pagada'.
    const becamePaid = estado === 'pagada' && existingData?.estado !== 'pagada';
    if (becamePaid && !esReposicion) {
        try {
            await procesarPagoFactura({ vendedor, facturaData, fechaFactura, vencimiento, fechaPagoZoho });
        } catch (e) {
            functions.logger.error(`Factura #${invoice.invoice_number}: error calculando comisión al pagar (se persiste 'pagada' igual):`, e);
        }
    } else if (estado === 'pagada' && fechaPagoZoho) {
        // Corrección histórica: factura YA pagada (no transiciona ahora) cuyo
        // `fechaPago` viejo se puso como la fecha de conciliación ("hoy") →
        // inflaba los días de pago. Re-estampamos la fecha de pago REAL de Zoho.
        // NO recalcula la comisión (ya congelada); solo corrige el dato para el
        // KPI de días de pago. Idempotente: cada conciliación deja el valor real.
        facturaData.fechaPago = admin.firestore.Timestamp.fromDate(fechaPagoZoho);
    }

    await targetRef.set(
        existingData ? facturaData : { ...facturaData, createdAt: admin.firestore.FieldValue.serverTimestamp() },
        { merge: true },
    );

    await sincronizarPagosCobranza({ invoice, appConfig, opts, vendedor, facturaData, existingData, targetRef });

    return {
        status: 'ok',
        created: !existingData,
        becamePaid,
        estado,
        vendedorId: vendedor?.id || null,
        facturaId: targetRef.id,
    };
}

module.exports = {
    GRAMOS_POR_UNIDAD_DEFAULT,
    factorUnidadZoho,
    gramosDelNombre,
    unidadesDeLinea,
    unidadesDeLineItems,
    toDate,
    stripSucursal,
    extraerRif,
    rifKey,
    resolveVendedor,
    resolveVendedorPorRazonSocial,
    resolveVendedorFromPreload,
    esClienteOficina,
    esOrganizacionLacteoca,
    upsertFacturaFromZoho,
};
