import { agruparRazones, canonRazon } from './razonesZoho.js';
import { TIPOS_VISITA } from './agendaComercial.js';

export const PREFIJO_RAZON_AGENDA = 'razon:';
export function esRazonAgenda(id) {
    return typeof id === 'string' && id.startsWith(PREFIJO_RAZON_AGENDA);
}

const cadenaValida = cadena => cadena && cadena !== 'Automercados Individuales';
const normalizarBusqueda = texto => String(texto || '').normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function buscarDestinosAgenda(destinos, consulta) {
    const terminos = normalizarBusqueda(consulta).split(' ').filter(Boolean);
    if (!terminos.length) return destinos;
    return destinos.filter(x => {
        const texto = normalizarBusqueda([x.nombre, x.zona, x.cadena, x.canal, ...(x.alias || [])].join(' '));
        return terminos.every(palabra => texto.includes(palabra));
    });
}

function idRazon(clave) {
    const id = PREFIJO_RAZON_AGENDA + clave;
    if (id.length <= 150) return id;
    let hash = 2166136261;
    for (const c of clave) hash = Math.imul(hash ^ c.codePointAt(0), 16777619);
    return id.slice(0, 140) + ':' + (hash >>> 0).toString(16);
}

export function destinosDeCartera(cartera, maestro, carnets) {
    const directos = new Map(cartera.filter(c => c.posId).map(c => [c.posId, c]));
    const cadenas = new Set(cartera.map(c => c.chain).filter(cadenaValida));
    // La lista de Tomar pedido mantiene su propio conjunto y su flujo.
    // La agenda toma sucursales físicas, incluso cuando el despacho es centralizado.
    const asignados = Array.isArray(maestro)
        ? maestro.filter(p => p.type !== 'depot' && p.eliminado !== true && p.active !== false
            && (p.canal === 'foodservice' || p.visitInterval == null || Number(p.visitInterval) > 0)
            && (directos.has(p.id) || cadenas.has(p.chain)))
        : [...directos.values()].map(c => ({
            id: c.posId, name: c.clientName, chain: c.chain, address: c.address, zone: c.zone,
        }));
    const sedes = asignados.filter(p => p.name);
    const puntos = sedes.map(p => ({
        id: p.id, nombre: p.name, cadena: cadenaValida(p.chain) ? p.chain : '',
        zona: p.address || [p.zone, p.city].filter(Boolean).join(', '),
        canal: p.canal === 'foodservice' ? 'Foodservice' : '',
        alias: [p.zone, p.city, p.razonSocialZoho].filter(Boolean),
        puedeTomarPedido: directos.has(p.id),
    }));

    const vinculos = new Map();
    const claveRazon = razon => canonRazon(razon).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
    const agregarVinculo = (razon, marca) => {
        const clave = claveRazon(razon);
        if (!clave || !cadenaValida(marca)) return;
        if (!vinculos.has(clave)) vinculos.set(clave, new Set());
        vinculos.get(clave).add(marca);
    };
    const porCarnet = new Map(carnets.map(c => [String(c.customerId || c.id), c]));
    const razonesConCarnet = new Set(carnets.map(c => claveRazon(c.razonSocialCanonica || c.customerName)));
    const vinculadas = new Map();
    for (const sede of sedes) {
        const c = porCarnet.get(String(sede.zohoCustomerId || ''));
        const razon = c?.razonSocialCanonica || c?.customerName || sede.razonSocialZoho;
        agregarVinculo(razon, sede.chain);
        const clave = claveRazon(razon);
        if (!c && clave && !razonesConCarnet.has(clave)) {
            vinculadas.set(clave, { id: sede.zohoCustomerId || sede.id, razonSocialCanonica: canonRazon(razon) });
        }
    }

    // La dirección de un PDV nunca se copia como sede de oficina.
    // Se conserva una razón social aunque su oficina no tenga una sede identificada.
    const razones = agruparRazones([...carnets, ...vinculadas.values()]).map(g => ({
        id: idRazon(g.clave), nombre: g.nombre, zona: '',
        alias: [...(vinculos.get(g.clave) || [])],
    }));
    return [...puntos, ...razones].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

export function borradorVisita(destino, fecha) {
    return { destino, fecha, hora: '', tipo: destino.etapa ? 'Captación' : 'Venta', objetivo: '', sede: '' };
}

function fechaValida(fecha) {
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(fecha)) return false;
    const date = new Date(fecha + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === fecha;
}

function citaValida({ fecha, hora }) {
    return fechaValida(fecha) && /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(hora);
}

export function choquesDeHorario(borradores, visitas) {
    const ocupados = new Set(visitas.filter(v => !v.resultado).map(v => v.fecha + 'T' + v.hora));
    const repetidos = new Set();
    const planeados = new Set();
    for (const borrador of borradores) {
        if (!citaValida(borrador)) continue;
        const cita = borrador.fecha + 'T' + borrador.hora;
        if (planeados.has(cita) || ocupados.has(cita)) repetidos.add(cita);
        planeados.add(cita);
    }
    return repetidos;
}

export function prepararRutaAgenda(borradores) {
    if (!borradores.length) throw new Error('Selecciona al menos un destino.');
    const ids = new Set();
    return borradores.map(b => {
        const c = b.destino;
        if (ids.has(c.id)) throw new Error('Selecciona cada destino una sola vez.');
        ids.add(c.id);
        if (!citaValida(b)) throw new Error('Confirma la fecha y la hora de ' + c.nombre + '.');
        if (!TIPOS_VISITA.includes(b.tipo)) throw new Error('Confirma el tipo de visita de ' + c.nombre + '.');
        return {
            clase: 'visita', clienteId: c.id, clienteNombre: c.nombre.slice(0, 120),
            zona: (esRazonAgenda(c.id) ? b.sede : c.zona || '').trim().slice(0, 100),
            tipo: b.tipo, fecha: b.fecha, hora: b.hora, objetivo: b.objetivo.trim().slice(0, 200),
            resultado: '', nota: '',
        };
    });
}
