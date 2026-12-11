// Reglas de Firestore — aislamiento multi-empresa de Kroma.
//
// NO corre en CI (el proyecto solo construye y despliega). Se corre a mano
// cuando se tocan las reglas de `kroma_*`, que es justo donde los errores no
// se ven hasta que alguien no puede entrar:
//
//   npm i --no-save firebase-tools @firebase/rules-unit-testing
//   npx firebase emulators:exec --only firestore --project demo-gk4 \
//       "node tests/firestore.rules.test.mjs"
//
// (necesita Java para el emulador, y un firebase.json con el puerto 8092 de
// Firestore — o cambiar el puerto de abajo por el que use el emulador).
//
// Cubre las dos cosas que se rompieron de verdad (2026-09):
//   · un get() de un documento que NO existe devolvía "permission-denied",
//     porque `resource` es null y `resource.data` reventaba la evaluación:
//     Costos Fijos abre `kroma_fixed_costs/{YYYY-MM}`, que no existe hasta
//     que alguien lo guarda — o sea, el 1 de cada mes el equipo veía "no
//     tienes permiso";
//   · el aislamiento entre empresas, que no se puede aflojar al arreglar lo
//     anterior.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { doc, getDoc, setDoc, deleteDoc, collection, getDocs, query, where, addDoc, updateDoc, Timestamp } from 'firebase/firestore';

const env = await initializeTestEnvironment({ projectId: 'demo-gk4',
  firestore: { rules: readFileSync('firestore.rules','utf8'), host:'127.0.0.1', port: Number((process.env.FIRESTORE_EMULATOR_HOST || '').split(':')[1]) || 8092 } });

await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db,'users_metadata','lact'), { role:'produccion', email:'produccion@lacteoca.com' });
  await setDoc(doc(db,'users_metadata','acme'), { role:'produccion', email:'e@acme.com', empresaId:'acme' });
  await setDoc(doc(db,'users_metadata','ger'),  { role:'gerencia',   email:'g@lacteoca.com' });
  await setDoc(doc(db,'kroma_products','viejo'),{ nombre:'Sin etiqueta' });
  await setDoc(doc(db,'kroma_products','lact'), { nombre:'De Lacteoca', empresaId:'lacteoca' });
  await setDoc(doc(db,'kroma_products','acme'), { nombre:'De Acme', empresaId:'acme' });
  await setDoc(doc(db,'kroma_settings','rotacion'), { x:1, empresaId:'lacteoca' });
  await setDoc(doc(db,'kroma_suppliers','p1'), { nombre:'Prov', empresaId:'lacteoca' });
  await setDoc(doc(db,'kroma_compras','c1'),   { monto:5, empresaId:'lacteoca' });
});

const ok = [], bad = [];
const check = async (esperado, nombre, fn) => {
  let r;
  try { await fn(); r = 'permite'; } catch (e) { r = (e.code || '').includes('permission') ? 'niega' : `error:${e.code||e.message}`; }
  (r === esperado ? ok : bad).push(`${r === esperado ? '✓' : '✗'} ${nombre} → ${r} (esperado ${esperado})`);
};

const L = env.authenticatedContext('lact', { email:'produccion@lacteoca.com' }).firestore();
const A = env.authenticatedContext('acme', { email:'e@acme.com' }).firestore();
const G = env.authenticatedContext('ger',  { email:'g@lacteoca.com' }).firestore();

// ── Lo que ANTES fallaba: get de documentos que no existen
await check('permite','LACT get kroma_fixed_costs/2026-09 (no existe)', () => getDoc(doc(L,'kroma_fixed_costs','2026-09')));
await check('permite','LACT get kroma_config/leche (no existe)',        () => getDoc(doc(L,'kroma_config','leche')));
await check('permite','LACT get kroma_settings/nada (no existe)',       () => getDoc(doc(L,'kroma_settings','nada')));
await check('permite','LACT get kroma_fichas/nada (no existe)',         () => getDoc(doc(L,'kroma_fichas','nada')));
await check('permite','ACME get kroma_fixed_costs/2026-09 (no existe)', () => getDoc(doc(A,'kroma_fixed_costs','2026-09')));

