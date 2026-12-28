# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""FANTOM / PETRİ SAĞLAYICILARI — GERÇEK boru hattıyla uçtan uca (Faz 2, 2026-09-09).

Stub kapıları sağlayıcı MANTIĞINI ölçer (backend/server/tests/test_ai_pro_research_providers.py); bu dosya
GERÇEK `phantom_cv_v3` / `petri_cv_v2` boru hatlarını (AI-2: hocanın v3 / v2'si; v1 emekli) gerçek örnek fotoğraflarla koşturur:

  · sağlayıcı gerçek sonuç yapısından hedef çıkarabiliyor mu (alan adları sözleşmesi),
  · mühürsüz (ODAK ayarı yok) sağlayıcı SÜRMÜYOR mu (Y369: hocanın EM doz öngörücüsü silindi — doz / E ölçümü kalktı),
  · KEDİ modeli hiç yüklenmiyor mu (araştırma-yalnız kurulumda em_kedi ağırlığı YOK),
  · ağır modeller kare başına YENİDEN yüklenmiyor mu,
  · bir karenin GERÇEK süresi ne (petri YOLO CPU tahmini "1-3 s"ti — ÖLÇÜM raporlanır).

⚠️ Ağırlıklar (assets/models/ai_models) yoksa `capraz.atla_yoksa` ile ATLANIR ve bu ATLAMA açıkça
raporlanır — CI'da sessizce boş çalışan bir kapı olmasın. Yerel tam süitte
`PEMF_CAPRAZ_KAYNAK_ZORUNLU=1` ile atlama HATAYA döner.
"""

import time

import pytest

# ⚠️ `tests` bir PAKET DEĞİL (site-packages'ta aynı adlı bir paket var → `from tests import`
# yanlış modülü çeker). Diğer testlerin deseni: doğrudan modül adıyla import.
from pemf_testkit import cross as capraz

pytestmark = pytest.mark.entegrasyon

_TEST_GIRDI = "backend/ai/src/pemf_ai/PEMF_AI_Test_Girdileri"

#: D4.09 (B-10.224): sağlayıcıların GERÇEKTEN yüklediği ağırlıklar (ürün envanteri `_AI_MODUL_ENVANTERI` ile aynı yollar).
#: Ön-koşul eskiden `assets/models/ai_models` DİZİNİYDİ — dizin temiz klonda da var (izlenen küçük dosyalar), ağırlık
#: yokken test atlanmak yerine FileNotFoundError ile KIRMIZI oluyordu.
#: Y369: fantom tespiti klasik CV (ağırlıksız); petri yalnız kuyucuk tespiti için YOLO ister (EM doz modelleri silindi).
_AGIRLIK = {
    "fantom": (),
    "petri": ("ai_hub/inference_petri_dish/yolo11m-seg.onnx",),
}


def _agirlik_gerekli(*saglayicilar: str) -> None:
    """Ağırlıklar ÜRÜNÜN çözücüsünde (modül yanı / model kökleri) yoksa ATLA; zorunlu kipte DÜŞ."""
    from golden import artifact as eser

    yollar = tuple(y for s in saglayicilar for y in _AGIRLIK[s])
    if not yollar or eser.eser_var_mi(*yollar):
        return
    sebep = f"model agirligi urun cozucusunde yok: {list(yollar)}"
    if capraz.ZORUNLU:
        pytest.fail(f"PEMF_CAPRAZ_KAYNAK_ZORUNLU=1 ama {sebep}")
    pytest.skip(sebep)


def _kare(gorece: str):
    """Örnek fotoğrafı BGR kare olarak yükle (yoksa testi atla)."""
    import cv2

    # `capraz.oku` METİN döndürür (yaml/py için); görüntü için YOL gerekiyor.
    capraz.atla_yoksa(gorece)
    yol = capraz.kaynak_yolu(gorece)
    img = cv2.imread(str(yol))
    if img is None:
        pytest.skip(f"örnek fotoğraf okunamadı: {gorece}")
    return img


@pytest.fixture()
def kedi_izi(monkeypatch):
    """Kedi modeli çağrılırsa test ÇÖKSÜN: araştırma yolu em_kedi'ye dokunmamalı."""
    import pemf_backend.api.ai_router as air

    def _kedi_yasak(*a, **k):
        raise AssertionError("araştırma sağlayıcısı KEDİ modelini yükledi — araştırma-yalnız kurulumda çalışmaz")

    monkeypatch.setattr(air, "_get_or_load_catorgan", _kedi_yasak)
    return True


def test_ENTEGRASYON_fantom_gercek_kareden_hedef_ve_doz(kedi_izi):
    """Hocanın GERÇEK fantom fotoğrafı (kâhin, backend/ai/tests/oracle) ile: T1–T5 hedef adayları, doz, süre.

    AI-2 (fantom v3): eskiden `05_FantomTumor.jpeg` (eski dağınık-leke fantomu → v3'te piksel kipi, doz YOK) kullanılıyordu
    ve doz adımı hep ATLANIYORDU. Hocanın fotoğrafında ölçek yeşil halkadan gelir (`coil_ring`), kabin işareti YOK → ArUco
    zorunluluğu (karar #4) kareyi kabul etmez (beklenen); doz adımı öngörücüyle CST kutusu merkezinde doğrudan ölçülür."""
    _agirlik_gerekli("fantom")
    from pathlib import Path

    import cv2
    import numpy as np
    import pemf_backend.ai.ai_pro_target as hedef

    yol = (
        Path(__file__).resolve().parent
        / "oracle"
        / "prof_cv_2026_10"
        / "phantom"
        / "WhatsApp Image 2026-10-02 at 19.40.11.jpeg"
    )
    kare = cv2.imdecode(np.fromfile(str(yol), dtype=np.uint8), cv2.IMREAD_COLOR)
    sag = hedef.saglayici_al("fantom")

    t0 = time.perf_counter()
    sag.yukle()
    yukleme_ms = (time.perf_counter() - t0) * 1000

    t1 = time.perf_counter()
    lz, x, y, z, guven, overlay, ozne, dokum = sag.localize(kare, 0)
    kare1_ms = (time.perf_counter() - t1) * 1000
    t2 = time.perf_counter()
    sag.localize(kare, 0)
    kare2_ms = (time.perf_counter() - t2) * 1000

    meta = sag.son_lokalizasyon_meta()
    print(
        f"\n[OLCUM] fantom: yukleme {yukleme_ms:.0f} ms · kare1 {kare1_ms:.0f} ms · kare2 {kare2_ms:.0f} ms "
        f"· yontem={meta.get('method')!r} · hedef={len(meta.get('targets') or [])}"
    )

    assert ozne is True, f"örnek fotoğrafta fantom bulunamadı (meta={meta})"
    assert meta.get("targets"), "hedef adayı üretilmedi — gerçek sonuç yapısıyla alan adları uyuşmuyor"
    # Kare 2, ağır model yeniden yüklenmediği için kare 1'in katı olmamalı (enjeksiyon kanıtı).
    assert kare2_ms <= max(1500.0, kare1_ms * 3), (
        f"ikinci kare çok yavaş ({kare2_ms:.0f} ms) — ağır model her karede yeniden yükleniyor olabilir"
    )

    assert {t["label"] for t in meta["targets"]} == {f"Tümör T{i}" for i in range(1, 6)}, (
        "v3 kayıtlı kimlik etikete taşınmadı"
    )
    # Hocanın kuralları geçer (pemf_valid CST kutusu VARSAYIMI, reliable) ama kabin işareti yok → ArUco zorunlu: SÜRÜLMEZ.
    assert meta["pemf_kapisi"]["surulebilir"] is True and lz is False and meta.get("method") == "coil_ring"
    assert "kabin işareti" in sag.ipucu(True, "Tümör T1")

    _muhursuz_SURMEZ(sag, -43.645, 0.215, 3.335)  # CST fantom kutusu merkezi


def _muhursuz_SURMEZ(sag, x, y, z):
    """ODAK (istem 45): sağlayıcının `predict`i ODAK sürüş yoludur ve mühürsüz SIFIR döner. Y369: hocanın EM öngörücüsü silindi —
    önbellekte öngörücü YOK (sürüş / doz için başka kaynak kalmadı)."""
    assert sag.predict(x, y, z, 0) == ([0.0] * 7, [0.0] * 7, 0.0), "mühürsüz ODAK predict sürüş üretti"
    assert "predictor" not in sag._onbellek(), "silinen EM öngörücüsü önbelleğe yüklendi"


def _sentetik_aruco_yapistir(kare, kenar_px: int = 300, konum: tuple = (700, 250), isaret_id: int = 0):
    """⚠️ SENTETİK İŞARET (A-21 · D5.22): kabin işareti (DICT_5X5_50, kenar 10 cm — `cabin_config_v3.yaml` `aruco`) TESTİN İÇİNDE
    `cv2.aruco.generateImageMarker` ile üretilir ve hocanın GERÇEK fantom fotoğrafına (izli kâhin fikstürü) beyaz kenarlıkla, düz
    (kameraya bakan) yapıştırılır. Fiziksel bir ArUco yerleşimi / kabin ölçümü DEĞİLDİR — gerçek yerleşimin doğruluğu TEZGÂH-2'dir
    (A-17). Konum, tümörlerin kabin içine düştüğü bölge (ölçüldü: 300 px @ (700, 250) → 5 hedef, güven 0,95)."""
    import cv2
    import numpy as np

    sozluk = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_5X5_50)
    isaret = cv2.aruco.generateImageMarker(sozluk, isaret_id, kenar_px)
    pay = kenar_px // 5
    blok = np.full((kenar_px + 2 * pay, kenar_px + 2 * pay), 255, np.uint8)
    blok[pay : pay + kenar_px, pay : pay + kenar_px] = isaret
    x, y = konum
    out = kare.copy()
    out[y : y + blok.shape[0], x : x + blok.shape[1]] = cv2.cvtColor(blok, cv2.COLOR_GRAY2BGR)
    return out


