// Pegar en una única Action de Auth0 Post Login. Reemplazar los Client ID de
// ejemplo en el editor de Auth0. Los Client ID son identificadores públicos.
const CLIENTES_MCP = new Set([
    "REEMPLAZAR_CLIENT_ID_GK",
    // Agregar el Client ID distinto de GanaderoOS cuando se autorice ese piloto.
]);

exports.onExecutePostLogin = async (event, api) => {
    if (!CLIENTES_MCP.has(event.client.client_id)) return;
    if (event.transaction?.protocol === "oauth2-refresh-token") return;

    const query = event.request?.query;
    if (query?.code_challenge_method !== "S256" ||
        typeof query?.code_challenge !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(query.code_challenge)) {
        api.access.deny("La conexión requiere PKCE S256.");
    }
};
