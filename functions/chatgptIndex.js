// Entrada exclusiva del servicio Cloud Run mcp-chatgpt. Firebase usa index.js.
const express = require("express");
const admin = require("firebase-admin");
const { cargarConfiguracion, crearHandler, auditoriaCloudLogging } = require("./handlers/mcpChatgpt");

const config = cargarConfiguracion(process.env);
const proyecto = process.env.CHATGPT_MCP_PROJECT;
if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(proyecto || "")) throw new Error("Proyecto de auditoría inválido.");
const credencial = admin.credential.applicationDefault();
admin.initializeApp({ projectId: proyecto, credential: credencial });

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "64kb" }));
const handler = crearHandler({ config, registrar: auditoriaCloudLogging(proyecto, credencial) });
app.use((req, res, next) => handler(req, res).catch(next));
app.use((error, req, res, next) => {
    if (res.headersSent) return next(new Error("Error HTTP."));
    const status = [400, 413, 415].includes(error.status) ? error.status : 500;
    return res.set("Cache-Control", "no-store").status(status).json({ error: "solicitud_no_procesada" });
});
app.listen(process.env.PORT || 8080, "0.0.0.0");
