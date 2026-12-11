export const TIPOS_VISITA = ['Venta', 'Servicio', 'Captación', 'Cobranza'];
export const RESULTADOS_VISITA = ['Gestión realizada', 'Requiere seguimiento', 'No se concretó'];
export const ETAPAS_CAPTACION = ['Por contactar', 'En conversación', 'Propuesta enviada', 'Primera orden'];
const calendarioCaracas = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Caracas' });
export const hoyComercial = () => calendarioCaracas.format(new Date());

const fechaUTC = dia => new Date(dia + 'T12:00:00Z');
export function moverDia(dia, desplazamiento) {
    const fecha = fechaUTC(dia);
    fecha.setUTCDate(fecha.getUTCDate() + desplazamiento);
    return fecha.toISOString().slice(0, 10);
}
export function semanaComercial(dia) {
    const indice = (fechaUTC(dia).getUTCDay() + 6) % 7;
    return Array.from({ length: 7 }, (_, i) => moverDia(dia, i - indice));
}
export function fechaComercial(dia, opciones = { weekday: 'long', day: 'numeric', month: 'long' }) {
    return new Intl.DateTimeFormat('es-VE', { ...opciones, timeZone: 'UTC' }).format(fechaUTC(dia));
}
export function ordenarAgenda(a, b) {
    return (a.fecha + a.hora).localeCompare(b.fecha + b.hora);
}
export function resumenAgendaComercial(visitas, prospectos, hoy = hoyComercial()) {
    const semana = semanaComercial(hoy);
    const visitasSemana = visitas.filter(v => v.fecha >= semana[0] && v.fecha <= semana[6]);
    const abiertas = visitas.filter(v => !v.resultado).sort(ordenarAgenda);
    return {
        siguiente: abiertas.find(v => v.fecha >= hoy) || null,
        pendientesAnteriores: abiertas.filter(v => v.fecha < hoy).length,
        programadas: visitasSemana.filter(v => !v.resultado).length,
        realizadas: visitasSemana.filter(v => v.resultado === 'Gestión realizada').length,
        prospectos: prospectos.filter(p => p.etapa !== 'Primera orden').length,
    };
}

export function prepararResultado(visita, resultado, nota, proxima) {
    if (!visita || visita.resultado) throw new Error('Esta visita ya fue cerrada.');
    if (!RESULTADOS_VISITA.includes(resultado)) throw new Error('Selecciona el resultado de la visita.');
    const cambio = { resultado, nota: nota.trim() };
    if (!proxima) return { cambio, siguiente: null };
    const objetivo = proxima.objetivo.trim();
    if (!objetivo || !proxima.fecha || !proxima.hora || proxima.fecha + proxima.hora <= visita.fecha + visita.hora) {
        throw new Error('Indica un próximo paso con fecha y hora posteriores a la visita.');
    }
    return {
        cambio,
        siguiente: {
            clase: 'visita', clienteId: visita.clienteId, clienteNombre: visita.clienteNombre,
            zona: visita.zona, tipo: visita.tipo, fecha: proxima.fecha, hora: proxima.hora, objetivo,
            resultado: '', nota: '',
        },
    };
}

export function stockPorPresentacion(almacenes, lotes, hoy = hoyComercial()) {
    const deCaracas = new Set(almacenes.filter(a => a.active !== false &&
        /caracas|frimaca|\bacc\b/i.test([a.nombre, a.codigo, a.ciudad].join(' '))).map(a => a.id));
    if (!deCaracas.size) return null;
    const saldo = new Map();
    for (const lote of lotes) {
        const cantidad = Number(lote.unidades);
        if (!deCaracas.has(lote.almacenId) || !Number.isFinite(cantidad) || cantidad <= 0) continue;
        const vence = lote.fechaVencimiento || lote.venceISO || lote.fechaVencimientoISO || lote.vencimiento;
        if (typeof vence === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(vence) && vence < hoy) continue;
        const presentacion = lote.presentacion || lote.productoNombre || 'Sin presentación registrada';
        const unidad = lote.unit || 'ud';
        const key = JSON.stringify([lote.productoNombre || '', presentacion, unidad]);
        const existente = saldo.get(key);
        if (existente) existente.cantidad += cantidad;
        else saldo.set(key, { presentacion, unidad, cantidad });
    }
    return [...saldo.values()].sort((a, b) => a.presentacion.localeCompare(b.presentacion, 'es', { numeric: true }));
}
