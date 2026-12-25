'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { mediaKey, cardParts, giftCard, stageCard, prizeCount, kickerText, bandFontSize, ornamentLayout, STAGE_CLEAR, BAND_BOTTOM, DEFAULT_PRIZES, eskiAnkaraSirasi } = require('./raffle-browser');
const { varsayilanOduller } = require('./cekilisler');

test('hediye kartı gibi: bantta ad, altında beyaz satırda ayrıntı', () => {
  assert.deepEqual(cardParts('Limak Limra Hotel & Resort · 2 Yetişkin 3 Gece'), { name: 'Limak Limra Hotel & Resort', detail: '2 Yetişkin 3 Gece' });
  assert.deepEqual(cardParts('Limak Limra Hotel & Resort · 3 Gece'), { name: 'Limak Limra Hotel & Resort', detail: '2 Yetişkin 3 Gece' });
  assert.deepEqual(cardParts('  Limak Lara Deluxe Hotel &  Resort ·  3 Gece '), { name: 'Limak Lara Deluxe Hotel & Resort', detail: '2 Yetişkin 3 Gece' });
  assert.deepEqual(cardParts('Limak Eurasia Luxury Hotel · 2 Yetişkin 2 Gece'), { name: 'Limak Eurasia Luxury Hotel', detail: '2 Yetişkin 2 Gece' });
  assert.deepEqual(cardParts("Limak Eurasia Luxury Hotel 5'li Spa Paketi"), { name: 'Limak Eurasia Luxury Hotel', detail: "5'li Spa Paketi" });
  // Boyner tutarı başlıkta kalır, alt satıra inmez.
  assert.deepEqual(cardParts('25.000 TL Boyner Hediye Çeki'), { name: '25.000 TL Boyner Hediye Çeki', detail: '' });
  assert.deepEqual(cardParts("5'li Masaj Paketi · (Limak Ambassadore Hotel)"), { name: "5'li Masaj Paketi", detail: '(Limak Ambassadore Hotel)' });
  assert.deepEqual(cardParts("5'li Masaj Paketi · Limak Eurasia Hotel"), { name: "5'li Masaj Paketi", detail: 'Limak Eurasia Hotel' });
  assert.deepEqual(cardParts('LG 75 inç Televizyon'), { name: 'LG 75 inç Televizyon', detail: '' });
  assert.deepEqual(cardParts("Masaj Paketi (5'li)"), { name: 'Masaj Paketi', detail: "(5'li)" });
  assert.deepEqual(cardParts('Televizyon · LG 75QNED70B6 75 inç'), { name: 'Televizyon', detail: 'LG 75QNED70B6 75 inç' });
  assert.deepEqual(cardParts('iPhone 17 Pro Max'), { name: 'iPhone 17 Pro Max', detail: 'Cep Telefonu' });
  assert.deepEqual(cardParts('Tam Altın'), { name: 'Tam Altın', detail: '' });
  assert.deepEqual(cardParts('Yarım Altın'), { name: 'Yarım Altın', detail: '' });
  assert.deepEqual(cardParts(''), { name: '', detail: '' });
  assert.deepEqual(cardParts(undefined), { name: '', detail: '' });
});

test('aynı çekilişte iki ürün: hediye ekranında ikisi, sahnede sıradaki ürün', () => {
  const phones = { title: 'Cep Telefonu Çekilişi', prize: 'iPhone 17 Pro', count: 2, slots: ['iPhone 17 Pro', 'iPhone 17 Pro Max'] };
  assert.deepEqual(giftCard(phones), { name: 'iPhone 17 Pro / iPhone 17 Pro Max', detail: 'Cep Telefonu' });
  assert.deepEqual(stageCard(phones, 0), { name: 'iPhone 17 Pro', detail: 'Cep Telefonu' });
  assert.deepEqual(stageCard(phones, 1), { name: 'iPhone 17 Pro Max', detail: 'Cep Telefonu' });
  assert.deepEqual(stageCard(phones, 2), { name: 'iPhone 17 Pro Max', detail: 'Cep Telefonu' });
  const mixed = { title: 'Teknoloji Çekilişi', prize: 'iPad Air', count: 2, slots: ['iPad Air', 'AirPods Pro'] };
  assert.deepEqual(giftCard(mixed), { name: 'iPad Air / AirPods Pro', detail: 'Teknoloji' });
  assert.equal(prizeCount(phones), 2);
  assert.equal(prizeCount({ prize: 'Boyner Hediye Çeki · 25.000 TL', count: 3 }), 3);
  assert.equal(prizeCount({ prize: 'Tam Altın' }), 1);
});

