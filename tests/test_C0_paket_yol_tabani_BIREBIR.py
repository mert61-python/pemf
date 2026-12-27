# -*- coding: utf-8 -*-
"""C0 (istem 91 · Y364 · PLAN-C §b C0-1) — PAKET YOL TABANI: yayın paketinin yol listesi `tools/ci/paket_yol_tabani.json` ile BİREBİR.

NEDEN: C taşımasında derleme yeşil kalırken paketin İÇİ sessizce değişebilir (spec'ten düşen kaynak, kayan hedef, app'ten deps'e geçen
dosya = sahada her yayında ~1,49 GB). Kapı base-app / base-deps zip yollarını + model zip tariflerini tabanla karşılaştırır; fark yalnız
izin listesiyle (önek eşlemesi, ör. C9 `_internal/ai_hub/` → `_internal/pemf_ai/`) ya da isteğe bağlı desenle kabul edilir. Yayın
betiği (`katmanli_yayin_hazirla.ps1` adım 0d) manifestten ÖNCE koşar. Taban 2.4.0 adayının (YC0T, `aeb3ad8d`) gerçek paketinden üretildi.
"""

from __future__ import annotations

import importlib.util
import json
import sys
import zipfile
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()
ARAC = KOK / "tools" / "ci" / "paket_yol_tabani.py"


@pytest.fixture(scope="module")
def pyt():
    tanim = importlib.util.spec_from_file_location("_c0_paket_yol_tabani", ARAC)
    m = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(m)
    return m


@pytest.fixture(scope="module")
def taban(pyt):
    return pyt.taban_oku()


def _zip(yol: Path, adlar: list[str]) -> None:
    yol.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(yol, "w") as z:
        for a in adlar:
            z.writestr(a, b"x")
        z.writestr("PEMF_Backend/bos_dizin/", b"")


def _paket(tmp: Path, taban: dict, pyt, app_ek=(), deps_ek=(), app_cikar=(), deps_cikar=()) -> Path:
    d = tmp / "paket"
    app = [y for y in pyt.ac(taban["katmanlar"]["app"]) if y not in app_cikar] + list(app_ek)
    deps = [y for y in pyt.ac(taban["katmanlar"]["deps"]) if y not in deps_cikar] + list(deps_ek)
    _zip(d / "base-app.zip", app)
    _zip(d / "base-deps.zip", deps)
    return d


# ── gerçek taban (her CI / Y30 koşusunda) ───────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_model_zip_TARIFLERI_tabanla_BIREBIR(pyt, taban):
    assert pyt.denetle(taban, None, pyt.model_tarifleri()) == [], "model zip tarifi (make_model_zip) tabandan ayrıştı"


def test_KRITIK_taban_DOLU_ve_katmanlar_APP_SINIRIYLA_tutarli(pyt, taban):
    app, deps = pyt.ac(taban["katmanlar"]["app"]), pyt.ac(taban["katmanlar"]["deps"])
    assert len(app) > 150 and len(deps) > 5000, f"vakum: app {len(app)} · deps {len(deps)}"
    from pemf_testkit.ortak.C0_APP_ROOTS_ILERI_KOK_Y1 import _app_roots

    kokler = _app_roots()

    def app_mi(y):
        return any(y == r or y.startswith(r + "/") for r in kokler)

    assert not [y for y in app if not app_mi(y)], "tabanda app'te olup APP_ROOTS dışında kalan yol"
    assert not [y for y in deps if app_mi(y)], "tabanda deps'te olup APP_ROOTS içinde kalan yol"
    assert not set(app) & set(deps)
    for zorunlu in (
        "PEMF_Backend/PEMF_Backend.exe",
        "PEMF_Backend/_internal/frontend/dist/index.html",
        "PEMF_Backend/_app_roots.json",
    ):
        assert zorunlu in app
    assert any(y.startswith("PEMF_Backend/_internal/pemf_ai/") and y.endswith(".pyd") for y in app), (
        "korumalı modül yok"
    )
    assert not [y for y in app + deps if y.startswith("PEMF_Backend/_internal/ai_hub/")], (
        "C9: korumalı paketin eski adı pakette olmamalı (yalnız app sınırında mezar taşı)"
    )
    sirli = [
        y
        for y in app + deps
        if y.rsplit("/", 1)[-1] in ("cloud_mqtt_provision.json", "config.json") or "/credentials/" in y
    ]
    assert not sirli, f"sır taşıyan dosya tabanda (Y38 / P0 / P1): {sirli}"


