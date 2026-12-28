# Author: mertaygn, cglrgrkn
"""EŞLEŞTİRİLMİŞ CİHAZ KAYDI — klinik ağında yetkili erişim YALNIZ eşleştirilmiş cihaza (LE1 · istem 68 · sahip Y329).

⚠️ NEDEN VAR (ölçüldü, `7aec3d0f`): A-01 "klinik LAN'ı güvenilir ağ" modelinde `/api/auth/token` LAN'daki HER cihaza cihazın TEK
genel anahtarını veriyordu; yayındaki üç istemci de (masaüstü 1.9.53, telefon web istemcisi, APK 2.3.36) anahtarı eşleştirmesiz,
sağlık yoklamasında sessizce alıyordu. Eşleştirme kodu takası (`/api/auth/exchange`) da AYNI genel anahtarı döndürüyordu → bir
telefonu "kaldırmak" imkânsızdı, LAN'a bir kez girmiş her cihaz anahtarı saklıyordu.

KURAL:
  * Kodla eşleştirme her cihaza AYRI rastgele anahtar verir (`eslestir`); diskte YALNIZ SHA-256 özeti + kimlik + ad + tarih
    tutulur (`eslesmis_cihazlar.json`, veri kökünde — güncellemede silinmez; ACL kilitli, atomik yazım). Anahtar bir kez döner.
  * `anahtar_gecerli` bellek önbelleğinden yanıtlar — istek yolunda disk G/Ç'si YOK (E2-4.1: kimlik ara katmanı olay döngüsünde
    koşar; ACİL DURDUR muaf olsa da aynı döngüde dağıtılır). Okuma hatası 30 sn'de bir yeniden denenir; o sürede hiçbir eşleştirme
    anahtarı GEÇMEZ (fail-closed) ve kayıt üzerine YAZILMAZ (geçici okuma hatası diğer telefonların kaydını silmesin).
  * Kaldırılan cihazın anahtarı ANINDA geçersiz (önbellek yazımla birlikte güncellenir).
  * Genel `api_token` sahada LAN'a dağıtılmış olduğu için kanıt sayılamaz → sürüm geçişinde BİR KEZ yenilenir
    (`genel_anahtari_bir_kez_yenile`; operatörün ortamla verdiği `PEMF_API_TOKEN` ve sunucu profili hariç). Yenisi yalnız cihazın
    kendi ekranına (loopback) verilir. Sonuç: güncellemeden sonra her telefon BİR KEZ eşleştirilir (Y329).
Anahtar ömrü bugünkü gibi süresiz (Y89 yalnız operatör jetonu). Rol modeli YOK (A-28). ACİL DURDUR / STOP bu kayda BAĞLI DEĞİL.
Kapı: backend/server/tests/test_LE1_LAN_YALNIZ_eslestirilmis_cihaz_Y329.py
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import secrets
import threading
import time
import uuid
from pathlib import Path

logger = logging.getLogger(__name__)

KAYIT_ADI = "eslesmis_cihazlar.json"
#: Kayıt üst sınırı — kod sızdıysa bile sınırsız kayıt (disk / önbellek büyümesi) olmasın. Dolunca yeni eşleştirme reddedilir; cihaz
#: ekranından eski eşleştirme kaldırılır.
AZAMI_CIHAZ = 50
#: S-242.4: cihaz adı üst sınırı (istemcinin verdiği ad — `auth_router` 64'ü aşanı / denetim karakterlisini SAKLAMAZ).
_AD_AZAMI = 64
_YENIDEN_DENE_SN = 30.0
#: S-242.4 · TE-13: "son görülme" bellekte (istek yolunda disk G/Ç'si YOK); diske liste okunurken en çok bu aralıkta bir yazılır.
_SON_GORULME_YAZ_SN = 600.0

_kilit = threading.RLock()
#: Yalnız testler (conftest / kapı) geçici yola çevirir; üretimde None = veri kökü.
_dosya_yolu: Path | None = None
_onbellek: list | None = None
_genel_yenilendi: str = ""
_cozumleme_sirri: str = ""
_okuma_hatasi_zamani = 0.0
#: S-242.4 · TE-13: kimlik → son geçerli istek zamanı (yalnız bellek; `listele` aralıklı diske yazar).
_son_gorulme: dict[str, str] = {}
_son_gorulme_yazildi = 0.0


class KayitDolu(Exception):
    """Eşleştirme kaydı `AZAMI_CIHAZ` sınırında."""


class KayitOkunamiyor(Exception):
    """Kayıt dosyası okunamıyor — üzerine yazılmaz."""


def _dosya() -> Path:
    if _dosya_yolu is not None:
        return Path(_dosya_yolu)
    from pemf_backend.common.path_utils import get_app_data_directory

    return Path(get_app_data_directory()) / KAYIT_ADI


def _ozet(anahtar: str) -> str:
    return hashlib.sha256(str(anahtar).encode("utf-8")).hexdigest()


def _kayit_gecerli(c) -> bool:
    return (
        isinstance(c, dict)
        and isinstance(c.get("kimlik"), str)
        and isinstance(c.get("ozet"), str)
        and len(c["ozet"]) == 64
        and bool(c["kimlik"])
    )


def _oku() -> list:
    """Kilit ALTINDA çağrılır. Başarıda önbelleği doldurur; hatada KayitOkunamiyor (önbellek boş kalır)."""
    global _onbellek, _genel_yenilendi, _okuma_hatasi_zamani
    p = _dosya()
    try:
        veri = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
        if not isinstance(veri, dict):
            raise ValueError(
                type(veri).__name__
            )  # iç istisna (hemen yakalanır, günlüğe yazılır) — kullanıcı metni DEĞİL
    except Exception as e:
        _okuma_hatasi_zamani = time.monotonic()
        logger.error(
            "Eşleştirme kaydı okunamadı (%s) — eşleştirme anahtarları GEÇMEZ, kayıt üzerine yazılmaz: %s", p, e
        )
        raise KayitOkunamiyor(str(e)) from e
    global _cozumleme_sirri
    _onbellek = [c for c in (veri.get("cihazlar") or []) if _kayit_gecerli(c)]
    _genel_yenilendi = str(veri.get("genel_anahtar_yenilendi") or "")
    _cozumleme_sirri = str(veri.get("cozumleme_sirri") or "")
    return _onbellek


def _liste(yazmak_icin: bool = False) -> list:
    """Önbellek; yoksa diskten. Okuma hatasında: sorguda BOŞ (fail-closed), yazımda KayitOkunamiyor."""
    # Ö.4-Y8: kimlik ara katmanı bunu OLAY DÖNGÜSÜNDE çağırır — `_yaz` (fsync + icacls, ≤ 10 sn) kilidi tutarken beklerse ACİL DURDUR
    # da bekler. Önbellek başvurusu atomik okunur; yazım bitince yenisiyle değişir.
    onbellek = _onbellek
    if onbellek is not None and not yazmak_icin:
        return onbellek
    with _kilit:
        if _onbellek is not None:
            return _onbellek
        if not yazmak_icin and _okuma_hatasi_zamani and time.monotonic() - _okuma_hatasi_zamani < _YENIDEN_DENE_SN:
            return []
        try:
            return _oku()
        except KayitOkunamiyor:
            if yazmak_icin:
                raise
            return []


def _yaz(liste: list, genel_yenilendi: str) -> None:
    """Kilit ALTINDA: geçici dosya → fsync → os.replace (yarım dosya kalmaz) → ACL kilidi; ardından önbellek."""
    global _onbellek, _genel_yenilendi
    p = _dosya()
    gecici = p.with_name(p.name + ".tmp")
    govde = json.dumps(
        {
            "surum": 1,
            "genel_anahtar_yenilendi": genel_yenilendi,
            "cozumleme_sirri": _cozumleme_sirri,
            "cihazlar": liste,
        },
        ensure_ascii=False,
        indent=1,
    )
    with open(gecici, "w", encoding="utf-8") as f:
        f.write(govde)
        f.flush()
        os.fsync(f.fileno())
    os.replace(gecici, p)
    try:
        from pemf_backend.security.file_acl import lock_down_file

        lock_down_file(p, keep_current_user=True)
    except Exception:
        # ACL best-effort (api_token.txt ile aynı desen): kayıt YAZILDI ama dosya varsayılan izinlerde — kaybedilen yetenek söylenir.
        logger.warning(
            "Eşleştirme kaydı ACL kilidi uygulanamadı (%s) — dosya varsayılan izinlerle kaldı (yalnız özetler; anahtar yok)",
            p,
            exc_info=True,
        )
    _onbellek = list(liste)
    _genel_yenilendi = genel_yenilendi


def _ad_temizle(ad) -> str:
    s = "".join(ch for ch in str(ad or "") if ch.isprintable()).strip()
    return s[:_AD_AZAMI]


def _simdi() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S")


def anahtar_kimligi(anahtar) -> str:
    """Anahtar eşleştirilmiş (kaldırılmamış) bir cihazınsa o eşleşmenin KİMLİĞİ, değilse "". Disk G/Ç'si yok (önbellek).
    SHP-6: canlı soket hangi eşleşmeyle açıldığını taşır → eşleşme kaldırılınca yalnız O soketler kapanır."""
    if not anahtar or not isinstance(anahtar, str):
        return ""
    oz = _ozet(anahtar)
    kimlik = ""
    for c in _liste():
        # Hepsiyle karşılaştır (erken çıkış yok) — süre, kaçıncı kayıt olduğunu sızdırmasın.
        if secrets.compare_digest(c["ozet"], oz):
            kimlik = c["kimlik"]
    if kimlik:
        _son_gorulme[kimlik] = _simdi()  # S-242.4 · TE-13: yalnız bellek (disk G/Ç'si YOK)
    return kimlik


def anahtar_gecerli(anahtar) -> bool:
    """Eşleştirilmiş (kaldırılmamış) bir cihazın anahtarı mı? Disk G/Ç'si yok (önbellek); boş / bilinmeyen → False."""
    return bool(anahtar_kimligi(anahtar))


