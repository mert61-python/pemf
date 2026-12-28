# -*- coding: utf-8 -*-
"""S-242.6 (Y505, sahip "README'ler bayatlamasın" — istem 120 R0): izlenen HER README'de ters tırnak içinde anılan depo-içi yol / dosya
adı ÇÖZÜLSÜN; dosya silinince ya da adı değişince README'deki anışı KIRMIZI versin.

🔴 ÖLÇÜLEN (c8727638 = yayındaki 2.4.1, README tazelemesi 36727142 ÖNCESİ): bu kapı o ağaçta KIRMIZI — silinen em_* modelleri,
F-taşımalarının artığı (`../servers/…`, `../utils/…` — dizin `backend/server/src/pemf_backend/` altına taşındı), yeniden adlandırılan betikler (sayı ve liste
istem 120 raporu `DENETIM\\YAYIN-242.md` R0). Mevcut kapılar bunu görmüyordu: `test_readme_link_and_count_not_stale` yalnız markdown
BAĞLANTISINI (`[x](y)`), D6.28 (`test_readme_code_paths_resolve_D6_28`) yalnız iki README'de yalnız `../` / `apps/` önekli kod yolunu ölçer.

ÖLÇÜT (tek karar noktası `cozulmeyen_yollar`):
  · README = izlenen ve adı `README` ile başlayan her dosya (`git ls-files '*README*'` süzgeci; adında README geçen test dosyası değil).
  · Kod çiti (```) DIŞINDAKİ satır-içi kod (`…`) boşlukla parçalanır; parça sonundaki `::sembol`, `#çapa`, `:satır` atılır.
    Yol SAYILMAYAN parça: seçenek (`-x`), mutlak / URL / sürücü / UNC yolu, joker ya da yer tutucu (`* ? < > { } $ % | = @ …`), eski bir
    commit'teki yol (`<sha>:<yol>` — tarihî anış), üstü çizili (`~~…~~`) anış (belge geçersizliğini kendisi söylüyor).
  · ADAY: iki ya da daha çok bileşenli yolda uzantı bilinen dosya türü, ilk bileşen `.` / `..` ya da depo kökündeki izlenen bir dizin;
    yalın adda uzantı bilinen dosya türü (`UZANTILAR`). Tek bileşenli dizin (`src/`) aday DEĞİL (`_aday_mi`).
  · ÇÖZÜM TEMİZ AĞAÇTA (`git ls-files` — D4.01 dersi: diske bakan kapı geliştirme makinesinde yeşil, CI'ın temiz klonunda kırmızı):
    yollu parça README'nin dizininden başlayıp depo köküne dek her üst dizinden denenir (dosya ya da dizin); yalın ad deponun herhangi
    bir yerindeki izlenen dosya / dizin adıdır; `paket/modul.oznitelik` biçimi `paket/modul.py` ile çözülür (Python özniteliği).
  · Deponun `.gitignore`'u dışlıyorsa geçer (yerel / üretilen çıktı — D6.28 ile aynı ölçü; `.git/info/exclude` SAYILMAZ).
  · Kalan her parça `ISTISNALAR`'da GEREKÇELİ olmalı (dış yol · üretilen çıktı · örnek ad · başka depo); KULLANILMAYAN istisna da KIRMIZI
    (dosya düzeltilince istisna listesi bayatlamasın).
CI: README değişince ya da izlenen herhangi bir dosya silinince / adı değişince hızlı kipte bu dosya koşar (`tools/ci/ci_quick_set.py`
ESLEME tablosu; kapı aşağıda).
"""

from __future__ import annotations

import importlib.util
import posixpath
import re
import subprocess
from collections import Counter
from pathlib import Path

from pemf_backend.common.path_utils import kaynak_kokunu_bul

from pemf_testkit import temp_repo
from pemf_testkit.shared.readme_link_and_count_not_stale import _cit_disi, _izlenen, _sahte_depo

