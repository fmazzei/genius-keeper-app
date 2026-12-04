// Firebase emulators:exec --only firestore,auth --project demo-gk-mcp
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(new URL('../functions/package.json', import.meta.url));
const admin = require('firebase-admin');
const express = require('express');
const { generateKeyPair, exportJWK, createRemoteJWKSet, customFetch, SignJWT } = require('jose');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { auth } = require('@modelcontextprotocol/sdk/client/auth.js');
const { cargarConfiguracion, crearHandler } = require('./handlers/mcpChatgpt.js');

const projectId = process.env.GCLOUD_PROJECT || 'demo-gk-mcp';
if (!projectId.startsWith('demo-') || !process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('Esta prueba requiere el emulador Firestore y un proyecto demo-.');
}
admin.initializeApp({ projectId });
const db = admin.firestore();
const issuer = 'https://identidad.example/';
const resource = 'https://mcp.example/mcp';
const metaUrl = new URL('/.well-known/oauth-protected-resource/mcp', resource).href;
const clientId = 'chatgpt-prueba';
const subject = 'auth0|persona-aprobada';
const consulta = 'lacteoca:read';
const simulador = 'simulador:read';
const escritura = 'simulador:write';
const editor = 'auth0|editor-simulador';
const crear = 'lacteoca:create', actualizar = 'lacteoca:update', baja = 'lacteoca:delete';
const clienteWeb = 'aprobacion-fixture';
const config = cargarConfiguracion({
    CHATGPT_MCP_RESOURCE: resource,
    CHATGPT_MCP_ISSUER: issuer,
    CHATGPT_MCP_CLIENT_ID: clientId,
    CHATGPT_MCP_ESCRITURAS: JSON.stringify({ [editor]: { simulador_escenarios: ['actualizar'],
        kroma_suppliers: ['crear', 'actualizar', 'compensar'], competitors: ['crear', 'compensar', 'actualizar'] } }),
    CHATGPT_MCP_KROMA_HISTORICAS: "kroma_materials",
    CHATGPT_MCP_MODULOS: JSON.stringify({ [editor]: ['gk', 'kroma', 'simulador'] }),
    CHATGPT_MCP_APROBACION_CLIENT_ID: clienteWeb, CHATGPT_MCP_COMPENSAR_ALTAS: 'true',
    CHATGPT_MCP_SUBJECTS: JSON.stringify({ [subject]: [consulta, simulador], 'auth0|consulta': [consulta], [editor]: [consulta, simulador, escritura, crear, actualizar, baja] }),
});
const marcador = 'DATO-FICTICIO-DE-CREDENCIAL';
const { privateKey, publicKey } = await generateKeyPair('RS256');
const jwk = { ...await exportJWK(publicKey), kid: 'prueba', alg: 'RS256', use: 'sig' };
const claves = createRemoteJWKSet(new URL('.well-known/jwks.json', issuer), {
    [customFetch]: async (url) => {
        assert.equal(String(url), issuer + '.well-known/jwks.json');
        return Response.json({ keys: [jwk] });
    },
});
const crearToken = async (cambios = {}, typ = 'at+jwt') => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
        iss: issuer, aud: resource, sub: subject, client_id: clientId,
        exp: now + 300, iat: now, jti: randomUUID(), scope: `${consulta} ${simulador}`, ...cambios,
    }).setProtectedHeader({ alg: 'RS256', kid: 'prueba', typ }).sign(privateKey);
};

