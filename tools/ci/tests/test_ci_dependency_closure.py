# Author: mertaygn, cglrgrkn
"""ÜRETİM KODUNUN MODÜL-DÜZEYİ İMPORTLARI CI'DA KURULABİLİR OLMALI — "20 test birden kırmızı" sınıfı.

NEDEN VAR: Aynı mekanizma 8 günde ÜÇ kez kırmızı e-posta seli üretti (27 başarısız koşunun
loglarından tek tek doğrulandı, 2026-08-18):
  • `backend/server/src/pemf_backend/backend_service.py:21` modül düzeyinde `import uvicorn` → paket `tools/python/pins/requirements-test.txt`te
    yokken onu import eden ~20 test CI'da `ModuleNotFoundError` ile düştü (2026-08-10/12 arası
    15 koşu kırmızı; hattın İLK yeşili bu yüzden gecikti).
  • `backend/ai/src/pemf_ai_service/app.py:23` modül düzeyinde `import onnxruntime` → aynı sınıf, 2026-08-18'de
    yeniden ateşledi (62eaec7, cce00d3); `importorskip` ile kapatıldı.
  • Her seferinde teşhis aynıydı, ama kapı olmadığı için tekrar tekrar REAKTİF yamalandı.

Bu kapı mekanizmayı sınıf olarak kapatır: üretim koduna modül düzeyinde yeni bir üçüncü-parti
import girdiğinde, paket ya `tools/python/pins/requirements-test.txt`te olacak ya da bilinçli "ağır AI" muafiyeti
alacak — yoksa 20 karışık kırmızı yerine, düzeltmeyi adıyla söyleyen TEK test kırmızı olur.

⚠️ `AGIR_MUAF` bilinçli karardır (tools/python/pins/requirements-test.txt baş yorumu): torch/onnxruntime sınıfı
paketler CI'ya kurulmaz (~2GB). O sınıf için kural farklı: o modülü import eden HER test dosyası
`pytest.importorskip` ile korunmak ZORUNDA (ikinci test bunu kilitler).
"""

from __future__ import annotations

import ast
import functools
import importlib.metadata
import re
import sys
import warnings
from pathlib import Path

import pemf_testkit
from pemf_testkit import suit_agaci

KOK = pemf_testkit.kok()

#: Üretim kodu: testlerin import ettiği, CI'da modül düzeyinde yüklenen ağaçlar.
# ⚠️ YS1g (26-11): `servers` / `utils` 2026-09-18'de (F4) backend/server/src/pemf_backend/ altına TAŞINDI ama burada kök adıyla kalmıştı → kapı o günden
# beri yalnız backend_service.py + pemf_ai_service'i tarıyordu (KÖR). Kökler backend/server/src/pemf_backend altında + her kök VAR mı kanıtlanır.
_URETIM = (
    "backend/server/src/pemf_backend/backend_service.py",
    "backend/server/src/pemf_backend/api",
    "backend/server/src/pemf_backend/ai",
    "backend/server/src/pemf_backend/cabin",
    "backend/server/src/pemf_backend/field",
    "backend/server/src/pemf_backend/simulation",
    "backend/server/src/pemf_backend/device",
    "backend/server/src/pemf_backend/session",
    "backend/server/src/pemf_backend/security",
    "backend/server/src/pemf_backend/database",
    "backend/server/src/pemf_backend/maintenance",
    "backend/server/src/pemf_backend/reports",
    "backend/server/src/pemf_backend/update",
    "backend/server/src/pemf_backend/network",
    "backend/server/src/pemf_backend/modules",
    "backend/server/src/pemf_backend/common",
    "backend/ai/src/pemf_ai_service",
)

#: tools/python/pins/requirements-test.txt baş yorumundaki BİLİNÇLİ "ağır AI" muafiyeti (lazy yüklenirler).
#: Buraya ekleme yapmak = "bu paket CI'da ASLA kurulmayacak" demek; o zaman ikinci test
#: ilgili modülü import eden her test dosyasında importorskip arar.
# XAI Faz 1-2 güncellemesi (2026-08-26): onnxruntime + scikit-learn artık requirements-test'te
# KURULU (EM/CKD/cat_disease XAI testleri gerçek zincirle koşsun diye — kosu 71c19a8/b4d223b
# dersleri) → "CI'da kurulmaz" muafiyetinden ÇIKARILDILAR. torch sınıfı hâlâ dışarıda.
AGIR_MUAF = {"torch", "ultralytics", "librosa", "numba", "xgboost"}

