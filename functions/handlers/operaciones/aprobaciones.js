const { control } = require("./control");
const express = require("express");
const { randomBytes, createHash } = require("node:crypto");
const { jwtVerify } = require("jose");
const { exigir } = require("./catalogo");
const { idPlan, vigente } = require("./planes");

const aleatorio = () => randomBytes(32).toString("base64url");
const digest = s => createHash("sha256").update(s).digest("base64url");
const seguro = s => typeof s === "string" && /^[\w-]{43}$/.test(s);
const escapar = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const cookie = "__Host-lacteoca";
const opciones = { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 300000 };
function cookieDe(req) {
    const c = (req.get("cookie") || "").split(/;\s*/).find(v => v.startsWith(cookie + "="))?.slice(cookie.length + 1);
    exigir(seguro(c));
    return c;
}
const estilo = "body{font:17px/1.45 system-ui,sans-serif;color:#17202a;margin:0}main{max-width:42rem;margin:auto;padding:1rem}h1{font-size:1.5rem}li{margin:1rem 0;overflow-wrap:anywhere}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f3f5f7;padding:.6rem}button{font:inherit;width:100%;min-height:48px;color:white;background:#174e42;border:0;border-radius:.45rem}";
const hashEstilo = createHash("sha256").update(estilo).digest("base64");
function pagina(titulo, cuerpo) {
    return '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
        titulo + '</title><style>' + estilo + '</style><main><h1>' + titulo + '</h1>' + cuerpo + '</main></html>';
}
function navegador({ db, config, claves, intercambio = fetch, contexto }) {
    const router = express.Router();
    const origen = new URL(config.resource).origin;
    const callback = origen + "/aprobaciones/retorno";
    const refSesion = c => control(db, "sesion", digest(c));
    const refPlan = id => control(db, "plan", idPlan.parse(id));
    router.use((req, res, next) => {
        res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY",
            "Content-Security-Policy": "default-src 'none'; style-src 'sha256-" + hashEstilo + "'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
            "X-Content-Type-Options": "nosniff" });
        next();
    });
    // Express 4 requiere remitir explícitamente los errores de los handlers async.
    const atender = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
    router.post("/retorno", express.urlencoded({ extended: false, limit: "8kb" }), atender(async (req, res) => {
        const ref = refSesion(cookieDe(req));
        exigir(seguro(req.body?.state) && typeof req.body?.code === "string" && req.body?.code.length < 4096);
        const sesion = await db.runTransaction(async tx => {
            const s = (await tx.get(ref)).data();
            exigir(s?.fase === "login" && s.estado === req.body?.state && s.caduca > Date.now());
            tx.update(ref, { fase: "canje", verificador: null });
            return s;
        });
        const r = await intercambio(new URL("oauth/token", config.issuer), {
            method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
            body: new URLSearchParams({ grant_type: "authorization_code", client_id: config.clienteAprobacion,
                redirect_uri: callback, code: req.body?.code, code_verifier: sesion.verificador }),
        });
        exigir(r.ok);
        const { id_token } = await r.json();
        const { payload } = await jwtVerify(id_token, claves, { issuer: config.issuer, audience: config.clienteAprobacion,
            algorithms: ["RS256"], requiredClaims: ["exp", "iat", "sub", "nonce"], maxTokenAge: 300 });
        exigir(payload.aud === config.clienteAprobacion && payload.nonce === sesion.nonce && config.usuarios.has(payload.sub));
        const rotada = aleatorio();
        await db.runTransaction(async tx => {
            const plan = (await tx.get(refPlan(sesion.id))).data();
            exigir(plan?.titular.sujeto === payload.sub && plan.huella === sesion.huella && plan.estado === "pendiente" && plan.caduca > Date.now());
            vigente(plan, contexto(payload.sub));
            tx.create(refSesion(rotada), { id: sesion.id, sujeto: payload.sub, huella: plan.huella, csrf: aleatorio(), fase: "vista", caduca: plan.caduca });
            tx.update(ref, { fase: "usada" });
        });
        res.cookie(cookie, rotada, opciones).redirect(303, "/aprobaciones/" + sesion.id + "/vista");
    }));
    router.get("/:id/vista", atender(async (req, res) => {
        const sesion = (await refSesion(cookieDe(req)).get()).data();
        exigir(sesion?.fase === "vista" && sesion.id === req.params.id && sesion.caduca > Date.now());
        const plan = (await refPlan(sesion.id).get()).data();
        exigir(plan?.estado === "pendiente" && plan.huella === sesion.huella);
        vigente(plan, contexto(sesion.sujeto));
        const items = plan.operaciones.map(op => '<li><b>' + escapar(op.accion + " " + op.ruta) +
            '</b><p>Antes</p><pre>' + escapar(JSON.stringify(op.antes, null, 2)) + '</pre><p>Después</p><pre>' +
            escapar(JSON.stringify(op.despues, null, 2)) + '</pre></li>').join("");
        res.send(pagina("Revisar cambio de Lacteoca", '<p>' + escapar(plan.motivo) + '</p><ol>' + items +
            '</ol><p>Se registrarán la aprobación y la fecha del cambio.</p><form method="post" action="/aprobaciones/' +
            sesion.id + '"><input type="hidden" name="csrf" value="' + sesion.csrf +
            '"><button type="submit">Aprobar ' + plan.operaciones.length + ' operación(es)</button></form>'));
    }));
    router.post("/:id", express.urlencoded({ extended: false, limit: "1kb" }), atender(async (req, res) => {
        exigir(req.get("origin") === origen && seguro(req.body?.csrf));
        const ref = refSesion(cookieDe(req));
        await db.runTransaction(async tx => {
            const s = (await tx.get(ref)).data();
            exigir(s?.fase === "vista" && s.id === req.params.id && s.csrf === req.body.csrf && s.caduca > Date.now());
            const destino = refPlan(s.id), p = (await tx.get(destino)).data();
            exigir(p?.estado === "pendiente" && p.huella === s.huella && p.caduca > Date.now());
            vigente(p, contexto(s.sujeto));
            tx.update(destino, { estado: "aprobado", aprobacion: { huella: p.huella, sujeto: s.sujeto,
                cliente: config.clienteAprobacion, fecha: new Date().toISOString() } });
            tx.update(ref, { fase: "usada", csrf: null });
        });
        res.clearCookie(cookie, { ...opciones, maxAge: undefined }).send(pagina("Cambio aprobado", "<p>Vuelve a ChatGPT para aplicar el lote.</p>"));
    }));
    router.get("/:id", atender(async (req, res) => {
        const id = idPlan.parse(req.params.id);
        const c = aleatorio(), estado = aleatorio(), nonce = aleatorio(), verificador = aleatorio();
        await db.runTransaction(async tx => {
            const ref = refPlan(id), plan = (await tx.get(ref)).data();
            exigir(plan?.estado === "pendiente" && plan.caduca > Date.now() && (plan.visitas || 0) < 8);
            tx.create(refSesion(c), { id, huella: plan.huella, estado, nonce, verificador, fase: "login", caduca: plan.caduca });
            tx.update(ref, { visitas: (plan.visitas || 0) + 1 });
        });
        const destino = new URL("authorize", config.issuer);
        destino.search = new URLSearchParams({ client_id: config.clienteAprobacion, response_type: "code", response_mode: "form_post", scope: "openid",
            redirect_uri: callback, state: estado, nonce, code_challenge: digest(verificador), code_challenge_method: "S256" });
        res.cookie(cookie, c, { ...opciones, sameSite: "none" }).redirect(303, destino.href);
    }));
    router.use((err, req, res, next) => res.status(403).send(pagina("Aprobación no disponible", "<p>Abre un plan vigente desde ChatGPT.</p>")));
    return router;
}
module.exports = { navegador };
