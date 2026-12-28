# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DENETIMIN "SILINECEK" DEDIGI DIZINLER ASLINDA CANLI (2026-09-17).

⚠️ BU DOSYA BIR DENETIM HATASINI DUZELTIR — hatayi ben yaptim.
(C6, 2026-12-26: web arayuzu ciktisi `frontend/ui/dist`e, DEMA `frontend/dema-simulator/`e tasindi; asagidaki tablo O GUNKU adlarla.)

`docs/REPO-AUDIT-2026-09-15.md` §"Silinecekler" ve `docs/FOLDER-LAYOUT-PLAN.md`
alti dizini "donmus ya da olu" diye silinmeye aday gosteriyordu. 2026-09-17'de her biri
REFERANS taramasiyla olculdu; ALTIDAN BESI CANLI cikti:

    dizin                      durum      kanit
    ────────────────────────── ────────── ──────────────────────────────────────────────
    frontend/                  ⛔ CANLI    api_server.py: `frontend/dist` -> app.mount("/")
                                          URUNUN ANA REACT ARAYUZU (11 MB dist mevcut)
    dema-terapi-simülatörü/    ⛔ CANLI    api_server.py: -> app.mount("/simulator")
                                          + spec datas'a ekliyor (EXE'ye GIRIYOR)
    web_static/                ⛔ CANLI    PEMF_Backend_onedir.spec: datas dongusunde
    lattekurulum/              ⛔ CANLI    build_installer.ps1: VC++ redist hedef dizini
    pemf_vet_landing/          ⚠️ REFERANSLI tools/ci/tests/test_control_byte_gate.py URETILMIS
                                          ciktisi olarak listeliyor
    website/                   ⛔ KENDI README'si "silme, birak" DIYOR (2026-09-17)
                                          — referanssiz ama KARARA BAGLANMIS: v1.2
                                          installer indirme sayfasi, tarihsel referans
                                          ➜ KU2 · Y364-2 (sahip 01-12): KARAR DEGISTI —
                                          website/ + pemf_vet_landing/ depodan kalkti,
                                          dosyalari SSD arsivinde (docs/SSD-ARCHIVE-OLD-Y364.tsv)

Yani "0 takipli dosya" ya da "son commit eski" olmak OLU demek DEGILDIR: uretilen cikti
dizinleri git'te gorunmez ama URUN onlari sunar. Denetimde bu ayrimi yapmamistim.

⚠️ SILINSEYDI NE OLURDU: `frontend/` silinince backend `/` adresinde "Frontend derlemesi
bulunamadi!" uyarisi basip BOS SAYFA sunardi (api_server.py'nin kendi `else` dali).
Klinikte arayuz acilmazdi ve sebebi "silinen olu dizin" olarak hic akla gelmezdi.

BU KAPININ ISI: bayat tavsiyeye uyup bu dizinleri silen bir degisikligi KIRMIZI yapmak.
Gercekten kaldirilacaklarsa once ONLARI SUNAN KOD kaldirilmali; kapi o zaman bilincli
olarak guncellenir.
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
_API = KOK / "backend" / "server" / "src" / "pemf_backend" / "api" / "api_server.py"
_SPEC = KOK / "tools" / "build" / "PEMF_Backend_onedir.spec"
_INSTALLER = KOK / "tools" / "build" / "build_installer.ps1"


def _takipli_ve_diskte(dizin: str) -> tuple[list[str], list[str]]:
    """D5.36 (B-10.256): dizinin git'te TAKİPLİ dosyaları ve bunlardan diskte OLMAYANLAR. `-z` + UTF-8 (aksanlı dizin adı).
    Kod / spec referansı tek başına dizinin VARLIĞINI kanıtlamaz: referans yerindeyken dizin silinse spec kapısı yeşil kalıyordu."""
    r = subprocess.run(["git", "ls-files", "-z", "--", dizin + "/"], cwd=KOK, capture_output=True, timeout=120)
    if r.returncode != 0:
        pytest.skip("git deposu değil")
    takipli = [x.decode("utf-8") for x in r.stdout.split(b"\x00") if x]
    return takipli, [t for t in takipli if not (KOK / t).is_file()]


