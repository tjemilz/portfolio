FROM node:24-alpine AS builder

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# NEXT_PUBLIC_* are inlined at build time
ARG NEXT_PUBLIC_API_URL=
ARG NEXT_PUBLIC_MEDIA_URL=/media
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_MEDIA_URL=$NEXT_PUBLIC_MEDIA_URL

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY app ./app
COPY public ./public
COPY proxy.js jsconfig.json next.config.mjs postcss.config.mjs tailwind.config.js ./
RUN npm run build

FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

# Standalone output only ships the traced runtime dependencies
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public

USER node
EXPOSE 3000

CMD ["node", "server.js"]
