'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readIdentity } = require('./kimlik');
const { memoryStore } = require('./depo');
const { checkPassword, hashPassword } = require('./parola');
const { normalizeUsername } = require('./kullanicilar');
const { verifiedLatest, verifiedRound } = require('./drand');
const { verifyPackage } = require('./kanit');
const { SOURCE_FILES } = require('./yayin');
const { appendEvent } = require('./denetim');
const toren = require('./toren');
const { cekilisBul } = require('../cekilisler');
const { readResetSecret, resetMatches } = require('./sifirlama');
const { bundleState } = require('./paket');

const REPOSITORY = 'https://github.com/YusufKenanTurak/limak-cekilis-sahne-ankara';

function sourcePath(root, name) {
  const rel = String(name || '').replace(/\\/g, '/');
  if (!SOURCE_FILES.includes(rel)) return null;
  const full = path.resolve(root, rel);
  const base = path.resolve(root);
  if (full !== base && !full.startsWith(base + path.sep)) return null;
  return full;
}

function sourceManifest(root, identity) {
  const signed = identity.release;
  return {
    algorithmVersion: identity.algorithmVersion,
    releaseVersion: identity.releaseVersion,
    sourceCommit: identity.sourceCommit,
    repository: REPOSITORY,
    releaseSigned: true,
    publicKey: signed.publicKey,
    signature: signed.signature,
    files: signed.manifest.files.map(file => ({
      name: file.name,
      sha256: file.sha256,
      bytes: fs.statSync(sourcePath(root, file.name)).size
    }))
  };
}
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon'
};

function fail(status, message) {
  const error = Error(message);
  error.status = status;
  return error;
}

// bytes=START-END, bytes=START- ve bytes=-SUFFIX. Tanınmayan Range yok sayılır, tam dosya 200 döner.
function requestedRange(header, size) {
  const raw = String(header || '').trim();
  if (!raw) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(raw);
  if (!match || (match[1] === '' && match[2] === '')) return null;
  if (match[1] === '') {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0 || size <= 0) return { unsatisfiable: true };
    return { start: Math.max(size - suffix, 0), end: size - 1 };
  }
  const start = Number(match[1]);
  if (!Number.isSafeInteger(start) || start >= size) return { unsatisfiable: true };
  if (match[2] === '') return { start, end: size - 1 };
  const last = Number(match[2]);
  if (!Number.isSafeInteger(last) || last < start) return null;
  return { start, end: Math.min(last, size - 1) };
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(fail(413, 'İstek çok büyük.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function formParts(buffer, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  if (!match) throw fail(400, 'Dosya seçilmedi.');
  const boundary = '--' + (match[1] || match[2]).trim();
  const marker = Buffer.from(boundary);
  const split = Buffer.from('\r\n' + boundary);
  if (!buffer.subarray(0, marker.length).equals(marker)) throw fail(400, 'Dosya seçilmedi.');
  const parts = [];
  let cursor = marker.length;
  while (cursor < buffer.length) {
    if (buffer.subarray(cursor, cursor + 2).toString() === '--') break;
    if (buffer.subarray(cursor, cursor + 2).toString() === '\r\n') cursor += 2;
    const next = buffer.indexOf(split, cursor);
    const chunk = buffer.subarray(cursor, next < 0 ? buffer.length : next);
    const sep = chunk.indexOf(Buffer.from('\r\n\r\n'));
    if (sep >= 0) {
      const head = chunk.subarray(0, sep).toString('utf8');
      const name = /name="([^"]*)"/.exec(head);
      const filename = /filename="([^"]*)"/.exec(head);
      parts.push({ name: name && name[1], filename: filename && filename[1], body: chunk.subarray(sep + 4) });
    }
    if (next < 0) break;
    cursor = next + split.length;
  }
  return parts;
}

