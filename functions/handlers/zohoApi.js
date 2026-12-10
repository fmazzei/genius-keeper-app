// RUTA: functions/handlers/zohoApi.js
//
// Cliente mínimo de la API de Zoho Books v3 para la CONCILIACIÓN bajo demanda
// (GK consulta a Zoho el estado real de las facturas). Usa OAuth 2.0 con
// refresh_token (self-client): se refresca un access_token de corta vida en cada
// corrida y se pagina el listado de facturas de la organización.
//
// Credenciales (settings/zohoApiCreds, solo lee el Admin SDK): { clientId,
// clientSecret, refreshToken, dataCenter }. El data center define el dominio de
// Zoho (com / eu / in / com.au / jp / ca / sa) — Venezuela suele ser 'com'.

const axios = require('axios');

// Zoho a veces corta una lectura a la mitad («aborted», «socket hang up») o
// tarda más de 30 s. Una sola página que falla tumbaba el barrido completo
// (23-nov: dos barridos seguidos en error). Las LECTURAS y el refresco del
// token se reintentan solos; las escrituras no (podrían duplicar).
const REINTENTOS_ZOHO = 3;
const ESPERA_BASE_MS = 2000;

function esFallaPasajera(e) {
    const st = e?.response?.status;
    if (st === 429 || (st >= 500 && st <= 599)) return true;
    if (e?.response) return false;
    const txt = `${e?.code || ''} ${e?.message || ''}`;
    return /ECONNRESET|ECONNABORTED|ETIMEDOUT|ESOCKETTIMEDOUT|EAI_AGAIN|ENOTFOUND|EPIPE|ERR_BAD_RESPONSE|aborted|socket hang up|timeout|network/i.test(txt);
}

const esperar = (ms) => new Promise(r => setTimeout(r, ms));

async function conReintento(fn, intentos = REINTENTOS_ZOHO) {
    let ultimo;
    for (let i = 1; i <= intentos; i++) {
        try { return await fn(); } catch (e) {
            ultimo = e;
            if (i === intentos || !esFallaPasajera(e)) throw e;
            await esperar(ESPERA_BASE_MS * Math.pow(2, i - 1));
        }
    }
    throw ultimo;
}

/** GET a Zoho con reintentos ante fallas pasajeras. Misma firma que axios.get. */
const getZoho = (url, config) => conReintento(() => axios.get(url, config));

// Dominios por data center de Zoho. accounts.* para OAuth, zohoapis.* para la API.
const DC = {
    com:    { accounts: 'https://accounts.zoho.com',    api: 'https://www.zohoapis.com' },
    eu:     { accounts: 'https://accounts.zoho.eu',     api: 'https://www.zohoapis.eu' },
    in:     { accounts: 'https://accounts.zoho.in',     api: 'https://www.zohoapis.in' },
    'com.au': { accounts: 'https://accounts.zoho.com.au', api: 'https://www.zohoapis.com.au' },
    jp:     { accounts: 'https://accounts.zoho.jp',     api: 'https://www.zohoapis.jp' },
    ca:     { accounts: 'https://accounts.zohocloud.ca', api: 'https://www.zohoapis.ca' },
    sa:     { accounts: 'https://accounts.zoho.sa',     api: 'https://www.zohoapis.sa' },
};

function dcUrls(dataCenter) {
    return DC[(dataCenter || 'com').toLowerCase()] || DC.com;
}

/**
 * Refresca un access_token a partir del refresh_token (grant_type=refresh_token).
 * @returns {Promise<string>} access_token
 */
async function getAccessToken({ clientId, clientSecret, refreshToken, dataCenter }) {
    if (!clientId || !clientSecret || !refreshToken) {
        throw new Error('Faltan credenciales de Zoho (clientId, clientSecret o refreshToken).');
    }
    const { accounts } = dcUrls(dataCenter);
    const res = await conReintento(() => axios.post(`${accounts}/oauth/v2/token`, null, {
        params: {
            refresh_token: refreshToken,
            client_id:     clientId,
            client_secret: clientSecret,
            grant_type:    'refresh_token',
        },
        timeout: 20000,
    }));
    const token = res.data?.access_token;
    if (!token) {
        const err = res.data?.error || 'sin access_token en la respuesta';
        throw new Error(`Zoho no devolvió access_token: ${err}`);
    }
    return token;
}

