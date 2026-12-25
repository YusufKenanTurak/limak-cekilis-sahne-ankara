'use strict';
const { eligible } = require('./roster');
const { prepare, winnersFromBeacon } = require('./public-draw');

async function createSession(people, excluded, prizes, beacon) {
  const pool = eligible(people, excluded);
  if (!pool.length) throw Error('Çekilişte kimse kalmadı.');
  const record = await prepare(pool.map(person => ({ name: person.name })), prizes, beacon);
  const results = await winnersFromBeacon(record, beacon);
  return {
    pool,
    record,
    results,
    excluded: (excluded || []).map(person => ({ firstName: person.firstName, lastName: person.lastName, name: person.name }))
  };
}

module.exports = { createSession };
