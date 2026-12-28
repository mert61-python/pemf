# Author: mertaygn, cglrgrkn
"""TAŞINMIŞ DİZİN ADI ÇALIŞAN KODDA KALMAZ.

NE OLDU (2026-09-18): `pf/` → `apps/ui/` taşınırken dört ayrı yol biçimi düzeltildi ve
tüm süit (3112 test) YEŞİL döndü. Buna rağmen `build_mac.sh` içinde **çalışan kod**
kalmıştı:

    [[ -d pf ]] || die "pf/ (Expo frontend) yok."
    ( cd pf && npm ci --legacy-peer-deps && npm run export:web )
    cp -R pf/dist frontend/dist

Hiçbir kapı `.sh` dosyasındaki YALIN `pf`yi taramıyordu; bunu ancak izlenen tüm
dosyaları elle gezen bir karşıt-kanıt turu ortaya çıkardı. Etkisi: Mac paketi
4/7. adımda ölürdü — Windows'ta hiçbir zaman koşmadığı için de fark edilmezdi.

BU KAPININ KAPSAMI BİLEREK DAR: yalnız **çalıştırılan** dosyalar (.sh/.ps1/.py/.yml/.spec).
Belgelerdeki bayat yol kozmetiktir; betikteki bayat yol build'i kırar. Tarihli denetim
kayıtları (CHANGELOG, DEPO-DENETIMI-*) o günün durumunu anlatır — onlar dokunulmaz.
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

import pytest

from pemf_testkit import kok, suit_yollari, suit_yolu_mu
from pemf_testkit.shared.moved_dir_not_in_live_code import TASINMIS_ASSETS

KOK = kok()

# Taşınmış dizinler: eski ad -> yeni ad. Yeni bir taşıma yapıldığında buraya eklenir.
TASINMIS = {
    "pf": "frontend/ui",  # 09-18 `apps/ui`, C6 `frontend/ui`
    "pemf-vet-web": "frontend/web",
}

# ⚠️ SABİT SAYAÇ (depo deseni): listeden bir giriş SİLMEK kapıyı sessizce boşaltırdı.
TASINMIS_SAYISI = 2

# D5.30 (B-10.260): F4 taşıması (2026-09-18) — `servers/ services/ database/ utils/ controllers/` → `backend/server/src/pemf_backend/`. Bu adlar
# Python'da İMPORT adı olarak yaşar (`from utils.x import`) ve başka ağaçlarda meşru yol parçasıdır (`frontend/ui/src/services`),
# bu yüzden YALNIZ Python OLMAYAN çalışan dosyalarda (kabuk / PowerShell / CI yml / bat) ve yol biçiminde aranır:
# önünde `[\w.$/\\-]` olmayan `<ad>/` (ör. `cp -R servers/x`; `backend/server/src/pemf_backend/` YAKALANMAZ) ve `cd <ad>` / `-d <ad>`.
TASINMIS_KABUK = {
    "servers": "backend/server/src/pemf_backend (C8: işe göre alt klasör)",
    "services": "backend/server/src/pemf_backend (C8: işe göre alt klasör)",
    "database": "backend/server/src/pemf_backend/database",
    "utils": "backend/server/src/pemf_backend (C8: işe göre alt klasör)",
    "controllers": "backend/server/src/pemf_backend (C8: işe göre alt klasör)",
}
TASINMIS_KABUK_SAYISI = 5
# C3 (istem 91 · PLAN-C §a, 2026-12-26): kök `supabase/` · `deploy/` · `docker/` → `infra/`. Bu üç ad kodda başka anlamda da yaşar
# (paket içi `_internal/deploy`, EXE yanı `deploy\$Mode.env`, `import supabase`, `frontend/ui/supabase`) → bütün çalışan dosyalarda ama YALNIZ
# depo köküne giden yol biçimleri aranır (`_infra_desenleri`).
TASINMIS_INFRA = {
    "supabase": "infra/supabase",
    "deploy": "infra/deploy",
    "docker": "infra/docker",
}
TASINMIS_INFRA_SAYISI = 3
TASINMIS_ASSETS_SAYISI = 3
# C5 (istem 91 · PLAN-C §a, 2026-12-26): `scripts/` · `build_tools/` · kök `i18n/` → `tools/{build,ci,dev,i18n,release}` (ürün betikleri →
# `backend/server/scripts`). `build_tools` benzersizdir → her biçimde aranır; `scripts` (package.json, `apps/*/scripts`) ve `i18n`
# (`frontend/ui/src/i18n`, `launcher/i18n`, paket içi `_internal/i18n`) başka anlamda da yaşar → YALNIZ depo köküne giden biçimler.
TASINMIS_TOOLS = {
    "build_tools": "tools/build",
    "scripts": "tools/{build,ci,dev,release} · backend/server/scripts",
    "i18n": "tools/i18n",
}
TASINMIS_TOOLS_SAYISI = 3
#: Eskiden `tools/` kökünde duran geliştirici araçları → `tools/dev/` (`recovery.py` + `support_cli.py` ÜRÜN: yerinde).
TASINMIS_ARACLAR = (
    "com_sniffer",
    "e2e_full",
    "e2e_ortam",
    "e2e_smoke",
    "generate_test_data",
    "ikiz_veri_uret",
    "odak_frekans_tablosu",
    "organize_resources",
    "stm32_simulator",
)
# C6 (istem 91 · PLAN-C §a, 2026-12-26): `apps/ui` · `apps/web` · DEMA → `frontend/{ui,web,dema-simulator}`; kök `frontend/dist` AYNASI kalktı.
# DEMA adı ve `frontend/dist` PAKET İÇİNDE yaşamaya devam eder (`_internal/…`, `package_paths.DEMA_DIST` / `FRONTEND_DIST`) → bu ikisinde
# yalnız KAYNAK ağacına giden biçimler aranır.
TASINMIS_FRONTEND = {
    "apps/ui": "frontend/ui",
    "apps/web": "frontend/web",
    "dema-terapi-simülatörü": "frontend/dema-simulator",
    "frontend/dist": "frontend/ui/dist",
}
TASINMIS_FRONTEND_SAYISI = 4
# C8 (istem 91 · Y770, 2026-12-27): `apps/backend` düzleştirmesi bitti — sunucu `backend/server/src/pemf_backend/<14 klasör>`; kök `config/` ·
# `bin/` · `moduller/` → `backend/server/`; `pemf_gui/config.py` → `pemf_backend.config`. `config/…`, `bin/…`, `moduller/…` PAKET İÇİNDE aynı
# adla yaşar (`paket_yollari`) → bu üçünde yalnız DEPO köküne giden biçimler aranır. Çıplak içe aktarma adları her Python dosyasında aranır.
TASINMIS_BACKEND = {
    "apps/backend": "backend/server/src/pemf_backend",
    "apps/ikiz": "frontend/digital-twin",
    "pemf_gui": "backend/server/src/pemf_backend/config.py",
    "config": "backend/server/config",
    "bin": "backend/server/bin",
    "moduller": "backend/server/modules",
}
TASINMIS_BACKEND_SAYISI = 6
#: Eskiden üst düzey olan paketler: artık yalnız `pemf_backend.<klasör>` altında alınır (`from utils.x import …` → ModuleNotFoundError).
_ESKI_PAKETLER = r"(?:servers|services|controllers|utils|pemf_gui)"
#: TR tabanı / kapsam defteri göç öncesi yolla mühürlü: `tools/i18n/common.py`nin eski → yeni çeviri satırı (dosya dosya, 60'tan çok).
_CEVIRI_SATIRI = re.compile(
    r'^(?:\("apps/(?:backend|ikiz)/[^"]*", "(?:backend/server/src/pemf_backend|frontend/digital-twin)/[^"]*"\),|"apps/(?:backend|ikiz)/[^"]*",)$'
)
KABUK_UZANTILAR = {".sh", ".bash", ".ps1", ".psm1", ".yml", ".yaml", ".bat", ".cmd"}

CALISAN_UZANTILAR = {".sh", ".ps1", ".psm1", ".py", ".yml", ".yaml", ".spec", ".bat", ".cmd"}

# `pf` üç meşru anlamda geçer ve hiçbiri DİZİN değildir:
#   • CLI kimliği   — `--hedef pf`, `HEDEFLER["pf"]`, `a.hedef == "pf"`, `--pf-dist`
#   • bu kapının kendi tablosu
#   • `pemf`, `.pfx`, `pf_` gibi daha uzun kelimelerin parçası (desen zaten sınır arıyor)
MUAF_DOSYALAR = {
    "tools/ci/tests/test_moved_dir_not_in_live_code.py",
    "tools/ci/responsive_gate.py",  # `--hedef pf` = KİMLİK (baseline anahtarı), dizin değil
    "tools/ci/tests/test_C6_frontend_tree_one_spot.py",  # eski → yeni çeviriyi (TR tabanı, sır arşivi) eski adla sınayan kapı
}

#: Eski adı BİLEREK taşıyan tablo satırları (eski → yeni çeviri / Y3'e kadar kırık bağlantı): dosya → kod satırının TAMAMI. Kullanılmayan
#: satır da KIRMIZI (tablo kalkınca muafiyet bayatlamasın).
MUAF_SATIRLAR = {
    "tools/testkit/src/pemf_testkit/shared/moved_dir_not_in_live_code.py": (  # bu kapının paylaşılan tablosu (C7)
        '"release_assets": "assets/models (ağırlıklar) · assets/release (APK, kurucu EXE, stlink, stm32prog)",',
        '"pemf-app-packages": "assets/release",',
        '"pemf_gui/resources": "assets/brand",',
    ),
    "backend/server/src/pemf_backend/modules/module_driver.py": (  # geliştirici şablonunun sürücüsü bu adı içe aktarır (dış sözleşme)
        'SURUCU_KALIBI_ESKI_ADI = "servers.modul_surucu"',
    ),
    "tools/i18n/common.py": ('("apps/ui/", "frontend/ui/"),', '("apps/web/", "frontend/web/"),'),
    "tools/build/secrets_backup.py": (
        '"apps/ui/android/keystore.properties": "frontend/ui/android/keystore.properties",',
        '"pf/android/keystore.properties": "frontend/ui/android/keystore.properties",',
    ),
    "tools/ci/tests/test_readme_all_paths_resolve_S242_6.py": (  # pakete giren README'nin (DEPS katmanı) eski yolu anması
        '("web_static/README.md", "apps/backend/utils/paket_yollari.py"): (',
    ),
    "tools/ci/tests/test_readme_link_and_count_not_stale.py": (
        'Y3E_KADAR_KIRIK = {("templates/README.md", "../apps/ui/README.md"), ("web_static/README.md", "../apps/ui/README.md")}',
    ),
}

# SHP-13 KAPI (istem 136 G5-K): `frontend.yml` uygulamanın görünüm kapısını `responsive_gate.py --hedef pf` ile koşar. Dosyayı MUAF
# yapmak (CI dosyası = eski `cd pf` gerilemesinin en olası yeri) kapıyı boşaltırdı → yalnız bu CLI SÖZCÜĞÜ satırdan ayıklanır; arkasından
# yol gelen biçim (`--hedef pf/dist`) ve satırın geri kalanı (`&& cd pf`) AYNEN aranır.
CLI_KIMLIGI = re.compile(r"--hedef[ =]pf(?![\w./\\-])")


def _izlenen_dosyalar(depo: Path = KOK) -> list[str]:
    """İzlenen TÜM dosyalar. D5.30 (B-10.262): `git ls-files` (`-z`siz) aksanlı yolu TIRNAKLI + sekizli kaçışlı verir
    (`"dema-terapi-sim\\303\\274lat…/x.sh"`) → uzantısı `.sh"` olur ve dosya SESSİZCE elenirdi. `-z` + UTF-8 çözümü."""
    ch = subprocess.run(["git", "ls-files", "-z"], cwd=depo, capture_output=True, timeout=120)
    if ch.returncode != 0:
        pytest.skip("git deposu değil")
    return [x.decode("utf-8") for x in ch.stdout.split(b"\x00") if x]


def _izlenen_calisan_dosyalar() -> list[str]:
    yollar = []
    for ad in _izlenen_dosyalar():
        if not ad or ad in MUAF_DOSYALAR:
            continue
        # Taşınan ağacın KENDİ içindeki dosyalar konu dışı (kendi göreli yollarını kullanırlar); oradaki test kökü depo kökünden yol yazar → taranır.
        if any(ad.startswith(f"{yeni}/") for yeni in TASINMIS.values()) and not suit_yolu_mu(ad):
            continue
        if Path(ad).suffix.lower() in CALISAN_UZANTILAR:
            yollar.append(ad)
    return yollar


def _desen(eski: str) -> re.Pattern[str]:
    """Eski dizin adını YOL olarak arar.

    Yakalar:  `cd pf`, `pf/dist`, `pf\\app.json`, `-d pf`, `"pf"`, `'pf'`, `../pf`
    Yakalamaz: `pemf`, `pf_kalan`, `mypf`, `.pfx`  (kelime sınırı + ayraç şartı)
    """
    a = re.escape(eski)
    return re.compile(
        rf"(?<![\w.-]){a}(?=[/\\])"  # ayraçla biten yol parçası:  pf/dist  pf\app.json
        rf"|(?<![\w.-]){a}(?![\w./\\-])",  # yalın/tırnaklı tam kelime:  cd pf   "pf"
    )


def yorumsuz(satir: str, kabuk: bool = False) -> str:
    """Satırın KOD kısmını döndürür — `#`ten sonrası atılır.

    ⚠️ 7. KEZ AYNI TUZAK (2026-09-18): kapının ilk hâli .py/.ps1/.spec içindeki
    YORUMLARI ihlal sayıyordu ve 10'dan fazla yanlış-kırmızı verdi — üstelik bir kısmı
    tam da taşımayı ANLATAN açıklamalardı ("`pf/`den taşındı"). Bu kapının konusu
    çalıştırılan satırdır; yorum bayatlarsa kimse yanlış yola gitmez.

    Tırnak-farkındadır: `"#kanal"` gibi dize içi `#` yorum sayılmaz — yoksa kapı
    kendi kapsamını sessizce daraltırdı.

    D5.30 (B-10.261) `kabuk=True` (bash / PowerShell / YAML / bat): `#` YALNIZ sözcük başında (satır başı ya da boşluktan sonra)
    yorumdur — `${#PWD}`, `$#`, `a#b` yorum DEĞİLDİR. Eski kural `[ ${#PWD} -gt 0 ] && cd pf` satırını `[ $` noktasında kesip
    ARKASINDAKİ `cd pf`yi görünmez yapıyordu.
    """
    tirnak = None
    for i, ch in enumerate(satir):
        if tirnak:
            if ch == tirnak:
                tirnak = None
        elif ch in ("'", '"'):
            tirnak = ch
        elif ch == "#" and (not kabuk or i == 0 or satir[i - 1].isspace()):
            return satir[:i]
    return satir


def _kabuk_desenleri(eski: str) -> list[re.Pattern[str]]:
    """F4 adları için kabuk / CI dosyalarındaki YOL kullanımı (bkz. `TASINMIS_KABUK`)."""
    a = re.escape(eski)
    return [
        re.compile(r"(?<![\w.$/\\-])" + a + r"(?=[/\\])"),
        re.compile(r"(?:\bcd|-[dfe])\s+[\"']?(?:\./)?" + a + r"[\"']?(?![\w./\\-])"),
        # CI / compose: `working-directory: services`, `context: ./utils` (yalın değer)
        re.compile(r"\b(?:working-directory|context|cwd|path|dir)\s*:\s*[\"']?(?:\.{1,2}/)*" + a + r"[\"']?\s*$"),
    ]


def _infra_desenleri(eski: str) -> list[re.Pattern[str]]:
    """C3 adları için DEPO yolu biçimleri (bkz. `TASINMIS_INFRA`)."""
    a = re.escape(eski)
    return [
        # depo köküne göreli: `deploy/device.env`, `-f docker/docker-compose.vault.yml` (`_internal/deploy/…`, `@supabase/…` YAKALANMAZ)
        re.compile(r"(?<![\w.$/\\@-])" + a + r"/(?=[\w*{$])"),
        # `KOK / "deploy"` · `parents[1] / "deploy"` · `os.path.join(project_path, 'deploy')`
        re.compile(r"(?:(?<![A-Za-z])_?KOK\w*|\bkok|parents\[\d\]|\.parent)\)?\s*/\s*[\"']" + a + r"[\"'/\\]"),
        re.compile(r"\bjoin\(\s*(?:project_path|GUII|_?KOK|kok)\s*,\s*[\"']" + a + r"[\"'/\\]"),
        # betikten depo köküne: `"..\deploy\$Mode.env"`, `"../../../supabase"`
        re.compile(r"\.\.[\\/]+" + a + r"(?=[\\/\"'])"),
        # `cd deploy`, `-d docker`, `working-directory: deploy`
        *_kabuk_desenleri(eski)[1:],
    ]


def _assets_desenleri(eski: str) -> list[re.Pattern[str]]:
    """C4 adları için yol biçimleri (bkz. `TASINMIS_ASSETS`). `<commit>:pemf-app-packages/…` (`git show`) eski commit'in yoludur."""
    if "/" in eski:
        ust, alt = eski.split("/")
        return [
            re.compile(r"(?<![\w/\\-])" + ust + r"[/\\]+" + alt + r"(?![\w-])"),
            re.compile(r"\.\.[/\\]+" + ust + r"[/\\]+" + alt + r"(?![\w-])"),
            re.compile(r"(?<!base_dir / )[\"']" + ust + r"[\"']\s*[,/]\s*[\"']" + alt + r"[\"'/\\]"),
        ]
    return [re.compile(r"(?<![\w:-])" + re.escape(eski) + r"(?![\w-])")]


