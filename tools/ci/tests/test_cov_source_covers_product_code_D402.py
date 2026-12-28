# -*- coding: utf-8 -*-
"""D4.02 · B-10.6 · B-10.7 — kapsam ölçümünün `source` kümesi ürün kodunun TAMAMINI kapsar.

🔴 ÖLÇÜLEN DURUM (2026-10-10, 4-A): `[tool.coverage.run] source = ["servers", "database", "controllers", "utils"]` idi.
F4 taşımasıyla (2026-09-18) `backend/server/src/pemf_backend/` altına giren `services/` paketi (Mosquitto / ağ durumu / UDP keşif
süpervizörleri, cihaz kimlik bilgileri, DB bakımı) ve üst düzey `backend_service` (açılış FİRMWARE zinciri, ACİL DURDUR
açılış yolu), `headless_core` (STM telemetri ayrıştırıcı) ve `event_bus` modülleri ÖLÇÜLMÜYORDU: bu yüzeylerde kapsam
düşse de ratchet kıpırdamıyordu. Ayrıca eşik, ölçülen değerin 17–21 puan altındaydı (büyük gerilemeyi sessizce geçirir).

KAPI: `source` = (pyproject `[tool.setuptools.package-dir]`'de `backend/server/src/pemf_backend/` altına eşlenen ürün paketleri) ∪
(`backend/server/src/pemf_backend/` altındaki İZLENEN üst düzey `.py` modülleri) — TAM eşitlik: eksik ad = ölçülmeyen ürün kodu; fazla ad =
var olmayan kaynak (coverage yalnız "never imported" UYARISI verir, düşmez). Küme kaynaktan TÜRETİLİR, elle yazılmaz.

⚠️ Kapsam sınırı (4-A inc. S-A2.3): `pemf_ai_service/` ayrı süreçtir (bilinçli dışarıda).
S-4B.2 [ÖNERİLEN UYGULANDI] (4-A inc. S-4A.3): depo KÖKÜNDEKİ, backend sürecinde içe aktarılan kod da ürün kodudur. Küme ayrıca
backend başlangıç köklerinden (`check_headless_imports.DEFAULT_ROOTS`) TÜM birinci-taraf import kenarlarıyla (eager / lazy, açık /
korunan) ERİŞİLEN ve `backend/server/src/pemf_backend` DIŞINDA çözülen modüllerden TÜRETİLİR: kök paketi olduğu gibi girer (bugün `ai`, `pemf_gui`);
iki bilinçli istisna `KOK_PAKET_ISTISNA`'da gerekçesiyle (pemf_ai = mevcut ağır/ayrı politikası; tools = geliştirici araç paketi —
içinden ERİŞİLEN modüller TEK TEK girer: bugün `pemf_backend.recovery` — `PEMF_Backend.exe --kurtarma` — ve
`pemf_backend.support_cli` — `PEMF_Backend.exe --destek-paketi`, D6.47).
"""

from __future__ import annotations

import fnmatch
import subprocess
from pathlib import Path

from pemf_testkit import kok

try:  # tomllib yalnız 3.11+; depo 3.10'a kilitli (bkz. test_package_limits)
    import tomllib as _toml
except ModuleNotFoundError:  # pragma: no cover
    import tomli as _toml

KOK = kok()
SUNUCU_SRC = "backend/server/src"
BACKEND = f"{SUNUCU_SRC}/pemf_backend"
AI = "backend/ai/src/pemf_ai"
#: Backend'den erişilen ama PAKET düzeyinde kaynağa GİRMEYEN kök paketleri (gerekçe zorunlu).
KOK_PAKET_ISTISNA = {
    "pemf_ai": "Y326 (istem 66 CT1 g): ÖLÇÜLÜR (`source`) ama `oneri` dışındakiler sunucu toplamının DIŞINDA (`report.omit`) — ayrı "
    "taban `tools/ci/cov_baseline.json`; import grafiği türetmesine girmez (paket bütün olarak `source`ta)",
    "tools": "geliştirici araç paketi (e2e, sniffer…) — yalnız backend'den ERİŞİLEN modülleri tek tek girer",
}


