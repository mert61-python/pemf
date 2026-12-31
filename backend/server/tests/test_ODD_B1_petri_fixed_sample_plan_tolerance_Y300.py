# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""ODD B-1 · Y300 — petri (SABİT NUMUNE) AI Pro seansında yeniden ölçüm hedefi doğrulayamazsa sürüş KESİLMEZ.

ÖLÇÜLEN KUSUR (ODK-B keşfi 18-11, kum havuzu + gerçek günlük): `_ai_pro_loop` 10 sn'de bir yeniden lokalize ediyor; ölçümlerin
~yarısında görülen kuyular 24'lük düzene oturmuyor → ODAK planı ENGEL (`plakaUyumsuz`) → `_odak_predict` sıfır → "doz modeli
hatası" sayılıp 3 turda STOP → bir sonraki lokalizasyona (~10 sn) kadar bobin yok (sürüş ~10 sn açık / ~10 sn kapalı). Seans
BAŞINDA da ilk ölçüm doğrulanamayınca 10 sn yeniden ölçülmüyor, 3 turda STOP + "hedef kaybı" bildirimi (gerçek kurulumda
14:50:16–14:50:28 arası 3 kez).

KARAR Y300 (sahip): son onaylı planla 30 sn devam + hemen yeniden ölç; 30 sn doğrulanamazsa dur ve ekranda NEDEN; başlangıçta ilk
ölçüm beklenir. Kedi (P2, N turda STOP) DEĞİŞMEZ. ACİL DURDUR / elle durdur / süre AYNEN; mandal, niyet nesli ve kayıp nesli
kapıları devam eden sürüşte de geçerli.

