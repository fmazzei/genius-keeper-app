import React, { useState } from 'react';
import { Bell, CalendarDays, ChevronRight, ClipboardList, Pin, PinOff, Plus } from 'lucide-react';
import { pedidoPendiente } from '@/utils/agendaPedidos.js';

const panel = 'rounded-2xl border border-slate-800 bg-slate-900';
const boton = 'rounded-xl bg-slate-800 px-3 py-2.5 text-sm font-bold text-slate-200 disabled:opacity-50';
const texto = { pendiente: 'Por confirmar', hold: 'En espera', confirmado: 'Confirmado' };
const color = { pendiente: 'text-amber-300 bg-amber-500/10', hold: 'text-sky-300 bg-sky-500/10', confirmado: 'text-emerald-300 bg-emerald-500/10' };

function CantidadPedido({ pedido }) {
    const docenas = Number(pedido.cantidadFinal ?? pedido.cantidad) || 0;
    const fmt = v => v.toLocaleString('es-VE');
    return <>{fmt(docenas)} {docenas === 1 ? 'docena' : 'docenas'} · {fmt(docenas * 12)} tinas</>;
}

function PedidoAgenda({ pedido, abrir }) {
    return <button type="button" onClick={() => abrir(pedido.id)} className={`w-full p-3 text-left ${panel}`}>
        <div className="flex items-center justify-between gap-3">
            <span className={`rounded-full px-2 py-1 text-xs font-semibold ${color[pedido.estado]}`}>{texto[pedido.estado]}</span>
            <ChevronRight className="shrink-0 text-slate-400" size={17} />
        </div>
        <p className="mt-2 font-bold text-white">{pedido.posName || 'Punto de venta'}</p>
        <p className="mt-1 text-xs text-slate-400"><CantidadPedido pedido={pedido} /> · {pedidoPendiente(pedido) ? 'Abrir pedido' : 'Revisar despacho'}</p>
    </button>;
}

export function VistaAgendaInicio({ pendientes, confirmados, listaCargada, errorPedidos, alerta, avance, abrirPedido, abrirAgenda, abrirSemana, abrirAlertas, preferencia }) {
    const primero = pendientes[0] || confirmados[0];
    return <section aria-label="Vista de Agenda en la portada" className={`mb-4 p-4 ${panel}`}>
        <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-white"><CalendarDays className="text-[#FFD600]" size={19} /> Agenda</h2>
            <button type="button" aria-label="Quitar Agenda de la portada" onClick={() => preferencia.cambiarFijada(false)}
                disabled={preferencia.guardando} className="rounded-lg p-2 text-slate-300"><PinOff size={18} /></button>
        </div>
        <div className="divide-y divide-slate-800">
            {primero ? <button type="button" onClick={() => abrirPedido(primero.id)} className="w-full py-3 text-left">
                <p className="text-xs font-semibold text-amber-300">{pendientes.length ? `${pendientes.length} ${pendientes.length === 1 ? 'pedido pendiente' : 'pedidos pendientes'}` : 'Pedido confirmado'}</p>
                <p className="text-sm font-bold text-white">{primero.posName || 'Punto de venta'}</p>
                <p className="text-xs text-slate-400"><CantidadPedido pedido={primero} /></p>
            </button> : <p className="py-3 text-sm text-slate-400">{errorPedidos || (listaCargada ? 'Sin pedidos por confirmar' : 'Cargando pedidos…')}</p>}
            <button type="button" onClick={abrirAlertas} className="block w-full py-3 text-left">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-400"><Bell size={14} /> Avisos</p>
                <p className="mt-0.5 text-sm font-bold text-white">{alerta || 'Ver tus alertas'}</p>
            </button>
            <button type="button" onClick={abrirSemana} className="block w-full py-3 text-left">
                <p className="text-xs font-semibold text-slate-400">Ventas y reposición de la semana</p>
                <p className="text-sm font-bold text-white">{avance}</p>
            </button>
        </div>
        {preferencia.error && <p className="mt-2 text-sm text-amber-300" role="alert">{preferencia.error}</p>}
        <button type="button" onClick={abrirAgenda} className="mt-1 w-full rounded-xl bg-slate-800 py-2.5 text-sm font-bold text-[#FFD600]">Abrir Agenda</button>
    </section>;
}

export default function AgendaPedidos({ seccion, elegirSeccion, abrirCartera, abrirAlertas, abrirPedido, nuevoPedido, abrirPortada, agenda, preferencia, listaCargada, errorPedidos, planSemanal }) {
    const [verTodos, setVerTodos] = useState(false);
    const pedidos = [...agenda.pendientes, ...agenda.confirmados];
    return <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="shrink-0 px-4 pb-2 pt-3">
            <nav aria-label="Secciones de Agenda" className="grid grid-cols-4 rounded-xl border border-slate-800 bg-slate-900 p-1">
                {[
                    ['Hoy', () => elegirSeccion('hoy'), seccion === 'hoy'],
                    ['Semana', () => elegirSeccion('semana'), seccion === 'semana'],
                    ['Cartera', abrirCartera, false],
                    ['Alertas', abrirAlertas, false],
                ].map(([titulo, accion, activo]) => <button key={titulo} type="button" onClick={accion}
                    aria-current={activo ? 'page' : undefined} className={`rounded-lg py-2 text-sm font-bold ${activo ? 'bg-slate-800 text-white' : 'text-slate-400'}`}>{titulo}</button>)}
            </nav>
        </div>
        {seccion === 'semana' ? planSemanal : <div className="flex-1 space-y-3 overflow-y-auto px-4 pb-12 pt-2">
            <h1 className="text-xl font-bold text-white">Tu agenda de hoy</h1>
            <button type="button" onClick={nuevoPedido} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#FFD600] py-3 text-sm font-black text-slate-950">
                <Plus size={17} /> Tomar pedido
            </button>
            <div className="flex items-center gap-2 pt-1 text-slate-300"><ClipboardList size={16} /><h2 className="text-sm font-bold">Seguimiento de pedidos</h2></div>
            {errorPedidos ? <p role="alert" className="text-sm text-amber-300">{errorPedidos}</p> :
                !listaCargada ? <p className="text-sm text-slate-400">Cargando pedidos…</p> :
                !pedidos.length && <p className="text-sm text-slate-400">Los pedidos que registres aparecerán aquí.</p>}
            <div className="space-y-2" aria-live="polite">
                {(verTodos ? pedidos : pedidos.slice(0, 4)).map(p => <PedidoAgenda key={p.id} pedido={p} abrir={abrirPedido} />)}
            </div>
            {pedidos.length > 4 && <button type="button" className={boton} onClick={() => setVerTodos(!verTodos)}>{verTodos ? 'Ver menos' : `Ver los ${pedidos.length} pedidos`}</button>}
            {preferencia.fijada && <button type="button" onClick={abrirPortada}
                className={`flex w-full items-center justify-center gap-2 ${boton}`}>Ver portada de GK</button>}
            <button type="button" disabled={preferencia.fijada == null || preferencia.guardando}
                onClick={async () => {
                    const fijar = !preferencia.fijada;
                    if (await preferencia.cambiarFijada(fijar) && fijar) abrirPortada();
                }} className={`flex w-full items-center justify-center gap-2 ${boton}`}>
                {preferencia.fijada ? <PinOff size={17} /> : <Pin size={17} />}
                {preferencia.fijada ? 'Quitar Agenda de la portada' : 'Fijar en la portada de GK'}
            </button>
            {preferencia.error && <p role="alert" className="text-sm text-amber-300">{preferencia.error}</p>}
        </div>}
    </div>;
}
