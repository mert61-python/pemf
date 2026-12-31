# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""K7 (2.4.2 incelemesi, "Araç / süreç": başlatıcı kartının uygulama notu) — manifest kökü `notes` / `notes_en` 2.4.2'de ELLE (betikle) yazıldı;
tam `app.<sürüm>` notu KULLANILAMAZ: 880 × 600 başlatıcı penceresinde onay kartının "Güncelle" / "Şimdi değil" düğmelerini alt çubuğun arkasına
itti (`DENETIM\\ZINCIR\\R242\\kayit\\r4\\not\\` · `C_sonda` ölçümü: kısa not → düğme alt kenarı 545 px, tam not EN → 576 px > alt çubuk).

SÖZLEŞME: `docs/release_notes.json` `app.<sürüm>.kart` / `kart_en` = kartın KISA notu (TEK KAYNAK); `tools/release/release_notes.py uygulama <manifest>`
manifest kökünü YALNIZ ondan yazar — kısa not yoksa ya da karta sığmazsa HİÇBİR ŞEY yazmaz (tam nota DÜŞMEZ). Sığma kapısı: aynı sürümün
başlatıcı notu + uygulama kısa notu (kartta alt alta) karakter bütçesi — 2.4.2'nin ÖLÇÜLEN sığan notlarıyla ayarlı; kesin ölçüm başsız tarayıcıda
(R3, GERÇEK EKRAN).
"""

from __future__ import annotations

import importlib
import json
import subprocess
from pathlib import Path

import pytest

import pemf_testkit

KOK = pemf_testkit.kok()
sn = importlib.import_module("release_notes")

#: Yayınlanmış 2.4.2'nin commit'i (`release(2.4.2): R4b paketleri — manifest + … güncelleme kartı notu YEREL`) — `yayin/2.4.3`'ün atası; CI
#: backend işleri tam geçmişle çeker (tests.yml `fetch-depth: 0`). INC-C-24 (R4a-2 R4a2-TD-1): karşılaştırma çalışma ağacındaki manifestle
#: değil BURADAN — R3 manifesti 2.4.3 yazınca test atlıyordu (defterde olmayan D sınıfı atlama → CT1 c atlanan defteri KIRMIZI).
YAYIN_242 = "80206ea26b13a64f95d8d278f2ab5de0a0cb35cb"


def _yayindaki_242_manifesti() -> dict:
    r = subprocess.run(
        ["git", "-C", str(KOK), "show", f"{YAYIN_242}:pemf-app-packages/manifest.json"],
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    # Atlama YOK (D sınıfı deftere giremez): geçmişsiz klonda bu test KIRMIZI olur, nedenini söyler.
    assert r.returncode == 0, (
        f"2.4.2 yayın manifesti git'ten okunamadı ({YAYIN_242[:8]}; sığ klon mu?): {r.stderr.strip()[:200]}"
    )
    return json.loads(r.stdout)


def _surumler() -> dict[str, str]:
    v = json.loads((KOK / "tools" / "version" / "versions.json").read_text(encoding="utf-8"))
    return {"app": v["backend"], "launcher": v["launcher"]}


def _defter(tmp_path: Path, app: dict, launcher: dict | None = None) -> Path:
    yol = tmp_path / "release_notes.json"
    yol.write_text(
        json.dumps(
            {"app": {"9.9.9": app}, "launcher": {"9.9.9": launcher or {"notes": "b", "notes_en": "l"}}, "mobile": {}}
        ),
        encoding="utf-8",
    )
    return yol


def _manifest(tmp_path: Path) -> Path:
    m = tmp_path / "manifest.json"
    m.write_text(
        json.dumps({"version": "9.9.9", "launcher": {"version": "9.9.9"}, "notes": "ESKİ"}, ensure_ascii=False),
        encoding="utf-8",
    )
    return m


_TAM = {"notes": "T" * 958, "notes_en": "E" * 1107}


def test_KRITIK_K7_uygulama_komutu_KOKU_KISA_nottan_yazar_TAM_notu_KULLANMAZ(tmp_path):
    defter = _defter(tmp_path, dict(_TAM, kart="kısa tr", kart_en="short en"))
    m = _manifest(tmp_path)
    assert sn.uygulama_notlarini_yaz(m, defter) == "9.9.9"
    yaz = json.loads(m.read_text(encoding="utf-8"))
    assert (yaz["notes"], yaz["notes_en"]) == ("kısa tr", "short en"), yaz
    assert yaz["launcher"] == {"version": "9.9.9"}, "başlatıcı bloğuna dokunuldu"
    assert m.read_text(encoding="utf-8").endswith("}\n") and "kısa tr" in m.read_text(encoding="utf-8"), (
        "make_manifest biçimi"
    )


@pytest.mark.parametrize(("eksik", "bos"), [("kart", None), ("kart_en", None), ("kart", "  "), ("kart_en", "")])
def test_KRITIK_K7_kisa_not_YOKSA_tam_nota_DUSMEZ_manifest_DEGISMEZ(tmp_path, eksik, bos):
    kayit = dict(_TAM, kart="kısa tr", kart_en="short en")
    if bos is None:
        del kayit[eksik]  # alan hiç yok (en sık hâl: yeni sürüme kısa not yazılmamış)
    else:
        kayit[eksik] = bos
    defter = _defter(tmp_path, kayit)
    m = _manifest(tmp_path)
    once = m.read_bytes()
    with pytest.raises(sn.NotYok, match=f"kısa kart notu eksik: {eksik}"):
        sn.uygulama_notlarini_yaz(m, defter)
    assert m.read_bytes() == once
    with pytest.raises(sn.NotYok, match="tam not karta SIĞMAZ"):
        sn.kart_notlari_oku("9.9.9", defter)  # tam `notes` dolu olsa da kısa not yerine GEÇMEZ


def test_KRITIK_K7_karta_SIGMAYAN_kisa_not_YAZILMAZ(tmp_path):
    """Kısa not tek başına ya da başlatıcı notuyla birlikte bütçeyi aşarsa yazılmaz (onay düğmeleri alt çubuğun arkasına itilirdi)."""
    uzun = dict(_TAM, kart="k" * (sn.KART_AZAMI + 1), kart_en="short")
    m = _manifest(tmp_path)
    once = m.read_bytes()
    with pytest.raises(sn.NotYok, match="sığmaz"):
        sn.uygulama_notlarini_yaz(m, _defter(tmp_path, uzun))
    toplam = dict(_TAM, kart="k" * 200, kart_en="s")
    bas = {"notes": "b" * (sn.KART_TOPLAM_AZAMI - 199), "notes_en": "l"}
    with pytest.raises(sn.NotYok, match="sığmaz"):
        sn.uygulama_notlarini_yaz(m, _defter(tmp_path, toplam, bas))
    assert m.read_bytes() == once


def test_K7_sigma_butcesi_2_4_2_OLCUMUYLE_ayarli():
    """2.4.2'de kartta ÖLÇÜLEN (880 × 600, başsız Edge) sığan kısa notlar bütçeye girer; sığmadığı ölçülen TAM not girmez."""
    for dil, (bas, kok) in {"tr": (105, 286), "en": (163, 279)}.items():
        assert bas + kok <= sn.KART_TOPLAM_AZAMI and kok <= sn.KART_AZAMI, dil
    assert 958 > sn.KART_AZAMI and 1107 > sn.KART_AZAMI
    # Ölçülen sığan en uzun toplam EN 442 (düğme alt kenarı 545 px; alt çubuğa ~12 px — bir satırdan AZ): bütçe onun ancak yarım satır üstü.
    assert 442 <= sn.KART_TOPLAM_AZAMI <= 442 + 40, sn.KART_TOPLAM_AZAMI