#: import adı → tools/python/pins/requirements-test.txt'teki dağıtım adı (farklı olanlar).
_AD_ESLEME = {
    "cv2": {"opencv-python-headless", "opencv-python"},
    "PIL": {"pillow"},
    "imageio_ffmpeg": {"imageio-ffmpeg"},
}


def _ci_kurulan_dosyalar() -> list[str]:
    """YS1g: CI backend işinin `pip install … -r <dosya>` ile GERÇEKTEN kurduğu gereksinim dosyaları (derleme kilidi + test eklentileri)."""
    yml = (KOK / ".github" / "workflows" / "tests.yml").read_text(encoding="utf-8")
    bas = yml.index("  backend-parca:\n")  # CH2 (istem 99): parça işi (testler) + birleştirme işi (kapılar)
    dosyalar = re.findall(r"pip install[^\n]*?-r\s+(\S+)", yml[bas : yml.index("\n  sir-taramasi:", bas)])
    assert "tools/python/pins/requirements-test.txt" in dosyalar, (
        f"CI backend işi tools/python/pins/requirements-test.txt kurmuyor: {dosyalar}"
    )
    return dosyalar


def _bildirilenler(dosya: str | None = None, _gorulen: set | None = None) -> set[str]:
    """CI'ın kurduğu dosyalarda (varsayılan: `_ci_kurulan_dosyalar()`; `-r` içermeleri izlenir) sabitlenen dağıtım adları."""
    if dosya is None:
        return set().union(*(_bildirilenler(d, set()) for d in _ci_kurulan_dosyalar()))
    gorulen = _gorulen if _gorulen is not None else set()
    if dosya in gorulen:
        return set()
    gorulen.add(dosya)
    adlar = set()
    for satir in (KOK / dosya).read_text(encoding="utf-8").splitlines():
        icer = re.match(r"^\s*-r\s+(\S+)", satir)
        if icer:
            adlar |= _bildirilenler(icer.group(1), gorulen)
            continue
        m = re.match(r"^\s*([A-Za-z0-9_.\-]+)\s*==", satir)
        if m:
            adlar.add(m.group(1).lower().replace("_", "-"))
    return adlar


#: Birinci taraf paketlerin içe aktarma kökleri (pyproject `pythonpath` ile aynı küme).
_SRC_KOKLERI = tuple(KOK / "backend" / taraf / "src" for taraf in ("server", "ai"))


def _modul_adi(dosya: Path) -> str:
    """Üretim dosyasının içe aktarma adı. Eskiden yolun İLK parçası alınıyordu: `src` düzeninde o hep `backend`tir, hiçbir testin
    importuyla eşleşmez → ağır paket koruması sessizce boşa düşmüştü."""
    kok = next(k for k in _SRC_KOKLERI if dosya.is_relative_to(k))
    return ".".join(dosya.relative_to(kok).with_suffix("").parts).removesuffix(".__init__")


def _modul_duzeyi_importlar(dosya: Path, derin: bool = False) -> set[str]:
    """Dosyanın modül düzeyindeki (derin=True: İŞLEV İÇİ / lazy dahil — YS1g requests vakası), try/except ile KORUNMAYAN
    üçüncü-parti import kökleri."""
    agac = ast.parse(dosya.read_text(encoding="utf-8"))
    korumali = {
        id(alt)
        for dugum in ast.walk(agac)
        if isinstance(dugum, ast.Try)
        for alt in ast.walk(dugum)
        if isinstance(alt, (ast.Import, ast.ImportFrom))
    }
    stdlib = set(sys.stdlib_module_names)
    # ⚠️ YEREL PAKETLER ARTIK IKI YERDE (2026-09-18, klasor duzeni F4): urun paketleri
    # (`servers/ services/ database/ utils/ controllers/`) `backend/server/src/pemf_backend/` altina tasindi.
    # Import ADLARI degismedi, ama bu kapi "yerel mi" sorusunu KOKTE DIZIN VAR MI diye
    # olcuyordu -> tasima sonrasi `utils`/`controllers` DIS BAGIMLILIK sanildi ve kapi
    # yanlis kirmizi verdi. Iki kok de taranir.
    yerel = {p.stem for p in KOK.glob("*.py")} | {p.name for p in KOK.iterdir() if p.is_dir()}
    for src in _SRC_KOKLERI:  # C9: AI paketi `backend/ai/src`
        yerel |= {p.name for p in src.iterdir() if p.is_dir()} | {p.stem for p in src.glob("*.py")}
    kokler = set()
    for dugum in ast.walk(agac) if derin else agac.body:
        if id(dugum) in korumali:
            continue
        if isinstance(dugum, ast.Import):
            kokler.update(a.name.split(".")[0] for a in dugum.names)
        elif isinstance(dugum, ast.ImportFrom) and dugum.level == 0 and dugum.module:
            kokler.add(dugum.module.split(".")[0])
    return {k for k in kokler if k not in stdlib and k not in yerel}


