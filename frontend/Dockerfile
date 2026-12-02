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
# Informations publiques (aucun secret : tout ce qui est VITE_ est lisible par les visiteurs).
ARG VITE_SITE_URL=
ARG VITE_COMPANY_NAME=
ARG VITE_COMPANY_ADDRESS=
ARG VITE_CONTACT_EMAIL=
ARG VITE_DATA_EMAIL=
ARG VITE_COMPANY_NIF=
ARG VITE_COMPANY_STAT=
ARG VITE_COMPANY_RCS=
ARG VITE_HOST_NAME=
ARG VITE_ANALYTICS_SRC=
ARG VITE_ANALYTICS_DOMAIN=
ENV VITE_SITE_URL=${VITE_SITE_URL} VITE_COMPANY_NAME=${VITE_COMPANY_NAME} VITE_COMPANY_ADDRESS=${VITE_COMPANY_ADDRESS} \
    VITE_CONTACT_EMAIL=${VITE_CONTACT_EMAIL} VITE_DATA_EMAIL=${VITE_DATA_EMAIL} VITE_COMPANY_NIF=${VITE_COMPANY_NIF} \
    VITE_COMPANY_STAT=${VITE_COMPANY_STAT} VITE_COMPANY_RCS=${VITE_COMPANY_RCS} VITE_HOST_NAME=${VITE_HOST_NAME} \
    VITE_ANALYTICS_SRC=${VITE_ANALYTICS_SRC} VITE_ANALYTICS_DOMAIN=${VITE_ANALYTICS_DOMAIN}
# Le build échoue si une clé secrète se retrouve dans le site (script postbuild).
RUN npm run build

FROM nginx:1.27-alpine
# ANALYTICS_HOST : hôte de la mesure d'audience autorisé par la CSP (ex. https://plausible.io). Vide = aucun.
ENV API_UPSTREAM=api:8000 ANALYTICS_HOST=
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/healthz >/dev/null || exit 1
