# MCP de Lacteoca para ChatGPT Business

La [decisión del piloto Lacteoca AI](LACTEOCA-AI-PILOTO.md) reúne el plan Auth0 Free, la extensión a GanaderoOS y la matriz de aceptación.

## Decisión

Se incorpora un servidor de recursos OAuth en **Cloud Run**, en `geniuskeeper-36553 / us-central1`, con **Auth0** como emisor administrado y un cliente ChatGPT prerregistrado. La URL prevista es **`https://mcp-chatgpt-362565450545.us-central1.run.app/mcp`**. El número de proyecto procede de la configuración Firebase versionada. Antes de registrar la API, confírmelo en **Google Cloud → IAM y administración → Configuración**. La URL debe coincidir exactamente en Auth0, ChatGPT y Cloud Run.

| Alternativa | Evaluación |
| --- | --- |
| OAuth dentro de la función existente | Mezcla dos políticas de autenticación en una URL que Claude ya interpreta de forma específica y acopla los despliegues. |
| Cloud Run independiente + Auth0 | Separa URL, permisos IAM, identidad, auditoría y revisiones. Reutiliza el SDK, la lógica de consulta y el cálculo del Simulador. Se puede suspender sin interrumpir Claude. |
| Firebase Authentication / Google OAuth como emisor directo | Los ID tokens de Firebase identifican al usuario ante Firebase. La documentación revisada de Google no establece el contrato completo de descubrimiento, emisión para la audiencia MCP y RFC 8707 para esta API privada. Firebase sigue alojando los datos. |
| Gateway o servidor de autorización propio | Agrega componentes y operación. Un gateway de API por sí mismo no administra el consentimiento delegado, PKCE, la renovación ni el registro OAuth de ChatGPT. |

