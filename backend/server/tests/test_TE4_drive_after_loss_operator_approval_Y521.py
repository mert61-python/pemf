# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""TE-4 · Y521 (tezgâh 15-12, güvenlik) — kamera / hedef / plaka KAYBIYLA duran AI Pro sürüşü, kaynak geri gelince KENDİLİĞİNDEN SÜRMEZ.

ÖLÇÜLEN (2.4.1, tezgâh 15-12 NOTLAR 262–267 + 277–283): TY3 seans #66'da plaka örtülünce sürüş durdu, panel "plaka doğrulanınca sürüş
sürer" dedi; FK2'de kamera USB'si geri takılınca bobinler sürmeye devam etti ("iki kez yaşandı" — sahibin eli kabindeyken). Kod
bunu bilerek yapıyordu (`ai_router._kamera_kaybi_stopu` "kamera dönüp hedef bulununca sürüş sürer").

İSTENEN (Y521): seans "kayıp nedeniyle duraklatıldı" hâlinde kalır; ekranda neden + Sürdür (operatör onayı) + Bitir; onaysız HİÇBİR
yoldan (kamera dönüşü, hedef / plaka dönüşü, yeniden konumlanma) bobine sürüş komutu gitmez; ACİL DURDUR ve 8 sn kuralı AYNEN.

DÜZELTME: her kayıp STOP'u (`estop_latch.kayip_nesli_artir`) KAYIP DURAKLATMASI kurar; `gozlem_engeli` (HC durum kilidi altında,
sürüş yazımıyla aynı kritik bölge) duraklatmada TAZE gözlemi de reddeder; yalnız `/api/ai/pro/surdur` (JSON `{"onay": true}`, seans
sahibi, mandal yok) kaldırır — kaldırırken kayıp nesli artar (onaydan ÖNCE alınmış gözlem sürmez). Yeni onaylı seans sıfırlar.