test('ChatGPT MCP por HTTP con Firestore de pruebas', async (t) => {
    const auditoria = [];
    const mensajes = [];
    let falloAuditoria;
    t.mock.method(console, 'warn', m => mensajes.push(m));
    t.mock.method(console, 'error', m => mensajes.push(m));
    const app = express();
    app.use(express.json());
    let autorizarIntercambio;
    const handler = crearHandler({
        intercambio: (...args) => autorizarIntercambio(...args),
        config, claves,
        registrar: async evento => {
            if (evento.resultado === falloAuditoria) throw new Error(marcador);
            auditoria.push(evento);
        },
    });
    app.use((req, res, next) => handler(req, res).catch(next));
    const http = app.listen(0, '127.0.0.1');
    t.after(async () => {
        http.closeAllConnections();
        await new Promise(resolve => http.close(resolve));
        await admin.app().delete();
    });
    await once(http, 'listening');
    const url = `http://127.0.0.1:${http.address().port}`;
    const token = await crearToken();
    const fecha = admin.firestore.Timestamp.fromDate(new Date('2026-01-08T14:00:00Z'));
    await Promise.all([
        db.doc('facturas_vendedor/oauth-01').set({ fecha, monto: 50, unidades: 10, estado: 'pagada', fechaPago: fecha, clienteName: marcador, password: marcador }),
        db.doc('facturas_vendedor/oauth-02').set({ fecha, monto: 35, balance: 35, estado: 'pendiente', unidades: db.doc('zoho_secure/creds') }),
        db.doc('facturas_vendedor/oauth-reposicion').set({ fecha, monto: 999, esReposicion: true }),
        db.doc('settings/appConfig').set({ zohoAutoUltima: 'fecha-invalida-que-el-piloto-no-necesita' }),
        db.doc('kroma_production_logs/oauth-historico').set({
            empresaId: 'lacteoca', estado: 'completada', fechaCierre: fecha,
            rendimientoLitrosPorKg: 4, rendimientoKg: 6, litrosNetos: 24, productoNombre: marcador,
        }),
        db.doc('kroma_milk_reception/oauth-lacteoca').set({ empresaId: 'lacteoca', fecha, litros: 100, costoUsdLitro: 0.5, proveedorNombre: marcador }),
        db.doc('kroma_milk_reception/oauth-otra').set({ empresaId: 'otra', fecha, litros: 3000 }),
        db.doc('zoho_secure/creds').set({ clientSecret: marcador }),
        db.doc('users_metadata/alguien/tokens/fcm').set({ valor: marcador }),
        db.doc('mcp_cambios/respaldo').set({ antes: marcador }),
        db.doc('mcp_auditoria/evento').set({ parametros: marcador }),
        db.doc('mcp_rechazos/evento').set({ cliente: marcador }),
        db.doc('simulador_escenarios/oauth-base').set({ empresaId: 'lacteoca', tipo: 'base', active: true, datos: marcador, nota: marcador }),
        db.doc('simulador_escenarios/oauth-otra').set({ empresaId: 'otra', tipo: 'base', active: true, datos: marcador }),
    ]);
    const rpc = (method, params = {}, { bearer = token, path = '/mcp', headers = {} } = {}) => fetch(url + path, {
        method: 'POST', headers: {
            'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
            ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...headers,
        },
        body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params }),
    });
    const call = async (name, args = {}, opts) => {
        const res = await rpc('tools/call', { name, arguments: args }, opts);
        const payload = await res.json();
        assert.ok(!JSON.stringify(payload).includes(marcador));
        return { res, payload, salida: payload.result?.content?.[0]?.text };
    };

    await t.test('metadatos RFC 9728 y challenge 401 sin credenciales', async () => {
        const r = await rpc('tools/list', {}, { bearer: '' });
        assert.equal(r.status, 401);
        assert.equal(r.headers.get('www-authenticate'), `Bearer resource_metadata="${metaUrl}", scope="${consulta} ${simulador} offline_access"`);
        for (const ruta of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
            const datos = await fetch(url + ruta).then(r => r.json());
            assert.deepEqual(datos, {
                resource, authorization_servers: [issuer], scopes_supported: [consulta, simulador, crear, actualizar, baja], bearer_methods_supported: ['header'],
            });
        }
        assert.equal((await fetch(url + '/.well-known/oauth-authorization-server')).status, 404);
    });

    await t.test('cliente prerregistrado, Authorization Code S256 y renovación contra IdP simulado', async () => {
        let redireccion, verificador, tokens;
        let revocado = false;
        const redirect = 'https://chatgpt.com/connector/oauth/prueba';
        const secretoFixture = 'valor-ficticio-cliente-confidencial';
        const provider = {
            redirectUrl: redirect,
            clientMetadata: { redirect_uris: [redirect], token_endpoint_auth_method: 'client_secret_post' },
            clientInformation: () => ({ client_id: clientId, client_secret: secretoFixture, issuer }),
            state: () => 'estado-de-prueba',
            tokens: () => tokens,
            saveTokens: nuevo => { tokens = nuevo; },
            redirectToAuthorization: u => { redireccion = u; },
            saveCodeVerifier: v => { verificador = v; },
            codeVerifier: () => verificador,
        };
        const fetchFn = async (u, init) => {
            const destino = String(u);
            if (destino === metaUrl) return fetch(url + new URL(destino).pathname, init);
            if (destino === issuer + '.well-known/oauth-authorization-server') {
                return Response.json({
                    issuer, authorization_endpoint: issuer + 'authorize', token_endpoint: issuer + 'oauth/token',
                    response_types_supported: ['code'], code_challenge_methods_supported: ['S256'],
                    grant_types_supported: ['authorization_code', 'refresh_token'],
                    token_endpoint_auth_methods_supported: ['client_secret_post'],
                });
            }
            assert.equal(destino, issuer + 'oauth/token');
            const body = new URLSearchParams(init.body);
            assert.equal(body.get('client_id'), clientId);
            assert.equal(body.get('client_secret'), secretoFixture);
            assert.equal(body.get('resource'), resource);
            if (body.get('grant_type') === 'refresh_token') {
                if (revocado) return Response.json({ error: 'invalid_grant' }, { status: 400 });
                assert.equal(body.get('refresh_token'), 'refresh-fixture');
                return Response.json({ access_token: await crearToken(), token_type: 'Bearer', refresh_token: 'rotado-fixture' });
            }
            assert.equal(body.get('grant_type'), 'authorization_code');
            assert.equal(body.get('code'), 'codigo-fixture');
            assert.equal(body.get('redirect_uri'), redirect);
            assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'), redireccion.searchParams.get('code_challenge'));
            return Response.json({ access_token: token, token_type: 'Bearer', refresh_token: 'refresh-fixture' });
        };
        const opciones = { serverUrl: resource, resourceMetadataUrl: new URL(metaUrl), fetchFn, scope: `${consulta} ${simulador} offline_access` };
        assert.equal(await auth(provider, opciones), 'REDIRECT');
        assert.equal(redireccion.searchParams.get('client_id'), clientId);
        assert.equal(redireccion.searchParams.get('resource'), resource);
        assert.equal(redireccion.searchParams.get('code_challenge_method'), 'S256');
        assert.equal(redireccion.searchParams.get('state'), 'estado-de-prueba');
        assert.deepEqual(redireccion.searchParams.get('scope').split(' '), [consulta, simulador, 'offline_access']);
        assert.equal(await auth(provider, { ...opciones, authorizationCode: 'codigo-fixture' }), 'AUTHORIZED');
        assert.equal(tokens.access_token, token);
        assert.equal(await auth(provider, opciones), 'AUTHORIZED');
        assert.equal(tokens.refresh_token, 'rotado-fixture');
        assert.equal((await rpc('tools/list', {}, { bearer: tokens.access_token })).status, 200);
        revocado = true;
        await assert.rejects(auth(provider, opciones), { name: 'InvalidGrantError' });
        tokens = undefined;
        assert.equal(await auth(provider, opciones), 'REDIRECT');
    });

    await t.test('firma, tipo, emisor, audiencia, validez, cliente, identidad y alcance', async () => {
        const now = Math.floor(Date.now() / 1000);
        const invalidos = [
            'no-es-un-jwt', token.slice(0, -5) + 'XXXXX',
            await crearToken({ exp: now - 1, iat: now - 40 }),
            await crearToken({ iss: 'https://otro.example/' }), await crearToken({ aud: 'https://otro.example/mcp' }),
            await crearToken({ aud: [resource, 'https://otro.example/mcp'] }),
            await crearToken({ client_id: 'otro-cliente' }), await crearToken({ sub: 'agente@clients' }),
            await crearToken({ exp: now + 601 }), await crearToken({}, 'JWT'), await crearToken({ sub: 123 }),
        ];
        for (const bearer of invalidos) {
            const res = await rpc('tools/list', {}, { bearer });
            assert.equal(res.status, 401);
            assert.match(res.headers.get('www-authenticate'), /invalid_token/);
        }
        const noUsuario = await crearToken({ sub: 'auth0|sin-permiso' });
        const noAlcance = await crearToken({ scope: 'openid' });
        assert.equal((await rpc('tools/list', {}, { bearer: noUsuario })).status, 403);
        assert.match((await rpc('tools/list', {}, { bearer: noAlcance })).headers.get('www-authenticate'), /insufficient_scope/);
        assert.equal((await rpc('tools/list', {}, { headers: { Origin: 'https://otro.example' } })).status, 403);
        assert.equal((await rpc('tools/list', {}, { path: '/mcp?access_token=' + token })).status, 400);
        assert.equal((await rpc('tools/list', {}, { bearer: '', headers: { 'X-API-Key': marcador } })).status, 401);
        assert.equal((await fetch(url + '/estado')).status, 404);
    });

    await t.test('SDK MCP y matriz de herramientas de solo lectura', async () => {
        const client = new Client({ name: 'pruebas', version: '1.0.0' });
        const transport = new StreamableHTTPClientTransport(new URL(url + '/mcp'), { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
        try {
            await client.connect(transport);
            const { tools } = await client.listTools();
            assert.equal(tools.length, 7);
            for (const tool of tools) {
                assert.equal(tool.annotations.readOnlyHint, true);
                assert.equal(tool._meta.securitySchemes[0].type, 'oauth2');
            }
            assert.equal(transport.sessionId, undefined);
            const limitado = await crearToken({ sub: 'auth0|consulta' });
            assert.equal((await rpc('tools/list', {}, { bearer: limitado }).then(r => r.json())).result.tools.length, 5);
            const sinSim = await crearToken({ scope: consulta });
            assert.match((await call('simulador_datos_reales', {}, { bearer: sinSim })).res.headers.get('www-authenticate'), /simulador:read/);
            for (const name of ['listar_usuarios', 'crear_documento', 'actualizar_documento', 'borrar_documento', 'escribir_lote',
                'deshacer_cambio', 'simulador_escenario_leer', 'simulador_escenario_guardar', 'simulador_escenario_archivar', marcador]) {
                const { payload, res } = await call(name);
                assert.equal(res.status, 403);
                assert.equal(payload.error, 'herramienta_no_autorizada');
            }
        } finally {
            await client.close();
        }
    });

    await t.test('proyecciones, filtros, referencias, cursores y aislamiento de empresa', async () => {
        const d = JSON.parse((await call('leer_documento', { ruta: 'facturas_vendedor/oauth-01' })).salida);
        assert.deepEqual(d.datos, { fecha: fecha.toDate().toISOString(), fechaPago: fecha.toDate().toISOString(), monto: 50, unidades: 10 });
        const esq = JSON.parse((await call('esquema_coleccion', { coleccion: 'facturas_vendedor' })).salida);
        assert.ok(!esq.campos.password && !esq.campos.clienteName);
        const coleccion = 'facturas_vendedor';
        const pagina = JSON.parse((await call('consultar_coleccion', { coleccion, limite: 1, ordenarPor: 'monto' })).salida);
        assert.equal(pagina.documentos[0].id, 'oauth-02');
        assert.equal(pagina.documentos[0].datos.unidades, undefined);
        const siguiente = JSON.parse((await call('consultar_coleccion', { coleccion, limite: 1, ordenarPor: 'monto', cursor: pagina.cursor })).salida);
        assert.equal(siguiente.documentos[0].id, 'oauth-01');
        const cnt = JSON.parse((await call('contar', { coleccion: 'kroma_milk_reception', filtros: [{ campo: 'litros', operador: '>', valor: 30 }] })).salida);
        assert.equal(cnt.total, 1);
        const otra = JSON.parse((await call('leer_documento', { ruta: 'kroma_milk_reception/oauth-otra' })).salida);
        assert.equal(otra.existe, false);
        for (const [name, args] of [
            ['listar_colecciones', { rutaDocumento: 'users_metadata/alguien' }],
            ['consultar_coleccion', { coleccion, grupo: true }],
            ['consultar_coleccion', { coleccion, cursor: 'zoho_secure/creds' }],
            ['consultar_coleccion', { coleccion, cursor: 'kroma_milk_reception/oauth-lacteoca' }],
            ['consultar_coleccion', { coleccion: 'kroma_milk_reception', cursor: 'kroma_milk_reception/oauth-otra' }],
            ['consultar_coleccion', { coleccion, ordenarPor: 'password' }],
            ['contar', { coleccion, filtros: [{ campo: 'password', operador: '==', valor: marcador }] }],
            ...['users_metadata/alguien/tokens/fcm', 'mcp_cambios/respaldo', 'mcp_rechazos/evento', 'mcp_auditoria/evento', 'zoho_secure/creds']
                .map(ruta => ['leer_documento', { ruta }]),
        ]) assert.equal((await call(name, args)).payload.result?.isError, true);
    });

    await t.test('simulador, correlación y fallo cerrado de auditoría', async () => {
        const meses = JSON.parse((await call('simulador_datos_reales', { desde: '2026-01', hasta: '2026-01' })).salida);
        assert.equal(meses.months[0].sales.revenue, 85);
        assert.equal(meses.months[0].milk.liters, 100);
        assert.deepEqual(meses.months[0].production, { kg: 6, liters: 24, lots: 1 });
        assert.equal(meses.cash, undefined);
        assert.equal(meses.receivables, undefined);
        assert.equal((await call('simulador_datos_reales', { caja: true })).payload.result.isError, true);
        const escenarios = JSON.parse((await call('simulador_escenarios')).salida);
        assert.deepEqual(escenarios.escenarios, [{ id: 'oauth-base', tipo: 'base', active: true }]);
        const r = await call('leer_documento', { ruta: 'facturas_vendedor/oauth-01' });
        const eventos = auditoria.filter(e => e.correlacion === r.res.headers.get('x-request-id'));
        assert.deepEqual(eventos.map(e => e.resultado), ['iniciada', 'correcta']);
        assert.equal(eventos[1].sujeto, subject);
        assert.equal(eventos[1].cliente, clientId);
        assert.equal(eventos[1].herramienta, 'leer_documento');
        assert.equal(eventos[1].operacion, 'lectura');
        assert.ok(eventos[1].fecha);
        falloAuditoria = 'iniciada';
        assert.equal((await call('leer_documento', { ruta: 'facturas_vendedor/oauth-01' })).res.status, 503);
        falloAuditoria = 'correcta';
        assert.equal((await call('leer_documento', { ruta: 'facturas_vendedor/oauth-01' })).payload.result.isError, true);
        const telemetria = JSON.stringify({ auditoria, mensajes });
        for (const valor of [token, marcador, 'facturas_vendedor/oauth-01', 'rotado-fixture']) assert.ok(!telemetria.includes(valor));
    });

    await t.test('catálogo por sujeto, relaciones y subcolección con dueño verificado', async () => {
        falloAuditoria = undefined;
        const bearer = await crearToken({ sub: editor });
        const consultaOp = async args => call('consultar_empresa', args, { bearer });
        await db.doc('depots/planta').set({ empresaId: 'lacteoca', name: 'Planta' });
        await db.doc('depots/planta/stock/yogur').set({ lotes: [{ lote: 'A', cantidad: 5, token: marcador }], clave: marcador });
        await db.doc('depots/externo').set({ empresaId: 'otra' });
        const catalogo = JSON.parse((await call('catalogo_empresarial', {}, { bearer })).salida).recursos;
        assert.ok(catalogo.length > 55);
        assert.ok(catalogo.some(x => x.ruta === 'depots/{id}/stock'));
        assert.equal(catalogo.find(x => x.ruta === 'kroma_production_logs').relaciones.recetaId, 'kroma_recipes');
        assert.deepEqual(JSON.parse((await consultaOp({ coleccion: 'depots/planta/stock' })).salida).documentos[0].datos,
            { lotes: [{ lote: 'A', cantidad: 5 }] });
        for (const args of [{ coleccion: 'depots/externo/stock' }, { coleccion: 'zoho_secure' },
            { coleccion: 'mcp_ops_recibos' }, { coleccion: 'depots', campos: ['password'] }]) {
            assert.equal((await consultaOp(args)).payload.result.isError, true);
        }
        const fila = JSON.parse((await consultaOp({ coleccion: 'kroma_milk_reception', id: 'oauth-otra' })).salida);
        assert.deepEqual(fila, { existe: false });
    });

    await t.test('históricos, cursores por consulta y recursos especiales', async () => {
        const bearer = await crearToken({ sub: editor });
        const args = { coleccion: 'kroma_materials', campos: ['nombre', 'costoUSD'], limite: 1, historicosSinEmpresa: true };
        for (const [id, datos] of [['a-privado', { empresaId: 'otra', nombre: marcador }], ['b-antiguo', { nombre: 'Maíz', costoUSD: marcador }],
            ['c-antiguo', { nombre: 'Leche', costoUSD: 2 }]]) await db.doc('kroma_materials/' + id).set(datos);
        const query = async a => call('consultar_empresa', a, { bearer });
        const primera = JSON.parse((await query(args)).salida);
        assert.deepEqual(primera.documentos, []);
        assert.match(primera.cursor, /^[a-f0-9]{48}$/);
        const segunda = JSON.parse((await query({ ...args, cursor: primera.cursor })).salida);
        assert.deepEqual(segunda.documentos, [{ id: 'b-antiguo', datos: { nombre: 'Maíz' } }]);
        assert.equal((await query({ ...args, campos: ['nombre'], cursor: primera.cursor })).payload.result.isError, true);
        assert.equal((await query({ ...args, coleccion: 'kroma_suppliers' })).payload.result.isError, true);
        assert.equal((await query({ coleccion: 'settings', id: 'appConfig' })).payload.result.isError, true);
        assert.equal((await query({ coleccion: 'authenticators/lacteoca_operaciones/authenticators' })).payload.result.isError, true);
    });
    await t.test('un consentimiento humano por lote, recuperación, conflicto y permisos independientes', async () => {
        const bearer = await crearToken({ sub: editor, scope: [consulta, simulador, crear, actualizar, baja].join(' ') });
        const limitado = await crearToken({ sub: editor, scope: [consulta, actualizar].join(' ') });
        const op = (name, args, cred = bearer) => call(name, args, { bearer: cred });
        const correcto = async (name, args, cred) => {
            const r = await op(name, args, cred);
            assert.equal(r.res.status, 200);
            assert.ok(!r.payload.result.isError, name + ': ' + r.salida);
            return JSON.parse(r.salida);
        };
        const id = 'simulador_escenarios/borrador', proveedor = 'kroma_suppliers/campo';
        const cambios = [{ accion: 'actualizar', ruta: id, valores: { nombre: 'Segundo' } },
            { accion: 'actualizar', ruta: proveedor, valores: { nombreComercial: 'Campo Norte' } }];
        await db.doc(id).set({ empresaId: 'lacteoca', tipo: 'escenario', active: true, nombre: 'Primero', datos: marcador });
        await db.doc(proveedor).set({ empresaId: 'lacteoca', active: true, nombreComercial: 'Campo', numeroCuenta: marcador });
        const solicitud = operaciones => ({ operaciones, clave: randomUUID(), motivo: 'Validación aislada' });
        const aprobar = async (plan, sub = editor) => {
            const ruta = new URL(plan.aprobar).pathname;
            const inicio = await fetch(url + ruta, { redirect: 'manual' });
            assert.equal(inicio.status, 303);
            const authUrl = new URL(inicio.headers.get('location'));
            const cookie = inicio.headers.get('set-cookie').split(';')[0];
            const params = authUrl.searchParams;
            autorizarIntercambio = async (destino, opciones) => {
                assert.equal(String(destino), issuer + 'oauth/token');
                assert.equal(createHash('sha256').update(opciones.body.get('code_verifier')).digest('base64url'), params.get('code_challenge'));
                const jwt = await new SignJWT({ nonce: params.get('nonce'), sub }).setIssuer(issuer).setAudience(clienteWeb)
                    .setIssuedAt().setExpirationTime('3m').setProtectedHeader({ alg: 'RS256', kid: 'prueba' }).sign(privateKey);
                return Response.json({ id_token: jwt });
            };
            const ret = await fetch(url + '/aprobaciones/retorno', { method: 'POST', body: new URLSearchParams({ code: 'prueba', state: params.get('state') }), redirect: 'manual', headers: { cookie } });
            if (sub !== editor) return assert.equal(ret.status, 403);
            assert.equal(ret.status, 303);
            const nuevaCookie = ret.headers.get('set-cookie').split(';')[0];
            const vista = await fetch(url + ret.headers.get('location'), { headers: { cookie: nuevaCookie } }).then(r => r.text());
            assert.ok(vista.includes('Revisar cambio'));
            assert.ok(!vista.includes(marcador));
            const csrf = vista.match(/name="csrf" value="([^"]+)"/)[1];
            const confirmar = (origen, valor) => fetch(url + ruta, { method: 'POST', headers: { cookie: nuevaCookie, origin: origen },
                body: new URLSearchParams({ csrf: valor }) });
            assert.equal((await confirmar('https://otro.example', csrf)).status, 403);
            assert.equal((await confirmar(new URL(resource).origin, 'a'.repeat(43))).status, 403);
            assert.equal((await confirmar(new URL(resource).origin, csrf)).status, 200);
            assert.equal((await confirmar(new URL(resource).origin, csrf)).status, 403);
        };
        const req = solicitud(cambios);
        const plan = await correcto('preparar_cambio', req);
        assert.equal((await correcto('preparar_cambio', req)).id, plan.id);
        assert.equal((await op('simulador_escenario_editar', { id: 'borrador', nombre: 'X', motivo: 'probar' })).res.status, 403);
        assert.equal((await op('aplicar_cambio', { id: plan.id })).payload.result.isError, true);
        await aprobar(plan, subject);
        await aprobar(plan);
        assert.equal((await db.doc(id).get()).get('nombre'), 'Primero');
        assert.equal((await correcto('aplicar_cambio', { id: plan.id })).estado, 'aplicado');
        assert.equal((await correcto('aplicar_cambio', { id: plan.id })).estado, 'aplicado');
        assert.equal((await db.doc(id).get()).get('nombre'), 'Segundo');
        const respaldo = await db.doc('authenticators/lacteoca_operaciones/authenticators/recibo_' + plan.id).get();
        assert.equal(respaldo.get('aprobacion.sujeto'), editor);
        assert.ok(!JSON.stringify(respaldo.data()).includes(marcador));
        const reversion = await correcto('preparar_reversion', { id: plan.id, clave: randomUUID(), motivo: 'Restaurar' });
        await aprobar(reversion);
        await correcto('aplicar_cambio', { id: reversion.id });
        assert.equal((await db.doc(id).get()).get('nombre'), 'Primero');
        assert.equal((await db.doc(proveedor).get()).get('nombreComercial'), 'Campo');
        const conflicto = await correcto('preparar_cambio', solicitud(cambios));
        await aprobar(conflicto);
        await db.doc(proveedor).update({ nombreComercial: 'Cambio concurrente' });
        assert.equal((await op('aplicar_cambio', { id: conflicto.id })).payload.result.isError, true);
        assert.equal((await db.doc(id).get()).get('nombre'), 'Primero');
        for (const [ruta, tipo, active, empresaId] of [['base-fija', 'base', true, 'lacteoca'],
            ['archivado', 'escenario', false, 'lacteoca'], ['ajeno', 'escenario', true, 'otra']]) {
            await db.doc('simulador_escenarios/' + ruta).set({ tipo, active, empresaId, nombre: 'Original' });
            const intent = solicitud([{ ...cambios[0], ruta: 'simulador_escenarios/' + ruta }]);
            assert.equal((await op('preparar_cambio', intent)).payload.result.isError, true);
        }
        const caducado = await correcto('preparar_cambio', solicitud([cambios[0]]));
        await aprobar(caducado);
        await db.doc('authenticators/lacteoca_operaciones/authenticators/plan_' + caducado.id).update({ caduca: Date.now() - 1000 });
        assert.equal((await op('aplicar_cambio', { id: caducado.id })).payload.result.isError, true);
        const alta = solicitud([{ accion: 'crear', ruta: 'competitors/muestra', valores: { name: 'A', brand: 'A', weight_g: 50, category: 'direct' } }]);
        assert.equal((await op('preparar_cambio', alta, limitado)).payload.result.isError, true);
        const soloAlta = await crearToken({ sub: editor, scope: [consulta, crear].join(' ') });
        assert.equal((await op('preparar_cambio', solicitud(cambios), soloAlta)).payload.result.isError, true);
        const nuevo = await correcto('preparar_cambio', alta, soloAlta);
        await aprobar(nuevo);
        await correcto('aplicar_cambio', { id: nuevo.id }, soloAlta);
        assert.equal((await db.doc('competitors/muestra').get()).get('active'), true);
        const anular = await correcto('preparar_reversion', { id: nuevo.id, clave: randomUUID(), motivo: 'Anular alta' });
        await aprobar(anular);
        await correcto('aplicar_cambio', { id: anular.id });
        assert.equal((await db.doc('competitors/muestra').get()).get('active'), false);
        const proveedorNuevo = await correcto('preparar_cambio', solicitud([{ accion: 'crear', ruta: 'kroma_suppliers/campo-nuevo',
            valores: { nombreComercial: 'Campo Nuevo' } }]), soloAlta);
        await aprobar(proveedorNuevo);
        await correcto('aplicar_cambio', { id: proveedorNuevo.id }, soloAlta);
        assert.deepEqual((await db.doc('kroma_suppliers/campo-nuevo').get()).get('tipos'), []);
        assert.equal((await op('preparar_reversion', { id: proveedorNuevo.id, clave: randomUUID(), motivo: 'Anular' }, soloAlta)).payload.result.isError, true);
        for (const extra of [{ accion: 'borrar', ruta: id, valores: {} }, { accion: 'actualizar', ruta: 'gk_comandos/uno', valores: { tipo: 'a' } },
            { accion: 'actualizar', ruta: id, valores: { empresaId: 'otra' } }]) {
            assert.equal((await op('preparar_cambio', solicitud([extra]))).payload.result.isError, true);
        }
    });
});