def test_KRITIK_K7_GUNCEL_uygulama_surumunun_kart_notu_var_ve_SIGAR():
    """`versions.json`'daki uygulama sürümünün kısa notu (TR + EN) var ve aynı sürümün başlatıcı notuyla karta sığar (R3 yeni sürümde unutamaz)."""
    s = _surumler()
    assert s["app"] == s["launcher"], "bu kapı aynı sürümlü yayını varsayar"
    notlar = sn.kart_notlari_oku(s["app"])
    assert notlar["notes"] and notlar["notes_en"], notlar
    assert sn.kart_sigmazliklari(s["app"]) == []


def test_K7_2_4_2_kisa_notu_YAYINDAKI_manifest_kokuyle_BIREBIR():
    """2.4.2 kök notu elle (betikle) yazılmıştı; defterdeki kısa not YAYINLANAN manifestle (git, 2.4.2 commit'i) bayt bayt aynı (taşınan
    metin). Çalışma ağacındaki manifest hangi sürümde olursa olsun ölçer (R3 2.4.3 manifestini yazınca da)."""
    m = _yayindaki_242_manifesti()
    assert m["version"] == "2.4.2", m.get("version")
    assert sn.kart_notlari_oku("2.4.2") == {"notes": m["notes"], "notes_en": m["notes_en"]}


