'use strict';
const dns = require('dns');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { execFileSync, execSync } = require('child_process');
const { signedRelease } = require('../server/yayin');

dns.setDefaultResultOrder('ipv4first');

function value(name) {
  const index = process.argv.indexOf(name);
  return index > 0 ? process.argv[index + 1] : '';
}

function sameFiles(left, right) {
  const a = left.map(file => file.name + ' ' + file.sha256).sort().join('\n');
  const b = right.map(file => file.name + ' ' + file.sha256).sort().join('\n');
  return a === b;
}

function causeText(error) {
  const cause = error && error.cause;
  if (!cause) return error && error.message ? error.message : 'bağlantı kurulamadı';
  const nested = Array.isArray(cause.errors) ? cause.errors.map(item => item.code || item.message).filter(Boolean).join(', ') : '';
  return [cause.code, cause.message, nested].filter(Boolean).join(' ');
}

function listenerUrl(remote) {
  let parsed;
  try { parsed = new URL(remote); }
  catch { return ''; }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
  const route = parsed.pathname.replace(/\/cekilis(?=\/|$)/, '') || '/';
  if (route !== '/api/kaynak') return '';
  return 'http://127.0.0.1:4578/api/kaynak';
}

async function readFetch(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw Error('Canlı kaynak alınamadı: ' + response.status);
  return response.json();
}

function readCurl(url) {
  const text = execFileSync('curl.exe', ['-fsS', '--ipv4', '--max-time', '20', url], { encoding: 'utf8' });
  return JSON.parse(text);
}

function readListener(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: 8000 }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => {
        if (response.statusCode !== 200) {
          reject(Error('Yerel süreç ' + response.statusCode + ' döndü.'));
          return;
        }
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch (error) { reject(error); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(Error('127.0.0.1:4578 yanıt vermedi.'));
    });
  });
}

async function readLive(url) {
  let parsed;
  try { parsed = new URL(url); }
  catch { throw Error('Adres okunamadı.'); }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw Error('Adres http veya https olmalı.');
  try {
    return { live: await readFetch(url), via: url, note: '' };
  } catch (error) {
    const why = causeText(error);
    try {
      return { live: readCurl(url), via: url, note: '' };
    } catch {
      const local = listenerUrl(url);
      if (!local || local === url) throw Error('Canlı adres açılmadı: ' + why);
      try {
        const live = await readListener(local);
        return {
          live,
          via: local,
          note: 'Genel adres bu makineden açılmadı: ' + why + '\nKarşılaştırma IIS’in yönlendirdiği 127.0.0.1:4578 üzerinden yapıldı.\n'
        };
      } catch (localError) {
        const localWhy = localError.code || localError.message || 'okunamadı';
        throw Error('Genel adres açılmadı: ' + why + '. Yerel süreç de okunamadı: ' + localWhy);
      }
    }
  }
}

async function main() {
  const root = path.join(__dirname, '..');
  const release = signedRelease(root);
  process.stdout.write('Yerel imza doğrulandı. ' + release.manifest.files.length + ' dosya.\n');
  let head = '';
  try { head = execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8' }).trim(); }
  catch { head = ''; }
  const buildPath = path.join(root, 'build-info.json');
  const build = fs.existsSync(buildPath) ? JSON.parse(fs.readFileSync(buildPath, 'utf8')) : {};
  if (head && build.sourceCommit && build.sourceCommit !== head) {
    throw Error('build-info.json kaydı ' + build.sourceCommit + '. Çalışan git kaydı ' + head + '. node scripts/yaz-kimlik.js çalıştırın.');
  }
  const url = value('--url');
  if (!url) {
    process.stdout.write('Canlı karşılaştırma için: node scripts/kaynak-karsilastir.js --url https://app.limak.com.tr/cekilis/api/kaynak\n');
    return;
  }
  const found = await readLive(url);
  const live = found.live;
  if (found.note) process.stdout.write(found.note);
  if (!live.releaseSigned || !sameFiles(live.files || [], release.manifest.files)) {
    throw Error('Canlı dosya özetleri bu imzalı sürümle aynı değil.');
  }
  if (live.publicKey !== release.publicKey || live.signature !== release.signature) {
    throw Error('Canlı yayın imzası bu klasördeki imza değil.');
  }
  process.stdout.write('Canlı özetler ve imza bu klasörle aynı.\n');
  process.stdout.write('Okunan adres: ' + found.via + '\n');
  process.stdout.write('Canlı kayıt: ' + (live.sourceCommit || '') + '\n');
  process.stdout.write('Yerel kayıt: ' + (head || build.sourceCommit || '') + '\n');
  if (head && live.sourceCommit !== head) {
    throw Error('Canlı süreç başka bir git kaydından açılmış. O kayıtla yaz-kimlik ve yeniden başlatma gerekir.');
  }
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write((error && error.message ? error.message : 'Karşılaştırma tamamlanamadı.') + '\n');
    process.exit(1);
  });
}

module.exports = { listenerUrl, causeText };