def test_ENTEGRASYON_fantom_SENTETIK_ArUco_karede_LOKALIZE_ve_doz_A21(kedi_izi):
    """D5.22 (B-10.5 · A-21): doz adımı LOKALİZASYONDAN gelen hedefle koşar (yukarıdaki test kabin işaretsiz fotoğrafta dozu CST
    kutusu merkezinde DOĞRUDAN ölçer — ArUco zorunluluğu kareyi kabul etmez). Sentetik işaretli kare → `aruco_pnp`, sürülebilir,
    hedef KABİN İÇİNDE lokalize, güven ≥ eşik, gerçek ağırlıkla D > 0 ve E > 0.
    MUTASYON: fantom sağlayıcısının duty'lerini 0 döndürmek ya da ArUco dedektörünü boş döndürmek → KIRMIZI."""
    _agirlik_gerekli("fantom")
    from pathlib import Path

    import cv2
    import numpy as np
    import pemf_backend.ai.ai_pro_target as hedef

    yol = (
        Path(__file__).resolve().parent
        / "oracle"
        / "prof_cv_2026_10"
        / "phantom"
        / "WhatsApp Image 2026-10-02 at 19.40.11.jpeg"
    )
    kare = _sentetik_aruco_yapistir(cv2.imdecode(np.fromfile(str(yol), dtype=np.uint8), cv2.IMREAD_COLOR))
    sag = hedef.saglayici_al("fantom")
    sag.yukle()
    lz, x, y, z, guven, _overlay, ozne, _dokum = sag.localize(kare, 0)
    meta = sag.son_lokalizasyon_meta()
    print(f"\n[OLCUM] fantom (SENTETİK ArUco): yontem={meta.get('method')!r} lz={lz} xyz=({x}, {y}, {z}) guven={guven}")
    assert meta.get("method") == "aruco_pnp", f"sentetik kabin işareti çözülmedi: yöntem {meta.get('method')!r}"
    assert meta["pemf_kapisi"]["surulebilir"] is True, meta.get("pemf_kapisi")
    assert ozne is True and meta.get("targets"), "işaretli karede tümör hedefi üretilmedi"
    assert lz is True and guven >= hedef.MIN_GUVEN, f"ArUco'lu karede hedef lokalize SAYILMADI (lz={lz}, güven={guven})"
    _muhursuz_SURMEZ(sag, x, y, z)  # LOKALİZE hedefin kabin koordinatında (sabit nokta DEĞİL)


