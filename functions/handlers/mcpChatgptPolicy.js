const admin = require("firebase-admin");

const CONSULTA = "lacteoca:read";
const SIMULADOR = "simulador:read";
const ESCRITURA_SIMULADOR = "simulador:write";
const ALCANCES_LECTURA = [CONSULTA, SIMULADOR];
const ALCANCES = [...ALCANCES_LECTURA, ESCRITURA_SIMULADOR];
const EMPRESA = "lacteoca";
const ID = /^[a-zA-Z0-9_-]{1,128}$/;

// Proyecciones explícitas. Los documentos pueden contener otros campos o valores
// históricos de otro tipo; únicamente salen escalares del tipo revisado.
const COLECCIONES = new Map([
    ["facturas_vendedor", {
        campos: { fecha: "fecha", fechaPago: "fecha", monto: "numero", balance: "numero", unidades: "numero" },
    }],
    ["kroma_milk_reception", {
        empresa: EMPRESA,
        campos: { fecha: "fecha", createdAt: "fecha", litros: "numero", costoUsdLitro: "numero", active: "booleano" },
    }],
    ["kroma_production_logs", {
        empresa: EMPRESA,
        campos: { fechaInicio: "fecha", litrosIngresados: "numero", totalKgProducido: "numero", active: "booleano" },
    }],
]);

const HERRAMIENTAS = new Map([
    ["listar_colecciones", [CONSULTA, "Lista las colecciones raíz autorizadas para este complemento."]],
    ["esquema_coleccion", [CONSULTA, "Muestra los campos autorizados y ejemplos en una colección raíz permitida."]],
    ["contar", [CONSULTA, "Cuenta documentos en una colección raíz autorizada. Admite filtros en los campos publicados."]],
    ["consultar_coleccion", [CONSULTA, "Consulta campos autorizados en una colección raíz permitida. Para paginar, usa el cursor devuelto."]],
    ["leer_documento", [CONSULTA, "Lee los campos autorizados de un documento de una colección raíz permitida."]],
    ["simulador_datos_reales", [SIMULADOR, "Resumen mensual del Simulador de Lacteoca. Incluye totales, sin caja de Zoho ni detalle de terceros."]],
    ["simulador_escenarios", [SIMULADOR, "Lista los identificadores, tipos y estado de los escenarios del Simulador de Lacteoca."]],
    ["simulador_escenario_editar", [ESCRITURA_SIMULADOR, "Edita el nombre o la nota de un escenario activo de Lacteoca. Incluye el motivo del cambio."]],
]);

class AccesoDenegado extends Error {}

function validar(permitido) {
    if (!permitido) throw new AccesoDenegado();
}

function rutaDocumento(ruta, coleccionEsperada) {
    const [coleccion, id, extra] = String(ruta || "").split("/");
    validar(COLECCIONES.has(coleccion) && ID.test(id || "") && extra === undefined
        && (!coleccionEsperada || coleccion === coleccionEsperada));
    return coleccion;
}

function validarLectura(nombre, args) {
    if (nombre === "listar_colecciones") {
        validar(args.rutaDocumento === undefined);
        return;
    }
    if (nombre === "simulador_escenarios") return;
    if (nombre === "simulador_datos_reales") {
        const mes = /^\d{4}-(0[1-9]|1[0-2])$/;
        validar(args.caja !== true && [args.desde, args.hasta].every(m => m === undefined || mes.test(m)));
        return;
    }
    if (nombre === "leer_documento") {
        rutaDocumento(args.ruta);
        return;
    }
    const campos = COLECCIONES.get(args.coleccion)?.campos;
    validar(campos && args.grupo !== true);
    if (args.cursor !== undefined) rutaDocumento(args.cursor, args.coleccion);
    if (args.ordenarPor !== undefined) validar(Object.hasOwn(campos, args.ordenarPor));
    validar((args.filtros || []).length <= 5);
    for (const filtro of args.filtros || []) {
        validar(Object.hasOwn(campos, filtro.campo));
        const tipo = campos[filtro.campo];
        const valores = Array.isArray(filtro.valor) ? filtro.valor : [filtro.valor];
        validar(valores.length > 0 && valores.length <= 30 && valores.every(v =>
            (tipo === "numero" && !filtro.tipo && Number.isFinite(v))
            || (tipo === "booleano" && !filtro.tipo && typeof v === "boolean")
            || (tipo === "fecha" && filtro.tipo === "fecha" && typeof v === "string"
                && /^\d{4}-\d{2}-\d{2}(T|$)/.test(v) && Number.isFinite(Date.parse(v)))));
    }
}