def _tools_desenleri(eski: str) -> list[re.Pattern[str]]:
    """C5 adları için yol / modül biçimleri (bkz. `TASINMIS_TOOLS`). `<commit>:scripts/…` (`git show`) eski commit'in yoludur."""
    a = re.escape(eski)
    if eski == "build_tools":
        return [re.compile(r"(?<![\w:-])" + a + r"(?![\w-])")]
    ortak = [
        # `stm_unipolar_senkronla.py` taşınmadı, SİLİNDİ: belgeler eski adıyla anar
        re.compile(r"(?<![\w.$/\\@:-])" + a + r"[/\\]+(?!stm_unipolar_senkronla)(?=[\w*{$])"),
        # `Path(ceviri.__file__).resolve().parents[1] / "i18n"` = sunucunun KENDİ kataloğu (backend/server/src/pemf_backend/i18n), depo kökü değil
        re.compile(
            r"(?:(?<![A-Za-z])_?KOK\w*|\bkok|(?<!ceviri\.__file__\)\.resolve\(\)\.)parents\[\d\]|\.parent)\)?\s*/\s*[\"']"
            + a
            + r"[\"'/\\]"
        ),
        re.compile(r"\bjoin\(\s*(?:project_path|GUII|_?KOK|kok)\s*,\s*[\"']" + a + r"[\"'/\\]"),
        # `..\..\scripts\x` · `../../i18n/x`; regex metnindeki `\.\./\.\./i18n` (launcher içi göreli) yakalanmaz
        re.compile(r"(?<![\w.\\/-])(?:\.{1,2}[\\/]+)+" + a + r"[\\/]+(?=[\w*{$])"),
        *_kabuk_desenleri(eski)[1:],
    ]
    if eski == "scripts":  # `from scripts.x import` · `import scripts` · `-m scripts.x`
        ortak += [re.compile(r"\bfrom scripts(?:\.\w+)* import\b|\bimport scripts\b|-m scripts\.")]
    return ortak


