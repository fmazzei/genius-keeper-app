# Revisión del piloto MCP y puesta en marcha desde la web

Revisión del PR #36, 2 de diciembre de 2026. Esta guía permite autorizar la compilación, la publicación de Cloud Run y la apertura del piloto por separado. Las instrucciones presuponen que Lacteoca aprueba cada cambio de infraestructura y el uso de un tenant de Auth0.

## 1. Ruta sin fusión ni cambios a GitHub Actions

**Usar Cloud Build para compilar y Cloud Run para desplegar por digest.** El workflow nuevo del PR usa `workflow_dispatch`, que exige que el archivo exista en la rama predeterminada. Además, el job actual solo se habilita para `main`. Ejecutar ese workflow sobre una rama de trabajo requiere un cambio previo en la rama predeterminada. La vía de abajo mantiene todos los workflows históricos activos con sus disparadores actuales. El PR puede permanecer en borrador. [GitHub Actions manuales](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).

Google documenta en consola la invocación manual con repositorios Cloud Build **de primera generación**. La segunda generación no ofrece esa misma ruta por consola para crear triggers manuales. Use una conexión GitHub de primera generación si el proyecto todavía ofrece esa opción. Si el selector de eventos carece de **Manual invocation**, use la alternativa de APIs Explorer descrita abajo. Permite compilar el SHA exacto por única vez desde el navegador y evita instalar una conexión GitHub de primera generación. Crear un trigger de push o PR introduciría una compilación automática fuera de este plan. [Cloud Build manual](https://cloud.google.com/build/docs/manually-build-code-source-repos?generation=1st-gen) · [Comparación de conexiones](https://cloud.google.com/build/docs/repositories) · [Build por API](https://cloud.google.com/build/docs/running-builds/submit-build-via-cli-api).

El [archivo YAML para copiar en la consola](../deploy/mcp-chatgpt/cloudbuild.yaml) compara el SHA de la revisión recibida por Cloud Build con el SHA completo que apruebe el propietario. Si difiere, termina antes de ejecutar Docker. El Dockerfile incluye el punto de entrada del piloto y sus dependencias. El único resultado publicado por Cloud Build es una imagen de Artifact Registry. La cuenta de compilación carece de privilegios de despliegue y de lectura de datos. El operador despliega después el digest de esa imagen y controla el tráfico en Cloud Run. [Esquema de Cloud Build](https://cloud.google.com/build/docs/build-config-file-schema) · [Desplegar por digest](https://cloud.google.com/artifact-registry/docs/integrate-cloud-run).

## 2. IAM de Firestore y alcance real

Las llamadas de lectura usadas por el piloto requieren `datastore.entities.get` para `batchGet` y **get + list** para consultas y agregaciones. La lista de raíces publicada se construye desde el código. El piloto no abre transacciones Firestore, usa la base `(default)` y escribe su auditoría en Cloud Logging. El rol personalizado propuesto contiene únicamente `datastore.entities.get` y `datastore.entities.list`, con condición por base. La matriz oficial respalda estos permisos. El SDK real debe validarse contra IAM de Google Cloud en el piloto, ya que el emulador no reproduce esa autorización. [Permisos por método](https://cloud.google.com/firestore/native/docs/security/iam?hl=es) · [Condiciones por base](https://cloud.google.com/firestore/native/docs/manage-databases#configure_database_access_permissions).

```cel
resource.name == "projects/geniuskeeper-36553/databases/(default)"
```

| Nivel | Resultado |
| --- | --- |
| Rol personalizado con condición | Acota por operación y base. Descarta los privilegios adicionales del rol predefinido `roles/datastore.viewer`. No restringe a una colección, documento o campo dentro de `(default)`. |
| Política de consultas MCP | Acota colección, empresa, ruta, filtro, cursor y proyección. El Simulador pide campos precisos para sus totales y evita las cuentas por pagar, `settings/appConfig` y las credenciales y API de Zoho. Conserva las variantes históricas de producción y los criterios de exclusión de facturas. |
| Si hay que quitar a la API pública todo acceso directo a Firestore | Un servicio privado de datos puede usar el mismo Firestore y exponer solo operaciones tipadas. La API pública tendría únicamente permiso para invocar ese servicio. Se acota la superficie de acceso si cae el contenedor público. La cuenta del servicio de datos conserva lectura dentro de la base. No implica copiar datos. |
| Si se exige una frontera impuesta por el almacén dentro de la base | Evaluar una identidad Firebase limitada y Firestore REST con Security Rules dedicadas o una base de consultas con un subconjunto materializado. REST autenticado con un ID token Firebase aplica reglas. REST con credenciales Google y Admin SDK usan IAM. Las reglas pueden restringir rutas o documentos, pero no devolver una vista parcial de un documento legible. Esta opción requiere cambios de autenticación, reglas y pruebas independientes. Separar bases introduce sincronización si ambas sirven los mismos registros. [Firestore REST](https://cloud.google.com/firestore/native/docs/use-rest-api). |

Para un piloto de lectura, propongo el rol condicionado y las proyecciones sobre los datos existentes. Si la política corporativa no admite que la cuenta de un contenedor público lea otros documentos de `(default)` en caso de compromiso, mantenga el servicio cerrado hasta implementar una separación aprobada. Compruebe en IAM que la cuenta no reciba roles más amplios por otras vinculaciones. No conceda permisos adicionales para corregir un 403 sin identificar primero el RPC denegado y su recurso. Use una cuenta distinta para el futuro servicio de escrituras.

## 3. Auth0 y ChatGPT

| Requisito | Compatibilidad documentada y prueba pendiente |
| --- | --- |
| Registro | OpenAI admite un cliente prerregistrado. Auth0 ofrece una **Regular Web Application** confidencial. Use un Client ID exclusivo y el secreto en ChatGPT. El fixture valida `client_secret_post` y OpenAI documenta ese método para clientes configurados. Confirme en la pantalla y en el primer enlace real qué método usa ese complemento. [Registro OpenAI](https://developers.openai.com/plugins/build/auth) · [Configuración del cliente](https://developers.openai.com/plugins/build/plugins) |
| Discovery y callback | El MCP publica RFC 9728, que apunta al issuer de Auth0. El discovery del tenant debe anunciar endpoints HTTPS y `S256`. Use el callback exacto que muestre ChatGPT. El callback estable depende de las garantías RFC 9207 del proveedor y de la conexión. [Redirect de OpenAI](https://developers.openai.com/plugins/build/auth#redirect-url) |
| `resource` y `aud` | ChatGPT envía `resource` en la autorización y el intercambio del código. Active **Resource Parameter Compatibility Profile** en Auth0 y use como Identifier la URL MCP completa, con `/mcp` y sin barra final. El JWT debe ser RS256 y RFC 9068, con la audiencia MCP y, si corresponde, el `userinfo` del mismo issuer como audiencia adicional. Un token solo para `userinfo` recibe 401. El fixture prueba ambas solicitudes, pero no comprueba el comportamiento del tenant real. [Auth0 RFC 8707](https://support.auth0.com/center/s/article/mcp-audience-error-with-auth0) · [Perfil RFC 9068](https://auth0.com/docs/secure/tokens/access-tokens/access-token-profiles) |
| PKCE | ChatGPT usa Authorization Code + S256. Auth0 admite PKCE y secreto juntos con un cliente confidencial. Por defecto, un cliente confidencial puede iniciar el flujo sin PKCE. Exija S256 para esta aplicación mediante una Action específica y compruebe el login y la renovación. [Confidencial con PKCE](https://support.auth0.com/center/s/article/combining-pkce-and-a-client-secret-for-auth0-applications) · [Exigir PKCE](https://support.auth0.com/center/s/article/Enforce-PKCE-with-Actions) |
| Renovación y baja | Habilite `offline_access`, el grant **Refresh Token** y su rotación. El fixture simula la renovación y la revocación. En el tenant compruebe que el token renovado conserve audiencia, usuario, cliente y alcance. Revocar el refresh token evita nuevas renovaciones. Para retirar acceso antes de la expiración del JWT, quite el usuario del perfil de Cloud Run y cambie el tráfico a esa revisión o cierre la invocación pública mientras lo hace. [Rotación](https://auth0.com/docs/secure/tokens/refresh-tokens/configure-refresh-token-rotation) · [Revocación](https://auth0.com/docs/secure/tokens/refresh-tokens/revoke-refresh-tokens) |

**Resultado:** la documentación vigente respalda la arquitectura. La prueba de autorización y renovación con Auth0 y ChatGPT reales sigue pendiente.

## 4. Configuración secuencial en la web

### A. Auth0

1. En **Google Cloud → IAM y administración → Configuración**, confirme proyecto `geniuskeeper-36553`, número `362565450545` y URL prevista `https://mcp-chatgpt-362565450545.us-central1.run.app/mcp`. En **Auth0 → Settings → Advanced**, revise el efecto de la opción a nivel de tenant y active **Resource Parameter Compatibility Profile** para el tenant piloto autorizado.
2. En **Applications → APIs → Create API**, registre esa URL como **Identifier**. Configure **RS256**, **IETF JWT Profile (RFC 9068)**, vencimiento **300 s** en los flujos disponibles y **Allow Offline Access**. Agregue `lacteoca:read` y `simulador:read` en **Permissions**. Si usa RBAC, asigne los permisos a las identidades piloto correspondientes. Si su tenant separa acceso delegado por cliente, autorice exclusivamente la aplicación del próximo paso para esta API.
3. En **Applications → Applications → Create Application**, cree **Lacteoca ChatGPT MCP**, tipo **Regular Web Application**. En **Credentials** elija **Client Secret (Post)** para el piloto. En **Settings → Advanced Settings → Grant Types** deje **Authorization Code** y **Refresh Token**. Habilite rotación de refresh token en **Settings** y fije plazos absolutos y de inactividad, por ejemplo 30 y 7 días. Limite las conexiones de login a las del piloto y cree o seleccione una persona en **User Management → Users**. Copie su **User ID**, omitido de los registros públicos.
4. Abra **Actions → Library → Create Action → Build From Scratch → Login / Post Login**. Pegue esta acción de ejemplo y reemplace el marcador por el **Client ID** de la aplicación. El Client ID identifica al cliente y es distinto de su secreto. Use **Deploy** en Auth0 y vincule la Action en **Actions → Triggers → post-login**, luego **Apply**. Esta activación es un cambio de Auth0 y corresponde a la fase autorizada. Compruebe el simulador de Action y el flujo real antes de publicar el complemento.

   ```js
   exports.onExecutePostLogin = async (event, api) => {
     if (event.client.client_id !== 'CLIENT_ID_DE_LA_APLICACION') return;
     if (event.transaction?.protocol === 'oauth2-refresh-token') return;
     const query = event.request?.query;
     if (query?.code_challenge_method !== 'S256' ||
         typeof query?.code_challenge !== 'string' ||
         !/^[A-Za-z0-9_-]{43}$/.test(query.code_challenge)) {
       api.access.deny('La conexión requiere PKCE S256.');
     }
   };
   ```

5. En el navegador abra `https://<dominio-del-tenant>/.well-known/openid-configuration`. Verifique el issuer exacto con barra final, los endpoints y `S256`. En **Allowed Callback URLs** agregue el callback exacto que aparecerá en la fase D. Si Auth0 exige la URL para guardar antes de ese punto, guarde el resto de la configuración y vuelva a ella tras crear el complemento en borrador.

### B. Google Cloud y compilación

1. Use el selector del proyecto para elegir **geniuskeeper-36553**. En **APIs y servicios → Biblioteca**, confirme Cloud Build, Artifact Registry, Cloud Run, Firestore y Cloud Logging. Cada habilitación nueva requiere autorización. En **Artifact Registry → Repositorios → Crear repositorio**, elija **Docker**, **Standard**, **us-central1** y nombre `mcp-chatgpt`.
2. En **IAM y administración → Cuentas de servicio**, cree `mcp-chatgpt-build` y `mcp-chatgpt`, sin claves. En **Artifact Registry → mcp-chatgpt → Permisos**, conceda **Artifact Registry Writer** solo a la cuenta de build y solo en ese repositorio. En **IAM**, conceda **Logs Writer** a ambas cuentas. En **IAM y administración → Roles → Crear rol**, cree **Lectura MCP Firestore** con los dos permisos de la sección 2. En **IAM → Otorgar acceso**, asigne el rol solo a `mcp-chatgpt` y en **Agregar condición → Editor de condiciones** pegue la expresión de la sección 2.
3. Para quien ejecuta el procedimiento, verifique permiso de administrar el trigger de Cloud Build, lanzar builds, crear el servicio Cloud Run y leer la imagen en el repositorio. Los puntos de partida documentados son **Cloud Build Editor**, **Cloud Run Developer**, **Artifact Registry Reader** en el repositorio y **Service Account User** en las dos cuentas que se van a usar. Un administrador con permiso sobre la política del servicio habilita el acceso público más adelante. Las cuentas de servicio no necesitan Owner ni Editor del proyecto. [Cuenta dedicada de Cloud Build](https://cloud.google.com/build/docs/securing-builds/configure-user-specified-service-accounts) · [Permisos de despliegue](https://cloud.google.com/run/docs/deploying).
4. Abra **Cloud Build → Repositories** y verifique una conexión GitHub **1st gen** a `fmazzei/genius-keeper-app`. Si falta, **Connect repository → GitHub**, autorice la app de Google en GitHub solo para ese repositorio y conéctelo. Si el asistente propone crear un trigger de push, omita ese paso. En **Cloud Build → Triggers → Create trigger**, elija **Manual invocation**, el repositorio, la rama literal `feature/chatgpt-mcp-oauth` y la cuenta `mcp-chatgpt-build`. Use la región de la conexión indicada por la interfaz.
5. En **Configuration → Cloud Build configuration file → Inline → Open Editor**, pegue [el YAML de compilación revisado](../deploy/mcp-chatgpt/cloudbuild.yaml). En **Substitution variables** declare `_EXPECTED_COMMIT` con el SHA completo que se aprobó en **GitHub → PR #36 → Commits**. No use el inicial cuando se quiera incluir esta revisión. Si la rama avanza entre la revisión y el build, el trigger debe fallar antes de compilar. Revise que el evento guardado sea **Manual invocation** y que la cuenta del trigger sea la de build.
6. Tras aprobar la compilación, en **Triggers**, pulse **Run** para ese trigger. Verifique en **Cloud Build → History** que el SHA coincide y el estado es **Success**. En **Artifact Registry → mcp-chatgpt → server**, abra la versión etiquetada con el SHA y copie su URL por **digest** `@sha256:…`. La imagen todavía no recibe tráfico.

### Alternativa web para compilar sin trigger

Tras completar B.1 a B.3, si la interfaz de triggers no ofrece la invocación manual, abra [Cloud Build API → projects.locations.builds.create → Try it!](https://cloud.google.com/build/docs/api/reference/rest/v1/projects.locations.builds/create) en el navegador. Use la sesión de Google del operador autorizado. En `parent` ingrese `projects/geniuskeeper-36553/locations/us-central1`, y en `projectId`, si el formulario lo solicita, `geniuskeeper-36553`. Pegue este cuerpo JSON y sustituya **todas** las apariciones de `SHA_COMPLETO_APROBADO` por el mismo SHA público de 40 caracteres. El repositorio debe seguir accesible para Cloud Build. [Formato GitSource](https://cloud.google.com/build/docs/api/reference/rest/v1/projects.builds#GitSource).

```json
{
  "source": {
    "gitSource": {
      "url": "https://github.com/fmazzei/genius-keeper-app.git",
      "revision": "SHA_COMPLETO_APROBADO"
    }
  },
  "serviceAccount": "projects/geniuskeeper-36553/serviceAccounts/mcp-chatgpt-build@geniuskeeper-36553.iam.gserviceaccount.com",
  "options": {"logging": "CLOUD_LOGGING_ONLY"},
  "steps": [{
    "name": "gcr.io/cloud-builders/docker",
    "args": [
      "build", "--platform=linux/amd64",
      "--label", "org.opencontainers.image.revision=SHA_COMPLETO_APROBADO",
      "--file", "deploy/mcp-chatgpt/Dockerfile",
      "--tag", "us-central1-docker.pkg.dev/geniuskeeper-36553/mcp-chatgpt/server:SHA_COMPLETO_APROBADO",
      "."
    ]
  }],
  "images": ["us-central1-docker.pkg.dev/geniuskeeper-36553/mcp-chatgpt/server:SHA_COMPLETO_APROBADO"],
  "timeout": "900s"
}
```

**Execute** inicia una compilación real. Úselo solo tras aprobarla. En **Cloud Build → History** verifique el origen resuelto y el resultado `SUCCESS`. Si el detalle no muestra el SHA, verifique `sourceProvenance.resolvedGitSource.revision` con [builds.get en APIs Explorer](https://cloud.google.com/build/docs/api/reference/rest/v1/projects.locations.builds/get). Use el digest de Artifact Registry solo si coincide con el build y el SHA aprobados. Continúe en C. Si la organización bloquea APIs Explorer o el repositorio deja de ser público, una persona con delegación puede enviar un build equivalente mediante API autorizada o configurar una conexión compatible por separado.

### C. Cloud Run privado y controles

1. En **Cloud Run → Services → Deploy container**, elija la imagen por digest, nombre `mcp-chatgpt`, región `us-central1`, entrada de red **All** y autenticación **Require authentication**. En **Security**, use la cuenta de ejecución `mcp-chatgpt`. Configure 1 vCPU, 512 MiB, 0 instancias mínimas, 3 máximas, concurrencia 16 y timeout 90 s.
2. En **Variables & secrets → Variables**, ingrese `CHATGPT_MCP_PROJECT=geniuskeeper-36553`, `CHATGPT_MCP_RESOURCE` con la URL MCP canónica, `CHATGPT_MCP_ISSUER` con el issuer exacto, `CHATGPT_MCP_CLIENT_ID` con el Client ID y `CHATGPT_MCP_SUBJECTS` con `{}` para el arranque cerrado. Esta configuración de Cloud Run carece de secreto OAuth. Autorice la creación de la revisión y compruebe estado listo, digest, cuenta y URL del servicio.
3. En **Logging → Logs Router**, prepare la [exclusión de logs HTTP con query de este servicio](MCP-CHATGPT.md#auditoría-y-diagnóstico). Verifique el acceso y retención de la bitácora. En **Cloud Run → Edit & deploy new revision**, cargue solo las identidades y alcances que apruebe el propietario, en el formato `{"auth0|ID_EJEMPLO":["lacteoca:read","simulador:read"]}`. Revise la política antes de asignar tráfico. Si hay una revisión anterior, conserve su digest y política para la reversión.
4. Con autorización expresa y después de revisar las condiciones anteriores, en **Cloud Run → servicio mcp-chatgpt → Security**, habilite **Allow public access** solo para ese servicio. Así ChatGPT puede llegar a los metadatos y presentar su token Auth0. Abra en el navegador `/.well-known/oauth-protected-resource/mcp` y verifique resource e issuer. En `/mcp` sin autenticar, verifique el reto 401 sin datos. Si el entorno bloquea invocación pública, cierre el piloto público y evalúe el túnel MCP en una decisión separada.

### D. ChatGPT web y criterios de salida

1. En **Complementos → + → Agregar servidor MCP personalizado**, elija **OAuth**, use la URL de Cloud Run con `/mcp` e ingrese exclusivamente en el formulario el **Client ID y Client Secret** del cliente prerregistrado. Agregue en Auth0 el callback exacto de ChatGPT en **Allowed Callback URLs**. Si el formulario permite scopes, use `lacteoca:read simulador:read offline_access` para la cuenta de piloto. Active discovery antes de considerar anular endpoints a mano.
2. Enlace el complemento como piloto privado. En Auth0 **Monitoring → Logs**, revise el intercambio inicial `seacft`. Haga una consulta autorizada y contraste su correlación en Cloud Logging. Use una cuenta sin permiso de Simulador y una que quede fuera del perfil MCP. Compruebe denegación de escrituras en el piloto. [Códigos de Auth0](https://auth0.com/docs/deploy-monitor/logs/log-event-type-codes)
3. Pasado el vencimiento del token de acceso, repita una consulta. Debe funcionar sin volver a iniciar sesión y aparecer `sertft` con el mismo cliente. Pruebe luego revocación de la autorización de una cuenta piloto que pueda volver a enlazarse. Compruebe nuevo requerimiento de enlace después de caducar el JWT y denegación inmediata tras retirar al sujeto y dirigir tráfico a la nueva política. No utilice URLs, capturas ni registros con códigos o tokens sin ocultar.
4. Una vez aprobado, publique desde la web del workspace de ChatGPT Business y haga la validación en iPhone. Reversión del piloto por **Cloud Run → Security → Require authentication**. Para cambios posteriores, use **Revisions → Manage traffic** y elija una revisión con una lista de autorizaciones todavía vigente. Un retorno a una revisión antigua puede reintroducir altas ya revocadas. Las revisiones de Cloud Run y la función de Claude son independientes.

## 5. Recuperación de las 16 herramientas

La siguiente secuencia amplía el piloto en PR separados. Mantiene los nombres y los casos de negocio existentes. Las colecciones habilitadas, las proyecciones y los roles seguirán definidos por política. La ampliación futura necesita una aprobación por etapa.

| Etapa | Herramientas y permisos propuestos | Condición para habilitar |
| --- | --- | --- |
| 0 · Piloto (7) | `listar_colecciones`, `esquema_coleccion`, `contar`, `consultar_coleccion`, `leer_documento` con `lacteoca:read`. `simulador_datos_reales` y `simulador_escenarios` con `simulador:read`. | Conexión, autorización y renovación reales en ChatGPT. Aprobar cada nueva colección y proyección. Eventual caja requiere una integración Zoho dedicada, de solo lectura y con credenciales aisladas. |
| 1 · Lecturas restantes (9) | `simulador_escenario_leer` con `simulador:plan:read`. `listar_usuarios` con `identidad:read`, reservado a administración aprobada. | Versionar y validar el JSON del plan, validar empresa y redactar notas y campos libres por política. Para usuarios, servicio separado con permiso mínimo para listar, máscara de atributos, paginación y protección de datos personales. No solicitar hashes ni sales. [Permisos Firebase Auth](https://cloud.google.com/identity-platform/docs/access-control). |
| 2 · Escenarios (11) | `simulador_escenario_guardar` con `simulador:escenario:write`. `simulador_escenario_archivar` con `simulador:escenario:archive`. | Esquema, límites y propiedad. Exigir revisión humana para reemplazar un plan o archivar un escenario, versión previa comprobada y reversión probada. Empezar con escenarios de prueba. |
| 3 · Mutaciones básicas (13) | `crear_documento` con `datos:documento:create`. `actualizar_documento` con `datos:documento:update`. | Reglas por colección, empresa y campos editables. Verificar invariantes y delegar en mutaciones del negocio cuando existan. Probar precondiciones, aprobación e idempotencia. Deshabilitar por defecto modificaciones financieras, de nómina, identidad, credenciales e inventario sin una política específica. |
| 4 · Operaciones elevadas (16) | `borrar_documento` con `datos:documento:delete`. `escribir_lote` con `datos:lote:write` más permiso para cada operación. `deshacer_cambio` con `datos:cambio:undo` más permiso actual sobre el recurso. | Baja lógica donde exista la regla. Borrado físico solo en listas y casos autorizados, con doble aprobación y copia recuperable. Validar todos los elementos del lote y aplicarlos en una transacción con límites de cantidad y tamaño. Para reversión, verificar versión actual, propiedad, estado y vínculo con el evento original. Un conflicto se resuelve con una nueva aprobación, sin forzar desde ChatGPT. |

**Controles transversales antes de la primera escritura**

- Separar la API OAuth y el ejecutor privado de escrituras. Permitir al primero invocar operaciones concretas. Al segundo, conceder solo los verbos Firestore que requiera cada fase. Aplicar la intersección entre alcance del token, rol del principal, empresa, recurso y operación al generar la vista previa y al ejecutar.
- Generar una vista previa con diferencias, motivo, versión de origen y expiración breve. Vincular la aprobación a persona, operación, recurso y huella del contenido. Consumir una autorización de un solo uso en el backend. Para alto impacto, requerir que otra persona apruebe y registrar su identidad. La confirmación visual de ChatGPT no satisface este control por sí sola.
- Aplicar mutación, idempotencia, precondiciones de concurrencia, copia previa autorizada y evento de auditoría durable en una transacción. Enviar el evento a Logging mediante una salida reintentable. Si no se pudo confirmar el resultado al cliente tras el commit, el mismo identificador devuelve el resultado registrado y evita una segunda mutación. La bitácora operativa indica antes/después por referencia o huella. La copia previa queda restringida y bajo política de retención.
- Exigir pruebas de repetición y concurrencia, doble aprobación, acceso entre empresas, revocación entre aprobación y ejecución, fallo de auditoría, reversión con conflicto, lotes mixtos y efectos laterales de los procesos de negocio. Revisar la matriz y el contrato de cada herramienta con su responsable. Definir límites de tamaño, frecuencia y alcance, pruebas en emuladores y piloto con datos ficticios antes de habilitar operaciones reales.

## 6. Automatización y responsabilidades

| Trabajo | Responsable |
| --- | --- |
| Preparar Dockerfile, YAML, proyecciones, pruebas en entorno demo, PR y revisión del SHA/digest | Codex puede preparar y verificar el código y actualizar GitHub. |
| Preparar futuras políticas por herramienta, casos de regresión, borradores de acciones y configuración y pruebas aisladas | Codex puede hacerlo en PR separados tras aprobar el alcance funcional. |
| Decidir plan de Auth0, aprobar datos e identidades, consentir permisos, conceder IAM, aceptar o instalar apps y copiar el secreto Auth0 a ChatGPT | Propietario o administrador delegado. La autorización y la entrada de secretos se realizan en las consolas de origen y destino. |
| Crear recursos, compilar, desplegar el digest y abrir el acceso al piloto | Propietario desde la web. Codex podría ejecutar pasos no interactivos después de recibir autorización específica y acceso delegado a GCP. La limpieza y apertura del tráfico quedan bajo la misma autorización. |
| Enlace OAuth, publicación del complemento, prueba web e iPhone, promoción de escrituras y posible retiro de Claude | Propietario o administrador del workspace. Codex puede verificar evidencias sanitizadas y el estado del PR si tiene acceso. |

## 7. Evidencia de esta revisión

Pasaron los seis casos del MCP OAuth y las 67 verificaciones heredadas en emuladores. El caso de Simulador ahora incluye una reposición excluida, un lote con esquema histórico y una configuración GK que el piloto no debe consultar. Se validaron la sintaxis YAML, el contexto del Dockerfile y el control de SHA con Docker simulado. Quedan pendientes la compilación de la imagen con Cloud Build, la comprobación de IAM real y el enlace y la renovación en Auth0 y ChatGPT. El entorno de revisión no permitió usar el daemon Docker local.