def _pyproject() -> dict:
    return _toml.loads((KOK / "pyproject.toml").read_text(encoding="utf-8"))


def ust_duzey_adlar(yollar: list[str]) -> set[str]:
    """`backend/server/src` altındaki HER içe aktarma kökü: paket klasörü ya da tek dosyalık modül (4A-2.12: `package-dir`'e eklenmeden gelen
    de ürün kodudur). Yol derinliği SAYILMAZ: eskiden sayılıyordu, `src` düzenine geçince koşul hiç tutmadı ve tarama sessizce boşaldı."""
    return {
        y[len(SUNUCU_SRC) + 1 :].split("/")[0].removesuffix(".py") for y in yollar if y.startswith(SUNUCU_SRC + "/")
    }


def urun_kumesi(t: dict) -> set[str]:
    """Ürün paketleri (package-dir → backend/server/src/pemf_backend/…) ∪ `backend/server/src` altındaki izlenen paket / modüller ∪ erişilen kökler."""
    paket_dizini = t["tool"]["setuptools"]["package-dir"]
    paketler = {ad for ad, yol in paket_dizini.items() if (yol.replace("\\", "/") + "/").startswith(BACKEND + "/")}
    return paketler | ust_duzey_adlar(_urun_dosyalari(SUNUCU_SRC)) | kok_kumesi()


def _erisilen_kok_modulleri() -> set[str]:
    """Backend başlangıç köklerinden erişilen, `backend/server/src/pemf_backend` DIŞINDA (depo kökünde) çözülen birinci-taraf modüller."""
    import importlib.util
    from collections import deque

    sp = importlib.util.spec_from_file_location("_chi_d402", KOK / "tools" / "build" / "check_headless_imports.py")
    chi = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(chi)
    backend = (KOK / BACKEND).resolve()
    gorulen, dq, kok = set(chi.DEFAULT_ROOTS), deque(chi.DEFAULT_ROOTS), set()
    while dq:
        mod = dq.popleft()
        yol = chi.module_to_path(mod)
        if yol is None:
            continue
        if backend not in Path(yol).resolve().parents:
            kok.add(mod)
        b = chi.analyze(yol)
        for d in b["fp_eager"] | b["fp_eager_g"] | b["fp_lazy"] | b["fp_lazy_g"]:
            if d not in gorulen:
                gorulen.add(d)
                dq.append(d)
    return kok


def kok_kumesi() -> set[str]:
    """Kök paketi PAKET olarak; `KOK_PAKET_ISTISNA`'daki `tools` yalnız erişilen MODÜLLERİYLE; pemf_ai hiç."""
    kume = set()
    for mod in _erisilen_kok_modulleri():
        ust = mod.split(".")[0]
        if ust == "pemf_ai":
            continue
        kume.add(mod if ust in KOK_PAKET_ISTISNA else ust)
    return kume


def _urun_dosyalari(kok: str = BACKEND) -> list[str]:
    ls = subprocess.run(["git", "ls-files", "-z", "--", kok], cwd=KOK, capture_output=True, timeout=120)
    assert ls.returncode == 0, f"git ls-files düştü: {ls.stderr[:200]!r}"
    return [x.decode("utf-8") for x in ls.stdout.split(b"\x00") if x and x.endswith(b".py")]


