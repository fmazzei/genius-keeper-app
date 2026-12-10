// RUTA: functions/handlers/zohoReconcile.js
//
// Conciliación BAJO DEMANDA con Zoho Books: el admin pulsa "Actualizar facturas
// desde Zoho" y GK CONSULTA la API de Zoho el estado real de cada factura y
// actualiza `facturas_vendedor` — marca las que se pagaron (calculando la
// comisión), crea las que falten, y todo reusando la MISMA lógica del webhook
// (`facturaSync.upsertFacturaFromZoho`). Resuelve el hueco de que Zoho no siempre
// dispara el evento invoice.paid: aquí GK pregunta en vez de esperar.
//
// Credenciales OAuth (self-client) en `zoho_secure/creds` — solo las lee el
// Admin SDK (regla de Firestore: cliente no puede leerlas ni escribirlas; se
// escriben con la callable `guardarCredencialesZoho`, solo master).

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const functionsV1 = require("firebase-functions");
const { logger } = require("firebase-functions");
const admin = require("firebase-admin");
const { getAccessToken, listAllInvoices, listBillsPage, getInvoiceDetail, listInvoicePayments, getContactDetail, exchangeCode } = require('./zohoApi');
const { upsertFacturaFromZoho, resolveVendedorFromPreload, esClienteOficina, extraerRif, stripSucursal } = require('./facturaSync');
const { revertirAcumulados } = require('./facturaCommissionOps');
const { upsertClientesRegistry, loadClienteMap, sincronizarClientesDesdeContactos } = require('./clientesRegistry');
const { sincronizarCuentasPorPagar } = require('./zohoBills');

/**
 * Anula en GK una factura que Zoho reporta como VOID, si existe (y, en modo por
 * vendedor, si le pertenece): revierte sus unidades/comisión y la marca anulada.
 * No la crea si no existe (una anulada nueva no aporta nada).
 */
/**
 * Retira de la cartera una factura que Zoho ya NO reconoce como cuenta por
 * cobrar: `void` (anulada) o `draft` (volvió a borrador). En ambos casos se
 * revierten las unidades/comisión acumuladas — un borrador no es una venta —
 * y el documento queda visible para auditoría, pero fuera de las cuentas por
 * cobrar. NUNCA se borra.
 * @param {'anulada'|'borrador'} estadoDestino
 */
