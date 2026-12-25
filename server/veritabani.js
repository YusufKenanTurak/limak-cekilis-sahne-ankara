'use strict';
const path = require('path');
const { Pool } = require('pg');
const { readEnv } = require('./kullanicilar');
const { emptyState } = require('./depo');
const { SCHEMA, APP_USER, DRAW_SCHEMAS } = require('./sema');
const { ETKIN_CEKILISLER } = require('../cekilisler');
const { proofSha256 } = require('./denetim');

const WRITE_MS = 4000;

function setting(file, name) {
  if (process.env[name]) return process.env[name];
  return file[name] || '';
}

function databaseConfig(home) {
  const file = readEnv(path.join(home, 'veritabani.env'));
  const config = {
    host: setting(file, 'PG_HOST'),
    port: Number(setting(file, 'PG_PORT') || 5432),
    database: setting(file, 'PG_DATABASE'),
    user: setting(file, 'PG_USER'),
    password: setting(file, 'PG_PASSWORD')
  };
  if (!config.host || !config.database || !config.user || !config.password) {
    throw Error('Veritabanı ayarı eksik. data\\veritabani.env içine PG_HOST, PG_PORT, PG_DATABASE, PG_USER ve PG_PASSWORD yazın.');
  }
  if (config.user !== APP_USER) throw Error('Uygulama yalnız ' + APP_USER + ' ile bağlanır.');
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) throw Error('PG_PORT geçersiz.');
  return config;
}

function openPool(home) {
  const config = databaseConfig(home);
  const pool = new Pool({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    max: 4,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 10000,
    application_name: 'cekilis-sahne-ankara',
    ssl: process.env.PG_SSL === '1' ? { rejectUnauthorized: true } : false
  });
  pool.on('error', () => {
    process.stderr.write('Veritabanı bağlantısı koptu.\n');
  });
  return pool;
}

function limited(work) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('sure')), WRITE_MS);
    work.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
}

function note(label, error) {
  const code = error && error.code ? ' ' + error.code : '';
  process.stderr.write(label + code + '\n');
}

async function keepUpload(pool, schema, file, kind, user) {
  if (!file || !file.bytes || !file.sha256) return;
  const bytes = Buffer.from(file.bytes, 'base64');
  if (!bytes.length) return;
  await limited(pool.query(
    'INSERT INTO ' + schema + '.yukleme (tur, dosya_adi, sha256, bayt, yukleyen) ' +
    'SELECT $1, $2, $3, $4, $5 WHERE NOT EXISTS (SELECT 1 FROM ' + schema + '.yukleme WHERE tur = $1 AND sha256 = $3)',
    [kind, String(file.fileName || 'dosya').slice(0, 180), file.sha256, bytes, String(user || '').slice(0, 80)]
  ));
}

async function keepResult(pool, schema, ceremony) {
  const proof = ceremony && ceremony.proof;
  if (!proof || !proof.excelSha256) return;
  const digest = proofSha256(proof);
  await limited(pool.query(
    'INSERT INTO ' + schema + '.sonuc (excel_sha256, liste_ozeti, tur_no, ceken, sonuc_ozeti, sonuc) ' +
    'SELECT $1, $2, $3, $4, $5, $6::jsonb WHERE NOT EXISTS (SELECT 1 FROM ' + schema + '.sonuc WHERE sonuc_ozeti = $5)',
    [proof.excelSha256, proof.listHash || '', Number.isInteger(proof.round) ? proof.round : null, String(proof.drawnBy || '').slice(0, 80), digest, JSON.stringify(proof)]
  ));
}

async function openDbStore(pool, retentionDays, schema) {
  const target = schema || SCHEMA;
  if (!Object.values(DRAW_SCHEMAS).includes(target)) throw Error('Bilinmeyen çekiliş şeması.');
  let found;
  try {
    found = await pool.query('SELECT durum FROM ' + target + '.kayit WHERE id = 1');
  } catch (error) {
    if (error && error.code === '42P01') throw Error(target + ' şeması hazır değil. Bir kez scripts\\sema-kur.js çalıştırın.');
    throw error;
  }
  let state = found.rows[0] ? found.rows[0].durum : emptyState(retentionDays);
  if (typeof state === 'string') state = JSON.parse(state);
  if (!state.retentionDays) state.retentionDays = retentionDays || 90;
  return {
    schema: target,
    read() { return state; },
    async write(next) {
      state = next;
      const ceremony = next && next.ceremony;
      try {
        await limited(pool.query(
          'INSERT INTO ' + target + '.kayit (id, durum) VALUES (1, $1::jsonb) ON CONFLICT (id) DO UPDATE SET durum = EXCLUDED.durum, guncellendi = now()',
          [JSON.stringify(next)]
        ));
      } catch (error) { note('Kayıt yazılamadı.', error); }
      if (!ceremony) return;
      try { await keepUpload(pool, target, ceremony.excel, 'liste', ceremony.uploadedBy); }
      catch (error) { note('Yüklenen dosya yazılamadı.', error); }
      try { await keepUpload(pool, target, ceremony.exclusion, 'haric', ceremony.uploadedBy); }
      catch (error) { note('Hariç dosya yazılamadı.', error); }
      try { await keepResult(pool, target, ceremony); }
      catch (error) { note('Sonuç yazılamadı.', error); }
    },
    async appendAudit(events) {
      if (!events || !events.length) return;
      try {
        for (const event of events) {
          await limited(pool.query(
            'INSERT INTO ' + target + '.olay (tur, ozet, govde) VALUES ($1, $2, $3::jsonb)',
            [event.tur, event.ozet, JSON.stringify(event)]
          ));
        }
      } catch (error) { note('Olay tablosu yazılamadı.', error); }
    }
  };
}

// Her çekiliş kendi şemasındaki kayıtla açılır. Şemalardan biri eksikse süreç açılmaz;
// tören günü yanlış şemaya yazılmasın diye sessizce tek çekilişle devam edilmez.
async function openDbStores(pool, retentionDays, ids) {
  const stores = {};
  const open = ids || ETKIN_CEKILISLER;
  for (const [id, schema] of Object.entries(DRAW_SCHEMAS)) {
    if (open.includes(id)) stores[id] = await openDbStore(pool, retentionDays, schema);
  }
  if (!Object.keys(stores).length) throw Error('Açılacak çekiliş yok.');
  return stores;
}

module.exports = { databaseConfig, openPool, openDbStore, openDbStores };