KOK = kaynak_kokunu_bul(__file__)
BU_DOSYA = "tools/ci/tests/test_readme_all_paths_resolve_S242_6.py"

#: Yol adayı sayılan uzantılar (küçük harf). Sürüm (`2.4.2`), i18n anahtarı (`ai.pro.x`), alan adı (`a.b`) bu yüzden aday DEĞİL.
UZANTILAR = frozenset(
    "py pyw ts tsx js mjs cjs jsx json ps1 psm1 sh bat cmd rs toml yml yaml md txt c h cpp hpp ino ini cfg conf spec nsi nsh html css "
    "svg png ico ld s lock sql csv xml onnx pt pth bin hex elf apk exe zip whl ioc mk".split()
)
_KOD = re.compile(r"`([^`\n]+)`")
#: Yol sayılmayan parça işaretleri: joker / yer tutucu / değişken; `:` (sürücü, URL, `sunucu:port`, `<sha>:<yol>` tarihî anış — depo
#: yolunda `:` olamaz; `dosya.py:12` satır eki ÖNCE atılır).
_YASAK = frozenset("*?<>{}$%|=@…:")
_CIZILI = re.compile(r"~~.+?~~")
_KIRP = "\"'(),;"

_YAYIN_ZIP = "yayın varlığı — `tools/build/make_model_zip.py` üretir, GitHub sürümüne yüklenir; depoda izlenmez"
_TABAN_ZIP = "katmanlı runtime yayın varlığı — `tools/build/make_base_zip.py` üretir; depoda izlenmez"
_SIR = "çalışma anında veri kökünün `config/credentials/` altına yazılan SIR dosyası — depoda OLMAMALI"
_STM_AYNA = "a280fa42 ile silindi (unipolar ayna projesi) — README silindiğini söylüyor"

