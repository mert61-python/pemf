# Author: mertaygn, cglrgrkn
"""AI Pro seansının GERÇEK sürüş muhasebesi — seansın SÜRESİ ve KAYDI (YS2 a · B1, YG0 tezgâhı 25-11; BG60 · Y776, 28-12).

ÖLÇÜLEN KUSUR (B1): plaka doğrulanamadığı / plaka kaydığı / hedef kaybolduğu için bobinleri durdurulan (ya da HİÇ sürülmeyen) AI Pro
seansı, süre dolunca "Tamamlandı · tam süre · hedef doz" diye kapanıyordu (12:56 seansı hiç sürülmedi; 13:06 seansı 13:08'de durdu,
sürüş yeniden başlamadı). Geçmiş, PDF ve CSV verilmemiş dozu verilmiş gösteriyordu.

SAHİP KARARI Y776 (BG60): AI Pro'da seçilen süre, bobinlerin SÜRDÜĞÜ zamandır — ilk sürüşle başlar, duraklarken durur; toplam sürüş
seçilen süreyi hiçbir yolda aşmaz. Eskiden duvar saatiydi: ilk ölçüm ve her duraklama hastanın süresinden yeniyordu.

`/api/ai/pro/start` seans başında `basla`, döngü ve `/frame` telde KABUL edilen her sürüşte `surdu` (an = komuttan ÖNCEKİ an), bobinleri
durduran her yol `bobinler_durdu` (`api_server._stop_session_coils`, acil durdurma), nedeni bilinen durma `durdu` çağırır; konum bekçisi
saniyede birkaç kez `yokla`r. Kalan süre her yerde `surulen_s`ten (mühür, süre bekçisi, döngü, `/status`, canlı kart). Seansın TEK
kapanış yolu (`api_server._finalize_session_db` ve `/session/stop`) `kapanis_duzeltmesi` ile durumu, süreyi ve dozu GERÇEĞE çeker;
neden `session_parameters.durdurma_nedeni`ye, sürüş saniyesi `surus_suresi_sn`ye yazılır (geçmiş / detay / PDF / CSV / telefon aynı
satırdan okur). Yalnız YENİ seanslar (eski kayıt değişmez). Bobinlere DOKUNMAZ: yalnız sayar — STOP yolu, mandal ve nesil kapıları
aynen (Ö.4-Y8).

Kural: süre HER kapanışta gerçek sürüştür (tam dakika; aşağı yuvarlanır). Kapanışta bobinler nedenli bir durdurmayla DURUYORDUYSA ya da
hiç sürülmediyse "Tamamlandı" → "Durduruldu" (+ son neden). Hiç sürülmediyse doz 0. Acil durdurma, iptal ve donanım reddinde yalnız süre
düzelir; durum, doz ve neden DEĞİŞMEZ.
"""

from __future__ import annotations

import threading
import time

#: `session_parameters.durdurma_nedeni` kodları (gösterim: `seans.durdurmaNedeni.<kod>` — arayüz ve backend katalogları).
NEDEN_PLAKA_KAYDI = "plaka_kaydi"
NEDEN_PLAKA_DOGRULANAMADI = "plaka_dogrulanamadi"
NEDEN_HEDEF_KAYBI = "hedef_kaybi"
NEDEN_OLCUM_YAVAS = "olcum_yavas"  # Y782: konum ölçümü bu bilgisayarda sürüş sınırına yetişmedi
NEDENLER = (NEDEN_PLAKA_KAYDI, NEDEN_PLAKA_DOGRULANAMADI, NEDEN_HEDEF_KAYBI, NEDEN_OLCUM_YAVAS)

#: Kayda yazılan parametre adı.
PARAMETRE = "durdurma_nedeni"
#: KA KP14 (istem 112): durdurmadan SONRA seansı operatör kapattıysa zincirin ikinci halkası (`session_parameters.kapanis_nedeni`).
KAPANIS_PARAMETRE = "kapanis_nedeni"
KAPANIS_OPERATOR = "operator"
#: BG60: bobinlerin sürdüğü toplam saniye (`session_parameters`; dakika sütunu tam sayıya kesildiği için kısa seans "0 dk" görünürdü).
SURE_PARAMETRE = "surus_suresi_sn"

#: Durumu düzeltilen kapanışlar; geri kalanında (acil durdurma, iptal, donanım reddi …) yalnız süre gerçeğe çekilir.
_DUZELTILEN_DURUMLAR = frozenset({"completed", "stopped", "interrupted"})

#: Uyku / donma: bekçi bu kadar süre hiç koşmadıysa kart paket almadı → son yoklamadan `OLU_ADAM_S` sonra kendi durdu (DY-3 ile aynı ilke).
_UYKU_BOSLUGU_S = 10.0
OLU_ADAM_S = 1.5

