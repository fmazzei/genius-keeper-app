const { randomUUID } = require("node:crypto");
const { createRemoteJWKSet, jwtVerify } = require("jose");
const { crearServidor, atenderMcp } = require("./mcpServer");
const { ALCANCES, ALCANCES_LECTURA, CONSULTA, HERRAMIENTAS, crearPolitica } = require("./mcpChatgptPolicy");

const admin = require("firebase-admin");
const ops = require("./operaciones");
const { navegador } = require("./operaciones/aprobaciones");
const RUTA_MCP = "/mcp";
const RUTA_METADATA = "/.well-known/oauth-protected-resource";
const ID_CLIENTE = /^[a-zA-Z0-9_-]{1,128}$/;
const SUJETO = /^[a-zA-Z0-9_:.@|-]{1,180}$/;
const VIDA_MAXIMA = 600;
const ALCANCES_CONEXION = [...ALCANCES_LECTURA, "offline_access"].join(" ");

function urlHttps(url, ruta) {
    let u;
    try {
        u = new URL(url);
    } catch {
        throw new Error("URL OAuth inválida.");
    }
    if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash
        || u.pathname !== ruta || u.href !== url) throw new Error("URL OAuth inválida.");
    return u;
}

function cargarConfiguracion(env) {
    urlHttps(env.CHATGPT_MCP_RESOURCE, RUTA_MCP);
    urlHttps(env.CHATGPT_MCP_ISSUER, "/");
    if (!ID_CLIENTE.test(env.CHATGPT_MCP_CLIENT_ID || "")) throw new Error("Cliente OAuth inválido.");
    let configurados;
    try {
        configurados = JSON.parse(env.CHATGPT_MCP_SUBJECTS || "{}");
    } catch {
        throw new Error("Lista de identidades inválida.");
    }
    if (!configurados || Array.isArray(configurados) || typeof configurados !== "object") {
        throw new Error("Lista de identidades inválida.");
    }
    const usuarios = new Map();
    for (const [sub, permisos] of Object.entries(configurados)) {
        if (!SUJETO.test(sub) || sub.endsWith("@clients") || !Array.isArray(permisos)
            || !permisos.includes(CONSULTA) || permisos.some(p => ![...ALCANCES, ops.CREATE, ops.UPDATE, ops.DELETE].includes(p))) {
            throw new Error("Permisos de identidad inválidos.");
        }
        usuarios.set(sub, new Set(permisos));
    }
    return { ...ops.configuracion(env, usuarios), resource: env.CHATGPT_MCP_RESOURCE, issuer: env.CHATGPT_MCP_ISSUER, clientId: env.CHATGPT_MCP_CLIENT_ID, usuarios };
}

