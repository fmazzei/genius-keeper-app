# Entrega de revisiones

La rama protegida `ops/lacteoca-release` contiene el workflow de entrega. La solicitud de cada operación identifica el commit y, para publicar o desplegar, el digest. Los trabajos usan runners independientes y credenciales temporales. Las herramientas administrativas y sus comprobaciones se encuentran en `tools/entrega/`.

Las pruebas se ejecutan con emuladores. El archivo OCI y el recibo de importación se guardan en el bucket regional privado. El ciclo de vida cubre el prefijo `stage/`, incluidos los recibos. El recibo CMS de una carga inicial se recupera del objeto privado `stage/receipts/RUN_ID-INTENTO.cms` desde una sesión administrativa autorizada. El operador lo entrega al script local junto con la imagen y las claves efímeras del destinatario. Las actualizaciones construidas por el runner prescinden de este paso.

El proveedor federado comprueba los identificadores numéricos del repositorio y su propietario, la rama protegida, la ruta del workflow, el evento y el entorno de cada función. Cada cuenta tiene una concesión de impersonación separada. La revisión candidata recibe una etiqueta de prueba con 0 % de tráfico normal. El operador de tráfico exige la revisión exacta, el digest, el resultado de la validación y la aprobación personal en GitHub. Una restauración de tráfico también precisa aprobación.