function camposProyectados({ campos, empresa }) {
    return [...Object.keys(campos), ...(empresa ? ["empresaId"] : [])];
}

function resumenSimulador(datos) {
    return {
        version: datos.version,
        generatedAt: datos.generatedAt,
        company: EMPRESA,
        from: datos.from,
        to: datos.to,
        sources: Object.fromEntries(Object.entries(datos.sources).map(([fuente, estado]) => [fuente, { ok: estado.ok === true }])),
        months: datos.months.map(({ month, sales, collected, milk, production, materialsPurchased }) => ({
            month,
            sales: { revenue: sales.revenue, units: sales.units, invoices: sales.invoices },
            collected,
            milk: { liters: milk.liters, cost: milk.cost },
            production: { kg: production.kg, liters: production.liters, lots: production.lots },
            materialsPurchased,
        })),
    };
}

function crearPolitica({ permisos, registrar }) {
    const alcance = nombre => {
        const requerido = HERRAMIENTAS.get(nombre)?.[0];
        return permisos.has(requerido) ? requerido : undefined;
    };
    return {
        alcance,
        descripcion: nombre => HERRAMIENTAS.get(nombre)?.[1],
        colecciones: () => [...COLECCIONES.keys()].map(id => ({ id, ruta: id })),
        consulta(base, coleccion, proyectar = true) {
            const politica = COLECCIONES.get(coleccion);
            const query = politica.empresa ? base.where("empresaId", "==", politica.empresa) : base;
            return proyectar ? query.select(...camposProyectados(politica)) : query;
        },
        async leer(db, ruta) {
            const politica = COLECCIONES.get(rutaDocumento(ruta));
            const [snap] = await db.getAll(db.doc(ruta), { fieldMask: camposProyectados(politica) });
            if (politica.empresa && snap.get("empresaId") !== politica.empresa) return null;
            return snap;
        },
        datos(snap, coleccion) {
            return Object.fromEntries(Object.entries(COLECCIONES.get(coleccion).campos)
                .map(([campo, tipo]) => [campo, tipo, snap.get(campo)])
                .filter(([, tipo, v]) => (tipo === "fecha" && v instanceof admin.firestore.Timestamp)
                    || (tipo === "numero" && Number.isFinite(v))
                    || (tipo === "booleano" && typeof v === "boolean"))
                .map(([campo, , valor]) => [campo, valor]));
        },
        resumenSimulador,
        resumenEscenarios: escenarios => escenarios.filter(e => ID.test(e.id)).map(e => ({
            id: e.id, tipo: e.tipo === "base" ? "base" : "escenario", active: e.active,
        })),
        async ejecutar(nombre, args, fn) {
            const escritura = HERRAMIENTAS.get(nombre)?.[0] === ESCRITURA_SIMULADOR;
            let resultado;
            let error;
            try {
                validar(alcance(nombre));
                if (!escritura) validarLectura(nombre, args || {});
                resultado = await fn(args || {});
            } catch (e) {
                error = e instanceof AccesoDenegado ? "denegada" : "error";
            }
            try {
                await registrar({ herramienta: nombre, resultado: error || "correcta" });
            } catch {
                // Una escritura aplicada ya tiene su copia y auditoría transaccional.
                if (!resultado?.auditoriaPersistida) error = "error";
            }
            if (error) return {
                isError: true,
                content: [{ type: "text", text: escritura ? "No se pudo editar el escenario."
                    : error === "denegada" ? "Consulta fuera de los permisos del complemento." : "Consulta no disponible." }],
            };
            return { content: [{ type: "text", text: JSON.stringify(resultado.salida) }] };
        },
    };
}

module.exports = { ALCANCES, ALCANCES_LECTURA, CONSULTA, ESCRITURA_SIMULADOR, HERRAMIENTAS, crearPolitica };