_KOK_IFADESI = r"(?:(?<![A-Za-z])_?KOK\w*|\bkok|parents\[\d\]|\.parent)\)?\s*/\s*"


def _frontend_desenleri(eski: str, kabuk: bool) -> list[re.Pattern[str]]:
    """C6 adları için yol biçimleri (bkz. `TASINMIS_FRONTEND`). `<commit>:apps/ui/…` (`git show`) eski commit'in yoludur."""
    ust, _, alt = eski.partition("/")
    if ust == "apps":
        return [
            re.compile(r"(?<![\w:-])apps[/\\]+" + alt + r"(?![\w-])"),
            re.compile(r"[\"']apps[\"']\s*[,/]\s*[\"']" + alt + r"[\"'/\\]"),
        ]
    if ust == "frontend":
        kok = [re.compile(_KOK_IFADESI + r"[\"']frontend(?:[\"']\s*/\s*[\"']|[/\\]+)dist[\"'/\\]")]
        return kok + ([re.compile(r"(?<![\w./\\-])frontend[/\\]+dist(?![\w-])")] if kabuk else [])
    return [
        re.compile(r"(?<![\w/\\-])dema-terapi-sim\w*[/\\]+(?!dist(?![\w-]))[\w.]"),  # paket içi yalnız `…/dist`tir
        re.compile(
            r"[\"']dema-terapi-sim(?:\w*[\"']|\*)"
        ),  # yalın ad: `KOK / "dema-…"`, `cd "dema-…"`, `-like "dema-terapi-sim*"`
        re.compile(_KOK_IFADESI + r"[\"']dema-terapi"),
        *([re.compile(r"(?<![\w/\\-])dema-terapi-sim")] if kabuk else []),  # kabuk / CI paket içi yolu hiç anmaz
    ]


