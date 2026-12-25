'use strict';

function hashOf(item) {
  return item?.record?.listHash || item?.listHash || '';
}

function rememberFreeze(records, freeze) {
  const hash = freeze?.listHash;
  const announced = freeze?.announcedRound;
  if (!hash || !Number.isSafeInteger(announced) || announced < 1) throw Error('Kayıt doğrulanamadı.');
  const list = Array.isArray(records) ? records : [];
  const found = list.find(item => hashOf(item) === hash);
  if (found) return { records: list, freeze: found.record ? { listHash: hash, announcedRound: found.record.announcedRound } : found, added: false };
  return { records: list.concat({ listHash: hash, announcedRound: announced, people: freeze.people, prizes: freeze.prizes }), freeze, added: true };
}

function putDraw(records, session) {
  const hash = session?.record?.listHash;
  if (!hash || !session.record || !Array.isArray(session.results)) throw Error('Kayıt yok.');
  const list = Array.isArray(records) ? records.slice() : [];
  const index = list.findIndex(item => hashOf(item) === hash);
  if (index < 0) return list.concat(session);
  if (list[index].record) return list;
  list[index] = session;
  return list;
}

function mergeDraws(local, remote) {
  const map = new Map();
  for (const item of local || []) {
    const hash = hashOf(item);
    if (hash) map.set(hash, item);
  }
  for (const item of remote || []) {
    const hash = hashOf(item);
    if (!hash) continue;
    const current = map.get(hash);
    if (!current || item.record) map.set(hash, item);
  }
  return [...map.values()];
}

module.exports = { hashOf, rememberFreeze, putDraw, mergeDraws };
