# -*- coding: utf-8 -*-
"""README bağlantıları ÇÖZÜLSÜN, sayısal iddialar KAYNAKLA UYUŞSUN.

🔴 ÖLÇÜLEN DURUM (2026-09-21, F5 turu): depodaki **244 yerel bağlantının 54'ü KIRIKTI**
(%22). Örüntü tekti: `../common/README.md`, `../api/README.md`, `../docs/ARCHITECTURE.md`
— hepsi **F1–F4 klasör taşımalarının artığı**. Kod tarafında aynı sınıf bu depoda üç kez
ısırdı (beş-biçimli dizin adı · betiğin kendi konumunu kırması · F4'ün `tools/e2e_*.py`yi
iki gün ölü bırakması); belge tarafında ise **hiç ölçülmemişti**.

Ayrıca `tools/README.md` STM paketini "88 bayt" diyordu; kaynak `assert PKT_SIZE == 121`
(2026-09-10'da 5→7 bobin). Belge, protokolü hata ayıklayan kişiyi yanlış sayıyla karşılıyordu.

BU KAPI ÜÇ ŞEY İDDİA EDER:
  1. Takipli her `.md` içindeki yerel bağlantı ÇÖZÜLMELİ
  2. Kök README'nin dizin haritasındaki her girdi DİSKTE olmalı (silinmiş dizin satırı kalmasın)
  3. `tools/README.md`'deki paket boyutu kaynaktaki `PKT_SIZE` ile AYNI olmalı

⚠️ ARAÇ TUZAKLARI — üçü de bu turda ölçülerek bulundu, kapı bunlara karşı bağışık:
  · Kod çitleri (```) ATLANIR: `docs/VERIFICATION.md` içindeki PowerShell satırları
    (`$p.WorkingSet64/1MB`) markdown bağlantısı sanılıyordu.
  · `%20` gibi kaçışlar ÇÖZÜLÜR: `offline%20dağıtım/...` görüntüleyicide çalışır.
  · `git ls-files -z` ŞART: Türkçe adlı dizin (o günkü `dema-terapi-simülatörü/`) düz `ls-files`
    ile sekizlik kaçışla gelir ve okunamaz; ilk aracım onu SESSİZCE atlıyordu.

🔴 D4.01 / D4.03 (B-11.1 = B-10.1, 2026-10-10): hedefler DİSKTE değil TEMİZ AĞAÇTA (`git ls-files -z`) çözülür.
Eski çözücü `Path.exists()` idi: geliştirme makinesinin çalışma ağacında izlenmeyen (gitignore'lu) yerel dizinler
(`release_assets/README.md`, `offline dağıtım/`, `lattekurulum/`, `apple-mac-cert/`, `keys/`, `bin/README.md`) DURDUĞU
için kapı yerelde YEŞİL, temiz klonda (CI'ın gördüğü ağaç) 10 kırık bağlantı + 3 harita girdisiyle KIRMIZIYDI — ilk push
critical-path-tests'i kırardı. Aynı nedenle büyük/küçük harfi yanlış bağlantı (Windows'ta açılır, GitHub/Linux'ta açılmaz)
ve ters bölülü yol da artık KIRIK sayılır. Dizin haritasında bilerek izlenmeyen yerel dizin `**YEREL**` diye işaretlenir;
kapı o dizinin GERÇEKTEN izlenmediğini ve `.gitignore`'da olduğunu ölçer (sır dizini — `apple-mac-cert/`, `keys/` —
yanlışlıkla izlenmeye başlarsa da kırmızı).
"""

from __future__ import annotations

import posixpath
import re
import urllib.parse
from pathlib import Path

import pytest
from pemf_backend.common.path_utils import kaynak_kokunu_bul

from pemf_testkit.shared.readme_link_and_count_not_stale import (
    VERBATIM_UPSTREAM,
    _cit_disi,
    _izlenen,
    _sahte_depo,
    gitignore_disliyor_mu,
)

KOK = kaynak_kokunu_bul(__file__)

#: Kullanıcının OLUŞTURACAĞI dosyalar — yokluğu arıza değildir.
MUAF_ADLAR = (".env",)

