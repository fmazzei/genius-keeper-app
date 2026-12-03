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
const config = cargarConfiguracion({
    CHATGPT_MCP_RESOURCE: resource,
    CHATGPT_MCP_ISSUER: issuer,
    CHATGPT_MCP_CLIENT_ID: clientId,
    CHATGPT_MCP_SUBJECTS: JSON.stringify({ [subject]: [consulta, simulador], 'auth0|consulta': [consulta], [editor]: [consulta, simulador, escritura] }),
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
    const handler = crearHandler({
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
                resource, authorization_servers: [issuer], scopes_supported: [consulta, simulador, escritura], bearer_methods_supported: ['header'],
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

    await t.test('edición de escenarios con permiso explícito y copia transaccional', async () => {
        const nombre = 'simulador_escenario_editar';
        const inicial = { empresaId: 'lacteoca', tipo: 'escenario', active: true, nombre: 'Inicial', datos: marcador };
        const escenario = db.doc('simulador_escenarios/oauth-edicion');
        await Promise.all([
            escenario.set(inicial),
            db.doc('simulador_escenarios/oauth-archivado').set({ ...inicial, active: false }),
            db.doc('simulador_escenarios/oauth-otra').set({ ...inicial, empresaId: 'otra' }),
        ]);
        const datos = { id: escenario.id, nombre: 'Actualizado', nota: 'Nota de prueba', motivo: 'Revisión de prueba' };
        const tokenSinPerfil = await crearToken({ scope: `${consulta} ${simulador} ${escritura}` });
        const tokenSinAlcance = await crearToken({ sub: editor });
        const bearer = await crearToken({ sub: editor, scope: `${consulta} ${simulador} ${escritura}` });
        assert.equal((await call(nombre, datos, { bearer: tokenSinPerfil })).payload.error, 'herramienta_no_autorizada');
        assert.match((await call(nombre, datos, { bearer: tokenSinAlcance })).res.headers.get('www-authenticate'), /simulador:write/);
        const lista = await rpc('tools/list', {}, { bearer }).then(r => r.json());
        const herramienta = lista.result.tools.find(tool => tool.name === nombre);
        assert.equal(herramienta.annotations.readOnlyHint, false);
        assert.deepEqual(herramienta._meta.securitySchemes[0].scopes, [escritura]);

        for (const id of ['oauth-base', 'oauth-otra', 'oauth-archivado', 'inexistente']) {
            assert.equal((await call(nombre, { ...datos, id }, { bearer })).payload.result.isError, true);
        }
        falloAuditoria = 'iniciada';
        assert.equal((await call(nombre, datos, { bearer })).res.status, 503);
        assert.deepEqual((await escenario.get()).data(), inicial);

        falloAuditoria = 'correcta';
        const r = await call(nombre, { ...datos, tipo: 'base', empresaId: 'otra', datos: '{}' }, { bearer });
        const { cambioId, aplicado } = JSON.parse(r.salida);
        assert.equal(aplicado, true);
        falloAuditoria = undefined;
        const nuevo = (await escenario.get()).data();
        assert.deepEqual({ ...nuevo, guardadoEn: undefined }, { ...inicial, nombre: datos.nombre, nota: datos.nota, guardadoEn: undefined });
        const copia = (await db.doc(`mcp_cambios/${cambioId}`).get()).data();
        assert.deepEqual(copia.antes, inicial);
        assert.equal(copia.herramienta, nombre);
        assert.equal(copia.motivo, datos.motivo);
        assert.equal(copia.actor.sujeto, editor);
        assert.equal(copia.actor.correlacion, r.res.headers.get('x-request-id'));
        assert.match(copia.firmaDespues, /^[a-f0-9]{64}$/);
        assert.equal(auditoria.find(e => e.correlacion === copia.actor.correlacion).operacion, 'escritura');
        assert.deepEqual(JSON.parse((await call(nombre, datos, { bearer })).salida), { id: escenario.id, aplicado: false });
        assert.deepEqual((await escenario.get()).data(), nuevo);
        assert.ok(!JSON.stringify(auditoria).includes(datos.motivo));
    });
});
