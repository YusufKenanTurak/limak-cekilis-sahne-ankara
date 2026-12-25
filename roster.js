'use strict';
const { clean, fold } = require('./text');

function personFrom(firstName, lastName, suffix) {
  const first = clean(firstName);
  const last = clean(lastName);
  const extra = suffix == null || String(suffix).trim() === '' ? '' : clean(suffix, 80);
  const name = extra ? first + ' ' + last + ' · ' + extra : first + ' ' + last;
  if (name.length > 120) throw Error('Geçersiz isim.');
  return { firstName: first, lastName: last, name };
}

function personKey(person) {
  return fold(person.name);
}

function baseKey(person) {
  return fold(person.firstName + ' ' + person.lastName);
}

function duplicateGroups(people) {
  const groups = new Map();
  for (const person of people) {
    const key = baseKey(person);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(person);
  }
  return [...groups.values()].filter(group => group.length > 1);
}

function distinctionList(input) {
  if (!Array.isArray(input)) throw Error('Ayırt edici ek listesi geçersiz.');
  return input.map(item => {
    const row = Number(item && item.row);
    if (!Number.isInteger(row) || row < 2) throw Error('Ayırt edici ek satırı geçersiz.');
    if (String(item.suffix ?? '').trim() === '') throw Error('Ayırt edici ek boş olamaz.');
    return { row, suffix: clean(item.suffix, 80) };
  });
}

function addPeople(people, incoming, force = false) {
  const next = people.slice();
  const have = new Set(next.map(personKey));
  const seen = new Set();
  const added = [];
  const duplicates = [];
  for (const raw of incoming) {
    const person = personFrom(raw.firstName, raw.lastName, raw.suffix);
    const key = personKey(person);
    if (!force && (have.has(key) || seen.has(key))) {
      duplicates.push(person);
      continue;
    }
    seen.add(key);
    have.add(key);
    added.push(person);
    next.push(person);
  }
  return { people: next, added, duplicates };
}

function settle(incoming, distinctions) {
  const people = incoming.map(raw => ({ ...personFrom(raw.firstName, raw.lastName), row: Number(raw.row) || 0 }));
  const groups = duplicateGroups(people);
  const provided = distinctions == null ? null : distinctionList(distinctions);
  if (groups.length && provided == null) {
    const error = Error('Mükerrer isim var. Her kayıt için şirketi sorup ismin sonuna ekleyin.');
    error.status = 409;
    error.needsDistinction = groups.flat().map(person => ({ row: person.row, name: person.name }));
    throw error;
  }
  const byRow = new Map((provided || []).map(item => [item.row, item.suffix]));
  const duplicateRows = new Set(groups.flat().map(person => person.row));
  for (const row of byRow.keys()) {
    if (!duplicateRows.has(row)) throw Error('Tekil satıra ek yazılamaz.');
  }
  for (const person of groups.flat()) {
    if (!byRow.has(person.row)) throw Error(person.name + ' için ayırt edici ek gerekli. Satır ' + person.row + '.');
  }
  const named = people.map(person => ({
    firstName: person.firstName,
    lastName: person.lastName,
    suffix: byRow.get(person.row) || ''
  }));
  const result = addPeople([], named);
  if (result.duplicates.length) throw Error('Eklerden sonra hâlâ aynı isim var: ' + result.duplicates.map(person => person.name).join(', '));
  return { people: result.people, distinctions: provided || [], duplicates: [] };
}

function eligible(people, excluded) {
  const blocked = new Set((excluded || []).map(personKey));
  if (!blocked.size) return people.slice();
  return people.filter(person => !blocked.has(personKey(person)));
}

function matches(person, query) {
  const needle = fold(query);
  if (!needle) return true;
  return fold(person.name).includes(needle);
}

function removePerson(people, id) {
  const index = people.findIndex(person => person.id === id);
  if (index < 0) throw Error('Kişi bulunamadı.');
  const next = people.slice();
  const [removed] = next.splice(index, 1);
  return { people: next, removed, index };
}

module.exports = { personFrom, personKey, duplicateGroups, settle, addPeople, eligible, matches, removePerson };
