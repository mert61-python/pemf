# Dijital ikiz — ürüne giriş yeri (`/ikiz/`)

DI2 (istem 98 · Y436). Bu klasör, öğrencinin **çevrimdışı derlenmiş** dijital ikizinin üründe durduğu yerdir. Tasarım ve ikizin kaynak kodu
öğrencinindir (Y298) — burada yalnız kabul edilmiş **derleme çıktısı** (`dist/`) bulunur.

- **Şu an `dist/` YOK** → Simülasyon sekmesi eski DEMA simülatörünü açar (`/simulator/`). Hangi ikiz sürümünün ürüne gireceği sahip kararıdır
  (S-DI.2: sözleşme v2 kabul listesini geçen ilk etiketli sürüm).
- `dist/` konunca: sunucu onu `/ikiz/` altında sunar (kimliksiz statik kök, yalıtılmış çerçeve + içerik güvenlik politikası), arayüz
  `GET /ikiz/ikiz-paketi.json` 200 görünce Simülasyon sekmesinde ikizi açar ve sözleşme v2 iletilerini gönderir.
- Paketleme: `build_tools/PEMF_Backend_onedir.spec` `dist/`i APP katmanına (`_internal/ikiz/dist`) gömer; `build_tools/ikiz_paketi_denetimi.py`
  tutmazsa derleme DURUR.

## Teslim kuralı (öğrenci → koordinatör)

1. Öğrenci deposunda etiketli sürüm: `npm ci && npm run build` (internetsiz yeniden üretilebilir; Vite `base: "./"`, 3B model `public/`te).
2. Çıktı tek klasör `dist/`: `index.html` + varlıklar; göreli yollar; satır içi `<script>` yok; dış adres yok; toplam ≤ 20 MB (öneri ≤ 8 MB).
3. Koordinatör `dist/`i buraya koyar ve bildirimi yazar:
   `python -c "from build_tools.ikiz_paketi_denetimi import bildirim_yaz as b; b('apps/ikiz/dist', '<sürüm>', '<depo>', '<commit>', '<tarih>', ['three (MIT)'])"`
   → `python build_tools/ikiz_paketi_denetimi.py apps/ikiz/dist` **GEÇTİ** demeli.
4. Bildirim biçimi: `ikiz-paketi.ornek.json`.

Sözleşme: `DENETIM\GELISTIRICI-MODULLERI\ikiz-sozlesmesi-v2.md` (öğrenci paketinde de var).