def test_KRITIK_yayin_betigi_kapiyi_MANIFESTTEN_ONCE_kosar_ve_LISTEDE():
    betik = (KOK / "tools" / "release" / "katmanli_yayin_hazirla.ps1").read_text(encoding="utf-8-sig")
    i_kart = betik.index("kart_tutarlilik_kapisi.py')")
    i_kapi = betik.index("'tools\\ci\\paket_yol_tabani.py') denetle --paket-dizini $kartPaket")
    i_man = betik.index("& $Python (Join-Path $kok 'tools\\release\\make_manifest.py')")
    assert i_kart < i_kapi < i_man
    blok = betik[i_kapi:i_man]
    assert 'if ($LASTEXITCODE -ne 0) { throw "Paket yol tabani BIREBIR degil' in blok
    soz = json.loads((KOK / "tools" / "ci" / "ci_sozlesmesi.json").read_text(encoding="utf-8"))
    assert any("paket yol tabanı" in s and "paket_yol_tabani.py" in s for s in soz["on_denetim"])


# ── karşılaştırma mantığı ───────────────────────────────────────────────────────────────────────────────────────────────────
def test_birebir_paket_GECER_ve_dizin_girdisi_SAYILMAZ(pyt, taban, tmp_path):
    d = _paket(tmp_path, taban, pyt)
    assert pyt.denetle(taban, pyt.katmanlari_oku(d), pyt.model_tarifleri()) == []
    assert "PEMF_Backend/bos_dizin/" not in pyt.zip_yollari(d / "base-app.zip")


def test_KRITIK_dusen_kaynak_FAZLA_dosya_ve_KATMAN_degisimi_KIRMIZI(pyt, taban, tmp_path):
    app = pyt.ac(taban["katmanlar"]["app"])
    giden = next(y for y in app if y.startswith("PEMF_Backend/_internal/i18n/"))
    deps_tasinan = next(y for y in pyt.ac(taban["katmanlar"]["deps"]) if y.startswith("PEMF_Backend/_internal/torch/"))
    d = _paket(tmp_path, taban, pyt, app_cikar=[giden], deps_ek=[giden, "PEMF_Backend/_internal/yeni_paket/x.py"])
    sorun = pyt.denetle(taban, pyt.katmanlari_oku(d), pyt.model_tarifleri())
    assert f"app: EKSIK {giden}" in sorun and f"deps: FAZLA {giden}" in sorun
    assert any(s.startswith("KATMAN DEGISTI " + giden) for s in sorun)
    assert "deps: FAZLA PEMF_Backend/_internal/yeni_paket/x.py" in sorun
    d2 = _paket(tmp_path / "b", taban, pyt, deps_cikar=[deps_tasinan], app_ek=[deps_tasinan])
    assert any(s.startswith("KATMAN DEGISTI " + deps_tasinan) for s in pyt.denetle(taban, pyt.katmanlari_oku(d2), {}))


def test_KRITIK_izin_listesi_YALNIZ_eslesen_CIFTI_kabul_eder(pyt):
    izin = [{"eski_onek": "P/_internal/ai_hub/", "yeni_onek": "P/_internal/pemf_ai/"}]
    once = ["P/_internal/ai_hub/a.pyd", "P/_internal/ai_hub/b.pyd", "P/x.exe"]
    sonra = ["P/_internal/pemf_ai/a.pyd", "P/x.exe"]  # b.pyd taşınırken DÜŞTÜ
    f = pyt.karsilastir(once, sonra, [], izin)
    assert f == {"eksik": ["P/_internal/ai_hub/b.pyd"], "fazla": []}
    assert pyt.karsilastir(once, sonra + ["P/_internal/pemf_ai/b.pyd"], [], izin) == {"eksik": [], "fazla": []}
    assert pyt.karsilastir(once, sonra, [], []) == {
        "eksik": ["P/_internal/ai_hub/a.pyd", "P/_internal/ai_hub/b.pyd"],
        "fazla": ["P/_internal/pemf_ai/a.pyd"],
    }


def test_istege_bagli_desen_iki_yonde_de_fark_SAYILMAZ(pyt):
    desen = ["P/tools/stm32prog/*"]
    assert pyt.karsilastir(["a"], ["a", "P/tools/stm32prog/bin/x.exe"], desen, []) == {"eksik": [], "fazla": []}
    assert pyt.karsilastir(["a", "P/tools/stm32prog/y"], ["a"], desen, []) == {"eksik": [], "fazla": []}


