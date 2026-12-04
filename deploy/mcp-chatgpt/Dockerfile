FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY functions/package.json functions/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY functions/chatgptIndex.js ./
COPY functions/handlers/mcpChatgpt.js functions/handlers/mcpChatgptPolicy.js functions/handlers/mcpServer.js functions/handlers/simulador.js functions/handlers/zohoApi.js ./handlers/
COPY functions/handlers/generado/simuladorDatos.cjs ./handlers/generado/
COPY functions/handlers/operaciones/ ./handlers/operaciones/
USER node
CMD ["node", "chatgptIndex.js"]
