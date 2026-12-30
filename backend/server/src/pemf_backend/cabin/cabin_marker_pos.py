# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KABİN KONUMU KABİNİN SABİT İŞARETLERİNDEN (KI1 · istem 83 · sahip kararı Y381, 2026-12-03) — arka uç hizmeti.

Kamera duruşu kabin kamerasının karesindeki iki yeşil halka + taban profillerindeki siyah klipslerden (`pemf_ai.cv_common.cabin_marker`)
kendiliğinden bulunur; kullanıcıdan ölçü / köşe / lens İSTENMEZ, ayrı "kalibre et" adımı YOKTUR.

  * İYİ poz bulununca kalibrasyon dosyası (`fixed_plane.kaydet`) SÜRÜM 3, `kaynak: isaret` olarak kendiliğinden yazılır: dosya yoksa,
    eski (sürüm 2) elle kalibrasyon ya da bozuk dosya varsa, ya da kayıtlı pozdan ANLAMLI fark varsa (numune düzleminde
    `POZ_FARK_MM`) — fark = "kamera oynamış" günlüğü + denetim izi + yeni poz. Fark yoksa diske yazılmaz; fark küçük ama SABİT SAHNE kare
    denetimini kesecek kadar kaymışsa (R4-B.3) poz + referans kare yine tazelenir ("oynamış" kaydı olmadan).
  * Üzerine yazılan HER dosya önce `kabin_kalibrasyonu_yedek/<zaman>-elle/` (sürüm 2 / bozuk; silinmez) ya da `<zaman>-isaret/` (sürüm 3;
    son `AZAMI_ISARET_YEDEGI`) altına bayt bayt yedeklenir (geri dönüş yolu).
  * 2.4.5: kayıtlı konum, KİMLİĞİ okunamayan ya da kalibrasyondakinden FARKLI bir kameradan kendiliğinden değiştirilmez (denemede sanal kamera
    gerçek dosyayı ezmişti); yalnız operatörün "İşaretleri denetle"si değiştirir.
    Fantom ayarı, numune tabanı yükseltmesi ve plaka yüksekliği (sahibin ölçüleri; kamera duruşuyla ilgisiz) yeni pozda KORUNUR.
  * İşaret pozu bulunamazsa / kalitesi eşiğin altındaysa hiçbir şey yazılmaz: kayıtlı poz (sürüm 2 ya da 3) kullanılmaya devam eder
    (kamera oynadıysa kare başına sabit sahne denetimi `kamera_oynamis` ile keser); dosya hiç yoksa AI Pro alan sürüşü bugünkü
    "kalibrasyon yok" kilidinde kalır ve kilit metni EYLEM söyler (`eylem_metni`).
  * AI Pro sürüşünde kare başına ÇÖZÜLMEZ (bu PC'de ~150 ms, LattePanda ~3×): `ISARET_ARALIGI_SN`'de bir — son iyi poz dosyada
    (yükleyici önbellekli). Ekrandan "İşaretleri denetle" anında çözer.
ACİL DURDUR bu yola bağlı DEĞİL (Ö.4-Y8); poz kendi başına bobin sürmez."""

from __future__ import annotations

import logging
import shutil
import threading
import time
from pathlib import Path

from pemf_backend.common import translate as ceviri

logger = logging.getLogger(__name__)

#: AI Pro sürüşünde işaret pozu en çok bu aralıkta bir çözülür (kamera oynarsa en geç bu kadar sonra düzelir; arada sabit sahne
#: denetimi keser).
ISARET_ARALIGI_SN = 10.0
#: Sürüm 2 dosyanın yedeklendiği klasör (KK1 içe aktarma yedeğiyle AYNI kök).
YEDEK_DIZINI = "kabin_kalibrasyonu_yedek"
#: Kamera oynadıkça biriken sürüm 3 yedeklerinden tutulan (elle kalibrasyon yedekleri hiç silinmez).
AZAMI_ISARET_YEDEGI = 10
#: Dosyada tutulan "kamera oynamış" kayıtları.
AZAMI_OYNAMA_KAYDI = 20
#: KA KP3 (istem 112): kayıtlıdan farklı yeterli poz "aday"dır; ikinci uyumlu çözüm onu doğrular. Aday doluyken sürüş / kapı denemesi
#: `ISARET_ARALIGI_SN` yerine bu aralıkla yeniden dener (gerçek kamera kayması en geç ~2 + 2 sn gecikir; arada sabit sahne keser).
ISARET_ONAY_ARALIGI_SN = 2.0

_kilit = threading.Lock()
_kilit_son = threading.Lock()
_son: dict = {}
#: Aralık sayacı süreç açılışından başlar (açılışın ilk `ISARET_ARALIGI_SN`'sinde kapı kamerayı açmaz — kamera sürücüsü / AI ısınması
#: sürerken; sonra ilk istekte denenir).
_son_deneme = {"zaman": time.monotonic()}
_model_onbellek: dict = {}
#: KA KP3: doğrulama bekleyen poz {"poz": kalibrasyon sözlüğü, "zaman": monotonic} — yetersiz / kalite kalan çözüm SİLER.
_aday: dict = {}


def _sd():
    from pemf_ai.cv_common import fixed_plane

    return fixed_plane


def _ki():
    from pemf_ai.cv_common import cabin_marker

    return cabin_marker


def _veri_koku():
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    return ai_pro_hedef.duzlem_veri_koku()


def _cfg():
    from pemf_ai.inference_petri_dish.petri_cv_v2 import load_cabin_config

    return load_cabin_config(None)


def model():
    """Paketteki kabin tanımı → işaret modeli (kabin iç ölçüsüyle; önbellekli). Tanım okunamazsa `TanimHatasi`."""
    ki = _ki()
    ext = tuple(float(v) for v in _cfg().geometry.cabin_extent_cm)
    if ext not in _model_onbellek:
        _model_onbellek.clear()
        _model_onbellek[ext] = ki.model_kur(ki.tanim_oku(), ext)
    return _model_onbellek[ext], ext


def _ic_parametre(w: int, h: int):
    """Paketteki npz → kare boyutuna ölçekli iç parametre + yol; okunamazsa (None, None)."""
    from pemf_ai.cv_common.coord_transform import CameraIntrinsics, olcekli_intrinsics

    try:
        yol = _cfg().intrinsics_path()
        return olcekli_intrinsics(CameraIntrinsics.from_npz(str(yol)), w, h), yol
    except Exception:
        logger.warning("kabin işaretleri: iç parametre okunamadı", exc_info=True)
        return None, None


def _denetim_izi(olay: str, yuk: dict) -> bool:
    from pemf_backend.cabin import cabin_calibration

    return cabin_calibration._denetim_izi(olay, yuk)


def eylem_metni(neden: str | None, kalite: str | None = None) -> str | None:
    """İşaret pozunun neden kodu → istek dilinde EYLEM metni (değişmez anahtarlar — K-3). None → None. KA KP2 / KP3: `kalite` (görüntü
    kalitesi kalan kare — kalite eylemi) · `yetersiz` (yazıma yetmeyen işaret) · `aday` (ikinci ölçümle doğrulanıyor)."""
    if neden == "kalite":
        from pemf_backend.ai import ai_pro_target as ai_pro_hedef

        return ai_pro_hedef.kalite_metni(kalite)
    if neden == "yetersiz":
        return ceviri.t("ai.kalibrasyon.isaret.neden.yetersiz")
    if neden == "kamera_yeri":
        return ceviri.t("ai.kalibrasyon.isaret.neden.kameraYeri")
    if neden == "kamera_kimliksiz":
        return ceviri.t("ai.kalibrasyon.isaret.neden.kameraKimliksiz")
    if neden == "kamera_farkli":
        return ceviri.t("ai.pemf.kapi.kameraFarkli")
    if neden == "aday":
        return ceviri.t("ai.kalibrasyon.isaret.neden.aday")
    if neden == "isaret_yok":
        return ceviri.t("ai.kalibrasyon.isaret.neden.isaretYok")
    if neden == "isaret_az":
        return ceviri.t("ai.kalibrasyon.isaret.neden.isaretAz")
    if neden == "artik_yuksek":
        return ceviri.t("ai.kalibrasyon.isaret.neden.artikYuksek")
    if neden == "cozum_yok":
        return ceviri.t("ai.kalibrasyon.isaret.neden.cozumYok")
    if neden == "tanim_yok":
        return ceviri.t("ai.kalibrasyon.isaret.neden.tanimYok")
    if neden == "ic_parametre_yok":
        return ceviri.t("ai.kalibrasyon.isaret.neden.icParametreYok")
    if neden == "yazilamadi":
        return ceviri.t("ai.kalibrasyon.kaydedilemedi", neden="OSError")
    return None


def hazirlikta_eylem() -> str | None:
    """DS-13: kabin konumu HİÇ kurulmamışken son denetimin eylemi. Kilit metni 'Kabini hazırla' adımını zaten söyler; o ekranda
    olmayan 'İşaretleri denetle' düğmesi ANILMAZ."""
    d = son_durum()
    if d.get("neden") == "yetersiz":
        return ceviri.t("ai.kalibrasyon.isaret.neden.yetersizHazirlikta")
    return None if d.get("neden") == "kamera_yeri" else d.get("eylem")


def son_durum() -> dict:
    """Son işaret denetiminin özeti (bellekte; uygulama yeniden başlayınca boş). `eylem` OKUNURKEN istek dilinde üretilir (TR denetim
    sonrası EN istekte karışık dil olmasın)."""
    with _kilit_son:
        d = dict(_son)
    if d:
        d["eylem"] = eylem_metni(d.get("neden"), d.get("kalite"))
    return d


def _onceki_poz(kal, w: int, h: int):
    """Kayıtlı poz (aynı kare boyutu) → çözücünün başlangıcı (rvec + tvec); yoksa None."""
    import numpy as np

    if not kal:
        return None
    try:
        if (int(kal["kamera"]["genislik"]), int(kal["kamera"]["yukseklik"])) != (w, h):
            return None
        import cv2

        rv, _ = cv2.Rodrigues(np.asarray(kal["R"], np.float64).reshape(3, 3))
        return np.concatenate([rv.ravel(), np.asarray(kal["t_mm"], np.float64).ravel()])
    except (KeyError, TypeError, ValueError):
        return None


def _yedekle(kok, kal, ek: str) -> str:
    """Üzerine yazılacak dosyayı + referans karesini bayt bayt yedekle → yedek klasörü (`<zaman>-<ek>`)."""
    sd = _sd()
    k = sd.klasor(kok)
    hedef = Path(kok) / YEDEK_DIZINI / (time.strftime("%Y%m%d-%H%M%S") + f"-{ek}")
    n = 1
    while hedef.exists():
        n += 1
        hedef = Path(kok) / YEDEK_DIZINI / (time.strftime("%Y%m%d-%H%M%S") + f"-{ek}_{n}")
    hedef.mkdir(parents=True)
    for ad in (sd.DOSYA_ADI, str((kal.get("referans") or {}).get("dosya") or sd.REFERANS_ADI)):
        if (k / ad).is_file():
            shutil.copy2(k / ad, hedef / ad)
    return str(hedef)


def _eski_isaret_yedeklerini_sil(kok) -> None:
    """Yalnız bu modülün `-isaret` yedekleri; en yeni `AZAMI_ISARET_YEDEGI` kalır. Hata yazımı DURDURMAZ."""
    try:
        adaylar = sorted((Path(kok) / YEDEK_DIZINI).glob("*-isaret*"), key=lambda p: p.stat().st_mtime_ns)
        for p in adaylar[:-AZAMI_ISARET_YEDEGI]:
            shutil.rmtree(p)
    except OSError:
        logger.warning("kabin işaretleri: eski yedekler silinemedi", exc_info=True)


def _kendiliginden_yazilamaz(kaynak: str, kare: dict, eski: dict | None, eski_hata) -> str | None:
    """2.4.5: kayıtlı konum bu kameradan KENDİLİĞİNDEN değiştirilemez mi → neden kodu; değiştirilebilirse None. Operatörün "İşaretleri
    denetle"si (`ekran`) ve ezilecek dosyanın olmadığı ilk yazım serbest. Eski kayıtta kimlik yoksa sürüş kapısı gibi indekse bakılır."""
    if kaynak == "ekran" or (eski is None and not eski_hata):
        return None
    if not (kare.get("kimlik") or {}).get("vidpid"):
        return "kamera_kimliksiz"
    if eski is None:
        return None  # bozuk dosya: kamerası okunamaz; yedeklenip yenilenir (KI1)
    kayitli = eski["kamera"]
    ayni = _sd().kimlik_ayni(kayitli.get("kimlik"), kare["kimlik"])
    if ayni is None:
        ayni = kayitli.get("indeks") == kare.get("indeks")
    return None if ayni else "kamera_farkli"


def kal_kur(sonuc: dict, *, und, intr, yol, kare: dict, ext, eski: dict | None) -> dict:
    """İyi işaret pozu → sürüm 3 kalibrasyon sözlüğü (`sd.kaydet` sürümü ve bütünlüğü ekler). Sahibin ölçüleri (fantom, numune
    tabanı, plaka yüksekliği) eski dosyadan KORUNUR; elle kalibrasyonun konum / ölçü / doğrulama alanları TAŞINMAZ."""
    import numpy as np

    sd = _sd()
    h, w = und.shape[:2]
    eski = eski or {}
    try:
        ph = float((eski.get("plaka") or {}).get("yukseklik_mm"))
    except (TypeError, ValueError):
        ph = sd.VARSAYILAN_PLAKA_YUKSEKLIGI_MM
    if not (sd._sonlu(ph) and 0.0 <= ph <= 100.0):
        ph = sd.VARSAYILAN_PLAKA_YUKSEKLIGI_MM
    duzlem_y = -float(ext[1]) * 10.0 / 2.0 + ph
    C = [float(v) for v in sonuc["kamera_konumu_mm"]]
    lens_cm = {
        "sol": round(float(ext[0]) / 2.0 - C[0] / 10.0, 2),
        "on": round(C[2] / 10.0 + float(ext[2]) / 2.0, 2),
        "taban": round(C[1] / 10.0 + float(ext[1]) / 2.0, 2),
    }
    kal = {
        "kaynak": sd.KAYNAK_ISARET,
        "tarih": sd.zaman_damgasi(),
        "kamera": {"indeks": kare.get("indeks"), "kimlik": kare.get("kimlik"), "genislik": int(w), "yukseklik": int(h)},
        "ic_parametre": {
            "npz": getattr(yol, "name", None),
            "sha256": sd.npz_sha256(yol) if yol else None,
            "K": np.asarray(intr.K).tolist(),
            "D": np.asarray(intr.D).ravel().tolist(),
        },
        "kabin_ext_cm": [float(v) for v in ext],
        "plaka": {"tur": 24, "dis_mm": list(sd.PLAKA_DIS_MM[24]), "yukseklik_mm": ph},
        "duzlem_y_mm": round(duzlem_y, 3),
        "R": sonuc["R"],
        "rvec": sonuc["rvec"],
        "t_mm": sonuc["t_mm"],
        "kamera_konumu_mm": sonuc["kamera_konumu_mm"],
        # Numune tabanı ayarı (lens → taban uzaklığı) bu yüksekliği kullanır — işaret pozunda HESAPLANAN lens (ölçü istenmez).
        "olculen_lens_cm": lens_cm,
        "lens_kaynagi": "isaret",
        "isaret": {
            k: sonuc[k]
            for k in ("gorunen", "toplam", "rms_px", "azami_px", "halkalar", "centikler", "tanim_sha256", "sure_ms")
        },
        "oynamalar": list(eski.get("oynamalar") or [])[-AZAMI_OYNAMA_KAYDI:]
        if eski.get("kaynak") == sd.KAYNAK_ISARET
        else [],
    }
    hm = sd.DuzlemHaritasi(kal)
    kal["gorus_alani"] = sd.gorus_alani(hm, hm.numune_y_mm)
    oz = sd.sahne_ozniteligi_say(und)
    kal["referans"] = {"sahne_denetimi": bool(oz >= sd.SAHNE_ASGARI_OZNITELIK), "oznitelik": int(oz)}
    for alan in ("fantom", "numune_tabani"):
        if eski.get(alan):
            kal[alan] = eski[alan]
    return kal


def _ayni_kamera(a: dict, b: dict) -> bool:
    """İki kayıt aynı kamera + çözünürlük + iç parametre mi (kimlik biliniyorsa kimlik, bilinmiyorsa indeks)."""
    sd = _sd()
    ka, kb = a.get("kamera") or {}, b.get("kamera") or {}
    ayni = sd.kimlik_ayni(ka.get("kimlik"), kb.get("kimlik"))
    if ayni is None:
        ayni = ka.get("indeks") == kb.get("indeks")
    return bool(
        ayni
        and (ka.get("genislik"), ka.get("yukseklik")) == (kb.get("genislik"), kb.get("yukseklik"))
        and (a.get("ic_parametre") or {}).get("sha256") == (b.get("ic_parametre") or {}).get("sha256")
    )


def _sec(sonuclar: list) -> dict:
    """Birden çok karenin çözümünden: geçerlilerin lens konumu ORTANCASINA en yakın olan (tek karelik sapmayı eler); geçerli yoksa
    en çok işaret görülen."""
    import numpy as np

    gecerli = [s for s in sonuclar if s["gecerli"]]
    if not gecerli:
        return max(sonuclar, key=lambda s: s["gorunen"])
    orta = np.median([s["kamera_konumu_mm"] for s in gecerli], axis=0)
    return min(gecerli, key=lambda s: float(np.linalg.norm(np.asarray(s["kamera_konumu_mm"]) - orta)))


def guncelle(bgrler: list, kare: dict, *, kaynak: str = "ekran", gosterim: int | None = None) -> dict:
    """Ham kabin kamerası kare(ler)i → işaret pozu → (iyiyse ve gerekiyorsa) sürüm 3 dosya. Eşzamanlı ikinci çağrı beklemez, None
    özetiyle döner. @return özet {"gecerli", "neden", "eylem", "gorunen", "toplam", "rmsPx", "azamiPx", "yazildi", "farkMm",
    "kameraOynadi", "sureMs", "yedek", "_gosterim" (istenirse işaretli BGR)}."""
    if not _kilit.acquire(blocking=False):
        return {"gecerli": False, "neden": "mesgul", "eylem": None, "yazildi": False}
    try:
        return _guncelle(bgrler, kare, kaynak, gosterim)
    finally:
        _kilit.release()


def _sahne_kaymis(kal: dict, und, kaynak: str = "ekran") -> bool:
    """R4-B.3 (2.4.2): sabit sahne, kare başına denetimin KESTİĞİ kadar (`SAHNE_KAYMA_ESIGI_PX` 12 px ≈ 5–6 mm) kaymış mı. "Oynamış" eşiği
    (`POZ_FARK_MM` 10 mm) bunun ÜSTÜNDE: aradaki küçük kaymada kayıt "güncel" sayılıp yenilenmezse `kamera_oynamis` kilidi "İşaretleri
    denetle" ile hiç AÇILMAZ. Dokunulmamış kamerada (ışık / plaka değişse de) ölçülen kayma ≤ 3,3 px (KA1 kareleri) → gürültü yazdırmaz.
    Referans kare yok → False (karar yalnız poz farkında). Ölçülüp eşiği aşan sahne her kaynakta "kaymış".
    INC-B-5 (R4-F.1'in dar kolları, erken inceleme B:G2b) — karar KAYNAĞA göre:
    - OPERATÖR eylemi (`kaynak="ekran"`, "İşaretleri denetle"): R4-F.1 — ÖLÇÜLEMEYEN sahne "kaymış" (kapı onu `kamera_oynamis` sayar,
      yoksa kilit açılmıyordu); referans sahne denetimine UYGUN DEĞİLSE ve YENİ kare uygun referans olacaksa (öznitelik ≥
      `SAHNE_ASGARI_OZNITELIK`, `kal_kur`'un ölçütü) "kaymış" → yeni kare ardışık doğrulamadan geçerse referans olur (fantom hattı uygun
      olmayan referansla HER karede keser; R4-F.1'in erken `False`'u bu kilidi hiç açmıyordu). Yeni kare de az öznitelikliyse yenileme
      fayda vermez → 2.4.2 kararı (aynı poz her basışta yeniden YAZILMAZ, KI1).
    - OTOMATİK yollar (`surus` seans içi, `kapi`): 2.4.2 kararı — ölçülemeyen sahne "kaymamış" (örtülü / elli kare operatörsüz referans
      OLMAZ: STOP ve TE-4 Sürdür onayı atlanmaz); uygun olmayan referansta da ölçülüp kaymış sahne "kaymış" (R4-F.1'in erken `False`'u
      bunu kesiyordu — "AYNEN" değildi)."""
    import cv2
    import numpy as np

    ref = kal.get("_referans_gri")
    if ref is None:
        return False
    eylem = kaynak == "ekran"
    sd = _sd()
    if not (kal.get("referans") or {}).get("sahne_denetimi"):
        if eylem and sd.sahne_ozniteligi_say(und) >= sd.SAHNE_ASGARI_OZNITELIK:
            return True
        eylem = False
    maske = cv2.erode((ref > 0).astype(np.uint8) * 255, np.ones((7, 7), np.uint8))
    s = sd.sahne_kaymasi(ref, und, referans_maske=maske, tam_genislik=int(kal["kamera"]["genislik"]))
    if not s.get("olculdu"):
        return eylem
    return not s.get("gecti")


def _poz_farki(a: dict, b: dict) -> float:
    """İki kalibrasyon sözlüğünün eşleme farkı (mm); karşılaştırılamazsa (boyut farklı) sonsuz."""
    try:
        return float(_ki().harita_farki_mm(a, b))
    except ValueError:
        return float("inf")


def _guncelle(bgrler, kare, kaynak, gosterim):
    import numpy as np
    from pemf_ai.cv_common import image_quality
    from pemf_ai.cv_common.coord_transform import undistort_image

    sd, ki = _sd(), _ki()
    _son_deneme["zaman"] = time.monotonic()
    h, w = bgrler[0].shape[:2]
    ozet: dict = {
        "zaman": sd.zaman_damgasi(),
        "kaynak": kaynak,
        "yazildi": False,
        "farkMm": None,
        "kameraOynadi": False,
    }
    try:
        mdl, ext = model()
    except ki.TanimHatasi as e:
        logger.error("kabin tanımı okunamadı: %s", e)
        ozet.update({"gecerli": False, "neden": "tanim_yok"})
        return _bitir(ozet)
    intr, yol = _ic_parametre(w, h)
    if intr is None:
        ozet.update({"gecerli": False, "neden": "ic_parametre_yok"})
        return _bitir(ozet)
    K = sd._yeni_K(intr.K, intr.D, (w, h))
    kok = _veri_koku()
    eski, eski_hata = sd.yukle(kok)
    onceki = _onceki_poz(eski, w, h)
    unds = [undistort_image(b, intr) for b in bgrler]
    sonuclar = [ki.poz_coz(u, K, mdl, onceki=onceki) for u in unds]
    # KA KP2: kalite kalan kare poz YAZDIRMAZ (çözüm yine gösterilir); hiçbir kare geçmediyse özet kaliteyi söyler
    kaliteler = [image_quality.kare_karari(b) for b in bgrler]
    ozet["kalite"] = None if any(q is None for q in kaliteler) else kaliteler[0]
    s = _sec(sonuclar)
    und = unds[sonuclar.index(s)]
    ozet.update(
        {
            "gecerli": bool(s["gecerli"]),
            "neden": s["neden"],
            "gorunen": s["gorunen"],
            "toplam": s["toplam"],
            "rmsPx": s["rms_px"],
            "azamiPx": s["azami_px"],
            "sureMs": round(float(np.median([x["sure_ms"] for x in sonuclar])), 1),
            "halkalar": {a: bool(v["gorundu"]) for a, v in s["halkalar"].items()},
            "centikler": {a: bool(v["gorundu"]) for a, v in s["centikler"].items()},
        }
    )
    if gosterim:
        ozet["_gosterim"] = ki.isaretli_kare(und, K, mdl, s, gosterim)
    if ozet["kalite"] or not s["gecerli"]:
        _aday.clear()
        if ozet["kalite"]:
            ozet.update({"gecerli": False, "neden": "kalite"})
        return _bitir(ozet)
    # KA KP3: yalnız kaliteden geçen ve YAZIMA yeterli (`yazim_yeterli`) çözümler dosyaya gidebilir; yoksa son geçerli konum kalır
    yeterli = [(x, u) for x, u, q in zip(sonuclar, unds, kaliteler) if q is None and ki.yazim_yeterli(x)]
    if not yeterli:
        _aday.clear()
        # TE-1 (Y522): GERÇEK neden — işaret SAYISI yetmiyor ("yetersiz": örtülü / görünmüyor) mı, yoksa işaretler görünüyor ama artık
        # sınırın üstünde mi ("kamera_yeri": kamera yerinden oynamış). 15-12'de ikincisi "örtüyor olabilir" diye söyleniyordu.
        ozet.update({"gecerli": False, "neden": ki.yazim_red_nedeni(s) or "yetersiz"})
        return _bitir(ozet)
    s = _sec([x for x, _u in yeterli])
    und = next(u for x, u in yeterli if x is s)
    yeni = kal_kur(s, und=und, intr=intr, yol=yol, kare=kare, ext=ext, eski=eski)
    fark = None
    if eski is not None:
        try:
            fark = ki.harita_farki_mm(eski, yeni)
        except Exception:  # eski dosya başka boyutta / bozuk alan — karşılaştırılamaz, yine de yazılır
            logger.info("kabin işaretleri: kayıtlı pozla karşılaştırılamadı", exc_info=True)
    ozet["farkMm"] = None if fark is None else round(fark, 2)
    ayni_kaynak = eski is not None and eski.get("kaynak") == sd.KAYNAK_ISARET
    if (
        ayni_kaynak
        and _ayni_kamera(eski, yeni)
        and fark is not None
        and fark <= ki.POZ_FARK_MM
        and not _sahne_kaymis(eski, und, kaynak)
    ):
        _aday.clear()
        return _bitir(ozet)  # kayıtlı işaret pozu güncel (R4-B.3: sahne de kaymamış) — diske yazılmaz
    engel = _kendiliginden_yazilamaz(kaynak, kare, eski, eski_hata)
    if engel:
        _aday.clear()
        ozet["neden"] = engel
        logger.warning(
            "kabin işaretleri: kayıtlı kalibrasyon bu kameradan kendiliğinden DEĞİŞTİRİLMEDİ (%s, %s)", engel, kaynak
        )
        return _bitir(ozet)
    # KA KP3 ARDIŞIK DOĞRULAMA: yazım için ya bu çağrıdaki ≥ 2 yeterli kare birbirine ≤ ARDISIK_UYUM_MM (İşaretleri denetle, 3 kare) ya
    # da bir önceki çağrının adayı yeni çözüme ≤ ARDISIK_UYUM_MM. Değilse yeni çözüm ADAY olur (dosya yazılmaz; tek karelik sıçrama
    # yazılmaz). TE-3: "oynamış" eşiği (`POZ_FARK_MM`) yükseldi, bu süzgeç AYNEN (KA1 doğrulaması).
    pozlar = [dict(yeni, R=x["R"], t_mm=x["t_mm"], kamera_konumu_mm=x["kamera_konumu_mm"]) for x, _u in yeterli]
    uyumlu = sum(1 for p in pozlar if _poz_farki(yeni, p) <= ki.ARDISIK_UYUM_MM)
    if uyumlu < 2 and not (_aday.get("poz") is not None and _poz_farki(_aday["poz"], yeni) <= ki.ARDISIK_UYUM_MM):
        _aday.clear()
        _aday.update({"poz": yeni, "zaman": time.monotonic()})
        ozet["neden"] = "aday"
        return _bitir(ozet)
    _aday.clear()
    if fark is not None and fark > ki.POZ_FARK_MM:
        ozet["kameraOynadi"] = True
        kayit = {
            "tarih": ozet["zaman"],
            "fark_mm": round(fark, 2),
            "onceki_kaynak": eski.get("kaynak") or "elle",
            "onceki_tarih": eski.get("tarih"),
        }
        yeni["oynamalar"] = (list(yeni.get("oynamalar") or []) + [kayit])[-AZAMI_OYNAMA_KAYDI:]
        logger.warning(
            "Kabin kamerası OYNAMIŞ: kayıtlı pozdan %.1f mm fark — yeni işaret pozu yazılıyor (%s)", fark, kaynak
        )
        _denetim_izi("kabin_kamerasi_oynadi", kayit)
    try:
        if eski is not None or eski_hata:  # bozuk dosya da ezilmeden önce saklanır
            ozet["yedek"] = _yedekle(kok, eski or {}, "isaret" if ayni_kaynak else "elle")
        sd.kaydet(kok, yeni, referans_bgr=und)
    except OSError as e:
        logger.warning("kabin işaret pozu yazılamadı: %r", e)
        ozet["neden"] = "yazilamadi"
        return _bitir(ozet)
    ozet["yazildi"] = True
    _eski_isaret_yedeklerini_sil(kok)
    _denetim_izi(
        "kabin_isaret_pozu_yazildi",
        {
            "kaynak": kaynak,
            "kamera_konumu_mm": yeni["kamera_konumu_mm"],
            "isaret": yeni["isaret"],
            "fark_mm": ozet["farkMm"],
        },
    )
    return _bitir(ozet)


def _bitir(ozet: dict) -> dict:
    ozet["eylem"] = eylem_metni(ozet.get("neden"), ozet.get("kalite"))
    with _kilit_son:
        _son.clear()
        _son.update({k: v for k, v in ozet.items() if not k.startswith("_") and k != "eylem"})
    return ozet


def _deneme_araligi() -> float:
    """KA KP3: aday doğrulama beklerken kısa aralık, yoksa olağan aralık."""
    return ISARET_ONAY_ARALIGI_SN if _aday else ISARET_ARALIGI_SN


def surus_karesi(frame_bgr, kare: dict, *, zorla: bool = False) -> None:
    """AI Pro kare döngüsünden (hedef bulmadan ÖNCE): `ISARET_ARALIGI_SN`'de bir işaret pozunu tazele. Hata sürüşü DURDURMAZ (günlük);
    poz bulunamazsa kayıtlı poz / kilit AYNEN. KA KP5: `zorla` aralık beklemeden dener (kalite engeli kalkınca)."""
    if not zorla and time.monotonic() - _son_deneme["zaman"] < _deneme_araligi():
        return
    try:
        if frame_bgr is None or getattr(frame_bgr, "ndim", 0) != 3:
            return
        guncelle([frame_bgr], kare, kaynak="surus")
    except Exception:
        logger.warning("kabin işaretleri: sürüş karesinde poz tazelenemedi", exc_info=True)


def kameradan_dene() -> bool:
    """Kalibrasyon dosyası yok / bozukken (sürüş kapısı): seçili kabin kamerasından bir kare → işaret pozu (aralıklı — kapı her
    istekte kamera açmasın). Kamera meşgul / seçili değil / kare yok → False (kilit AYNEN). @return dosya yazıldı mı."""
    if time.monotonic() - _son_deneme["zaman"] < _deneme_araligi():
        return False
    try:
        from pemf_backend.cabin import cabin_calibration

        bgrler, kare = cabin_calibration._kamera_karesi(1)
    except Exception:
        _son_deneme["zaman"] = time.monotonic()
        logger.info("kabin işaretleri: kapı denemesinde kare alınamadı", exc_info=True)
        return False
    return bool(
        guncelle(bgrler, {"indeks": kare.get("indeks"), "kimlik": kare.get("kimlik")}, kaynak="kapi").get("yazildi")
    )