// ── Aislamiento entre empresas: NO se puede haber relajado
await check('niega','ACME get producto de Lacteoca',      () => getDoc(doc(A,'kroma_products','lact')));
await check('niega','ACME get producto sin etiqueta',     () => getDoc(doc(A,'kroma_products','viejo')));
await check('niega','LACT get producto de Acme',          () => getDoc(doc(L,'kroma_products','acme')));
await check('niega','ACME update producto de Lacteoca',   () => updateDoc(doc(A,'kroma_products','lact'), { nombre:'hack' }));
await check('niega','ACME delete producto de Lacteoca',   () => deleteDoc(doc(A,'kroma_products','lact')));
await check('niega','ACME crea kroma_settings de Lacteoca',() => setDoc(doc(A,'kroma_settings','nuevo'), { empresaId:'lacteoca' }));
await check('niega','ACME crea producto de Lacteoca',     () => addDoc(collection(A,'kroma_products'), { empresaId:'lacteoca' }));

// ── Lo normal sigue funcionando
await check('permite','LACT lee su producto',             () => getDoc(doc(L,'kroma_products','lact')));
await check('permite','LACT lee el sin etiquetar',        () => getDoc(doc(L,'kroma_products','viejo')));
await check('permite','LACT lista con where',             () => getDocs(query(collection(L,'kroma_products'), where('empresaId','==','lacteoca'))));
await check('permite','LACT escribe kroma_settings',      () => setDoc(doc(L,'kroma_settings','rotacion'), { x:2, empresaId:'lacteoca' }));
await check('permite','ACME lee su producto',             () => getDoc(doc(A,'kroma_products','acme')));
await check('permite','ACME crea el suyo',                () => addDoc(collection(A,'kroma_products'), { empresaId:'acme' }));

// ── Tablero Gerencial: gerencia de GK lee (solo lectura) lo de Kroma
await check('permite','GERENCIA lee kroma_suppliers',     () => getDoc(doc(G,'kroma_suppliers','p1')));
await check('permite','GERENCIA lee kroma_compras',       () => getDoc(doc(G,'kroma_compras','c1')));
await check('niega','GERENCIA escribe kroma_suppliers',   () => updateDoc(doc(G,'kroma_suppliers','p1'), { nombre:'x' }));

// ── Config de leche y Costos Fijos: un documento por empresa (11-oct)
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db,'kroma_config','milk_params'), { params:{ t:4 } });
  await setDoc(doc(db,'kroma_fixed_costs','2026-08'), { totalUSD: 100 });
});
await check('permite','LACT guarda su config de leche (sin ser máster de GK)', () => setDoc(doc(L,'kroma_config','milk_params'), { params:{ t:5 }, empresaId:'lacteoca' }));
await check('niega','ACME pisa la config de leche de Lacteoca',          () => setDoc(doc(A,'kroma_config','milk_params'), { params:{}, empresaId:'acme' }));
await check('niega','ACME lee la config de leche de Lacteoca',           () => getDoc(doc(A,'kroma_config','milk_params')));
await check('permite','ACME crea SU config de leche',                    () => setDoc(doc(A,'kroma_config','acme__milk_params'), { params:{}, empresaId:'acme' }));
await check('permite','ACME lee SU config de leche',                     () => getDoc(doc(A,'kroma_config','acme__milk_params')));
await check('niega','ACME lee el mes de costos fijos de Lacteoca',       () => getDoc(doc(A,'kroma_fixed_costs','2026-08')));
await check('permite','ACME guarda SU mes de costos fijos',              () => setDoc(doc(A,'kroma_fixed_costs','acme__2026-08'), { totalUSD: 5, empresaId:'acme' }));
await check('permite','LACT guarda su mes de costos fijos',              () => setDoc(doc(L,'kroma_fixed_costs','2026-08'), { totalUSD: 120, empresaId:'lacteoca' }, { merge:true }));

