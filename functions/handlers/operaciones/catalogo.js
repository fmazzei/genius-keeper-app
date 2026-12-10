const { FieldPath, Timestamp } = require("firebase-admin/firestore");
const { randomBytes, createHash } = require("node:crypto");
const { control } = require("./control");
const { z } = require("zod");

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const empresa = "lacteoca";
const recursos = new Map();
const base = "active estado fecha createdAt updatedAt";
function grupo(modulo, rutas, campos, relaciones = {}) {
    for (const ruta of rutas.split(" ")) {
        recursos.set(ruta, { ruta, modulo, campos: [...new Set((base + " " + campos).split(" "))], relaciones });
    }
}

grupo("gk", "depots almacenes_comerciales", "name nombre tipo");
grupo("gk", "competitors", "name brand weight_g category");
grupo("gk", "pos vendor_clients pdv_assignments clientes_zoho zoho_customer_map", "nombre name zona codigo carnet posId");
grupo("gk", "agendas visit_reports gestiones_venta planes_venta delegated_tasks", "name semana weekId posId fechaVisita estadoVisita", { posId: "pos" });
grupo("gk", "pedidos pedidos_mercaderista despachos recepciones_frimaca pickings devoluciones transfers", "pedidoId despachoId posId depotId cantidad unidades total monto lote fechaEntrega", { pedidoId: "pedidos", depotId: "depots", posId: "pos" });
grupo("gk", "inventario_comercial inventario_movimientos movimientos_inventario ventas_pendientes ajustes_pendientes ajustes_solicitudes", "productoId depotId cantidad unidades lote saldo tipo movimiento", { depotId: "depots" });
grupo("gk", "facturas_vendedor facturas_emitidas_gk facturas_bloqueadas pagos_registrados cuentas_por_pagar liquidaciones liquidaciones_correcciones liquidacion_comprobantes comisiones_mensuales comisiones_cerradas comisiones_periodos", "numero facturaId fechaPago monto balance unidades total mes periodo saldo");
grupo("gk", "zoho_items", "name nombre sku unidad precio");
grupo("gk", "depots/{id}/stock", "name nombre sku productoId cantidad lotes", { padre: "depots" });
grupo("gk", "agendas/{id}/weekly_agendas", "name semana weekId days", { padre: "agendas" });

grupo("kroma", "kroma_products kroma_materials kroma_suppliers kroma_warehouses kroma_almacenes_destino", "nombre name codigo categoria unidad unidadBase costoUSD cantidadPresentacion");
grupo("kroma", "kroma_recipes kroma_processes kroma_fichas", "nombre name version productoId procesoId rendimiento unidad", { productoId: "kroma_products" });
grupo("kroma", "kroma_milk_reception kroma_inv_leche kroma_inv_leche_corridas", "litros costoUsdLitro proveedorId lote fechaRecepcion", { proveedorId: "kroma_suppliers" });
grupo("kroma", "kroma_production_logs kroma_inv_costos_lote", "productoId recetaId lote fechaInicio fechaCierre totalKgProducido litrosIngresados litrosNetos rendimientoKg rendimientoLitrosPorKg", { productoId: "kroma_products", recetaId: "kroma_recipes" });
grupo("kroma", "kroma_inventory_materials kroma_inventory_pt kroma_warehouse_movements kroma_inventario_destino kroma_mat_saldos kroma_mat_libro kroma_inv_libro kroma_inv_mano_obra", "materialId productoId almacenId lote cantidad unidad unidadBase stock saldo costoUSD", { materialId: "kroma_materials", productoId: "kroma_products", almacenId: "kroma_warehouses" });
grupo("kroma", "kroma_compras kroma_despachos kroma_ventas_planta kroma_fixed_costs kroma_inv_facturas kroma_inv_reportes kroma_inv_zoho", "productoId proveedorId lote unidades cantidad monto costoTotal total fechaDespacho mes periodo", { productoId: "kroma_products", proveedorId: "kroma_suppliers" });
grupo("simulador", "simulador_escenarios", "nombre nota tipo baseId realAsOf guardadoEn datos", { baseId: "simulador_escenarios" });