def _backend_desenleri(eski: str) -> list[re.Pattern[str]]:
    """C8 adları için yol / modül biçimleri (bkz. `TASINMIS_BACKEND`). `<commit>:apps/backend/…` (`git show`) eski commit'in yoludur."""
    ust, _, alt = eski.partition("/")
    if alt:
        return [
            re.compile(r"(?<![\w:-])" + ust + r"[/\\]+" + alt + r"(?![\w-])"),
            re.compile(r"[\"']" + ust + r"[\"']\s*[,/]\s*[\"']" + alt + r"[\"'/\\]"),
        ]
    if eski == "pemf_gui":
        # `~/.pemf_gui` (kullanıcı klasörü), `PEMF_GUI` (kimlik kasası adı) ve `utils.pemf_gui_x` meşrudur
        return [
            re.compile(_KOK_IFADESI + r"[\"']pemf_gui[\"'/\\]"),
            re.compile(r"(?<![\w.:/\\-])pemf_gui[/\\]+(?=[\w*{$])"),
        ]
    a = re.escape(eski)
    return [
        # yerel `kok / "bin"` (Git Bash kökü, örnek ağaç) ve `parents[N]` (kök çapası kapılarının işi) bilerek dışarıda
        re.compile(r"(?:(?<![A-Za-z])_?KOK\w*|\bkok\(\))\s*/\s*[\"']" + a + r"[\"'/\\]"),
        re.compile(r"\bjoin\(\s*(?:project_path|GUII|_?KOK|kok)\s*,\s*[\"']" + a + r"[\"'/\\]"),
    ]


_ESKI_IMPORT = re.compile(r"^\s*(?:from " + _ESKI_PAKETLER + r"(?:\.\w+)* import\b|import " + _ESKI_PAKETLER + r"\b)")
_ARAC_DESENI = re.compile(r"(?<![\w-])tools(?:[/\\.]+|[\"']\s*[,/]\s*[\"'])(?:" + "|".join(TASINMIS_ARACLAR) + r")\b")


def docstring_satirlari(metin: str) -> set[int]:
    """Python docstring'lerinin kapladığı satır numaraları.

    ⚠️ Yorum ayıklama YETMEDİ: bu deponun test dosyaları uzun Türkçe ANLATI docstring'leri
    taşıyor ve 4'ü eski dizin adını geçmişi anlatmak için anıyor. `#` ayıklayıcı onları
    görmez. Docstring tanım gereği çalıştırılmaz — kapsam dışıdır. Ayıklama `ast` ile
    yapılır; kaba üç-tırnak taraması GERÇEK yol dizelerini de yerdi.
    """
    import ast
    import warnings

    try:
        with warnings.catch_warnings():  # depoda birkaç dosyada ham `\s` var; konumuz değil
            warnings.simplefilter("ignore", DeprecationWarning)
            agac = ast.parse(metin)
    except SyntaxError:
        return set()
    satirlar: set[int] = set()
    for dugum in ast.walk(agac):
        if not isinstance(dugum, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        govde = getattr(dugum, "body", None)
        if not govde:
            continue
        ilk = govde[0]
        if isinstance(ilk, ast.Expr) and isinstance(ilk.value, ast.Constant) and isinstance(ilk.value.value, str):
            satirlar.update(range(ilk.lineno, (ilk.end_lineno or ilk.lineno) + 1))
    return satirlar


def taranan_kod(satir: str, kabuk: bool) -> str:
    """Satırın aranan kısmı: yorumsuz KOD, `--hedef pf` CLI sözcüğü ayıklanmış (bkz. `CLI_KIMLIGI`)."""
    return CLI_KIMLIGI.sub("--hedef <kimlik>", yorumsuz(satir, kabuk=kabuk))


def _ihlaller() -> dict[str, list[str]]:
    bulgu: dict[str, list[str]] = {}
    for rel in _izlenen_calisan_dosyalar():
        try:
            metin = (KOK / rel).read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError) as e:  # D5.30: okunamayan çalışan dosya ATLANMAZ — ölçülmedi demektir
            bulgu.setdefault(rel, []).append(f"OKUNAMADI ({type(e).__name__}) — kapı bu dosyayı ölçemedi")
            continue
        atlanan = docstring_satirlari(metin) if rel.endswith((".py", ".spec")) else set()
        kabuk = Path(rel).suffix.lower() in KABUK_UZANTILAR
        desenler = [_desen(eski) for eski in TASINMIS] + [d for eski in TASINMIS_INFRA for d in _infra_desenleri(eski)]
        desenler += [d for eski in TASINMIS_ASSETS for d in _assets_desenleri(eski)]
        desenler += [d for eski in TASINMIS_TOOLS for d in _tools_desenleri(eski)] + [_ARAC_DESENI]
        if kabuk:
            desenler += [d for eski in TASINMIS_KABUK for d in _kabuk_desenleri(eski)]
        desenler += [d for eski in TASINMIS_FRONTEND for d in _frontend_desenleri(eski, kabuk)]
        desenler += [d for eski in TASINMIS_BACKEND for d in _backend_desenleri(eski)]
        if rel.endswith(".py"):
            desenler.append(_ESKI_IMPORT)
        for no, satir in enumerate(metin.splitlines(), 1):
            if no in atlanan:
                continue
            if rel == "tools/i18n/common.py" and _CEVIRI_SATIRI.match(satir.strip()):
                continue
            kod = taranan_kod(satir, kabuk)
            if any(d.search(kod) for d in desenler) and satir.strip() not in MUAF_SATIRLAR.get(rel, ()):
                bulgu.setdefault(rel, []).append(f"{no}: {satir.strip()[:100]}")
    return bulgu


def test_KRITIK_tasinmis_dizin_adi_calisan_kodda_YOK():
    """🔴 ASIL REGRESYON: taşıma sonrası betikte kalan eski yol → o platformda build ÖLÜR."""
    dosyalar = _izlenen_calisan_dosyalar()
    assert len(dosyalar) > 100, f"tarama çok dar ({len(dosyalar)}) — kapı boş dönüyor olabilir"
    kor = [k for k in suit_yollari() if not any(d.startswith(f"{k}/") for d in dosyalar)]
    assert not kor, f"taşınmış ağacın içindeki test kökü taranmıyor: {kor}"

    bulgu = _ihlaller()
    assert not bulgu, (
        "Taşınmış dizin adı ÇALIŞAN kodda duruyor:\n"
        + "\n".join(f"  {k}\n    " + "\n    ".join(v) for k, v in sorted(bulgu.items()))
        + f"\nEşleme: {TASINMIS | TASINMIS_INFRA | TASINMIS_ASSETS | TASINMIS_TOOLS | TASINMIS_FRONTEND | TASINMIS_BACKEND}. Bu satırlar çalıştıklarında var olmayan yola giderler."
    )


