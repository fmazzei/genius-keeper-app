import React, { useEffect, useRef, useState } from 'react';
import { Building2, MapPin, Search, X } from 'lucide-react';
import ModalAgenda from './ModalAgenda.jsx';
import { fechaComercial, ordenarAgenda, TIPOS_VISITA } from '@/utils/agendaComercial.js';
import { borradorVisita, buscarDestinosAgenda, choquesDeHorario, esRazonAgenda, prepararRutaAgenda } from '@/utils/programarAgenda.js';

const campo = 'block w-full max-w-full min-w-0 rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-2 text-base text-white';
const secundario = 'min-h-11 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-bold text-white';
const plural = n => n === 1 ? '1 visita' : n + ' visitas';

function subtitulo(destino) {
    if (esRazonAgenda(destino.id)) return [...(destino.alias || []), 'Sede por confirmar'].join(' · ');
    return [...new Set([destino.cadena, destino.zona, destino.canal].filter(Boolean))].join(' · ');
}

function FilaDestino({ destino, seleccionado, alternar }) {
    const Icono = esRazonAgenda(destino.id) ? Building2 : MapPin;
    return <label className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border p-2.5 ${seleccionado ? 'border-[#FFD600]/60 bg-[#FFD600]/10' : 'border-slate-700 bg-slate-800'}`}>
        <input type="checkbox" checked={seleccionado} onChange={() => alternar(destino)} className="size-5 shrink-0 accent-[#FFD600]" />
        <Icono size={18} className="shrink-0 text-slate-300" aria-hidden="true" />
        <span className="min-w-0">
            <span className="block break-words font-bold">{destino.nombre}</span>
            <span className="block break-words text-sm text-slate-300">{subtitulo(destino)}</span>
        </span>
    </label>;
}

function CampoCita({ tipo, titulo, nombre, valor, cambiar }) {
    return <label className="grid min-w-0 gap-1 text-sm font-bold text-slate-200">
        {titulo}
        <input aria-label={titulo + ' para ' + nombre} type={tipo} value={valor} onChange={e => cambiar(e.target.value)}
            className={campo + ' appearance-none [color-scheme:dark]'} required />
    </label>;
}

function CitaProgramada({ item, actualizar, quitar }) {
    const { destino, fecha, hora, tipo, objetivo, sede } = item;
    const razon = esRazonAgenda(destino.id);
    return <fieldset className="min-w-0 space-y-2 rounded-xl border border-slate-700 bg-slate-950/30 p-3">
        <legend className="sr-only">{destino.nombre}</legend>
        <div className="flex justify-between gap-3">
            <div className="min-w-0">
                <p className="break-words font-bold">{destino.nombre}</p>
                <p className="break-words text-sm text-slate-300">
                    {razon ? 'Razón social · ' + (sede.trim() || 'Sede por confirmar') : destino.etapa ? 'Prospecto' : 'Punto de venta'}
                </p>
            </div>
            <button type="button" aria-label={'Quitar ' + destino.nombre} className={secundario + ' min-w-11'}
                onClick={() => quitar(destino)}><X size={17} /></button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
            <CampoCita tipo="date" titulo="Fecha" nombre={destino.nombre} valor={fecha} cambiar={valor => actualizar({ fecha: valor })} />
            <CampoCita tipo="time" titulo="Hora" nombre={destino.nombre} valor={hora} cambiar={valor => actualizar({ hora: valor })} />
        </div>
        <details className="rounded-lg border border-slate-700 p-2">
            <summary className="cursor-pointer text-sm font-bold text-slate-200">
                {tipo} · {razon ? 'Objetivo y sede' : 'Tipo y objetivo'}
            </summary>
            <div className="mt-2 grid gap-2">
                <label className="grid gap-1 text-sm font-bold text-slate-200">Tipo de visita
                    <select value={tipo} onChange={e => actualizar({ tipo: e.target.value })} className={campo}>
                        {TIPOS_VISITA.map(t => <option key={t}>{t}</option>)}
                    </select>
                </label>
                {razon && <label className="grid gap-1 text-sm font-bold text-slate-200">Sede de oficina (opcional)
                    <input value={sede} maxLength={100} onChange={e => actualizar({ sede: e.target.value })} className={campo} />
                </label>}
                <label className="grid gap-1 text-sm font-bold text-slate-200">Objetivo (opcional)
                    <textarea value={objetivo} rows={2} maxLength={200} onChange={e => actualizar({ objetivo: e.target.value })} className={campo} />
                </label>
            </div>
        </details>
    </fieldset>;
}

export default function ProgramarRuta({ destinos, fechaInicial, visitas, guardar, cerrar }) {
    const [paso, irPaso] = useState('elegir');
    const [pestana, cambiarPestana] = useState('puntos');
    const [consulta, buscar] = useState('');
    const [revisar, revisarSeleccion] = useState(false);
    const [seleccion, seleccionar] = useState(new Map());
    const foco = useRef(null);
    const items = [...seleccion.values()];
    const apuntar = (destino, datos) => seleccionar(actual => new Map(actual).set(destino.id, {
        ...actual.get(destino.id), ...datos,
    }));
    const alternar = destino => seleccionar(actual => {
        const siguientes = new Map(actual);
        if (siguientes.has(destino.id)) siguientes.delete(destino.id);
        else siguientes.set(destino.id, borradorVisita(destino, fechaInicial));
        return siguientes;
    });

    useEffect(() => {
        if (paso === 'cuadrar') foco.current?.focus();
    }, [paso]);

    const porGrupo = destinos.filter(c => esRazonAgenda(c.id) === (pestana === 'razones'));
    const visibles = revisar ? items.map(b => b.destino) : buscarDestinosAgenda(porGrupo, consulta);
    const prospectos = !revisar && pestana === 'puntos' ? visibles.filter(c => c.etapa) : [];
    const filas = lista => lista.map(destino => <FilaDestino key={destino.id} destino={destino}
        seleccionado={seleccion.has(destino.id)} alternar={alternar} />);
    const elegir = paso === 'elegir';
    const conHorario = items.filter(i => i.fecha && i.hora).sort(ordenarAgenda);
    const choques = choquesDeHorario(items, visitas);

    return <ModalAgenda titulo={elegir ? 'Programar visitas' : 'Cuadrar agenda'} cerrar={cerrar} pieFijo
        textoGuardar={elegir ? 'Cuadrar agenda' : 'Guardar ' + plural(items.length)}
        guardarDeshabilitado={!items.length}
        acciones={elegir ? <span role="status" className="mr-auto text-sm font-bold text-slate-200">{items.length} {items.length === 1 ? 'seleccionado' : 'seleccionados'}</span> :
            <button type="button" className={secundario + ' mr-auto'} onClick={() => irPaso('elegir')}>Volver a destinos</button>}
        guardar={async () => {
            if (elegir) {
                irPaso('cuadrar');
                return;
            }
            await guardar(prepararRutaAgenda(items));
        }}>
        {elegir ? <>
            <div className="flex gap-1 rounded-xl border border-slate-700 bg-slate-950/40 p-1" role="group" aria-label="Destinos de la visita">
                {[['puntos', 'Puntos de venta'], ['razones', 'Razones sociales']].map(([id, titulo]) =>
                    <button type="button" key={id} onClick={() => { cambiarPestana(id); revisarSeleccion(false); }}
                        aria-pressed={pestana === id && !revisar}
                        className={`min-h-11 flex-1 rounded-lg px-1.5 text-sm font-bold ${pestana === id && !revisar ? 'bg-slate-700 text-white' : 'text-slate-300'}`}>
                        {titulo}
                    </button>)}
            </div>
            <div className="relative">
                <Search size={18} className="pointer-events-none absolute left-3 top-3 text-slate-300" aria-hidden="true" />
                <input type="search" value={consulta} disabled={revisar} aria-label="Buscar destinos"
                    placeholder="Buscar nombre, cadena o zona" className={campo + ' pl-9 disabled:opacity-50'}
                    onChange={e => buscar(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault(); }} />
            </div>
            <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-slate-300">{revisar ? 'Destinos seleccionados' : visibles.length + (visibles.length === 1 ? ' resultado' : ' resultados')}</p>
                <button type="button" disabled={!items.length && !revisar} aria-pressed={revisar}
                    onClick={() => revisarSeleccion(!revisar)} className="min-h-11 px-1 text-sm font-bold text-[#FFD600] disabled:text-slate-400">
                    {revisar ? 'Ver resultados' : 'Ver selección'}
                </button>
            </div>
            <div role="group" aria-label={revisar ? 'Selección' : 'Resultados'} className="max-h-[38dvh] space-y-2 overflow-y-auto overscroll-contain p-0.5">
                {visibles.length ? <>
                    {filas(prospectos.length ? visibles.filter(c => !c.etapa) : visibles)}
                    {prospectos.length > 0 && <><p className="pt-1 text-sm font-bold text-slate-300">Prospectos</p>{filas(prospectos)}</>}
                </> : <p className="rounded-lg border border-slate-700 p-3 text-sm text-slate-300">
                    {revisar ? 'Aún no hay destinos seleccionados.' : consulta ? 'No hay resultados para esta búsqueda.' : 'No hay destinos registrados en esta pestaña.'}
                </p>}
            </div>
        </> : <>
            <p tabIndex={-1} ref={foco} className="text-sm text-slate-300">Asigna la fecha y la hora de cada visita.</p>
            {choques.size > 0 && <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-sm text-amber-200">
                Hay visitas a la misma hora. Puedes ajustar los horarios antes de guardar.
            </p>}
            {items.map(item => <CitaProgramada key={item.destino.id} item={item} quitar={alternar}
                actualizar={datos => apuntar(item.destino, datos)} />)}
            {conHorario.length > 1 && <section aria-label="Orden de la ruta" className="rounded-xl border border-slate-700 p-3">
                <h3 className="text-sm font-bold">Orden de la ruta</h3>
                <ol className="mt-1 space-y-1 text-sm text-slate-300">
                    {conHorario.map(({ destino, fecha, hora }) => <li key={destino.id}>
                        {fechaComercial(fecha, { day: 'numeric', month: 'short' })} · {hora} · {destino.nombre}
                    </li>)}
                </ol>
            </section>}
        </>}
    </ModalAgenda>;
}