grupo("gk", "alertas_anaquel vendedor_alertas vigilancia_avisos vigilancia_bitacora", "tipo status posId cantidad", { posId: "pos" });
grupo("gk", "delegation_requests fusiones_pdv traspasos_cartera", "tipo status posId fechaCierre", { posId: "pos" });
grupo("gk", "reporters settings vigilancia_preferencias notifications", "name nombre tipo status");
grupo("kroma", "kroma_alerts kroma_edit_requests kroma_notifications kroma_scheduled_notifs", "tipo status lote fechaInicio fechaCierre");
grupo("kroma", "kroma_config kroma_empresas kroma_inv_config kroma_settings", "nombre name tipo version unidad");
recursos.get("facturas_vendedor").campos.push("clienteName", "categoria", "vencimiento", "ausenteEnZoho", "esReposicion");
recursos.get("cuentas_por_pagar").campos.push("proveedor", "vencimiento", "abierta");
recursos.get("kroma_production_logs").campos.push("productoNombre", "recepciones", "bloquesSnapshot", "bloquesData");
recursos.get("kroma_milk_reception").campos.push("proveedorNombre");
recursos.get("kroma_materials").campos.push("asignaciones");
recursos.get("kroma_suppliers").campos.push("nombreComercial", "nombreFiscal");
const especiales = new Set("alertas_anaquel vendedor_alertas vigilancia_avisos vigilancia_bitacora delegation_requests fusiones_pdv traspasos_cartera reporters settings vigilancia_preferencias notifications kroma_config kroma_inv_config kroma_settings".split(" "));
const numericos = new Set("weight_g cantidad unidades total monto saldo balance litros costoUsdLitro totalKgProducido litrosIngresados litrosNetos rendimientoKg rendimientoLitrosPorKg costoUSD cantidadPresentacion stock costoTotal precio amount costoUsdUnidad".split(" "));
const fechas = new Set("createdAt updatedAt guardadoEn realAsOf fecha fechaPago fechaVisita fechaEntrega fechaRecepcion fechaInicio fechaCierre fechaDespacho fechaVencimiento vencimiento iniciadoAt".split(" "));
const escalar = z.union([z.string().max(512), z.number().finite(), z.boolean()]);
const consulta = z.object({
    coleccion: z.string().max(320), id: z.string().regex(ID).optional(),
    campos: z.array(z.string().max(40)).min(1).max(30).optional(),
    filtros: z.array(z.object({ campo: z.string().max(40), operador: z.enum(["==", ">=", "<="]), valor: escalar, tipo: z.literal("timestamp").optional() }).strict()).max(4).default([]),
    limite: z.number().int().min(1).max(50).default(25), cursor: z.string().regex(/^[a-f0-9]{48}$/).optional(),
    historicosSinEmpresa: z.boolean().default(false),
}).strict();

