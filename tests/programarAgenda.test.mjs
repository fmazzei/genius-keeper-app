import test from 'node:test';
import assert from 'node:assert/strict';
import { borradorVisita, buscarDestinosAgenda, choquesDeHorario, destinosDeCartera, esRazonAgenda, prepararRutaAgenda } from '../src/utils/programarAgenda.js';

test('separa la razón social de sus sucursales y deja sin dirección la oficina', () => {
    const cartera = [{ posId:'mac', chain:'Central Ejemplo' }];
    const maestro = [
        { id:'mac', name:'Macaracuay', chain:'Central Ejemplo', address:'Av. del Sol', visitInterval:7, razonSocialZoho:'Mercados Centro, C.A.' },
        { id:'ala', name:'La Alameda', chain:'Central Ejemplo', visitInterval:7, razonSocialZoho:'Mercados Centro, C.A.' },
        { id:'dep', name:'Depósito', chain:'Central Ejemplo', type:'depot' },
        { id:'borrado', name:'Borrado', chain:'Central Ejemplo', eliminado:true },
        { id:'otro', name:'Otro', chain:'Cadena distinta' },
    ];
    const carnets = [
        { customerId:'1', customerName:'Mercados Centro, C.A. (Macaracuay)' },
        { customerId:'2', customerName:'Mercados Centro, C.A. (La Alameda)' },
    ];
    const destinos = destinosDeCartera(cartera, maestro, carnets);
    assert.deepEqual(destinos.filter(x => !esRazonAgenda(x.id)).map(x => x.id).sort(), ['ala','mac']);
    const razones = destinos.filter(x => esRazonAgenda(x.id));
    assert.equal(razones.length,1);
    assert.equal(razones[0].nombre,'Mercados Centro, C.A.');
    assert.deepEqual(razones[0].alias,['Central Ejemplo']);
    assert.equal(razones[0].zona,'');
    assert.equal(buscarDestinosAgenda(destinos,'ejemplo macarácuay')[0]?.id,'mac');
    assert.equal(buscarDestinosAgenda(razones,'central ejemplo')[0]?.id,razones[0].id);
});

test('usa la razón social vinculada en un PDV cuando falta el carnet y descarta carnets inactivos', () => {
    const destinos = destinosDeCartera([{posId:'act'},{posId:'inact'}], [
        {id:'act',name:'Sucursal', razonSocialZoho:'Razón activa'},
        {id:'inact',name:'Otra sucursal', razonSocialZoho:'Razón inactiva', zohoCustomerId:'c2'},
    ], [{customerId:'c2',customerName:'Razón inactiva',activoEnZoho:false}]);
    assert.deepEqual(destinos.filter(d=>esRazonAgenda(d.id)).map(d=>d.nombre),['Razón activa']);
});

test('valida cada cita, conserva destino y sede y detecta choques con la selección o la ruta', () => {
    const dia = '2026-12-11';
    const a = { ...borradorVisita({id:'la-alameda',nombre:'La Alameda',zona:'Zona Alameda'},dia), hora:'09:30' };
    const b = { ...borradorVisita({id:'razon:central',nombre:'Central'},dia), hora:'09:30', sede:'Oficina acordada', objetivo:' Negociar exhibición ' };
    const ocupada = { fecha:dia, hora:'09:30', resultado:'' };
    assert.equal(choquesDeHorario([a,b],[]).size,1);
    assert.equal(choquesDeHorario([a],[ocupada]).size,1);
    assert.equal(choquesDeHorario([a],[{...ocupada,resultado:'Gestión realizada'}]).size,0);
    const guardadas = prepararRutaAgenda([a,{...b,hora:'11:00'}]);
    assert.deepEqual(guardadas.map(x=>[x.clienteId,x.zona]),[['la-alameda','Zona Alameda'],['razon:central','Oficina acordada']]);
    assert.equal(guardadas[1].objetivo,'Negociar exhibición');
    assert.throws(()=>prepararRutaAgenda([a,{...b,hora:''}]),/Central/);
    assert.throws(()=>prepararRutaAgenda([{...a,fecha:'2026-02-30'}]),/La Alameda/);
    assert.throws(()=>prepararRutaAgenda([a,{...a,hora:'12:00'}]),/una sola vez/);
});
