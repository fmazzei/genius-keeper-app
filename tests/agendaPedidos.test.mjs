import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pedidoPendiente, pedidosParaAgenda } from '../src/utils/agendaPedidos.js';

test('Agenda usa el estado del pedido original y mantiene pendientes anteriores', () => {
    const fecha = new Date('2027-01-06T16:00:00Z');
    const pedidos = [
        { id: 'nuevo', estado: 'pendiente', createdAt: fecha },
        { id: 'anterior', estado: 'hold', createdAt: new Date('2026-12-11T16:00:00Z') },
        { id: 'entregado', estado: 'confirmado', updatedAt: fecha },
        { id: 'rechazado', estado: 'rechazado', updatedAt: fecha },
        { id: 'confirmado-anterior', estado: 'confirmado', updatedAt: new Date('2027-01-04T03:59:00Z') },
    ];
    const resumen = pedidosParaAgenda(pedidos, fecha);
    assert.deepEqual(resumen.pendientes.map(p => p.id), ['nuevo', 'anterior']);
    assert.deepEqual(resumen.confirmados.map(p => p.id), ['entregado']);
    assert.equal(pedidoPendiente(pedidos[3]), false);
});

test('la misma referencia cambia de pendiente a confirmado sin duplicarse', () => {
    const fecha = new Date('2027-01-04T14:00:00Z');
    const pedido = { id: 'activo', estado: 'pendiente', createdAt: fecha };
    const inicial = pedidosParaAgenda([pedido], fecha);
    assert.equal(inicial.pendientes[0].id, 'activo');
    const final = pedidosParaAgenda([{ ...pedido, estado: 'confirmado', updatedAt: fecha }], fecha);
    assert.equal(final.pendientes.length, 0);
    assert.equal(final.confirmados[0].id, 'activo');
});
