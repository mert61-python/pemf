# -*- coding: utf-8 -*-
"""D5-F · ATLAYAN KAPI ZORUNLU KİPTE DÜŞMELİ — eser yokluğuna bağlı HAM atlama meta kapısı (AST, 2026-10-27).

🔴 ÖLÇÜLEN DURUM (K5-F envanteri, HEAD 7f8f57c9): `tests/` içinde 481 atlama yeri; eser yokluğuna bağlı olanların çoğu (dosya / dizin
`.exists()`, `shutil.which`, `find_spec`, `importorskip`, ürünün model çözücüsü) `capraz` kanalının DIŞINDAYDI. Yayın öncesi süit
(`tools/release/prerelease_suite.ps1`) `PEMF_CAPRAZ_KAYNAK_ZORUNLU=1` + `PEMF_GOLDEN_REQUIRED=1` ile koşar; bu bayraklar düz `skipif` /
`pytest.skip` / `importorskip`i GÖREMEZ → eser eksik makinede kapılar sessizce atlanır, süit YEŞİL biter (ölçüldü: ör. `frontend/ui/src`
gizli + ZORUNLU=1 → 54 skipped, varsayılanla birebir). D4.04 / D4.09 / D5.48 tek tek dönüştürmüştü; bu kapı SINIFI kilitler.

KAPI: test kodunun tamamı (`suit_agaci`) AST ile taranır. "Ham eser atlaması" = (a) `skipif(<koşul>)` ya da gövde / fikstür içi `pytest.skip`
(koşul = onu saran `if` testleri) ve koşul — modül düzeyi / aynı işlevdeki atamalar ve modül düzeyi işlevler BİR düzey açılarak —
bir eser sorgusu içerir (`.exists()` / `.is_file()` / `.is_dir()` / `.glob()`, `os.path.isfile|isdir`, `shutil.which`, `find_spec`,
`find_installed_model`, `eser_var_mi`) ya da `except ImportError` içinde atlar; (b) her `pytest.importorskip`.
TUR 2 (çürütücü bulguları, 2026-10-27): `try` gövdesinde içe aktarma varken `except Exception` / `BaseException` / çıplak
`except` içindeki atlama da `except ImportError` gibi HAM; aynı yolda ÖNCEKİ bir `if <eser sorgusu>: return` (döngü içinde de)
ardından gelen KOŞULSUZ atlama HAM (erken dönüş: atlamaya yalnız eser YOKKEN ulaşılır); test parametresi
`@pytest.mark.parametrize` değerlerine açılır (`pytest.param(shutil.which("pwsh"))` → `if kabuk is None: pytest.skip`).
BAĞLI sayılır (ham DEĞİL) — adın VARLIĞI değil YAPI: `skipif` koşulu ZORUNLU doğruyken YAPISAL olarak yanlıştır
(`(…) and not <zorunlu>`, `not (<zorunlu> or …)`; `<zorunlu>` = `capraz.ZORUNLU`, `golden.artifact.zorunlu_mu()` …); `pytest.skip`i
saran bir `if` gövdesinde o yapıdadır ya da `if <zorunlu>:` dalının `else`indedir; aynı yolda ÖNCEKİ bir kardeş
`if <zorunlu>: pytest.fail(...)` (koşul ZORUNLU'da yapısal doğru, gövde koşulsuz düşürür) vardır; ya da atlama nedeni `sqlcipher`
taşır (A-46 yerel kapısı o atlamayı HER koşuda kırmızı yapar). KARŞIT: `skipif((X is None) and capraz.ZORUNLU)` (ters yön) ve
`if not ZORUNLU: pytest.fail` (ters dal) HAM.
TUR 3 (çürütücü 2 bulguları c2 · c2b · c4b · c8 · c9 · c11 · c12, 2026-10-27): `<zorunlu>` adın DESENİYLE değil TANIMIYLA bağlıdır —
dosyada bağlanan ad (atama / `def` / parametre / döngü hedefi …) yalnız HER tanımı ZORUNLU'da yapısal doğruysa, test yardımcısından
içe aktarılan ad oradaki tanımıyla; satır içi ortam denetimi yalnız `os.environ.get` / `os.getenv` + TAM ad listesi
(`PEMF_CAPRAZ_KAYNAK_ZORUNLU`, `PEMF_GOLDEN_REQUIRED`) ile. Geniş `except`te `try` gövdesindeki işlev çağrısı (aynı modül / `self.` /
test yardımcısı) 3 düzeye kadar açılır ve gövdesinde içe aktarma varsa içe aktarmadır; `except FileNotFoundError` (ikili / dosya yok)
ImportError gibi HAM. Atlama eşdeğerleri de atlamadır: `pytest.skip.Exception` / `pytest.xfail` / `unittest.SkipTest` / `Skipped` /
`self.skipTest` / `pytest.exit` (çağrı ya da çağrısız `raise`), koşullu `pytest.mark.skip`, `pytest.mark.xfail(<koşul>)`,
`skipif(condition=…)` ve ikinci konumsal koşul. Saran koşul varken de erken dönüş koşulları eklenir; saran koşul `if` dışında
`A and skip()` / `A or skip()` kısa devresi, koşullu ifade, `while` ve `for … else` (break koşulları) da sayılır. Atlama istisnası
yükselten `raise` (ve atlamayı yakalayan bloktaki çıplak `raise`) `if <zorunlu>:` dalını düşüren SAYMAZ.
TUR 3b (çürütücü 3 bulguları m1a · m1b · m2b · m3a · m3b, 2026-10-27): çağrılan ad bir düzey takma addan çözülür (`from pytest
import skip as _gec`, `_atla = pytest.skip`, `from unittest import SkipTest as _ST`); pytest işaretinin DİZE koşulu
(`skipif("PWSH is None")` — pytest onu modül globals'ıyla değerlendirir) ifadeye çevrilip aynı kurallarla taranır (unittest
biçimi değerlendirmez — dize hep doğru); geniş `except`te `try` gövdesindeki öznitelik çağrısının tabanı içe aktarılmış modül
DEĞİLSE (`_Y.al()`, `_Y().al()`, `self.f()`) yerel tanım `attr` adıyla açılır. AYRI KRİTİK kapı: ZORUNLU durumuna YAZIM
(`capraz.ZORUNLU = …`, `setattr(…, "ZORUNLU")`, `os.environ["PEMF_GOLDEN_REQUIRED"] = …` — anahtar sabite bağlı ad da —, `pop` /
`setdefault` / `update` / `clear` / `putenv`, `setenv` / `delenv` / `setitem(os.environ, …)`, `patch.dict(os.environ…)`) yalnız
`test_*` işlevinde `monkeypatch.` ile serbest: modül düzeyi (içe aktarmada koşar), fikstür ya da yardımcı işlevdeki yazım META'nın
bağlı saydığı `capraz.ZORUNLU` / satır içi ortam denetimini ZORUNLU kipte boşa çıkarır.
Ham atlama yalnız GEREKÇELİ izin listesindeki dosyada ve listedeki SAYIDA olabilir (cırcır: sayı düşerse liste de düşürülmeli —
bayat liste de KIRMIZI). Doğru yol: `capraz.atla_yoksa(yol, izlenen=…)`, `capraz.atla(sebep)`, `capraz.paket_yoksa_atla(ad)`.

Bilinen sınır (bilinçli): adlar en çok 3 düzey açılır ve başka modülden gelen adlar yalnız `pemf_testkit` / `golden` modüllerinden çözülür;
atlamayı SARMAYAN `continue` (döngüde sessiz geçiş, atlama yok) bu kapının değil dosyanın KARŞIT kolunun işidir
(`test_stm_coil_count_one_source.py`). Fikstür `params=` / `request.param` dolaylaması çözülmez. Yardımcı modülün DIŞINDAN
gelen (3. taraf / ürün) `zorunlu` adı desenle kabul edilir; `except OSError` / `PermissionError` (izin / platform yeteneği) eser
yokluğu SAYILMAZ (tek canlı örnek symlink izni — platform). Takma ad yalnız bir düzey çözülür; `getattr(pytest, "skip")`,
`vars(capraz)[…]` / `globals()` / `sys.modules` ile dolaylı atlama ya da durum yazımı taranmaz.
"""

