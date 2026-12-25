const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { Client } = require('ssh2');
const dotenv = require('dotenv');
const packageJson = require('../package.json');

const projectRoot = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(projectRoot, '.env') });

if (!process.env.UPDATE_SERVER_URL) {
  throw new Error('Az UPDATE_SERVER_URL értékét a kiadási .env fájlban kell beállítani.');
}

const deployEnvPath = path.join(projectRoot, '.env.deploy');
if (!fs.existsSync(deployEnvPath)) {
  throw new Error('Hiányzik a .env.deploy. Másold le a .env.deploy.example fájlt, és állítsd be a szerverkapcsolatot.');
}
const deployConfig = {
  ...dotenv.parse(fs.readFileSync(deployEnvPath)),
  ...process.env,
};

const required = [
  'UPDATE_SERVER_URL',
  'UPDATE_SSH_HOST',
  'UPDATE_SSH_USER',
  'UPDATE_SSH_KEY_PATH',
  'UPDATE_SSH_HOST_KEY_SHA256',
  'UPDATE_SSH_REMOTE_PATH',
];
const missing = required.filter((key) => !deployConfig[key]);
if (missing.length) {
  throw new Error(`Hiányzó kiadási beállítás(ok): ${missing.join(', ')}.`);
}

const updateUrl = new URL(deployConfig.UPDATE_SERVER_URL);
if (updateUrl.protocol !== 'https:' || updateUrl.username || updateUrl.password || updateUrl.search || updateUrl.hash) {
  throw new Error('Az UPDATE_SERVER_URL csak hitelesítési adatok nélküli HTTPS URL lehet.');
}

const remoteDirectory = deployConfig.UPDATE_SSH_REMOTE_PATH.replace(/\\/g, '/');
if (remoteDirectory.split('/').includes('..')) {
  throw new Error('Az UPDATE_SSH_REMOTE_PATH nem tartalmazhat .. útvonalrészeket.');
}
const expectedFingerprint = deployConfig.UPDATE_SSH_HOST_KEY_SHA256.replace(/^SHA256:/, '').replace(/=+$/, '');
const actualFingerprint = (hash) =>
  Buffer.from(hash, 'hex').toString('base64').replace(/=+$/, '');

const builderCli = path.join(projectRoot, 'node_modules', 'electron-builder', 'cli.js');
const buildResult = spawnSync(process.execPath, [
  builderCli,
  '--win',
  '--config',
  path.join(projectRoot, 'electron-builder.release.cjs'),
  '--config.win.signAndEditExecutable=false',
  '--publish',
  'never',
], { cwd: projectRoot, env: process.env, stdio: 'inherit' });

if (buildResult.error) throw buildResult.error;
if (buildResult.status !== 0) process.exit(buildResult.status || 1);

const outputDirectory = path.join(projectRoot, packageJson.build.directories.output);
const installerName = `${packageJson.productName} Setup ${packageJson.version}.exe`;
const files = [
  installerName,
  `${installerName}.blockmap`,
  'latest.yml',
].map((name) => {
  const localPath = path.join(outputDirectory, name);
  if (!fs.existsSync(localPath)) throw new Error(`A build nem hozta létre a szükséges fájlt: ${name}`);
  return { name, localPath };
});

const keyPath = path.resolve(projectRoot, deployConfig.UPDATE_SSH_KEY_PATH);
const privateKey = fs.readFileSync(keyPath);
const port = Number(deployConfig.UPDATE_SSH_PORT || 22);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Az UPDATE_SSH_PORT érvénytelen.');
}

function uploadRelease() {
  return new Promise((resolve, reject) => {
    const connection = new Client();
    let completed = false;
    const fail = (error) => {
      if (completed) return;
      completed = true;
      connection.end();
      reject(error);
    };

    connection.on('error', fail);
    connection.on('ready', () => {
      connection.sftp((sftpError, sftp) => {
        if (sftpError) return fail(sftpError);

        const uploadNext = (index) => {
          if (index >= files.length) {
            completed = true;
            connection.end();
            resolve();
            return;
          }
          const file = files[index];
          const remotePath = path.posix.join(remoteDirectory, file.name);
          sftp.fastPut(file.localPath, remotePath, (error) => {
            if (error) return fail(error);
            console.log(`Feltöltve: ${file.name}`);
            uploadNext(index + 1);
          });
        };
        uploadNext(0);
      });
    });
    connection.connect({
      host: deployConfig.UPDATE_SSH_HOST,
      port,
      username: deployConfig.UPDATE_SSH_USER,
      privateKey,
      passphrase: deployConfig.UPDATE_SSH_KEY_PASSPHRASE || undefined,
      hostHash: 'sha256',
      hostVerifier: (hash) => {
        const actual = actualFingerprint(hash);
        if (actual === expectedFingerprint) return true;
        console.error(`A szerver SSH-ujjlenyomata eltér.\n  Beállított: SHA256:${expectedFingerprint}\n  Kapott:     SHA256:${actual}`);
        console.error('Csak akkor írd át a .env.deploy fájlban, ha a szerveren lekérdezett ujjlenyomat megegyezik a kapottal.');
        return false;
      },
      readyTimeout: 20000,
    });
  });
}

uploadRelease()
  .then(() => {
    console.log(`A ${packageJson.version} verzió kiadva: ${updateUrl.toString()}`);
  })
  .catch((error) => {
    console.error('A frissítés kiadása nem sikerült:', error.message);
    process.exitCode = 1;
  });
