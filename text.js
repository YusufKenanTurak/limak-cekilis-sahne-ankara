'use strict';

function squash(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function clean(value, max = 120) {
  const text = squash(value);
  if (!text || text.length > max || /[\u0000-\u001f]/.test(text)) throw Error('Geçersiz isim.');
  return text;
}

function fold(value) {
  return squash(value)
    .replace(/İ/g, 'i')
    .replace(/I/g, 'ı')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

module.exports = { squash, clean, fold };