#: (README, parça) → (README'deki anış sayısı, gerekçe). Yalnız depoda OLMAMASI doğru olan anışlar (dış yol · üretilen çıktı · örnek ad · silindiğini söyleyen
#: tarihî not); bayat yol buraya değil README'ye (düzelterek) gider. Üstü çizili (`~~…~~`) anış zaten tarihî sayılır, buraya girmez.
ISTISNALAR: dict[tuple[str, str], tuple[int, str]] = {
    (".github/README.md", ".github/workflows/linux-backend.yml"): (
        1,
        "Y320 ile silinen iş akışını git geçmişinden bulan komut",
    ),
    (".github/README.md", "frontend/ui/.github/"): (1, "yanlış yer ÖRNEĞİ — GitHub'ın yok saydığı konum anlatılıyor"),
    ("README.md", "home.zip"): (1, _YAYIN_ZIP),
    ("README.md", "vet.zip"): (1, _YAYIN_ZIP),
    ("README.md", "research.zip"): (1, _YAYIN_ZIP),
    ("README.md", "research-2.zip"): (1, _YAYIN_ZIP),
    ("README.md", "base-app.zip"): (1, _TABAN_ZIP),
    ("README.md", "base-deps.zip"): (2, _TABAN_ZIP),
    ("README.md", "kabin_kalibrasyonu/alan_kalibrasyonu.json"): (
        1,
        "kurulumun VERİ KÖKÜNDE (makineye ait) — depoda değil",
    ),
    ("backend/ai/src/pemf_ai/inference_scratch_assay/README.md", "util.py"): (
        1,
        "2026-08-26 tarihî teslim notu; KU2 ile silindi (11. satır çizili)",
    ),
    ("backend/ai/src/pemf_ai_service/README.md", "docker-compose.ai.yml"): (
        1,
        "Docker EMEKLİ (Y344) — README kaldırıldığını söylüyor",
    ),
    ("backend/server/src/pemf_backend/database/README.md", "dosya.sql"): (1, "örnek ad (`psql -f dosya.sql`)"),
    ("backend/server/README.md", "latest.json"): (1, "GitHub sürüm varlığı — depoda değil"),
    ("backend/server/README.md", "torch/__init__.py"): (1, "dış paket dosyası (kurulu torch, site-packages)"),
    ("frontend/digital-twin/README.md", "DENETIM\\GELISTIRICI-MODULLERI\\ikiz-sozlesmesi-v2.md"): (
        1,
        "depo DIŞI (geliştirme makinesinin DENETIM klasörü)",
    ),
    ("assets/icons/README.md", "icon_16..icon_512.png"): (1, "aralık gösterimi (`icon_16.png` … `icon_512.png`)"),
    ("tools/build/README.md", "base-deps.zip"): (1, _TABAN_ZIP),
    ("tools/build/README.md", "home.zip"): (1, _YAYIN_ZIP),
    ("tools/build/README.md", "vet.zip"): (1, _YAYIN_ZIP),
    ("tools/build/README.md", "research.zip"): (1, _YAYIN_ZIP),
    ("tools/build/README.md", "build-launcher.bat"): (1, "README YOKLUĞUNU söylüyor (`build-launcher.bat` YOKtur)"),
    ("backend/server/config/README.md", "credentials.json"): (1, _SIR),
    ("web_static/README.md", "tools/ci/tests/test_silinecek_sanilan_dizinler_CANLI.py"): (
        1,
        "pakete giren dosya (DEPS katmanı): metni C12 değiştirmez (bugün test_dirs_thought_deletable_alive.py)",
    ),
    ("web_static/README.md", "apps/backend/utils/paket_yollari.py"): (
        1,
        "pakete giren dosya (DEPS katmanı): metni C8 değiştirmez",
    ),
    ("backend/server/config/README.md", "mosquitto_acl.conf"): (1, _SIR),
    ("backend/server/config/README.md", "mosquitto_passwords.txt"): (1, _SIR),
    ("backend/server/config/README.md", "hivemq_users.json"): (1, _SIR),
    ("infra/deploy/README.md", "conf.d\\pemf_kimlik.conf"): (
        1,
        "kurulumda broker `conf.d`'sine yazılan dosya — depoda değil",
    ),
    ("docs/README.md", "arsiv/README.md"): (1, "KU2 · Y364-2 ile kaldırıldı — README git geçmişinde olduğunu söylüyor"),
    ("firmware/README.md", "scripts/stm_unipolar_senkronla.py"): (1, _STM_AYNA),
    ("firmware/README.md", "firmware/main.c"): (1, "2026-08-19'da silinen kök kopya — README silindiğini söylüyor"),
    ("firmware/esp8266_pemf_coil/README.md", "scripts/stm_unipolar_senkronla.py"): (1, _STM_AYNA),
    ("firmware/esp8266_pemf_coil/README.md", "secrets_coil_6.h"): (
        1,
        "credential_manager'ın ÜRETTİĞİ sır başlığı — depoda OLMAMALI",
    ),
    ("firmware/esp8266_pemf_coil/README.md", "bobinN.txt"): (1, "örnek ad (bobin başına seri günlük dosyası)"),
    ("firmware/esps3_pemf_coil/README.md", "scripts/stm_unipolar_senkronla.py"): (1, _STM_AYNA),
    ("firmware/esps3_pemf_coil/README.md", "secrets_coil_6.h"): (
        1,
        "credential_manager'ın ÜRETTİĞİ sır başlığı — depoda OLMAMALI",
    ),
    ("firmware/esps3_pemf_coil/README.md", "bobinN.txt"): (1, "örnek ad (bobin başına seri günlük dosyası)"),
    ("firmware/stm32_pemf/README.md", "scripts/stm_unipolar_senkronla.py"): (1, _STM_AYNA),
    ("firmware/stm32_pemf/README.md", "firmware/main.c"): (
        1,
        "2026-08-19'da silinen kök kopya — README silindiğini söylüyor",
    ),
    ("launcher/README.md", "base-app.zip"): (2, _TABAN_ZIP),
    ("launcher/README.md", "base-deps.zip"): (2, _TABAN_ZIP),
    ("launcher/README.md", "./ui"): (
        1,
        "`tauri.conf.json` `frontendDist` değeri — `launcher/app/`'e göreli (`launcher/app/ui/`)",
    ),
    ("launcher/README.md", "base.zip"): (1, "1.9.48 öncesi tek parça runtime — tarihî (eski kurulum davranışı)"),
    ("assets/release/README.md", "firmware-uyum/firmware_uyum.json"): (
        1,
        "canlı GitHub varlığı (`firmware-uyum` etiketi); kaynağı bu dizinde",
    ),
    ("tools/README.md", "latest.json"): (1, "GitHub sürüm varlığı — depoda değil"),
    ("tools/README.md", "home/vet/research.zip"): (
        1,
        "üç yayın varlığının kısaltması (`home.zip` / `vet.zip` / `research.zip`)",
    ),
    ("tools/testkit/README.md", "pytest.ini"): (1, "README YOKLUĞUNU söylüyor (yapılandırma `pyproject.toml`'da)"),
}


