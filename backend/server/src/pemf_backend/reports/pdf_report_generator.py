# Author: mertaygn, cglrgrkn
"""
PDF Rapor Oluşturucu
Veteriner PEMF tedavi seansları için profesyonel PDF raporları oluşturur
"""

import logging
import math
import os
import re
import sys
import unicodedata
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from typing import List

# Add parent directory to path for imports
# ⚠️ Depo koku SABIT DERINLIKLE bulunmaz (2026-09-18, F4): modul `backend/server/src/pemf_backend/`
# altina indi, "bir ust dizin" artik kok DEGIL.
from pemf_backend.common.path_utils import get_app_version, kaynak_kokunu_bul

current_dir = os.path.dirname(os.path.abspath(__file__))
parent_dir = str(kaynak_kokunu_bul(__file__))
if parent_dir not in sys.path:
    sys.path.insert(0, parent_dir)

try:
    # DENETIM P1 (SSRF + askida kalma): ReportLab'in mini-XML ayristiricisi <img src="http://...">
    # gorunce TIMEOUT'SUZ urlopen ile o adrese gider. Serbest-metin hasta notu PDF'e boyle
    # girdiginde LAN'daki bir istemci backend'i keyfi bir adrese GET atmaya zorlayabiliyor ve
    # yanit gelmezse SENKRON uc FastAPI threadpool'unu (vars. 40) kilitleyip API'yi yanit veremez
    # hale getiriyordu. Dis kaynak cozumlemesini TAMAMEN kapat: rapor icin gerekli degil.
    import reportlab.rl_config as _rl_config
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_CENTER
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import cm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    _rl_config.trustedHosts = []  # hicbir dis host cozulmez
    _rl_config.trustedSchemes = []  # http/https/ftp/file semalari kapali
    REPORTLAB_AVAILABLE = True
except ImportError:
    REPORTLAB_AVAILABLE = False


from pemf_backend.common import translate as ceviri
from pemf_backend.common.removed_value import is_removed, name_text, note_text
from pemf_backend.common.turkish_text import arama_katla
from pemf_backend.common.user_errors import AmbiguousPatient, NoSessions
from pemf_backend.database import patient_identity
from pemf_backend.database import profile as profil
from pemf_backend.database.treatment_history_db import get_treatment_db
from pemf_backend.session import coil_settings as bobin_ayarlari
from pemf_backend.session.session_status import (
    durum_etiketi,
    hedef_etiketi,
    mod_etiketi,
    surus_amaci_etiketi,
    surus_saniyesi,
)

# DENETIM P2: rapor sorgulari SABIT limit=1000 kullaniyordu → yogun bir klinikte en yeni 1000
# seansin DISINDA kalan kayitlar rapora SESSIZCE girmiyordu (hasta raporunda eksik gecmis;
# ID ile ACIKCA istenen seanslar ise hic uyari vermeden dusuyordu). Limit yukseltildi ve
# kirpilma/eksik-ID durumlari artik GORUNUR loglaniyor — sessiz eksik tibbi rapor kabul edilemez.
_HISTORY_FETCH_LIMIT = 50000


def _esc(text) -> str:
    """Serbest-metni ReportLab mini-XML'ine vermeden ONCE kacir.

    DENETIM P1: kullanici yazdigi metin (hasta notu, hasta adi) HIC kacirilmadan Paragraph'a
    veriliyordu. Iki sonuc: (1) <img src="http://..."> ile SSRF/askida kalma (bkz. rl_config
    sertlestirmesi), (2) '<b>kalin' gibi KAPANMAMIS bir etiket ValueError firlatip o seansin
    PDF'ini KALICI olarak 500 yapiyordu. Kacirma ikisini de kokten keser: metin artik veri,
    biçimlendirme dili degil.
    """
    from xml.sax.saxutils import escape

    return escape("" if text is None else _basilabilir(str(text)))


#: BG93: kayıtlı yazı tipinin karakter → şekil tablosu (`_register_fonts` doldurur). None: Unicode yazı tipi yok (Helvetica yedeği).
_SEKILLER: dict = {"tablo": None}
#: Emoji dizilerini birleştiren görünmez karakterler (ZWJ, çeşitleme seçicileri) — emojisiz kalınca tek başlarına kutu basarlar.
_EMOJI_BAGLARI = frozenset("\u200d\ufe0e\ufe0f\u20e3")


def _basilabilir(metin: str) -> str:
    """BG93: yazı tipinde karşılığı OLMAYAN emoji / simge PDF'te boş kare çıkıyordu ("Pati □") → atlanır, artan çift boşluk birleşir. Yalnız
    simgeler: yazı tipinin bilmediği bir HARF yine kare görünür (metin eksilmiş sanılmasın). Tek simge yoksa metin AYNEN."""
    tablo = _SEKILLER["tablo"]

    def _atilir(c: str) -> bool:
        if ord(c) < 0x2000 or (tablo is not None and ord(c) in tablo):
            return False
        return c in _EMOJI_BAGLARI or 0xE0000 <= ord(c) <= 0xE007F or unicodedata.category(c) in ("So", "Sk", "Cn")

    if not any(_atilir(c) for c in metin):
        return metin
    kalan = "".join(c for c in metin if not _atilir(c) and c not in _EMOJI_BAGLARI)
    return re.sub(r" {2,}", " ", kalan).strip()


def _tablo(veri, **secenekler) -> "Table":
    """BG93: düz metin hücreler de `_basilabilir`den geçer (Paragraph hücreleri `_esc`ten zaten geçti)."""
    return Table([[_basilabilir(h) if isinstance(h, str) else h for h in satir] for satir in veri], **secenekler)


def _fmt_hms(epoch) -> str:
    """Epoch saniyeyi HH:MM:SS'e çevir; None/geçersizse '-'."""
    if epoch is None:
        return "-"
    try:
        return datetime.fromtimestamp(float(epoch)).strftime("%H:%M:%S")
    except (ValueError, OSError, OverflowError, TypeError):
        return "-"


_ISO_TARIH = re.compile(r"^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?")


def _tarih_metni(deger, saat: bool = False):
    """UX-077 (R243 D:G5-S): PDF'in TEK tarih biçimi — arayüzün `utils/dateFormat`yle aynı: TR "21.12.2026[ 23:22]", EN (en-GB)
    "21/12/2026[ 23:22]". Eskiden rapor tarihi "21/12/2026", seans günü ISO "2026-12-21", alt bilgi "21.12.2026" idi. `datetime` ya da
    "YYYY-MM-DD[ HH:MM…]" alır; çözülemeyen değer AYNEN döner (uydurma tarih yok)."""
    an = deger if isinstance(deger, datetime) else None
    if an is None:
        m = _ISO_TARIH.match(str(deger or "").strip())
        if not m:
            return deger
        y, a, g, sa, dk = m.groups()
        try:
            an = datetime(int(y), int(a), int(g), int(sa or 0), int(dk or 0))
        except ValueError:
            return deger
    ayrac = "." if ceviri.etkin_dil() == "tr" else "/"
    gun = an.strftime(f"%d{ayrac}%m{ayrac}%Y")
    return f"{gun} {an.strftime('%H:%M')}" if saat else gun


def _kayitli_sayi(deger, birim: str = ""):
    """Kayıttaki sayı metni → float (TR virgülü, büyük / küçük harf duyarsız birim eki atılır); sayı değil / sonsuz / NaN → None."""
    ham = str(deger).strip().lower().removesuffix(birim).strip().replace(",", ".")
    try:
        sayi = float(ham)
    except ValueError:
        return None
    return sayi if math.isfinite(sayi) else None


def _sayi_yazimi(sayi: float) -> str:
    """INC-E-31 (2) / INC-E-22: kayıtlı sayı YUVARLANMAZ — tam sayı "4", ondalıklı kaydın bütün basamaklarıyla (4.256 → "4.256"; arayüzün
    `String(n)` eşi); ondalık ayırıcı istek dilinde (TR virgül)."""
    return ceviri.kisa_sayi_metni(sayi, max(0, -Decimal(repr(sayi)).as_tuple().exponent))


def _agirlik_metni(deger):
    """UX-019: ağırlık BİRİMLİ ve dile göre ondalık — TR "4,2 kg", EN "4.2 kg" (eskiden "4.2"). Sayıya çevrilemeyen değer AYNEN.
    INC-E-31 (2) (Y665): kayıtlı değer AYNEN — eskiden 2 ondalığa yuvarlanıyordu ("4.256" → "4,26 kg", "0.035" → "0,04 kg")."""
    if _bos_mu(deger):
        return deger
    sayi = _kayitli_sayi(deger, "kg")
    return deger if sayi is None else f"{_sayi_yazimi(sayi)} kg"


_YAS_SAYISI = r"(\d+(?:[.,]\d+)?)"
#: Eski kayıtta birimiyle yazılmış yaş; arayüzün `utils/ageRecord.ts` kuralıyla AYNI.
_BIRIMLI_YAS = re.compile(
    rf"(?:{_YAS_SAYISI}\s*(?:yıl|yil|yaş|yas|yaşında|yasinda|yıllık|yillik|sene|years?|yrs?)(?:\s+old)?)?[\s,]*"
    rf"(?:{_YAS_SAYISI}\s*(?:ay|aylık|aylik|months?|mos?)(?:\s+old)?)?"
)


def _yas_yili(deger) -> float | None:
    """Kayıttaki yaş, YIL olarak: sayı ya da birimiyle yazılmış metin ("2 yıl", "6 ay", "1 yıl 3 ay"). Okunamayan / negatif → None."""
    n = _kayitli_sayi(deger)
    if n is None:
        m = _BIRIMLI_YAS.fullmatch(deger.strip().lower()) if isinstance(deger, str) else None
        if m and any(m.groups()):
            yil, ay = (float((g or "0").replace(",", ".")) for g in m.groups())
            n = math.floor((yil + ay / 12) * 100 + 0.5) / 100
    return None if n is None or n < 0 else n


def _yas_metni(deger):
    """INC-E-22 (Y639, E:G5-H K-e22 (a)): yaş kayıtta YIL (ondalık; UX-012'nin ay girişi yıla çevrilir, 4 ay → "0.33") — PDF arayüzün
    kartıyla AYNI okunur (`PatientScreen.yasMetni`): 1 yaşından küçük "4 ay" (yıl × 12, yarım YUKARI — JS `Math.round` eşi, en az 1),
    değilse "2,5 yaş" (Y806; İngilizcesi "2.5 years"); okunamayan / negatif (eski serbest metin) ve boş AYNEN, içindeki "2 yıl" yine
    "2 yaş" okunur. Eskiden ham "0.33" / birimsiz "3"."""
    n = _yas_yili(deger)
    if n is None:
        return re.sub(r"(\d\s*)y[ıi]l(?!\w)", r"\1yaş", deger, flags=re.IGNORECASE) if isinstance(deger, str) else deger
    if 0 < n < 1:
        return ceviri.t("pdf.yas.ay", count=max(1, math.floor(n * 12 + 0.5)))
    return ceviri.t("pdf.yas.yil", count=n, n=_sayi_yazimi(n))


def _fmt_num(v, basamak: int = 1, bicimle=ceviri.sayi_metni) -> str:
    """Sayıyı rapor dilinde biçimle (varsayılan 1 ondalık); None → '-', sayı olmayan AYNEN."""
    if v is None:
        return "-"
    try:
        return bicimle(v, basamak)
    except (ValueError, TypeError):
        return str(v)