// ── users_metadata: nadie se cambia su propio rol (hueco cerrado el 11-oct)
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db,'users_metadata','vend'), { role:'vendedor', email:'v@lacteoca.com', name:'Vend' });
  await setDoc(doc(db,'users_metadata','mast'), { role:'master', email:'m@lacteoca.com' });
});
const V  = env.authenticatedContext('vend', { email:'v@lacteoca.com' }).firestore();
const M  = env.authenticatedContext('mast', { email:'m@lacteoca.com' }).firestore();
const N  = env.authenticatedContext('nuevo', { email:'x@otro.com' }).firestore();
const AQ = env.authenticatedContext('anaq', { email:'anaquel@lacteoca.com' }).firestore();
await check('niega','VENDEDOR se pone role master',            () => updateDoc(doc(V,'users_metadata','vend'), { role:'master' }));
await check('niega','VENDEDOR se cambia módulos',              () => updateDoc(doc(V,'users_metadata','vend'), { 'modulos.dashboard': true }));
await check('niega','VENDEDOR se cambia empresaId',            () => updateDoc(doc(V,'users_metadata','vend'), { empresaId:'acme' }));
await check('niega','VENDEDOR se cambia la comisión',          () => updateDoc(doc(V,'users_metadata','vend'), { commissionConfig:{ x:1 } }));
await check('niega','VENDEDOR se reemplaza con setDoc',        () => setDoc(doc(V,'users_metadata','vend'), { role:'master', email:'v@lacteoca.com', name:'Vend' }));
await check('niega','VENDEDOR borra su perfil',                () => deleteDoc(doc(V,'users_metadata','vend')));
await check('permite','VENDEDOR cambia su nombre (merge)',     () => setDoc(doc(V,'users_metadata','vend'), { name:'Otro' }, { merge:true }));
await check('niega','USUARIO NUEVO se crea como master',       () => setDoc(doc(N,'users_metadata','nuevo'), { role:'master', email:'x@otro.com' }));
await check('niega','USUARIO NUEVO se crea con módulos',       () => setDoc(doc(N,'users_metadata','nuevo'), { name:'x', modulos:{} }));
await check('permite','ANAQUEL recrea su perfil merchandiser', () => setDoc(doc(AQ,'users_metadata','anaq'), { role:'merchandiser', email:'anaquel@lacteoca.com', name:'Equipo de Campo' }));
await check('niega','ANAQUEL se recrea como master',           () => setDoc(doc(AQ,'users_metadata','anaq'), { role:'master', email:'anaquel@lacteoca.com' }));
await check('permite','MÁSTER cambia el rol de otro',          () => updateDoc(doc(M,'users_metadata','vend'), { role:'gerencia' }));
await check('permite','MÁSTER crea un usuario',                () => setDoc(doc(M,'users_metadata','u2'), { role:'vendedor', email:'u2@x.com', name:'U2', active:true, salesGoal:0, username:'u2' }));
await check('permite','MÁSTER borra un usuario',               () => deleteDoc(doc(M,'users_metadata','u2')));

// ── Gestiones de venta y plan semanal (13-oct)
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db,'users_metadata','vend'), { role:'vendedor', email:'v@lacteoca.com', name:'Vend' });
  await setDoc(doc(db,'users_metadata','vend2'), { role:'vendedor', email:'v2@lacteoca.com' });
  await setDoc(doc(db,'gestiones_venta','gotro'), { vendedorId:'vend2', fecha: Timestamp.now() });
});
const V2 = V;   // mismo usuario (rol vuelto a vendedor arriba)
const ahoraTs = Timestamp.now();
await check('permite','VENDEDOR registra su gestión',            () => setDoc(doc(V2,'gestiones_venta','g1'), { vendedorId:'vend', fecha: ahoraTs, objetivo:'prospectar' }));
await check('niega','VENDEDOR registra a nombre de otro',        () => setDoc(doc(V2,'gestiones_venta','g2'), { vendedorId:'vend2', fecha: ahoraTs }));
await check('niega','VENDEDOR registra con fecha futura',        () => setDoc(doc(V2,'gestiones_venta','g3'), { vendedorId:'vend', fecha: Timestamp.fromMillis(Date.now() + 3*86400000) }));
await check('niega','VENDEDOR edita su gestión',                 () => updateDoc(doc(V2,'gestiones_venta','g1'), { objetivo:'pedido' }));
await check('permite','VENDEDOR lista las suyas',                () => getDocs(query(collection(V2,'gestiones_venta'), where('vendedorId','==','vend'))));
await check('niega','VENDEDOR lee la de otro',                   () => getDoc(doc(V2,'gestiones_venta','gotro')));
await check('permite','GERENCIA lee gestiones',                  () => getDocs(collection(G,'gestiones_venta')));
await check('permite','VENDEDOR lee su plan que aún no existe',  () => getDoc(doc(V2,'planes_venta','vend_2026-10-12')));
await check('permite','VENDEDOR guarda su plan',                 () => setDoc(doc(V2,'planes_venta','vend_2026-10-12'), { vendedorId:'vend', semana:'2026-10-12', items:[] }));
await check('niega','VENDEDOR guarda el plan de otro',           () => setDoc(doc(V2,'planes_venta','vend2_2026-10-12'), { vendedorId:'vend', items:[] }));
await check('permite','GERENCIA lee planes',                     () => getDocs(collection(G,'planes_venta')));