def test_model_tarifi_farklari_ADLANIR(pyt, taban):
    t = json.loads(json.dumps(taban))
    ilk = sorted(t["modeller"])[0]
    yol = t["modeller"][ilk].pop()
    t["modeller"]["eski_profil"] = ["ai_models/x.onnx"]
    gercek = pyt.model_tarifleri()
    gercek["yeni_profil"] = ["ai_models/y.onnx"]
    sorun = pyt.denetle(t, None, gercek)
    assert f"model '{ilk}': FAZLA {yol}" in sorun
    assert (
        "model paketi 'eski_profil' tarifte YOK (tabanda var)" in sorun
        and "model 'eski_profil': EKSIK ai_models/x.onnx" in sorun
    )
    assert "model paketi 'yeni_profil' tabanda YOK (tarifte yeni)" in sorun


def test_grupla_ac_GERI_DONUSUMLU(pyt):
    yollar = ["A/b/c/d.txt", "A/b/c/e/f.txt", "A/kok.txt", "tek.txt", "A/b/x.txt"]
    g = pyt.grupla(yollar)
    assert g == {"A/b/c": ["d.txt", "e/f.txt"], "A": ["kok.txt"], "": ["tek.txt"], "A/b": ["x.txt"]}
    assert pyt.ac(g) == sorted(yollar)


# ── komut satırı ────────────────────────────────────────────────────────────────────────────────────────────────────────────
def test_komut_satiri_denetle_guncelle_modeller(pyt, taban, tmp_path, capsys):
    kopya = tmp_path / "taban.json"
    kopya.write_text(json.dumps(taban, ensure_ascii=False), encoding="utf-8")
    d = _paket(tmp_path, taban, pyt)
    assert pyt.main(["denetle", "--paket-dizini", str(d), "--taban", str(kopya)]) == 0
    assert "BIREBIR: app" in capsys.readouterr().out
    assert pyt.main(["modeller", "--taban", str(kopya)]) == 0
    assert "BIREBIR: model paketi" in capsys.readouterr().out
    cok = [f"PEMF_Backend/_internal/yeni/{i}.py" for i in range(65)]
    d2 = _paket(tmp_path / "b", taban, pyt, deps_ek=cok)
    assert pyt.main(["denetle", "--paket-dizini", str(d2), "--taban", str(kopya)]) == 1
    out = capsys.readouterr().out
    assert "KIRMIZI: 65 fark" in out and "(+5)" in out and "EYLEM" in out and "guncelle" in out
    assert pyt.main(["guncelle", "--paket-dizini", str(d2), "--taban", str(kopya), "--kaynak", "test"]) == 0
    yeni = json.loads(kopya.read_text(encoding="utf-8"))
    assert yeni["kaynak"] == "test" and "PEMF_Backend/_internal/yeni" in yeni["katmanlar"]["deps"]
    assert (
        yeni["baslatici_sozlesmesi"] == taban["baslatici_sozlesmesi"] and yeni["izin_listesi"] == taban["izin_listesi"]
    )
    assert pyt.main(["denetle", "--paket-dizini", str(d2), "--taban", str(kopya)]) == 0
    capsys.readouterr()


def test_eksik_zip_ve_isaretsiz_kok_HATA(pyt, tmp_path):
    with pytest.raises(FileNotFoundError, match="make_base_zip"):
        pyt.katmanlari_oku(tmp_path)
    with pytest.raises(RuntimeError, match="depo kökü bulunamadı"):
        pyt._depo_koku(tmp_path)
    assert sys.modules  # içe aktarma yan etkisiz


def test_komut_satiri_AZ_fark_ve_dogrudan_kosu(pyt, taban, tmp_path, capsys, monkeypatch):
    import runpy

    kopya = tmp_path / "taban.json"
    kopya.write_text(json.dumps(taban, ensure_ascii=False), encoding="utf-8")
    d = _paket(tmp_path, taban, pyt, deps_ek=["PEMF_Backend/_internal/tek/x.py"])
    assert pyt.main(["denetle", "--paket-dizini", str(d), "--taban", str(kopya)]) == 1
    out = capsys.readouterr().out
    assert "KIRMIZI: 1 fark" in out and "(+" not in out
    monkeypatch.setattr(sys, "argv", ["paket_yol_tabani.py", "modeller", "--taban", str(kopya)])
    with pytest.raises(SystemExit) as cikis:
        runpy.run_path(str(ARAC), run_name="__main__")
    assert cikis.value.code == 0 and "BIREBIR" in capsys.readouterr().out


