# -*- coding: utf-8 -*-
"""C0 (istem 91 · Y364 · PLAN-C §b C0-5) — `.gitignore` HEDEF AĞAÇ KAPISI: C ağacına eklenecek YENİ dosyalar sessizce yutulmaz.

ARIZA (PLAN-C §b-5, `git check-ignore` ile kanıtlandı @ 8cabb143): kök `.gitignore`'daki ÇAPASIZ dizin kuralları C ağacının KAYNAK
klasörlerini yutuyordu — `build/` → `tools/build/*`, `frontend/` → `frontend/**`, `bin/` → `backend/server/bin/**`. `git mv` izlenenleri
taşır ama aşamadan SONRA eklenen her dosya `git status`'ta görünmez, commit'e girmez, kimse fark etmez.
DÜZELTME: kurallar köke çapalı (`/build/`, `/bin/`, `/frontend/*` + C alt klasörleri için negasyon); bugünkü yok sayılan küme aynı
(guii gerçek ağacında eski / yeni kök kurallarıyla ölçüldü: aynı dosyalar). `dist/` bilinçli çapasız (çıktı adı; C'de `dist` adlı kaynak
klasörü yok — aşağıdaki yapısal kapı bunu da denetler).
"""

from __future__ import annotations

import fnmatch
import subprocess
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]

#: PLAN-C §a hedef ağacının her klasörü için örnek YENİ dosya (bugün yoklar; C aşamaları ekleyecek).
ORNEKLER = [
    "frontend/ui/src/OrnekEkran.tsx",
    "frontend/ui/tests/test_ornek.py",
    "frontend/web/src/ornek.ts",
    "frontend/web/tests/test_ornek.py",
    "frontend/dema-simulator/src/ornek.ts",
    "backend/server/src/pemf_backend/servers/ornek_router.py",
    "backend/server/src/pemf_backend/i18n/tr.json",
    "backend/server/config/ornek.json",
    "backend/server/bin/mosquitto/mosquitto.conf",
    "backend/server/bin/README.md",
    "backend/server/moduller/ornek/modul.json",
    "backend/server/scripts/setup_services.ps1",
    "backend/server/tests/test_ornek.py",
    "backend/ai/src/pemf_ai/odak/ornek.py",
    "backend/ai/src/pemf_ai/oneri/ornek.py",
    "backend/ai/src/pemf_ai_service/ornek.py",
    "backend/ai/tests/test_ornek.py",
    "backend/ai/tests/golden/ornek.json",
    "launcher/tests/test_ornek.py",
    "firmware/tests/test_ornek.py",
    "tools/build/ornek.py",
    "tools/build/PEMF_Backend_onedir.spec",
    "tools/build/tests/test_ornek.py",
    "tools/ci/paket_yol_tabani.json",
    "tools/ci/tests/test_ornek.py",
    "tools/i18n/kapsam.json",
    "tools/release/cevrimdisi_paket.ps1",
    "tools/dev/e2e_ornek.py",
    "tools/python/python-surumu.json",
    "tools/python/requirements-lock.txt",
    "tools/testkit/src/pemf_testkit/plugin.py",
    "infra/supabase/ornek.sql",
    "infra/deploy/device.env",
    "infra/docker/Dockerfile",
    "assets/models/ai_models_sha256.json",
    "assets/icons/ornek.svg",
    "assets/brand/ornek.svg",
    "assets/release/firmware_uyum.json",
    "docs/licenses/GPL-3.0.txt",
    "kur.ps1",
    "test.ps1",
]

#: Hedef ağacın klasör adları (PLAN-C §a) — kök `.gitignore`'da bunlara uyan ÇAPASIZ kural olmamalı.
HEDEF_KLASORLER = {
    "frontend", "ui", "web", "dema-simulator", "backend", "server", "src", "pemf_backend", "servers", "services", "utils", "database",
    "controllers", "i18n", "config", "bin", "mosquitto", "moduller", "scripts", "tests", "ai", "pemf_ai", "oneri", "pemf_ai_service",
    "kahin", "golden", "xai_veri", "launcher", "firmware", "tools", "build", "ci", "release", "dev", "python", "testkit", "pemf_testkit",
    "infra", "supabase", "deploy", "docker", "assets", "models", "icons", "brand", "docs", "licenses",
}  # fmt: skip
#: Bilinçli çapasız çıktı adları (hiçbir hedef KAYNAK klasörü bu adda değil).
CAPASIZ_IZINLI = {"dist", "node_modules", "__pycache__"}


