# Ankara sahnesi: 10.6.112.97 üzerinde kurulum

Hedef adres `https://app.limak.com.tr/cekilis/` olacaktır. Bu adreste şu an çalışan eski çekiliş uygulaması (`127.0.0.1:4545`) yerine Ankara sahnesi açılır.

Yapı şöyledir:

- Uygulama `C:\LimakCekilisAnkara` klasöründe kendi sürecidir ve yalnız `127.0.0.1:4578` adresini dinler. IIS, gelen `/cekilis/` isteğinin ön ekini kesip bu porta bırakır.
- Veritabanı `/cekilis-sahne` ile ortaktır: PostgreSQL `10.6.228.154`, veritabanı `cekilis-sahne`, hesap `appuser_cekilis`.
- Bu uygulama yalnız `sahne_ankara` şemasına yazar. Görevli hesapları `sahne.kullanici` tablosundadır; parolalar `/cekilis-sahne` ile aynıdır.
- `/cekilis-sahne` uygulamasına (`C:\LimakCekilisSahne`, 4577) ve onun zamanlanmış görevine dokunulmaz.
- Eski `/cekilis` uygulaması ve onun veritabanı silinmez. Yalnız IIS kuralı artık ona gitmez; geri dönüş için kuralın kaldırılması yeterlidir.

> **Önemli:** Ankara çekilişini bundan sonra yalnız `https://app.limak.com.tr/cekilis/` adresinde yapın. `/cekilis-sahne` girişinde **Ankara seçilmemelidir**. İki süreç aynı şemayı kendi belleğinde tutar; ikisinden birden Ankara açılırsa biri diğerinin kaydının üstüne yazar.

Komutları sunucuda, **yönetici PowerShell** penceresinde, sırayla çalıştırın.

## 1. Ön kontrol

```powershell
node --version
git --version
Get-NetTCPConnection -LocalPort 4578 -State Listen -ErrorAction SilentlyContinue
```

- `node --version` çıktısı `v24` ile başlamalıdır. Bu sunucuda `/cekilis-sahne` için zaten kuruludur.
- Son komut boş dönmelidir; boş dönmezse 4578 portu doludur. Bu durumda bölüm 13'e bakın.

## 2. Programı alın

```powershell
New-Item -ItemType Directory -Force -Path C:\LimakCekilisAnkara | Out-Null
cd C:\LimakCekilisAnkara
git clone https://github.com/YusufKenanTurak/limak-cekilis-sahne-ankara.git .
```

Depo herkese açıktır. Klon `C:\LimakCekilisAnkara` klasörünün içine iner. Sürüm etiketi git kaydından okunduğu için başka bir yere klonlayıp buraya kopyalamayın.

## 3. Bağımlılıklar, sahne dosyası ve sürüm etiketi

```powershell
cd C:\LimakCekilisAnkara
npm ci
npm run build
node .\scripts\yaz-kimlik.js
```

Son satır `draw-algorithm-v2-public-drand 1.0.0 <git kaydı>` olmalıdır.

`npm run build` esbuild ikili dosyasını bulamazsa:

```powershell
npm rebuild esbuild
npm run build
```

## 4. Gizli dosyaları mevcut kurulumdan kopyalayın

Bu dosyalar depoda yoktur. `/cekilis-sahne` ile aynı veritabanını, aynı görevli hesaplarını, aynı sıfırlama parolasını ve aynı yayın anahtarını kullanmak için kopyalanırlar.

```powershell
New-Item -ItemType Directory -Force -Path C:\LimakCekilisAnkara\data, C:\LimakCekilisAnkara\logs | Out-Null
Copy-Item C:\LimakCekilisSahne\data\veritabani.env C:\LimakCekilisAnkara\data\
Copy-Item C:\LimakCekilisSahne\data\sifirlama.json C:\LimakCekilisAnkara\data\
Copy-Item C:\LimakCekilisSahne\data\yayin-ozel.pem C:\LimakCekilisAnkara\data\
Get-ChildItem C:\LimakCekilisAnkara\data
```

