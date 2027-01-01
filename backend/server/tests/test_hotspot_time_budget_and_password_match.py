# -*- coding: utf-8 -*-
"""DS-09 (2.4.4 · K-e35, GY-1, K-e27): cihaz Wi-Fi'si takılmaz, PEMF kapalıyken açık kalmaz, ekrandaki parola gerçek parolayla aynıdır.

1. `start_hotspot.ps1`in TOPLAM süresi sınırlı: Windows'un başlatma çağrısı hiç bitmese de betik arka ucun 120 sn'lik sınırından önce biter;
   süresi dolan başlatma "başarısız deneme" sayılır ve ağ arkada açıldıysa fark edilir.
2. `-Kapat` kilidi alamazsa da kapatır; kilidi bekleyen koşu, PEMF bu arada kapandıysa ağı AÇMAZ, açılırken kapandıysa geri KAPATIR.
3. Ağ ayarı süresinde bitmezse dosyadaki (ekrandaki) parola ağın GERÇEK parolasıyla uzlaştırılır; uzlaşmıyorsa ekran parola göstermez.
4. Telefon, açık erişim noktası PEMF'in değilse bunu ADSIZ öğrenir.
Sahte katman: `pemf_testkit.hotspot_winrt_fake` (gerçek hotspot'a ve gerçek ProgramData'ya dokunulmaz). Gerçek süreler tezgâhta ölçülür.
"""

from __future__ import annotations

import json
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

import pytest

from pemf_testkit import kok
from pemf_testkit.hotspot_winrt_fake import SahteMakine
from pemf_testkit.shared.INCE7_hotspot_migration_saved_on_apply_and_lock import _bekle, _kos_arkada, _tutucu

BETIK = kok() / "backend" / "server" / "scripts" / "start_hotspot.ps1"
SERVIS = kok() / "backend" / "server" / "src" / "pemf_backend" / "backend_service.py"
ESKI_242 = "Ab3dEf7hJk9mNp2Q"
PAROLA = "kedi-limon-bulut-elma-defne-47"
UYUSMAZ = {"yabanciSsid": None, "parolaUyusmuyor": True}
ps51 = pytest.mark.skipif(os.name != "nt", reason="Windows yok")


@pytest.fixture
def m(tmp_path):
    return SahteMakine(tmp_path)


def _sayi(ad: str) -> int:
    bulunan = re.search(rf"(?m)^\$(?:script:)?{ad}\s*=\s*(\d+)", BETIK.read_text(encoding="utf-8-sig"))
    assert bulunan, f"${ad} yok"
    return int(bulunan.group(1))


def _kayit(m: SahteMakine):
    return json.loads(m.durum_dosyasi.read_text(encoding="utf-8-sig")) if m.durum_dosyasi.exists() else None


# ── 1. toplam süre ─────────────────────────────────────────────────────────────────────────────────────────────────────────
def test_total_budget_leaves_room_inside_the_backend_timeout():
    sinir = int(
        re.search(r"def _start_hotspot_safe.*?timeout=(\d+)", SERVIS.read_text(encoding="utf-8"), re.S).group(1)
    )
    toplam, kilit = _sayi("ToplamButceMs"), _sayi("KilitBeklemeMs")
    assert toplam <= (sinir - 15) * 1000, "kabuk açılışı ve netsh yedeği için en az 15 sn kalmalı"
    assert kilit + 2 * _sayi("WinRtBeklemeMs") <= toplam, "kilit bekleyen koşu ayarlayıp açacak süreyi bulamaz"


