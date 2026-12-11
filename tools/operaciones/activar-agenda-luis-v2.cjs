'use strict';

const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const admin = require('../../functions/node_modules/firebase-admin');

const proyecto = 'geniuskeeper-36553';
const correoMaster = 'lacteoca@lacteoca.com';
const sitio = 'https://geniuskeeper-36553.web.app';
const base = 'https://firestore.googleapis.com/v1/projects/' + proyecto + '/databases/(default)/documents';
const huellasVerificadas = new Set([
    '16fd70a985c95e4df6983c6f8b421b4ee22b42c2756df97783dd0f8d4d8dcc93',
    '397c6f6fce5b08ca8cc65058ca8323fb24d1c132f39521bc065ba7941d2210aa',
    '3815c56a57baeb7440363fd0378d94816b94054cea749bf1952f956c8281b212',
    '592f747832eecaa2f2df3a5b8a216a6c07b96789893c6916cd71b8c766f2b1e5',
]);

function firmaNombre(valor) {
    const normal = String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    return createHash('sha256').update(normal).digest('hex');
}
const perfilLuis = perfil => perfil?.role === 'vendedor' && perfil.active !== false
    && [perfil.name, perfil.nombre].some(v => huellasVerificadas.has(firmaNombre(v)));
const perfilMaster = perfil => perfil?.role === 'master' && perfil.active !== false
    && (!perfil.email || String(perfil.email).toLowerCase() === correoMaster);

async function tokenCliente(uid, apiKey) {
    const customToken = await admin.auth().createCustomToken(uid);
    const res = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=' + encodeURIComponent(apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: customToken, returnSecureToken: true }),
        signal: AbortSignal.timeout(16000),
    });
    if (!res.ok) throw new Error('autenticacion-de-verificacion-' + res.status);
    const { idToken } = await res.json();
    assert.ok(typeof idToken === 'string' && idToken.split('.').length === 3, 'identidad-no-verificada');
    const claims = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8'));
    assert.ok(claims.sub === uid && claims.aud === proyecto
        && claims.iss === 'https://securetoken.google.com/' + proyecto, 'identidad-no-verificada');
    return idToken;
}

