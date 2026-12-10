# Lacteoca AI · Compilación y despliegue repetibles

El [workflow de revisión privada](../.github/workflows/lacteoca-mcp-release.yml) está preparado para una rama de operación dedicada. Valida el SHA en la rama del PR, ejecuta las pruebas en emuladores aislados y dispone de dos etapas con aprobaciones e identidades distintas. La compilación de `027be5b` puede seguir por Cloud Build APIs Explorer mientras se configura esta delegación. Una publicación en la rama del PR no dispara el workflow de revisiones.

## Aprobaciones e identidades

| Etapa | Qué autoriza el aprobador | Credencial y recurso |
| --- | --- | --- |
| Pruebas | Las pruebas se ejecutan sobre el SHA de la solicitud antes del trabajo de Google Cloud. | Runner estándar, emuladores, sin credenciales de Google Cloud. |
| Compilar | El SHA exacto y la publicación de una imagen en `mcp-chatgpt`. | Federación a `mcp-chatgpt-build`. `roles/artifactregistry.writer` solo en el repositorio de la imagen. Conserva Logs Writer para la vía de Cloud Build ya operativa. La etapa de GitHub no necesita `cloudbuild.builds.create`. |
| Crear revisión privada | El SHA, el digest verificado y el destino `mcp-chatgpt` ya creado. | Federación a la cuenta dedicada `mcp-chatgpt-deploy`. `roles/artifactregistry.reader` solo en el repositorio, permisos limitados de Cloud Run y `roles/iam.serviceAccountUser` solo sobre `mcp-chatgpt`, la cuenta de ejecución. |
| Asignar tráfico | Revisar la nueva revisión y activar el tráfico desde la consola con la identidad operativa existente. | Autorización en Cloud Run para la revisión aprobada. La automatización prepara la revisión sin tráfico. |

El operador de Cloud Run necesita lectura de servicio e IAM y actualización del servicio dedicado. Comprobar `run.services.get`, `run.services.getIamPolicy` y `run.services.update` en el servicio. Para esperar el resultado, añadir solo lectura de la operación (`run.operations.get`) en el proyecto, y `serviceusage.services.use` si el cliente lo requiere. Validar los permisos efectivos antes de ampliar el rol. La cuenta de despliegue carece de `run.services.create`, `run.services.setIamPolicy` y permisos de datos directos. Una cuenta administradora crea el servicio inicial mediante `services.create` con invocación autenticada. El operador usa la misma cuenta de ejecución en las revisiones siguientes. [Permisos Cloud Run](https://docs.cloud.google.com/run/docs/reference/iam/roles) · [Cuenta de ejecución](https://docs.cloud.google.com/run/docs/configuring/services/service-identity)

El uso de runners estándar en el repositorio público no consume cuota de Cloud Build. Los builds federados fijan un máximo de 15 minutos, verifican que el escaneo esté deshabilitado en el repositorio, comprueban tamaño y publican una sola etiqueta por SHA. Mantener el presupuesto aprobado y registrar retención de imágenes. Cualquier nueva suscripción o cambio de exposición requiere autorización expresa. [Facturación de GitHub Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

## Alta única en GitHub y Google Cloud

1. En **GitHub → Settings → Environments** cree `lacteoca-mcp-build` y `lacteoca-mcp-deploy`. En ambos seleccione **Required reviewers**, añada el propietario o un equipo autorizado, restrinja **Deployment branches and tags** a la rama `ops/lacteoca-release` y deshabilite el bypass de las reglas donde el plan lo permita. Si hay otro revisor disponible, active **Prevent self-review**. Restrinja por protección de rama quién puede publicar o modificar el archivo del workflow en esa rama. La protección del entorno debe existir antes de habilitar las credenciales federadas. [Aprobaciones en GitHub](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/review-deployments)
2. En **Google Cloud → IAM y administración → Federación de identidades** cree un grupo `lacteoca-mcp-release`. Mantenga el grupo `lacteoca-codex-inventory` reservado al inventario. Cree dos proveedores OIDC con ID `github-build` y `github-deploy`, emisor `https://token.actions.githubusercontent.com` y audiencia predeterminada. En ambos use `google.subject = assertion.sub` y `attribute.release_stage = assertion.environment`.
3. Aplique esta condición al proveedor `github-build`. En `github-deploy` sustituya únicamente el último literal por `lacteoca-mcp-deploy`. [Federación para GitHub](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines) · [Claims OIDC de GitHub](https://docs.github.com/en/actions/reference/security/oidc)

   ```cel
   assertion.repository_owner_id == '219898578' &&
   assertion.repository_id == '1035550668' &&
   assertion.ref == 'refs/heads/ops/lacteoca-release' &&
   assertion.workflow_ref == 'fmazzei/genius-keeper-app/.github/workflows/lacteoca-mcp-release.yml@refs/heads/ops/lacteoca-release' &&
   assertion.event_name == 'push' &&
   assertion.environment == 'lacteoca-mcp-build'
   ```

4. Vincule `roles/iam.workloadIdentityUser` a cada cuenta, con el principal del grupo filtrado por la etapa correspondiente. Para build, el principal es el siguiente. El de despliegue termina en `/lacteoca-mcp-deploy`.

   ```text
   principalSet://iam.googleapis.com/projects/362565450545/locations/global/workloadIdentityPools/lacteoca-mcp-release/attribute.release_stage/lacteoca-mcp-build
   ```

5. En el entorno GitHub `lacteoca-mcp-build`, declare `LACTEOCA_BUILD_WIF_PROVIDER` con el primer valor. En `lacteoca-mcp-deploy`, declare `LACTEOCA_DEPLOY_WIF_PROVIDER` con el segundo. Estos identificadores no son secretos.

   ```text
   projects/362565450545/locations/global/workloadIdentityPools/lacteoca-mcp-release/providers/github-build
   projects/362565450545/locations/global/workloadIdentityPools/lacteoca-mcp-release/providers/github-deploy
   ```

6. Compruebe en la primera ventana de aceptación que el job sensible queda en espera del aprobador, que otra rama y otro entorno no pueden conseguir el token y que ambos jobs solo alcanzan sus recursos. Comprobar revisión sin tráfico e invocación anónima rechazada. El diseño se repite al incorporar GanaderoOS mediante una sola alta en su proyecto. Las herramientas nuevas dentro de cada aplicación reutilizan la federación y su proceso de aprobación.

## Envío de una revisión

Publique en `ops/lacteoca-release` el workflow revisado y `.github/lacteoca-mcp-release.json` con una acción. Aplique protección sobre esa rama antes de asociarla con Google Cloud. La solicitud de build utiliza el SHA completo aprobado. La solicitud de despliegue incluye el mismo SHA y el digest publicado.

```json
{
  "accion": "compilar",
  "sha": "027be5b77d035d627fa80b280d1e4f9373fe5aa6"
}
```

Para la segunda solicitud cambie `accion` a `desplegar` y añada `digest` con formato `sha256:` y 64 dígitos hexadecimales. El job compara la etiqueta OCI del commit dentro de la imagen, comprueba IAM y actualiza solo `mcp-chatgpt` con cero instancias mínimas. Antes de asignar tráfico, verifique digest, identidad, configuración, arranque y pruebas de acceso. Si se autoriza revertir, dirija tráfico a la última revisión privada verificada y compruebe que los perfiles de usuario aún sean válidos.

La rama de lanzamiento, los entornos y los proveedores federados son recursos de habilitación. El workflow incluido solo se activa cuando cambie el manifiesto en la rama reservada. Las aprobaciones y el permiso efectivo deben verificarse en una ejecución controlada antes de usarlo para revisiones regulares.
