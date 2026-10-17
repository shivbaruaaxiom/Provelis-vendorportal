# Vendor Portal — Next.js frontend
# Build context: Compass/vendor-portal/frontend/
#   az acr build --registry axiomnexusacr81508 \
#     --image vendor-portal:latest \
#     --build-arg NEXT_PUBLIC_BACKEND_URL=https://provelis.ai/vendor \
#     --file Compass/vendor-portal/frontend/Dockerfile \
#     Compass/vendor-portal/frontend/
FROM node:22-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json* .npmrc* ./
RUN npm ci --no-audit --no-fund
COPY . .
# NEXT_PUBLIC_BACKEND_URL is baked into the client bundle at build time AND read
# server-side; the browser also derives its notifications WebSocket origin from it
# (https→wss). Same-origin routing under the marketing domain:
#   provelis.ai/vendor/api/v1/* → FastAPI (via nginx rewrite, ingress-vendor-api.yaml)
#   provelis.ai/vendor/*        → this Next.js app (basePath=/vendor). No new DNS record needed.
ARG NEXT_PUBLIC_BACKEND_URL="https://provelis.ai/vendor"
ENV NEXT_PUBLIC_BACKEND_URL=$NEXT_PUBLIC_BACKEND_URL
RUN rm -rf .next/cache && npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs && \
    chown -R nextjs:nodejs /app
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