def _uretim_dosyalari() -> list[Path]:
    dosyalar = []
    for ad in _URETIM:
        p = KOK / ad
        assert p.exists(), f"bağımlılık kapanış kapısının kökü YOK (taşındı mı?): {ad} — kapı KÖR kalır"
        if p.is_file():
            dosyalar.append(p)
        elif p.is_dir():
            dosyalar.extend(sorted(p.rglob("*.py")))
    return dosyalar


@functools.lru_cache(maxsize=1)
def _kurulu_eslem() -> dict[str, set[str]]:
    """Kurulu ortamın içe aktarma adı → dağıtım adları (sklearn → scikit-learn, yaml → PyYAML …); YS1g: kapsam tüm üretim
    ağacına genişleyince elle eşleme yetmez."""
    return {k: {d.lower().replace("_", "-") for d in v} for k, v in importlib.metadata.packages_distributions().items()}


def _karsilanmayanlar(bildirilen: set[str]) -> dict[str, list[str]]:
    """{import_koku: [dosyalar]} — ne bildirilmiş ne muaf olanlar (İŞLEV İÇİ içe aktarmalar dahil)."""
    sorunlu: dict[str, list[str]] = {}
    for f in _uretim_dosyalari():
        for kok in _modul_duzeyi_importlar(f, derin=True):
            if kok in AGIR_MUAF:
                continue
            dagitimlar = _AD_ESLEME.get(kok, {kok}) | _kurulu_eslem().get(kok, set())
            if not {d.lower().replace("_", "-") for d in dagitimlar} & bildirilen:
                sorunlu.setdefault(kok, []).append(f.relative_to(KOK).as_posix())
    return sorunlu


def test_KRITIK_modul_duzeyi_importlar_CI_da_kurulabilir():
    sorunlu = _karsilanmayanlar(_bildirilenler())
    assert not sorunlu, (
        f"Üretim kodunda modül düzeyinde import edilen ama tools/python/pins/requirements-test.txt'te OLMAYAN "
        f"paket(ler) var: {sorunlu}. Bu, o modülü import eden TÜM testleri CI'da "
        f"`ModuleNotFoundError` ile düşürür (uvicorn bunu 15 koşuda yaptı). Ya paketi "
        f"tools/python/pins/requirements-test.txt'e sabitleyin (sürüm shipped tools/python/pins/requirements.txt ile birebir) "
        f"ya da bilinçli ağır-AI kararıysa AGIR_MUAF'a ekleyip import'u fonksiyon içine "
        f"taşıyın / testleri importorskip ile koruyun."
    )


def test_KRITIK_agir_muaf_modulleri_import_eden_testler_KORUMALI():
    """AGIR_MUAF paketi modül düzeyinde çeken üretim modülünü import eden her test dosyası
    `pytest.importorskip("<paket>")` ya da `capraz.paket_yoksa_atla("<paket>")` (D5-F) içermeli — yoksa CI'da ModuleNotFoundError
    seli."""
    # Hangi üretim modülü hangi ağır paketi çekiyor?
    agir_ceken: dict[str, set[str]] = {}  # "pemf_ai_service.app" -> {"onnxruntime"}
    for f in _uretim_dosyalari():
        agirlar = _modul_duzeyi_importlar(f) & AGIR_MUAF
        if agirlar:
            agir_ceken.setdefault(_modul_adi(f), set()).update(agirlar)
    # 2026-08-26: onnxruntime/sklearn muafiyetten çıkınca (artık requirements-test'te kurulu)
    # bu kapsam modül-düzeyi-ağır-temiz kaldı — bu İYİ durumdur, bayatlama değil. Boşken
    # ihlal döngüsü zaten no-op; asıl koruma (testlerin doğrudan ağır çekmesi) birinci testte.
    if not agir_ceken:
        return

    ihlaller = []
    for test_dosyasi in suit_agaci():
        metin = test_dosyasi.read_text(encoding="utf-8")
        with warnings.catch_warnings():
            # Başka dosyanın kaynağını derliyoruz; ondaki kaçış-dizisi uyarıları BU kapının
            # konusu değil (kendi uyarısı kendi koşusunda görünür).
            warnings.simplefilter("ignore")
            agac = ast.parse(metin)
        importlar = set()
        for dugum in ast.walk(agac):
            if isinstance(dugum, ast.Import):
                importlar.update(a.name for a in dugum.names)
            elif isinstance(dugum, ast.ImportFrom) and dugum.level == 0 and dugum.module:
                importlar.update({dugum.module, *(f"{dugum.module}.{a.name}" for a in dugum.names)})
        for modul, paketler in agir_ceken.items():
            if modul in importlar:
                for paket in paketler:
                    # D5-F: `capraz.paket_yoksa_atla("<paket>")` = importorskip'in ZORUNLU'ya bağlı ikizi (varsayılanda aynı atlama)
                    koruma = (f'importorskip("{paket}"', f"importorskip('{paket}'", f'paket_yoksa_atla("{paket}"')
                    if not any(k in metin for k in koruma):
                        ihlaller.append(f"{test_dosyasi.name} -> {modul} ({paket} korumasız)")
    assert not ihlaller, (
        f"Şu test dosyaları AGIR_MUAF paketi çeken üretim modülünü importorskip KORUMASI OLMADAN "
        f"import ediyor: {ihlaller}. CI'da (paket kurulmaz) ModuleNotFoundError ile düşerler — "
        f"2026-08-18'de test_ai_service_8100_gate tam böyle kırmızıydı."
    )


