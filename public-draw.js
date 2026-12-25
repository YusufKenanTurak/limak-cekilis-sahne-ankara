'use strict';
/*
  Kazananı seçen tek fonksiyon winnersFromBeacon'dır.

  Girdi: algoritma kimliği, çekilişe giren kişilerin kanonik özeti,
  duyurulan tur, ondan sonraki tur ve o turun imzası doğrulanmış rastgeleliği.
  Aynı değerler her hesapta aynı isimleri verir. Sayfada ikinci bir seçim yolu yoktur.

  Liste, o anda katılımcı olarak yüklenen kişilerdir. Hariç listedekiler özete girmez.
  Düğme önce listeyi kilitler ve yayımlanmış son tur numarasını okur.
  Seçim bu numaranın bir sonraki turuyla yapılır. O tur, numara okunurken yoktur.
  Aynı liste özeti ikinci bir tur almaz; ilk kayıt durur.
  İmza, aşağıdaki sabit açık anahtarla doğrulanmadan seçim yapılmaz.
  Seçim reddetmeli örnekleme kullanır: üst kuyruk atılır, modulo sapması oluşmaz.
  Bir kişi bir çekilişte yalnız bir ödül alır. Aynı çekilişte birden fazla ödül,
  listedeki sırayla aynı kişinin değil, art arda seçilen kişilerin ödülüdür.
*/
const { clean, fold } = require('./text');
const VERSION = 'draw-algorithm-v2-public-drand';
const CHAIN = '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971';
const PUBLIC_KEY = '83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a';
const SCHEME = 'bls-unchained-g1-rfc9380';

function personOf(value) {
  const name = clean(typeof value === 'string' ? value : value?.name, 120);
  return { name, label: name };
}

function canonicalPeople(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 20000) throw Error('Katılımcı listesi geçersiz.');
  const people = input.map(personOf);
  const seen = new Set();
  for (const person of people) {
    const key = fold(person.name);
    if (seen.has(key)) throw Error('Aynı kişi iki kez yazılamaz: ' + person.label);
    seen.add(key);
  }
  people.sort((a, b) => fold(a.label) < fold(b.label) ? -1 : fold(a.label) > fold(b.label) ? 1 : a.label < b.label ? -1 : a.label > b.label ? 1 : 0);
  return people;
}

function canonicalPrizes(prizes) {
  if (!Array.isArray(prizes) || prizes.length < 1 || prizes.length > 30) throw Error('Ödül listesi geçersiz.');
  return prizes.map((prize, index) => {
    const title = clean(prize.title || prize.prize, 200);
    if (Array.isArray(prize.slots)) {
      if (prize.slots.length < 2 || prize.slots.length > 20) throw Error('Aynı çekilişte 2 ile 20 ödül olabilir.');
      const slots = prize.slots.map(slot => clean(slot, 200));
      return { id: 'p' + (index + 1), title, prize: slots[0], count: slots.length, slots };
    }
    const name = clean(prize.prize || prize.title, 200);
    const count = Number(prize.count);
    if (!Number.isInteger(count) || count < 1 || count > 20) throw Error('Kazanan sayısı 1 ile 20 arasında olmalı.');
    return { id: 'p' + (index + 1), title, prize: name, count };
  });
}

function rejectionLimit(bound) {
  if (!Number.isInteger(bound) || bound < 1 || bound > 2 ** 32) throw Error('Seçim aralığı geçersiz.');
  return 2 ** 32 - (2 ** 32 % bound);
}

