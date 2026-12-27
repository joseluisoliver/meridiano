FROM php:8.4-fpm-alpine

RUN apk add --no-cache libpq \
    && apk add --no-cache --virtual .build-deps $PHPIZE_DEPS postgresql-dev \
    && docker-php-ext-install -j"$(nproc)" pdo_pgsql opcache \
    && apk del .build-deps \
    && mv "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"

COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer
WORKDIR /srv/meridiano
COPY backend/composer.json backend/composer.lock ./
RUN COMPOSER_ALLOW_SUPERUSER=1 composer install \
    --no-dev --no-interaction --no-progress --prefer-dist --no-scripts --no-autoloader
COPY backend/ ./
RUN COMPOSER_ALLOW_SUPERUSER=1 composer dump-autoload --no-dev --no-scripts --classmap-authoritative \
    && mkdir -p bootstrap/cache storage/framework/cache/data storage/framework/sessions storage/framework/views storage/logs \
    && chown -R www-data:www-data bootstrap/cache storage
COPY deploy/php.ini /usr/local/etc/php/conf.d/meridiano.ini
COPY deploy/api-entrypoint.sh /usr/local/bin/meridiano-entrypoint
RUN chmod 0755 /usr/local/bin/meridiano-entrypoint

USER www-data
EXPOSE 9000
ENTRYPOINT ["/usr/local/bin/meridiano-entrypoint"]
CMD ["php-fpm", "-F"]