@pytest.mark.parametrize(("dizin", "asgari"), [("web_static", 3), ("frontend/dema-simulator", 10)])
def test_KRITIK_D5_36_canli_dizinin_TAKIPLI_dosyalari_DISKTE(dizin: str, asgari: int):
    """A-37 (sahip): DEMA simülatörü bağımsız tanıtım/eğitim aracıdır ve SİLİNMEZ; `web_static/` spec'le EXE'ye girer. İkisinin de
    takipli kaynakları depoda VE diskte olmalı (asgari sayılar HEAD 5bc99be1 ölçümünün altında: web_static 3, DEMA 16)."""
    takipli, eksik = _takipli_ve_diskte(dizin)
    assert len(takipli) >= asgari, (
        f"{dizin}/ takipli dosya sayısı {len(takipli)} < {asgari} — dizin silinmiş / git'ten çıkarılmış"
    )
    assert not eksik, f"{dizin}/ takipli ama DİSKTE YOK (silinmiş): {eksik[:5]}"


def _kod(p: Path) -> str:
    """Yorumlari ayiklanmis kaynak — bir dizin adinin yalniz ACIKLAMADA gecmesi
    "canli" saymak icin yeterli degildir."""
    return "\n".join(re.sub(r"#.*$", "", s) for s in p.read_text(encoding="utf-8").splitlines())


# ═══════════════════════════════════════════════════════════════════════════════════════
# CANLI SUNUM YOLLARI
# ═══════════════════════════════════════════════════════════════════════════════════════


def test_KRITIK_frontend_URUNUN_ANA_ARAYUZU():
    """⚠️ `frontend/` "0 takipli dosya" diye silinmeye aday gosterilmisti.

    Silinirse backend `/` adresinde BOS SAYFA sunar (kendi `else` dalinda uyariyor).
    """
    kod = _kod(_API)
    # C0 (PLAN-C §b C0-2): paket içi yer TEK tablodan (`common/package_paths.FRONTEND_DIST` = 'frontend/dist').
    from pemf_backend.common import package_paths

    assert package_paths.FRONTEND_DIST == "frontend/dist"
    assert "packaged_resource_path(_FRONTEND_DIST)" in kod and "import FRONTEND_DIST as _FRONTEND_DIST" in kod, (
        "api_server artik `frontend/dist`i aramiyor -> ana arayuz sunum yolu degismis; "
        "bu kapi guncellenmeli (ya da arayuz gercekten kaldirildi)"
    )
    assert 'name="frontend"' in kod, "frontend mount'u kaybolmus"


def test_KRITIK_dema_simulatoru_CANLI_ve_EXEye_GIRIYOR():
    """⚠️ "ayri bir calisma, ayri depoya" diye isaretlenmisti — oysa URUN sunuyor."""
    kod = _kod(_API)
    # C0 (PLAN-C §b C0-2): paket içi yer TEK tablodan (`common/package_paths.DEMA_DIST` = 'dema-terapi-simülatörü/dist').
    from pemf_backend.common import package_paths

    assert package_paths.DEMA_DIST == "dema-terapi-simülatörü/dist"
    assert "packaged_resource_path(_DEMA_DIST)" in kod and "import DEMA_DIST as _DEMA_DIST" in kod, (
        "api_server artik DEMA simulatorunu sunmuyor -> denetim tavsiyesi uygulanmis olabilir"
    )
    assert 'name="simulator"' in kod, "/simulator mount'u kaybolmus"
    spec = _kod(_SPEC)
    assert "os.path.join(project_path, 'frontend', 'dema-simulator', 'dist')" in spec, (
        "spec artik simulatoru datas'a eklemiyor -> sevk edilen EXE'de /simulator BOS doner"
    )


def test_KRITIK_web_static_SPECTE_paketleniyor():
    """`web_static/` spec'in datas dongusunde — "donmus" degil, sevk ediliyor."""
    spec = _kod(_SPEC)
    assert "web_static" in spec, "spec artik web_static'i paketlemiyor"


