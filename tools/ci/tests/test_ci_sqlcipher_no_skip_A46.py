# -*- coding: utf-8 -*-
"""A-46 · D2.07 (B-3.47) — CI'DA sqlcipher3 ATLANAMAZ.

SAHİP KARARI A-46: "sqlcipher3 kurulamazsa CI KIRMIZI olur; şifreleme/kurtarma testleri sessizce atlanmaz."

ÖLÇÜLEN ARIZA (2026-10-06, 2-A). `.github/workflows/tests.yml`:
  · Linux işinde kurulum `pip install sqlcipher3-binary || pip install sqlcipher3 || echo "... duz-metin
    yoluyla kosulacak"` idi → kurulum düşse de iş sürüyordu.
  · Windows işinde sqlcipher3 HİÇ kurulmuyordu ("wheel yok" varsayımı; ürün Windows'ta sqlcipher3==0.6.2
    tekerleğiyle paketlenir — tools/python/pins/requirements.txt).
  · Şifreleme / göç / karantina kapılarının çoğu `importorskip("sqlcipher3")` / `skipif(... is None)` ile
    korunuyor → CI-Windows eşdeğerinde (sqlcipher3 içe aktarılamaz) bu kapılar ATLANIYOR ve iş YEŞİL bitiyordu.
    Örnek: karantina bütçesini 1 denemeye indiren mutant, dosyanın tamamı atlandığı için YEŞİLDİ.

BU DOSYA CI'I ÇALIŞTIRMAZ (A-43: hiçbir şey itilmez). İki şeyi kilitler:
  1. İş akışı TANIMI: backend işinde (YS1b · Y320: yalnız `windows-latest`) sqlcipher3 kurulur ve İÇE AKTARILARAK doğrulanır (düşüş yok);
     test adımı junit üretir; ardından `tools/ci/ci_sqlcipher_skip_gate.py` aynı dosyayla koşar.
  2. Sayaç betiğinin DAVRANIŞI: "sqlcipher" nedenli atlama (harf duyarsız) → 1; yoksa 0; junit yok/boş → 2.
"""

from __future__ import annotations

import importlib.util
import re
from pathlib import Path

import yaml

from pemf_testkit import kok

KOK = kok()
IS_AKISI = KOK / ".github" / "workflows" / "tests.yml"
BETIK = KOK / "tools" / "ci" / "ci_sqlcipher_skip_gate.py"

#: Kurulumu SESSİZCE yutan biçimler.
_DUSUSLER = (re.compile(r"\|\|\s*echo\b"), re.compile(r"\|\|\s*true\b"), re.compile(r"\|\|\s*exit\s+0\b"))
#: matrix `os` → `runner.os`
_ISLETIM = {"ubuntu-latest": "Linux", "windows-latest": "Windows"}


def _backend():
    """CH2 (istem 99): kurulum + test adımları parça işinde (`backend-parca`); atlama kapısı birleştirme işinde (`_birlestirme`)."""
    return yaml.safe_load(IS_AKISI.read_text(encoding="utf-8"))["jobs"]["backend-parca"]


def _birlestirme():
    return yaml.safe_load(IS_AKISI.read_text(encoding="utf-8"))["jobs"]["backend"]


#: CH2: parça testi adımı (tek satır)
_TEST = "python tools/ci/ci_limited_token.py pytest @ci_parca.txt"


