FROM php:8.2-apache

# PDO MySQL driver telepítése
RUN docker-php-ext-install pdo pdo_mysql

# Apache mod_rewrite engedélyezése
RUN a2enmod rewrite

# Munkamappa
WORKDIR /var/www/html