#: Y366-9: kurulu ürüne OLDUĞU GİBİ giren belgenin bağlantısı kurulum klasöründe çözülür (`licenses/`); depodaki karşılığı denetlenir.
KURULUMDA_COZULEN = {"docs/licenses/THIRD_PARTY_LICENSES.md": ("licenses/", "")}

#: Deponun ana sayfası (Y840: kökten `.github/`e taşındı; GitHub oradan gösterir).
KOK_README = ".github/README.md"

#: Dizin haritasında bilerek izlenmeyen (yalnız geliştirme makinesinde duran) dizinin işareti.
YEREL_ISARETI = "**YEREL**"


def _md_dosyalari(kok: Path = KOK) -> list[str]:
    return sorted(y for y in _izlenen(str(kok))[0] if y.endswith(".md") and not y.startswith(VERBATIM_UPSTREAM))


def _cozulur_mu(kaynak_rel: str, hedef: str, kok: Path = KOK) -> bool:
    """`kaynak_rel` (depo-göreli, `/` ayraçlı) içindeki `hedef` bağlantısı TEMİZ AĞAÇTA var mı.

    Yalnız `/` ayraçtır (GitHub'ın çözdüğü biçim) — ters bölü dosya adının parçası sayılır, büyük/küçük harf
    birebir eşleşmelidir; depo dışına çıkan (`../..`) hedef çözülmez.
    """
    dosyalar, dizinler = _izlenen(str(kok))
    for aday in dict.fromkeys((hedef, urllib.parse.unquote(hedef))):
        # 4-A inc. (orkestratör, 4A-2.9 eki): `/` ile başlayan hedefi GitHub DEPO KÖKÜNDEN çözer — atlanmaz (atlansaydı ileride
        # yazılacak kök-göreli bir bağlantı sessizce kapısız kalırdı). Yalın `/` depo köküdür (vardır).
        temel = "" if aday.startswith("/") else posixpath.dirname(kaynak_rel)
        yol = posixpath.normpath(posixpath.join(temel, aday.lstrip("/")))
        yol = "" if yol == "." else yol
        if yol == ".." or yol.startswith("../"):
            continue
        if yol == "" and aday.startswith("/"):
            return True
        if yol in dosyalar or yol in dizinler:
            return True
    return False


#: 4-A inc. 4A-2.9: satır içi `[x](hedef)` dışındaki yerel bağlantı biçimleri — eskiden SESSİZCE atlanıyordu (kök README'nin
#: `<img src="docs/screenshots/…">` ekran görüntüleri kapısızdı). Sıra: açılı · sorgulu · başvuru tanımı · HTML src/href.
_EK_BICIMLER = (
    re.compile(r"\]\(<([^>#?]+)(?:[#?][^>]*)?>\)"),
    re.compile(r"\]\(([^)\s#?<]+)\?[^)]*\)"),
    re.compile(r"^ {0,3}\[[^\]^][^\]]*\]:[ \t]*<?([^\s>#?]+)", re.M),
    re.compile(r"""<(?:img|a|source|video)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"'#?]+)""", re.I),
)


def _hedefler(metin: str) -> list[str]:
    hedefler = [m.group(1) for m in re.finditer(r"\]\(([^)#?]+?)(?:#[^)]*)?\)", metin)]
    for desen in _EK_BICIMLER:
        hedefler += [m.group(1) for m in desen.finditer(metin)]
    return [h.strip() for h in hedefler]


def kirik_baglantilar(kok: Path = KOK) -> list[tuple[str, str]]:
    """[(dosya, hedef)] — çözülemeyen yerel bağlantılar. Kapının tek karar noktası."""
    bulgular = []
    for rel in _md_dosyalari(kok):
        metin = _cit_disi((kok / rel).read_bytes().decode("utf-8", errors="replace"))
        for hedef in _hedefler(metin):
            if hedef.startswith(("http://", "https://", "mailto:", "data:", "<", "//")) or not hedef:
                continue
            if Path(hedef).name.startswith(MUAF_ADLAR):
                continue
            pakette, depoda = KURULUMDA_COZULEN.get(rel, ("", ""))
            aranan = depoda + hedef[len(pakette) :] if pakette and hedef.startswith(pakette) else hedef
            if not _cozulur_mu(rel, aranan, kok):
                bulgular.append((rel, hedef))
    return bulgular


