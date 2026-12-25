'use strict';
// İki ayrı çekiliş. Her biri kendi veritabanı şemasında durur: tören kaydı, olay kaydı,
// yüklenen dosyalar ve sonuçlar birbirine karışmaz. Görevli hesapları ortaktır.
// İstanbul, programın ilk kurulduğu "sahne" şemasında kalır; mevcut kayıt taşınmaz.

const CEKILISLER = [
  {
    id: 'istanbul',
    ad: 'İstanbul',
    sema: 'sahne',
    sonEtiket: 'BÜYÜK ÖDÜL',
    oduller: [
      ['Limak Limra Hotel & Resort Çekilişi', 'Limak Limra Hotel & Resort · 3 Gece', 1],
      ['Limak Arcadia Sport Resort Çekilişi', 'Limak Arcadia Sport Resort · 3 Gece', 1],
      ['Limak Atlantis Deluxe Hotel Çekilişi', 'Limak Atlantis Deluxe Hotel & Resort · 3 Gece', 1],
      ['Limak Lara Deluxe Hotel Çekilişi', 'Limak Lara Deluxe Hotel & Resort · 3 Gece', 1],
      ["5'li Masaj Paketi Çekilişi", "5'li Masaj Paketi · Limak Eurasia Hotel", 1],
      ['Yarım Altın Çekilişi 1', 'Yarım Altın', 1],
      ['Yarım Altın Çekilişi 2', 'Yarım Altın', 1],
      ['Boyner Hediye Çeki Çekilişi 1', '25.000 TL Boyner Hediye Çeki', 1],
      ['Boyner Hediye Çeki Çekilişi 2', '25.000 TL Boyner Hediye Çeki', 1],
      ['iPhone 17 Pro Çekilişi', 'iPhone 17 Pro', 1]
    ]
  },
  {
    id: 'ankara',
    ad: 'Ankara',
    sema: 'sahne_ankara',
    // Son ödülde bandın üstünde yazı çıkmaz.
    sonEtiket: '',
    // Sıra, hediye listesindeki sıra numarasıdır. Her hediye ayrı çekiliştir: 14 çekiliş, 14 hediye.
    // Bantta ve altındaki satırda hediye kartlarındaki yazı birebir kullanılır ("Iphone" yazımı dahil).
    oduller: [
      ['Limak Limra Hotel & Resort Çekilişi', 'Limak Limra Hotel & Resort · 2 Yetişkin 3 Gece', 1],
      ['Limak Atlantis Deluxe Hotel Çekilişi', 'Limak Atlantis Deluxe Hotel & Resort · 2 Yetişkin 3 Gece', 1],
      ['Limak Lara Deluxe Hotel Çekilişi', 'Limak Lara Deluxe Hotel & Resort · 2 Yetişkin 3 Gece', 1],
      ['Limak Arcadia Sport Resort Çekilişi', 'Limak Arcadia Sport Resort · 2 Yetişkin 3 Gece', 1],
      ['Limak Eurasia Luxury Hotel Çekilişi', 'Limak Eurasia Luxury Hotel · 2 Yetişkin 2 Gece', 1],
      ['Tam Altın Çekilişi 1', 'Tam Altın', 1],
      ['Tam Altın Çekilişi 2', 'Tam Altın', 1],
      ["5'li Masaj Paketi Çekilişi", "5'li Masaj Paketi · (Limak Ambassadore Hotel)", 1],
      ['Boyner Hediye Çeki Çekilişi 1', '25.000 TL Boyner Hediye Çeki', 1],
      ['Boyner Hediye Çeki Çekilişi 2', '25.000 TL Boyner Hediye Çeki', 1],
      ['Boyner Hediye Çeki Çekilişi 3', '25.000 TL Boyner Hediye Çeki', 1],
      ['LG 75 inç Televizyon Çekilişi', 'LG 75 inç Televizyon', 1],
      ['Iphone 17 Pro Çekilişi', 'Iphone 17 Pro', 1],
      ['Iphone 17 Pro Max Çekilişi', 'Iphone 17 Pro Max', 1]
    ]
  }
];

// Bu kurulumda açılan çekilişler. Ankara sahnesi ayrı repodan, ayrı portta çalışır ve yalnız
// sahne_ankara şemasına yazar; İstanbul kaydı (sahne şeması) /cekilis-sahne uygulamasında kalır.
// İki süreç aynı şemaya yazmasın diye burada yalnız Ankara vardır.
const ETKIN_CEKILISLER = Object.freeze(['ankara']);

function cekilisBul(id) {
  return CEKILISLER.find(item => item.id === id) || null;
}

function varsayilanOduller(id) {
  const cekilis = cekilisBul(id);
  if (!cekilis) return [];
  return cekilis.oduller.map(([title, prize, count]) => Array.isArray(prize)
    ? { title, prize: prize[0], count: prize.length, slots: prize.slice() }
    : { title, prize, count, slots: null });
}

module.exports = { CEKILISLER, ETKIN_CEKILISLER, cekilisBul, varsayilanOduller };