def readme_dosyalari(kok: Path = KOK) -> list[str]:
    """Adı README ile BAŞLAYAN izlenen belgeler (`README.md`, `README.txt`, `readme.md`) — adında README geçen test dosyası belge değil."""
    return sorted(y for y in _izlenen(str(kok))[0] if posixpath.basename(y).upper().startswith("README"))


def _parcalar(satir: str) -> list[str]:
    sonuc = []
    # Üstü çizili anış (`~~`x`~~`) TARİHÎDİR — belge onun artık geçerli olmadığını kendisi söylüyor (silinen iş akışı, eski konum).
    for m in _KOD.finditer(_CIZILI.sub(" ", satir)):
        for p in m.group(1).split():
            p = p.strip(_KIRP)
            p = re.sub(r"(::|#).*$", "", p)
            p = re.sub(r":\d+(?:[-–]\d+)?$", "", p)
            if not p or p.startswith(("-", "/", "~", "\\\\")) or set(p) & _YASAK:
                continue
            sonuc.append(p)
    return sonuc


def _uzanti(ad: str) -> str:
    return ad.rsplit(".", 1)[1].lower() if "." in ad[1:] else ""


def _yollu(duz: str) -> bool:
    return "/" in duz or duz.startswith(".")


def _aday_mi(duz: str, ust_dizinler: frozenset[str]) -> bool:
    """Tek bileşenli dizin (`src/`, `credentials/`) aday DEĞİL: README'ler bunu çoğu kez bağlamdaki bir alt ağaç ya da yerel dizin için
    kullanır (ölçüldü: 14 anışın 14'ü) — dizin haritası kapısı (`test_readme_link_and_count_not_stale`) kökteki dizinleri ayrıca ölçer."""
    govde = duz.rstrip("/")
    if "/" in govde:
        ilk = govde.split("/")[0]
        return _uzanti(govde.split("/")[-1]) in UZANTILAR or ilk in (".", "..") or ilk in ust_dizinler
    return _uzanti(govde) in UZANTILAR


def _yollu_adaylar(rel: str, duz: str) -> list[str]:
    """README'nin dizininden depo köküne dek her tabandan normalize edilmiş, depodan TAŞMAYAN hedefler."""
    sonuc, taban = [], posixpath.dirname(rel)
    while True:
        h = posixpath.normpath(posixpath.join(taban, duz)).rstrip("/")
        if h not in ("", ".", "..") and not h.startswith("../"):
            sonuc.append(h)
        if not taban:
            return list(dict.fromkeys(sonuc))
        taban = posixpath.dirname(taban)