def test_KRITIK_lattekurulum_KURULUM_yolunda():
    """`lattekurulum/` VC++ redistributable'in indirme/paketleme hedefi."""
    ps = _kod(_INSTALLER)
    assert "lattekurulum" in ps, (
        "build_installer artik lattekurulum'u kullanmiyor -> VC++ redist yolu degismis olabilir"
    )


# ═══════════════════════════════════════════════════════════════════════════════════════
# KARSIT-KANITLAR
# ═══════════════════════════════════════════════════════════════════════════════════════


@pytest.mark.parametrize("dizin", ["frontend/ui", "frontend/dema-simulator"])
def test_KARSIT_KANIT_sunum_dizini_VARSA_saglam(dizin: str):
    """Derleme ciktisi MEVCUTSA eksiksiz olmali (bos `dist` = sessiz 404).

    ⚠️ BU TESTIN ILK HALI CI'I KIRDI — ve hatasi ogrendigim dersin TERSIYDI.
    `dist/`in VARLIGINI sart kosuyordum; oysa bu dosyanin kendi konusu "uretilen cikti
    dizinleri git'te GORUNMEZ". Temiz checkout'ta (CI) `frontend/dist` YOKTUR, cunku
    `.gitignore`dadir. Kosu 35209803805 tam bu yuzden kirmizi dondu:

        AssertionError: frontend/dist AGACTA YOK

    ⚠️ CI'DA DOGRULANABILIR DEGISMEZ, DIZININ VARLIGI DEGIL KODUN REFERANSIDIR — onlari
    yukaridaki dort test kosulsuz olcuyor ve HER YERDE kosuyor. Burasi yalnizca yerel
    agacta ek bir emniyet: cikti varsa `index.html`i de olmali (yarim derleme = `/`
    adresinde bos sayfa).
    """
    p = KOK / dizin / "dist"
    if not p.is_dir():
        capraz.atla(
            f"{dizin}/dist yok — temiz checkout/CI (uretilen cikti, .gitignore'da). Asil koruma: kod referansi testleri."
        )
    assert (p / "index.html").exists(), (
        f"{dizin}/dist VAR ama index.html YOK -> mount bos doner; yarim derleme olabilir"
    )


def test_KARSIT_KANIT_kapi_YORUMLA_kandirilmaz():
    """Cipa yorumsuz koda pinli: dizin adinin bir ACIKLAMADA gecmesi canli saymaz."""
    ham = _API.read_text(encoding="utf-8")
    kod = _kod(_API)
    assert len(kod) < len(ham), "yorum ayiklama calismiyor -> kapi metne takilabilir"
    assert "# frontend" not in kod, "yorum satiri koda sizmis"


def test_KARSIT_KANIT_denetim_belgesi_DUZELTILDI():
    """⚠️ Kapi tek basina yetmez: BAYAT TAVSIYE belgede duruyorsa biri yine uygular.

    Denetim ve klasor plani, bu dizinlerin canli oldugunu ACIKCA soylemeli.

    ⚠️ CIPA DUZELTME METNINE PINLI. Ilk yazimda yalnizca "canlı" kelimesini ariyordu ve
    test BEDAVAYA gecti — o kelime iki belgede de baska baglamlarda ("canlı sırlar",
    "canlı yolda") zaten geciyor. Kendi kapim metne takildi.
    """
    ISARET = "SILINECEKLER LISTESI YANLISTI"
    for yol in ("docs/REPO-AUDIT-2026-09-15.md", "docs/FOLDER-LAYOUT-PLAN.md"):
        metin = (KOK / yol).read_text(encoding="utf-8")
        assert ISARET in metin, (
            f"{yol} duzeltilmemis -> bayat 'silinecekler' tavsiyesi belgede duruyor ve biri "
            "yine uygulayabilir (frontend/ silinirse urun BOS SAYFA sunar)"
        )
        for d in ("frontend", "dema-terapi"):
            assert d in metin, f"{yol} duzeltmesi {d} dizininden soz etmiyor"