def harita_girdileri(metin: str) -> list[tuple[str, bool]]:
    """Kök README dizin haritasının girdileri: [(dizin/, YEREL mi)] — "ÜRETİLEN" satırlar hariç."""
    girdiler = []
    for satir in metin.splitlines():
        if not satir.lstrip().startswith("|"):
            continue
        # ⚠️ "ÜRETİLEN" işaretli satırlar MUAF: `build/` · `dist/` gibi PyInstaller çıktıları
        #    derleme yapılmadan önce DİSKTE OLMAYABİLİR ve bu arıza değildir. Ölçülen vaka
        #    `icon_master/` ÜRETİLEN değildi — silinmiş KAYNAK dizindi; ayrım tam burada.
        if "ÜRETİLEN" in satir:
            continue
        # ⚠️ İLK HÜCREYE ÇIPALI: satırın herhangi bir yerini taramak README'deki ÖTEKİ
        #    tabloları da içeri aldı (`credentials/`, `PEMF_AI_Test_Girdileri/` — dizin
        #    haritasında değiller). Harita satırı `| `dizin/` |` biçiminde BAŞLAR.
        m = re.match(r"^\|\s*(?:\[)?`([^`]+/)`", satir.lstrip())
        if m:
            girdiler.append((m.group(1), YEREL_ISARETI in satir))
    return girdiler


def harita_sorunlari(kok: Path = KOK) -> tuple[int, list[str]]:
    """(girdi sayısı, sorunlar) — izlenen girdi TEMİZ AĞAÇTA olmalı; YEREL girdi izlenMEMELİ ve gitignore'lu olmalı."""
    _, dizinler = _izlenen(str(kok))
    girdiler = harita_girdileri((kok / KOK_README).read_bytes().decode("utf-8", errors="replace"))
    sorunlar = []
    for girdi, yerel in girdiler:
        ad = girdi.rstrip("/")
        if not yerel:
            if ad not in dizinler:
                sorunlar.append(f"{girdi} temiz ağaçta YOK (git ls-files)")
            continue
        # ⚠️ ARAÇ TUZAĞI (ölçüldü 2026-10-10): sonu `/` olan yol (`apple-mac-cert/`) CRLF'li çalışma ağacı
        #    .gitignore'unda yalnız `\r` taşıyan BOŞ satırla da "eşleşir" — kural silinse bile rc 0. Dizinin İÇİNDEKİ
        #    bir yol sorulur: `dizin/` kuralı o yolu dizin bileşeninden yakalar, boş satır yakalamaz.
        sonda = posixpath.join(ad, "_yerel_kapi_sondasi")
        if ad in dizinler:
            sorunlar.append(f"{girdi} {YEREL_ISARETI} işaretli ama git'te İZLENİYOR")
        elif not gitignore_disliyor_mu(kok, sonda):
            sorunlar.append(f"{girdi} {YEREL_ISARETI} işaretli ama .gitignore'da DEĞİL (yanlışlıkla izlenebilir)")
    return len(girdiler), sorunlar


# ──────────────────────────────────────────────────────────────────────────
# 0) KARŞIT-KANIT — ayrıştırıcı GERÇEKTEN ayırıyor mu
# ──────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "metin,beklenen_baglanti,aciklama",
    [
        ("bak [x](README.md)", ["README.md"], "duz baglanti"),
        ("```\n[x](YOK.md)\n```", [], "KOD CITI icindeki baglanti SAYILMAZ"),
        ("[`a/`](a/README.md)", ["a/README.md"], "etiket satir-ici kod — SILINMEMELI"),
        ("[x](https://a.b/c)", [], "harici baglanti sayilmaz"),
        ("[x](a.md#bolum)", ["a.md"], "capa (#) atilir"),
    ],
)
def test_KARSIT_KANIT_ayristirici_AYIRIYOR(metin, beklenen_baglanti, aciklama):
    """⚠️ Kapı kendi ayrıştırıcısına dayanıyor; önce ONU kanıtla."""
    bulunan = [
        m.group(1).strip()
        for m in re.finditer(r"\]\(([^)#?]+?)(?:#[^)]*)?\)", _cit_disi(metin))
        if not m.group(1).strip().startswith(("http://", "https://", "mailto:"))
    ]
    assert bulunan == beklenen_baglanti, aciklama


