# syntax=docker/dockerfile:1
# Frontend Pilotix : build Vite puis service statique par Nginx (≈ 25 Mo, sans Node en production).

FROM node:20-alpine AS build
WORKDIR /app
ENV npm_config_fetch_retries=5 npm_config_fetch_retry_maxtimeout=120000 npm_config_update_notifier=false
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Vide par défaut : l'application appelle /api sur la même origine (relayé par Nginx).
ARG VITE_API_URL=
ENV VITE_API_URL=${VITE_API_URL}
RUN npm run build

FROM nginx:1.27-alpine
ENV API_UPSTREAM=api:8000
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/healthz >/dev/null || exit 1
