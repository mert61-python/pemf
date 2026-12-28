# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DC-10 (istem 143 · INC-C-36 / G5b8-PUI-3): kaldırma sorusunun «Ayrıntı»sı Masaüstü'ndeki eski seans CSV'lerini ve yedekleri de söyler.

Kaynak backend'dir: `session_field_log.masaustu_dizini` (Y331'den önce seans CSV'leri tek tek oraya yazılırdı, `.pemfbak` yedeği bugün de oraya
yazılır; Masaüstü yoksa ortak Masaüstü). Başlatıcı aynı yerlere bakar (`install.rs dis_kayit_yerleri_with`; davranışı Rust testinde). Burası iki
tarafın AYNI klasörlere ve AYNI dosya adına baktığını kilitler: biri değişirse kırılır. Gerçek ev klasörü KULLANILMAZ.
"""

import json
import re
from pathlib import Path

import pytest
from pemf_backend.session import session_field_log as records

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit import launcher_order_rig as d

KOK = kok()
_INSTALL = (KOK / "launcher/core/src/install.rs").read_text(encoding="utf-8")
_needs_node = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")


def _ui(lang: str) -> dict:
    return json.loads((KOK / "launcher" / "i18n" / f"{lang}.json").read_text(encoding="utf-8"))["ui"]


def _launcher_desktops() -> list[tuple[str, ...]]:
    line = re.search(r"^pub const MASAUSTU_ALT: .*? = \[(.*)\];$", _INSTALL, re.M)
    assert line, "VAKUM: install.rs MASAUSTU_ALT bulunamadı"
    return [tuple(re.findall(r'"([^"]+)"', part)) for part in re.findall(r"&\[([^\]]*)\]", line.group(1))]


def test_KRITIK_DC10_baslatici_backendin_MASAUSTU_adaylarina_AYNI_sirayla_bakar(tmp_path, monkeypatch):
    """Backend'in gerçekten seçtiği klasör: adaylar tek tek yaratılır, her seferinde bir önceki silinir."""
    real = getattr(records, "_orijinal_masaustu_dizini", records.masaustu_dizini)
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    monkeypatch.setenv("HOME", str(tmp_path))
    wanted = _launcher_desktops()
    assert len(wanted) == 3, wanted
    folders = [tmp_path.joinpath(*parts) for parts in wanted]
    for f in folders:
        f.mkdir(parents=True)
    for f in folders:
        assert real()[0] == f, f"backend {real()[0]} ≠ başlatıcı sırası {f}"
        f.rmdir()
    assert real()[0] == Path.cwd(), "backend'de başlatıcının bilmediği bir Masaüstü adayı daha var"


def test_KRITIK_DC10_dosya_adlari_backendle_AYNI():
    prefix = re.search(r'^pub const MASAUSTU_CSV_ON: &str = "([^"]+)";$', _INSTALL, re.M).group(1)
    ext = re.search(r'^pub const YEDEK_UZANTISI: &str = "([^"]+)";$', _INSTALL, re.M).group(1)
    source = Path(records.__file__).read_text(encoding="utf-8")
    names = re.findall(r'\bad = f?"([^"]+)".*\.csv"', source)
    assert names == [prefix], f"seans CSV adı değişti: {names} ↔ {prefix}"
    api = (KOK / "backend/server/src/pemf_backend/main").parent
    writers = [p for p in api.rglob("*.py") if "_yedegi_masaustune_yaz(blob" in p.read_text(encoding="utf-8")]
    assert writers, "VAKUM: Masaüstü yedeğini yazan modül bulunamadı"
    assert any(ext in p.read_text(encoding="utf-8") and '"PUBLIC"' in p.read_text(encoding="utf-8") for p in writers), (
        ext
    )
    assert 'getenv("PUBLIC")' in _INSTALL, "ortak Masaüstü taranmıyor"


@_needs_node
@pytest.mark.parametrize("lang", ["tr", "en"])
def test_KRITIK_DC10_AYRINTI_masaustundeki_kayitlari_kendi_adiyla_listeler(tmp_path, lang):
    h = d.ham()
    start = h.index("const uninMetni = (k) =>")
    out = d.kos(
        r"""
  const base = { konum: "C:\\ProgramData\\PEMF_System\\PEMF_GUI", diger: [] };
  OUT.found = uninMetni({ ...base, dis: [{ tur: "masaustu_csv", yol: "C:\\Users\\ş\\Desktop" }, { tur: "masaustu_yedek", yol: "C:\\Users\\Public\\Desktop" }] });
""",
        [d.satir(h, "const tf = (k, p) =>"), h[start : h.index("});", start) + 3]],
        tmp_path,
        dil=lang,
        ad="dc10",
    )
    x = _ui(lang)
    assert out["found"].split("\n")[-2:] == [
        x["uninDisMasaustuCsv"].replace("{{yol}}", "C:\\Users\\ş\\Desktop"),
        x["uninDisMasaustuYedek"].replace("{{yol}}", "C:\\Users\\Public\\Desktop"),
    ], out
    desktop = {"tr": "Masaüstü", "en": "Desktop"}[lang]
    for key in ("uninDisYok", "uninDisBilinmiyor", "uninDisMasaustuCsv", "uninDisMasaustuYedek"):
        assert desktop in x[key], f"DC-10: {key} Masaüstü'nü anmıyor: {x[key]!r}"


@pytest.mark.parametrize(
    ("lang", "warning"),
    [
        ("tr", "bu klasörü başka bir PEMF bilgisayarı da kullanıyorsa SİLMEYİN"),
        ("en", "do NOT delete them if another PEMF computer also uses this folder"),
    ],
)
def test_KRITIK_DC09_paylasilan_yedek_klasoru_icin_SILMEYIN_der(lang, warning):
    line = _ui(lang)["uninDisYedek"]
    assert warning in line, line
    first_delete = {"tr": "yalnız içindeki PEMF yedek dosyalarını", "en": "only the PEMF backup files in it"}[lang]
    assert line.index(warning) < line.index(first_delete), f"uyarı silme bilgisinden SONRA: {line!r}"