def test_KARSIT_KANIT_yuzde20_kacisi_COZULUR(tmp_path):
    """`offline%20dağıtım/...` görüntüleyicide çalışır → KIRIK SAYILMAZ (Türkçe adlı izlenen yol dahil)."""
    kok = _sahte_depo(tmp_path, {"README.md": "y", "a b/OKU.md": "x", "dağıtım klasörü/OKU.md": "z"}, {})
    assert _cozulur_mu("README.md", "a%20b/OKU.md", kok) is True
    assert _cozulur_mu("README.md", "da%C4%9F%C4%B1t%C4%B1m%20klas%C3%B6r%C3%BC/OKU.md", kok) is True
    assert _cozulur_mu("README.md", "dağıtım klasörü/OKU.md", kok) is True
    assert _cozulur_mu("README.md", "a%20b/YOK.md", kok) is False


def test_KARSIT_KANIT_TEMIZ_AGAC_izlenmeyen_hedef_KIRIK(tmp_path):
    """D4.01: hedef DİSKTE durması yetmez — TEMİZ AĞAÇTA (git ls-files) yoksa KIRIK.

    Eski çözücü (`Path.exists`) bu dosyalarda yalnız `kirik` listesinin ilk ögesini görürdü: izlenmeyen /
    gitignore'lu / yanlış harfli / ters bölülü hedefler geliştirme makinesinde açılıyor, CI'ın temiz klonunda yok.
    """
    readme = "\n".join(
        [
            "[izli](docs/A.md) [dizin](docs/) [ust](alt/../docs/A.md)",
            "[izlenmeyen](yerel/B.md) [gitignore](sir/README.md) [hic](yok/C.md)",
            "[harf](docs/a.md) [ters](docs\\A.md) [depo-disi](../disari.md)",
        ]
    )
    kok = _sahte_depo(
        tmp_path / "depo",
        {"README.md": readme, "docs/A.md": "a"},
        {"yerel/B.md": "b", "sir/README.md": "s"},
        gitignore=b"sir/\n",
    )
    (tmp_path / "disari.md").write_text("d", encoding="utf-8")
    assert sorted(h for _, h in kirik_baglantilar(kok)) == sorted(
        ["yerel/B.md", "sir/README.md", "yok/C.md", "docs/a.md", "docs\\A.md", "../disari.md"]
    )


def test_KARSIT_KANIT_KOK_goreli_hedef_DEPO_KOKUNDEN_cozulur_ATLANMAZ(tmp_path):
    """4-A inc. (orkestratör, 4A-2.9 eki): GitHub depo içi markdown'da `/yol`u DEPO KÖKÜNDEN çözer. Kök-göreli hedef atlanırsa
    kırık bir `/docs/YOK.md` ya da `<img src="/docs/yok.png">` kapısız kalır; yalın `/` (depo kökü) ve `//alan` (şema-göreli
    harici adres) kırık sayılmaz."""
    readme = '[kok](/docs/A.md) [kokyok](/docs/YOK.md) <img src="/docs/yok.png"> <a href="/">kok</a> [harici](//ornek.invalid/x)'
    kok = _sahte_depo(tmp_path / "depo", {"docs/README.md": readme, "docs/A.md": "a"}, {})
    assert sorted(h for _, h in kirik_baglantilar(kok)) == ["/docs/YOK.md", "/docs/yok.png"]


def test_verbatim_upstream_readme_is_skipped_but_its_neighbour_is_not(tmp_path):
    """2.4.5 #S-1 (Y812): hocanın README'si bayt bayt kaynaktaki hâlidir (kendi deposundaki yolları anar), düzeltilmez; bir üst
    dizindeki kendi belgemiz denetimde KALIR."""
    kok = _sahte_depo(
        tmp_path,
        {f"{VERBATIM_UPSTREAM}README.md": "[x](yok.cmd)", "frontend/dema-simulator/README.md": "[x](yok.md)"},
        {},
    )
    assert kirik_baglantilar(kok) == [("frontend/dema-simulator/README.md", "yok.md")]
    assert {f"{VERBATIM_UPSTREAM}README.md", f"{VERBATIM_UPSTREAM}SHA256SUMS"} <= _izlenen(str(KOK))[0], (
        "istisna boşa düştü"
    )


