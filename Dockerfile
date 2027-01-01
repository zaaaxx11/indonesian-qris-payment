FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
RUN mkdir -p /data && chown node:node /data
USER node
ENV DATABASE_PATH=/data/qris-gateway.db PORT=8787 HOST=0.0.0.0
EXPOSE 8787
CMD ["node", "src/server.ts"]
