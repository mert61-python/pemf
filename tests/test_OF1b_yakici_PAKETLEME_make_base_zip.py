# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""OF1 b (istem 64) · Y321 — kart yazılımı yakıcısı (STM32CubeProgrammer CLI 2.18.0) KURULUM PAKETİNDE (base-deps, `tools/stm32prog/`).

Ölçü ürünün kendi çıktısı: GERÇEK `make_base_zip` sahte dist + sahte yakıcı kaynağı + sahte sabit listeyle (`PEMF_STM32PROG_KAYNAK` /
`PEMF_STM32PROG_LISTE`, çıktı `PEMF_PKG_OUT` tmp) ALT SÜREÇTE koşar; üretilen katmanlar okunur ve deps katmanı sahte kurulum köküne açılıp
ÜRÜNÜN kendi bulucusu (`utils.stm_yakma.paketteki_yakici`, donmuş taklidi) paketteki exe'yi SABİT listeyle doğrular — paketleme ile ürün
aynı sözleşmeyi konuşuyor mu uçtan uca. Yayın kapısı (`zip_hatalari`) aynı katmanı denetler. ST ikilileri depoya KONMAZ (SLA0048 — OF1 a).
Birim kolları (liste biçimi, kaynak farkları, `hazirla`, `liste-uret`, `denetle`) süreç içinde.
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

KOK = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(KOK / "tools" / "build"))
import stm32prog_paket as sp  # noqa: E402

MAKE_BASE_ZIP = KOK / "tools" / "build" / "make_base_zip.py"
EXE, SLA = sp.EXE_REL, sp.SLA_REL


def _sahte_dist(tmp: Path) -> Path:
    """`test_OYZ4_TA_lisans_metinleri_PAKETTE_ve_KURUCUDA._sahte_dist` düzeni (paketleme doğrulamasının aradığı asgari ağaç)."""
    d = tmp / "dist" / "PEMF_Backend"
    for alt in ("ai_hub", "frontend/dist", "bin/mosquitto", "torch", "ai_models/ai_hub/inference_cat_organ/models"):
        (d / "_internal" / alt).mkdir(parents=True, exist_ok=True)
    (d / "PEMF_Backend.exe").write_bytes(b"EXE")
    (d / "_internal" / "ai_hub" / "model.pyd").write_bytes(b"PYD")
    (d / "_internal" / "frontend" / "dist" / "index.html").write_text("<html>", encoding="utf-8")
    (d / "_internal" / "bin" / "mosquitto" / "mosquitto.exe").write_bytes(b"MOSQ")
    (d / "_internal" / "torch" / "lib.dll").write_bytes(b"TORCH")
    (d / "_internal" / "ai_models" / "ai_hub" / "inference_cat_organ" / "models" / "r.onnx").write_bytes(b"ORGAN")
    return d


_ICERIK = {
    EXE: b"MZ-sahte-CLI-2.18.0",
    "bin/Qt6Core.dll": b"MZ-qt",
    "Data_Base/STM32_Prog_DB_0x419.xml": b"<db/>",
    SLA: b"<html>SLA0048",
}


def _kaynak_ve_liste(tmp: Path, icerik: dict[str, bytes] | None = None, izin: bool = True) -> tuple[Path, Path]:
    """S-OF.7: sahte sabit liste varsayılan olarak yeniden dağıtım İZİNLİ (bu dosyanın kolları paketlemenin kendisini ölçer); izinsiz kol
    `tests/test_OF1_SOF7_SEGGER_izni_yakici_YAYIN_paketine_girmez.py`."""
    icerik = dict(_ICERIK if icerik is None else icerik)
    kaynak = tmp / "stm32prog"
    for rel, b in icerik.items():
        (kaynak / rel).parent.mkdir(parents=True, exist_ok=True)
        (kaynak / rel).write_bytes(b)
    liste = tmp / "liste.json"
    liste.write_text(
        json.dumps(
            {
                "surum": "2.18.0",
                "yeniden_dagitim": {"izin": izin, "neden": "sahte"},
                "dosyalar": {r: {"sha256": hashlib.sha256(b).hexdigest(), "boyut": len(b)} for r, b in _ICERIK.items()},
            }
        ),
        encoding="utf-8",
    )
    return kaynak, liste