def yutulanlar(yollar: list[str], ek_kural: Path | None = None) -> list[str]:
    # ⚠️ BAYT + NUL ayırıcı (`-z`): metin kipinde Windows stdin'e `\r\n` yazar → her yola `\r` eklenir, HİÇBİR yol eşleşmez ve kapı
    # BOŞUNA yeşil yanar (ilk yazımda tam bu oldu; KARŞIT test yakaladı). `-z` ASCII dışı yolu (DEMA) tırnaklamadan da korur.
    komut = (
        ["git"]
        + (["-c", f"core.excludesFile={ek_kural}"] if ek_kural else [])
        + ["check-ignore", "--no-index", "--stdin", "-z"]
    )
    girdi = b"".join(y.encode("utf-8") + b"\0" for y in yollar)
    r = subprocess.run(komut, cwd=KOK, input=girdi, capture_output=True, timeout=120)
    assert r.returncode in (0, 1), f"git check-ignore hata: {r.stderr.decode('utf-8', 'replace')}"
    return [s for s in r.stdout.decode("utf-8").split("\0") if s]


def capasiz_kurallar(metin: str) -> list[str]:
    out = []
    for satir in metin.splitlines():
        s = satir.strip()
        if not s or s.startswith(("#", "!")):
            continue
        govde = s[:-1] if s.endswith("/") else s
        if "/" not in govde:
            out.append(govde)
    return out


def test_KRITIK_hedef_agacta_YENI_dosya_YUTULMAZ():
    yutulan = yutulanlar(ORNEKLER)
    assert not yutulan, f"C ağacına eklenecek dosyalar .gitignore'a TAKILIYOR (git status'ta görünmez): {yutulan}"


def test_KRITIK_capasiz_dizin_kurali_HEDEF_KLASOR_adina_uymaz():
    kurallar = capasiz_kurallar((KOK / ".gitignore").read_text(encoding="utf-8"))
    ihlal = sorted(
        {k for k in kurallar for ad in HEDEF_KLASORLER if k not in CAPASIZ_IZINLI and fnmatch.fnmatchcase(ad, k)}
    )
    assert not ihlal, (
        f"kök .gitignore'da hedef ağaç klasörünü yutan ÇAPASIZ kural: {ihlal} — köke çapala (`/{ihlal[0]}/`)"
    )
    assert not (CAPASIZ_IZINLI & HEDEF_KLASORLER), "izinli çapasız ad hedef ağaçta KAYNAK klasörü oldu"


def test_KARSIT_olcucu_yutan_kurali_GORUR(tmp_path):
    """Ölçücü kör değil: eski çapasız kurallar (ek dışlama dosyasıyla) örnekleri gerçekten yutar."""
    eski = tmp_path / "eski_kurallar"
    eski.write_text("build/\nbin/\nfrontend/\n", encoding="utf-8")
    yutulan = set(yutulanlar(ORNEKLER, eski))
    assert {"tools/build/ornek.py", "backend/server/bin/README.md", "frontend/ui/src/OrnekEkran.tsx"} <= yutulan, (
        yutulan
    )
    assert capasiz_kurallar("# yorum\n!neg/\n/kok/\nbuild/\na/b/\n*.so\n") == ["build", "*.so"]


def test_KRITIK_bugunku_yok_sayilanlar_KORUNUR():
    """Çapalama bugünkü çıktıları açığa ÇIKARMAZ (köktekiler + uygulama alt .gitignore'ları)."""
    korunan = [
        "build/x.txt",
        "bin/cloudflared/cloudflared.exe",
        "bin/README.md",
        "frontend/dist/index.html",
        "frontend/src/App.tsx",
        "apps/ui/dist/index.html",
        "apps/ui/android/app/build/outputs/x.apk",
        "apps/ui/modules/ornek/android/build/tmp/x.txt",
        "apps/web/dist/index.html",
        "dema-terapi-simülatörü/dist/index.html",
        "PEMF_BUILD/build/x.txt",
    ]
    acik = sorted(set(korunan) - set(yutulanlar(korunan)))
    assert not acik, f"çapalama bugünkü çıktıyı açığa çıkardı: {acik}"
