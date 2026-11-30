#!/bin/sh
# Copie la base locale (conteneur « db » de docker-compose.yml) vers Neon, en une seule fois.
#
# Pourquoi : charger les 3 000 prospects directement sur Neon demanderait des centaines de milliers d'allers-retours
# réseau (plusieurs heures). On charge en local (scripts.charger_donnees), puis on copie le résultat.
#
# Usage (depuis la racine du projet) :
#   NEON_URL='postgresql://…@ep-….neon.tech/neondb?sslmode=require' sh deploiement/copier_base.sh
# Utilisez de préférence l'URL directe (sans « -pooler ») pour la restauration.
# ATTENTION : le contenu de la base Neon est remplacé.
set -eu
: "${NEON_URL:?Définissez NEON_URL (URL de connexion Neon, format postgresql://…)}"
CIBLE=$(printf '%s' "$NEON_URL" | sed -e 's#^postgresql+asyncpg://#postgresql://#' -e 's#[?&]channel_binding=[^&]*##')

echo "1/3 Export de la base locale…"
docker compose exec -T db pg_dump -U pilotix -d pilotix -Fc --no-owner --no-acl > pilotix.dump
echo "    $(du -h pilotix.dump | cut -f1) exportés."

echo "2/3 Restauration sur Neon (le contenu existant est remplacé)…"
docker compose exec -T -e CIBLE="$CIBLE" db sh -c 'psql "$CIBLE" -q -c "CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS pg_trgm;"'
docker compose exec -T -e CIBLE="$CIBLE" db sh -c 'pg_restore --no-owner --no-acl --clean --if-exists --single-transaction -d "$CIBLE"' < pilotix.dump

echo "3/3 Contrôle…"
docker compose exec -T -e CIBLE="$CIBLE" db sh -c 'psql "$CIBLE" -At -c "SELECT (SELECT count(*) FROM accounts) || '"' comptes, '"' || (SELECT count(*) FROM users) || '"' utilisateurs, migration '"' || (SELECT version_num FROM alembic_version)"'
rm -f pilotix.dump
echo "Terminé. Lancez ensuite : docker compose -f docker-compose.cloud.yml exec api python -m scripts.preparer_cloud"