def eslestir(ad: str = "") -> tuple[str, dict]:
    """Yeni eşleştirme: (anahtar, kayıt özeti). Anahtar yalnız burada döner; diske özeti yazılır."""
    anahtar = secrets.token_urlsafe(32)
    kayit = {"kimlik": uuid.uuid4().hex[:16], "ad": _ad_temizle(ad), "ozet": _ozet(anahtar), "tarih": _simdi()}
    with _kilit:
        liste = list(_liste(yazmak_icin=True))
        if len(liste) >= AZAMI_CIHAZ:
            raise KayitDolu()
        liste.append(kayit)
        _yaz(liste, _genel_yenilendi)
    # S-242.3 (e): başarılı eşleşme günlükte (sahada "telefon ulaştı mı" sorusu kanıtsız kalıyordu). Anahtar / özet / kod YAZILMAZ;
    # ad `_ad_temizle`den geçti (satır sonu / denetim karakteri yok — günlük satırı bölünemez).
    logger.info("Eşleştirildi: %s %s", kayit["kimlik"][:8], kayit["ad"] or "-")
    return anahtar, _disa(kayit)


def _disa(c: dict) -> dict:
    return {
        "kimlik": c["kimlik"],
        "ad": c.get("ad") or "",
        "tarih": c.get("tarih") or "",
        # S-242.4 · TE-13: bu anahtarla son geçerli istek (bellek > disk); hiç görülmediyse "" — telefonun anahtarı başka cihazınkiyle
        # ezildiyse kayıt "eşleşmiş" görünüp hiç görülmüyordu (15-12 LattePanda); liste bunu ayırt eder.
        "sonGorulme": _son_gorulme.get(c["kimlik"]) or c.get("son_gorulme") or "",
    }