def test_KRITIK_website_KALDIRILMASI_KAYITLI_karar_ve_SSD_manifesti():
    """⚠️ ONUNCU DENETIM HATASI (2026-09-17) — `website/`i "donmus, silinecek" diye listelemistim ama README'si "silme, birak"
    KARARINI tasiyordu; bu kapi o karari kilitliyordu: dizin karar kaydi OLMADAN sessizce silinmesin.

    KU2 · Y364-2 (sahip 01-12, C plani C2): KARAR DEGISTI — `website/` depodan kaldirildi, dosyalari (karar kaydi README dahil)
    SHA-256 dogrulamasiyla SSD arsivinde; kalici iz depoda `docs/SSD-ARCHIVE-OLD-Y364.tsv`. Kapi artik bu izi kilitler: dizin
    depoda YOK ve README'si manifestte VAR — sessiz kayip degil, KAYITLI kaldirma. Dizin geri gelirse (karar yine degisirse)
    bu kapi guncellenmeli.
    """
    assert not (KOK / "website" / "README.md").exists(), (
        "website/ geri gelmis — Y364-2 karari (depodan kaldir, SSD'de dursun) degistiyse bu kapiyi guncelleyin"
    )
    manifest = KOK / "docs" / "SSD-ARCHIVE-OLD-Y364.tsv"
    yollar = {s.split("\t", 1)[0] for s in manifest.read_text(encoding="utf-8").splitlines() if s.strip()}
    assert "website/README.md" in yollar, (
        "website/README.md (karar kaydi) SSD manifestinde YOK — kaldirma kayitsiz kalmis"
    )


# ═══════════════════════════════════════════════════════════════════════════════════════
# YEDINCI ADAY — `ai/` (2026-09-19'da eklendi)
# ═══════════════════════════════════════════════════════════════════════════════════════


def test_KRITIK_ai_paketi_URETIM_yolunda():
    """⚠️ ONBIRINCI DENETIM HATASI — ve sinifi tanidik: OLCMEDEN yazilmis iddia.

    `docs/FAULT-LIST.md` C3 satiri `backend/ai/src/pemf_ai/recommendation/config.py` icin soyle diyordu:

        "backend/ai/src/pemf_ai/recommendation/config.py (349 satir) uretimde SIFIR import — tek tuketicisi donmus arsiv"

    2026-09-19'da olculdu, UC yeri de yanlis:

      1. Dosya 349 degil **376** satir (iddia yazildiginda bile bayatti).
      2. `backend/ai/src/pemf_ai/recommendation/hybrid_recommender.py` URETIM kodundan cagriliyor:
             backend/server/src/pemf_backend/api/api_server.py (2026-09-19'da :2451 — satır kayar, sembolle arayın)
             `from pemf_ai.recommendation.hybrid_recommender import get_literature_recommendation`
      3. `config.py` de YUKLENIYOR: `backend/ai/src/pemf_ai/recommendation/__init__.py:23` -> `from . import config`.
         Yani "sifir import" degil; dogru ifade "sembolleri uretimde KULLANILMIYOR".

    ⚠️ NEDEN GOZDEN KACTI — ve bu kapinin asil degeri burada:
    uretimdeki import **FONKSIYON ICINDE** (8 bosluk girintili). Modul basindaki import
    satirlarini tarayan bir "olu kod" araci onu GORMEZ. C3'un bu satiri tam da oyle bir
    taramadan cikmis olmali.

    Bugunku koruma TESADUFI: `frontend/ui/tests/test_literature_target_contract.py` paketi modul
    duzeyinde import ettigi icin silme denemesi toplama hatasiyla kirmizi doner. O test
    bir gun kosullu hale gelirse koruma SESSIZCE kaybolur. Bu kapi korumayi BILINCLI yapar.
    """
    kod = _kod(_API)
    assert "from pemf_ai.recommendation.hybrid_recommender import get_literature_recommendation" in kod, (
        "api_server artik `pemf_ai.recommendation.hybrid_recommender`i cagirmiyor -> `ai/` paketi uretim "
        "yolundan cikmis olabilir; bu kapi bilincli olarak guncellenmeli"
    )
    assert (KOK / "backend/ai/src/pemf_ai/recommendation" / "hybrid_recommender.py").exists(), (
        "backend/ai/src/pemf_ai/recommendation/hybrid_recommender.py YOK"
    )
    init = (KOK / "backend/ai/src/pemf_ai/recommendation" / "__init__.py").read_text(encoding="utf-8")
    assert "from . import config" in init, (
        "backend/ai/src/pemf_ai/recommendation/__init__.py artik config'i yuklemiyor -> `backend/ai/src/pemf_ai/recommendation/config.py` gercekten kopmus olabilir; "
        "silinecekse ONCE bu satir kaldirilir, sonra kapi guncellenir"
    )


