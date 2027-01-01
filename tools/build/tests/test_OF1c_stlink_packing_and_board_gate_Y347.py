# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""OF1c (istem 64) · Y347 — açık lisanslı yakıcı (`st-flash`) PAKETTE: sabit liste · hazırlama · make_base_zip · kart tutarlılık kapısı.

  - Sabit liste `tools/build/stlink_dosyalari.json`: sürüm 1.9.0, resmî Windows x64 zip'in SHA-256'sı (GitHub'ın yayımladığı özetle aynı),
    en küçük küme (st-flash + st-info + F429 çip tanımı + BSD-3 metni), yeniden dağıtım İZİNLİ (BSD-3; statik libusb LGPL-2.1 kaynak
    teklifiyle), tezgâh doğrulaması BEKLİYOR (Y347: "tezgâhta (OF2) doğrulanırsa pakete o girer").
  - `stlink_pack.hazirla`: resmî zip'in sha256 + boyutu listeyle aynı değilse HİÇBİR dosya açılmaz; açılan küme listeyle bayt bayt aynı.
  - make_base_zip (GERÇEK, alt süreç): tezgâhta doğrulanmışsa deps katmanına `PEMF_Backend/tools/stlink/` (+ liste); doğrulanmamışsa
    YALNIZ iç test derlemesinde (`PEMF_STLINK_IC_TEST=1`) ve "YAYINLANAMAZ" damgasıyla; ürün açılan paketi `paketteki_stflash` ile bulur.
  - kart tutarlılık kapısı: izinli + doğrulanmış st-flash'ı KABUL eder; doğrulanmamış / farklı st-flash taşıyan ya da doğrulanmış ama
    st-flash'sız deps'i DURDURUR; izinsiz STM32CubeProgrammer'ı yine DURDURUR (S-OF.7).
EN ALT kat sahte: dosya sistemi (tmp zip / liste / dist), ortam değişkenleri (`PEMF_STLINK_*`, `PEMF_PKG_OUT`). Ağ YOK, gerçek yakıcı YOK.
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

from pemf_testkit import kok
from pemf_testkit.web_bundle import web_yaz

KOK = kok()
import board_consistency_gate as ktk  # noqa: E402
import stlink_pack as sl  # noqa: E402
import stm32prog_pack as sp  # noqa: E402
from pemf_backend.update import stm_flash as sy  # noqa: E402

MAKE_BASE_ZIP = KOK / "tools" / "build" / "make_base_zip.py"
UST = "stlink-9.9.9-x86_64-w64-mingw32/"
_ICERIK = {
    sl.EXE_REL: b"MZ-st-flash-sahte",
    sl.INFO_REL: b"MZ-st-info-sahte",
    "share/stlink/config/chips/F42x_F43x.chip": b"chip_id 0x419\n",
}


def _resmi_zip(tmp: Path, icerik: dict[str, bytes] | None = None) -> Path:
    z = tmp / "resmi.zip"
    with zipfile.ZipFile(z, "w") as zz:
        for rel, b in (icerik if icerik is not None else _ICERIK).items():
            zz.writestr(UST + rel, b)
        zz.writestr(UST + "bin/st-util.exe", b"MZ-st-util-pakete-GIRMEZ")
    return z


def _lisans_lf() -> bytes:
    return sl.LISANS_KAYNAK.read_bytes().replace(b"\r\n", b"\n")


def _liste(tmp: Path, zip_yolu: Path | None, *, dogrulandi: bool, izin: bool = True, ad: str = "liste.json") -> Path:
    dosyalar = {r: {"sha256": hashlib.sha256(b).hexdigest(), "boyut": len(b)} for r, b in _ICERIK.items()}
    lisans = _lisans_lf()
    dosyalar[sl.LISANS_REL] = {"sha256": hashlib.sha256(lisans).hexdigest(), "boyut": len(lisans)}
    kaynak = {"url": "https://github.com/stlink-org/stlink/releases/download/v9.9.9/x.zip", "ust_dizin": UST}
    if zip_yolu is not None:
        kaynak.update(sha256=hashlib.sha256(zip_yolu.read_bytes()).hexdigest(), boyut=zip_yolu.stat().st_size)
    else:
        kaynak.update(sha256="0" * 64, boyut=1)
    veri = {
        "surum": "9.9.9",
        "kaynak": kaynak,
        "yeniden_dagitim": {"izin": izin, "neden": "sahte"},
        "tezgah_dogrulamasi": {"dogrulandi": dogrulandi, "neden": "sahte"},
        "dosyalar": dosyalar,
    }
    p = tmp / ad
    p.write_text(json.dumps(veri), encoding="utf-8")
    return p


# ── (1) depodaki sabit liste ve sözleşme ───────────────────────────────────────────────────────────────────────────────────────────────


def test_KRITIK_OF1c_DEPODAKI_sabit_liste_1_9_0_resmi_zip_ve_EN_KUCUK_kume():
    liste = sl.liste_oku()
    assert liste["surum"] == "1.9.0"
    k = liste["kaynak"]
    assert (
        k["url"] == "https://github.com/stlink-org/stlink/releases/download/v1.9.0/stlink-1.9.0-x86_64-w64-mingw32.zip"
    )
    assert k["sha256"] == "655d952a523a5d7730a3309920c320b23c8a7770fda55065764b55028a465d0c" and k["boyut"] == 3480802
    assert set(liste["dosyalar"]) == {
        sl.EXE_REL,
        sl.INFO_REL,
        sl.LISANS_REL,
        "share/stlink/config/chips/F42x_F43x.chip",
    }
    assert sl.dagitim_izni(liste) is True, "BSD-3: yeniden dağıtım izinli"
    # Y347 · OF2 (istem 64, 02-12, sahip başında LattePanda + NUCLEO-F429ZI / ST-LINK V2-1): bu listenin st-flash 1.9.0'ı gerçek kartta
    # yazdı + doğruladı + geri okudu + resetledi ve ürünün otomatik yakmasını sürdü → yayın paketine girer. Bayrak KANITSIZ açılamaz:
    # tarih + kanıt (rapor satırı) + doğrulanan st-flash'ın sha'sı listedekiyle AYNI olmalı (sürüm değişince yeniden false — `_aciklama`).
    t = liste["tezgah_dogrulamasi"]
    assert sl.tezgah_dogrulandi(liste) is True, "Y347: OF2'de tezgâhta doğrulandı (02-12)"
    assert t.get("tarih") == "2026-12-02" and "OF2" in str(t.get("kanit", "")), (
        "doğrulama tarihi + kanıt (OF2 rapor satırı) şart"
    )
    assert t.get("st_flash_sha256") == liste["dosyalar"][sl.EXE_REL]["sha256"], (
        "doğrulanan ikili listedekiyle AYNI olmalı"
    )
    assert hashlib.sha256(_lisans_lf()).hexdigest() == liste["dosyalar"][sl.LISANS_REL]["sha256"], (
        "BSD-3 metni listede sabit"
    )
    metin = _lisans_lf().decode("utf-8")
    assert "BSD 3-Clause License" in metin and "stlink-org" in metin and "Redistributions in binary form" in metin


def test_KRITIK_OF1c_sozlesme_paketleme_ile_URUN_ayni_yolu_konusur():
    assert sl.ARC_ONEKI == "PEMF_Backend/" + sy.PAKET_STLINK_DIZINI.as_posix() + "/"
    assert (sl.LISTE_ADI, sl.EXE_REL, sl.INFO_REL) == (
        sy.PAKET_STLINK_LISTESI,
        sy.PAKET_STFLASH_EXE,
        sy.PAKET_STINFO_EXE,
    )


def test_OF1c_stlink_ikilileri_DEPOYA_girmez():
    r = subprocess.run(
        ["git", "-C", str(KOK), "ls-files", "assets/release/stlink"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    assert r.returncode == 0 and r.stdout.strip() == "", r.stdout


@pytest.mark.parametrize(
    "bozma,ifade",
    [
        (lambda v: v.pop("kaynak"), "kaynak"),
        (lambda v: v["kaynak"].update(sha256="kisa"), "kaynak"),
        (lambda v: v["dosyalar"].pop(sl.INFO_REL), sl.INFO_REL),
        (lambda v: v["dosyalar"].pop(sl.LISANS_REL), sl.LISANS_REL),
        (lambda v: v["dosyalar"].update({"../kac.exe": {"sha256": "0" * 64, "boyut": 1}}), "göreli"),
        (lambda v: v.update(surum=3), "biçim"),
    ],
)
def test_OF1c_liste_bicimi_DOGRULANIR(tmp_path, bozma, ifade):
    p = _liste(tmp_path, None, dogrulandi=False)
    v = json.loads(p.read_text(encoding="utf-8"))
    bozma(v)
    p.write_text(json.dumps(v), encoding="utf-8")
    with pytest.raises(ValueError, match=ifade):
        sl.liste_oku(p)


# ── (2) hazırlama: resmî zip'in sha256'sı tutmazsa HİÇBİR şey açılmaz ───────────────────────────────────────────────────────────────────


def test_KRITIK_OF1c_hazirla_resmi_zip_SHA_tutarsa_listeyle_BIREBIR_tutmazsa_HIC(tmp_path):
    z = _resmi_zip(tmp_path)
    liste = sl.liste_oku(_liste(tmp_path, z, dogrulandi=False))
    hedef = tmp_path / "hazir"
    assert sl.hazirla(z, hedef, liste) == []
    assert sorted(p.relative_to(hedef).as_posix() for p in hedef.rglob("*") if p.is_file()) == sorted(liste["dosyalar"])
    assert not (hedef / "bin" / "st-util.exe").exists(), "listede olmayan dosya pakete girmez"
    assert (hedef / sl.LISANS_REL).read_bytes() == _lisans_lf(), (
        "lisans LF'ye normalleşmiş (checkout satır sonundan bağımsız sha)"
    )
    (tmp_path / "baska.zip").write_bytes(z.read_bytes() + b"x")
    hedef2 = tmp_path / "hazir2"
    with pytest.raises(sp.YakiciKaynakHatasi, match="sha256"):
        sl.hazirla(tmp_path / "baska.zip", hedef2, liste)
    assert not hedef2.exists(), "sha tutmayan zip'ten HİÇBİR dosya açılmamalı"


def test_OF1c_hazirla_zipte_dosya_YOKSA_ve_ESKI_hedef_temizlenir(tmp_path):
    eksik = dict(_ICERIK)
    eksik.pop(sl.INFO_REL)
    z = _resmi_zip(tmp_path, eksik)
    liste = sl.liste_oku(_liste(tmp_path, z, dogrulandi=False))
    hedef = tmp_path / "hazir"
    (hedef / "eski").mkdir(parents=True)
    (hedef / "eski" / "kalinti.txt").write_text("x", encoding="utf-8")
    hatalar = sl.hazirla(z, hedef, liste)
    assert hatalar == [f"eksik: {sl.INFO_REL}"], hatalar
    assert not (hedef / "eski").exists()


def test_OF1c_komut_satiri_hazirla_ve_denetle(tmp_path, monkeypatch, capsys):
    z = _resmi_zip(tmp_path)
    monkeypatch.setenv("PEMF_STLINK_LISTE", str(_liste(tmp_path, z, dogrulandi=True)))
    hedef = tmp_path / "hazir"
    assert sl.main(["hazirla", str(z), "--hedef", str(hedef)]) == 0
    assert "HAZIR" in capsys.readouterr().out
    deps = tmp_path / "deps.zip"
    with zipfile.ZipFile(deps, "w") as zz:
        zz.writestr("PEMF_Backend/x", b"x")
    assert sl.main(["denetle", str(deps)]) == 1
    assert "EKSİK / FARKLI" in capsys.readouterr().out


# ── (3) paket_ogeleri: doğrulanmış / iç test / doğrulanmamış / izinsiz / kaynak yok / bozuk ─────────────────────────────────────────────


def _hazir_kaynak(tmp: Path, dogrulandi: bool, izin: bool = True) -> tuple[Path, Path]:
    z = _resmi_zip(tmp)
    liste_yolu = _liste(tmp, z, dogrulandi=dogrulandi, izin=izin)
    kaynak = tmp / "release_stlink"
    assert sl.hazirla(z, kaynak, sl.liste_oku(liste_yolu)) == []
    return kaynak, liste_yolu


@pytest.mark.parametrize(
    "dogrulandi,ic_test,izin,beklenen",
    [
        (True, "", True, "VAR: st-flash 9.9.9 · 4 dosya"),
        (False, "1", True, "İÇ TEST — YAYINLANAMAZ"),
        (False, "", True, "TEZGÂHTA DOĞRULANMADI"),
        (True, "", False, "İZİNSİZ"),
    ],
)
def test_KRITIK_OF1c_paket_ogeleri_DOGRULAMA_ve_IC_TEST(tmp_path, monkeypatch, dogrulandi, ic_test, izin, beklenen):
    kaynak, liste_yolu = _hazir_kaynak(tmp_path, dogrulandi, izin)
    monkeypatch.setenv(sl.IC_TEST_ANAHTARI, ic_test)
    ogeler, durum = sl.paket_ogeleri(kaynak, liste_yolu)
    assert beklenen in durum, durum
    girer = izin and (dogrulandi or ic_test == "1")
    assert bool(ogeler) is girer, (ogeler, durum)
    if girer:
        assert sorted(a for _f, a in ogeler) == sorted(
            [sl.ARC_ONEKI + r for r in _ICERIK] + [sl.ARC_ONEKI + sl.LISANS_REL, sl.ARC_ONEKI + sl.LISTE_ADI]
        )
    if dogrulandi and izin:
        assert "İÇ TEST" not in durum


def test_OF1c_paket_ogeleri_kaynak_YOK_ve_BOZUK(tmp_path, monkeypatch):
    kaynak, liste_yolu = _hazir_kaynak(tmp_path, True)
    monkeypatch.delenv(sl.IC_TEST_ANAHTARI, raising=False)
    assert sl.paket_ogeleri(tmp_path / "yok", liste_yolu)[0] == []
    assert "YOK:" in sl.paket_ogeleri(tmp_path / "yok", liste_yolu)[1]
    (kaynak / sl.EXE_REL).write_bytes(b"MZ-degisti")
    with pytest.raises(sp.YakiciKaynakHatasi, match="birebir DEĞİL"):
        sl.paket_ogeleri(kaynak, liste_yolu)


# ── (4) GERÇEK make_base_zip (alt süreç) ────────────────────────────────────────────────────────────────────────────────────────────────


def _sahte_dist(tmp: Path) -> Path:
    d = tmp / "dist" / "PEMF_Backend"
    for alt in ("pemf_ai", "frontend/dist", "bin/mosquitto", "torch", "ai_models/ai_hub/inference_cat_organ/models"):
        (d / "_internal" / alt).mkdir(parents=True, exist_ok=True)
    (d / "PEMF_Backend.exe").write_bytes(b"EXE")
    (d / "_internal" / "pemf_ai" / "model.pyd").write_bytes(b"PYD")
    web_yaz(d / "_internal" / "frontend" / "dist")
    (d / "_internal" / "bin" / "mosquitto" / "mosquitto.exe").write_bytes(b"MOSQ")
    (d / "_internal" / "torch" / "lib.dll").write_bytes(b"TORCH")
    (d / "_internal" / "ai_models" / "ai_hub" / "inference_cat_organ" / "models" / "r.onnx").write_bytes(b"ORGAN")
    return d


def _paketle(tmp: Path, kaynak: Path, liste: Path, ic_test: str = "") -> subprocess.CompletedProcess:
    cikti = tmp / "cikti"
    cikti.mkdir(parents=True, exist_ok=True)
    env = {k: v for k, v in os.environ.items() if not k.startswith(("PEMF_STLINK", "PEMF_STM32PROG"))}
    env.update(
        PYTHONIOENCODING="utf-8", PEMF_PKG_OUT=str(cikti), PEMF_STLINK_KAYNAK=str(kaynak), PEMF_STLINK_LISTE=str(liste)
    )
    env["PEMF_STM32PROG_KAYNAK"] = str(
        tmp / "stm32prog_yok"
    )  # izinsiz CubeProgrammer bu kapıda konu dışı (S-OF.7 kapısı ayrı)
    if ic_test:
        env[sl.IC_TEST_ANAHTARI] = ic_test
    return subprocess.run(
        [sys.executable, str(MAKE_BASE_ZIP), str(_sahte_dist(tmp))],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        timeout=300,
    )


def test_KRITIK_OF1c_make_base_zip_DOGRULANMIS_st_flash_DEPS_katmaninda_ve_URUN_bulur(tmp_path, monkeypatch):
    kaynak, liste = _hazir_kaynak(tmp_path, True)
    r = _paketle(tmp_path, kaynak, liste)
    assert r.returncode == 0, r.stdout[-2000:] + r.stderr[-800:]
    assert "yakici (tools/stlink, deps): VAR: st-flash 9.9.9" in r.stdout and "IC TEST — tezgahta" not in r.stdout, (
        r.stdout[-1500:]
    )
    deps, app = tmp_path / "cikti" / "base-deps.zip", tmp_path / "cikti" / "base-app.zip"
    with zipfile.ZipFile(app) as za:
        assert not any(a.startswith(sl.ARC_ONEKI) for a in za.namelist()), (
            "yakıcı app katmanına girmez (her yayında inerdi)"
        )
    assert sl.zip_hatalari(deps, sl.liste_oku(liste)) == []
    kur = tmp_path / "kur"
    with zipfile.ZipFile(deps) as zd:
        zd.extractall(kur, [a for a in zd.namelist() if a.startswith(sl.ARC_ONEKI)])
    (kur / "PEMF_Backend" / "PEMF_Backend.exe").write_bytes(b"EXE")
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "executable", str(kur / "PEMF_Backend" / "PEMF_Backend.exe"))
    yol, bilgi = sy.paketteki_stflash()
    assert yol == kur / "PEMF_Backend" / "tools" / "stlink" / sl.EXE_REL and "stlink 9.9.9, 4 dosya" in bilgi, (
        yol,
        bilgi,
    )


def test_KRITIK_OF1c_make_base_zip_DOGRULANMAMIS_yalniz_IC_TEST_ve_UYARIR(tmp_path):
    kaynak, liste = _hazir_kaynak(tmp_path, False)
    r = _paketle(tmp_path, kaynak, liste)
    assert r.returncode == 0, r.stdout[-1500:] + r.stderr[-800:]
    assert "TEZGÂHTA DOĞRULANMADI" in r.stdout, r.stdout[-1500:]
    with zipfile.ZipFile(tmp_path / "cikti" / "base-deps.zip") as zd:
        assert not any(a.startswith(sl.ARC_ONEKI) for a in zd.namelist())
    ic = tmp_path / "ic"
    ic.mkdir()
    r = _paketle(ic, kaynak, liste, ic_test="1")
    assert r.returncode == 0, r.stdout[-1500:] + r.stderr[-800:]
    assert "!! UYARI: IC TEST — tezgahta dogrulanmamis st-flash PAKETTE — bu paket YAYINLANAMAZ" in r.stdout, r.stdout[
        -1500:
    ]
    assert sl.zip_hatalari(ic / "cikti" / "base-deps.zip", sl.liste_oku(liste)) == []


def test_KRITIK_OF1c_make_base_zip_DOGRULANMIS_ama_kaynak_YOKSA_UYARIR(tmp_path):
    _kaynak, liste = _hazir_kaynak(tmp_path, True)
    r = _paketle(tmp_path, tmp_path / "olmayan", liste)
    assert r.returncode == 0, r.stdout[-1500:] + r.stderr[-800:]
    assert "!! UYARI: st-flash (tezgahta dogrulanmis) PAKETTE YOK — bu paket YAYINLANAMAZ" in r.stdout, r.stdout[-1500:]


def test_OF1c_make_base_zip_kaynak_BOZUKSA_paket_URETILMEZ_ve_CIFT_girdi_DURUR(tmp_path):
    kaynak, liste = _hazir_kaynak(tmp_path, True)
    (kaynak / sl.INFO_REL).write_bytes(b"MZ-degisti")
    r = _paketle(tmp_path, kaynak, liste)
    assert r.returncode != 0 and "st-flash kaynagi bozuk" in (r.stdout + r.stderr), r.stdout[-1200:] + r.stderr[-600:]
    (kaynak / sl.INFO_REL).write_bytes(_ICERIK[sl.INFO_REL])
    cift = tmp_path / "cift"
    cift.mkdir()
    dist = _sahte_dist(cift)
    (dist / "tools" / "stlink").mkdir(parents=True)
    (dist / "tools" / "stlink" / "x.txt").write_text("x", encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("PEMF_STLINK", "PEMF_STM32PROG"))}
    env.update(
        PYTHONIOENCODING="utf-8",
        PEMF_PKG_OUT=str(cift / "c"),
        PEMF_STLINK_KAYNAK=str(kaynak),
        PEMF_STLINK_LISTE=str(liste),
    )
    r = subprocess.run(
        [sys.executable, str(MAKE_BASE_ZIP), str(dist)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=env,
        timeout=300,
    )
    assert r.returncode != 0 and "tools/stlink/ DIST icinde zaten var" in (r.stdout + r.stderr), (
        r.stdout[-800:] + r.stderr[-400:]
    )


# ── (5) kart tutarlılık kapısı: izinli + doğrulanmış st-flash KABUL, gerisi DUR ──────────────────────────────────────────────────────────


def _deps(tmp: Path, *, st: str, cube: bool = False, liste_yolu: Path | None = None) -> Path:
    """st ∈ {yok, tam, farkli}; cube = izinsiz STM32CubeProgrammer de var."""
    deps = tmp / f"deps_{st}_{int(cube)}.zip"
    liste = sl.liste_oku(liste_yolu)
    with zipfile.ZipFile(deps, "w") as zz:
        zz.writestr("PEMF_Backend/PEMF_Backend.exe", b"EXE")
        if st != "yok":
            for rel in liste["dosyalar"]:
                govde = _lisans_lf() if rel == sl.LISANS_REL else _ICERIK[rel]
                zz.writestr(sl.ARC_ONEKI + rel, govde + (b"-X" if st == "farkli" and rel == sl.EXE_REL else b""))
            zz.writestr(sl.ARC_ONEKI + sl.LISTE_ADI, json.dumps({"dosyalar": liste["dosyalar"]}))
        if cube:
            zz.writestr(sp.ARC_ONEKI + sp.EXE_REL, b"MZ-cube")
    return deps


KAPI_TABLOSU = [
    # (doğrulandı, deps'te st-flash, izinsiz cube de var) → (DUR mu, ifade)
    (True, "tam", False, False, "yakıcı: st-flash 9.9.9 pakette"),
    (False, "tam", False, True, "tezgâhta DOĞRULANMADI"),
    (True, "farkli", False, True, "sabit listeyle taşımıyor"),
    (True, "yok", False, True, "st-flash pakette YOK"),
    (False, "yok", False, False, "bağımsız STM32CubeProgrammer"),
    (True, "tam", True, True, "yeniden dağıtım izni kayıtlı değil"),
]


@pytest.mark.parametrize(
    "dogrulandi,st,cube,dur,ifade", KAPI_TABLOSU, ids=[f"{t[0]}-{t[1]}-{t[2]}" for t in KAPI_TABLOSU]
)
def test_KRITIK_OF1c_kart_kapisi_izinli_st_flashi_KABUL_eder_gerisini_DURDURUR(
    tmp_path, monkeypatch, dogrulandi, st, cube, dur, ifade
):
    liste_yolu = _liste(tmp_path, None, dogrulandi=dogrulandi)
    monkeypatch.setenv("PEMF_STLINK_LISTE", str(liste_yolu))
    monkeypatch.delenv("PEMF_STM32PROG_LISTE", raising=False)  # depodaki CubeProgrammer listesi: izin false (S-OF.7)
    bulgu, bilgi = ktk._yakici_bulgulari(_deps(tmp_path, st=st, cube=cube, liste_yolu=liste_yolu))
    assert bool(bulgu) is dur, f"DUR {dur} bekleniyordu: bulgu={bulgu} bilgi={bilgi}"
    assert any(ifade in m for m in bulgu + bilgi), (ifade, bulgu, bilgi)


def test_OF1c_kart_kapisi_izinsiz_st_flash_listesi_de_DURUR(tmp_path, monkeypatch):
    liste_yolu = _liste(tmp_path, None, dogrulandi=True, izin=False)
    monkeypatch.setenv("PEMF_STLINK_LISTE", str(liste_yolu))
    bulgu, _ = ktk._yakici_bulgulari(_deps(tmp_path, st="tam", liste_yolu=liste_yolu))
    assert bulgu and "yeniden dağıtım izni" in bulgu[0], bulgu


# ── (6) THIRD_PARTY_LICENSES: stlink BSD-3 TAM metni + libusb LGPL satırı (statik — kaynak teklifi kapsar) ───────────────────────────────


def test_KRITIK_OF1c_NOTICE_stlink_BSD3_metni_ve_libusb_LGPL_satiri_URETECLE_ayni():
    import license_inventory as u

    metin = (KOK / "docs/licenses/THIRD_PARTY_LICENSES.md").read_text(encoding="utf-8").replace("\r\n", "\n")
    bolum = u._stlink_bolumu()
    assert bolum in metin, (
        "docs/licenses/THIRD_PARTY_LICENSES.md st-flash bölümü üreteçle aynı değil (`python tools/release/license_inventory.py`)"
    )
    bsd = sl.LISANS_KAYNAK.read_text(encoding="utf-8").replace("\r\n", "\n").strip()
    assert bsd in bolum and "Redistributions in binary form must reproduce" in bsd, "BSD-3 koşul 2: TAM metin belgede"
    assert "655d952a523a5d7730a3309920c320b23c8a7770fda55065764b55028a465d0c" in bolum and "1.9.0" in bolum
    lgpl = u._lgpl_bolumu()
    assert lgpl in metin
    satir = [s for s in lgpl.splitlines() if s.startswith("| `libusb")]
    assert len(satir) == 1 and "1.0.30" in satir[0] and "LGPL-2.1-or-later" in satir[0], satir
    assert "https://github.com/libusb/libusb/releases/tag/v1.0.30" in satir[0]
    assert "https://github.com/stlink-org/stlink/releases/tag/v1.9.0" in satir[0], (
        "statik bağlı: st-flash'ın kaynağı da gerekir"
    )
    assert "STATİK bağlıdır" in lgpl and "yeniden derlenip bağlanmasına" in lgpl, (
        "statik bağlama istisnası + teklif kapsamı yazılı"
    )
    assert metin.index(u._STLINK_BASLIGI) < metin.index(u._YAKICI_BASLIGI) < metin.index(u._LGPL_BASLIGI)


def test_OF1c_liste_girdisi_BOZUKSA_okunmaz(tmp_path):
    p = _liste(tmp_path, None, dogrulandi=False)
    v = json.loads(p.read_text(encoding="utf-8"))
    v["dosyalar"][sl.EXE_REL]["sha256"] = "kisa"
    p.write_text(json.dumps(v), encoding="utf-8")
    with pytest.raises(ValueError, match="girdisi bozuk"):
        sl.liste_oku(p)


def test_OF1c_komut_satiri_konsol_yeniden_yapilandirilamazsa_da_calisir_ve_modul_olarak_kosar(
    tmp_path, monkeypatch, capsys
):
    import runpy

    class _Konsol:
        def __init__(self, gercek):
            self._g = gercek

        def reconfigure(self, **_k):
            raise OSError("yeniden yapılandırılamaz konsol")

        def write(self, s):
            return self._g.write(s)

        def flush(self):
            return self._g.flush()

    deps = tmp_path / "deps.zip"
    with zipfile.ZipFile(deps, "w") as zz:
        zz.writestr("PEMF_Backend/x", b"x")
    monkeypatch.setenv("PEMF_STLINK_LISTE", str(_liste(tmp_path, None, dogrulandi=True)))
    monkeypatch.setattr(sys, "stdout", _Konsol(sys.stdout))
    assert sl.main(["denetle", str(deps)]) == 1
    monkeypatch.setattr(sys, "argv", ["stlink_pack.py", "denetle", str(deps)])
    with pytest.raises(SystemExit) as e:
        runpy.run_path(str(KOK / "tools" / "build" / "stlink_pack.py"), run_name="__main__")
    assert e.value.code == 1
    assert "EKSİK / FARKLI" in capsys.readouterr().out
