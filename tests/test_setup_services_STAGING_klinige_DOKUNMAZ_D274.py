# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""D2.74 (B-9.7) — `setup_services.ps1 -Mode staging` klinik kurulumuna DOKUNMAZ: servis adı, NSSM log dizini ve güvenlik duvarı kuralı
kipe bağlı; kurulum ve kaldırma klinik `PemfBackend` servisini durdurmaz / silmez, klinik backend'ini öldürmez, klinik ACİL DURDUR'unu
göndermez; klinik kurulum dizininden koşulursa (varsayılan -AppDir = betiğin dizini) hiçbir şey değiştirmeden durur; footprint (tam
temizlik) staging servisini de tanır.

Kusur (1.9.50'de de VAR; setup_services sahadaki base-app.zip içinde): `$ServiceBackend = "PemfBackend"` SABİTTİ → tek saha
makinesinde `-Mode staging` klinik servisini durdurup SİLİYOR, yerine `PEMF_SIMULATE=1` + başka veri kökü (C:\\ProgramData\\PEMF_Staging)
koyuyordu: hasta/seans geçmişi "kaybolmuş" görünür, bobin sürülmez, seanslar simülasyonda kaydedilir. Zorla-öldürme ADINA göre TÜM
`PEMF_Backend` süreçlerini (klinik dahil) öldürüyor; güvenlik duvarı API kuralı SABİT 8000 (staging 8010'u açmıyordu); kaldırma ise
klinik ACİL DURDUR'u (8000) + birleşik teardown'ı (klinik servisleri / kökleri) çağırıyordu.

⛔ Betik GERÇEKTEN koşmaz. Aparat üst düzey ifadeleri sırayla dolaşır: YALNIZ izin listesindeki komutlardan oluşanlar koşar (indirme,
dosya yazımı, `icacls`, sağlık sondası … ATLANIR). Yan etkili çağrılar KAYITÇIDIR: `& $NssmExe` ifade metninde `Nssm-Kayit`e
yönlendirilir; `Get-Service` (klinik + staging servisi "var"), `Get-CimInstance` / `Get-Process` (iki sahte backend süreci: KLİNİK kurulum
dizininde 101, bu kurulumda 202; `Stop-Process` öldüreni tablodan siler), `Get-ItemProperty` (klinik servisinin NSSM `Application`ı KLİNİK
dizinde), güvenlik duvarı, ACİL DURDUR ve teardown kayıtçıdır. `exit N` (iç içe olanlar dahil) ifade metninde "çıkış kodunu kaydet + dön"e
çevrilir ve koşum orada BİTER. Kaldırma senaryosunda koşulu doğru olan kaldırma dalının gövdesi koşar. `$AppDir` klon TEMP'indeki sahte
dizindir; "ortak" senaryolarda klinik dizinin TA KENDİSİDİR.
D5 M-1 TUR 3b: komutsuz dosya yazımı (dosyaya yönlendirme, `${C:\\…}` sürücü nitelikli değişken) da "saf" sayılmaz — izinli bir komuta
eklenmiş `*>> dosya` artık KOŞMAZ (çürütücü 3 a1r / a1v yükü bu aparatta koşuyordu; E2-2.4 aynı aparatı kullanır).
"""

from __future__ import annotations

import re

from pemf_testkit import kok
from pemf_testkit.ortak.setup_services_STAGING_klinige_DOKUNMAZ_D274 import _kos

KOK = kok()


def _klinige_dokunan(kayit: list[str]) -> list[str]:
    return [
        k
        for k in kayit
        if re.match(r"nssm (stop|remove|install|set|start) PemfBackend(\s|$)", k)
        or k == "Stop-Process 101"
        or k in ("ACIL-DURDUR",)
        or k.startswith("TEARDOWN")
    ]


def test_KRITIK_staging_KURULUMU_klinik_servisine_ve_surecine_DOKUNMAZ_ad_ve_port_KIPE_bagli_D274(tmp_path):
    s = _kos(tmp_path, "kurulum_staging")
    k = s["kayit"]
    assert not _klinige_dokunan(k), f"-Mode staging KLİNİK kurulumuna dokundu: {_klinige_dokunan(k)}"
    assert any(x.startswith("nssm install PemfBackendStaging ") for x in k), f"staging servisi ayrı adla kurulmadı: {k}"
    assert [x for x in k if x.startswith("Stop-Process")] == ["Stop-Process 202"], (
        "zorla-öldürme yalnız bu kurulumun süreci değil"
    )
    fw = [x for x in k if x.startswith("FW-YENI")]
    assert fw == ["FW-YENI PEMF Backend API (staging) TCP 8010"], (
        f"staging güvenlik duvarı kuralı kipe/porta bağlı değil: {fw}"
    )
    assert s["logdir"] == _staging_env()["PEMF_LOG_DIR"], (
        f"NSSM log dizini staging profiliyle aynı değil: {s['logdir']}"
    )


def test_KRITIK_staging_KALDIRMASI_klinik_ACIL_DURDUR_teardown_ve_surecine_DOKUNMAZ_D274(tmp_path):
    s = _kos(tmp_path, "kaldirma_staging")
    k = s["kayit"]
    assert s["kaldirma_dali_kostu"] and s["cikis"] == 0, f"aparat: kaldırma dalı koşmadı / çıkmadı: {s}"
    assert not _klinige_dokunan(k), f"staging KALDIRMASI klinik kurulumuna dokundu: {_klinige_dokunan(k)}"
    assert "nssm remove PemfBackendStaging confirm" in k and "FW-SIL PEMF Backend API (staging)" in k, k
    assert [x for x in k if x.startswith("Stop-Process")] == ["Stop-Process 202"], k


def _ortak_dizin_reddi(s: dict) -> None:
    k = s["kayit"]
    assert s["cikis"] == 1, f"klinik kurulum dizininden staging DURMADI (çıkış={s['cikis']}): {k}"
    assert [x for x in k if not x.startswith("LOG ")] == [], f"staging klinik dizininde DEĞİŞİKLİK yaptı: {k}"
    assert any("KLİNİK servisinin" in x for x in k), f"ret nedeni günlüğe yazılmadı: {k}"


def test_KRITIK_staging_KURULUMU_klinik_kurulum_DIZININDEN_hicbir_sey_degistirmeden_DURUR_D274(tmp_path):
    """-AppDir verilmezse betiğin KENDİ dizini kullanılır: klinik kurulumundaki kopyayla `-Mode staging` → {app} süreç temizliği
    klinik backend'ini (aynı dizin) ACİL DURDUR'suz öldürürdü."""
    _ortak_dizin_reddi(_kos(tmp_path, "kurulum_staging_ortak", ortak=True))


def test_KRITIK_staging_KALDIRMASI_klinik_kurulum_DIZININDEN_hicbir_sey_degistirmeden_DURUR_D274(tmp_path):
    _ortak_dizin_reddi(_kos(tmp_path, "kaldirma_staging_ortak", ortak=True))


def test_KRITIK_klinik_kurulumu_da_BASKA_kurulumun_backendini_OLDURMEZ_D274(tmp_path):
    """Zorla-öldürme kuralı kipten bağımsız: klinik (device) yeniden kurulumu da yalnız KENDİ dizinindeki backend'i öldürür."""
    k = _kos(tmp_path, "kurulum_device")["kayit"]
    assert [x for x in k if x.startswith("Stop-Process")] == ["Stop-Process 202"], k


def test_KARSIT_klinik_kurulumu_PemfBackend_8000_ve_kesif_5051_D274(tmp_path):
    s = _kos(tmp_path, "kurulum_device")
    k = s["kayit"]
    assert s["servis"] == "PemfBackend" and any(x.startswith("nssm install PemfBackend ") for x in k), k
    assert [x for x in k if x.startswith("FW-YENI")] == [
        "FW-YENI PEMF Backend API TCP 8000",
        "FW-YENI PEMF UDP Discovery UDP 5051",
    ], k


def test_KARSIT_klinik_KALDIRMASI_once_ACIL_DURDUR_sonra_teardown_D274(tmp_path):
    s = _kos(tmp_path, "kaldirma_device")
    k = s["kayit"]
    assert s["cikis"] == 0 and "ACIL-DURDUR" in k and "TEARDOWN backend" in k, s
    ilk_oldurme = next((i for i, x in enumerate(k) if x.startswith("Stop-Process")), len(k))
    assert k.index("ACIL-DURDUR") < ilk_oldurme, f"bobin STOP'u öldürmeden ÖNCE değil: {k}"


def test_KRITIK_tam_temizlik_STAGING_servisini_de_tanir_D274(tmp_path):
    assert "PemfBackendStaging" in _kos(tmp_path, "footprint")["servisler"], "footprint staging servisini tanımıyor"


def _staging_env() -> dict:
    d = {}
    for ln in (KOK / "infra" / "deploy" / "staging.env").read_text(encoding="utf-8").splitlines():
        t = ln.strip()
        if t and not t.startswith("#") and "=" in t:
            a, b = t.split("=", 1)
            d[a.strip()] = b.strip()
    return d
