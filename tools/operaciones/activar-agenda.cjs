'use strict';

const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const admin = require('../../functions/node_modules/firebase-admin');

const proyecto = 'geniuskeeper-36553';
const normalizar = valor => String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const huella = valor => createHash('sha256').update(normalizar(valor)).digest('hex');
const esperadas = new Set((process.env.PERFIL_HUELLAS || '').split(','));
assert.ok(esperadas.size > 0 && [...esperadas].every(v => /^[a-f0-9]{64}$/.test(v)));

const coincide = p => p?.role === 'vendedor' && p.active !== false
    && [p.name, p.nombre].some(v => esperadas.has(huella(v)));

async function activar() {
    const credencial = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
    if (credencial.project_id !== proyecto) throw new Error('credencial-no-disponible');
    admin.initializeApp({ projectId: proyecto, credential: admin.credential.cert(credencial) });
    const db = admin.firestore();
    const candidatos = await db.collection('users_metadata').where('role', '==', 'vendedor')
        .select('role', 'active', 'name', 'nombre').get();
    const coincidencias = candidatos.docs.filter(snap => coincide(snap.data()));
    if (coincidencias.length !== 1) throw new Error('perfil-no-univoco');
    const ref = coincidencias[0].ref;
    const cambió = await db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (!snap.exists || !coincide(snap.data())) throw new Error('perfil-cambio');
        if (snap.get('agendaComercial') === true) return false;
        tx.update(ref, { agendaComercial: true });
        return true;
    });
    const final = await ref.get();
    if (!coincide(final.data()) || final.get('agendaComercial') !== true) throw new Error('sin-verificacion');
    console.log(cambió ? 'Agenda activada y verificada en un perfil de vendedor.'
        : 'Agenda ya estaba habilitada y se verificó el perfil de vendedor.');
}

activar().catch(error => {
    const conocidos = ['perfil-no-univoco', 'perfil-cambio', 'sin-verificacion', 'credencial-no-disponible'];
    const motivo = conocidos.includes(error.message) ? error.message
        : (typeof error.code === 'number' ? 'Firestore ' + error.code : 'error-operacion');
    console.error('No se verificó la activación: ' + motivo);
    process.exitCode = 1;
}).finally(() => admin.apps.length ? admin.app().delete() : undefined);