def test_ENTEGRASYON_petri_gercek_kareden_hedef_ve_SURE_olcumu(kedi_izi):
    """Hocanın GERÇEK 24'lük plaka fotoğrafı (kâhin, backend/ai/tests/oracle) ile: 24 kuyu adayı (A1–D6 etiketli) + doz; kare süresi
    ÖLÇÜLÜR ve raporlanır (plan Faz 2 bitiş kriteri: `join_timeout_s` bu ölçüme göre sabitlenir).

    AI-2 (petri v2): eskiden `06b_PetriKuyu_aruco.jpg` (tek kap + sentetik işaret) kullanılıyordu; v2'nin plaka kipinde o
    görüntü doğru olarak "plaka değil" sayılır (aşağıdaki karşıt). Gerçek plakada kabin işareti YOK → `pemf_valid=false`
    → tüketim kapısı kareyi lokalize SAYMAZ (beklenen); doz adımı öngörücüyle doğrudan ölçülür."""
    _agirlik_gerekli("petri")
    from pathlib import Path

    import cv2
    import numpy as np
    import pemf_backend.ai.ai_pro_target as hedef

    yol = (
        Path(__file__).resolve().parent
        / "oracle"
        / "prof_cv_2026_10"
        / "petri"
        / "WhatsApp Image 2026-10-02 at 19.40.15(2).jpeg"
    )
    kare = cv2.imdecode(np.fromfile(str(yol), dtype=np.uint8), cv2.IMREAD_COLOR)
    sag = hedef.saglayici_al("petri")

    t0 = time.perf_counter()
    sag.yukle()
    yukleme_ms = (time.perf_counter() - t0) * 1000

    t1 = time.perf_counter()
    lz, x, y, z, guven, overlay, ozne, dokum = sag.localize(kare, 0)
    kare1_ms = (time.perf_counter() - t1) * 1000
    t2 = time.perf_counter()
    sag.localize(kare, 0)
    kare2_ms = (time.perf_counter() - t2) * 1000

    meta = sag.son_lokalizasyon_meta()
    print(
        f"\n[OLCUM] petri: yukleme {yukleme_ms:.0f} ms · kare1 {kare1_ms:.0f} ms · kare2 {kare2_ms:.0f} ms "
        f"· yontem={meta.get('method')!r} · kuyu={len(meta.get('targets') or [])} · join_timeout_s={sag.join_timeout_s}"
    )

    assert ozne is True, f"örnek fotoğrafta petri plakası bulunamadı (meta={meta})"
    assert meta.get("targets"), "kuyu adayı üretilmedi — gerçek sonuç yapısıyla alan adları uyuşmuyor"
    # Kamera devri (join) bir kare süresini KAPSAMALI; aksi halde çift VideoCapture riski.
    assert sag.join_timeout_s * 1000 > kare2_ms, (
        f"join süresi ({sag.join_timeout_s} s) bir kareyi ({kare2_ms:.0f} ms) kapsamıyor — "
        "hazırlık thread'i turu bitiremeden seans kamerayı açmaya çalışır"
    )

    hedefler = meta.get("targets") or []
    assert len(hedefler) == 24, f"24'lük plakada {len(hedefler)} kuyu adayı"
    assert {t["label"] for t in hedefler} >= {"Kuyu A1", "Kuyu D6"}, "v2 kuyucuk kimliği (A1–D6) etikete taşınmadı"
    # Kabin işareti yok → plaka çerçevesi → pemf_valid=false → kapı kareyi KESER (beklenen; ArUco zorunlu, karar #4).
    assert lz is False and meta.get("method") == "plate_grid", meta.get("method")
    assert "pemf_gecersiz" in meta["pemf_kapisi"]["nedenler"], meta.get("pemf_kapisi")

    _muhursuz_SURMEZ(sag, 0.0, 0.0, 0.0)

    # KARŞIT: tek kap + sentetik işaret (06b) plaka kipinde "plaka değil" → ÖZNE YOK (ipucu yerleşimi söyler).
    tek = _kare(f"{_TEST_GIRDI}/06b_PetriKuyu_aruco.jpg")
    lz2, *_orta, ozne2, _d = sag.localize(tek, 0)
    assert lz2 is False and ozne2 is False and "petri plakası görünmüyor" in sag.ipucu(False, "Kuyu")