Kopyalanan dosyalar:

- `veritabani.env`: `appuser_cekilis` bağlantısı. İçinde `dev_admin` satırı olmamalıdır.
- `sifirlama.json`: `Kaydı sil` düğmesinin sıfırlama parolası. Parolanın kendisi değil, scrypt özetidir.
  - Dosya yoksa ya da başka bir parola isteniyorsa yerine `node .\scripts\sifirlama-parolasi.js` çalıştırın; komut parolayı sorar.
- `yayin-ozel.pem`: yayın imzasının özel anahtarı, aynı anahtardır. Uygulamayı açmak için gerekmez; ileride yeni bir kaynak imzası yazılırsa gerekir.
  - Bu dosyayı yedekleyin ve depoya koymayın.

Şema kurulumu (`scripts\sema-kur.js`) gerekmez: `sahne_ankara` şeması ve görevli hesapları `/cekilis-sahne` kurulumunda zaten oluşturuldu. `olustur-gizli.js` de çalıştırılmaz; hesaplar veritabanındadır.

## 5. Önceki provayı temizleyin (bir kez)

`sahne_ankara` şemasında `/cekilis-sahne` üzerinden yapılmış Ankara provası durabilir. Ankara sahnesi açıldıktan sonra (bölüm 9) temizleyin:

1. `https://app.limak.com.tr/cekilis/` adresine `yonetici` hesabıyla girin.
2. Hazırlık ekranında `Kaydı sil` düğmesine basın ve sıfırlama parolasını yazın.

Bu yalnız Ankara kaydını siler. İstanbul kaydı (`sahne` şeması) yerinde kalır. Silme işlemi olay tablosuna `kayit_sil` olarak yazılır.

## 6. Süreci açılışta başlatın

Yeni bir Windows kullanıcısı açılmaz. Zamanlanmış görev, makinenin kendi SYSTEM hesabıyla `scripts\baslat-ankara.ps1` dosyasını çalıştırır. Bu görevin adı `/cekilis-sahne` görevinden (`LimakCekilisSahne`) farklıdır.

```powershell
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -ExecutionPolicy Bypass -File C:\LimakCekilisAnkara\scripts\baslat-ankara.ps1'
$trigger = New-ScheduledTaskTrigger -AtStartup
Register-ScheduledTask -TaskName 'LimakCekilisAnkara' -Action $action -Trigger $trigger -User 'SYSTEM' -RunLevel Highest
Start-ScheduledTask -TaskName 'LimakCekilisAnkara'
```

Birkaç saniye sonra kontrol edin:

```powershell
Invoke-RestMethod http://127.0.0.1:4578/api/saglik
Get-Content C:\LimakCekilisAnkara\logs\node.log -Tail 5
```

Beklenen sonuç:

- `/api/saglik` yanıtında `ok` alanı `True`, `algorithmVersion` alanı `draw-algorithm-v2-public-drand`, `paketGuncel` alanı `True` olmalıdır.
- Günlüğün son satırında `127.0.0.1:4578 · çekilişler: ankara=sahne_ankara` yazmalıdır.

`/cekilis-sahne` hâlâ ayakta mı, ayrıca bakın:

```powershell
Invoke-RestMethod http://127.0.0.1:4577/api/saglik
```

## 7. IIS kuralını ekleyin

Önce `web.config` dosyasını yedekleyin. Site klasörünü IIS Yöneticisi'nde `app.limak.com.tr` sitesine sağ tıklayıp `Explore` diyerek bulabilirsiniz.

```powershell
Import-Module WebAdministration
$site = (Get-Website | Where-Object { $_.Bindings.Collection.bindingInformation -match 'app\.limak\.com\.tr' } | Select-Object -First 1)
$config = Join-Path ([Environment]::ExpandEnvironmentVariables($site.PhysicalPath)) 'web.config'
Copy-Item $config ($config + '.yedek-' + (Get-Date -Format 'yyyyMMdd-HHmm'))
notepad $config
```