def test_KARSIT_KANIT_harita_YEREL_isareti_DOGRULANIR(tmp_path):
    """D4.01: dizin haritası temiz ağaca göre; YEREL girdi izlenmemeli VE gitignore'da olmalı.

    `.gitignore` Windows checkout'u gibi CRLF ve BOŞ satırlı: `git check-ignore acik/` (sonu `/`) bu dosyada
    boş satırla sahte eşleşme verir (ölçüldü) — `acik/` kuralsız olduğu hâlde "gitignore'lu" görünürdü.
    """
    harita = "\n".join(
        [
            "| Klasör | Ne |",
            "|---|---|",
            "| [`docs/`](docs/A.md) | izlenen |",
            "| `yerel/` | izlenmeyen ama YEREL işareti yok |",
            f"| `sir/` | {YEREL_ISARETI} sır dizini, gitignore'lu |",
            f"| `acik/` | {YEREL_ISARETI} ama gitignore'da değil |",
            f"| `docs/` | {YEREL_ISARETI} ama izleniyor |",
            "| `build/` | **ÜRETİLEN** — yokluğu arıza değil |",
        ]
    )
    kok = _sahte_depo(
        tmp_path,
        {KOK_README: harita, "docs/A.md": "a"},
        {"yerel/x.txt": "y", "sir/x.txt": "s", "acik/x.txt": "a"},
        gitignore=b"# sirlar\r\nsir/\r\n\r\n# son\r\n",
    )
    sayi, sorunlar = harita_sorunlari(kok)
    assert sayi == 5
    assert sorunlar == [
        "yerel/ temiz ağaçta YOK (git ls-files)",
        f"acik/ {YEREL_ISARETI} işaretli ama .gitignore'da DEĞİL (yanlışlıkla izlenebilir)",
        f"docs/ {YEREL_ISARETI} işaretli ama git'te İZLENİYOR",
    ]


# ──────────────────────────────────────────────────────────────────────────
# 1) ASIL İDDİALAR
# ──────────────────────────────────────────────────────────────────────────


def test_KRITIK_README_baglantilari_COZULUYOR():
    """Klasör taşımaları belgeleri sessizce çürütmesin — temiz klonda (CI) da."""
    dosyalar = _md_dosyalari()
    assert len(dosyalar) > 50, f"VAKUM: yalnız {len(dosyalar)} markdown tarandı — tarama bozuk"
    kirik = kirik_baglantilar()
    assert not kirik, (
        "KIRIK BAĞLANTI (%d) — hedef TEMİZ AĞAÇTA (git ls-files) yok:\n  " % len(kirik)
        + "\n  ".join(f"{d} -> {h}" for d, h in kirik[:40])
        + "\n\nBunların çoğu klasör taşıması artığıdır: hedefi depoda arayıp göreli yolu "
        "yeniden hesaplayın. Hedef yalnız bu makinede duruyorsa (gitignore'lu yerel dizin) ya da "
        "GERÇEKTEN yoksa bağlantıyı kaldırın (etiket kalsın)."
    )


def test_KRITIK_kok_README_dizin_haritasi_GERCEK():
    """Dizin haritasında TEMİZ AĞAÇTA OLMAYAN girdi kalmasın (silinen dizinin satırı gibi).

    Ölçülen vaka: `icon_master/` `862219f` kök temizliğinde silinmişti ama harita satırı
    kalmıştı — okuyucu var olmayan bir dizin arıyordu. D4.01: izlenmeyen yerel dizin
    (`lattekurulum/`, `apple-mac-cert/`…) yalnız YEREL işaretiyle ve gitignore'luysa kalabilir.
    """
    sayi, sorunlar = harita_sorunlari()
    assert sayi > 20, f"VAKUM: haritada yalnız {sayi} girdi bulundu"
    assert not sorunlar, (
        f"kök README dizin haritası temiz ağaçla UYUŞMUYOR: {sorunlar}. Silinen dizinin satırı da silinmeli."
    )


