const assert = require("node:assert/strict");
const { test } = require("node:test");
const { onExecutePostLogin } = require("../deploy/mcp-chatgpt/auth0-post-login.cjs");

const cliente = "REEMPLAZAR_CLIENT_ID_GK";
const queryValida = { code_challenge_method: "S256", code_challenge: "A".repeat(43) };

async function rechazos({ clientId = cliente, protocolo = "oidc-basic-profile", query } = {}) {
    const motivos = [];
    await onExecutePostLogin(
        { client: { client_id: clientId }, transaction: { protocol: protocolo }, request: { query } },
        { access: { deny: motivo => motivos.push(motivo) } },
    );
    return motivos.length;
}

test("la Action exige S256 válido al cliente piloto", async () => {
    assert.equal(await rechazos({ query: queryValida }), 0);
    assert.equal(await rechazos(), 1);
    assert.equal(await rechazos({ query: { ...queryValida, code_challenge_method: "plain" } }), 1);
    assert.equal(await rechazos({ query: { ...queryValida, code_challenge: "corto" } }), 1);
});

test("la Action permite renovación y limita la política al cliente previsto", async () => {
    assert.equal(await rechazos({ protocolo: "oauth2-refresh-token" }), 0);
    assert.equal(await rechazos({ clientId: "otra-aplicacion" }), 0);
});
