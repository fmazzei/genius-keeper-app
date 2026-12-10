import { useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '@/Firebase/config.js';
import { recordarAccesoAgenda } from '@/utils/portadaAgenda.js';

export function usePreferenciaAgenda(uid, habilitada) {
    const [fijada, setFijada] = useState(null);
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => {
        setFijada(null);
        setError('');
        if (!uid || !habilitada) return;
        return onSnapshot(doc(db, 'users_metadata', uid, 'preferencias', 'agenda'), { includeMetadataChanges: true }, snap => {
            const activa = snap.data()?.fijada === true;
            setFijada(activa);
            if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) recordarAccesoAgenda(activa);
            setError('');
        }, () => setError('No se pudo cargar tu vista de la portada.'));
    }, [uid, habilitada]);

    async function cambiarFijada(valor) {
        if (!uid || !habilitada || guardando || fijada == null) return false;
        setGuardando(true);
        setError('');
        try {
            await setDoc(doc(db, 'users_metadata', uid, 'preferencias', 'agenda'), { fijada: valor });
            recordarAccesoAgenda(valor);
            return true;
        } catch {
            setError('No se pudo guardar tu vista de la portada. Vuelve a intentarlo.');
            return false;
        } finally {
            setGuardando(false);
        }
    }
    return { fijada, guardando, error, cambiarFijada };
}