def test_KARSIT_KANIT_kapi_gercekten_yakaliyor():
    """Kapı boş geçmiyor: `build_mac.sh`in 2026-09-18'deki bozuk hâli YAKALANMALI."""
    d = _desen("pf")
    for bozuk in (
        '[[ -d pf ]] || die "pf/ (Expo frontend) yok."',
        "( cd pf && npm ci --legacy-peer-deps )",
        "cp -R pf/dist frontend/dist",
        "  working-directory: pf",
        r'$FrontendDir = Join-Path $ProjectRoot "pf"',
        "context: ../pf",
        'Info "pf web export -> frontend\\dist kopyalandi."',
    ):
        # ⚠️ `yorumsuz`tan GEÇİRİLEREK ölçülür: yorum ayıklama kapıyı KÖRLEŞTİRMEMELİ.
        assert d.search(yorumsuz(bozuk)), f"kapı KAÇIRIYOR: {bozuk}"

    dw = _desen("pemf-vet-web")
    assert dw.search(yorumsuz("cd pemf-vet-web && npm run build")), "web taşıması KAÇIRILIYOR"


@pytest.mark.parametrize("eski", sorted(TASINMIS_ASSETS))
def test_KRITIK_C4_eski_kokte_IZLENEN_dosya_KALMAZ(eski):
    """Eski ada yeniden eklenen dosya iki yerde kaynak doğurur (taşıma sonrası dal birleştirmesinin en olası kazası)."""
    kalan = sorted(y for y in _izlenen_dosyalar() if y.startswith(eski + "/"))
    assert not kalan, f"eski kökte izlenen dosya: {kalan[:5]} — yeni yeri: {TASINMIS_ASSETS[eski]}"


@pytest.mark.parametrize("eski", sorted(TASINMIS_TOOLS))
def test_KRITIK_C5_eski_kokte_IZLENEN_dosya_KALMAZ(eski):
    kalan = sorted(y for y in _izlenen_dosyalar() if y.startswith(eski + "/"))
    assert not kalan, f"eski kökte izlenen dosya: {kalan[:5]} — yeni yeri: {TASINMIS_TOOLS[eski]}"
    kok_araci = sorted(y for y in _izlenen_dosyalar() if y.count("/") == 1 and y.startswith("tools/"))
    assert kok_araci == ["tools/README.md", "tools/__init__.py"], (
        f"tools/ kökünde betik durmaz (araçlar alt dizinde, ürün alt komutları C8'de `pemf_backend`de): {kok_araci}"
    )


@pytest.mark.parametrize(
    "yol", ["build_tools/_static_password.py", "tools/build/_static_password.py", "build_tools/tools/Autologon64.exe"]
)
def test_KRITIK_C5_SIR_dosyasi_ESKI_ve_YENI_yolda_yok_sayilir(yol):
    """Kaynak şifreleme parolası git dışıdır; birleşme günü elle taşınana dek eski adında durur → `git add -A` onu sahnelememeli."""
    r = subprocess.run(["git", "check-ignore", "-q", "--no-index", yol], cwd=KOK, timeout=60)
    assert r.returncode == 0, f"SIR / git dışı dosya artık yok sayılmıyor: {yol}"


@pytest.mark.parametrize("eski", sorted(TASINMIS_FRONTEND))
def test_KRITIK_C6_eski_kokte_IZLENEN_dosya_KALMAZ(eski):
    kalan = sorted(y for y in _izlenen_dosyalar() if y.startswith(eski + "/"))
    assert not kalan, f"eski kökte izlenen dosya: {kalan[:5]} — yeni yeri: {TASINMIS_FRONTEND[eski]}"


@pytest.mark.parametrize(
    "yol",
    [
        "apps/ui/android/keystore.properties",
        "frontend/ui/android/keystore.properties",
        "apps/ui/android/app/release.jks",
        "apps/ui/android/local.properties",  # bunu ve `.expo`yu eski yerde YALNIZ `/apps/ui/` kuralı korur
        "apps/ui/.expo/devices.json",
        "apps/web/.vercel/project.json",
        "frontend/web/.vercel/project.json",
        "apps/web/.env.local",
        "apps/ui/node_modules/x/index.js",
        "dema-terapi-simülatörü/node_modules/x/index.js",
        "frontend/dist/index.html",
        "frontend/web/.env.local",
    ],
)
def test_KRITIK_C6_SIR_dosyasi_ESKI_ve_YENI_yolda_yok_sayilir(yol):
    """APK imza parolası ve site sırları git dışıdır; onları koruyan ALT `.gitignore`lar kaynakla birlikte taşındı → birleşme günü elle
    taşınana dek eski yerde duran dosyayı artık yalnız KÖK kural korur (`git add -A` sırrı sahnelememeli)."""
    r = subprocess.run(["git", "check-ignore", "-q", "--no-index", yol], cwd=KOK, timeout=60)
    assert r.returncode == 0, f"SIR / git dışı dosya yok sayılmıyor: {yol}"


@pytest.mark.parametrize("eski", ["apps", *sorted(e for e in TASINMIS_BACKEND if "/" not in e)])
def test_KRITIK_C8_eski_kokte_IZLENEN_dosya_KALMAZ(eski):
    kalan = sorted(y for y in _izlenen_dosyalar() if y.startswith(eski + "/"))
    assert not kalan, (
        f"eski kökte izlenen dosya: {kalan[:5]} — yeni yeri: backend/server/ (ikiz: frontend/digital-twin)"
    )


@pytest.mark.parametrize(
    "yol",
    [
        "config/config.json",
        "config/credentials/mqtt.json",
        "bin/cloudflared/cloudflared.exe",
        "backend/server/config/config.json",
        "backend/server/config/credentials/mqtt.json",
        "backend/server/bin/cloudflared/cloudflared.exe",
    ],
)
def test_KRITIK_C8_SIR_dosyasi_ESKI_ve_YENI_yolda_yok_sayilir(yol):
    """Geliştirici makinesinin ayarı ve cihaz kimlikleri git dışıdır; birleşme günü elle taşınana dek eski yerde durur."""
    r = subprocess.run(["git", "check-ignore", "-q", "--no-index", yol], cwd=KOK, timeout=60)
    assert r.returncode == 0, f"SIR / git dışı dosya yok sayılmıyor: {yol}"


@pytest.mark.parametrize("yol", ["release_assets/ai_models/ai_hub/x/y.json", "pemf-app-packages/base-katman-seti.json"])
def test_KRITIK_C4_birlesme_gununde_eski_yerdeki_agirlik_GIT_STATUSA_dusmez(yol):
    """Git dışı ~3,9 GB, elle taşınana dek eski adında durur; `git add -A` onu sahnelememeli."""
    r = subprocess.run(["git", "check-ignore", "-q", "--no-index", yol], cwd=KOK, timeout=60)
    assert r.returncode == 0, f"eski yerdeki git dışı dosya artık yok sayılmıyor: {yol}"