def _kapsar(adim: dict, isletim: str) -> bool:
    """Adımın `if:` koşulu bu işletim sisteminde koşar mı? (Yalnız iş akışındaki basit biçimler.)"""
    kosul = str(adim.get("if", "")).strip()
    # YS1g: junit eseri adımı `if: always()` — her işletim sisteminde (kırmızıda da) koşar.
    if not kosul or kosul in ("always()", "${{ always() }}"):
        return True
    # CT2 c: kip / alan koşulları (`env.CI_KIP == 'tam'` …) işletim sisteminden BAĞIMSIZ — OS kısmı ayrıca değerlendirilir.
    # CH2: parça (`matrix.parca`), boş parça (`env.CI_PARCA_BOS`) ve önbellek isabeti (`steps.pyortam…`) koşulları da OS'tan bağımsız;
    # birleştirme işinin `${{ !cancelled() … }}` biçimi (iptal dışında her durumda — kırmızı parçada da) sarmalından çıkarılır.
    kosul = re.sub(r"^\$\{\{\s*(.*?)\s*\}\}$", r"\1", kosul)
    kosul = re.sub(
        r"\s*&&\s*(?:matrix\.parca\s*(?:==|!=)\s*0|env\.CI_PARCA_BOS\s*!=\s*'1'|steps\.pyortam\.outputs\.cache-hit\s*!=\s*'true')",
        "",
        kosul,
    )
    kosul = re.sub(r"\s*&&\s*env\.CI_(?:KIP|ALAN)\s*(?:==|!=)\s*'\w+'\s*$", "", kosul)
    if re.fullmatch(
        r"env\.CI_PARCA_BOS\s*!=\s*'1'(?:\s*&&\s*steps\.pyortam\.outputs\.cache-hit\s*!=\s*'true')?", kosul
    ):
        return True
    if kosul == "!cancelled()":
        return True
    if re.fullmatch(r"env\.CI_(?:KIP|ALAN)\s*(?:==|!=)\s*'\w+'", kosul):
        return True
    m = re.fullmatch(r"runner\.os\s*(==|!=)\s*'(\w+)'", kosul)
    assert m, f"tanınmayan adım koşulu (kapı genişletilmeli): {kosul!r}"
    return (m.group(2) == isletim) == (m.group(1) == "==")


def _isletimler() -> list[str]:
    os_listesi = _birlestirme()["strategy"]["matrix"]["os"]
    assert [_backend()["runs-on"]] == os_listesi, "parça ve birleştirme işleri aynı işletim sisteminde değil"
    return [_ISLETIM[o] for o in os_listesi]


def test_KRITIK_windows_isinde_sqlcipher3_KURULUR_ICE_AKTARILIR_dusus_YOK():
    """MUTASYON: Windows kurulum adımını silmek · kuruluma `|| echo …` düşüşü koymak · içe aktarma doğrulamasını silmek ·
    `continue-on-error: true` → KIRMIZI. (YS1b · Y320: Linux işi kalktı — matris yalnız `windows-latest`.)"""
    adimlar = _backend()["steps"]
    isletimler = _isletimler()
    assert set(isletimler) == {"Windows"}, f"backend matrisi yalnız windows-latest olmalı (Y320): {isletimler}"
    for isletim in isletimler:
        kurulum = [
            (i, a)
            for i, a in enumerate(adimlar)
            if _kapsar(a, isletim) and re.search(r"pip install[^\n]*\bsqlcipher3\b", str(a.get("run", "")))
        ]
        assert kurulum, f"{isletim} işinde sqlcipher3 KURULMUYOR -> şifreleme/göç/karantina kapıları CI'da atlanır"
        test_adimi = next(
            i for i, a in enumerate(adimlar) if _kapsar(a, isletim) and str(a.get("run", "")).startswith(_TEST)
        )
        # CH2 (önbellek): kurulum önbellek ISKASINDA koşar; İSABETTE de bağlayıcı test adımından ÖNCE, önbellek koşulsuz İÇE AKTARILIR.
        dogrula = [
            i
            for i, a in enumerate(adimlar)
            if "from sqlcipher3 import dbapi2" in str(a.get("run", ""))
            and "cache-hit" not in str(a.get("if", ""))
            and a.get("continue-on-error") is not True
        ]
        assert dogrula and min(dogrula) < test_adimi, (
            f"{isletim}: önbellekten gelen ortamda sqlcipher3 İÇE AKTARILARAK doğrulanmıyor"
        )
        for i, adim in kurulum:
            run = str(adim.get("run", ""))
            assert i < test_adimi, f"{isletim}: sqlcipher3 kurulumu test adımından SONRA"
            assert not any(d.search(run) for d in _DUSUSLER), (
                f"{isletim}: sqlcipher3 kurulumu SESSİZCE yutuluyor (A-46): {run!r}"
            )
            assert adim.get("continue-on-error") is not True, f"{isletim}: kurulum adımı continue-on-error"
            assert re.search(r"from sqlcipher3 import dbapi2|import sqlcipher3", run), (
                f"{isletim}: kurulum bağlayıcıyı İÇE AKTARARAK doğrulamıyor — pip 'başarılı' deyip bağlayıcı "
                f"yüklenemezse kapılar yine atlanır: {run!r}"
            )