def _fmt_calisma_sn(v) -> str:
    """Bobin çalışmasının / konum diliminin saniyesi. 1 dakikanın altında aşağı keser: seansın kendi süresi de öyle yazılır, aynı
    raporda «9 sn» ile «10» yan yana durmaz (GK6 YENİ-C14). Uzun sürede yuvarlar (599,98 → 600)."""
    if isinstance(v, (int, float)) and 0 <= v < 60:
        v = int(v)
    return _fmt_num(v, 0)


def _fmt_ayar(v) -> str:
    """TE-7 (tezgâh 15-12): bobinin AYAR değeri (Hz / duty %) YUVARLANMAZ — en çok 2 ondalık, sondaki sıfırlar atılır (7.8 → "7.8",
    100 → "100", 7.83 → "7.83"; ondalık ayırıcı rapor dilinde). Eskiden `{:.0f}` B5'in 7,8 Hz'ini "8" yazıyordu (aynı seansın özet
    satırı 7.8 derken). None → "-", sayı olmayan AYNEN (`_fmt_num` gibi)."""
    return _fmt_num(v, 2, ceviri.kisa_sayi_metni)


def _frekans_metni(kayit_frekansi, tur, aralik) -> str:
    """R4-D.8: seansın "Frekans" hücresi (özet satırı + hasta raporu sütunu) bobin tablosuyla AYNI biçimde (`_fmt_ayar`: en çok 2
    ondalık, sondaki sıfır yok). Kaynak DT-K2 kuralı (`bobin_ayarlari.seans_frekansi`): bobin ayarlı seansta karta GİDEN bobin
    frekanslarının aralığı ("7.83–100"; hepsi aynıysa tek değer), öteki kayıtta kaydın değeri. Eskiden aralık `bobin_ayarlari._sayi`
    ile TEK ondalığa kesiliyordu (7.83 → "7.8"; aynı PDF'in bobin tablosu 7.83)."""
    if tur == "bobin" and aralik:
        en_az, en_cok = aralik["frequency"]
        return _fmt_ayar(en_az) if en_az == en_cok else f"{_fmt_ayar(en_az)}–{_fmt_ayar(en_cok)}"
    return _fmt_ayar(kayit_frekansi or 0)


def _fmt_ayarlanan(v) -> str:
    """TE-7: bobin koşusunun AYARLANAN mT'si. Duty'yle sürülen bobinde (ör. "Bobin Ayarlarıyla Başlat") mT hedefi girilmez → kayıt 0 /
    boş; "0.0" yazmak bobin hiç alan üretmemiş gibi okutuyordu. Pozitif değer AYNEN (`_fmt_ayar`), öteki → tablonun boş gösterimi "-"."""
    try:
        if float(v) > 0:
            return _fmt_ayar(v)
    except (TypeError, ValueError):
        pass
    return "-"


def _bos_mu(v) -> bool:
    """Rapor hücresi için 'değer yok': None ya da yalnız boşluk olan metin (0 / False değerdir)."""
    return v is None or (isinstance(v, str) and not v.strip())


#: TE-7: PDF hasta satırı alanı (hasta DB'si `patients` sütunu) → eski seans parametresi adı. Parametre ÖNCE okunur (seans anının
#: kaydı); hiçbir üretim yolu bunları seansa yazmadığı için asıl kaynak hasta KAYDIDIR (`PDFReportGenerator._hasta_kaydi`).
_HASTA_PARAMETRESI = {
    "age": "patient_age",
    "species": "patient_species",
    "breed": "patient_breed",
    "weight": "patient_weight",
    "owner": "patient_owner",
    "vet_contact": "patient_vet_contact",
}


def _tur_adlari(dil: str | None = None) -> dict[str, str]:
    """Hayvan / örnek türlerinin adları; ekrandaki tabloyla (`frontend/ui/src/utils/species.ts:NAMES`) aynı."""
    return {
        "cat": ceviri.t("pdf.tur.kedi", dil=dil),
        "dog": ceviri.t("pdf.tur.kopek", dil=dil),
        "phantom": ceviri.t("pdf.tur.fantom", dil=dil),
        "petri": ceviri.t("pdf.tur.petri", dil=dil),
        "tissue": ceviri.t("pdf.tur.doku", dil=dil),
    }


def _tur_metni(tur: str) -> str:
    """Tür kayıtta seçildiği dilde durur ("Köpek" ya da "Dog"); rapor dilinde yazılır. Tanınmayan tür AYNEN."""
    aranan = arama_katla(tur)
    for dil in ceviri.DILLER:
        for kod, ad in _tur_adlari(dil).items():
            if arama_katla(ad) == aranan:
                return _tur_adlari()[kod]
    return tur


def _hasta_degeri(parameters: dict, hasta: dict, alan: str):
    """Hasta alanının rapordaki değeri: seans parametresi → hasta kaydı → None (boş). Tür rapor dilinde; ırk yazıldığı gibi."""
    v = (parameters.get(_HASTA_PARAMETRESI[alan]) or {}).get('value')
    if _bos_mu(v):
        v = hasta.get(alan)
    if _bos_mu(v):
        return None
    return _tur_metni(name_text(v)) if alan == "species" else name_text(v)


def _arastirma_kaydi_mi(session: dict, hasta: dict) -> bool:
    """INC-D-41 (E-G5H-X6, Y647): seans ya da hastası ARAŞTIRMA kaydı mı? Araştırma profilinde hasta / denek kaydının `vet_contact`
    sütunu Örnek ekranının "Not" alanıdır (E:G5-H, PatientScreen) — "Veteriner" satırının yedeği OLAMAZ. Seans profili
    `database/profil.seans_profili` (yazılmış profil; yoksa araştırma AI Pro öneki) YA DA denek kaydının yazılmış profili araştırma."""
    return profil.seans_profili(session.get("profil"), session.get("treatment_mode")) == profil.ARASTIRMA or (
        profil.gecerli_profil(hasta.get("profil")) == profil.ARASTIRMA
    )


def _kitle(session: dict, hasta: dict) -> str:
    """BG43 / BG62: raporun kimden söz ettiği — araştırma kaydında "örnek", hayvan sahibi seansında "hayvan", ötekilerde "hasta"."""
    if _arastirma_kaydi_mi(session, hasta):
        return profil.ARASTIRMA
    return profil.seans_profili(session.get("profil"), session.get("treatment_mode"))


def _kitle_metni(kitle: str, hasta: str, ornek: str, hayvan: str) -> str:
    return {profil.ARASTIRMA: ornek, profil.EV_SAHIBI: hayvan}.get(kitle, hasta)


def _seansi_yuruten_hekim(session: dict) -> str | None:
    """DS-07: raporun "Veteriner" satırındaki ad — seansı yürüten hesap. Ev sahibi profilinde o hesap hayvanın SAHİBİDİR, veteriner
    diye yazılmaz (satır hasta kaydının veteriner iletişimine düşer)."""
    if profil.seans_profili(session.get("profil"), session.get("treatment_mode")) == profil.EV_SAHIBI:
        return None
    return name_text(session.get("operator_name"))


def _yazili_profilli(session: dict, details) -> dict:
    """INC-E-26: raporun seans satırı geçmiş sorgusundan (`get_session_history`) gelir ve seansın YAZILMIŞ profilini (`ts.profil`)
    TAŞIMAZ → `_arastirma_kaydi_mi` yalnız AI Pro önekine bakıyordu (Manuel araştırma seansı veteriner sayılıyordu). Ayrıntı satırı
    (`get_session_details`, `SELECT *`) taşır: satırda profil yoksa oradan eklenir (kopya; özgün satır değişmez)."""
    return dict(session, profil=session.get("profil") or (details or {}).get("profil"))


def _seans_saniyesi(details) -> float | None:
    """Seansın gerçek süresi (sn) — AI Pro'da bobinlerin sürdüğü süre (BG60 · Y776); yoksa başlangıç / bitiş duvar damgasından
    (`started_epoch` / `ended_epoch`); damga yoksa / bozuksa None."""
    surus = surus_saniyesi((details or {}).get('parameters'))
    if surus is not None:
        return surus
    try:
        sure = float((details or {}).get('ended_epoch')) - float((details or {}).get('started_epoch'))
    except (TypeError, ValueError):
        return None
    return sure if sure >= 0 else None


