const { createHash } = require("node:crypto");
const { FieldValue } = require("firebase-admin/firestore");
const { z } = require("zod");
const { control } = require("./control");
const { exigir, pertenece } = require("./catalogo");

const POLITICA = "operaciones-1";
const CREATE = "lacteoca:create", UPDATE = "lacteoca:update", DELETE = "lacteoca:delete";
const texto = z.string().trim().min(1).max(120);
const competencia = z.object({ name: texto, brand: texto, weight_g: z.number().finite().positive(), category: z.enum(["direct", "indirect"]) }).strict();
const contratos = new Map([
    ["competitors", { modulo: "gk", alta: competencia, parche: competencia.partial() }],
    ["kroma_suppliers", { modulo: "kroma", alta: z.object({ nombreComercial: texto }).strict(), parche: z.object({ nombreComercial: texto }).strict() }],
    ["simulador_escenarios", { modulo: "simulador", parche: z.object({ nombre: texto.optional(), nota: z.string().trim().max(500).optional() }).strict() }],
]);
const cambio = z.object({
    accion: z.enum(["crear", "actualizar"]), ruta: z.string().regex(/^[a-z_]+\/[A-Za-z0-9_-]{1,128}$/),
    valores: z.record(z.string(), z.union([z.string().max(500), z.number().finite()])).refine(x => Object.keys(x).length > 0),
}).strict();
const peticion = z.object({
    clave: z.string().uuid(), motivo: z.string().trim().min(1).max(300), operaciones: z.array(cambio).min(1).max(25),
}).strict();
const idPlan = z.string().regex(/^[a-f0-9]{64}$/);
function canon(valor) {
    if (Array.isArray(valor)) return valor.map(canon);
    if (valor && typeof valor === "object") return Object.fromEntries(Object.keys(valor).sort().map(k => [k, canon(valor[k])]));
    return valor;
}
const hash = v => createHash("sha256").update(JSON.stringify(canon(v))).digest("hex");
const version = t => t ? t.seconds + ":" + t.nanoseconds : null;
const titular = ctx => ({ sujeto: ctx.sujeto, cliente: ctx.cliente, emisor: ctx.emisor });
function autorizar(ctx, op) {
    const contrato = contratos.get(op.ruta.split("/")[0]);
    exigir(contrato && ctx.modulos.has(contrato.modulo) && ctx.escrituras.get(op.ruta.split("/")[0])?.has(op.accion));
    const permiso = { crear: CREATE, actualizar: UPDATE, compensar: DELETE }[op.accion];
    exigir(ctx.permisos.has(permiso));
    if (op.accion === "crear" || op.accion === "compensar") {
        exigir(contrato.alta && ctx.bajaCompensatoria);
    }
    return contrato;
}
function vigente(plan, ctx) {
    exigir(plan && plan.politica === POLITICA && hash(plan.titular) === hash(titular(ctx)));
    for (const op of plan.operaciones) autorizar(ctx, op);
}
function validarDocumento(ctx, snapshot, op) {
    if (op.accion === "crear") return exigir(!snapshot.exists);
    const raiz = op.ruta.split("/")[0];
    exigir(pertenece(snapshot, raiz === "competitors" && ctx.globales.has(raiz)));
    exigir(snapshot.get("active") !== false);
    if (raiz === "simulador_escenarios") exigir(snapshot.get("tipo") === "escenario");
}

