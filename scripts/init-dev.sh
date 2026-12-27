#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
case "${1:-}" in
    '') demo=false ;;
    --demo) demo=true ;;
    *) printf '%s\n' 'Uso: sh scripts/init-dev.sh [--demo]' >&2; exit 2 ;;
esac

if [ -e .env ]; then
    printf '%s\n' 'Ya existe .env. Conserva sus claves para mantener las sesiones y los datos.'
    exit 0
fi
umask 077
app_key="$(openssl rand -base64 32)"
db_password="$(openssl rand -hex 24)"
db_admin_password="$(openssl rand -hex 24)"
redis_password="$(openssl rand -hex 24)"
set -C
cat > .env <<ENV
MERIDIANO_PORT=8080
MERIDIANO_BIND=127.0.0.1
APP_ENV=local
APP_WORK_TIMEZONE=Europe/Madrid
APP_DEBUG=false
APP_KEY=base64:$app_key
APP_URL=http://localhost:8080
DB_DATABASE=meridiano
DB_USERNAME=meridiano
DB_PASSWORD=$db_password
DB_ADMIN_PASSWORD=$db_admin_password
REDIS_PASSWORD=$redis_password
DEMO_SEED=$demo
SESSION_SECURE_COOKIE=false
ENV
printf '%s\n' 'Configuración local creada.'