KAPI: GERÇEK onay akışı (`/ai/pro/start`) + GERÇEK döngü / `/frame` + GERÇEK `HardwareController` (kayıtçı kuyruk, firmware aynası).
Sahte olan yalnız EN ALT kat: kamera nesnesi, lokalizasyon, doz modeli. Kamera / plaka kolları: `test_GI3_GBB1_*`, `test_KA_KP4_*`,
`test_ODD_B1_*` (aynı sözleşmeye güncellendi); mobil kare kolu ayrıca `test_ai_pro_KAYIP_STOPU_*`.
"""

from __future__ import annotations

import threading
import time

import numpy as np
import pytest

from pemf_testkit import ai_pro_rig as ap

N_PIN = 3  # ⚠️ ürün sabitinden OKUNMAZ (İG-5.1 değeri)


class _Kamera:
    def __init__(self, *a, **k):
        pass

    def isOpened(self):  # noqa: N802
        return True

    def read(self):
        return True, np.zeros((8, 8, 3), dtype=np.uint8)

    def release(self):
        pass


@pytest.fixture
def d(monkeypatch, tmp_path):
    """GERÇEK döngü + GERÇEK HC; lokalizasyon `durum["bulundu"]`a göre (her tur yeniden ölçülür)."""
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    from pemf_testkit.recorder_hardware import gercek_hc

    ns = ap.kur(monkeypatch, tmp_path, dongu_noop=False)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    monkeypatch.setattr(ns.air, "_ORGAN_LOCALIZE_INTERVAL_S", 0.0)
    monkeypatch.setattr(ns.air.cv2, "VideoCapture", _Kamera)
    durum = {"bulundu": True}
    monkeypatch.setattr(
        ns.air,
        "_localize_organ",
        lambda f, o: (durum["bulundu"], 10.0, 20.0, 30.0, 0.9 if durum["bulundu"] else 0.0, None, True),
    )
    ns.durum = durum
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            ns.hc = hc
            yield ns
    finally:
        ns.air._ai_loop_active = False
        ap.dongu_bitir(ns.air)
        ns.geri()


def _durak(ns) -> dict:
    return ns.c.get("/api/ai/pro/status").json().get("kayipDuraklatma")


def _baslat_sur(ns, istemci: str = ""):
    _pid, r = ap.onayli_baslat(ns, istemci=istemci)
    assert r.status_code == 200, r.text[:300]
    assert ap.bekle(lambda: bool(ap.calisan(ns)), 8), "aparat: döngü bobini sürmedi"


def test_KRITIK_TE4_DONGU_hedef_kaybi_sonra_hedef_DONER_STMye_surus_YOK_Surdur_ile_SURER(d):
    """MUTASYON: `kayip_nesli_artir` duraklatma kurmazsa / döngü `_duraklatildi`yı yok sayarsa → hedef dönünce sürer → KIRMIZI."""
    _baslat_sur(d)
    d.durum["bulundu"] = False
    assert ap.bekle(lambda: ap.calisan(d) == [], 6), "aparat: hedef kaybında STOP yok"
    once = ap.paket_sayisi(d)
    tahmin_once = d.tahmin.sayi
    d.durum["bulundu"] = True  # kaynak DÖNDÜ (operatörün eli kabinde olabilir)
    ap.bekle(lambda: False, 3.5)  # ≥ 3 tur: her tur yeniden ölçülür ve hedef bulunur
    assert ap.surus_paketleri(d, once) == [] and ap.calisan(d) == [], (
        f"TE-4: hedef dönünce STM'ye operatör onayı OLMADAN sürüş komutu gitti ({len(ap.surus_paketleri(d, once))} paket)"
    )
    assert d.tahmin.sayi == tahmin_once, "duraklatmada doz modeli (tahmin) çağrıldı — sürüş yolu açılmamalı"
    assert _durak(d) == {"aktif": True, "neden": "hedef", "surusBaslamadi": False}  # R4-D.10: sürüldükten sonraki kayıp
    assert d.air._ai_organ_cache["localized"] is True, "duraklatmada konum ölçülmeye devam etmeli (panel hedefi görsün)"
    with d.api._session_lock:
        assert d.api._active_session.get("is_active") is True, "duraklatma seansı BİTİRMEZ (operatör Bitir'e basar)"
    r = d.c.post("/api/ai/pro/surdur", json={"onay": True})
    assert r.status_code == 200 and r.json() == {
        "status": "success",
        "kayipDuraklatma": {"aktif": False, "neden": "", "surusBaslamadi": False},
    }, r.text
    assert ap.bekle(lambda: sorted(ap.calisan(d)) == list(range(1, 8)), 3), "Sürdür'den sonra sürüş SÜRMEDİ"
    assert _durak(d) == {"aktif": False, "neden": "", "surusBaslamadi": False}


def test_KRITIK_TE4_DONGU_Surdur_sonrasi_YENI_kayip_yeniden_DURAKLATIR(d):
    """Sürdür tek seferliktir: sonraki kayıp yine duraklatır (sayaç taze; N turda STOP)."""
    _baslat_sur(d)
    for _ in range(2):
        d.durum["bulundu"] = False
        assert ap.bekle(lambda: ap.calisan(d) == [], 6)
        d.durum["bulundu"] = True
        ap.bekle(lambda: False, 1.5)
        assert ap.calisan(d) == [], "duraklatmada sürüş döndü"
        assert d.c.post("/api/ai/pro/surdur", json={"onay": True}).status_code == 200
        assert ap.bekle(lambda: bool(ap.calisan(d)), 3)


def test_KRITIK_TE4_DONGU_Surdur_sonrasi_kayip_SAYACI_TAZE_tek_kayip_turu_yeniden_DURAKLATMAZ(d):
    """Duraklatmada kayıp sayılmaz; Sürdür'den sonra sayaç SIFIRDAN — tek kayıp turu (< N) yeniden STOP / duraklatma üretmez.
    MUTASYON: Sürdür'de `_lost_streak` sıfırlanmazsa → ilk kayıp turunda (sayaç zaten ≥ N) STOP + duraklatma → KIRMIZI."""
    _baslat_sur(d)
    d.durum["bulundu"] = False
    assert ap.bekle(lambda: ap.calisan(d) == [], 6)
    ap.bekle(lambda: False, 1.2)  # duraklatmada kayıp turları (sayılmaz)
    assert d.c.post("/api/ai/pro/surdur", json={"onay": True}).status_code == 200
    ap.bekle(lambda: False, 1.0)  # Sürdür'den sonra yalnız ~1 kayıp turu (< N)
    durak_ara = _durak(d)
    d.durum["bulundu"] = True
    surdu = ap.bekle(lambda: bool(ap.calisan(d)), 3)
    assert durak_ara["aktif"] is False, f"Sürdür'den sonra tek kayıp turu yeniden duraklattı ({durak_ara})"
    assert surdu, "Sürdür'den sonra hedef bulununca sürmedi"