#: Aynı anda tek AI Pro seansı olur; kapanmadan kalan (çökmüş) kayıtlar sınırsız birikmesin.
_EN_COK_KAYIT = 8

_kilit = threading.Lock()
_kayitlar: dict = {}


def _anahtar(db_sid):
    try:
        return int(db_sid)
    except (TypeError, ValueError):
        return None


def _kayit(anahtar: int, an: float) -> dict:
    k = _kayitlar.get(anahtar)
    if k is None:
        while len(_kayitlar) >= _EN_COK_KAYIT:
            _kayitlar.pop(next(iter(_kayitlar)))
        k = {
            "toplam_s": 0.0,
            "kesikten_sonra_s": 0.0,  # #Z3: toplamın, kart bobinleri kestikten sonraki payı
            "enerji_basi": None,  # bobinler sürülüyorsa son sürüş döneminin başı
            "bos_basi": an,  # sürülmüyorsa ne zamandır (bekleme tavanı)
            "son_durma": None,  # son STOP'un anı
            "yoklama": None,  # konum bekçisinin son turu
            "surudu": False,
            "durmus": False,  # son durma NEDENLİ (hedef kaybı / plaka) ve ondan beri sürülmedi
            "durdurma": 0,
            "neden": None,
        }
        _kayitlar[anahtar] = k
    return k


def _donem_s(k: dict, an: float) -> float:
    """Süren sürüş döneminin süresi (sn); uyku / donma boşluğu sayılmaz."""
    if k["enerji_basi"] is None:
        return 0.0
    if k["yoklama"] is not None and an - k["yoklama"] > _UYKU_BOSLUGU_S:
        an = k["yoklama"] + OLU_ADAM_S
    return max(0.0, an - k["enerji_basi"])


def _durdur(k: dict, an: float, kesti: float | None = None) -> None:
    k["son_durma"] = an
    if k["enerji_basi"] is not None:
        k["toplam_s"] += _donem_s(k, an)
        if kesti is not None:
            k["kesikten_sonra_s"] += _donem_s(k, an) - _donem_s(k, min(an, kesti))
        k["enerji_basi"] = None
        k["bos_basi"] = an


def basla(db_sid, an: float | None = None) -> None:
    """Seans başı: bu satırın muhasebesini SIFIRDAN aç (aynı kimlikli eski kayıt kalmaz)."""
    a = _anahtar(db_sid)
    if a is None:
        return
    with _kilit:
        _kayitlar.pop(a, None)
        _kayit(a, time.monotonic() if an is None else an)


def surdu(db_sid, an: float | None = None) -> None:
    """Telde KABUL edilen sürüş: bobinler bu andan (zaten enerjili değilse) enerjili sayılır."""
    a = _anahtar(db_sid)
    if a is None:
        return
    an = time.monotonic() if an is None else an
    with _kilit:
        k = _kayit(a, an)
        k["surudu"] = True
        if k["son_durma"] is not None and an <= k["son_durma"]:
            # Komut gönderilirken STOP geldi (konum bekçisi, operatör): bobinler o STOP'la durdu; yalnız aradaki süre sayılır.
            k["toplam_s"] += max(0.0, k["son_durma"] - max(an, k["bos_basi"]))
            k["bos_basi"] = k["son_durma"]
            return
        k["durmus"] = False
        if k["enerji_basi"] is None:
            k["enerji_basi"] = an


def bobinler_durdu(an: float | None = None, kesti: float | None = None) -> None:
    """BG60: STM bobinlerine STOP gitti (hangi yoldan olursa) → sürüş süresi durur. Neden / durum yazmaz, kayıt AÇMAZ; yinelenebilir.
    `kesti` (2.4.5 #Z3): kart bobinleri STOP'tan önce kendisi kestiyse o an. Aradaki süre KAYITTAN düşer; süre sınırına sayılmayı sürdürür
    (düşseydi süresi dolan seans "daha süre var" diye bitmezdi)."""
    an = time.monotonic() if an is None else an
    with _kilit:
        for k in _kayitlar.values():
            _durdur(k, an, kesti)


def yokla(an: float | None = None) -> None:
    """BG60: konum bekçisinin her turu. Uzun boşluk (bilgisayar uyudu / dondu) sürüş süresine eklenmez."""
    an = time.monotonic() if an is None else an
    with _kilit:
        for k in _kayitlar.values():
            if k["enerji_basi"] is not None and k["yoklama"] is not None and an - k["yoklama"] > _UYKU_BOSLUGU_S:
                k["toplam_s"] += _donem_s(k, an)
                k["enerji_basi"] = an
            k["yoklama"] = an


def _oku(db_sid, islev):
    a = _anahtar(db_sid)
    if a is None:
        return None
    with _kilit:
        k = _kayitlar.get(a)
        return None if k is None else islev(k)