def _izlenende_mi(
    rel: str, duz: str, dosyalar: frozenset[str], dizinler: frozenset[str], adlar: frozenset[str]
) -> bool:
    govde = duz.rstrip("/")
    if _yollu(duz):
        hedefler = _yollu_adaylar(rel, govde)
        if any(h in dosyalar or h in dizinler for h in hedefler):
            return True
        # `backend/server/src/pemf_backend/device/live_state.esp_etkin` → `live_state.py` (Python özniteliği; uzantı bilinen türse dosya adıdır)
        son = govde.split("/")[-1]
        if "." in son and _uzanti(son) not in UZANTILAR:
            modul = govde.rsplit(".", 1)[0] + ".py"
            return any(h in dosyalar for h in _yollu_adaylar(rel, modul))
        return False
    return govde in adlar


def _gitignore_disladiklari(kok: Path, yollar: list[str]) -> set[str]:
    """Deponun `.gitignore`'unun dışladığı yollar — TEK `git check-ignore --stdin` çağrısı (yüzlerce aday; tek tek süreç ~50 sn).

    D6.28 / bağlantı kapısıyla aynı ölçü: yalnız depo içi `.gitignore` kaynağı sayılır (`.git/info/exclude`, `core.excludesFile` makineye
    özgü — CI'da yok), negasyon (`!`) eşleşmesi dışlama değildir. Dizin kuralı (`dist/`) için yolun İÇİNDEN bir sonda da sorulur."""
    if not yollar:
        return set()
    sorgu = []
    for y in yollar:
        sorgu += [y, posixpath.join(y, "_s242_sonda")]
    r = subprocess.run(
        ["git", "check-ignore", "--no-index", "-v", "-z", "--stdin"],
        cwd=kok,
        input=("\0".join(sorgu) + "\0").encode("utf-8"),
        capture_output=True,
        timeout=120,
    )
    alanlar = r.stdout.decode("utf-8", errors="replace").split("\0")
    sonuc = set()
    for i in range(0, len(alanlar) - 3, 4):
        kaynak, _, desen, yol = (x.replace("\\", "/") for x in alanlar[i : i + 4])
        if (
            (kaynak == ".gitignore" or kaynak.endswith("/.gitignore"))
            and not kaynak.startswith((".git/", "/"))
            and ":" not in kaynak
            and not desen.startswith("!")
        ):
            sonuc.add(yol[: -len("/_s242_sonda")] if yol.endswith("/_s242_sonda") else yol)
    return sonuc


def cozulmeyen_yollar(
    kok: Path = KOK, istisnalar: dict[tuple[str, str], tuple[int, str]] | None = None
) -> tuple[int, list[tuple[str, int, str]], list[tuple[str, str]]]:
    """→ (aday sayısı, [(README, satır, parça)] çözülmeyenler, [(README, parça)] kullanılmayan / sayısı tutmayan istisnalar).

    Kapının tek karar noktası."""
    istisnalar = ISTISNALAR if istisnalar is None else istisnalar
    dosyalar, dizinler = _izlenen(str(kok))
    adlar = frozenset(posixpath.basename(y) for y in dosyalar | dizinler if y)
    ust = frozenset(y.split("/")[0] for y in dosyalar if "/" in y)
    n_aday, bekleyen = 0, []
    for rel in readme_dosyalari(kok):
        metin = _cit_disi((kok / rel).read_bytes().decode("utf-8", errors="replace"))
        for no, satir in enumerate(metin.splitlines(), 1):
            for parca in _parcalar(satir):
                duz = parca.replace("\\", "/")
                if not _aday_mi(duz, ust):
                    continue
                n_aday += 1
                if not _izlenende_mi(rel, duz, dosyalar, dizinler, adlar):
                    bekleyen.append((rel, no, parca, duz))
    sorulacak = {}
    for rel, _, _, duz in bekleyen:
        govde = duz.rstrip("/")
        if _yollu(duz):
            sorulacak[(rel, duz)] = _yollu_adaylar(rel, govde)
        else:
            sorulacak[(rel, duz)] = list(dict.fromkeys([posixpath.join(posixpath.dirname(rel), govde), govde]))
    dislanan = _gitignore_disladiklari(kok, sorted({h for hs in sorulacak.values() for h in hs}))
    kalan = [
        (rel, no, parca) for rel, no, parca, duz in bekleyen if not any(h in dislanan for h in sorulacak[(rel, duz)])
    ]
    sayac = Counter((rel, parca) for rel, _, parca in kalan)
    # İstisna anış SAYISIYLA bağlı: aynı adın README'de YENİ bir anışı sessizce muaf olmaz (sayı tutmazsa hepsi kırık + istisna eşleşmedi).
    kullanilan = {a for a, s in sayac.items() if a in istisnalar and istisnalar[a][0] == s}
    bulgular = [(rel, no, parca) for rel, no, parca in kalan if (rel, parca) not in kullanilan]
    return n_aday, bulgular, sorted(set(istisnalar) - kullanilan)