function createApp(options) {
  const root = options.root;
  const identity = readIdentity(root);
  const publicPath = options.publicPath || '';
  // Her çekilişin ayrı kaydı vardır. Tek kayıt verilirse (eski kurulum ve testler) o tek çekiliş İstanbul'dur.
  const stores = options.stores || { istanbul: options.store || memoryStore(options.retentionDays || 90) };
  const drawIds = Object.keys(stores);
  if (!drawIds.length) throw Error('En az bir çekiliş kaydı gerekir.');
  const store = stores[drawIds[0]];
  const only = drawIds.length === 1 ? drawIds[0] : null;
  const drawInfo = id => {
    const found = cekilisBul(id);
    return { id, ad: found ? found.ad : id };
  };
  const users = new Map(options.users.map(user => [user.username, user]));
  const sessions = new Map();
  const failures = new Map();
  const dummy = hashPassword('olcu-parolasi');
  // Her çekilişin kendi sırası vardır; bir çekilişteki yazı diğerini beklemez.
  const queues = new Map(drawIds.map(id => [id, Promise.resolve()]));
  const locked = (id, work) => {
    const run = queues.get(id).then(work, work);
    queues.set(id, run.then(() => {}, () => {}));
    return run;
  };
  const storeOf = user => {
    const target = stores[user && user.cekilis];
    if (!target) throw fail(401, 'Oturumun çekilişi yok. Yeniden giriş yapın.');
    return target;
  };
  const now = () => options.now ? options.now() : Date.now();
  const bundleFresh = () => (options.bundleCheck ? options.bundleCheck() : bundleState(root)).current;
  const baseHref = publicPath ? (publicPath.endsWith('/') ? publicPath : publicPath + '/') : '/';

  function routeOf(url) {
    const bare = decodeURIComponent(url.split('?')[0]);
    if (publicPath && (bare === publicPath || bare.startsWith(publicPath + '/'))) {
      const cut = bare.slice(publicPath.length) || '/';
      return cut.startsWith('/') ? cut : '/' + cut;
    }
    return bare || '/';
  }

  function send(res, status, body, extra) {
    const headers = {
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'SAMEORIGIN',
      'Cache-Control': 'no-store',
      ...(extra || {})
    };
    if (Buffer.isBuffer(body)) {
      res.writeHead(status, headers);
      res.end(body);
      return;
    }
    const payload = typeof body === 'string' ? body : JSON.stringify(body);
    if (!headers['Content-Type']) headers['Content-Type'] = typeof body === 'string' ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8';
    res.writeHead(status, headers);
    res.end(payload);
  }

  function cookie(req, value, maxAge) {
    const secure = process.env.COOKIE_SECURE === '1' || req.headers['x-forwarded-proto'] === 'https';
    return 'sahneOturum=' + value + '; HttpOnly; SameSite=Strict; Path=' + (publicPath || '/') + '; Max-Age=' + maxAge + (secure ? '; Secure' : '');
  }

  function sessionUser(req) {
    const pair = (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith('sahneOturum='));
    if (!pair) return null;
    const session = sessions.get(decodeURIComponent(pair.slice('sahneOturum='.length)));
    if (!session || session.expires <= now()) return null;
    return session;
  }

  function withDraw(user, view) {
    return { ...view, cekilis: user.cekilis, cekilisAd: drawInfo(user.cekilis).ad, cekilisler: drawIds.map(drawInfo) };
  }

  async function change(user, action, work) {
    const store = storeOf(user);
    return locked(user.cekilis, async () => {
      let state = toren.sweep(store.read(), now());
      const before = state.ceremony && state.ceremony.denetim ? state.ceremony.denetim.length : 0;
      state = await work(state);
      state = toren.noteAccess(state, user, action);
      const added = state.ceremony && state.ceremony.denetim ? state.ceremony.denetim.slice(before) : [];
      if (store.appendAudit && added.length) {
        try { await store.appendAudit(added); }
        catch { process.stderr.write('Olay kaydı yazılamadı.\n'); }
      }
      try { await store.write(state); }
      catch { process.stderr.write('Kayıt yazılamadı.\n'); }
      return withDraw(user, await toren.view(user, state, identity));
    });
  }

  function load(user) {
    const store = storeOf(user);
    return locked(user.cekilis, async () => {
      const state = toren.sweep(store.read(), now());
      try { await store.write(state); }
      catch { process.stderr.write('Kayıt yazılamadı.\n'); }
      return withDraw(user, await toren.view(user, state, identity));
    });
  }

  async function noteLogin(cekilis, tur, govde) {
    const store = stores[cekilis];
    if (!store || !store.appendAudit) return;
    const event = appendEvent([], tur, govde, now())[0];
    try { await store.appendAudit([event]); }
    catch { process.stderr.write('Giriş kaydı yazılamadı.\n'); }
  }

  async function handle(req, res) {
    const method = req.method || 'GET';
    const route = routeOf(req.url || '/');
    if (method === 'POST' && req.headers['x-cekilis'] !== '1') throw fail(403, 'İstek reddedildi.');
    if (method === 'GET' && (route === '/api/sistem' || route === '/api/saglik')) {
      const health = { ok: true, algorithmVersion: identity.algorithmVersion, releaseVersion: identity.releaseVersion, sourceCommit: identity.sourceCommit };
      if (options.checkBundle) health.paketGuncel = bundleFresh();
      send(res, 200, health);
      return;
    }
    if (method === 'GET' && route === '/api/cekilisler') {
      send(res, 200, { cekilisler: drawIds.map(drawInfo), secimGerekli: !only });
      return;
    }
    if (method === 'GET' && route === '/api/kaynak') {
      send(res, 200, sourceManifest(root, identity));
      return;
    }
    if (method === 'GET' && route === '/kilavuz') {
      send(res, 200, fs.readFileSync(path.join(root, 'web', 'kilavuz.html')), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return;
    }
    if (method === 'POST' && route === '/api/giris') {
      const body = JSON.parse((await readBody(req, 20000)).toString('utf8') || '{}');
      const cekilis = only || (drawIds.includes(String(body.cekilis || '')) ? String(body.cekilis) : '');
      if (!cekilis) throw fail(400, 'Önce hangi çekilişin yapılacağını seçin.');
      const username = normalizeUsername(body.username);
      const password = String(body.password || '').replace(/^[\s\uFEFF]+|[\s\uFEFF]+$/g, '');
      const limited = failures.get(username) || { count: 0, until: 0 };
      if (limited.until > now()) {
        await noteLogin(cekilis, 'giris_red', { kullanici: String(username || '').slice(0, 80), neden: 'kilit', deneme: limited.count, cekilis });
        throw fail(429, 'Çok fazla deneme. Bir süre sonra yeniden deneyin.');
      }
      const user = users.get(username);
      const ok = !!(user && checkPassword(password, user));
      if (!ok) {
        if (!user) checkPassword(password, dummy);
        limited.count += 1;
        if (limited.count >= 8) limited.until = now() + 15 * 60 * 1000;
        failures.set(username, limited);
        await noteLogin(cekilis, 'giris_red', { kullanici: String(username || '').slice(0, 80), neden: user ? 'parola' : 'yok', deneme: limited.count, cekilis });
        throw fail(401, 'Giriş yapılamadı.');
      }
      failures.delete(username);
      await noteLogin(cekilis, 'giris', { kullanici: user.username, rol: user.role, cekilis });
      const id = crypto.randomBytes(24).toString('hex');
      sessions.set(id, { username: user.username, role: user.role, display: user.display, cekilis, expires: now() + 8 * 60 * 60 * 1000 });
      const view = await load(sessions.get(id));
      send(res, 200, view, { 'Set-Cookie': cookie(req, id, 8 * 60 * 60) });
      return;
    }
    if (method === 'POST' && route === '/api/dogrula') {
      const parts = formParts(await readBody(req, 12 * 1024 * 1024), req.headers['content-type']);
      const excel = parts.find(part => part.name === 'excel' && part.filename);
      const sonuc = parts.find(part => part.name === 'sonuc');
      const haric = parts.find(part => part.name === 'haric' && part.filename);
      if (!excel || !sonuc) throw fail(400, 'Excel dosyasını ve sonuç dosyasını birlikte seçin.');
      let result;
      try { result = JSON.parse(sonuc.body.toString('utf8')); }
      catch { throw fail(400, 'Sonuç dosyası okunamadı.'); }
      const report = await verifyPackage({
        excelBytes: excel.body,
        exclusionBytes: haric ? haric.body : null,
        result,
        drand: options.drand
      });
      send(res, report.ok ? 200 : 422, report);
      return;
    }
    if (method === 'POST' && route === '/api/cikis') {
      const pair = (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith('sahneOturum='));
      if (pair) sessions.delete(decodeURIComponent(pair.slice('sahneOturum='.length)));
      send(res, 200, { ok: true }, { 'Set-Cookie': cookie(req, '', 0) });
      return;
    }
    const user = sessionUser(req);
    if (route.startsWith('/api/')) {
      if (!user) throw fail(401, 'Giriş gerekli.');
      if (method === 'GET' && (route === '/api/oturum' || route === '/api/hazirlik' || route === '/api/sahne')) {
        send(res, 200, await load(user));
        return;
      }
      if (method === 'GET' && route === '/api/sonuc') {
        if (!['yonetici', 'operator', 'onaylayan', 'denetci'].includes(user.role)) throw fail(403, 'Sonuç dosyası bu hesaba açık değil.');
        const store = storeOf(user);
        const state = await locked(user.cekilis, async () => toren.sweep(store.read(), now()));
        if (!state.ceremony || !state.ceremony.proof || state.ceremony.purgedAt) throw fail(410, 'Kayıt sunucuda artık yok. Elinizdeki sonuç dosyasını ve Drive’daki Excel’i kendi bilgisayarınızda doğrulayın.');
        send(res, 200, state.ceremony.proof);
        return;
      }
      if (method === 'GET' && route === '/api/erisim') {
        if (user.role !== 'yonetici') throw fail(403, 'Erişim kaydı yalnız yöneticiye açık.');
        const store = storeOf(user);
        const state = await locked(user.cekilis, async () => store.read());
        send(res, 200, { cekilis: user.cekilis, retentionDays: state.retentionDays, access: state.access });
        return;
      }
      if (method === 'POST' && route === '/api/excel') {
        const parts = formParts(await readBody(req, 9 * 1024 * 1024), req.headers['content-type']);
        const file = parts.find(part => part.name === 'dosya' && part.filename);
        const kind = (parts.find(part => part.name === 'tur') || {}).body;
        const marks = (parts.find(part => part.name === 'ayirt') || {}).body;
        if (!file) throw fail(400, 'Dosya seçilmedi.');
        let distinctions = null;
        if (marks && marks.length) {
          try { distinctions = JSON.parse(marks.toString('utf8')); }
          catch { throw fail(400, 'Ayırt edici ek listesi okunamadı.'); }
        }
        const view = await change(user, 'excel', state => toren.putExcel(state, user, { name: path.basename(file.filename).slice(0, 180), bytes: file.body }, kind && kind.toString('utf8').trim() === 'haric' ? 'haric' : 'liste', distinctions));
        send(res, 200, view);
        return;
      }
      if (method === 'POST' && route === '/api/oduller') {
        const body = JSON.parse((await readBody(req, 200000)).toString('utf8') || '{}');
        send(res, 200, await change(user, 'oduller', state => toren.setPrizes(state, user, body.prizes)));
        return;
      }
      if (method === 'POST' && route === '/api/onaya-gonder') {
        const body = JSON.parse((await readBody(req, 200000)).toString('utf8') || '{}');
        send(res, 200, await change(user, 'kilide-gonder', async state => {
          const withPrizes = body.prizes ? await toren.setPrizes(state, user, body.prizes) : state;
          return toren.submitLock(withPrizes, user);
        }));
        return;
      }
      if (method === 'POST' && route === '/api/onayla') {
        send(res, 200, await change(user, 'onay', state => toren.approve(state, user, () => verifiedLatest(options.drand))));
        return;
      }
      if (method === 'POST' && route === '/api/geri') {
        send(res, 200, await change(user, 'geri', state => toren.reopen(state, user)));
        return;
      }
      if (method === 'POST' && route === '/api/coz') {
        send(res, 200, await change(user, 'coz', state => toren.release(state, user)));
        return;
      }
      if (method === 'POST' && route === '/api/cekilis') {
        send(res, 200, await change(user, 'cekilis', state => toren.draw(state, user, round => verifiedRound(round, options.drand), identity, { cekilis: drawInfo(user.cekilis) })));
        return;
      }
      if (method === 'POST' && route === '/api/yedek') {
        const body = JSON.parse((await readBody(req, 20000)).toString('utf8') || '{}');
        send(res, 200, await change(user, 'yedek', state => toren.reserve(state, user, body, () => verifiedLatest(options.drand), round => verifiedRound(round, options.drand))));
        return;
      }
      if (method === 'POST' && route === '/api/ilerleme') {
        const body = JSON.parse((await readBody(req, 20000)).toString('utf8') || '{}');
        send(res, 200, await change(user, 'ilerleme', state => toren.progress(state, user, body)));
        return;
      }
      if (method === 'POST' && route === '/api/haric-kaldir') {
        send(res, 200, await change(user, 'haric', state => toren.clearExclusion(state, user)));
        return;
      }
      if (method === 'POST' && route === '/api/temizle') {
        send(res, 200, await change(user, 'temizle', state => toren.clearDraft(state, user)));
        return;
      }
      if (method === 'POST' && route === '/api/sil') {
        // Yalnız oturumun çekilişi silinir. Yönetici hesabı ve ayrı sıfırlama parolası birlikte gerekir.
        if (user.role !== 'yonetici') throw fail(403, 'Kaydı yalnız yönetici siler.');
        const body = JSON.parse((await readBody(req, 20000)).toString('utf8') || '{}');
        const secret = options.resetSecret !== undefined ? options.resetSecret : readResetSecret(options.home);
        if (!secret) throw fail(409, 'Sıfırlama parolası tanımlı değil. Sunucuda node scripts\\sifirlama-parolasi.js çalıştırın.');
        const key = 'sil:' + user.username;
        const limited = failures.get(key) || { count: 0, until: 0 };
        if (limited.until > now()) throw fail(429, 'Çok fazla yanlış sıfırlama parolası. Bir süre sonra yeniden deneyin.');
        const password = String(body.parola || '');
        if (!password) throw fail(400, 'Sıfırlama parolasını yazın.');
        if (!resetMatches(secret, password)) {
          limited.count += 1;
          if (limited.count >= 5) limited.until = now() + 15 * 60 * 1000;
          failures.set(key, limited);
          await noteLogin(user.cekilis, 'sil_red', { kullanici: user.username, cekilis: user.cekilis, deneme: limited.count });
          throw fail(401, 'Sıfırlama parolası yanlış.');
        }
        failures.delete(key);
        const before = storeOf(user).read().ceremony;
        const view = await change(user, 'sil', state => toren.purge(state, user, now()));
        await noteLogin(user.cekilis, 'kayit_sil', {
          kullanici: user.username,
          cekilis: user.cekilis,
          durum: before ? before.status : 'bos',
          excelSha256: before && before.excel ? before.excel.sha256 : null
        });
        send(res, 200, view);
        return;
      }
      if (method === 'POST' && route === '/api/saklama') {
        const body = JSON.parse((await readBody(req, 20000)).toString('utf8') || '{}');
        send(res, 200, await change(user, 'saklama', state => toren.setRetention(state, user, body.days)));
        return;
      }
      throw fail(404, 'Adres yok.');
    }
    if (method === 'GET' && route.startsWith('/kaynak/')) {
      const full = sourcePath(root, route.slice('/kaynak/'.length));
      if (!full) throw fail(404, 'Kaynak yok.');
      send(res, 200, fs.readFileSync(full), { 'Content-Type': 'text/plain; charset=utf-8' });
      return;
    }
    if (method !== 'GET' && method !== 'HEAD') throw fail(404, 'Adres yok.');
    const relative = route === '/' ? 'index.html' : route.replace(/^\/+/, '');
    const web = path.resolve(path.join(root, 'web'));
    const full = path.resolve(web, relative);
    if (full !== web && !full.startsWith(web + path.sep)) throw fail(404, 'Dosya yok.');
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw fail(404, 'Dosya yok.');
    const type = TYPES[path.extname(full).toLowerCase()] || 'application/octet-stream';
    // Sahne paketi kaynakla aynı değilse (npm run build unutulduysa) sayfa bozuk açılmasın.
    if (type.startsWith('text/html') && relative === 'index.html' && options.checkBundle && !bundleFresh()) {
      send(res, 503, '<!DOCTYPE html><html lang="tr"><meta charset="utf-8"><title>Sahne güncel değil</title>' +
        '<body style="font-family:system-ui,sans-serif;background:#0b1d42;color:#fff;display:grid;place-items:center;min-height:100vh;margin:0">' +
        '<div style="max-width:560px;padding:32px"><h1 style="color:#f2c14e">Sahne dosyası güncel değil</h1>' +
        '<p>Kaynak kod güncellendi ama sahne paketi yeniden derlenmedi. Sunucuda program klasöründe şunu çalıştırın, sonra sayfayı yenileyin:</p>' +
        '<pre style="background:#071430;padding:12px;border-radius:8px">npm run build</pre></div></body></html>',
        { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return;
    }
    if (type.startsWith('text/html')) {
      const html = fs.readFileSync(full, 'utf8').replaceAll('__PUBLIC_BASE__', baseHref);
      send(res, 200, html, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      return;
    }
    const stat = fs.statSync(full);
    const cache = type.includes('javascript') ? 'no-store' : 'public, max-age=3600';
    const range = requestedRange(req.headers.range, stat.size);
    if (range && range.unsatisfiable) {
      res.writeHead(416, {
        'Content-Range': 'bytes */' + stat.size,
        'Accept-Ranges': 'bytes',
        'Content-Length': 0,
        'Cache-Control': cache,
        'X-Content-Type-Options': 'nosniff'
      });
      res.end();
      return;
    }
    if (range) {
      res.writeHead(206, {
        'Content-Type': type,
        'Content-Range': 'bytes ' + range.start + '-' + range.end + '/' + stat.size,
        'Accept-Ranges': 'bytes',
        'Content-Length': range.end - range.start + 1,
        'Cache-Control': cache,
        'X-Content-Type-Options': 'nosniff'
      });
      if (method === 'HEAD') { res.end(); return; }
      fs.createReadStream(full, { start: range.start, end: range.end }).pipe(res);
      return;
    }
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Accept-Ranges': 'bytes',
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff'
    });
    if (method === 'HEAD') { res.end(); return; }
    fs.createReadStream(full).pipe(res);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch(error => {
      if (res.headersSent) return;
      const known = error.status || (/Rastgelelik|Drand|imza|tur/i.test(error.message || '') ? 502 : 500);
      const body = { error: known === 500 ? 'İstek tamamlanamadı.' : error.message };
      if (error.needsDistinction) body.needsDistinction = error.needsDistinction;
      send(res, known, body);
    });
  });
  return { server, identity, store, stores, users };
}

module.exports = { createApp, formParts };