function resumen(id, plan) {
    const estado = plan.estado !== "aplicado" && plan.caduca <= Date.now() ? "caducado" : plan.estado;
    return { id, estado, caduca: plan.caduca, huella: plan.huella,
        motivo: plan.motivo, revierte: plan.revierte, operaciones: plan.operaciones.map(({ ruta, accion, antes, despues }) => ({ ruta, accion, antes, despues })) };
}
async function preparar(db, ctx, entrada, original = null) {
    const solicitud = original ? entrada : peticion.parse(entrada);
    const id = hash([titular(ctx), solicitud.clave]);
    const ref = control(db, "plan", id);
    const solicitudHash = hash([solicitud, original]);
    return db.runTransaction(async tx => {
        const existente = (await tx.get(ref)).data();
        if (existente) {
            vigente(existente, ctx);
            exigir(existente.solicitudHash === solicitudHash);
            return resumen(id, existente);
        }
        let ops = solicitud.operaciones;
        let previo;
        if (original) {
            previo = await tx.get(control(db, "recibo", idPlan.parse(original)));
            exigir(previo.exists);
            const recibo = previo.data();
            exigir(hash(recibo.titular) === hash(titular(ctx)) && !recibo.revierte);
            ops = recibo.operaciones.map(op => ({
                accion: op.accion === "crear" ? "compensar" : "actualizar", ruta: op.ruta,
                valores: op.accion === "crear" ? { active: false } : op.antes,
            }));
        }
        exigir(new Set(ops.map(op => op.ruta)).size === ops.length);
        const contratosOps = ops.map(op => autorizar(ctx, op));
        const valoresOps = ops.map((op, i) => op.accion === "compensar" ? op.valores :
            (op.accion === "crear" ? contratosOps[i].alta : contratosOps[i].parche).parse(op.valores));
        const mascara = [...new Set(["empresaId", "tipo", "active", ...valoresOps.flatMap(v => Object.keys(v))])];
        const docs = await tx.getAll(...ops.map(op => db.doc(op.ruta)), { fieldMask: mascara });
        const operaciones = ops.map((op, i) => {
            const s = docs[i], c = contratosOps[i];
            validarDocumento(ctx, s, op);
            if (original) exigir(version(s.updateTime) === version(previo.createTime));
            const valores = valoresOps[i];
            const antes = {};
            if (s.exists) {
                for (const campo of Object.keys(valores)) {
                    const v = s.get(campo);
                    // Restaurar exactamente un valor existente sin respaldar campos ajenos.
                    if (op.accion !== "compensar") {
                        const normalizado = c.parche.parse({ [campo]: v });
                        exigir(v !== undefined && normalizado[campo] === v);
                    }
                    antes[campo] = v;
                }
                exigir(Object.keys(valores).some(k => valores[k] !== antes[k]));
            }
            const despues = op.accion === "crear" ? { ...valores, empresaId: "lacteoca", active: true,
                ...(c.modulo === "kroma" && { tipos: [] }) } : valores;
            return { accion: op.accion, ruta: op.ruta, antes, despues, version: version(s.updateTime) };
        });
        const contenido = { titular: titular(ctx), politica: POLITICA, motivo: solicitud.motivo, revierte: original, operaciones };
        const plan = { ...contenido, huella: hash(contenido), solicitudHash, estado: "pendiente", caduca: Date.now() + 300000 };
        exigir(Buffer.byteLength(JSON.stringify(plan)) <= 100000);
        tx.create(ref, plan);
        return resumen(id, plan);
    });
}
function revertir(db, ctx, { id, clave, motivo }) {
    return preparar(db, ctx, { clave: z.string().uuid().parse(clave), motivo: texto.parse(motivo) }, idPlan.parse(id));
}
async function estado(db, ctx, id) {
    const plan = (await control(db, "plan", idPlan.parse(id)).get()).data();
    vigente(plan, ctx);
    return resumen(id, plan);
}
async function aplicar(db, ctx, id) {
    const ref = control(db, "plan", idPlan.parse(id));
    return db.runTransaction(async tx => {
        const plan = (await tx.get(ref)).data();
        vigente(plan, ctx);
        if (plan.estado === "aplicado") return { id, estado: "aplicado", huella: plan.huella };
        exigir(plan.estado === "aprobado" && plan.caduca > Date.now() && plan.aprobacion?.huella === plan.huella);
        const { titular, politica, motivo, revierte, operaciones } = plan;
        exigir(hash({ titular, politica, motivo, revierte, operaciones }) === plan.huella);
        const actuales = await tx.getAll(...operaciones.map(op => db.doc(op.ruta)), { fieldMask: ["empresaId", "tipo", "active"] });
        operaciones.forEach((op, i) => {
            validarDocumento(ctx, actuales[i], op);
            exigir(version(actuales[i].updateTime) === op.version);
        });
        operaciones.forEach(op => {
            const destino = db.doc(op.ruta);
            if (op.accion === "crear") tx.create(destino, { ...op.despues, createdAt: destino.parent.id === "competitors" ? new Date().toISOString() : FieldValue.serverTimestamp() });
            else {
                const sello = { kroma_suppliers: "updatedAt", simulador_escenarios: "guardadoEn" }[destino.parent.id];
                tx.update(destino, sello ? { ...op.despues, [sello]: FieldValue.serverTimestamp() } : op.despues);
            }
        });
        tx.create(control(db, "recibo", id), { titular, politica, motivo, revierte, operaciones, aprobacion: plan.aprobacion, huella: plan.huella });
        tx.update(ref, { estado: "aplicado" });
        return { id, estado: "aplicado", huella: plan.huella };
    });
}
module.exports = { CREATE, UPDATE, DELETE, contratos, idPlan, peticion, preparar, aplicar, estado, revertir, hash, vigente };