def test_KARSIT_KANIT_yorum_ayiklama_KODU_kesmiyor():
    """Yorum ayıklayıcı fazla yemiyor: dize içi `#` kodu kesmemeli."""
    assert yorumsuz('curl "https://x/y#frag" && cd pf') == 'curl "https://x/y#frag" && cd pf'
    assert yorumsuz("cd pf  # frontend/ui'ye taşındı") == "cd pf  "
    assert yorumsuz("# cd pf") == ""
    # Kapının asıl kanıtı: YORUM kırmızı vermez ama AYNI metin KOD olarak verir.
    d = _desen("pf")
    assert not d.search(yorumsuz("# eskiden pf/dist okunuyordu")), "yorum ihlal sayılıyor"
    assert d.search(yorumsuz("cp -R pf/dist frontend/dist")), "kod kaçırılıyor"


def test_KARSIT_KANIT_docstring_ayiklama_KOD_DIZESINI_kesmiyor():
    """Docstring ayıklayıcı yalnız docstring'i yer; aynı dosyadaki KOD dizesi korunur.

    Bu, kapının en kolay körelme yoludur: üç-tırnak gören her şeyi atlamak, gerçek
    `Path("pf") / "dist"` satırını da kapsam dışına çıkarırdı.
    """
    ornek = '"""Bu docstring pf/dist anlatır."""\nyol = "pf/dist"\nbaska = """pf/x"""\n'
    atlanan = docstring_satirlari(ornek)
    assert 1 in atlanan, "modül docstring'i ayıklanmıyor — kapı yanlış kırmızı verir"
    assert 2 not in atlanan, "KOD satırı docstring sanıldı — kapı körelir"
    # 3. satır bir atama değeri; docstring DEĞİL → taranmaya devam etmeli.
    assert 3 not in atlanan, "üç-tırnaklı DEĞER docstring sanıldı — kapı körelir"


def test_KARSIT_KANIT_C8_desenleri_KODU_yakalar_MESRU_adi_yakalamaz():
    def yakalar(satir):
        return any(d.search(satir) for e in TASINMIS_BACKEND for d in _backend_desenleri(e)) or bool(
            _ESKI_IMPORT.search(satir)
        )

    for bozuk in (
        'BACKEND = KOK / "apps" / "backend"',
        'p = "apps/backend/servers/api_server.py"',
        r'$b = Join-Path $k "apps\backend"',
        'cp -R apps/ikiz/dist x',
        'yol = KOK / "pemf_gui" / "config.py"',
        'python pemf_gui/config.py',
        'c = KOK / "config" / "config.json.template"',
        'b = os.path.join(project_path, "bin", "nssm")',
        'm = KOK / "moduller"',
        'from utils.secrets_manager import get_secret',
        '    from pemf_gui import config',
        'import servers.api_server',
    ):
        assert yakalar(bozuk), f"kapı KAÇIRIYOR: {bozuk}"
    for temiz in (
        'BACKEND = KOK / "backend" / "server" / "src" / "pemf_backend"',
        'c = KOK / "backend" / "server" / "config"',
        'legacy = os.path.join(os.path.expanduser("~"), ".pemf_gui")',
        'keyring.get_password("PEMF_GUI", ad)',
        'Path(sys._MEIPASS) / "bin" / "mosquitto"',
        'resource_path("config/config.json")',
        'from pemf_backend.common.path_utils import resource_path',
        'git show 5509697f:apps/backend/servers/auth.py',
        'from google.protobuf import service',
    ):
        assert not yakalar(temiz), f"meşru kullanım yanlış kırmızı: {temiz}"


def test_KARSIT_KANIT_mesru_kullanim_YANLIS_KIRMIZI_vermez():
    """`pf` daha uzun adların parçası olarak her yerde geçer; kapı onlara dokunmamalı."""
    d = _desen("pf")
    for temiz in (
        "PEMF_ESP_ENABLED=1",
        "from tools.ci import pf_kalan",
        "sertifika.pfx dosyasi",
        "frontend/ui/dist",
        "pemf-vet-web.vercel.app",  # ⚠️ CANLI alan adı — asla yeniden adlandırılmaz
        "$LASTEXITCODE -ne 0",
    ):
        assert not d.search(temiz), f"YANLIŞ KIRMIZI: {temiz}"

    dw = _desen("pemf-vet-web")
    assert not dw.search("https://pemf-vet-web.vercel.app/api/health"), (
        "CANLI alan adı yol sanıldı — bu kapı deploy URL'sini bozmamalı"
    )


def test_KARSIT_KANIT_D5_30_F4_adlari_kabukta_YAKALANIR_importta_YAKALANMAZ():
    desenler = [d for eski in TASINMIS_KABUK for d in _kabuk_desenleri(eski)]
    for bozuk in (
        "( cd servers && npm ci )",
        "cp -R utils/x dist",
        '[[ -d controllers ]] || exit 1',
        "  working-directory: ./services",
    ):
        assert any(d.search(yorumsuz(bozuk, kabuk=True)) for d in desenler), f"F4 kabuk yolu KAÇIRILIYOR: {bozuk}"
    for temiz in (
        "from utils.x import y",
        "python backend/server/src/pemf_backend/common/x.py",
        "cd backend/server/src/pemf_backend/api",
        "$env:PEMF_DB = $database_url",
        "my_services/x",
    ):
        assert not any(d.search(yorumsuz(temiz, kabuk=True)) for d in desenler), f"YANLIŞ KIRMIZI: {temiz}"


def test_KARSIT_KANIT_C3_infra_depo_yolu_YAKALANIR_paket_ve_kurulum_yolu_YAKALANMAZ():
    """C3: eski kök yolunun beş biçimi yakalanır; paket içi / EXE yanı `deploy`, supabase paketi ve `frontend/ui/supabase` meşrudur."""
    desenler = [d for eski in TASINMIS_INFRA for d in _infra_desenleri(eski)]
    for bozuk in (
        'metin = (KOK / "deploy" / "device.env").read_text()',
        '_GOC = _KOK / "supabase" / "x.sql"',
        'hcl = (KOK_DIZIN / "docker" / "vault")',
        'env = (Path(__file__).resolve().parent.parent / "deploy" / "server.env")',
        'satir = (PS1.parents[1] / "deploy" / profil)',
        "deploy_dir = os.path.join(project_path, 'deploy')",
        r'(Join-Path $BetikDizini "..\deploy\$Mode.env")',
        'yama_yolu = (DB / "../../../supabase" / YAMA_ADI)',
        'print("docker compose -f docker/docker-compose.vault.yml up -d")',
        '    ("deploy/device.env", x),',
        "cd deploy",
        "  working-directory: docker",
    ):
        assert any(d.search(yorumsuz(bozuk)) for d in desenler), f"eski kök yolu KAÇIRILIYOR: {bozuk}"
    for temiz in (
        'KOK / "infra" / "deploy" / "device.env"',
        "os.path.join(project_path, 'infra', 'deploy')",
        '"PEMF_Backend/_internal/deploy",',
        r'(Join-Path $AppDir "_internal\deploy\$Mode.env"),',
        r'(Join-Path $AppDir "deploy\$Mode.env"),',
        r'(Join-Path $BetikDizini "..\infra\deploy\$Mode.env")',
        "import { createClient } from '@supabase/supabase-js'",
        "from supabase import create_client",
        '*(KOK / "frontend" / "ui" / "supabase").glob("*.sql"),',
        "npx vercel deploy --prod",
        "scp base.zip deploy@sunucu.invalid:/srv/",
    ):
        assert not any(d.search(yorumsuz(temiz)) for d in desenler), f"YANLIŞ KIRMIZI: {temiz}"


