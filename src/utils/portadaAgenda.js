// Solo recuerda si mostrar el acceso en este dispositivo. El resumen vive
// dentro de la sesión y se consulta con los permisos del vendedor.
const CLAVE_PORTADA = 'gk_agenda_acceso_portada';

export function hayAccesoAgenda(almacen) {
    try { return (almacen ?? window.localStorage).getItem(CLAVE_PORTADA) === '1'; }
    catch { return false; }
}

export function recordarAccesoAgenda(fijada, almacen) {
    try {
        const storage = almacen ?? window.localStorage;
        if (fijada === true) storage.setItem(CLAVE_PORTADA, '1');
        else storage.removeItem(CLAVE_PORTADA);
    } catch { /* El acceso local es opcional si el dispositivo bloquea el almacenamiento. */ }
}