async function retirarFacturaSiExiste(inv, onlyVendedorId, estadoDestino = 'anulada') {
    const facturasRef = admin.firestore().collection('facturas_vendedor');
    // Zoho deja el número VACÍO en muchos borradores. Sin número no hay nada que
    // buscar — y `doc('')` truena, que es justo cómo se pierde una corrida entera.
    const numero = String(inv.invoice_number || '').trim();
    if (!numero) return 'noexiste';
    const blockKey = numero.replace(/\//g, '-');
    let snap = await facturasRef.doc(blockKey).get();
    let ref = snap.exists ? snap.ref : null;
    let data = snap.exists ? snap.data() : null;
    if (!ref) {
        const legacy = await facturasRef.where('numero', '==', numero).limit(1).get();
        if (!legacy.empty) { ref = legacy.docs[0].ref; data = legacy.docs[0].data(); }
    }
    if (!ref || !data) return 'noexiste';
    if (onlyVendedorId && data.vendedorId !== onlyVendedorId) return 'other_vendor';
    if (data.estado === 'anulada') return 'ya_anulada';
    if (data.estado === estadoDestino) return 'ya_retirada';
    await revertirAcumulados({ id: ref.id, ...data });
    await ref.update({
        estado: estadoDestino, comisionGenerada: 0, comisionAnulada: true,
        pagadaDentroDePlazo: null, tasaCohorte: null, tierCohorte: null,
        unidadesContabilizadas: false,
        ...(estadoDestino === 'anulada' ? { anuladaEnZoho: true } : { borradorEnZoho: true }),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return estadoDestino === 'anulada' ? 'anulada' : 'borrador';
}

// ── CANDADO de conciliación ─────────────────────────────────────────────────
// Dos barridos simultáneos (el botón manual mientras corre el automático) leen
// la misma factura con `unidadesContabilizadas:false` y los dos congelan su
// tasa-cohorte: las unidades se cuentan DOS VECES. El candado lo impide.
// Se libera solo a los LOCK_TTL_MS por si una corrida muere sin soltarlo.
const LOCK_REF = () => admin.firestore().doc('settings/zohoConciliacionLock');
const LOCK_TTL_MS = 12 * 60 * 1000;   // > el timeout de la función (9 min)

async function tomarLock(origen) {
    return admin.firestore().runTransaction(async (tx) => {
        const snap = await tx.get(LOCK_REF());
        const d = snap.exists ? snap.data() : null;
        const desde = d?.startedAt?.toDate?.() || null;
        const vivo = d?.running === true && desde && (Date.now() - desde.getTime()) < LOCK_TTL_MS;
        if (vivo) return { ok: false, origen: d.origen || '—', desde };
        tx.set(LOCK_REF(), {
            running: true, origen,
            startedAt: admin.firestore.Timestamp.fromDate(new Date()),
        }, { merge: true });
        return { ok: true };
    });
}

async function soltarLock() {
    try {
        await LOCK_REF().set({
            running: false,
            finishedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
    } catch (e) { /* soltar el candado nunca debe tumbar la corrida */ }
}

// Parsea "YYYY-MM-DD" en local (sin corrimiento UTC).
function parseFecha(v) {
    if (!v) return null;
    const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
}

async function requireRole(uid, roles) {
    const snap = await admin.firestore().doc(`users_metadata/${uid}`).get();
    const role = snap.data()?.role;
    if (!roles.includes(role)) {
        throw new HttpsError("permission-denied", `Permisos insuficientes (rol: ${role || 'sin rol'})`);
    }
    return role;
}

/**
 * Guarda/actualiza las credenciales de la API de Zoho Books (solo master).
 * Merge: solo sobrescribe los campos que llegan no vacíos, para poder actualizar
 * uno sin re-tipear el resto (p.ej. cambiar el data center sin re-pegar el token).
 */
exports.guardarCredencialesZoho = onCall({ region: "us-central1" }, async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "No autorizado");
    await requireRole(request.auth.uid, ["master"]);

    const { clientId, clientSecret, refreshToken, dataCenter } = request.data || {};
    const patch = { updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: request.auth.uid };
    if (clientId && clientId.trim())         patch.clientId = clientId.trim();
    if (clientSecret && clientSecret.trim()) patch.clientSecret = clientSecret.trim();
    if (refreshToken && refreshToken.trim()) patch.refreshToken = refreshToken.trim();
    if (dataCenter && dataCenter.trim())     patch.dataCenter = dataCenter.trim();

    await admin.firestore().doc('zoho_secure/creds').set(patch, { merge: true });

    // No devolvemos secretos; solo qué campos quedaron configurados.
    const snap = await admin.firestore().doc('zoho_secure/creds').get();
    const d = snap.data() || {};
    return {
        ok: true,
        configurado: {
            clientId:     !!d.clientId,
            clientSecret: !!d.clientSecret,
            refreshToken: !!d.refreshToken,
            dataCenter:   d.dataCenter || 'com',
        },
    };
});

/**
 * Conecta con Zoho intercambiando el CÓDIGO del Self Client (Generate Code) por
 * un refresh_token permanente, y guarda TODO (clientId, clientSecret, refreshToken,
 * dataCenter) en `zoho_secure/creds`. Es el camino fácil desde el móvil: el dueño
 * solo pega Client ID, Client Secret y el código — GK hace el intercambio.
 */
exports.intercambiarCodigoZoho = onCall({ region: "us-central1", timeoutSeconds: 60 }, async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "No autorizado");
    await requireRole(request.auth.uid, ["master"]);

    // Para RENOVAR permisos (mismo Self Client, scopes nuevos) basta el código:
    // Client ID y Secret se toman de los ya guardados si no se escriben.
    const { clientId, clientSecret, code, dataCenter } = request.data || {};
    const db = admin.firestore();
    const [credsSnap, cfgSnap] = await Promise.all([
        db.doc('zoho_secure/creds').get(),
        db.doc('settings/appConfig').get(),
    ]);
    const prev = credsSnap.data() || {};
    const cid = (clientId && clientId.trim()) || prev.clientId;
    const csec = (clientSecret && clientSecret.trim()) || prev.clientSecret;
    if (!code || !code.trim()) throw new HttpsError("invalid-argument", "Falta el código generado en Zoho.");
    if (!cid || !csec) {
        throw new HttpsError("invalid-argument", "GK no tiene guardados el Client ID y el Client Secret: escríbelos (pestaña \"Client Secret\" del Self Client en Zoho).");
    }
    const dc = (dataCenter && dataCenter.trim()) || prev.dataCenter || 'com';
    let refreshToken;
    try {
        refreshToken = await exchangeCode({ clientId: cid, clientSecret: csec, code: code.trim(), dataCenter: dc });
    } catch (e) {
        const msg = e.response?.data?.error || e.message;
        throw new HttpsError("internal", `Zoho: ${msg}${/invalid_code/i.test(msg) ? ' — el código expiró (dura 3 min) o ya se usó: genera uno nuevo y pégalo enseguida.' : ''}`);
    }

    // RED DE SEGURIDAD: antes de reemplazar el token que hoy funciona, se prueba
    // el nuevo contra lo que GK ya usa (leer facturas). Si no puede, NO se guarda
    // y la integración actual sigue intacta.
    const organizationId = cfgSnap.data()?.zohoOrgIdLacteoca;
    const nuevas = { clientId: cid, clientSecret: csec, refreshToken, dataCenter: dc };
    const permisos = { facturas: null, cuentasPorPagar: null };
    if (organizationId) {
        let accessToken;
        try {
            accessToken = await getAccessToken(nuevas);
            await listAllInvoices({ accessToken, organizationId, dataCenter: dc, maxPages: 1, perPage: 1 });
            permisos.facturas = true;
        } catch (e) {
            throw new HttpsError("failed-precondition",
                `El token nuevo NO puede leer facturas (${e.response?.data?.message || e.message}). No se guardó: GK sigue con la conexión anterior. Revisa que el scope incluya ZohoBooks.invoices.READ.`);
        }
        try {
            await listBillsPage({ accessToken, organizationId, dataCenter: dc, page: 1, perPage: 1 });
            permisos.cuentasPorPagar = true;
        } catch (_) { permisos.cuentasPorPagar = false; }
    }

    await db.doc('zoho_secure/creds').set({
        ...nuevas,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: request.auth.uid,
    }, { merge: true });
    return { ok: true, permisos };
});

/**
 * Prueba de conexión: refresca el token y trae 1 página, sin escribir nada.
 * Sirve para validar credenciales antes de conciliar de verdad.
 */
exports.probarConexionZoho = onCall({ region: "us-central1", timeoutSeconds: 120 }, async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "No autorizado");
    await requireRole(request.auth.uid, ["master", "administrador"]);

    const [credsSnap, cfgSnap] = await Promise.all([
        admin.firestore().doc('zoho_secure/creds').get(),
        admin.firestore().doc('settings/appConfig').get(),
    ]);
    const creds = credsSnap.data() || {};
    const organizationId = cfgSnap.data()?.zohoOrgIdLacteoca;
    if (!organizationId) throw new HttpsError("failed-precondition", "Falta el ID de organización Zoho (Integraciones).");

    try {
        const accessToken = await getAccessToken(creds);
        const { invoices } = await listAllInvoices({ accessToken, organizationId, dataCenter: creds.dataCenter, maxPages: 1 });
        return { ok: true, muestra: invoices.length, ejemplo: invoices[0]?.invoice_number || null };
    } catch (e) {
        throw new HttpsError("internal", `Zoho: ${e.response?.data?.message || e.message}`);
    }
});

/**
 * Concilia TODAS las facturas de la organización de Zoho contra `facturas_vendedor`.
 * Reusa `upsertFacturaFromZoho` (idéntico al webhook): resuelve vendedor, período/
 * recuperada, congela tasa-cohorte y calcula la comisión al detectar el pago.
 * Idempotente y seguro de correr las veces que haga falta.
 *
 * @returns {Promise<{ok, revisadas, creadas, marcadasPagadas, sinVendedor, bloqueadas, ajenas, errores, detalles}>}
 */
// El wrapper existe para NO devolver un "internal" pelado: si algo truena, el
// dueño tiene que poder leer QUÉ truenó desde la pantalla, sin ir a los logs de
// Cloud Functions. La memoria subió a 1 GiB: la función carga en RAM el universo
// completo de facturas de Zoho MÁS toda la colección `facturas_vendedor`, y un
// OOM se ve exactamente igual que un "internal" sin causa.
exports.reconciliarFacturasZoho = onCall({ region: "us-central1", timeoutSeconds: 540, memory: "1GiB" }, async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "No autorizado");
    await requireRole(request.auth.uid, ["master", "administrador"]);
    // vendedorId (opcional): si viene, concilia SOLO las facturas de ese vendedor.
    // Sin él, barrido general de toda la organización.
    const vendedorId = (request.data && request.data.vendedorId) || null;
    const lock = await tomarLock('manual');
    if (!lock.ok) {
        throw new HttpsError("failed-precondition",
            `Ya hay una conciliación en curso (${lock.origen}, desde ${lock.desde ? lock.desde.toLocaleTimeString('es-VE') : '—'}). Espera a que termine.`);
    }
    try {
        return await ejecutarConciliacion({ vendedorId, origen: 'manual' });
    } catch (e) {
        if (e instanceof HttpsError) throw e;
        logger.error('reconciliarFacturasZoho falló:', e);
        const linea = String(e?.stack || '').split('\n')[1]?.trim() || '';
        throw new HttpsError("internal", `Conciliación: ${e?.message || e}${linea ? ` — ${linea}` : ''}`.slice(0, 400));
    } finally {
        await soltarLock();
    }
});

