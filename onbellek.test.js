'use strict';
// Ödül görselleri ve filmleri için önbellek: sıra, öncelik ve çekilişe dokunmama.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { preloadOrder } = require('./raffle-browser');

const source = fs.readFileSync('raffle-browser.js', 'utf8');

test('sıra: önce açık ödül, sonra sıradaki çekilmemiş ödül, sonra kalanlar, en son çekilmişler', () => {
  assert.deepEqual(preloadOrder(5, 0, () => false, 0), [0, 1, 2, 3, 4]);
  // Görevli 3. ödülü açtı; sıradaki çekilmemiş ödül 0.
  assert.deepEqual(preloadOrder(5, 3, () => false, 0), [3, 0, 4, 1, 2]);
  // 0 ve 1 çekildi: onlar en sona kalır.
  const done = index => index < 2;
  assert.deepEqual(preloadOrder(5, 2, done, 2), [2, 3, 4, 0, 1]);
  assert.deepEqual(preloadOrder(14, 13, index => index < 13, -1), [13, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

test('sıra her indeksi bir kez verir; bozuk girdide patlamaz', () => {
  for (const [count, current, next] of [[14, 0, 0], [14, 7, 2], [14, 13, -1], [1, 0, 0], [3, 9, 1], [3, -4, 'x']]) {
    const order = preloadOrder(count, current, () => false, next);
    assert.equal(order.length, count);
    assert.equal(new Set(order).size, count);
    assert.ok(order.every(index => Number.isInteger(index) && index >= 0 && index < count));
  }
  assert.deepEqual(preloadOrder(0, 0), []);
  assert.deepEqual(preloadOrder(undefined, 0), []);
  assert.deepEqual(preloadOrder(3, 1), [1, 2, 0]);
});

test('sahneye geçilince açık ödül ve sıradaki ödül hemen, kalanlar arka planda yüklenir', () => {
  assert.match(source, /preloadFrom\(opened\.some\(count => count > 0\) \? cur : Math\.max\(firstUndrawn\(\), 0\)\);/);
  // Görevli başka bir ödüle geçince sıra yeniden kurulur.
  assert.match(source, /cur = index;\s*sel = -1;\s*preloadFrom\(index\);/);
  // İlk iki sıradaki ödül acil (yüksek öncelik), kalanlar düşük öncelik.
  assert.match(source, /plan\.push\(\{ src: asset\.src, video: !!asset\.video, urgent: rank < 2 \}\);/);
  assert.match(source, /priority: item\.urgent \? 'high' : 'low'/);
});

test('isimler dönerken, kazanan açıklanırken ve yedek çekilirken arka plan yüklemesi bekler', () => {
  assert.match(source, /function stageBusy\(\) \{ return !!\(spinning \|\| waiting \|\| landing \|\| reserving \|\| revealing\); \}/);
  assert.match(source, /if \(!item\.urgent && \(stageBusy\(\) \|\| document\.hidden\)\) \{ await bekle\(600\); continue; \}/);
  // Aynı anda tek dosya: ağ ve çekiliş istekleri sıkışmaz.
  assert.match(source, /if \(onbellekCalisiyor\) return;\s*onbellekCalisiyor = true;/);
  assert.match(source, /if \(!item\.urgent\) await bekle\(150\);/);
});

test('önbellekteki kopya kullanılır; yoksa dosya eskisi gibi kendi adresinden açılır', () => {
  assert.match(source, /video\.src = cachedVideoSrc\(src\);/);
  assert.match(source, /const image = cachedImage\(media\.src\);/);
  assert.match(source, /const logo = cachedImage\(media\.logo\);/);
  assert.match(source, /const mask = cachedUrl\(media\.src\);/);
  assert.match(source, /return entry && entry\.durum === 'hazir' && entry\.url \? entry\.url : src;/);
  // Hata çekilişi durdurmaz: en çok iki deneme, sonra doğrudan adres.
  assert.match(source, /known\.deneme >= 2/);
  assert.match(source, /\.catch\(\(\) => \{ entry\.durum = 'hata'; \}\)/);
  assert.match(source, /catch \{ \/\* Önbellek yalnız hız içindir; hata sahneyi etkilemez\. \*\/ \}/);
  // Çok büyük dosya belleğe alınmaz; takılan indirme iki dakikada bırakılır.
  assert.match(source, /const ONBELLEK_SINIRI = 64 \* 1024 \* 1024;/);
  assert.match(source, /setTimeout\(\(\) => \{ if \(control\) control\.abort\(\); \}, 120000\)/);
});

test('önbellek çekiliş akışına dokunmaz: sunucuya yalnız medya dosyaları için gider', () => {
  const start = source.indexOf('// ---- Ödül görselleri ve filmleri için önbellek ----');
  const end = source.indexOf('function cachedImage(src)');
  const block = source.slice(start, end);
  assert.ok(start > 0 && end > start);
  assert.equal(/api\(|\/api\//.test(block), false);
  assert.equal(/session\s*=|opened\s*=|cur\s*=/.test(block), false);
});