def _paketle(tmp: Path, kaynak: Path, liste: Path) -> subprocess.CompletedProcess:
    cikti = tmp / "cikti"
    cikti.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PEMF_PKG_OUT": str(cikti)}
    env.update(PEMF_STM32PROG_KAYNAK=str(kaynak), PEMF_STM32PROG_LISTE=str(liste))
    return subprocess.run(
        [sys.executable, str(MAKE_BASE_ZIP), str(_sahte_dist(tmp))],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        timeout=300,
    )


@pytest.fixture(scope="module")
def paket(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("of1b_paket")
    kaynak, liste = _kaynak_ve_liste(tmp)
    r = _paketle(tmp, kaynak, liste)
    assert r.returncode == 0, r.stdout[-2000:] + r.stderr[-800:]
    return {
        "tmp": tmp,
        "liste": liste,
        "cikti": r.stdout,
        "deps": tmp / "cikti" / "base-deps.zip",
        "app": tmp / "cikti" / "base-app.zip",
    }


def test_KRITIK_OF1b_yakici_DEPS_katmaninda_tools_stm32prog_altinda_BIREBIR(paket):
    with zipfile.ZipFile(paket["deps"]) as zd, zipfile.ZipFile(paket["app"]) as za:
        deps, app = set(zd.namelist()), set(za.namelist())
        for rel, b in _ICERIK.items():
            ad = sp.ARC_ONEKI + rel
            assert ad in deps and zd.read(ad) == b, f"{ad} deps katmanında yok / farklı"
        assert sp.ARC_ONEKI + sp.LISTE_ADI in deps, "sabit liste pakette yok — ürün exe'yi doğrulayamaz"
        assert not any(a.startswith(sp.ARC_ONEKI) for a in app), (
            "yakıcı APP katmanında — her yayın ~55 MB fazla indirirdi"
        )
    assert sp.zip_hatalari(paket["deps"], sp.liste_oku(paket["liste"])) == [], "yayın kapısı üretilen katmanı reddetti"
    assert "yakici (tools/stm32prog, deps): VAR: STM32CubeProgrammer 2.18.0" in paket["cikti"], paket["cikti"][-800:]


def test_KRITIK_OF1b_URUN_paketten_acilan_yakiciyi_SABIT_listeyle_bulur(paket, monkeypatch, tmp_path):
    """Deps katmanı sahte kurulum köküne açılır (launcher `runtime/`a açar) → ürünün bulucusu donmuş taklidiyle paketteki exe'yi seçer."""
    from utils import stm_yakma as sy

    kok = tmp_path / "runtime"
    with zipfile.ZipFile(paket["deps"]) as zd:
        zd.extractall(kok)
    (kok / "PEMF_Backend" / "PEMF_Backend.exe").write_bytes(b"EXE")
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "executable", str(kok / "PEMF_Backend" / "PEMF_Backend.exe"))
    yol, aciklama = sy.paketteki_yakici()
    assert yol is not None and yol.read_bytes() == _ICERIK[EXE], aciklama
    assert "2.18.0" in aciklama


def test_KRITIK_OF1b_sozlesme_paketleme_ile_URUN_ayni_yolu_konusur():
    from utils import stm_yakma as sy

    assert sp.ARC_ONEKI == "PEMF_Backend/" + sy.PAKET_YAKICI_DIZINI.as_posix() + "/"
    assert sp.LISTE_ADI == sy.PAKET_YAKICI_LISTESI and sp.EXE_REL == sy.PAKET_YAKICI_EXE


def test_KRITIK_OF1b_kaynak_YOKSA_paket_uretilir_ama_UYARIR_ve_yayin_kapisi_REDDEDER(tmp_path):
    _kaynak, liste = _kaynak_ve_liste(tmp_path)
    r = _paketle(tmp_path, tmp_path / "olmayan", liste)
    assert r.returncode == 0, r.stdout[-1500:] + r.stderr[-800:]
    assert "UYARI: kart yazilimi yakicisi PAKETTE YOK" in r.stdout, r.stdout[-800:]
    with zipfile.ZipFile(tmp_path / "cikti" / "base-deps.zip") as zd:
        assert not any(a.startswith(sp.ARC_ONEKI) for a in zd.namelist())
    hatalar = sp.zip_hatalari(tmp_path / "cikti" / "base-deps.zip", sp.liste_oku(liste))
    assert hatalar and any("eksik" in h for h in hatalar), hatalar


