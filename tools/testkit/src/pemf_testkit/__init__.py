# Author: mertaygn, cglrgrkn
"""pemf_testkit — bütün test köklerinin ORTAK aygıtı (istem 91 C7).

Testler ölçtükleri kodun yanında, birden çok kökte yaşar (pyproject `testpaths`); ortak parça tek bir test klasöründe duramaz.

- `kok()`            deponun kökü. Dosya derinliğinden DEĞİL, işaret dosyalarından bulunur; test dosyası hangi klasörde olursa olsun aynı.
- `plugin`           pytest eklentisi: yalıtım + ortak fikstürler. Kök `conftest.py` yükler.
- `<yardımcı>`       aparatlar, soyucular, sahte sunucular.
- `ortak.<konu>`     iki ya da daha çok test dosyasının paylaştığı parça. Test dosyası başka test dosyasını içe AKTARMAZ.

⚠️ Bu dosya YALNIZ standart kitaplık kullanır ve yan etkisizdir: alt süreçler onu yalıtım kurulmadan ÖNCE içe aktarır.
Kapı: tools/ci/tests/test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import importlib.util
import re
from functools import lru_cache
from pathlib import Path
from types import ModuleType

# Üçü BİRLİKTE deponun köküdür. Tek işaret yetmez: `pyproject.toml` / `tools/version/versions.json` testlerin kurduğu geçici ağaçlarda da bulunur.
ISARETLER = ("pyproject.toml", "tools/version/versions.json", "tools/testkit/src/pemf_testkit/__init__.py")

# `import pemf_testkit` için yola eklenecek dizin (alt süreç kurucuları kullanır; gömülü Python PYTHONPATH'i yok sayar).
TESTKIT_YOLU = Path(__file__).resolve().parents[1]
PLUGIN_YOLU = Path(__file__).resolve().with_name("plugin.py")


def kok_bul(baslangic: Path) -> Path:
    """`baslangic`tan yukarı doğru, işaretlerin HEPSİNİ taşıyan ilk dizin; yoksa DÜŞER (derinlikten tahmin edilmez)."""
    for aday in (baslangic, *baslangic.parents):
        if all((aday / isaret).is_file() for isaret in ISARETLER):
            return aday
    raise RuntimeError(f"depo kökü bulunamadı: {baslangic} ve üst dizinlerinde {', '.join(ISARETLER)} birlikte yok")


@lru_cache(maxsize=1)
def kok() -> Path:
    """Deponun kökü (mutlak yol)."""
    return kok_bul(Path(__file__).resolve().parent)


def cocuk_yollari() -> list[str]:
    """Ayrı süreçte eklentiyi / aparatları içe aktaran kodun `sys.path` başı (pytest dışında pyproject `pythonpath` uygulanmaz)."""
    kaynaklar = [kok() / "backend" / taraf / "src" for taraf in ("server", "ai")]
    return [str(kok()), *map(str, kaynaklar), str(TESTKIT_YOLU)]


@lru_cache(maxsize=None)
def suit_yollari(depo: Path | None = None) -> tuple[str, ...]:
    """Test köklerinin depo köküne göre yolları (`/` ayraçlı) — TEK kaynak pyproject `testpaths` (yeni kök oraya eklenir; tarayan
    kapılar, CI parçalama ve hızlı küme izler). `depo`: başka bir ağaç (araçların `kok` parametresi)."""
    m = re.search(
        r"^testpaths\s*=\s*\[(.*?)\]", ((depo or kok()) / "pyproject.toml").read_text(encoding="utf-8"), re.M | re.S
    )
    yollar = re.findall(r'"([^"]+)"', re.sub(r"#[^\n]*", "", m.group(1))) if m else []
    if not yollar:
        raise RuntimeError("pyproject.toml `testpaths` okunamadı — test kökü olmadan ağaç taraması KÖR kalır")
    return tuple(yollar)


def suit_kokleri(depo: Path | None = None) -> tuple[Path, ...]:
    """Test dosyalarının yaşadığı dizinler (mutlak)."""
    return tuple((depo or kok()) / y for y in suit_yollari(depo))


def suit_testleri(depo: Path | None = None) -> list[Path]:
    """Bütün test köklerindeki `test_*.py` dosyaları (alt dizinler dahil)."""
    return sorted(p for k in suit_kokleri(depo) for p in k.rglob("test_*.py") if "__pycache__" not in p.parts)


def suit_yolu_mu(yol: str) -> bool:
    """Depo köküne göre `yol` bir test kökünün içinde mi. Test kökleri ürün klasörlerinin İÇİNDE durur → ürünü tarayan kapı test
    kodunu bununla ayırır; ayırmazsa testteki anış ürün kodu sayılır (sahte kırmızı ya da "kullanılıyor" yeşili).
    `tools/testkit` test KÖKÜ değildir (betik, komut ve belge kapıları onu da tarar) → gerekiyorsa çağıran ayrıca dışarıda bırakır."""
    return yol.replace("\\", "/").startswith(tuple(f"{y}/" for y in suit_yollari()))


def suit_agaci() -> list[Path]:
    """Test kodunun TAMAMI: bütün test kökleri + bu paket + kök conftest. Ağacı tarayan kapılar bunu kullanır (yalnız test
    kökleri taranırsa ortak parçaya taşınan kod denetimden SESSİZCE düşer)."""
    dizinler = (*suit_kokleri(), TESTKIT_YOLU)
    return sorted(
        {p for d in dizinler for p in d.rglob("*.py") if "__pycache__" not in p.parts} | {kok() / "conftest.py"}
    )


def suit_dosyasi(ad: str) -> Path:
    """Adı verilen test dosyası, hangi test kökünde olursa olsun (kaynağını / davranışını ÖLÇEN kapılar için)."""
    bulunan = [p for k in suit_kokleri() for p in k.rglob(ad) if "__pycache__" not in p.parts]
    if len(bulunan) != 1:
        raise RuntimeError(f"test dosyası TEK değil: {ad} → {[str(p) for p in bulunan]}")
    return bulunan[0]


def suit_modulu(ad: str) -> ModuleType:
    """`ad` test dosyası ayrı adla, dosyasından yüklenir (süitin topladığı kopyaya dokunmaz). Parça paylaşmak için DEĞİL → `shared/`."""
    spec = importlib.util.spec_from_file_location(f"_olculen_{ad}", suit_dosyasi(f"{ad}.py"))
    modul = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modul)
    return modul