function crearHandler({ config, registrar, intercambio, claves = createRemoteJWKSet(new URL(".well-known/jwks.json", config.issuer), {
    timeoutDuration: 3500,
}) }) {
    const metadataUrl = new URL(RUTA_METADATA + RUTA_MCP, config.resource).href;
    const scopes = new Set(ALCANCES_LECTURA);
    if (config.clienteAprobacion) {
        for (const [sub, permisos] of config.usuarios) {
            if (config.modulos.has(sub)) for (const p of [ops.CREATE, ops.UPDATE, ops.DELETE]) if (permisos.has(p)) scopes.add(p);
        }
    }
    const web = config.clienteAprobacion && navegador({ db: admin.firestore(), config, claves, intercambio,
        contexto: sub => ops.contexto(config, sub, config.usuarios.get(sub)) });
    const metadata = {
        resource: config.resource,
        authorization_servers: [config.issuer],
        scopes_supported: [...scopes],
        bearer_methods_supported: ["header"],
    };
    const desafío = (error, alcance = ALCANCES_CONEXION) =>
        `Bearer resource_metadata="${metadataUrl}", scope="${alcance}"${error ? `, error="${error}"` : ""}`;

    return async (req, res) => {
        const correlacion = randomUUID();
        res.set("Cache-Control", "no-store").set("X-Request-ID", correlacion);
        const rechazar = (status, razon, challenge) => {
            // Exclusivamente valores definidos por el código. Sin URL, cabeceras,
            // nombres de herramientas libres, errores del proveedor ni cuerpo.
            console.warn(JSON.stringify({ evento: "mcp_oauth_rechazo", correlacion, razon }));
            if (challenge) res.set("WWW-Authenticate", challenge);
            return res.status(status).json({ error: razon });
        };
        if (web && req.path.startsWith("/aprobaciones/")) {
            req.url = req.url.slice("/aprobaciones".length);
            return web(req, res, () => res.sendStatus(404));
        }
        if (req.originalUrl.includes("?")) return rechazar(400, "url_invalida");
        const origin = req.get("origin");
        if (origin && origin !== "https://chatgpt.com") return rechazar(403, "origen_no_permitido");
        if ([RUTA_METADATA, RUTA_METADATA + RUTA_MCP].includes(req.path)) {
            if (req.method !== "GET") return res.set("Allow", "GET").sendStatus(405);
            return res.json(metadata);
        }
        if (req.path !== RUTA_MCP) return res.sendStatus(404);

        const auth = req.get("authorization") || "";
        if (!auth) return rechazar(401, "autenticacion_requerida", desafío());
        const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(auth)?.[1];
        if (!token || token.length > 8192) return rechazar(401, "invalid_token", desafío("invalid_token"));
        let claims;
        try {
            ({ payload: claims } = await jwtVerify(token, claves, {
                algorithms: ["RS256"], typ: "at+jwt", issuer: config.issuer, audience: config.resource,
                requiredClaims: ["exp", "iat", "sub", "client_id", "jti"], maxTokenAge: VIDA_MAXIMA,
            }));
        } catch {
            return rechazar(401, "invalid_token", desafío("invalid_token"));
        }
        const audiencias = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
        if (audiencias.some(aud => aud !== config.resource && aud !== new URL("userinfo", config.issuer).href)
            || claims.client_id !== config.clientId || claims.exp <= claims.iat || claims.exp - claims.iat > VIDA_MAXIMA
            || typeof claims.sub !== "string" || !SUJETO.test(claims.sub) || claims.sub.endsWith("@clients")
            || typeof claims.jti !== "string" || !claims.jti) {
            return rechazar(401, "invalid_token", desafío("invalid_token"));
        }
        const autorizados = config.usuarios.get(claims.sub);
        if (!autorizados) return rechazar(403, "usuario_no_autorizado");
        const alcancesToken = new Set(typeof claims.scope === "string" ? claims.scope.split(" ") : []);
        const permisos = new Set([...autorizados].filter(p => alcancesToken.has(p)));
        if (!permisos.has(CONSULTA)) return rechazar(403, "insufficient_scope", desafío("insufficient_scope", CONSULTA));
        if (req.method !== "POST") return res.set("Allow", "POST").sendStatus(405);
        if (Array.isArray(req.body)) return rechazar(400, "lote_jsonrpc_no_admitido");

        const actor = { correlacion, sujeto: claims.sub, cliente: claims.client_id, emisor: config.issuer };
        const ctx = ops.contexto(config, claims.sub, permisos);
        const auditar = async (evento) => {
            const operacion = ["preparar_cambio", "aplicar_cambio", "preparar_reversion"].includes(evento.herramienta) ? "escritura" : "lectura";
            try {
                await registrar({
                    ...evento, ...actor, operacion, fecha: new Date().toISOString(),
                });
            } catch {
                console.error(JSON.stringify({ evento: "mcp_oauth_auditoria_fallida", correlacion }));
                throw new Error("Auditoría no disponible.");
            }
        };
        const politica = crearPolitica({ permisos, registrar: auditar });
        if (req.body?.method === "tools/call") {
            const nombre = req.body.params?.name;
            const alcance = ops.alcance(nombre, ctx, config) || HERRAMIENTAS.get(nombre)?.[0];
            try {
                await auditar({
                    herramienta: alcance ? nombre : null,
                    resultado: (ops.alcance(nombre, ctx, config) || politica.alcance(nombre)) ? "iniciada" : "denegada",
                });
            } catch {
                return rechazar(503, "auditoria_no_disponible");
            }
            if (alcance && autorizados.has(alcance) && !alcancesToken.has(alcance)) {
                return rechazar(403, "insufficient_scope", desafío("insufficient_scope", alcance));
            }
            if (!politica.alcance(nombre) && !ops.alcance(nombre, ctx, config)) return rechazar(403, "herramienta_no_autorizada");
        }
        return atenderMcp(crearServidor({ politica, actor, registrarOperaciones: (server, db) => ops.registrarHerramientas(server, db, config, ctx, auditar) }), req, res);
    };
}

function auditoriaCloudLogging(proyecto, credencial) {
    return async (evento) => {
        const { access_token: token } = await credencial.getAccessToken();
        const res = await fetch("https://logging.googleapis.com/v2/entries:write", {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            signal: AbortSignal.timeout(3500),
            body: JSON.stringify({
                logName: `projects/${proyecto}/logs/mcp_chatgpt_auditoria`,
                resource: { type: "global", labels: { project_id: proyecto } },
                entries: [{ jsonPayload: evento, timestamp: evento.fecha }],
            }),
        });
        if (!res.ok) throw new Error("Auditoría no disponible.");
    };
}

module.exports = { crearHandler, cargarConfiguracion, auditoriaCloudLogging };