def test_KARSIT_KANIT_kapi_bos_gecmiyor():
    """Sınıflandırıcının gerçekten ölçtüğünü kanıtla — boş kümelerle 'geçti' demesin."""
    bildirilen = _bildirilenler()
    assert "uvicorn" in bildirilen, (
        "uvicorn tools/python/pins/requirements-test.txt'ten düşmüş — 15 koşuluk sel geri gelir"
    )
    assert "imageio-ffmpeg" in bildirilen, (
        "imageio-ffmpeg düşmüş — hasta-görünür sessizlik kapısı (3 test) CI'da yine atlanır"
    )
    # backend_service.py'nin uvicorn'u gerçekten görülüyor (AST yolu çalışıyor).
    assert "uvicorn" in _modul_duzeyi_importlar(
        KOK / "backend" / "server" / "src" / "pemf_backend" / "backend_service.py"
    )
    # pemf_ai_service ağır paket çekiyor ve yakalanıyor.
    assert "onnxruntime" in _modul_duzeyi_importlar(KOK / "backend/ai/src/pemf_ai_service" / "app.py")
    # Sahte bir bildirilen kümesiyle sorun ÜRETİLİYOR (mutasyon simülasyonu).
    sahte = _karsilanmayanlar(bildirilen - {"uvicorn"})
    assert "uvicorn" in sahte, "uvicorn requirements'tan düşünce kapı YAKALAMIYOR — kapı bozuk"


def test_KARSIT_KANIT_ISLEV_ICI_import_ve_tasinan_kokler_OLCULUYOR_YS1g():
    """YS1g: (1) `security/token.py` `requests`i yalnız İŞLEV İÇİNDE yükler — modül düzeyi tarama görmez, derin tarama görür; bildirilenden
    düşünce kapı YAKALAR (0cf83c06'da 46 test bu yüzden ModuleNotFoundError'du). (2) backend/server/src/pemf_backend altındaki kökler gerçekten taranır."""
    jeton = KOK / "backend" / "server" / "src" / "pemf_backend" / "security" / "token.py"
    assert "requests" not in _modul_duzeyi_importlar(jeton)
    assert "requests" in _modul_duzeyi_importlar(jeton, derin=True)
    bildirilen = _bildirilenler()
    assert "requests" in bildirilen and "torch" in bildirilen, "CI'ın kurduğu dosyalar (kilit + test) okunamıyor"
    assert "tools/build/myenv-requirements.txt" in _ci_kurulan_dosyalar(), "CI derleme kilidini kurmuyor"
    sahte = _karsilanmayanlar(bildirilen - {"requests"})
    assert any(d.startswith("backend/server/src/pemf_backend/security/") for d in sahte.get("requests", [])), (
        f"requests düşünce YAKALANMADI: {sahte}"
    )
    adlar = {_modul_adi(p) for p in _uretim_dosyalari()}
    assert {"pemf_ai_service.app", "pemf_ai_service", "pemf_backend.api.api_server"} <= adlar, sorted(adlar)[:10]
    assert {"api", "common", "network"} <= {
        p.relative_to(KOK).parts[4] for p in _uretim_dosyalari() if len(p.relative_to(KOK).parts) > 5
    }