KAPI: GERÇEK onay akışı + GERÇEK döngü (`ai-pro-dongu`) + GERÇEK HC (kayıtçı kuyruk, firmware aynası); lokalizasyon ve doz planı
sahte (sıra denetlenir). Tolerans penceresi testte kısaltılır (`_SABIT_NUMUNE_TOLERANS_S`), tur ~1 sn (ürün).
"""

from __future__ import annotations

import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit.shared.ODD_B1_petri_fixed_sample_plan_tolerance_Y300 import (
    D_PLAN,
    ENGEL,
    _baslat_ve_sur,
    _calistir,
    _son_ws,
    _teldeki_duty,
)


def _bildirimler(o, parca: str) -> list:
    return [m for m, _t in o.bildirim if parca in m]


# ── Y300: ENGEL turlarında son onaylı plan sürer, kayıp sayılmaz, hemen yeniden ölçülür ───────────────────────────────
def test_KRITIK_petri_ENGEL_turlarinda_SURUS_KESINTISIZ_son_plan_ve_HEMEN_yeniden_olcum(monkeypatch, tmp_path):
    with _calistir(monkeypatch, tmp_path, pencere_s=30.0) as (ns, durum):
        _baslat_ve_sur(ns)
        lok0, paket0 = durum["lok"], ap.paket_sayisi(ns)
        durum["mod"] = "engel"
        # 4. ölçüm başladıysa üç ENGEL turu tamamlanmıştır (N=3): kedi kuralı olsaydı STOP gelirdi. Sabit süre yavaş koşucuda yetmiyordu;
        # üst sınır 20 sn: hemen yinelenmeyen ölçüm 9 sn'de bir gelir (0,3 × pencere), o sürede en çok ikisi görülür.
        ap.bekle(lambda: durum["lok"] - lok0 >= 4 and len(ap.surus_paketleri(ns, paket0)) >= 3, 20)
        calisan, duty = ap.calisan(ns), _teldeki_duty(ns)
        surus = ap.surus_paketleri(ns, paket0)
        lok = durum["lok"] - lok0
        ws = _son_ws(ns)
    assert calisan == list(range(1, 8)) and duty == tuple(D_PLAN), (
        f"ENGEL turlarında sürüş KESİLDİ (Y300: son onaylı plan 30 sn sürer): çalışan={calisan}, telde={duty}"
    )
    assert len(surus) >= 3 and all(tuple(round(x, 4) for x in s[:7]) == tuple(D_PLAN) for s in surus), (
        f"son onaylı plan turlarda yeniden SÜRÜLMEDİ (paket={len(surus)})"
    )
    assert lok >= 3, f"ENGEL'de HEMEN yeniden ölçülmedi (20 sn'de {lok} lokalizasyon; aralık 9 sn)"
    assert not _bildirimler(ns, "doz modeli"), f"plaka ENGEL'i 'doz modeli hatası' bildirildi: {ns.bildirim}"
    assert ws.get("dogrulamaKalanSn") is not None and 0 < ws["dogrulamaKalanSn"] <= 30, ws.get("dogrulamaKalanSn")
    assert not ws.get("surusDurduNeden"), ws.get("surusDurduNeden")


def test_KRITIK_petri_pencere_DOLUNCA_STOP_ve_panelde_NEDEN_dogrulaninca_KENDILIGINDEN_SURMEZ_Surdur_ile_SURER(
    monkeypatch, tmp_path
):
    """TE-4 (Y521, 2.4.2): pencere dolunca STOP + neden; plaka yeniden doğrulansa da sürüş KENDİLİĞİNDEN dönmez (kayıp
    duraklatması — tezgâh 15-12 TY3 #66: sahip elini kabine sokacaktı); operatör Sürdür'e basınca sürer ve eski neden kalkar."""
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    with _calistir(monkeypatch, tmp_path, pencere_s=2.5) as (ns, durum):
        _baslat_ve_sur(ns)
        durum["mod"] = "engel"
        durdu = ap.bekle(lambda: ap.calisan(ns) == [], 6)
        ap.bekle(lambda: False, 1.2)  # STOP'tan sonra bir tur daha
        # YC1c: Y30 tam süitte (yük) nedenli kare 1,2 sn'de gelmeyebiliyordu → koşula bağlı bekle (üst sınır 5 sn; iddia aynen)
        ap.bekle(lambda: bool(_son_ws(ns).get("surusDurduNeden")), 5)
        ws = _son_ws(ns)
        stop_sonrasi = ap.paket_sayisi(ns)
        ap.bekle(lambda: False, 1.5)
        yeniden = ap.surus_paketleri(ns, stop_sonrasi)
        neden_bildirimi = _bildirimler(ns, "doğrulanamadı")
        durum["mod"] = "bulundu"
        donus_once = ap.paket_sayisi(ns)
        kendiliginden = ap.bekle(lambda: bool(ap.calisan(ns)), 3.5)  # ≥ 3 tur: yeniden ölçüm (her tur) doğrular
        donus_paketleri = ap.surus_paketleri(ns, donus_once)
        ws_durak = _son_ws(ns)
        r = ns.c.post("/api/ai/pro/surdur", json={"onay": True})
        surdu = ap.bekle(lambda: _teldeki_duty(ns) == tuple(D_PLAN) and bool(ap.calisan(ns)), 5)
        ap.bekle(lambda: False, 1.2)
        ap.bekle(lambda: not _son_ws(ns).get("surusDurduNeden"), 5)  # YC1c: yükte yeni kare gecikebilir (iddia aynen)
        ws_sonra = _son_ws(ns)
        with ns.api._session_lock:
            aktif = ns.api._active_session.get("is_active")
    engel_metni = ai_pro_hedef.odak_engel_metni(ENGEL, dil="tr")
    assert durdu, "pencere doldu ama bobinler DURDURULMADI"
    assert not yeniden, (
        f"pencere dolduktan sonra (plaka hâlâ doğrulanamıyor) bobin yeniden SÜRÜLDÜ: {len(yeniden)} paket"
    )
    assert ws.get("surusDurduNeden") and engel_metni in ws["surusDurduNeden"], (
        f"panelde NEDEN yok / engel metni yok: {ws.get('surusDurduNeden')!r}"
    )
    assert len(neden_bildirimi) == 1 and engel_metni in neden_bildirimi[0], (
        f"neden bildirimi tek değil / engel metni yok: {neden_bildirimi}"
    )
    assert not kendiliginden and not donus_paketleri, (
        f"TE-4: plaka yeniden doğrulanınca sürüş operatör onayı OLMADAN döndü ({len(donus_paketleri)} duty>0 paket)"
    )
    # R4-D.10: seans SÜRÜLDÜKTEN sonra kayıp → başlık "duraklatıldı" (surusBaslamadi False)
    assert ws_durak.get("kayipDuraklatma") == {"aktif": True, "neden": "plaka", "surusBaslamadi": False}, ws_durak.get(
        "kayipDuraklatma"
    )
    assert r.status_code == 200, r.text[:300]
    assert surdu and aktif is True, "Sürdür'den sonra sürüş SÜRMEDİ (seans bitmemeli)"
    assert not ws_sonra.get("surusDurduNeden"), (
        f"sürüş sürerken eski neden panelde kaldı: {ws_sonra.get('surusDurduNeden')!r}"
    )
    assert ws_sonra.get("kayipDuraklatma") == {"aktif": False, "neden": "", "surusBaslamadi": False}


def test_KRITIK_petri_pencere_SON_BASARILI_plandan_sayilir_seans_basindan_DEGIL(monkeypatch, tmp_path):
    """Pencereden uzun süre doğrulanmış sürüşten SONRA gelen ENGEL yine pencere kadar tolerans alır (sayaç her başarıda tazelenir)."""
    with _calistir(monkeypatch, tmp_path, pencere_s=2.5) as (ns, durum):
        _baslat_ve_sur(ns)
        ap.bekle(lambda: False, 3.5)  # doğrulanmış sürüş > pencere
        durum["mod"] = "engel"
        ap.bekle(lambda: False, 1.2)  # son başarıdan < pencere
        calisan = ap.calisan(ns)
        bildirim = _bildirimler(ns, "doğrulanamadı")
    assert calisan == list(range(1, 8)) and not bildirim, (
        f"pencere seans başından sayıldı: son başarılı plandan {1.2} sn sonra STOP (çalışan={calisan}, bildirim={bildirim})"
    )


def test_KRITIK_petri_seans_BASINDA_ilk_olcum_beklenir_kayip_SAYILMAZ_hemen_yeniden_olculur(monkeypatch, tmp_path):
    from pemf_backend.device import estop_latch

    with _calistir(monkeypatch, tmp_path, pencere_s=30.0) as (ns, durum):
        durum["mod"] = "kayip"
        kayip0 = estop_latch.kayip_nesli()
        _pid, r = ap.onayli_baslat(ns, organ=1, model="petri")
        assert r.status_code == 200, r.text[:300]
        # Üç kayıp turu tamamlansın; hemen yinelenmeyen ölçüm 0, 9 ve 18. sn'de gelir → 14 sn'de en çok ikisi görülür.
        ap.bekle(lambda: durum["lok"] >= 4, 14)
        lok = durum["lok"]
        kayip1 = estop_latch.kayip_nesli()
        kayip_bildirimi = _bildirimler(ns, "hedef") + _bildirimler(ns, "doğrulanamadı")
        durum["mod"] = "bulundu"
        surdu = ap.bekle(lambda: _teldeki_duty(ns) == tuple(D_PLAN) and bool(ap.calisan(ns)), 5)
    assert lok >= 3, f"seans başında doğrulanamayan ölçüm HEMEN yinelenmedi ({lok} lokalizasyon / 14 sn)"
    assert kayip1 == kayip0, "seans başında (ilk ölçüm doğrulanmadan) KAYIP STOP'u verildi"
    assert not kayip_bildirimi, f"seans başında kayıp / durdurma bildirimi: {kayip_bildirimi}"
    assert surdu, "ilk doğrulanan ölçümden sonra sürüş BAŞLAMADI"


# ── Kapılar devam eden sürüşte de geçerli ─────────────────────────────────────────────────────────────────────────────
def test_KRITIK_tolerans_suruşu_KAYIP_NESLI_kapisindan_gecer(monkeypatch, tmp_path):
    """Pencere içinde (son onaylı plan sürerken) bir kayıp STOP'u gelirse (ör. `/frame` yolu) eski gözleme dayanan sürüş REDDEDİLİR."""
    from pemf_backend.device import estop_latch

    with _calistir(monkeypatch, tmp_path, pencere_s=30.0) as (ns, durum):
        _baslat_ve_sur(ns)
        durum["mod"] = "engel"
        ap.bekle(lambda: False, 1.5)
        assert ap.calisan(ns), "aparat: tolerans sürüşü yok"

        def _kayip_stopu():
            estop_latch.kayip_nesli_artir()
            ns.api._stop_session_coils(range(1, 8))

        durum["lok_kancasi"] = _kayip_stopu  # sonraki turun ölçümü SIRASINDA (tur aynı turda son planı sürmeye çalışır)
        assert ap.bekle(lambda: durum["lok_kancasi"] is None and not ap.calisan(ns), 4), (
            "aparat: kayıp STOP'u uygulanmadı"
        )
        stop_paket = ap.paket_sayisi(ns)
        ap.bekle(lambda: False, 2.5)
        yeniden = ap.surus_paketleri(ns, stop_paket)
        son = ap.calisan(ns)
    assert not yeniden and son == [], (
        f"kayıp STOP'undan SONRA eski gözlemin planı sürüldü: paket={len(yeniden)} çalışan={son}"
    )


def test_KRITIK_tolerans_suruşu_NIYET_NESLI_kapisindan_gecer(monkeypatch, tmp_path):
    """Pencere içinde durdurma nesli artarsa (acil durdurma / durdurma) aynı turdaki son-plan sürüşü REDDEDİLİR."""
    from pemf_backend.device import estop_latch

    with _calistir(monkeypatch, tmp_path, pencere_s=30.0) as (ns, durum):
        _baslat_ve_sur(ns)
        durum["mod"] = "engel"
        ap.bekle(lambda: False, 1.5)

        def _durdurma():
            estop_latch.nesil_artir()
            ns.hc.stop_all_coils()

        durum["lok_kancasi"] = _durdurma
        assert ap.bekle(lambda: durum["lok_kancasi"] is None, 4), "aparat: kanca koşmadı"
        stop_paket = ap.paket_sayisi(ns)
        ap.bekle(lambda: False, 2.0)
        yeniden = ap.surus_paketleri(ns, stop_paket)
        son = ap.calisan(ns)
    assert not yeniden and son == [], f"durdurma neslinden SONRA son plan sürüldü: paket={len(yeniden)} çalışan={son}"


def test_KRITIK_tolerans_suruşu_ACIL_DURDUR_mandalinda_SURMEZ(monkeypatch, tmp_path):
    from pemf_backend.device import estop_latch

    with _calistir(monkeypatch, tmp_path, pencere_s=30.0) as (ns, durum):
        _baslat_ve_sur(ns)
        durum["mod"] = "engel"
        ap.bekle(lambda: False, 1.5)

        def _acil():
            estop_latch.mandalla("test-acil")
            ns.hc.stop_all_coils()

        durum["lok_kancasi"] = _acil
        assert ap.bekle(lambda: durum["lok_kancasi"] is None, 4), "aparat: kanca koşmadı"
        stop_paket = ap.paket_sayisi(ns)
        ap.bekle(lambda: False, 2.0)
        yeniden = ap.surus_paketleri(ns, stop_paket)
        son = ap.calisan(ns)
        estop_latch.sifirla("test-izolasyon")
    assert not yeniden and son == [], (
        f"ACİL DURDUR mandalından SONRA son plan sürüldü: paket={len(yeniden)} çalışan={son}"
    )


# ── KARŞIT: kedi hattı AYNEN (N turda STOP) ─────────────────────────────────────────────────────────────────────────
def test_KARSIT_KEDI_hedef_kaybinda_N_turda_STOP_AYNEN(monkeypatch, tmp_path):
    with _calistir(monkeypatch, tmp_path, pencere_s=30.0) as (ns, durum):
        monkeypatch.setattr(ns.air, "_ORGAN_LOCALIZE_INTERVAL_S", 0.0)  # kedi: her tur ölçülür (kayıp görülsün)
        _baslat_ve_sur(ns, model="kedi", organ=2)
        durum["mod"] = "kayip"
        durdu = ap.bekle(lambda: ap.calisan(ns) == [], 5.5)
        bildirim = _bildirimler(ns, "doğrulanamadı")
        ws = _son_ws(ns)
    assert durdu, "kedi hattında hedef kaybında N turda STOP gelmedi (P2 değişmemeli)"
    assert not bildirim and ws.get("dogrulamaKalanSn") is None and not ws.get("surusDurduNeden"), (bildirim, ws)


def test_KARSIT_KEDI_sifir_doz_DOZ_HATASI_bildirimi_AYNEN(monkeypatch, tmp_path):
    with _calistir(monkeypatch, tmp_path, pencere_s=30.0) as (ns, durum):
        _baslat_ve_sur(ns, model="kedi", organ=2)
        durum["mod"] = "engel"
        durdu = ap.bekle(lambda: ap.calisan(ns) == [], 5.5)
    assert durdu and _bildirimler(ns, "doz modeli"), (
        "kedi hattında sıfır doz 'doz modeli hatası' + N turda STOP AYNEN değil"
    )


# ── Yardımcıların hata yolları: neden metni ve STOP hiçbir koşulda düşmez ─────────────────────────────────────────────
def test_neden_metni_ENGEL_metni_uretilemezse_GENEL_nedene_duser_iki_dilde():
    import pemf_backend.api.ai_router as air

    tr = air._sabit_numune_neden_metni(
        {"engel": "plakaUyumsuz", "engel_ek": {}}, dil="tr"
    )  # eksik yer tutucu (bulunan)
    # KA KP8 (Y472 (3)): pencere 30 → 8 sn; metin süreyi ürün sabitinden söyler
    assert "Plaka ya da kuyular kamerada tanınmadı" in tr and tr.startswith("Plaka 8 sn boyunca doğrulanamadı"), tr
    en = air._sabit_numune_neden_metni(None, dil="en")
    assert en.startswith("The plate could not be verified for 8 s") and "not recognized" in en, en


def test_STOP_kayip_nesli_ya_da_STOP_hata_verse_de_STOP_gider_ve_neden_doner(monkeypatch):
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as api
    from pemf_backend.device import estop_latch

    cagri: list = []

    def _patla():
        raise RuntimeError("kayıp nesli (test)")

    monkeypatch.setattr(estop_latch, "kayip_nesli_artir", _patla)
    monkeypatch.setattr(api, "_stop_session_coils", lambda ids: cagri.append(list(ids)) or [])
    monkeypatch.setattr(api, "_push_notification", lambda m, t="info": None)
    assert air._sabit_numune_stopu(None, bildir=False) and cagri == [list(range(1, 8))], cagri

    def _stop_patla(ids):
        raise RuntimeError("STOP (test)")

    monkeypatch.setattr(api, "_stop_session_coils", _stop_patla)
    assert "doğrulanamadı" in air._sabit_numune_stopu(None, bildir=True)