def test_KRITIK_ai_paketi_SPECTE_paketleniyor():
    """Donmus EXE'de de bulunmali — yoksa `/auto_preset` yalniz sevk edilen surumde coker."""
    spec = _kod(_SPEC)
    # C9: `ai` korumalı pakete taşındı (`pemf_ai.recommendation`) → toplama korumalı paketin tamamı (`_ps.KORUMALI_PAKET`)
    demet = re.search(r"_BIRINCI_TARAF_PAKETLER = \(([^)]*)\)", spec)
    assert demet and "_ps.KORUMALI_PAKET" in demet.group(1), (
        "spec artik `pemf_ai` paketini toplamiyor -> sevk edilen EXE'de auto_preset ucu "
        "ImportError verir; gelistirme makinesinde SORUNSUZ gorunur"
    )


def test_KARSIT_KANIT_modul_basi_taramasi_bu_importu_KACIRIR():
    """Kapinin varlik sebebini OLCER: import modul basinda DEGIL.

    Bu bir SART degil, bir TESHIS. Import bir gun modul basina tasinirsa bu test not
    dusup gecer — o zaman siradan bir tarama da gorur ve kapinin aciliyeti duser.
    """
    ham = _API.read_text(encoding="utf-8")
    satirlar = [s for s in ham.splitlines() if "from pemf_ai.recommendation.hybrid_recommender import" in s]
    assert satirlar, "import hic bulunamadi -> yukaridaki kapi zaten kirmizi olmali"
    girintili = [s for s in satirlar if s[:1] in (" ", "\t")]
    if not girintili:
        pytest.skip(
            "import artik modul basinda — siradan olu-kod taramasi da goruyor, "
            "bu kapinin aciliyeti dustu (ama korumasi durmali)"
        )
    assert girintili, "beklenmeyen dal"


# ════════════════════════════════════════════════════════════════════════════════════════════════════════════
# D6.38 (B-11.9 · B-11.16) — DEPO-DENETIMI'nin "ölü dizinleri kaldır" tavsiyesi ve "research-2.zip yetim" hükmü CANLI metinde kalmaz;
# iki büyük `.pt`'nin `model_parts.research` (research-2.zip) ile indiği README / CLEAN-MACHINE / scratch planında yazar.
# ÖLÇÜLEN (HEAD ebf1c3fe): DEPO-DENETIMI §5 madde 11 "Ölü dizinleri kaldır: `backend/ai/src/pemf_ai/recommendation/config.py` (arşive taşı), `website/`, `web_static/` …
# `pemf_gui/` → `config/` olarak yeniden adlandır" ve §0 "research-2.zip … **Yetim** — manifestte hiç geçmiyor" — bu dosyanın kendi
# kapıları dördünü de CANLI ölçer (web_static spec'te, website kararlı, backend/ai/src/pemf_ai/recommendation/config yüklenir, `pemf_backend.config` backend_service'te);
# `assets/release/manifest.json` `model_parts.research[0].url` → `…/research-2.zip`.
# ════════════════════════════════════════════════════════════════════════════════════════════════════════════

_DEPO = KOK / "docs" / "REPO-AUDIT-2026-09-15.md"
_MANIFEST = KOK / "assets" / "release" / "manifest.json"
#: Canlılığı bu dosyada / backend_service'te ölçülen adlar.
#: `ai/config.py` denetim belgesindeki (tarihli, değişmez) addır; bugünkü yeri `backend/ai/src/pemf_ai/recommendation/config.py`.
_CANLI_ADLAR = ("ai/config.py", "website/", "web_static/", "pemf_gui/")
_KALDIR_FIILI = re.compile(r"(kaldır|silin(ir|meli|ecek)|arşive taşı|yeniden adlandır)", re.I)
_YETIM = re.compile(r"(yetim|manifestte\s+(hiç\s+)?geçmiyor)", re.I)


