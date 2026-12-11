import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hayAccesoAgenda, recordarAccesoAgenda } from '../src/utils/portadaAgenda.js';

test('la portada recuerda únicamente una bandera genérica en el dispositivo', () => {
    const storage = new Map();
    const local = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
    assert.equal(hayAccesoAgenda(local), false);
    recordarAccesoAgenda(true, local);
    assert.equal(hayAccesoAgenda(local), true);
    assert.deepEqual([...storage.values()], ['1']);
    recordarAccesoAgenda(false, local);
    assert.equal(hayAccesoAgenda(local), false);
    assert.equal(storage.size, 0);
});

test('sin almacenamiento local se puede abrir GK por sus accesos normales', () => {
    const local = { getItem() { throw new Error('almacenamiento deshabilitado'); } };
    assert.equal(hayAccesoAgenda(local), false);
    assert.doesNotThrow(() => recordarAccesoAgenda(true, local));
});