def listele() -> list:
    """Cihaz ekranındaki "Eşleşmiş cihazlar" listesi — özet / anahtar DÖNMEZ. Bellekteki son görülme zamanları en çok
    `_SON_GORULME_YAZ_SN`'de bir diske işlenir (yeniden başlatmada kaybolmasın; istek yolunda yazım yok)."""
    global _son_gorulme_yazildi
    with _kilit:
        liste = _liste(yazmak_icin=True)
        degisen = [
            c for c in liste if _son_gorulme.get(c["kimlik"]) and _son_gorulme[c["kimlik"]] != c.get("son_gorulme")
        ]
        if degisen and time.monotonic() - _son_gorulme_yazildi >= _SON_GORULME_YAZ_SN:
            yeni = [
                {**c, "son_gorulme": _son_gorulme[c["kimlik"]]} if _son_gorulme.get(c["kimlik"]) else c for c in liste
            ]
            _yaz(yeni, _genel_yenilendi)
            _son_gorulme_yazildi = time.monotonic()
            liste = yeni
        return [_disa(c) for c in liste]


def kaldir(kimlik: str) -> bool:
    """Eşleştirmeyi kaldır → anahtarı ANINDA geçersiz. Bulunamazsa False.

    LE1 S-LE.5 (sahip 28-11): ÇÖZÜMLEME SIRRI da yenilenir — kaldırılan telefon eski sırla cihazın tünel adresini çözmeye devam
    etmesin (bulut özeti bir sonraki kalp atışında yeni değere yazılır; öteki telefonlar uzaktan kimlik yolunda bir kez kodla eşleşir,
    LAN / anahtarları etkilenmez)."""
    global _cozumleme_sirri
    with _kilit:
        liste = list(_liste(yazmak_icin=True))
        kalan = [c for c in liste if c["kimlik"] != str(kimlik or "")]
        if len(kalan) == len(liste):
            return False
        _cozumleme_sirri = secrets.token_urlsafe(32)
        _yaz(kalan, _genel_yenilendi)
        _son_gorulme.pop(str(kimlik or ""), None)
    logger.info("Eşleştirme kaldırıldı: %s", kimlik)
    return True