function exigir(valor) {
    if (!valor) throw Error("Operación fuera del contrato.");
}
function visible(ctx, recurso) {
    return recurso && ctx.modulos.has(recurso.modulo) && (!especiales.has(recurso.ruta) || ctx.especiales.has(recurso.ruta)) && (recurso.modulo !== "simulador" || ctx.permisos.has("simulador:read"));
}
function listar(ctx) {
    return [...recursos.values()].filter(r => visible(ctx, r)).map(r => ({
        ...r, empresa, admiteHistoricosSinEmpresa: ctx.historicas.has(r.ruta), alcance: ctx.globales.has(r.ruta.split("/")[0]) ? "empresa exclusiva verificada" : "empresaId",
    }));
}
function simple(valor, campo) {
    if (numericos.has(campo)) return Number.isFinite(valor) ? valor : undefined;
    if (campo === "active") return typeof valor === "boolean" ? valor : undefined;
    if (fechas.has(campo) && !(valor instanceof Timestamp)) {
        return typeof valor === "string" && /^\d{4}-\d{2}-\d{2}(?:T[0-9:.+Z-]+)?$/.test(valor) ? valor : undefined;
    }
    if (valor instanceof Timestamp) return valor.toDate().toISOString();
    if (typeof valor === "string" && valor.length <= 512) return valor;
    if (typeof valor === "boolean" || Number.isFinite(valor)) return valor;
}
function objeto(datos, campos) {
    return Object.fromEntries(campos.map(k => [k, simple(datos?.[k], k)]).filter(([, v]) => v !== undefined));
}
const listas = {
    lotes: ["lote", "cantidad", "fechaVencimiento"],
    recepciones: ["proveedorId", "proveedorNombre", "litros", "costoUsdLitro"],
    bloquesSnapshot: ["tipo", "nombre", "unidad"],
    asignaciones: ["productoId", "presentacionId", "cantidad"],
};
const estructuras = new Set([...Object.keys(listas), "bloquesData", "days", "datos"]);
function proyectar(datos, campos) {
    const salida = objeto(datos, campos.filter(c => !estructuras.has(c)));
    for (const [campo, permitidos] of Object.entries(listas)) {
        if (campos.includes(campo) && Array.isArray(datos[campo])) {
            salida[campo] = datos[campo].slice(0, 100).map(item => objeto(item, permitidos));
        }
    }
    if (campos.includes("bloquesData") && datos.bloquesData && typeof datos.bloquesData === "object") {
        salida.bloquesData = {};
        for (const [i, bloque] of Object.entries(datos.bloquesData)) {
            if (!/^\d{1,2}$/.test(i) || !bloque) continue;
            salida.bloquesData[i] = objeto(bloque, ["iniciadoAt", "estado"]);
            if (Array.isArray(bloque.consumosCosteo)) salida.bloquesData[i].consumosCosteo = bloque.consumosCosteo
                .slice(0, 25).map(c => objeto(c, ["materialId", "amount", "unidad", "unidadMaterial", "costoUsdUnidad"]));
        }
    }
    if (campos.includes("days") && datos.days && typeof datos.days === "object") {
        salida.days = {};
        for (const dia of ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]) {
            if (Array.isArray(datos.days[dia])) salida.days[dia] = datos.days[dia].slice(0, 50).map(d => objeto(d, ["posId", "estado", "hora"]));
        }
    }
    if (campos.includes("datos") && typeof datos.datos === "string" && Buffer.byteLength(datos.datos) <= 400 * 1024) {
        try {
            const plan = JSON.parse(datos.datos);
            salida.datos = objeto(plan, ["version", "mes", "desde", "hasta", "moneda", "horizonteMeses"]);
        } catch { /* Los históricos mal formados no se publican como texto libre. */ }
    }
    exigir(Buffer.byteLength(JSON.stringify(salida)) <= 150000);
    return salida;
}
function pertenece(snap, global) {
    return snap.exists && (snap.get("empresaId") === empresa || (global && snap.get("empresaId") === undefined));
}
async function consultar(db, ctx, entrada) {
    const args = consulta.parse(entrada);
    const partes = args.coleccion.split("/");
    exigir(partes.length === 1 || (partes.length === 3 && ID.test(partes[1])));
    const plantilla = partes.length === 3 ? partes[0] + "/{id}/" + partes[2] : partes[0];
    const recurso = recursos.get(plantilla);
    exigir(visible(ctx, recurso));
    const global = recurso.modulo === "gk" && ctx.globales.has(partes[0]);
    const legado = args.historicosSinEmpresa;
    if (legado) exigir(ctx.historicas.has(plantilla));
    if (plantilla === "settings") exigir(args.id === "appConfig");
    if (plantilla === "kroma_empresas") exigir(args.id === empresa);
    if (plantilla === "vigilancia_preferencias") exigir(ctx.uid && args.id === ctx.uid);
    if (plantilla === "notifications") exigir(ctx.uid);
    const campos = args.campos || recurso.campos;
    exigir(campos.every(c => recurso.campos.includes(c)));
    exigir(args.filtros.every(f => recurso.campos.includes(f.campo) && !estructuras.has(f.campo) && simple(f.valor, f.campo) !== undefined));
    exigir(args.filtros.every(f => !f.tipo || (fechas.has(f.campo) && typeof f.valor === "string" && Number.isFinite(Date.parse(f.valor)))));
    exigir(!args.id || (!args.cursor && !args.filtros.length));
    // Los rangos ordenan primero por su campo; su cursor lleva el valor del documento autorizado.
    const rangos = [...new Set(args.filtros.filter(f => f.operador !== "==").map(f => f.campo))];
    exigir(rangos.length <= 1);
    const raiz = db.collection(args.coleccion);
    const firma = createHash("sha256").update(JSON.stringify([ctx.emisor, ctx.sujeto, ctx.cliente, args.coleccion,
        campos, args.filtros, args.limite, global, legado, ctx.uid || null])).digest("hex");
    const resultado = await db.runTransaction(async tx => {
        if (partes.length === 3) {
            let [padre] = await tx.getAll(raiz.parent, { fieldMask: ["empresaId"] });
            // Las agendas históricas pueden tener semanas sin un documento padre materializado.
            if (!padre.exists && partes[0] === "agendas") [padre] = await tx.getAll(db.collection("reporters").doc(partes[1]), { fieldMask: ["empresaId"] });
            exigir(pertenece(padre, global));
        }
        const mascara = [...new Set([...campos, "empresaId", ...(plantilla === "notifications" ? ["userId"] : []), ...rangos])];
        const autorizada = s => pertenece(s, global || legado || partes.length === 3 || plantilla === "kroma_empresas")
            && (plantilla !== "notifications" || s.get("userId") === ctx.uid)
            && (!legado || s.get("empresaId") === undefined);
        if (args.id) {
            const s = (await tx.getAll(raiz.doc(args.id), { fieldMask: mascara }))[0];
            return autorizada(s) ? { id: s.id, datos: proyectar(s.data(), campos) } : { existe: false };
        }
        let q = global || legado || partes.length === 3 ? raiz : raiz.where("empresaId", "==", empresa);
        if (plantilla === "notifications") q = q.where("userId", "==", ctx.uid);
        for (const f of args.filtros) q = q.where(f.campo, f.operador, f.tipo === "timestamp" ? Timestamp.fromDate(new Date(f.valor)) : f.valor);
        if (rangos.length) q = q.orderBy(rangos[0]);
        q = q.orderBy(FieldPath.documentId());
        if (args.cursor) {
            const cursor = (await tx.get(control(db, "pagina", args.cursor))).data();
            exigir(cursor?.firma === firma && cursor.caduca > Date.now());
            const ultimo = (await tx.getAll(raiz.doc(cursor.id), { fieldMask: mascara }))[0];
            exigir(ultimo.exists && ultimo.updateTime.isEqual(cursor.version));
            q = q.startAfter(ultimo);
        }
        const pag = await tx.get(q.select(...mascara).limit(args.limite));
        const visibles = pag.docs.filter(s => autorizada(s) && ID.test(s.id));
        const documentos = visibles.map(s => ({ id: s.id, datos: proyectar(s.data(), campos) }));
        while (documentos.length > 1 && Buffer.byteLength(JSON.stringify(documentos)) > 150000) documentos.pop();
        let ultimo;
        if (documentos.length < visibles.length) ultimo = visibles[documentos.length - 1];
        else if (pag.size === args.limite) ultimo = pag.docs.at(-1);
        return { documentos, ultimo };
    }, { readOnly: true });
    if (args.id) return resultado;
    const { documentos, ultimo } = resultado;
    let cursor = null;
    if (ultimo) {
        cursor = randomBytes(24).toString("hex");
        await control(db, "pagina", cursor).create({ firma, id: ultimo.id, version: ultimo.updateTime, caduca: Date.now() + 300000 });
    }
    return { documentos, cursor };
}
module.exports = { listar, consultar, recursos, consulta, exigir, ID, pertenece, especiales };