from __future__ import annotations

import ast
from collections import Counter

import pytest

from pemf_testkit import kok, suit_agaci
from pemf_testkit.shared.skip_fails_required_mode_D5 import (
    _BAGLI_AD,
    _ZORUNLU_ORTAM,
    GOLDEN_KOKU,
    Atlama,
    _cagri_adi,
    _Modul,
    _sabit_dizge,
    tara,
)

KOK = kok()


def tara_hepsi() -> list[Atlama]:
    tum = []
    for yol in suit_agaci():
        gorece = yol.relative_to(KOK).as_posix()
        tum += tara(yol.read_text(encoding="utf-8"), gorece)
    return tum


# ═══ GEREKÇELİ İZİN LİSTESİ (cırcır) ═════════════════════════════════════════════════════════════════════════════════
#: Etiketler — gerekçe bunlardan biriyle BAŞLAR ve etiket sonrası en az 30 karakter neden taşır.
ETIKETLER = ("ARAC:", "PAKET:", "PLATFORM:", "TASARIM:", "DIS-KAYNAK:", "ORTAM:", "SEMA:", "BEKLEYEN YAMA:")
#: dosya → (ham atlama SAYISI, gerekçe). `None` sayı YALNIZ "BEKLEYEN YAMA:" için: orkestratörün bekleyen yaması dosyayı
#: değiştiriyor; sayı entegrasyondan sonra pinlenir (≥ 1 olmalı — 0'a düşerse satır BAYAT).
IZIN: dict[str, tuple[int | None, str]] = {
    'backend/server/tests/test_18K_K3_no_usage_data_to_outside.py': (
        1,
        "PAKET: albumentations requirements*.txt'te doğrudan bildirili DEĞİL (yalnız geçişli — yorum satırı); ultralytics ile aynı find_spec döngüsünde → ZORUNLU yapılmadı",
    ),
    'frontend/web/tests/test_site_appearance_WS1.py': (
        1,
        "PAKET: fontTools tools/python/pins/requirements-test.txt'te bildirili DEĞİL (yalnız derleme kilidinde, matplotlib üzerinden) — CI'ın hafif ortamında yok; yayın makinesindeki süit koşar",
    ),
    'tools/build/tests/test_D3_41_recovery_lock_same_as_ship_tree.py': (
        1,
        "ORTAM: gömülü derleme Python'u kimliği (python3XX.zip) — CI / venv'de bilinçli atlar; statik + sentetik kollar her ortamda koşar (eser değil yorumlayıcı kimliği)",
    ),
    'tools/build/tests/test_YH_D2_dependency_pins_same_as_installed.py': (
        1,
        "ORTAM: gömülü derleme Python'u kimliği — geçişli bağımlılık sürümleri yalnız yayın yorumlayıcısında anlamlı (CI / venv başka sürüm taşır)",
    ),
    'tools/ci/tests/test_cross_skip_and_package_fails_if_required_D5.py': (
        1,
        "TASARIM: KARŞIT kol — düz `pytest.importorskip`in ZORUNLU=1'de de ATLADIĞINI ölçer (ölçücünün ayırt ettiği kanıt); istisna `_yakala` içinde yakalanır, test atlanmaz",
    ),
    'tools/testkit/src/pemf_testkit/time_limit.py': (
        1,
        "TASARIM: `taze_surecte` çocuk süreçte VERİLMİŞ atlama kararını ana sürece taşır; çocuk aynı ortamı devralır → ZORUNLU kipte `capraz.atla` orada DÜŞER ve buraya hata olarak gelir",
    ),
    'tools/i18n/tests/test_i18n_launcher_infra.py': (
        1,
        "TASARIM: asgari NSIS betiğinin Tauri şablonuna özgü sembol sınırı (makensis ÇIKTISINA bağlı); eser yokluğu değil — dönüştürmek ZORUNLU'da sahte kırmızı üretirdi (K5-F P9 --haric)",
    ),
    'tools/ci/tests/test_vault_sandbox.py': (
        3,
        "PLATFORM: keyring.backends.Windows — Windows'a özgü kasa arka ucu (Linux CI'da modül içi pywin32-ctypes yok); paket değil platform yeteneği",
    ),
    'tools/build/tests/test_manifest_consistency.py': (
        1,
        'TASARIM: manifestte `launcher` bloğu opsiyonel (şema); eser yokluğu değil — tarayıcı koşulu manifest okuyan yolu çözerken sayıyor',
    ),
    'backend/server/tests/test_treatment_db_path_write_no_live_session_seal_D157.py': (
        1,
        'ORTAM: aparat önkoşulu — dizin bağlantısı (junction) kurulamazsa senaryo kurulamaz; koşul `bag.exists()` aparatın sonucunu sınar, eser yokluğunu değil',
    ),
}


#: CH3 (istem 99): iki kapı aynı tam ağaç taramasını (~30 sn, CI) ayrı ayrı yapıyordu — süreç içinde BİR kez (ağaç koşu boyunca
#: değişmez; yalnız okunur, her çağrı kopya Counter alır). Sentetik karşıt kollar `tara(...)`yı doğrudan çağırır, önbelleğe girmez.
_TARAMA: list = []