def test_KRITIK_TE4_SABIT_NUMUNE_Surdur_sonrasi_pencere_TAZE_baslar(monkeypatch, tmp_path):
    """Sabit numune: Sürdür'den sonra plaka doğrulama penceresi (8 sn kuralı; testte kısaltılmış) SIFIRDAN başlar — Sürdür'ün hemen
    ardından gelen doğrulanamayan tur yeniden STOP / duraklatma üretmez, plaka doğrulanınca sürer.
    MUTASYON: Sürdür'de `_dogrulama_sifirla` çağrılmazsa → ilk doğrulanamayan turda pencere 'dolmuş' sayılır → yeniden duraklar → KIRMIZI."""
    from pemf_testkit.shared import ODD_B1_petri_fixed_sample_plan_tolerance_Y300 as odd

    with odd._calistir(monkeypatch, tmp_path, pencere_s=2.5) as (ns, durum):
        odd._baslat_ve_sur(ns)
        durum["mod"] = "engel"
        assert ap.bekle(lambda: ap.calisan(ns) == [], 6)
        assert ap.bekle(lambda: ns.c.get("/api/ai/pro/status").json()["kayipDuraklatma"]["aktif"] is True, 3)
        assert ns.c.post("/api/ai/pro/surdur", json={"onay": True}).status_code == 200
        ap.bekle(lambda: False, 1.2)  # plaka hâlâ doğrulanamıyor (pencere 2,5 sn — dolmadı)
        durak_ara = ns.c.get("/api/ai/pro/status").json()["kayipDuraklatma"]
        durum["mod"] = "bulundu"
        surdu = ap.bekle(lambda: odd._teldeki_duty(ns) == tuple(odd.D_PLAN) and bool(ap.calisan(ns)), 5)
    assert durak_ara["aktif"] is False, (
        "Sürdür'ün hemen ardından (pencere dolmadan) yeniden duraklatıldı — pencere tazelenmedi"
    )
    assert surdu, "Sürdür + plaka doğrulandı ama sürmedi"


def test_KRITIK_TE4_ARKA_KALKAN_duraklatmada_yol_disi_enerjilenen_bobin_DURDURULUR(d):
    """Duraklatmada STOP her turda yinelenir (i7-F-1 arka kalkanı). MUTASYON: duraklatma dalındaki STOP silinir → KIRMIZI."""
    _baslat_sur(d)
    d.durum["bulundu"] = False
    assert ap.bekle(lambda: ap.calisan(d) == [], 6)
    d.durum["bulundu"] = True
    ap.bekle(lambda: False, 1.2)
    # yol DIŞI (gözlem bağlamı olmayan) sürüşün vekili: duraklatma onu kapılamaz ama döngünün STOP'u durdurur
    assert d.hc.update_coil(1, 1.0, 30.0, 0.0, 5, start=True) is True and ap.calisan(d) == [1], "aparat: vekil sürüş"
    assert ap.bekle(lambda: ap.calisan(d) == [], 2.5), "duraklatmada yeniden enerjilenen bobin DURDURULMADI"


