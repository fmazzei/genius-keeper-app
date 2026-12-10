const ESTADOS_PENDIENTES = new Set(['pendiente', 'hold']);
const DIA = 86_400_000;

export const pedidoPendiente = pedido => ESTADOS_PENDIENTES.has(pedido.estado);

function instante(v) {
    const d = v?.toDate?.() || (v == null ? null : new Date(v));
    return d && Number.isFinite(d.getTime()) ? d.getTime() : null;
}

export function pedidosParaAgenda(pedidos, hoy = new Date()) {
    const fechaCaracas = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Caracas' }).format(hoy);
    const medianoche = Date.parse(fechaCaracas + 'T04:00:00Z');
    const lunes = medianoche - ((new Date(medianoche).getUTCDay() + 6) % 7) * DIA;
    const pendientes = pedidos.filter(pedidoPendiente)
        .sort((a, b) => (instante(b.createdAt) ?? Infinity) - (instante(a.createdAt) ?? Infinity));
    const confirmados = pedidos.filter(p => p.estado === 'confirmado' && (instante(p.updatedAt || p.createdAt) ?? 0) >= lunes)
        .sort((a, b) => (instante(b.updatedAt || b.createdAt) ?? 0) - (instante(a.updatedAt || a.createdAt) ?? 0));
    return { pendientes, confirmados };
}
