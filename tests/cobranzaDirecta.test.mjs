import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeEstadosDeCuenta, computeDesglosePeriodo } from '@/utils/vendedorMeta.js';
import { agregarPieza, limpiarEsquema, sePuedeGuardar, simularEsquema } from '@/utils/piezasComision.js';
import { tableroPlan } from '@/utils/planVendedor.js';

const config = limpiarEsquema(agregarPieza({
    salarioFijo: 500, viaticosSemanales: 0, metaMensual: 1250, baseUnidades: 'cobradas',
    bonoNivel: { activo: true, escalones: [{ minUnidades: 1250, montoUSD: 100 }] },
}, 'cobranzaDirecta'));
const meta = { fechaIngreso: '2026-10-01', commissionConfig: config };
const diciembre = new Date(2026, 11, 19);
const factura = {
    numero: 'F-1', fecha: '2026-11-23', vencimiento: '2026-12-08', estado: 'pendiente',
    monto: 10000, unidades: 1250, comisionAnulada: true,
    pagosCobranza: [
        { id: '1:1', fecha: '2026-12-08', monto: 6000 },
        { id: '1:2', fecha: '2026-12-15', monto: 2000 },
        { id: '1:2', fecha: '2026-12-15', monto: 2000 },
    ],
};

test('la facturación devenga el bono y los abonos devengan sus propias comisiones en el mes del pago', () => {
    assert.ok(sePuedeGuardar(config));
    const [dic, nov] = computeEstadosDeCuenta(meta, [factura], [], { ahora: diciembre });
    assert.equal(nov.unidades, 1250);
    assert.equal(nov.devengadoComision, 100);
    assert.equal(dic.unidades, 0);
    assert.equal(dic.devengadoComision, 220);
    assert.deepEqual(dic.cobranzaDirecta, { total: 8000, puntual: 6000, gestion: 160, puntualidad: 60 });
    assert.deepEqual(dic.bloques.slice(1, 3).map(b => b.monto), [160, 60]);
    const desglose = computeDesglosePeriodo(meta, [factura], dic.periodKey, { ahora: diciembre });
    assert.deepEqual(desglose.bloques, dic.bloques);
    assert.deepEqual(tableroPlan(config, dic).tarjetas.slice(0, 2).map(t => [t.id, t.ganado]), [
        ['gestionCobranza', 160], ['puntualidadCobranza', 60],
    ]);
});

test('un total facturado o un saldo en cero sin pagos verificados no generan comisión', () => {
    const [dic] = computeEstadosDeCuenta(meta, [
        { ...factura, fecha: '2026-12-01', estado: 'pagada', balance: 0, fechaPago: '2026-12-08', pagosCobranza: [] },
        { ...factura, numero: 'anulada', estado: 'anulada' },
    ], [], { ahora: diciembre });
    assert.equal(dic.cobranzaDirecta.total, 0);
    assert.equal(dic.devengadoComision, 100);
});

test('la vigencia del pago define la tasa y el cierre no duplica abonos', () => {
    const enero = new Date(2027, 0, 18);
    const inicial = { ...factura, pagosCobranza: factura.pagosCobranza.slice(0, 1) };
    const [cierre] = computeEstadosDeCuenta(meta, [inicial], [], { ahora: diciembre });
    const actualizado = { ...meta, commissionConfigCambios: [
        { desde: '2026-12-01', config: { ...config, cobranzaDirecta: { activo: true, gestionPct: 2, puntualidadPct: 1 } } },
    ] };
    actualizado.commissionConfig = { ...config, cobranzaDirecta: { activo: true, gestionPct: 5, puntualidadPct: 4 } };
    const [ene, dic] = computeEstadosDeCuenta(actualizado, [factura], [], {
        ahora: enero, cerrados: { '2026-12-01': cierre },
    });
    assert.deepEqual(dic.cobranzaDirecta, cierre.cobranzaDirecta);
    assert.equal(ene.devengadoComision, 40);
    assert.deepEqual(ene.pagosCobranzaIncluidos, ['1:2']);
});

test('el simulador mantiene independiente el importe cobrado y las unidades facturadas', () => {
    const sim = simularEsquema(config, { pctMeta: 0, cobrosUSD: 8000, aTiempoPct: 75 });
    assert.equal(sim.unidades, 0);
    assert.equal(sim.variable, 220);
    assert.equal(simularEsquema(config, { pctMeta: 100, cobrosUSD: 0 }).variable, 100);
});