/**
 * Trae UNA página del listado de facturas de la organización. El listado NO
 * incluye line_items (para eso está el detalle), pero sí estado, fechas, total,
 * cliente y salesperson — suficiente para conciliar el estado de cobro.
 * @returns {Promise<{invoices: Array, hasMore: boolean}>}
 */
async function listInvoicesPage({ accessToken, organizationId, dataCenter, page, perPage = 200, modifiedAfter }) {
    const { api } = dcUrls(dataCenter);
    const params = {
        organization_id: organizationId,
        page,
        per_page: perPage,
        sort_column: 'date',
        sort_order: 'D',
    };
    if (modifiedAfter) params.last_modified_time = modifiedAfter;
    const res = await getZoho(`${api}/books/v3/invoices`, {
        params,
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
        timeout: 30000,
    });
    return {
        invoices: Array.isArray(res.data?.invoices) ? res.data.invoices : [],
        hasMore:  res.data?.page_context?.has_more_page === true,
    };
}

/**
 * Trae TODAS las facturas de la organización, paginando hasta agotar o hasta
 * `maxPages` (tope de seguridad). `complete` indica si se agotó el listado (true)
 * o se cortó por `maxPages` (false) — importante para NO marcar facturas como
 * ausentes si el barrido quedó incompleto.
 * @returns {Promise<{invoices: Array, complete: boolean}>}
 */
async function listAllInvoices({ accessToken, organizationId, dataCenter, maxPages = 40, perPage = 200, modifiedAfter }) {
    const all = [];
    let complete = true;
    for (let page = 1; page <= maxPages; page++) {
        const { invoices, hasMore } = await listInvoicesPage({ accessToken, organizationId, dataCenter, page, perPage, modifiedAfter });
        all.push(...invoices);
        if (!hasMore || invoices.length === 0) { complete = true; break; }
        if (page === maxPages && hasMore) complete = false; // se cortó por el tope
    }
    return { invoices: all, complete };
}

/**
 * Trae UNA página de FACTURAS DE PROVEEDOR (bills) = cuentas por PAGAR.
 * Requiere el scope `ZohoBooks.bills.READ` en el Self Client: sin él Zoho
 * responde 401 y la sincronización lo reporta como "falta autorizar".
 */
async function listBillsPage({ accessToken, organizationId, dataCenter, page, perPage = 200, filterBy }) {
    const { api } = dcUrls(dataCenter);
    const params = { organization_id: organizationId, page, per_page: perPage, sort_column: 'date', sort_order: 'D' };
    if (filterBy) params.filter_by = filterBy;
    const res = await getZoho(`${api}/books/v3/bills`, {
        params,
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
        timeout: 30000,
    });
    // Zoho puede responder 200 con un código de error en el cuerpo (p.ej. sin
    // permiso) y sin la lista: eso NO es "cero facturas", es un error, y se
    // lanza con el mensaje de Zoho para que se vea en pantalla.
    if (res.data && res.data.code != null && Number(res.data.code) !== 0) {
        const err = new Error(`Zoho (código ${res.data.code}): ${res.data.message || 'error sin mensaje'}`);
        err.zohoCode = res.data.code;
        throw err;
    }
    if (!Array.isArray(res.data?.bills)) {
        throw new Error(`Zoho respondió sin lista de facturas de proveedor (claves: ${Object.keys(res.data || {}).join(', ') || 'ninguna'})`);
    }
    return {
        bills:   res.data.bills,
        hasMore: res.data?.page_context?.has_more_page === true,
    };
}

/** Todas las facturas de proveedor, paginando. `complete` = se agotó el listado. */
async function listAllBills({ accessToken, organizationId, dataCenter, maxPages = 20, perPage = 200, filterBy }) {
    const all = [];
    let complete = true;
    for (let page = 1; page <= maxPages; page++) {
        const { bills, hasMore } = await listBillsPage({ accessToken, organizationId, dataCenter, page, perPage, filterBy });
        all.push(...bills);
        if (!hasMore || bills.length === 0) { complete = true; break; }
        if (page === maxPages && hasMore) complete = false;
    }
    return { bills: all, complete };
}

/**
 * Trae el DETALLE de una factura (incluye line_items, que el listado NO trae).
 * Se usa para rellenar las unidades de facturas que entraron por conciliación.
 * @returns {Promise<object|null>} el objeto invoice con line_items, o null.
 */
