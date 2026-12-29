# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GY-B1 / GY-B2 (Y337 · istem 61 5b) — kurtarma kodu cihazın KENDİ ekranında gösterilir + belge olarak kaydedilir; "Kaydettim" DOĞRULANIR.

B1: bant eskiden yalnız `KURTARMA-KODU.txt` yolunu veriyordu (ProgramData gizli). `GET /api/system/recovery-code` artık kodu (`kod`) ve
takılı USB bellekleri (`usbSuruculeri`) de verir; `POST /api/system/recovery-code/kaydet` kodu PDF olarak (yalnız kod + talimat — hasta
verisi YOK) kullanıcının `PEMF Vet\\Raporlar` klasörüne ya da yalnız ÇIKARILABİLİR bir sürücü köküne yazar. İkisi de YALNIZ loopback:
LAN / telefon / tünel (`cf-connecting-ip`) 403 ve gövdede kod YOK.
B2: `POST /api/system/recovery-ack` artık `{grup, deger}` ister: sunucunun sorduğu (`GET /api/system/recovery-challenge`, rastgele)
grup yanlışsa 400 ve uyarı KALIR; soru tükenir (aynı soruya ikinci deneme 409); 10 dakikada 5 yanlış → 429; basit POST onay veremez.
Kod sentetik (test kökü) — gerçek kurtarma kodu / gerçek veri kökü okunmaz.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

KOD = "ABCDE-FGHIJ-KLMNO-PQRST-UVWXY-Z2345"


@pytest.fixture(scope="module")
def api():
    from pemf_backend.api import api_server

    return api_server


@pytest.fixture
def kok(api, tmp_path, monkeypatch):
    from pemf_backend.api import system_router as sr
    from pemf_backend.maintenance.backup_recovery import CODE_FILE_NAME

    monkeypatch.setattr(api, "_app_data_dir", lambda: tmp_path)
    (tmp_path / CODE_FILE_NAME).write_text(f"PEMF — YEDEK KURTARMA KODU\n\n    {KOD}\n", encoding="utf-8")
    sr._KURTARMA_SORU.clear()
    sr._KURTARMA_YANLIS.clear()
    yield tmp_path
    sr._KURTARMA_SORU.clear()
    sr._KURTARMA_YANLIS.clear()


@pytest.fixture
def yerel(api):
    return TestClient(api.app, client=("127.0.0.1", 51234))


@pytest.fixture
def lan(api):
    return TestClient(api.app, client=("192.168.1.77", 51234))


def _grup(istemci) -> int:
    r = istemci.get("/api/system/recovery-challenge")
    assert r.status_code == 200, r.text
    assert set(r.json()) == {"grup", "grupSayisi"} and KOD[:5] not in r.text, "soru ucu kodu SIZDIRIYOR"
    return r.json()["grup"]


def _uyari(istemci) -> bool:
    return istemci.get("/api/system/recovery-status").json()["warn"]


# ── B1 ─────────────────────────────────────────────────────────────────────────────────────


def test_KRITIK_B1_kod_cihaz_EKRANINDA_kod_ve_USB_listesiyle_doner(yerel, kok, monkeypatch):
    from pemf_backend.reports import recovery_sheet as kb

    monkeypatch.setattr(kb, "cikarilabilir_suruculer", lambda: ["E:\\"])
    r = yerel.get("/api/system/recovery-code")
    assert r.status_code == 200 and r.json()["kod"] == KOD and r.json()["usbSuruculeri"] == ["E:\\"], r.text


@pytest.mark.parametrize(
    "uc,yontem,govde",
    [("/api/system/recovery-code", "get", None), ("/api/system/recovery-code/kaydet", "post", {"hedef": "raporlar"})],
)
def test_KRITIK_B1_kod_ve_belge_LAN_ve_TUNEL_istegine_VERILMEZ(api, lan, kok, uc, yontem, govde, monkeypatch):
    from pemf_backend.session import session_field_log as seans_alan_kaydi

    monkeypatch.setattr(seans_alan_kaydi, "raporlar_dizini", lambda: (kok / "Raporlar", "test"))
    tunel = TestClient(api.app, client=("127.0.0.1", 51234), headers={"cf-connecting-ip": "203.0.113.9"})
    for ist in (lan, tunel):
        r = getattr(ist, yontem)(uc, **({"json": govde} if govde else {}))
        assert r.status_code == 403 and KOD[:5] not in r.text, f"{uc}: {r.status_code} {r.text[:200]}"
    assert not (kok / "Raporlar").exists(), "uzak istek belge YAZDIRDI"


def test_KRITIK_B1_PDF_belge_klasorune_yalniz_kod_ve_talimat(yerel, kok, monkeypatch):
    from pemf_backend.session import session_field_log as seans_alan_kaydi

    monkeypatch.setattr(seans_alan_kaydi, "raporlar_dizini", lambda: (kok / "Raporlar", "test"))
    r = yerel.post("/api/system/recovery-code/kaydet", json={"hedef": "raporlar"})
    assert r.status_code == 200, r.text
    pdf = kok / "Raporlar" / "PEMF-Kurtarma-Kodu.pdf"
    assert r.json()["yol"] == str(pdf) and pdf.read_bytes().startswith(b"%PDF")
    assert f"({KOD})".encode() in pdf.read_bytes(), "PDF kodu taşımıyor"
    assert not list((kok / "Raporlar").glob("*.yaziliyor")), "geçici dosya kaldı"


