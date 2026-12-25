'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const excel = require('./excel-list');
const draw = require('./public-draw');
const { CEKILISLER, cekilisBul, varsayilanOduller } = require('./cekilisler');
const { SCHEMA, APP_USER, DRAW_SCHEMAS } = require('./server/sema');
const { userRecord } = require('./server/kullanicilar');
const { createApp } = require('./server/uygulama');
const { memoryStore, emptyState } = require('./server/depo');
const { openDbStore, openDbStores } = require('./server/veritabani');
const { schemaPlan } = require('./scripts/sema-kur');
const { SOURCE_FILES } = require('./server/yayin');

// --- Tanımlar -------------------------------------------------------------

test('iki çekiliş var; İstanbul eski şemada kalır, Ankara ayrı şemadadır', () => {
  assert.deepEqual(CEKILISLER.map(item => item.id), ['istanbul', 'ankara']);
  assert.equal(SCHEMA, 'sahne');
  assert.equal(APP_USER, 'appuser_cekilis');
  assert.deepEqual(DRAW_SCHEMAS, { istanbul: 'sahne', ankara: 'sahne_ankara' });
  assert.equal(cekilisBul('izmir'), null);
  assert.deepEqual(varsayilanOduller('izmir'), []);
  assert.equal(cekilisBul('ankara').ad, 'Ankara');
});

test('Ankara hediyeleri listedeki sırayla, her biri ayrı çekiliş: 14 çekiliş, 14 hediye', () => {
  const prizes = varsayilanOduller('ankara');
  assert.equal(prizes.length, 14);
  assert.ok(prizes.every(prize => prize.count === 1 && !prize.slots));
  assert.equal(new Set(prizes.map(prize => prize.title)).size, 14);
  assert.deepEqual(prizes.map(prize => [prize.title, prize.prize]), [
    ['Limak Limra Hotel & Resort Çekilişi', 'Limak Limra Hotel & Resort · 2 Yetişkin 3 Gece'],
    ['Limak Atlantis Deluxe Hotel Çekilişi', 'Limak Atlantis Deluxe Hotel & Resort · 2 Yetişkin 3 Gece'],
    ['Limak Lara Deluxe Hotel Çekilişi', 'Limak Lara Deluxe Hotel & Resort · 2 Yetişkin 3 Gece'],
    ['Limak Arcadia Sport Resort Çekilişi', 'Limak Arcadia Sport Resort · 2 Yetişkin 3 Gece'],
    ['Limak Eurasia Luxury Hotel Çekilişi', 'Limak Eurasia Luxury Hotel · 2 Yetişkin 2 Gece'],
    ['Tam Altın Çekilişi 1', 'Tam Altın'],
    ['Tam Altın Çekilişi 2', 'Tam Altın'],
    ["5'li Masaj Paketi Çekilişi", "5'li Masaj Paketi · (Limak Ambassadore Hotel)"],
    ['Boyner Hediye Çeki Çekilişi 1', '25.000 TL Boyner Hediye Çeki'],
    ['Boyner Hediye Çeki Çekilişi 2', '25.000 TL Boyner Hediye Çeki'],
    ['Boyner Hediye Çeki Çekilişi 3', '25.000 TL Boyner Hediye Çeki'],
    ['LG 75 inç Televizyon Çekilişi', 'LG 75 inç Televizyon'],
    ['Iphone 17 Pro Çekilişi', 'Iphone 17 Pro'],
    ['Iphone 17 Pro Max Çekilişi', 'Iphone 17 Pro Max']
  ]);
  for (const prize of prizes) assert.match(prize.title, /Çekilişi( \d)?$/);
  assert.equal(cekilisBul('ankara').sonEtiket, '');
  assert.equal(cekilisBul('istanbul').sonEtiket, 'BÜYÜK ÖDÜL');
});