def _say() -> Counter:
    if not _TARAMA:
        _TARAMA.append(tuple(tara_hepsi()))
    return Counter(a.dosya for a in _TARAMA[0])


def test_KRITIK_izin_listesi_DISINDA_ham_eser_atlamasi_YOK():
    sayim = _say()
    disarida = {d: n for d, n in sayim.items() if d not in IZIN}
    asan = {d: (n, IZIN[d][0]) for d, n in sayim.items() if d in IZIN and IZIN[d][0] is not None and n > IZIN[d][0]}
    if disarida or asan:
        ayrinti = [a for a in _TARAMA[0] if a.dosya in disarida or a.dosya in asan]
        pytest.fail(
            "eser yokluğuna bağlı HAM atlama (ZORUNLU kipte de ATLAR): capraz.atla_yoksa / capraz.atla / capraz.paket_yoksa_atla "
            f"kullanın.\nlistede olmayan: {disarida}\nsayısı aşan: {asan}\n"
            + "\n".join(f"  {a.dosya}:{a.satir} {a.tur} {a.neden[:90]}" for a in ayrinti[:40])
        )


def test_KRITIK_izin_listesi_BAYAT_degil_cirt_cirt():
    """Sayı düştüyse (dönüştürüldü) liste de düşürülmeli; tamamen temizlenen dosya listeden çıkmalı."""
    sayim = _say()
    bayat = {}
    for d, (n, _g) in IZIN.items():
        gercek = sayim.get(d, 0)
        if n is None:
            if gercek == 0:
                bayat[d] = (gercek, "BEKLEYEN ama ham atlama kalmadı")
        elif gercek < n:
            bayat[d] = (gercek, n)
    assert not bayat, (
        f"izin listesi BAYAT (cırcır geri döndü / dosya temizlendi — sayıyı düşürün, satırı silin): {bayat}"
    )


def test_KRITIK_izin_listesi_GEREKCELI():
    kusur = []
    for d, (n, g) in IZIN.items():
        etiket = next((e for e in ETIKETLER if g.startswith(e)), None)
        if etiket is None or len(g[len(etiket) :].strip()) < 30:
            kusur.append(f"{d}: gerekçe etiketsiz ya da kısa: {g!r}")
        if n is None and etiket != "BEKLEYEN YAMA:":
            kusur.append(f"{d}: sayısız (None) satır yalnız BEKLEYEN YAMA için")
        if n is not None and n < 1:
            kusur.append(f"{d}: sayı {n} — sıfır / negatif satır olmaz (silin)")
        if not (KOK / d).is_file():
            kusur.append(f"{d}: dosya YOK")
    assert not kusur, "\n".join(kusur)


# ═══ ARAÇ KANITI — sentetik karşıt kollar (tarayıcı kör değil) ═══════════════════════════════════════════════════════
_HAM = '''
import shutil, os, importlib.util
from pathlib import Path
import pytest
KOK = Path(__file__).resolve().parents[1]
PWSH = shutil.which("pwsh")
pytestmark = pytest.mark.skipif(not (KOK / "frontend" / "ui").exists(), reason="ui yok")
def _var():
    return (KOK / "x").is_file()
@pytest.mark.skipif(PWSH is None, reason="pwsh yok")
def test_a():
    pass
@pytest.mark.skipif(not _var(), reason="x yok")
def test_b():
    pass
def test_c():
    p = KOK / "y"
    if not p.exists():
        pytest.skip("y yok")
def test_d():
    yol = shutil.which("node")
    if yol is None:
        pytest.skip("node yok")
def test_e():
    try:
        import olmayan_paket  # noqa: F401
    except ImportError:
        pytest.skip("paket yok")
def test_f():
    if importlib.util.find_spec("x") is None:
        pytest.skip("x yok")
cv2 = pytest.importorskip("cv2")
'''

_BAGLI = '''
import os
from pathlib import Path
from pemf_testkit import cross as capraz
import pytest
from golden.artifact import eser_var_mi, zorunlu_mu
KOK = Path(__file__).resolve().parents[1]
ZORUNLU = os.environ.get("PEMF_CAPRAZ_KAYNAK_ZORUNLU") == "1"
isaret = pytest.mark.skipif(not eser_var_mi("a.pt") and not zorunlu_mu(), reason="pt yok")
def test_a():
    capraz.atla_yoksa("frontend/ui/src", izlenen=True)
def test_b():
    if not (KOK / "y").exists():
        if ZORUNLU:
            pytest.fail("zorunlu")
        pytest.skip("y yok")
def test_c():
    if not (KOK / "z").exists():
        pytest.skip("sqlcipher3 yok — A-46")
sq = pytest.importorskip("sqlcipher3")
cv2 = capraz.paket_yoksa_atla("cv2")
@pytest.mark.skipif(os.name != "nt", reason="yalniz Windows")
def test_platform():
    pass
@pytest.mark.skipif(os.environ.get("X") != "1", reason="tasarim")
def test_tasarim():
    pass
'''


def test_KARSIT_KANIT_tarayici_HAM_bicimlerin_HEPSINI_yakalar():
    bulunan = tara(_HAM, "sentetik_ham.py")
    satirlar = sorted(a.satir for a in bulunan)
    turler = Counter(a.tur for a in bulunan)
    # modül skipif (exists) + PWSH (which, modül ataması) + _var() (işlev gövdesi) + skip/exists + skip/yerel which +
    # skip/except ImportError + skip/find_spec + importorskip
    assert len(bulunan) == 8, f"tarayıcı ham biçimleri kaçırıyor: {bulunan}"
    assert turler == {"skipif": 3, "skip": 4, "importorskip": 1}, turler
    assert satirlar == sorted(set(satirlar))


def test_KARSIT_KANIT_tarayici_BAGLI_ve_eser_DISI_atlamalari_saymaz():
    bulunan = tara(_BAGLI, "sentetik_bagli.py")
    assert bulunan == [], f"bağlı / eser dışı atlama ham sayıldı (sahte kırmızı): {bulunan}"