async function leer(token, ruta, body) {
    const res = await fetch(base + ruta, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error('verificacion-de-permisos-' + res.status);
    return res.json();
}

async function verificarInterfazPublicada() {
    const recibir = async ruta => {
        const res = await fetch(sitio + ruta, {
            headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(16000),
        });
        if (!res.ok) throw new Error('interfaz-no-verificada');
        return res.text();
    };
    const html = await recibir('/');
    const entrada = html.match(/assets\/index-[a-zA-Z0-9_-]+\.js/)?.[0];
    assert.ok(entrada, 'interfaz-no-verificada');
    const shell = await recibir('/' + entrada);
    const identificador = nombre => shell.match(new RegExp(nombre + '-[a-zA-Z0-9_-]+[.]js'))?.[0];
    const jsVentas = identificador('VendedorLayout');
    const jsMaster = identificador('ManagerLayout');
    assert.ok(jsVentas && jsMaster, 'interfaz-no-verificada');
    const [ventas, master] = await Promise.all([recibir('/assets/' + jsVentas), recibir('/assets/' + jsMaster)]);
    assert.ok(ventas.includes('agendaComercialV2') && ventas.includes('Volver a la portada de GK')
        && master.includes('Agenda compartida'), 'interfaz-no-verificada');
    console.log('Interfaz publicada verificada: portada de Ventas y menú de Agenda compartida.');
}

async function operar() {
    const credencial = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
    assert.equal(credencial.project_id, proyecto, 'credencial-no-disponible');
    await verificarInterfazPublicada();
    const config = readFileSync('src/Firebase/config.js', 'utf8');
    const apiKey = config.match(/apiKey:\s*["']([^"']+)["']/)?.[1];
    assert.ok(apiKey, 'configuracion-cliente-no-disponible');
    admin.initializeApp({ projectId: proyecto, credential: admin.credential.cert(credencial) });
    const db = admin.firestore();
    const [cuentaMaster, candidatos] = await Promise.all([
        admin.auth().getUserByEmail(correoMaster),
        db.collection('users_metadata').where('role', '==', 'vendedor')
            .select('role', 'active', 'name', 'nombre', 'agendaComercial').get(),
    ]);
    const ventas = candidatos.docs.filter(snap => perfilLuis(snap.data()) && snap.get('agendaComercial') === true);
    assert.ok(ventas.length === 1 && !cuentaMaster.disabled, 'perfiles-no-univocos-o-inactivos');
    const vendedor = ventas[0].ref;
    const master = db.collection('users_metadata').doc(cuentaMaster.uid);
    const cuentaLuis = await admin.auth().getUser(vendedor.id);
    const masterSnap = await master.get();
    assert.ok(!cuentaLuis.disabled && cuentaLuis.uid !== cuentaMaster.uid && perfilMaster(masterSnap.data()), 'perfiles-no-verificados');

    // Sesiones efímeras de comprobación. Solo se usan en consultas con las
    // reglas de cliente y no se persisten ni se incluyen en la salida.
    const [sesionLuis, sesionMaster] = await Promise.all([
        tokenCliente(cuentaLuis.uid, apiKey),
        tokenCliente(cuentaMaster.uid, apiKey),
    ]);
    const portada = vendedor.collection('preferencias').doc('agenda');
    const registro = { agendaComercialV2: true, agendaComercialRevisorUid: cuentaMaster.uid };
    await db.runTransaction(async tx => {
        const [v, m, preferencia] = await tx.getAll(vendedor, master, portada);
        assert.ok(perfilLuis(v.data()) && v.get('agendaComercial') === true && perfilMaster(m.data()), 'perfiles-cambiaron');
        if (v.get('agendaComercialV2') !== true || v.get('agendaComercialRevisorUid') !== cuentaMaster.uid) {
            tx.update(vendedor, registro);
        }
        if (preferencia.get('fijada') !== true) tx.set(portada, { fijada: true }, { merge: true });
    });
    console.log('Configuración guardada para un único perfil de Ventas y su revisor Máster.');

    const rutaVentas = '/users_metadata/' + encodeURIComponent(cuentaLuis.uid);
    const consultaCompartida = {
        structuredQuery: {
            from: [{ collectionId: 'users_metadata' }],
            where: { fieldFilter: { field: { fieldPath: 'agendaComercialRevisorUid' }, op: 'EQUAL',
                value: { stringValue: cuentaMaster.uid } } },
        },
    };
    const [configVentas, fijada, consultaMaster, agendaMaster, agendaLuis] = await Promise.all([
        leer(sesionLuis, rutaVentas),
        leer(sesionLuis, rutaVentas + '/preferencias/agenda'),
        leer(sesionMaster, ':runQuery', consultaCompartida),
        leer(sesionMaster, rutaVentas + '/agenda_comercial?pageSize=1'),
        leer(sesionLuis, rutaVentas + '/agenda_comercial?pageSize=1'),
    ]);
    const esVendedor = documento => documento.fields?.role?.stringValue === 'vendedor'
        && documento.fields?.agendaComercialV2?.booleanValue === true
        && documento.fields?.agendaComercialRevisorUid?.stringValue === cuentaMaster.uid;
    assert.ok(esVendedor(configVentas) && fijada.fields?.fijada?.booleanValue === true, 'portada-no-verificada');
    assert.ok(consultaMaster.some(resultado => resultado.document?.name === configVentas.name
        && esVendedor(resultado.document)), 'descubrimiento-en-master-no-verificado');
    assert.equal(agendaMaster.documents?.[0]?.name, agendaLuis.documents?.[0]?.name, 'ruta-compartida-no-verificada');
    console.log('Perfil de Ventas verificado con reglas de cliente: Agenda activa y vista fijada en la portada azul.');
    console.log('Perfil de Máster verificado con reglas de cliente: la consulta de agendas compartidas encuentra la misma ruta.');
    console.log(agendaMaster.documents?.length ? 'La agenda contiene registros.' : 'La agenda nueva está lista para programar visitas.');
}

operar().catch(error => {
    const conocido = /^(credencial-no-disponible|configuracion-cliente-no-disponible|interfaz-no-verificada|perfiles-[a-z-]+|identidad-no-verificada|autenticacion-de-verificacion-\d+|verificacion-de-permisos-\d+|portada-no-verificada|descubrimiento-en-master-no-verificado|ruta-compartida-no-verificada)$/;
    const motivo = conocido.test(error.message) ? error.message
        : typeof error.code === 'number' ? 'Firestore ' + error.code
            : /^auth\/[a-z-]+$/.test(error.code || '') ? error.code : 'error-operacion';
    console.error('La operación no pudo verificarse: ' + motivo);
    process.exitCode = 1;
}).finally(() => admin.apps.length ? admin.app().delete() : undefined);
