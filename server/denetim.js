'use strict';
const crypto = require('crypto');

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

function appendEvent(chain, tur, govde, zaman) {
  const list = Array.isArray(chain) ? chain.slice() : [];
  const onceki = list.length ? list[list.length - 1].ozet : '';
  const body = { tur, zaman, onceki, govde };
  list.push({ tur, zaman, onceki, govde, ozet: sha256(canonical(body)) });
  return list;
}

function checkChain(chain) {
  if (!Array.isArray(chain) || !chain.length) return 'Denetim kaydı yok.';
  let previous = '';
  let previousTime = 0;
  for (const event of chain) {
    if (!event || event.onceki !== previous) return 'Denetim zinciri kopuk.';
    const again = sha256(canonical({ tur: event.tur, zaman: event.zaman, onceki: event.onceki, govde: event.govde }));
    if (again !== event.ozet) return 'Denetim kaydı değiştirilmiş.';
    if (event.zaman < previousTime) return 'Denetim zamanı geriye gitmiş.';
    previous = event.ozet;
    previousTime = event.zaman;
  }
  return '';
}

function committedPair(chain) {
  let kilit = null;
  let onay = null;
  let found = null;
  for (const event of chain) {
    if (event.tur === 'cozum' || event.tur === 'geri') {
      kilit = null;
      onay = null;
    } else if (event.tur === 'kilit') {
      kilit = event;
      onay = null;
    } else if (event.tur === 'onay') onay = event;
    else if (event.tur === 'cekilis') found = { kilit, onay, cekilis: event };
  }
  const yayin = [...chain].reverse().find(event => event.tur === 'yayin') || null;
  return { ...(found || { kilit, onay, cekilis: null }), yayin };
}

function proofSha256(proof) {
  const copy = { ...proof };
  delete copy.denetim;
  return sha256(canonical(copy));
}

function auditError(proof) {
  const broken = checkChain(proof && proof.denetim);
  if (broken) return broken;
  const pair = committedPair(proof.denetim);
  if (!pair.kilit || !pair.onay || !pair.cekilis || !pair.yayin) return 'Kilit, onay, çekiliş ve yayım kaydı bir arada değil.';
  if (pair.kilit.zaman > pair.onay.zaman || pair.onay.zaman > pair.cekilis.zaman || pair.cekilis.zaman > pair.yayin.zaman) return 'Kilit, onay ve çekiliş sırası bozuk.';
  if (pair.kilit.govde.excelSha256 !== proof.excelSha256 || pair.onay.govde.excelSha256 !== proof.excelSha256) return 'Excel özeti kilitten sonra değişmiş.';
  if (pair.kilit.govde.listHash !== proof.listHash || pair.onay.govde.listHash !== proof.listHash) return 'Liste özeti kilitten sonra değişmiş.';
  if ((pair.onay.govde.exclusionSha256 || null) !== (proof.exclusionSha256 || null)) return 'Hariç dosya özeti onay kaydıyla aynı değil.';
  if (pair.onay.govde.announcedRound !== proof.announcedRound) return 'Onaylanan duyuru sonucuyla aynı değil.';
  if (pair.cekilis.govde.round !== proof.round || proof.round !== proof.announcedRound + 1) return 'Çekiliş, onaylanan duyurunun sonraki kaydı değil.';
  if (pair.cekilis.govde.randomness !== proof.randomness || pair.cekilis.govde.signature !== proof.signature) return 'Çekiliş kaydındaki rastgelelik sonuçla aynı değil.';
  if (!pair.onay.govde.approvedBy || pair.onay.govde.approvedBy === pair.kilit.govde.uploadedBy || pair.onay.govde.approvedBy === pair.kilit.govde.lockedBy) return 'Onaylayan, listeyi hazırlayan kişi.';
  if (!pair.cekilis.govde.drawnBy || pair.cekilis.govde.drawnBy === pair.onay.govde.approvedBy) return 'Çekilişi onaylayan kişi başlatmış.';
  if (pair.yayin.govde.proofSha256 !== proofSha256(proof)) return 'Yayımlanan sonuç özeti kayıtla aynı değil.';
  return '';
}

module.exports = { canonical, sha256, appendEvent, checkChain, committedPair, proofSha256, auditError };
