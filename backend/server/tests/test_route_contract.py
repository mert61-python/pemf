# Author: mertaygn, cglrgrkn
"""Characterization (golden-master): HTTP route SÖZLEŞMESİ.

Amaç: `api_server.py` domain-router bölünmesi (refactor B1) sırasında HTTP yüzeyinin
BİREBİR korunduğunu kanıtlamak. Bir route düşerse / eklenirse / path'i veya method'u
değişirse bu test KIRILIR → davranış-koruma ihlali erken yakalanır.

Kapsam DIŞI: FastAPI iç uçları (/docs, /openapi.json, /redoc, /docs/oauth2-redirect) —
bunlar framework-üretimi, dep sürümüne bağlı, refactor kapsamı değil.

Baseline: 2026-07-06 (refactor ÖNCESİ), PEMF_SIMULATE=1. 67 route → 68 (+1 F-7 /api/client/error, prod-readiness Faz 2).
"""

import os

_FASTAPI_INTERNAL = {"/docs", "/openapi.json", "/redoc", "/docs/oauth2-redirect"}

# (path, virgülle-birleşik-sıralı-methodlar) — refactor ÖNCESİ dondurulmuş sözleşme.
GOLDEN_ROUTES = {
    ("/api/ai/ai_pro/frame", "POST"),
    ("/api/ai/disease", "POST"),
    ("/api/ai/disease/kidney", "POST"),
    ("/api/ai/log", "GET"),
    ("/api/ai/log/{analiz_id}/pdf", "GET"),  # sahip 2026-09-12: ev sahibi analiz paylasimi
    ("/api/ai/log/{analiz_id}", "GET"),  # Y122/Y126 (2-F): kayit ayrintisi + onceki degerlendirme metinleri
    ("/api/ai/log/review", "POST"),  # 2026-08-06 hekim degerlendirmesi (onay/red/duzeltme)
    # 2026-08-08 KVKK silme hakki: AI gecmisini silmenin HICBIR yolu yoktu (kaldirma da silmiyor).
    ("/api/ai/log/delete", "POST"),
    ("/api/ai/log/delete_all", "POST"),
    ("/api/ai/log/delete_bulk", "POST"),  # DS-08 (2.4.4): seçili kayıtlar tek istekle
    # 2026-08-08 cihaz tasima: kayitlar makinede kaliyor (bulut senkronu YOK) → sifreli dosya.
    ("/api/data/export", "POST"),
    ("/api/data/import", "POST"),
    # 2026-08-08 cihaz operatorleri: tek makine, coklu veteriner (PIN ile cevrimdisi gecis).
    ("/api/operators", "GET"),
    ("/api/operators/enroll", "POST"),
    ("/api/operators/verify", "POST"),
    ("/api/operators/remove", "POST"),
    # 2026-10-08 D2.E14 · İG-6.63: "Kilitle" jetonu SUNUCUDA da iptal eder (yetki = jetonun kendisi).
    ("/api/operators/lock", "POST"),
    ("/api/ai/log", "POST"),
    ("/api/ai/pro/calibrate", "POST"),
    ("/api/ai/pro/organ", "POST"),
    ("/api/ai/pro/start", "POST"),
    ("/api/ai/pro/status", "GET"),
    ("/api/ai/pro/stop", "POST"),
    ("/api/ai/pro/surdur", "POST"),  # TE-4 · Y521 (istem 120 R1b): kayıp duraklatmasını operatör onayıyla sürdür
    # 2026-08-06 — hekim onay kapısı (sahip kararı: onaysız otonom tedavi başlamaz):
    ("/api/ai/pro/propose", "POST"),
    ("/api/ai/pro/approve", "POST"),
    ("/api/ai/pro/reject", "POST"),
    # 2026-08-25 — web/sunucu-kamerali kapali-dongu duzeltmesi (hazirlik onizlemesi:
    # organi lokalize eder, bobin surmez, seans baslatmaz — propose artik calisir):
    ("/api/ai/pro/hazirlik/baslat", "POST"),
    ("/api/ai/pro/hazirlik/durdur", "POST"),
    # 2026-11-10 — KD · Y260 kabin kalibrasyonu (sabit düzlem; araştırma, bobin sürmez):
    ("/api/ai/pro/kalibrasyon", "GET"),
    ("/api/ai/pro/kalibrasyon/kare", "POST"),
    ("/api/ai/pro/kalibrasyon/hesapla", "POST"),
    ("/api/ai/pro/kalibrasyon/kaydet", "POST"),
    ("/api/ai/pro/kalibrasyon/dogrula", "POST"),
    ("/api/ai/pro/kalibrasyon/fantom", "POST"),
    # 2026-11-10 — KD-2 (sahip): numune tabanı yükseltmesi + kalibre etmeden devam:
    ("/api/ai/pro/kalibrasyon/taban", "POST"),
    ("/api/ai/pro/kalibrasyon/sahne-yenile", "POST"),
    # 2026-12-03 — KI1 (istem 83, Y381) kabin konumu kabin İŞARETLERİNDEN (araştırma, bobin sürmez, ölçü istemez):
    ("/api/ai/pro/kalibrasyon/isaret", "POST"),
    # 2026-11-27 — KK1 (istem 65, Y323) kabin kalibrasyonu DIŞA / İÇE AKTARMA + kabin kimliği onayı (araştırma, bobin sürmez):
    ("/api/ai/pro/kalibrasyon/paket/disa-aktar", "POST"),
    ("/api/ai/pro/kalibrasyon/paket/incele", "POST"),
    ("/api/ai/pro/kalibrasyon/paket/ice-aktar", "POST"),
    ("/api/ai/pro/kalibrasyon/kimlik-onayla", "POST"),
    ("/api/ai/rna/kidney", "POST"),
    ("/api/ai/sound/cat", "POST"),
    ("/api/ai/vision/cat_organ", "POST"),
    ("/api/ai/vision/em_fantom", "POST"),
    ("/api/ai/vision/em_petri", "POST"),
    ("/api/ai/vision/histopath", "POST"),
    ("/api/ai/vision/scratch", "POST"),
    # INC-D-20 (SHP-15 bellek kolu, B:G5b-4a): Yara Kapanma modülü açılınca modeli ısıt (idempotent; JSON gövde zorunlu).
    ("/api/ai/vision/scratch/isit", "POST"),
    # AI hazırlık self-testi (2026-08-27 saha bulgusu): modül kodu ve model dosyası
    # AYRI raporlanır — "model paketi gerekli" yanlış-teşhisini kökünden ayırt eder.
    ("/api/ai/hazirlik", "GET"),
    ("/api/ai/vision/kidney_ct", "POST"),
    ("/api/ai/vision/landmark", "POST"),
    ("/api/ai/vision/reticulocytes", "POST"),
    ("/api/ai/vision/segmentation", "POST"),
    ("/api/ai/vision/thermal", "POST"),
    # 2026-08-06 — masaüstü oturum devri (E-özelliği): Tauri client Supabase oturumunu backend'e
    # devreder, uygulama alıp kendi giriş ekranını atlar (çift giriş yok). Yalnız bellekte + yalnız
    # 127.0.0.1/::1 (bkz. backend/server/src/pemf_backend/api/auth_router.py, backend/server/tests/test_desktop_session.py).
    ("/api/auth/desktop-session", "DELETE"),
    ("/api/auth/desktop-session", "GET"),
    ("/api/auth/desktop-session", "POST"),
    ("/api/auth/exchange", "POST"),
    # LE1 (istem 68 · Y329): cihaz ekranında eşleşmiş cihazlar listesi + kaldır (yalnız loopback).
    ("/api/auth/eslesmis-cihazlar", "GET"),
    ("/api/auth/eslesmis-cihazlar/{kimlik}/kaldir", "POST"),
    ("/api/auth/eslestirme-kodu/yenile", "POST"),
    ("/api/auth/token", "GET"),
    ("/api/client/error", "POST"),  # F-7 (prod-readiness Faz 2): frontend ErrorBoundary crash raporu
    ("/api/coil/batch", "POST"),
    # 2026-09-11: bipolar/unipolar surus kipi (firmware paketi 120 -> 121 bayt, ATOMIK sevk).
    ("/api/coil/surus_kipi", "POST"),
    ("/api/coil/{coil_id}/control", "POST"),
    ("/api/dashboard-snapshot", "GET"),
    ("/api/discovery", "GET"),
    ("/api/gateway/status", "GET"),
    ("/api/gateway/hotspot-karekod", "GET"),
    ("/api/hardware/auto_preset", "POST"),
    ("/api/hardware/cleanup_esp", "POST"),
    ("/api/hardware/command", "POST"),
    ("/api/hardware/emergency_stop", "POST"),
    ("/api/hardware/estop_mandali/sifirla", "POST"),
    # 2026-10-18 sahip bildirimi: launcher kapanış durdurması (boşta kapanış mandalı diske yazmaz)
    ("/api/hardware/kapanis_durdur", "POST"),
    ("/api/hardware/reset_pwm", "POST"),
    ("/api/hardware/selftest", "POST"),
    ("/api/health", "GET"),
    ("/api/history/", "GET"),
    ("/api/history/delete", "POST"),
    ("/api/history/delete_bulk", "POST"),  # sahip 2026-09-12: toplu seans silme
    # sahip 2026-09-13: "kullanici da kalan hakkini gormeli". ⚠️ BILEREK system_router'da:
    # ai_router'in bagimliliklarinda jeton_gate var ve tanimadigi yolu "goruntu" (1 jeton)
    # sinifina dusurur -> bakiyeyi SORMAK jeton yakardi.
    ("/api/jeton/bakiye", "GET"),
    ("/api/history/export_csv", "GET"),
    ("/api/history/export_patient_pdf", "GET"),
    ("/api/history/export_pdf", "GET"),
    ("/api/history/statistics", "GET"),
    ("/api/history/update_notes", "POST"),
    (
        "/api/history/seans_csv_klasoru/ac",
        "POST",
    ),  # Y331 (istem 63 YS2 g): Seans CSV klasörünü cihazın kendi ekranından aç
    (
        "/api/history/raporlar_klasoru/ac",
        "POST",
    ),  # Y342 (istem 63 YS3 e): İndir düğmelerinin Raporlar klasörünü cihazın kendi ekranından aç
    ("/api/history/pemf_vet_klasoru/ac", "POST"),  # DS-08 (2.4.4): Raporlar + Seans CSV'nin üst klasörü
    ("/api/history/csv_kaydet", "POST"),  # 2.4.5 #25: petri / fantom sonucunun CSV'si Raporlar klasörüne
    ("/api/history/{session_id}", "DELETE"),
    ("/api/history/{session_id}", "GET"),
    ("/api/history/{session_id}/coil_runs.csv", "GET"),
    ("/api/history/{session_id}/details", "GET"),
    ("/api/kpi/summary", "GET"),
    ("/api/notifications/clear", "POST"),
    ("/api/patients", "GET"),
    ("/api/patients", "POST"),
    ("/api/patients/delete_all", "POST"),
    ("/api/patients/delete_bulk", "POST"),  # sahip 2026-09-12: toplu hasta silme
    ("/api/patients/{patient_id}", "DELETE"),
    ("/api/patients/{patient_id}/delete", "POST"),
    ("/api/session/active", "GET"),
    ("/api/session/interrupted", "GET"),  # BG79 · Y777 (2): açılışta "yarıda kaldı" satırı
    ("/api/session/interrupted/{session_id}/seen", "POST"),
    ("/api/session/notes", "POST"),
    # 2026-09-11 seans ORTASINDA parametre degisikligi (kart + doz kaydi; DONANIMA dokunmaz).
    ("/api/session/parametre_guncelle", "POST"),
    ("/api/session/start", "POST"),
    ("/api/session/stop", "POST"),
    ("/api/settings/", "GET"),
    ("/api/settings/", "POST"),
    # 2026-08-09 (Tier 1) VERI SAKLAMA AYARI: seans PII'si sure dolunca `[REDACTED]` ile GERI
    # DONUSSUZ maskeleniyordu ve bu SESSIZ oluyordu; sure yalnizca PEMF_RETAIN_PII_DAYS ortam
    # degiskeniyle ayarlanabiliyordu (hicbir veteriner bilmez). Klinik 366. gunde hasta adi
    # yerine [REDACTED] gorup sebebini bulamiyordu. Karar artik operatorun ve GORUNUR.
    ("/api/settings/retention", "GET"),
    ("/api/settings/retention", "POST"),
    # 2026-10-19 I18N-0 (Y161): cihaz duzeyindeki ARAYUZ DILI — masaustu arayuz dil secince yazar; launcher ve istek disi
    # uretimler (zamanlanmis bildirim, arka plan PDF) okur. Profil / hesap DEGIL.
    ("/api/settings/arayuz-dili", "GET"),
    ("/api/settings/arayuz-dili", "POST"),
    # T2D-2 (Tezgâh-2 #3): AI Pro kabin kamerası CİHAZ düzeyinde seçilir (sabit VideoCapture(0) yerine) + Ayarlar'dan tarama.
    ("/api/settings/kabin-kamerasi", "GET"),
    ("/api/settings/kabin-kamerasi", "POST"),
    ("/api/settings/kabin-kamerasi/tara", "POST"),
    ("/api/settings/kabin-kamerasi/kare", "POST"),  # T3 · Y189: petri / fantom analizine kabin kamerasından tek kare
    ("/api/settings/kabin-kamerasi/canli/baslat", "POST"),  # T3 · Y190: petri / fantom canlı kabin kamerası
    ("/api/settings/kabin-kamerasi/canli/kare", "GET"),
    ("/api/settings/kabin-kamerasi/canli/durdur", "POST"),
    # 2026-08-09 DENETIM IZI (Tier 3): geri donussuz islemlerin (toplu silme, disa/ice aktarma,
    # operator ekleme-cikarma, PII redaksiyonu) tek izi 60 MB'lik DONEN bir metin log'unda
    # KIMLIKSIZ tek bir satirdi. Artik sifreli DB icinde EKLEME-ONLY `audit_events` tablosu var;
    # bu uc onu okunabilir kilar (yazilip hic bakilmayan iz, olmayan izle aynidir).
    ("/api/audit/events", "GET"),
    # 2026-08-09 DESTEK PAKETI (Tier 3): saha teshisi "telefonda ProgramData yolunu tarif etmek"ti;
    # 60 MB'lik loglarin ICINDE hasta adi gecebiliyor → "logu yolla" demek kontrolsuz kisisel veri
    # aktarimi istemekti. Bu uc, cihazdaki GERCEK hasta adlarini maskeler, sir/DB dosyalarini
    # PAKETE ALMAZ ve ne yaptigini OZET.json ile soyler.
    ("/api/support/bundle", "POST"),
    ("/api/system/info", "GET"),
    # 2026-08-09 FELAKET KURTARMA GORUNURLUGU (denetim, ENGEL): kurtarma kodu uretiliyor ve
    # dosyaya yaziliyordu ama operatore YALNIZ log'dan soyleniyordu → kod sifreli DB ile AYNI
    # diskte kaliyor, disk olunce off-site yedekler bile acilamiyordu. Arayuz artik onaylanana
    # kadar kalici uyari gosterir. `recovery-code` KATI LOOPBACK'tir (kod = tum verinin ana
    # anahtari; LAN'a/tunele sizmasi at-rest sifrelemeyi anlamsiz kilar).
    ("/api/system/recovery-status", "GET"),
    ("/api/system/recovery-code", "GET"),
    ("/api/system/recovery-ack", "POST"),
    # GY-B1 / B2 (Y337 · istem 61 5b): "Kaydettim" doğrulama sorusu + kodu PDF olarak belge klasörüne / USB belleğe yazma (loopback).
    ("/api/system/recovery-challenge", "GET"),
    ("/api/system/recovery-code/kaydet", "POST"),
    # GA (istem 53, 19-11 · Y298): geliştirici modülleri (dijital ikiz + kontrol) — `api/module_router.py`. Seçme / başlatma / uygulama
    # yalnız JSON (D5), DURDUR / BIRAK her zaman açık (ACİL DURDUR modüllere de gider). Yığına AŞAMA 3'te girdi; sözleşme o gün
    # güncellenmemişti (zincir 56 AŞAMA 4 kapısında ölçüldü).
    ("/api/moduller", "GET"),
    ("/api/moduller/baslat", "POST"),
    ("/api/moduller/birak", "POST"),
    ("/api/moduller/durdur", "POST"),
    ("/api/moduller/durum", "GET"),
    ("/api/moduller/gorunurluk", "POST"),
    ("/api/moduller/uygula", "POST"),
    ("/api/moduller/{kimlik}/sec", "POST"),
    # Y308 (sahip 19-11): kabin sensörü (MLX) konumu — İSTEĞE BAĞLI; seans sırasında (canlı) ve sonra (geçmiş) giriş / düzeltme / silme.
    ("/api/session/sensor_konumu", "GET"),
    ("/api/session/sensor_konumu", "POST"),
    ("/api/history/{session_id}/sensor_konumu", "POST"),
    ("/api/history/{session_id}/sensor_konumu/{kayit_id}", "PUT"),
    ("/api/history/{session_id}/sensor_konumu/{kayit_id}", "DELETE"),
    ("/api/ikiz/arsiv", "GET"),  # DI2 (istem 98 · Y436): dijital ikiz ölçüm arşivi — KİMLİKLİ (muaf değil)
    # DI3 (istem 98 · Y436 "ayarla açılan"): dijital ikize canlı kabin kamerası — KİMLİKLİ (muaf değil; kimliksiz `/ikiz/` kökünde DEĞİL)
    ("/api/ikiz/kamera/baslat", "POST"),
    ("/api/ikiz/kamera/kare", "GET"),
    ("/api/ikiz/kamera/durdur", "POST"),
    # SHP-24 (R243 E:G7a · Y554 / Y557): seans şablonları — `api/session_plan_router.py`. Yükleme ≠ başlatma (karta yazan uç YOK);
    # şablon hasta verisi taşımaz. KİMLİKLİ (muaf değil); gövdesiz `/yukle` yalnız JSON (D5).
    ("/api/seans-sablonlari", "GET"),
    ("/api/seans-sablonlari", "POST"),
    ("/api/seans-sablonlari/{kimlik}", "PUT"),
    ("/api/seans-sablonlari/{kimlik}", "DELETE"),
    ("/api/seans-sablonlari/{kimlik}/yukle", "POST"),
    # 2026-12-30: 2.4.5 #E1 (Y812) kedi kesiti hesabı + Elmer paketinin indirilmesi / kaldırılması:
    # Y839 (2.4.5): kişinin hakkı; kilit kapalıyken boş yanıt.
    ("/api/access/me", "GET"),
    ("/api/access/refresh", "POST"),
    ("/api/access/file", "POST"),
    ("/api/simulation/cat-runs", "POST"),
    ("/api/simulation/cat-runs/{run_id}", "GET"),
    ("/api/simulation/cat-runs/{run_id}", "DELETE"),
    ("/api/simulation/cat-runs/{run_id}/result", "GET"),
    ("/api/simulation/elmer", "GET"),
    ("/api/simulation/elmer", "DELETE"),
    ("/api/simulation/elmer/download", "POST"),
    ("/api/simulation/elmer/download", "DELETE"),
    ("/api/simulation/own-cat-runs", "POST"),
    ("/api/update/apply", "POST"),
    ("/api/update/rollback", "POST"),
    ("/api/update/status", "GET"),
    ("/favicon.ico", "GET"),
    ("/metrics", "GET"),
    ("/simulator", ""),
    ("/ikiz", ""),  # DI2 (istem 98): öğrencinin çevrimdışı ikiz derlemesi — KOŞULLU (paket varsa), bkz. `_ikiz_mountlu`
    ("/ws", ""),
}