async function getInvoiceDetail({ accessToken, organizationId, dataCenter, invoiceId }) {
    const { api } = dcUrls(dataCenter);
    const res = await getZoho(`${api}/books/v3/invoices/${invoiceId}`, {
        params: { organization_id: organizationId },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
        timeout: 20000,
    });
    return res.data?.invoice || null;
}

/** Pagos aplicados a esta factura en su moneda. Las notas de crédito van por otro recurso de Zoho. */
async function listInvoicePayments({ accessToken, organizationId, dataCenter, invoiceId }) {
    const { api } = dcUrls(dataCenter);
    const res = await getZoho(`${api}/books/v3/invoices/${encodeURIComponent(invoiceId)}/payments`, {
        params: { organization_id: organizationId },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
        timeout: 10000,
    });
    if (res.data?.code !== 0 || !Array.isArray(res.data.payments)) {
        throw new Error('Zoho no devolvió la lista de pagos de la factura.');
    }
    return res.data.payments;
}

/**
 * Busca UNA factura por su NÚMERO ("INV-001737") y devuelve su `invoice_id` de
 * Zoho. El documento de GK se identifica por el número, no por el id interno de
 * Zoho, así que hace falta este puente para pedir el detalle de una sola factura.
 * @returns {Promise<string|null>} invoice_id, o null si no existe.
 */
async function findInvoiceIdByNumber({ accessToken, organizationId, dataCenter, invoiceNumber }) {
    const { api } = dcUrls(dataCenter);
    const res = await getZoho(`${api}/books/v3/invoices`, {
        params: { organization_id: organizationId, invoice_number: invoiceNumber, per_page: 5 },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
        timeout: 20000,
    });
    const list = Array.isArray(res.data?.invoices) ? res.data.invoices : [];
    const exacta = list.find(i => String(i.invoice_number).trim() === String(invoiceNumber).trim());
    return (exacta || list[0])?.invoice_id ? String((exacta || list[0]).invoice_id) : null;
}

/**
 * Trae el DETALLE de un CONTACTO (cliente) de Zoho Books — incluye company_name,
 * tax_reg_no, custom_fields y la dirección fiscal, de donde se extrae el RIF.
 * El RIF es la identidad REAL de la razón social (varias sucursales = varios
 * contactos con el MISMO RIF). Se cachea por contactId en el llamador.
 * @returns {Promise<object|null>} el objeto contact, o null.
 */
async function getContactDetail({ accessToken, organizationId, dataCenter, contactId }) {
    const { api } = dcUrls(dataCenter);
    const res = await getZoho(`${api}/books/v3/contacts/${contactId}`, {
        params: { organization_id: organizationId },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
        timeout: 20000,
    });
    return res.data?.contact || null;
}

/**
 * Intercambia el CÓDIGO de autorización (Generate Code del Self Client) por un
 * refresh_token permanente. Para Self Client no se requiere redirect_uri.
 * @returns {Promise<string>} refresh_token
 */
async function exchangeCode({ clientId, clientSecret, code, dataCenter }) {
    if (!clientId || !clientSecret || !code) {
        throw new Error('Faltan clientId, clientSecret o code.');
    }
    const { accounts } = dcUrls(dataCenter);
    const res = await axios.post(`${accounts}/oauth/v2/token`, null, {
        params: {
            grant_type:    'authorization_code',
            client_id:     clientId,
            client_secret: clientSecret,
            code,
        },
        timeout: 20000,
    });
    const refreshToken = res.data?.refresh_token;
    if (!refreshToken) {
        const err = res.data?.error || 'Zoho no devolvió refresh_token (¿el código ya expiró o se usó?).';
        throw new Error(err);
    }
    return refreshToken;
}


/**
 * Lista el CATÁLOGO de artículos de Zoho Books. Una factura se arma con los
 * ítems de Zoho (cada uno con su `item_id`), así que GK necesita esta lista para
 * que el vendedor elija producto sin escribir nada a mano.
 * @returns {Promise<Array>} artículos activos
 */