def test_KRITIK_test_adimi_JUNIT_uretir_ve_atlama_kapisi_ARDINDAN_kosar():
    """MUTASYON: atlama kapısı adımını silmek · junit argümanını kaldırmak · kapıya başka dosya vermek → KIRMIZI."""
    adimlar = _backend()["steps"]
    for isletim in _isletimler():
        testler = [
            (i, a) for i, a in enumerate(adimlar) if _kapsar(a, isletim) and str(a.get("run", "")).startswith(_TEST)
        ]
        assert len(testler) == 1, f"{isletim}: tam olarak bir test adımı bekleniyordu, bulunan {len(testler)}"
        i_test, test = testler[0]
        m = re.search(
            r"--junitxml[= ]((?:\$\{\{[^}]*\}\}|\S)+)", str(test["run"])
        )  # CH2: `${{ matrix.parca }}` boşluk taşır
        assert m, f"{isletim}: test adımı junit ÜRETMİYOR -> atlama sayılamaz"
        # CH2: parça junit'i eser olur → birleştirme işi `parcalar/` altında birleştirir → kapı BİRLEŞİK junit'i okur
        parca_junit = m.group(1)
        assert any(
            str(a.get("uses", "")).startswith("actions/upload-artifact")
            and parca_junit in str((a.get("with") or {}).get("path", ""))
            for a in adimlar[i_test:]
        ), f"{isletim}: parça junit'i ({parca_junit}) eser olarak yüklenmiyor"
        b_adimlar = _birlestirme()["steps"]
        birlestir = [
            (i, a)
            for i, a in enumerate(b_adimlar)
            if "tools/ci/ci_junit_merge.py birlestir" in str(a.get("run", ""))
            and "parcalar/" + parca_junit.replace("${{ matrix.parca }}", "*") in str(a.get("run", ""))
        ]
        assert len(birlestir) == 1, f"{isletim}: parça junit'leri birleştirilmiyor"
        i_test, adimlar = birlestir[0][0], b_adimlar
        m = re.search(r"--cikti[= ](\S+)", str(birlestir[0][1]["run"]))
        assert m, "birleştirme çıktısı yok"
        junit = m.group(1)
        kapi = [
            (i, a)
            for i, a in enumerate(adimlar)
            if i > i_test
            and _kapsar(a, isletim)
            and re.search(r"tools/ci/ci_sqlcipher_skip_gate\.py\s+" + re.escape(junit) + r"\b", str(a.get("run", "")))
        ]
        assert kapi, f"{isletim}: test adımından SONRA '{junit}' ile sqlcipher atlama kapısı KOŞMUYOR"
        assert all(a.get("continue-on-error") is not True for _, a in kapi), (
            f"{isletim}: atlama kapısı continue-on-error"
        )


def _sqlcipher3_pini(yol: Path) -> str | None:
    m = re.search(r"^sqlcipher3==([0-9][0-9.]*)", yol.read_text(encoding="utf-8"), re.MULTILINE)
    return m.group(1) if m else None


def test_KRITIK_sqlcipher3_test_ortaminda_ve_CI_isinde_URETIM_SURUMUYLE_kurulur():
    """2-A inceleme (sahip isteği 2026-10-07): sqlcipher3 `tools/python/pins/requirements-test.txt`te YOKTU — yalnız o dosyayı kuran yerel
    ortamda şifreleme/göç/karantina/kurtarma kapıları sessizce atlanıyordu; CI'ın Linux kurulumu da sürümsüzdü
    (`sqlcipher3-binary || sqlcipher3`) → ürünün SQLCipher sürümünden farklı bir kitaplıkla koşabiliyordu.
    MUTASYON: test gereksiniminden pini silmek · Linux kurulumunu sürümsüz/başka paketle yapmak → KIRMIZI."""
    uretim = _sqlcipher3_pini(KOK / "tools/python/pins/requirements.txt")
    assert uretim, "tools/python/pins/requirements.txt'te sqlcipher3 SABİT sürümü yok -> kapı KÖR"
    assert _sqlcipher3_pini(KOK / "tools/python/pins/requirements-test.txt") == uretim, (
        f"tools/python/pins/requirements-test.txt sqlcipher3'ü üretim sürümüyle ({uretim}) KURMUYOR -> yerel koşu kapıları sessizce atlar"
    )
    adimlar = _backend()["steps"]
    for isletim in _isletimler():
        satirlar = [
            s
            for a in adimlar
            if _kapsar(a, isletim)
            for s in str(a.get("run", "")).splitlines()
            if re.search(r"pip install[^\n]*\bsqlcipher3", s)
        ]
        assert satirlar, f"{isletim}: sqlcipher3 kurulum satırı yok"
        for s in satirlar:
            paketler = re.findall(r"\bsqlcipher3(?:-binary)?(?:==[0-9][0-9.]*)?", re.sub(r"--only-binary\s+\S+", "", s))
            assert paketler and all(p == f"sqlcipher3=={uretim}" for p in paketler), (
                f"{isletim}: sqlcipher3 ÜRETİM SÜRÜMÜYLE ({uretim}) kurulmuyor: {s.strip()!r}"
            )