function bytesOf(hex) {
  if (!/^[0-9a-f]{64}$/.test(hex)) throw Error('Rastgelelik doğrulanamadı.');
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function listHash(people, prizes) {
  return sha256Hex(JSON.stringify({
    people: people.map(person => person.name),
    prizes: prizes.map(prize => [prize.title, prize.prize, prize.count, prize.slots || null])
  }));
}

function beaconOf(beacon) {
  if (!beacon || !Number.isSafeInteger(beacon.round) || beacon.round < 1 || !/^[0-9a-f]{64}$/.test(beacon.randomness || '')) throw Error('Rastgelelik doğrulanamadı.');
  return { round: beacon.round, randomness: beacon.randomness };
}

function targetRound(latest) {
  if (!Number.isSafeInteger(latest) || latest < 1) throw Error('Tur numarası doğrulanamadı.');
  return latest + 1;
}

async function commitList(people, prizes) {
  const list = canonicalPeople(people);
  const prizeList = canonicalPrizes(prizes);
  return { people: list, prizes: prizeList, listHash: await listHash(list, prizeList) };
}

async function prepare(people, prizes, beacon) {
  const source = beaconOf(beacon);
  if (source.round < 2) throw Error('Kayıt doğrulanamadı.');
  const committed = await commitList(people, prizes);
  const needed = committed.prizes.reduce((sum, prize) => sum + prize.count, 0);
  if (committed.people.length < needed) throw Error('Katılımcı sayısı kazanan sayısından az.');
  return {
    algorithm: VERSION,
    provider: CHAIN,
    announcedRound: source.round - 1,
    round: source.round,
    people: committed.people,
    prizes: committed.prizes,
    listHash: committed.listHash
  };
}

async function chooseOrder(length, count, domain) {
  if (!Number.isInteger(length) || length < 1 || !Number.isInteger(count) || count < 1 || count > length) throw Error('Seçim boyutu geçersiz.');
  const material = await sha256Hex(JSON.stringify(domain));
  const key = await crypto.subtle.importKey('raw', bytesOf(material), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const order = Array.from({ length }, (_, index) => index);
  let counter = 0n;
  const next = async () => {
    const block = new ArrayBuffer(8);
    new DataView(block).setBigUint64(0, counter++);
    return new DataView(await crypto.subtle.sign('HMAC', key, block)).getUint32(0);
  };
  for (let index = 0; index < count; index++) {
    const bound = length - index;
    const limit = rejectionLimit(bound);
    let word;
    do { word = await next(); } while (word >= limit);
    const pick = index + (word % bound);
    [order[index], order[pick]] = [order[pick], order[index]];
  }
  return order.slice(0, count);
}

async function winnersFromBeacon(record, beacon) {
  const source = beaconOf(beacon);
  if (!record || record.algorithm !== VERSION || record.provider !== CHAIN || !Number.isSafeInteger(record.announcedRound) || record.round !== record.announcedRound + 1 || source.round !== record.round) throw Error('Kayıt doğrulanamadı.');
  const people = canonicalPeople(record.people);
  const prizes = canonicalPrizes(record.prizes);
  if (JSON.stringify(people) !== JSON.stringify(record.people) || JSON.stringify(prizes) !== JSON.stringify(record.prizes)) throw Error('Liste değiştirilmiş.');
  if (await listHash(people, prizes) !== record.listHash) throw Error('Liste özeti tutmuyor.');
  const needed = prizes.reduce((sum, prize) => sum + prize.count, 0);
  const indexes = await chooseOrder(people.length, needed, [VERSION, record.listHash, record.round, source.randomness]);
  const result = [];
  let cursor = 0;
  for (const prize of prizes) {
    result.push({
      ...prize,
      winners: indexes.slice(cursor, cursor + prize.count).map((index, ordinal) => ({
        name: people[index].name,
        label: people[index].label,
        prize: prize.slots ? prize.slots[ordinal] : prize.prize
      }))
    });
    cursor += prize.count;
  }
  const labels = result.flatMap(prize => prize.winners.map(winner => winner.label));
  if (new Set(labels).size !== labels.length) throw Error('Bir kişi bir ödül alır.');
  return result;
}

module.exports = {
  VERSION, CHAIN, PUBLIC_KEY, SCHEME, canonicalPeople, canonicalPrizes, rejectionLimit,
  prepare, winnersFromBeacon, listHash, chooseOrder, commitList, targetRound
};