def kodu_yenile() -> str:
    """LE1 S-LE.3 (sahip 28-11): YENİ eşleştirme kodu — dosya (`pairing_code.txt`: cihaz ekranı + bulut kaydı) ve sır deposu
    (`/api/auth/exchange` bununla karşılaştırır) AYNI değere. Eski kod hemen geçersiz; eşleşmiş telefonlar etkilenmez (anahtarları koddan
    bağımsız). Bulut kaydı bir sonraki kalp atışında yeni kodu yazar (çakışırsa `sync_worker` yine yeniler — A-30)."""
    from pemf_backend.common import path_utils
    from pemf_backend.security.secrets_manager import set_secret

    # R4-A.3: dosya SİLİNMEZ (silme ile yazma arasında `/api/health` yoklaması kendi kodunu üretip ekranı sırdan ayırıyordu; okuyucu
    # dosyayı açıkken silme WinError 32 → takas 503). Kod bellekte üretilir, atomik yazılır, sonra sır deposuna.
    yeni = path_utils.yeni_eslestirme_kodu()
    path_utils.eslestirme_kodunu_yaz(yeni)
    set_secret("pairing_code", yeni)
    logger.info("Eşleştirme kodu yenilendi")  # TE-8: kodun hiçbir parçası günlüğe yazılmaz (eskiden ilk karakteri)
    return yeni


#: TE-8 (Y529-3): kod karşılaştırması + tüketim (yenileme) AYNI kritik bölgede — eşzamanlı iki takastan yalnız biri geçer.
_kod_kilidi = threading.Lock()


def kodu_tuket(kod: str) -> bool:
    """TE-8 (Y529-3, tezgâh 15-12: aynı kod 8 dk sonra ikinci istemciyi eşleştirdi): eşleştirme kodu TEK KULLANIMLIK. Kod sır deposundaki
    güncel kodla (sabit zamanlı) eşleşirse HEMEN yenilenir (ekran + sır + bulut kaydı — `kodu_yenile`) ve True döner; eşleşmezse
    hiçbir şey değişmez (False). LAN ve uzak (tünel / bulut) yolu AYNI takas ucundan geçer → kural tek yerde.

    Yenileme hata verirse istisna ÇAĞIRANA gider (fail-closed: kod harcanamıyorsa anahtar verilmez — yoksa kod yeniden kullanılabilir
    kalırdı). Bulut kaydı kalp atışı beklenmeden yeniden yayınlanır (`_bulutu_tazele`, kendi iş parçacığında; hatası takası etkilemez)."""
    import hmac

    from pemf_backend.security.secrets_manager import get_secret

    kod = str(kod or "").strip().upper()
    with _kod_kilidi:
        try:
            beklenen = str(get_secret("pairing_code") or "").strip().upper()
        except Exception:
            logger.warning("eşleştirme kodu okunamadı — takas reddedilir", exc_info=True)
            return False
        if not (kod and beklenen and hmac.compare_digest(kod.encode("utf-8"), beklenen.encode("utf-8"))):
            return False
        kodu_yenile()
    logger.info("Eşleştirme kodu tüketildi (başarılı eşleşme) — yeni kod üretildi")
    _bulutu_tazele()
    return True