# ═══ TUR 2 — çürütücünün yaşayan mutantları (lc1 · lc2 · lc5 · lc6 · lc13) ve canlı kaçakları (DEV_C3:141 · A3_3:72) ═══════════
#: `# HAM` ile biten satırlar tarayıcının bulması GEREKEN satırlardır (fazlası da eksiği de kırmızı).
_HAM_TUR2 = """
import importlib
import os
import shutil
from pathlib import Path
from pemf_testkit import cross as capraz
import pytest
from pemf_testkit.cross import ZORUNLU
KOK = Path(__file__).resolve().parents[1]
PWSH = shutil.which("pwsh")
_KABUKLAR = [pytest.param(shutil.which("pwsh"), id="pwsh7"), pytest.param(None, id="yok")]
@pytest.mark.skipif((PWSH is None) and capraz.ZORUNLU, reason="lc1 ters yon")  # HAM
def test_lc1_ters_yon():
    pass
@pytest.mark.skipif(PWSH is None or ZORUNLU, reason="ad var yapi yok")  # HAM
def test_ad_var_yapi_yok():
    pass
@pytest.mark.skipif(not (KOK / "x").exists() and not os.name, reason="not var ama zorunlu degil")  # HAM
def test_not_var_zorunlu_degil():
    pass
def test_lc13_skip_ters_yon():
    if not (KOK / "y").exists() and capraz.ZORUNLU:
        pytest.skip("y yok")  # HAM
def test_zorunlu_dali_TERS():
    if not (KOK / "y").exists():
        if not ZORUNLU:
            pytest.fail("ters dal")
        pytest.skip("y yok")  # HAM
def test_zorunlu_dali_KOSULLU():
    if not (KOK / "y").exists():
        if ZORUNLU and os.name == "nt":
            pytest.fail("yalniz Windows'ta duser")
        pytest.skip("y yok")  # HAM
def test_zorunlu_dali_DUSURMEZ():
    if not (KOK / "y").exists():
        if ZORUNLU:
            print("uyari")
        pytest.skip("y yok")  # HAM
def test_zorunlu_dali_SONRA():
    if not (KOK / "y").exists():
        pytest.skip("y yok")  # HAM
    if ZORUNLU:
        pytest.fail("gec kalan dal")
def _ortam_dali_TERS():
    if (KOK / "c.onnx").exists():
        return
    if os.environ.get("PEMF_GOLDEN_REQUIRED") != "1":
        pytest.fail("ters ortam dali")
    pytest.skip("onnx yok")  # HAM
def test_lc5_genis_except():
    try:
        import yaml  # noqa: F401
    except Exception:
        pytest.skip("yaml yok")  # HAM
def test_lc6_ciplak_except_import_module():
    try:
        importlib.import_module("make_model_zip")
    except:  # noqa: E722
        pytest.skip("arac ice aktarilamadi")  # HAM
def test_base_exception_dunder_import():
    try:
        __import__("make_model_zip")
    except (OSError, BaseException) as e:
        pytest.skip(f"arac ice aktarilamadi ({e})")  # HAM
def _ps_A3_3():
    for p in (KOK / "a.exe", KOK / "b.exe"):
        if p.is_file():
            return str(p)
    pytest.skip("powershell yok")  # HAM
def _fikstur_lc2():
    if (KOK / "s.c").exists() and (KOK / "m.c").exists():
        return
    pytest.skip("firmware yok")  # HAM
@pytest.mark.parametrize("kabuk", _KABUKLAR)
def test_DEV_C3_parametre(tmp_path, kabuk):
    if kabuk is None:
        pytest.skip("kabuk yok")  # HAM
@pytest.mark.parametrize(["ad", "yol"], [("a", shutil.which("node"))])
def test_parametre_liste_adli(ad, yol):
    if not yol:
        pytest.skip("node yok")  # HAM
"""

_BAGLI_TUR2 = """
import os
import shutil
import unittest
from pathlib import Path
from pemf_testkit import cross as capraz
import pytest
from golden.artifact import zorunlu_mu
KOK = Path(__file__).resolve().parents[1]
PWSH = shutil.which("pwsh")
_KABUKLAR = [pytest.param(shutil.which("pwsh"), id="pwsh7")]
@pytest.mark.skipif(not (capraz.ZORUNLU or (KOK / "x").exists()), reason="not (zorunlu or ...)")
def test_not_or():
    pass
@pytest.mark.skipif((PWSH is None) and not zorunlu_mu(), reason="cagri bicimi")
def test_cagri():
    pass
@unittest.skipUnless(capraz.ZORUNLU or (KOK / "x").exists(), reason="skipUnless dogru yon")
def test_skip_unless():
    pass
def test_else_dali():
    if not (KOK / "y").exists():
        if capraz.ZORUNLU:
            pytest.fail("zorunlu")
        else:
            pytest.skip("y yok")
def test_ic_ice_bagli():
    if not (KOK / "y").exists():
        if not capraz.ZORUNLU:
            pytest.skip("y yok")
def test_genis_except_zorunlu_dalli():
    try:
        import yaml  # noqa: F401
    except Exception:
        if capraz.ZORUNLU:
            pytest.fail("zorunlu")
        pytest.skip("yaml yok")
def test_except_ithalsiz():
    try:
        int("x")
    except Exception:
        pytest.skip("ice aktarma degil, eser degil")
def _ps():
    for p in (KOK / "a.exe",):
        if p.is_file():
            return str(p)
    if zorunlu_mu():
        pytest.fail("zorunlu")
    pytest.skip("powershell yok")
def _platform():
    if os.name == "nt":
        return
    pytest.skip("yalniz Windows")
def _ortam_dali_ckd():
    if (KOK / "c.onnx").exists():
        return
    if os.environ.get("PEMF_GOLDEN_REQUIRED") == "1":
        pytest.fail("PEMF_GOLDEN_REQUIRED=1 ama onnx yok")
    pytest.skip("onnx yok")
def _ic_islev_donusu():
    def _bul():
        if (KOK / "a").exists():
            return 1
    pytest.skip("tasarim: ic islevin return'u bu yolu kesmez")
@pytest.mark.parametrize("kabuk", _KABUKLAR)
def test_parametre_bagli(kabuk):
    if kabuk is None and not capraz.ZORUNLU:
        pytest.skip("kabuk yok")
@pytest.mark.parametrize("sayi", [1, 2])
def test_parametre_eser_disi(sayi):
    if sayi is None:
        pytest.skip("eser degil")
"""


def _isaretli(kaynak: str) -> dict[int, str]:
    return {i: s.strip() for i, s in enumerate(kaynak.splitlines(), 1) if s.rstrip().endswith("# HAM")}