def test_KRITIK_TE4_FRAME_mobil_kayip_sonra_hedef_DONER_surmez_Surdur_ile_surer(monkeypatch, tmp_path):
    """Mobil `/frame` yolu: duraklatmayı yalnız `gozlem_engeli` uygular (HC kilidi). MUTASYON: `gozlem_engeli` duraklatmayı yok
    sayarsa → dönen kare sürer → KIRMIZI. Sürdür kare kayıp sayacını sıfırlar (onaydan önceki kareler yeni duraklatma kurmaz)."""
    from pemf_testkit.recorder_hardware import gercek_hc

    ns = ap.kur(monkeypatch, tmp_path)
    monkeypatch.setattr(ns.air, "_ORGAN_LOCALIZE_INTERVAL_S", 0.0)
    durum = {"b": True}
    monkeypatch.setattr(ns.air, "_localize_organ", lambda f, o: (durum["b"], 10.0, 20.0, 30.0, 0.9, None, True))
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            ns.hc = hc
            _pid, r = ap.onayli_baslat(ns)
            assert r.status_code == 200
            assert ap.kare(ns).json().get("driven") is True
            durum["b"] = False
            for _ in range(N_PIN):
                ap.kare(ns)
            assert ap.calisan(ns) == []
            once = ap.paket_sayisi(ns)
            durum["b"] = True
            sonuc = [ap.kare(ns).json().get("driven") for _ in range(2 * N_PIN)]
            assert not any(sonuc) and ap.surus_paketleri(ns, once) == [] and ap.calisan(ns) == [], (
                f"TE-4 (mobil): hedef dönünce operatör onayı OLMADAN sürüldü {sonuc}"
            )
            assert ns.air._frame_kayip["seri"] >= N_PIN
            assert ns.c.post("/api/ai/pro/surdur", json={"onay": True}).status_code == 200
            assert ns.air._frame_kayip["seri"] == 0, "Sürdür mobil kayıp sayacını sıfırlamadı"
            assert ap.kare(ns).json().get("driven") is True and ap.calisan(ns)
    finally:
        ns.geri()


def test_KRITIK_TE4_HC_kapisi_duraklatmada_TAZE_gozlem_de_REDDEDILIR_STOP_ve_elle_surus_SERBEST():
    """Asıl kapı DURUM KİLİDİ ALTINDA: duraklatmada taze gözlem damgalı START reddedilir (paket YOK); duraklatma SIRASINDA alınmış
    gözlem Sürdür'den sonra da sürmez (onaydan önceki kare); STOP ve gözlem bağlamı olmayan (elle) sürüş etkilenmez.
    MUTASYON: `kayip_surdur` kayıp neslini artırmazsa → duraklatmadaki gözlem Sürdür'le sürer → KIRMIZI."""
    from pemf_backend.device import estop_latch as m

    from pemf_testkit.recorder_hardware import gercek_hc

    with gercek_hc() as hc:
        n0 = len(hc.core._hw_send_queue.paketler)
        m.kayip_nesli_artir(neden="kamera")
        taze = m.kayip_nesli()  # duraklatma SIRASINDA alınmış gözlem (kaynak döndü)
        with m.gozlem_baglami(taze):
            assert hc.update_coil(1, 1.0, 30.0, 0.0, 5, start=True) is False
        assert len(hc.core._hw_send_queue.paketler) == n0, "duraklatmada STM'ye paket gitti"
        assert hc.update_coil(2, 1.0, 30.0, 0.0, 5, start=True) is True, (
            "gözlem bağlamı olmayan (elle) sürüş engellendi"
        )
        assert hc.update_coil(2, 0, 0, 0, 0, start=False) is True, "STOP duraklatmada reddedildi"
        assert m.kayip_surdur() is True
        with m.gozlem_baglami(taze):
            assert hc.update_coil(1, 1.0, 30.0, 0.0, 5, start=True) is False, "onaydan ÖNCEKİ gözlem Sürdür'le SÜRDÜ"
        with m.gozlem_baglami(m.kayip_nesli()):
            assert hc.update_coil(1, 1.0, 30.0, 0.0, 5, start=True) is True, "Sürdür'den sonra yeni gözlem sürmedi"
        hc.stop_all_coils()