test('görsel eşleştirme Türkçe küçük harfte Iphone yazımını kaçırmaz', () => {
  assert.equal(mediaKey('Iphone 17 Pro Max'), 'ıphone 17 pro max iphone 17 pro max');
  assert.match(mediaKey('Iphone 17 Pro'), /iphone\s*17\s*pro/);
  assert.match(mediaKey('Tam Altın'), /altın/);
  assert.equal(mediaKey('iPhone 17 Pro'), 'iphone 17 pro');
  assert.equal(mediaKey(undefined), '');
  const source = fs.readFileSync('raffle-browser.js', 'utf8');
  assert.equal(/toLocaleLowerCase\('tr-TR'\)\);\s*\n\s*if \(\/ipad/.test(source), false);
  assert.match(source, /const name = mediaKey\(prize && prize\.prize\);/);
  assert.match(source, /stillMedia\(mediaKey\(prize\.prize\)\)/);
});

test('bant üstü yazı: ara ödülde etiket yok, son ödülde etiket durur', () => {
  assert.equal(kickerText(false, { count: 1 }, 'BÜYÜK ÖDÜL'), '');
  assert.equal(kickerText(false, { count: 3 }, 'BÜYÜK ÖDÜL'), '');
  assert.equal(kickerText(true, { count: 1 }, 'BÜYÜK ÖDÜL'), 'BÜYÜK ÖDÜL');
  assert.equal(kickerText(true, { count: 1 }, ''), '', 'Ankara: son ödülde yazı yok');
  assert.equal(kickerText(true, { count: 2 }, 'SON ÖDÜL'), 'SON ÖDÜL · 2 KAZANAN');
  assert.equal(kickerText(true, { count: 1 }), 'BÜYÜK ÖDÜL');
});

test('iki çekilişin bütün hediyeleri kartlardaki yazıyla çıkar', () => {
  const istanbul = varsayilanOduller('istanbul').map(prize => giftCard(prize));
  assert.equal(DEFAULT_PRIZES.length, istanbul.length);
  assert.deepEqual(istanbul.slice(0, 4).map(card => card.detail), ['2 Yetişkin 3 Gece', '2 Yetişkin 3 Gece', '2 Yetişkin 3 Gece', '2 Yetişkin 3 Gece']);
  // Ankara: hediye kartlarındaki bant yazısı ve altındaki satır birebir.
  const ankara = varsayilanOduller('ankara').map(prize => [giftCard(prize).name, giftCard(prize).detail]);
  assert.deepEqual(ankara, [
    ['Limak Limra Hotel & Resort', '2 Yetişkin 3 Gece'],
    ['Limak Atlantis Deluxe Hotel & Resort', '2 Yetişkin 3 Gece'],
    ['Limak Lara Deluxe Hotel & Resort', '2 Yetişkin 3 Gece'],
    ['Limak Arcadia Sport Resort', '2 Yetişkin 3 Gece'],
    ['Limak Eurasia Luxury Hotel', '2 Yetişkin 2 Gece'],
    ['Tam Altın', ''],
    ['Tam Altın', ''],
    ["5'li Masaj Paketi", '(Limak Ambassadore Hotel)'],
    ['25.000 TL Boyner Hediye Çeki', ''],
    ['25.000 TL Boyner Hediye Çeki', ''],
    ['25.000 TL Boyner Hediye Çeki', ''],
    ['LG 75 inç Televizyon', ''],
    ['Iphone 17 Pro', 'Cep Telefonu'],
    ['Iphone 17 Pro Max', 'Cep Telefonu']
  ]);
  const onceki = [
    ...varsayilanOduller('ankara').slice(0, 7),
    { title: 'Iphone 17 Pro Çekilişi', prize: 'Iphone 17 Pro' },
    { title: 'Iphone 17 Pro Max Çekilişi', prize: 'Iphone 17 Pro Max' },
    { title: 'LG 75 inç Televizyon Çekilişi', prize: 'LG 75 inç Televizyon' },
    { title: 'Boyner Hediye Çeki Çekilişi 1', prize: '25.000 TL Boyner Hediye Çeki' },
    { title: 'Boyner Hediye Çeki Çekilişi 2', prize: '25.000 TL Boyner Hediye Çeki' },
    { title: 'Boyner Hediye Çeki Çekilişi 3', prize: '25.000 TL Boyner Hediye Çeki' },
    { title: "5'li Masaj Paketi Çekilişi", prize: "5'li Masaj Paketi · (Limak Ambassadore Hotel)" }
  ];
  assert.equal(eskiAnkaraSirasi(onceki), true);
  assert.equal(eskiAnkaraSirasi(varsayilanOduller('ankara')), false);
});

