#!/bin/sh
# Démarrage du conteneur : migrations puis API (le worker tourne dans le même processus si
# RUN_WORKER_IN_PROCESS=true, cas de l'hébergement gratuit sans worker séparé).
set -e
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  alembic upgrade head
fi
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --proxy-headers --forwarded-allow-ips='*' --workers 1 --timeout-graceful-shutdown 5
