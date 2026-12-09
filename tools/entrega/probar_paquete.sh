#!/usr/bin/env bash
set -euo pipefail
bash tools/entrega/archivo.sh recuperar
d=$(mktemp -d)
trap 'rm -rf -- "$d"' EXIT
tar -xf "$RUNNER_TEMP/imagen.tar" -O fuente.bundle > "$d/fuente.bundle"
git fetch --no-tags origin b9a7705eb1bcba07a6ecc91ebb7209d73d5e182d
git bundle verify "$d/fuente.bundle"
git fetch --quiet --no-tags "$d/fuente.bundle" refs/heads/revision/ensayo-azul-explicito
[[ "$(git rev-parse FETCH_HEAD)" == "$SOURCE_SHA" ]]
mkdir "$d/src" "$d/prod"
git archive "$SOURCE_SHA" | tar -xf - -C "$d/src"
git archive 027be5b77d035d627fa80b280d1e4f9373fe5aa6 functions | tar -xf - -C "$d/prod"
# Las pruebas sólo reciben código y el JDK. Las credenciales del runner quedan fuera.
docker run --rm --cap-drop=ALL --security-opt=no-new-privileges --memory=5g \
  -v "$d/src:/entrada:ro" -v "$d/prod:/produccion:ro" -v "$JAVA_HOME:/opt/java:ro" \
  -e GCLOUD_PROJECT=demo-lacteoca-mcp -e CI=true -e JAVA_HOME=/opt/java \
  node:22-bookworm bash -euc '
    export PATH="/opt/java/bin:$PATH"
    cp -R /entrada /tmp/fuente
    cp -R /produccion /tmp/prod
    cd /tmp/fuente
    npm ci --prefix functions --no-audit --no-fund
    ln -s /tmp/fuente/functions/node_modules /tmp/prod/functions/node_modules
    export MCP_PRODUCCION_COMPARAR=/tmp/prod/functions/package.json
    node --import ./tests/alias.mjs tests/simuladorDatos.test.mjs
    node tests/simuladorApp.test.mjs
    cat > /tmp/emuladores.json <<EOF
{"emulators":{"firestore":{"host":"127.0.0.1","port":18380},"auth":{"host":"127.0.0.1","port":18399},"ui":{"enabled":false}}}
EOF
    npx --yes --package firebase-tools@15.37.0 firebase emulators:exec --only firestore,auth --project demo-lacteoca-mcp --config /tmp/emuladores.json "node --test --test-concurrency=1 tests/mcpChatgpt.e2e.test.mjs tests/mcpEnsayoAzul.test.mjs tests/mcpAuth0Action.test.cjs"
    npx --yes --package firebase-tools@15.37.0 firebase emulators:exec --only firestore,auth --project demo-lacteoca-mcp --config /tmp/emuladores.json "node tests/mcp.e2e.test.mjs"
  '
