const { control } = require("./control");
const { z } = require("zod");
const { listar, consultar, recursos, consulta, exigir, especiales } = require("./catalogo");
const { CREATE, UPDATE, DELETE, contratos, idPlan, peticion, preparar, aplicar, estado, revertir } = require("./planes");
const READ = "lacteoca:read";
const nombres = {
    catalogo_empresarial: "Describe las colecciones, campos, relaciones y condiciones de lectura de tus módulos.",
    consultar_empresa: "Lee datos empresariales actuales o históricos por colección, subcolección, ID y filtros.",
    preparar_cambio: "Prepara altas y parches individuales o por lote. Devuelve las diferencias y el enlace de aprobación humana.",
    estado_cambio: "Consulta el estado, la huella y las diferencias de tu plan.",
    aplicar_cambio: "Aplica una sola vez un plan aprobado por su titular.",
    preparar_reversion: "Prepara la restauración de un lote aplicado. Conserva los cambios posteriores.",
};
function configuracion(env, usuarios) {
    const modulos = new Map();
    const perfiles = JSON.parse(env.CHATGPT_MCP_MODULOS || "{}");
    exigir(perfiles && typeof perfiles === "object" && !Array.isArray(perfiles));
    for (const [sub, lista] of Object.entries(perfiles)) {
        exigir(usuarios.has(sub) && Array.isArray(lista) && lista.every(m => ["gk", "kroma", "simulador"].includes(m)));
        modulos.set(sub, new Set(lista));
    }
    const globales = new Set((env.CHATGPT_MCP_GK_EXCLUSIVAS || "").split(",").filter(Boolean));
    for (const ruta of globales) exigir(recursos.get(ruta)?.modulo === "gk" && !ruta.includes("/"));
    const ampliaciones = new Map();
    for (const [sub, lista] of Object.entries(JSON.parse(env.CHATGPT_MCP_RECURSOS_ESPECIALES || "{}"))) {
        exigir(usuarios.has(sub) && Array.isArray(lista) && lista.every(r => especiales.has(r)));
        ampliaciones.set(sub, new Set(lista));
    }
    const uids = new Map(Object.entries(JSON.parse(env.CHATGPT_MCP_UIDS || "{}")));
    for (const [sub, uid] of uids) exigir(usuarios.has(sub) && typeof uid === "string" && /^[\w-]{1,128}$/.test(uid));
    const historicas = new Set((env.CHATGPT_MCP_KROMA_HISTORICAS || "").split(",").filter(Boolean));
    for (const ruta of historicas) exigir(recursos.get(ruta)?.modulo === "kroma" && ruta !== "kroma_empresas");
    const escrituras = new Map();
    for (const [sub, porRuta] of Object.entries(JSON.parse(env.CHATGPT_MCP_ESCRITURAS || "{}"))) {
        exigir(usuarios.has(sub) && porRuta && typeof porRuta === "object" && !Array.isArray(porRuta));
        const rutas = new Map();
        for (const [ruta, acciones] of Object.entries(porRuta)) {
            const contrato = contratos.get(ruta);
            exigir(contrato && modulos.get(sub)?.has(contrato.modulo) && Array.isArray(acciones));
            exigir(acciones.every(a => a === "actualizar" || (contrato.alta && ["crear", "compensar"].includes(a))));
            rutas.set(ruta, new Set(acciones));
        }
        escrituras.set(sub, rutas);
    }
    const clienteAprobacion = env.CHATGPT_MCP_APROBACION_CLIENT_ID;
    if (clienteAprobacion) exigir(/^[\w-]{1,128}$/.test(clienteAprobacion));
    return { modulos, globales, escrituras, ampliaciones, uids, historicas, clienteAprobacion, bajaCompensatoria: env.CHATGPT_MCP_COMPENSAR_ALTAS === "true" };
}
function contexto(config, sub, permisos) {
    return { sujeto: sub, cliente: config.clientId, emisor: config.issuer, permisos,
        escrituras: config.escrituras.get(sub) || new Map(), especiales: config.ampliaciones.get(sub) || new Set(), uid: config.uids.get(sub), historicas: config.historicas,
        modulos: config.modulos.get(sub) || new Set(), globales: config.globales, bajaCompensatoria: config.bajaCompensatoria };
}
function alcance(nombre, ctx, config) {
    if (!Object.hasOwn(nombres, nombre) || !ctx.modulos.size) return;
    if (["catalogo_empresarial", "consultar_empresa", "estado_cambio"].includes(nombre)) return ctx.permisos.has(READ) ? READ : undefined;
    if (!config.clienteAprobacion || !ctx.escrituras.size) return;
    return [UPDATE, CREATE, DELETE].find(p => ctx.permisos.has(p));
}
// Cupo global del conector nuevo. Las unidades reservan margen para lecturas,
// copias, cursores y transacciones; no representan unidades de facturación.
async function reservarUso(db, nombre, args) {
    const ref = control(db, "uso", new Date().toISOString().slice(0, 7));
    const unidades = nombre === "consultar_empresa" ? (args.id ? 1 : args.limite || 25) + 4 :
        ["aplicar_cambio", "preparar_reversion"].includes(nombre) ? 60 :
        nombre === "preparar_cambio" ? 2 * args.operaciones.length + 6 : 2;
    await db.runTransaction(async tx => {
        const actual = (await tx.get(ref)).data() || { llamadas: 0, unidades: 0 };
        exigir(actual.llamadas < 1000 && actual.unidades + unidades <= 15000);
        tx.set(ref, { llamadas: actual.llamadas + 1, unidades: actual.unidades + unidades });
    });
}
function registrarHerramientas(server, db, config, ctx, auditar) {
    const link = info => ({ ...info, ...(info.estado === "pendiente" && {
        aprobar: new URL("/aprobaciones/" + info.id, config.resource).href,
    }) });
    const specs = {
        catalogo_empresarial: [{}, () => ({ recursos: listar(ctx).map(r => {
            const contrato = contratos.get(r.ruta), acciones = ctx.escrituras.get(r.ruta);
            const camposActualizar = acciones?.has("actualizar") && ctx.permisos.has(UPDATE) ? Object.keys(contrato.parche.shape) : [];
            const camposCrear = acciones?.has("crear") && ctx.permisos.has(CREATE) && ctx.bajaCompensatoria ? Object.keys(contrato.alta.shape) : [];
            return { ...r, camposActualizar, camposCrear };
        }) })],
        consultar_empresa: [consulta.shape, a => consultar(db, ctx, a)],
        preparar_cambio: [peticion.shape, async a => link(await preparar(db, ctx, a))],
        estado_cambio: [{ id: idPlan }, async a => link(await estado(db, ctx, a.id))],
        aplicar_cambio: [{ id: idPlan }, a => aplicar(db, ctx, a.id)],
        preparar_reversion: [{ id: idPlan, clave: z.string().uuid(), motivo: z.string().trim().min(1).max(120) }, async a => link(await revertir(db, ctx, a))],
    };
    for (const [nombre, [inputSchema, ejecutar]] of Object.entries(specs)) {
        const scope = alcance(nombre, ctx, config);
        if (!scope) continue;
        const lectura = scope === READ;
        server.registerTool(nombre, { description: nombres[nombre], inputSchema,
            annotations: { readOnlyHint: lectura, destructiveHint: nombre === "aplicar_cambio", openWorldHint: false, idempotentHint: true },
            _meta: { securitySchemes: [{ type: "oauth2", scopes: [scope] }] },
        }, async args => {
            try {
                await reservarUso(db, nombre, args);
                const resultado = await ejecutar(args);
                await auditar({ herramienta: nombre, resultado: "correcta" });
                return { content: [{ type: "text", text: JSON.stringify(resultado) }] };
            } catch {
                await auditar({ herramienta: nombre, resultado: "denegada" });
                return { isError: true, content: [{ type: "text", text: "Operación no completada. Comprueba el ámbito, los datos, la aprobación y las versiones. Consulta el estado del plan antes de reintentar." }] };
            }
        });
    }
}
module.exports = { configuracion, contexto, alcance, registrarHerramientas, nombres, CREATE, UPDATE, DELETE };