test('İstanbul hediyeleri programdaki hediyeler, her biri ayrı çekiliş', () => {
  const prizes = varsayilanOduller('istanbul');
  assert.deepEqual(prizes.map(prize => [prize.title, prize.prize, prize.count, prize.slots]), [
    ['Limak Limra Hotel & Resort Çekilişi', 'Limak Limra Hotel & Resort · 3 Gece', 1, null],
    ['Limak Arcadia Sport Resort Çekilişi', 'Limak Arcadia Sport Resort · 3 Gece', 1, null],
    ['Limak Atlantis Deluxe Hotel Çekilişi', 'Limak Atlantis Deluxe Hotel & Resort · 3 Gece', 1, null],
    ['Limak Lara Deluxe Hotel Çekilişi', 'Limak Lara Deluxe Hotel & Resort · 3 Gece', 1, null],
    ["5'li Masaj Paketi Çekilişi", "5'li Masaj Paketi · Limak Eurasia Hotel", 1, null],
    ['Yarım Altın Çekilişi 1', 'Yarım Altın', 1, null],
    ['Yarım Altın Çekilişi 2', 'Yarım Altın', 1, null],
    ['Boyner Hediye Çeki Çekilişi 1', '25.000 TL Boyner Hediye Çeki', 1, null],
    ['Boyner Hediye Çeki Çekilişi 2', '25.000 TL Boyner Hediye Çeki', 1, null],
    ['iPhone 17 Pro Çekilişi', 'iPhone 17 Pro', 1, null]
  ]);
  // Her çağrı yeni bir kopya verir; ekrandaki düzenleme tanımı bozmaz.
  prizes[0].title = 'değişti';
  assert.equal(varsayilanOduller('istanbul')[0].title, 'Limak Limra Hotel & Resort Çekilişi');
});

test('hediye kartlarının bilgilendirme notları ekranda ve veride yok', () => {
  for (const item of CEKILISLER) assert.equal(Object.hasOwn(item, 'notlar'), false);
  assert.equal(Object.hasOwn(require('./cekilisler'), 'hediyeNotu'), false);
  const html = fs.readFileSync('web/index.html', 'utf8');
  assert.equal(/prNote|prNot|Yaz sezonu|Rezervasyon öncesi|Bilgi Teknolojileri/.test(html + fs.readFileSync('cekilisler.js', 'utf8')), false);
});

test('ödül listeleri sunucunun kabul ettiği biçimde', () => {
  for (const item of CEKILISLER) {
    const prizes = varsayilanOduller(item.id);
    assert.ok(prizes.length > 0 && prizes.length <= 50);
    for (const prize of prizes) {
      assert.ok(prize.title.trim() && String(prize.prize).trim());
      assert.ok(Number.isInteger(prize.count) && prize.count >= 1 && prize.count <= 20);
      if (prize.slots) assert.equal(prize.slots[0], prize.prize);
    }
  }
});

// --- Veritabanı şeması ----------------------------------------------------

test('şema betiği: hesaplar yalnız ana şemada, her çekilişin kendi tabloları ve izinleri', () => {
  const plan = schemaPlan();
  assert.deepEqual(plan.map(step => [step.id, step.schema]), [['istanbul', 'sahne'], ['ankara', 'sahne_ankara']]);
  for (const step of plan) {
    const sql = step.statements.join('\n');
    assert.match(sql, new RegExp('CREATE SCHEMA IF NOT EXISTS ' + step.schema + '\\b'));
    for (const table of ['kayit', 'olay', 'yukleme', 'sonuc']) assert.match(sql, new RegExp('CREATE TABLE IF NOT EXISTS ' + step.schema + '\\.' + table + ' \\('));
    for (const trigger of ['olay_degismez', 'yukleme_degismez', 'sonuc_degismez']) assert.match(sql, new RegExp('CREATE TRIGGER ' + trigger + ' BEFORE UPDATE OR DELETE ON ' + step.schema + '\\.'));
    assert.match(sql, new RegExp('REVOKE UPDATE, DELETE ON ' + step.schema + '\\.olay FROM "appuser_cekilis"'));
    assert.match(sql, new RegExp('REVOKE ALL ON SCHEMA ' + step.schema + ' FROM PUBLIC'));
    assert.equal(/DROP TABLE|DROP SCHEMA|TRUNCATE|DELETE FROM/i.test(sql), false, 'şema betiği veri silmez');
    // Başka bir çekilişin şemasına dokunmaz.
    for (const other of plan) if (other.schema !== step.schema) assert.equal(sql.includes(' ' + other.schema + '.'), false);
  }
  assert.match(plan[0].statements.join('\n'), /CREATE TABLE IF NOT EXISTS sahne\.kullanici/);
  assert.equal(plan[1].statements.join('\n').includes('kullanici'), false);
});

