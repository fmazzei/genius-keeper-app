import React from 'react';
import { CalendarDays, ChevronRight, TrendingUp } from 'lucide-react';

export default function PortadaGK({ children }) {
    return <div className="app-pantalla overflow-y-auto bg-[#0D2B4C] flex flex-col items-center justify-start p-5 pb-28 font-sans"
        style={{ paddingTop: 'calc(1.25rem + env(safe-area-inset-top, 0px))' }}>
        <div className="text-center mt-10 mb-8">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/40 mb-3">Bienvenido a</p>
            <h1 className="text-5xl font-black text-white leading-none tracking-tight">Lacteoca</h1>
            <h2 className="text-5xl font-black text-[#FFD600] leading-none tracking-tight">Genius Keeper</h2>
        </div>
        {children}
    </div>;
}

export function AccesoAgendaPortada({ onClick, disabled }) {
    return <button type="button" onClick={onClick} disabled={disabled}
        className="w-full max-w-md rounded-2xl border border-white/15 bg-white/10 p-4 mb-4 flex items-center gap-4 text-left active:scale-[0.98] disabled:opacity-50">
        <span className="w-12 h-12 rounded-xl bg-[#FFD600]/15 text-[#FFD600] grid place-items-center shrink-0"><CalendarDays size={23} /></span>
        <span className="flex-1 min-w-0">
            <span className="block text-white text-lg font-bold">Agenda</span>
            <span className="block text-white/70 text-sm">Abre tu agenda de Ventas</span>
        </span>
        <ChevronRight size={20} className="text-white/60 shrink-0" />
    </button>;
}

export function AccesoVentasPortada({ onClick }) {
    return <button type="button" onClick={onClick} className="w-full max-w-md rounded-2xl border border-white/15 bg-white/10 p-4 flex items-center gap-4 text-left active:scale-[0.98]">
        <span className="w-12 h-12 rounded-xl bg-emerald-500/20 text-emerald-400 grid place-items-center shrink-0"><TrendingUp size={23} /></span>
        <span className="flex-1 min-w-0">
            <span className="block text-white text-lg font-bold">Ventas</span>
            <span className="block text-white/70 text-sm">Portal de ventas y comisiones</span>
        </span>
        <ChevronRight size={20} className="text-white/60 shrink-0" />
    </button>;
}