# ──────────────────────────────────────────────────────────────────────────
# 0) KARŞIT-KANIT — çözücü GERÇEKTEN ayırıyor mu (sahte depo, gerçek git)
# ──────────────────────────────────────────────────────────────────────────


def test_KARSIT_KANIT_cozucu_AYIRIYOR(tmp_path):
    readme = "\n".join(
        [
            # 1: çözülenler — README dizininden, kökten, dizin, yalın ad, ters bölü, öznitelik, çapa / satır / sembol eki, gitignore'lu
            "`src/a.ts` `apps/x/src/a.ts` `apps/x/src/` `b.py` `src\\a.ts` `pkt/mod.ozellik` `docs/A.md#bolum` `b.py:12` `pkt/mod.py::f`"
            " `dist/cikti.js` `apps/x/uretilen.zip`",
            # 2: yol sayılmayanlar — seçenek, mutlak, URL, sürücü, joker, yer tutucu, tarihî anış, sürüm, i18n anahtarı, yön, tek bileşenli dizin, sunucu, üstü çizili
            "`--yok.py` `/api/yok.py` `https://a.b/yok.py` `C:\\yok.py` `*.py` `<ad>.py` `a…b.py` `abc1234:yok.py` `2.4.2` `ai.pro.x` `./` `../`"
            " `yok_dizin/` `localhost:8000/` ~~`yok_cizili.py`~~ ~~eski `a/yok.py` yeri~~",
            # 3: KIRIK — olmayan dosya, depodan taşan, yanlış göreli, olmayan yalın ad, olmayan modülün özniteliği, kökteki izlenen dizinde yok
            "`src/yok.ts` `../../../disari.md` `../yok/a.ts` `kayip.py` `pkt/yok.ozellik` `pkt/yok_dizin/`",
            "```",
            "`cit_icinde_yok.py`",
            "```",
            "`istisna.zip` `kullanilmayan.zip` `iki.zip`",
            "`iki.zip`",
        ]
    )
    kok = _sahte_depo(
        tmp_path / "depo",
        {"apps/x/README.md": readme, "apps/x/src/a.ts": "a", "docs/A.md": "d", "b.py": "b", "pkt/mod.py": "m"},
        {"apps/x/dist/cikti.js": "u"},
        gitignore=b"dist/\r\n*.zip\r\n!istisna.zip\r\n!kullanilmayan.zip\r\n!iki.zip\r\n\r\n",
    )
    n, kirik, kullanilmayan = cozulmeyen_yollar(
        kok,
        {
            ("apps/x/README.md", "istisna.zip"): (1, "örnek ad"),
            ("apps/x/README.md", "hic_gecmiyor.py"): (1, "README düzeltildi, istisna kaldı"),
            ("apps/x/README.md", "iki.zip"): (1, "bir anış muaftı, ikincisi eklendi"),
        },
    )
    assert kirik == [
        ("apps/x/README.md", 3, "src/yok.ts"),
        ("apps/x/README.md", 3, "../../../disari.md"),
        ("apps/x/README.md", 3, "../yok/a.ts"),
        ("apps/x/README.md", 3, "kayip.py"),
        ("apps/x/README.md", 3, "pkt/yok.ozellik"),
        ("apps/x/README.md", 3, "pkt/yok_dizin/"),
        ("apps/x/README.md", 7, "kullanilmayan.zip"),
        ("apps/x/README.md", 7, "iki.zip"),
        ("apps/x/README.md", 8, "iki.zip"),
    ], kirik
    assert kullanilmayan == [("apps/x/README.md", "hic_gecmiyor.py"), ("apps/x/README.md", "iki.zip")]
    # 1. satır 11 çözülen · 3. satır 6 kırık · 7–8. satır 4 (istisna, kullanılmayan, iki kez anılan); 2. satır ve çit içi aday DEĞİL
    assert n == 11 + 6 + 4, n