# ═══════════════════════════════════════════════════════════════════════════════════════
# SAYAÇ BETİĞİNİN DAVRANIŞI (alt süreç YOK — modül içe aktarılır, `main` çağrılır)
# ═══════════════════════════════════════════════════════════════════════════════════════


def _betik():
    spec = importlib.util.spec_from_file_location("ci_sqlcipher_atlama_kapisi_d207", BETIK)
    modul = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modul)
    return modul


def _junit(yol: Path, durumlar: list[tuple[str, str | None]]) -> Path:
    """durumlar: (test adı, atlama nedeni ya da None=geçti)."""
    parcalar = ['<?xml version="1.0" encoding="utf-8"?><testsuites><testsuite name="pytest">']
    for ad, neden in durumlar:
        if neden is None:
            parcalar.append(f'<testcase classname="tests.t" name="{ad}" time="0.1"/>')
        else:
            parcalar.append(
                f'<testcase classname="tests.t" name="{ad}" time="0"><skipped type="pytest.skip" '
                f'message="{neden}">t.py:1: {neden}</skipped></testcase>'
            )
    parcalar.append("</testsuite></testsuites>")
    yol.write_text("".join(parcalar), encoding="utf-8")
    return yol


def test_KRITIK_sqlcipher_nedenli_ATLAMA_varsa_kapi_KIRMIZI(tmp_path, capsys):
    """MUTASYON: harf duyarlı arama (`neden.lower()` kaldırılır) · her zaman 0 dönmek → KIRMIZI."""
    b = _betik()
    kucuk = _junit(tmp_path / "a.xml", [("t1", None), ("t2", "sqlcipher3 yok — gercek baglayici kolu")])
    buyuk = _junit(tmp_path / "b.xml", [("t1", None), ("t2", "SQLCipher binding YOK")])
    assert b.main([str(kucuk)]) == 1, "sqlcipher3 nedenli atlama SAYILMADI -> CI yine YEŞİL biter"
    assert b.main([str(buyuk)]) == 1, "büyük harfli 'SQLCipher' nedeni SAYILMADI (harf duyarsız olmalı)"
    assert "KIRMIZI" in capsys.readouterr().out


def test_KARSIT_ilgisiz_atlamalar_kapiyi_DUSURMEZ(tmp_path):
    """Kapı "her atlama kırmızı"ya kaymasın: model ağırlığı / test girdisi atlamaları CI'da beklenir."""
    b = _betik()
    xml = _junit(tmp_path / "c.xml", [("t1", None), ("t2", "petri test girdisi yok"), ("t3", "torch yok (CI)")])
    assert b.main([str(xml)]) == 0


def test_KRITIK_junit_YOK_ya_da_BOS_ise_kapi_KOR_sayilir(tmp_path):
    """Test adımı koşmadıysa (junit yok/boş/bozuk) kapı 'tamam' DEMEZ (çıkış 2). MUTASYON: boş kontrolü silmek → KIRMIZI."""
    b = _betik()
    assert b.main([str(tmp_path / "olmayan.xml")]) == 2
    assert b.main([str(_junit(tmp_path / "bos.xml", []))]) == 2
    (tmp_path / "bozuk.xml").write_text("<testsuites><testsuite", encoding="utf-8")
    assert b.main([str(tmp_path / "bozuk.xml")]) == 2
