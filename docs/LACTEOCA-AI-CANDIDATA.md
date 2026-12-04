# Lacteoca AI · Revisión candidata de acceso operativo

Esta revisión de la rama del PR #36 extiende el mismo servicio HTTPS y el mismo complemento de ChatGPT. Las siete consultas del piloto conservan su interfaz. La herramienta anterior de edición directa se retira en esta versión para que toda mutación empresarial del adaptador OAuth pase por un plan confirmado. El servidor de Claude continúa usando sus herramientas originales.

## Acceso a datos

El catálogo contiene contratos para las **88 rutas empresariales o mixtas** identificadas en el inventario de 106. Las otras 18 están reservadas. El número de rutas describe cobertura del código. Los documentos y campos que devuelve cada perfil dependen de la pertenencia comprobada, la proyección y los permisos delegados. La candidata no se ha usado para recorrer los datos de producción. [Inventario con fuentes](LACTEOCA-AI-RUTAS.csv) · [Contratos ejecutables](../functions/handlers/operaciones/catalogo.js)

- `catalogo_empresarial` devuelve los recursos del perfil, con rutas, campos, relaciones, condiciones para históricos y campos de creación y edición. `consultar_empresa` acepta un recurso, una proyección opcional, filtros, ID o cursor y hasta 50 documentos por página. Estas dos herramientas se anuncian como lecturas. El servidor no exige aprobación humana por consulta. Un cursor es opaco, caduca a los cinco minutos y queda ligado al sujeto, cliente, consulta y versión de su punto de continuación.
- La empresa es Lacteoca. Para raíces con `empresaId` el servidor limita la consulta en Firestore. Para colecciones GK históricas exclusivas de Lacteoca hay una lista configurable por raíz. Aun así se descartan los documentos marcados con otra empresa. Para consultar Kroma sin `empresaId`, el administrador selecciona las raíces donde ya aplica la regla histórica de la aplicación. El modo `historicosSinEmpresa` pagina de forma acotada y filtra antes de responder. Puede devolver una página vacía con cursor. El consumo incluye los documentos examinados.
- La lectura de `depots/{id}/stock` valida el almacén padre. La lectura de semanas valida la agenda o, si falta el documento padre histórico, el registro del responsable. Los contratos proyectan mapas y listas de agenda, lotes, recepciones, producción y consumos. Las relaciones devuelven el recurso de destino; seguirlas implica otra consulta autorizada. Fechas Firestore se pueden filtrar con `tipo: "timestamp"`.
- Los recursos de configuración, personal y vigilancia exigen asignación adicional según el recurso. Las notificaciones personales validan el UID de Firebase vinculado por configuración al sujeto Auth0. Los campos empresariales de proveedores conviven con información bancaria en el mismo documento. La proyección solo publica los campos comerciales declarados. Una ampliación del esquema requiere revisión en la rama, sin instalar otro conector.
- En el Simulador se puede leer el escenario y sus metadatos. Para el JSON serializado del modelo se admite una proyección inicial de versión, período, moneda y horizonte. La integración de GK documenta la envoltura del plan, pero su código no define todo el esquema interno del frontend. La lectura completa de hipótesis internas sigue pendiente de cotejo con la revisión accesible de ese repositorio. No se publica el JSON arbitrario.
- Una página tiene un límite de respuesta de 150 KB. Las listas estructuradas se proyectan con límites de 25 a 100 elementos según el campo. El código aplica un catálogo positivo de campos y conserva fuera de la interfaz los campos confidenciales y los formatos históricos desconocidos. El objetivo de lectura integral exige contrastar los campos realmente utilizados con los contratos; contar las rutas por sí solo no acredita paridad campo por campo.

## Operación y recuperación

| Operación de ChatGPT | Comportamiento |
| --- | --- |
| `preparar_cambio` | Valida motivo, clave idempotente UUID y entre 1 y 25 operaciones. Resuelve permisos por sujeto, módulo, acción y colección. Calcula una vista previa con valores anteriores y posteriores y una huella del lote. Una misma clave con contenido distinto se rechaza. |
| `estado_cambio` | Devuelve el estado y la vista autorizada al titular. Permite recuperar el resultado de un envío ambiguo. |
| `aplicar_cambio` | Requiere la aprobación del mismo usuario. Relee las versiones y permisos y escribe todo el lote, su recibo y su estado en una transacción. Un reintento devuelve el recibo existente. |
| `preparar_reversion` | Crea un plan independiente con su propia confirmación. Compara la versión exacta de los documentos con la creación del recibo del commit original. Una edición posterior, incluso a otro campo, bloquea la restauración automática. |

Contratos de mutación implementados:

| Aplicación | Recurso | Acciones |
| --- | --- | --- |
| Simulador | `simulador_escenarios` | Parche de `nombre` y `nota` existentes en escenarios propios activos. Se rechazan el plan base, los archivados y otra empresa. |
| Kroma | `kroma_suppliers` | Alta con nombre comercial y tipos inicialmente vacíos. Edición de nombre comercial. Se respeta el sello de actualización de la aplicación. |
| Genius Keeper | `competitors` | Alta y parche de nombre, marca, peso positivo y categoría directa o indirecta según el formulario original. |

El motor admite lotes mixtos en la misma base. No permite reemplazos, upserts, borrado de campos ni eliminación física. La compensación de un alta conserva el registro con `active: false`. Requiere el scope de eliminación, permiso específico de compensar en ese recurso y la habilitación explícita del flujo de alta recuperable. La primera liberación puede limitarse a UPDATE en el Simulador. Los pagos, movimientos contables, usuarios y comandos con efectos externos quedan fuera de los contratos de escritura. [Formulario de proveedores](../src/Kroma/pages/admin/SuppliersPage.jsx) · [Maestro comercial](../src/Pages/AdminPanel.jsx) · [Planes y transacciones](../functions/handlers/operaciones/planes.js)

