# -*- coding: utf-8 -*-
"""YC0 (istem 77 · yayın 1.9.54) — YAYINDAKİ telefon uygulaması (APK 2.3.36, `5509697f`) LE1'li yeni arka uçla KODLA eşleşir.

LE1 (Y329) sonrası sahadaki her telefon güncellemeden sonra BİR KEZ cihaz ekranındaki kodla yeniden eşleşir (genel anahtar sürüm
geçişinde yenilenir). Telefonların bir kısmı o an hâlâ 2.3.36'da olacak → eski istemcinin TAKAS ÇAĞRISI yeni arka uçta çalışmalı.

2.3.36'nın çağrısı (ölçüldü, `git show 5509697f:apps/ui/src/services/discovery.ts` `exchangeCodeForToken`):
  POST `<taban>/api/auth/exchange`  gövde YALNIZ `{"code": …}` (LE1'in `ad` alanı YOK) → yanıttan YALNIZ `d.token` okunur,
  sonraki istekler `X-API-Key: <token>`.
Kod → adres çözümlemesi 2.3.36'da Supabase `resolve_device(p_code)` ile; o yolun birebir aynı kaldığı
`test_LE1_f_supabase_ESLESME_sertlestirmesi.py::test_KRITIK_uyum_KOD_yolu_birebir_ayni_30_gun_ve_6_8_karakter`'de kilitli.
(İnternetsiz hotspot'ta 2.3.36 Supabase'e ulaşamadığı için eşleşemez — LE1'de ölçüldü; bu yüzden yayın 2.4.0 APK'sını da taşır — Y370 tek numara.)

GERÇEK: uygulama (TestClient, istemci adresi soket düzeyinde) + `servers.eslesme` (geçici kök). Sahte yalnız EN ALTTA: kod değeri.
"""

from __future__ import annotations

import pytest
from test_LE1_LAN_YALNIZ_eslestirilmis_cihaz_Y329 import (  # noqa: F401 (fikstürler)
    KOD,
    LAN,
    TUNEL,
    TUNEL_SOKET,
    YEREL,
    donanim,
    o,
)

# React Native fetch'in Android kullanıcı aracısı (2.3.36 `ad` göndermez → eşleşmiş cihazlar listesindeki ad bu olur)
ESKI_APK_UA = "okhttp/4.12.0"


@pytest.mark.parametrize("adres,bas", [(LAN, {}), (TUNEL_SOKET, TUNEL)], ids=["klinik_agi_LAN", "uzaktan_tunel"])
def test_KRITIK_2_3_36_govdesiyle_takas_ANAHTAR_verir_ve_anahtar_KORUNAN_ucta_CALISIR(o, adres, bas):  # noqa: F811
    r = o.c(adres).post("/api/auth/exchange", json={"code": KOD}, headers=dict(bas, **{"user-agent": ESKI_APK_UA}))
    assert r.status_code == 200, r.text[:200]
    anahtar = r.json().get("token")
    assert isinstance(anahtar, str) and len(anahtar) >= 16, (
        "2.3.36 yalnız `d.token` okur — yoksa eşleşme sessizce düşer"
    )
    korunan = o.c(adres).get("/api/patients", headers=dict(bas, **{"X-API-Key": anahtar}))
    assert korunan.status_code == 200, (korunan.status_code, korunan.text[:200])
    # cihaz ekranındaki eşleşmiş cihazlar listesinde görünür → oradan kaldırılabilir (LE1 c4)
    liste = o.c(YEREL).get("/api/auth/eslesmis-cihazlar")
    assert liste.status_code == 200 and ESKI_APK_UA in liste.text, liste.text[:300]


def test_KARSIT_2_3_36_YANLIS_kodla_anahtar_ALAMAZ(o):  # noqa: F811
    r = o.c(LAN).post("/api/auth/exchange", json={"code": "YANLIS99"}, headers={"user-agent": ESKI_APK_UA})
    assert r.status_code == 403 and "token" not in r.text, r.text[:200]


# ── ⚠️ ACİL DURDUR (Ö.4-Y8): güncellemeden sonra 2.3.36 telefonu GEÇERSİZ (yenilenmiş genel) anahtarını göndermeyi SÜRDÜRÜR ──────────


@pytest.mark.parametrize(
    "yol,govde",
    [
        ("/api/hardware/emergency_stop", {}),
        ("/api/session/stop", {}),
        ("/api/hardware/command", {"command": "stop_all_coils", "params": {}}),
    ],
)
@pytest.mark.parametrize("adres,bas", [(LAN, {}), (TUNEL_SOKET, TUNEL)], ids=["lan", "tunel"])
def test_KRITIK_BAYAT_anahtarli_2_3_36_ACIL_DURDUR_200_ve_bobin_DURUR(o, donanim, yol, govde, adres, bas):  # noqa: F811
    bayat = "eski-genel-anahtar-surum-gecisinde-yenilendi-0123456789"
    once = donanim.stop_all_cagri
    r = o.c(adres).post(yol, json=govde, headers=dict(bas, **{"X-API-Key": bayat, "user-agent": ESKI_APK_UA}))
    assert r.status_code == 200, (yol, r.status_code, r.text[:200])
    assert donanim.stop_all_cagri > once, f"{yol}: 200 döndü ama STM'e STOP gitmedi (bayat anahtarlı eski telefon)"