@pytest.mark.parametrize(("lang", "jargon"), [("tr", "parola yönetici"), ("en", "password manager")])
def test_BG53_belgenin_yonergesi_GUNLUK_sozle(lang, jargon):
    """Hayvan sahibi parola yöneticisinin ne olduğunu bilmez; belge evde güvenli bir yeri söyler."""
    from pemf_backend.common import translate as ceviri

    text = ceviri.t("sistem.kurtarma.belge.talimat", dil=lang)
    assert jargon not in text and {"tr": "evinizde", "en": "at home"}[lang] in text, text


def test_KRITIK_B1_USB_yalniz_CIKARILABILIR_kok_keyfi_yol_REDDEDILIR(yerel, kok, monkeypatch, tmp_path_factory):
    from pemf_backend.reports import recovery_sheet as kb

    usb = tmp_path_factory.mktemp("usb")
    monkeypatch.setattr(kb, "cikarilabilir_suruculer", lambda: [str(usb)])
    r = yerel.post("/api/system/recovery-code/kaydet", json={"hedef": str(usb)})
    assert r.status_code == 200 and (usb / "PEMF-Kurtarma-Kodu.pdf").is_file(), r.text
    baska = tmp_path_factory.mktemp("keyfi")
    r = yerel.post("/api/system/recovery-code/kaydet", json={"hedef": str(baska)})
    assert r.status_code == 400 and not list(baska.iterdir()), "çıkarılabilir OLMAYAN yola belge yazıldı"


def test_B1_belge_yazilamazsa_500_kod_dosyasi_yoksa_404(yerel, kok, monkeypatch):
    from pemf_backend.reports import recovery_sheet as kb

    def dus(*_a):
        raise PermissionError(13, "yazmaya kapalı")

    monkeypatch.setattr(kb, "kaydet", dus)
    r = yerel.post("/api/system/recovery-code/kaydet", json={"hedef": "raporlar"})
    assert r.status_code == 500 and KOD[:5] not in r.text
    from pemf_backend.maintenance.backup_recovery import CODE_FILE_NAME

    (kok / CODE_FILE_NAME).unlink()
    assert yerel.post("/api/system/recovery-code/kaydet", json={"hedef": "raporlar"}).status_code == 404
    assert yerel.get("/api/system/recovery-challenge").status_code == 404


def test_B1_cikarilabilir_surucu_listesi_yalniz_SURUCU_TURU_2(monkeypatch):
    from pemf_backend.reports import recovery_sheet as kb

    gercek = kb.cikarilabilir_suruculer()  # gerçek Win32 çağrıları (liste boş olabilir) — çökmez
    assert isinstance(gercek, list) and all(s.endswith(":\\") for s in gercek)
    monkeypatch.setattr(kb, "_mantiksal_suruculer", lambda: 0b10110)  # B: C: E:
    monkeypatch.setattr(kb, "_surucu_turu", lambda k: 2 if k == "E:\\" else 3)
    assert kb.cikarilabilir_suruculer() == ["E:\\"]


# ── B2 ─────────────────────────────────────────────────────────────────────────────────────


def test_KRITIK_B2_YANLIS_grupla_bant_KALKMAZ_dogru_grupla_kalkar(yerel, kok):
    assert _uyari(yerel) is True
    g = _grup(yerel)
    yanlis = "ZZZZZ" if KOD.split("-")[g - 1] != "ZZZZZ" else "YYYYY"
    r = yerel.post("/api/system/recovery-ack", json={"grup": g, "deger": yanlis})
    assert r.status_code == 400 and _uyari(yerel) is True, "yanlış grupla onay VERİLDİ"
    r = yerel.post("/api/system/recovery-ack", json={"grup": g, "deger": KOD.split("-")[g - 1]})
    assert r.status_code == 409 and _uyari(yerel) is True, "tükenen soruyla ikinci deneme kabul edildi"
    g = _grup(yerel)
    dogru = KOD.split("-")[g - 1].lower()[:2] + " " + KOD.split("-")[g - 1].lower()[2:]  # insanın yazımı
    r = yerel.post("/api/system/recovery-ack", json={"grup": g, "deger": dogru})
    assert r.status_code == 200 and _uyari(yerel) is False, r.text


def test_KRITIK_B2_sorulmayan_grup_ve_BASIT_POST_onay_VEREMEZ(yerel, kok):
    g = _grup(yerel)
    baska = g % 6 + 1
    r = yerel.post("/api/system/recovery-ack", json={"grup": baska, "deger": KOD.split("-")[baska - 1]})
    assert r.status_code == 409 and _uyari(yerel) is True, "istemcinin seçtiği grupla onay verildi"
    _grup(yerel)
    r = yerel.post("/api/system/recovery-ack", content="{}", headers={"content-type": "text/plain"})
    assert r.status_code == 422 and _uyari(yerel) is True, "basit (ön-uçuşsuz) POST onay verdi"


def test_KRITIK_B2_kaba_kuvvet_PENCEREDE_kilitlenir(yerel, kok):
    for _ in range(5):
        g = _grup(yerel)
        assert yerel.post("/api/system/recovery-ack", json={"grup": g, "deger": "22222"}).status_code == 400
    g = _grup(yerel)
    r = yerel.post("/api/system/recovery-ack", json={"grup": g, "deger": KOD.split("-")[g - 1]})
    assert r.status_code == 429 and _uyari(yerel) is True, "kilitliyken doğru grup bile onay verdi"
