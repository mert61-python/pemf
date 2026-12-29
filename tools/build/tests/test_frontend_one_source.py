# Author: mertaygn, cglrgrkn
"""Denetim 2026-08-15: arayüz kaynağı TEK olmalı — ikinci bir kopya SESSİZ ayrışma üretir.

NE OLDU: `guii/` altında AYNI deponun (`pemf-frontend.git`) İKİ ayrı klonu duruyordu:
  • `pf/`       — geliştirilen ağaç (mobil + web ortak kaynak; sonra `apps/ui/`, C6'dan beri `frontend/ui/`)
  • `frontend/` — build'in OKUDUĞU ağaç
İkisi de `.gitignore`'da olduğu için ana depoda görünmüyorlardı ve sessizce ayrıştılar.
Ölçüldü: `frontend/` HEAD'i `pf/` HEAD'inin **15 commit gerisindeydi**; `netDiag.ts`,
`soundLoad.ts` gibi dosyalar orada HİÇ YOKTU.

SONUCU: arayüzde yapılan düzeltmeler masaüstü paketine HİÇ ULAŞMIYORDU. Doğrulanan örnek —
web'de canlı ses kaydı "expo-file-system web'de yok" diye çöküyordu; düzeltme `pf/`ye yazıldı
ama installer `frontend/dist`ten paketlendiği için kullanıcıya ESKİ arayüz gidiyordu. Hata
"düzeltildi ama geçmedi" görünür; teşhisi çok zordur çünkü kaynak dosyada düzeltme DURUYOR.

ÇÖZÜM: ikinci klon kaldırıldı, tüm build yolları `frontend/ui/`ye çevrildi (build_installer.ps1,
PEMF_Backend_onedir.spec, .github/workflows/linux-backend.yml — Y320 ile 26-11'de KALDIRILDI). (Onefile spec'i A-31 · D2.36 ile SİLİNDİ.)

Bu dosya tekrarını kilitler: ikinci bir kaynak ağacı belirirse ya da bir build yolu geri
kök `frontend/`ye dönerse test kırılır. (Paket İÇİ yol `frontend/dist` OLARAK KALIR — backend ve
launcher orayı arar; kilitlenen şey KAYNAK dizindir.)
"""

import re
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

_KOK = kok()

# Arayüz kaynağının TEK adresi.
# ⚠️ 2026-09-18: `pf/` → `apps/ui/`, C6 (2026-12-26): → `frontend/ui/` taşındı. Kıyas artık `.name` ile YAPILAMAZ — o "ui"
# döner, oysa betikler/CI "frontend/ui" yazar. Karşılaştırma KÖKE GÖRELİ POSIX yola pinli;
# bir sonraki taşımada da doğru kalır.
_KAYNAK = _KOK / "frontend" / "ui"
_KAYNAK_YOL = _KAYNAK.relative_to(_KOK).as_posix()  # "frontend/ui"

# Aynı deponun ikinci bir kopyası olarak geçmişte görülen / görülebilecek adlar.
_IKINCI_KOPYA_ADAYLARI = ("frontend", "frontend_new", "pf_new", "pemf-frontend")


def _kaynak_agaci_mi(dizin: Path) -> bool:
    """Bu dizin bir Expo/RN arayüz KAYNAK ağacı mı? (yalnız `dist` çıktısı değil)"""
    return (dizin / "package.json").is_file() and (dizin / "src").is_dir()


def test_arayuz_kaynagi_var():
    """`frontend/ui/` artık BU deponun içinde (tek depo, 2026-08-18) — temiz checkout'ta da vardır.

    ⚠️ ESKİ GEREKÇE GEÇERSİZ: burada "`frontend/ui/` GITIGNORE'LUDUR (ayrı bir depo: pemf-frontend.git),
    CI'da YOKTUR" yazıyordu ve test bu yüzden atlanıyordu. `pemf-frontend` tek depoya taşındı
    ve arşivlendi; `git ls-files pf` artık 218 dosya döndürüyor, `.gitignore` de dışlamıyor.
    Atlama yolu yine de DURUYOR: dizin gerçekten yoksa (parçalı bir sparse-checkout, ya da
    yalnız backend'in çıkarıldığı bir kopya) bu bir arıza değildir. Asıl değişmez olan
    `test_KRITIK_ikinci_arayuz_kaynagi_YOK` koşulsuz kalır: ikinci bir kopya HER ortamda
    yasaktır, çünkü zararı checkout'a bağlı değildir.
    """
    # D5-L (L-2): parçalı checkout'ta atlar; `PEMF_CAPRAZ_KAYNAK_ZORUNLU=1`de (yayın makinesi) DÜŞER
    capraz.atla_yoksa(_KAYNAK_YOL, izlenen=True)
    assert _kaynak_agaci_mi(_KAYNAK), f"arayüz kaynağı bulunamadı: {_KAYNAK}"


def test_KRITIK_ikinci_arayuz_kaynagi_YOK():
    """🔴 ASIL REGRESYON: ikinci bir kopya = sessiz ayrışma = düzeltmeler pakete ulaşmaz."""
    ikizler = [ad for ad in _IKINCI_KOPYA_ADAYLARI if ad != _KAYNAK.name and _kaynak_agaci_mi(_KOK / ad)]
    assert not ikizler, (
        f"guii/ altında İKİNCİ arayüz kaynak ağacı var: {ikizler}. Aynı deponun iki klonu "
        "sessizce ayrışır ve build yanlış olanı okur — arayüz düzeltmeleri pakete ulaşmaz. "
        f"Tek kaynak: {_KAYNAK.name}/"
    )


