<?php
// Másold le config.php néven, és töltsd ki. A config.php nem kerül a gitbe.

// Csak a Discord bot használja. Az app nem kap kulcsot, a tagok Discorddal lépnek be.
define('BOT_API_KEY', 'IDE_EGY_HOSSZU_VELETLEN_KULCS');

// A Discord alkalmazás adatai (Developer Portal > OAuth2)
define('DISCORD_CLIENT_ID', 'A_DISCORD_ALKALMAZAS_AZONOSITOJA');
define('DISCORD_CLIENT_SECRET', 'A_DISCORD_CLIENT_SECRET');

// A mariadb konténer neve a docker hálózaton belül
define('DB_HOST', 'mariadb');
define('DB_PORT', 3306);
define('DB_USER', 'sckk_app');
define('DB_PASS', 'ADATBAZIS_JELSZO');
define('DB_NAME', 'SCKK_APP');