def test_ENTEGRASYON_analiz_ve_saglayici_AYNI_onbellegi_paylasir():
    """239 MB petri ONNX + 90 MB YOLO iki kez yüklenmesin: analiz ucu ve sağlayıcı aynı
    `_get_or_load_model` anahtarını ve AYNI yükleyiciyi kullanmalı.

    ⚠️ AĞIRLIK GEREKMEZ (4-A kapanış, 2026-10-10): yalnız önbellek anahtarı ve yükleyici KİMLİĞİ ölçülür, model yüklenmez —
    D4.09'da buraya da `_agirlik_gerekli` eklenmişti; temiz klonda GEÇEN test atlanıyor, ZORUNLU kipte YALANCI kırmızı
    veriyordu (kapanış süiti tabanla karşılaştırmasında "passed -> skipped" olarak ölçüldü)."""
    import pemf_backend.ai.ai_pro_target as hedef
    import pemf_backend.api.ai_router as air

    for ad, anahtar, yukleyici in (
        ("fantom", "em_fantom_cv", air._yukle_em_fantom_cv),
        ("petri", "em_petri_cv", air._yukle_em_petri_cv),
    ):
        sag = hedef.saglayici_al(ad)
        assert sag.onbellek_anahtari == anahtar, f"{ad}: önbellek anahtarı analiz ucuyla aynı değil"
        assert sag._yukleyici() is yukleyici, (
            f"{ad}: sağlayıcı KENDİ yükleyicisini kullanıyor — ağır model iki kez yüklenir"
        )
