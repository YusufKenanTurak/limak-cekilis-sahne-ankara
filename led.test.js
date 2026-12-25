'use strict';
// Ankara LED sahnesi: yerleşim ve ekran uyumu. Çekiliş mantığına dokunulmadığını da denetler.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const vm = require('vm');
const { CEKILISLER, ETKIN_CEKILISLER } = require('./cekilisler');
const { DRAW_SCHEMAS } = require('./server/sema');

const html = fs.readFileSync('web/index.html', 'utf8');
const css = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
const led = css.slice(css.indexOf('/* ===== LED yerleşimi'));
const U = n => 'calc(var(--u)*' + n + ')';

// ekran.js'yi tarayıcı olmadan çalıştırır ve sahneye verdiği dönüşümü döndürür.
function transformFor(search, width, height) {
  const wrap = { style: {} };
  const listeners = {};
  const context = {
    location: { search },
    URLSearchParams,
    innerWidth: width,
    innerHeight: height,
    addEventListener: (name, fn) => { listeners[name] = fn; },
    document: { readyState: 'complete', documentElement: { dataset: {} }, getElementById: id => (id === 'wrap' ? wrap : null), addEventListener() {} }
  };
  vm.runInNewContext(fs.readFileSync('web/ekran.js', 'utf8'), context);
  return { transform: wrap.style.transform, esneme: context.document.documentElement.dataset.esneme, resize: listeners.resize };
}

test('LED ekranında tuval yatayda 1,8 kat sıkıştırılır ve ekranı tam kaplar', () => {
  const { transform, esneme } = transformFor('', 1920, 1080);
  assert.equal(esneme, '1.8');
  assert.equal(transform, 'translate(0.00px,0.00px) scale(0.55556,1.00000)');
  // 3456 × 0,55556 = 1920: sağda ve solda boşluk kalmaz.
  assert.ok(Math.abs(3456 * 0.55556 - 1920) < 0.1);
});

test('esneme=1 normal ekranda tuvali bozmadan, ortalayarak sığdırır', () => {
  const { transform, esneme } = transformFor('?esneme=1', 1920, 1080);
  assert.equal(esneme, '1');
  const [, x, y, sx, sy] = transform.match(/translate\(([-\d.]+)px,([-\d.]+)px\) scale\(([\d.]+),([\d.]+)\)/).map(Number);
  assert.equal(sx, sy, 'oran korunur');
  assert.equal(x, 0);
  assert.ok(Math.abs(1080 * sy + 2 * y - 1080) < 0.5, 'dikeyde ortalanır');
  assert.ok(Math.abs(3456 * sx - 1920) < 0.5, 'genişliğe sığar');
});

test('geçersiz esneme değeri LED varsayılanına döner; pencere boyutu değişince yeniden yerleşir', () => {
  for (const bad of ['?esneme=0', '?esneme=9', '?esneme=abc']) assert.equal(transformFor(bad, 1920, 1080).esneme, '1.8');
  const run = transformFor('', 1920, 1080);
  assert.equal(typeof run.resize, 'function');
});

test('sahne 3456×1080 mantıksal tuvalde; taşma kaydırmaya yol açmaz', () => {
  assert.match(led, /:root \{ --u:1\.8px; \}/);
  assert.match(led, /\.wrap \{ inset:auto; left:0; top:0; width:3456px; height:1080px; transform-origin:0 0; \}/);
  assert.match(led, /\.wrap, \.wrap \.pr, \.wrap \.cel, \.wrap \.sum \{ overflow:clip; \}/);
  // 1920 birim × 1,8 px = 3456 px.
  assert.equal(1920 * 1.8, 3456);
  assert.equal(600 * 1.8, 1080);
  assert.match(html, /<script src="ekran\.js\?v=\d+"><\/script>\s*<script src="raffle\.bundle\.js\?v=\d+"><\/script>/);
});

