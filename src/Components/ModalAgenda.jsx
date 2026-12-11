import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

const boton = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-bold text-white disabled:opacity-50';
const principal = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#FFD600] px-3 py-2 text-sm font-black text-slate-950 disabled:opacity-50';

export default function ModalAgenda({ titulo, cerrar, guardar, children, textoGuardar = 'Guardar',
    guardarDeshabilitado = false, acciones, pieFijo = false }) {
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
        } finally {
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
        {guardar ? <form onSubmit={enviar} className="p-4">
            <fieldset disabled={enviando} className="min-w-0 space-y-3">
                {children}
                {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
                <div className={pieFijo ? 'sticky bottom-0 -mx-4 -mb-4 flex flex-wrap items-center gap-2 border-t border-slate-700 bg-slate-900 px-4 py-3' : ''}>
                    {acciones}
                    <button type="submit" className={principal} disabled={enviando || guardarDeshabilitado}>
                        {enviando ? 'Guardando…' : textoGuardar}
                    </button>
                </div>
            </fieldset>
        </form> : <div className="space-y-3 p-4">{children}</div>}
    </dialog>;
}