## Aprobación desde iPhone

ChatGPT permite confirmar herramientas y recordar una decisión durante la conversación. El servidor recibe la llamada OAuth. Esa llamada no incluye una constancia verificable de que la persona vio y aprobó los valores exactos de este lote. Se mantienen las indicaciones nativas y se verifica la aprobación de negocio en el mismo servicio Cloud Run. [Documentación de modo desarrollador](https://platform.openai.com/docs/guides/developer-mode)

El usuario abre el enlace de la vista previa, revisa el lote y toca **Aprobar** una vez. La sesión SSO de Auth0 se puede reutilizar. ChatGPT aplica el ID aprobado al volver a la conversación. El servidor comprueba el mismo sujeto, el cliente MCP, el contenido, la versión de política, la vigencia y los permisos. La página usa Authorization Code con PKCE S256, state, nonce, cookie segura rotada, POST con CSRF, verificación de origen, CSP y protección contra enmarcado. El retorno OAuth usa `form_post` para evitar que el código viaje en la URL. La prueba aislada usa un emisor simulado con firma real RS256. La experiencia con el tenant real y Safari se comprueba tras la autorización de despliegue.

## Revisión de seguridad y publicación

La configuración predeterminada deja sin módulos ni escrituras nuevos a los perfiles existentes. Configurar los siguientes valores solo en la revisión autorizada:

| Parámetro | Finalidad |
| --- | --- |
| `CHATGPT_MCP_MODULOS` | Objeto por sujeto Auth0, con los módulos autorizados entre `gk`, `kroma` y `simulador`. GanaderoOS puede aportar sus contratos y contexto de finca en una revisión posterior. |
| `CHATGPT_MCP_SUBJECTS` | Intersección con los scopes del token. Mantener lectura actual. Conceder por separado `lacteoca:create`, `lacteoca:update` o `lacteoca:delete` según necesidad. El anterior `simulador:write` por sí solo no habilita cambios. |
| `CHATGPT_MCP_ESCRITURAS` | Objeto sujeto → recurso → acciones permitidas. Por ejemplo, para la primera edición, `{"SUB_AUTORIZADO":{"simulador_escenarios":["actualizar"]}}`. Esta asignación cubre los registros del recurso sujetos al contrato, sin alta individual. |
| `CHATGPT_MCP_APROBACION_CLIENT_ID` | Cliente público Auth0 para código con PKCE sin secreto. Puede reutilizarse un cliente compatible. El cliente confidencial de ChatGPT conserva su configuración. Callback exacto `https://mcp-chatgpt-362565450545.us-central1.run.app/aprobaciones/retorno`. Autorizar el mismo sujeto en ambos flujos. |
| `CHATGPT_MCP_GK_EXCLUSIVAS`, `CHATGPT_MCP_KROMA_HISTORICAS` | Listas por coma de colecciones con procedencia histórica validada. Por defecto vacías. |
| `CHATGPT_MCP_RECURSOS_ESPECIALES`, `CHATGPT_MCP_UIDS` | Asignación por sujeto de recursos mixtos permitidos y de su UID cuando se necesita vincular datos personales. |
| `CHATGPT_MCP_COMPENSAR_ALTAS` | Por defecto desactivado. Habilitar altas solo cuando exista un responsable con permiso de compensación y se autorice esa política. El servidor carece de operación de borrado físico. |

La evidencia y los metadatos temporales usan documentos exclusivos en `authenticators/lacteoca_operaciones/authenticators`. Este nombre ya está reservado a cualquier profundidad por el MCP de Claude desplegado, incluidas las consultas de grupo. La autenticación Firebase de las apps usa la rama distinta `users_metadata/{uid}/authenticators`. El servicio guarda valores comerciales modificados, sujeto, motivo, huella y aprobación. Los metadatos de control no se exponen en las consultas. Los recibos quedan bajo IAM de la base y respaldan la reversión individual. La validez de cinco minutos de planes, cursores y sesiones se comprueba en servidor. El vencimiento no borra físicamente los documentos. Revisar tamaño y conservación antes de habilitar purgas o crecimiento sostenido.

Los límites mensuales de las herramientas nuevas son 1.000 llamadas y 15.000 unidades de reserva compartidas por el servicio. El contador se actualiza transaccionalmente. Para 1.000 solicitudes de un segundo a 1 vCPU y 0,5 GiB, unas 20.000 lecturas, 5.000 escrituras adicionales y bajo volumen de transferencia, el orden estimado del total mensual de esta fase es **USD 0,20–0,35** incluidas las dos compilaciones del piloto y almacenamiento de tres imágenes pequeñas. El build local no consume minutos de Cloud Build. Esta previsión depende de precios, región de Firestore, cuotas compartidas, tamaño y tiempos reales. El contador no limita peticiones HTTP anónimas ni las siete herramientas anteriores. Mantener mínimo cero, máximo tres, escaneo automático deshabilitado y vigilar el total antes de ampliar tráfico.

Para desplegar se requiere aprobar el SHA, digest, perfil y la configuración Auth0. El flujo federado propuesto comprueba el servicio directo ya autorizado, conserva la comprobación de autenticación en la aplicación y crea una revisión sin tráfico normal. Antes de promover, verificar lectura por módulo, denegaciones de token y sujeto, ausencia de eliminación física, confirmación real en web y iPhone, conflicto, edición y restauración con ambos recibos. Ante un fallo de autorización, bloquear tráfico a la candidata y restablecer la comprobación IAM de invocación acordada. El PR y la revisión local no requieren modificar la política de producción ni los conectores de Zoho Books o Claude.
