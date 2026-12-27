#!/bin/sh
set -eu

if [ "${1:-}" = php-fpm ]; then
    php artisan migrate --force --no-interaction
    if [ "${DEMO_SEED:-false}" = true ]; then
        php artisan db:seed --force --no-interaction
    fi
fi

exec "$@"
