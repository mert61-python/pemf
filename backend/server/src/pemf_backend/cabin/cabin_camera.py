# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KABİN KAMERASI — seçim (cihaz düzeyi) ve açılış. T2D-2 · Tezgâh-2 #3. AI Pro hazırlık önizlemesi ve seans döngüsü
kamerayı YALNIZ buradan açar.

ÖLÇÜLEN KUSUR (Tezgâh-2, 2026-10-23): `ai_router` sabit `cv2.VideoCapture(0)` açıyordu → dahili kameralı dizüstünde kabin
kamerası (Pusat, Windows'ta "FHD Camera") DEĞİL dahili kamera açıldı; çözünürlük istenmediği için kare 640×480 geldi
(1080p kalibrasyonu geçersiz, 640×480 ↔ 1080p görüş alanı farklı).

SÖZLEŞME:
  * Kamera cihaz düzeyinde SEÇİLİR (T3 · Y190: petri / fantom analiz panelinde ve AI Pro panelinde "Kabin kamerası" bölümü;
    Ayarlar'dan kaldırıldı) ve `<veri kökü>/kabin_kamerasi.json`'da hatırlanır — hesaptan / profilden bağımsız (dil seçimi gibi, Y161).
  * Seçim yoksa kamera AÇILMAZ: `KameraSecilmedi` (çağıran eylem söyleyen iletiyi verir). 0 numaralı (çoğu dizüstünde dahili)
    kameraya SESSİZ düşüş YOK.
  * Açılır açılmaz, İLK okumadan ÖNCE çözünürlük istenir (KD madde 0: sabit düzlem kalibrasyonu varsa ONUN boyutu, yoksa kameranın
    EN YÜKSEK kendi modu — `istenen_cozunurluk`; eskiden sabit 1920×1080) — MSMF'de akış başladıktan sonra çözünürlük değiştirmek `(-215)
    _step >= minstep` hatası verir (Tezgâh-2 ölçümü). Kamera başka boyut verirse kare o boyutta gelir; K ölçeklemesi kenar
    oranı farklıysa reddedilir (`cv_common.coord_transform.olcekli_intrinsics`).
  * CANLI oturum (T3 · Y190, petri / fantom canlı önizleme + otomatik analiz): seçili kamera arka planda AÇIK tutulur, son kare
    bellekte (`canli_baslat` / `canli_kare` / `canli_durdur`). Her karede kamerayı açıp kapamak saniyeler sürerdi. Oturum
    `CANLI_ZAMAN_ASIMI_SN` boyunca kare istenmezse kendiliğinden kapanır (sekme kapandı → kamera bırakılır). `kamera_ac` (AI Pro
    hazırlık / seans, tek kare) açık canlı oturumu ÖNCE kapatır — AI Pro önceliklidir, iki `VideoCapture` çakışmaz.
  * KİMLİK (KD-2, sahip kararı): seçim indeksle BİRLİKTE kameranın Windows ADI + VID/PID + AYGIT YOLU ile saklanır
    (`kamera_kimligi`). Açılışta MSMF sırası yeniden okunur: önce aygıt yolu, yol değişmişse (başka USB girişi) ad + VID/PID'i TEK
    olan aygıt; bulunamazsa kamera AÇILMAZ (`KameraBulunamadi`) — MSMF sırası değişince (KD-1: Pusat 1 → 0) yanlış kameraya düşülmez.
    Aygıt listesi okunamıyorsa (Windows dışı / MF hatası) saklı indeks kullanılır ve günlüğe yazılır.
  * DİJİTAL İKİZ (DI3 · Y436): canlı oturumun tüketicisi olabilir (`canli_baslat(sahip=…)` / `canli_birak`) ve AI Pro sürerken
    kamerayı ikinci kez açmadan AI Pro döngüsünün paylaştığı kareyi okur (`paylasilan_kare_yaz` / `paylasilan_kare`). Kare yalnız
    bellekte — diske / günlüğe yazılmaz.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import threading
import time
from pathlib import Path

from pemf_backend.common.temp_files import new_temp_file, replace_when_free

KAMERA_DOSYASI = "kabin_kamerasi.json"
ORTAM_DEGISKENI = "PEMF_KABIN_KAMERASI"
#: OpenCV `CAP_PROP_FRAME_WIDTH` / `HEIGHT` (kararlı sayılar; cv2 sabiti yoksa).
_CAP_GENISLIK, _CAP_YUKSEKLIK = 3, 4
#: Ayarlar'daki taramada denenecek indeksler (0..N-1). OpenCV kamera ADI vermez; kullanıcı küçük önizlemeden tanır.
TARAMA_INDEKS_SAYISI = 4
_AZAMI_INDEKS = 63
_ONIZLEME_GENISLIK = 240


class KameraSecilmedi(RuntimeError):
    """Kabin kamerası seçilmemiş — kamera açılmadı (dahili kameraya sessiz düşüş yok)."""


class KameraBulunamadi(KameraSecilmedi):
    """KD-2: seçili kameranın KİMLİĞİ (ad + VID/PID + aygıt yolu) bağlı aygıtlarda yok — kamera AÇILMADI (başka kameraya düşüş yok).
    `KameraSecilmedi` alt sınıfı: her yakalayıcı kamerayı açmadan durur; ileti `secim_hatasi_metni` ile kimliği söyler."""

    def __init__(self, secim: dict):
        super().__init__(secim)
        self.secim = dict(secim or {})


def secim_hatasi_metni(e: Exception) -> str:
    """`KameraSecilmedi` / `KameraBulunamadi` → istek dilinde EYLEM metni."""
    from pemf_backend.common import translate as ceviri

    if isinstance(e, KameraBulunamadi):
        k = e.secim.get("kimlik") or {}
        p = {"ad": str(k.get("ad") or "?"), "vidpid": str(k.get("vidpid") or "?")}
        return ceviri.t("ayarlar.kabinKamerasi.kimlikBulunamadi", **p)
    return ceviri.t("ai.pro.hazirlik.kameraSecilmedi")


class KameraMesgul(RuntimeError):
    """D3I-A3.2: canlı oturum başlatılırken kamerayı AI Pro (hazırlık / seans) devraldı — canlı AÇILMADI (AI Pro önceliği)."""


def _veri_koku() -> Path:
    from pemf_backend.common.path_utils import get_app_data_directory

    return Path(get_app_data_directory())


def _gecerli_indeks(deger) -> int | None:
    if isinstance(deger, bool) or not isinstance(deger, int):
        return None
    return deger if 0 <= deger <= _AZAMI_INDEKS else None


def _ortam_indeksi() -> int | None:
    ham = (os.environ.get(ORTAM_DEGISKENI) or "").strip()
    try:
        return _gecerli_indeks(int(ham)) if ham else None
    except ValueError:
        return None


def secili_kamera() -> dict | None:
    """Seçili kabin kamerası `{"indeks": int, "kaynak": "ortam" | "ayar", "kimlik": {"ad", "vidpid", "aygit_yolu"} | None}`; hiç
    seçilmemiş / dosya bozuk → None. `PEMF_KABIN_KAMERASI` (tezgâh / kiosk) ayarın ÖNÜNDEdir (kimliksiz); sahada tanımlı değildir."""
    i = _ortam_indeksi()
    if i is not None:
        return {"indeks": i, "kaynak": "ortam"}
    try:
        veri = json.loads((_veri_koku() / KAMERA_DOSYASI).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    indeks = _gecerli_indeks(veri.get("indeks")) if isinstance(veri, dict) else None
    if indeks is None:
        return None
    k = veri.get("kimlik")
    kimlik = (
        {"ad": k.get("ad"), "vidpid": k.get("vidpid"), "aygit_yolu": k.get("aygit_yolu")}
        if isinstance(k, dict) and k.get("vidpid")
        else None
    )
    # Kimlik YALNIZ biliniyorsa alan olarak eklenir (KD-2 öncesi seçim / ortam değişkeni: sözlük biçimi değişmez).
    return {"indeks": indeks, "kaynak": "ayar", **({"kimlik": kimlik} if kimlik else {})}


def kamera_sec(indeks) -> dict:
    """Seçimi atomik yazar (geçici dosya + os.replace). Geçersiz indeks → ValueError; disk hatası → OSError. KD-2: o anki MSMF
    listesinden bu indeksin KİMLİĞİ de yazılır (okunamazsa kimliksiz — açılış indekse düşer)."""
    from pemf_backend.cabin import camera_id as kamera_kimligi

    i = _gecerli_indeks(indeks)
    if i is None:
        raise ValueError(indeks)
    kimlik = next(
        (
            {k: a.get(k) for k in ("ad", "vidpid", "aygit_yolu")}
            for a in kamera_kimligi.msmf_kameralar() or []
            if a.get("indeks") == i
        ),
        None,
    )
    kok = _veri_koku()
    kok.mkdir(parents=True, exist_ok=True)
    fd, gecici = new_temp_file(kok)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump({"indeks": i, **({"kimlik": kimlik} if kimlik else {})}, f, ensure_ascii=False)
        replace_when_free(gecici, kok / KAMERA_DOSYASI)
    except Exception:
        try:
            os.unlink(gecici)
        except OSError:
            pass
        raise
    _odak_yaz(None)  # TE-5: yeni seçim → odak durumu bilinmiyor; sabit odak yeniden denenir
    return {"indeks": i, "kaynak": "ayar", **({"kimlik": kimlik} if kimlik else {})}


#: KD madde 0 (2026-11-10): kalibrasyon YOKSA kameranın EN YÜKSEK kendi modu — büyük değer istenir, sürücü desteklediği en büyük
#: modu verir (ölçüldü: Pusat ve dahili HP, 9999×9999 → 1920×1080; yükseltme / ölçekleme YOK). Gelen kare boyutu kullanılır.
AZAMI_ISTEK = (9999, 9999)


def istenen_cozunurluk() -> tuple[int, int] | None:
    """SABİT DÜZLEM kalibrasyonu (veri kökü) varsa ONUN çözünürlüğü — kalibrasyon yalnız o boyutta geçerlidir; yoksa / okunamazsa None
    (= kameranın en yüksek kendi modu). Bozuk kalibrasyon çözünürlük SEÇMEZ (hat onu zaten "bozuk" diye reddeder)."""
    try:
        from pemf_ai.cv_common import fixed_plane as sd

        kal, hata = sd.yukle(_veri_koku())
    except Exception:
        logging.getLogger(__name__).debug("kabin kamerasi: kalibrasyon cozunurlugu okunamadi", exc_info=True)
        return None
    if kal is None or hata:
        return None
    try:
        return int(kal["kamera"]["genislik"]), int(kal["kamera"]["yukseklik"])
    except (KeyError, TypeError, ValueError):
        return None


def _cozunurluk_iste(cap, cv2) -> None:
    """Çözünürlük isteği (ilk okumadan ÖNCE — sonra değiştirmek MSMF `_step >= minstep`): kalibrasyon varsa onun boyutu, yoksa
    `AZAMI_ISTEK` (kameranın en yüksek modu). Kamera desteklemezse OpenCV yok sayar; istek hatası kamerayı DÜŞÜRMEZ (günlük)."""
    w, h = istenen_cozunurluk() or AZAMI_ISTEK
    try:
        cap.set(getattr(cv2, "CAP_PROP_FRAME_WIDTH", _CAP_GENISLIK), float(w))
        cap.set(getattr(cv2, "CAP_PROP_FRAME_HEIGHT", _CAP_YUKSEKLIK), float(h))
    except Exception:
        logging.getLogger(__name__).warning("kabin kamerasi: %sx%s istegi uygulanamadi", w, h, exc_info=True)


#: KA KP7 (istem 112): SABİT ODAK. ÖLÇÜLDÜ (KA1, elle odak taraması `b_odak` 0–255): 150 aydınlık 13 sahnenin 13'ünde en net (sahnenin
#: en iyisine oran 1,00; diğerleri ≤ 0,87; 200 → 0,56; 255 → 0,37); otomatik odak P sahnelerinde 4–5 kat bulanık. Ayar sürücüde KALICI.
SABIT_ODAK = 150
#: Odak geri okuması bu kadar saparsa kamera sabit odağı desteklemiyor sayılır (otomatik odağa dönülür). MSMF'de geri okumaya BAKILMAZ
#: (`_odak_kilidi_tuttu`).
ODAK_GERI_OKUMA_PAYI = 5
#: Pozlama: önceki programın bıraktığı ELLE pozlama sıfırlanır → otomatik (MSMF / DSHOW 0.75; tutmazsa 1). Sabit pozlama bu sürümde
#: VARSAYILAN KAPALI (KA1: −4 → orta parlaklık ~102–105, karanlık eşiğinin yalnız ~17 puan üstü; loş odada AI Pro'yu kilitlerdi) —
#: `kabin_kamerasi.json` içinde `"ayar": {"pozlama": −11…0}` verilirse elle (0.25) + EXPOSURE.
OTOMATIK_POZLAMA = (0.75, 1.0)
ELLE_POZLAMA = 0.25
_CAP_AUTOFOCUS, _CAP_FOCUS, _CAP_AUTO_EXPOSURE, _CAP_EXPOSURE = 39, 28, 21, 15


def _sayi_araliginda(deger, alt: float, ust: float) -> float | None:
    if isinstance(deger, bool) or not isinstance(deger, (int, float)) or not alt <= float(deger) <= ust:
        return None
    return float(deger)


def kamera_ayari() -> dict:
    """KA KP7: `kabin_kamerasi.json` → `"ayar": {"odak": 0–255, "pozlama": −11…0}` (ikisi de isteğe bağlı; geçersiz değer yok sayılır)."""
    try:
        veri = json.loads((_veri_koku() / KAMERA_DOSYASI).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    a = veri.get("ayar") if isinstance(veri, dict) else None
    if not isinstance(a, dict):
        return {}
    out = {}
    odak, pozlama = _sayi_araliginda(a.get("odak"), 0.0, 255.0), _sayi_araliginda(a.get("pozlama"), -11.0, 0.0)
    if odak is not None:
        out["odak"] = odak
    if pozlama is not None:
        out["pozlama"] = pozlama
    return out


#: TE-5: son açılışın odak durumu (süreç boyu) — durum ekranı (`odak_durumu`) ve tek tanı satırı bundan. `kip`: None (kamera bu açılışta
#: henüz açılmadı / ayar uygulanamadı) | "sabit" | "otomatik"; `neden`: otomatikse "desteklenmiyor" | "net_degil".
_odak: dict = {"kip": None, "deger": None, "neden": None}
#: TE-5: otomatik odakta TEK KARE alırken kararlılık beklemesinin üst sınırı (KA1: otomatik odak 6–20 sn'de toparlanıyor; net kare gelince
#: hemen biter). Döngüler (hazırlık / seans / canlı) beklemez — kalite dönünce zaten hemen yeniden ölçerler.
OTOMATIK_ODAK_KARARLILIK_SN = 10.0


def odak_durumu() -> dict:
    """TE-5: kabin kamerasının odak durumu (kopya) — `{"kip", "deger", "neden"}`."""
    return dict(_odak)


def _odak_yaz(kip: str | None, deger: float | None = None, neden: str | None = None) -> None:
    """TE-5: odak durumunu yazar; günlüğe YALNIZ değişince (15-12'de her açılışta aynı uyarı: 19 / 19 satır)."""
    yeni = {"kip": kip, "deger": deger, "neden": neden}
    if yeni == _odak:
        return
    _odak.update(yeni)
    if kip == "otomatik":
        logging.getLogger(__name__).warning("kabin kamerasi: OTOMATIK odak (%s) — sabit odak kullanilmiyor", neden)
    elif kip == "sabit":
        logging.getLogger(__name__).info("kabin kamerasi: sabit odak %s", deger)


def _odak_kilidi_tuttu(cap, fo: int, odak: float, yazildi: bool) -> bool:
    """TE-5: sabit odak gerçekten tuttu mu. Sürücü yazmayı reddettiyse (`set` False) HAYIR. ÖLÇÜLDÜ (OpenCV 4.11 MSMF,
    `CvCapture_MSMF::readComplexPropery` makine kodu): `get(CAP_PROP_FOCUS)` güncel değeri okusa da ardından `GetRange` aynı değişkene
    VARSAYILANI yazıyor → her zaman varsayılan döner (bu kamerada 0). 2.4.1 bu yüzden tutan kilidi her açılışta kendisi geri alıyordu
    (tezgâh 15-12: "istenen 150.0, geri okunan 0.0", 19 / 19; aynı kamera DirectShow'da 150'yi uygulayıp geri okuyor — KA1). MSMF'de
    kanıt yazmanın kabulüdür; görüntü yine de netleşmezse `KararlilikIzci` otomatiğe döndürür. Öteki arka uçlarda geri okuma geçerli."""
    if not yazildi:
        return False
    try:
        if cap.getBackendName() == "MSMF":
            return True
    except Exception:
        pass  # arka uç adı okunamadı → geri okuma denetimi (ihtiyatlı taraf)
    return abs(float(cap.get(fo)) - odak) <= ODAK_GERI_OKUMA_PAYI


def odagi_otomatige_al(cap, cv2=None) -> bool:
    """TE-5: sabit odak kabul edildi ama görüntü NETLEŞMEDİ (kamera yüksekliği / merceği farklı) → otomatik odak. Bu süreçte sonraki
    açılışlar da otomatik (kamera yeniden seçilince sabit odak yeniden denenir). @return dönüldü mü (zaten sabit değilse False)."""
    if _odak["kip"] != "sabit":
        return False
    try:
        cap.set(getattr(cv2, "CAP_PROP_AUTOFOCUS", _CAP_AUTOFOCUS), 1.0)
    except Exception:
        logging.getLogger(__name__).warning("kabin kamerasi: otomatik odaga donulemedi", exc_info=True)
        return False
    _odak_yaz("otomatik", neden="net_degil")
    return True


def _sabit_ayar_uygula(cap, cv2) -> dict:
    """KA KP7: İLK okumadan ÖNCE (`kamera_ac`) otomatik odak KAPALI + sabit odak (`SABIT_ODAK` ya da ayar), pozlama otomatiğe (ayar
    verilmişse elle + değer). Kilit tutmadıysa (`_odak_kilidi_tuttu`) ya da bu süreçte sabit odakta görüntü netleşmediyse otomatik odak
    (KP5 kararlılık beklemesi + KP2 kalite kapısı geri dönüş yoludur). Hata kamerayı DÜŞÜRMEZ. @return uygulanan durum."""
    log = logging.getLogger(__name__)
    ayar = kamera_ayari()
    odak = ayar.get("odak", float(SABIT_ODAK))
    af = getattr(cv2, "CAP_PROP_AUTOFOCUS", _CAP_AUTOFOCUS)
    fo = getattr(cv2, "CAP_PROP_FOCUS", _CAP_FOCUS)
    ae = getattr(cv2, "CAP_PROP_AUTO_EXPOSURE", _CAP_AUTO_EXPOSURE)
    ex = getattr(cv2, "CAP_PROP_EXPOSURE", _CAP_EXPOSURE)
    durum: dict = {}
    try:
        yazildi = _odak["neden"] != "net_degil"
        if yazildi:
            # `set` sürücünün kabulünü döndürür; ikisi de kabul edilmeli (AF kapalı + değer)
            yazildi = cap.set(af, 0.0) is not False and cap.set(fo, odak) is not False
        if "pozlama" in ayar:
            cap.set(ae, ELLE_POZLAMA)
            cap.set(ex, ayar["pozlama"])
            durum["pozlama"] = ayar["pozlama"]
        else:
            cap.set(ae, OTOMATIK_POZLAMA[0])
            if abs(float(cap.get(ae)) - OTOMATIK_POZLAMA[0]) > 1e-3:
                cap.set(ae, OTOMATIK_POZLAMA[1])
            durum["pozlama"] = "otomatik"
        if _odak_kilidi_tuttu(cap, fo, odak, yazildi):
            durum["odak"] = odak
            _odak_yaz("sabit", odak)
        else:
            cap.set(af, 1.0)
            durum["odak"] = "otomatik"
            _odak_yaz("otomatik", neden=_odak["neden"] or "desteklenmiyor")
    except Exception:
        log.warning("kabin kamerasi: sabit odak / pozlama uygulanamadi", exc_info=True)
        durum["hata"] = True
        _odak_yaz(None)
    return durum


def acilacak_indeks(secim: dict) -> int:
    """KD-2: saklı KİMLİĞİ bugünkü MSMF listesinde bul → açılacak indeks. Kimlik yoksa (eski seçim / ortam değişkeni) ya da liste
    okunamıyorsa saklı indeks. Liste okunup kimlik BULUNAMAZSA `KameraBulunamadi` (kamera açılmaz)."""
    from pemf_backend.cabin import camera_id as kamera_kimligi

    k = secim.get("kimlik")
    if not k:
        return int(secim["indeks"])
    aygitlar = kamera_kimligi.msmf_kameralar()
    if not aygitlar:  # okunamadı ya da hiç kamera yok: saklı indeks denenir, açılamazsa çağıran söyler
        logging.getLogger(__name__).warning(
            "kabin kamerasi: aygit listesi bos ya da okunamadi — sakli indeks %s kullaniliyor", secim["indeks"]
        )
        return int(secim["indeks"])
    indeks, yol = kamera_kimligi.esle(k, aygitlar)
    if indeks is None:
        logging.getLogger(__name__).error(
            "kabin kamerasi: secili kamera (%s %s) bagli aygitlarda yok — ACILMADI. Aygitlar: %s",
            k.get("ad"),
            k.get("vidpid"),
            [(a.get("indeks"), a.get("ad"), a.get("vidpid")) for a in aygitlar],
        )
        raise KameraBulunamadi(secim)
    if yol == "ad_vidpid":
        logging.getLogger(__name__).info(
            "kabin kamerasi: aygit yolu degismis (baska USB girisi) — ad + VID/PID ile indeks %s", indeks
        )
    if indeks != int(secim["indeks"]):
        logging.getLogger(__name__).info(
            "kabin kamerasi: MSMF sirasi degismis — indeks %s → %s", secim["indeks"], indeks
        )
    return int(indeks)


def secili_takili_mi() -> bool | None:
    """Seçili kabin kamerası bu bilgisayara ŞU AN takılı mı (`secim_baglanti`; None = bilinmiyor). Kamera açılmaz."""
    return secim_baglanti(secili_kamera())["bagli"]


def secim_baglanti(secim: dict | None) -> dict:
    """AP-23: seçili kameranın BUGÜN bağlı olup olmadığı — kamera AÇILMAZ (yalnız MSMF aygıt listesi; `acilacak_indeks`le aynı eşleme).
    `bagli`: True / False (liste okundu, kimlik yok; hiç kamera yoksa da) / None (kimliksiz eski seçim, ortam değişkeni ya da liste okunamadı → bilinmiyor);
    `guncelIndeks`: kimliğin bugünkü MSMF indeksi (sıra değiştiyse saklı indeksten farklı) ya da None."""
    from pemf_backend.cabin import camera_id as kamera_kimligi

    k = (secim or {}).get("kimlik")
    aygitlar = kamera_kimligi.msmf_kameralar() if k else None
    if aygitlar is None:
        return {"bagli": None, "guncelIndeks": None}
    indeks, _yol = kamera_kimligi.esle(k, aygitlar)
    return {"bagli": indeks is not None, "guncelIndeks": None if indeks is None else int(indeks)}


def kamera_ac(cv2=None, *, canliyi_kapat: bool = True):
    """Seçili kabin kamerasını açar ve (açıldıysa) ilk okumadan ÖNCE çözünürlük ister (`_cozunurluk_iste`). @return (cap, indeks) — açılıp
    açılmadığını çağıran `cap.isOpened()` ile denetler. Seçim yoksa `KameraSecilmedi` (kamera hiç açılmaz).
    Y190: açık CANLI oturum önce kapatılır (AI Pro / tek kare kamerayı devralır); canlı oturumun kendisi `canliyi_kapat=False`."""
    secim = secili_kamera()
    if secim is None:
        raise KameraSecilmedi()
    indeks = acilacak_indeks(secim)
    if canliyi_kapat:
        # D3I-A3.2: açılışı SÜREN canlı başlatma önce kaydolsun (kilit), sonra kapatılsın — yoksa ikisi de kamerayı tutar.
        # Bekleme SINIRLI (`KAMERA_DEVIR_BEKLE_SN`): canlının açılışı asılırsa (sürücü) AI Pro hazırlık / seans döngüsü süresiz
        # beklemez — süre dolunca eski davranışla (kilitsiz denetim) sürer.
        alindi = _canli_baslat_kilit.acquire(timeout=KAMERA_DEVIR_BEKLE_SN)
        if not alindi:
            logging.getLogger(__name__).warning(
                "kabin kamerasi: canli baslatma %.1f sn'de bitmedi — kamera kilitsiz devraliniyor",
                KAMERA_DEVIR_BEKLE_SN,
            )
        try:
            if canli_acik():
                logging.getLogger(__name__).info("kabin kamerasi: canli oturum kapatiliyor (kamera devralindi)")
                canli_durdur()
        finally:
            if alindi:
                _canli_baslat_kilit.release()
    if cv2 is None:
        import cv2
    cap = cv2.VideoCapture(indeks)
    if cap.isOpened():
        _cozunurluk_iste(cap, cv2)
        # KA KP7: sabit odak + pozlama sıfırlama — tek giriş noktası (kare_al / canlı / AI Pro)
        _sabit_ayar_uygula(cap, cv2)
    return cap, indeks


#: T3 · Y189: kare vermeyen kamerada denenen okuma sayısı (adet + bu kadar; eskiden ilk bu kadar kare atılırdı — KA KP5'te kararlılık
#: beklemesi aldı).
KARE_ISINMA = 5
#: KA KP5 (istem 112): sabit ısınma (5 kare ≈ 0,2 sn) yerine KARARLILIK BEKLEMESİ. ÖLÇÜLDÜ (KA1): ışık değişiminden / otomatiğe dönüşten
#: sonra parlaklık 3–5 sn, otomatik odak 6–20 sn toparlanıyor (`d_donus` 0,75 sn arayla plaka doğru 0 / 7 → 8 sn'de 3 / 7); sürücü ayarı
#: açılışlar arasında taşıdığından art arda basışlar "bir sonrakinde düzelir" etkisi yapıyordu. Son `KARARLILIK_KARE` karenin orta
#: parlaklığı birbirine `KARARLILIK_ORANI` içinde VE görüntü kalitesi (KP2) geçince kare alınır; `KARE_KARARLILIK_SN` dolunca beklenmez.
KARE_KARARLILIK_SN = 4.0
KARARLILIK_KARE = 3
KARARLILIK_ORANI = 0.03


#: Görüntü bu kadar süre birebir aynı kalırsa kamera donmuştur (2.4.5). Gerçek algılayıcıda gürültü yüzünden iki kare aynı olmaz.
FROZEN_AFTER_SN = 2.0


class FrozenPictureGuard:
    """HASTA GÜVENLİĞİ: kamera okunuyor ama hep AYNI kareyi veriyorsa (sürücü / USB donması) okuma BAŞARISIZ sayılır → AI Pro kamera kaybındaki
    gibi durur. Eskiden son görülen yere doz verilmeyi sürdürüyordu. Yalnız kopma ve karanlık denetleniyordu.

    Karşılaştırma 8 pikselde bir alınan KOPYAYLA (çağıran karenin üstüne çizebilir). Düz renkli kare (kapalı objektif) sayılmaz: iki kez aynı
    olabilir ve nedenini karanlık / parlaklık denetimi doğru söyler. Kopup aynı kareyle dönen kamera donmuş kalır (sayaç silinmez)."""

    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._sample = None
        self._since = 0.0

    def read(self, cap) -> tuple:
        ok, frame = cap.read()
        if not ok or frame is None:
            return False, None
        sample = frame[::8, ::8]
        if (
            self._sample is None
            or sample.shape != self._sample.shape
            or (sample != self._sample).any()
            or sample.min() == sample.max()
        ):
            self._sample, self._since = sample.copy(), self._clock()
            return True, frame
        return (False, None) if self._clock() - self._since >= FROZEN_AFTER_SN else (True, frame)


class KararlilikIzci:
    """KA KP5: açılıştan sonra kareler kararlı mı (`kare(bgr)` → True = ölçüme hazır). Ölçülemeyen (dar / boş) kare beklemez; süre dolunca
    beklenmez (son `kalite` bilgisiyle — çağıran KP2 iletisini verir). TE-5: `cap` verilirse süre BULANIK dolduğunda sabit odak bırakılır
    (`odagi_otomatige_al`; `odak_dondu`)."""

    def __init__(self, sure: float | None = None, cap=None):
        self.cap = cap
        self.odak_dondu = False
        self.bas = time.monotonic()
        self.sure = KARE_KARARLILIK_SN if sure is None else float(sure)
        self.parlak: list = []
        self.kalite = None
        self.tamam = False

    def kare(self, bgr) -> bool:
        if self.tamam:
            return True
        from pemf_ai.cv_common import image_quality

        o = image_quality.olc(bgr)
        if o is None:
            self.tamam = True
            return True
        self.kalite = image_quality.karar(o)
        self.parlak = (self.parlak + [float(o["parlak"])])[-KARARLILIK_KARE:]
        kararli = (
            len(self.parlak) == KARARLILIK_KARE
            and max(self.parlak) - min(self.parlak) <= KARARLILIK_ORANI * max(self.parlak)
            and self.kalite is None
        )
        if kararli or time.monotonic() - self.bas >= self.sure:
            self.tamam = True
            if not kararli and self.kalite == "bulanik" and self.cap is not None:
                self.odak_dondu = odagi_otomatige_al(self.cap)
        return self.tamam


def kare_al(cv2=None, adet: int = 1) -> dict | None:
    """T3 · Y189 / Y190 (petri / fantom analizi "Fotoğraf Çek", bu makinede): SEÇİLİ kabin kamerasından TAM çözünürlüklü tek kare (JPEG,
    base64). `kamera_ac` ile açılır (çözünürlük ilk okumadan ÖNCE), ilk `KARE_ISINMA` kare atılır, son kare kodlanır, kamera
    HER durumda bırakılır. Seçim yok → `KameraSecilmedi`; açılamaz / okunamaz → None.
    D3I-A3.2: eşzamanlı çağrılar (çift dokunuş, iki istemci) SIRAYLA — aynı kameraya iki `VideoCapture` açılmaz.
    KD-2: `adet` > 1 → aynı açılışta son `adet` kare (`ek_kareler`, kalibrasyon ortalaması; canlı oturumdan yalnız son kare).
    Sonuçta seçimin `kimlik`i (ad + VID/PID + aygıt yolu) da döner."""
    with _kisa_acilis_kilit:
        k = _kare_al(cv2, max(1, int(adet)))
    kimlik = (secili_kamera() or {}).get("kimlik") if k is not None else None
    if kimlik:
        k["kimlik"] = kimlik
    return k


def _kare_al(cv2=None, adet: int = 1) -> dict | None:
    if cv2 is None:
        import cv2
    if canli_acik():
        # Y190: canlı oturum kamerayı tutuyor → son tam kare oradan (ikinci `VideoCapture` açılmaz). Y192: kare henüz yoksa
        # canlıyı KAPATMADAN None (kare alınamadı); oturum bu arada kapandıysa normal yoldan açılır.
        k = canli_kare(tam=True, cv2=cv2, bekle_sn=CANLI_ILK_KARE_BEKLE_SN)
        if k is not None:
            return k if k.get("hazir") else None
    cap, indeks = kamera_ac(cv2)
    try:
        if not cap.isOpened():
            return None
        # KA KP5: önce kararlılık (parlaklık oturdu + kalite geçti ya da süre doldu), sonra istenen `adet` kare. Kare vermeyen kamera
        # ardışık `KARE_ISINMA + adet` hatalı okumada bırakılır (None).
        # TE-5: otomatik odakta bekleme üst sınırı uzun (odak arıyor); sabit odak bulanık çıkıp otomatiğe dönüldüyse yeniden beklenir.
        otomatik = odak_durumu()["kip"] == "otomatik"
        izci, kareler, hata = KararlilikIzci(OTOMATIK_ODAK_KARARLILIK_SN if otomatik else None, cap), [], 0
        while len(kareler) < adet and hata < KARE_ISINMA + adet:
            ok, k = cap.read()
            if not ok or k is None:
                hata += 1
                continue
            hata = 0
            if izci.tamam or izci.kare(k):
                if izci.odak_dondu:
                    izci = KararlilikIzci(OTOMATIK_ODAK_KARARLILIK_SN)
                    continue
                kareler.append(k)
        if not kareler:
            return None
        kodlu = []
        for k in kareler[-adet:]:
            basarili, tampon = cv2.imencode(".jpg", k, [cv2.IMWRITE_JPEG_QUALITY, 92])
            if basarili:
                kodlu.append(base64.b64encode(tampon).decode("ascii"))
        if not kodlu:
            return None
        kh, kw = kareler[-1].shape[:2]
        sonuc = {
            "indeks": indeks,
            "genislik": int(kw),
            "yukseklik": int(kh),
            "image_base64": kodlu[-1],
            "kalite": izci.kalite,  # KA KP5: süre dolduysa kararlılık beklenmeden alınan karelerin kalite kararı (yoksa None)
        }
        if adet > 1:
            sonuc["ek_kareler"] = kodlu[:-1]
        return sonuc
    finally:
        cap.release()


# ── CANLI OTURUM (T3 · Y190) ──────────────────────────────────────────────────────────────────────────────────────────
#: Bu kadar saniye kare istenmezse canlı oturum kendiliğinden kapanır (sekme kapandı / ağ koptu → kamera bırakılır).
CANLI_ZAMAN_ASIMI_SN = 10.0
#: Önizleme karesinin genişliği (tam kare analizde; önizleme yalnız göstermek için küçük ve hızlı).
CANLI_ONIZLEME_GENISLIK = 960
#: T3 · Y192: oturum açık ama okuyucunun İLK karesi henüz yoksa uç / tek kare bu kadar saniye bekler (ölçülen HP kamerası: başlatma
#: 0,28 sn, ilk kare ~0,5 sn sonra). Beklemeden "kapalı" demek arayüzün canlıyı durdurmasına yol açıyordu.
CANLI_ILK_KARE_BEKLE_SN = 2.0
_canli_kilit = threading.Lock()
_canli_baslat_kilit = threading.Lock()
#: D3I-A3.2: `kamera_ac` (AI Pro / tek kare) açılışı süren bir canlı başlatmayı en çok bu kadar bekler (sonra kilitsiz devralır).
KAMERA_DEVIR_BEKLE_SN = 3.0
#: D3I-A3.2: kısa açılışlar (tek kare, tarama) sırayla — aynı kameraya eşzamanlı ikinci `VideoCapture` yok.
_kisa_acilis_kilit = threading.Lock()
_canli: dict | None = None


def canli_acik() -> bool:
    d = _canli
    return d is not None and d["is"].is_alive() and not d["dur"].is_set()


def _canli_okuyucu(d: dict, cap) -> None:
    izci = KararlilikIzci(
        cap=cap
    )  # TE-5: canlıda yalnız "sabit odakta bulanık → otomatik odak" yedeği; kareler bekletilmez
    try:
        while not d["dur"].is_set():
            if time.monotonic() - d["son_erisim"] > CANLI_ZAMAN_ASIMI_SN:
                logging.getLogger(__name__).info("kabin kamerasi: canli oturum zaman asimi — kamera birakiliyor")
                break
            ok, k = cap.read()
            if ok and k is not None:
                with _canli_kilit:
                    d["kare"], d["zaman"] = k, time.monotonic()
                izci.kare(k)
            time.sleep(0.03)
    except Exception:
        logging.getLogger(__name__).warning("kabin kamerasi: canli okuyucu durdu", exc_info=True)
    finally:
        d["dur"].set()
        try:
            cap.release()
        except Exception:
            pass


#: DI3 (istem 98 · Y436): canlı oturumun tüketicileri — petri / fantom önizlemesi (`ONIZLEME`, varsayılan) ve dijital ikiz kamera akışı
#: (`pemf_backend.field.twin_camera`). Oturumu YALNIZ ikiz tutuyorsa ikiz ayrılınca kapanır; önizlemeninkini ikiz kapatmaz (`canli_birak`).
ONIZLEME = "onizleme"


def canli_baslat(cv2=None, mesgul=None, sahip: str = ONIZLEME) -> dict | None:
    """Seçili kamerayı AÇIK tutan okuyucuyu başlatır (açıksa aynısı). Seçim yok → `KameraSecilmedi`; açılamaz → None.
    Eşzamanlı iki başlatma (çift dokunuş, iki sekme) İKİ `VideoCapture` açmaz (`_canli_baslat_kilit`).
    D3I-A3.2: `mesgul` (çağıranın AI Pro denetimi) KİLİT ALTINDA yeniden sorulur — istek girişte geçip AI Pro kamerayı bu arada
    devraldıysa canlı AÇILMAZ (`KameraMesgul`). DI3: `sahip` oturumun tüketicilerine eklenir (açık oturuma katılmak da dahil)."""
    global _canli
    if cv2 is None:
        import cv2
    with _canli_baslat_kilit:
        if mesgul is not None and mesgul():
            raise KameraMesgul()
        with _canli_kilit:
            if canli_acik():
                _canli["son_erisim"] = time.monotonic()
                _canli["tuketiciler"].add(sahip)
                return {"indeks": _canli["indeks"], "acik": True}
        cap, indeks = kamera_ac(cv2, canliyi_kapat=False)
        if not cap.isOpened():
            cap.release()
            return None
        d = {
            "dur": threading.Event(),
            "kare": None,
            "zaman": 0.0,
            "son_erisim": time.monotonic(),
            "indeks": indeks,
            "cv2": cv2,
            "tuketiciler": {sahip},
        }
        d["is"] = threading.Thread(target=_canli_okuyucu, args=(d, cap), name="kabin-canli", daemon=True)
        with _canli_kilit:
            _canli = d
        d["is"].start()
        return {"indeks": indeks, "acik": True}


def canli_kare(tam: bool = False, cv2=None, bekle_sn: float = 0.0) -> dict | None:
    """Canlı oturumun SON karesi (JPEG, base64): `tam` = kalibrasyon boyutunda (analiz), değilse küçük önizleme. Oturum YOKSA None;
    oturum açık ama ilk kare henüz gelmediyse (`bekle_sn` kadar beklendikten sonra) `{"indeks", "hazir": False}` — T3 · Y192: bu
    durum "kapalı" DEĞİLDİR. Her çağrı oturumu canlı tutar (zaman aşımı sayacı sıfırlanır)."""
    d = _canli
    if d is None or not canli_acik():
        return None
    d["son_erisim"] = time.monotonic()
    son = time.monotonic() + max(0.0, float(bekle_sn))
    while True:
        with _canli_kilit:
            kare = d["kare"]
            zaman = d["zaman"]
        if kare is not None or time.monotonic() >= son or not canli_acik():
            break
        time.sleep(0.02)
    if kare is None:
        return {"indeks": d["indeks"], "hazir": False} if canli_acik() else None
    if cv2 is None:
        cv2 = d.get("cv2")
        if cv2 is None:
            import cv2
    kh, kw = kare.shape[:2]
    if not tam and kw > CANLI_ONIZLEME_GENISLIK:
        olcek = CANLI_ONIZLEME_GENISLIK / float(kw)
        kare = cv2.resize(kare, (CANLI_ONIZLEME_GENISLIK, max(1, int(kh * olcek))))
    basarili, tampon = cv2.imencode(".jpg", kare, [cv2.IMWRITE_JPEG_QUALITY, 92 if tam else 70])
    if not basarili:
        return {"indeks": d["indeks"], "hazir": False}
    oh, ow = kare.shape[:2]
    return {
        "indeks": d["indeks"],
        "hazir": True,
        "genislik": int(ow),
        "yukseklik": int(oh),
        "yas_ms": int(max(0.0, time.monotonic() - zaman) * 1000),
        "image_base64": base64.b64encode(tampon).decode("ascii"),
    }


def canli_durdur(bekle_sn: float = 3.0) -> None:
    """Canlı oturumu kapatır ve okuyucunun kamerayı bırakmasını bekler (açık değilse hiçbir şey yapmaz)."""
    global _canli
    with _canli_kilit:
        d, _canli = _canli, None
    _okuyucuyu_bitir(d, bekle_sn)


def _okuyucuyu_bitir(d: dict | None, bekle_sn: float) -> None:
    if d is None:
        return
    d["dur"].set()
    if d["is"].is_alive() and d["is"] is not threading.current_thread():
        d["is"].join(timeout=bekle_sn)


def canli_birak(sahip: str, bekle_sn: float = 3.0) -> None:
    """DI3: `sahip` tüketicisi canlı oturumdan ayrılır; oturumu başka tüketici (petri / fantom önizlemesi) tutmuyorsa oturum kapanır ve
    kamera bırakılır. `sahip` oturumun tüketicisi değilse (hiç katılmadı / oturum başkasının) oturum SÜRER — açık oturumun tüketici kümesi
    hiç boş olmaz (`canli_baslat` her zaman ekler; boşalınca oturum burada kapanır)."""
    global _canli
    with _canli_kilit:
        d = _canli
        if d is None:
            return
        d["tuketiciler"].discard(sahip)
        if d["tuketiciler"]:
            return
        _canli = None
    _okuyucuyu_bitir(d, bekle_sn)


def canli_son_kare() -> tuple | None:
    """DI3: canlı oturumun SON ham karesi (BGR, KOPYA YOK — okuyucu her okumada YENİ dizi atar, yerindekini değiştirmez) + monotonik
    alınma zamanı. Oturum yoksa None; ilk kare henüz yoksa `(None, 0.0)`. Her çağrı oturumu canlı tutar (zaman aşımı sayacı sıfırlanır).
    Kodlama / küçültme çağıranın iş parçacığında (`pemf_backend.field.twin_camera`)."""
    d = _canli
    if d is None or not canli_acik():
        return None
    d["son_erisim"] = time.monotonic()
    with _canli_kilit:
        return d["kare"], d["zaman"]


# ── AI Pro kare PAYLAŞIMI (DI3 · Y436 "AI Pro okuyucusunu paylaşır") ────────────────────────────────────────────────────────
# AI Pro hazırlık / seans döngüsü kamerayı KENDİ `VideoCapture`ıyla tutar (`kamera_ac`; canlı oturumu kapatır — öncelik AI Pro'da).
# Döngü okuduğu karenin REFERANSINI buraya TEK ATAMAYLA yazar (kopya / kodlama yok); dijital ikiz kamera ucu kamerayı ikinci kez açmadan
# buradan okur. Yalnız ikiz son `PAYLASIM_ISTEK_SN` içinde kare istediyse saklanır — istenmiyorsa yuva boşalır (eski kare bellekte kalmaz).
#: İkizin son kare isteğinden sonra AI Pro karelerinin yuvaya yazılmaya devam ettiği süre (canlı oturum zaman aşımıyla aynı).
PAYLASIM_ISTEK_SN = CANLI_ZAMAN_ASIMI_SN
_paylasilan: tuple | None = None
_paylasim_istegi = float("-inf")


def paylasilan_kare_yaz(kare) -> None:
    """AI Pro döngüsünün kancası (µs): ikiz yakın zamanda istediyse `(kare, zaman)`, istemediyse yuva boş — tek atama, kilit yok."""
    global _paylasilan
    simdi = time.monotonic()
    _paylasilan = (kare, simdi) if simdi - _paylasim_istegi <= PAYLASIM_ISTEK_SN else None


def paylasilan_kare(tazelik_sn: float) -> tuple | None:
    """İkiz kamera ucu: AI Pro'nun paylaştığı son kare `(kare, zaman)` — `tazelik_sn`'den eskiyse (AI Pro kare almıyor) ya da yoksa None.
    Her çağrı "ikiz istiyor" damgasını tazeler (AI Pro sonraki karesinden itibaren yuvaya yazar)."""
    global _paylasim_istegi
    simdi = time.monotonic()
    _paylasim_istegi = simdi
    p = _paylasilan
    if p is None or simdi - p[1] > tazelik_sn:
        return None
    return p


def kameralari_tara(cv2=None, sayi: int = TARAMA_INDEKS_SAYISI) -> list[dict]:
    """Analiz / AI Pro paneli ▸ Kabin kamerası ▸ "Kameraları tara": 0..sayi-1 indekslerini KISA açar, çözünürlük ister (`_cozunurluk_iste`), bir kare okur, bırakır.
    @return açılanların listesi `[{"indeks", "genislik", "yukseklik", "onizleme"}]` (önizleme: küçük JPEG, base64; kare
    okunamazsa None). Yalnız kullanıcı eylemiyle çağrılır (açılış / arka plan taraması YOK). D3I-A3.2: tek kare ile sırayla."""
    with _kisa_acilis_kilit:
        return _kameralari_tara(cv2, sayi)


def _kameralari_tara(cv2=None, sayi: int = TARAMA_INDEKS_SAYISI) -> list[dict]:
    if cv2 is None:
        import cv2
    from pemf_backend.cabin import camera_id as kamera_kimligi

    adlar = {a["indeks"]: a for a in kamera_kimligi.msmf_kameralar() or []}
    sonuc: list[dict] = []
    for i in range(max(0, int(sayi))):
        cap = cv2.VideoCapture(i)
        try:
            if not cap.isOpened():
                continue
            _cozunurluk_iste(cap, cv2)
            ok, kare = cap.read()
            oge = {
                "indeks": i,
                "genislik": int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0),
                "yukseklik": int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0),
                "onizleme": None,
                "ad": (adlar.get(i) or {}).get("ad"),
                "vidpid": (adlar.get(i) or {}).get("vidpid"),
            }
            if ok and kare is not None:
                kh, kw = kare.shape[:2]
                oge["genislik"], oge["yukseklik"] = int(kw), int(kh)
                olcek = min(1.0, _ONIZLEME_GENISLIK / float(max(1, kw)))
                kucuk = cv2.resize(kare, (max(1, int(kw * olcek)), max(1, int(kh * olcek))))
                basarili, tampon = cv2.imencode(".jpg", kucuk, [cv2.IMWRITE_JPEG_QUALITY, 60])
                if basarili:
                    oge["onizleme"] = base64.b64encode(tampon).decode("ascii")
            sonuc.append(oge)
        finally:
            cap.release()
    return sonuc