def surdu_mu(db_sid) -> bool | None:
    """TE-16 (15-12 #65): bu seansta telde KABUL edilmiş en az bir sürüş oldu mu — panel "durduruldu" ile "sürüş BAŞLAMADI"yı ayırır.
    Seans kimliği / kaydı yoksa None (bilinmiyor → çağıran eski metni kullanır)."""
    return _oku(db_sid, lambda k: bool(k["surudu"]))


def surulen_s(db_sid, an: float | None = None) -> float | None:
    """BG60 · Y776: bu seansta bobinlerin sürdüğü toplam süre (sn); kayıt yoksa None (çağıran duvar saatine döner)."""
    an = time.monotonic() if an is None else an
    return _oku(db_sid, lambda k: k["toplam_s"] + _donem_s(k, an))


def suruyor_mu(db_sid) -> bool | None:
    """BG60: süre ŞU AN işliyor mu (bobinler sürülüyor); kayıt yoksa None."""
    return _oku(db_sid, lambda k: k["enerji_basi"] is not None)


def bekleme_s(db_sid, an: float | None = None) -> float:
    """BG60: bobinler kesintisiz ne zamandır sürülmüyor (sn); sürülüyorsa / kayıt yoksa 0."""
    an = time.monotonic() if an is None else an
    return _oku(db_sid, lambda k: 0.0 if k["enerji_basi"] is not None else max(0.0, an - k["bos_basi"])) or 0.0


def durdu(db_sid, neden: str, an: float | None = None) -> None:
    """Tolerans / hedef-kaybı STOP'u: enerjili süre toplama eklenir, son neden saklanır (yinelenen STOP'ta süre ikinci kez sayılmaz)."""
    a = _anahtar(db_sid)
    if a is None:
        return
    an = time.monotonic() if an is None else an
    with _kilit:
        k = _kayit(a, an)
        _durdur(k, an)
        k["durmus"] = True
        k["durdurma"] += 1
        k["neden"] = neden if neden in NEDENLER else NEDEN_HEDEF_KAYBI


def nedeni_tamamla(db_sid, neden: str) -> None:
    """A09 (2.4.5): duraklatma kuruldu ama kayıp STOP'u nedenini daha yazmadan (< 0,1 sn) operatör «Bitir» dedi → neden kapanışa yetişir.
    Süreye dokunmaz; neden yazıldıysa EZMEZ, kapanmış / bilinmeyen satır için kayıt AÇMAZ."""
    a = _anahtar(db_sid)
    with _kilit:
        k = _kayitlar.get(a)
        if k is not None and not k["durmus"]:
            k["durmus"], k["neden"] = True, neden


def kapanis_duzeltmesi(db_sid, durum: str, an: float | None = None) -> dict | None:
    """Kapanışta: muhasebeyi KAPAT (kayıt silinir) ve düzeltmeyi döndür.

    @return None = muhasebe yok (AI Pro değil) → satır olduğu gibi yazılır. Aksi hâlde `{"durum", "sure_dk", "surus_sn", "doz_sifir",
            "neden", "kapanis"}` — `neden` None ise parametre YAZILMAZ. KA KP14: kapanış operatörün durdurmasıysa (`durum == "stopped"`)
            ve önceden bir durdurma nedeni varsa `kapanis = "operator"` ("plaka kaydı → operatör durdurdu"); süre dolunca / kesintide
            None (zincir yok)."""
    a = _anahtar(db_sid)
    if a is None:
        return None
    an = time.monotonic() if an is None else an
    with _kilit:
        k = _kayitlar.pop(a, None)
    if k is None:
        return None
    surus_s = k["toplam_s"] - k["kesikten_sonra_s"] + _donem_s(k, an)
    kod = str(durum or "").lower()
    duzelt = kod in _DUZELTILEN_DURUMLAR
    durmus = (
        k["durmus"] or not k["surudu"]
    )  # kapanış anında bobinler nedenli durdurmayla duruyordu (ya da hiç sürülmedi)
    yeni = "stopped" if kod == "completed" and durmus else durum
    neden = k["neden"] if duzelt and durmus and str(yeni).lower() == "stopped" else None
    return {
        "durum": yeni,
        # "Tamamlandı"da süre bekçisinin 1 sn'lik payı dakikayı eksiltmesin (20 dk'lık tam seans "19 dk" yazılmaz).
        "sure_dk": int((surus_s + (1.0 if kod == "completed" and not durmus else 0.0)) // 60),
        "surus_sn": round(surus_s, 1),
        "doz_sifir": duzelt and not k["surudu"],
        "neden": neden,
        "kapanis": KAPANIS_OPERATOR if neden and kod == "stopped" else None,
    }
