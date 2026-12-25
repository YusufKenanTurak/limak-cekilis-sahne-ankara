'use strict';
const path = require('path');
const { loadUsers } = require('./kullanicilar');
const { createApp } = require('./uygulama');
const { openPool, openDbStores } = require('./veritabani');
const { deploymentEvent } = require('./yayin');
const { bundleState } = require('./paket');

const root = path.join(__dirname, '..');
const home = process.env.SAHNE_HOME || path.join(root, 'data');

async function main() {
  const pool = openPool(home);
  try {
    const users = await loadUsers(pool);
    const stores = await openDbStores(pool, Number(process.env.RETENTION_DAYS) || 90);
    const { server, identity } = createApp({
      root,
      home,
      users,
      stores,
      publicPath: process.env.PUBLIC_PATH || '',
      checkBundle: true,
      retentionDays: Number(process.env.RETENTION_DAYS) || 90
    });
    for (const [id, appStore] of Object.entries(stores)) {
      if (!appStore.appendAudit) continue;
      try { await appStore.appendAudit([deploymentEvent(identity)]); }
      catch { process.stderr.write('Dağıtım kaydı yazılamadı: ' + id + '\n'); }
    }
    if (!bundleState(root).current) process.stderr.write('UYARI: web\\raffle.bundle.js kaynakla aynı değil. npm run build çalıştırın; o zamana kadar sahne sayfası açılmaz.\n');
    const port = Number(process.env.PORT || process.env.HTTP_PLATFORM_PORT || 4578);
    const host = process.env.HOST || '127.0.0.1';
    server.listen(port, host, () => {
      process.stdout.write(identity.algorithmVersion + ' ' + identity.releaseVersion + ' ' + host + ':' + port + ' · çekilişler: ' + Object.entries(stores).map(([id, item]) => id + '=' + item.schema).join(', ') + '\n');
    });
  } catch (error) {
    await pool.end().catch(() => {});
    throw error;
  }
}

main().catch(error => {
  process.stderr.write((error && error.message ? error.message : 'Veritabanı bağlantısı kurulamadı.') + '\n');
  process.exit(1);
});