@pytest.mark.parametrize(
    "yol,desen,aciklama",
    [
        ("tools/build/build_installer.ps1", r'\$FrontendDir\s*=\s*Join-Path\s+\$ProjectRoot\s+"([^"]+)"', "installer"),
        (
            "tools/build/PEMF_Backend_onedir.spec",
            r"frontend_dir\s*=\s*os\.path\.join\(project_path,\s*'([^']+)'",
            "onedir spec",
        ),
    ],
)
def test_build_yollari_TEK_kaynagi_gosterir(yol, desen, aciklama):
    """Her build yolu `frontend/ui/`yi okumalı — biri geri dönerse paket yine eski arayüzü taşır."""
    dosya = _KOK / yol
    assert dosya.is_file(), f"{yol} yok"
    m = re.search(desen, dosya.read_text(encoding="utf-8"))
    assert m, f"{aciklama}: frontend kaynak yolu ayrıştırılamadı ({yol})"
    assert m.group(1) == _KAYNAK_YOL, (
        f"{aciklama} '{m.group(1)}/' okuyor ama tek kaynak '{_KAYNAK_YOL}/'. "
        "Ayrışma geri döner: arayüz düzeltmeleri pakete ulaşmaz."
    )


def test_KRITIK_build_backend_exe_PfDir_TEK_kaynagi_gosterir_D5_60():
    """D5.60 (B-10.238): CANLI yayın yolu (`build_backend_exe.ps1` → web export → `frontend/ui/dist` → EXE) kapı dışıydı — `$PfDir`
    `frontend` yapılınca betiği anan 46 test dosyası YEŞİL kalıyordu (paket eski arayüzü taşırdı). Satır başına çıpalı (yorum
    satırı sayılmaz) ve HER atama aynı kaynağı göstermeli (ikinci bir `$PfDir = …` ataması ilkini gölgeleyemez)."""
    metin = (_KOK / "tools" / "build" / "build_backend_exe.ps1").read_text(encoding="utf-8-sig")
    atamalar = re.findall(r'^[ \t]*\$PfDir\s*=\s*Join-Path\s+\$GuiRoot\s+"([^"]+)"', metin, re.M)
    assert atamalar, (
        "build_backend_exe.ps1'de `$PfDir = Join-Path $GuiRoot \"…\"` ataması yok — web export kaynağı ölçülemiyor"
    )
    assert all(a == _KAYNAK_YOL for a in atamalar), (
        f"build_backend_exe.ps1 web export'u {atamalar} kaynağından yapıyor ama tek kaynak '{_KAYNAK_YOL}/' — "
        "canlı yayın paketi eski arayüzü taşır (D5.60)"
    )
    assert not re.search(r"^[ \t]*\$PfDir\s*=(?!\s*Join-Path\s+\$GuiRoot\s+\")", metin, re.M), (
        "`$PfDir` başka bir biçimde (ölçülemeyen) yeniden atanıyor"
    )


def test_ci_export_adimi_YOK_Y320_web_export_yalniz_tek_kaynakli_yerel_derlemede():
    """CI'daki web export de aynı ağaçtan olmalıydı (Linux paketi eski arayüz taşımasın). YS1b · Y320: `linux-backend.yml` (CI'daki TEK
    `expo export`) KALDIRILDI → web export yalnız yerel ürün derlemesinde (`build_backend_exe.ps1`, üstteki kapı). Bir iş akışı yeniden
    `expo export` koşarsa bu kapı kırmızı olur: o adımın tek kaynaktan (`frontend/ui`) aldığı burada yeniden kilitlenmeli."""
    akislar = sorted((_KOK / ".github" / "workflows").glob("*.yml"))
    assert len(akislar) >= 5, f"iş akışı listesi boş / eksik okunuyor (kör kapı): {[p.name for p in akislar]}"
    disa_aktaran = [p.name for p in akislar if re.search(r"expo\s+export", p.read_text(encoding="utf-8"))]
    assert not disa_aktaran, (
        f"CI'da web export eden iş akışı var — tek kaynak ({_KAYNAK_YOL}) kapısı yok: {disa_aktaran}"
    )


def test_paket_ICI_yolu_frontend_dist_OLARAK_KALIR():
    """⚠️ Kaynak dizin değişti diye paket içi yol değiştirilmemeli.

    Backend `_internal/frontend/dist`i servis eder ve launcher bütünlük kontrolünde tam bu
    yola bakar (`launcher/core/src/flow.rs`). Hedefi 'frontend/ui/dist' yapmak, kurulumu "arayüz yok"
    durumuna düşürürdü — kaynak yolu düzeltirken kolayca yapılabilecek bir hata.
    """
    for spec in ("PEMF_Backend_onedir.spec",):
        metin = (_KOK / "tools" / "build" / spec).read_text(encoding="utf-8")
        # C0 (PLAN-C §b C0-2): hedef TEK tablodan (`common/package_paths.FRONTEND_DIST`) — biçim sabit, DEĞER 'frontend/dist' kalmalı.
        from pemf_backend.common import package_paths

        assert package_paths.FRONTEND_DIST == "frontend/dist", package_paths.FRONTEND_DIST
        assert "datas.append((frontend_dir, _ps.hedef(_ps.PY.FRONTEND_DIST)))" in metin, (
            f"{spec}: paket İÇİ hedef yolu 'frontend/dist' olmaktan çıkmış — backend ve "
            "launcher orayı arar, kurulum arayüzsüz kalır."
        )
