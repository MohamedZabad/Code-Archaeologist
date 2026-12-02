FROM node:22-slim
# git is required: the analysis clones repositories and runs git log and git blame.
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
ENV NODE_ENV=production PORT=10000
EXPOSE 10000
USER node
CMD ["node", "server/dist/index.js"]
