FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY src ./src
COPY config ./config
COPY healthcheck.mjs ./healthcheck.mjs
USER node
EXPOSE 44405
CMD ["node", "src/main.ts"]