def test_K7_komut_satiri_uygulama(tmp_path, capsys):
    """Gerçek defterle: 2.4.2 manifestine kısa not yazılır (çıkış 0); notu olmayan sürümde çıkış 1 + neden, manifest değişmez."""
    m = tmp_path / "manifest.json"
    m.write_text(json.dumps({"version": "2.4.2", "launcher": {"version": "2.4.2"}}), encoding="utf-8")
    assert sn.main(["uygulama", str(m)]) == 0
    assert "uygulama 2.4.2" in capsys.readouterr().out
    assert json.loads(m.read_text(encoding="utf-8"))["notes"] == sn.kart_notlari_oku("2.4.2")["notes"]
    m.write_text(json.dumps({"version": "0.0.1"}), encoding="utf-8")
    once = m.read_bytes()
    assert sn.main(["uygulama", str(m)]) == 1
    assert "0.0.1" in capsys.readouterr().err and m.read_bytes() == once
    m.write_text(json.dumps({"launcher": {}}), encoding="utf-8")
    assert sn.main(["uygulama", str(m)]) == 1
    assert "version yok" in capsys.readouterr().err


def test_K7_kart_notu_olmayan_surum_ve_bilinmeyen_surum(tmp_path):
    defter = _defter(tmp_path, dict(_TAM, kart="a", kart_en="b"))
    with pytest.raises(sn.NotYok):
        sn.kart_notlari_oku("1.0.0", defter)
    assert sn.kart_sigmazliklari("9.9.9", defter) == []
    yalniz_app = tmp_path / "yalniz.json"
    yalniz_app.write_text(json.dumps({"app": {"9.9.9": dict(_TAM, kart="a", kart_en="b")}}), encoding="utf-8")
    assert sn.kart_sigmazliklari("9.9.9", yalniz_app) == [], "başlatıcı notu olmayan sürümde yalnız kısa not ölçülür"


# ── Kart sığması GEÇ GELEN VERİ kolu (başsız Edge 880 × 600 ölçümü, R243 G3) ──────────────────────────────────────────────────────────
# Onay kartı açılınca BİR KEZ görünür alana kaydırılıyordu; depolama satırı (boyut hesabı saniyeler sürer) ya da yedek kartı sonra kartın
# ÜSTÜNE eklenince kart ~23 px aşağı itiliyor, "Güncelle"nin altı alt çubuğun arkasında kalıyordu — NOT UZUNLUĞUNDAN BAĞIMSIZ (notsuz kartta
# da düğme alt kenarı 567 px > 557). Düzeltmeyle 544–545 px. Sıra testi: GERÇEK depolamaCiz / yedekSorusuCiz / eylemKartiGorunsun.
from pemf_testkit import cross as capraz  # noqa: E402
from pemf_testkit import launcher_order_rig as d  # noqa: E402

_node_gerek = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")


def _kart_parcalari() -> list[str]:
    h = d.ham()
    p = [d.satir(h, s) for s in ("const tf = (k, p) =>", "const fmtBytes = (n) =>", "let depolamaSon = null;")]
    p.append(d.satir(h, "let yedekIlkSoru = false, yedekSorusuErtelendi = false, yedekSorusuSon = null;"))
    p += [
        d.fonksiyon(h, i) for i in ("function depolamaCiz()", "function onbellekEngeli()", "function yedekSorusuCiz()")
    ]
    p.append(d.varsa_islev(h, "function eylemKartiGorunsun()"))
    return p