`<rewrite><rules>` bölümünde kural sırası şöyle olmalıdır:

1. `Limak Cekilis Sahne - canonical path` (değişmez)
2. `Limak Cekilis Sahne - reverse proxy` → `127.0.0.1:4577` (değişmez)
3. **YENİ** `Limak Cekilis Ankara - canonical path`
4. **YENİ** `Limak Cekilis Ankara - reverse proxy` → `127.0.0.1:4578`
5. `Limak Cekilis - canonical path` (eski, yerinde kalır)
6. `Limak Cekilis - reverse proxy` → `127.0.0.1:4545` (eski, yerinde kalır; artık istek almaz)

Yeni iki kural `C:\LimakCekilisAnkara\scripts\iis-cekilis-ankara.rules.xml` dosyasındadır. Dosyadaki iki `<rule>` bloğunu 2. kuralın hemen altına yapıştırıp kaydedin.

- Kurallarda `stopProcessing="true"` vardır. Bu yüzden `/cekilis/` isteği eski 4545 kuralına düşmez.
- `^cekilis/` deseni `cekilis-sahne/` ile eşleşmez; `/cekilis-sahne` eskisi gibi 4577'ye gider.
- web.config kaydedilince kural bir sonraki istekte okunur. Siteyi veya uygulama havuzunu yeniden başlatmayın.
- ARR, `/cekilis` ve `/cekilis-sahne` için zaten etkin olduğundan ayrıca kurulum istemez.

## 8. Nginx de aynı makinede ön taraftaysa

Mevcut `/cekilis/` bloğundaki `proxy_pass` satırını 4545 yerine 4578'e çevirin ve şu ayarların olduğundan emin olun. `/cekilis-sahne/` bloğuna dokunmayın.

```nginx
location = /cekilis { return 308 /cekilis/; }
location /cekilis/ {
    client_max_body_size 12m;
    proxy_read_timeout 120s;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_pass http://127.0.0.1:4578/;
}
```

Sonra nginx'i yeniden yükleyin (`nginx -s reload`).

## 9. Kontrol

Sunucunun kendi üzerinden:

```powershell
Invoke-RestMethod http://127.0.0.1:4578/api/saglik
Invoke-RestMethod http://127.0.0.1:4578/api/cekilisler
```

İkinci komut yalnız `ankara` döndürmeli ve `secimGerekli` alanı `False` olmalıdır.

VPN içinden, tarayıcıda:

- `https://app.limak.com.tr/cekilis/` görevli girişini açar. Çekiliş seçimi sorulmaz; hazırlık ekranında `ANKARA ÇEKİLİŞİ` yazar.
- `https://app.limak.com.tr/cekilis/dogrula.html` parola sormadan açılır.
- `https://app.limak.com.tr/cekilis/kanit.html` GitHub kaydı olarak `limak-cekilis-sahne-ankara` deposunu gösterir.
- `https://app.limak.com.tr/cekilis-sahne/` eskisi gibi açılır. Orada Ankara seçmeyin.

Kaynak karşılaştırması:

```powershell
cd C:\LimakCekilisAnkara
node .\scripts\kaynak-karsilastir.js --url https://app.limak.com.tr/cekilis/api/kaynak
```

## 10. Sahne bilgisayarı ve LED ekran

1. Sahne bilgisayarının ekran çıkışı **1920×1080** olmalıdır. LED işlemcisinin ayarı İstanbul töreniyle aynı kalmalıdır.
2. Chrome'da `https://app.limak.com.tr/cekilis/` açın. `operator` ile girip `SAHNEYE GEÇ` deyin, sonra `Tam ekran` düğmesine (ya da F11'e) basın.
3. Ekranın görünümü:
   - Ödül adı solda, isimler üst ortada, düğmeler sağda olmalıdır.
   - Yazılar şişman değil, normal oranda görünmelidir.
