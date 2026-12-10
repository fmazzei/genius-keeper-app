import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '@/Firebase/config.js';

export function usePedidosVendedor(uid) {
    const [datos, setDatos] = useState({ uid: null, pedidos: null, error: '' });
    useEffect(() => {
        if (!uid) return;
        return onSnapshot(query(collection(db, 'pedidos_mercaderista'), where('vendedorId', '==', uid)), snap => {
            setDatos({ uid, error: '', pedidos: snap.docs.map(doc => ({ ...doc.data({ serverTimestamps: 'estimate' }), id: doc.id })) });
        }, () => setDatos(anterior => ({
            uid, pedidos: anterior.uid === uid ? anterior.pedidos : null,
            error: 'No se pudieron actualizar los pedidos de Agenda.',
        })));
    }, [uid]);
    return datos.uid === uid ? datos : { pedidos: null, error: '' };
}