def test_TE4_mandal_birim_kollari_neden_ilk_kalir_surdur_bos_metinler():
    from pemf_backend.device import estop_latch as m

    assert m.kayip_duraklatmasi()["aktif"] is False
    s0 = m.kayip_duraklatmasi()["surdurme"]
    n0 = m.kayip_nesli()
    assert m.kayip_surdur() is False and m.kayip_nesli() == n0, "duraklatma yokken Sürdür nesle dokundu"
    m.kayip_nesli_artir(neden="plaka")
    m.kayip_nesli_artir(neden="kamera")  # yinelenen STOP'lar İLK nedeni değiştirmez
    d = m.kayip_duraklatmasi()
    assert d["aktif"] is True and d["neden"] == "plaka" and d["zaman"] > 0 and d["surdurme"] == s0
    m.kayip_nesli_artir()  # nedensiz çağrı (eski çağıranlar) "hedef" varsayar — duraklatma zaten kurulu
    taze = m.kayip_nesli()
    assert m.gozlem_engeli(taze, dil="tr") == m.duraklatma_mesaji("tr")
    assert "Sürdür" in m.gozlem_engeli(taze, dil="tr")
    assert "Resume" in m.gozlem_engeli(taze, dil="en")
    assert m.gozlem_engeli(taze - 1, dil="tr") == m.kayip_mesaji("tr"), "bayat gözlem eski iletisini korumalı"
    assert m.gozlem_engeli() == "", "bağlamsız (AI Pro dışı) denetim yok"
    assert m.kayip_surdur() is True
    d = m.kayip_duraklatmasi()
    assert d == {"aktif": False, "neden": "", "zaman": 0.0, "surdurme": s0 + 1}
    assert m.gozlem_engeli(m.kayip_nesli()) == ""
    m.kayip_nesli_artir()
    assert m.kayip_duraklatmasi()["neden"] == "hedef"
    m.kayip_duraklatmasini_sifirla()
    assert m.kayip_duraklatmasi()["aktif"] is False and m.gozlem_engeli(m.kayip_nesli()) == ""


def test_TE4_duraklatma_metni_katalog_hatasinda_TR_sabite_duser(monkeypatch):
    from pemf_backend.common import translate as ceviri
    from pemf_backend.device import estop_latch as m

    def _patla(*a, **k):
        raise KeyError("sahte")

    tr, en = m.duraklatma_mesaji("tr"), m.duraklatma_mesaji("en")
    assert tr == m.DURAKLATMA_MESAJI, "TR katalog değeri kaynak sabitiyle BAYT BAYT aynı olmalı (fail-safe yedek)"
    assert en != tr and "Resume" in en and not any(h in en for h in "çğıöşüÇĞİÖŞÜ"), en
    monkeypatch.setattr(ceviri, "t", _patla)
    assert m.duraklatma_mesaji("en") == m.DURAKLATMA_MESAJI


def test_TE4_SURDUR_ucu_kapilari(monkeypatch, tmp_path):
    """Sürdür ucu: JSON zorunlu (basit POST 422) · onay false 422 · seans yok 409 · yabancı istemci 403 · duraklatma yok 409 ·
    başarı → duraklatma kalkar, mobil sayaç 0, yeniden ölçüm · ACİL DURDUR mandalı 409 (duraklatma KALIR). Bitir = `/ai/pro/stop`.
    MUTASYON: yabancı denetimi / sayaç sıfırlama / yeniden ölçüm / mandal denetimi silinirse → KIRMIZI."""
    from pemf_backend.device import estop_latch as m

    ns = ap.kur(monkeypatch, tmp_path)  # döngü yok (yarışsız birim): mühür elle, seans sahibi "sahip-1"
    try:
        c = ns.c
        assert c.post("/api/ai/pro/surdur").status_code == 422, "gövdesiz basit POST kabul edildi (D5)"
        assert c.post("/api/ai/pro/surdur", data={"onay": "true"}).status_code == 422, "form gövdesi kabul edildi (D5)"
        r = c.post("/api/ai/pro/surdur", json={"onay": False})
        assert r.status_code == 422 and "Sürdür" in r.json()["detail"], r.text
        r = c.post("/api/ai/pro/surdur", json={"onay": True})
        assert r.status_code == 409 and "seans" in r.json()["detail"].lower(), r.text
        ap.muhurlu_seans_yaz(ns.api)
        ns.air._ai_owner_client = "sahip-1"
        r = c.post("/api/ai/pro/surdur", json={"onay": True, "client_id": "baska"})
        assert r.status_code == 403 and "başka bir cihaz" in r.json()["detail"], r.text
        r = c.post("/api/ai/pro/surdur", json={"onay": True, "client_id": "sahip-1"})
        assert r.status_code == 409 and "duraklatılmamış" in r.json()["detail"], r.text
        m.kayip_nesli_artir(neden="hedef")
        r = c.post("/api/ai/pro/surdur", json={"onay": True, "client_id": "baska"})
        assert r.status_code == 403 and m.kayip_duraklatmasi()["aktif"] is True, "yabancı istemci duraklatmayı kaldırdı"
        ns.air._frame_kayip.update(onay="test-onay", seri=7)
        ns.air._ai_relocalize = False
        r = c.post("/api/ai/pro/surdur", json={"onay": True, "client_id": "sahip-1"})
        assert r.status_code == 200 and m.kayip_duraklatmasi()["aktif"] is False, r.text
        assert ns.air._frame_kayip["seri"] == 0, "Sürdür mobil kayıp sayacını sıfırlamadı"
        assert ns.air._ai_relocalize is True, "Sürdür yeniden ölçüm istemedi (onaydan sonraki ilk gözlem bekletilir)"
        m.kayip_nesli_artir(neden="kamera")
        m.mandalla("test-te4")
        r = c.post("/api/ai/pro/surdur", json={"onay": True, "client_id": "sahip-1"})
        assert r.status_code == 409 and m.kayip_duraklatmasi()["aktif"] is True, (
            "mandal kuruluyken Sürdür duraklatmayı kaldırdı"
        )
        assert c.post("/api/ai/pro/stop").status_code == 200, "Bitir (durdurma) kapılandı"
    finally:
        ns.geri()