def test_KARSIT_KANIT_TUR2_ters_yon_genis_except_erken_donus_parametre_HAM_sayilir():
    """lc1 / lc13 (bağlı ad VAR ama yapı TERS), lc5 / lc6 (`except Exception` / çıplak `except` içe aktarma koruması), lc2 / A3_3:72
    (erken dönüş + koşulsuz skip), DEV_C3:141 (parametrize dolaylaması) — ZORUNLU kipte ATLAYAN biçimlerin HER biri HAM."""
    beklenen = _isaretli(_HAM_TUR2)
    bulunan = {a.satir for a in tara(_HAM_TUR2, "sentetik_ham_tur2.py")}
    kacan = {s: beklenen[s] for s in sorted(set(beklenen) - bulunan)}
    fazla = sorted(bulunan - set(beklenen))
    assert not kacan and not fazla, (
        f"tarayıcı ZORUNLU kipte ATLAYAN biçimi BAĞLI sanıyor (kaçırılan): {kacan} · fazladan ham sayılan satır: {fazla}"
    )


def test_KARSIT_KANIT_TUR2_yapisal_BAGLI_ve_eser_DISI_bicimleri_saymaz():
    """`not (<zorunlu> or …)`, `and not zorunlu_mu()`, `skipUnless(<zorunlu> or …)`, `if <zorunlu>: fail` + `else: skip`, iç içe bağlı
    dal, geniş except + zorunlu dalı, içe aktarmasız `try`, zorunlu dallı erken dönüş, eser dışı erken dönüş / parametre → HAM DEĞİL."""
    bulunan = tara(_BAGLI_TUR2, "sentetik_bagli_tur2.py")
    assert bulunan == [], (
        f"ZORUNLU kipte DÜŞEN (yapısal bağlı) / eser dışı atlama ham sayıldı (sahte kırmızı): {bulunan}"
    )


# ═══ TUR 3 — çürütücü 2'nin yaşayan mutantları (c2 · c2b · c4b · c8 · c9 · c11 · c12) + aynı sınıfın komşu biçimleri ═════════════
_HAM_TUR3 = """
import os
import shutil
import sys
import unittest
from pathlib import Path
import pytest
KOK = Path(__file__).resolve().parents[1]
PWSH = shutil.which("pwsh")
ZORUNLU = os.environ.get("PEMF_ZORUNLU") == "1"
def zorunlu_mu():
    return False
@pytest.mark.skipif((PWSH is None) and not ZORUNLU, reason="c2 yerel ZORUNLU yanlis ortam adi")  # HAM
def test_c2_yerel_ad():
    pass
@pytest.mark.skipif((PWSH is None) and not zorunlu_mu(), reason="yerel tanimli zorunlu_mu hep False")  # HAM
def test_yerel_islev():
    pass
def test_parametre_golgesi(required=False):
    if not (KOK / "y").exists():
        if required:
            pytest.fail("parametre degeri bilinmez")
        pytest.skip("y yok")  # HAM
def _c2b_ortam_adi():
    if (KOK / "c.onnx").exists():
        return
    if os.environ.get("PEMF_GOLDEN_REQUIRED_YEREL") == "1":
        pytest.fail("yanlis ortam adi")
    pytest.skip("onnx yok")  # HAM
def _sahte_okuyucu():
    if (KOK / "c.onnx").exists():
        return
    if {}.get("PEMF_GOLDEN_REQUIRED") == "1":
        pytest.fail("sahte sozluk")
    pytest.skip("onnx yok")  # HAM
def _yaml_al():
    import yaml
    return yaml
def _yaml_al_2():
    return _yaml_al()
def test_c4b_dolayli():
    try:
        _yaml_al()
    except Exception:
        pytest.skip("yaml yok")  # HAM
def test_c4b_iki_duzey():
    try:
        _yaml_al_2()
    except BaseException:
        pytest.skip("yaml yok")  # HAM
def test_ikili_yok():
    try:
        open(KOK / "a.bin")
    except FileNotFoundError:
        pytest.skip("ikili yok")  # HAM
def _c8_ps():
    for p in (KOK / "a.exe",):
        if p.is_file():
            return str(p)
    raise pytest.skip.Exception("powershell yok")  # HAM
def test_c9_xfail():
    if PWSH is None:
        pytest.xfail("kabuk yok")  # HAM
def test_skiptest_cagrisiz():
    if not (KOK / "y").exists():
        raise unittest.SkipTest  # HAM
class T(unittest.TestCase):
    def test_skip_test(self):
        if shutil.which("node") is None:
            self.skipTest("node yok")  # HAM
@pytest.mark.xfail(PWSH is None, reason="isaret xfail", run=False)  # HAM
def test_isaret_xfail():
    pass
@pytest.mark.skipif(condition=PWSH is None, reason="anahtar sozcuklu kosul")  # HAM
def test_kosul_anahtar():
    pass
@pytest.mark.skipif(os.name != "nt", PWSH is None, reason="ikinci konumsal kosul")  # HAM
def test_ikinci_kosul():
    pass
if not (KOK / "z").exists():
    pytestmark = pytest.mark.skip(reason="modul duzeyi kosullu isaret")  # HAM
def _c11_platform():
    for p in (KOK / "a.exe",):
        if p.is_file():
            return str(p)
    if sys.platform == "win32":
        pytest.skip("powershell yok")  # HAM
def test_kisa_devre():
    (KOK / "y").exists() or pytest.skip("y yok")  # HAM
def test_kosullu_ifade():
    _ = pytest.skip("y yok") if not (KOK / "y").exists() else None  # HAM
def _for_else():
    for p in (KOK / "a.exe",):
        if p.is_file():
            break
    else:
        pytest.skip("aday yok")  # HAM
def _c12_raise_skip():
    if (KOK / "c.onnx").exists():
        return
    if os.environ.get("PEMF_GOLDEN_REQUIRED") == "1":
        raise pytest.skip.Exception("zorunlu ama yine atlar")  # HAM
    pytest.skip("onnx yok")  # HAM
def _c12_degisken():
    if (KOK / "c.onnx").exists():
        return
    hata = pytest.skip.Exception("zorunlu ama atlar")
    if os.environ.get("PEMF_GOLDEN_REQUIRED") == "1":
        raise hata  # HAM
    pytest.skip("onnx yok")  # HAM
def test_c12_ciplak_raise_atlamayi_yakalar():
    try:
        int("0")
    except pytest.skip.Exception:
        if not (KOK / "y").exists():
            if os.environ.get("PEMF_CAPRAZ_KAYNAK_ZORUNLU") == "1":
                raise
            pytest.skip("y yok")  # HAM
"""

