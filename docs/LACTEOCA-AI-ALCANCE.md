# Lacteoca AI · Alcance operativo y permisos

## Objetivo y piloto

ChatGPT Business será la entrada para consultar, extraer, crear, editar, corregir, eliminar y ejecutar procesos autorizados en Genius Keeper, Kroma, GanaderoOS, Simulador y Zoho Books. Codex gestionará investigación, código, pruebas, correcciones y revisiones de GitHub. Una operación de negocio usa las reglas del sistema que mantiene el dato. Una modificación de aplicación consiste en una revisión de código y emplea una identidad de despliegue distinta al usuario que opera los datos.

La primera demostración se hace con Genius Keeper, Kroma y Simulador. El commit `027be5b77d035d627fa80b280d1e4f9373fe5aa6` añade una edición acotada y conserva las consultas OAuth. Debe demostrarse una lectura y una edición de nombre o nota de un escenario de prueba de Lacteoca desde ChatGPT. Registrar el usuario, el ID de correlación, los campos antes y después y el resultado. La conexión en vivo es un criterio aparte de las pruebas en emulador. Claude permanece disponible durante la transición. [PR #36](https://github.com/fmazzei/genius-keeper-app/pull/36)

## Identidad y alta de herramientas

- Mantener el tenant Auth0 existente, el cliente prerregistrado y la audiencia de Genius Keeper, Kroma y Simulador. Cada herramienta declara los permisos requeridos y el servidor verifica el token, el usuario y el ámbito de datos en cada llamada. Conceder un conjunto de permisos de negocio al usuario evita registrar previamente cada documento. Una herramienta que usa un permiso ya habilitado solo necesita revisión de código, pruebas y una nueva revisión. Un permiso OAuth nuevo exige declararlo en la API y concederlo a los perfiles correspondientes una vez.
- GanaderoOS se incorpora una vez con su repositorio, proyecto, servicio, audiencia y cuenta de ejecución propios. Reutiliza el tenant, la Action de PKCE y el procedimiento de lanzamiento. Zoho Books reutiliza los conectores instalados y sus controles nativos. El alta de una herramienta o una nueva revisión se hace en el complemento interno existente cuando su configuración lo permita. El administrador actualiza el listado de herramientas tras verificar la revisión. [Administración de complementos de ChatGPT](https://help.openai.com/en/articles/11509118-admin-controls-security-and-compliance-for-plugins-and-apps)
- Cloud Run usa facturación por solicitud y cero instancias mínimas. La cuenta que compila publica imágenes en Artifact Registry, la que despliega actualiza el servicio y la que ejecuta accede al dato autorizado. La federación de inventario mantiene su propio alcance. Las altas se hacen por entorno o aplicación, con credenciales temporales y aprobaciones reutilizables. [Automatización de revisiones](LACTEOCA-AI-AUTOMATIZACION.md)
- La aplicación autentica a la persona frente a Auth0. Con IAM de invocación habilitado, Cloud Run también requiere un token de identidad de Google válido para alcanzar el contenedor. El cliente OAuth de ChatGPT aporta un token Auth0 en `Authorization`. Ese token no satisface el control IAM de Cloud Run. Una llamada desde un cliente de prueba puede usar `X-Serverless-Authorization` para Google y preservar `Authorization` para Auth0. Esto permite comprobar las dos capas individualmente. [Autenticación de Cloud Run](https://docs.cloud.google.com/run/docs/authenticating/service-to-service)
- Para una conexión real desde el espacio de trabajo con IAM cerrado, la opción documentada es **Secure MCP Tunnel**. Primero verificar disponibilidad de Tunnel en el espacio y Platform, el tiempo de operación del cliente, su autenticación hacia Cloud Run y la audiencia OAuth resultante. El cliente debe mantenerse activo durante las pruebas. Una URL directa requeriría una decisión expresa de exposición y una revisión del control Auth0 en el perímetro. [Túnel privado](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) · [MCP en ChatGPT Business](https://help.openai.com/es-419/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

## Política de operaciones

| Capacidad | Autorización y control del servidor | Cuándo debe decidir una persona |
| --- | --- | --- |
| Consulta y extracción | Rol de lectura, empresa o finca vinculada al usuario, proyección de campos y límites de volumen. Exportaciones mantienen el mismo ámbito. | Al ampliar datos personales, extractos financieros, alcance histórico o destinatarios externos. |
| Creación | Permiso de alta por módulo. Validar esquema, propietario, referencias, duplicados, versión y motivo cuando corresponda. | Alta de usuarios, credenciales, pagos, documentos emitidos o procesos que tienen efectos externos. |
| Edición y corrección | Permiso de actualización por módulo y lista de campos. Releer en la transacción, conservar copia y registrar el motivo. Usar ajustes o compensaciones cuando el sistema mantiene un libro inmutable. | Cambios de inventario o costo histórico, datos consolidados, períodos cerrados y saldos conciliados. |
| Eliminación | Permiso explícito de eliminación separado. Usar baja lógica donde el sistema la admite. Exigir una previsualización de referencias afectadas y una vía de recuperación comprobada. | Toda eliminación física, cascada, purga, eliminación contable o restauración forzada. |
| Ejecución | Acción tipada por proceso, autorización por usuario, contexto y límites. Anotar la evidencia de cada efecto, incluidas llamadas a otros sistemas. | Publicar, enviar, facturar, pagar, cerrar, sincronizar masivamente, aplicar en producción o compartir fuera de la empresa. |
| Lotes y reversiones | Vista previa determinista, huella de los cambios, límites y registro de resultados. Reversión coteja la versión actual. Para efectos externos, registrar la corrección que el sistema admita. | Lotes con impacto sensible, reversión de un tercero y sobrescritura de cambios concurrentes. |
| Mantenimiento y despliegue | Identidades federadas de GitHub separadas por etapa. Aprobar commit, digest, destino y revisión. Revertir el tráfico a una revisión verificada cuando proceda. | Fusión a `main`, producción, migraciones, acceso público, restauración de copias y cambios de IAM de amplio alcance. |

El servidor debe validar la confirmación de las operaciones críticas, además de la confirmación visible en ChatGPT. La confirmación se vincula al usuario autenticado, la operación, el ámbito, los parámetros, la versión prevista y una caducidad. Un reintento o parámetros distintos no pueden reutilizar una aprobación para otro efecto. En el piloto de edición limitada, la transacción conserva actor, cliente, correlación, motivo y copia previa en `mcp_cambios`. Un fallo antes de auditar el intento impide escribir. Si el registro posterior de Logging falla tras una confirmación de la transacción, la copia y la evidencia de escritura permanecen en Firestore.

Las contraseñas, PIN, hashes, tokens, credenciales de webhook, secretos de empresa y copias completas requieren aislamiento de acceso. Las operaciones de soporte usan consultas redactadas, o los controles nativos del administrador cuando requieren cambiar credenciales. Los perfiles de alto impacto tienen permisos específicos y se revocan al salir de la función o del equipo.

## Genius Keeper, Kroma y Simulador · Conector heredado

La matriz cubre las 16 herramientas heredadas. «Disponible en código» indica una herramienta que ya publica el adaptador OAuth con el permiso correspondiente. La autorización del dato real y la conexión desde ChatGPT se verifican en su propio entorno. [Registro de herramientas y transacciones](../functions/handlers/mcpServer.js) · [Política OAuth](../functions/handlers/mcpChatgptPolicy.js)

| Herramienta | Capacidad y ámbito futuro | Estado o decisión |
| --- | --- | --- |
| `listar_colecciones` | Lectura de raíces publicadas por módulo, con exploración de subcolecciones solo si tienen una política propia. | Disponible en código para raíces permitidas. |
| `esquema_coleccion` | Lectura de campos aprobados y ejemplos redactados. | Disponible en código. |
| `contar` | Agregación con empresa y filtros validados. | Disponible en código. |
| `consultar_coleccion` | Lectura y extracción con proyecciones, filtros y cursores ligados a la colección y empresa. | Disponible en código. |
| `leer_documento` | Lectura proyectada por ruta permitida y pertenencia. | Disponible en código. |
| `listar_usuarios` | Consulta administrativa de identidad mínima, con acceso específico de soporte. | Validar campos autorizados y quién puede ver claims o datos de contacto. |
| `crear_documento` | Alta por colección aprobada y validadores del proceso correspondiente. | Implementar alta por dominio. Evitar duplicados y referencias de otra empresa. |
| `actualizar_documento` | Parches de campos aprobados. El reemplazo íntegro requiere una acción independiente. | Validar reglas de negocio, estados, versiones y efectos asociados. |
| `borrar_documento` | Baja lógica normal y permiso de eliminación física por módulo. | Confirmación previa en borrado físico, revisión de dependencias y copia. |
| `escribir_lote` | Transacción del mismo módulo con vista previa, límites y ámbito del usuario. | Confirmación para escritura masiva, cruces de sistemas o efectos sensibles. |
| `deshacer_cambio` | Reversión autorizada de una operación identificada con verificación de versión. | La restauración forzada exige confirmación específica y revisión de cambios posteriores. |
| `simulador_datos_reales` | Lectura de agregados mensuales para proyecciones. | Disponible en código con las fuentes aprobadas. Saldos y detalle financiero requieren permiso adicional. |
| `simulador_escenarios` | Listado de escenarios y estado de Lacteoca. | Disponible en código. |
| `simulador_escenario_leer` | Lectura del plan con esquema de salida aprobado para proyecciones y notas. | Validar el contenido estructurado para ocultar campos sensibles. |
| `simulador_escenario_guardar` | Creación de escenarios y edición de hipótesis con esquema del plan. | El plan base, su reemplazo y referencias a otro plan requieren decisiones explícitas. |
| `simulador_escenario_archivar` | Baja lógica de escenarios con copia e historial. | El archivo del plan base y la restauración requieren permiso y revisión propios. |

La nueva `simulador_escenario_editar` se añade a esta base. Solo permite nombre y nota para un escenario activo de Lacteoca. Tiene `simulador:write` tanto en Auth0 como en el perfil local, y se verifica con escritor, lector, escenario archivado, plan base y otro propietario. La cuenta de servicio requiere `datastore.databases.get` para transacciones, `datastore.entities.update` para modificar el escenario y `datastore.entities.create` para el respaldo. La condición IAM fija la base `(default)`. Las restricciones de colección y campos están en el servidor y el SDK Admin utiliza IAM. [Permisos por método](https://docs.cloud.google.com/firestore/native/docs/security/iam#required_permissions_for_api_methods)

En el piloto, agregar `simulador:write` una vez a la API y al grant delegado de la aplicación Auth0 existente. Verificar que la primera autorización del editor solicite y reciba ese alcance. El descubrimiento anuncia el alcance si hay un editor configurado, y el reto inicial de la revisión `027be5b` conserva los alcances de lectura. Si ChatGPT solo solicita lectura, comprobar la autorización adicional con consentimiento. Auth0 también documenta `api.transaction.addTargetScope` para proponer un alcance al editor dentro de la misma aplicación y audiencia, sujeto a las políticas de acceso y consentimiento. Validar disponibilidad en Free y la renovación antes de usar esa alternativa. [Autenticación de ChatGPT](https://developers.openai.com/plugins/build/auth) · [API de Post Login](https://auth0.com/docs/actions/reference/post-login/post-login-api-object)

### Procesos comerciales y de planta

| Sistema y área | Operaciones previstas | Validación del negocio o excepción |
| --- | --- | --- |
| GK · Clientes, PDV y cartera | Consultar, exportar, dar de alta, editar, asignar cartera y corregir vínculos. | Usar CARNET de Zoho como vínculo. La fusión y el traspaso revisan tareas relacionadas y efectos históricos. |
| GK · Visitas, pedidos y despachos | Consultar seguimiento, registrar eventos, corregir casos permitidos y operar la entrega. | Respetar lote, permisos del actor, saldo y una sola aplicación de inventario. Autorización para enviar notificaciones externas. |
| GK · Facturación y comisiones | Consultar partidas, armar borradores, emitir, conciliar y revisar comisiones. | Delegar facturación a Zoho y preservar el precio de la cartera. Emitir, anular, pagar o modificar un mes congelado exige confirmación. |
| GK · Inventario comercial y control | Consultar y exportar trazabilidad. Registrar recepción, picking, ajuste y resolución de solicitudes. | La recepción de Caracas tiene efectos sobre despacho, saldo y libro. La corrección del historial tiene permiso distinto al ajuste de stock. |
| Kroma · Maestros de planta | Consultar y gestionar proveedores, materiales, almacenes, recetas y procesos según rol. | Mantener empresa y versiones de receta. La visibilidad de costos depende del rol. |
| Kroma · Operación diaria | Recepción de leche, pasteurización, producción, envasado, calidad y despacho. | Conservar puertas de calidad, kilos, litros, rendimientos, lote, vencimientos y transiciones válidas. |
| Kroma · Inventarios, compras y costos | Consultar existencias, registrar entradas, corregir consumos y administrar compras con validación. | Mantener libro valorado y trazabilidad. Revisar correcciones de producción cerrada, bajas y recálculos históricos. |
| GK y Kroma · Administración | Gestionar catálogos y configuración. Definir un flujo específico para roles, usuarios, credenciales e integraciones. | Los cambios de acceso, empresa, reglas y notificaciones masivas requieren un perfil de administración y confirmación. |
| Simulador · Proyecciones | Pasar de edición de detalles a creación, cambios de hipótesis, comparación, exportación y archivo. | Los datos reales se obtienen de los sistemas fuente. Estudios de escenarios no modifican transacciones comerciales ni de planta. |

Los contratos operativos proceden de la [guía de Kroma y GK](../CLAUDE.md), las [reglas Firestore](../firestore.rules) y los [handlers de negocio](../functions/handlers). Antes de habilitar una operación nueva, validar con el código de la aplicación qué eventos, saldos, estados y llamadas externas acompañan al cambio.

## GanaderoOS · Conector heredado

El inventario de 23 herramientas corresponde al commit `f048e928cfde635957efd64fd13c12688e0a3c88`. Cada operación debe resolver la finca desde el usuario autenticado y aplicar `userId` a lecturas, cambios, referencias e historial. El rol no usa la selección global de finca del conector anterior. [Registro legado](https://github.com/Masparrito/lactokeeper/blob/f048e928cfde635957efd64fd13c12688e0a3c88/functions/mcp/servidor.js) · [Reglas de operaciones](https://github.com/Masparrito/lactokeeper/blob/f048e928cfde635957efd64fd13c12688e0a3c88/functions/mcp/operaciones.js)

| Herramientas heredadas | Capacidad | Límite o decisión |
| --- | --- | --- |
| `cuentas`, `elegir_cuenta` | Listar fincas autorizadas y seleccionar contexto de una operación. | Consultar por vínculo del usuario. Modificar asignaciones de finca usa una operación administrativa. |
| `resumen_finca`, `esquema`, `consultar`, `ficha_animal`, `configuracion_finca`, `informe`, `analizar` | Lectura, proyección, informes y extracción por finca. | Registrar campos permitidos y límites de filtros, períodos y volumen. |
| `historial_cambios` | Lectura del historial redactado del ámbito autorizado. | Los respaldos completos y credenciales quedan protegidos. |
| `registrar_animales`, `actualizar_animales` | Crear y corregir fichas. Operar altas y bajas lógicas. | Respetar ID, sexo y etapas. Revisar venta, muerte, descarte y claves ya utilizadas. |
| `registrar_pesajes`, `registrar_eventos` | Crear y, cuando proceda, actualizar pesajes y eventos. | Mantener unidades, vínculos, prevención de dobles cargas y evento de trazabilidad. |
| `registrar_partos`, `registrar_servicios`, `secado_lactancias` | Ejecutar transiciones de reproducción y lactancia. | Comprobar estado previo, crías, parentesco y eventos vinculados. Confirmar correcciones retroactivas sensibles. |
| `registrar_sanidad`, `registrar_famacha` | Crear registros de sanidad y revisiones. | Conservar dosis, retiro y actor validados; la decisión de tratamiento queda en manos del responsable. |
| `guardar_registros`, `actualizar_configuracion` | Altas y cambios controlados en colecciones y configuración. | Validar esquema, índices únicos y pertenencia. Requiere permiso de administración para configuración. |
| `borrar_registros`, `deshacer_cambio` | Eliminación y reversión con dependencias. | Confirmar cascadas, impedir borrar la historia de un animal sin decisión expresa y cotejar cambios posteriores. |

Los 17 conjuntos de datos que cubre el esquema legado son `animals`, `fathers`, `parturitions`, `weighings`, `bodyWeighings`, `lots`, `origins`, `breedingSeasons`, `sireLots`, `serviceRecords`, `events`, `feedingPlans`, `products`, `healthPlans`, `planActivities`, `healthEvents` y `famachaRevs`. Varias colecciones replican índices únicos en la aplicación. Los validadores compartidos deben aplicarse también desde el MCP. [Esquema del conector](https://github.com/Masparrito/lactokeeper/blob/f048e928cfde635957efd64fd13c12688e0a3c88/functions/mcp/esquema.js)

## Zoho Books · Contabilidad y Reportes

Los dos conectores que ya están instalados exponen **217** y **179** herramientas. El [catálogo de las 396 herramientas](LACTEOCA-AI-ZOHO-CATALOGO.csv) registra cada nombre y su clasificación propuesta. El inventario se obtuvo de los metadatos de herramientas disponibles. Las etiquetas son una política para evaluar futuras concesiones y se deben contrastar con los roles nativos de Zoho y la configuración de cada organización. No se consultaron documentos contables para elaborar esta matriz.

Las lecturas cubren reportes, compras, gastos, créditos, bancos, activos y datos contables disponibles en cada conector. Las mutaciones incluyen altas, actualizaciones, anulaciones, eliminación, aprobaciones, conciliación, cambios por lote, asientos y facturación electrónica. El acceso bancario, la emisión, los reembolsos, los períodos cerrados, la publicación de asientos y los webhooks requieren decisiones explícitas. Una credencial de integración bancaria permanece accesible solo en el flujo administrativo que la necesita. Los movimientos contables se corrigen con los mecanismos válidos del sistema y evidencia del resultado.

## Evidencia y retiro de Claude

Por módulo, comparar las operaciones autorizadas con el legado y probar lectores, editores, usuarios fuera del ámbito, revocación y fallos intermedios. Para operaciones críticas, demostrar vista previa, confirmación y recuperación o acción compensatoria. Registrar la revisión, el digest, el costo observado y las pruebas de ChatGPT web y móvil donde estén disponibles. Retirar el conector correspondiente de Claude cuando las operaciones críticas pasen la validación y se apruebe el cierre de la transición.