def test_KRITIK_icerik_OZETI_degisimi_fark_DEGIL_ama_yeni_ekran_FARK(pyt, taban, tmp_path):
    """Web paketinin dosya adları içerik özeti taşır (`index-<32 hex>.js`): her arayüz değişikliği adı değiştirir. Bu YOL değişimi
    sayılırsa kapı her yayında boşuna kırmızı olur ve taban körlemesine yenilenmeye alışılır. Özet normalleşir; ekran / varlık KALIR."""
    app = pyt.ac(taban["katmanlar"]["app"])
    eski = next(y for y in app if "/_expo/static/js/web/index-" in y)
    yeni_ad = pyt._ICERIK_OZETI.sub(lambda m: m.group(1) + "f" * 32, eski)
    assert yeni_ad != eski and pyt.ozetsiz(yeni_ad) == pyt.ozetsiz(eski)
    d = _paket(tmp_path, taban, pyt, app_cikar=[eski], app_ek=[yeni_ad])
    assert pyt.denetle(taban, pyt.katmanlari_oku(d), pyt.model_tarifleri()) == []
    ekran = "PEMF_Backend/_internal/frontend/dist/_expo/static/js/web/YeniEkran-" + "a" * 32 + ".js"
    d2 = _paket(tmp_path / "b", taban, pyt, app_ek=[ekran])
    assert pyt.denetle(taban, pyt.katmanlari_oku(d2), {**pyt.model_tarifleri()}) == ["app: FAZLA " + pyt.ozetsiz(ekran)]
    assert pyt.ozetsiz("a/close-icon.808e1b1b9b53114ec2838071a7e6daa7@2x.png") == "a/close-icon.<ozet>@2x.png"
    assert pyt.ozetsiz("a/torch_cpu.dll") == "a/torch_cpu.dll"


def test_KRITIK_istege_bagli_desenler_SABIT_ve_GEREKCELI(taban):
    """İsteğe bağlı desen fark yutar — listesi sessizce büyümesin: her desen gerekçeli ve küme birebir (eklemek bilinçli kararla)."""
    # C9: test girdisi klasörünün deseni kalktı — spec onu hiç sevk etmiyor (`paket_sozlesmesi.KORUMALI_SEVK_DISI`); pakete dönerse KIRMIZI
    assert taban["istege_bagli_desenler"] == ["PEMF_Backend/tools/stm32prog/*"]
    assert set(taban["istege_bagli_gerekce"]) == set(taban["istege_bagli_desenler"])
    assert all(len(g) > 40 for g in taban["istege_bagli_gerekce"].values())
    assert taban["izin_listesi"] == [], (
        "C9 ad değişimi tabana İŞLENDİ (`guncelle`) — kalıcı izin girdisi sonraki kaymayı yutar"
    )


def test_C1_REQUESTED_kurulum_isareti_SAYILMAZ_ama_dist_info_SAYILIR(pyt):
    """S-C1.4: `pip install --no-deps -r <kilit>` her pakete REQUESTED yazar (temiz-oda provası 61 fark) — fark değil; METADATA düşerse KIRMIZI."""
    eski = ["a/x-1.0.dist-info/METADATA", "a/y-2.0.dist-info/METADATA", "a/y-2.0.dist-info/REQUESTED"]
    yeni = ["a/x-1.0.dist-info/METADATA", "a/x-1.0.dist-info/REQUESTED", "a/y-2.0.dist-info/METADATA"]
    assert pyt.karsilastir(eski, yeni, [], []) == {"eksik": [], "fazla": []}
    assert pyt.karsilastir(eski, yeni[:1] + ["a/y-2.0.dist-info/REQUESTED"], [], []) == {
        "eksik": ["a/y-2.0.dist-info/METADATA"],
        "fazla": [],
    }
    assert pyt.karsilastir([], ["a/REQUESTED.txt", "a/x.dist-info/REQUESTED.bak"], [], [])["fazla"] == [
        "a/REQUESTED.txt",
        "a/x.dist-info/REQUESTED.bak",
    ]