@ps51
def test_starts_that_never_finish_stop_at_the_total_budget(m):
    m.conf_yaz("PEMF-Gateway", PAROLA)
    # Dolu makinede betik ilk denemeye 2 sn'de varamıyordu (0 deneme) → 8 sn. Bekleme aynı oranda: en çok 3 deneme sığar, sınır olmasa 4 olur.
    m.sureleri_kisalt(WinRtBeklemeMs=3600, ToplamButceMs=8000)
    kayit, gunluk, ap = m.kos(
        "yok",
        ap={"ssid": "PEMF-Gateway", "parola": PAROLA, "durum": "Off"},
        ortam_ek={"SAHTE_BASLAT_ASILI": "99"},
    )
    deneme = m.winrt(kayit).count("baslat")
    assert 1 <= deneme <= 3, f"toplam süre dolduktan sonra denemeyi sürdürdü ({deneme})"
    assert "toplam sure siniri" in gunluk and ap["durum"] == "Off", gunluk[-700:]
    assert "netsh wlan start hostednetwork" in " ".join(kayit), "Windows yedeği denenmedi"


@ps51
def test_a_single_wait_never_outlives_the_total_budget(m):
    """Tek bekleme 20 sn'ye dek sürebilir; toplam süreden 4 sn kaldıysa en çok 4 sn beklenir."""
    m.conf_yaz("PEMF-Gateway", PAROLA)
    m.sureleri_kisalt(ToplamButceMs=4000)
    _, gunluk, _ = m.kos(
        "yok", ap={"ssid": "PEMF-Gateway", "parola": PAROLA, "durum": "Off"}, ortam_ek={"SAHTE_BASLAT_ASILI": "99"}
    )
    beklenen = [int(s) for s in re.findall(r"WinRT islemi (\d+) sn'de bitmedi", gunluk)]
    assert all(s <= 4 for s in beklenen), f"toplam süre 4 sn iken {beklenen} sn beklendi"
    assert "toplam sure siniri" in gunluk, gunluk[-700:]


@ps51
def test_a_start_that_times_out_counts_as_one_failed_try(m):
    m.conf_yaz("PEMF-Gateway", PAROLA)
    m.sureleri_kisalt(WinRtBeklemeMs=300)
    kayit, gunluk, ap = m.kos(
        "yok", ap={"ssid": "PEMF-Gateway", "parola": PAROLA, "durum": "Off"}, ortam_ek={"SAHTE_BASLAT_ASILI": "1"}
    )
    assert m.winrt(kayit).count("baslat") == 2 and ap["durum"] == "On", gunluk[-700:]
    assert not [s for s in kayit if s.startswith("netsh")], "ikinci deneme yerine eski yedeğe düştü"


@ps51
def test_a_start_that_finished_behind_the_timeout_is_noticed(m):
    m.conf_yaz("PEMF-Gateway", PAROLA)
    m.sureleri_kisalt(WinRtBeklemeMs=300)
    kayit, gunluk, _ = m.kos(
        "yok",
        ap={"ssid": "PEMF-Gateway", "parola": PAROLA, "durum": "Off"},
        ortam_ek={"SAHTE_BASLAT_ASILI": "99", "SAHTE_BASLAT_GEC": "1"},
    )
    assert m.winrt(kayit).count("baslat") == 1, "açılmış ağı yeniden açmayı denedi"
    assert "Hotspot AKTİF" in gunluk and "netsh" not in " ".join(kayit)


# ── 2. PEMF kapalıyken ağ açık kalmaz ──────────────────────────────────────────────────────────────────────────────────────
@ps51
def test_shutdown_closes_the_network_even_without_the_lock(m):
    m.conf_yaz("PEMF-Gateway", PAROLA)
    m.sureleri_kisalt(KilitBeklemeMs=400)
    p, birak_iste, _ = _tutucu(m)
    try:
        kayit, gunluk, ap = m.kos(
            "sahip", kip="Kapat", backend=False, ap={"ssid": "PEMF-Gateway", "parola": PAROLA, "durum": "On"}
        )
    finally:
        birak_iste.write_text("x", encoding="utf-8")
        p.wait(timeout=60)
    assert "durdur" in m.winrt(kayit) and ap["durum"] == "Off", f"PEMF kapandı ama ağ açık kaldı: {gunluk[-500:]}"