def _current_routes():
    from pemf_backend.api.api_server import app

    out = set()
    for r in app.routes:
        path = getattr(r, "path", None)
        if not path or path in _FASTAPI_INTERNAL:
            continue
        methods = ",".join(sorted(getattr(r, "methods", []) or []))
        out.add((path, methods))
    return out


# ⚠️ KOŞULLU MOUNT (2026-08-12). `/simulator` üretimde ŞARTLI bağlanır — `api_server.py`:
#     sim_path = index.html'i olan ilk aday (common/package_paths DEMA_DIST, ESKI_DEMA_DIST) ya da None
#     if sim_path: app.mount("/simulator", ...)
# `dist` bir DERLEME ÇIKTISIDIR ve depoda izlenmez (`git ls-files` → 0), dolayısıyla CI'da
# YOKTUR. Sözleşme bunu yansıtmadığı için test CI'da "Route KAYBOLDU: [('/simulator','')]"
# diye düşüyordu — gerçekte hiçbir rota kaybolmamıştı, sadece varlık ortama bağlıydı.
# Koşul üretimin KENDİ yardımcısıyla hesaplanır; api_server'daki şart değişirse burası da
# birlikte değişsin, iki taraf ayrı ayrı eskimesin diye.
def _simulator_mountlu() -> bool:
    from pemf_backend.api.api_server import sim_path

    return sim_path is not None