// ── Inventario de Caracas (12-nov): administración ajusta como el máster; el
//    historial de movimientos solo lo corrige o borra el máster.
await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db,'users_metadata','adm'),  { role:'administrador', email:'a@lacteoca.com' });
  await setDoc(doc(db,'users_metadata','vend'), { role:'vendedor', email:'v@lacteoca.com', name:'Vend' });
  await setDoc(doc(db,'inventario_comercial','vivo'),    { unidades: 24, lote:'L1' });
  await setDoc(doc(db,'inventario_comercial','cerrado'), { unidades: 0,  lote:'L2' });
  await setDoc(doc(db,'inventario_comercial','cerrado2'),{ unidades: 0,  lote:'L3' });
  await setDoc(doc(db,'inventario_movimientos','m1'), { tipo:'picking', cantidad:-12, lote:'L1' });
  await setDoc(doc(db,'inventario_movimientos','m2'), { tipo:'correccion', cantidad:5, lote:'L1' });
  await setDoc(doc(db,'pickings','p1'), { cantidad:12 });
  await setDoc(doc(db,'ajustes_solicitudes','s1'), { estado:'pendiente' });
});
const AD = env.authenticatedContext('adm', { email:'a@lacteoca.com' }).firestore();
await check('permite','ADMINISTRACIÓN ajusta un lote vivo',         () => updateDoc(doc(AD,'inventario_comercial','vivo'), { unidades: 30 }));
await check('permite','ADMINISTRACIÓN reabre un lote cerrado',      () => updateDoc(doc(AD,'inventario_comercial','cerrado'), { unidades: 6 }));
await check('permite','ADMINISTRACIÓN crea una partida',            () => addDoc(collection(AD,'inventario_comercial'), { unidades: 3 }));
await check('permite','ADMINISTRACIÓN escribe en el libro',         () => addDoc(collection(AD,'inventario_movimientos'), { tipo:'picking', cantidad:-1 }));
await check('permite','ADMINISTRACIÓN registra un picking',         () => addDoc(collection(AD,'pickings'), { cantidad:1 }));
await check('permite','ADMINISTRACIÓN resuelve una solicitud',      () => updateDoc(doc(AD,'ajustes_solicitudes','s1'), { estado:'resuelto' }));
await check('niega','ADMINISTRACIÓN corrige el historial',          () => updateDoc(doc(AD,'inventario_movimientos','m2'), { cantidad: 4 }));
await check('niega','ADMINISTRACIÓN borra del historial',           () => deleteDoc(doc(AD,'inventario_movimientos','m2')));
await check('niega','ADMINISTRACIÓN borra un picking',              () => deleteDoc(doc(AD,'pickings','p1')));
await check('niega','VENDEDOR reabre un lote cerrado',              () => updateDoc(doc(V,'inventario_comercial','cerrado2'), { unidades: 1 }));
await check('niega','VENDEDOR corrige el historial',                () => updateDoc(doc(V,'inventario_movimientos','m2'), { cantidad: 4 }));
await check('permite','MÁSTER corrige el historial',                () => updateDoc(doc(M,'inventario_movimientos','m2'), { cantidad: 4 }));
await check('permite','MÁSTER borra del historial',                 () => deleteDoc(doc(M,'inventario_movimientos','m1')));
await check('permite','MÁSTER borra un picking',                    () => deleteDoc(doc(M,'pickings','p1')));