test('bant yazısı tek satıra sığacak kadar küçülür, sığmazsa iki satıra iner', () => {
  assert.deepEqual(bandFontSize(800, 1600, 70, 30), { size: 70, wrap: false });
  assert.deepEqual(bandFontSize(1600, 1600, 70, 30), { size: 70, wrap: false });
  assert.deepEqual(bandFontSize(2000, 1600, 70, 30), { size: 56, wrap: false });
  assert.deepEqual(bandFontSize(5000, 1000, 70, 30), { size: 30, wrap: true });
  assert.deepEqual(bandFontSize(0, 1000, 70, 30), { size: 70, wrap: false });
  assert.deepEqual(bandFontSize(1000, 0, 70, 30), { size: 70, wrap: false });
  assert.deepEqual(bandFontSize(1000, 900, 0, 30), { size: 0, wrap: false });
  assert.deepEqual(bandFontSize(1000, 900, 50, 80), { size: 50, wrap: true });
});

test('sahnede süsler yalnız kenarlarda durur, makaranın ve isimlerin önüne düşmez', () => {
  const stage = ornamentLayout('sahne');
  // Kartlardaki gibi üç parça: iki yıldız, bir top.
  assert.deepEqual(stage.map(item => item.kind), ['star', 'star', 'ball']);
  for (const item of stage) {
    const half = item.size / 2;
    assert.ok(item.left + half < STAGE_CLEAR[0] || item.left - half > STAGE_CLEAR[1], 'süs ortada: ' + item.left);
    assert.ok(item.len >= BAND_BOTTOM.sahne, 'top bandın arkasında kalıyor: ' + item.len);
    assert.ok(item.len + item.size < 40, 'süs makaranın hizasına iniyor: ' + item.len);
  }
  assert.ok(stage.some(item => item.left < 50) && stage.some(item => item.left > 50));
});

test('hediye ekranında süsler tavandan sarkar, topları bandın altında görünür', () => {
  const gift = ornamentLayout('hediye');
  // Hediye kartlarındaki gibi: solda büyük yıldız, sağda küçük yıldız ve top. Fazla top yok.
  assert.deepEqual(gift.map(item => [item.kind, item.left < 50 ? 'sol' : 'sag']), [['star', 'sol'], ['star', 'sag'], ['ball', 'sag']]);
  assert.ok(gift[0].size > gift[1].size, 'soldaki yıldız büyük');
  assert.ok(gift[2].len > gift[1].len, 'top kısa yıldızdan uzun ipte');
  for (const item of gift) {
    assert.ok(item.len >= BAND_BOTTOM.hediye + 2, 'top bandın arkasında kalıyor: ' + item.len);
    assert.ok(item.left < 25 || item.left > 75, 'süs hediye görselinin önüne düşüyor: ' + item.left);
    assert.ok(Number.isFinite(item.delay) && item.delay <= 0);
    assert.ok(item.swing > 0 && item.swing < 5);
  }
  const html = fs.readFileSync('web/index.html', 'utf8');
  assert.equal(/\.sus\.(silver|blue)/.test(html), false, 'yalnız altın süs');
  // Süs sınıfı bant kutusunun .top sınıfıyla çakışmaz (çakışınca top süsü bandın kurallarını alıyordu).
  assert.equal(/\.sus\.top\b/.test(html), false);
  assert.match(fs.readFileSync('raffle-browser.js', 'utf8'), /'yildiz' : 'kure'/);
  assert.deepEqual(ornamentLayout('hediye'), gift);
});