@ps51
def test_a_keeper_run_still_skips_when_the_lock_is_busy(m):
    m.conf_yaz("PEMF-Gateway", PAROLA)
    m.sureleri_kisalt(KilitBeklemeMs=400)
    p, birak_iste, _ = _tutucu(m)
    try:
        kayit, gunluk, ap = m.kos("yok", kip="BekciKipi", ap={"ssid": "PEMF-Gateway", "durum": "Off"})
    finally:
        birak_iste.write_text("x", encoding="utf-8")
        p.wait(timeout=60)
    assert m.winrt(kayit) == [] and ap["durum"] == "Off" and "bu kosu atlandi" in gunluk


@ps51
@pytest.mark.parametrize("kip", ["BekciKipi", ""])
def test_a_run_that_waited_for_the_lock_does_not_open_after_pemf_closed(m, kip):
    m.conf_yaz("PEMF-Gateway", PAROLA)
    calisiyor = m.tmp / "backend_calisiyor.txt"
    calisiyor.write_text("x", encoding="utf-8")
    isaret = m.tmp / "kilit_isareti.txt"
    p, birak_iste, _ = _tutucu(m)
    try:
        with ThreadPoolExecutor(1) as ex:
            os.environ["SAHTE_BACKEND_DOSYASI"] = str(calisiyor)
            try:
                f = _kos_arkada(ex, m, isaret, "yok", kip=kip, ap={"ssid": "PEMF-Gateway", "durum": "Off"})
                assert _bekle(lambda: isaret.exists() or f.done()) and isaret.exists(), "koşu kilide varmadı (aparat)"
                calisiyor.unlink()
                time.sleep(0.2)
            finally:
                birak_iste.write_text("x", encoding="utf-8")
                kayit, gunluk, ap = f.result(timeout=240)
                del os.environ["SAHTE_BACKEND_DOSYASI"]
    finally:
        birak_iste.write_text("x", encoding="utf-8")
        p.wait(timeout=60)
    assert "baslat" not in m.winrt(kayit) and ap["durum"] == "Off", f"PEMF kapandıktan sonra ağı açtı: {gunluk[-500:]}"
    assert not [s for s in kayit if s.startswith("netsh")]


@ps51
def test_a_run_without_a_backend_at_start_is_not_stopped_by_the_new_check(m):
    m.conf_yaz("PEMF-Gateway", PAROLA)
    _, gunluk, ap = m.kos("yok", backend=False, ap={"ssid": "PEMF-Gateway", "parola": PAROLA, "durum": "Off"})
    assert ap["durum"] == "On", f"elle çalıştırılan kurulum koşusu ağı açmadı: {gunluk[-500:]}"


@ps51
def test_the_network_is_closed_again_when_pemf_closed_while_it_was_opening(m):
    m.conf_yaz("PEMF-Gateway", PAROLA)
    calisiyor = m.tmp / "backend_calisiyor.txt"
    calisiyor.write_text("x", encoding="utf-8")
    kayit, gunluk, ap = m.kos(
        "yok",
        ap={"ssid": "PEMF-Gateway", "parola": PAROLA, "durum": "Off"},
        ortam_ek={"SAHTE_BACKEND_DOSYASI": str(calisiyor), "SAHTE_BASLATINCA_BACKEND_KAPANIR": str(calisiyor)},
    )
    cagri = m.winrt(kayit)
    assert "baslat" in cagri and "durdur" in cagri and ap["durum"] == "Off", gunluk[-500:]


@ps51
def test_a_failed_try_is_not_repeated_after_pemf_closed(m):
    m.conf_yaz("PEMF-Gateway", PAROLA)
    calisiyor = m.tmp / "backend_calisiyor.txt"
    calisiyor.write_text("x", encoding="utf-8")
    kayit, _, _ = m.kos(
        "yok",
        ap={"ssid": "PEMF-Gateway", "parola": PAROLA, "durum": "Off", "baslat_hata": True},
        ortam_ek={"SAHTE_BACKEND_DOSYASI": str(calisiyor), "SAHTE_BASLATINCA_BACKEND_KAPANIR": str(calisiyor)},
    )
    assert m.winrt(kayit).count("baslat") == 1
    assert not [s for s in kayit if s.startswith("netsh")], "PEMF kapandıktan sonra eski yedekle açmayı denedi"