async function listItems({ accessToken, organizationId, dataCenter, perPage = 200 }) {
    const { api } = dcUrls(dataCenter);
    const todos = [];
    for (let page = 1; page <= 10; page++) {
        const res = await getZoho(`${api}/books/v3/items`, {
            params: { organization_id: organizationId, page, per_page: perPage },
            headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
            timeout: 30000,
        });
        const lote = Array.isArray(res.data?.items) ? res.data.items : [];
        todos.push(...lote);
        if (!res.data?.page_context?.has_more_page || lote.length === 0) break;
    }
    return todos;
}

/**
 * CREA una factura en Zoho Books. Requiere que el self-client tenga permiso de
 * ESCRITURA (ZohoBooks.invoices.CREATE): con el token de solo lectura Zoho
 * responde 401/"not authorized".
 *
 * @param {object} invoice  payload de Zoho: { customer_id, date, line_items:[...], ... }
 * @param {boolean} enviar  true = la deja EMITIDA (sent); false = borrador
 * @returns {Promise<object>} la factura creada, tal como la devuelve Zoho
 */
async function createInvoice({ accessToken, organizationId, dataCenter, invoice, enviar = false }) {
    const { api } = dcUrls(dataCenter);
    const res = await axios.post(`${api}/books/v3/invoices`, invoice, {
        params: { organization_id: organizationId },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}`, 'Content-Type': 'application/json' },
        timeout: 30000,
    });
    const creada = res.data?.invoice;
    if (!creada) throw new Error('Zoho no devolvió la factura creada.');

    // Zoho crea en BORRADOR por defecto. Para dejarla emitida hay que marcarla.
    if (enviar && creada.invoice_id) {
        try {
            await axios.post(`${api}/books/v3/invoices/${creada.invoice_id}/status/sent`, null, {
                params: { organization_id: organizationId },
                headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
                timeout: 20000,
            });
            creada.status = 'sent';
        } catch (e) {
            // La factura YA existe; solo no se pudo cambiar el estado.
            creada._avisoEstado = e.response?.data?.message || e.message;
        }
    }
    return creada;
}

/**
 * Trae TODOS los CLIENTES (contactos tipo customer) de Zoho Books, paginando.
 * Sirve para que la lista de razones sociales de GK tenga también a los
 * clientes que todavía no tienen facturas (recién creados en Zoho).
 * Requiere el scope `ZohoBooks.contacts.READ`: sin él Zoho responde 401.
 */
async function listAllContacts({ accessToken, organizationId, dataCenter, maxPages = 20, perPage = 200 }) {
    const { api } = dcUrls(dataCenter);
    const all = [];
    let complete = true;
    for (let page = 1; page <= maxPages; page++) {
        const res = await getZoho(`${api}/books/v3/contacts`, {
            params: { organization_id: organizationId, contact_type: 'customer', page, per_page: perPage },
            headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
            timeout: 30000,
        });
        const contacts = Array.isArray(res.data?.contacts) ? res.data.contacts : [];
        all.push(...contacts);
        const hasMore = res.data?.page_context?.has_more_page === true;
        if (!hasMore || contacts.length === 0) { complete = true; break; }
        if (page === maxPages && hasMore) complete = false;
    }
    return { contacts: all, complete };
}

/**
 * Categoría de cuentas por pagar de una ficha de proveedor: campo personalizado
 * "Categoría CxP" (api_name `cf_categor_a_cxp`), que Zoho entrega como clave
 * `cf_categor_a_cxp` en el LISTADO de contactos (verificado contra el listado
 * real de Lacteoca). Vacío = proveedor.
 *   "Proveedor" → 'proveedor' · "Personal - nómina" → 'nomina' · "Personal - destajo" → 'destajo'
 */
function categoriaCxP(contacto) {
    const crudo = String(contacto?.cf_categor_a_cxp_unformatted ?? contacto?.cf_categor_a_cxp ?? '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (crudo.includes('nomina')) return 'nomina';
    if (crudo.includes('destajo')) return 'destajo';
    return 'proveedor';
}

/**
 * TODAS las fichas de PROVEEDOR de Zoho, con su saldo (`outstanding_payable_amount`
 * y `unused_credits_payable_amount`) y su categoría de cuentas por pagar. Sirve
 * para clasificar cada factura de proveedor (por `vendor_id`) y como control
 * cruzado contra el listado de bills.
 */
async function listVendorBalances({ accessToken, organizationId, dataCenter, maxPages = 10, perPage = 200 }) {
    const { api } = dcUrls(dataCenter);
    const all = [];
    for (let page = 1; page <= maxPages; page++) {
        const res = await getZoho(`${api}/books/v3/contacts`, {
            params: { organization_id: organizationId, contact_type: 'vendor', page, per_page: perPage },
            headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
            timeout: 30000,
        });
        if (res.data && res.data.code != null && Number(res.data.code) !== 0) {
            throw new Error(`Zoho (código ${res.data.code}): ${res.data.message || 'error sin mensaje'}`);
        }
        const contacts = Array.isArray(res.data?.contacts) ? res.data.contacts : [];
        all.push(...contacts);
        if (res.data?.page_context?.has_more_page !== true || contacts.length === 0) break;
    }
    return all.map(c => ({
        vendorId: c.contact_id != null ? String(c.contact_id) : null,
        nombre: c.contact_name || c.vendor_name || '—',
        porPagar: Number(c.outstanding_payable_amount) || 0,
        creditos: Number(c.unused_credits_payable_amount) || 0,
        categoria: categoriaCxP(c),
    }));
}

/**
 * Perfiles de FACTURAS DE PROVEEDOR RECURRENTES (GET /recurringbills): la
 * nómina se emite sola el 15 y el 30. Se usa para anunciar la próxima quincena.
 * Los nombres de campo de la respuesta no están verificados contra un payload
 * real de Lacteoca: quien llama lee con respaldos y guarda las claves que vio.
 */
async function listRecurringBills({ accessToken, organizationId, dataCenter, maxPages = 5, perPage = 200 }) {
    const { api } = dcUrls(dataCenter);
    const all = [];
    for (let page = 1; page <= maxPages; page++) {
        const res = await getZoho(`${api}/books/v3/recurringbills`, {
            params: { organization_id: organizationId, page, per_page: perPage },
            headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
            timeout: 30000,
        });
        if (res.data && res.data.code != null && Number(res.data.code) !== 0) {
            const err = new Error(`Zoho (código ${res.data.code}): ${res.data.message || 'error sin mensaje'}`);
            err.zohoCode = res.data.code;
            throw err;
        }
        const lista = Array.isArray(res.data?.recurring_bills) ? res.data.recurring_bills
            : Array.isArray(res.data?.recurringbills) ? res.data.recurringbills : null;
        if (!lista) throw new Error(`Zoho respondió sin lista de facturas recurrentes (claves: ${Object.keys(res.data || {}).join(', ') || 'ninguna'})`);
        all.push(...lista);
        if (res.data?.page_context?.has_more_page !== true || lista.length === 0) break;
    }
    return all;
}

/**
 * Saldo de UNA cuenta del plan de cuentas, buscada por código (p.ej. la nómina
 * por pagar 2.1.1.04.01). GET /chartofaccounts?showbalance=true. Probablemente
 * requiere ZohoBooks.accountants.READ: si Zoho lo rechaza, se lanza con su
 * mensaje y quien llama lo declara en pantalla.
 * @returns {Promise<{encontrada:boolean, nombre?:string, codigo?:string, saldo?:number}>}
 */
async function getAccountBalanceByCode({ accessToken, organizationId, dataCenter, codigo }) {
    const { api } = dcUrls(dataCenter);
    for (let page = 1; page <= 10; page++) {
        const res = await getZoho(`${api}/books/v3/chartofaccounts`, {
            params: { organization_id: organizationId, showbalance: true, page, per_page: 200 },
            headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
            timeout: 30000,
        });
        if (res.data && res.data.code != null && Number(res.data.code) !== 0) {
            throw new Error(`Zoho (código ${res.data.code}): ${res.data.message || 'error sin mensaje'}`);
        }
        const cuentas = Array.isArray(res.data?.chartofaccounts) ? res.data.chartofaccounts : [];
        const c = cuentas.find(a => String(a.account_code || '').trim() === codigo);
        if (c) {
            const saldo = Number(c.current_balance ?? c.balance ?? c.closing_balance);
            return { encontrada: true, nombre: c.account_name || '', codigo, saldo: Number.isFinite(saldo) ? saldo : null };
        }
        if (res.data?.page_context?.has_more_page !== true || cuentas.length === 0) break;
    }
    return { encontrada: false, codigo };
}

// ── Asientos de diario (inventario perpetuo, functions/handlers/inventarioZoho.js) ──
// Endpoints de la API v3 de Zoho Books: GET /chartofaccounts, GET/POST /journals,
// GET/PUT/DELETE /journals/{id}. Scope: ZohoBooks.accountants.(READ|CREATE|UPDATE|DELETE).
// Verificado contra Lacteoca: el listado de diarios devuelve `journals[]` con
// `journal_id`, `reference_number`, `total` y `status`.

/** Zoho responde 200 con `code` ≠ 0 cuando algo falla: eso también es error. */
function exigirOk(res, que) {
    if (res.data && res.data.code != null && Number(res.data.code) !== 0) {
        const err = new Error(`Zoho (código ${res.data.code}) al ${que}: ${res.data.message || 'error sin mensaje'}`);
        err.zohoCode = res.data.code;
        throw err;
    }
    return res.data || {};
}

async function listChartOfAccounts({ accessToken, organizationId, dataCenter }) {
    const { api } = dcUrls(dataCenter);
    const all = [];
    for (let page = 1; page <= 10; page++) {
        const res = await getZoho(`${api}/books/v3/chartofaccounts`, {
            params: { organization_id: organizationId, page, per_page: 200 },
            headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }, timeout: 30000,
        });
        const d = exigirOk(res, 'leer el plan de cuentas');
        const cuentas = Array.isArray(d.chartofaccounts) ? d.chartofaccounts : [];
        all.push(...cuentas);
        if (d.page_context?.has_more_page !== true || cuentas.length === 0) break;
    }
    return all.map(c => ({ accountId: String(c.account_id), nombre: c.account_name || '', codigo: c.account_code || '',
        tipo: c.account_type || '', activa: c.is_active !== false }));
}

/** Detalle de una cuenta; `closing_balance` es su saldo actual (verificado en Lacteoca). */
async function getAccount({ accessToken, organizationId, dataCenter, accountId }) {
    const { api } = dcUrls(dataCenter);
    const res = await getZoho(`${api}/books/v3/chartofaccounts/${accountId}`, {
        params: { organization_id: organizationId },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }, timeout: 30000,
    });
    const c = exigirOk(res, 'leer la cuenta').chart_of_account || {};
    return { accountId: String(c.account_id || accountId), nombre: c.account_name || '', codigo: c.account_code || '',
        saldo: Number.isFinite(Number(c.closing_balance)) ? Number(c.closing_balance) : null };
}

async function findJournalsByReference({ accessToken, organizationId, dataCenter, referencia }) {
    const { api } = dcUrls(dataCenter);
    const res = await getZoho(`${api}/books/v3/journals`, {
        params: { organization_id: organizationId, reference_number: referencia, per_page: 50 },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }, timeout: 30000,
    });
    const lista = exigirOk(res, 'buscar el asiento').journals || [];
    // La búsqueda por referencia puede devolver coincidencias parciales: solo la exacta.
    return lista.filter(j => String(j.reference_number || '') === referencia);
}

async function getJournal({ accessToken, organizationId, dataCenter, journalId }) {
    const { api } = dcUrls(dataCenter);
    const res = await getZoho(`${api}/books/v3/journals/${journalId}`, {
        params: { organization_id: organizationId },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }, timeout: 30000,
    });
    return exigirOk(res, 'leer el asiento').journal || null;
}

async function createJournal({ accessToken, organizationId, dataCenter, journal }) {
    const { api } = dcUrls(dataCenter);
    const res = await axios.post(`${api}/books/v3/journals`, journal, {
        params: { organization_id: organizationId },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}`, 'Content-Type': 'application/json' }, timeout: 30000,
    });
    const j = exigirOk(res, 'crear el asiento').journal;
    if (!j?.journal_id) throw new Error('Zoho no devolvió el asiento creado.');
    return j;
}