class PDFReportGenerator:
    """PEMF tedavi raporları için PDF oluşturucu"""

    def __init__(self, app_data_dir=None):
        """
        PDF rapor oluşturucuyu başlat

        Args:
            app_data_dir: Uygulama veri dizini (Path veya str). None ise varsayılan konum kullanılır.
        """
        self.logger = logging.getLogger(__name__)

        # app_data_dir'yi belirle
        if app_data_dir is None:
            # Varsayılan app_data_dir'yi bul
            try:
                from pemf_backend.common.path_utils import get_app_data_directory

                app_data_dir = get_app_data_directory()
            except Exception as e:
                self.logger.warning(f"app_data_dir alınamadı, varsayılan kullanılıyor: {e}")
                # ⚠️ 2026-10-18: burada `from pathlib import Path` vardı → Python `Path`'i TÜM __init__ için YEREL sayıyordu;
                # dizgi `app_data_dir` verilince aşağıdaki `Path(app_data_dir)` UnboundLocalError atıyordu. Modül düzeyindeki
                # `Path` kullanılır.
                app_data_dir = Path.home() / ".pemf_gui"

        # Path'e çevir
        if isinstance(app_data_dir, str):
            app_data_dir = Path(app_data_dir)

        self.app_data_dir = app_data_dir
        self.db = get_treatment_db(app_data_dir)

        if not REPORTLAB_AVAILABLE:
            raise ImportError("ReportLab kütüphanesi gerekli. 'pip install reportlab' komutunu çalıştırın.")

        # Türkçe karakter desteği için font kaydet
        self._register_fonts()

        # Stil ayarları
        self.styles = getSampleStyleSheet()
        self._setup_custom_styles()

    #: ⚠️ ReportLab'in GÖMÜLÜ (base-14) Type1 yazı tipleri. HİÇBİRİ Türkçe `ı ş ğ İ Ş Ğ`
    #: taşımaz — WinAnsi kodlamasında o kod noktaları YOKTUR; ReportLab sessizce "notdef"
    #: (siyah kutu) basar, hata da vermez, log da yazmaz.
    #: ⚠️ SAHİP BİLDİRİMİ (2026-09-12): "kaydedilen pdf ler seans için karakter hatası var
    #: siyah kutucuk koyulmuş ı harflerine mesela." ÖLÇÜLDÜ: `styles['Heading3']` ==
    #: Helvetica-BoldOblique → "Bobin Çalışmaları" PDF'te "Bobin ÇalIImalarI" çıkıyordu.
    #: Symbol/ZapfDingbats BİLEREK dışarıda: onlar metin değil, simge yazı tipidir.
    TYPE1_METIN_FONTLARI = frozenset(
        {
            "Helvetica",
            "Helvetica-Bold",
            "Helvetica-Oblique",
            "Helvetica-BoldOblique",
            "Times-Roman",
            "Times-Bold",
            "Times-Italic",
            "Times-BoldItalic",
            "Courier",
            "Courier-Bold",
            "Courier-Oblique",
            "Courier-BoldOblique",
        }
    )

    #: Denenecek Unicode yazı tipi AİLELERİ: (aile_adı, normal, kalın, italik, kalın-italik).
    #: ⚠️ DÖRT YÜZ BİRDEN: eskiden yalnız normal+kalın kaydediliyordu ve hazır stil sayfasının
    #: italik isteyen stilleri (`Heading3` → *-BoldOblique) Type1'e DÜŞÜYORDU. Arızanın kökü buydu.
    FONT_AILELERI = (
        (
            "Arial-Unicode",
            "C:/Windows/Fonts/arial.ttf",
            "C:/Windows/Fonts/arialbd.ttf",
            "C:/Windows/Fonts/ariali.ttf",
            "C:/Windows/Fonts/arialbi.ttf",
        ),
        (
            "DejaVu-Unicode",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-BoldOblique.ttf",
        ),
        (
            "DejaVu-Unicode",
            "C:/Windows/Fonts/DejaVuSans.ttf",
            "C:/Windows/Fonts/DejaVuSans-Bold.ttf",
            "C:/Windows/Fonts/DejaVuSans-Oblique.ttf",
            "C:/Windows/Fonts/DejaVuSans-BoldOblique.ttf",
        ),
        (
            "Mac-Unicode",
            "/System/Library/Fonts/Supplemental/Arial.ttf",
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
            "/System/Library/Fonts/Supplemental/Arial Italic.ttf",
            "/System/Library/Fonts/Supplemental/Arial Bold Italic.ttf",
        ),
    )

    def _register_fonts(self):
        """Türkçe karakter desteği: bir Unicode ailenin DÖRT YÜZÜNÜ birden kaydet.

        ⚠️ NEDEN DÖRT YÜZ: ReportLab'in hazır stil sayfası kalın ve İTALİK yüz ister
        (`Heading3` = *-BoldOblique). Kayıtlı olmayan yüz Type1 Helvetica'ya düşer ve
        Türkçe harfler siyah kutuya döner — sahibin bildirdiği arızanın TAM kökü.

        ⚠️ EKSİK YÜZ KABUL EDİLİR, EKSİK AİLE EDİLMEZ: normal yüz bulunamazsa bu aile
        atlanır. Bulunan normalin yanında kalın/italik yoksa o rol NORMALE düşer — Type1'e
        DEĞİL. (Kalınlığı kaybetmek okunaklıdır; harfi kaybetmek değildir.)
        """
        # ⚠️ DÖRT ALAN DA HER DURUMDA TANIMLI: tablo stilleri bunları `getattr` ile okur ve
        # tanımsız kalan biri sessizce Type1'e düşerdi (arızanın ikinci kapısı).
        self.unicode_font = 'Helvetica'
        self.unicode_font_bold = 'Helvetica-Bold'
        self.unicode_font_italic = 'Helvetica-Oblique'
        self.unicode_font_bold_italic = 'Helvetica-BoldOblique'
        for aile, normal, kalin, italik, kalin_italik in self.FONT_AILELERI:
            try:
                if not os.path.exists(normal):
                    continue
                pdfmetrics.registerFont(TTFont(aile, normal))
                self.unicode_font = aile
                _SEKILLER["tablo"] = pdfmetrics.getFont(aile).face.charToGlyph  # BG93
                self.unicode_font_bold = self._yuz_kaydet(f"{aile}-Bold", kalin, aile)
                self.unicode_font_italic = self._yuz_kaydet(f"{aile}-Italic", italik, aile)
                self.unicode_font_bold_italic = self._yuz_kaydet(f"{aile}-BoldItalic", kalin_italik, aile)
                # ⚠️ AİLE KAYDI `<b>` / `<i>` İŞARETLEMESİ İÇİN ŞART: Paragraph içindeki
                # `<b>Hasta Notları:</b>` aile bağı olmadan kalın yüzü BULAMAZ ve ReportLab
                # sentetik kalınlaştırma yerine Type1'e düşebilir.
                pdfmetrics.registerFontFamily(
                    aile,
                    normal=self.unicode_font,
                    bold=self.unicode_font_bold,
                    italic=self.unicode_font_italic,
                    boldItalic=self.unicode_font_bold_italic,
                )
                self.logger.info("Unicode yazi tipi ailesi kaydedildi: %s", aile)
                return
            except Exception as e:
                self.logger.warning("Yazi tipi ailesi kaydedilemedi (%s): %s", aile, e)
        self.logger.warning("Unicode yazi tipi BULUNAMADI -> Helvetica. PDF'te Turkce harfler siyah kutu gorunebilir.")

    def _yuz_kaydet(self, ad: str, yol: str, yedek: str) -> str:
        """Tek bir yüzü kaydet; dosya yoksa/bozuksa `yedek` (normal yüz) adını döndür.

        ⚠️ YEDEK NORMAL YÜZDÜR, Helvetica DEĞİL: eksik kalın yüz yüzünden Type1'e düşmek,
        düzeltmek istediğimiz arızayı geri getirirdi.
        """
        try:
            if os.path.exists(yol):
                pdfmetrics.registerFont(TTFont(ad, yol))
                return ad
        except Exception as e:
            self.logger.warning("Yazi tipi yuzu kaydedilemedi (%s): %s", ad, e)
        return yedek

    def _unicode_yuz(self, type1_adi: str) -> str:
        """Bir base-14 Type1 adını, AYNI kalınlık/eğiklikteki Unicode yüze eşler."""
        kalin = "Bold" in type1_adi
        egik = ("Oblique" in type1_adi) or ("Italic" in type1_adi)
        if kalin and egik:
            return self.unicode_font_bold_italic
        if kalin:
            return self.unicode_font_bold
        if egik:
            return self.unicode_font_italic
        return self.unicode_font

    def _stilleri_unicode_yap(self):
        """Stil sayfasındaki HER Type1 metin stilini Unicode yüze çevirir.

        ⚠️ NOKTA DÜZELTME YETMEZ: arıza `styles['Heading3']`te bulundu ama aynı sınıftaki
        `Normal`, `Heading1/2`, `BodyText`, `Italic`, `Bullet`... hepsi Type1'di. Üç çağrıyı
        elle düzeltmek dördüncüsünü bir sonraki geliştiriciye bırakırdı. Kapı: bu döngüden
        SONRA hiçbir stilde base-14 metin fontu KALMAMALI (test_pdf_turkish_chars.py).
        """
        if self.unicode_font in self.TYPE1_METIN_FONTLARI:
            return  # hicbir Unicode yuz bulunamadi; cevirecek bir sey yok
        for stil in self.styles.byName.values():
            ad = getattr(stil, "fontName", None)
            if ad in self.TYPE1_METIN_FONTLARI:
                stil.fontName = self._unicode_yuz(ad)
            alt = getattr(stil, "bulletFontName", None)
            if alt in self.TYPE1_METIN_FONTLARI:
                stil.bulletFontName = self._unicode_yuz(alt)

    def _setup_custom_styles(self):
        """Rapor için özel paragraf stillerini kaydet (Unicode font varsa onu, yoksa Helvetica)."""
        font_name = getattr(self, 'unicode_font', 'Helvetica')
        font_bold = getattr(self, 'unicode_font_bold', 'Helvetica-Bold')
        # Stil tanımları veri-güdümlü: her biri bir spec sözlüğü → tek döngüde eklenir.
        specs = [
            dict(
                name='CustomTitle',
                parent=self.styles['Title'],
                fontName=font_bold,
                fontSize=18,
                spaceAfter=30,
                alignment=TA_CENTER,
                textColor=colors.darkblue,
            ),
            dict(  # DS-07: klinik / kurum adı — ana başlığın üstünde
                name='KurumAdi',
                parent=self.styles['Normal'],
                fontName=font_bold,
                fontSize=13,
                leading=16,
                spaceAfter=4,
                alignment=TA_CENTER,
            ),
            dict(
                name='SectionHeader',
                parent=self.styles['Heading2'],
                fontName=font_bold,
                fontSize=14,
                spaceAfter=12,
                spaceBefore=20,
                textColor=colors.darkblue,
                borderWidth=1,
                borderColor=colors.darkblue,
                borderPadding=5,
            ),
            dict(
                name='PatientInfo',
                parent=self.styles['Normal'],
                fontName=font_name,
                fontSize=11,
                spaceAfter=6,
                leftIndent=20,
            ),
            dict(
                name='Footer',
                parent=self.styles['Normal'],
                fontName=font_name,
                fontSize=8,
                alignment=TA_CENTER,
                textColor=colors.grey,
            ),
            dict(name='UnicodeNormal', parent=self.styles['Normal'], fontName=font_name, fontSize=10, spaceAfter=6),
        ]
        for spec in specs:
            self.styles.add(ParagraphStyle(**spec))
        # ⚠️ EN SONDA: hazır stil sayfasından gelen HER Type1 metin stilini de Unicode yüze
        # çevir. Rapor bunlardan bazılarını doğrudan kullanıyor (`Heading3`, `Normal`) ve
        # orada Türkçe harfler siyah kutu oluyordu (sahip bildirimi 2026-09-12).
        self._stilleri_unicode_yap()

    def generate_session_report(
        self,
        session_ids: List[int],
        output_path: str = None,
        include_patient_info: bool = True,
        include_statistics: bool = True,
        kurum: str = "",
    ) -> str:
        """
        Seçili seanslar için PDF raporu oluştur

        Args:
            session_ids: Rapor edilecek seans ID'leri
            output_path: Çıktı dosya yolu
            include_patient_info: Hasta bilgilerini dahil et
            include_statistics: İstatistikleri dahil et
            kurum: başlığın üstündeki klinik / kurum adı (boş = yazılmaz)

        Returns:
            str: Oluşturulan PDF dosya yolu
        """
        try:
            # ⚠️ D2-3.4 (2-D incelemesi): "Toplam Seans" BULUNAN seans sayısıdır; yinelenen kimlik tek seans; bulunamayan (silinmiş)
            # seans PDF'in KENDİSİNDE söylenir. Eskiden başlık istenen kimlik sayısını yazıyor (silinmiş seçimde "2" başlık / 1 seans;
            # hiçbiri yokken "1" başlık / seanssız PDF), eksik seans yalnız günlükte kalıyordu.
            # Kapı: backend/server/tests/test_pdf_total_sessions_match_found_sessions_D234.py
            session_ids = list(dict.fromkeys(int(x) for x in session_ids))
            bulunan = self._fetch_sessions(session_ids)
            output_path = output_path or self._default_output_path("PEMF_Tedavi_Raporu")
            story = []
            arastirma = bool(bulunan) and all(self._seans_kitlesi(s) == profil.ARASTIRMA for s in bulunan)  # BG62
            self._add_header(story, alt_baslik=self._alt_baslik(arastirma), kurum=kurum)
            self._add_report_info(story, len(bulunan))
            if len(bulunan) < len(session_ids):
                _ek = {"istenen": len(session_ids), "eksik": len(session_ids) - len(bulunan)}
                story.append(Paragraph(_esc(ceviri.t("pdf.seans.uyariEksik", **_ek)), self.styles['UnicodeNormal']))
            if include_statistics:
                self._add_statistics_section(story, session_ids)
            self._add_sessions_section(story, session_ids, include_patient_info)
            self._add_footer(story, arastirma=arastirma)
            return self._build_pdf(story, output_path, "PDF raporu")
        except Exception as e:
            self.logger.error(f"PDF raporu oluşturma hatası: {e}")
            raise

    def generate_patient_report(
        self,
        patient_name: str,
        start_date: str = None,
        end_date: str = None,
        output_path: str = None,
        kurum: str = "",
        patient_uuid: str = None,
    ) -> str:
        """
        Belirli bir hasta için kapsamlı rapor oluştur

        Args:
            patient_name: Hasta adı
            start_date: Başlangıç tarihi (YYYY-MM-DD)
            end_date: Bitiş tarihi (YYYY-MM-DD)
            output_path: Çıktı dosya yolu
            kurum: başlığın üstündeki klinik / kurum adı (boş = yazılmaz)
            patient_uuid: hastanın kimliği; verilmezse hasta ADLA bulunur ve ad birden çok hastanınsa `AmbiguousPatient`

        Returns:
            str: Oluşturulan PDF dosya yolu
        """
        try:
            patient_sessions = self._get_patient_sessions(patient_name, start_date, end_date, patient_uuid)
            output_path = output_path or self._default_output_path("PEMF_Hasta_Raporu", patient_name)
            story = []
            kitle = self._seans_kitlesi(patient_sessions[0])
            arastirma = kitle == profil.ARASTIRMA
            self._add_header(story, alt_baslik=self._alt_baslik(arastirma), kurum=kurum)
            self._add_patient_header(story, patient_sessions[0], patient_name)
            self._add_patient_statistics(story, patient_sessions, kitle=kitle)
            self._add_patient_treatment_history(story, patient_sessions)
            self._add_footer(story, arastirma=arastirma)
            return self._build_pdf(story, output_path, "Hasta raporu")
        except (NoSessions, AmbiguousPatient):
            raise  # arıza değil: ucun yanıtı nedenini yazar
        except Exception as e:
            self.logger.error(f"Hasta raporu oluşturma hatası: {e}")
            raise

    def generate_xai_report(
        self,
        baslik: str,
        ogeler: list,
        output_path: str = None,
        ust_baslik: str | None = None,
        alt_baslik: str | None = None,
        alt_bilgi: str | None = None,
        kurum: str = "",
    ) -> str:
        """XAI toplu çıktısını PDF'e derle (xai-integration-plan §KALAN B — opsiyonel XAI görseli).

        Args:
            baslik: rapor üst başlığı (serbest metin — kaçırılır)
            ogeler: [{"etiket": str, "goruntu": str|Path|None, "aciklama": str|None, "satirlar": [str]|None}, ...]
            output_path: çıktı .pdf yolu (None → masaüstü, zaman damgalı)
            ust_baslik / alt_baslik / alt_bilgi: sayfa başlığı, alt başlığı ve altbilgisi (None → tedavi raporu varsayılanları).
                2026-10-18 (sahip: AI analiz raporu "tamamen türkçe ve anlaşılır olmalı"): AI analiz PDF'i "PEMF TEDAVİ RAPORU"
                ve İngilizce alt başlık / altbilgi YERİNE kendi Türkçe metnini verir.

        Görüntüsü olmayan öğe yalnız metin satırı olur; OKUNAMAYAN görüntü öğeyi
        DÜŞÜRMEZ (uyarı + metin — zarif düşüş: tek bozuk PNG raporu 500 yapmamalı). `satirlar` madde madde yazılır.
        """
        from reportlab.lib.utils import ImageReader

        output_path = output_path or self._default_output_path("PEMF_XAI_Raporu")
        story = []
        if ust_baslik is None and alt_baslik is None:
            self._add_header(story, kurum=kurum)
        else:
            self._add_header(story, ust_baslik or "", alt_baslik or "", kurum=kurum)
        story.append(Paragraph(_esc(baslik), self.styles['SectionHeader']))
        story.append(Spacer(1, 8))
        for oge in ogeler:
            story.append(Paragraph(f"<b>{_esc(oge.get('etiket', '-'))}</b>", self.styles['UnicodeNormal']))
            g = oge.get('goruntu')
            if g:
                try:
                    # Ön-doğrulama (düşman-doğrulama 2026-08-27): ReportLab görüntüyü doc.build
                    # ANINDA çözer — bozuk/dev tek görüntü o aşamada TÜM PDF'i düşürüyordu.
                    # PIL ile burada tam decode edilir ki hata bu öğenin zarif-düşüş dalına düşsün.
                    from PIL import Image as _PilImage

                    with _PilImage.open(str(g)) as _im:
                        _im.load()
                    iw, ih = ImageReader(str(g)).getSize()
                    # A4 metin alanına sığdır (en-boy korunur): maks 15cm genişlik / 16cm yükseklik
                    olcek = min((15 * cm) / iw, (16 * cm) / ih, 1.0)
                    story.append(Image(str(g), width=iw * olcek, height=ih * olcek))
                except Exception as e:
                    self.logger.warning("XAI raporu: görüntü okunamadı, metinle geçildi (%s): %s", g, e)
                    story.append(
                        Paragraph(_esc(ceviri.t("pdf.xai.goruntuOkunamadi", g=g)), self.styles['UnicodeNormal'])
                    )
            if oge.get('aciklama'):
                story.append(Paragraph(_esc(oge['aciklama']), self.styles['UnicodeNormal']))
            for satir in oge.get('satirlar') or []:
                story.append(Paragraph("• " + _esc(str(satir)), self.styles['UnicodeNormal']))
            story.append(Spacer(1, 12))
        self._add_footer(story, alt_bilgi)
        return self._build_pdf(story, output_path, "XAI raporu")

    def _seans_kitlesi(self, session: dict) -> str:
        """Geçmiş satırından (`get_session_history` — yazılı profili taşımaz) seansın kitlesi (`_kitle`)."""
        details = self.db.get_session_details(session.get('id'))
        return _kitle(_yazili_profilli(session, details), self._hasta_kaydi(session.get('id')))

    @staticmethod
    def _alt_baslik(arastirma: bool) -> str | None:
        """BG62: araştırma raporunda "Veteriner Uygulaması" yazmaz; None → varsayılan alt başlık."""
        return ceviri.t("pdf.baslik.altArastirma") if arastirma else None

    def _default_output_path(self, prefix: str, name_hint: str = "") -> str:
        """Masaüstünde zaman-damgalı çıktı yolu üret (opsiyonel güvenli-karakterli hasta-adı parçası)."""
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        desktop = os.path.expanduser("~/Desktop")
        if name_hint:
            safe = "".join(c for c in name_hint if c.isalnum() or c in (' ', '-', '_')).rstrip()
            return os.path.join(desktop, f"{prefix}_{safe}_{timestamp}.pdf")
        return os.path.join(desktop, f"{prefix}_{timestamp}.pdf")

    def _build_pdf(self, story, output_path: str, label: str) -> str:
        """Story'yi A4 (2cm kenar boşluğu) PDF'e derle, logla ve yolu döndür."""
        doc = SimpleDocTemplate(
            output_path, pagesize=A4, rightMargin=2 * cm, leftMargin=2 * cm, topMargin=2 * cm, bottomMargin=2 * cm
        )
        doc.build(story)
        self.logger.info(f"{label} oluşturuldu: {output_path}")
        return output_path

    def _get_patient_sessions(self, patient_name: str, start_date, end_date, patient_uuid: str = None):
        """Hastanın seansları (opsiyonel tarih aralığı): kimlik verildiyse kimliğe, yoksa tam ada göre; hiç yoksa `NoSessions`. Ad birden
        çok hastanınsa `AmbiguousPatient`: iki hayvanın seansları tek raporda birleşmez."""
        patient = patient_identity.session_filter(self.db, patient_uuid) if patient_uuid else {}
        sessions = self.db.get_session_history(
            limit=_HISTORY_FETCH_LIMIT, start_date=start_date, end_date=end_date, internal_full=True, **patient
        )
        if len(sessions) >= _HISTORY_FETCH_LIMIT:
            self.logger.warning(
                "Hasta raporu: gecmis %d kayitta KIRPILDI — rapor EKSIK olabilir (tarih araligi daraltin).",
                _HISTORY_FETCH_LIMIT,
            )
        # ⚠️ TÜRKÇE-GÜVENLİ KARŞILAŞTIRMA (saha bulgusu 2026-08-30): eskiden iki taraf da
        # `str.lower()` kullanıyordu. `patient_name` bir HTTP parametresi (kullanıcı/istemci
        # girişi); DB'deki adla arasında herhangi bir case-dönüşümü olursa 'İ'/'I' tuzağı
        # yüzünden "seans bulunamadı" hatası doğuyordu (hasta adı raporu üretilemiyordu).
        # Arama indeksiyle AYNI katlamayı kullanır (pemf_backend.common.turkish_text) → ayrışma imkânsız.
        _hedef = arama_katla(patient_name or "")
        patient_sessions = [
            s
            for s in sessions
            if patient_uuid
            # None-güvenli: SQL NULL → Python None; .get(k, '') anahtar VAR ama None ise None döner
            # → str+None TypeError → PDF daima 500 (Audit P1). `or ''` hem eksik hem None'u boşa çevirir.
            or arama_katla((s.get('patient_name') or '') + ' ' + (s.get('patient_surname') or '')) == _hedef
        ]
        if not patient_sessions:
            raise NoSessions(f"'{patient_name}' adlı hasta için seans bulunamadı")
        if not patient_uuid:
            owners = {s["patient_uuid"] for s in patient_sessions if s.get("patient_uuid")}
            if len(owners | patient_identity.registered_with_name(patient_name)) > 1:
                raise AmbiguousPatient("ad birden cok hastaya cozuluyor")
        return patient_sessions

    def _fetch_sessions(self, session_ids):
        """Verilen ID'lerin seanslarını getir — geçmişten TEK sorgu + ID eşleme (döngü-içi tekrar
        sorgu yok). session_ids sırasını korur; bulunamayanları atlar.

        ⚠️ D2.28 (B-3.68): istenen kimlikler SQL'e GEÇER (`session_ids`). Eskiden geçmişin en yeni `_HISTORY_FETCH_LIMIT` seansı
        çekilip Python'da eşleniyordu: o pencerenin dışındaki AÇIKÇA seçilmiş seans rapora girmiyor, "Toplam Seans" ile istatistik
        çelişiyordu (her raporda tüm geçmiş belleğe de çekiliyordu). Kapı: backend/server/tests/test_pdf_session_SQL_filter_D228.py"""
        istenen = sorted({int(x) for x in session_ids})
        if not istenen:
            return []
        by_id = {
            s['id']: s for s in self.db.get_session_history(limit=len(istenen), internal_full=True, session_ids=istenen)
        }
        found = [by_id[sid] for sid in session_ids if sid in by_id]
        missing = [sid for sid in session_ids if sid not in by_id]
        if missing:
            # ACIKCA istenen seans rapora GIRMEDI → sessizce atlamak tibbi raporu yaniltir.
            self.logger.error(
                "PDF raporu: istenen %d seans bulunamadi ve rapora GIRMEDI: %s", len(missing), missing[:20]
            )
        return found

    def _add_header(
        self,
        story,
        baslik: str | None = None,
        alt_baslik: str | None = None,
        kurum: str = "",
    ):
        """Rapor başlığını ekle (boş başlık / alt başlık yazılmaz; verilmezse varsayılan — rapor dilinde). `kurum`: klinik / kurum
        adı, başlığın üstünde (DS-07; boşsa satır yok)."""
        # I18N: varsayılan argüman tanım anında (içe aktarmada) değerlendirilirdi → dil donardı. None → çağrı anında çeviri.
        if baslik is None:
            baslik = ceviri.t("pdf.baslik.varsayilan")
        if alt_baslik is None:
            alt_baslik = ceviri.t("pdf.baslik.altVarsayilan")
        # KP-3 (Y242): `utils/assets/pemf_logo.png` depoda / pakette HİÇ yoktu → logo kolu ölüydü, silindi.

        if kurum:
            story.append(Paragraph(_esc(kurum), self.styles['KurumAdi']))

        # Ana başlık — klinik adı varken altındaki boşluk daralır (UX-019: tek seans raporu tek sayfada kalır)
        if baslik:
            stil = self.styles['CustomTitle']
            story.append(Paragraph(_esc(baslik), stil.clone('KurumluBaslik', spaceAfter=10) if kurum else stil))

        # Alt başlık
        if alt_baslik:
            subtitle = Paragraph(_esc(alt_baslik), self.styles['Normal'])
            subtitle.alignment = TA_CENTER
            story.append(subtitle)
        # UX-019: tek seans iki sayfaya taşıyordu (2. sayfada YALNIZ alt bilgi, ölçüldü) — bölüm arası boşluklar 20 → 10, alt bilgi 30 → 12.
        story.append(Spacer(1, 10))

    def _add_report_info(self, story, session_count):
        """Rapor bilgilerini ekle"""
        report_date = _tarih_metni(datetime.now(), saat=True)  # UX-077

        info_data = [
            [ceviri.t("pdf.bilgi.raporTarihi"), report_date],
            [ceviri.t("pdf.bilgi.toplamSeans"), str(session_count)],
            [ceviri.t("pdf.bilgi.raporTuru"), ceviri.t("pdf.bilgi.seansGecmisiRaporu")],
        ]

        info_table = _tablo(info_data, colWidths=[3 * cm, 5 * cm])
        info_table.setStyle(
            TableStyle(
                [
                    ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
                    ('FONTNAME', (0, 0), (0, -1), getattr(self, 'unicode_font_bold', 'Helvetica-Bold')),
                    ('FONTNAME', (1, 0), (1, -1), getattr(self, 'unicode_font', 'Helvetica')),
                    ('FONTSIZE', (0, 0), (-1, -1), 10),
                    ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
                ]
            )
        )

        story.append(info_table)
        story.append(Spacer(1, 10))

    def _add_statistics_section(self, story, session_ids):
        """İstatistik bölümünü ekle (toplam/ortalama süre + tedavi-modu dağılımı)."""
        story.append(Paragraph(ceviri.t("pdf.seans.istatistikler"), self.styles['SectionHeader']))
        sessions = self._fetch_sessions(session_ids)
        if not sessions:
            story.append(Paragraph(ceviri.t("pdf.seans.istatistikYok"), self.styles['UnicodeNormal']))
            return
        story.append(self._build_stats_table(sessions))
        story.append(Spacer(1, 10))

    def _build_stats_table(self, sessions) -> "Table":
        """Seans listesinden özet istatistik tablosu (toplam/ortalama süre + mod sayıları)."""
        toplam_metni, ortalama_metni = self._sure_ozeti(sessions)
        mode_counts = {}
        for session in sessions:
            mode = session.get('treatment_mode', ceviri.t("ai.deger.unknown"))
            mode_counts[mode] = mode_counts.get(mode, 0) + 1

        stats_data = [
            [ceviri.t("pdf.seans.toplamSeansSayisi"), str(len(sessions))],
            [ceviri.t("pdf.seans.toplamTedaviSuresi"), toplam_metni],
            [ceviri.t("pdf.seans.ortalamaSeansSuresi"), ortalama_metni],
        ]
        for mode, count in mode_counts.items():
            stats_data.append(
                [ceviri.t("pdf.seans.modu", mode=mod_etiketi(mode)), ceviri.t("pdf.seans.seansSayisi", count=count)]
            )

        table = _tablo(stats_data, colWidths=[6 * cm, 4 * cm])
        table.setStyle(
            TableStyle(
                [
                    ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
                    ('FONTNAME', (0, 0), (0, -1), getattr(self, 'unicode_font_bold', 'Helvetica-Bold')),
                    ('FONTNAME', (1, 0), (1, -1), getattr(self, 'unicode_font', 'Helvetica')),
                    ('FONTSIZE', (0, 0), (-1, -1), 10),
                    ('GRID', (0, 0), (-1, -1), 1, colors.black),
                    ('BACKGROUND', (0, 0), (0, -1), colors.lightgrey),
                ]
            )
        )
        return table

    def _add_sessions_section(self, story, session_ids, include_patient_info):
        """Seans detayları bölümünü ekle"""
        story.append(Paragraph(ceviri.t("pdf.seans.tedaviSeanslari"), self.styles['SectionHeader']))
        sessions = self._fetch_sessions(session_ids)
        sessions.sort(key=lambda x: (x.get('session_date', ''), x.get('start_time', '')))

        for i, session in enumerate(sessions, 1):
            self._add_single_session(story, session, i, include_patient_info)
            if i < len(sessions):
                story.append(Spacer(1, 15))

    def _add_single_session(self, story, session, session_num, include_patient_info):
        """Tek seans detayını ekle: başlık + bilgi tablosu + hasta notları + bobin çalışmaları."""
        tarih = _esc(_tarih_metni(session.get('session_date', ceviri.t("ai.deger.unknown"))))
        title = ceviri.t("pdf.seans.baslik", no=session_num, tarih=tarih)
        story.append(Paragraph(title, self.styles['Heading3']))

        details = self.db.get_session_details(session.get('id'))
        parameters = details.get('parameters', {}) if details else {}
        hasta = self._hasta_kaydi(session.get('id')) if include_patient_info else {}
        rows = self._session_info_rows(
            _yazili_profilli(session, details),
            parameters,
            include_patient_info,
            hasta=hasta,
            saniye=_seans_saniyesi(details),
        )

        session_table = _tablo(self._uzunlari_sar(rows, 9, 7 * cm), colWidths=[4 * cm, 7 * cm])
        session_table.setStyle(
            TableStyle(
                [
                    ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
                    ('FONTNAME', (0, 0), (0, -1), getattr(self, 'unicode_font_bold', 'Helvetica-Bold')),
                    ('FONTNAME', (1, 0), (1, -1), getattr(self, 'unicode_font', 'Helvetica')),
                    ('FONTSIZE', (0, 0), (-1, -1), 9),
                    ('GRID', (0, 0), (-1, -1), 1, colors.black),
                    ('BACKGROUND', (0, 0), (0, -1), colors.lightblue),
                    ('VALIGN', (0, 0), (-1, -1), 'TOP'),
                ]
            )
        )
        story.append(session_table)

        # Hasta notları (varsa) — INC-E-36 (R4a-12 MET-1): araştırma kaydında "Örnek Notları:" (tablo gibi).
        patient_notes = note_text(session.get('patient_notes', ''))
        if patient_notes:
            story.append(Spacer(1, 10))
            notlar = _kitle_metni(
                _kitle(_yazili_profilli(session, details), hasta),
                ceviri.t("pdf.seans.hastaNotlari"),
                ceviri.t("pdf.seans.ornekNotlari"),
                ceviri.t("pdf.seans.hayvanNotlari"),
            )
            story.append(Paragraph(notlar, self.styles['UnicodeNormal']))
            story.append(Paragraph(_esc(patient_notes), self.styles['PatientInfo']))

        # Bobin çalışmaları tablosu (best-effort; hata olursa mevcut PDF'i bozmadan atla).
        try:
            self._add_coil_runs_table(story, session.get('id'))
        except Exception as e:
            self.logger.warning(f"Bobin calismalari tablosu atlandi (session {session.get('id')}): {e}")
        # Y308: kabin sensörü (MLX) konum dilimleri — YALNIZ konum girişi varsa (yoksa PDF bugünküyle birebir).
        try:
            self._add_sensor_konum_table(story, session.get('id'))
        except Exception as e:
            self.logger.warning(f"Sensor konumu tablosu atlandi (session {session.get('id')}): {e}")

    @staticmethod
    def _sure_dakikasi(parameters: dict, session: dict) -> float:
        """Seansın süresi (dk): parametrelerdeki dinamik değer öncelikli, yoksa duration_minutes; geçersiz / boşsa 0."""
        duration = (
            parameters.get('duration', {}).get('value')
            if 'duration' in parameters
            else session.get('duration_minutes', 0) or 0
        )
        if duration and str(duration).replace('.', '').isdigit():
            return float(duration)
        return 0.0

    @staticmethod
    def _format_duration(parameters: dict, session: dict) -> str:
        """Süre gösterimi, rapor dilinde: tam sayıysa ondalıksız ("7"), değilse 1 ondalık ("7,5")."""
        return ceviri.kisa_sayi_metni(PDFReportGenerator._sure_dakikasi(parameters, session), 1)

    @staticmethod
    def _sure_metni(parameters: dict, session: dict, saniye=None) -> str:
        """Seansın "Süre" hücresi (rapor dilinde). TE-7 (tezgâh 15-12): 1 dakikanın altındaki seans SANİYEYLE yazılır — dakika kaydı
        tam sayıya kesildiği için 4 sn'lik seans "0 dakika" görünüyordu. Saniye gerçek başlangıç / bitiş damgasından; damgasız
        (eski / kurtarılmış) kayıtta dakika gösterimi bugünkü gibi."""
        # INC-D-27: saniye YALNIZ gerçek süre < 60 sn iken — 0 dakika + uzun duvar saati = AI Pro kapanış düzeltmesi (hiç sürülmedi).
        if saniye is not None and PDFReportGenerator._sure_dakikasi(parameters, session) < 1 and saniye < 60:
            return ceviri.t("pdf.sure.saniye", n=int(saniye))  # ekranlar gibi aşağı keser (GK6 YENİ-C2)
        return ceviri.t("pdf.sure.dakika", n=PDFReportGenerator._format_duration(parameters, session))

    def _sure_ozeti(self, sessions) -> tuple:
        """İstatistik tablosunun (toplam, ortalama) süre hücreleri. TE-7: toplam 1 dakikanın altındaysa (yalnız kısa seanslar) SANİYEYLE —
        seansların gerçek damgalarından; damgası olmayan seans varsa dakika gösterimi bugünkü gibi."""
        total_duration = sum(s.get('duration_minutes', 0) or 0 for s in sessions)
        avg_duration = total_duration / len(sessions) if sessions else 0
        if sessions and total_duration < 1:
            saniyeler = [_seans_saniyesi(self.db.get_session_details(s.get('id'))) for s in sessions]
            if None not in saniyeler:
                # INC-D-27: 0 dk + ≥ 60 sn duvar saati = AI Pro kapanış düzeltmesi (hiç sürülmedi) → 0 sn; yalnız gerçek kısa seans sayılır
                saniyeler = [sn if sn < 60 else 0.0 for sn in saniyeler]
                toplam = sum(saniyeler)
                if toplam > 0:
                    ort = toplam / len(saniyeler)
                    return ceviri.t("pdf.sure.saniye", n=int(toplam)), ceviri.t("pdf.sure.saniye", n=int(ort))
        return (
            ceviri.t("pdf.sure.dakika", n=ceviri.kisa_sayi_metni(total_duration, 1)),
            ceviri.t("pdf.sure.dakika", n=ceviri.kisa_sayi_metni(avg_duration, 1)),
        )

    def _hasta_kaydi(self, session_id) -> dict:
        """TE-7 (istem 120 · tezgâh 15-12): seansın hastasının KAYDI (hasta DB'si) — PDF'in yaş / tür / ırk / ağırlık / sahip satırları.

        ⚠️ KÖK NEDEN: bu satırlar YALNIZ seans parametresinden (`patient_age` / `patient_species` / `patient_breed` …) okunuyordu; hiçbir
        üretim yolu onları seansa YAZMAZ (başlatma yalnız ad + hasta kimliği + sahip e-postası kaydeder; tedavi DB'sindeki ayna `patients`
        satırı da `upsert_patient` ile yalnız ad / kimlik / e-posta alır) → hasta kaydında DOLU olan bilgi PDF'te "Belirtilmemiş" / boş
        çıkıyordu. Bağ yoksa (kimliksiz seans), hasta DB'si açılamazsa ya da hasta silinmişse boş sözlük: rapor yine üretilir, satır
        "Belirtilmemiş" der (uydurma yok)."""
        try:
            kimlik = self.db.seans_hasta_kimligi(session_id)
            if not kimlik:
                return {}
            from pemf_backend.database.patient_database import get_patient_database

            return get_patient_database().get_patient(kimlik) or {}
        except Exception:
            self.logger.warning(
                "PDF: hasta kaydi okunamadi (session %s) — raporda yas / tur / irk 'Belirtilmemis' cikar",
                session_id,
                exc_info=True,
            )
            return {}

    def _session_info_rows(
        self, session: dict, parameters: dict, include_patient_info: bool, hasta: dict | None = None, saniye=None
    ):
        """Seans bilgi tablosunun satırları; istenirse hasta bilgileri araya eklenir (aynı sıra).

        `hasta`: seansın hasta kaydı (`_hasta_kaydi`; yaş / tür / ırk / ağırlık / sahip parametrede yoksa buradan). `saniye`: seansın
        gerçek süresi (1 dk altı seans saniyeyle). TE-7: boş değer TEK biçimde — "Belirtilmemiş" (eskiden kimi hücre boş kalıyordu)."""
        _tur = bobin_ayarlari.baslatma_turu(parameters)
        _aralik = bobin_ayarlari.araliklar(bobin_ayarlari.oku(parameters))
        # DT-K2 (istem 100 · Y395): bobin ayarlı seansta "Frekans" karta GİDEN bobin frekanslarının aralığı (geçmiş ekranıyla aynı).
        # R4-D.8: bobin tablosuyla aynı biçim (`_frekans_metni`).
        _frekans = _frekans_metni(
            parameters.get('frequency', {}).get('value', session.get('frequency_hz', 0)), _tur, _aralik
        )
        rows = [
            [ceviri.t("gecmis.csv.tarih"), _tarih_metni(session.get('session_date', ceviri.t("ai.deger.unknown")))],
            [ceviri.t("pdf.seans.baslangicSaati"), session.get('start_time', ceviri.t("ai.deger.unknown"))],
            [ceviri.t("pdf.seans.bitisSaati"), session.get('end_time', ceviri.t("ai.deger.unknown"))],
            [ceviri.t("pdf.seans.sure"), self._sure_metni(parameters, session, saniye)],
            # YS2 a (B1): seansın durumu (+ AI Pro durdurma nedeni) — geçmiş listesi / detay / CSV ile AYNI kaynak ve etiket.
            [
                ceviri.t("gecmis.csv.durum"),
                durum_etiketi(
                    session.get('session_status'), session.get('durdurma_nedeni'), session.get('kapanis_nedeni')
                ),
            ],
            [
                ceviri.t("pdf.seans.tedaviModu"),
                mod_etiketi(session.get('treatment_mode', ceviri.t("ai.deger.unknown"))),
            ],
            [
                ceviri.t("pdf.seans.hedefDurum"),
                hedef_etiketi(session.get('target_condition', ceviri.t("pdf.belirtilmemis"))),
            ],
            [
                ceviri.t("pdf.seans.frekans"),
                f"{_frekans} Hz",
            ],
            # ⚠️ DENETİM 2026-08-09 (Tier 2) — "Yoğunluk: X mT" SATIRI KALDIRILDI.
            # Operatörün girdiği mT değeri CİHAZA HİÇ ULAŞMIYOR: STM binary paketi
            # (`<BB 5f 5f 5f 5I H` = duty/phase/freq/duration) ve ESP MQTT komutu
            # (`freq/duty/phase/duration`) alan sanki YOK. Değer yalnız DB'ye yazılıyor.
            # Bu satır, hasta sahibine giden bir raporda UYGULANMAMIŞ bir dozu uygulanmış gibi
            # gösteriyordu — üçüncü kişiye yanlış tıbbi beyan. Gerçek çözüm firmware'dedir
            # (paketi genişlet + osiloskopla doğrula); o yapılana kadar rapor bunu İDDİA ETMEZ.
            # UX-019 (K-d26): veteriner sırası — seansı YÜRÜTEN hesap (operator_name) → hasta kaydının / parametrenin veteriner iletişimi →
            # "Belirtilmemiş" (eskiden parametre öndeydi, operatör yalnız parametre YOKKEN; hasta kaydı hiç okunmuyordu).
            # INC-D-41: araştırma kaydında `vet_contact` "Not"tur → yedek ATLANIR (operatör → "Belirtilmemiş").
            [
                ceviri.t("pdf.seans.arastirmaci")  # BG62
                if _arastirma_kaydi_mi(session, hasta or {})
                else ceviri.t("pdf.seans.veteriner"),
                _seansi_yuruten_hekim(session)
                or (
                    None
                    if _arastirma_kaydi_mi(session, hasta or {})
                    else _hasta_degeri(parameters, hasta or {}, "vet_contact")
                ),
            ],
        ]
        # KT1b (istem 89 · Y402 · KT1 S-KT.1): "Frekans" satırı seansın TOPLU değeridir; bobinler kendi kartındaki değerle
        # sürüldüyse rapor bunu söyler — başlatma türü + bobin başına ayar aralıkları (geçmiş ekranıyla aynı kaynak). Eski kayıt
        # (satırlar yok) bugünkü PDF'le BİREBİR. Frekans satırının hemen ardından (hasta bilgisi ekleri öndeki sırada kalır).
        _ek = []
        if _tur:
            _ek.append(
                [
                    ceviri.t("pdf.seans.baslatma"),
                    ceviri.t("pdf.seans.baslatmaToplu") if _tur == "toplu" else ceviri.t("pdf.seans.baslatmaBobin"),
                ]
            )
        if _aralik:
            _ek.append([ceviri.t("pdf.seans.bobinAyari"), bobin_ayarlari.ozet_metni(_aralik)])
        # KA KP13 (istem 112): AI Pro seansının sürüş amacı (odaklı / hedefte en yüksek alan); eski / AI Pro dışı kayıtta satır YOK.
        _amac = surus_amaci_etiketi((parameters.get('odak_amac') or {}).get('value'))
        if _amac:
            _ek.append([ceviri.t("pdf.seans.surusAmaci"), _amac])
        rows[8:8] = _ek
        if include_patient_info:
            # ⚠️ SEANS SATIRINA DÜŞ (kampanya bulgusu S18-EK, 2026-08-14). Eskiden ad YALNIZCA
            # `parameters`tan okunuyordu; oysa `patient_name` seans satırında ÜST DÜZEYDE durur
            # (CSV/JSON oradan okuduğu için DOĞRUydu) ve `parameters` çoğu kayıtta adı içermez →
            # PDF her seans için "Hasta Adı: Bilinmiyor" yazıyordu. Bu bir TIBBİ RAPORDUR ve
            # hasta sahibine/başka kliniğe gider; kime ait olduğu belirsiz bir tedavi kaydı
            # hukuken ve tıbben kullanılamaz. `patient_vet_contact` satırı bu deseni zaten
            # kullanıyordu — hasta adına uygulanmamıştı.
            # ⚠️ SIRALAMA HAKKINDA DÜZELTME (ilk yazımım yanlıştı): "parameters öncelikli, seans
            # satırı yedek" gerekçesi ÜRETİMDE GEÇERSİZDİR — `_fetch_sessions` satırları
            # `get_session_history`ten gelir ve o SQL zaten `COALESCE(sp_name.parameter_value,
            # ts.patient_name)` yapar (treatment_history_db.py:2079). Yani `session['patient_name']`
            # parametre değerini ZATEN içerir; iki kaynağın çelişmesi imkânsızdır ve tek başına
            # `session.get('patient_name')` eşdeğer olurdu. Zincir yine de KORUNDU: bu fonksiyon
            # elle kurulmuş sözlüklerle de (testler, olası başka çağıranlar) doğru çalışsın.
            # ⚠️ `session['patient_surname']` üretimde HEP None'dır (`sp_surname` COALESCE'siz ve
            # oraya yazan yok) — savunma amaçlı duruyor, çalıştığı iddia EDİLMİYOR.
            patient_name = parameters.get('patient_name', {}).get('value', '') or session.get('patient_name') or ''
            patient_surname = (
                parameters.get('patient_surname', {}).get('value', '') or session.get('patient_surname') or ''
            )
            if is_removed(patient_surname):  # ikisi birlikte silinir: söz bir kez yazar
                patient_surname = ''
            patient_full_name = f"{name_text(patient_name)} {patient_surname}".strip()
            # TE-7: yaş / tür / ırk / ağırlık / sahip — seans parametresi → HASTA KAYDI (kök neden `_hasta_kaydi`te).
            hasta = hasta or {}
            # INC-E-22 (Y639): araştırma ÖRNEĞİ UX-040 etiketleriyle (Örnek adı · Tür / Hücre hattı · Grup); örnek formunda yaş / kilo
            # yok → BOŞSA satır basılmaz (`_add_patient_header` ile aynı kural ve koşul).
            kitle = _kitle(session, hasta)
            ornek = kitle == profil.ARASTIRMA
            tur_irk = [v for v in (_hasta_degeri(parameters, hasta, a) for a in ("species", "breed")) if v is not None]
            yas = _hasta_degeri(parameters, hasta, "age")
            agirlik = _hasta_degeri(parameters, hasta, "weight")
            hasta_satirlari = [
                [
                    _kitle_metni(
                        kitle,
                        ceviri.t("pdf.seans.hastaAdi"),
                        ceviri.t("pdf.seans.ornekAdi"),
                        ceviri.t("pdf.seans.hayvanAdi"),  # BG43
                    ),
                    patient_full_name or ceviri.t("ai.deger.unknown"),
                ]
            ]
            if not ornek or yas is not None:
                # INC-E-22: "4 ay" · INC-E-34 (3) (G5b5-D5): araştırma örneğinde nötr "Yaş" (başlık tablosu gibi) — klinik "Hasta Yaşı" sızmaz.
                yas_etiketi = _kitle_metni(
                    kitle, ceviri.t("pdf.seans.hastaYasi"), ceviri.t("pdf.seans.yas"), ceviri.t("pdf.seans.yas")
                )
                hasta_satirlari.append([yas_etiketi, _yas_metni(yas)])
            hasta_satirlari.append(
                [
                    ceviri.t("pdf.seans.turHucreHatti") if ornek else ceviri.t("pdf.seans.turIrk"),
                    " / ".join(map(str, tur_irk)),
                ]
            )
            if not ornek or agirlik is not None:
                hasta_satirlari.append([ceviri.t("pdf.seans.agirlik"), _agirlik_metni(agirlik)])
            hasta_satirlari.append(
                [
                    ceviri.t("pdf.seans.grup") if ornek else ceviri.t("pdf.seans.sahip"),
                    _hasta_degeri(parameters, hasta, "owner"),
                ]
            )
            rows[4:4] = hasta_satirlari
        # TE-7: boş değer TEK biçim — Tür/Irk, Hedef Durum, Veteriner … boş hücre kalmaz ("Belirtilmemiş" / "Not specified").
        bos = ceviri.t("pdf.belirtilmemis")
        return [[etiket, bos if _bos_mu(deger) else deger] for etiket, deger in rows]

    def _add_coil_runs_table(self, story, session_id):
        """Bir seansın bobin çalışmalarını PDF tablosu olarak ekle.
        Veri yoksa hiçbir şey eklemez. Sıcaklık/akım özeti sensor_run_summary'den."""
        if session_id is None:
            return
        runs = self.db.get_session_coil_runs(session_id)
        if not runs:
            return
        summaries = self.db.get_run_summaries(session_id)
        story.append(Spacer(1, 10))
        story.append(Paragraph(ceviri.t("pdf.seans.bobinCalismalari"), self.styles['Heading3']))
        story.append(self._build_coil_runs_table(runs, summaries))

    def _add_sensor_konum_table(self, story, session_id):
        """Y308 (sahip 19-11): seans detayındaki konum dilimleri tablosunun AYNISI (konum, süre, ort / tepe mT, aynı sürüşle ODAK model
        tahmini, fark %); serbest dilimde tahmin yok. Giriş yoksa HİÇBİR şey eklenmez. Ondalık ayırıcı istek dilinde (Y306)."""
        if session_id is None or not hasattr(self.db, "sensor_konumlari"):
            return
        konumlar = self.db.sensor_konumlari(session_id)
        if not konumlar:
            return
        from pemf_backend.cabin import sensor_pos as sk

        det = self.db.get_session_details(session_id) or {}
        dilimler = sk.dilimler(
            konumlar,
            det.get("started_epoch"),
            det.get("ended_epoch"),
            self.db.get_sensor_samples(session_id),
            self.db.get_session_coil_runs(session_id),
            surus_kipi=sk.seans_surus_kipi(det.get("parameters")),  # TY2d: tek yönlü seans → tek yönlü model
        )

        def _s(v, b):
            return "-" if v is None else ceviri.sayi_metni(v, b)

        # YS2 d (B7, YG0 25-11): başlıklar düz metindi → ReportLab hücrede SARMAZ, dar sütunda komşu başlığın üstüne taşıyordu
        # ("Süre (snKonum…"). Paragraph hücre genişliğinde sarar (beyaz, kalın, ortalı — tablo başlık stiliyle aynı görünüm).
        baslik_stili = ParagraphStyle(
            "KonumTablosuBaslik",
            parent=self.styles['UnicodeNormal'],
            fontName=self.unicode_font_bold,
            fontSize=8,
            leading=9.5,
            textColor=colors.white,
            alignment=TA_CENTER,
        )
        veri = [
            [
                Paragraph(m, baslik_stili)
                for m in (
                    ceviri.t("pdf.seans.saat"),
                    ceviri.t("pdf.seans.sureSn"),
                    ceviri.t("pdf.seans.konum"),
                    ceviri.t("pdf.seans.ortMt"),
                    ceviri.t("pdf.seans.tepeMt"),
                    ceviri.t("pdf.seans.tahminMt"),
                    ceviri.t("pdf.seans.farkYuzde"),
                )
            ]
        ]
        for d in dilimler:
            veri.append(
                [
                    _fmt_hms(d["baslangic_epoch"]),
                    _fmt_calisma_sn(d["sure_sn"]),
                    sk.konum_metni(d, ceviri.t("pdf.seans.serbest")),
                    _s(d["ortalama_mt"], 2),
                    _s(d["tepe_mt"], 2),
                    _s(d["tahmin_mt"], 2),
                    _s(d["fark_yuzde"], 1),
                ]
            )
        story.append(Spacer(1, 10))
        story.append(Paragraph(ceviri.t("pdf.seans.konumBaslik"), self.styles['Heading3']))
        tablo = Table(veri, colWidths=[1.8 * cm, 1.6 * cm, 3.6 * cm, 1.8 * cm, 2.0 * cm, 2.4 * cm, 1.6 * cm])
        tablo.setStyle(
            TableStyle(
                [
                    ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
                    # OYZ4: Type1 yedeği YOK (`test_KRITIK_kaynakta_Type1_yedegi_ARTMADI`) — öznitelikler __init__'te HEP kurulur
                    ('FONTNAME', (0, 0), (-1, 0), self.unicode_font_bold),
                    ('FONTNAME', (0, 1), (-1, -1), self.unicode_font),
                    ('FONTSIZE', (0, 0), (-1, -1), 8),
                    ('GRID', (0, 0), (-1, -1), 1, colors.black),
                    ('BACKGROUND', (0, 0), (-1, 0), colors.darkblue),
                    ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                    ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                ]
            )
        )
        story.append(tablo)
        story.append(Paragraph(ceviri.t("pdf.seans.konumNotu"), self.styles['UnicodeNormal']))

    #: Bobin çalışmaları tablosu sütunlarının TABAN genişliği (cm; Bobin, Saat, Süre, Hz, Duty, Ayarlanan, Ort. / Maks. Sıc.).
    _BOBIN_SUTUN_CM = (1.4, 2, 1.8, 1.4, 1.6, 2, 2.2, 2.2)
    #: ReportLab hücre iç dolgusu (pt): sol 6 + sağ 6 + 1 pay — başlık metni bu kadar dar alana sığmalı.
    _HUCRE_DOLGUSU = 13

    def _build_coil_runs_table(self, runs, summaries) -> "Table":
        """Bobin çalışması kayıtlarını başlıklı + stilli ReportLab Table'ına dönüştür."""
        # ⚠️ "Şiddet (mT)" → "Ayarlanan (mT)": değer operatörün GİRDİĞİ hedeftir, cihazın
        # uyguladığı ölçülmüş bir şiddet DEĞİLDİR (STM/ESP paketlerinde mT alanı yok).
        # Klinik-içi bir tabloda kaydı tutmak meşru; "şiddet" demek ölçülmüş gibi okutur.
        basliklar = [
            ceviri.t("gecmis.csv.bobin"),
            ceviri.t("pdf.seans.saat"),
            ceviri.t("pdf.seans.sureSn"),
            "Hz",
            "Duty (%)",
            ceviri.t("pdf.seans.ayarlananMt"),
            ceviri.t("pdf.seans.ortSic"),
            ceviri.t("pdf.seans.maksSic"),
        ]
        table_data = [basliklar]
        for r in runs:
            summ = summaries.get(r.get('id')) or {}
            table_data.append(
                [
                    str(r.get('coil_id', '-')),
                    _fmt_hms(r.get('started_epoch')),
                    _fmt_calisma_sn(r.get('duration_seconds')),
                    _fmt_ayar(r.get('frequency_hz')),  # TE-7: 7.8 Hz "8" değil
                    _fmt_ayar(r.get('duty_percent')),
                    _fmt_ayarlanan(r.get('intensity_mt')),  # TE-7: duty'li sürüşte "0.0" değil "-"
                    _fmt_num(summ.get('temp_avg')),
                    _fmt_num(summ.get('temp_max')),
                ]
            )

        # TE-7 (tezgâh 15-12): "Ayarlanan (mT)" başlığı 2 cm'lik sütuna SIĞMIYORDU (ReportLab düz metni hücrede sarmaz → komşu
        # hücreye taşar). Sütun en az taban genişliğinde, başlık daha genişse başlığa göre açılır (iki dilde; toplam A4 metin alanında).
        font_bold = getattr(self, 'unicode_font_bold', 'Helvetica-Bold')
        genislikler = [
            max(taban * cm, pdfmetrics.stringWidth(b, font_bold, 8) + self._HUCRE_DOLGUSU)
            for b, taban in zip(basliklar, self._BOBIN_SUTUN_CM)
        ]
        table = _tablo(table_data, colWidths=genislikler)
        table.setStyle(
            TableStyle(
                [
                    ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
                    ('FONTNAME', (0, 0), (-1, 0), font_bold),
                    ('FONTNAME', (0, 1), (-1, -1), getattr(self, 'unicode_font', 'Helvetica')),
                    ('FONTSIZE', (0, 0), (-1, -1), 8),
                    ('GRID', (0, 0), (-1, -1), 1, colors.black),
                    ('BACKGROUND', (0, 0), (-1, 0), colors.darkblue),
                    ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                    ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.lightgrey]),
                    ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                ]
            )
        )
        return table

    def _add_patient_header(self, story, session, patient_name) -> None:
        """Hasta raporu başlığını ekle (araştırma kaydında örnek, hayvan sahibinde hayvan diliyle)."""
        # Hasta bilgileri - Parametrelerden al
        session_details = self.db.get_session_details(session.get('id'))
        parameters = session_details.get('parameters', {}) if session_details else {}

        # ⚠️ BELGE KENDİ İÇİNDE ÇELİŞMESİN (2026-08-14). Başlık satırı adı sorgu parametresinden
        # taşıdığı için "HASTA RAPORU: PAMUK" yazarken, tablo "Hasta Adı: Belirtilmemiş" diyordu:
        # aynı sayfada iki farklı beyan. Sebep `_session_info_rows`takiyle AYNI — ad yalnızca
        # `session_parameters`tan okunuyordu, oysa hiçbir üretim yolu oraya `patient_name` yazmaz
        # (tek yazılan seans-parametresi `patient_owner_email`). Ad, seans satırında durur.
        # TE-7: yaş / tür / ırk / ağırlık / sahip / veteriner aynı kökten boştu — seans parametresi → HASTA KAYDI (`_hasta_kaydi`).
        hasta = self._hasta_kaydi(session.get('id'))
        bos = ceviri.t("pdf.belirtilmemis")

        def _alan(alan):
            deger = _hasta_degeri(parameters, hasta, alan)
            return bos if deger is None else deger

        ad = name_text(parameters.get('patient_name', {}).get('value') or session.get('patient_name') or bos)
        ilk = [ceviri.t("pdf.hasta.ilkTedavi"), _tarih_metni(session.get('session_date', ceviri.t("ai.deger.unknown")))]
        kitle = _kitle(_yazili_profilli(session, session_details), hasta)
        arastirma = kitle == profil.ARASTIRMA
        # INC-E-36 (Y682, R4a-12 MET-1): araştırma kaydında bölüm BAŞLIĞI da örnek dilinde — tablo UX-040 etiketlerindeyken başlık
        # "HASTA RAPORU" diyordu (belge kendi içinde çelişiyordu; UX-041: araştırmada tek terim "örnek").
        ad_buyuk = _esc(
            name_text(patient_name) if is_removed(patient_name) else str(patient_name or "").upper()
        )  # önce büyüt sonra kaçır: "&amp;" büyütülünce çözülmüyordu
        baslik = _kitle_metni(
            kitle,
            ceviri.t("pdf.hasta.baslik", ad=ad_buyuk),
            ceviri.t("pdf.hasta.baslikOrnek", ad=ad_buyuk),
            ceviri.t("pdf.hasta.baslikHayvan", ad=ad_buyuk),  # BG43
        )
        story.append(Paragraph(baslik, self.styles['SectionHeader']))
        if arastirma:
            # INC-E-26 / INC-E-22 (Y658 / Y639): araştırma ÖRNEĞİ UX-040 eşlemesiyle (PatientScreen `formAlanlari`) — Grup → owner,
            # Not → vet_contact; "Veteriner" / "Sahip" etiketi YOK (not veteriner adı gibi basılıyordu, INC-D-41'in başlık eşi). Örnek
            # formunda yaş / kilo / soyadı yok → BOŞSA satır basılmaz (doluysa — eski kayıt — basılır).
            patient_info = [[ceviri.t("pdf.hasta.ornekAdi"), ad]]
            if _hasta_degeri(parameters, hasta, "age") is not None:
                patient_info.append([ceviri.t("pdf.hasta.yas"), _yas_metni(_alan("age"))])
            patient_info += [
                [ceviri.t("pdf.hasta.ornekTur"), _alan("species")],
                [ceviri.t("pdf.hasta.hucreHatti"), _alan("breed")],
            ]
            if _hasta_degeri(parameters, hasta, "weight") is not None:
                patient_info.append([ceviri.t("pdf.hasta.agirlik"), _agirlik_metni(_alan("weight"))])
            patient_info += [
                [ceviri.t("pdf.hasta.grup"), _alan("owner")],
                [ceviri.t("pdf.hasta.not"), _alan("vet_contact")],
                ilk,
            ]
        else:
            hayvan = kitle == profil.EV_SAHIBI
            soyadi = parameters.get('patient_surname', {}).get('value') or session.get('patient_surname')
            soyadi = None if is_removed(soyadi) else soyadi
            patient_info = [[ceviri.t("pdf.hasta.hayvanAdi") if hayvan else ceviri.t("pdf.hasta.adi"), ad]]
            if soyadi or not hayvan:  # hayvan sahibinin formunda soyadı yok → boşsa satır basılmaz
                patient_info.append(
                    [ceviri.t("pdf.hasta.hayvanSoyadi") if hayvan else ceviri.t("pdf.hasta.soyadi"), soyadi or bos]
                )
            patient_info += [
                [ceviri.t("pdf.hasta.yas"), _yas_metni(_alan("age"))],  # INC-E-22: arayüz kartıyla aynı
                [ceviri.t("pdf.hasta.tur"), _alan("species")],
                [ceviri.t("pdf.hasta.irk"), _alan("breed")],
                [ceviri.t("pdf.hasta.agirlik"), _agirlik_metni(_alan("weight"))],  # UX-019: birimli
                [ceviri.t("pdf.hasta.sahip"), _alan("owner")],
                [ceviri.t("pdf.hasta.veteriner"), _alan("vet_contact")],
                ilk,
            ]

        # INC-E-22: düz metin hücre SARILMAZ, taşar — ilk sütun en uzun etiketi taşır (en az 3 cm; TE-7 bobin tablosunun deseni). Eskiden
        # sabit 3 cm: EN "Patient Surname:" ve araştırmanın "Hücre Hattı / Fantom Kodu:" etiketi değer sütununa taşıyordu.
        kalin = getattr(self, 'unicode_font_bold', 'Helvetica-Bold')
        ilk_sutun = max(
            [3 * cm] + [pdfmetrics.stringWidth(s[0], kalin, 11) + self._HUCRE_DOLGUSU for s in patient_info]
        )
        # Izgarasız tablo ortadadır: sağdaki boşluk sayfanın kenar boşluğuna kadar yazı taşır, ötesi kesiliyordu.
        sagda = (17 * cm - ilk_sutun - 7 * cm) / 2
        patient_table = _tablo(self._uzunlari_sar(patient_info, 11, 7 * cm + sagda), colWidths=[ilk_sutun, 7 * cm])
        patient_table.setStyle(
            TableStyle(
                [
                    ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
                    ('FONTNAME', (0, 0), (0, -1), kalin),
                    ('FONTNAME', (1, 0), (1, -1), getattr(self, 'unicode_font', 'Helvetica')),
                    ('FONTSIZE', (0, 0), (-1, -1), 11),
                    ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
                ]
            )
        )

        story.append(patient_table)
        story.append(Spacer(1, 20))

    def _uzunlari_sar(self, satirlar, punto: int, en: float) -> list:
        """İki sütunlu bilgi tablosunda `en`e sığmayan değer alt satıra iner (uzun hasta adı hücreden taşıp sayfa kenarında kesiliyordu)."""
        yazi = self.unicode_font
        stil = ParagraphStyle('BilgiDegeri', fontName=yazi, fontSize=punto, leading=punto * 1.2)
        return [
            [etiket, Paragraph(_esc(deger), stil)]
            if isinstance(deger, str)
            and pdfmetrics.stringWidth(_basilabilir(deger), yazi, punto) + self._HUCRE_DOLGUSU > en
            else [etiket, deger]
            for etiket, deger in satirlar
        ]

    def _add_patient_statistics(self, story, sessions, kitle: str = profil.VETERINER):
        """Hasta istatistiklerini ekle (INC-E-36: araştırma kaydında başlık "ÖRNEK İSTATİSTİKLERİ"; BG43: hayvan sahibinde "HAYVANIN …")."""
        baslik = _kitle_metni(
            kitle,
            ceviri.t("pdf.hasta.istatistikler"),
            ceviri.t("pdf.hasta.istatistiklerOrnek"),
            ceviri.t("pdf.hasta.istatistiklerHayvan"),
        )
        story.append(Paragraph(baslik, self.styles['SectionHeader']))

        total_sessions = len(sessions)
        toplam_metni, ortalama_metni = self._sure_ozeti(sessions)

        # Tarih aralığı
        dates = [s.get('session_date', '') for s in sessions if s.get('session_date')]
        first_date = _tarih_metni(min(dates)) if dates else ceviri.t("ai.deger.unknown")
        last_date = _tarih_metni(max(dates)) if dates else ceviri.t("ai.deger.unknown")

        stats_data = [
            [ceviri.t("pdf.seans.toplamSeansSayisi"), str(total_sessions)],
            [ceviri.t("pdf.seans.toplamTedaviSuresi"), toplam_metni],
            [ceviri.t("pdf.seans.ortalamaSeansSuresi"), ortalama_metni],
            [ceviri.t("pdf.hasta.ilkTedaviTarihi"), first_date],
            [ceviri.t("pdf.hasta.sonTedaviTarihi"), last_date],
        ]

        stats_table = _tablo(stats_data, colWidths=[5 * cm, 5 * cm])
        stats_table.setStyle(
            TableStyle(
                [
                    ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
                    ('FONTNAME', (0, 0), (0, -1), getattr(self, 'unicode_font_bold', 'Helvetica-Bold')),
                    ('FONTNAME', (1, 0), (1, -1), getattr(self, 'unicode_font', 'Helvetica')),
                    ('FONTSIZE', (0, 0), (-1, -1), 10),
                    ('GRID', (0, 0), (-1, -1), 1, colors.black),
                    ('BACKGROUND', (0, 0), (0, -1), colors.lightgrey),
                ]
            )
        )

        story.append(stats_table)
        story.append(Spacer(1, 20))

    def _hasta_satiri_dakikasi(self, session) -> str:
        """R4-D.8: hasta raporu geçmiş tablosunun "Süre (dk)" hücresi. Kayıt dakikası TAM SAYI kesimi olduğu için 1 dakikanın altındaki
        seans "0" görünüyordu (TE-7 yalnız seans raporunu düzeltmişti) → kısa seansta gerçek damgalardan dakika kesri (45 sn → "0.75";
        başlık "(dk)" doğru kalır). Damgasız eski kayıt ve dakikalık seans bugünkü gibi."""
        dakika = session.get('duration_minutes', 0) or 0
        if dakika < 1:
            saniye = _seans_saniyesi(self.db.get_session_details(session.get('id')))
            if saniye and saniye < 60:  # INC-D-27: 0 dk + ≥ 60 sn duvar saati = AI Pro düzeltmesi (hiç sürülmedi) → "0"
                return _fmt_ayar(saniye / 60.0)
        return _fmt_ayar(dakika)

    def _add_patient_treatment_history(self, story, sessions):
        """Hasta tedavi geçmişini ekle"""
        story.append(Paragraph(ceviri.t("pdf.hasta.tedaviGecmisi"), self.styles['SectionHeader']))

        # Seansları tarihe göre sırala
        sessions.sort(key=lambda x: (x.get('session_date', ''), x.get('start_time', '')))

        # Tablo başlıkları
        table_data = [
            # "Yoğunluk (mT)" sütunu KALDIRILDI — bkz. yukarıdaki not (cihaza ulaşmayan değer).
            [
                ceviri.t("gecmis.csv.tarih"),
                ceviri.t("pdf.hasta.sureDk"),
                ceviri.t("gecmis.csv.mod"),
                ceviri.t("pdf.hasta.frekansHz"),
                ceviri.t("gecmis.csv.hedef"),
            ]
        ]

        for session in sessions:
            row = [
                _tarih_metni(session.get('session_date', ceviri.t("ai.deger.unknown"))),
                self._hasta_satiri_dakikasi(session),
                mod_etiketi(session.get('treatment_mode', ceviri.t("ai.deger.unknown"))),
                # DT-K2: bobin ayarlı seansta karta giden aralık · R4-D.8: bobin tablosuyla aynı biçim
                _frekans_metni(
                    session.get("frequency_hz"),
                    session.get("baslatma_turu"),
                    bobin_ayarlari.araliklar(bobin_ayarlari.oku_ham(session.get("bobin_ayarlari"))),
                ),
                hedef_etiketi(session.get('target_condition', ceviri.t("pdf.belirtilmemis"))),
            ]
            table_data.append(row)

        # Tarih · Süre · Mod · Frekans · Hedef: iki dilde en uzun değer çizgiyi aşmaz (AI Pro modu en uzunu); toplam sayfa genişliği.
        history_table = _tablo(table_data, colWidths=[1.85 * cm, 2.4 * cm, 6.05 * cm, 2.5 * cm, 3.7 * cm])
        history_table.setStyle(
            TableStyle(
                [
                    ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
                    ('FONTNAME', (0, 0), (-1, 0), getattr(self, 'unicode_font_bold', 'Helvetica-Bold')),
                    ('FONTNAME', (0, 1), (-1, -1), getattr(self, 'unicode_font', 'Helvetica')),
                    ('FONTSIZE', (0, 0), (-1, -1), 8),
                    ('GRID', (0, 0), (-1, -1), 1, colors.black),
                    ('BACKGROUND', (0, 0), (-1, 0), colors.darkblue),
                    ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                    ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.lightgrey]),
                ]
            )
        )

        story.append(history_table)

    def _add_footer(self, story, metin: str | None = None, arastirma: bool = False):
        """Rapor alt bilgisini ekle (`metin` verilirse o + rapor tarihi). BG62: araştırma raporunda "Veteriner" adı geçmez."""
        story.append(Spacer(1, 12))
        if metin:
            story.append(
                Paragraph(
                    _esc(ceviri.t("pdf.altBilgi.tarihli", metin=metin, tarih=_tarih_metni(datetime.now(), saat=True))),
                    self.styles['Footer'],
                )
            )
            return

        # TE-7 (tezgâh 15-12): ürün sürümü TEK kaynaktan (`VERSION` → `get_app_version`) — eskiden katalogda sabit "v1.0" yazıyordu.
        tarih, surum = _tarih_metni(datetime.now(), saat=True), get_app_version()  # UX-077
        footer_text = (
            ceviri.t("pdf.altBilgi.arastirma", tarih=tarih, surum=surum)
            if arastirma
            else ceviri.t("pdf.altBilgi.varsayilan", tarih=tarih, surum=surum)
        )

        footer = Paragraph(footer_text, self.styles['Footer'])
        story.append(footer)


def get_pdf_generator(app_data_dir=None):
    """
    PDF rapor oluşturucu singleton instance'ını döndür

    Args:
        app_data_dir: Uygulama veri dizini (Path veya str). None ise varsayılan konum kullanılır.
    """
    if not hasattr(get_pdf_generator, '_instance') or get_pdf_generator._instance is None:
        get_pdf_generator._instance = PDFReportGenerator(app_data_dir)
    return get_pdf_generator._instance
