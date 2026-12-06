FROM node:24.11.1-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm install --prefix /opt/curriculum --save-exact korean-elementary-learning-map-mcp@0.5.1
COPY agent ./agent
COPY web ./web
COPY curriculum-library/core-ideas.json ./curriculum-library/core-ideas.json
COPY cbi-agent-v1/cbi-agent-v1 ./cbi-agent-v1/cbi-agent-v1
ENV NODE_ENV=production
ENV CBI_PUBLIC_DATA_DIR=/var/data/cbi
ENV CBI_CURRICULUM_MCP_ENTRY=/opt/curriculum/node_modules/korean-elementary-learning-map-mcp/src/cli.mjs
RUN mkdir -p /var/data/cbi && chown -R node:node /var/data
USER node
EXPOSE 10000
ENV PORT=10000
CMD ["node","web/public-server.mjs"]
