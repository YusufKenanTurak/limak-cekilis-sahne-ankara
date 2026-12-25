(function () {
'use strict';
// LED ekran uyumu. Sahne 3456×1080 mantıksal tuvalde çizilir (oran 3,2:1, LED ekranın kendi oranı).
// Bilgisayar 16:9 görüntü gönderir ve LED işlemcisi onu yatayda ESNEME kadar uzatır. Tuval yatayda
// aynı oranda sıkıştırılır; LED geri esnetince yazılar, isimler ve görseller doğru oranda görünür.
//
//   ?esneme=1.8  LED sahnesi (varsayılan)
//   ?esneme=1    Normal ekran: tuval sıkıştırılmaz, üstte ve altta boşlukla sığdırılır (prova ve dizüstü).
// Çekilişin işleyişine dokunmaz; yalnız sahnenin ekrana nasıl yerleştiğini belirler.
const TUVAL_EN = 3456;
const TUVAL_BOY = 1080;
const VARSAYILAN = 1.8;

function esneme() {
  let value = NaN;
  try { value = Number(new URLSearchParams(location.search).get('esneme')); } catch { value = NaN; }
  return value >= 1 && value <= 3 ? value : VARSAYILAN;
}

const k = esneme();
document.documentElement.dataset.esneme = String(k);

function yerlestir() {
  const wrap = document.getElementById('wrap');
  if (!wrap) return;
  const s = Math.min(innerWidth * k / TUVAL_EN, innerHeight / TUVAL_BOY);
  const sx = s / k;
  const sy = s;
  const x = (innerWidth - TUVAL_EN * sx) / 2;
  const y = (innerHeight - TUVAL_BOY * sy) / 2;
  wrap.style.transform = 'translate(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px) scale(' + sx.toFixed(5) + ',' + sy.toFixed(5) + ')';
}

addEventListener('resize', yerlestir);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', yerlestir);
else yerlestir();
})();
