// El MCP de Claude desplegado ya bloquea este nombre de colección en cualquier
// segmento, también para collectionGroup. Las credenciales de usuarios viven
// en users_metadata/{uid}/authenticators y nunca se acceden por esta ruta.
function control(db, clase, id) {
    return db.doc("authenticators/lacteoca_operaciones/authenticators/" + clase + "_" + id);
}
module.exports = { control };