def test_KRITIK_tools_README_paket_boyutu_KAYNAKLA_UYUSUR():
    """`tools/README.md`'deki bayt sayısı kaynaktaki `PKT_SIZE` ile aynı olmalı.

    Ölçülen bayatlık: README "88 bayt" diyordu, kaynak `assert PKT_SIZE == 121`
    (2026-09-10'da bobin 5→7). Protokolü hata ayıklayan kişi yanlış sayıyla karşılanıyordu.
    """
    kaynak = (KOK / "tools" / "dev" / "stm32_simulator.py").read_text(encoding="utf-8")
    m = re.search(r"assert\s+PKT_SIZE\s*==\s*(\d+)", kaynak)
    assert m, "stm32_simulator.py içinde `assert PKT_SIZE == N` yok — çıpa bayat"
    gercek = m.group(1)

    belge = (KOK / "tools" / "README.md").read_bytes().decode("utf-8")
    sayilar = re.findall(r"(\d+)[- ]?(?:byte|bayt)", belge, re.I)
    assert sayilar, "tools/README.md paket boyutundan hiç söz etmiyor — çıpa bayat"
    yanlis = [s for s in sayilar if s != gercek]
    assert not yanlis, (
        f"tools/README.md {yanlis} bayt diyor, kaynak {gercek}. STM paket biçimi değişince "
        "belge de değişmeli (2026-09-10'da 5→7 bobin taşımasında bu kaçtı)."
    )


# ── D6.52 (B-10.192) — test README'si (C10: tools/testkit/README.md) sayı / marker / komut iddiaları KAYNAKLA aynı ────────────────────────────────────────
# ÖLÇÜLEN (HEAD ebf1c3fe): `tests/README.md:22` "236 `test_*.py` · ~2225 test" (git ls-files → 1000+; toplanan ~10 bin),
# `:20` "Özel marker yok" (pyproject `markers`: entegrasyon, operator_sizintisi_beklenir), `:17` çıplak `pytest` (PATH'te yok).
# Sayı belgede TUTULMAZ (elle yazılan sayı bayatlıyordu) — yalnız sayım KOMUTU durur.


def test_D6_52_tests_README_SAYI_tutmaz_MARKERlari_pyprojectle_ayni():
    metin = re.sub(r"~~.*?~~", " ", (KOK / "tools" / "testkit" / "README.md").read_text(encoding="utf-8"), flags=re.S)
    kapsam = [s for s in metin.splitlines() if s.startswith("## Kapsam")]
    assert len(kapsam) == 1, "test README'si '## Kapsam' başlığı tek olmalı"
    assert not re.search(r"\d", kapsam[0]), f"test README'si Kapsam başlığı elle sayı taşıyor (bayatlar): {kapsam[0]!r}"
    assert not re.search(r"\b\d{2,5}\s*`test_\*\.py`|~\s*\d{3,5}\s*test\b", metin), (
        "test README'si elle yazılmış dosya / test sayısı taşıyor"
    )
    assert "git ls-files '*/tests/test_*.py'" in metin and "--collect-only" in metin, (
        "test README'si sayım KOMUTUNU vermeli"
    )
    # marker'lar pyproject'ten (sabit kopya değil)
    py = (KOK / "pyproject.toml").read_text(encoding="utf-8")
    blok = re.search(r"^markers\s*=\s*\[(.*?)^\]", py, re.S | re.M)
    assert blok, "aparat: pyproject markers bloğu bulunamadı"
    markerlar = set(re.findall(r'"([A-Za-z_]+):', blok.group(1)))
    assert markerlar, "aparat: pyproject'te marker yok"
    for m in markerlar:
        assert f"`{m}`" in metin, f"test README'si kayıtlı marker `{m}`'i anmalı (pyproject)"
    assert "Özel marker yok" not in metin, "test README'si 'Özel marker yok' diyor — pyproject'te kayıtlı marker var"
    assert re.search(r"python\.exe -m pytest -q", metin), (
        "test README'si çalıştırma komutu gömülü yorumlayıcıyla olmalı"
    )