def test_KARSIT_KANIT_C4_assets_eski_yolu_YAKALANIR_yenisi_ve_git_gecmisi_YAKALANMAZ():
    """C4: model ağırlığı / yayın hazırlığı / görsel eski yolunun her ayraç biçimi yakalanır; yeni yol, eski commit'ten okuma ve
    `tools/dev/organize_resources.py`nin kendi dizini meşrudur."""
    desenler = [d for eski in TASINMIS_ASSETS for d in _assets_desenleri(eski)]
    for bozuk in (
        'KAYNAK = KOK / "release_assets" / "ai_models"',
        "_m = os.path.join(project_path, 'release_assets', 'ai_models_sha256.json')",
        r'$hedef = Join-Path $Depo "release_assets\ai_models"',
        'on = "release_assets/ai_models/"',
        '--hedef "$GITHUB_WORKSPACE/release_assets/ai_models"',
        "exclude: '^(release_assets/ai_models|firmware/stm32_pemf)/'",
        "OUTDIR = os.path.join(GUII, 'pemf-app-packages')",
        "$kartPaket = Join-Path $kok 'pemf-app-packages'",
        "python tools/release/make_manifest.py --dir pemf-app-packages",
        'ico = base / "pemf_gui" / "resources" / "icons"',
        "_icon = os.path.join(project_path, 'pemf_gui', 'resources', 'icons', 'x.ico')",
        r'SetupIconFile=..\pemf_gui\resources\icons\x.ico',
        'open("pemf_gui/resources/docs/k.pdf")',
    ):
        assert any(d.search(yorumsuz(bozuk)) for d in desenler), f"eski yol KAÇIRILIYOR: {bozuk}"
    for temiz in (
        'KAYNAK = KOK / "assets" / "models" / "ai_models"',
        "OUTDIR = os.path.join(GUII, 'assets', 'release')",
        '["git", "show", f"{YAYIN_242}:pemf-app-packages/manifest.json"]',
        'target_dir = base_dir / "pemf_gui" / "resources"',
        'hedef = "tools/pemf_gui/resources"',
        'from pemf_backend.config import ConfigManager',
        'def test_make_release_assets_x():',
    ):
        assert not any(d.search(yorumsuz(temiz)) for d in desenler), f"YANLIŞ KIRMIZI: {temiz}"


def test_KARSIT_KANIT_D5_30_bash_dolar_diyez_YORUM_SAYILMAZ():
    d = _desen("pf")
    assert d.search(yorumsuz("[ ${#PWD} -gt 0 ] && cd pf", kabuk=True)), (
        "${#…} yorum sanıldı — arkasındaki kod görünmez"
    )
    assert d.search(yorumsuz('[ $# -eq 0 ] && cd pf', kabuk=True)), "$# yorum sanıldı"
    assert not d.search(yorumsuz("echo x # cd pf", kabuk=True)), "gerçek kabuk yorumu ihlal sayıldı"


def test_KARSIT_KANIT_D5_30_aksanli_yollar_COZULUR(tmp_path):
    """`-z` + UTF-8: aksanlı izlenen yol tırnaksız ve gerçek adıyla listelenir. C9: depoda aksanlı ad kalmadı (son ikisi C6'da DEMA ağacı,
    C9'da `hücre.jpg` → `cell.jpg`) → AYNI işlev, aksanlı dosyası olan geçici bir git deposunda ölçülür."""
    aksanli = "simülatör/çalıştır.sh"
    (tmp_path / aksanli).parent.mkdir()
    (tmp_path / aksanli).write_text("cd pf\n", encoding="utf-8")
    (tmp_path / "duz.sh").write_text("cd pf\n", encoding="utf-8")
    for komut in (["init", "-q"], ["config", "core.quotepath", "true"], ["add", "-A"]):
        subprocess.run(["git", *komut], cwd=tmp_path, check=True, capture_output=True, timeout=60)
    assert sorted(_izlenen_dosyalar(tmp_path)) == ["duz.sh", aksanli], (
        "aksanlı yol çözülmüyor (tırnaklı / kaçışlı) — o dosyalar kapı dışı kalır"
    )
    izlenen = _izlenen_dosyalar()
    assert izlenen and all((KOK / y).is_file() for y in izlenen if not y.isascii())
    assert not [y for y in izlenen if y.startswith('"')], "tırnaklı (kaçışlı) yol kaldı"


def test_KARSIT_KANIT_SHP13_hedef_CLI_kimligi_ayiklanir_YOL_ve_satirin_kalani_YAKALANIR():
    """SHP-13 KAPI: `--hedef pf` (responsive_kapisi CLI kimliği) CI satırında yanlış kırmızı vermez; ama ayıklama yalnız O SÖZCÜK."""
    d = _desen("pf")
    for temiz in (
        "run: python3 tools/ci/responsive_gate.py --hedef pf --zorunlu --png-yok --pf-dist frontend/ui/dist",
        "python tools/ci/responsive_gate.py --hedef=pf",
        "x --hedef pf",
    ):
        assert not d.search(taranan_kod(temiz, kabuk=True)), f"YANLIŞ KIRMIZI (CLI kimliği): {temiz}"
    for bozuk in (
        "python3 tools/ci/responsive_gate.py --hedef pf --pf-dist pf/dist",  # kimlik ayıklanır, YOL kalır
        "python3 tools/ci/responsive_gate.py --hedef pf && cd pf",
        "--hedef pf/dist",
        "--hedef pf\\dist",
        "--hedefx pf",
        "cd pf",
    ):
        assert d.search(taranan_kod(bozuk, kabuk=True)), f"KAÇTI: {bozuk}"


def test_KARSIT_KANIT_esleme_tablosu_BOSALTILMAMIS():
    """ "Kırmızıyı sustur" diye tabloyu ya da muafiyeti şişiren yamayı yakalar."""
    assert len(TASINMIS_KABUK) == TASINMIS_KABUK_SAYISI, f"F4 kabuk tablosu değişmiş: {TASINMIS_KABUK}"
    assert len(TASINMIS_INFRA) == TASINMIS_INFRA_SAYISI, f"infra tablosu değişmiş: {TASINMIS_INFRA}"
    assert len(TASINMIS_ASSETS) == TASINMIS_ASSETS_SAYISI, f"assets tablosu değişmiş: {TASINMIS_ASSETS}"
    assert len(TASINMIS_TOOLS) == TASINMIS_TOOLS_SAYISI and len(TASINMIS_ARACLAR) == 9, (
        f"tools tablosu değişmiş: {TASINMIS_TOOLS}"
    )
    assert len(TASINMIS_FRONTEND) == TASINMIS_FRONTEND_SAYISI, f"frontend tablosu değişmiş: {TASINMIS_FRONTEND}"
    assert len(TASINMIS_BACKEND) == TASINMIS_BACKEND_SAYISI, f"backend tablosu değişmiş: {TASINMIS_BACKEND}"
    assert KABUK_UZANTILAR >= {".sh", ".ps1", ".yml"}, "kabuk uzantı kapsamı daraltılmış"
    assert len(TASINMIS) == TASINMIS_SAYISI, (
        f"eşleme tablosu değişmiş ({len(TASINMIS)} ≠ {TASINMIS_SAYISI}) — bilinçli "
        "eklemede bu sayı da güncellenir, SİLMEDE kapı sessizce boşalır"
    )
    for rel, muaf in MUAF_SATIRLAR.items():
        satirlar = [s.strip() for s in (KOK / rel).read_text(encoding="utf-8").splitlines()]
        assert all(satirlar.count(m) == 1 for m in muaf), f"{rel}: muaf satır artık yok / değişti — muafiyeti sil"
    assert sum(map(len, MUAF_SATIRLAR.values())) == 10, "satır muafiyeti şişmiş"
    assert len(MUAF_DOSYALAR) <= 3, f"muafiyet listesi şişmiş: {MUAF_DOSYALAR}"
    assert CALISAN_UZANTILAR >= {".sh", ".ps1", ".py", ".yml"}, "uzantı kapsamı daraltılmış"