test('yönetici veritabanı parolası kodda veya depoda yazmaz', () => {
  const files = ['cekilisler.js', 'raffle-browser.js', 'package.json', 'SUNUCU.md', 'README.md'];
  for (const dir of ['server', 'scripts', 'web']) {
    for (const name of fs.readdirSync(dir)) if (/\.(js|html|ps1|md|json|xml)$/.test(name)) files.push(path.join(dir, name));
  }
  for (const name of files) {
    const text = fs.readFileSync(name, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const set = line.match(/PG_(?:ADMIN_)?PASSWORD['"]?\s*[=:]\s*['"]?([^'"\s;]+)/);
      if (!set) continue;
      const value = set[1];
      assert.ok(/^(process\.env|\$env|\$\{|Read-Host|parola|buraya|appuser_cekilis|dev_admin)/i.test(value) || value === '\'' || value === '', name + ' içinde parola gibi bir değer var: ' + line.trim().slice(0, 60));
    }
  }
  const script = fs.readFileSync('scripts/sema-kur.js', 'utf8');
  assert.match(script, /const adminPassword = process\.env\.PG_ADMIN_PASSWORD;/);
  assert.equal(/dev_admin/.test(script), false);
  assert.equal(fs.readFileSync('server/veritabani.js', 'utf8').includes('PG_ADMIN'), false);
});

function recordingPool(missing) {
  const calls = [];
  return {
    calls,
    query(sql, params) {
      const text = String(sql);
      calls.push(text);
      if (missing && text.includes(missing + '.kayit') && text.startsWith('SELECT')) return Promise.reject(Object.assign(Error('yok'), { code: '42P01' }));
      if (text.startsWith('SELECT durum')) return Promise.resolve({ rows: [{ durum: emptyState(90) }] });
      return Promise.resolve({ rowCount: 1, rows: [], params });
    }
  };
}

test('her çekilişin kaydı yalnız kendi şemasına yazılır', async () => {
  const pool = recordingPool();
  const stores = await openDbStores(pool, 90, ['istanbul', 'ankara']);
  assert.deepEqual(Object.keys(stores), ['istanbul', 'ankara']);
  assert.equal(stores.istanbul.schema, 'sahne');
  assert.equal(stores.ankara.schema, 'sahne_ankara');
  pool.calls.length = 0;
  const next = emptyState(90);
  next.ceremony = {
    uploadedBy: 'operator',
    excel: { fileName: 'ankara.xlsx', sha256: 'aa', bytes: Buffer.from('excel').toString('base64') },
    exclusion: null,
    proof: { excelSha256: 'aa', listHash: 'bb', round: 10, drawnBy: 'operator', prizes: [], results: [] }
  };
  await stores.ankara.write(next);
  await stores.ankara.appendAudit([{ tur: 'giris', ozet: 'x', govde: {} }]);
  assert.ok(pool.calls.length >= 4);
  for (const sql of pool.calls) {
    assert.match(sql, /sahne_ankara\.(kayit|yukleme|sonuc|olay)/);
    assert.equal(/\bsahne\.(kayit|yukleme|sonuc|olay)/.test(sql), false);
  }
  assert.equal(stores.istanbul.read().ceremony, null);
  pool.calls.length = 0;
  await stores.istanbul.write(emptyState(90));
  assert.ok(pool.calls.every(sql => /\bsahne\.kayit/.test(sql)));
});

test('Ankara şeması kurulmamışsa süreç açılmaz ve hangi şemanın eksik olduğunu söyler', async () => {
  await assert.rejects(() => openDbStores(recordingPool('sahne_ankara'), 90), /sahne_ankara şeması hazır değil/);
  await assert.rejects(() => openDbStore(recordingPool(), 90, 'baska_sema'), /Bilinmeyen çekiliş şeması/);
  const old = await openDbStore(recordingPool(), 90);
  assert.equal(old.schema, 'sahne');
});

