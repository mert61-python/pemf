# Author: mertaygn, cglrgrkn
"""Characterization: sistem/durum GET uçlarının RESPONSE SHAPE'i (anahtar kümesi).

Route-contract PATH'i korur; bu test RESPONSE gövdesinin anahtar-kümesini dondurur →
extraction sırasında bir handler'ın çıktı-şekli (ör. transkripsiyon hatası, eksik alan)
değişirse KIRILIR. Özellikle `/api/health` kurulum-doğrulaması (`atRestEncrypted`,
`status`) için kritik.

Baseline: 2026-07-06. Client kurulumu test_api_safety ile aynı (PEMF_SIMULATE kapalı).
"""

import pytest
from fastapi.testclient import TestClient

GOLDEN_SHAPES = {
    "/api/health": {
        "atRestEncrypted",
        "core_initialized",
        "deviceId",
        "localIp",
        "pairingCode",
        "service",
        "services",
        "status",
        "stmConnected",
        # ⚠️ BILINCLI SEKIL DEGISIKLIGI 2026-09-18 — "BAGLI" ile "UYUMLU" AYRI SORULARDIR.
        # `stmConnected` yalnizca "kart konusuyor mu" der. Eski firmware (5 bobin) backend'in
        # 120 baytlik paketini anlamaz, her pakete NACK doner ve PWM'e hic dokunmaz — ama
        # `STM_READY` bastigi icin `stmConnected` YINE TRUE olur. Belirti: gosterge yesil,
        # hata yok, HICBIR bobin calismiyor. Bu iki alan o ayrimi gorunur kilar:
        #   stmUyumlu: true=uyumlu · false=KESIN uyumsuz (seans 409 ile reddedilir) ·
        #              null=banner taninmadi/henuz gorulmedi (seans ENGELLENMEZ)
        # Kapi: backend/server/tests/test_stm_firmware_compat_gate.py
        "stmUyumlu",
        "stmUyumsuzlukSebebi",
        # ⚠️ BILINCLI SEKIL DEGISIKLIGI 2026-10-14 (TD1, tezgâh Oturum 13): operatör KODU (FW-PAKET = kartın yazılımı
        # uyumsuz · FW-KIMLIK = doğrulanamadı · null = bant yok). `stmUyumsuzlukSebebi` destek metnidir (teknik).
        "stmUyumKodu",
        "tunnelUrl",
        # DENETIM P2 (BILINCLI sekil degisikligi): bulut cihaz-registry durumu. 'secret_mismatch'
        # KALICI bir hatadir (TOFU muhru — yeniden kurulum sonrasi device_secret degisti) ve
        # eskiden yalnizca log'a dusuyordu; operator uzaktan erisimin neden sessizce
        # guncellenmedigini goremiyordu. Bu test tam da sekil degisikliklerini yakalamak icin
        # var → altin kume kasitli olarak genisletildi.
        "cloudRegistry",
        # DENETIM 2026-08-04 P2 #13 (BILINCLI sekil degisikligi): launcher'in "bu porttaki
        # GERCEKTEN benim baslattigim backend mi?" dogrulamasi. find_free_port portu bind edip
        # hemen birakiyor; o pencerede portu kapan yerel bir surec HTTP 200 dondugu icin "hazir"
        # saniliyordu → kapanistaki E-stop POST'u ONA gidiyor, gercek bobinler hastanin uzerinde
        # kaliyordu. Deger YALNIZ loopback'e verilir (tunele/LAN'a sizarsa dogrulama anlamsiz);
        # `PEMF_HEALTH_NONCE` verilmemisse None doner. Bkz. launcher/core/src/backend.rs.
        "launcherNonce",
        # GI3 GB-A3 (BILINCLI sekil degisikligi): launcher'in calisan backend'i SAHIPLENME / Supabase jetonunu DEVRETME kaniti.
        # Sabit `service` imzasi sirsizdi (ayni PC'deki ikinci Windows hesabi portu kapip jetonlari aliyordu); ham launcherNonce her
        # yerel surece yansidigi icin toplanip tekrar oynatilabilirdi. `?launcherChallenge=<hex>` ile YALNIZ loopback'e
        # HMAC(PEMF_SAHIPLIK_SIRRI, meydan:port) doner; aksi halde None. Bkz. backend/server/tests/test_GI3_GBA3_health_owner_proof_no_secret_leak.py
        "launcherProof",
        # DENETIM 2026-08-04 (BILINCLI sekil degisikligi): launcher oto-guncellemesi acilista
        # SESSIZCE `/S` kurulum yapar; NSIS yukseltme kancasi PEMF_Backend.exe'yi oldurur →
        # HASTA UZERINDE SUREN seans yarida kesilirdi. Launcher artik guncellemeden ONCE bunu
        # okuyup seans varsa ERTELIYOR. launcherNonce ile ayni gerekcede YALNIZ loopback'e verilir
        # (auth-muaf + tunelden erisilebilir bir uc; "su an tedavi suruyor" disari sizmamali).
        "sessionActive",
        # DENETIM 2026-08-09 (BILINCLI sekil degisikligi): tibbi kayit DB'si yazilabilir mi.
        # DB acilamazken seans baslatma yolu tum DB hatalarini "best-effort" sayip yutuyordu →
        # bobinler enerjileniyor, tedavi uygulaniyor, ama seans/coil-run/sensor kaydinin HICBIRI
        # yazilmiyordu (hastanin aldigi doz geriye donuk BILINEMEZ). Kayitsiz tedavi artik 503 ile
        # reddedilir; bu alan olmadan ariza ancak veteriner seans baslatmayi DENEYINCE, yani hasta
        # masadayken gorunuyordu. Bkz. api_server._kayit_db_hazir + backend/server/tests/test_db_ready_gate.py.
        "dbReady",
        # D1.37 · B-3.8 (2026-10-01, BILINCLI sekil degisikligi): DB acilista acilamazsa backend artik
        # OLMUYOR, DB'siz (kisitli) aciliyor. `dbReady` false iken NEDENI ("Hasta veritabani goc bekliyor …");
        # true iken null. Yol/istisna ayrintisi tasimaz (bu uc auth-muaf). Bkz. test_startup_DB_not_open_estop_alive.
        "dbSebep",
        # DENETIM 2026-08-09 Tier 3 (BILINCLI sekil degisikligi): SURUM GORUNURLUGU.
        # `/api/health` saha teshisinin ilk duragi ama surumu HIC soylemiyordu; destek telefonda
        # "hangi surum" diye sorup operatore menu tarif etmek zorunda kaliyordu. `buildId` ise
        # surumun soyleyemedigini soyler: ayni "1.9.5" farkli paket icerigi calistirabilir
        # (yeniden yayin, yarim guncelleme, elle kopyalanmis dosya) — deger, launcher'in kurdugu
        # paketin sha256'sinin ilk 12 hanesidir (PEMF_BASE_SHA). Launcher'siz calistirmada None
        # (uydurma kimlik URETILMEZ). Bkz. backend/server/tests/test_version_visibility.py.
        "version",
        "buildId",
        # YH-A4 (2026-11-16, BILINCLI sekil degisikligi · Tezgah-2 listesi 5): `paketIcerigi` = CALISAN runtime'in icerik
        # kimligi (app katmani ozeti, `_app_roots.json`); `buildId` launcher KAYDINI soyler ve yerel deneme kurulumunda
        # yayindaki paketi gosterir. Kaynaktan / eski pakette None. Bkz. backend/server/tests/test_YH_A4_package_content_runtime_id.py.
        "paketIcerigi",
        # D1.81 · Y4 (2026-10-01, BILINCLI sekil degisikligi): ACIL DURDURMA MANDALI — kuruluyken hicbir START kabul
        # edilmez; arayuz (oturumsuz Karsilama/Giris ekranlari dahil) durumu ve "Sifirla"yi gosterir. Uzak istemci
        # yalniz `aktif`i gorur. Bkz. backend/server/tests/test_estop_latch_Y4_no_START_passes.py.
        "estopMandali",
        # D1.116 · B-4.11 (2026-10-06, BILINCLI sekil degisikligi): oto-firmware durumu (eylem, gerekce, son yakma sonuc
        # kodu; D1.119 · Y16 launcher sinyali `istemciGeriAlinmali`). Eskiden yalniz servis gunlugundeydi. Yerel/LAN'a
        # ayrinti, tunel istemcisine None. Bkz. backend/server/tests/test_firmware_status_health_support_package_D1116.py.
        "firmwareGuncelleme",
        # Y118 (2026-10-09, BILINCLI sekil degisikligi): veri klasoru AG PAYLASIMINDA mi (UNC / eslenmis ag surucusu) —
        # SQLite orada guvenilir degil; arayuz bandi bu alani gosterir. Yalniz bayrak (yol gunlukte); yerel/LAN'a bool,
        # tunel istemcisine None. Bkz. backend/server/tests/test_data_root_net_share_alert_Y118.py.
        "veriKokuAgda",
        # 2.4.5 (BILINCLI sekil degisikligi): kedi organ modelleri program paketinden mi yukleniyor. Baslatici true gormeden eski
        # kopyalari (~209 MB) silmez (launcher/core backend.rs). Yalniz bu bilgisayara; uzak istemciye None.
        # Bkz. backend/server/tests/test_core_models_in_package_health_field.py.
        "cekirdekModelPakette",
    },
    "/api/discovery": {"capabilities", "localIp", "port", "service", "tunnelUrl", "version"},
    "/api/system/info": {
        "deviceId",
        "hardwareVersion",
        "pairingCode",
        "softwareVersion",
        "stmConnected",
        "timestamp",
        "tunnelUrl",
        # 2-F incelemesi §10 #7 (D5, BILINCLI sekil eki): sensor telemetri kaydi yazilabiliyor mu {acik, hata, sonHata, yazilan,
        # atilan}. Yol tasimaz; yerel/LAN'a dict, tunel istemcisine None. Bkz. backend/server/tests/test_sensor_record_error_visible_half_line_apart_D5E7.py.
        "sensorKaydi",
    },
    "/api/gateway/status": {
        "bridgeConnected",
        "brokerRunning",
        # ⚠️ BILINCLI SEKIL DEGISIKLIGI 2026-10-24 (D3 T-e, Tezgâh-2 #8; yalnız-ek): ESP alt sistemi bilinçli kapalı mı
        # (Cihaz Köprüsü "Devre dışı") ve internet ÖLÇÜLMEDİ mi (servis yok / ilk ölçüm öncesi → "Bilinmiyor", "Kapalı" DEĞİL).
        "espEtkin",
        "gatewayState",
        "hotspotActive",
        "hotspotAcilis",
        # ⚠️ BILINCLI SEKIL DEGISIKLIGI 2026-12-17 (HU-242.1 · Y538; yalnız-ek): cihaz başına hotspot SSID / parolası — YALNIZ
        # cihazın kendi ekranına dolu (LAN / tünel / doğrudan çağrı None); eski istemciler alanı yok sayar.
        "hotspotParola",
        # ⚠️ BILINCLI SEKIL DEGISIKLIGI 2026-12-21 (R4-A.1; yalnız-ek): hotspot önceki parolasıyla açık, yeni parola henüz üretilmedi.
        "hotspotParolaBekliyor",
        # ⚠️ BILINCLI SEKIL DEGISIKLIGI 2026-12-22 (R4b-F.1; yalnız-ek): hotspot'u PEMF açmadıysa nedeni — (b) bu kurulumda PEMF Wi-Fi
        # açmıyor (PEMF_HOTSPOT=0) · (a) açık erişim noktası başka adla (kullanıcının kendi hotspot'u). Yalnız cihazın kendi ekranına dolu.
        "hotspotPemfAcmiyor",
        "hotspotSsid",
        # DS-09 (2026-12-28, BILINCLI sekil eki): acik olan Wi-Fi PEMF'in degil (bool). Telefona da dolu gider ama agin ADI gitmez.
        "hotspotYabanciAcik",
        "hotspotYabanciSsid",
        "internetBilinmiyor",
        "mosquitto",
        "mqttConnected",
        "network",
        "networkOnline",
        "stmConnected",
    },
    "/api/kpi/summary": {
        "avgDurationMin",
        "coilUsage",
        "completedSessions",
        "last7Days",
        "modeDistribution",
        "stoppedSessions",
        "totalSessions",
    },
}


@pytest.fixture(scope="module")
def client():
    from pemf_backend.api import api_server

    return TestClient(api_server.app)


@pytest.mark.parametrize("path,expected_keys", sorted(GOLDEN_SHAPES.items()))
def test_status_endpoint_shape(client, path, expected_keys):
    r = client.get(path)
    assert r.status_code == 200, f"{path} -> HTTP {r.status_code}"
    assert set(r.json().keys()) == expected_keys, f"{path} response anahtar-kümesi DEĞİŞTİ"