def _ikiz_mountlu() -> bool:
    """DI2: `/ikiz` YALNIZ ikiz paketi (`index.html`) varsa bağlanır — üretimin KENDİ kararı (`api_server.ikiz_path`, bağlanan yol ya da
    None); depoda ikiz derlemesi yok → bugün CI'da da yerelde de bağlı DEĞİL."""
    from pemf_backend.api.api_server import ikiz_path

    return ikiz_path is not None


#: Koşullu rota → bağlı mı (üretimin kendi koşuluyla).
_KOSULLU_ROTALAR = {("/simulator", ""): _simulator_mountlu, ("/ikiz", ""): _ikiz_mountlu}


def _beklenen_rotalar() -> set:
    """Golden sözleşme, bu ortamda gerçekten bağlanabilecek rotalara indirgenmiş hâli."""
    return {r for r in GOLDEN_ROUTES if r not in _KOSULLU_ROTALAR or _KOSULLU_ROTALAR[r]()}


def test_route_contract_unchanged():
    """HTTP route envanteri refactor öncesi golden ile BİREBİR aynı olmalı."""
    current = _current_routes()
    beklenen = _beklenen_rotalar()
    missing = beklenen - current  # route düştü / path-method değişti
    added = current - beklenen  # beklenmeyen route eklendi / path değişti
    assert not missing, f"Route KAYBOLDU veya path/method değişti: {sorted(missing)}"
    assert not added, f"Beklenmeyen/değişmiş route: {sorted(added)}"
    # 72 → 75 (+3 masaüstü oturum devri) → 78 (+3 hekim onay kapısı: propose/approve/reject), 2026-08-06
    # → 83 (+2 KVKK AI-geçmişi silme, +2 cihaz taşıma) → 87 (+4 cihaz operatörleri), 2026-08-08
    # → 90 (+3 felaket kurtarma görünürlüğü: recovery-status/code/ack), 2026-08-09
    # → 92 (+2 veri saklama ayarı: settings/retention GET+POST), 2026-08-09 Tier 1
    # → 93 (+1 denetim izi okuma: audit/events GET), 2026-08-09 Tier 3
    # → 94 (+1 destek paketi: support/bundle POST), 2026-08-09 Tier 3
    # → 96 (+2 web AI Pro hazırlık önizlemesi: ai/pro/hazirlik/baslat+durdur), 2026-08-25
    # Sayı da koşula göre daralır: simülatör derlemesi yoksa 96 değil 95 beklenir. Toplamın
    # KENDİSİ hâlâ sabitlenir (yeni rota sessizce eklenemez) — yalnız koşullu olan düşülür.
    # → 98 (+1 AI hazırlık self-testi: ai/hazirlik GET), 2026-08-27 saha bulgusu
    # → 99 (+1 bipolar/unipolar sürüş kipi: coil/surus_kipi POST), 2026-09-11
    # → 100 (+1 seans-ortası parametre güncelleme: session/parametre_guncelle POST), 2026-09-11
    # → 105 (+1 acil durdurma mandalını sıfırla: hardware/estop_mandali/sifirla POST — D1.81 · Y4), 2026-10-01
    # → 106 (+1 operatör sunucu kilidi: operators/lock POST — D2.E14 · İG-6.63), 2026-10-08
    # → 107 (+1 AI kaydı ayrıntısı: ai/log/{analiz_id} GET — Y122/Y126), 2026-10-10
    # → 108 (+1 launcher kapanış durdurması: hardware/kapanis_durdur POST — "önceki oturumda ACİL DURDUR" bandı), 2026-10-18
    # → 110 (+2 cihaz arayüz dili: settings/arayuz-dili GET+POST — I18N-0 · Y161), 2026-10-19
    # → 113 (+3 kabin kamerası: settings/kabin-kamerasi GET+POST, /tara POST — T2D-2), 2026-10-23
    # → 114 (+1 kabin kamerası tek kare: settings/kabin-kamerasi/kare POST — T3 · Y189), 2026-10-23
    # → 117 (+3 canlı kabin kamerası: settings/kabin-kamerasi/canli/{baslat POST, kare GET, durdur POST} — T3 · Y190), 2026-10-24
    # → 123 (+6 KD · Y260 kabin kalibrasyonu: /api/ai/pro/kalibrasyon GET + kare / hesapla / kaydet / dogrula / fantom POST), 2026-11-10
    # → 125 (+2 KD-2: /api/ai/pro/kalibrasyon/taban + /sahne-yenile POST), 2026-11-10
    # → 133 (+8 GA geliştirici modülleri: /api/moduller GET, durum GET, {kimlik}/sec, baslat, uygula, durdur, birak, gorunurluk POST), 2026-11-20
    # → 138 (+5 Y308 kabin sensörü konumu: session/sensor_konumu GET+POST, history/{id}/sensor_konumu POST + /{kayit_id} PUT+DELETE), 2026-11-20
    # → 139 (+1 Y331 seans CSV klasörünü aç: history/seans_csv_klasoru/ac POST), 2026-11-27 (istem 63 YS2 g)
    # → 140 (+1 Y342 Raporlar klasörünü aç: history/raporlar_klasoru/ac POST), 2026-11-27 (istem 63 YS3 e)
    # → 142 (+2 GY-B1 / B2 kurtarma kodu: system/recovery-challenge GET + system/recovery-code/kaydet POST), 2026-11-28 (istem 61 DK 5b)
    # → 146 (+4 KK1 kabin kalibrasyonu paketi: /api/ai/pro/kalibrasyon/paket/{disa-aktar, incele, ice-aktar} + /kimlik-onayla POST), 2026-11-27 (istem 64 OF1b birleşimi: 142 + 4)
    # → 149 (+3 LE1: auth/eslesmis-cihazlar GET + {kimlik}/kaldir POST · S-LE.3 auth/eslestirme-kodu/yenile POST), 2026-12-01 (istem 77 YC0: dalga-2 146 + LE 3)
    # → 150 (+1 KI1: ai/pro/kalibrasyon/isaret POST — kabin konumu kabin İŞARETLERİNDEN, istem 83 · Y381), 2026-12-03
    # → 152 (+1 DI2 dijital ikiz arşivi: ikiz/arsiv GET · +1 KOŞULLU `/ikiz` statik kökü — paket yoksa düşülür), 2026-12-06 (istem 98)
    # → 155 (+3 DI3 dijital ikize canlı kabin kamerası: ikiz/kamera/{baslat POST, kare GET, durdur POST}), 2026-12-06 (istem 98)
    # → 156 (+1 TE-4 · Y521: ai/pro/surdur POST — kayıp nedeniyle duraklatılan AI Pro sürüşünü operatör onayıyla sürdür), 2026-12-17 (istem 120 R1b)
    # → 161 (+5 SHP-24 seans şablonları: seans-sablonlari GET+POST, /{kimlik} PUT+DELETE, /{kimlik}/yukle POST), 2026-12-22 (R243 E:G7a)
    # → 162 (+1 SHP-4 cihaz Wi-Fi karekodu: gateway/hotspot-karekod GET — yalnız cihazın kendi ekranı), 2026-12-22 (R243 E:G4a)
    # → 158 (−4 SEC-1: auth/register · auth/login · auth/reset POST + auth/admin-code GET KALDIRILDI — çağıran yok), 2026-12-23 (R243 E:G4b)
    # → 159 (+1 INC-D-20 yara modeli modül açılınca ısıtma: ai/vision/scratch/isit POST), 2026-12-24 (R243 B:G5b-4a)
    # → 161 (+2 DS-08: ai/log/delete_bulk POST + history/pemf_vet_klasoru/ac POST), 2026-12-28 (2.4.4 d24/sunucu)
    # → 163 (+2 BG79: session/interrupted GET + /{session_id}/seen POST), 2026-12-28 (2.4.4 d24/sunucu)
    # → 171 (+8 simülasyon hesabı: simulation/cat-runs POST, /{run_id} GET+DELETE, /result GET · simulation/elmer GET+DELETE, /download POST+DELETE), 2026-12-30 (2.4.5 #E1 · Y812)
    # → 172 (+1 #25 sonuç tablosu: history/csv_kaydet POST), 2026-12-30 (2.4.5 C şeridi)
    # → 175 (+3 erişim: access/me GET · access/refresh, access/file POST), 2026-12-31 (2.4.5 · Y839)
    # → 176 (+1 ölçüsü yazılan kedinin elektrik alanı: simulation/own-cat-runs POST), 2027-01-01 (2.4.5 · Y848)
    assert len(current) == len(beklenen) == 176 - (0 if _simulator_mountlu() else 1) - (0 if _ikiz_mountlu() else 1)