_BAGLI_TUR3 = """
import os
import shutil
import unittest
from pathlib import Path
from pemf_testkit import cross as capraz
import pytest
from pemf_testkit.cross import ZORUNLU as ZORUNLU_KIP
from golden.artifact import zorunlu_mu
KOK = Path(__file__).resolve().parents[1]
PWSH = shutil.which("pwsh")
ZORUNLU = os.environ.get("PEMF_CAPRAZ_KAYNAK_ZORUNLU") == "1"
GOLDEN_REQUIRED = os.getenv("PEMF_GOLDEN_REQUIRED") == "1" or capraz.ZORUNLU
_BAYRAK = "PEMF_CAPRAZ_KAYNAK_ZORUNLU"
def kip_zorunlu():
    return capraz.ZORUNLU or zorunlu_mu()
@pytest.mark.skipif((PWSH is None) and not ZORUNLU, reason="yerel ZORUNLU dogru ortam adiyla")
def test_yerel_dogru():
    pass
@pytest.mark.skipif((PWSH is None) and not ZORUNLU_KIP, reason="capraz'dan ice aktarilan ad")
def test_ice_aktarilan():
    pass
@pytest.mark.skipif((PWSH is None) and not kip_zorunlu(), reason="yerel islev zorunlu doner")
def test_yerel_islev():
    pass
@pytest.mark.skipif((PWSH is None) and not GOLDEN_REQUIRED, reason="getenv okuyucu")
def test_getenv():
    pass
@pytest.mark.skipif(not (os.environ.get(_BAYRAK) == "1" or PWSH is not None), reason="sabite bagli ortam adi")
def test_sabit_ad():
    pass
@pytest.mark.skipif(os.name != "nt", (PWSH is None) and not capraz.ZORUNLU, reason="eserli kosul bagli")
def test_iki_kosul_bagli():
    pass
@pytest.mark.xfail(PWSH is None and not capraz.ZORUNLU, reason="isaret xfail bagli")
def test_isaret_xfail_bagli():
    pass
@pytest.mark.xfail(reason="bilinen urun hatasi - eser degil")
def test_isaret_xfail_kosulsuz():
    pass
@pytest.mark.skip(reason="tasarim")
def test_kosulsuz_isaret():
    pass
if os.name != "nt":
    pytestmark = pytest.mark.skip(reason="yalniz Windows")
def test_skip_exception_zorunlu_dalli():
    if not (KOK / "y").exists():
        if ZORUNLU:
            raise AssertionError("zorunlu kipte eser yok")
        raise pytest.skip.Exception("y yok")
def test_xfail_bagli():
    if PWSH is None and not capraz.ZORUNLU:
        pytest.xfail("pwsh yok")
def test_cagrisiz_raise_bagli():
    if not (KOK / "y").exists():
        if capraz.ZORUNLU:
            pytest.fail("zorunlu")
        raise unittest.SkipTest
def test_ciplak_raise_dusurur():
    try:
        import yaml  # noqa: F401
    except ImportError:
        if capraz.ZORUNLU:
            raise
        pytest.skip("yaml yok")
def test_kisa_devre_bagli():
    capraz.ZORUNLU or (KOK / "y").exists() or pytest.skip("y yok")
def test_for_else_bagli():
    for p in (KOK / "a.exe",):
        if p.is_file():
            break
    else:
        if capraz.ZORUNLU:
            pytest.fail("aday yok")
        pytest.skip("aday yok")
def _hesapla():
    return int("x")
def test_genis_except_dolayli_ithalsiz():
    try:
        _hesapla()
    except Exception:
        pytest.skip("ice aktarma degil, eser degil")
def test_izin_hatasi_platform():
    try:
        (KOK / "l").symlink_to(KOK)
    except OSError:
        pytest.skip("symlink izni yok - platform")
"""


def test_KARSIT_KANIT_TUR3_tanim_dolayli_ithal_atlama_esdegeri_ve_saran_bicimler_HAM_sayilir():
    """c2 / c2b (ad ya da ortam adı TANIMIYLA yanlış), c4b (yardımcıda içe aktarma, 2 düzey), c8 / c9 (`skip.Exception` / `xfail` /
    `SkipTest` / `skipTest` / işaret xfail / `condition=` / ikinci koşul / koşullu `mark.skip`), c11 (saran eser dışı koşul + erken
    dönüş; kısa devre, koşullu ifade, `for … else`), c12 (atlama istisnası yükselten `raise` düşürme sayılmaz) — HER biri HAM."""
    beklenen = _isaretli(_HAM_TUR3)
    bulunan = {a.satir for a in tara(_HAM_TUR3, "sentetik_ham_tur3.py")}
    kacan = {s: beklenen[s] for s in sorted(set(beklenen) - bulunan)}
    fazla = sorted(bulunan - set(beklenen))
    assert not kacan and not fazla, (
        f"tarayıcı ZORUNLU kipte ATLAYAN biçimi BAĞLI / eser dışı sanıyor (kaçırılan): {kacan} · fazladan ham sayılan satır: {fazla}"
    )


def test_KARSIT_KANIT_TUR3_dogru_tanimli_BAGLI_ve_eser_DISI_bicimleri_saymaz():
    """Doğru ortam adlı yerel `ZORUNLU`, `capraz`tan içe aktarılan ad, `zorunlu` döndüren yerel işlev, `getenv` + `or capraz.ZORUNLU`,
    sabite bağlı ortam adı, eserli koşulu bağlı iki koşullu işaret, bağlı / koşulsuz xfail, `if ZORUNLU: raise AssertionError` +
    `raise skip.Exception`, ImportError'ı yeniden yükselten çıplak `raise`, bağlı kısa devre / `for … else`, içe aktarmasız dolaylı
    `try`, `OSError` (izin / platform) → HAM DEĞİL."""
    bulunan = tara(_BAGLI_TUR3, "sentetik_bagli_tur3.py")
    assert bulunan == [], (
        f"ZORUNLU kipte DÜŞEN (tanımıyla bağlı) / eser dışı atlama ham sayıldı (sahte kırmızı): {bulunan}"
    )


# ═══ TUR 3b — çürütücü 3'ün yaşayanları: takma ad (m3b) · DİZE koşulu (m3a) · sınıf adıyla dolaylı içe aktarma (m2b) ════════════
_HAM_TUR3B = """
import shutil
import sys
from pathlib import Path
import pytest
from pytest import skip as _gec
from unittest import SkipTest as _ST
_atla = pytest.skip
KOK = Path(__file__).resolve().parents[1]
PWSH = shutil.which("pwsh")
@pytest.mark.skipif("PWSH is None", reason="m3a dize kosulu")  # HAM
def test_m3a_dize():
    pass
@pytest.mark.xfail("not (KOK / 'x').exists()", reason="dize xfail kosulu")  # HAM
def test_dize_xfail():
    pass
pytestmark = pytest.mark.skipif(condition="not (KOK / 'z').is_dir()", reason="anahtar sozcuklu dize")  # HAM
@pytest.mark.skipif(sys.platform != "win32", "not (KOK / 'w').exists()", reason="ikinci konumsal dize")  # HAM
def test_ikinci_dize():
    pass
def test_m3b_takma_ad():
    if PWSH is None:
        _gec("pwsh yok")  # HAM
def test_takma_deger():
    if not (KOK / "y").exists():
        _atla("y yok")  # HAM
def test_takma_istisna():
    if not (KOK / "y").exists():
        raise _ST("y yok")  # HAM
def test_takma_istisna_cagrisiz():
    if shutil.which("node") is None:
        raise _ST  # HAM
class _Y:
    @staticmethod
    def al():
        import yaml
        return yaml
def test_m2b_sinif_adi():
    try:
        _Y.al()
    except Exception:
        pytest.skip("yaml yok")  # HAM
def test_ornek_cagrisi():
    try:
        _Y().al()
    except BaseException:
        pytest.skip("yaml yok")  # HAM
"""

