'use strict';
const crypto = require('crypto');
const { fetchBeacon } = require('drand-client');
const draw = require('../public-draw');

// Aynı quicknet zincirinin resmi röleleri. api.drand.sh yasak, hatalı veya
// zaman aşımına uğrarsa diğer röleler de denenir. Tur numarası ve imza değişmez;
// onayda sabitlenen bir sonraki tur aynı kalır. İmza doğrulanmadan yanıt kullanılmaz.
const RELAYS = [
  'https://api.drand.sh',
  'https://drand.cloudflare.com',
  'https://api2.drand.sh',
  'https://api3.drand.sh'
];

function randomnessFromSignature(signature) {
  const hex = String(signature || '');
  const bytes = Buffer.from(hex, 'hex');
  if (!/^[0-9a-f]{96}$/.test(hex) || bytes.length !== 48) throw Error('Imza uzunlugu gecersiz.');
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

async function verifyBody(body, round, fetchBeaconImpl) {
  const derived = randomnessFromSignature(body && body.signature);
  if (derived !== (body && body.randomness)) throw Error('Rastgelelik imzadan turemiyor.');
  const check = fetchBeaconImpl || fetchBeacon;
  const beacon = await check({
    options: { disableBeaconVerification: false },
    get: async () => body,
    chain: () => ({ info: async () => ({ public_key: draw.PUBLIC_KEY, schemeID: draw.SCHEME, hash: draw.CHAIN }) })
  }, round);
  if (beacon.round !== round || beacon.randomness !== derived || !/^[0-9a-f]{64}$/.test(beacon.randomness)) throw Error('Drand imzasi dogrulanamadi.');
  return { round: beacon.round, randomness: beacon.randomness, signature: String(body.signature) };
}

function knownFailure(error) {
  return !!(error && /Rastgelelik|Drand|imza|tur|turemiyor|uzunlugu/i.test(error.message || ''));
}

async function fetchJson(url, deps) {
  const fetchImpl = deps.fetchImpl || fetch;
  const init = {};
  if (!deps.fetchImpl) init.signal = AbortSignal.timeout(deps.timeoutMs || 4000);
  const response = await fetchImpl(url, init);
  if (!response.ok) throw Error('Rastgelelik kaynağına ulaşılamadı.');
  return response.json();
}

async function readVerified(path, round, deps) {
  const options = deps || {};
  const relays = options.relays || RELAYS;
  const errors = [];
  try {
    return await Promise.any(relays.map(async relay => {
      try {
        const body = await fetchJson(String(relay).replace(/\/$/, '') + '/' + draw.CHAIN + path, options);
        const expected = round == null ? body.round : round;
        if (round == null && (!Number.isSafeInteger(body.round) || body.round < 1)) throw Error('Tur numarası doğrulanamadı.');
        return await verifyBody(body, expected, options.fetchBeacon);
      } catch (caught) {
        errors.push(caught);
        throw caught;
      }
    }));
  } catch {
    const known = errors.find(knownFailure);
    if (known) throw known;
    throw Error('Rastgelelik kaynağına ulaşılamadı.');
  }
}

async function verifiedRound(round, deps) {
  const options = deps || {};
  const attempts = options.attempts || 40;
  const waitMs = options.waitMs == null ? 500 : options.waitMs;
  let error;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await readVerified('/public/' + round, round, options);
    } catch (caught) {
      error = caught;
      if (attempt + 1 < attempts && waitMs) await new Promise(resolve => setTimeout(resolve, waitMs));
    }
  }
  throw error || Error('Rastgelelik kaynağına ulaşılamadı.');
}

async function verifiedLatest(deps) {
  return readVerified('/public/latest', null, deps || {});
}

module.exports = { randomnessFromSignature, verifyBody, verifiedRound, verifiedLatest, RELAYS };