// ── CONCILIAR POR COMANDO ───────────────────────────────────────────────────
// Para conciliar sin una sesión en la app (p. ej. desde el conector de Claude):
// se crea `gk_comandos/{id}` con `{ accion: 'conciliarZoho', vendedorId? }` y
// el servidor corre la MISMA conciliación del botón, con el mismo candado. El
// resultado (resumido) queda en el mismo documento: estado pendiente →
// corriendo → listo | error. Las reglas no dejan a la app crear comandos: solo
// el servidor y el conector (Admin SDK). Disparador v1: los de Firestore v2
// piden Eventarc.

// Lo que se guarda del resultado: el resumen, no las listas de facturas.
function resumenConciliacion(res = {}) {
    const n = (v) => (typeof v === 'number' ? v : null);
    const pp = res.porPagar || null;
    const cu = res.cuadre || null;
    return {
        revisadas: n(res.revisadas), creadas: n(res.creadas), marcadasPagadas: n(res.marcadasPagadas),
        anuladas: n(res.anuladas), borradores: n(res.borradores), ausentes: n(res.ausentes), errores: n(res.errores),
        porPagar: pp ? {
            autorizado: pp.autorizado !== false, motivo: pp.motivo || null,
            total: n(pp.porPagar), facturas: n(pp.nAbiertas), vencido: n(pp.vencidas),
            porCategoria: pp.porCategoria || null,
            proximaNomina: pp.proximaNomina ? {
                monto: n(pp.proximaNomina.monto),
                perfiles: (pp.proximaNomina.perfiles || []).slice(0, 20),
            } : null,
        } : null,
        cuadre: cu ? {
            zohoPorCobrar: n(cu.zohoPorCobrar), zohoFacturas: n(cu.zohoFacturas),
            gkPorCobrar: n(cu.gkPorCobrar), gkFacturas: n(cu.gkFacturas),
            corregidas: n(cu.corregidas), noCorregidas: Array.isArray(cu.noCorregidas) ? cu.noCorregidas.length : n(cu.noCorregidas),
        } : null,
    };
}

exports.gkComando = functionsV1.runWith({ timeoutSeconds: 540, memory: "1GB" })
    .firestore.document("gk_comandos/{id}").onCreate(async (snap) => {
        const ref = snap.ref;
        // Entrega "al menos una vez": solo corre quien lo toma de "pendiente".
        const tomado = await admin.firestore().runTransaction(async (tx) => {
            const d = (await tx.get(ref)).data() || {};
            if (d.estado && d.estado !== "pendiente") return false;
            tx.update(ref, { estado: "corriendo", inicioAt: admin.firestore.FieldValue.serverTimestamp() });
            return true;
        });
        if (!tomado) return;
        const c = snap.data() || {};
        const t0 = Date.now();
        try {
            if (c.accion !== "conciliarZoho") throw new Error(`Acción desconocida: ${c.accion}`);
            const lock = await tomarLock('comando');
            if (!lock.ok) throw new Error(`Ya hay una conciliación en curso (${lock.origen}). Crea el comando otra vez cuando termine.`);
            let res;
            try {
                res = await ejecutarConciliacion({ vendedorId: c.vendedorId || null, origen: 'comando' });
            } finally {
                await soltarLock();
            }
            await ref.update({
                estado: "listo", segundos: Math.round((Date.now() - t0) / 1000),
                resultado: JSON.parse(JSON.stringify(resumenConciliacion(res))),
                finAt: admin.firestore.FieldValue.serverTimestamp(),
            });
        } catch (e) {
            logger.error("gkComando", e);
            await ref.update({ estado: "error", error: String(e?.message || e).slice(0, 500), finAt: admin.firestore.FieldValue.serverTimestamp() });
        }
    });

exports._conciliarInternos = { resumenConciliacion };

// ── BARRIDO AUTOMÁTICO ──────────────────────────────────────────────────────
// Zoho solo avisa de TRES cosas: factura creada, vencida y pagada. NUNCA avisa
// cuando borran una factura, la anulan, la devuelven a borrador, le cambian el
// monto o le aplican un pago por una vía que no dispara el evento. Por eso los
// webhooks solos no pueden mantener la cartera al día: hace falta que GK
// PREGUNTE cada cierto tiempo. Esto es lo que antes había que acordarse de
// pulsar a mano — y cuando nadie lo pulsaba, GK reportaba como vencidas
// facturas que en Zoho ya estaban cobradas o borradas.
//
// Deja su resultado en `settings/appConfig` (`zohoAuto*`) para que la pantalla
// pueda decir cuándo corrió y si falló: un barrido automático roto en silencio
// es exactamente el problema que se está resolviendo.
exports.conciliarZohoAutomatico = onSchedule({
    // Cada HORA en jornada comercial (7:00–20:00) y cada 4 h fuera de ella:
    // de día las facturas se cobran y se emiten, y el gerente mira el tablero;
    // de madrugada no pasa nada que justifique preguntarle a Zoho cada hora.
    schedule: "0 0,4,7-20 * * *",
    timeZone: "America/Caracas",
    region: "us-central1",
    timeoutSeconds: 540,
    memory: "1GiB",
    retryCount: 0,                    // reintentar un barrido a medias no ayuda: el próximo lo cubre
}, async () => {
    // EL VIGILANTE corre aquí, en el MISMO programador horario (no se crea uno
    // nuevo: costo cero). Va primero y en su propio try/catch: si la conciliación
    // falla o se salta su turno, la vigilancia igual se hace.
    try { await require('./vigilante').ejecutarVigilante(); } catch (e) { logger.error('Vigilante:', e); }
    // Alerta de anaquel bajo: cierra lo vencido o repuesto y manda los recordatorios.
    try { await require('./alertaAnaquel').barridoAlertasAnaquel(); } catch (e) { logger.error('Alerta de anaquel bajo:', e); }
    // Novedades de la app (✨): se anuncian una vez, al publicar un cambio.
    try { await require('./novedadesApp').anunciarNovedades(); } catch (e) { logger.error('Novedades de la app:', e); }

    const cfgRef = admin.firestore().doc('settings/appConfig');
    const marcar = async (data) => {
        try { await cfgRef.set(data, { merge: true }); } catch (e) { /* no bloquear */ }
    };

    const cfg = (await cfgRef.get()).data() || {};
    if (cfg.zohoConciliacionAuto === false) {
        logger.log('Conciliación automática desactivada por configuración.');
        return;
    }
    if (!cfg.zohoOrgIdLacteoca) {
        await marcar({ zohoAutoUltima: admin.firestore.FieldValue.serverTimestamp(),
                       zohoAutoEstado: 'error', zohoAutoError: 'Falta el ID de organización de Zoho.' });
        return;
    }

    const lock = await tomarLock('auto');
    if (!lock.ok) {
        logger.log(`Barrido automático omitido: ya hay uno en curso (${lock.origen}).`);
        return;   // el manual en curso hace el mismo trabajo
    }
    const t0 = Date.now();
    try {
        const res = await ejecutarConciliacion({ vendedorId: null, origen: 'auto' });
        await marcar({
            zohoAutoUltima: admin.firestore.FieldValue.serverTimestamp(),
            zohoAutoEstado: 'ok',
            zohoAutoError: null,
            zohoAutoSegundos: Math.round((Date.now() - t0) / 1000),
            zohoAutoResumen: {
                revisadas: res.revisadas, marcadasPagadas: res.marcadasPagadas,
                creadas: res.creadas, anuladas: res.anuladas, borradores: res.borradores,
                ausentes: res.ausentes, errores: res.errores,
            },
            // Carnets que heredaron vendedor por su cartera y los que no se pudieron
            // resolver solos (los muestra Clientes y PDV).
            zohoCarteraCarnets: res.cartera ? {
                asignados: res.cartera.asignados || 0, facturas: res.cartera.facturas || 0,
                conflictos: (res.cartera.conflictos || []).slice(0, 40),
                sueltos: (res.cartera.sueltos || []).slice(0, 40),
                error: res.cartera.error || null,
                at: admin.firestore.FieldValue.serverTimestamp(),
            } : null,
        });
        logger.log(`Conciliación automática lista en ${Math.round((Date.now() - t0) / 1000)}s`, res.cuadre || {});
    } catch (e) {
        logger.error('Conciliación automática falló:', e);
        await marcar({
            zohoAutoUltima: admin.firestore.FieldValue.serverTimestamp(),
            zohoAutoEstado: 'error',
            zohoAutoError: String(e?.message || e).slice(0, 300),
        });
        // No se relanza: el schedule no debe quedar en bucle de reintentos.
    } finally {
        await soltarLock();
    }
});