# ── 3. ekrandaki parola = ağın gerçek parolası ─────────────────────────────────────────────────────────────────────────────
@ps51
@pytest.mark.parametrize("ne_zaman", ["uygulandi", "gec"])
def test_a_password_that_was_applied_behind_the_timeout_is_saved(m, ne_zaman):
    m.conf_yaz("PEMF-Gateway", ESKI_242)
    m.sureleri_kisalt(WinRtBeklemeMs=300)
    _, gunluk, ap = m.kos(
        "yok",
        ap={"ssid": "PEMF-Gateway", "parola": ESKI_242, "durum": "Off"},
        ortam_ek={"SAHTE_YAPILANDIR_ASILI": ne_zaman},
    )
    assert ap["durum"] == "On" and ap["parola"] != ESKI_242, "aparat: yeni parola ağa geç uygulandı"
    assert m.conf_oku()["pass"] == ap["parola"], "ekrandaki parola ağın gerçek parolası DEĞİL"
    assert _kayit(m) is None
    assert ap["parola"] not in gunluk and ESKI_242 not in gunluk, "parola günlüğe yazıldı"
    if ne_zaman == "uygulandi":
        assert "UYGULANAMADI" not in gunluk, "parola uygulanmıştı, günlük 'uygulanamadı' diyor"


@ps51
def test_a_password_that_was_never_applied_keeps_the_old_one_on_screen(m):
    m.conf_yaz("PEMF-Gateway", ESKI_242)
    m.sureleri_kisalt(WinRtBeklemeMs=300)
    _, _, ap = m.kos(
        "yok",
        ap={"ssid": "PEMF-Gateway", "parola": ESKI_242, "durum": "Off"},
        ortam_ek={"SAHTE_YAPILANDIR_ASILI": "uygulanmadi"},
    )
    assert ap["parola"] == ESKI_242 == m.conf_oku()["pass"] and _kayit(m) is None


@ps51
def test_a_generated_password_that_was_not_applied_is_marked_not_shown(m):
    m.sureleri_kisalt(WinRtBeklemeMs=300)
    _, gunluk, ap = m.kos(
        "yok",
        ap={"ssid": "PEMF-Gateway", "parola": "onceki-parola", "durum": "Off"},
        ortam_ek={"SAHTE_YAPILANDIR_ASILI": "uygulanmadi"},
    )
    assert ap["durum"] == "On" and ap["parola"] == "onceki-parola"
    assert _kayit(m) == UYUSMAZ, "ağ önceki parolasıyla açık ama ekran yenisini gösterecek"
    assert "onceki-parola" not in gunluk and m.conf_oku()["pass"] not in gunluk
    # Sonraki koşular (3 dk'lık bekçi) işareti silmez; ağ doğru parolayla açılınca işaret kalkar.
    m.kos("sahip", kip="BekciKipi", ap={"ssid": "PEMF-Gateway", "parola": "onceki-parola", "durum": "On"})
    assert _kayit(m) == UYUSMAZ
    _, _, ap = m.kos("yok", ap={"ssid": "PEMF-Gateway", "parola": "onceki-parola", "durum": "Off"})
    assert ap["parola"] == m.conf_oku()["pass"] and _kayit(m) is None


@ps51
def test_an_unreadable_password_claims_nothing(m):
    m.conf_yaz("PEMF-Gateway", PAROLA)
    m.kos("sahip", ap={"ssid": "PEMF-Gateway", "parola": "", "durum": "On"})
    assert _kayit(m) is None