// Comandos de GK (conciliar con Zoho): nadie los crea desde la app; leen máster y administración.
await env.withSecurityRulesDisabled(async (c) => {
  await setDoc(doc(c.firestore(),'gk_comandos','c1'), { accion:'conciliarZoho', estado:'listo' });
});
await check('niega','MÁSTER crea un comando desde la app',        () => setDoc(doc(M,'gk_comandos','c2'), { accion:'conciliarZoho' }));
await check('niega','ADMINISTRACIÓN crea un comando desde la app', () => setDoc(doc(AD,'gk_comandos','c3'), { accion:'conciliarZoho' }));
await check('permite','MÁSTER lee un comando',                     () => getDoc(doc(M,'gk_comandos','c1')));
await check('niega','VENDEDOR lee un comando',                     () => getDoc(doc(V,'gk_comandos','c1')));

// Agenda comercial: el vendedor escribe y el revisor designado consulta la misma ruta.
await env.withSecurityRulesDisabled(async c => {
  const db = c.firestore();
  await setDoc(doc(db,'users_metadata','agenda-luis'), { role:'vendedor', agendaComercialV2:true, agendaComercialRevisorUid:'ger' });
  await setDoc(doc(db,'users_metadata','agenda-otro'), { role:'gerencia' });
  await setDoc(doc(db,'users_metadata','agenda-inactiva'), { role:'vendedor', agendaComercialV2:false, agendaComercialRevisorUid:'ger' });
});
const ventasAgenda = env.authenticatedContext('agenda-luis').firestore();
const gerenteAjeno = env.authenticatedContext('agenda-otro').firestore();
const inactiva = env.authenticatedContext('agenda-inactiva').firestore();
const visitaAgenda = (db, uid = 'agenda-luis') => doc(db,'users_metadata',uid,'agenda_comercial','visita');
const visita = { clase:'visita', clienteId:'pdv', clienteNombre:'Mercado', zona:'Caracas', tipo:'Venta',
  fecha:'2027-01-04', hora:'09:00', objetivo:'Acordar una reposición', resultado:'', nota:'' };
await check('permite','Agenda · vendedor programa una visita', () => setDoc(visitaAgenda(ventasAgenda), visita));
await check('permite','Agenda · gerencia designada lista la ruta', () => getDocs(collection(G,'users_metadata','agenda-luis','agenda_comercial')));
await check('niega','Agenda · gerencia designada no edita', () => updateDoc(visitaAgenda(G), { objetivo:'Otro' }));
await check('niega','Agenda · gerencia ajena no lee', () => getDoc(visitaAgenda(gerenteAjeno)));
await check('niega','Agenda · cartera ajena no lee', () => getDoc(visitaAgenda(V)));
await check('niega','Agenda · vendedor no activado no escribe', () => setDoc(visitaAgenda(inactiva,'agenda-inactiva'), visita));
await check('permite','Agenda · vendedor registra resultado', () => updateDoc(visitaAgenda(ventasAgenda), { resultado:'Gestión realizada', nota:'Fue atendido' }));
await check('niega','Agenda · visita cerrada no se reprograma', () => updateDoc(visitaAgenda(ventasAgenda), { hora:'10:00' }));
await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(),'users_metadata','agenda-luis'), { agendaComercialV2:false }));
await check('niega','Agenda · al desactivarla se revoca la lectura', () => getDoc(visitaAgenda(G)));

console.log(ok.join('\n'));
if (bad.length) { console.log('\n--- FALLOS ---\n' + bad.join('\n')); process.exitCode = 1; }
else console.log(`\nTodo correcto: ${ok.length}/${ok.length}`);
await env.cleanup();
