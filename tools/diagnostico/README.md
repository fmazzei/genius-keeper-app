# Diagnóstico de Cloud Run

El job de diagnóstico usa credenciales WIF directas y una vista del bucket de Logging existente. Su única concesión es el rol personalizado de la vista con `logging.views.access`. La vista contiene las peticiones y stderr de mcp-chatgpt en us-central1. La región del bucket puede ser distinta. El alta comprueba la regla de la rama, el entorno, el filtro guardado, el rol, el principal y las combinaciones permitidas de workflow y entorno.

## Alta inicial

Con una identidad administrativa de GitHub, ejecutar `python3 tools/entrega/alta-github.py --diagnostico` con gh autenticado. Desde Safari también se puede crear el entorno `lacteoca-mcp-diagnostico` y seleccionar exclusivamente la rama `ops/lacteoca-release` en **Deployment branches and tags → Selected branches and tags**. Los secretos del entorno pueden quedar vacíos.

Desde una sesión administrativa temporal de Google, ejecutar en el commit revisado:

```sh
python3 tools/diagnostico/alta.py --aplicar
```

El script imprime la ubicación efectiva del bucket al finalizar. Puede reanudarse si una operación parcial falla. Ante una política previa distinta, presenta el conflicto antes de habilitar el vínculo federado. El procedimiento no requiere crear claves de cuentas de servicio. La retirada consiste en revocar el vínculo de la vista y restaurar exclusivamente la condición CEL de entrega preservada en confianza.py, comprobando antes que no existan otros cambios concurrentes.

## Consultas

En un checkout actualizado de ops/lacteoca-release, el operador genera una solicitud con un intervalo UTC de hasta 15 minutos y un destinatario efímero. El siguiente ejemplo usa datos de tiempo ilustrativos.

```sh
python3 tools/diagnostico/solicitar.py 2026-01-01T00:00:00Z 2026-01-01T00:03:00Z --ubicacion global --tipo mcp --privado /tmp/lacteoca-informe-unico
git add .github/lacteoca-mcp-diagnostico.json
git commit -m "Solicitar un diagnóstico acotado"
git push origin HEAD:refs/heads/ops/lacteoca-release
```

El tipo `mcp` cuenta peticiones a /mcp y motivos de rechazo. El tipo `servicio` incluye todos los códigos HTTP y cuenta el resto de stderr sin reproducir su contenido. La API recibe una máscara de campos. Una entrada inesperada, un recurso accesible fuera de la vista o más de 20 páginas abortan el informe. Los motivos de rechazo pueden estar sujetos a muestreo.

GitHub conserva durante un día el agregado cifrado para el certificado de la solicitud. La clave privada queda fuera del checkout, en el directorio de modo 0700 del operador. Descargar el artefacto de la ejecución exacta y descifrarlo en ese directorio privado. Borrar la clave efímera y el material local cuando finalice el incidente.

```sh
gh run download RUN_ID --name informe-cifrado --dir /tmp/lacteoca-informe-unico
cd /tmp/lacteoca-informe-unico
openssl cms -decrypt -binary -inform DER -in informe.cms -recip cert.pem -inkey key.pem
```

La configuración no programa ejecuciones periódicas, duplica la ingesta ni amplía la retención de Logging. Las consultas usan entradas existentes. Los resultados describen sólo lo observado por Cloud Run. Los intercambios de código entre el cliente OAuth y Auth0 requieren evidencia del proveedor.