def test_KRITIK_TE4_YENI_onayli_seans_onceki_duraklatmayi_KALDIRIR(d):
    """Önceki seansın kaybı yeni (hekim onaylı) seansı kilitlemez. MUTASYON: `/start`taki sıfırlama silinir → yeni seans sürmez."""
    from pemf_backend.device import estop_latch as m

    m.kayip_nesli_artir(neden="kamera")
    assert _durak(d)["aktif"] is True
    _baslat_sur(d)
    assert _durak(d) == {"aktif": False, "neden": "", "surusBaslamadi": False}


def test_TE4_duraklatma_stopu_ASLA_firlatmaz_bildirim_yalniz_istenince(monkeypatch):
    from pemf_backend.api import ai_router as air
    from pemf_backend.api import api_server as api

    olay: list = []
    monkeypatch.setattr(api, "_stop_session_coils", lambda ids: olay.append(("stop", list(ids))) or [4])
    monkeypatch.setattr(api, "_bildir_teyitsiz_stop", lambda t, k: olay.append(("bildir", t, k("tr"))))
    air._duraklatma_stopu(bildir=False)
    assert olay == [("stop", list(range(1, 8)))]
    air._duraklatma_stopu(bildir=True)
    assert olay[-1] == ("bildir", [4], "AI Pro hedef-kaybı durdurması")

    def _patla(ids):
        raise OSError("sahte: STOP")

    monkeypatch.setattr(api, "_stop_session_coils", _patla)
    air._duraklatma_stopu(bildir=True)  # fırlatmaz (döngü iş parçacığı ölmesin)


def test_TE4_YANILTICI_metin_KALKTI_plaka_nedeni_kendiliginden_DEVAM_ETMEZ_der():
    """Eski panel nedeni "plaka yeniden doğrulanınca sürüş kendiliğinden devam eder" diyordu — Y521'le YANLIŞ olurdu."""
    from pemf_backend.common import translate as ceviri

    tr = ceviri.t("ai.pro.sabitNumune.durdu", dil="tr", sn=8, neden="X.")
    en = ceviri.t("ai.pro.sabitNumune.durdu", dil="en", sn=8, neden="X.")
    assert "kendiliğinden devam ETMEZ" in tr and "Sürdür" in tr and "devam eder" not in tr, tr
    assert "does NOT resume automatically" in en and "Resume" in en, en