def test_KARSIT_KANIT_README_secimi_ve_silinen_dosya_KIRMIZI(tmp_path):
    """Adı README ile başlayan her izlenen dosya taranır (alt dizin, `.txt`; adında README geçen test dosyası DEĞİL); README'nin andığı dosya index'ten silinince KIRMIZI olur."""
    kok = _sahte_depo(
        tmp_path / "depo",
        {
            "README.md": "`a/b.py`",
            "bin/x/README.txt": "`../../a/b.py`",
            "a/b.py": "b",
            "OKU.md": "`yok.py`",
            "tests/test_README_x.py": "`yok3.py`",
        },
        {"izlenmeyen/README.md": "`yok2.py`"},
    )
    assert readme_dosyalari(kok) == ["README.md", "bin/x/README.txt"]
    assert cozulmeyen_yollar(kok, {})[:2] == (2, [])
    subprocess.run(["git", "-C", str(kok), "rm", "-q", "--cached", "a/b.py"], check=True, timeout=60)
    _izlenen.cache_clear()
    assert cozulmeyen_yollar(kok, {})[1] == [("README.md", 1, "a/b.py"), ("bin/x/README.txt", 1, "../../a/b.py")]


def test_KARSIT_KANIT_gitignore_YALNIZ_depo_dosyasindan_ve_negasyonsuz(tmp_path):
    kok = _sahte_depo(
        tmp_path / "depo", {"README.md": "`yerel.zip` `ozel.zip`", "a.py": "a"}, {}, gitignore=b"yerel.zip\r\n"
    )
    (kok / ".git" / "info").mkdir(parents=True, exist_ok=True)
    (kok / ".git" / "info" / "exclude").write_text("ozel.zip\n", encoding="utf-8")
    assert cozulmeyen_yollar(kok, {})[1] == [("README.md", 1, "ozel.zip")]
    assert _gitignore_disladiklari(kok, []) == set()


# ──────────────────────────────────────────────────────────────────────────
# 1) GERÇEK DEPO
# ──────────────────────────────────────────────────────────────────────────


def test_KRITIK_tum_README_yollari_COZULUR_ve_istisnalar_GEREKCELI():
    n, kirik, kullanilmayan = cozulmeyen_yollar()
    assert len(readme_dosyalari()) >= 30, "VAKUM: README listesi boş / eksik — git ls-files bozuk"
    assert n >= 500, f"VAKUM: yalnız {n} yol adayı bulundu — tarama bozuk"
    assert not kirik, (
        "README'de anılan yol temiz ağaçta YOK (silinmiş / adı değişmiş / yanlış göreli):\n  "
        + "\n  ".join(f"{d}:{s} -> {p}" for d, s, p in kirik)
        + "\nREADME'yi koddaki gerçek konuma göre DÜZELTİN; yol gerçekten depo dışı / üretilen / örnek adsa ISTISNALAR'a gerekçesiyle ekleyin."
    )
    assert not kullanilmayan, (
        f"KULLANILMAYAN istisna (README düzeldi ya da parça değişti — listeden çıkarın): {kullanilmayan}"
    )
    assert all(s >= 1 and len(g) >= 10 for s, g in ISTISNALAR.values()), "gerekçesiz / sayısız istisna"


