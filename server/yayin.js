'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const draw = require('../public-draw');
const { appendEvent } = require('./denetim');

const SOURCE_FILES = [
  'bin/dogrula.js',
  'draw-session.js',
  'excel-list.js',
  'ledger.js',
  'public-draw.js',
  'roster.js',
  'server/denetim.js',
  'server/drand.js',
  'server/kanit.js',
  'server/yayin.js',
  'text.js'
];
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function publicFromHex(hex) {
  const raw = Buffer.from(String(hex || '').trim(), 'hex');
  if (raw.length !== 32) throw Error('Yayın açık anahtarı geçersiz.');
  return crypto.createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: 'der', type: 'spki' });
}

function payloadOf(manifest) {
  const files = (manifest.files || []).slice().sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return [manifest.algorithmVersion, manifest.releaseVersion].concat(files.map(file => file.name + ' ' + file.sha256)).join('\n') + '\n';
}

function verifyBuffer(payload, signature, publicKey) {
  return crypto.verify(null, Buffer.from(payload), publicKey, Buffer.from(signature));
}

function fileHashes(root) {
  return SOURCE_FILES.map(name => {
    const full = path.resolve(root, name);
    const base = path.resolve(root);
    if (full !== base && !full.startsWith(base + path.sep)) throw Error('Yayın dosyası klasörün dışında.');
    const bytes = fs.readFileSync(full);
    return { name, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
  });
}

function signedRelease(root) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'yayin.json'), 'utf8'));
  const signature = fs.readFileSync(path.join(root, 'yayin.imza'), 'utf8').trim();
  const publicKey = fs.readFileSync(path.join(root, 'yayin-acik.hex'), 'utf8').trim();
  if (manifest.algorithmVersion !== draw.VERSION) throw Error('İmzalı sürüm çalışan algoritma değil.');
  const release = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
  if (manifest.releaseVersion !== release) throw Error('İmzalı sürüm VERSION dosyasıyla aynı değil.');
  const payload = payloadOf(manifest);
  if (!verifyBuffer(payload, Buffer.from(signature, 'hex'), publicFromHex(publicKey))) throw Error('Yayın imzası doğrulanamadı.');
  const disk = fileHashes(root);
  for (const file of disk) {
    const claimed = (manifest.files || []).find(item => item.name === file.name);
    if (!claimed || claimed.sha256 !== file.sha256) throw Error('Diskteki ' + file.name + ' imzalı sürümle aynı değil.');
  }
  if ((manifest.files || []).length !== disk.length) throw Error('İmzalı dosya listesi eksik.');
  return { manifest, signature, publicKey, payload };
}

function deploymentEvent(identity) {
  return appendEvent([], 'dagitim', {
    algorithmVersion: identity.algorithmVersion,
    releaseVersion: identity.releaseVersion,
    sourceCommit: identity.sourceCommit,
    publicKey: identity.release.publicKey,
    signature: identity.release.signature,
    files: identity.release.manifest.files
  }, Date.now())[0];
}

module.exports = {
  SOURCE_FILES, payloadOf, publicFromHex, verifyBuffer, fileHashes, signedRelease, deploymentEvent
};