_KART_KUR = r"""
const box = $("notice"); box.hidden = false; box.textContent = "";
function eylemKarti(id) { const e = document.createElement("div"); e.className = "bgact"; const b = document.createElement("button"); b.id = id;
  e.appendChild(b); box.appendChild(e); }
const GB = 1073741824; manifestRaw = '{"m":1}';
"""


@_node_gerek
@pytest.mark.parametrize("kart", ["onay-evet", "bg-pause"])
def test_KRITIK_K7_GEC_gelen_depolama_satiri_ve_yedek_karti_EYLEM_kartini_gorunur_alanda_tutar(tmp_path, kart):
    out = d.kos(
        _KART_KUR
        + f"""
  eylemKarti("{kart}"); globalThis.KAYDIRILAN = [];
  depolamaSon = {{ uygulama: GB, modeller: GB, onbellek: 5 * GB, silinebilir: 3 * GB }}; depolamaCiz(); OUT.satir = globalThis.KAYDIRILAN.slice();
  globalThis.KAYDIRILAN = []; yedekSorusuSon = {{ ilk: true }}; yedekSorusuCiz(); OUT.yedek = globalThis.KAYDIRILAN.slice();
""",
        _kart_parcalari(),
        tmp_path,
        ad="k7kart",
    )
    assert out["satir"] == [["notice", "nearest"]], f"geç gelen depolama satırı kartı alt çubuğun arkasına itti: {out}"
    assert out["yedek"] == [["notice", "nearest"]], out


@_node_gerek
def test_K7_eylem_karti_YOKKEN_ya_da_kutu_GIZLIYKEN_kaydirmaz(tmp_path):
    """Yalnız bilgi notu (düğmesiz) ya da gizli kutu: Hazır ekranı yeniden çizilince sayfa KAYDIRILMAZ (kullanıcının yeri bozulmaz)."""
    out = d.kos(
        _KART_KUR
        + """
  const p = document.createElement("div"); p.textContent = "bilgi"; box.appendChild(p); globalThis.KAYDIRILAN = [];
  depolamaSon = { uygulama: GB, modeller: GB, onbellek: 5 * GB }; depolamaCiz(); OUT.bilgi = globalThis.KAYDIRILAN.slice();
  eylemKarti("onay-evet"); box.hidden = true; depolamaCiz(); OUT.gizli = globalThis.KAYDIRILAN.slice();
""",
        _kart_parcalari(),
        tmp_path,
        ad="k7kart2",
    )
    assert out["bilgi"] == [] and out["gizli"] == [], out


@_node_gerek
@pytest.mark.parametrize("ekran", ["s-select", "s-install", "s-login"])
def test_KRITIK_INC_C10_eylem_karti_kaydirmasi_YALNIZ_hazir_ekraninda(tmp_path, ekran):
    """INC-C-10 (R243 erken inceleme C-G3-5 test + P3, DÜŞÜK): `#notice` bütün ekranların dışında; K7'nin kaydırması ekran denetimi
    yapmıyordu → "Profilleri değiştir" ekranında kart listesini okurken dil değişimi / geç gelen boyut hesabı / 6 saatlik tur
    (depolamaCiz) sayfayı alttaki onay / indirme kartına kaydırıyor, kullanıcının yeri kayboluyordu. Artık yalnız Hazır ekranında."""
    out = d.kos(
        _KART_KUR
        + f"""
  eylemKarti("onay-evet"); EKRAN = "{ekran}"; globalThis.KAYDIRILAN = [];
  depolamaSon = {{ uygulama: GB, modeller: GB, onbellek: 5 * GB, silinebilir: 3 * GB }}; depolamaCiz();
  yedekSorusuSon = {{ ilk: true }}; yedekSorusuCiz(); OUT.baska = globalThis.KAYDIRILAN.slice();
  EKRAN = "s-ready"; globalThis.KAYDIRILAN = []; depolamaCiz(); OUT.hazir = globalThis.KAYDIRILAN.slice();
""",
        _kart_parcalari(),
        tmp_path,
        ad="inc10",
    )
    assert out["baska"] == [], f"INC-C-10: {ekran} ekranında sayfa karta kaydırıldı (kullanıcının yeri kayboldu): {out}"
    assert out["hazir"] == [["notice", "nearest"]], out
