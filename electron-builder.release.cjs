const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '.env') });

const updateServerUrl = process.env.UPDATE_SERVER_URL;
if (!updateServerUrl) {
  throw new Error('A release buildhez állítsd be az UPDATE_SERVER_URL értékét a .env fájlban.');
}

const url = new URL(updateServerUrl);
if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
  throw new Error('Az UPDATE_SERVER_URL érvényes HTTPS mappa-URL legyen, hitelesítési adatok és query nélkül.');
}
if (!url.pathname.endsWith('/')) url.pathname += '/';

module.exports = {
  ...require('./package.json').build,
  publish: [{ provider: 'generic', url: url.toString() }],
};
