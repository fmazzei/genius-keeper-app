import { useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '@/Firebase/config.js';

export function usePreferenciaAgenda(uid, habilitada) {
    const [fijada, setFijada] = useState(null);
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => {
        setFijada(null);
        setError('');
        if (!uid || !habilitada) return;
        return onSnapshot(doc(db, 'users_metadata', uid, 'preferencias', 'agenda'), snap => {
            setFijada(snap.data()?.fijada === true);
            setError('');
        }, () => setError('No se pudo cargar tu vista de Inicio.'));
    }, [uid, habilitada]);

    async function cambiarFijada(valor) {
        if (!uid || !habilitada || guardando || fijada == null) return;
        setGuardando(true);
        setError('');
        try {
            await setDoc(doc(db, 'users_metadata', uid, 'preferencias', 'agenda'), { fijada: valor });
        } catch {
            setError('No se pudo guardar tu vista de Inicio. Vuelve a intentarlo.');
        } finally {
            setGuardando(false);
        }
    }
    return { fijada, guardando, error, cambiarFijada };
}