// --- Sunucu: iki çekiliş birlikte -----------------------------------------

function workbook(rows) {
  return excel.xlsxBytes('Katılımcılar', [['İsim', 'Soyisim']].concat(rows));
}

function multipart(fields) {
  const boundary = 'IkiCekilis' + '0123456789abcdef';
  const chunks = [];
  for (const field of fields) {
    const file = field.filename ? '; filename="' + field.filename + '"' : '';
    chunks.push(Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="' + field.name + '"' + file + '\r\n\r\n'));
    chunks.push(typeof field.body === 'string' ? Buffer.from(field.body) : Buffer.from(field.body));
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from('--' + boundary + '--\r\n'));
  return { body: Buffer.concat(chunks), type: 'multipart/form-data; boundary=' + boundary };
}

function beacon(round, fill) {
  const signature = fill.repeat(48);
  return { round, signature, randomness: crypto.createHash('sha256').update(Buffer.from(signature, 'hex')).digest('hex') };
}

async function fakeFetch(url) {
  const table = { latest: beacon(9, 'aa'), 9: beacon(9, 'aa'), 10: beacon(10, 'bb') };
  const key = url.endsWith('/latest') ? 'latest' : url.slice(url.lastIndexOf('/') + 1);
  if (!table[key]) return { ok: false, json: async () => ({}) };
  return { ok: true, json: async () => table[key] };
}

async function fakeBeacon(client, round) {
  if (!client.options || client.options.disableBeaconVerification !== false) throw Error('imza kontrolü kapalı');
  const body = await client.get();
  if (body.round !== round) throw Error('round');
  return { round: body.round, randomness: body.randomness };
}

function auditedMemory() {
  const store = memoryStore(90);
  store.events = [];
  store.appendAudit = async batch => { store.events.push(...batch); };
  return store;
}

async function startTwo() {
  const stores = { istanbul: auditedMemory(), ankara: auditedMemory() };
  const { server } = createApp({
    root: __dirname,
    retentionDays: 90,
    stores,
    users: [
      userRecord('yonetici', 'yonetici', 'Yönetici', 'yonetici-test'),
      userRecord('operator', 'operator', 'Operatör', 'operator-test'),
      userRecord('onaylayan', 'onaylayan', 'Onaylayan', 'onay-test'),
      userRecord('denetci', 'denetci', 'Denetçi', 'denetci-test'),
      userRecord('izleyici', 'izleyici', 'İzleyici', 'izleyici-test')
    ],
    drand: { fetchImpl: fakeFetch, fetchBeacon: fakeBeacon, attempts: 1, waitMs: 0 }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  function client() {
    let cookie = '';
    return async function call(method, route, options) {
      const headers = { 'X-Cekilis': '1', ...(cookie ? { Cookie: cookie } : {}) };
      let body;
      if (options && options.json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(options.json); }
      else if (options && options.raw) { headers['Content-Type'] = options.type; body = options.raw; }
      const response = await fetch(base + route, { method, headers, body });
      for (const item of response.headers.getSetCookie()) {
        const pair = item.split(';')[0];
        if (pair.startsWith('sahneOturum=')) cookie = pair.endsWith('=') ? '' : pair;
      }
      const text = await response.text();
      let data;
      try { data = JSON.parse(text); } catch { data = text; }
      return { status: response.status, data };
    };
  }
  return { server, stores, client };
}

const PASSWORDS = { yonetici: 'yonetici-test', operator: 'operator-test', onaylayan: 'onay-test', denetci: 'denetci-test', izleyici: 'izleyici-test' };

async function login(call, username, cekilis) {
  const result = await call('POST', '/api/giris', { json: { username, password: PASSWORDS[username], cekilis } });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  return result.data;
}

async function ceremony(client, cekilis, bytes, prizes) {
  const operator = client();
  await login(operator, 'operator', cekilis);
  const form = multipart([{ name: 'dosya', filename: cekilis + '.xlsx', body: bytes }, { name: 'tur', body: 'liste' }]);
  const uploaded = await operator('POST', '/api/excel', { raw: form.body, type: form.type });
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.data));
  assert.equal(uploaded.data.cekilis, cekilis);
  assert.equal((await operator('POST', '/api/onaya-gonder', { json: { prizes } })).status, 200);
  const approver = client();
  await login(approver, 'onaylayan', cekilis);
  const approved = await approver('POST', '/api/onayla', { json: {} });
  assert.equal(approved.status, 200, JSON.stringify(approved.data));
  const drawn = await operator('POST', '/api/cekilis', { json: {} });
  assert.equal(drawn.status, 200, JSON.stringify(drawn.data));
  const proof = await operator('GET', '/api/sonuc');
  assert.equal(proof.status, 200);
  return { operator, drawn: drawn.data, proof: proof.data };
}

test('girişte çekiliş seçilmeden oturum açılmaz', async () => {
  const { server, stores, client } = await startTwo();
  try {
    const call = client();
    const list = await call('GET', '/api/cekilisler');
    assert.equal(list.status, 200);
    assert.deepEqual(list.data, { cekilisler: [{ id: 'istanbul', ad: 'İstanbul' }, { id: 'ankara', ad: 'Ankara' }], secimGerekli: true });
    const none = await call('POST', '/api/giris', { json: { username: 'operator', password: 'operator-test' } });
    assert.equal(none.status, 400);
    assert.match(none.data.error, /çekiliş/);
    const wrong = await call('POST', '/api/giris', { json: { username: 'operator', password: 'operator-test', cekilis: 'izmir' } });
    assert.equal(wrong.status, 400);
    assert.equal((await call('GET', '/api/oturum')).status, 401);
    assert.equal(stores.istanbul.events.length + stores.ankara.events.length, 0);
    const bad = await call('POST', '/api/giris', { json: { username: 'operator', password: 'yanlis', cekilis: 'ankara' } });
    assert.equal(bad.status, 401);
    assert.deepEqual(stores.ankara.events.map(event => event.tur), ['giris_red']);
    assert.equal(stores.ankara.events[0].govde.cekilis, 'ankara');
    assert.equal(JSON.stringify(stores.ankara.events).includes('yanlis'), false);
    assert.equal(stores.istanbul.events.length, 0);
    const view = await login(call, 'operator', 'ankara');
    assert.equal(view.cekilis, 'ankara');
    assert.equal(view.cekilisAd, 'Ankara');
    assert.deepEqual(stores.ankara.events.map(event => event.tur), ['giris_red', 'giris']);
    assert.equal(stores.istanbul.events.length, 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('Ankara ve İstanbul çekilişleri birbirinin kaydını görmez, ikisi de doğrulanır', async () => {
  const { server, stores, client } = await startTwo();
  const ankaraBytes = workbook([['Ayşe', 'Yılmaz'], ['Mehmet', 'Kaya'], ['Zeynep', 'Demir'], ['Can', 'Aydın'], ['Elif', 'Kılıç'],
    ['Burak', 'Kurt'], ['Selin', 'Koç'], ['Deniz', 'Özdemir'], ['Hakan', 'Polat'], ['Gizem', 'Erdoğan'], ['Kerem', 'Yıldız'],
    ['Ali', 'Vural'], ['Nur', 'Tekin'], ['Ece', 'Şahin'], ['Mert', 'Arslan'], ['Pınar', 'Özer']]);
  const istanbulBytes = workbook([['Fatma', 'Doğan'], ['Mustafa', 'Çelik'], ['Ahmet', 'Öztürk'], ['Emine', 'Aslan'], ['Hüseyin', 'Kara'],
    ['Hatice', 'Koç'], ['İbrahim', 'Şen'], ['Zehra', 'Ay'], ['Osman', 'Tan'], ['Merve', 'Uz'], ['Yusuf', 'Er']]);
  const ankaraPrizes = varsayilanOduller('ankara');
  const istanbulPrizes = varsayilanOduller('istanbul');
  try {
    const ankara = await ceremony(client, 'ankara', ankaraBytes, ankaraPrizes);
    assert.deepEqual(ankara.proof.cekilis, { id: 'ankara', ad: 'Ankara' });
    assert.equal(ankara.proof.results.length, 14);
    assert.ok(ankara.proof.results.every(prize => prize.winners.length === 1));
    assert.deepEqual(ankara.proof.results.filter(prize => /Iphone/.test(prize.prize)).map(prize => prize.winners[0].prize), ['Iphone 17 Pro', 'Iphone 17 Pro Max']);
    assert.equal(ankara.proof.results.filter(prize => prize.prize === '25.000 TL Boyner Hediye Çeki').length, 3);
    const winners = ankara.proof.results.flatMap(prize => prize.winners.map(winner => winner.name));
    assert.equal(new Set(winners).size, 14, 'bir kişi bir ödül alır');

    // İstanbul tarafı hâlâ boş; Ankara listesi ve sonucu görünmez.
    const watcher = client();
    const empty = await login(watcher, 'operator', 'istanbul');
    assert.equal(empty.status, 'bos');
    assert.equal(empty.count, 0);
    assert.equal(empty.session, null);
    assert.equal((await watcher('GET', '/api/sonuc')).status, 410);
    assert.equal(stores.istanbul.read().ceremony, null);

    const istanbul = await ceremony(client, 'istanbul', istanbulBytes, istanbulPrizes);
    assert.deepEqual(istanbul.proof.cekilis, { id: 'istanbul', ad: 'İstanbul' });
    assert.equal(istanbul.proof.results.length, 10);
    assert.notEqual(istanbul.proof.excelSha256, ankara.proof.excelSha256);
    // İki kayıt ayrı durur; birinin çekilişi diğerini değiştirmez.
    assert.equal(stores.ankara.read().ceremony.proof.excelSha256, ankara.proof.excelSha256);
    assert.equal(stores.istanbul.read().ceremony.proof.excelSha256, istanbul.proof.excelSha256);
    assert.deepEqual((await ankara.operator('GET', '/api/sonuc')).data.results, ankara.proof.results);

    // Olay kayıtları kendi çekilişinde: kilit, onay, çekiliş, yayın zinciri ayrı.
    for (const id of ['ankara', 'istanbul']) {
      const kinds = stores[id].events.map(event => event.tur).filter(kind => kind !== 'giris');
      assert.deepEqual(kinds, ['kilit', 'onay', 'cekilis', 'yayin']);
      const sha = id === 'ankara' ? ankara.proof.excelSha256 : istanbul.proof.excelSha256;
      assert.ok(stores[id].events.filter(event => event.tur === 'kilit').every(event => event.govde.excelSha256 === sha));
    }

    // İzleyici yalnız girdiği çekilişin sahnesini görür.
    const viewer = client();
    const seen = await login(viewer, 'izleyici', 'ankara');
    assert.equal(seen.session.results.length, 14);
    assert.equal(seen.people.length, 0);

    // Hesapsız doğrulama iki sonuç dosyasında da aynı algoritmayla geçer.
    for (const [bytes, proof] of [[ankaraBytes, ankara.proof], [istanbulBytes, istanbul.proof]]) {
      const form = multipart([
        { name: 'excel', filename: 'liste.xlsx', body: bytes },
        { name: 'sonuc', filename: 'cekilis-sonuc.json', body: Buffer.from(JSON.stringify(proof)) }
      ]);
      const verified = await client()('POST', '/api/dogrula', { raw: form.body, type: form.type });
      assert.equal(verified.status, 200, JSON.stringify(verified.data));
      assert.equal(verified.data.ok, true);
    }
    // Ankara sonucu İstanbul Excel'iyle doğrulanmaz.
    const crossed = multipart([
      { name: 'excel', filename: 'liste.xlsx', body: istanbulBytes },
      { name: 'sonuc', filename: 'cekilis-sonuc.json', body: Buffer.from(JSON.stringify(ankara.proof)) }
    ]);
    assert.equal((await client()('POST', '/api/dogrula', { raw: crossed.body, type: crossed.type })).status, 422);

    // Sahnedeki kazananlar, aynı tur ve aynı algoritmayla bağımsız hesaplanan sonuçla aynıdır.
    const expected = await draw.winnersFromBeacon(await draw.prepare(
      ankara.drawn.session.pool.map(person => ({ name: person.name })), ankara.proof.prizes, beacon(10, 'bb')
    ), beacon(10, 'bb'));
    assert.deepEqual(ankara.proof.results.map(prize => prize.winners.map(winner => winner.label)), expected.map(prize => prize.winners.map(winner => winner.label)));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('tek kayıtla kurulan eski düzen seçim istemeden İstanbul olarak çalışır', async () => {
  const { server } = createApp({
    root: __dirname,
    users: [userRecord('operator', 'operator', 'Operatör', 'operator-test')],
    store: memoryStore(90)
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const list = await (await fetch(base + '/api/cekilisler')).json();
    assert.deepEqual(list, { cekilisler: [{ id: 'istanbul', ad: 'İstanbul' }], secimGerekli: false });
    const response = await fetch(base + '/api/giris', { method: 'POST', headers: { 'X-Cekilis': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'operator', password: 'operator-test' }) });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).cekilis, 'istanbul');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

// --- Ekran ----------------------------------------------------------------

test('giriş ekranı çekilişi sorar, seçilen çekiliş her ekranda yazar', () => {
  const html = fs.readFileSync('web/index.html', 'utf8');
  const start = html.indexOf('<form id="loginForm">');
  const form = html.slice(start, html.indexOf('</form>', start));
  assert.match(form, /<div class="secimSoru" id="drawAsk">Hangi çekiliş yapılacak\?<\/div>\s*<div class="secim" id="drawChoice" role="radiogroup" aria-label="Çekiliş"><\/div>/);
  assert.ok(form.indexOf('id="drawChoice"') < form.indexOf('id="user"'), 'seçim kullanıcı adından önce gelir');
  assert.match(html, /<span class="rozet" id="drawBadge"><\/span>/);
  assert.match(html, /id="switchDraw"/);
  assert.match(html, /<h2 id="sumTitle">/);
  const source = fs.readFileSync('raffle-browser.js', 'utf8');
  assert.match(source, /if \(!picked\) \{ \$\('loginMsg'\)\.textContent = 'Önce hangi çekilişin yapılacağını seçin\.'; return; \}/);
  assert.match(source, /JSON\.stringify\(\{ cekilis: picked\.value, username:/);
  assert.match(source, /if \(chosen && chosen\.id !== cekilis\.id\) \{\s*cekilis = chosen;\s*prizes = cekilisler\.varsayilanOduller\(cekilis\.id\);/);
  assert.match(source, /prizes = cekilisler\.varsayilanOduller\(cekilis\.id\); renderPrep\(\); remember\(\); \};/);
  assert.match(source, /download\('cekilis-sonuc-' \+ cekilis\.id \+ '\.json'/);
  assert.match(source, /download\('kazananlar-' \+ cekilis\.id \+ '\.xlsx'/);
  assert.match(source, /kickerText\(last, prize, cekilis\.sonEtiket\)/);
  // Hediye ekranında alt köşe notu hiçbir çekilişte yok.
  assert.equal(/hediyeNotu|prNote/.test(source), false);
  // Görevlinin seçtiği ödül, sunucu kaydı oluşunca ilk ödüle atlamaz.
  assert.match(source, /const chosen = cur;\s*applyState\(state\);\s*if \(!session\) throw Error\('Çekiliş kaydı oluşmadı\.'\);\s*if \(chosen >= 0 && chosen < session\.results\.length\) cur = chosen;/);
});

test('imzalı kaynak dosyalarına dokunulmadı; çekiliş algoritması aynı', () => {
  const signed = JSON.parse(fs.readFileSync('yayin.json', 'utf8'));
  for (const file of signed.files) {
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file.name)).digest('hex'), file.sha256, file.name);
  }
  assert.equal(SOURCE_FILES.includes('cekilisler.js'), false);
  assert.equal(draw.VERSION, 'draw-algorithm-v2-public-drand');
});