/**
 * NÚCLEO de la conciliación, compartido por el botón manual y el barrido
 * automático. Sin `request`: recibe solo lo que necesita.
 * @param {{vendedorId?: string|null, origen?: 'manual'|'auto'}} opciones
 */
async function ejecutarConciliacion({ vendedorId = null, origen = 'manual' } = {}) {

    const [credsSnap, cfgSnap] = await Promise.all([
        admin.firestore().doc('zoho_secure/creds').get(),
        admin.firestore().doc('settings/appConfig').get(),
    ]);
    const creds = credsSnap.data() || {};
    const appConfig = cfgSnap.data() || {};
    const organizationId = appConfig.zohoOrgIdLacteoca;
    if (!organizationId) throw new HttpsError("failed-precondition", "Falta el ID de organización Zoho (Integraciones).");

    let accessToken, invoices, complete;
    // Momento en que se empieza a leer Zoho: una factura que entra a GK después
    // (por el webhook, mientras el barrido corre) no puede salir en el listado y
    // no es una «ausente» (caso real: INV-001824 e INV-001825, 19-nov).
    const listadoDesdeMs = Date.now() - 60 * 1000;
    try {
        accessToken = await getAccessToken(creds);
        ({ invoices, complete } = await listAllInvoices({ accessToken, organizationId, dataCenter: creds.dataCenter }));
    } catch (e) {
        throw new HttpsError("internal", `Zoho: ${e.response?.data?.message || e.message}`);
    }

    // Registro de clientes por CARNET: se reconstruye/actualiza desde el barrido
    // (nombre/canónica/conteo), preservando lo que puso el admin (vendedor/oficina).
    let clientesActualizados = 0;
    try { clientesActualizados = await upsertClientesRegistry(invoices, admin.firestore()); } catch (e) { /* no bloquear la conciliación */ }

    // La CARTERA manda: el carnet de un PDV que está en la cartera de un vendedor
    // hereda ese vendedor (si nadie decidió otra cosa a mano). Va ANTES de cargar
    // el mapa de carnets, para que el resto del barrido ya atribuya con él.
    let alineacionCartera = null;
    try {
        alineacionCartera = await require('./carteraCarnet').alinearCarnetsConCartera(admin.firestore());
    } catch (e) {
        logger.error('Alinear carnets con cartera:', e);
        alineacionCartera = { error: e.message };
    }

    // PRE-CARGA (una sola vez) para resolver el vendedor en memoria por cada
    // factura, sin consultar la BD en cada iteración (evita el timeout).
    const [vendSnap, mapSnap, clienteMap] = await Promise.all([
        admin.firestore().collection('users_metadata').where('role', '==', 'vendedor').get(),
        admin.firestore().collection('zoho_customer_map').get(),
        loadClienteMap(admin.firestore()),
    ]);
    const vendedores = vendSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    const vendedorById = new Map(vendedores.map(v => [v.id, v]));
    const customerMap = new Map();
    const categoriaMap = new Map();
    mapSnap.docs.forEach(d => { const x = d.data(); if (x.vendedorId) customerMap.set(d.id, x.vendedorId); if (x.categoria) categoriaMap.set(d.id, x.categoria); });
    // clienteMap: carnet → { vendedorId, esOficina, categoria } — vía PRINCIPAL.
    const preload = { vendedores, vendedorById, customerMap, categoriaMap, clienteMap };

    // Trae line_items (unidades) SOLO para las facturas que aún no tienen unidades.
    // El listado de Zoho no incluye line_items, así que sin esto una factura que
    // entra por conciliación queda en 0 uds (aparece en la lista pero no cuenta a
    // la meta). Con tope para no exceder el timeout de la función.
    // `normalizadas` = facturas cuyas unidades venían en kg y se convirtieron a
    // unidades de venta; `pendientesNormalizar` = sospechosas que no se pudieron
    // confirmar en esta pasada (tope o error de Zoho) → volver a conciliar.
    const zstats = {
        detalleConsultados: 0, detalleErrores: 0, detalleRellenadas: 0, derivadasDeMonto: 0,
        normalizadas: 0, pendientesNormalizar: 0, detalleTope: false, ultimoErrorDetalle: null,
    };
    const MAX_DETALLE_FETCHES = 250;
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const fetchLineItems = async (invoiceId) => {
        if (zstats.detalleConsultados >= MAX_DETALLE_FETCHES) { zstats.detalleTope = true; return null; }
        zstats.detalleConsultados++;
        try {
            const inv = await getInvoiceDetail({ accessToken, organizationId, dataCenter: creds.dataCenter, invoiceId });
            return inv?.line_items || null;
        } catch (e) {
            zstats.detalleErrores++;
            // Guarda el primer error real (p.ej. rate limit de Zoho) para diagnóstico.
            if (!zstats.ultimoErrorDetalle) zstats.ultimoErrorDetalle = String(e.response?.data?.message || e.response?.status || e.message).slice(0, 140);
            // Pausa breve ante errores (típico rate-limit de Zoho) para no encadenar fallos.
            await sleep(500);
            return null;
        }
    };

    let consultasPagos = 0;
    const fetchInvoicePayments = async invoiceId => {
        if (consultasPagos >= 50) return null;
        consultasPagos++;
        return listInvoicePayments({ accessToken, organizationId, dataCenter: creds.dataCenter, invoiceId });
    };

    // RIF del cliente (identidad REAL de la razón social): varias sucursales de
    // Zoho comparten el mismo RIF. El listado no lo trae; se pide el CONTACTO por
    // customer_id (cacheado por cliente para no repetir llamadas) y se extrae el
    // RIF de sus campos. Fase 1: capturar y medir cobertura antes de re-llavear.
    const rstats = { conRif: 0, sinRif: 0, contactosConsultados: 0, contactosErrores: 0, contactosTope: false, ultimoErrorContacto: null, fuenteFactura: 0, fuenteContacto: 0 };
    const MAX_CONTACT_FETCHES = 400;
    const rifCache = new Map(); // customer_id -> rif|null
    const getRifCliente = async (invoice) => {
        // El RIF se toma SOLO del propio invoice (dirección fiscal / campos
        // personalizados). La consulta al CONTACTO está desactivada: el self-client
        // de Zoho solo tiene scope de facturas, no de contactos ("You are not
        // authorized"), y de todos modos el contacto trae la misma dirección.
        const delInv = extraerRif(invoice.cf_rif, invoice.tax_reg_no, invoice.custom_fields, invoice.billing_address);
        if (delInv) { rstats.fuenteFactura++; return delInv; }
        return null;
    };

    const res = {
        ok: true,
        vendedorIdRecibido: vendedorId,  // para confirmar que llegó el alcance
        origen,              // 'manual' (botón) o 'auto' (barrido programado)
        revisadas: 0,        // facturas del alcance (del vendedor) conciliadas
        otrosVendedores: 0,  // saltadas por ser de otro vendedor / sin vincular
        creadas: 0,
        marcadasPagadas: 0,
        anuladas: 0,         // void en Zoho → anuladas en GK
        sinVendedor: 0,
        bloqueadas: 0,
        ajenas: 0,
        omitidas: 0,         // sin efecto (ya estaban como Zoho las reporta)
        borradores: 0,       // draft en Zoho → retiradas de la cartera de GK
        ausentes: 0,         // en GK pero ya no en Zoho (posible eliminada)
        errores: 0,
        detalles: [],        // resumen de las que se marcaron pagadas
    };

    const seen = new Set(); // números vistos en Zoho (para detectar ausentes)
    // Vista cruda de Zoho por número de factura: es la VERDAD contra la que se
    // compara la cartera de GK al final del barrido ("¿por qué GK dice que esto
    // está vencido si en Zoho no aparece?").
    const zohoByNumero = new Map(); // numero -> { status, balance, total, cliente }

    // DIAGNÓSTICO TRANSPARENTE: qué dice Zoho realmente, para no adivinar. Cuenta
    // los estatus crudos de Zoho y, de las PAGADAS, a quién se atribuyen (al
    // vendedor / a otro / a NADIE por cliente sin vincular). Así se ve de dónde
    // salen las diferencias sin depender de los contadores de escritura.
    // Datos del vendedor scoped, para categorizar SUS facturas.
    const scoped = vendedorId ? vendedorById.get(vendedorId) : null;
    const ingreso = scoped ? parseFecha(scoped.fechaIngreso) : null;
    const nombresVendedor = scoped
        ? [scoped.zohoSalespersonName, scoped.name].filter(Boolean).map(s => String(s).trim().toLowerCase())
        : [];

    const diag = {
        zohoTotal: invoices.length,
        zohoLeidoCompleto: complete,   // GK agotó el listado de Zoho (barrido total)
        zohoPagadas: 0, zohoVencidas: 0, zohoPendientes: 0, zohoAnuladas: 0, zohoBorradores: 0,
        pagadasDelVendedor: 0, pagadasSinVendedor: 0, pagadasOtroVendedor: 0, pagadasOficina: 0,
        ejemplosPagadasSinVendedor: [], ejemplosPagadasDelVendedor: [],
        // Facturas de ESTE vendedor, categorizadas (universo histórico).
        delVendedor: {
            total: 0, montoTotal: 0,
            asignadas: 0,           // A. salesperson = su nombre en Zoho
            carteraDesdeInicio: 0,  // B. cartera + fecha ≥ ingreso (no asignada)
            heredadas: 0,           // C. cuenta vieja ABIERTA que heredó para cobrar
            anuladas: 0,            // void que resuelven a él
            excluidasHistorial: 0,  // viejas ya pagadas por otros: historial del cliente, NO del vendedor
        },
        // Los mayores contribuyentes a "heredadas" (para detectar cartera mal
        // asignada: un cliente que aporta cientos de facturas viejas).
        topHeredadasPorCliente: {},
    };

    // DIAGNÓSTICO DE CAMPOS: qué manda REALMENTE Zoho en cada factura, para
    // decidir la mejor llave de identidad del cliente sin adivinar. Recolecta la
    // unión de claves, etiquetas de campos personalizados, si viene customer_id,
    // y — clave — si algún campo AGRUPA las sucursales de una razón social
    // (mismo valor dentro de un mismo nombre canónico y distinto entre razones).
    const campos = {
        keys: new Set(),
        customFieldLabels: new Set(),
        conCustomerId: 0, sinCustomerId: 0,
        ejemplos: [],
        // Análisis de agrupación: por nombre canónico, ¿cuántos customer_id
        // distintos? (si 1 por razón social → customer_id agrupa; si varios →
        // fragmenta como el nombre completo).
        _porCanon: {}, // canon -> { customerIds:Set, accountIds:Set, cuenta }
    };

    for (const inv of invoices) {
        if (inv.invoice_number) {
            const n = String(inv.invoice_number).trim();
            seen.add(n);
            zohoByNumero.set(n, {
                status:  inv.status || 'pendiente',
                balance: inv.balance != null ? Number(inv.balance) : (Number(inv.total) || 0),
                total:   Number(inv.total) || 0,
                cliente: inv.customer_name || '',
                inv,     // referencia a la factura cruda (no copia): permite re-aplicar el upsert
            });
        }

        // Recolección de campos (de todas las facturas del alcance).
        Object.keys(inv || {}).forEach(k => campos.keys.add(k));
        const cf = Array.isArray(inv.custom_fields) ? inv.custom_fields : [];
        cf.forEach(c => { if (c && (c.label || c.api_name)) campos.customFieldLabels.add(c.label || c.api_name); });
        Object.keys(inv || {}).filter(k => /^cf_/.test(k)).forEach(k => campos.customFieldLabels.add(k));
        if (inv.customer_id != null && inv.customer_id !== '') campos.conCustomerId++; else campos.sinCustomerId++;
        const canon = stripSucursal(inv.customer_name);
        if (canon) {
            const g = campos._porCanon[canon] || (campos._porCanon[canon] = { customerIds: new Set(), accountIds: new Set(), cuenta: 0 });
            g.cuenta++;
            if (inv.customer_id != null) g.customerIds.add(String(inv.customer_id));
            if (inv.account_id != null) g.accountIds.add(String(inv.account_id));
        }
        if (campos.ejemplos.length < 10) {
            campos.ejemplos.push({
                cliente: inv.customer_name || '',
                customer_id: inv.customer_id ?? null,
                account_id: inv.account_id ?? null,
                salesperson: inv.salesperson_name || '',
            });
        }

        // Categorización de las facturas de ESTE vendedor (todo su universo).
        if (vendedorId) {
            const v = resolveVendedorFromPreload(inv, preload);
            if (v && v.id === vendedorId) {
                if (inv.status === 'void') {
                    diag.delVendedor.anuladas++;
                } else if (inv.status !== 'draft') {
                    const d = parseFecha(inv.date);
                    const sp = (inv.salesperson_name || '').trim().toLowerCase();
                    const esAsignada = sp && nombresVendedor.includes(sp);
                    const esVieja = ingreso && d && d < ingreso;   // previa al ingreso
                    const abierta = inv.status !== 'paid';         // pendiente / vencida
                    const monto = Number(inv.total) || 0;
                    if (esAsignada) {
                        // A. Lleva su nombre → es suya sin duda.
                        diag.delVendedor.total++; diag.delVendedor.montoTotal += monto;
                        diag.delVendedor.asignadas++;
                    } else if (!esVieja) {
                        // B. De su cartera, desde su ingreso.
                        diag.delVendedor.total++; diag.delVendedor.montoTotal += monto;
                        diag.delVendedor.carteraDesdeInicio++;
                    } else if (abierta) {
                        // C. Cuenta vieja ABIERTA que heredó para cobrar.
                        diag.delVendedor.total++; diag.delVendedor.montoTotal += monto;
                        diag.delVendedor.heredadas++;
                        const cli = inv.customer_name || '—';
                        diag.topHeredadasPorCliente[cli] = (diag.topHeredadasPorCliente[cli] || 0) + 1;
                    } else {
                        // Vieja + ya pagada por otro → historial del cliente, NO del vendedor.
                        diag.delVendedor.excluidasHistorial++;
                    }
                }
            }
        }

        // Tally de estatus crudos de Zoho + atribución de las pagadas.
        const st = inv.status;
        if (st === 'paid') diag.zohoPagadas++;
        else if (st === 'overdue') diag.zohoVencidas++;
        else if (st === 'void') diag.zohoAnuladas++;
        else if (st === 'draft') diag.zohoBorradores++;
        else diag.zohoPendientes++;
        if (st === 'paid') {
            const v = resolveVendedorFromPreload(inv, preload);
            if (!v) {
                // Cliente de OFICINA (sin comisión, a propósito) → no es problema.
                if (esClienteOficina(inv, preload)) {
                    diag.pagadasOficina++;
                } else {
                    diag.pagadasSinVendedor++;
                    if (diag.ejemplosPagadasSinVendedor.length < 25) diag.ejemplosPagadasSinVendedor.push({ numero: inv.invoice_number, cliente: inv.customer_name || '', salesperson: inv.salesperson_name || '', monto: Number(inv.total) || 0 });
                }
            } else if (vendedorId && v.id !== vendedorId) {
                diag.pagadasOtroVendedor++;
            } else {
                diag.pagadasDelVendedor++;
                if (diag.ejemplosPagadasDelVendedor.length < 25) diag.ejemplosPagadasDelVendedor.push({ numero: inv.invoice_number, cliente: inv.customer_name || '', monto: Number(inv.total) || 0 });
            }
        }

        // Borrador en Zoho → NO es una cuenta por cobrar. No se crea en GK; si ya
        // existía (entró por webhook o dejó de estar emitida), se retira de la
        // cartera. Antes solo se omitía y el documento quedaba "vencido" para
        // siempre en GK aunque Zoho ya no la contara.
        if (inv.status === 'draft') {
            try {
                const b = await retirarFacturaSiExiste(inv, vendedorId, 'borrador');
                if (b === 'borrador') res.borradores++;
                else res.omitidas++;
            } catch (e) { res.errores++; }
            continue;
        }

        // Anulada en Zoho → anular en GK (revierte comisión). No crea nuevas.
        if (inv.status === 'void') {
            try {
                const a = await retirarFacturaSiExiste(inv, vendedorId, 'anulada');
                if (a === 'anulada') res.anuladas++;
                else res.omitidas++;
            } catch (e) { res.errores++; }
            continue;
        }

        // RIF del cliente: en modo por vendedor solo lo pedimos para SUS facturas
        // (evita consultar contactos de otros); en modo global, para todas.
        let rif = null;
        const releVendedor = vendedorId ? (resolveVendedorFromPreload(inv, preload)?.id === vendedorId) : true;
        if (releVendedor) {
            rif = await getRifCliente(inv);
            if (rif) rstats.conRif++; else rstats.sinRif++;
        }

        try {
            const r = await upsertFacturaFromZoho(inv, appConfig, { body: inv, onlyVendedorId: vendedorId, preload, fetchLineItems, fetchInvoicePayments, stats: zstats, rif });
            if (r.status === 'other_vendor') { res.otrosVendedores++; continue; } // no es de este vendedor
            res.revisadas++;
            if (r.status === 'blocked') { res.bloqueadas++; continue; }
            if (r.status === 'foreign') { res.ajenas++; continue; }
            if (r.status === 'invalid') { res.errores++; continue; }
            if (r.created) res.creadas++;
            if (!r.vendedorId) res.sinVendedor++;
            if (r.becamePaid) {
                res.marcadasPagadas++;
                if (res.detalles.length < 100) {
                    res.detalles.push({ numero: inv.invoice_number, cliente: inv.customer_name || '', monto: Number(inv.total) || 0 });
                }
            }
        } catch (e) {
            res.errores++;
        }
    }

    // Detección de AUSENTES (posible eliminada en Zoho): facturas de GK cuyo número
    // NO apareció en el barrido. Solo si el barrido fue COMPLETO (si se cortó por el
    // tope de páginas, no se marca nada, para no señalar falsos ausentes). NUNCA se
    // borra: solo se marca `ausenteEnZoho` para que el admin la revise y confirme.
    res.ausentesEvaluado = complete;
    try {
        const gkQuery = vendedorId
            ? admin.firestore().collection('facturas_vendedor').where('vendedorId', '==', vendedorId)
            : admin.firestore().collection('facturas_vendedor');
        const gkSnap = await gkQuery.get();
        const updates = [];

        // CUADRE DE CUENTAS POR COBRAR (GK vs Zoho). La cartera de GK tiene que
        // decir lo mismo que Zoho: si no, hay que poder señalar factura por
        // factura POR QUÉ difiere, en vez de discutir totales.
        const ZOHO_ABIERTA = (z) => z && z.status !== 'paid' && z.status !== 'void'
            && z.status !== 'draft' && Number(z.balance) > 0.005;
        const cuadre = {
            zohoPorCobrar: 0, zohoFacturas: 0,           // la verdad (Zoho)
            gkPorCobrar: 0,   gkFacturas: 0,             // lo que GK considera abierto HOY
            gkSoloEnGk: 0,    gkSoloEnGkMonto: 0,        // la diferencia, por motivo
            porMotivo: {}, ejemplos: [],
            zohoAbiertasSinGk: 0, ejemplosSinGk: [],     // Zoho la cobra y GK ni la tiene
            // MISMA factura abierta de los dos lados, SALDO distinto: es la
            // diferencia que no se ve comparando listas, solo montos (un abono
            // parcial que GK no registró, una factura editada en Zoho…).
            saldoDistinto: 0, saldoDistintoDelta: 0, ejemplosSaldo: [],
        };
        // Solo tiene sentido comparar el universo completo: en modo por vendedor,
        // GK solo ve las suyas y Zoho no sabe de vendedores.
        if (!vendedorId) {
            for (const [num, z] of zohoByNumero) {
                if (ZOHO_ABIERTA(z)) { cuadre.zohoPorCobrar += Number(z.balance) || 0; cuadre.zohoFacturas++; }
                void num;
            }
        }

        const gkNumeros = new Set();
        const aCorregir = [];   // facturas abiertas en GK que Zoho ya no cobra
        gkSnap.docs.forEach(d => {
            const f = d.data();
            const num = String(f.numero || '').trim();
            if (!num) return;
            gkNumeros.add(num);
            const creadaMs = f.createdAt?.toMillis?.() ?? (f.createdAt ? Date.parse(f.createdAt) : NaN);
            const llegoDespues = Number.isFinite(creadaMs) && creadaMs >= listadoDesdeMs;
            const ausente = !seen.has(num) && !llegoDespues;

            // 1) Marcado de ausentes (solo si el barrido fue COMPLETO: si se cortó
            //    por el tope de páginas, marcaríamos falsos ausentes).
            if (complete && f.estado !== 'anulada') {
                if (ausente && f.ausenteEnZoho !== true) {
                    updates.push({ ref: d.ref, data: { ausenteEnZoho: true, ausenteEnZohoEn: admin.firestore.FieldValue.serverTimestamp() } });
                    res.ausentes++;
                } else if (!ausente && f.ausenteEnZoho === true) {
                    updates.push({ ref: d.ref, data: { ausenteEnZoho: false } }); // reapareció
                }
            }

            // 2) Cuadre: ¿GK la cuenta como por cobrar y Zoho no?
            const gkAbierta = f.estado !== 'anulada' && f.estado !== 'borrador' && f.estado !== 'pagada';
            if (!gkAbierta) return;
            if (!seen.has(num) && llegoDespues) return; // llegó después del listado: la mira el próximo barrido
            const saldoGk = Number(f.balance != null ? f.balance : f.monto) || 0;
            const z = zohoByNumero.get(num);
            let motivo = null;
            if (ausente)                     motivo = 'no_existe_en_zoho';
            else if (z.status === 'paid')    motivo = 'pagada_en_zoho';
            else if (z.status === 'void')    motivo = 'anulada_en_zoho';
            else if (z.status === 'draft')   motivo = 'borrador_en_zoho';
            else if (!(Number(z.balance) > 0.005)) motivo = 'saldo_cero_en_zoho';

            if (motivo) {
                // Detectar no basta: si Zoho dice que ya la cobró, anuló o dejó
                // en cero, GK tiene que reflejarlo. Se corrigen en una segunda
                // pasada (son unas pocas), reusando la MISMA vía del barrido.
                if (motivo !== 'no_existe_en_zoho' && z?.inv) aCorregir.push({ inv: z.inv, ref: d.ref, numero: num });
                cuadre.gkSoloEnGk++;
                cuadre.gkSoloEnGkMonto += saldoGk;
                cuadre.porMotivo[motivo] = (cuadre.porMotivo[motivo] || 0) + 1;
                if (cuadre.ejemplos.length < 60) {
                    cuadre.ejemplos.push({
                        numero: num, cliente: f.clienteName || (z && z.cliente) || '—',
                        saldoGk, estadoGk: f.estado || 'pendiente',
                        zoho: z ? z.status : 'no_existe', motivo,
                    });
                }
            } else {
                cuadre.gkPorCobrar += saldoGk;
                cuadre.gkFacturas++;
                // Abierta en ambos: ¿coincide el saldo? Sumar los dos totales y
                // compararlos solo dice QUE no cuadra; esto dice EN CUÁL.
                const saldoZoho = Number(z.balance) || 0;
                const delta = saldoGk - saldoZoho;
                if (Math.abs(delta) > 0.005) {
                    cuadre.saldoDistinto++;
                    cuadre.saldoDistintoDelta += delta;
                    if (cuadre.ejemplosSaldo.length < 60) {
                        cuadre.ejemplosSaldo.push({
                            numero: num, cliente: f.clienteName || z.cliente || '—',
                            saldoGk, saldoZoho, delta, zoho: z.status,
                        });
                    }
                }
            }
        });

        // 3) El sentido inverso: Zoho la cobra y GK ni la tiene registrada.
        if (!vendedorId) {
            for (const [num, z] of zohoByNumero) {
                if (!ZOHO_ABIERTA(z) || gkNumeros.has(num)) continue;
                cuadre.zohoAbiertasSinGk++;
                if (cuadre.ejemplosSinGk.length < 40) {
                    cuadre.ejemplosSinGk.push({ numero: num, cliente: z.cliente, saldo: Number(z.balance) || 0 });
                }
            }
        }
        // ── SEGUNDA PASADA: corregir lo que el cuadre encontró ──────────────
        // El barrido normal pudo haber saltado estas facturas (tombstone, un
        // fallo puntual de Zoho, una que entró por webhook sin pasar por aquí).
        // Reportarlas y dejarlas mal es lo que mantenía la brecha: se corrigen.
        cuadre.corregidas = 0;
        cuadre.duplicados = 0;
        cuadre.ejemplosDuplicados = [];
        cuadre.noCorregidas = [];
        for (const { inv, ref, numero } of aCorregir) {
            try {
                const r = await upsertFacturaFromZoho(inv, appConfig, {
                    body: inv, onlyVendedorId: vendedorId, preload, fetchLineItems, fetchInvoicePayments, stats: zstats, rif: null,
                });
                if (r.status !== 'ok') {
                    if (cuadre.noCorregidas.length < 20) cuadre.noCorregidas.push({ numero, motivo: r.status });
                    continue;
                }
                cuadre.corregidas++; res.corregidas = (res.corregidas || 0) + 1;

                // ¿Quedó arreglado el documento que el cuadre vio abierto? El
                // upsert escribe en el doc CANÓNICO (`facturas_vendedor/{nº}`).
                // Si en GK hay DOS documentos con el mismo número —pasa: entraron
                // por vías distintas— el upsert arregla uno y el otro sigue
                // abierto para siempre: el barrido reportaba "1 corregida" en
                // cada corrida y el total no se movía nunca.
                if (r.facturaId && ref.id !== r.facturaId) {
                    const dup = await ref.get();
                    const dd = dup.exists ? dup.data() : null;
                    if (dd && dd.estado !== 'anulada' && dd.estado !== 'pagada') {
                        // NO se le recalcula comisión: la factura buena ya la tiene.
                        // Este documento es una copia — se retira de la cartera y
                        // se declara, para que el admin la borre.
                        await ref.update({
                            estado: 'anulada', duplicadoDe: r.facturaId, comisionGenerada: 0,
                            comisionAnulada: true, unidadesContabilizadas: false,
                            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                        });
                        cuadre.duplicados++;
                        if (cuadre.ejemplosDuplicados.length < 20) {
                            cuadre.ejemplosDuplicados.push({ numero, docDuplicado: ref.id, docBueno: r.facturaId });
                        }
                    }
                }
            } catch (e) {
                if (cuadre.noCorregidas.length < 20) {
                    cuadre.noCorregidas.push({ numero, motivo: String(e?.message || e).slice(0, 80) });
                }
            }
        }
        // El total de GK del cuadre ya excluía estas facturas, así que tras
        // corregirlas los dos lados quedan diciendo lo mismo de verdad.

        res.cuadre = cuadre;

        // Commit en lotes de 400.
        for (let i = 0; i < updates.length; i += 400) {
            const batch = admin.firestore().batch();
            updates.slice(i, i + 400).forEach(u => batch.update(u.ref, u.data));
            await batch.commit();
        }
    } catch (e) {
        // Se declara, no se esconde: el resto del resultado sigue siendo válido.
        res.cuadreError = String(e?.message || e).slice(0, 300);
    }

    // CUENTAS POR PAGAR: la otra mitad de la caja. Mismo barrido, misma sesión
    // de Zoho (el token ya está pedido). Solo en el barrido GLOBAL: por vendedor
    // no tiene sentido, los proveedores no son de nadie.
    if (!vendedorId) {
        try {
            res.porPagar = await sincronizarCuentasPorPagar({ accessToken, organizationId, dataCenter: creds.dataCenter });
        } catch (e) {
            res.porPagar = { autorizado: false, motivo: String(e?.message || e).slice(0, 200) };
        }
        // El resultado queda guardado, autorizado o no: sin esto la tarjeta de
        // cuentas por pagar no podía distinguir "Zoho no da permiso" de "no se
        // debe nada", y mostraba la misma frase en los dos casos.
        try {
            await admin.firestore().doc('settings/appConfig').set({ zohoPorPagarEstado: {
                autorizado: !!res.porPagar?.autorizado,
                motivo: res.porPagar?.motivo || null,
                facturas: res.porPagar?.nAbiertas ?? null,
                listadas: res.porPagar?.total ?? null,
                saldoProveedores: res.porPagar?.saldoProveedores ?? null,
                diag: res.porPagar?.diag || null,
                porCategoria: res.porPagar?.porCategoria || null,
                at: admin.firestore.FieldValue.serverTimestamp(),
            } }, { merge: true });
        } catch (e) { /* diagnóstico: no tumba la conciliación */ }
        // La nómina ya NO vive en una cuenta contable aparte: cada quincena es
        // una factura de proveedor a nombre del empleado (categoría "Personal -
        // nómina" en su ficha) y entra por la vía de arriba. Se limpia el dato
        // viejo para que la pantalla no muestre una cifra que ya no aplica.
        try {
            await admin.firestore().doc('settings/appConfig').set({ zohoNomina: admin.firestore.FieldValue.delete() }, { merge: true });
        } catch (e) { /* diagnóstico */ }
        // Clientes de Zoho SIN facturas todavía: sin esto no aparecen en la
        // lista de razones sociales del alta de PDV hasta su primera factura.
        try {
            res.contactos = await sincronizarClientesDesdeContactos({ accessToken, organizationId, dataCenter: creds.dataCenter }, admin.firestore());
            await admin.firestore().doc('settings/appConfig').set({ zohoContactos: { ...res.contactos, at: admin.firestore.FieldValue.serverTimestamp() } }, { merge: true });
        } catch (e) {
            res.contactos = { autorizado: false, motivo: String(e?.message || e).slice(0, 200) };
        }
    }

    // Marca de tiempo de la última conciliación (visible en Integraciones).
    try {
    await admin.firestore().doc('settings/appConfig').set({
        zohoUltimaConciliacion: admin.firestore.FieldValue.serverTimestamp(),
        zohoTotalFacturas: diag.zohoTotal,          // universo total de Zoho (barrido)
        zohoBarridoCompleto: diag.zohoLeidoCompleto,
        zohoUltimaConciliacionResumen: {
            revisadas: res.revisadas, creadas: res.creadas, marcadasPagadas: res.marcadasPagadas,
            anuladas: res.anuladas, borradores: res.borradores, ausentes: res.ausentes,
            sinVendedor: res.sinVendedor, errores: res.errores,
        },
        // Cuadre de cuentas por cobrar GK vs Zoho de la última corrida (solo el
        // barrido global lo calcula): permite ver la diferencia sin re-conciliar.
        ...(res.cuadre && !vendedorId ? { zohoCuadreCartera: {
            zohoPorCobrar: res.cuadre.zohoPorCobrar, zohoFacturas: res.cuadre.zohoFacturas,
            gkPorCobrar: res.cuadre.gkPorCobrar, gkFacturas: res.cuadre.gkFacturas,
            soloEnGk: res.cuadre.gkSoloEnGk, soloEnGkMonto: res.cuadre.gkSoloEnGkMonto,
            porMotivo: res.cuadre.porMotivo, zohoAbiertasSinGk: res.cuadre.zohoAbiertasSinGk,
            saldoDistinto: res.cuadre.saldoDistinto, saldoDistintoDelta: res.cuadre.saldoDistintoDelta,
        } } : {}),
    }, { merge: true });
    } catch (e) { res.resumenError = String(e?.message || e).slice(0, 200); }

    // Top clientes que aportan facturas heredadas (para ubicar cartera mal asignada).
    diag.topHeredadas = Object.entries(diag.topHeredadasPorCliente)
        .sort((a, b) => b[1] - a[1]).slice(0, 10)
        .map(([cliente, n]) => ({ cliente, facturas: n }));
    delete diag.topHeredadasPorCliente;

    res.diag = diag;
    res.clientesActualizados = clientesActualizados; // registro clientes_zoho por carnet
    res.cartera = alineacionCartera;                  // carnets asignados por cartera + conflictos
    res.unidades = zstats; // detalleConsultados / detalleRellenadas / detalleErrores / detalleTope / ultimoErrorDetalle
    res.rif = rstats;      // Fase 1: cobertura de RIF (conRif/sinRif/fuente/errores)

    // Diagnóstico de campos: qué manda Zoho + análisis de agrupación por nombre
    // canónico (cuántas razones sociales, cuántas multi-sucursal, top cadenas).
    const canonEntries = Object.entries(campos._porCanon);
    res.campos = {
        keys: [...campos.keys].sort(),
        customFieldLabels: [...campos.customFieldLabels],
        conCustomerId: campos.conCustomerId,
        sinCustomerId: campos.sinCustomerId,
        razonesSocialesCanon: canonEntries.length,
        multiSucursal: canonEntries.filter(([, g]) => (g.customerIds.size || g.cuenta) > 1).length,
        topCadenas: canonEntries
            .map(([canon, g]) => ({ canon, sucursales: g.customerIds.size || g.cuenta, facturas: g.cuenta }))
            .sort((a, b) => b.sucursales - a.sucursales).slice(0, 12),
        ejemplos: campos.ejemplos,
    };
    return res;
}