def _cizgisiz(md: str) -> str:
    return re.sub(r"~~.*?~~", " ", md, flags=re.S)


def _birimler(md: str) -> list[str]:
    """Paragraf birimleri; tablo paragrafında her satır ayrı birimdir (komşu satırın adı karışmasın)."""
    out: list[str] = []
    for par in re.split(r"\n[ \t>]*\n", md):
        satirlar = [s for s in par.splitlines() if s.strip()]
        if satirlar and all(s.lstrip("> ").startswith("|") for s in satirlar):
            out.extend(satirlar)
        elif satirlar:
            out.append(" ".join(satirlar))
    return out


def _manifest_paket_adlari() -> set[str]:
    import json

    m = json.loads(_MANIFEST.read_text(encoding="utf-8"))
    adlar: set[str] = set()

    def gez(x):
        if isinstance(x, dict):
            for v in x.values():
                gez(v)
        elif isinstance(x, list):
            for v in x:
                gez(v)
        elif isinstance(x, str) and x.startswith("http") and x.endswith(".zip"):
            ad = x.rsplit("/", 1)[-1]
            adlar.update({ad, ad[: -len(".zip")]})

    gez(m)
    return adlar


def test_D6_38_DEPO_DENETIMI_canli_dizini_KALDIR_diye_ONERMEZ():
    ihlal = [
        b[:140]
        for b in _birimler(_cizgisiz(_DEPO.read_text(encoding="utf-8")))
        # fiil KOD DIŞINDA aranır (`tools/ci/tests/test_silinecek_…py` gibi dosya adı fiil sayılmaz); ad ters tırnak içinde aranır
        if _KALDIR_FIILI.search(re.sub(r"`[^`]*`", " ", b)) and any(f"`{ad}" in b for ad in _CANLI_ADLAR)
    ]
    assert not ihlal, (
        "DEPO-DENETIMI canlı dizini kaldır/sil/yeniden adlandır diye ÖNERİYOR (üstü çizilmeden) — bu dosyanın kapıları onları CANLI "
        f"ölçer; biri uygularsa ürün kırılır: {ihlal}"
    )


def test_D6_38_manifestte_OLAN_paket_YETIM_denmez():
    adlar = _manifest_paket_adlari()
    assert "research-2.zip" in adlar, "aparat: manifest model_parts.research → research-2.zip bekleniyordu"
    ihlal = [
        b[:140]
        for b in _birimler(_cizgisiz(_DEPO.read_text(encoding="utf-8")))
        if _YETIM.search(b) and any(ad in b for ad in adlar)
    ]
    assert not ihlal, f"DEPO-DENETIMI manifestte OLAN paketi 'yetim / manifestte geçmiyor' diyor: {ihlal}"


@pytest.mark.parametrize(
    "yol,yasak",
    [
        ("README.md", re.compile(r"profil zip'lerine girmez", re.I)),
        ("docs/CLEAN-MACHINE.md", re.compile(r"Releases zip'lerinde de YOK", re.I)),
        (
            "docs/scratch-integration-plan.md",
            re.compile(r"Kalan tek iş:\*\*\s*bir sonraki yayında research-2\.zip", re.I),
        ),
    ],
    ids=["kok-README", "CLEAN-MACHINE", "scratch-plani"],
)
def test_D6_38_iki_buyuk_PT_model_parts_research_ile_iner(yol, yasak):
    m = _cizgisiz((KOK / yol).read_text(encoding="utf-8"))
    assert not yasak.search(m), (
        f"{yol}: iki büyük .pt Faz 4.5'ten beri research-2.zip (model_parts.research) ile iner — bayat iddia"
    )
    assert "model_parts" in m and "research-2.zip" in m, f"{yol}: `model_parts` / `research-2.zip` anılmalı"