def test_KARSIT_KANIT_C5_tools_eski_yolu_YAKALANIR_mesru_scripts_ve_i18n_YAKALANMAZ():
    """C5: eski kök yolunun her biçimi yakalanır; uygulama içi `scripts` / `i18n`, paket içi katalog ve eski commit'ten okuma meşrudur."""
    desenler = [d for eski in TASINMIS_TOOLS for d in _tools_desenleri(eski)] + [_ARAC_DESENI]
    for bozuk in (
        "python scripts/diff_cov.py --covjson coverage.json",
        r"pwsh -File .\scripts\yayin_oncesi_suit.ps1",
        "run: python3 ./scripts/ci_durum.py",
        'BETIK = KOK / "scripts" / "stm_flash_cli.py"',
        "SCRIPTS = os.path.join(GUII, 'scripts')",
        r'Join-Path $kok "..\scripts\x.ps1"',
        r'$b = "..\..\scripts\setup_services.ps1"',
        'json.load(open("../../i18n/scope.json"))',
        'K = Path(__file__).resolve().parents[1] / "i18n" / "scope.json"',
        "cd scripts",
        "  working-directory: scripts",
        "from scripts.i18n import ortak",
        "python -m scripts.i18n.katalog esle",
        "pip install -r build_tools/myenv-requirements.txt",
        'sys.path.insert(0, str(KOK / "build_tools"))',
        "from build_tools import paket_sozlesmesi",
        'DEFTER = KOK / "i18n" / "scope.json"',
        'paths: [ "i18n/**" ]',
        "python tools/e2e_smoke.py",
        "from tools.e2e_ortam import ortam",
        'BETIK = KOK / "tools" / "stm32_simulator.py"',
    ):
        assert any(d.search(yorumsuz(bozuk)) for d in desenler), f"eski yol KAÇIRILIYOR: {bozuk}"
    for temiz in (
        "python tools/ci/diff_cov.py",
        r"Join-Path $kok 'tools\release\make_manifest.py'",
        'KOK / "backend" / "server" / "scripts" / "setup_services.ps1"',
        'KOK / "tools" / "i18n" / "scope.json"',
        "from tools.i18n import common as ortak",
        "from tools.build import package_contract",
        "node frontend/ui/scripts/postexport-web.js",
        '["scripts"]["lint"]',
        'KOK / "backend" / "server" / "src" / "pemf_backend" / "i18n" / "tr.json"',
        'kat = tmp_path / "i18n"',
        '"PEMF_Backend/_internal/i18n/tr.json"',
        '["git", "show", f"{UC}:scripts/make_manifest.py"]',
        "python backend/server/src/pemf_backend/recovery.py --kodu-goster",
        "test_build_tools_belge",
        'json.loads((Path(ceviri.__file__).resolve().parents[1] / "i18n" / "tr.json").read_text())',
        r're.search(r"include_str!\("\.\./\.\./i18n/tr\.json"\)", rs)',
        '("firmware/README.md", "scripts/stm_unipolar_senkronla.py"): (1, _STM_AYNA),',
    ):
        assert not any(d.search(yorumsuz(temiz)) for d in desenler), f"YANLIŞ KIRMIZI: {temiz}"


def test_KARSIT_KANIT_C6_frontend_eski_yolu_YAKALANIR_paket_ici_ad_YAKALANMAZ():
    """C6: eski uygulama / DEMA / kök ayna yolunun her biçimi yakalanır; paket içi `frontend/dist` ve `dema-terapi-simülatörü/dist` meşrudur."""

    def yakalar(satir: str, kabuk: bool) -> bool:
        return any(
            d.search(yorumsuz(satir, kabuk=kabuk)) for e in TASINMIS_FRONTEND for d in _frontend_desenleri(e, kabuk)
        )

    for bozuk in (
        'UI = KOK / "apps" / "ui" / "src"',
        '["git", "ls-files", "apps/web"]',
        "x = os.path.join(kok, 'apps', 'web', 'api')",
        r"$p = Join-Path $GuiRoot 'apps\ui\app.json'",
        'DIST = KOK / "frontend" / "dist"',
        'dist = Path(__file__).resolve().parents[1] / "frontend/dist/index.html"',
        'DEMA = KOK / "dema-terapi-simülatörü"',
        '("frontend/ui", "frontend/web", "dema-terapi-simülatörü")',
        'yol = "dema-terapi-simülatörü/src/App.tsx"',
    ):
        assert yakalar(bozuk, False), f"eski yol KAÇIRILIYOR: {bozuk}"
    for bozuk in (
        "          cache-dependency-path: apps/ui/package-lock.json",
        "rm -rf frontend/dist && cp -r frontend/ui/dist frontend/dist",
        r'$Kanonik = Join-Path $ProjectRoot "frontend\dist"',
        '(cd "dema-terapi-simülatörü" && npm ci)',
        '    Where-Object { $_.Name -like "dema-terapi-sim*" } |',
        "test -d dema-terapi-simülatörü/dist",
    ):
        assert yakalar(bozuk, True), f"eski yol (kabuk) KAÇIRILIYOR: {bozuk}"
    for temiz in (
        'FRONTEND_DIST = "frontend/dist"',
        'DEMA_DIST = "dema-terapi-simülatörü/dist"',
        '"PEMF_Backend/_internal/frontend/dist/index.html",',
        '(tmp_path / "frontend" / "dist").mkdir(parents=True)',
        'UI = KOK / "frontend" / "ui" / "dist"',
        '["git", "show", f"{UC}:apps/ui/app.json"]',
        '"PEMF_Backend/_internal/dema-terapi-simülatörü/dist/index.html"',
        "from apps_x import webapps",
    ):
        assert not yakalar(temiz, False), f"YANLIŞ KIRMIZI: {temiz}"
    for temiz in (
        "test -f frontend/ui/dist/index.html",
        r'$exe = Join-Path $Dist "_internal\frontend\dist\index.html"',
        "(cd frontend/dema-simulator && npm ci)",
        "python backend/server/src/pemf_backend/backend_service.py",
    ):
        assert not yakalar(temiz, True), f"YANLIŞ KIRMIZI (kabuk): {temiz}"
