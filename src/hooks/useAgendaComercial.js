import { useEffect, useMemo, useState } from 'react';
import { collection, addDoc, doc, onSnapshot, runTransaction, updateDoc, writeBatch, query, where } from 'firebase/firestore';
import { db } from '@/Firebase/config.js';
import { prepararResultado, stockPorPresentacion } from '@/utils/agendaComercial.js';
import { lineasACaracas } from '@/utils/destinoDespacho.js';

const docs = snap => snap.docs.map(d => ({ ...d.data(), id: d.id }));
const sinDatos = { visitas: [], prospectos: [], notas: [], recordatorios: [], loading: true, error: '' };

export function useAgendaComercial(uid, escritura = false) {
    const [datos, setDatos] = useState({ uid: null, registros: null, error: '' });
    const ref = useMemo(() => uid ? collection(db, 'users_metadata', uid, 'agenda_comercial') : null, [uid]);
    useEffect(() => {
        if (!ref) return;
        return onSnapshot(ref, snap => {
            setDatos({ uid, registros: docs(snap), error: '' });
        }, () => setDatos({ uid, registros: null, error: 'No se pudo cargar la agenda comercial.' }));
    }, [ref, uid]);

    const agenda = useMemo(() => {
        if (!uid || datos.uid !== uid) return sinDatos;
        if (!datos.registros) return { ...sinDatos, loading: !datos.error, error: datos.error };
        const clases = { visita: [], prospecto: [], nota: [], recordatorio: [] };
        for (const r of datos.registros) clases[r.clase]?.push(r);
        return {
            visitas: clases.visita, prospectos: clases.prospecto, notas: clases.nota, recordatorios: clases.recordatorio,
            loading: false, error: datos.error,
        };
    }, [datos, uid]);

    if (!escritura || !ref) return agenda;
    return {
        ...agenda,
        guardar: (registro, id) => id ? updateDoc(doc(ref, id), registro) : addDoc(ref, registro),
        guardarVisitas: async visitas => {
            const batch = writeBatch(db);
            for (const visita of visitas) batch.set(doc(ref), visita);
            await batch.commit();
        },
        cerrar: (id, resultado, nota, proxima) => {
            const original = doc(ref, id);
            const nueva = proxima ? doc(ref) : null;
            return runTransaction(db, async transaccion => {
                const snap = await transaccion.get(original);
                const { cambio, siguiente } = prepararResultado(snap.data(), resultado, nota, proxima);
                transaccion.update(original, cambio);
                if (siguiente) transaccion.set(nueva, siguiente);
            });
        },
    };
}

export function useAgendasCompartidas(uid) {
    const [datos, setDatos] = useState(null);
    useEffect(() => {
        if (!uid) return;
        const compartidas = query(collection(db, 'users_metadata'), where('agendaComercialRevisorUid', '==', uid));
        return onSnapshot(compartidas, snap => {
            const vendedores = docs(snap)
                .filter(d => d.role === 'vendedor' && d.agendaComercialV2 === true)
                .map(d => ({ id: d.id, nombre: d.name || 'Ventas' }));
            setDatos({ uid, vendedores, error: '' });
        }, () => setDatos({ uid, vendedores: [], error: 'No se pudieron consultar las agendas compartidas.' }));
    }, [uid]);
    return datos?.uid === uid ? datos : { vendedores: [], loading: Boolean(uid), error: '' };
}

export function useOperacionAgenda(activa) {
    const [datos, setDatos] = useState({});
    useEffect(() => {
        if (!activa) return;
        setDatos({});
        const escuchar = (nombre, consulta) => onSnapshot(consulta, snap => {
            setDatos(actual => ({ ...actual, [nombre]: docs(snap) }));
        }, () => setDatos(actual => ({ ...actual, [nombre]: null })));
        const parar = [
            escuchar('almacenes', collection(db, 'almacenes_comerciales')),
            escuchar('lotes', collection(db, 'inventario_comercial')),
            escuchar('despachos', query(collection(db, 'kroma_despachos'), where('estado', '==', 'en_transito'))),
        ];
        return () => parar.forEach(stop => stop());
    }, [activa]);
    const { almacenes, lotes, despachos } = datos;
    return useMemo(() => {
        if (!activa) return {};
        const stock = almacenes === null || lotes === null ? null :
            almacenes && lotes ? stockPorPresentacion(almacenes, lotes) : undefined;
        const transito = despachos === null ? null : despachos?.filter(d => lineasACaracas(d).length > 0).length;
        return { stock, transito };
    }, [activa, almacenes, lotes, despachos]);
}