@ps51
def test_the_mark_falls_back_to_the_user_folder(m):
    m.conf_yaz("PEMF-Gateway", PAROLA)
    m.durum_dosyasi.mkdir()  # ortak klasördeki kayıt silinemez ve yazılamaz
    (m.durum_dosyasi / "x").write_text("x", encoding="utf-8")
    _, gunluk, _ = m.kos("sahip", ap={"ssid": "PEMF-Gateway", "parola": "baska-parola", "durum": "On"})
    kullanici = m.lad / "PEMF_System" / "hotspot_durum.json"
    assert json.loads(kullanici.read_text(encoding="utf-8-sig")) == UYUSMAZ, gunluk[-400:]


# ── 4. uç: ekran ve telefon ────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.fixture
def uc(monkeypatch, tmp_path):
    import pemf_backend.security.auth as auth
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server, system_router
    from pemf_backend.security import pairing as eslesme

    for ad in ("PEMF_HOTSPOT", "PEMF_HOTSPOT_PASS", "PEMF_HOTSPOT_SSID"):
        monkeypatch.delenv(ad, raising=False)
    monkeypatch.setattr(auth, "_require", True)
    klasor = tmp_path / "pd" / "PEMF_System"
    klasor.mkdir(parents=True)
    monkeypatch.setattr(system_router, "_hotspot_dosyalari", lambda: [klasor / "hotspot.json"])
    (klasor / "hotspot.json").write_text(json.dumps({"ssid": "PEMF-Gateway", "pass": PAROLA}), encoding="utf-8")
    ag = {"hotspot_active": True, "internet_connected": True}
    monkeypatch.setattr(
        api_server.state, "core", SimpleNamespace(get_service_status=lambda: {"network": ag}), raising=False
    )
    anahtar = eslesme.eslestir("t")[0]

    def al(yol="/api/gateway/status", telefon=False):
        if telefon:
            return TestClient(api_server.app, client=("192.168.137.70", 52902)).get(yol, headers={"X-API-Key": anahtar})
        return TestClient(api_server.app, client=("127.0.0.1", 52901)).get(yol)

    return SimpleNamespace(
        al=al,
        ag=ag,
        mp=monkeypatch,
        isaret=lambda v: (klasor / "hotspot_durum.json").write_text(json.dumps(v), encoding="utf-8"),
    )


def test_the_screen_shows_no_password_when_the_network_has_another_one(uc):
    assert uc.al().json()["hotspotParola"] == PAROLA
    uc.isaret(UYUSMAZ)
    d = uc.al().json()
    assert d["hotspotParola"] is None and d["hotspotParolaBekliyor"] is True, "çalışmayan parola ekranda"
    assert d["hotspotYabanciSsid"] is None and d["hotspotYabanciAcik"] is False
    r = uc.al("/api/gateway/hotspot-karekod")
    assert r.status_code == 404 and r.json()["detail"]["kod"] == "parolaYok", "çalışmayan parolanın karekodu verildi"
    uc.ag["hotspot_active"] = False  # ağ kapandı: işaret bayat, sonraki açılış doğru parolayı uygular
    assert uc.al().json()["hotspotParola"] == PAROLA


def test_the_phone_learns_a_foreign_network_without_its_name(uc):
    assert uc.al(telefon=True).json()["hotspotYabanciAcik"] is False
    uc.isaret({"yabanciSsid": "EVIM"})
    r = uc.al(telefon=True)
    assert r.json()["hotspotYabanciAcik"] is True and "EVIM" not in r.text
    assert uc.al().json()["hotspotYabanciAcik"] is True
    uc.ag["hotspot_active"] = False
    assert uc.al(telefon=True).json()["hotspotYabanciAcik"] is False
    uc.ag["hotspot_active"] = True
    uc.mp.setenv("PEMF_HOTSPOT", "0")  # PEMF hiç Wi-Fi açmıyor → açık olan her ağ PEMF'in değil
    uc.isaret({"yabanciSsid": None})
    assert uc.al(telefon=True).json()["hotspotYabanciAcik"] is True