4. Görüntü yanlışsa LED ayarı değişmiş olabilir:
   - Yazılar dar ve uzun görünüyorsa adresi `https://app.limak.com.tr/cekilis/?esneme=1` yapın.
   - Esneme oranı farklıysa `?esneme=` değerini 1 ile 3 arasında deneyin (örneğin `?esneme=1.6`).
5. Dizüstünde prova yaparken `?esneme=1` kullanın. Sahne, LED'deki oranıyla, üstte ve altta boşlukla görünür.

## 11. Güncelleme

`git pull` sonrasında `npm run build` şarttır. Derlenmemiş paketle giriş sayfası yerine `Sahne dosyası güncel değil · npm run build` uyarısı çıkar.

```powershell
cd C:\LimakCekilisAnkara
git pull
npm ci
npm run build
node .\scripts\yaz-kimlik.js
Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File C:\LimakCekilisAnkara\scripts\durdur-ankara.ps1'
Start-ScheduledTask -TaskName 'LimakCekilisAnkara'
```

- `durdur-ankara.ps1` yalnız 4578 sürecini ve `baslat-ankara.ps1` döngüsünü kapatır. `/cekilis-sahne` sürecine (4577) dokunmaz.
- Eski kurulumun `durdur.ps1` betiği de bu kurulumun döngüsünü kapatmaz.
- `data` klasörünü silmeyin ve `git clean` çalıştırmayın.

İmzalı yayın dosyaları depoda imzalandıkları Windows satır sonuyla saklanır (`.gitattributes`). Bu yüzden checkout hangi ayarla yapılırsa yapılsın özetler `yayin.json` ile aynı çıkar. Uyuşmazsa süreç açılmaz.

## 12. Geri dönüş

`/cekilis` adresini eski uygulamaya geri vermek için:

1. web.config'teki iki `Limak Cekilis Ankara` kuralını silip kaydedin. Ya da bölüm 7'de alınan yedeği geri koyun. İstekler yeniden 4545'e gider.
2. İsterseniz Ankara sürecini durdurun:

```powershell
Disable-ScheduledTask -TaskName 'LimakCekilisAnkara'
Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File C:\LimakCekilisAnkara\scripts\durdur-ankara.ps1'
```

Ankara kaydı `sahne_ankara` şemasında kalır; silinmez.

## 13. Port doluysa

4578'de başka bir süreç varsa boş bir port seçin ve şu üç yerdeki `4578` sayısını birlikte değiştirin:

- `scripts\baslat-ankara.ps1` içindeki `PORT` değeri.
- `scripts\durdur-ankara.ps1` içindeki port.
- IIS kuralındaki port.

4545 (eski çekiliş) ve 4577 (`/cekilis-sahne`) portlarını kullanmayın.

## Dışarı çıkan ağ

Çekiliş ve doğrulama anında sunucu `https://api.drand.sh`, `https://drand.cloudflare.com`, `https://api2.drand.sh` ve `https://api3.drand.sh` adreslerine 443 portundan çıkar. Bu ayar `/cekilis-sahne` için zaten açıktır.

## Roller, yedek talihli ve kaydı sil

Davranışlar `/cekilis-sahne` ile aynıdır:

- `yonetici` kaydı siler; işlem sıfırlama parolası ister.
- `operator` Excel'i yükler ve çekilişi başlatır.
- `onaylayan` kilidi onaylar.
- `denetci` sonuç dosyasını indirir.
- `izleyici` yalnız izler.

Yedek talihli, kutlama ekranındaki sağ sütundaki `YEDEK TALİHLİ` düğmesiyle çekilir. Pencere sağ sütunda açılır; kazananın adı ekranda kalır. Her yedek, `sahne_ankara.olay` tablosuna `yedek` olayı olarak yazılır. Asıl sonuç dosyası değişmez.

Veritabanı yazısı zaman aşımına düşerse ya da hata verirse çekiliş yine tamamlanır; o anki kayıt süreç belleğinde kalır.