test('iki ekran da hediyeyi en üstte sarı bantta, ayrıntıyı altında gösterir', () => {
  const html = fs.readFileSync('web/index.html', 'utf8');
  const intro = html.slice(html.indexOf('<div class="pr intro" id="pr"'), html.indexOf('<div class="cel" id="cel"'));
  assert.match(intro, /<div class="susler" data-mode="hediye" aria-hidden="true"><\/div>\s*<div class="ledSus" aria-hidden="true">.*?<\/div>\s*<div class="top"><div class="noKicker" id="prNo"><\/div><div class="bant"><div class="k" id="prKicker"><\/div><div class="p" id="prName" data-max="[\d.]+" data-min="[\d.]+"><\/div><\/div><div class="dty" id="prDetail" hidden><\/div><\/div>\s*<div class="stagep">/);
  assert.equal(intro.includes("prNot"), false);
  const header = html.slice(html.indexOf('<header>'), html.indexOf('</header>'));
  // Sahnenin tepesinde "LİMAK ONE · ANKARA/İSTANBUL" yazmaz.
  assert.equal(/stageBrand|LİMAK ONE/.test(header), false);
  const summary = html.slice(html.indexOf('<div class="sum" id="sum"'), html.indexOf('<div class="pr intro" id="pr"'));
  assert.equal(summary.includes('LİMAK ONE'), false);
  assert.match(header, /<div class="noKicker" id="stageNo"><\/div>\s*<h1 class="gizli" id="title"><\/h1>\s*<div class="bant sahneBant"><div class="p" id="prize" data-max="[\d.]+" data-min="[\d.]+"><\/div><\/div>\s*<div class="dty sahneDty" id="prizeDetail" hidden><\/div>/);
  assert.match(header, /id="title"/);
  assert.match(html, /<div class="wrap" id="wrap" hidden>\s*<div class="susler" data-mode="sahne" aria-hidden="true"><\/div>\s*<div class="ledSus" aria-hidden="true">/);
  assert.match(html, /\.pr \.top, \.pr\.appleMode \.top \{ top:9vh; padding:0; \}/);
  assert.match(html, /url\(marka\/dalga\.jpg\) center\/cover/);
  assert.match(html, /\.wrap::before \{ content:""; position:absolute; inset:-3%; background:url\(marka\/cizgiler\.jpg\)/);
  assert.match(html, /prefers-reduced-motion:reduce\) \{ \.sus \{ animation:none; \}/);
  assert.match(html, /raffle\.bundle\.js\?v=36/);
  const source = fs.readFileSync('raffle-browser.js', 'utf8');
  assert.match(source, /07-masaj-istanbul\.jpg/);
  assert.match(source, /07-masaj-ankara\.jpg/);
  assert.ok(fs.existsSync('web/odul-gorselleri/07-masaj-istanbul.jpg'));
  assert.ok(fs.existsSync('web/odul-gorselleri/07-masaj-ankara.jpg'));
  assert.match(source, /\$\('prKicker'\)\.hidden = !kicker;/);
  assert.equal(source.includes('SIRADAKİ ÖDÜL'), false);
  assert.match(source, /\$\('prName'\)\.textContent = giftCard\(prize\)\.name;/);
  assert.match(source, /paintCard\(\$\('prize'\), \$\('prizeDetail'\), stageCard\(prize, opened\[cur\]\)\);/);
  assert.match(source, /panel\.hidden = false;\s*fitBand\(\$\('prName'\)\);/);
  assert.match(source, /addEventListener\('resize', \(\) => \{ reelH = 0; fitBands\(\); \}\);/);
  assert.match(source, /hangOrnaments\(\);\s*prepareClaps\(\);/);
  assert.ok(fs.existsSync('web/odul-gorselleri/13-televizyon.png'));
  // Pro Max kendi filmini arar, yoksa iPhone 17 Pro filmine, o da yoksa fotoğrafa düşer.
  assert.match(source, /iphone\\s\*17\\s\*pro\\s\*max\/\.test\(name\)\) return \{ kind: 'film', src: 'odul-gorselleri\/01-iphone-17-pro-max\.mp4', alt: 'odul-gorselleri\/01-iphone-17-pro\.mp4\?v=5'/);
  assert.match(source, /start\(media\.src, media\.alt \? fallbackFilm : fail\);/);
  assert.ok(fs.statSync('web/odul-gorselleri/01-iphone-17-pro-max.mp4').size > 100000, 'iPhone 17 Pro Max filmi var');
  assert.match(source, /t\.textContent = numbered\[index\];/);
  assert.match(source, /\[\/televizyon\|\\btv\\b\|qned\/, '13-televizyon\.png\?v=4k'\]/);
});