async function updateJournal({ accessToken, organizationId, dataCenter, journalId, journal }) {
    const { api } = dcUrls(dataCenter);
    const res = await axios.put(`${api}/books/v3/journals/${journalId}`, journal, {
        params: { organization_id: organizationId },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}`, 'Content-Type': 'application/json' }, timeout: 30000,
    });
    return exigirOk(res, 'actualizar el asiento').journal || { journal_id: journalId };
}

async function deleteJournal({ accessToken, organizationId, dataCenter, journalId }) {
    const { api } = dcUrls(dataCenter);
    const res = await axios.delete(`${api}/books/v3/journals/${journalId}`, {
        params: { organization_id: organizationId },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }, timeout: 30000,
    });
    exigirOk(res, 'borrar el asiento');
    return true;
}

/**
 * Manda un asiento en borrador a aprobación (POST /journals/{id}/submit).
 * Si la organización no tiene aprobaciones activas, Zoho responde con un código
 * de error: quien llama lo trata como "sin aprobaciones" y el asiento queda en borrador.
 */
async function submitJournal({ accessToken, organizationId, dataCenter, journalId }) {
    const { api } = dcUrls(dataCenter);
    const res = await axios.post(`${api}/books/v3/journals/${journalId}/submit`, {}, {
        params: { organization_id: organizationId },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}`, 'Content-Type': 'application/json' }, timeout: 30000,
    });
    const d = exigirOk(res, 'mandar el asiento a aprobación');
    return { ok: true, mensaje: d.message || null };
}