def test_KRITIK_kapsam_source_URUN_KODUNA_esit():
    t = _pyproject()
    urun = urun_kumesi(t)
    assert len(_urun_dosyalari()) >= 140 and "pemf_backend" in urun, (
        f"VAKUM: ürün kümesi yalnız {sorted(urun)} — türetme bozuk (paket-dir / git ls-files)"
    )
    ornek = [f"{SUNUCU_SRC}/yeni_paket/alt/x.py", f"{SUNUCU_SRC}/tek_modul.py", "tools/ci/x.py"]
    assert ust_duzey_adlar(ornek) == {"yeni_paket", "tek_modul"}, "türetme yeni üst düzey paketi / modülü görmüyor"
    erisilen = _erisilen_kok_modulleri()
    assert "pemf_ai.recommendation.hybrid_recommender" in erisilen, (
        f"türetme backend'in içe aktardığı paket DIŞI modülleri görmüyor (S-4A.3): {sorted(erisilen)[:10]}"
    )
    source = set(t["tool"]["coverage"]["run"]["source"])
    # Y326: pemf_ai ayrı tabanla ölçülür — source'ta OLMALI; C9: öneri paketi (`oneri`, eski kök `ai`) sunucu toplamında (fail_under 100)
    # KALIR, öteki AI modülleri DIŞINDA. Yeni AI klasörü pyproject `report.omit`a eklenmezse burada adıyla kırmızı.
    assert "pemf_ai" in source, "Y326: pemf_ai ölçümden çıkarılmış"
    ai = _urun_dosyalari(AI)
    rapor_disi = t["tool"]["coverage"]["report"].get("omit", [])
    toplamda = {y for y in ai if not any(fnmatch.fnmatch((KOK / y).as_posix(), d) for d in rapor_disi)}
    beklenen = {y for y in ai if y.startswith(f"{AI}/recommendation/")}
    assert len(ai) >= 90 and len(beklenen) >= 3, f"VAKUM: {len(ai)} AI dosyası, {len(beklenen)} öneri dosyası"
    assert toplamda == beklenen, f"sunucu toplamı ↔ öneri paketi ayrıştı: {sorted(toplamda ^ beklenen)[:10]}"
    source -= {"pemf_ai"}
    eksik, fazla = sorted(urun - source), sorted(source - urun)
    assert not eksik, f"kapsam ÖLÇMÜYOR (ratchet bu kodda kördür): {eksik}"
    assert not fazla, f"kapsam source'unda var olmayan ürün adı (coverage yalnız uyarır): {fazla}"
    # 4-A inc. 4A-2.12: `omit` ürün dosyasını ölçümden çıkarmamalı (coverage göreli deseni cwd'ye göre mutlaklaştırır).
    desenler = [
        d if d.startswith("*") or Path(d).is_absolute() else (KOK / d).as_posix()
        for d in t["tool"]["coverage"]["run"].get("omit", [])
    ]
    disarida = sorted(y for y in _urun_dosyalari() if any(fnmatch.fnmatch((KOK / y).as_posix(), d) for d in desenler))
    assert not disarida, f"[tool.coverage.run] omit ürün kodunu ölçümden ÇIKARIYOR: {disarida[:10]}"


def test_KARSIT_KANIT_turetme_paket_disi_ve_test_dizinini_ALMAZ():
    """Türetme `tools.*` alt paketlerini (kurulum paketi ama ürün çalışma kodu değil) ve `tests`i ürün saymaz."""
    urun = urun_kumesi(_pyproject())
    assert (
        not {
            "tools",
            "tools.build",
            "tools.ci",
            "tools.dev",
            "tools.i18n",
            "tools.release",
            "tests",
            "pemf_ai",
            "__init__",
        }
        & urun
    ), sorted(urun)


def test_KARSIT_KANIT_kok_turetme_AI_HUB_ve_TOOLS_paketini_ALMAZ():
    """Kök türetmesi pemf_ai'yi hiç, tools'u paket olarak almaz (yalnız erişilen modülü); erişilen kök modülleri boş değil."""
    assert _erisilen_kok_modulleri(), "VAKUM: backend'den erişilen paket dışı modül yok — import grafiği bozuk"
    kok = kok_kumesi()
    assert not {"pemf_ai", "backend", "tools"} & kok and not any(k.startswith("pemf_ai.") for k in kok), sorted(kok)
