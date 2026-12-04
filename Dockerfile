FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY src ./src
COPY services ./services
COPY config ./config
COPY tools/health ./tools/health
USER node
EXPOSE 44405
CMD ["node", "services/connect/main.ts"]