def test_KRITIK_TE4_FRAME_kayip_STOP_gunlugu_NEDENI_duraklatmayi_ayirir(monkeypatch, tmp_path, caplog):
    """Mobil `/frame` kayıp STOP günlüğü: İLK STOP (duraklatma henüz yok) "hedef bulunamadı"; duraklatma KURULDUKTAN sonraki yinelenen
    STOP "kayıp duraklatması — Sürdür bekleniyor" der (operatöre / destek günlüğüne gerçek durum). R242 R3 mutasyon kapısı (D1): koşul
    ters çevrilince iki neden yer değiştiriyordu ve hiçbir test görmüyordu."""
    import logging

    from pemf_testkit.recorder_hardware import gercek_hc

    ns = ap.kur(monkeypatch, tmp_path)
    monkeypatch.setattr(ns.air, "_ORGAN_LOCALIZE_INTERVAL_S", 0.0)
    durum = {"b": True}
    monkeypatch.setattr(ns.air, "_localize_organ", lambda f, o: (durum["b"], 10.0, 20.0, 30.0, 0.9, None, True))
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            _pid, r = ap.onayli_baslat(ns)
            assert r.status_code == 200
            assert ap.kare(ns).json().get("driven") is True
            durum["b"] = False
            caplog.clear()
            with caplog.at_level(logging.WARNING, logger="ai_router"):
                for _ in range(2 * N_PIN):
                    ap.kare(ns)
            stoplar = [k.getMessage() for k in caplog.records if "ardışık karedir sürülemedi" in k.getMessage()]
            assert len(stoplar) == 2, stoplar
            assert "(hedef bulunamadı)" in stoplar[0], stoplar
            assert "(kayıp duraklatması — Sürdür bekleniyor)" in stoplar[1], stoplar
    finally:
        ns.geri()


def test_KRITIK_TE4_kayip_STOPu_NESLI_artirir_YENI_seansta_kayip_ONCESI_gozlem_SURMEZ():
    """Kayıp STOP'u nesli de ARTIRIR (yalnız duraklatma kurmaz): yeni onaylı seans duraklatmayı kaldırır ama nesle dokunmaz — kayıptan
    ÖNCE alınıp uçuşta kalmış gözlemi reddeden TEK savunma bu artıştır. MUTASYON (R242 R3 kapısı A1): `_kayip_nesli += 0` hayatta
    kalıyordu — öteki testlerde duraklatma da kurulu olduğu için eksik artış görünmüyordu."""
    from pemf_backend.device import estop_latch as m

    from pemf_testkit.recorder_hardware import gercek_hc

    with gercek_hc() as hc:
        n0 = len(hc.core._hw_send_queue.paketler)
        ucusta = m.kayip_nesli()  # lokalizasyon başladı ("bulundu" dönecek)
        assert m.kayip_nesli_artir(neden="hedef") != ucusta, "kayıp STOP'u nesli artırmadı"
        m.kayip_duraklatmasini_sifirla()  # yeni onaylı seans (`/api/ai/pro/start`)
        assert m.gozlem_engeli(ucusta, dil="tr") == m.kayip_mesaji("tr"), "kayıptan ÖNCEKİ gözlem taze sayıldı"
        with m.gozlem_baglami(ucusta):
            assert hc.update_coil(1, 1.0, 30.0, 0.0, 5, start=True) is False, "kayıptan ÖNCEKİ gözlem bobini SÜRDÜ"
        assert len(hc.core._hw_send_queue.paketler) == n0, "kayıptan önceki gözlemle STM'ye paket gitti"
        with m.gozlem_baglami(m.kayip_nesli()):
            assert hc.update_coil(1, 1.0, 30.0, 0.0, 5, start=True) is True, "yeni seansın taze gözlemi sürmedi"
        hc.stop_all_coils()


def test_TE4_duraklatma_nedeni_40_karakterde_kirpilir():
    """`neden` makine kodudur (hedef / kamera / plaka) ve durum yanıtına girer: beklenmedik uzun metin 40 karakterde kesilir."""
    from pemf_backend.device import estop_latch as m

    m.kayip_nesli_artir(neden="x" * 60)
    try:
        assert m.kayip_duraklatmasi()["neden"] == "x" * 40
    finally:
        m.kayip_duraklatmasini_sifirla()