OpenAI admite cliente prerregistrado, CIMD y DCR. El prerregistro restringe la emisión y validación a una aplicación concreta y reduce el área operativa. Auth0 debe anunciar PKCE S256, permitir el indicador `resource` de RFC 8707 y emitir el perfil de access token RFC 9068. La integración no publica un endpoint de registro propio ni acepta clientes registrados libremente. [Autenticación OpenAI](https://developers.openai.com/plugins/build/auth) · [Creación de MCP en ChatGPT](https://developers.openai.com/api/docs/guides/custom-mcp-server) · [Autorización MCP](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) · [Auth0 RFC 8707](https://support.auth0.com/center/s/article/mcp-audience-error-with-auth0) · [Perfiles de token Auth0](https://auth0.com/docs/secure/tokens/access-tokens/access-token-profiles).

```mermaid
sequenceDiagram
    participant C as ChatGPT Business
    participant M as Cloud Run MCP
    participant A as Auth0
    participant L as Cloud Logging
    participant F as Firestore
    C->>M: POST /mcp sin token
    M-->>C: 401 con WWW-Authenticate
    C->>M: GET metadatos RFC 9728
    M-->>C: Recurso, emisor y alcances
    C->>A: Descubrimiento OAuth/OIDC
    C->>A: Authorization Code, resource y PKCE S256
    Note over C,A: Inicio de sesión y retorno al callback exacto de ChatGPT
    C->>A: Intercambio con verificador, cliente prerregistrado y resource
    A-->>C: Access token y refresh token rotatorio
    C->>M: Streamable HTTP con Bearer
    M->>A: JWKS públicas en caché para verificar firma
    M->>M: Validar claims y permisos locales
    M->>L: Registrar intento
    M->>F: Consulta autorizada mediante cuenta de solo lectura
    M->>L: Confirmar resultado antes de responder
    M-->>C: Resultado con campos permitidos
```

## Inventario y matriz de permisos

Claude conserva las 16 herramientas, su URL y `X-API-Key`. Al desplegarse la revisión heredada, la anotación `destructiveHint` también cubre reemplazo, reversión y archivado. `crear_documento` se marca como no destructiva y las siete operaciones de escritura se marcan como no idempotentes. Una escritura puede crear copias o cambios de auditoría adicionales, aunque el estado final de negocio sea igual.

| Herramienta | Acceso ChatGPT v1 | Alcance / contrato |
| --- | --- | --- |
| `listar_colecciones` | Lectura | `lacteoca:read`. Lista estática de raíces aprobadas, sin subcolecciones. |
| `esquema_coleccion` | Lectura | `lacteoca:read`. Muestra solo campos proyectados, con ejemplos de tipos permitidos. |
| `contar` | Lectura | `lacteoca:read`. Agregación sobre raíz, con filtros aprobados. |
| `consultar_coleccion` | Lectura | `lacteoca:read`. Registros proyectados, filtros y orden aprobados, cursor en la misma raíz y empresa. |
| `leer_documento` | Lectura | `lacteoca:read`. Ruta de dos segmentos en raíz aprobada y máscara de campos. |
| `listar_usuarios` | Bloqueada | Firebase Auth contiene identidad y claims privados. Cloud Run carece de permisos de Firebase Auth. |
| `crear_documento` | Bloqueada | Creación, incluso con ID explícito. |
| `actualizar_documento` | Bloqueada | Combinación y reemplazo. |
| `borrar_documento` | Bloqueada | Eliminación. |
| `escribir_lote` | Bloqueada | Transacciones hasta 100 escrituras en Claude. |
| `deshacer_cambio` | Bloqueada | Reversión simple o forzada. |
| `simulador_datos_reales` | Lectura | `simulador:read` más `lacteoca:read`. Totales mensuales de ventas, cobros, leche, producción y compras. |
| `simulador_escenarios` | Lectura | Ambos alcances. ID, tipo y estado de escenarios de Lacteoca, con opción de incluir archivados. |
| `simulador_escenario_leer` | Bloqueada | El plan admite texto JSON arbitrario y notas. Requiere revisar y aprobar un esquema de salida. |
| `simulador_escenario_guardar` | Bloqueada | Creación o reemplazo de plan y escenario. |
| `simulador_escenario_archivar` | Bloqueada | Baja lógica reversible en Claude. |

Las proyecciones iniciales para aprobación del propietario son:

- `facturas_vendedor` de GK. Fecha, fecha de pago, monto, saldo y unidades.
- `kroma_milk_reception` de Lacteoca. Fecha, creación, litros, costo unitario y estado activo.
- `kroma_production_logs` de Lacteoca. Fecha de inicio, litros ingresados, kg producidos y estado activo.

El servicio transmite IDs de documento/escenario para distinguir registros. Los campos proyectados solo devuelven marcas de tiempo, números y booleanos. Las dos consultas Kroma se limitan siempre a `empresaId = lacteoca`, también al resolver un documento o cursor. Los filtros y el orden usan nombres de campo exactos. `collectionGroup`, rutas anidadas, referencias, bitácoras, copias y consultas a colecciones ajenas a la lista se bloquean. El SDK Admin evita las reglas Firestore, por lo que estos controles se ejecutan en el servidor y se complementan con IAM de solo lectura. IAM no restringe la cuenta de ejecución a las tres colecciones. Conserva privilegio de lectura más amplio en Firestore, sin acceso de escritura o administración de Authentication. Para aislar incluso las lecturas internas sería necesario un almacén de datos publicado aparte con su propia cuenta.

La variante ChatGPT del Simulador reutiliza el cálculo y su ventana de hasta 36 meses. Su salida es un resumen para conversación. Omite saldos de bancos, detalle de facturas abiertas, proveedores, clientes y nombres de productos. No ejecuta el acceso a Zoho. El modo de totales consulta solo los campos necesarios y omite la lectura de cuentas por pagar, la configuración de conciliación y el acceso a la caja de Zoho. El cálculo compartido lee fuentes de forma independiente. Una fuente con error aparece con `ok:false`; los totales pueden estar incompletos. La herramienta web y el contrato completo del Simulador por Claude quedan disponibles con su formato actual.

## OAuth, autorización y renovación

1. En **Auth0 Dashboard → Settings → Advanced**, active **Resource Parameter Compatibility Profile**. Use el dominio del tenant de forma consistente, con barra final en `MCP_CHATGPT_ISSUER`, por ejemplo `https://tenant.example.auth0.com/`.
2. En **Applications → APIs → Create API**, use la URL MCP exacta como **Identifier**. Seleccione **RS256** y el perfil **IETF JWT Profile / RFC 9068**. En **Permissions**, cree `lacteoca:read` y `simulador:read`. Habilite **Allow Offline Access** para renovación. Establezca **Token Expiration** y **Token Expiration For Browser Flows** en **300 s**. El servidor rechaza tokens cuyo intervalo de validez supera 600 s.
3. En **Applications → Applications**, cree una **Regular Web Application** exclusiva para ChatGPT. En **Advanced Settings → Grant Types**, habilite **Authorization Code** y **Refresh Token**. Desactive **Client Credentials**, **Implicit**, **Password** y cualquier otro flujo. Seleccione autenticación de cliente por secreto. El fixture usa `client_secret_post`. Confirme el método en el discovery y la pantalla de ChatGPT durante el piloto. Si Auth0 ofrece políticas de acceso por tipo de cliente, autorice esta aplicación para la API con acceso delegado y limite su conexión de inicio de sesión a cuentas organizacionales aprobadas. Use registro cerrado y MFA de acuerdo con la política corporativa y el plan del tenant.
4. En la misma aplicación, habilite **Refresh Token Rotation** con una expiración finita absoluta y por inactividad. Un punto de partida para el piloto es **30 días absolutos / 7 días de inactividad**, si el plan lo permite. Consulte el registro de Auth0 al validar que ChatGPT recibe y usa el refresh token. Para exigir PKCE en el emisor, aplique la Action de la guía oficial al Client ID de esta aplicación y compruebe S256 en el inicio de sesión. El intercambio por refresh token debe seguir funcionando. [Rotación Auth0](https://auth0.com/docs/secure/tokens/refresh-tokens/configure-refresh-token-rotation) · [Exigir PKCE con Auth0 Actions](https://support.auth0.com/center/s/article/Enforce-PKCE-with-Actions).
5. En **User Management → Users**, aprovisione la persona del piloto. Use el **User ID** exacto de Auth0, que aparece como `sub` en el token, para la lista de permisos del servicio. El servidor exige la intersección del alcance concedido por Auth0 y la autorización local de esa identidad. Los perfiles locales pueden otorgar solo `lacteoca:read` o ambos alcances. Auth0 RBAC puede reducir permisos en el emisor si se configura y valida. El servidor ya impone su lista por identidad.
6. En ChatGPT web, cree la conexión y copie de su pantalla de gestión el **redirect URI exacto** a **Allowed Callback URLs**, sin comodines, antes de enlazar. El formato actual puede contener un identificador por conexión. Mantenga ambos extremos con el mismo emisor y revise la existencia de `S256` en `/.well-known/openid-configuration` o `/.well-known/oauth-authorization-server` del tenant. La pantalla puede exigir volver a guardar la conexión tras autorizar el callback. [Configuración del callback OpenAI](https://developers.openai.com/plugins/build/auth#redirect-url).

Cada solicitud valida firma con el JWKS del emisor fijo, algoritmo, tipo de access token, emisor, audiencia canónica, reloj, sujeto, identificador del token, cliente y alcances. Los metadatos públicos están en `/.well-known/oauth-protected-resource/mcp` y `/.well-known/oauth-protected-resource`. Se responde `401` con challenge ante ausencia o invalidez del Bearer, `403` frente a identidad, alcance o herramienta no autorizados y `400` si la URL contiene una query. El reto de conexión pide ambos alcances de lectura y `offline_access`. La lista de herramientas y el permiso efectivo se derivan del token y del perfil de la persona. El transporte no mantiene sesiones MCP. Se verificó con el SDK fijado en el repositorio, que negocia hasta MCP `2025-11-25`. La interoperabilidad del cliente ChatGPT se valida en el piloto.

**Baja individual.** Bloquee la cuenta en Auth0 y revoque el consentimiento/los refresh tokens de la aplicación. Quite el sujeto de la configuración de Cloud Run. Puede hacerlo en **Cloud Run → mcp-chatgpt → Edit & deploy new revision → Variables & secrets → CHATGPT_MCP_SUBJECTS**, llevando el tráfico a la nueva revisión. Actualice también el secreto de configuración de GitHub para que un despliegue posterior respete la baja. Los access tokens JWT ya emitidos caducan tras el máximo local de diez minutos. El servicio deja de consentirlos cuando la revisión sin el sujeto recibe el tráfico. Para un corte urgente mientras cambia la revisión, active **Require authentication** en el servicio para bloquear el acceso público. Revise al revertir que la revisión elegida no restituya permisos retirados. [Revocar refresh tokens en Auth0](https://auth0.com/docs/secure/tokens/refresh-tokens/revoke-refresh-tokens).

## Auditoría y diagnóstico

- Claude conserva `mcp_auditoria`, `mcp_cambios` y `mcp_rechazos`. `mcp_cambios` contiene copias completas y no se expone en OAuth. Se mantiene la conducta de disponibilidad de esa auditoría heredada. Su revisión sigue siendo prioritaria porque contiene argumentos de herramientas y el acceso heredado puede leer bitácoras.
- Cloud Run escribe el registro `mcp_chatgpt_auditoria` mediante Cloud Logging. Incluye `sujeto`, `cliente`, `emisor`, `herramienta`, `fecha`, `operacion`, `resultado` y `correlacion`, que también se devuelve como `X-Request-ID`. Registra intento y resultado por separado. Un intento sin resultado puede indicar validación de protocolo, cancelación o fallo antes de completar la operación. Los rechazos HTTP se registran con códigos fijos por correlación. Si falla el registro del intento, no se ejecuta la lectura. Si falla el registro del resultado, se omiten los datos de la respuesta. El rol en ejecución solo puede escribir logs. Un administrador de Logging aún puede modificar la retención y la ruta.
- El servicio no registra cabeceras, tokens, argumentos ni errores crudos. Cloud Run genera sus propios logs HTTP y puede incluir la URL original antes del rechazo de la aplicación. Antes de habilitar el acceso, en **Logging → Logs Router**, agregue a los sinks de solicitudes de este servicio una exclusión para queries. Un filtro para el sink predeterminado es `resource.type="cloud_run_revision" AND resource.labels.service_name="mcp-chatgpt" AND log_id("run.googleapis.com/requests") AND httpRequest.requestUrl =~ "[?]"`. Conserve auditoría y rechazos de aplicación. Revise retención, quién puede consultar el log y una alerta para `mcp_oauth_auditoria_fallida`.
- En el código heredado, `GET /estado` pasa a requerir `X-API-Key` y solo informa disponibilidad. Una llamada anónima recibe 404 sin lectura de Firestore. Esta protección llega a producción cuando se apruebe y publique la revisión de la función heredada.

## IAM y secretos por interfaz web

La [segunda revisión y guía de operación](MCP-CHATGPT-OPERACION.md) recomienda para el piloto el rol personalizado condicionado a `(default)` y documenta los pasos web. La cuenta de ejecución necesita `datastore.entities.get`, `datastore.entities.list` y, en una vinculación separada, `roles/logging.logWriter`.

`CLAUDE.md` registra el 403 histórico de Secret Manager para la cuenta de despliegue Firebase. El código y los dos workflows de funciones confirman que `MCP_API_KEY` y `ZOHO_SECRET` se inyectan desde GitHub al archivo de entorno. Esta revisión no consulta IAM actual, no usa esos secretos ni agrega `defineSecret` a las funciones. El secreto de cliente OAuth se copia directamente **de Auth0 a la configuración OAuth de ChatGPT**. Cloud Run valida firmas con claves públicas. Evite pegar secretos o tokens en tickets, chats, URLs o bitácoras.

| Identidad | Permiso mínimo previsto |
| --- | --- |
| `mcp-chatgpt@geniuskeeper-36553.iam.gserviceaccount.com` | Rol de lectura Firestore personalizado y condicionado a `(default)`, más `roles/logging.logWriter` en el proyecto. Sin autenticación Firebase, acceso a Secret Manager ni permisos de modificación Firestore. |
| `mcp-chatgpt-build@geniuskeeper-36553.iam.gserviceaccount.com` | `roles/run.builder` para compilación desde fuente. |
| `mcp-chatgpt-deploy@geniuskeeper-36553.iam.gserviceaccount.com` | `roles/run.sourceDeveloper` para el despliegue y `roles/serviceusage.serviceUsageConsumer`. `roles/iam.serviceAccountUser` en las dos cuentas anteriores, individualmente. Tras crear el servicio, valide la opción de limitar funciones de despliegue al servicio. |
| GitHub Actions vía OIDC | `roles/iam.workloadIdentityUser` exclusivamente en la cuenta de despliegue y para el principal federado del repositorio/workflow aprobado. Sin llaves JSON. |

1. En **Google Cloud → APIs y servicios → Biblioteca**, verifique Cloud Run, Cloud Build, Artifact Registry, Cloud Logging, IAM Service Account Credentials y Security Token Service. Habilite únicamente lo que falte, con aprobación del propietario.
2. En **IAM y administración → Cuentas de servicio**, cree las tres cuentas sin claves. En **IAM**, asigne los roles de proyecto indicados. En la pestaña **Permissions** de cada cuenta de ejecución y build, autorice al desplegador a usarlas. Si la organización aplica restricciones adicionales, conserve sus controles y revise el permiso exacto que indique Cloud Build.
3. En **Workload Identity Federation**, cree un pool y un proveedor OIDC GitHub con issuer `https://token.actions.githubusercontent.com`. Mapee `google.subject = assertion.sub` y `attribute.repository_id = assertion.repository_id`. Limite el proveedor con una condición de atributos con el ID de repositorio, la rama, el workflow y el entorno:

   ```text
   assertion.repository_id == '1035550668' &&
   assertion.ref == 'refs/heads/main' &&
   assertion.workflow_ref == 'fmazzei/genius-keeper-app/.github/workflows/deploy-mcp-chatgpt.yml@refs/heads/main' &&
   assertion.environment == 'mcp-chatgpt-production'
   ```

4. En el pool, use **Grant access → Grant access using Service Account Impersonation** para la cuenta de despliegue y el conjunto `attribute.repository_id/1035550668`. Copie el identificador completo del proveedor del formulario. [Federación para CI/CD](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines) · [Roles de despliegue desde fuente](https://cloud.google.com/run/docs/deploying-source-code) · [Identidad de build](https://cloud.google.com/run/docs/configuring/services/build-service-account).
5. En **GitHub → Settings → Environments**, cree `mcp-chatgpt-production`. Restrinja despliegues a `main` y configure un revisor autorizado, cuando el plan del repositorio lo permita. Agregue estas variables de entorno:

   | Variable | Valor |
   | --- | --- |
   | `MCP_CHATGPT_PROJECT_NUMBER` | `362565450545`, previa comprobación en GCP. |
   | `MCP_CHATGPT_ISSUER` | URL HTTPS exacta del emisor Auth0 con barra final. |
   | `MCP_CHATGPT_CLIENT_ID` | Client ID de la aplicación prerregistrada. |
   | `MCP_CHATGPT_WIF_PROVIDER` | Ruta `projects/…/locations/global/workloadIdentityPools/…/providers/…`. |

   En **Environment secrets** cree `MCP_CHATGPT_SUBJECTS`. Contiene identificadores de usuarios y permisos, por ejemplo `{"auth0|ID_DE_EJEMPLO":["lacteoca:read","simulador:read"]}`. El valor `{}` deja el servicio cerrado a todos. La configuración de revisión de Cloud Run es visible para quienes administran ese servicio. El secreto de cliente Auth0 no va en GitHub ni en Cloud Run.

## Despliegue, conexión y reversión

**Piloto antes de fusionar.** Use la [ruta manual de Cloud Build y Cloud Run](MCP-CHATGPT-OPERACION.md#1-ruta-sin-fusión-ni-cambios-a-github-actions). Compila la revisión aprobada y permite desplegar por digest desde la consola. Los pasos que siguen describen la vía GitHub Actions para una etapa posterior con una fusión autorizada.

1. Revise el PR y apruebe explícitamente la publicación. El workflow histórico `firebase-deploy.yml` **despliega Hosting, reglas y funciones con cualquier push a `main`**, incluida una fusión del PR. Coordine esa publicación por separado. Si la aprobación solo cubre Cloud Run, use la ruta manual del piloto. El workflow nuevo de GitHub Actions se ejecuta desde `main`. Abrir este PR y publicar su rama no activa el despliegue.
2. Tras la aprobación y con el workflow en `main`, abra **GitHub → Actions → Llevar MCP ChatGPT a Cloud Run → Run workflow** y elija `main`. Apruebe el job de entorno. El job empaqueta exclusivamente el punto de entrada de Cloud Run y sus módulos, prepara el servicio `mcp-chatgpt` y no ejecuta Firebase CLI. La primera publicación se crea privada en IAM. Actualizaciones posteriores crean una revisión sin dirigir tráfico a ella.
3. En **Google Cloud → Cloud Run → mcp-chatgpt**, compruebe la URL regional determinista, cuenta de ejecución y variables. Para el piloto, seleccione **Security → Allow public access** en este servicio únicamente. Esto permite que ChatGPT alcance los metadatos y presente su Bearer de Auth0. Desde el navegador compruebe que la ruta de metadatos anuncia la URL canónica y que `/mcp` devuelve un reto OAuth ante una solicitud anónima. Revise la exclusión de logs de URLs con query antes de abrir al público. [URLs Cloud Run](https://cloud.google.com/run/docs/triggering/https-request) · [Acceso público Cloud Run](https://cloud.google.com/run/docs/authenticating/public).
4. Como propietario o administrador de ChatGPT Business, abra **Complementos → + → Agregar servidor MCP personalizado**. En la UI heredada, vaya a **Configuración del espacio de trabajo → Aplicaciones → Crear**. Nombre sugerido **Lacteoca AI · GK, Kroma y Simulador**. Ingrese la URL MCP, elija **OAuth**, el registro **prerregistrado / credenciales estáticas** e introduzca Client ID y Client Secret directamente desde Auth0. Use el discovery del emisor. Si la pantalla exige configuración manual, copie `authorization_endpoint` y `token_endpoint` del discovery. Si pide scopes, solicite `lacteoca:read simulador:read offline_access` para el piloto completo. Auth0 puede añadir los scopes OIDC anunciados que solicite ChatGPT. Configure el callback indicado por ChatGPT y enlace la cuenta de piloto. [Conectar servidores MCP personalizados](https://help.openai.com/es-419/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).
5. Antes de publicar al espacio de trabajo, desde una conversación web del piloto ejecute una consulta de una colección autorizada y un resumen mensual sin caja. Compruebe que Claude sigue consultando, que un usuario no autorizado recibe denegación, que la revisión registra la correlación y que una cuenta con solo `lacteoca:read` no ejecuta herramientas del Simulador. Verifique renovación y revocación reales en Auth0. Luego pruebe el complemento ya publicado en la aplicación iPhone del mismo espacio. La ayuda de OpenAI limita a web la configuración de servidores personalizados. La ejecución en iPhone requiere validación separada.
6. Para activar una revisión posterior, abra **Cloud Run → Revisions → Manage traffic** y asigne el 100% cuando tenga la aprobación. Para revertir, asigne el 100% a la última revisión con una política todavía vigente. En el primer despliegue puede desactivar el acceso público y desconectar el complemento desde ChatGPT sin eliminar infraestructura ni datos. La función heredada conserva su política de tráfico independiente.
7. Retirar Claude requiere autorización separada. Identifique primero el Simulador publicado en Claude y cualquier otro caller del endpoint. Valide sus sustitutos y la ventana de reversión, quite el conector en Claude y deshabilite el invocador público **solo** de la función `mcp` cuando el propietario autorice el corte. Después de la ventana, planifique el retiro del secreto de GitHub y de su inyección desde CI. Conserve las tres colecciones de auditoría según la política aplicable.

## Verificación y costos

Pruebas en Node 22 contra emuladores demo aislados de Firestore y Auth. Pasaron seis casos OAuth con el SDK y emisor/JWKS simulado, 67 verificaciones heredadas con el cliente MCP oficial, 48 suites unitarias (incluidas la app y el cálculo del Simulador), 72 verificaciones de reglas de Firestore, la comprobación de módulos generados, el arranque local de la entrada Cloud Run y el build web. La prueba de fechas se ejecutó con la zona horaria Caracas indicada por el repositorio. Se verificaron discovery, prerregistro simulado, S256, renovación y revocación simuladas, validez de tokens, inicialización sin estado, permisos, filtros, cursores, referencias, datos sensibles, trazas sin credenciales y fallo cerrado de auditoría. El proveedor real, IAM, entrega real a Cloud Logging, el despliegue de Actions y ChatGPT web/iPhone requieren el piloto autorizado. Las reglas de Firestore se revisaron en el repositorio y no se modificaron.

| Componente | Estimación |
| --- | --- |
| Auth0 | USD 0/mes para un piloto que encaje en el plan Free vigente y cuyas funciones se confirmen en el tenant. Revise límites, MFA y SSO antes de comprometer producción. |
| Cloud Run | Con cero instancias mínimas, 1 vCPU y 512 MiB. Para 10.000 solicitudes/mes a 1 s facturable por solicitud, aproximadamente 10.000 vCPU-s y 5.000 GiB-s mensuales. El consumo aislado está por debajo de la cuota gratuita publicada si el proyecto aún dispone de ella. Cloud Build, Artifact Registry y tráfico de salida pueden devengar cargos separados. |
| Firestore y Logging | Controlados por documentos e índices leídos y retención de logs. Ejemplo de 100 lecturas por cada una de 10.000 consultas, un millón de lecturas al mes. El Simulador recorre colecciones y puede costar más en función del tamaño. Cloud Logging registra hasta dos entradas por llamada. Revisar cifras de uso y cuota compartida tras el piloto. |

Fuentes de precios. [Auth0](https://auth0.com/pricing) · [Cloud Run](https://cloud.google.com/run/pricing) · [Firestore](https://cloud.google.com/firestore/pricing) · [Cloud Logging](https://cloud.google.com/products/observability/pricing).

La capa de recursos OAuth y auditoría se puede reutilizar en GanaderoOS. Cada servicio necesita audiencia, cliente OAuth, identidad IAM y política de herramientas propios. Un tenant corporativo puede ser común si los permisos y las audiencias quedan aislados. La biblioteca de validación es reutilizable, las colecciones y permisos de negocio pertenecen a cada sistema.

## Archivos revisados y modificados

| Archivo | Motivo |
| --- | --- |
| `functions/handlers/mcpChatgpt.js` | Metadatos RFC 9728, challenge, JWT, correlación y auditoría. |
| `functions/handlers/mcpChatgptPolicy.js` | Autorización por identidad y alcance, proyección y política del Simulador. |
| `functions/chatgptIndex.js` | Entrada de Cloud Run aislada del índice Firebase. |
| `functions/handlers/mcpServer.js` | Reutilización de registro y transporte, aplicación de política de lectura, anotaciones y protección de `/estado`. |
| `functions/handlers/simulador.js` | Variante que lista escenarios de Lacteoca con proyección mínima y limita los datos consultados para los totales. |
| `functions/package.json`, `functions/package-lock.json` | Dependencias explícitas de Express y JOSE. |
| `.github/workflows/deploy-mcp-chatgpt.yml` | Despliegue manual, federado y aislado en Cloud Run. |
| `tests/mcpChatgpt.e2e.test.mjs`, `tests/mcp.e2e.test.mjs` | Pruebas en proyectos demo y verificación del diagnóstico protegido y bitácora heredada. |
| `docs/MCP-CHATGPT.md` | Esta guía de integración y operación. |
| `docs/MCP-CHATGPT-OPERACION.md` | Segunda revisión, pasos web y recuperación gradual de las 16 herramientas. |
| `deploy/mcp-chatgpt/` | Dockerfile, compilación manual con verificación de SHA y plantilla de Action S256 de Auth0. |
| `docs/LACTEOCA-AI-PILOTO.md` | Decisión Auth0 Free, identidad común, revisión de GanaderoOS, costos y aceptación web e iPhone. |
| `tests/mcpAuth0Action.test.cjs` | Pruebas del alcance y comportamiento de la Action S256. |