def _bulutu_tazele() -> None:
    """TE-8: yeni kod bulut kaydına (uzak eşleştirmenin `resolve_device(p_code)` yolu) HEMEN yazılsın — ağ çağrısı kendi iş
    parçacığında (takas yanıtını bekletmez); bulut işçisi yoksa / hata verirse yalnız günlük (kalp atışı zaten yazar)."""
    try:
        from pemf_backend.network import sync_worker

        isci = sync_worker.get_cloud_sync()
        if isci is not None:
            threading.Thread(target=isci.publish_now, name="eslesme-bulut-tazele", daemon=True).start()
    except Exception:
        logger.warning("eşleştirme kodu bulut kaydına hemen yazılamadı (kalp atışında yazılır)", exc_info=True)


def cozumleme_sirri() -> str:
    """LE1 f (canlı denetim S1): EŞLEŞTİRME SIRRI — kodla eşleşen her telefona verilir; telefon cihazı uzaktan KİMLİKLE çözümlerken
    (`resolve_device(p_device_id, p_sir)`) bunu gönderir. Cihazın bulut sırrı (`device_registry_secret`) DEĞİLDİR ve telefona
    verilmez; buluta yalnız SHA-256 özeti gider (`sync_worker._cozumleme_sirri_kaydet`). Bir kez üretilir (≥ 256 bit), kayıtta durur."""
    global _cozumleme_sirri
    with _kilit:
        _liste(yazmak_icin=True)
        if not _cozumleme_sirri:
            _cozumleme_sirri = secrets.token_urlsafe(32)
            _yaz(list(_onbellek or []), _genel_yenilendi)
        return _cozumleme_sirri


def genel_anahtari_bir_kez_yenile() -> str:
    """Sürüm geçişi: sahada LAN'a dağıtılmış genel `api_token`ı BİR KEZ yeniler → eski kopyalar her yerde (LAN + tünel) 401.

    Atlanır: operatör `PEMF_API_TOKEN`ı ortamla verdiyse (bilinçli dağıtılmış sabit anahtar) · sunucu profili (backend loopback'e bağlı
    — orada LAN yok, anahtarı yönetici dağıtır) · daha önce yenilendiyse (kayıttaki işaret). Dönüş: "yenilendi" | "atlandi:<neden>" |
    "hata". Hata halinde bir sonraki açılışta yeniden denenir (işaret yazılmaz)."""
    try:
        from pemf_backend.security import auth

        if os.getenv("PEMF_API_TOKEN", "").strip():
            return "atlandi:ortam"
        if auth._loopback_only_bind():
            return "atlandi:sunucu"
        with _kilit:
            _liste(yazmak_icin=True)
            if _genel_yenilendi:
                return "atlandi:yapildi"
            from pemf_backend.security.secrets_manager import set_secret

            yeni = secrets.token_urlsafe(24)
            set_secret("api_token", yeni)
            auth._token = yeni
            _yaz(list(_onbellek or []), _simdi())
        logger.warning(
            "LAN ERİŞİMİ (Y329): genel cihaz anahtarı yenilendi — güncellemeden önce LAN'a dağıtılmış kopyalar geçersiz; "
            "telefonlar bir kez eşleştirilir (cihaz ekranındaki kod)."
        )
        return "yenilendi"
    except Exception:
        logger.exception("Genel cihaz anahtarı yenilenemedi — bir sonraki açılışta yeniden denenecek")
        return "hata"


def _sifirla_test_icin() -> None:
    """Yalnız testler: bellek önbelleğini boşalt (disk aynen)."""
    global _onbellek, _genel_yenilendi, _okuma_hatasi_zamani, _cozumleme_sirri, _son_gorulme_yazildi
    with _kilit:
        _onbellek = None
        _genel_yenilendi = ""
        _cozumleme_sirri = ""
        _okuma_hatasi_zamani = 0.0
        _son_gorulme.clear()
        _son_gorulme_yazildi = 0.0
