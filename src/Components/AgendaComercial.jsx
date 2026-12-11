import React, { useEffect, useRef, useState } from 'react';
import { Bell, CalendarDays, ChevronLeft, ChevronRight, ClipboardList, Pin, PinOff, Plus, Truck, Users, Warehouse, X } from 'lucide-react';
import {
    ETAPAS_CAPTACION, RESULTADOS_VISITA, TIPOS_VISITA, fechaComercial, hoyComercial, moverDia,
    ordenarAgenda, resumenAgendaComercial, semanaComercial,
} from '@/utils/agendaComercial.js';
import { pedidoPendiente } from '@/utils/agendaPedidos.js';

const tarjeta = 'rounded-2xl border border-slate-800 bg-slate-900';
const boton = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-bold text-white disabled:opacity-50';
const principal = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#FFD600] px-3 py-2 text-sm font-black text-slate-950 disabled:opacity-50';
const campo = 'w-full min-w-0 rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-2 text-base text-white';
const sPlural = (n, singular, plural) => n + ' ' + (n === 1 ? singular : plural);
const numero = n => n.toLocaleString('es-VE', { maximumFractionDigits: 2 });

const HoraFecha = ({ visita }) => <>{fechaComercial(visita.fecha, { day: 'numeric', month: 'short' })} · {visita.hora}</>;
const Chip = ({ children }) => <span className="rounded-md bg-slate-800 px-2 py-1 text-xs font-bold text-slate-200">{children}</span>;

function Operacion({ pedidos, operacion, abrirOperacion, mostrarAlmacen, mostrarPedidos }) {
    const pendiente = pedidos?.filter(pedidoPendiente).length;
    const stock = operacion.stock;
    const filas = [
        { id: 'pedidos', titulo: 'Pedidos', Icon: ClipboardList, detalle: pendiente == null ? 'Ver pedidos' : pendiente + ' por confirmar' },
        { id: 'almacen', titulo: 'Despachos', Icon: Truck, detalle: operacion.transito == null ? 'Ver despachos' : operacion.transito + ' a Caracas en tránsito' },
        { id: 'inventario', titulo: 'Inventario ACC', Icon: Warehouse, detalle: stock == null
            ? 'Consultar existencias' : !stock.length ? 'Sin saldo registrado'
                : stock.map(i => numero(i.cantidad) + ' ' + i.unidad + ' · ' + i.presentacion).join(' / ') },
    ].filter(fila => fila.id === 'pedidos' ? mostrarPedidos : mostrarAlmacen);
    return <div className="grid grid-cols-2 gap-2">
        {filas.map(({ id, titulo, Icon, detalle }) => <button key={id} type="button" onClick={() => abrirOperacion(id)}
            className={`text-left p-3 active:bg-slate-800 ${tarjeta} ${id === 'inventario' ? 'col-span-2' : ''}`}>
            <span className="flex gap-2 items-center text-sm font-bold text-white"><Icon size={16} className="text-slate-300 shrink-0" />{titulo}</span>
            <span className="block mt-1 text-sm text-slate-300 break-words">{detalle}</span>
        </button>)}
    </div>;
}