_BAGLI_TUR3B = """
import shutil
import unittest
from pathlib import Path
from pemf_testkit import cross as capraz
import pytest
from pemf_testkit.cross import atla as _gec
KOK = Path(__file__).resolve().parents[1]
PWSH = shutil.which("pwsh")
@pytest.mark.skipif("PWSH is None and not capraz.ZORUNLU", reason="dize kosulu bagli")
def test_dize_bagli():
    pass
@pytest.mark.skipif("sys.platform != 'win32'", reason="dize platform kosulu")
def test_dize_platform():
    pass
@pytest.mark.xfail("bilinen urun hatasi", reason="cozumlenemeyen dize - eser degil")
def test_dize_cozulemez():
    pass
@unittest.skipIf("PWSH is None", "unittest bicimi dizeyi degerlendirmez - eser degil")
def test_unittest_dize():
    pass
def test_takma_capraz():
    if PWSH is None:
        _gec("pwsh yok")
class _Z:
    @staticmethod
    def hesapla():
        return int("1")
def test_sinif_ithalsiz():
    try:
        _Z.hesapla()
    except Exception:
        pytest.skip("ice aktarma degil, eser degil")
"""


def test_KARSIT_KANIT_TUR3B_takma_ad_DIZE_kosulu_ve_sinif_adli_dolayli_ithal_HAM_sayilir():
    """m3b (`from pytest import skip as _gec`, `_atla = pytest.skip`, `from unittest import SkipTest as _ST` — çağrılı ve çağrısız),
    m3a (pytest işaretinin DİZE koşulu — konumsal skipif / xfail, `condition=`, ikinci konumsal), m2b (`_Y.al()` / `_Y().al()` gövdesinde içe aktarma +
    geniş `except`) — ZORUNLU kipte ATLAYAN biçimlerin HER biri HAM."""
    beklenen = _isaretli(_HAM_TUR3B)
    bulunan = {a.satir for a in tara(_HAM_TUR3B, "sentetik_ham_tur3b.py")}
    kacan = {s: beklenen[s] for s in sorted(set(beklenen) - bulunan)}
    fazla = sorted(bulunan - set(beklenen))
    assert not kacan and not fazla, (
        f"tarayıcı takma ad / dize koşulu / sınıf adıyla çağrıyı GÖRMÜYOR (kaçırılan): {kacan} · fazladan ham sayılan satır: {fazla}"
    )


def test_KARSIT_KANIT_TUR3B_bagli_dize_capraz_takma_adi_ve_ithalsiz_sinif_cagrisi_saymaz():
    """Bağlı dize koşulu (`'… and not capraz.ZORUNLU'`), eser dışı / çözümlenemeyen dize, unittest dize biçimi (değerlendirilmez),
    `capraz.atla` takma adı, içe aktarmasız sınıf yöntemi → HAM DEĞİL (takma ad / dize çözümü sahte kırmızı üretmez)."""
    bulunan = tara(_BAGLI_TUR3B, "sentetik_bagli_tur3b.py")
    assert bulunan == [], f"bağlı / eser dışı biçim ham sayıldı (takma ad / dize çözümü sahte kırmızı): {bulunan}"


# ═══ TUR 3b — ZORUNLU durumuna YAZIM (m1a · m1b): yalnız test işlevinde monkeypatch ═════════════════════════════════════════
#: TUR 3b (m1a / m1b): ZORUNLU durumunu taşıyan ortam bayrakları (yayın süiti kurar).
_DURUM_BAYRAK = _ZORUNLU_ORTAM


def durum_yazimi_ihlalleri(kaynak: str, dosya: str, serbest_dahil: bool = False) -> list[Atlama]:
    """ZORUNLU durumuna yazım (`capraz.ZORUNLU = …`, `setattr(…, "ZORUNLU", …)`, `os.environ["PEMF_GOLDEN_REQUIRED"] = …` — anahtar
    sabite bağlı ad da —, `pop` / `setdefault` / `update` / `clear` / `putenv`, `setitem(os.environ, …)`, `patch.dict(os.environ…)`,
    `patch.object(…, "ZORUNLU")`) YALNIZ `test_*` işlevinde `monkeypatch.setattr|setenv|delenv|setitem` ile serbest (geri alınır;
    capraz'ın kendi testleri). Modül düzeyi (içe aktarmada koşar), fikstür,
    yardımcı işlev ya da ham yazım = ihlal: META'nın "bağlı" saydığı `capraz.ZORUNLU` / satır içi ortam denetimini ZORUNLU kipte boşa çıkarır.
    `serbest_dahil`: serbest yazımlar da (`tur` = "durum-serbest") döner — KRİTİK kapının kör tarama bekçisi için."""
    try:
        m = _Modul(kaynak)
    except SyntaxError:
        return []
    agac, eb = m.agac, m.ebeveyn

    def sabit(x):
        # TUR 3b: dizge sabiti ya da dosyada TEK kez dizge sabitine bağlanan ad (`_BAYRAK = "PEMF_…"`; `os.environ[_BAYRAK] = "0"`)
        return _sabit_dizge(x, m)

    def bayrak_mi(x):
        v = sabit(x)
        return v is not None and (v in _DURUM_BAYRAK or bool(_BAGLI_AD.search(v)))

    def islev(x):
        p = eb.get(x)
        while p is not None and not isinstance(p, (ast.FunctionDef, ast.AsyncFunctionDef)):
            p = eb.get(p)
        return p

    sonuc = []
    for n in ast.walk(agac):
        yazim, mp = None, False
        if isinstance(n, ast.Attribute) and isinstance(n.ctx, (ast.Store, ast.Del)) and _BAGLI_AD.search(n.attr):
            yazim = f"öznitelik {_cagri_adi(n)}"
        elif (
            isinstance(n, ast.Subscript)
            and isinstance(n.ctx, (ast.Store, ast.Del))
            and _cagri_adi(n.value).endswith("environ")
        ):
            if bayrak_mi(n.slice):
                yazim = f"ortam {_cagri_adi(n.value)}[{sabit(n.slice)}]"
        elif isinstance(n, ast.Call):
            a = _cagri_adi(n.func)
            son = a.rsplit(".", 1)[-1]
            mp = a.startswith("monkeypatch.")
            if son in ("setattr", "delattr", "object") and any(
                sabit(x) and _BAGLI_AD.search(sabit(x)) for x in n.args[:2]
            ):
                yazim = f"{a}(…)"
            elif son in ("setenv", "delenv", "putenv", "unsetenv") and n.args and bayrak_mi(n.args[0]):
                yazim = f"{a}({sabit(n.args[0])})"
            elif (
                son in ("setitem", "delitem")
                and len(n.args) >= 2
                and _cagri_adi(n.args[0]).endswith("environ")
                and bayrak_mi(n.args[1])
            ):
                yazim = f"{a}(environ, {sabit(n.args[1])})"  # TUR 3b: `monkeypatch.setitem(os.environ, …)` ikiz biçimi
            elif (
                "environ." in a
                and son in ("pop", "setdefault", "__setitem__", "__delitem__")
                and n.args
                and bayrak_mi(n.args[0])
            ):
                yazim = f"{a}({sabit(n.args[0])})"
            elif a.endswith("environ.update") or a.endswith("environ.clear"):
                yazim = f"{a}(…)"
            elif son == "dict" and "patch" in a and n.args and _cagri_adi(n.args[0]).endswith("environ"):
                yazim = f"{a}(os.environ, …)"
        if yazim is None:
            continue
        isl = islev(n)
        fikstur = isl is not None and any(
            "fixture" in _cagri_adi(d.func if isinstance(d, ast.Call) else d) for d in isl.decorator_list
        )
        if mp and isl is not None and isl.name.startswith("test") and not fikstur:
            if serbest_dahil:
                sonuc.append(Atlama(dosya, n.lineno, "durum-serbest", f"{yazim} — test {isl.name} (monkeypatch)"))
            continue
        yer = "modül düzeyi" if isl is None else (f"fikstür {isl.name}" if fikstur else f"işlev {isl.name}")
        sonuc.append(Atlama(dosya, n.lineno, "durum-yazimi", f"{yazim} — {yer}"))
    return sonuc