def test_KRITIK_OF1b_kaynak_listeyle_BIREBIR_degilse_paket_URETILMEZ(tmp_path):
    bozuk = dict(_ICERIK)
    bozuk["bin/Qt6Core.dll"] = b"MZ-BASKA-SURUM"
    kaynak, liste = _kaynak_ve_liste(tmp_path, bozuk)
    r = _paketle(tmp_path, kaynak, liste)
    assert r.returncode != 0 and "yakicisi kaynagi bozuk" in (r.stdout + r.stderr), r.stdout[-800:] + r.stderr[-800:]
    assert not (tmp_path / "cikti" / "base-deps.zip").exists(), "bozuk yakıcıyla deps katmanı YERLEŞTİ"


def test_KRITIK_OF1b_yakici_DIST_icinde_de_varsa_CIFT_girdi_yerine_DURUR(tmp_path):
    kaynak, liste = _kaynak_ve_liste(tmp_path)
    dist = _sahte_dist(tmp_path)
    (dist / "tools" / "stm32prog").mkdir(parents=True)
    (dist / "tools" / "stm32prog" / "x.dll").write_bytes(b"x")
    env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PEMF_PKG_OUT": str(tmp_path / "c2")}
    env.update(PEMF_STM32PROG_KAYNAK=str(kaynak), PEMF_STM32PROG_LISTE=str(liste))
    (tmp_path / "c2").mkdir()
    r = subprocess.run(
        [sys.executable, str(MAKE_BASE_ZIP), str(dist)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        timeout=300,
    )
    assert r.returncode != 0 and "DIST icinde zaten var" in (r.stdout + r.stderr), r.stdout[-600:]


# ── yayın kapısı (zip_hatalari) kolları ─────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_OF1b_yayin_kapisi_SHA_farki_ve_LISTE_farki_ve_bozuk_zip(paket, tmp_path):
    liste = sp.liste_oku(paket["liste"])
    z = tmp_path / "deps.zip"
    with zipfile.ZipFile(paket["deps"]) as kaynak, zipfile.ZipFile(z, "w") as hedef:
        for ad in kaynak.namelist():
            veri = kaynak.read(ad)
            if ad == sp.ARC_ONEKI + EXE:
                veri = b"MZ-DEGISTIRILMIS"
            if ad == sp.ARC_ONEKI + sp.LISTE_ADI:
                veri = json.dumps({"surum": "9", "dosyalar": {}}).encode()
            hedef.writestr(ad, veri)
    hatalar = sp.zip_hatalari(z, liste)
    assert any("sha256 farklı" in h and EXE in h for h in hatalar) and any("AYNI değil" in h for h in hatalar), hatalar
    bozuk = tmp_path / "bozuk.zip"
    bozuk.write_bytes(b"zip degil")
    assert sp.zip_hatalari(bozuk, liste)[0].startswith("deps katmanı açılamadı")


# ── birim kolları ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
def test_OF1b_DEPODAKI_sabit_liste_gecerli_ve_2_18_0():
    veri = sp.liste_oku()
    assert veri["surum"] == "2.18.0" and EXE in veri["dosyalar"] and SLA in veri["dosyalar"]
    assert "doc/Additional_Licence_Terms_STM32CubeProg.html" in veri["dosyalar"], (
        "ek lisans koşulları pakete girmeli (SLA0048 koşul 1)"
    )
    toplam = sum(b["boyut"] for b in veri["dosyalar"].values())
    assert 40_000_000 < toplam < 80_000_000, f"yakıcı kümesi beklenmeyen boyutta: {toplam}"


@pytest.mark.parametrize(
    "veri,ifade",
    [
        ([1], "biçim bozuk"),
        ({"surum": "1", "dosyalar": {EXE: {"sha256": "x", "boyut": 1}}}, "girdisi bozuk"),
        ({"surum": "1", "dosyalar": {"../x": {"sha256": "0" * 64, "boyut": 1}}}, "göreli"),
        ({"surum": "1", "dosyalar": {EXE: {"sha256": "0" * 64, "boyut": 1}}}, "listede yok"),
    ],
)
def test_OF1b_liste_bicimi_DOGRULANIR(tmp_path, veri, ifade):
    p = tmp_path / "l.json"
    p.write_text(json.dumps(veri), encoding="utf-8")
    with pytest.raises(ValueError, match=ifade):
        sp.liste_oku(p)


def test_OF1b_kaynak_farklari_eksik_boyut_sha(tmp_path):
    kaynak, liste_yolu = _kaynak_ve_liste(tmp_path)
    liste = sp.liste_oku(liste_yolu)
    assert sp.kaynak_hatalari(kaynak, liste) == []
    (kaynak / "bin" / "Qt6Core.dll").unlink()
    (kaynak / EXE).write_bytes(b"MZ-sahte-CLI-2.18.X")  # aynı boy, farklı içerik
    (kaynak / SLA).write_bytes(b"kisa")
    h = sp.kaynak_hatalari(kaynak, liste)
    assert any(x.startswith("eksik: bin/Qt6Core.dll") for x in h), h
    assert any(x.startswith("sha256 farklı: " + EXE) for x in h), h
    assert any(x.startswith("boyut farklı: " + SLA) for x in h), h


def test_OF1b_hazirla_ve_liste_uret_ve_denetle_komutlari(tmp_path, monkeypatch, capsys):
    kaynak, liste_yolu = _kaynak_ve_liste(tmp_path)
    # CubeProgrammer düzeni: SLA metni tools/ ağacında DEĞİL (feature about.html) → --sla ayrı verilir
    tools = tmp_path / "tools"
    for rel, b in _ICERIK.items():
        if rel != SLA:
            (tools / rel).parent.mkdir(parents=True, exist_ok=True)
            (tools / rel).write_bytes(b)
    (tools / "bin" / "fazla.exe").write_bytes(b"listede yok")  # listede olmayan kopyalanmaz
    sla = tmp_path / "about.html"
    sla.write_bytes(_ICERIK[SLA])
    hedef = tmp_path / "hedef"
    (hedef / "eski").mkdir(parents=True)  # önceki hazırlıktan kalan silinir
    monkeypatch.setenv("PEMF_STM32PROG_LISTE", str(liste_yolu))
    assert sp.main(["hazirla", str(tools), "--sla", str(sla), "--hedef", str(hedef)]) == 0
    assert "HAZIR" in capsys.readouterr().out
    assert not (hedef / "eski").exists() and not (hedef / "bin" / "fazla.exe").exists()
    (tools / EXE).unlink()
    assert sp.main(["hazirla", str(tools), "--sla", str(sla), "--hedef", str(hedef)]) == 1
    assert "EKSİK / FARKLI" in capsys.readouterr().out
    # liste-uret: hazır dizinden yeni sürüm listesi (override'daki dosyaya — depodaki listeye DOKUNULMAZ)
    once_depo = sp.LISTE.read_bytes()
    assert sp.main(["liste-uret", str(kaynak), "--surum", "2.19.0"]) == 0
    yeni = json.loads(liste_yolu.read_text(encoding="utf-8"))
    assert yeni["surum"] == "2.19.0" and set(yeni["dosyalar"]) == set(_ICERIK)
    assert sp.LISTE.read_bytes() == once_depo, "liste-uret depodaki sabit listeyi EZDİ"
    # denetle
    z = tmp_path / "d.zip"
    with zipfile.ZipFile(z, "w") as zz:
        zz.writestr("PEMF_Backend/x", b"x")
    assert sp.main(["denetle", str(z)]) == 1
    assert "EKSİK / FARKLI" in capsys.readouterr().out
    with zipfile.ZipFile(z, "w") as zz:
        for rel, b in _ICERIK.items():
            zz.writestr(sp.ARC_ONEKI + rel, b)
        zz.writestr(sp.ARC_ONEKI + sp.LISTE_ADI, liste_yolu.read_bytes())
    assert sp.main(["denetle", str(z)]) == 0
    assert "TAMAM" in capsys.readouterr().out


def test_OF1b_ST_ikilileri_DEPOYA_girmez():
    """SLA0048: açık kaynak koşullarına sokulamaz → `assets/release/stm32prog/` izlenmez ve `git add -A` onu GÖRMEZ (yok sayma kuralını git'in
    kendisi yanıtlar; C4'e dek metin aranıyordu — sonraki bir `!` satırı kuralı geri açsa görülmezdi)."""
    for rel in ("bin/STM32_Programmer_CLI.exe", "bin/STLinkUSBDriver.dll", "LICENSE.txt"):
        r = subprocess.run(
            ["git", "-C", str(KOK), "check-ignore", "-q", "--no-index", f"assets/release/stm32prog/{rel}"], timeout=60
        )
        assert r.returncode == 0, f"yakıcı kaynağı depoya açılmış: {rel}"
    r = subprocess.run(["git", "-C", str(KOK), "ls-files", "assets/release/stm32prog"], capture_output=True, text=True)
    assert r.stdout.strip() == "", f"ST ikilileri depoda izleniyor: {r.stdout[:200]}"


def test_KRITIK_OF1b_NOTICE_yakici_bolumu_URETECLE_ayni_ve_HER_ikiliyi_atfeder():
    """SLA0048 koşul 1 + üçüncü taraf bildirimi: NOTICE'taki yakıcı bölümü üreteçle AYNI; sabit listedeki `bin/` altındaki HER exe / dll
    adıyla bölümde geçer (listeye yeni DLL girince atfı unutulmasın). Qt (LGPL-3.0) LGPL tablosunda TAM sürüm kaynağıyla."""
    sys.path.insert(0, str(KOK / "tools" / "release"))
    import lisans_envanteri_uret as u

    metin = (KOK / "THIRD_PARTY_LICENSES.md").read_text(encoding="utf-8").replace("\r\n", "\n")
    bolum = u._yakici_bolumu()
    assert bolum in metin, "NOTICE yakıcı bölümü üreteçten farklı — `python tools/release/lisans_envanteri_uret.py`"
    ikililer = {Path(r).name for r in sp.liste_oku()["dosyalar"] if r.count("/") == 1 and r.startswith("bin/")}
    assert ikililer, "aparat: listede bin/ ikilisi yok"
    eksik = sorted(a for a in ikililer if a not in bolum and a.replace(".dll", "") not in bolum and "Qt6" not in a)
    assert not eksik, f"NOTICE yakıcı bölümünde atfı olmayan ikili: {eksik}"
    assert any(a.startswith("Qt 6") and s == "6.6.1" and "6.6.1" in k for a, s, _l, k, _m in u.LGPL_BILESENLERI)


def test_OF1b_paket_ogeleri_VAR_YOK_BOZUK_surec_icinde(tmp_path, monkeypatch):
    """make_base_zip'in çağırdığı `paket_ogeleri` süreç içinde (alt süreç kapsamı ölçülmez): VAR → arcname'ler + liste; YOK → boş + uyarı
    metni; bozuk → `YakiciKaynakHatasi`. Ortam değişkenleri (make_base_zip'in yolu) ve açık argümanlar aynı sonucu verir."""
    kaynak, liste = _kaynak_ve_liste(tmp_path)
    ogeler, durum = sp.paket_ogeleri(kaynak, liste)
    assert durum.startswith("VAR: STM32CubeProgrammer 2.18.0 · 4 dosya")
    assert {a for _f, a in ogeler} == {sp.ARC_ONEKI + r for r in _ICERIK} | {sp.ARC_ONEKI + sp.LISTE_ADI}
    monkeypatch.setenv("PEMF_STM32PROG_KAYNAK", str(tmp_path / "yok"))
    monkeypatch.setenv("PEMF_STM32PROG_LISTE", str(liste))
    ogeler, durum = sp.paket_ogeleri()
    assert ogeler == [] and durum.startswith("YOK:") and "YAYINLANAMAZ" in durum
    (kaynak / EXE).write_bytes(b"baska")
    with pytest.raises(sp.YakiciKaynakHatasi, match="birebir DEĞİL"):
        sp.paket_ogeleri(kaynak, liste)


def test_OF1b_komut_satiri_konsol_yeniden_yapilandirilamazsa_da_calisir(tmp_path, monkeypatch, capsys):
    import runpy

    class _Akis:
        def __init__(self, gercek):
            self._g = gercek

        def reconfigure(self, **_k):
            raise OSError("konsol yok")

        def write(self, x):
            return self._g.write(x)

        def flush(self):
            return self._g.flush()

    _kaynak, liste = _kaynak_ve_liste(tmp_path)
    z = tmp_path / "d.zip"
    with zipfile.ZipFile(z, "w") as zz:
        zz.writestr("PEMF_Backend/x", b"x")
    monkeypatch.setenv("PEMF_STM32PROG_LISTE", str(liste))
    monkeypatch.setattr(sys, "stdout", _Akis(sys.stdout))
    monkeypatch.setattr(sys, "argv", ["stm32prog_paket.py", "denetle", str(z)])
    with pytest.raises(SystemExit) as ci:
        runpy.run_path(str(KOK / "tools" / "build" / "stm32prog_paket.py"), run_name="__main__")
    assert ci.value.code == 1
