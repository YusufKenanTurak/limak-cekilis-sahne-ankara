'use strict';
const { squash, fold } = require('./text');
const { personFrom } = require('./roster');

const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function xmlEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char]));
}

function columnName(index) {
  let name = '';
  let n = index + 1;
  while (n) {
    const mod = (n - 1) % 26;
    name = String.fromCharCode(65 + mod) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function zipStore(entries) {
  const encoder = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const nameBytes = encoder.encode(name);
    const data = encoder.encode(text);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    parts.push(new Uint8Array(local.buffer), nameBytes, data);
    const header = new DataView(new ArrayBuffer(46));
    header.setUint32(0, 0x02014b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(6, 20, true);
    header.setUint16(8, 0x0800, true);
    header.setUint32(16, crc, true);
    header.setUint32(20, data.length, true);
    header.setUint32(24, data.length, true);
    header.setUint16(28, nameBytes.length, true);
    header.setUint32(42, offset, true);
    central.push(new Uint8Array(header.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const directory = concat(central);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directory.length, true);
  end.setUint32(16, offset, true);
  return concat([...parts, directory, new Uint8Array(end.buffer)]);
}

function xlsxBytes(sheetName, rows) {
  const data = rows.map((row, rowIndex) => '<row r="' + (rowIndex + 1) + '">' + row.map((value, column) => {
    const ref = columnName(column) + (rowIndex + 1);
    return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(value ?? '') + '</t></is></c>';
  }).join('') + '</row>').join('');
  const safeName = xmlEscape(sheetName).replace(/[\\/?*[\]:]/g, ' ');
  return zipStore([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' + safeName + '" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + data + '</sheetData></worksheet>']
  ]);
}

function xmlText(value) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function tags(xml, name) {
  const found = [];
  const pattern = new RegExp('<' + name + '\\b([^>]*?)(?:/>|>([\\s\\S]*?)</' + name + '>)', 'g');
  let match;
  while ((match = pattern.exec(xml))) found.push({ attrs: match[1], body: match[2] || '' });
  return found;
}

function attr(attrs, name) {
  const match = new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(attrs);
  return match ? xmlText(match[1]) : '';
}

function columnIndex(ref) {
  const match = /^([A-Z]+)/.exec(ref || '');
  if (!match) return -1;
  let index = 0;
  for (const char of match[1]) index = index * 26 + char.charCodeAt(0) - 64;
  return index - 1;
}

function openTags(xml, name) {
  const found = [];
  const pattern = new RegExp('<(?:[A-Za-z0-9_]+:)?' + name + '\\b([^>]*?)(?:/>|>)', 'g');
  let match;
  while ((match = pattern.exec(xml || ''))) found.push(match[1] || '');
  return found;
}

function truthy(attrs, name) {
  const value = attr(attrs, name).toLowerCase();
  return value === '1' || value === 'true';
}

function present(attrs, names) {
  return names.some(name => attr(attrs, name) !== '');
}

function sheetIsLocked(xml) {
  return openTags(xml, 'sheetProtection').some(attrs => truthy(attrs, 'sheet') || present(attrs, ['password', 'hashValue', 'algorithmName']));
}

function workbookIsLocked(xml) {
  return openTags(xml, 'workbookProtection').some(attrs => truthy(attrs, 'lockStructure') || truthy(attrs, 'lockWindows') || truthy(attrs, 'lockRevision') || present(attrs, ['workbookPassword', 'revisionsPassword', 'workbookHashValue', 'revisionsHashValue', 'workbookAlgorithmName', 'revisionsAlgorithmName']));
}

function sheetPaths(workbook, relations) {
  const paths = [];
  if (!workbook || !relations) return paths;
  for (const sheet of tags(workbook, 'sheet')) {
    const id = attr(sheet.attrs, 'r:id') || attr(sheet.attrs, 'id');
    const relation = tags(relations, 'Relationship').find(item => attr(item.attrs, 'Id') === id);
    const target = relation && attr(relation.attrs, 'Target');
    if (!target || target.includes('..')) continue;
    const path = (target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '')).replace(/^xl\/xl\//, 'xl/');
    if (path.startsWith('xl/worksheets/') && !paths.includes(path)) paths.push(path);
  }
  return paths;
}

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.byteLength - 22; i >= Math.max(0, bytes.byteLength - 70000); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw Error('Dosya Excel çalışma kitabı olarak okunamadı.');
  const count = view.getUint16(end + 10, true);
  let pointer = view.getUint32(end + 16, true);
  const files = new Map();
  const decoder = new TextDecoder();
  for (let index = 0; index < count; index++) {
    if (view.getUint32(pointer, true) !== 0x02014b50) break;
    const method = view.getUint16(pointer + 10, true);
    const size = view.getUint32(pointer + 20, true);
    const nameLength = view.getUint16(pointer + 28, true);
    const extraLength = view.getUint16(pointer + 30, true);
    const commentLength = view.getUint16(pointer + 32, true);
    const local = view.getUint32(pointer + 42, true);
    const name = decoder.decode(bytes.subarray(pointer + 46, pointer + 46 + nameLength));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    files.set(name, { method, data: bytes.subarray(start, start + size) });
    pointer += 46 + nameLength + extraLength + commentLength;
  }
  return async name => {
    const file = files.get(name);
    if (!file) return null;
    const data = file.method === 0 ? file.data : file.method === 8 ? await inflateRaw(file.data) : null;
    if (!data) throw Error('Excel sıkıştırması desteklenmiyor.');
    return decoder.decode(data);
  };
}

async function readXlsx(bytes) {
  const read = await unzip(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  const strings = [];
  const shared = await read('xl/sharedStrings.xml');
  if (shared) {
    for (const item of tags(shared, 'si')) strings.push(tags(item.body, 't').map(part => xmlText(part.body)).join(''));
  }
  const workbook = await read('xl/workbook.xml');
  const relations = await read('xl/_rels/workbook.xml.rels');
  const path = sheetPaths(workbook, relations)[0] || 'xl/worksheets/sheet1.xml';
  const sheet = await read(path);
  if (!sheet) throw Error('Excel içinde sayfa bulunamadı.');
  return tags(sheet, 'row').map(row => {
    const values = [];
    tags(row.body, 'c').forEach((cell, index) => {
      const type = attr(cell.attrs, 't');
      const inline = tags(cell.body, 't').map(part => xmlText(part.body)).join('');
      const raw = tags(cell.body, 'v')[0];
      const value = type === 's' ? strings[Number(raw ? xmlText(raw.body) : -1)] || '' : type === 'inlineStr' ? inline : raw ? xmlText(raw.body) : inline;
      const at = columnIndex(attr(cell.attrs, 'r'));
      values[at >= 0 ? at : index] = value;
    });
    return values;
  });
}

function readCsv(text) {
  const source = String(text).replace(/^\uFEFF/, '');
  const first = source.split(/\r?\n/).find(line => line.trim()) || '';
  const delimiter = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') { current += '"'; i++; }
        else quoted = false;
      } else current += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) { row.push(current); current = ''; }
    else if (char === '\n') { row.push(current); rows.push(row); row = []; current = ''; }
    else if (char !== '\r') current += char;
  }
  if (current || row.length) { row.push(current); rows.push(row); }
  return rows;
}

function decodeText(bytes) {
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  if (!utf8.includes('\uFFFD')) return utf8;
  try { return new TextDecoder('windows-1254').decode(bytes); }
  catch { return utf8; }
}

function peopleFromRows(rows) {
  const headings = (rows[0] || []).map(fold);
  const nameAt = headings.findIndex(value => value === 'isim' || value === 'ad');
  const lastAt = headings.findIndex(value => value === 'soyisim' || value === 'soyad');
  if (nameAt < 0 || lastAt < 0) throw Error('İsim ve Soyisim başlıkları gerekli.');
  return rows.slice(1).flatMap((row, index) => {
    if (!row || !row.some(value => squash(value))) return [];
    const firstName = squash(row[nameAt]).normalize('NFC');
    const lastName = squash(row[lastAt]).normalize('NFC');
    if (!firstName || !lastName) throw Error((index + 2) + '. satırda isim veya soyisim eksik.');
    return [{ ...personFrom(firstName, lastName), row: index + 2 }];
  });
}

async function writeProtected(bytes) {
  try {
    const read = await unzip(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    const workbook = await read('xl/workbook.xml');
    if (workbook && workbookIsLocked(workbook)) return true;
    const relations = await read('xl/_rels/workbook.xml.rels');
    const paths = sheetPaths(workbook, relations);
    if (!paths.length) paths.push('xl/worksheets/sheet1.xml');
    for (const path of paths) {
      const sheet = await read(path);
      if (sheet && sheetIsLocked(sheet)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function readRosterFile(name, bytes) {
  const extension = String(name).split('.').pop().toLowerCase();
  if (extension === 'xls') throw Error('Eski .xls dosyası açılamaz. Excel çalışma kitabı (.xlsx) olarak kaydedin.');
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const rows = extension === 'csv' || extension === 'txt' ? readCsv(decodeText(data)) : await readXlsx(data);
  const people = peopleFromRows(rows);
  if (!people.length) throw Error('Dosyada kişi kaydı bulunamadı.');
  return people;
}

module.exports = { xlsxBytes, zipStore, readXlsx, readCsv, peopleFromRows, readRosterFile, decodeText, writeProtected };