export function InicioAgendaComercial({ agenda, pedidos, operacion, abrirAgenda, abrirVisita, abrirOperacion, preferencia, compacta = false, mostrarAlmacen = true, mostrarPedidos = true }) {
    const resumen = resumenAgendaComercial(agenda.visitas, agenda.prospectos);
    const visita = resumen.siguiente;
    return <section aria-label={compacta ? 'Vista de Agenda en la portada' : 'Inicio comercial'} className="space-y-3 text-white">
        {!compacta && <h1 className="text-xl font-black">Inicio de Ventas</h1>}
        <section className={`p-4 ${tarjeta}`}>
            <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-black text-white"><CalendarDays size={19} className="text-[#FFD600]" /> {compacta ? 'Agenda comercial' : 'Siguiente visita'}</h2>
                {compacta && <button type="button" aria-label="Quitar Agenda de la portada" className={boton} disabled={preferencia.guardando}
                    onClick={() => preferencia.cambiarFijada(false)}><PinOff size={17} /></button>}
            </div>
            {agenda.error ? <p role="alert" className="mt-3 text-sm text-amber-300">{agenda.error}</p> : agenda.loading
                ? <p className="mt-3 text-sm text-slate-300" role="status">Cargando Agenda…</p>
                : visita ? <button type="button" onClick={() => abrirVisita(visita)} className="mt-3 w-full rounded-xl border border-slate-700 bg-slate-800 p-3 text-left">
                    {compacta && <span className="text-xs font-bold text-[#FFD600]">Siguiente visita</span>}
                    <span className="block font-black text-white">{visita.clienteNombre}</span>
                    <span className="block text-sm text-slate-300"><HoraFecha visita={visita} /> · {visita.tipo}{visita.zona && ' · ' + visita.zona}</span>
                    {visita.objetivo && !compacta && <span className="mt-1 block text-sm text-slate-300">{visita.objetivo}</span>}
                </button> : <p className="mt-3 text-sm text-slate-300">Sin próximas visitas programadas.</p>}
            <div className="mt-3 flex gap-2 flex-wrap">
                <button type="button" className={principal} onClick={() => abrirAgenda('ruta')}>{compacta ? 'Abrir Agenda' : 'Ver ruta'}</button>
                {!compacta && <button type="button" className={boton} onClick={() => abrirAgenda('programar')}><Plus size={16} /> Programar</button>}
            </div>
            {compacta && preferencia.error && <p className="mt-2 text-sm text-amber-300" role="alert">{preferencia.error}</p>}
        </section>
        {!agenda.loading && !agenda.error && <div className="grid grid-cols-2 gap-2">
            <button type="button" className={`p-3 text-left ${tarjeta}`} onClick={() => abrirAgenda('ruta')}>
                <span className="block font-bold">Visitas de la semana</span>
                <span className="text-sm text-slate-300">{sPlural(resumen.realizadas, 'realizada', 'realizadas')} · {sPlural(resumen.programadas, 'programada', 'programadas')}</span>
                {resumen.pendientesAnteriores > 0 && <span className="block text-xs text-amber-300">{sPlural(resumen.pendientesAnteriores, 'visita anterior pendiente', 'visitas anteriores pendientes')}</span>}
            </button>
            <button type="button" className={`p-3 text-left ${tarjeta}`} onClick={() => abrirAgenda('seguimiento')}>
                <span className="block font-bold">Captación</span>
                <span className="text-sm text-slate-300">{sPlural(resumen.prospectos, 'prospecto activo', 'prospectos activos')}</span>
            </button>
        </div>}
        <Operacion pedidos={pedidos} operacion={operacion} abrirOperacion={abrirOperacion} mostrarAlmacen={mostrarAlmacen} mostrarPedidos={mostrarPedidos} />
    </section>;
}

function SelectorSemana({ fecha, elegirFecha, visitas }) {
    const dias = semanaComercial(fecha);
    const formato = { day: 'numeric', month: 'short' };
    return <section className={`p-2.5 ${tarjeta}`} aria-label="Calendario de visitas">
        <div className="flex items-center justify-between gap-2">
            <button type="button" aria-label="Semana anterior" className={boton} onClick={() => elegirFecha(moverDia(dias[0], -7))}><ChevronLeft size={16} /></button>
            <span className="text-sm font-bold text-center">{fechaComercial(dias[0], formato)} al {fechaComercial(dias[6], formato)}</span>
            <button type="button" aria-label="Semana siguiente" className={boton} onClick={() => elegirFecha(moverDia(dias[0], 7))}><ChevronRight size={16} /></button>
        </div>
        <div className="mt-2 grid grid-cols-7 gap-0.5" role="group" aria-label="Días de la semana">
            {dias.map(dia => {
                const n = visitas.filter(v => v.fecha === dia && !v.resultado).length;
                return <button type="button" key={dia} aria-pressed={fecha === dia}
                    aria-label={fechaComercial(dia) + ', ' + sPlural(n, 'visita programada', 'visitas programadas')}
                    className={`min-h-14 rounded-lg px-0.5 py-1 text-xs ${fecha === dia ? 'bg-slate-700 text-white ring-1 ring-inset ring-slate-500' : 'text-slate-300'}`}
                    onClick={() => elegirFecha(dia)}>
                    <span className="block">{fechaComercial(dia, { weekday: 'short' })}</span>
                    <span className="block text-base font-black">{Number(dia.slice(-2))}</span>
                    <span className="block h-4 text-xs">{n || ''}</span>
                </button>;
            })}
        </div>
        <p className="mt-1 text-center text-xs text-slate-400">Visitas programadas por día</p>
    </section>;
}

function FilaVisita({ visita, abrir, mostrarFecha = false }) {
    return <button type="button" className={`flex w-full gap-3 p-3 text-left ${tarjeta}`} onClick={() => abrir(visita)}>
        <span className="pt-0.5 min-w-12 text-sm font-black text-white">{mostrarFecha ? <HoraFecha visita={visita} /> : visita.hora}</span>
        <span className="min-w-0 flex-1">
            <span className="block font-bold text-white break-words">{visita.clienteNombre}</span>
            {visita.zona && <span className="block text-sm text-slate-300">{visita.zona}</span>}
            <span className="mt-1 flex flex-wrap gap-1"><Chip>{visita.tipo}</Chip><Chip>{visita.resultado || 'Programada'}</Chip></span>
        </span>
        <ChevronRight className="shrink-0 text-slate-400" size={17} />
    </button>;
}
const vacio = texto => <p className={`p-4 text-sm text-slate-300 ${tarjeta}`}>{texto}</p>;
const fichaDe = v => ({ id:v.clienteId, nombre:v.clienteNombre, zona:v.zona });
const camposDe = c => ({ clienteId:c.id, clienteNombre:c.nombre.slice(0, 120), zona:(c.zona || '').slice(0, 100) });
const limpiar = (datos, key) => String(datos.get(key) || '').trim();

function Campo({ titulo, children }) {
    return <label className="grid min-w-0 gap-1 text-sm font-bold text-slate-200">{titulo}{children}</label>;
}
function Texto({ titulo, nombre, valor = '', max, requerido = false, multilinea = false }) {
    return <Campo titulo={titulo}>{multilinea ?
        <textarea className={campo} name={nombre} defaultValue={valor} maxLength={max} required={requerido} rows={2} /> :
        <input className={campo} name={nombre} defaultValue={valor} maxLength={max} required={requerido} />}</Campo>;
}
function Selector({ titulo, nombre, opciones, valor, requerido = false }) {
    return <Campo titulo={titulo}><select className={campo} name={nombre} defaultValue={valor} required={requerido}>
        {opciones.map(op => {
            const [key, label] = Array.isArray(op) ? op : [op, op];
            return <option key={key} value={key}>{label}</option>;
        })}
    </select></Campo>;
}
function Cita({ fecha, hora, prefijo = '' }) {
    return <div className="grid grid-cols-2 gap-2">
        <Campo titulo="Fecha"><input className={campo} name={prefijo + 'fecha'} type="date" defaultValue={fecha} required /></Campo>
        <Campo titulo="Hora"><input className={campo} name={prefijo + 'hora'} type="time" defaultValue={hora} required /></Campo>
    </div>;
}
function ModalAgenda({ titulo, cerrar, guardar, children }) {
    const ref = useRef(null);
    const ocupada = useRef(false);
    const [enviando, setEnviando] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => {
        const dialogo = ref.current;
        dialogo.showModal();
        return () => dialogo.close();
    }, []);
    const enviar = async e => {
        e.preventDefault();
        if (ocupada.current) return;
        ocupada.current = true;
        setEnviando(true);
        setError('');
        try { await guardar(new FormData(e.currentTarget)); }
        catch (e) {
            setError(e?.code ? 'No se pudo guardar. Revisa la conexión y vuelve a intentar.' : e.message);
            ocupada.current = false;
            setEnviando(false);
        }
    };
    return <dialog ref={ref} aria-labelledby="agenda-modal-titulo" onCancel={e => { e.preventDefault(); if (!ocupada.current) cerrar(); }}
        className="max-h-[90dvh] w-[calc(100%-24px)] max-w-lg overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-0 text-white backdrop:bg-black/70">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-2">
            <h2 id="agenda-modal-titulo" className="text-lg font-black break-words">{titulo}</h2>
            <button type="button" aria-label="Cerrar ventana" className={boton} onClick={cerrar} disabled={enviando}><X size={18} /></button>
        </div>
        {guardar ? <form onSubmit={enviar} className="space-y-3 p-4">
            {children}
            {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
            <button type="submit" className={principal} disabled={enviando}>{enviando ? 'Guardando…' : 'Guardar'}</button>
        </form> : <div className="space-y-3 p-4">{children}</div>}
    </dialog>;
}
async function comprimirFoto(archivo) {
    if (!archivo?.size) return '';
    if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(archivo.type) || archivo.size > 12 * 1024 * 1024) {
        throw new Error('Usa una foto de hasta 12 MB.');
    }
    let imagen;
    try { imagen = await createImageBitmap(archivo); }
    catch { throw new Error('Esta foto no se pudo abrir. Prueba con JPG o PNG.'); }
    try {
        const lienzo = document.createElement('canvas');
        for (const lado of [720, 520, 360]) {
            const escala = Math.min(1, lado / Math.max(imagen.width, imagen.height));
            lienzo.width = Math.max(1, Math.round(imagen.width * escala));
            lienzo.height = Math.max(1, Math.round(imagen.height * escala));
            lienzo.getContext('2d', { alpha: false }).drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
            const foto = lienzo.toDataURL('image/jpeg', 0.66);
            if (foto.length <= 150000) return foto;
        }
        throw new Error('La foto quedó demasiado grande. Prueba con otra imagen.');
    } finally {
        imagen.close();
    }
}