# ──────────────────────────────────────────────────────────────────────────
# 2) CI EŞLEMESİ — README ya da izlenen dosya silinince / adı değişince hızlı kipte bu kapı koşar
# ──────────────────────────────────────────────────────────────────────────

_spec = importlib.util.spec_from_file_location("ci_hizli_kume_s2426", KOK / "tools" / "ci" / "ci_quick_set.py")
hk = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(hk)


def _test_agaci(kok: Path) -> Path:
    temp_repo.suit_kur(kok, "tests", "tools/ci/tests")
    (kok / BU_DOSYA).write_text("# kapı\n", encoding="utf-8")
    (kok / "tests" / "test_baska.py").write_text("x = 1\n", encoding="utf-8")
    (kok / "pkt").mkdir()
    (kok / "pkt" / "duran.py").write_text("x = 1\n", encoding="utf-8")
    # README'ler AĞAÇTA durur: değişen README silinme kolundan DEĞİL, README deseninden kümeye girmeli
    for readme in ("docs/README.md", "firmware/x/readme.txt"):
        (kok / readme).parent.mkdir(parents=True, exist_ok=True)
        (kok / readme).write_text("`pkt/duran.py`\n", encoding="utf-8")
    return kok


def test_KRITIK_ESLEME_README_degisince_ve_dosya_SILININCE_kapi_kumede(tmp_path):
    kok = _test_agaci(tmp_path)
    assert BU_DOSYA in hk.kume(["docs/README.md"], kok=kok)
    assert BU_DOSYA in hk.kume(["firmware/x/readme.txt"], kok=kok), "büyük / küçük harf"
    assert BU_DOSYA in hk.kume(["pkt/silinen.py"], kok=kok), "silinen (ağaçta olmayan) dosya"
    assert BU_DOSYA not in hk.kume(["pkt/duran.py"], kok=kok), "duran dosyanın değişmesi README kapısını koşturmaz"
    assert "tests/test_baska.py" not in hk.kume(["docs/README.md", "pkt/silinen.py"], kok=kok)


def test_KRITIK_ESLEME_tablosu_GERCEK_testleri_gosterir():
    assert any(t == BU_DOSYA for _, _, _, t in hk.ESLEME), "S-242.6 girdisi tablodan çıkmış"
    for neden, _, _, t in hk.ESLEME:
        assert (KOK / t).is_file(), f"ESLEME '{neden}' olmayan testi gösteriyor: {t}"


def test_KRITIK_degisenler_ADI_DEGISENIN_eski_yolunu_da_verir(tmp_path, monkeypatch):
    """`git diff --name-only` ad değişikliğinde YALNIZ yeni adı verir → eski adın silindiği görünmez; `--no-renames` ikisini de verir."""
    kok = _sahte_depo(tmp_path / "depo", {"a/eski.py": "x = 1\n" * 20, "b.py": "b"}, {})
    g = [
        "git",
        "-C",
        str(kok),
        "-c",
        "user.name=s2426",
        "-c",
        "user.email=s2426@ornek.invalid",
        "-c",
        "commit.gpgsign=false",
    ]
    subprocess.run([*g, "commit", "-q", "-m", "a"], check=True, timeout=60)
    taban = subprocess.run(
        [*g, "rev-parse", "HEAD"], check=True, capture_output=True, text=True, timeout=60
    ).stdout.strip()
    subprocess.run([*g, "mv", "a/eski.py", "a/yeni.py"], check=True, timeout=60)
    subprocess.run([*g, "commit", "-q", "-m", "b"], check=True, timeout=60)
    monkeypatch.setattr(hk, "KOK", kok)
    assert sorted(hk.degisenler(taban)) == ["a/eski.py", "a/yeni.py"]
