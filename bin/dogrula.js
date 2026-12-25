'use strict';
const fs = require('fs');
const { verifyPackage } = require('../server/kanit');

function value(name) {
  const index = process.argv.indexOf(name);
  return index > 0 ? process.argv[index + 1] : '';
}

async function main() {
  const sonucPath = value('--sonuc');
  const excelPath = value('--excel');
  const haricPath = value('--haric');
  if (!sonucPath || !excelPath) {
    process.stderr.write('Kullanım: node bin/dogrula.js --sonuc cekilis-sonuc.json --excel liste.xlsx\n');
    process.exit(1);
  }
  const result = JSON.parse(fs.readFileSync(sonucPath, 'utf8'));
  const report = await verifyPackage({
    excelBytes: fs.readFileSync(excelPath),
    exclusionBytes: haricPath ? fs.readFileSync(haricPath) : null,
    result
  });
  for (const line of report.lines) process.stdout.write(line + '\n');
  process.exit(report.ok ? 0 : 1);
}

main().catch(error => {
  process.stderr.write((error.message || 'Doğrulama tamamlanamadı.') + '\n');
  process.exit(1);
});