test('bütün düğmeler sağ sütunda: sahne, ödül, kazanan, tüm kazananlar ve yedek penceresi', () => {
  const right = U(1430);
  for (const rule of [
    /\.stage \.goRow \{ position:absolute; left:(calc\(var\(--u\)\*1430\)); top:/,
    /\.stage \.tools \{ position:absolute; left:(calc\(var\(--u\)\*1430\)); top:/,
    /\.pr \.prBtns \{ left:(calc\(var\(--u\)\*1430\)); top:/,
    /\.cel \.btnRow \{ left:(calc\(var\(--u\)\*1430\)); top:/,
    /\.sum \.btns \{ position:absolute; left:(calc\(var\(--u\)\*1430\)); top:/
  ]) {
    const found = led.match(rule);
    assert.ok(found, String(rule));
    assert.equal(found[1], right);
  }
  assert.match(led, /\.wrap \.sifirlaKart \{ position:absolute; left:calc\(var\(--u\)\*1420\); top:calc\(var\(--u\)\*26\); width:calc\(var\(--u\)\*450\);/);
  // Pencere açıkken arkadaki kutlama düğmeleri görünmez.
  assert.match(led, /\.wrap:has\(#yedekBox:not\(\[hidden\]\)\) \.cel \.btnRow \{ visibility:hidden; \}/);
  // Ana düğme her zaman yedek düğmesinin üstünde.
  assert.match(led, /\.stage \.goRow #go \{ order:1; \} \.stage \.goRow #yedek \{ order:2; \}/);
  assert.match(led, /\.cel \.btnRow #celNext \{ order:1;[^}]*\} \.cel \.btnRow #celYedek \{ order:2; \}/);
  assert.match(led, /\.pr \.prBtns #prNext \{ order:1;/);
});

test('isimler ve ödül görseli üst ortada, ödül adı sol üstte, hediye şeridi en altta', () => {
  assert.match(led, /\.reel \{ position:absolute; left:calc\(var\(--u\)\*450\); top:calc\(var\(--u\)\*18\); width:calc\(var\(--u\)\*940\); height:calc\(var\(--u\)\*250\);/);
  assert.match(led, /\.pr \.stagep, \.pr\.photoMode \.stagep, \.pr\.filmMode \.stagep, \.pr\.appleMode \.stagep \{ position:absolute; left:calc\(var\(--u\)\*660\); top:calc\(var\(--u\)\*18\); width:calc\(var\(--u\)\*520\); height:calc\(var\(--u\)\*272\);/);
  assert.match(led, /\.stage > header \{ position:absolute; left:calc\(var\(--u\)\*36\); top:calc\(var\(--u\)\*24\); width:calc\(var\(--u\)\*300\);/);
  assert.match(led, /\.pr \.top, \.pr\.appleMode \.top \{ position:absolute; left:calc\(var\(--u\)\*36\);/);
  assert.match(led, /\.cel \.txt \{ position:absolute; left:calc\(var\(--u\)\*400\); top:calc\(var\(--u\)\*22\);/);
  assert.match(led, /\.stage \.strip \{ position:absolute; left:calc\(var\(--u\)\*24\); right:calc\(var\(--u\)\*24\); width:auto; top:calc\(var\(--u\)\*540\);/);
  // Sahne önündeki eşyalar 320 birimden aşağısını kapatır: isim, görsel ve kazanan bloğu bunun üstünde biter.
  assert.ok(18 + 250 <= 320, 'isim makarası');
  assert.ok(18 + 272 <= 320, 'ödül görseli');
});

test('yedek talihli penceresi sahne tuvalinin içinde, hazırlık ekranındaki kayıt silme penceresi dışarıda', () => {
  const wrapEnd = html.indexOf('<div class="gate" id="login">');
  assert.ok(html.indexOf('id="yedekBox"') > html.indexOf('<div class="wrap" id="wrap"'));
  assert.ok(html.indexOf('id="yedekBox"') < wrapEnd);
  assert.ok(html.indexOf('id="purgeBox"') > wrapEnd);
  // Giriş formu kendi kapanış etiketiyle biter; yedek formu onun önünde durur.
  const start = html.indexOf('<form id="loginForm">');
  assert.ok(start > 0 && html.indexOf('</form>', start) > start);
});

test('sahnedeki her kimlik bir kez var; ekran kodu yalnız yazı ekler', () => {
  for (const id of ['stageNo', 'prNo', 'yedekBox', 'yedekForm', 'yedekGo', 'yedekCancel', 'go', 'yedek', 'prNext', 'prBack', 'reel', 'strip']) {
    assert.equal(html.split('id="' + id + '"').length - 1, 1, id);
  }
  const source = fs.readFileSync('raffle-browser.js', 'utf8');
  assert.match(source, /\$\('stageNo'\)\.textContent = drawNumber\(cur\);/);
  assert.match(source, /\$\('prNo'\)\.textContent = drawNumber\(index\);/);
  assert.match(source, /return total \? 'ÇEKİLİŞ ' \+ \(index \+ 1\) \+ ' \/ ' \+ total : '';/);
  assert.match(source, /instead\.className = 'yerine'; instead\.textContent = entry\.yerine \+ ' yerine';/);
});

test('bu kurulum yalnız Ankara çekilişini açar ve yalnız sahne_ankara şemasına yazar', async () => {
  assert.deepEqual([...ETKIN_CEKILISLER], ['ankara']);
  assert.equal(DRAW_SCHEMAS.ankara, 'sahne_ankara');
  const { openDbStores } = require('./server/veritabani');
  const { emptyState } = require('./server/depo');
  const asked = [];
  const pool = { query(sql) { asked.push(String(sql)); return Promise.resolve({ rows: [{ durum: emptyState(90) }] }); } };
  const stores = await openDbStores(pool, 90);
  assert.deepEqual(Object.keys(stores), ['ankara']);
  assert.equal(stores.ankara.schema, 'sahne_ankara');
  assert.ok(asked.every(sql => sql.includes('sahne_ankara.')), asked.join('\n'));
  // Ödül listesi değişmedi: 14 çekiliş.
  assert.equal(CEKILISLER.find(item => item.id === 'ankara').oduller.length, 14);
});

test('Ankara sahnesi kendi portunda ve yolunda; /cekilis-sahne süreç ve betiklerine dokunmaz', () => {
  const start = fs.readFileSync('scripts/baslat-ankara.ps1', 'utf8');
  assert.match(start, /\$env:PUBLIC_PATH = '\/cekilis'/);
  assert.match(start, /\$env:PORT = '4578'/);
  assert.equal(/4577/.test(start), false);
  const stop = fs.readFileSync('scripts/durdur-ankara.ps1', 'utf8');
  assert.match(stop, /-LocalPort 4578/);
  assert.match(stop, /'\*scripts\\baslat-ankara\.ps1\*'/);
  // Eski uygulamanın durdur.ps1 deseni ('*scripts\baslat.ps1*') bu betiğin adıyla eşleşmez.
  assert.equal('C:\\LimakCekilisAnkara\\scripts\\baslat-ankara.ps1'.includes('scripts\\baslat.ps1'), false);
  assert.equal(fs.existsSync('scripts/baslat.ps1'), false);
  assert.equal(fs.existsSync('scripts/durdur.ps1'), false);
  const rules = fs.readFileSync('scripts/iis-cekilis-ankara.rules.xml', 'utf8');
  assert.match(rules, /<match url="\^cekilis\/\(\.\*\)\$" \/>/);
  assert.match(rules, /http:\/\/127\.0\.0\.1:4578\/\{R:1\}/);
  assert.equal(/^cekilis\/(.*)$/.test('cekilis-sahne/api/giris'), false, '/cekilis-sahne bu kurala düşmez');
  assert.match(fs.readFileSync('server/index.js', 'utf8'), /HTTP_PLATFORM_PORT \|\| 4578\)/);
});

test('imzalı dosyalar depoda imzalandıkları baytlarla durur; algoritma değişmedi', () => {
  const manifest = JSON.parse(fs.readFileSync('yayin.json', 'utf8'));
  const attributes = fs.readFileSync('.gitattributes', 'utf8');
  for (const file of manifest.files) {
    assert.match(attributes, new RegExp('^' + file.name.replace(/[.]/g, '\\.') + ' -text$', 'm'), file.name);
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file.name)).digest('hex'), file.sha256, file.name);
  }
  assert.equal(manifest.algorithmVersion, 'draw-algorithm-v2-public-drand');
});

test('uzun isimler ve yedekler kutudan taşmaz: yalnız sığmayan kutu küçülür, üç nokta yok', () => {
  const source = fs.readFileSync('raffle-browser.js', 'utf8');
  // Sahnedeki kazanan ve yedek kartları ile "Tüm kazananlar" kartları sığdırılır.
  assert.match(source, /fitInside\(\$\('winners'\), '\.nm'\);\s*proof\(\);/);
  assert.match(source, /\$\('sumgrid'\)\.querySelectorAll\('\.sumcard'\)\.forEach\(card => fitInside\(card, '\.w'\)\);/);
  assert.match(source, /if \(spare\.hidden !== before\) fitInside\(\$\('winners'\), '\.nm'\);/);
  // Sığan kutuda punto değişmez: --fit önce kaldırılır, yalnız taşma varken azalır.
  assert.match(source, /box\.style\.removeProperty\('--fit'\);[\s\S]*?while \(scale > lowest && over\(\)\)/);
  // İsimlerde üç nokta kullanılmaz; punto --fit ile ölçeklenir.
  assert.match(led, /\.stage \.card \.nm \{ font-size:calc\(var\(--u\)\*24\*var\(--fit,1\)\); margin-top:0; white-space:nowrap; overflow:hidden; \}/);
  assert.match(led, /\.sumcard \.w \{ font-size:calc\(var\(--u\)\*15\*var\(--fit,1\)\); line-height:1\.15; white-space:nowrap; overflow:hidden; \}/);
  assert.equal(/\.stage \.card \.nm \{[^}]*text-overflow:ellipsis/.test(led), false);
  assert.equal(/\.sumcard \.w \{[^}]*text-overflow:ellipsis/.test(led), false);
  assert.match(led, /\.sumcard\.sik \.w small \{ display:none; \}/);
  // Kart alanı düğmelerin altında, araç düğmelerinin üstünde; dönerken yedek düğmesinin yerini de kullanır.
  assert.match(led, /\.stage \.winners \{ position:absolute; left:calc\(var\(--u\)\*1430\); top:calc\(var\(--u\)\*254\); width:calc\(var\(--u\)\*430\); min-height:0; height:calc\(var\(--u\)\*148\);/);
  assert.match(led, /\.stage:has\(#yedek\[hidden\]\) \.winners \{ top:calc\(var\(--u\)\*170\); height:calc\(var\(--u\)\*232\); \}/);
  assert.match(led, /\.stage \.tools \{ position:absolute; left:calc\(var\(--u\)\*1430\); top:calc\(var\(--u\)\*410\);/);
  assert.ok(254 + 148 <= 410 && 170 + 232 <= 410, 'kartlar araç düğmelerine binmez');
  assert.ok(410 + 2 * 44 + 10 <= 510, 'araç düğmeleri sağ alttaki kasanın üstünde biter');
  // Dönen isimler ekranına dokunulmadı.
  assert.match(led, /\.item \{ height:calc\(var\(--u\)\*86\); line-height:calc\(var\(--u\)\*86\); font-size:calc\(var\(--u\)\*64\); font-weight:900; \}/);
});

test('kutlama ekranında ana ve yedek talihlinin adı tam görünür: önce küçülür, gerekirse iki satıra bölünür', () => {
  const source = fs.readFileSync('raffle-browser.js', 'utf8');
  assert.match(source, /const fitNames = \(\) => \{ if \(!box\.hidden\) lineup\.querySelectorAll\('\.nm'\)\.forEach\(fitName\); \};/);
  assert.match(source, /requestAnimationFrame\(fitNames\);\s*setTimeout\(fitNames, 400\);/);
  assert.match(source, /document\.fonts\.ready\.then\(fitNames\)/);
  assert.match(source, /while \(size > base \* 0\.6 && el\.scrollWidth > el\.clientWidth \+ 1\)/);
  assert.match(source, /el\.classList\.add\('iki'\);/);
  assert.match(led, /\.cel \.nm \{ display:block; width:100%; font-size:calc\(var\(--u\)\*100\); line-height:1\.04; white-space:nowrap; overflow:hidden; text-overflow:clip; \}/);
  assert.match(led, /\.cel \.nm\.iki \{ white-space:normal; text-wrap:balance; overflow-wrap:normal; \}/);
  assert.equal(/\.cel \.nm \{[^}]*ellipsis/.test(led), false);
});