export default function AgendaComercial({ agenda, clientes = [], pedidos = [], abrirPedido, tomarPedido, soloLectura = false,
    preferencia, abrirPortada, entrada = null, titulo = 'Agenda comercial' }) {
    const consultar = entrada?.tipo === 'visita' ? entrada.visita : null;
    const [fecha, elegirFecha] = useState(consultar?.fecha || hoyComercial());
    const [seccion, elegirSeccion] = useState(entrada?.tipo === 'seguimiento' ? 'seguimiento' : 'ruta');
    const [ficha, elegirFicha] = useState(entrada?.ficha || null);
    const [fichaSeccion, cambiarFichaSeccion] = useState(entrada?.ficha ? 'pedidos' : 'gestiones');
    const [busqueda, buscar] = useState('');
    const [modal, setModal] = useState(consultar ? { tipo:'visita', visita:consultar } : entrada?.tipo === 'programar' ? { tipo:'programar' } : null);
    const [aviso, setAviso] = useState('');
    const [proximo, setProximo] = useState(false);
    const abrir = v => setModal({ tipo:'visita', visita:v });
    const cerrar = () => setModal(null);
    const navegar = id => { elegirFicha(null); elegirSeccion(id); };
    const irFicha = c => { cerrar(); elegirFicha(c); cambiarFichaSeccion('gestiones'); };
    const guardar = async (registro, id, mensaje) => {
        await agenda.guardar(registro, id);
        cerrar();
        setAviso(mensaje);
    };
    const contactos = [...clientes, ...agenda.prospectos];
    const contactoFicha = ficha && (contactos.find(c => c.id === ficha.id) || ficha);
    const porDia = agenda.visitas.filter(v => v.fecha === fecha).sort(ordenarAgenda);
    const pendientes = agenda.visitas.filter(v => !v.resultado && v.fecha < hoyComercial()).sort(ordenarAgenda);
    const recordatorios = agenda.recordatorios.filter(r => !r.completo).sort(ordenarAgenda);
    const actuales = agenda.prospectos.filter(p => p.etapa !== 'Primera orden');
    const secciones = [['ruta','Ruta semanal'],['seguimiento','Seguimiento'], ...(!soloLectura ? [['fichas','Fichas']] : [])];

    function abrirAlerta(c, origenId = '', texto = '') { setModal({ tipo:'alerta', c, origenId, texto }); }
    function mostrarModal() {
        if (!modal) return null;
        const { tipo, c } = modal;
        const visita = agenda.visitas.find(v => v.id === modal.visita?.id) || modal.visita;
        const fichaVisita = visita && (contactos.find(x => x.id === visita.clienteId) || fichaDe(visita));
        if (tipo === 'visita') {
            const listaPedidos = pedidos.filter(p => p.posId === visita.clienteId && pedidoPendiente(p));
            return <ModalAgenda key={tipo} titulo={visita.clienteNombre} cerrar={cerrar}>
                <p className="text-sm text-slate-300"><HoraFecha visita={visita} /> · {visita.tipo}{visita.zona && ' · ' + visita.zona}</p>
                <p>{visita.objetivo}</p><Chip>{visita.resultado || 'Programada'}</Chip>
                {visita.nota && <p className="whitespace-pre-wrap text-sm">{visita.nota}</p>}
                <div className="flex gap-2 flex-wrap">
                    {!soloLectura && !visita.resultado && <>
                        <button type="button" className={principal} onClick={() => { setProximo(false); setModal({ tipo:'resultado', visita }); }}>Registrar resultado</button>
                        <button type="button" className={boton} onClick={() => setModal({ tipo:'programar', visita })}>Reprogramar</button>
                    </>}
                    <button type="button" className={boton} onClick={() => irFicha(fichaVisita)}>Ficha del cliente</button>
                    {!soloLectura && <button type="button" aria-label="Recordar esta visita" className={boton}
                        onClick={() => abrirAlerta(fichaVisita, visita.id, visita.objetivo)}><Bell size={17} /></button>}
                </div>
                {listaPedidos.map(p => <button type="button" key={p.id} className={boton} onClick={() => abrirPedido(p.id)}>Pedido {p.estado === 'hold' ? 'en espera' : 'por confirmar'}</button>)}
            </ModalAgenda>;
        }
        if (tipo === 'programar') {
            const fijo = c || fichaVisita;
            const elegir = [['', 'Selecciona un establecimiento'], ...contactos.map(x => [x.id, x.nombre + (x.zona ? ' · ' + x.zona : '')])];
            return <ModalAgenda key={tipo} titulo={visita ? 'Reprogramar visita' : 'Programar visita'} cerrar={cerrar}
                guardar={async datos => {
                    const cliente = fijo || contactos.find(x => x.id === datos.get('cliente'));
                    if (!cliente) throw new Error('Selecciona un cliente o prospecto.');
                    const campos = {
                        tipo: limpiar(datos, 'tipo'), fecha: limpiar(datos, 'fecha'), hora: limpiar(datos, 'hora'),
                        objetivo: limpiar(datos, 'objetivo'),
                    };
                    await guardar(visita ? campos : { clase:'visita', ...camposDe(cliente), ...campos, resultado:'', nota:'' }, visita?.id,
                        visita ? 'Visita reprogramada.' : 'Visita añadida a la ruta.');
                    elegirFecha(campos.fecha);
                    navegar('ruta');
                }}>
                {fijo ? <p className="font-bold">{fijo.nombre}</p> :
                    <Selector titulo="Cliente o prospecto" nombre="cliente" valor="" opciones={elegir} requerido />}
                <Selector titulo="Tipo de visita" nombre="tipo" opciones={TIPOS_VISITA} valor={visita?.tipo || (fijo?.etapa ? 'Captación' : 'Venta')} />
                <Cita fecha={visita?.fecha || fecha} hora={visita?.hora || '09:00'} />
                <Texto titulo="Objetivo" nombre="objetivo" valor={visita?.objetivo} max={200} multilinea />
            </ModalAgenda>;
        }
        if (tipo === 'resultado') return <ModalAgenda key={tipo} titulo="Registrar resultado" cerrar={cerrar} guardar={async datos => {
            await agenda.cerrar(visita.id, limpiar(datos,'resultado'), limpiar(datos,'nota'), proximo ? {
                fecha:limpiar(datos,'sig-fecha'), hora:limpiar(datos,'sig-hora'), objetivo:limpiar(datos,'siguiente'),
            } : null);
            cerrar();
            setAviso(proximo ? 'Resultado guardado y próximo paso programado.' : 'Resultado guardado en la ficha.');
        }}>
            <p className="font-bold">{visita.clienteNombre}</p>
            <Selector titulo="Resultado" nombre="resultado" opciones={RESULTADOS_VISITA} valor={RESULTADOS_VISITA[0]} />
            <Texto titulo="Nota de la visita" nombre="nota" max={400} multilinea />
            <label className="flex items-center gap-2 min-h-11 text-sm"><input type="checkbox" checked={proximo} onChange={e => setProximo(e.target.checked)} /> Agendar próximo paso</label>
            {proximo && <><Cita fecha={moverDia(visita.fecha, 1)} hora={visita.hora} prefijo="sig-" />
                <Texto titulo="Próximo paso" nombre="siguiente" max={200} requerido /></>}
        </ModalAgenda>;
        if (tipo === 'prospecto') return <ModalAgenda key={tipo} titulo="Nuevo prospecto" cerrar={cerrar} guardar={async datos => {
            const nombre = limpiar(datos,'nombre');
            const zona = limpiar(datos,'zona');
            if (!nombre || !zona) throw new Error('Indica el establecimiento y su zona.');
            if (contactos.some(x => x.nombre.toLowerCase() === nombre.toLowerCase() && (x.zona || '').toLowerCase() === zona.toLowerCase())) {
                throw new Error('Ya existe una ficha de ese establecimiento y zona.');
            }
            await guardar({ clase:'prospecto', nombre, zona, canal:limpiar(datos,'canal'), etapa:ETAPAS_CAPTACION[0] }, null, 'Prospecto guardado.');
            navegar('seguimiento');
        }}>
            <Texto titulo="Establecimiento" nombre="nombre" max={120} requerido />
            <Texto titulo="Zona o sucursal" nombre="zona" max={100} requerido />
            <Selector titulo="Canal" nombre="canal" opciones={['Retail','Foodservice']} valor="Retail" />
        </ModalAgenda>;
        if (tipo === 'etapa') return <ModalAgenda key={tipo} titulo="Actualizar captación" cerrar={cerrar}
            guardar={datos => guardar({ etapa:limpiar(datos,'etapa') }, c.id, 'Etapa actualizada.')}>
            <Selector titulo="Etapa" nombre="etapa" opciones={ETAPAS_CAPTACION} valor={c.etapa} />
        </ModalAgenda>;
        if (tipo === 'nota') return <ModalAgenda key={tipo} titulo="Añadir nota" cerrar={cerrar} guardar={async datos => {
            const texto = limpiar(datos,'texto');
            const foto = await comprimirFoto(datos.get('foto'));
            if (!texto && !foto) throw new Error('Escribe una nota o adjunta una foto.');
            const hora = new Intl.DateTimeFormat('en-GB', { timeZone:'America/Caracas', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).format(new Date());
            await guardar({ clase:'nota', ...camposDe(c), texto, foto, fecha:hoyComercial(), hora }, null, 'Nota guardada en la ficha.');
            cambiarFichaSeccion('notas');
        }}>
            <Texto titulo="Nota" nombre="texto" max={400} multilinea />
            <Campo titulo="Foto opcional"><input type="file" name="foto" accept="image/*" className={campo} /></Campo>
        </ModalAgenda>;
        if (tipo === 'alerta') return <ModalAgenda key={tipo} titulo="Programar recordatorio" cerrar={cerrar}
            guardar={datos => {
                const texto = limpiar(datos,'texto');
                if (!texto) throw new Error('Indica qué quieres recordar.');
                return guardar({ clase:'recordatorio', ...camposDe(c), texto, origenId:modal.origenId,
                    fecha:limpiar(datos,'fecha'), hora:limpiar(datos,'hora'), completo:false }, null, 'Recordatorio guardado en Seguimiento.');
            }}>
            <p className="font-bold">{c.nombre}</p>
            <Cita fecha={moverDia(hoyComercial(), 1)} hora="09:00" />
            <Texto titulo="Qué recordar" nombre="texto" valor={modal.texto.slice(0,200)} max={200} requerido />
        </ModalAgenda>;
        return null;
    }

    function mostrarFicha() {
        const c = contactoFicha;
        const gestiones = agenda.visitas.filter(v => v.clienteId === c.id).sort((a,b) => ordenarAgenda(b,a));
        const notas = agenda.notas.filter(n => n.clienteId === c.id).sort((a,b) => ordenarAgenda(b,a));
        const deCliente = pedidos.filter(p => p.posId === c.id);
        return <>
            <button type="button" onClick={() => elegirFicha(null)} className={boton}><ChevronLeft size={16} /> Volver a Agenda</button>
            <div><h2 className="text-xl font-black">{c.nombre}</h2><p className="text-sm text-slate-300">{[c.canal, c.zona, c.etapa].filter(Boolean).join(' · ')}</p></div>
            {!soloLectura && <div className="flex flex-wrap gap-2">
                <button type="button" className={principal} onClick={() => setModal({ tipo:'programar', c })}><Plus size={16} /> Programar visita</button>
                <button type="button" className={boton} onClick={() => setModal({ tipo:'nota', c })}>Añadir nota</button>
                <button type="button" aria-label="Recordatorio del cliente" className={boton} onClick={() => abrirAlerta(c)}><Bell size={17} /></button>
                {c.etapa ? <button type="button" className={boton} onClick={() => setModal({ tipo:'etapa', c })}>Cambiar etapa</button> :
                    tomarPedido && <button type="button" className={boton} onClick={() => tomarPedido(c.id)}>Tomar pedido</button>}
            </div>}
            <div className="flex gap-2" role="group" aria-label="Secciones de la ficha">
                {[['gestiones','Gestiones'],['notas','Notas'], ...(!soloLectura ? [['pedidos','Pedidos']] : [])].map(([id,label]) =>
                    <button key={id} type="button" aria-pressed={fichaSeccion === id} className={boton} onClick={() => cambiarFichaSeccion(id)}>{label}</button>)}
            </div>
            {fichaSeccion === 'gestiones' && (gestiones.length ? gestiones.map(v => <FilaVisita key={v.id} visita={v} abrir={abrir} mostrarFecha />) : vacio('Sin gestiones registradas.'))}
            {fichaSeccion === 'notas' && (notas.length ? notas.map(n => <article key={n.id} className={`p-3 space-y-2 ${tarjeta}`}>
                <p className="whitespace-pre-wrap">{n.texto}</p>
                {n.foto && <a href={n.foto} download="foto-nota.jpg"><img src={n.foto} className="max-h-48 rounded-lg" alt="Foto adjunta a la nota" loading="lazy" /></a>}
                {!soloLectura && <button type="button" className={boton} onClick={() => abrirAlerta(c, n.id, n.texto)}><Bell size={16} /> Recordar</button>}
            </article>) : vacio('Sin notas registradas.'))}
            {fichaSeccion === 'pedidos' && (deCliente.length ? deCliente.map(p => <button type="button" key={p.id} className={boton}
                onClick={() => abrirPedido(p.id)}>{pedidoPendiente(p) ? 'Ver pedido pendiente' : 'Ver pedido'}</button>) : vacio('Sin pedidos de este cliente.'))}
        </>;
    }

    return <div className="flex-1 overflow-y-auto bg-slate-950 px-4 pt-4 pb-24 text-white">
        <div className="mx-auto max-w-2xl space-y-3">
            <div className="flex items-center justify-between gap-2">
                <h1 className="text-xl font-black">{titulo}</h1>
                {!soloLectura && !ficha && !agenda.loading && !agenda.error && <button type="button" className={principal}
                    onClick={() => setModal({ tipo:'programar' })}><Plus size={17} /> Programar</button>}
            </div>
            {soloLectura && <p className="text-sm text-slate-300">Vista compartida · Solo lectura</p>}
            {aviso && <p role="status" className="text-sm font-bold text-emerald-300">{aviso}</p>}
            {agenda.error ? <p role="alert" className="text-amber-300">{agenda.error}</p> : agenda.loading
                ? <p className="text-slate-300" role="status">Cargando Agenda…</p> : ficha ? mostrarFicha() : <>
                    <nav aria-label="Secciones de Agenda" className={`flex gap-1 p-1 ${tarjeta}`}>
                        {secciones.map(([id,label]) => <button type="button" aria-pressed={seccion === id} key={id}
                            className={`min-h-11 flex-1 rounded-xl px-1 text-sm font-bold ${seccion === id ? 'bg-slate-700 text-white' : 'text-slate-300'}`}
                            onClick={() => navegar(id)}>{label}</button>)}
                    </nav>
                    {seccion === 'ruta' && <>
                        <SelectorSemana fecha={fecha} elegirFecha={elegirFecha} visitas={agenda.visitas} />
                        <h2 className="font-bold first-letter:uppercase">{fechaComercial(fecha)}</h2>
                        {porDia.length ? porDia.map(v => <FilaVisita key={v.id} visita={v} abrir={abrir} />) : vacio('Sin visitas para este día.')}
                        {pendientes.length > 0 && <details className={`p-3 ${tarjeta}`}>
                            <summary className="font-bold">{sPlural(pendientes.length, 'visita anterior pendiente', 'visitas anteriores pendientes')}</summary>
                            <div className="mt-2 space-y-2">{pendientes.map(v => <FilaVisita key={v.id} visita={v} abrir={abrir} mostrarFecha />)}</div>
                        </details>}
                    </>}
                    {seccion === 'seguimiento' && <>
                        <div className="flex items-center justify-between gap-2"><h2 className="font-bold">Prospectos</h2>
                            {!soloLectura && <button type="button" className={boton} onClick={() => setModal({ tipo:'prospecto' })}><Plus size={16} /> Nuevo prospecto</button>}
                        </div>
                        {actuales.length ? actuales.map(c => <button key={c.id} type="button" className={`block w-full p-3 text-left ${tarjeta}`} onClick={() => irFicha(c)}>
                            <span className="block font-bold">{c.nombre}</span><span className="text-sm text-slate-300">{c.canal} · {c.zona} · {c.etapa}</span>
                        </button>) : vacio('Sin prospectos abiertos.')}
                        <h2 className="font-bold pt-2">Recordatorios</h2>
                        {recordatorios.length ? recordatorios.map(r => <article key={r.id} className={`p-3 ${tarjeta}`}>
                            <p className="font-bold">{r.texto}</p>
                            <p className="text-sm text-slate-300">{r.clienteNombre} · <HoraFecha visita={r} /></p>
                            {!soloLectura && <button type="button" className={`mt-2 ${boton}`} onClick={async () => {
                                try { await guardar({ completo:true }, r.id, 'Recordatorio completado.'); }
                                catch { setAviso('No se pudo completar el recordatorio.'); }
                            }}>Marcar hecho</button>}
                        </article>) : vacio('Sin recordatorios pendientes.')}
                    </>}
                    {seccion === 'fichas' && <>
                        <input type="search" className={campo} aria-label="Buscar ficha" placeholder="Buscar establecimiento o zona"
                            value={busqueda} onChange={e => buscar(e.target.value)} />
                        {contactos.filter(c => (c.nombre + ' ' + (c.zona || '')).toLowerCase().includes(busqueda.trim().toLowerCase())).map(c =>
                            <button key={c.id} type="button" className={`flex items-center gap-2 w-full p-3 text-left ${tarjeta}`} onClick={() => irFicha(c)}>
                                <Users size={17} /><span className="min-w-0"><span className="block font-bold">{c.nombre}</span><span className="text-sm text-slate-300">{c.zona || c.canal || 'Cliente'}</span></span>
                            </button>)}
                    </>}
                    {preferencia && <div className="flex flex-wrap gap-2 pt-2">
                        <button type="button" className={boton} disabled={preferencia.guardando || preferencia.fijada == null}
                            onClick={async () => { if (await preferencia.cambiarFijada(!preferencia.fijada) && !preferencia.fijada) abrirPortada(); }}>
                            {preferencia.fijada ? <PinOff size={16} /> : <Pin size={16} />}{preferencia.fijada ? 'Quitar vista de la portada' : 'Fijar en la portada de GK'}
                        </button>
                        {preferencia.fijada && <button type="button" className={boton} onClick={abrirPortada}>Ver portada</button>}
                        {preferencia.error && <p role="alert" className="w-full text-sm text-amber-300">{preferencia.error}</p>}
                    </div>}
                </>}
            {mostrarModal()}
        </div>
    </div>;
}