/** Dirección del asiento en la web de Zoho Books (para el correo de aprobación). */
function urlAsientoWeb({ dataCenter, organizationId, journalId }) {
    const dc = String(dataCenter || 'com').toLowerCase();
    const dominio = dc === 'ca' ? 'books.zohocloud.ca' : `books.zoho.${DC[dc] ? dc : 'com'}`;
    return `https://${dominio}/app/${organizationId}#/journals/${journalId}`;
}

// ── Facturas y notas de crédito desde una fecha (inventario, inventarioFacturas.js) ──
// Scope: ZohoBooks.invoices.READ (facturas) y ZohoBooks.creditnotes.READ (notas).

/** Todas las facturas con fecha desde `dateStart` (YYYY-MM-DD), con su estado. */
async function listInvoicesDesde({ accessToken, organizationId, dataCenter, dateStart, maxPages = 20 }) {
    const { api } = dcUrls(dataCenter);
    const all = [];
    for (let page = 1; page <= maxPages; page++) {
        const res = await getZoho(`${api}/books/v3/invoices`, {
            params: { organization_id: organizationId, date_start: dateStart, page, per_page: 200, sort_column: 'date', sort_order: 'A' },
            headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }, timeout: 30000,
        });
        const d = exigirOk(res, 'leer las facturas');
        const lista = Array.isArray(d.invoices) ? d.invoices : [];
        all.push(...lista);
        if (d.page_context?.has_more_page !== true || !lista.length) return all;
    }
    throw new Error(`Hay más de ${maxPages * 200} facturas desde ${dateStart}: el listado quedó incompleto.`);
}