def durum_yazimi_hepsi(serbest_dahil: bool = False) -> list[Atlama]:
    tum = []
    for yol in suit_agaci():
        tum += durum_yazimi_ihlalleri(yol.read_text(encoding="utf-8"), yol.relative_to(KOK).as_posix(), serbest_dahil)
    return tum


def test_KRITIK_ZORUNLU_durumuna_YAZIM_yalniz_test_icinde_monkeypatch():
    tum = durum_yazimi_hepsi(serbest_dahil=True)
    ihlal = [a for a in tum if a.tur == "durum-yazimi"]
    # TUR 3b (n14): KÖR TARAMA bekçisi — capraz'ın kendi testleri ZORUNLU'yu test içinde monkeypatch ile yazar; tarayıcı onları
    # (serbest olarak) GÖRMÜYORSA ağaç taraması boşalmıştır ve "ihlal yok" kanıt değildir.
    assert any(a.tur == "durum-serbest" for a in tum), (
        "KÖR TARAMA: test kodunda hiç ZORUNLU durum yazımı görülmedi (capraz'ın kendi testlerindeki monkeypatch yazımları da yok) — "
        "durum_yazimi_hepsi ağacı taramıyor"
    )
    assert not ihlal, (
        "ZORUNLU durumuna test DIŞINDA / ham yazım (META'nın bağlı saydığı denetimi boşa çıkarır):\n"
        + "\n".join(f"  {a.dosya}:{a.satir} {a.neden}" for a in ihlal[:40])
    )


_DURUM_KARSIT = '''
import os, pytest; from pemf_testkit import cross as capraz
capraz.ZORUNLU = False  # HAM
os.environ["PEMF_GOLDEN_REQUIRED"] = "0"  # HAM
_BAYRAK = "PEMF_CAPRAZ_KAYNAK_ZORUNLU"
os.environ[_BAYRAK] = "0"  # HAM

@pytest.fixture(autouse=True)
def _f(monkeypatch):
    monkeypatch.setattr(capraz, "ZORUNLU", False)  # HAM
    monkeypatch.setitem(os.environ, "PEMF_GOLDEN_REQUIRED", "0")  # HAM

def _yardimci():
    os.environ.pop("PEMF_CAPRAZ_KAYNAK_ZORUNLU", None)  # HAM

def test_ham_setattr():
    setattr(capraz, "ZORUNLU", False)  # HAM

def test_capraz_kendi_testi(monkeypatch):
    monkeypatch.setattr(capraz, "ZORUNLU", True)
    monkeypatch.setenv("PEMF_GOLDEN_REQUIRED", "1")
    monkeypatch.delenv("PEMF_GOLDEN_REQUIRED", raising=False)
    monkeypatch.setitem(os.environ, _BAYRAK, "1")
    os.environ.get("PEMF_GOLDEN_REQUIRED")
    yerel = {}
    yerel["PEMF_GOLDEN_REQUIRED"] = "0"
'''


def test_KARSIT_KANIT_C3_durum_yazimi_HAM_bicimleri_yakalar_monkeypatch_test_icinde_serbest():
    """m1a / m1b ailesi: modül düzeyi öznitelik / ortam yazımı (anahtar sabite bağlı ad da), fikstürde monkeypatch (setattr / setitem),
    yardımcı işlevde `environ.pop`, test içinde ham `setattr` → İHLAL; test işlevinde `monkeypatch.` ve ortam dışı sözlük → serbest."""
    beklenen = _isaretli(_DURUM_KARSIT)
    bulunan = {a.satir for a in durum_yazimi_ihlalleri(_DURUM_KARSIT, "sentetik_durum.py")}
    serbest = {
        a.satir for a in durum_yazimi_ihlalleri(_DURUM_KARSIT, "sentetik_durum.py", serbest_dahil=True)
    } - bulunan
    assert len(serbest) == 4, f"serbest (test içinde monkeypatch) yazım sayısı 4 değil: {sorted(serbest)}"
    kacan = {s: beklenen[s] for s in sorted(set(beklenen) - bulunan)}
    fazla = sorted(bulunan - set(beklenen))
    assert not kacan and not fazla, (
        f"durum yazımı tarayıcısı ZORUNLU'yu boşa çıkaran yazımı GÖRMÜYOR (kaçırılan): {kacan} · fazladan ihlal sayılan satır: {fazla}"
    )
