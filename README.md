# Limak One çekiliş sahnesi · Ankara

Ankara çekilişi için kurum içi tören uygulaması. `limak-cekilis-sahne` deposundan ayrılmıştır ve ondan bağımsız çalışır. Kaynak kodu herkese açıktır. Veritabanı parolası, uygulama parolaları ve `data\yayin-ozel.pem` bu depoda yoktur.

- Adres: `https://app.limak.com.tr/cekilis/`. Süreç `127.0.0.1:4578` adresini dinler.
- Yalnız Ankara çekilişi açılır ve yalnız `sahne_ankara` şemasına yazar. Görevli hesapları `sahne.kullanici` tablosundadır; `/cekilis-sahne` ile ortaktır.
- `/cekilis-sahne` uygulaması (İstanbul, 4577) bu kurulumdan etkilenmez.

Kazananı `public-draw.js` içindeki `winnersFromBeacon` seçer. Çekiliş, doğrulama ve imzalı yayın dosyaları `limak-cekilis-sahne` ile birebir aynıdır; `yayin.json` içindeki özetler ve imza değişmedi.

## Sahne ekranı

Sahnedeki LED ekran 16:9 görüntüyü yatayda yaklaşık 1,8 kat esneterek gösterir (ekran oranı yaklaşık 3,2:1). Sahne bu yüzden 3456×1080 mantıksal tuvalde çizilir ve `web/ekran.js` onu yatayda geri sıkıştırır; LED esnetince yazılar doğru oranda görünür.

Sahnenin önündeki enstrümanlar alt ve orta-alt bölgeyi kapattığı için yerleşim şöyledir:

- Dönen isimler ve ödülün videosu ya da görseli üst ortada.
- Ödülün adı sol üstte.
- Bütün düğmeler sağ sütunda.
- Hediye şeridi en altta.

Adres çubuğuna `?esneme=1` eklenirse tuval sıkıştırılmaz, normal ekrana oranı korunarak sığdırılır (prova ve dizüstü için).

- Sunucu kurulumu ve güncelleme: `SUNUCU.md`
- Aynı Excel ile kendi bilgisayarında denetleme: `web/kilavuz.html`

```powershell
npm ci
npm test
npm run build
```
