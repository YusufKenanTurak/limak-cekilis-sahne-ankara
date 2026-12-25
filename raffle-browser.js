'use strict';
const { Buffer } = require('buffer');
const { fetchBeacon } = require('drand-client');
const draw = require('./public-draw');
const roster = require('./roster');
const excel = require('./excel-list');
const { createSession } = require('./draw-session');
const ledgerLib = require('./ledger');
globalThis.Buffer ??= Buffer;

const makara = require('./makara');
const cekilisler = require('./cekilisler');
const SOURCE = 'kaynak/public-draw.js';
const STORE = 'limak-raffle-v4';
const LEDGER = 'limak-raffle-ledger-v1';
function stageName(prize) {
  const many = !!(prize && (Array.isArray(prize.slots) && prize.slots.length > 1 || Number(prize.count) > 1));
  if (many && String(prize.title || '').trim()) return String(prize.title).trim();
  return String(prize && (prize.prize || prize.title) || '');
}
// Hediye kartındaki gibi: bantta hediyenin adı, altında beyaz satırda ayrıntısı.
// "Limak Limra Hotel & Resort · 2 Yetişkin 3 Gece" → ad + "2 Yetişkin 3 Gece".
// Ayrıntı, " · " ayıracından, sondaki parantezden veya "5'li ..." ekinden okunur. Tutar başlıkta kalır:
// "25.000 TL Boyner Hediye Çeki".
function cardParts(text) {
  let name = String(text || '').replace(/\s+/g, ' ').trim();
  let detail = '';
  const dot = name.indexOf(' · ');
  if (dot > 0) {
    detail = name.slice(dot + 3).trim();
    name = name.slice(0, dot).trim();
  } else {
    const paren = name.match(/^(.*\S)\s*(\([^()]+\))$/);
    const pack = name.match(/^(.*?\S)\s+(\d+['’]l[iı]\s.+)$/);
    if (paren) { name = paren[1]; detail = paren[2]; }
    else if (pack) { name = pack[1]; detail = pack[2]; }
  }
  if (/(hotel|resort|otel)/i.test(name) && /\bgece\b/i.test(detail) && !/yeti[şs]kin/i.test(detail)) detail = '2 Yetişkin ' + detail;
  if (!detail && /^iphone\b/i.test(name)) detail = 'Cep Telefonu';
  return { name, detail };
}
// Görsel eşleştirme anahtarı. Türkçe küçük harfte "Iphone" → "ıphone" olur; iki yazım da aranır.
function mediaKey(text) {
  const lower = String(text || '').toLocaleLowerCase('tr-TR');
  return lower.includes('ı') ? lower + ' ' + lower.replace(/ı/g, 'i') : lower;
}
function prizeCount(prize) {
  if (prize && Array.isArray(prize.slots) && prize.slots.length > 1) return prize.slots.length;
  return Math.max(1, Number(prize && prize.count) || 1);
}
// Hediye ekranının kartı. Aynı çekilişte farklı ürünler varsa adlar yan yana yazılır.
function giftCard(prize) {
  const slots = prize && Array.isArray(prize.slots) && prize.slots.length > 1 ? prize.slots : null;
  if (!slots) return cardParts(prize && (prize.prize || prize.title));
  const parts = slots.map(cardParts);
  const same = parts.every(part => part.detail === parts[0].detail);
  const title = String(prize.title || '').replace(/\s*Çekilişi$/i, '').trim();
  return { name: parts.map(part => part.name).join(' / '), detail: same && parts[0].detail ? parts[0].detail : title };
}
// Çekiliş ekranında bant, sıradaki ürünü gösterir: önce iPhone 17 Pro, sonra iPhone 17 Pro Max.
function stageCard(prize, opened) {
  const slots = prize && Array.isArray(prize.slots) && prize.slots.length > 1 ? prize.slots : null;
  if (!slots) return giftCard(prize);
  const part = cardParts(slots[Math.min(Math.max(Number(opened) || 0, 0), slots.length - 1)]);
  return { name: part.name, detail: part.detail || giftCard(prize).detail };
}
function kickerText(last, prize, lastLabel) {
  if (!last || lastLabel === '') return '';
  const count = prizeCount(prize);
  return (lastLabel || 'BÜYÜK ÖDÜL') + (count > 1 ? ' · ' + count + ' KAZANAN' : '');
}
// Yazı tek satıra sığana kadar küçülür; en küçük boyutta da taşarsa iki satıra iner.
function bandFontSize(measured, available, max, min) {
  if (!(max > 0)) return { size: 0, wrap: false };
  const low = Math.min(min > 0 ? min : max, max);
  if (!(measured > 0) || !(available > 0) || measured <= available) return { size: max, wrap: false };
  const fitted = Math.floor(max * available / measured * 100) / 100;
  return fitted >= low ? { size: fitted, wrap: false } : { size: low, wrap: true };
}
// Ödül görsellerini önbelleğe alma sırası (indeksler). Önce açık ödül, sonra sıradaki çekilmemiş ödül,
// sonra açık ödülden başlayarak kalan çekilmemiş ödüller, en sonda çekilmiş olanlar. Her indeks bir kez.
function preloadOrder(count, current, done, next) {
  const total = Math.max(0, Math.floor(Number(count) || 0));
  if (!total) return [];
  const isDone = typeof done === 'function' ? done : () => false;
  const start = Math.min(Math.max(Math.floor(Number(current) || 0), 0), total - 1);
  const order = [start];
  if (Number.isInteger(next) && next >= 0 && next < total && next !== start) order.push(next);
  const later = [];
  for (let step = 1; step < total; step++) {
    const index = (start + step) % total;
    if (order.includes(index)) continue;
    (isDone(index) ? later : order).push(index);
  }
  return order.concat(later);
}
// Tavandan sarkan yılbaşı süsleri, hediye kartlarındaki gibi: solda uzun ipte büyük yıldız,
// sağda kısa ipte küçük yıldız ve uzun ipte altın top. İpler bandın arkasından geçer.
// "sahne" düzeninde süsler yalnız yanlarda durur, makaranın ve isimlerin önüne düşmez.
const STAGE_CLEAR = [11, 89];
const BAND_BOTTOM = { hediye: 22, sahne: 16 };
function ornamentLayout(mode) {
  const spots = mode === 'sahne'
    ? [[5.5, 24, 8, 'star'], [92, 19, 4.4, 'star'], [95.8, 29, 4.6, 'ball']]
    : [[13, 36, 12, 'star'], [83.5, 25, 6.5, 'star'], [89, 39, 7, 'ball']];
  return spots.map(([left, len, size, kind], index) => ({
    left, len, size, kind,
    delay: -(index * 1.3).toFixed(1),
    swing: kind === 'star' ? 2.2 : 1.4
  }));
}
// Yedek talihli hesapları; sunucudaki toren.holdersOf / reservePool ile aynı kural.
function reservesFor(session, index, pending) {
  return session && Array.isArray(session.yedekler) ? session.yedekler.filter(entry => entry.prize === index && entry !== pending) : [];
}
function holdersFor(session, opened, index, pending) {
  if (!session || !session.results[index]) return [];
  const list = session.results[index].winners.slice(0, (opened && opened[index]) || 0)
    .map(winner => ({ name: winner.name, label: winner.label, prize: winner.prize, yedek: false }));
  for (const entry of reservesFor(session, index, pending)) {
    const slot = list.findIndex(holder => holder.label === entry.yerine);
    if (slot >= 0) list[slot] = { name: entry.yedek.name, label: entry.yedek.label, prize: list[slot].prize, yedek: true };
  }
  return list;
}
function reservePoolFor(session, upTo) {
  if (!session) return [];
  const taken = new Set();
  session.results.forEach(prize => prize.winners.forEach(winner => { taken.add(winner.name); taken.add(winner.label); }));
  (session.yedekler || []).slice(0, upTo === undefined ? undefined : upTo).forEach(entry => { taken.add(entry.yedek.name); taken.add(entry.yedek.label); });
  return session.pool.filter(person => !taken.has(person.name));
}
// Kazananlar Excel'i: asıl kazananlar ve yedekler, Durum sütunuyla.
function winnerRows(session) {
  const rows = [['Çekiliş', 'Ödül', 'İsim', 'Durum']];
  if (!session) return rows;
  session.results.forEach((prize, index) => {
    const gone = label => reservesFor(session, index).some(entry => entry.yerine === label);
    prize.winners.forEach(winner => rows.push([prize.title, winner.prize, winner.name, gone(winner.label) ? 'Gelmedi' : 'Kazanan']));
    reservesFor(session, index).forEach(entry => rows.push([prize.title, entry.odul, entry.yedek.name, (gone(entry.yedek.label) ? 'Yedek talihli, gelmedi' : 'Yedek talihli') + ' (' + entry.yerine + ' yerine, tur ' + entry.round + ')']));
  });
  return rows;
}
function isGold(prize) {
  return /alt[ıi]n/i.test(String(prize && (prize.prize || prize.title) || ''));
}
function tickCount(previous, next, active) {
  if (!active) return 0;
  const step = Math.floor(next) - Math.floor(previous);
  if (step < 1) return 0;
  return Math.min(step, 2);
}
function tickSamples(rate) {
  const length = Math.max(1, Math.floor(rate * 0.028));
  const data = new Float32Array(length);
  let noise = 0.16;
  for (let i = 0; i < length; i++) {
    const t = i / rate;
    const env = Math.exp(-t * 150);
    noise = noise * 0.62 + (((i * 17) % 100) / 100 - 0.5) * 0.38;
    const body = Math.sin(2 * Math.PI * 2400 * t) * 0.48 + Math.sin(2 * Math.PI * 640 * t) * 0.22;
    data[i] = (body + noise * 0.45) * env;
  }
  return data;
}
function goldPieces(count) {
  const pieces = [];
  for (let i = 0; i < count; i++) {
    const duration = 3.1 + (i % 6) * 0.55;
    pieces.push({
      left: (i * 41) % 100,
      size: 1.15 + (i % 5) * 0.42,
      duration,
      delay: -((i * 0.47) % duration),
      dx: ((i % 9) - 4) * 16,
      spin: 200 + (i % 6) * 80
    });
  }
  return pieces;
}
const IDLE_SPEED = 5;
const DRAW_SPEED = makara.DRAW_SPEED;
const reelTiming = makara.reelTiming;
// Varsayılan ödüller çekilişe göre cekilisler.js içindedir. Bu ad İstanbul listesidir.
const DEFAULT_PRIZES = cekilisler.varsayilanOduller('istanbul');
// Daha önce kaydedilmiş Ankara taslakları bu sıradaydı. Aynı listeyse yeni sıraya alınır.
const ESKI_ANKARA = [
  ['Limak Limra Hotel & Resort Çekilişi', 'Limak Limra Hotel & Resort · 2 Yetişkin 3 Gece'],
  ['Limak Atlantis Deluxe Hotel Çekilişi', 'Limak Atlantis Deluxe Hotel & Resort · 2 Yetişkin 3 Gece'],
  ['Limak Lara Deluxe Hotel Çekilişi', 'Limak Lara Deluxe Hotel & Resort · 2 Yetişkin 3 Gece'],
  ['Limak Arcadia Sport Resort Çekilişi', 'Limak Arcadia Sport Resort · 2 Yetişkin 3 Gece'],
  ['Limak Eurasia Luxury Hotel Çekilişi', 'Limak Eurasia Luxury Hotel · 2 Yetişkin 2 Gece'],
  ['Tam Altın Çekilişi 1', 'Tam Altın'],
  ['Tam Altın Çekilişi 2', 'Tam Altın'],
  ['Iphone 17 Pro Çekilişi', 'Iphone 17 Pro'],
  ['Iphone 17 Pro Max Çekilişi', 'Iphone 17 Pro Max'],
  ['LG 75 inç Televizyon Çekilişi', 'LG 75 inç Televizyon'],
  ['Boyner Hediye Çeki Çekilişi 1', '25.000 TL Boyner Hediye Çeki'],
  ['Boyner Hediye Çeki Çekilişi 2', '25.000 TL Boyner Hediye Çeki'],
  ['Boyner Hediye Çeki Çekilişi 3', '25.000 TL Boyner Hediye Çeki'],
  ["5'li Masaj Paketi Çekilişi", "5'li Masaj Paketi · (Limak Ambassadore Hotel)"]
];
function eskiAnkaraSirasi(list) {
  return Array.isArray(list) && list.length === ESKI_ANKARA.length && list.every((prize, index) => prize.title === ESKI_ANKARA[index][0] && prize.prize === ESKI_ANKARA[index][1]);
}
const CLAP_COUNT = 4;
function nextClap(roll) {
  const value = Number(roll);
  const scaled = Number.isFinite(value) ? value : 0;
  const unit = scaled - Math.floor(scaled);
  return Math.min(CLAP_COUNT - 1, Math.max(0, Math.floor(unit * CLAP_COUNT)));
}
const OPENING_LEVEL = 0.5;
const SPIN_LEVEL = 0.5;
const HOLD_LEVEL = 0.2;
const CLAP_LEVEL = 1;
const CLAP_BED_LEVEL = 0.1;
const DUCK_MS = 560;
const RISE_MS = 1000;
const SYNC_GAP = 0.12;
function openingSeek(videoTime, audioTime, duration) {
  const video = Number(videoTime);
  const audio = Number(audioTime);
  if (!Number.isFinite(video) || video < 0) return null;
  const length = Number(duration);
  const end = Number.isFinite(length) && length > 0.05 ? length : Infinity;
  if (video >= end - 0.05) return null;
  if (!Number.isFinite(audio) || Math.abs(video - audio) > SYNC_GAP) return Math.min(video, end - 0.05);
  return null;
}
function musicLevel(phase) {
  if (phase === 'quiet') return CLAP_BED_LEVEL;
  if (phase === 'hold') return HOLD_LEVEL;
  if (phase === 'spin') return SPIN_LEVEL;
  return OPENING_LEVEL;
}
function duckedLevel(volume) {
  const current = Number(volume);
  if (!Number.isFinite(current) || current <= 0) return 0;
  return CLAP_BED_LEVEL;
}
function bedDuringRush(elapsed, speed, boost, drawSpeed) {
  const time = Number(elapsed);
  const pace = Number(speed);
  const burst = Number(boost);
  const draw = Number(drawSpeed);
  if (!Number.isFinite(time) || !Number.isFinite(pace) || !Number.isFinite(burst) || !Number.isFinite(draw)) return false;
  return time >= 0 && (time < burst || pace > draw);
}
function fadeShare(done) {
  const value = Number(done);
  if (!Number.isFinite(value)) return 0;
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}
const PREVIOUS_PRIZES = ['iPhone Duo Çekilişi', 'iPad Air Çekilişi', 'AirPods Pro Çekilişi', 'Kahve Makinesi Çekilişi', 'MacBook Air Çekilişi', 'Oyuncu Kulaklığı Çekilişi', 'Masaj Keyfi Çekilişi', 'Limak Ambassadore Otel Tatili Çekilişi', 'PlayStation 5 Çekilişi', 'Alışveriş Çeki Çekilişi'];

const DRAND_RELAYS = [
  'https://api.drand.sh',
  'https://drand.cloudflare.com',
  'https://api2.drand.sh',
  'https://api3.drand.sh'
];

async function drandJson(path) {
  const errors = [];
  try {
    return await Promise.any(DRAND_RELAYS.map(async relay => {
      try {
        const init = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(4000) } : {};
        const response = await fetch(relay + '/' + draw.CHAIN + path, init);
        if (!response.ok) throw Error('Rastgelelik kaynağına ulaşılamadı.');
        return await response.json();
      } catch (caught) {
        errors.push(caught);
        throw caught;
      }
    }));
  } catch {
    const known = errors.find(error => error && /Rastgelelik|tur/i.test(error.message || ''));
    throw known || Error('Rastgelelik kaynağına ulaşılamadı.');
  }
}

async function verifiedBeacon(round) {
  const body = await drandJson('/public/' + round);
  const beacon = await fetchBeacon({
    options: { disableBeaconVerification: false },
    get: async () => body,
    chain: () => ({ info: async () => ({ public_key: draw.PUBLIC_KEY, schemeID: draw.SCHEME }) })
  }, round);
  if (beacon.round !== round || !/^[0-9a-f]{64}$/.test(beacon.randomness)) throw Error('Drand imzası doğrulanamadı.');
  return { round: beacon.round, randomness: beacon.randomness };
}

async function latestRoundNumber() {
  const body = await drandJson('/public/latest');
  if (!Number.isSafeInteger(body.round) || body.round < 1) throw Error('Tur numarası doğrulanamadı.');
  return body.round;
}

async function verifiedBeaconWhenReady(round) {
  let error;
  for (let attempt = 0; attempt < 20; attempt++) {
    try { return await verifiedBeacon(round); }
    catch (caught) { error = caught; await new Promise(resolve => setTimeout(resolve, 500)); }
  }
  throw error || Error('Rastgelelik kaynağına ulaşılamadı.');
}

function boot() {
  const $ = id => document.getElementById(id);
  let people = [];
  let excluded = [];
  let cekilis = cekilisler.CEKILISLER.find(item => item.id === cekilisler.ETKIN_CEKILISLER[0]) || cekilisler.CEKILISLER[0];
  let prizes = cekilisler.varsayilanOduller(cekilis.id);
  let nextId = 1;
  let session = null;
  let ledger = [];
  let role = '';
  let durum = null;
  let syncTimer = 0;
  let frozenHash = '';
  let noteToken = 0;
  let cur = 0;
  let opened = [];
  let revealing = false;
  let report = null;
  let names = [' '];
  let pos = 0;
  let speed = 0;
  let targetSpeed = 0;
  let landing = null;
  let introFor = -1;
  let clapAudio = null;
  let openingAudio = null;
  let drawAudio = null;
  let levelToken = 0;
  let drawBed = 'spin';
  let sel = -1;
  let spinning = false;
  let stopReady = false;
  let waiting = false;
  let reserving = false;
  // Çekilmekte olan yedek, makara durana kadar kartta ve şeritte görünmez.
  let pendingReserve = null;
  let stopTimer = 0;
  let drawToken = 0;
  let curtainGo = null;
  let celebrateClip = null;
  let wakeLock = null;
  let toastTimer = 0;
  const sounds = {};
  const videoCache = {};
  const reel = $('reel');
  const items = Array.from({ length: 7 }, () => { const el = document.createElement('div'); el.className = 'item'; reel.appendChild(el); return el; });
  let reelH = 0;
  let itemH = 0;
  const bits = [];
  let fxOn = false;
  let fxLast = 0;
  const canvas = $('fx');
  const context = canvas.getContext('2d');

  function labelOf(person) {
    return person.name;
  }
  function hangOrnaments() {
    document.querySelectorAll('.susler[data-mode]').forEach(box => {
      if (box.childElementCount) return;
      ornamentLayout(box.dataset.mode).forEach(item => {
        const piece = document.createElement('i');
        piece.className = 'sus ' + (item.kind === 'star' ? 'yildiz' : 'kure');
        piece.style.left = item.left + '%';
        piece.style.setProperty('--len', item.len + 'vh');
        piece.style.setProperty('--size', item.size + 'vmin');
        piece.style.setProperty('--swing', item.swing + 'deg');
        piece.style.animationDelay = item.delay + 's';
        box.appendChild(piece);
      });
    });
  }
  function fitBand(text) {
    if (!text || !text.isConnected || !text.offsetParent) return;
    const vh = innerHeight / 100;
    const max = (Number(text.dataset.max) || 6) * vh;
    const min = (Number(text.dataset.min) || 3) * vh;
    text.classList.remove('iki');
    text.style.fontSize = max + 'px';
    const fit = bandFontSize(text.scrollWidth, text.clientWidth, max, min);
    text.style.fontSize = fit.size + 'px';
    text.classList.toggle('iki', fit.wrap);
  }
  function fitBands() {
    fitBand($('prName'));
    fitBand($('prize'));
  }
  function paintCard(nameEl, detailEl, card) {
    nameEl.textContent = card.name;
    detailEl.textContent = card.detail;
    detailEl.hidden = !card.detail;
    fitBand(nameEl);
  }
  // Seçilen çekiliş her ekranda yazar; yanlış çekilişte işlem yapılmasın.
  function paintDraw() {
    const ad = cekilis.ad.toLocaleUpperCase('tr-TR');
    $('drawBadge').textContent = ad + ' ÇEKİLİŞİ';
    $('sumTitle').textContent = 'Tüm kazananlar · ' + cekilis.ad;
  }
  function renderDrawChoice(allowed) {
    const box = $('drawChoice');
    const list = cekilisler.CEKILISLER.filter(item => !allowed || allowed.includes(item.id));
    const picked = (box.querySelector('input:checked') || {}).value;
    box.replaceChildren();
    list.forEach(item => {
      const defaults = cekilisler.varsayilanOduller(item.id);
      const label = document.createElement('label');
      label.className = 'cks';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'cekilis';
      input.value = item.id;
      input.checked = picked === item.id || list.length === 1;
      const name = document.createElement('span'); name.className = 'ad'; name.textContent = item.ad.toLocaleUpperCase('tr-TR');
      const kind = document.createElement('span'); kind.className = 'tur'; kind.textContent = 'ÇEKİLİŞİ';
      const note = document.createElement('span'); note.className = 'oz';
      note.textContent = defaults.length + ' çekiliş · ' + defaults.reduce((sum, prize) => sum + prizeCount(prize), 0) + ' hediye';
      input.onchange = () => { $('loginMsg').textContent = ''; };
      label.append(input, name, kind, note);
      box.appendChild(label);
    });
    $('drawAsk').hidden = list.length < 2;
    box.hidden = list.length < 2;
  }
  function pool() { return roster.eligible(people, excluded); }
  function winnerTotal() {
    return prizes.reduce((sum, prize) => sum + (prize.slots ? prize.slots.length : Number(prize.count) || 0), 0);
  }
  function locked() { return !!session; }
  function publicBase() {
    const raw = (document.querySelector('meta[name="public-base"]') || {}).content || '/';
    return raw === '/' ? '' : raw.replace(/\/$/, '');
  }
  async function api(path, options) {
    const opts = options || {};
    const headers = { 'X-Cekilis': '1' };
    if (typeof opts.body === 'string') headers['Content-Type'] = 'application/json';
    const response = await fetch(publicBase() + path, { method: opts.method || 'GET', headers, body: opts.body, credentials: 'same-origin' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = Error(data.error || 'İstek tamamlanamadı.');
      error.needsDistinction = data.needsDistinction;
      throw error;
    }
    return data;
  }
  function forgetBrowser() {
    try {
      localStorage.removeItem(STORE);
      localStorage.removeItem(LEDGER);
      localStorage.removeItem('limak-raffle-v3');
      sessionStorage.removeItem('limak-raffle-v3');
    } catch { /* Tarayıcı deposu kapalıysa bellektekiler durur. */ }
  }
  function scheduleSync() {
    if (!durum || !durum.canEditPrizes || !durum.excelSha256) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      api('/api/oduller', { method: 'POST', body: JSON.stringify({ prizes }) }).catch(error => { $('startNote').textContent = error.message; });
    }, 400);
  }
  function remember() {
    forgetBrowser();
    if (session) api('/api/ilerleme', { method: 'POST', body: JSON.stringify({ cur, opened }) }).catch(() => {});
    else scheduleSync();
  }
  function saveLedger() { forgetBrowser(); }
  function paintHash() {
    const box = $('excelHash');
    if (!box) return;
    if (!durum || !durum.excelSha256) {
      box.textContent = 'Dosya henüz yüklenmedi. Drive’daki kilitli Excel seçildiğinde SHA-256 burada görünür.';
      return;
    }
    const lines = ['Kilitli dosya SHA-256', durum.excelSha256];
    if (frozenHash || durum.listHash) lines.push('Liste özeti ' + (frozenHash || durum.listHash));
    if (Number.isSafeInteger(durum.announcedRound)) lines.push('Duyurulan tur ' + durum.announcedRound + (Number.isSafeInteger(durum.round) ? ' · doğrulama ' + durum.round : ' · çekiliş bir sonraki turla yapılacak'));
    if (durum.approvedBy && Number.isSafeInteger(durum.announcedRound)) lines.push('Kilit ' + durum.approvedBy + ' tarafından tur ' + durum.announcedRound + ' iken sabitlendi.');
    lines.push(durum.sheetProtected ? 'Excel yazma koruması var.' : 'Excel yazma koruması görünmüyor. Kilit, bu baytların SHA-256 değeridir.');
    if (durum.duplicateCount) lines.push(durum.duplicateCount + ' mükerrer isme şirket eki yazıldı. Dosya hash’i tüm baytları kapsar.');
    box.textContent = lines.join('\n');
  }
  function applyState(state) {
    durum = state;
    role = state.role || role;
    const chosen = state.cekilis && cekilisler.cekilisBul(state.cekilis);
    if (chosen && chosen.id !== cekilis.id) {
      cekilis = chosen;
      prizes = cekilisler.varsayilanOduller(cekilis.id);
    }
    paintDraw();
    if (Array.isArray(state.people)) people = state.people.map((person, index) => ({ id: person.id || index + 1, ...person }));
    if (Array.isArray(state.excluded)) excluded = state.excluded;
    if (Array.isArray(state.prizes) && state.prizes.length) prizes = state.prizes;
    // Kayıtlı taslak hâlâ eski Ankara sırasındaysa ilk açılış yeni varsayılanı gösterir ve kaydeder.
    if (state.canEditPrizes && eskiAnkaraSirasi(prizes)) {
      prizes = cekilisler.varsayilanOduller(cekilis.id);
      remember();
    }
    nextId = people.reduce((max, person) => Math.max(max, person.id || 0), 0) + 1;
    if (state.session) {
      session = state.session;
      opened = Array.isArray(state.opened) ? state.opened : session.results.map(() => 0);
      cur = state.cur || 0;
      names = session.pool.map(labelOf);
    }
    paintHash();
    if ($('roleNote')) $('roleNote').textContent = state.display || '';
    if ($('submitLock')) $('submitLock').hidden = !state.canSubmitLock;
    if ($('approve')) $('approve').hidden = !state.canApprove;
    if ($('reopen')) $('reopen').hidden = !state.canReopen;
    if ($('purge')) $('purge').hidden = !state.canPurge;
    if ($('exportPeople')) $('exportPeople').hidden = !state.canSeePeople;
    if ($('addxl')) $('addxl').disabled = !state.canUpload;
    if ($('file')) $('file').disabled = !state.canUpload;
  }
  function download(filename, bytes, type) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([bytes], { type }));
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1500);
  }
  function toast(text, undo) {
    $('toastText').textContent = text;
    $('toast').hidden = false;
    $('toastBtn').onclick = () => { undo(); $('toast').hidden = true; };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 7000);
  }
  function adopt(result) {
    people = result.people.map(person => person.id ? person : { id: nextId++, ...person });
    report = result;
  }
  function setBusy(busy) {
    ['addxl', 'file', 'samplePeople', 'exportPeople', 'clearpeople', 'addone', 'newname', 'surname', 'excludedFile', 'sampleExcluded', 'clearExcluded', 'addPrize', 'resetPrizes'].forEach(id => { $(id).disabled = busy; });
    $('clearResults').hidden = !busy;
  }
  function renderReport() {
    $('report').replaceChildren();
    if (!report) return;
    const note = document.createElement('div');
    if (report.error) {
      note.className = 'note err';
      note.textContent = report.src + ' yüklenemedi: ' + report.error;
    } else if (report.excelSha256) {
      note.className = 'note ok';
      note.textContent = report.src + ' alındı. ' + report.count + ' kişi. SHA-256 kutuda.';
    } else {
      note.className = 'note ' + (report.duplicates.length ? 'warn' : 'ok');
      note.textContent = report.src + ': ' + report.added.length + ' kişi eklendi.' + (report.duplicates.length ? ' ' + report.duplicates.length + ' kayıt zaten vardı.' : '');
      if (report.duplicates.length) {
        const list = document.createElement('div');
        list.className = 'muted';
        list.textContent = report.duplicates.map(labelOf).join(', ');
        note.appendChild(list);
      }
    }
    $('report').appendChild(note);
  }
  function renderPeople() {
    const list = $('people');
    list.replaceChildren();
    const query = $('search').value;
    const hits = people.filter(person => roster.matches(person, query));
    if (!people.length) { const empty = document.createElement('div'); empty.className = 'empty'; empty.textContent = 'Liste boş. Drive’daki kilitli Excel dosyasını yükleyin.'; list.appendChild(empty); return; }
    if (!hits.length) { const empty = document.createElement('div'); empty.className = 'empty'; empty.textContent = 'Eşleşen kişi yok.'; list.appendChild(empty); return; }
    const blocked = new Set(excluded.map(roster.personKey));
    hits.slice(0, 200).forEach(person => {
      const row = document.createElement('div');
      row.className = 'person';
      const index = document.createElement('span');
      index.className = 'i';
      index.textContent = String(people.indexOf(person) + 1);
      const name = document.createElement('span');
      name.className = 'nm';
      name.textContent = labelOf(person);
      row.append(index, name);
      if (blocked.has(roster.personKey(person))) { const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = 'HARİÇ'; row.appendChild(tag); }
      list.appendChild(row);
    });
  }
  function renderPrizes() {
    $('prizes').replaceChildren();
    prizes.forEach((prize, index) => {
      const prizeLocked = locked() || !!(durum && !durum.canEditPrizes);
      const block = document.createElement('div');
      block.className = 'prize-block';
      const head = document.createElement('div');
      head.className = 'prize-head';
      const no = document.createElement('div');
      no.className = 'prize-no';
      no.textContent = String(index + 1);
      const title = document.createElement('input');
      title.className = 'in';
      title.value = prize.title;
      title.disabled = prizeLocked;
      title.oninput = () => { prize.title = title.value; remember(); };
      const count = document.createElement('input');
      count.className = 'in prize-count';
      count.type = 'number';
      count.min = '1';
      count.max = '20';
      count.value = String(prize.slots ? prize.slots.length : prize.count);
      count.disabled = prizeLocked || !!prize.slots;
      count.onchange = () => { prize.count = Math.max(1, Math.min(20, Number.parseInt(count.value, 10) || 1)); count.value = String(prize.count); renderPrep(); };
      const remove = document.createElement('button');
      remove.className = 'x prize-x';
      remove.type = 'button';
      remove.textContent = '✕';
      remove.disabled = prizeLocked;
      remove.onclick = () => { prizes.splice(index, 1); renderPrep(); };
      head.append(no, title, count, remove);
      block.appendChild(head);
      const products = prize.slots || [prize.prize];
      products.forEach((value, productIndex) => {
        const row = document.createElement('div');
        row.className = 'product-row';
        const mark = document.createElement('span');
        mark.className = 'product-no';
        mark.textContent = String(productIndex + 1);
        const input = document.createElement('input');
        input.className = 'in';
        input.value = value;
        input.disabled = prizeLocked;
        input.oninput = () => {
          if (prize.slots) { prize.slots[productIndex] = input.value; prize.prize = prize.slots[0]; }
          else prize.prize = input.value;
          remember();
        };
        const drop = document.createElement('button');
        drop.className = 'x prize-x';
        drop.type = 'button';
        drop.textContent = '×';
        drop.disabled = prizeLocked || !prize.slots;
        drop.hidden = !prize.slots;
        drop.onclick = () => {
          prize.slots.splice(productIndex, 1);
          if (prize.slots.length < 2) { prize.prize = prize.slots[0] || prize.prize; prize.count = 1; prize.slots = null; }
          else { prize.prize = prize.slots[0]; prize.count = prize.slots.length; }
          renderPrep();
        };
        row.append(mark, input, document.createElement('span'), drop);
        block.appendChild(row);
      });
      const add = document.createElement('button');
      add.className = 'b add-slot';
      add.type = 'button';
      add.textContent = 'Aynı çekilişe ödül ekle';
      add.disabled = prizeLocked || products.length >= 20;
      add.onclick = () => {
        prize.slots = prize.slots ? prize.slots.slice() : [prize.prize];
        prize.slots.push('Yeni ödül');
        prize.count = prize.slots.length;
        prize.prize = prize.slots[0];
        renderPrep();
      };
      block.appendChild(add);
      $('prizes').appendChild(block);
    });
  }
  function renderExcluded() {
    $('excludedCount').textContent = excluded.length.toLocaleString('tr-TR');
    $('excludedNote').textContent = excluded.length ? 'kişi havuzun dışında' : 'hariç liste yok';
    $('clearExcluded').hidden = !excluded.length;
    $('excludedPreview').textContent = excluded.slice(0, 8).map(labelOf).join(', ');
  }
  function renderPrep() {
    const active = pool();
    $('pcount').textContent = people.length.toLocaleString('tr-TR');
    $('pcountNote').textContent = excluded.length ? active.length + ' kişi çekilişte' : '';
    $('wtotal').textContent = prizes.length + ' çekiliş · ' + winnerTotal() + ' ödül';
    const problem = session ? '' : !prizes.length ? 'En az bir çekiliş ekleyin.'
      : prizes.some(prize => prize.slots ? prize.slots.some(slot => !String(slot).trim()) || !prize.title.trim() : !String(prize.prize).trim() || !prize.title.trim()) ? 'Ödül adlarını doldurun.'
      : !people.length && !(durum && durum.count) ? 'Önce katılımcı listesini yükleyin.'
      : people.length && active.length < winnerTotal() ? 'Kazanan sayısından az uygun kişi var.'
      : '';
    const statusText = !durum || durum.status === 'bos' ? 'Drive’daki kilitli Excel dosyasını yükleyin. Hash, dosya seçilir seçilmez görünür.'
      : durum.status === 'taslak' ? 'Dosya alındı. Hash yukarıda. Kilidi başka bir kişi onaylar.'
      : durum.status === 'onay_bekliyor' ? 'Onaylayan bu hash için kilidi onaylar. Yükleyen kişi onaylayamaz.'
      : durum.status === 'kilitli' ? 'Kilit tamam. Sahne, duyurulan turun bir sonraki turunu bekler.'
      : durum.status === 'cekilis' ? 'Çekiliş kaydı duruyor. Aynı dosya ikinci tur almaz.'
      : '';
    $('startNote').textContent = problem || (people.length ? active.length + ' kişi · ' + winnerTotal() + ' ödül hazır. Bir kişi bir ödül alır.' : statusText);
    $('ledgerNote').textContent = statusText;
    const token = ++noteToken;
    if (people.length && prizes.length) draw.commitList(active.map(person => ({ name: person.name })), prizes).then(committed => {
      if (token !== noteToken) return;
      frozenHash = committed.listHash;
      paintHash();
      if (!session && $('prep').hidden) proof();
    }).catch(() => {});
    $('tostage').disabled = session ? false : !!problem || !(durum && durum.canDraw);
    if ($('submitLock')) $('submitLock').disabled = !!problem;
    if ($('approve')) $('approve').disabled = !session && !!problem;
    paintHash();
    setBusy(locked());
    if (durum && !durum.canUpload) { $('addxl').disabled = true; $('file').disabled = true; }
    renderPeople();
    renderPrizes();
    renderExcluded();
  }
  function askDistinctions(file, asExcluded, rows) {
    const box = $('report');
    box.replaceChildren();
    const note = document.createElement('div');
    note.className = 'note warn';
    note.textContent = file.name + ': aynı isim birden fazla. Şirketi sorup ismin sonuna yazın.';
    const form = document.createElement('form');
    rows.forEach(item => {
      const line = document.createElement('div');
      line.className = 'line';
      line.style.flexDirection = 'column';
      line.style.alignItems = 'stretch';
      const label = document.createElement('span');
      label.className = 'muted';
      label.textContent = 'Satır ' + item.row + ' · ' + item.name;
      const input = document.createElement('input');
      input.className = 'in';
      input.style.width = '100%';
      input.required = true;
      input.placeholder = 'Şirket';
      input.dataset.row = String(item.row);
      input.autocomplete = 'off';
      line.append(label, input);
      form.appendChild(line);
    });
    const button = document.createElement('button');
    button.className = 'b gold';
    button.type = 'submit';
    button.textContent = 'İsimlerin sonuna ekle';
    form.appendChild(button);
    form.onsubmit = event => {
      event.preventDefault();
      button.disabled = true;
      const marks = [...form.querySelectorAll('input')].map(input => ({ row: Number(input.dataset.row), suffix: input.value }));
      importFiles([file], asExcluded, marks).finally(() => { button.disabled = false; });
    };
    box.append(note, form);
  }
  async function importFiles(files, asExcluded, distinctions) {
    let asked = false;
    for (const file of files) {
      try {
        const body = new FormData();
        body.append('dosya', file, file.name);
        body.append('tur', asExcluded ? 'haric' : 'liste');
        if (distinctions) body.append('ayirt', JSON.stringify(distinctions));
        const state = await api('/api/excel', { method: 'POST', body });
        applyState(state);
        report = { src: file.name, excelSha256: asExcluded ? state.exclusionSha256 : state.excelSha256, count: asExcluded ? state.excludedCount : state.count, added: [], duplicates: [] };
      } catch (error) {
        if (error.needsDistinction) { askDistinctions(file, asExcluded, error.needsDistinction); asked = true; continue; }
        report = { error: error.message, src: file.name };
        if (distinctions) {
          const box = $('report');
          const old = box.querySelector('.note.err');
          if (old) old.remove();
          const warn = document.createElement('div');
          warn.className = 'note err';
          warn.textContent = error.message;
          box.prepend(warn);
          asked = true;
        }
      }
    }
    if (!asked) renderReport();
    renderPrep();
  }
  function measure() { reelH = reel.clientHeight; itemH = items[0].offsetHeight || reelH / 3; }
  function renderReel() {
    if (!reelH) measure();
    const base = Math.floor(pos);
    const frac = pos - base;
    items.forEach((el, index) => {
      const off = index - 3;
      const name = names[((base + off) % names.length + names.length) % names.length];
      const dist = Math.abs(off - frac);
      if (el.textContent !== name) el.textContent = name;
      el.style.transform = 'translate3d(0,' + (reelH / 2 - itemH / 2 + (off - frac) * itemH).toFixed(2) + 'px,0) scale(' + (1 - Math.min(dist, 2) * .14).toFixed(4) + ')';
      el.style.opacity = Math.max(0, 1 - dist * .38).toFixed(3);
      el.classList.toggle('mid', off === 0 && frac < .01);
    });
  }
  const HOTELS = [[/eurasia.*gece/, 'limak-eurasia-luxury'], [/eurasia/, 'limak-eurasia-luxury-spa'], [/thermal|termal/, 'limak-thermal-boutique-hotel'], [/skopje|üsküp/, 'limak-skopje-luxury'], [/cyprus|kıbrıs/, 'limak-cyprus'], [/limra/, 'limak-limra'], [/arcadia/, 'limak-arcadia'], [/atlantis/, 'limak-atlantis-deluxe-hotel-resort'], [/\blara\b/, 'limak-lara']];
  const STILLS = [[/iphone\s*17\s*pro/, '01-iphone-17-pro.svg'], [/ipad|tablet/, '02-ipad.svg'], [/airpods/, '03-airpods.png'], [/kahve|philips/, '04-kahve.png'], [/macbook|laptop|bilgisayar/, '05-macbook.png'], [/kulakl/, '06-kulaklik.png'], [/masaj|spa/, '07-spa.jpg'], [/otel|konaklama|ambassador/, '08-otel.jpg'], [/playstation|ps5/, '09-ps5.png'], [/televizyon|\btv\b|qned/, '13-televizyon.png?v=4k'], [/boyner/, '12-boyner.jpg'], [/çek|cek|alışveriş/, '10-cek.svg'], [/altın|altin/, '11-yarim-altin.png']];
  function stillPath(name) {
    // Masaj, otel eşlemesinden önce gelir: İstanbul Eurasia odası, Ankara Chiva Spa.
    if (/masaj/.test(name)) {
      if (/ambassadore/.test(name)) return 'odul-gorselleri/07-masaj-ankara.jpg';
      if (/eurasia/.test(name)) return 'odul-gorselleri/07-masaj-istanbul.jpg';
    }
    const hotel = HOTELS.find(([pattern]) => pattern.test(name));
    if (hotel) return 'odul-gorselleri/oteller/' + hotel[1] + '.jpg';
    const found = STILLS.find(([pattern]) => pattern.test(name));
    return found ? 'odul-gorselleri/' + found[1] : '';
  }
  function stillMedia(name) {
    const src = stillPath(name);
    if (!src) return { kind: 'gift', src: 'efekt/kutu.png' };
    if (/\.jpe?g$/i.test(src)) {
      const hotel = /masaj/.test(name) ? null : HOTELS.find(([pattern]) => pattern.test(name));
      if (hotel) return { kind: 'photo', src: src, logo: 'odul-gorselleri/oteller/' + hotel[1] + '-logo.png' };
      if (/boyner/.test(name)) return { kind: 'image', src: src };
      return { kind: 'photo', src: src };
    }
    return { kind: 'image', src: src };
  }
  function prizeMedia(prize) {
    const name = mediaKey(prize && prize.prize);
    if (/ipad|tablet/.test(name)) return { kind: 'apple', src: 'odul-gorselleri/02-ipad.mp4', ar: '646/1080', bg: '#fff' };
    if (/airpods/.test(name)) return { kind: 'apple', src: 'odul-gorselleri/03-airpods.mp4', ar: '1800/1050', bg: '#ececee', fade: true };
    if (/kahve|philips/.test(name)) return { kind: 'film', src: 'odul-gorselleri/04-kahve.mp4', ar: '16/9', end: 19.9 };
    if (/dyson/.test(name)) return { kind: 'film', src: 'odul-gorselleri/05-dyson.mp4', ar: '1098/618' };
    // Pro Max kendi filmini arar; dosya yoksa aynı gövdeli iPhone 17 Pro filmi oynar.
    if (/iphone\s*17\s*pro\s*max/.test(name)) return { kind: 'film', src: 'odul-gorselleri/01-iphone-17-pro-max.mp4', alt: 'odul-gorselleri/01-iphone-17-pro.mp4?v=5', ar: '16/9' };
    if (/iphone\s*17\s*pro/.test(name)) return { kind: 'film', src: 'odul-gorselleri/01-iphone-17-pro.mp4?v=5', ar: '16/9' };
    if (/iphone\s*duo|katlan/.test(name)) return { kind: 'apple', src: 'odul-gorselleri/01-iphone-duo.mp4', ar: '966/640', bg: '#fff' };
    if (/iphone/.test(name)) return { kind: 'apple', src: 'odul-gorselleri/01-iphone-17-1080.mp4', ar: '1/1', bg: '#fff' };
    return stillMedia(name);
  }
  function takeVideo(src) {
    Object.keys(videoCache).forEach(key => {
      if (key !== src && !videoCache[key].isConnected) {
        videoCache[key].removeAttribute('src');
        videoCache[key].load();
        delete videoCache[key];
      }
    });
    if (!videoCache[src]) {
      const video = document.createElement('video');
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.preload = 'auto';
      video.loop = false;
      video.onended = () => {
        video.pause();
        const at = video.duration - 0.04;
        if (Number.isFinite(at) && at > 0) {
          try { video.currentTime = at; } catch { /* Son kare ekranda kalır. */ }
        }
      };
      video.src = cachedVideoSrc(src);
      videoCache[src] = video;
    }
    return videoCache[src];
  }
  // ---- Ödül görselleri ve filmleri için önbellek ----
  // Sahneye geçilince açık ödülün ve sıradaki ödülün görseli/filmi hemen (yüksek öncelik), kalanlar
  // birer birer ve düşük öncelikle yüklenir. İsimler dönerken, kazanan açıklanırken veya yedek çekilirken
  // arka plandaki yükleme bekler; çekiliş isteklerinin önüne geçmez. Görseller çözülmüş (decode) olarak,
  // filmler bellekte (blob) tutulur; ödül açıldığında ağa yeniden gidilmez. Hata çekilişi durdurmaz:
  // önbellekte olmayan dosya eskisi gibi doğrudan adresinden açılır.
  const onbellek = new Map();
  let onbellekSira = [];
  let onbellekCalisiyor = false;
  const ONBELLEK_SINIRI = 64 * 1024 * 1024;
  const bekle = ms => new Promise(resolve => setTimeout(resolve, ms));
  function stageBusy() { return !!(spinning || waiting || landing || reserving || revealing); }
  function prizeAssets(prize) {
    const media = prize ? prizeMedia(prize) : null;
    if (!media || !media.src) return [];
    if (media.kind === 'apple' || media.kind === 'film') return [{ src: media.src, video: true }];
    return [{ src: media.src }].concat(media.logo ? [{ src: media.logo }] : []);
  }
  function preloadFrom(index) {
    try {
      const list = session ? session.results : prizes;
      if (!list || !list.length) return;
      const order = preloadOrder(list.length, index, prizeDone, firstUndrawn());
      const plan = [];
      order.forEach((at, rank) => prizeAssets(list[at]).forEach(asset => {
        if (plan.some(item => item.src === asset.src)) return;
        const known = onbellek.get(asset.src);
        if (known && (known.durum === 'hazir' || known.durum === 'yukleniyor' || known.deneme >= 2)) return;
        plan.push({ src: asset.src, video: !!asset.video, urgent: rank < 2 });
      }));
      onbellekSira = plan;
      runPreload();
    } catch { /* Önbellek yalnız hız içindir; hata sahneyi etkilemez. */ }
  }
  function warmPrize(index) { preloadFrom(index); }
  async function runPreload() {
    if (onbellekCalisiyor) return;
    onbellekCalisiyor = true;
    try {
      while (onbellekSira.length) {
        const item = onbellekSira[0];
        if (!item.urgent && (stageBusy() || document.hidden)) { await bekle(600); continue; }
        onbellekSira.shift();
        const known = onbellek.get(item.src);
        if (known && known.durum !== 'hata') continue;
        await loadAsset(item, known ? known.deneme : 0);
        if (!item.urgent) await bekle(150);
      }
    } catch { /* Sıra bir sonraki çağrıda yeniden kurulur. */ }
    finally { onbellekCalisiyor = false; }
  }
  // Dosya bir kez indirilir ve bellekte (blob) tutulur. Görsel ayrıca çözülür (decode); aynı bellek
  // adresi hem <img> hem de parıltı maskesi (CSS mask) için kullanılır, ikisi de ağa yeniden gitmez.
  function loadAsset(item, tried) {
    const entry = { durum: 'yukleniyor', img: null, url: '', deneme: (tried || 0) + 1 };
    onbellek.set(item.src, entry);
    if (typeof fetch !== 'function' || !window.URL || typeof URL.createObjectURL !== 'function') { entry.durum = 'hata'; entry.deneme = 2; return Promise.resolve(); }
    const control = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => { if (control) control.abort(); }, 120000);
    const options = { credentials: 'same-origin', cache: 'default', priority: item.urgent ? 'high' : 'low' };
    if (control) options.signal = control.signal;
    return fetch(item.src, options)
      .then(response => { if (!response.ok) throw Error('durum ' + response.status); return response.blob(); })
      .then(blob => {
        if (!blob.size || blob.size > ONBELLEK_SINIRI) throw Error('boyut');
        const url = URL.createObjectURL(blob);
        if (item.video) { entry.url = url; entry.durum = 'hazir'; return null; }
        return new Promise(resolve => {
          const image = new Image();
          image.decoding = 'async';
          const finish = ok => {
            if (ok) { entry.url = url; entry.img = image; entry.durum = 'hazir'; }
            else { URL.revokeObjectURL(url); entry.durum = 'hata'; }
            resolve();
          };
          image.onload = () => {
            if (typeof image.decode === 'function') image.decode().then(() => finish(true), () => finish(true));
            else finish(true);
          };
          image.onerror = () => finish(false);
          image.src = url;
        });
      })
      .catch(() => { entry.durum = 'hata'; })
      .finally(() => clearTimeout(timer));
  }
  // Önbellekte hazır kopya varsa onun bellek adresi, yoksa dosyanın kendi adresi.
  function cachedUrl(src) {
    const entry = onbellek.get(src);
    return entry && entry.durum === 'hazir' && entry.url ? entry.url : src;
  }
  function cachedVideoSrc(src) { return cachedUrl(src); }
  // Önbellekte çözülmüş görsel varsa o öğe kullanılır (yeniden çözülmez); yoksa yeni öğe.
  function cachedImage(src) {
    const entry = onbellek.get(src);
    if (entry && entry.durum === 'hazir' && entry.img && !entry.img.isConnected) {
      entry.img.removeAttribute('class');
      return entry.img;
    }
    const image = new Image();
    image.src = cachedUrl(src);
    return image;
  }
  function kindLabel(prize) {
    const name = String(prize || '');
    if (/spa/i.test(name)) return 'SPA';
    if (/masaj/i.test(name)) return 'MASAJ';
    if (/boyner/i.test(name)) { const amount = name.match(/\d{1,3}(?:\.\d{3})+\s*TL/i); return amount ? amount[0].toLocaleUpperCase('tr-TR') : 'HEDİYE ÇEKİ'; }
    const nights = name.match(/(\d+)\s*gece/i);
    if (nights) return nights[1] + ' GECE';
    if (/gece|hotel|resort/i.test(name)) return '3 GECE';
    if (/televizyon|\btv\b/i.test(name)) return 'TV';
    if (/iphone|telefon/i.test(name)) return 'TELEFON';
    if (/alt[ıi]n/i.test(name)) return 'ALTIN';
    return 'HEDİYE';
  }
  function shortLabel(prize) {
    const name = String(prize || '');
    if (/iphone\s*17\s*pro\s*max/i.test(name)) return name.match(/iphone/i)[0] + ' Pro Max';
    if (/iphone\s*17\s*pro/i.test(name)) return name.match(/iphone/i)[0] + ' 17 Pro';
    if (/boyner/i.test(name)) return 'Boyner Çeki';
    if (/televizyon/i.test(name)) return 'Televizyon';
    if (/masaj/i.test(name)) return "5'li Masaj";
    if (/spa/i.test(name)) return "5'li Spa Paketi";
    const hotel = name.match(/^Limak\s+(\S+)\s.*(Hotel|Resort)/i);
    if (hotel) return hotel[1] + ' Otel';
    const base = cardParts(name).name;
    const words = base.split(/\s+/);
    return words.length > 2 ? words.slice(0, 2).join(' ') : base;
  }
  function prizeDone(index) {
    return !!(session && session.results[index] && session.results[index].winners.length && (opened[index] || 0) >= session.results[index].winners.length);
  }
  function firstUndrawn() {
    const total = session ? session.results.length : prizes.length;
    for (let index = 0; index < total; index++) if (!prizeDone(index)) return index;
    return -1;
  }
  function holdWake() {
    if (!navigator.wakeLock || document.visibilityState !== 'visible' || (wakeLock && !wakeLock.released)) return;
    navigator.wakeLock.request('screen').then(lock => { wakeLock = lock; }).catch(() => {});
  }
  function sound(name) {
    try {
      const clip = new Audio('ses/' + name + '.mp3');
      clip.volume = name === 'tezahurat' ? .55 : name === 'havaifisek' ? .7 : .9;
      clip.play().catch(() => {});
      sounds[name] = clip;
    } catch { /* Ses çalmazsa kutlama yazısı durur. */ }
  }
  function prepareClaps() {
    if (clapAudio) return clapAudio;
    clapAudio = Array.from({ length: CLAP_COUNT }, (_, index) => {
      const clip = new Audio('ses/alkis-' + (index + 1) + '.mp3?v=2');
      clip.preload = 'auto';
      clip.volume = CLAP_LEVEL;
      clip.load();
      return clip;
    });
    return clapAudio;
  }
  function playClap(roll) {
    const clips = prepareClaps();
    const chosen = nextClap(roll);
    const clip = clips[chosen];
    clips.forEach((item, index) => { if (index !== chosen) item.pause(); });
    try { clip.currentTime = 0; } catch { /* Süre henüz yok. */ }
    duckDrawMusic(clip);
    const pending = clip.play();
    if (pending && pending.catch) pending.catch(() => {});
  }
  function openingClip() {
    if (openingAudio) return openingAudio;
    openingAudio = new Audio('ses/acilis.mp3?v=1');
    openingAudio.preload = 'auto';
    openingAudio.loop = false;
    openingAudio.volume = musicLevel('opening');
    openingAudio.load();
    return openingAudio;
  }
  function drawClip() {
    if (drawAudio) return drawAudio;
    drawAudio = new Audio('ses/upbeat.mp3?v=1');
    drawAudio.preload = 'auto';
    drawAudio.loop = true;
    drawAudio.volume = musicLevel('spin');
    drawAudio.load();
    return drawAudio;
  }
  function prepareBeds() {
    openingClip();
    drawClip();
  }
  function stopOpening() {
    if (openingAudio) openingAudio.pause();
  }
  function stopDrawMusic() {
    levelToken += 1;
    if (drawAudio) drawAudio.pause();
  }
  function glideVolume(clip, level, ms) {
    const target = level;
    const from = Number(clip.volume);
    const start = Number.isFinite(from) ? from : target;
    levelToken += 1;
    const token = levelToken;
    const began = performance.now();
    const step = now => {
      if (token !== levelToken) return;
      const done = ms <= 0 ? 1 : Math.min(1, (now - began) / ms);
      clip.volume = start + (target - start) * fadeShare(done);
      if (done < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function startDrawMusic() {
    const clip = drawClip();
    drawBed = 'spin';
    clip.loop = true;
    try { clip.currentTime = 0; } catch { /* Parça başı bekleniyor. */ }
    const target = musicLevel('spin');
    const from = Number(clip.volume);
    clip.play().catch(() => {});
    if (Number.isFinite(from) && from + 0.02 < target) glideVolume(clip, target, RISE_MS);
    else { levelToken += 1; clip.volume = target; }
  }
  function holdDrawMusic() {
    if (drawBed !== 'spin') return;
    drawBed = 'hold';
    glideVolume(drawClip(), musicLevel('hold'), DUCK_MS);
  }
  function quietDrawMusic() {
    if (drawBed === 'quiet') return;
    drawBed = 'quiet';
    glideVolume(drawClip(), musicLevel('quiet'), DUCK_MS);
  }
  function riseDrawMusic() {
    if (drawBed === 'spin' || drawBed === 'rise') return;
    drawBed = 'rise';
    glideVolume(drawClip(), musicLevel('spin'), RISE_MS);
  }
  function duckDrawMusic(clap) {
    if (!clap) return;
    quietDrawMusic();
    let opened = false;
    const open = () => {
      if (opened) return;
      opened = true;
      riseDrawMusic();
    };
    clap.addEventListener('ended', open, { once: true });
    const length = Number(clap.duration);
    const wait = Number.isFinite(length) && length > 0.3 ? Math.ceil(length * 1000) + 80 : 5400;
    setTimeout(open, wait);
  }
  function bindOpening(video) {
    if (video.dataset.bed === '1') return;
    video.dataset.bed = '1';
    const bed = openingClip();
    const follow = () => {
      if (video.paused && bed.paused) return;
      const at = openingSeek(video.currentTime, bed.currentTime, bed.duration);
      if (at == null) return;
      try { bed.currentTime = at; } catch { /* Ses karesi henüz yok. */ }
    };
    video.addEventListener('timeupdate', follow);
    video.addEventListener('pause', stopOpening);
    video.addEventListener('ended', stopOpening);
  }
  function closeIntro() {
    const panel = $('pr');
    const video = panel.querySelector('video');
    if (video) video.pause();
    panel.hidden = true;
    panel.className = 'pr intro';
    panel.style.removeProperty('--ar');
    panel.style.removeProperty('--bg');
    goldRain(false);
  }
  function placeStill(obj, media, prize) {
    const shine = $('prShine');
    const image = cachedImage(media.src);
    image.alt = prize.prize;
    obj.appendChild(image);
    if (media.logo) {
      const logo = cachedImage(media.logo);
      logo.className = 'plogo';
      logo.alt = '';
      obj.appendChild(logo);
    }
    if (!shine) return;
    if (media.kind === 'image') {
      shine.style.display = '';
      const mask = cachedUrl(media.src);
      shine.style.webkitMaskImage = 'url("' + mask + '")';
      shine.style.maskImage = 'url("' + mask + '")';
    } else shine.style.display = 'none';
  }
  function showIntro(index) {
    stopDrawMusic();
    const list = session ? session.results : prizes;
    const prize = list[index];
    if (!prize) return false;
    const panel = $('pr');
    const media = prizeMedia(prize);
    panel.className = 'pr intro' + (media.kind === 'photo' ? ' photoMode' : media.kind === 'apple' ? ' appleMode' : media.kind === 'film' ? ' filmMode' : '') + (media.fade ? ' vfade' : '');
    panel.style.removeProperty('--ar');
    panel.style.removeProperty('--bg');
    const last = index === list.length - 1;
    const kicker = kickerText(last, prize, cekilis.sonEtiket);
    $('prKicker').textContent = kicker;
    $('prKicker').hidden = !kicker;
    $('prNo').textContent = drawNumber(index);
    $('prName').textContent = giftCard(prize).name;
    $('prDetail').textContent = giftCard(prize).detail;
    $('prDetail').hidden = !giftCard(prize).detail;
    const obj = $('prObj');
    obj.replaceChildren();
    const shine = $('prShine');
    if (shine) shine.style.display = 'none';
    if (media.kind === 'apple' || media.kind === 'film') {
      if (media.ar) panel.style.setProperty('--ar', media.ar);
      if (media.bg) panel.style.setProperty('--bg', media.bg);
      let video = null;
      const start = (src, onFail) => {
        video = takeVideo(src);
        video.onerror = onFail;
        if (media.end) {
          const stopAt = () => {
            if (!video.isConnected) return;
            if (video.currentTime >= media.end) video.pause();
            else requestAnimationFrame(stopAt);
          };
          video.onplay = () => requestAnimationFrame(stopAt);
        } else video.onplay = null;
        obj.replaceChildren(video);
        if (video.error) onFail();
        else {
          video.pause();
          try { video.currentTime = 0; } catch { /* İlk kare henüz yok. */ }
          const current = video;
          setTimeout(() => { if (current.isConnected) current.play().catch(() => {}); }, 900);
        }
      };
      const fail = () => {
        if (!video || !video.isConnected) return;
        panel.classList.remove('appleMode', 'filmMode', 'vfade');
        panel.style.removeProperty('--ar');
        panel.style.removeProperty('--bg');
        const fallbackKicker = kickerText(last, prize, cekilis.sonEtiket);
        $('prKicker').textContent = fallbackKicker;
        $('prKicker').hidden = !fallbackKicker;
        paintCard($('prName'), $('prDetail'), giftCard(prize));
        obj.replaceChildren();
        const fallback = stillMedia(mediaKey(prize.prize));
        if (fallback.kind === 'photo') panel.classList.add('photoMode');
        placeStill(obj, fallback, prize);
      };
      const fallbackFilm = () => {
        if (!video || !video.isConnected) return;
        video.pause();
        start(media.alt, fail);
      };
      start(media.src, media.alt ? fallbackFilm : fail);
    } else placeStill(obj, media, prize);
    goldRain(isGold(prize));
    panel.hidden = false;
    fitBand($('prName'));
    introFor = index;
    return true;
  }
  function goldRain(on) {
    const panel = $('pr');
    const old = panel.querySelector('.coins');
    if (old) old.remove();
    if (!on) return;
    const layer = document.createElement('div');
    layer.className = 'coins';
    layer.setAttribute('aria-hidden', 'true');
    goldPieces(24).forEach(piece => {
      const coin = document.createElement('span');
      coin.className = 'coin';
      coin.style.left = piece.left + '%';
      coin.style.width = piece.size + 'vmin';
      coin.style.height = piece.size + 'vmin';
      coin.style.animationDuration = piece.duration + 's';
      coin.style.animationDelay = piece.delay + 's';
      coin.style.setProperty('--dx', piece.dx + 'px');
      coin.style.setProperty('--spin', piece.spin + 'deg');
      layer.appendChild(coin);
    });
    panel.appendChild(layer);
  }
  function celebrateVideo() {
    if (!celebrateClip) {
      celebrateClip = document.createElement('video');
      celebrateClip.className = 'kt';
      celebrateClip.muted = true;
      celebrateClip.playsInline = true;
      celebrateClip.preload = 'auto';
      celebrateClip.src = 'efekt/kutlama.mp4';
      celebrateClip.addEventListener('ended', () => {
        try { celebrateClip.currentTime = 4; } catch { /* Video başa alınamazsa durur. */ }
        celebrateClip.play().catch(() => {});
      });
    }
    return celebrateClip;
  }
  function closeCelebration() {
    const box = $('cel');
    if (box.hidden) return;
    box.hidden = true;
    if (celebrateClip) { celebrateClip.pause(); celebrateClip.classList.remove('on'); }
    box.replaceChildren();
  }
  function showCelebration(index, entry) {
    if (!prizeDone(index)) return;
    closeIntro();
    const prize = session.results[index];
    const box = $('cel');
    box.replaceChildren();
    const back = document.createElement('div'); back.className = 'bg';
    const mirror = document.createElement('div'); mirror.className = 'bg m';
    const shade = document.createElement('div'); shade.className = 'shade';
    const video = celebrateVideo();
    video.classList.remove('on');
    video.pause();
    try { video.currentTime = 0; } catch { /* Kutlama filmi hazır değil. */ }
    const glowL = document.createElement('div'); glowL.className = 'glow gl';
    const glowR = document.createElement('div'); glowR.className = 'glow gr';
    const giftL = document.createElement('img'); giftL.className = 'gift l'; giftL.alt = ''; giftL.src = 'efekt/paketler.png';
    const giftR = document.createElement('img'); giftR.className = 'gift r'; giftR.alt = ''; giftR.src = 'efekt/kutu.png';
    const text = document.createElement('div'); text.className = 'txt';
    const heading = document.createElement('div'); heading.className = 'k'; heading.textContent = entry ? 'YEDEK TALİHLİ' : 'TEBRİKLER';
    const people = entry ? [{ name: entry.yedek.name }] : holders(index);
    const rule = document.createElement('div'); rule.className = 'rule';
    const lineup = document.createElement('div'); lineup.className = 'names' + (people.length > 1 ? ' many' : '');
    people.forEach(winner => {
      const group = document.createElement('div'); group.className = 'wn';
      const person = document.createElement('div'); person.className = 'nm'; person.textContent = winner.name;
      group.appendChild(person);
      lineup.appendChild(group);
    });
    const ruleBottom = document.createElement('div'); ruleBottom.className = 'rule b';
    const award = document.createElement('div'); award.className = 'pz';
    const small = document.createElement('small'); small.textContent = people.length > 1 ? 'KAZANDILAR' : 'KAZANDI';
    const awardName = document.createElement('span'); awardName.textContent = stageName(prize);
    award.append(small, awardName);
    text.append(heading, rule, lineup, ruleBottom, award);
    if (entry && entry.yerine) {
      const instead = document.createElement('div'); instead.className = 'yerine'; instead.textContent = entry.yerine + ' yerine';
      text.appendChild(instead);
    }
    const next = document.createElement('button');
    next.className = 'go next nx'; next.type = 'button'; next.id = 'celNext';
    next.onclick = () => mainAction();
    const spare = document.createElement('button');
    spare.className = 'go yd'; spare.type = 'button'; spare.id = 'celYedek'; spare.textContent = 'YEDEK TALİHLİ';
    spare.hidden = !canReserve(index);
    spare.onclick = () => openReserve(index);
    const row = document.createElement('div'); row.className = 'btnRow';
    row.append(spare, next);
    box.append(back, mirror, shade, video, glowL, glowR, giftL, giftR, text, row);
    box.hidden = false;
    // Uzun isim tek satıra sığsın diye küçülür (LED tuvalinde 100 birimden 48 birime kadar).
    // Uzun isim tek satıra tam sığsın diye küçülür. Ölçü sayfa yerleşince, yazı tipi yüklenince ve
    // pencere boyu değişince yeniden alınır; kısa isimler CSS'teki puntoda kalır.
    const fitNames = () => { if (!box.hidden) lineup.querySelectorAll('.nm').forEach(fitName); };
    fitNames();
    requestAnimationFrame(fitNames);
    setTimeout(fitNames, 400);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitNames).catch(() => {});
    updateButton();
    let applauded = false;
    const applaud = () => {
      if (applauded || box.hidden) return;
      applauded = true;
      sound('havaifisek');
      playClap(Math.random());
    };
    const watchBurst = () => {
      if (applauded || box.hidden || !video.isConnected) return;
      if (video.currentTime >= 1.45) { applaud(); return; }
      requestAnimationFrame(watchBurst);
    };
    video.addEventListener('playing', () => requestAnimationFrame(watchBurst), { once: true });
    setTimeout(() => { if (!box.hidden) { video.play().catch(() => {}); video.classList.add('on'); } }, 300);
    setTimeout(() => { if (!box.hidden) { glowL.classList.add('go1'); sound('patlama'); burst(); } }, 1000);
    setTimeout(() => { if (!box.hidden) glowR.classList.add('go1'); }, 1350);
    setTimeout(() => { if (!box.hidden) sound('tezahurat'); }, 1200);
    setTimeout(applaud, 2200);
    const upcoming = nextUndrawn();
    if (upcoming >= 0) setTimeout(() => warmPrize(upcoming), 800);
  }
  function showCurtain() {
    const curtain = $('perde');
    const video = curtain.querySelector('video');
    curtain.classList.remove('out', 'playing');
    curtain.hidden = false;
    video.preload = 'auto';
    video.pause();
    try { video.currentTime = 0; } catch { /* Perde karesi bekleniyor. */ }
    if (video.dataset.posterOff !== '1') {
      video.dataset.posterOff = '1';
      video.addEventListener('playing', () => {
        video.removeAttribute('poster');
        curtain.classList.add('playing');
      });
    }
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      curtainGo = null;
      video.onended = null;
      video.onerror = null;
      curtain.onclick = null;
      stopOpening();
      const index = firstUndrawn();
      if (index >= 0) goTo(index, true);
      curtain.hidden = true;
      curtain.classList.remove('out', 'playing');
      video.pause();
    };
    const start = () => {
      if (!curtainGo) return;
      curtainGo = null;
      curtain.onclick = finish;
      video.onended = finish;
      video.onerror = finish;
      video.playbackRate = 1;
      const bed = openingClip();
      bed.loop = false;
      bed.volume = musicLevel('opening');
      try { bed.currentTime = 0; } catch { /* Açılış sesi başa alınamadı. */ }
      try { video.currentTime = 0; } catch { /* Perde karesi bekleniyor. */ }
      bindOpening(video);
      const playing = video.play();
      bed.play().catch(() => {});
      if (playing && playing.catch) playing.catch(finish);
    };
    curtainGo = start;
    curtain.onclick = start;
  }
  function backToPick() {
    if (revealing || landing || spinning || waiting) return;
    closeIntro();
    introFor = -1;
    sel = -1;
    targetSpeed = IDLE_SPEED;
    updateButton();
    renderStrip();
  }
  function landOn(name) {
    return new Promise(resolve => {
      let index = names.indexOf(name);
      if (index < 0) { names = names.concat(name); index = names.length - 1; }
      const plan = makara.landingPlan(pos, speed, reelTiming);
      names = makara.placeWinner(names, index, plan.to);
      landing = { ...plan, start: performance.now(), resolve };
    });
  }
  function burst() {
    const ratio = devicePixelRatio || 1;
    canvas.width = innerWidth * ratio;
    canvas.height = innerHeight * ratio;
    const colors = ['#f2c14e', '#ffe39a', '#ffffff', '#4f8cff', '#e8463a'];
    for (let i = 0; i < 160; i++) bits.push({ x: canvas.width * ((i * 37) % 100) / 100, y: canvas.height * .42, vx: ((i % 17) - 8) * ratio, vy: (-8 - (i % 11)) * ratio, g: .35 * ratio, s: (6 + (i % 6)) * ratio, life: 180, c: colors[i % 5] });
    if (!fxOn) { fxOn = true; requestAnimationFrame(paint); }
  }
  function paint(now) {
    const step = fxLast ? Math.min(3, (now - fxLast) / 16.7) : 1;
    fxLast = now;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (const bit of bits) {
      bit.vy += bit.g * step; bit.x += bit.vx * step; bit.y += bit.vy * step; bit.life -= step;
      context.fillStyle = bit.c; context.globalAlpha = Math.max(0, bit.life / 50); context.fillRect(bit.x, bit.y, bit.s, bit.s / 2);
    }
    context.globalAlpha = 1;
    for (let i = bits.length - 1; i >= 0; i--) if (bits[i].life <= 0) bits.splice(i, 1);
    if (bits.length) requestAnimationFrame(paint); else { context.clearRect(0, 0, canvas.width, canvas.height); fxOn = false; fxLast = 0; }
  }
  function shown(index) {
    if (!session) return [];
    return session.results[index].winners.slice(0, opened[index] || 0);
  }
  function nextUndrawn() { return firstUndrawn(); }
  // Yedek talihliler. Asıl sonuç değişmez; gelmeyen kişinin yerini yedek alır.
  function reservesOf(index) { return reservesFor(session, index, pendingReserve); }
  function replaced(index, label) {
    return reservesOf(index).some(entry => entry.yerine === label);
  }
  // Ödülü şu an elinde tutanlar: açılmış kazananlar, gelmeyenin yerine yedekle.
  function holders(index) { return holdersFor(session, opened, index, pendingReserve); }
  // Sunucudaki havuzla aynı: bütün asıl kazananlar ve önceki yedekler çıkarılır.
  function reservePool(upTo) { return reservePoolFor(session, upTo); }
  function canReserve(index) {
    return !!session && ['yonetici', 'operator'].includes(role) && prizeDone(index) && reservePool().length > 0;
  }
  function parkOn(name) {
    let index = names.indexOf(name);
    if (index < 0) { names = names.concat(name); index = names.length - 1; }
    pos = index;
    speed = 0;
    targetSpeed = 0;
    reel.classList.add('landed');
  }
  function renderStrip() {
    $('strip').replaceChildren();
    const list = session ? session.results : prizes;
    $('strip').hidden = list.length < 2;
    $('strip').classList.toggle('cok', list.length > 12);
    // Aynı hediyeden birden fazla çekiliş varsa çipte sıra yazar: Yarım Altın 1, Yarım Altın 2.
    const labels = list.map(prize => (Array.isArray(prize.slots) && prize.slots.length > 1 || Number(prize.count) > 1) ? stageName(prize) : shortLabel(prize.prize));
    const seen = {};
    const numbered = labels.map(label => {
      const total = labels.filter(other => other === label).length;
      if (total < 2) return label;
      seen[label] = (seen[label] || 0) + 1;
      return label + ' ' + seen[label];
    });
    list.forEach((prize, index) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip' + (index === cur && sel < 0 && (prizeDone(index) || introFor === cur) ? ' cur' : '') + (index === sel ? ' sel' : '');
      chip.title = stageName(prize);
      chip.onclick = () => pick(index);
      const n = document.createElement('div'); n.className = 'n'; n.textContent = kindLabel(prize.prize);
      const t = document.createElement('div'); t.className = 't'; t.textContent = numbered[index];
      const w = document.createElement('div'); w.className = 'w'; w.textContent = holders(index).map(winner => winner.name).join(', ');
      chip.append(n, t, w);
      $('strip').appendChild(chip);
    });
  }
  function revealedCount() {
    return opened.reduce((sum, value) => sum + (Number(value) || 0), 0);
  }
  function proof() {
    const total = session ? session.pool.length : pool().length;
    const left = Math.max(total - revealedCount(), 0);
    const pending = !session || session.results.some((prize, index) => (opened[index] || 0) < prize.winners.length);
    $('sub').textContent = pending ? left + ' kişiden 1 kişi açılacak.' : 'Tüm ödüller açıldı.';
    const line = $('proofLine');
    if (!line) return;
    const hash = session && session.record && session.record.listHash || frozenHash || '';
    const excelHash = session && session.record && session.record.excelSha256 || durum && durum.excelSha256 || '';
    const announced = session && session.record ? session.record.announcedRound : durum && durum.announcedRound;
    const round = session && session.record ? session.record.round : durum && durum.round;
    const algorithm = session && session.record && session.record.algorithm || durum && durum.algorithmVersion || '';
    const parts = [];
    if (excelHash) parts.push('dosya ' + excelHash);
    if (hash) parts.push('liste özeti ' + hash);
    if (Number.isSafeInteger(announced)) parts.push('duyurulan ' + announced);
    if (Number.isSafeInteger(round)) parts.push('doğrulama ' + round);
    if (algorithm) parts.push(algorithm);
    line.textContent = parts.join(' · ');
  }
  function showPrize() {
    const prize = session ? session.results[cur] : prizes[cur];
    $('title').textContent = prize.title;
    $('stageNo').textContent = drawNumber(cur);
    paintCard($('prize'), $('prizeDetail'), stageCard(prize, opened[cur]));
    $('winners').replaceChildren();
    if (session) {
      shown(cur).forEach((winner, index) => addCard(winner, index + 1, prize.winners.length > 1, replaced(cur, winner.label) ? 'gelmedi' : ''));
      reservesOf(cur).forEach(entry => addCard({ label: entry.yedek.label, prize: entry.odul }, 0, false, replaced(cur, entry.yedek.label) ? 'yedek gelmedi' : 'yedek'));
    }
    fitInside($('winners'), '.nm');
    proof();
    renderStrip();
  }
  // Kutuya sığmayan isimleri yalnız gerektiği kadar küçültür: kutunun --fit değeri 1'den başlar ve
  // bütün isimler tam görünene (taşmayana, üç nokta olmadan) kadar azalır. Sığan kutuda punto değişmez.
  // Kutlama ekranındaki isim: CSS puntosundan başlar, satırın genişliğine tam sığana kadar küçülür.
  // Tek satırda puntonun %60'ının altına inmek gerekirse isim iki dengeli satıra bölünür; iki satır
  // birlikte bir satırlık isim kadar yer kaplar. Kısa isimler CSS'teki puntoda kalır.
  function fitName(el) {
    if (!el || !el.isConnected) return;
    el.style.removeProperty('font-size');
    el.classList.remove('iki');
    if (!el.clientWidth) return;
    const base = parseFloat(getComputedStyle(el).fontSize);
    let size = base;
    while (size > base * 0.6 && el.scrollWidth > el.clientWidth + 1) {
      size *= 0.95;
      el.style.fontSize = size.toFixed(1) + 'px';
    }
    if (el.scrollWidth <= el.clientWidth + 1) return;
    el.classList.add('iki');
    size = base * 0.6;
    el.style.fontSize = size.toFixed(1) + 'px';
    const tooBig = () => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > size * 1.04 * 2.5;
    while (size > base * 0.2 && tooBig()) {
      size *= 0.95;
      el.style.fontSize = size.toFixed(1) + 'px';
    }
  }
  addEventListener('resize', () => { if (!$('cel').hidden) $('cel').querySelectorAll('.nm').forEach(fitName); });
  // Sığmıyorsa önce isimlerin altındaki küçük açıklama satırları gizlenir (sik), sonra punto küçülür.
  function fitInside(box, names, min) {
    if (!box) return;
    box.style.removeProperty('--fit');
    box.classList.remove('sik');
    if (!box.offsetParent || !box.children.length) return;
    const lowest = min || 0.3;
    const over = () => box.scrollHeight > box.clientHeight + 1 || Array.from(box.querySelectorAll(names)).some(el => el.scrollWidth > el.clientWidth + 1);
    if (box.querySelector('small') && over()) box.classList.add('sik');
    let scale = 1;
    while (scale > lowest && over()) {
      scale = Math.max(lowest, scale * 0.93);
      box.style.setProperty('--fit', scale.toFixed(3));
    }
  }
  // Sol üstteki sıra: "ÇEKİLİŞ 3 / 14". Yalnız ekrandaki yazıdır.
  function drawNumber(index) {
    const total = session ? session.results.length : prizes.length;
    return total ? 'ÇEKİLİŞ ' + (index + 1) + ' / ' + total : '';
  }
  function pick(index) {
    const total = session ? session.results.length : prizes.length;
    if (revealing || landing || spinning || waiting || index < 0 || index >= total) return;
    sel = sel === index ? -1 : index;
    updateButton();
    renderStrip();
  }
  function goTo(index, intro) {
    const total = session ? session.results.length : prizes.length;
    if (revealing || landing || spinning || index < 0 || index >= total) return false;
    stopDrawMusic();
    cur = index;
    sel = -1;
    preloadFrom(index);
    closeCelebration();
    reel.classList.remove('landed');
    $('label').textContent = '';
    $('msg').textContent = '';
    showPrize();
    if (prizeDone(cur)) {
      introFor = -1;
      closeIntro();
      $('label').textContent = 'Tebrikler!';
      parkOn(session.results[cur].winners[session.results[cur].winners.length - 1].label);
      targetSpeed = 0;
    } else if (intro) {
      targetSpeed = IDLE_SPEED;
      showIntro(cur);
    } else {
      introFor = -1;
      closeIntro();
      targetSpeed = IDLE_SPEED;
      const count = opened[cur] || 0;
      if (session && count > 0) parkOn(session.results[cur].winners[count - 1].label);
    }
    updateButton();
    renderStrip();
    remember();
    return introFor === index;
  }
  function addCard(winner, number, many, state) {
    const card = document.createElement('div');
    const reserve = /yedek/.test(state || '');
    const absent = /gelmedi/.test(state || '');
    card.className = 'card' + (reserve ? ' yedekCard' : '') + (absent ? ' gelmedi' : '');
    const no = document.createElement('div'); no.className = 'no';
    no.textContent = (reserve ? 'YEDEK TALİHLİ' : many ? number + '. KAZANAN' : 'KAZANAN') + (absent ? ' · GELMEDİ' : '');
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = winner.label;
    const pz = document.createElement('div'); pz.className = 'pz'; pz.textContent = winner.prize;
    card.append(no, nm, pz);
    $('winners').appendChild(card);
  }
  function updateButton() {
    const button = $('go');
    button.classList.remove('next', 'arm');
    button.hidden = reserving;
    button.disabled = revealing || waiting || reserving;
    let text = 'ÇEKİLİŞİ BAŞLAT';
    if (revealing || waiting) text = 'ÇEKİLİŞ';
    else if (sel >= 0 && !spinning) text = prizeDone(sel) ? 'SONUCU GÖSTER' : 'ÖDÜLÜ GÖSTER';
    else if (spinning) {
      if (stopReady) { button.classList.add('arm'); text = 'DURDUR'; }
      else { button.hidden = true; text = 'ÇEKİLİŞ'; }
    } else if (prizeDone(cur)) {
      button.classList.add('next');
      text = nextUndrawn() >= 0 ? 'SIRADAKİ ÇEKİLİŞ' : 'TÜM KAZANANLAR';
    } else if (session && (opened[cur] || 0) > 0) text = 'SONRAKİ KİŞİ';
    else if (introFor === cur) text = 'ÇEKİLİŞİ BAŞLAT';
    else {
      button.classList.add('next');
      text = firstUndrawn() >= 0 ? 'ÇEKİLİŞE BAŞLA' : 'TÜM KAZANANLAR';
    }
    if (button.textContent !== text) button.textContent = text;
    const introButton = $('prNext');
    if (introButton) {
      introButton.textContent = introFor === cur && !prizeDone(cur) && !spinning ? 'ÇEKİLİŞİ BAŞLAT' : text;
      introButton.disabled = button.disabled;
    }
    const celebrateButton = $('celNext');
    if (celebrateButton) celebrateButton.textContent = nextUndrawn() >= 0 ? 'SIRADAKİ ÇEKİLİŞ' : 'TÜM KAZANANLAR';
    const busy = revealing || waiting || spinning || landing || reserving;
    const celebrateSpare = $('celYedek');
    if (celebrateSpare) celebrateSpare.disabled = busy;
    // Sahnede: çekilişi bitmiş ödüle dönüldüyse yedek talihli yine çekilebilir.
    const spare = $('yedek');
    if (spare) {
      const before = spare.hidden;
      spare.hidden = busy || sel >= 0 || !canReserve(cur); spare.disabled = busy;
      // Yedek düğmesi açılıp kapanınca kart alanının boyu değişir; kartlar yeniden sığdırılır.
      if (spare.hidden !== before) fitInside($('winners'), '.nm');
    }
  }
  function showSummary() {
    stopDrawMusic();
    $('sumgrid').replaceChildren();
    session.results.forEach((prize, index) => {
      const card = document.createElement('div');
      card.className = 'sumcard';
      const n = document.createElement('div'); n.className = 'n'; n.textContent = 'ÇEKİLİŞ ' + (index + 1);
      const t = document.createElement('div'); t.className = 't'; t.textContent = prize.title;
      card.append(n, t);
      const winners = shown(index);
      if (!winners.length) { const wait = document.createElement('div'); wait.className = 'w'; wait.textContent = 'Henüz açıklanmadı'; card.appendChild(wait); }
      winners.forEach(winner => { const row = document.createElement('div'); row.className = 'w' + (replaced(index, winner.label) ? ' gelmedi' : ''); row.textContent = winner.label; const small = document.createElement('small'); small.textContent = replaced(index, winner.label) ? 'Gelmedi' : winner.prize; row.appendChild(small); card.appendChild(row); });
      // Yedek talihli yalnız çekildiyse görünür.
      reservesOf(index).forEach(entry => { const row = document.createElement('div'); row.className = 'w' + (replaced(index, entry.yedek.label) ? ' gelmedi' : ''); row.textContent = entry.yedek.label; const small = document.createElement('small'); small.textContent = replaced(index, entry.yedek.label) ? 'Yedek talihli · gelmedi' : 'Yedek talihli · ' + entry.yerine + ' yerine'; row.appendChild(small); card.appendChild(row); });
      $('sumgrid').appendChild(card);
    });
    $('sum').hidden = false;
    $('sumgrid').querySelectorAll('.sumcard').forEach(card => fitInside(card, '.w'));
  }
  function enterStage() {
    $('prep').hidden = true;
    $('wrap').hidden = false;
    $('sum').hidden = true;
    $('msg').textContent = '';
    names = (session ? session.pool : pool()).map(labelOf);
    if (!names.length) names = [' '];
    const total = session ? session.results.length : prizes.length;
    cur = Math.min(Math.max(cur, 0), Math.max(total - 1, 0));
    measure();
    if (opened.some(count => count > 0)) {
      goTo(cur);
      if (prizeDone(cur)) showCelebration(cur);
    } else {
      showCurtain();
    }
    // Açık ödülün ve sıradakinin görselleri hemen, kalanlar arka planda önbelleğe alınır.
    preloadFrom(opened.some(count => count > 0) ? cur : Math.max(firstUndrawn(), 0));
    if (!session) showCommitment();
  }
  async function showCommitment() {
    try {
      const committed = await draw.commitList(pool().map(person => ({ name: person.name })), prizes);
      frozenHash = committed.listHash;
      if (!session) proof();
    } catch { frozenHash = ''; }
  }
  async function ensureSession() {
    if (session) return;
    const state = await api('/api/cekilis', { method: 'POST', body: '{}' });
    // Sunucu yeni kayıtta ilk ödülü gösterir. Görevli başka bir ödülü açtıysa o ödülde kalınır;
    // kazananlar tur değerinden gelir, açılış sırası sonucu değiştirmez.
    const chosen = cur;
    applyState(state);
    if (!session) throw Error('Çekiliş kaydı oluşmadı.');
    if (chosen >= 0 && chosen < session.results.length) cur = chosen;
    names = session.pool.map(labelOf);
    if (!opened.length) opened = session.results.map(() => 0);
    showPrize();
    setBusy(true);
    proof();
    forgetBrowser();
  }
  async function beginSpin() {
    if (spinning || waiting || revealing || landing) return;
    waiting = true;
    closeIntro();
    introFor = -1;
    $('msg').textContent = '';
    updateButton();
    startDrawMusic();
    try {
      if (!session) {
        $('label').textContent = 'Kaynak doğrulanıyor';
        await ensureSession();
      }
      if (prizeDone(cur)) {
        stopDrawMusic();
        showCelebration(cur);
        return;
      }
      spinning = true;
      stopReady = false;
      targetSpeed = DRAW_SPEED;
      reel.classList.remove('landed');
      $('label').textContent = 'Kazanan belirleniyor';
      const token = ++drawToken;
      clearTimeout(stopTimer);
      stopTimer = setTimeout(() => {
        if (token === drawToken && spinning) { stopReady = true; updateButton(); }
      }, 1500);
    } catch (error) {
      spinning = false;
      stopReady = false;
      targetSpeed = IDLE_SPEED;
      $('label').textContent = '';
      $('msg').textContent = error.message || 'Çekiliş yapılamadı.';
      showIntro(cur);
    } finally {
      waiting = false;
      updateButton();
    }
  }
  async function finishSpin() {
    if (!spinning || !stopReady || revealing || !session) return;
    stopReady = false;
    spinning = false;
    clearTimeout(stopTimer);
    revealing = true;
    holdDrawMusic();
    const token = drawToken;
    updateButton();
    try {
      const winners = session.results[cur].winners;
      const next = opened[cur] || 0;
      if (next >= winners.length) return;
      $('label').textContent = winners.length > 1 ? (next + 1) + '. ödül' : 'Kazanan belirleniyor';
      reel.classList.remove('landed');
      targetSpeed = DRAW_SPEED;
      await landOn(winners[next].label);
      if (token !== drawToken) return;
      reel.classList.add('landed');
      opened[cur] = next + 1;
      showPrize();
      burst();
      if ((opened[cur] || 0) < winners.length) {
        $('label').textContent = 'Sıradaki kişi';
        targetSpeed = IDLE_SPEED;
        remember();
      } else {
        $('label').textContent = 'Tebrikler!';
        targetSpeed = 0;
        remember();
        await new Promise(resolve => setTimeout(resolve, 700));
        if (token === drawToken && prizeDone(cur)) showCelebration(cur);
      }
    } catch (error) {
      targetSpeed = IDLE_SPEED;
      $('msg').textContent = error.message || 'Çekiliş yapılamadı.';
    } finally {
      revealing = false;
      updateButton();
    }
  }
  let audioCtx = null;
  let tickBuffer = null;
  function armAudio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      if (!tickBuffer) {
        const data = tickSamples(audioCtx.sampleRate);
        const buffer = audioCtx.createBuffer(1, data.length, audioCtx.sampleRate);
        buffer.getChannelData(0).set(data);
        tickBuffer = buffer;
      }
    } catch { /* Tarayıcı sesi kapattıysa makara sessiz döner. */ }
  }
  function playTick() {
    if (!audioCtx || !tickBuffer) return;
    const source = audioCtx.createBufferSource();
    const gain = audioCtx.createGain();
    source.buffer = tickBuffer;
    gain.gain.value = 0.22;
    source.connect(gain);
    gain.connect(audioCtx.destination);
    try { source.start(); } catch { /* Tıkır atlanır, dönüş sürer. */ }
  }
  function openReserve(index) {
    if (!canReserve(index) || revealing || waiting || spinning || landing || reserving) return;
    const list = holders(index);
    const prize = session.results[index];
    $('yedekTitle').textContent = 'Yedek talihli · ' + giftCard(prize).name;
    $('yedekText').textContent = (list.length > 1 ? 'Gelmeyen kazananı seçin. ' : list[0].label + ' gelmediyse ') +
      'yerine yedek talihli çekilir. Yedek, henüz ödül almamış kişiler arasından yeni drand turuyla seçilir ve olay kaydına yazılır. Asıl sonuç dosyası değişmez.';
    const pickBox = $('yedekPick');
    pickBox.replaceChildren();
    list.forEach((holder, slot) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio'; input.name = 'yerine'; input.value = holder.label; input.checked = list.length === 1 || slot === 0;
      const text = document.createElement('span'); text.textContent = holder.label + (holder.yedek ? ' (yedek talihli)' : '');
      label.append(input, text);
      pickBox.appendChild(label);
    });
    pickBox.hidden = list.length < 2;
    $('yedekMsg').textContent = '';
    $('yedekBox').dataset.prize = String(index);
    $('yedekBox').hidden = false;
    $('yedekGo').focus();
  }
  function closeReserve() {
    $('yedekBox').hidden = true;
    $('yedekMsg').textContent = '';
  }
  async function drawReserve(index, yerine) {
    reserving = true;
    $('yedekGo').disabled = true;
    updateButton();
    let entry;
    try {
      const state = await api('/api/yedek', { method: 'POST', body: JSON.stringify({ prize: index, yerine }) });
      // Yalnız yedek listesi alınır; ekrandaki açılış durumu (opened, cur) olduğu gibi kalır.
      if (state.session) session.yedekler = state.session.yedekler || [];
      entry = session.yedekler[session.yedekler.length - 1];
      if (!entry || entry.prize !== index || entry.yerine !== yerine) throw Error('Yedek talihli kaydı alınamadı. Ekranı yenileyin.');
      pendingReserve = entry;
      closeReserve();
    } catch (error) {
      $('yedekMsg').textContent = error.message || 'Yedek talihli çekilemedi.';
      reserving = false;
      $('yedekGo').disabled = false;
      updateButton();
      return;
    }
    $('yedekGo').disabled = false;
    try {
      closeCelebration();
      closeIntro();
      $('sum').hidden = true;
      cur = index;
      sel = -1;
      showPrize();
      // Makarada yalnız yedek havuzu döner: asıl kazananlar ve önceki yedekler yok.
      const before = session.yedekler.indexOf(entry);
      names = reservePool(before).map(labelOf);
      if (!names.length) names = [entry.yedek.label];
      $('sub').textContent = 'Yedek talihli, ödül almamış kişiler arasından çekiliyor.';
      reelH = 0;
      reel.classList.remove('landed');
      $('label').textContent = 'Yedek talihli belirleniyor';
      targetSpeed = DRAW_SPEED;
      startDrawMusic();
      updateButton();
      await new Promise(resolve => setTimeout(resolve, 2600));
      holdDrawMusic();
      await landOn(entry.yedek.label);
      reel.classList.add('landed');
      $('label').textContent = 'Yedek talihli';
      pendingReserve = null;
      burst();
      showPrize();
      remember();
      await new Promise(resolve => setTimeout(resolve, 700));
      names = session.pool.map(labelOf);
      parkOn(entry.yedek.label);
      showCelebration(index, entry);
    } finally {
      pendingReserve = null;
      reserving = false;
      updateButton();
    }
  }
  function mainAction() {
    armAudio();
    if (reserving) return;
    if (curtainGo) { curtainGo(); return; }
    if (revealing || landing) return;
    if (spinning) { if (stopReady) finishSpin(); return; }
    if (sel >= 0) {
      const chosen = sel;
      const done = prizeDone(chosen);
      goTo(chosen, !done);
      if (done) showCelebration(chosen);
      return;
    }
    if (prizeDone(cur)) {
      const next = nextUndrawn();
      if (next < 0) { closeCelebration(); showSummary(); return; }
      closeCelebration();
      goTo(next, true);
      return;
    }
    if (session && (opened[cur] || 0) > 0) { beginSpin(); return; }
    if (introFor !== cur) {
      const next = firstUndrawn();
      if (next < 0) showSummary();
      else goTo(next, true);
      return;
    }
    beginSpin();
  }

  $('source').href = 'kanit.html';
  $('source').addEventListener('click', event => { event.preventDefault(); window.open(publicBase() + '/' + SOURCE, '_blank', 'noopener'); });
  renderPrep();
  $('addxl').onclick = () => $('file').click();
  $('drop').onclick = () => $('file').click();
  $('file').onchange = () => { importFiles([...$('file').files], false); $('file').value = ''; };
  ['dragenter', 'dragover'].forEach(name => $('drop').addEventListener(name, event => { event.preventDefault(); $('drop').classList.add('over'); }));
  ['dragleave', 'drop'].forEach(name => $('drop').addEventListener(name, event => { event.preventDefault(); $('drop').classList.remove('over'); }));
  $('drop').addEventListener('drop', event => importFiles([...event.dataTransfer.files], false));
  $('samplePeople').onclick = () => download('katilimci-ornek.xlsx', excel.xlsxBytes('Katılımcılar', [['İsim', 'Soyisim'], ['Ayşe', 'Yılmaz'], ['Mehmet', 'Kaya']]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  $('sampleExcluded').onclick = () => download('haric-liste-ornek.xlsx', excel.xlsxBytes('Hariç', [['İsim', 'Soyisim'], ['Zeynep', 'Demir']]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  $('exportPeople').onclick = () => download('katilimcilar.xlsx', excel.xlsxBytes('Katılımcılar', [['İsim', 'Soyisim'], ...people.map(person => [person.firstName, person.name.slice(person.firstName.length).trim()])]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  $('exportWinners').onclick = () => {
    if (!session) return;
    const rows = winnerRows(session);
    download('kazananlar-' + cekilis.id + '.xlsx', excel.xlsxBytes('Kazananlar', rows), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };
  $('clearpeople').onclick = async () => {
    if (!people.length || !confirm('Yüklü dosya kaldırılacak. Çekiliş yapılmışsa kayıt durur.')) return;
    try { applyState(await api('/api/temizle', { method: 'POST', body: '{}' })); report = null; renderReport(); renderPrep(); }
    catch (error) { report = { error: error.message, src: 'Liste' }; renderReport(); }
  };
  $('addone').onclick = () => { report = { error: 'Kişi yalnız Drive’daki kilitli Excel dosyasından gelir.', src: 'Liste' }; renderReport(); };
  $('newname').onkeydown = event => { if (event.key === 'Enter') $('addone').click(); };
  $('search').oninput = renderPeople;
  $('excludedFile').onchange = () => { importFiles([...$('excludedFile').files], true); $('excludedFile').value = ''; };
  $('clearExcluded').onclick = async () => {
    try { applyState(await api('/api/haric-kaldir', { method: 'POST', body: '{}' })); }
    catch (error) { $('excludedNote').textContent = error.message; }
    renderPrep();
  };
  $('addPrize').onclick = () => { prizes.push({ title: 'Yeni çekiliş', prize: 'Yeni ödül', count: 1, slots: null }); renderPrep(); };
  $('resetPrizes').onclick = () => { if (locked()) return; prizes = cekilisler.varsayilanOduller(cekilis.id); renderPrep(); remember(); };
  $('clearResults').onclick = () => { $('startNote').textContent = 'Çekiliş kaydı sunucuda durur. Kişi listesi tarayıcıya yazılmaz.'; };
  $('tostage').onclick = () => {
    holdWake();
    const root = document.documentElement;
    if (!document.fullscreenElement) {
      const request = root.requestFullscreen || root.webkitRequestFullscreen;
      if (request) { try { const pending = request.call(root); if (pending && pending.catch) pending.catch(() => {}); } catch { /* Tam ekran reddedilirse sahne yine açılır. */ } }
    }
    enterStage();
  };
  $('go').onclick = () => mainAction();
  $('prNext').onclick = () => mainAction();
  $('prBack').onclick = () => backToPick();
  document.addEventListener('visibilitychange', () => { if ($('prep').hidden) holdWake(); });
  $('setup').onclick = () => {
    if (revealing || landing || spinning || waiting) return;
    closeIntro();
    closeCelebration();
    const curtainVideo = $('perde').querySelector('video');
    if (curtainVideo) curtainVideo.pause();
    stopOpening();
    stopDrawMusic();
    $('perde').hidden = true;
    $('lo').hidden = true;
    curtainGo = null;
    $('sum').hidden = true;
    $('wrap').hidden = true;
    $('prep').hidden = false;
    targetSpeed = 0;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    renderPrep();
    remember();
  };
  async function saveResult() {
    if (!session) return;
    try {
      const proofFile = await api('/api/sonuc');
      download('cekilis-sonuc-' + cekilis.id + '.json', new TextEncoder().encode(JSON.stringify(proofFile, null, 2)), 'application/json');
    } catch (error) {
      const note = error.message || 'Sonuç dosyası indirilemedi.';
      if (!$('sum').hidden) $('auditMsg').textContent = note;
      else $('msg').textContent = note;
    }
  }
  $('saveResult').onclick = saveResult;
  $('saveResultSum').onclick = saveResult;
  $('sumb').onclick = () => { if (session) showSummary(); };
  $('sumclose').onclick = () => { $('sum').hidden = true; };
  $('fs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  $('auditFile').onchange = () => {
    $('auditMsg').textContent = 'Kişi listesi tarayıcıda saklanmaz. Hesap açmadan doğrulama sayfasına gidin; aynı Excel’i ve sonuç dosyasını birlikte seçin.';
    $('auditFile').value = '';
  };
  addEventListener('keydown', event => {
    if (!$('prep').hidden || !$('yedekBox').hidden || reserving) return;
    if (event.target && (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA')) return;
    if ((event.key === 'Enter' || event.key === ' ') && curtainGo) { event.preventDefault(); curtainGo(); }
    else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); $('go').click(); }
    else if (event.key === 'f' || event.key === 'F') $('fs').click();
    else if (event.key === 'Escape' && !document.fullscreenElement) $('setup').click();
    else if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && $('sum').hidden && !revealing && !landing && !spinning && !waiting) { event.preventDefault(); goTo(cur + (event.key === 'ArrowRight' ? 1 : -1)); }
  });
  addEventListener('resize', () => { reelH = 0; fitBands(); });
  addEventListener('pointerdown', armAudio);
  let last = performance.now();
  (function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000);
    last = now;
    const before = pos;
    if (landing) {
      const elapsed = (now - landing.start) / 1000;
      const motion = makara.landingMotion(elapsed, landing, reelTiming);
      speed = motion.speed;
      pos = motion.pos;
      if (bedDuringRush(elapsed, speed, reelTiming.boost, reelTiming.draw)) quietDrawMusic();
      if (motion.settled) { pos = landing.to; const done = landing.resolve; landing = null; speed = 0; targetSpeed = 0; done(); }
    } else if (!$('wrap').hidden) { speed += (targetSpeed - speed) * Math.min(1, dt * (targetSpeed > speed ? 6 : 2.5)); pos += speed * dt; }
    const hearing = (spinning || landing || reserving) && speed > 0.4 && $('sum').hidden && $('pr').hidden && $('cel').hidden;
    for (let i = 0; i < tickCount(before, pos, hearing); i++) playTick();
    if (!$('wrap').hidden && $('sum').hidden && $('pr').hidden && $('cel').hidden) renderReel();
    requestAnimationFrame(frame);
  })(last);
  $('logout').onclick = async () => {
    try { await api('/api/cikis', { method: 'POST', body: '{}' }); } catch { /* Çıkış yine de ekranı kapatır. */ }
    location.reload();
  };
  $('loginForm').onsubmit = async event => {
    event.preventDefault();
    $('loginMsg').textContent = '';
    const picked = document.querySelector('#drawChoice input[name="cekilis"]:checked');
    if (!picked) { $('loginMsg').textContent = 'Önce hangi çekilişin yapılacağını seçin.'; return; }
    try {
      applyState(await api('/api/giris', { method: 'POST', body: JSON.stringify({ cekilis: picked.value, username: $('user').value, password: $('pass').value }) }));
      $('login').hidden = true;
      $('prep').hidden = false;
      $('pass').value = '';
      forgetBrowser();
      renderPrep();
    } catch (error) { $('loginMsg').textContent = error.message; }
  };
  $('submitLock').onclick = async () => {
    if ($('submitLock').disabled || $('submitLock').hidden) return;
    try {
      applyState(await api('/api/onaya-gonder', { method: 'POST', body: JSON.stringify({ prizes }) }));
      renderPrep();
    } catch (error) { $('startNote').textContent = error.message; }
  };
  $('approve').onclick = async () => {
    if ($('approve').disabled || $('approve').hidden) return;
    $('startNote').textContent = 'Duyurulan tur okunuyor…';
    try {
      applyState(await api('/api/onayla', { method: 'POST', body: '{}' }));
      renderPrep();
    } catch (error) { $('startNote').textContent = error.message; }
  };
  $('reopen').onclick = async () => {
    try { applyState(await api('/api/geri', { method: 'POST', body: '{}' })); renderPrep(); }
    catch (error) { $('startNote').textContent = error.message; }
  };
  // Kayıt silinince yalnız açık çekiliş sıfırlanır; ekran o çekilişin ilk hâline döner.
  function forgetCeremony() {
    session = null;
    opened = [];
    cur = 0;
    sel = -1;
    introFor = -1;
    report = null;
    frozenHash = '';
    prizes = cekilisler.varsayilanOduller(cekilis.id);
  }
  function closePurge() {
    $('purgeBox').hidden = true;
    $('purgePass').value = '';
    $('purgeMsg').textContent = '';
  }
  $('purge').onclick = () => {
    const ad = cekilis.ad.toLocaleUpperCase('tr-TR');
    $('purgeTitle').textContent = ad + ' çekilişinin kaydını sil';
    $('purgeText').textContent = ad + ' çekilişinin Excel’i, kilidi ve sonucu sunucudan silinir; çekiliş baştan başlar. Diğer çekiliş etkilenmez.';
    $('purgePass').value = '';
    $('purgeMsg').textContent = '';
    $('purgeBox').hidden = false;
    $('purgePass').focus();
  };
  $('purgeCancel').onclick = closePurge;
  $('yedek').onclick = () => openReserve(cur);
  $('yedekCancel').onclick = closeReserve;
  $('yedekBox').addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); closeReserve(); } });
  $('yedekForm').onsubmit = event => {
    event.preventDefault();
    const index = Number($('yedekBox').dataset.prize);
    const chosen = $('yedekPick').querySelector('input:checked');
    if (!chosen) { $('yedekMsg').textContent = 'Gelmeyen kazananı seçin.'; return; }
    drawReserve(index, chosen.value);
  };
  $('purgeBox').addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); closePurge(); } });
  $('purgeForm').onsubmit = async event => {
    event.preventDefault();
    const parola = $('purgePass').value;
    if (!parola) { $('purgeMsg').textContent = 'Sıfırlama parolasını yazın.'; $('purgePass').focus(); return; }
    $('purgeGo').disabled = true;
    try {
      const state = await api('/api/sil', { method: 'POST', body: JSON.stringify({ parola }) });
      closePurge();
      forgetCeremony();
      applyState(state);
      renderReport();
      renderPrep();
      $('startNote').textContent = cekilis.ad + ' çekilişinin kaydı silindi. Yeni Excel yüklenebilir.';
    } catch (error) {
      $('purgeMsg').textContent = error.message;
      $('purgePass').value = '';
      $('purgePass').focus();
    } finally {
      $('purgeGo').disabled = false;
    }
  };
  setInterval(() => {
    if (role !== 'izleyici' || $('wrap').hidden) return;
    api('/api/sahne').then(state => {
      const before = opened.join(',');
      const beforeCur = cur;
      const beforeSpare = session && session.yedekler ? session.yedekler.length : 0;
      applyState(state);
      // Kayıt başka bir ekranda silindiyse izleyici ekranı eski sonucu göstermeye devam etmez.
      if (session && !state.session) {
        forgetCeremony();
        closeIntro();
        closeCelebration();
        $('sum').hidden = true;
        $('wrap').hidden = true;
        $('prep').hidden = false;
        renderPrep();
        $('startNote').textContent = 'Çekiliş kaydı silindi.';
        return;
      }
      if (session && (before !== (state.opened || []).join(',') || beforeCur !== state.cur || beforeSpare !== (session.yedekler || []).length)) showPrize();
    }).catch(() => {});
  }, 2000);
  $('switchDraw').onclick = async () => {
    if (!confirm('Oturum kapanacak. Giriş ekranında diğer çekilişi seçip yeniden girin.')) return;
    try { await api('/api/cikis', { method: 'POST', body: '{}' }); } catch { /* Çıkış yine de ekranı kapatır. */ }
    location.reload();
  };
  renderDrawChoice(null);
  api('/api/cekilisler').then(list => renderDrawChoice((list.cekilisler || []).map(item => item.id))).catch(() => {});
  paintDraw();
  hangOrnaments();
  prepareClaps();
  prepareBeds();
  forgetBrowser();
  api('/api/oturum').then(state => {
    applyState(state);
    $('login').hidden = true;
    $('prep').hidden = false;
    renderPrep();
  }).catch(() => { $('login').hidden = false; $('prep').hidden = true; });
}

if (typeof document !== 'undefined' && document.getElementById('prep')) boot();
module.exports = { preloadOrder, latestRoundNumber, verifiedBeacon, stageName, mediaKey, reservesFor, holdersFor, reservePoolFor, winnerRows, cardParts, giftCard, stageCard, prizeCount, kickerText, bandFontSize, ornamentLayout, STAGE_CLEAR, BAND_BOTTOM, isGold, tickCount, tickSamples, goldPieces, nextClap, openingSeek, musicLevel, duckedLevel, bedDuringRush, fadeShare, DUCK_MS, RISE_MS, CLAP_LEVEL, CLAP_BED_LEVEL, DEFAULT_PRIZES, eskiAnkaraSirasi };
