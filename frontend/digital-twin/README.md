# Dijital ikiz — ürüne giriş yeri (`/ikiz/`)

DI2 (istem 98 · Y436). Bu klasör, öğrencinin **çevrimdışı derlenmiş** dijital ikizinin üründe durduğu yerdir. Tasarım ve ikizin kaynak kodu
öğrencinindir (Y298) — burada yalnız kabul edilmiş **derleme çıktısı** (`dist/`) bulunur.

- **Şu an `dist/` YOK** → Simülasyon sekmesi eski DEMA simülatörünü açar (`/simulator/`). Hangi ikiz sürümünün ürüne gireceği sahip kararıdır
  (S-DI.2: sözleşme v2 kabul listesini geçen ilk etiketli sürüm).
- `dist/` konunca: sunucu onu `/ikiz/` altında sunar (kimliksiz statik kök, yalıtılmış çerçeve + içerik güvenlik politikası), arayüz
  `GET /ikiz/ikiz-paketi.json` 200 görünce Simülasyon sekmesinde ikizi açar ve sözleşme v2 iletilerini gönderir.
- Paketleme: `tools/build/PEMF_Backend_onedir.spec` `dist/`i APP katmanına (`_internal/ikiz/dist`) gömer; `tools/build/twin_package_check.py`
  tutmazsa derleme DURUR.

## Teslim kuralı (öğrenci → koordinatör)

1. Öğrenci deposunda etiketli sürüm: `npm ci && npm run build` (internetsiz yeniden üretilebilir; Vite `base: "./"`, 3B model `public/`te).
2. Çıktı tek klasör `dist/`: `index.html` + varlıklar; göreli yollar; satır içi `<script>` yok; dış adres yok; toplam ≤ 20 MB (öneri ≤ 8 MB).
3. Koordinatör `dist/`i buraya koyar ve bildirimi yazar:
   `python -c "from tools.build.twin_package_check import bildirim_yaz as b; b('frontend/digital-twin/dist', '<sürüm>', '<depo>', '<commit>', '<tarih>', ['three (MIT)'])"`
   → `python tools/build/twin_package_check.py frontend/digital-twin/dist` **GEÇTİ** demeli.
4. Bildirim biçimi: `twin-pack.example.json`.

Sözleşme: `DENETIM\GELISTIRICI-MODULLERI\ikiz-sozlesmesi-v2.md` (öğrenci paketinde de var).

## Köprü — 2.4.2 eki (R4-A.2, ikiz paketi ürüne girmeden ÖNCE zorunlu)

Ele geçirilmiş bir ikiz belgesi çerçeve içinde başka adrese gidip yükleme olayını askıda tutarsa uygulamanın iletilerini okuyabiliyordu.
2.4.2'den itibaren:

- Uygulama ikize HİÇBİR ileti göndermeden önce ikizin `pemf.ikiz.hazir`ını bekler (eskiden `pemf.ikiz.durum` çerçeve yüklenir yüklenmez gidiyordu).
- **Web (yalıtılmış çerçeve):** ilk `hazir`a yanıt olarak çerçeveye TEK ileti `{"tur": "pemf.ikiz.kanal", "surum": 2}` + aktarılan bir
  `MessagePort` (`olay.ports[0]`) gelir. İkiz sonraki BÜTÜN iletileri (`durum`, `alan`, v2 türleri, `kamera`) bu porttan alır
  (`port.onmessage`); pencereye başka ileti gelmez. İkiz → uygulama yönü (`window.parent.postMessage` ile `hazir`) DEĞİŞMEDİ. Aynı
  yüklemede ikinci `hazir` yeni kanal açmaz; sayfa kendini yeniden yüklerse köprü kapanır (Yenile düğmesi yeniden açar).
- **Mobil uygulama (WebView):** port yok — iletiler `hazir`dan sonra pencereye (`message` olayı) gelir; ikiz kökü dışına üst çerçeve
  gezinmesi engellenir ve köprü kapanır.
- Sözleşme v2 bu ekle güncellenip öğrenci paketine iletilir (koordinatör); bu eki karşılamayan ikiz web'de veri ALAMAZ.
