# CLAUDE.md — bu depoda çalışan her oturum ÖNCE bunu okur

## Dosya nereye konur — kalıcı kural (C planı, Y364)

1. **Düzen ve "yeni dosya nereye" tablosu:** `docs/KLASOR-YAPISI-PLANI.md`. Kökte yeni klasör açılmaz.
2. **Test, ölçtüğü kodun yanındaki `tests/` klasörüne** (`tools/testkit/README.md` «Yeni test nereye»). Kök dışındaki testi pytest
   TOPLAMAZ; eski bir daldan gelen test de taşınır (kapı `tools/ci/tests/test_C10_test_yerlesimi.py`).
3. **Depo kökü dosya derinliğinden hesaplanmaz:** testte `pemf_testkit.kok()`, üründe `kaynak_kokunu_bul()`.
4. **Paket içi yol kaynak yolundan bağımsızdır:** tek tablo `backend/server/src/pemf_backend/common/paket_yollari.py`. Klasör taşımak onu
   değiştirmez; değiştirmek sahadaki güncellemeyi etkileyen bilinçli bir karardır.

## Çok dillilik (TR + EN) — kalıcı kural (sahip / hoca: "bir şey eklerken hep oraya iki dilde ekler")

1. **Kullanıcıya görünen her metin katalogdan gelir** — kodda sabit Türkçe / İngilizce ekran metni YAZILMAZ.
   Arayüz / site `t("adAlani.anahtar")`, sunucu `ceviri.t("…")`, launcher Rust `dil::t("…")`, NSIS `$(PEMF_…)`, DEMA `t("…")`.
2. **Yeni anahtar `tr` + `en` BİRLİKTE** eklenir (tek dilde anahtar K-1 kapısında kırmızı): `tools/i18n/katalog.py anahtar-ekle`.
3. **Var olan Türkçe metin BAYT BAYT aynı kalır**; TR değeri elle yazılmaz, kaynaktan kopyalanır (`tools/i18n/uygula.py`).
4. **Terim sözlüğü** `tools/i18n/terimler.json` (Seans → Session, Jeton → Credit, ACİL DURDUR → EMERGENCY STOP …) — K-4.
5. **Güvenlik metinleri** `tools/i18n/kritik-anahtarlar.json`; ACİL DURDUR çeviri sisteminden bağımsız (`frontend/ui/src/i18n/kritik.ts`) — K-5.
6. **İngilizce bayrağı kapalı** (`tools/i18n/bayrak.json`); yalnız inceleme oturumu açar (`tools/i18n/bayrak.py --ac`).
7. **Günlük (log) iletileri Türkçe kalır**; DB değerleri, API alan adları, testID'ler çevrilmez.
8. **Kapılar** `tools/i18n/tests/test_i18n_*.py` (K-1 … K-7) + jest `frontend/ui/src/i18n/__tests__` + site vitest `frontend/web/src/i18n/__tests__`.
   Kaynak metnini tarayan bir testi kırarsan GEVŞETME — `tools/testkit/src/pemf_testkit/i18n_yardimci.py` / `kaynakMetni.ts` ile çevir (iki mutant).
9. **Göç durumu** `tools/i18n/kapsam.json` (`tools/i18n/kapsam.py durum`); kapsam defterinde `tamam` dosyada sabit metin bırakma (K-2).

Ayrıntı, örnek dönüşümler ve sık hatalar: **`tools/i18n/KURALLAR.md`**.

## Test kapsamı — kalıcı kural (sahip Y311 / Y325: "yeni kodlar eklenince ya da mevcut kodlar değişince … kalıcı kural olarak koymalıyız")

1. **Fark kapsamı %100:** eklediğin / değiştirdiğin her ölçülen satır ve dal AYNI commit'teki testlerle koşar (Python, `pemf_ai`, arayüz,
   site, başlatıcı, kart yazılımı). CI'da `tools/ci/fark_kapsami.py` dal ↔ `duzeltme/dalga-2` (yoksa `production-hardening`) farkını ölçer.
2. **Yeni dosya baştan %100** — "sonra test yazarız" yok.
3. **İstisna yalnız bilinçli açık kalan türleri:** gerçek sistem kolu (yasak port, gerçek HKCU / kasa / güvenlik duvarı, Win32 hata kolu),
   yalnız yarış / platform kolu, kanıtlanmış ulaşılamaz kol — kodda gerekçeli etiketle (`# pragma: no cover — <neden>`,
   `/* istanbul ignore next — <neden> */`, `// LCOV_EXCL_LINE — <neden>`). "Test yazmak zor" istisna DEĞİL.
4. **Paket toplamı tabanın altına inemez:** taban `tools/ci/kapsam_tabani.json` (insan okur tablo: `DENETIM\KAPSAM-TABANI.md`); CI
   eşikleri oradan okunur (`tools/ci/kapsam_tabani_kapisi.py` — pyproject `fail_under` onun aynası, jest / vitest yapılandırması, cargo
   `--fail-under-lines`). Taban YALNIZ yukarı gider; düşüş test eklenerek kapatılır, eşik DÜŞÜRÜLMEZ. Y439: Python paket TOPLAMINDA
   tabana göre ≤ 10 kapsanmayan satır artışı (`python_tolerans` — sıraya / ortama bağlı ölçüm gürültüsü) GEÇER + UYARI (iş özetinde
   satırlar; düzeltilir), fazlası KIRMIZI; CI pytest adımı kapsam yüzünden düşmez. DEĞİŞEN satırlarda tolerans YOK (madde 1).
5. **Ölçü için test silinmez, etiket yayılmaz;** ölü kod silinirse testleri de temizlenir.
6. **Atlama da sessiz değil:** CI'da atlanan her test `tools/ci/ci_atlanan_defteri.json`'da gerekçeli (yalnız Y = yalnız yayın makinesi
   eseri, P = platform / ortam). Eksik model / test girdisi CI model paketine girer (`tools/ci/ci_modelleri.py`), deftere GİRMEZ.

Kapılar: `tools/ci/tests/test_CT1f_*.py` · `tools/ci/tests/test_CT1c_ci_atlanan_defteri_KAPI.py`. `ci push`tan önce yerel CI eşi: `DENETIM\araclar\ci-esi\`.
