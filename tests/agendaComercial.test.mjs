import assert from 'node:assert/strict';
import test from 'node:test';
import { prepararResultado, resumenAgendaComercial, semanaComercial, stockPorPresentacion } from '../src/utils/agendaComercial.js';

test('cerrar una visita conserva su cliente y exige que el próximo paso sea posterior', () => {
    const visita = { clienteId:'pdv1', clienteNombre:'Cliente', zona:'Chacao', tipo:'Captación', fecha:'2027-01-04', hora:'09:00', resultado:'' };
    const siguiente = { fecha:'2027-01-05', hora:'09:00', objetivo:'Confirmar muestra' };
    const { cambio, siguiente: nueva } = prepararResultado(visita, 'Requiere seguimiento', '  Está interesado  ', siguiente);
    assert.deepEqual(cambio, { resultado:'Requiere seguimiento', nota:'Está interesado' });
    assert.equal(nueva.clienteId, visita.clienteId);
    assert.equal(nueva.objetivo, siguiente.objetivo);
    assert.throws(() => prepararResultado({ ...visita, ...cambio }, cambio.resultado, '', siguiente), /cerrada/);
    assert.throws(() => prepararResultado(visita, cambio.resultado, '', { ...siguiente, fecha:visita.fecha }), /posteriores/);
});

test('la ruta distingue visitas realizadas, pendientes anteriores y la próxima visita', () => {
    const hoy = '2027-01-04';
    const visitas = [
        { id:'atrasada', fecha:'2027-01-03', hora:'12:00' },
        { id:'siguiente', fecha:hoy, hora:'13:00' },
        { id:'hecha', fecha:hoy, hora:'09:00', resultado:'Gestión realizada' },
    ];
    const resumen = resumenAgendaComercial(visitas, [{ etapa:'Primera orden' }, { etapa:'En conversación' }], hoy);
    assert.equal(semanaComercial(hoy)[6], '2027-01-10');
    assert.equal(resumen.siguiente.id, 'siguiente');
    assert.equal(resumen.pendientesAnteriores, 1);
    assert.equal(resumen.realizadas, 1);
    assert.equal(resumen.prospectos, 1);
});

test('inventario en ACC agrupa por presentación y unidad sin sumar otras plazas o lotes vencidos', () => {
    const a = [{ id:'ccs', nombre:'Frimaca' }, { id:'bar', nombre:'Barinas' }];
    const t = { almacenId:'ccs', productoNombre:'Chèvre', presentacion:'250 g', unit:'ud', unidades:24 };
    const lotes = [t, {...t, unidades:12}, {...t, presentacion:'1 kg', unit:'kg', unidades:2},
        {...t, fechaVencimiento:'2027-01-03'}, {...t, almacenId:'bar'}];
    const saldos = stockPorPresentacion(a, lotes, '2027-01-04');
    assert.deepEqual(saldos.map(x=>[x.presentacion,x.unidad,x.cantidad]), [['1 kg','kg',2],['250 g','ud',36]]);
});
