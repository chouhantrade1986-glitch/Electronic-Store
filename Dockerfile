# ElectroMart Production Dockerfile — Railway / DigitalOcean / VPS
# Node 22.13+ (or 24 LTS) is required for the stable node:sqlite module.
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4000
COPY backend/package.json ./
RUN npm --prefix backend install --omit=dev --no-audit --no-fund
COPY backend/ ./backend/
EXPOSE 4000
RUN addgroup --system --gid 1001 electromart && \
    adduser --system --uid 1001 electromart
USER electromart
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:4000/api/health', r => { process.exit(r.statusCode === 200 ? 0 : 1); }).on('error', () => process.exit(1));"
CMD ["node", "backend/src/server.js"]