/** Todas las notas de crédito con fecha desde `dateStart`. */
async function listCreditNotesDesde({ accessToken, organizationId, dataCenter, dateStart, maxPages = 10 }) {
    const { api } = dcUrls(dataCenter);
    const all = [];
    for (let page = 1; page <= maxPages; page++) {
        const res = await getZoho(`${api}/books/v3/creditnotes`, {
            params: { organization_id: organizationId, date_start: dateStart, filter_by: 'Status.All', page, per_page: 200 },
            headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }, timeout: 30000,
        });
        const d = exigirOk(res, 'leer las notas de crédito');
        const lista = Array.isArray(d.creditnotes) ? d.creditnotes : [];
        all.push(...lista);
        if (d.page_context?.has_more_page !== true || !lista.length) return all;
    }
    throw new Error(`Hay más de ${maxPages * 200} notas de crédito desde ${dateStart}: el listado quedó incompleto.`);
}

// ── Mano de obra (sección 6): facturas de proveedor y diarios de un rango ──

/** Facturas de proveedor con fecha en [desde, hasta] (todas las páginas). */
async function listBillsRango({ accessToken, organizationId, dataCenter, desde, hasta, maxPages = 10 }) {
    const { api } = dcUrls(dataCenter);
    const all = [];
    for (let page = 1; page <= maxPages; page++) {
        const res = await getZoho(`${api}/books/v3/bills`, {
            params: { organization_id: organizationId, date_start: desde, date_end: hasta, filter_by: 'Status.All', page, per_page: 200 },
            headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }, timeout: 30000,
        });
        const d = exigirOk(res, 'leer las facturas de proveedor');
        const lista = Array.isArray(d.bills) ? d.bills : [];
        all.push(...lista.filter(b => String(b.date || '') >= desde && String(b.date || '') <= hasta));
        if (d.page_context?.has_more_page !== true || !lista.length) return all;
    }
    throw new Error(`Hay más de ${maxPages * 200} facturas de proveedor entre ${desde} y ${hasta}: el listado quedó incompleto.`);
}

async function getBillDetail({ accessToken, organizationId, dataCenter, billId }) {
    const { api } = dcUrls(dataCenter);
    const res = await getZoho(`${api}/books/v3/bills/${billId}`, {
        params: { organization_id: organizationId },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }, timeout: 20000,
    });
    return exigirOk(res, 'leer la factura de proveedor').bill || null;
}

/** Gastos con fecha en [desde, hasta] (todas las páginas). */
async function listExpensesRango({ accessToken, organizationId, dataCenter, desde, hasta, maxPages = 10 }) {
    const { api } = dcUrls(dataCenter);
    const all = [];
    for (let page = 1; page <= maxPages; page++) {
        const res = await getZoho(`${api}/books/v3/expenses`, {
            params: { organization_id: organizationId, date_start: desde, date_end: hasta, page, per_page: 200 },
            headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }, timeout: 30000,
        });
        const d = exigirOk(res, 'leer los gastos');
        const lista = Array.isArray(d.expenses) ? d.expenses : [];
        all.push(...lista.filter(e => String(e.date || '') >= desde && String(e.date || '') <= hasta));
        if (d.page_context?.has_more_page !== true || !lista.length) return all;
    }
    throw new Error(`Hay más de ${maxPages * 200} gastos entre ${desde} y ${hasta}: el listado quedó incompleto.`);
}

/** Detalle de un gasto (trae la cuenta y, si es detallado, sus líneas). */
async function getExpense({ accessToken, organizationId, dataCenter, expenseId }) {
    const { api } = dcUrls(dataCenter);
    const res = await getZoho(`${api}/books/v3/expenses/${expenseId}`, {
        params: { organization_id: organizationId },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }, timeout: 20000,
    });
    return exigirOk(res, 'leer el gasto').expense || null;
}

/** Diarios con fecha en [desde, hasta] (todas las páginas). */
async function listJournalsRango({ accessToken, organizationId, dataCenter, desde, hasta, maxPages = 10 }) {
    const { api } = dcUrls(dataCenter);
    const all = [];
    for (let page = 1; page <= maxPages; page++) {
        const res = await getZoho(`${api}/books/v3/journals`, {
            params: { organization_id: organizationId, date_start: desde, date_end: hasta, page, per_page: 200 },
            headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }, timeout: 30000,
        });
        const d = exigirOk(res, 'leer los diarios');
        const lista = Array.isArray(d.journals) ? d.journals : [];
        all.push(...lista.filter(j => String(j.journal_date || j.date || '') >= desde && String(j.journal_date || j.date || '') <= hasta));
        if (d.page_context?.has_more_page !== true || !lista.length) return all;
    }
    throw new Error(`Hay más de ${maxPages * 200} diarios entre ${desde} y ${hasta}: el listado quedó incompleto.`);
}

async function getCreditNoteDetail({ accessToken, organizationId, dataCenter, creditnoteId }) {
    const { api } = dcUrls(dataCenter);
    const res = await getZoho(`${api}/books/v3/creditnotes/${creditnoteId}`, {
        params: { organization_id: organizationId },
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }, timeout: 20000,
    });
    return exigirOk(res, 'leer la nota de crédito').creditnote || null;
}

module.exports = {
    listInvoicesDesde, listCreditNotesDesde, getCreditNoteDetail, listBillsRango, getBillDetail, listJournalsRango, listExpensesRango, getExpense,
    listChartOfAccounts, getAccount, findJournalsByReference, getJournal, createJournal, updateJournal, deleteJournal, submitJournal, urlAsientoWeb,
    categoriaCxP, listRecurringBills, getAccountBalanceByCode, listVendorBalances, getAccessToken, listInvoicesPage, listAllInvoices, listBillsPage, listAllBills, getInvoiceDetail, listInvoicePayments, findInvoiceIdByNumber, getContactDetail, listAllContacts, exchangeCode, listItems, createInvoice,
    _internos: { esFallaPasajera, conReintento } };
