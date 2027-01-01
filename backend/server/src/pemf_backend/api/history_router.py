# Author: mertaygn, cglrgrkn
import io
import itertools
import logging
import math
import os
import re
import time
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask

from pemf_backend.api.settings_router import rapor_kurum_alani
from pemf_backend.cabin.cabin_sensor import kabin_sensoru_kanali_mi
from pemf_backend.cabin.sensor_pos import SensorKonumuGovde
from pemf_backend.common import export_format, removed_value
from pemf_backend.common import translate as ceviri
from pemf_backend.common.path_utils import get_app_data_directory
from pemf_backend.common.row_id import BodyRowId, QueryNumber, RowId, parse_row_ids
from pemf_backend.common.user_errors import http_error
from pemf_backend.database import mt_fix, patient_identity
from pemf_backend.database.treatment_history_db import get_treatment_db
from pemf_backend.device.current_sensing import akim_olcumu_acik
from pemf_backend.reports.pdf_report_generator import get_pdf_generator
from pemf_backend.security.module_gate import access_required
from pemf_backend.session import coil_settings as bobin_ayarlari
from pemf_backend.session import history_search
from pemf_backend.session.session_status import (
    durum_etiketi,
    hedef_etiketi,
    mod_etiketi,
    surus_amaci_etiketi,
    surus_saniyesi,
)


def _sure_hucresi(seans: dict):
    """CSV "Süre (dk)": AI Pro'da bobinlerin sürdüğü süre (BG60 · Y776; 0,1 dk çözünürlük); ötekilerde kayıtlı dakika. 1 dakikadan kısa
    seansta gerçek süre iki ondalıkla (2.4.5 #19: 4 sn → 0,07; eskiden "0" / "0,1") — PDF tablosuyla aynı (R4-D.8). Kayıtlı dakika
    0 iken damga ≥ 60 sn ise hiç sürülmemiş AI Pro seansıdır (INC-D-27) → 0."""
    saniye, kayitli = seans.get("surus_sn"), seans.get("duration_minutes", "")
    if saniye is None:
        saniye = seans.get("damga_sn")
        if kayitli != 0 or saniye is None or not 0 <= saniye < 60:
            return kayitli
    dk = round(saniye / 60.0, 2 if saniye < 60 else 1)
    return int(dk) if dk == int(dk) else dk


router = APIRouter(prefix="/api/history", tags=["history"])
_DELETE_GATE = Depends(access_required(permission="record.delete"))  # Y839
logger = logging.getLogger("HistoryRouter")


def _failed_export(e: Exception, what: str) -> HTTPException:
    """Dışa aktarmanın yanıtı. Günlüğe yalnız gerçek arıza hata diye yazılır: yanlış istek ya da seansı olmayan hasta arıza değildir."""
    answer = http_error(e, ceviri.t("gecmis.hata.islemBasarisiz"))
    logger.log(logging.ERROR if answer.status_code >= 500 else logging.INFO, "Error generating %s: %s", what, e)
    return answer


def _akimsiz_ozet(ozet, akim_acik: bool):
    """CH4 · Y154: akım sensörü KAPALIYKEN bobin çalışması özetinin `current_avg`'ı verilmez (kopya; DB'deki değer değişmez)."""
    if akim_acik or not isinstance(ozet, dict):
        return ozet
    return {**ozet, "current_avg": None}


def _saniye_hucresi(sn):
    """Bobin CSV'sinin süresi: en çok 1 ondalık (saat farkından gelen 7.421999931335449 → 7,4); boş boş kalır."""
    return "" if sn is None else round(float(sn), 1)


def _alan_notlu_ozet(ozet):
    """CH3 · Y152: ÷5 düzeltilmiş koşu özetine notu ekler (`alan_notu`; düzeltilmemişte boş). Kopya; DB değişmez."""
    if not isinstance(ozet, dict):
        return ozet
    return {**ozet, "alan_notu": mt_fix.alan_notu(ozet.get("alan_duzeltme"))}


class HistoryDeletePayload(BaseModel):
    session_id: BodyRowId


class HistoryBulkDeletePayload(BaseModel):
    """Toplu silme gövdesi — ⚠️ ONAY ALANI ZORUNLU.

    `patients/delete_all` ile AYNI desen (audit B-8.2): gövdesiz/kazara bir POST geri
    dönülemez biçimde onlarca seansı silmesin. Arayüz operatöre sorup bunu gönderir.
    """

    session_ids: list[int] = []
    confirm: str = ""


class SonucCsvPayload(BaseModel):
    """Ekranın ürettiği sonuç tablosu (petri kuyuları, fantom tümörleri) — `csv_kaydet`."""

    ad: str = Field(min_length=1, max_length=120)
    metin: str = Field(min_length=1, max_length=1_000_000)


# Canonical veri klasörü — api_server (gözlem-notu/KPI/AI-log) ile AYNI olmalı,
# yoksa yazıcı/okuyucu farklı DB dosyalarına düşer (split-brain → geçmiş boş görünür).
_app_data_dir = get_app_data_directory()
_REPORTS_DIR = _app_data_dir / "temp_reports"


def _masaustune_yazilir_mi(kaydet, request) -> bool:
    """D3.05 (B-2.13): `kaydet=1` YALNIZ cihazın kendi ekranından (SIKI loopback — tünel / ters-proxy / LAN SAYILMAZ:
    `pemf_backend.security.auth.cihazin_kendisinden_mi`) dosyayı sunucunun masaüstüne yazar. LAN ya da uzak istek bayrağı gönderse de dosyayı
    YANITTA (akış) alır: eskiden kliniğin Wi-Fi'ındaki herhangi bir cihaz sunucunun masaüstüne kliniğin düz-metin PII içeren
    CSV / PDF'ini (at-rest şifrelemenin DIŞINDA) yazdırabiliyordu. İstek nesnesi yoksa (doğrudan çağrı) YAZILMAZ (fail-closed)."""
    if not kaydet or request is None:
        return False
    from pemf_backend.security.auth import cihazin_kendisinden_mi

    return cihazin_kendisinden_mi(request)


def _diske_kaydet(icerik: bytes, ad: str) -> dict:
    """Dosyayı KULLANICININ "PEMF Vet\\Raporlar" KLASÖRÜNE yazar ve yolunu döndürür (Y342 — eskiden masaüstü).

    ===========================================================================
    ⚠️ NEDEN VAR — "İndir" düğmeleri masaüstü uygulamasında ÖLÜYDÜ (2026-09-11)
    ===========================================================================
    Arayüz Tauri v2 **WebView2** penceresinde koşuyor. İstemci indirmeyi
    `fetch → blob → <a download>.click()` ile yapıyordu; bu WebView2'de ancak
    uygulama bir indirme işleyicisi kaydederse çalışır. `launcher/app/src/main.rs`
    hiçbir `on_download` / dialog / fs eklentisi KAYDETMİYOR → tıklama **sessizce
    hiçbir şey yapmıyordu.** Hata da çıkmıyordu: kod `a.click()`ten sonra hiçbir
    geri bildirim vermeden dönüyordu, yani "çalıştı" ile "öldü" AYNI görünüyordu.

    Rust tarafını düzeltmek launcher'ın yeniden yayınlanmasını gerektirirdi; sahada
    tek makine var ve yayın DURDURULDU. Backend zaten AYNI MAKİNEDE koşuyor → dosyayı
    o yazar, arayüz de yolu söyler. Hiçbir Tauri eklentisi, hiçbir launcher sürümü
    gerekmez.

    ⚠️ HEDEF DİZİN TEK KAYNAKTAN: seans CSV'siyle AYNI kural (`pemf_backend.session.session_field_log._yerel_belge_dizini` —
    `raporlar_dizini`): kullanıcı klasörü, OneDrive / bulut eşitlemesi DIŞINDA (Y342; Masaüstü OneDrive'a bağlıysa hasta raporu
    buluta gidiyordu). Test süiti o çözücüyü yamalıyor (`conftest._masaustunu_koru`), böylece bu uç gerçek eve SIZMAZ.
    """
    from pemf_backend.session.session_field_log import raporlar_dizini

    dizin, gerekce = raporlar_dizini()
    guvenli = "".join(c for c in ad if c.isalnum() or c in ("_", "-", ".")) or "PEMF_disa_aktarim"
    # Aynı adlı dosyanın üstüne YAZILMAZ: ikincisi saatiyle ayrılır ("…_10-15.pdf"), aynı dakikadaki sonrakiler sıra numarasıyla.
    kok, uzanti = os.path.splitext(guvenli)
    saat = time.strftime("%H-%M")
    for ek in itertools.chain(("", f"_{saat}"), (f"_{saat}_{n}" for n in itertools.count(2))):
        hedef = Path(dizin) / f"{kok}{ek}{uzanti}"
        try:
            with open(
                hedef, "xb"
            ) as dosya:  # "x": var olan dosyada hata verir; denetim ile yazma arasına başka yazma giremez
                dosya.write(icerik)
            break
        except FileExistsError:
            continue
    logger.info("Disa aktarim diske yazildi: %s (%s)", hedef, gerekce)
    return {"status": "success", "yol": str(hedef), "ad": hedef.name, "bayt": len(icerik)}


def _safe_unlink(path):
    """P1 audit 2026-06-28: rapor PDF'i (tam hasta PII) gonderildikten SONRA sil — at-rest
    SQLCipher korumasini diskteki duz-metin PDF ile baypas etmesin."""
    try:
        os.remove(path)
    except Exception:
        pass


def _purge_old_reports(max_age_sec: int = 3600):
    """temp_reports/ icindeki >1 saatlik orphan PDF'leri sil (crash/eski surum kalintilari).
    FileResponse BackgroundTask normal akisi temizler; bu yalniz orphanlar icindir."""
    try:
        if not _REPORTS_DIR.exists():
            return
        now = time.time()
        for f in _REPORTS_DIR.glob("*.pdf"):
            try:
                if now - f.stat().st_mtime > max_age_sec:
                    f.unlink()
            except Exception:
                pass
    except Exception:
        pass


_purge_old_reports()  # import-zamani orphan temizligi


def get_db():
    return get_treatment_db(_app_data_dir)


def _json_sonlu(x):
    """DALGA-1 §7 (1-C §9 #11 — D5): sonlu OLMAYAN sayı (1.9.50'nin tekil bobin ucundan koşu kaydına yazabildiği inf / nan) yanıtta
    None olur — JSON serileştirmesi (`allow_nan=False`) patlayıp seansın kaydını 500'de TUTMASIN. Yapı ve sonlu değerler AYNEN kalır.
    Kapı: backend/server/tests/test_history_detail_INF_run_row_no_500_D1S7.py"""
    if isinstance(x, float):
        return x if math.isfinite(x) else None
    if isinstance(x, dict):
        return {k: _json_sonlu(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [_json_sonlu(v) for v in x]
    return x


def get_pdf_gen():
    return get_pdf_generator(_app_data_dir)


@router.get("/")
def get_history(
    request: Request,
    limit: int = 100,
    cursor: QueryNumber | None = None,
    q: str = Query("", max_length=200, description="Hasta adı, not ya da tarih; BÜTÜN geçmişte aranır (BG8)"),
    patient_uuid: str | None = Query(None, min_length=1, max_length=200, description="Yalnız bu hastanın seansları"),
    db=Depends(get_db),
):
    """Seans geçmişini listele (audit B-8.2: keyset/cursor pagination).

    - `limit`: sayfa boyutu (varsayılan 100).
    - `cursor`: bir önceki sayfanın SON öğesinin `id`'si → ondan ESKİ seanslar (sonraki sayfa).
      Verilmezse en yeni `limit` seans döner (ilk sayfa). "Sonraki sayfa var mı" = dönen kayıt == limit.
    Geriye uyumlu: eski istemci `cursor` göndermez → eski davranış (en yeni `limit`).
    SG.G1: istek `X-PEMF-Profil` bildiriyorsa yalnız o profilin seansları (`database/profile`); bildirmeyen eski istemci süzgeçsiz.
    BG8: `q` verilirse yalnız eşleşenler — yüklenmiş sayfada değil bütün geçmişte aranır; sayfalama aynı (`cursor` = son öğenin id'si).
    `patient_uuid` verilirse yalnız o hastanın seansları: aynı adlı başka hayvan ve notunda adı geçen seans gelmez (`patient_identity`)."""
    from pemf_backend.database.profile import istek_profili

    try:
        patient = {} if patient_uuid is None else patient_identity.session_filter(db, patient_uuid)
        if q.strip():
            sessions = history_search.find_sessions(
                db, q, limit=limit, before_id=cursor, profile=istek_profili(request), **patient
            )
        else:
            sessions = db.get_session_history(limit=limit, before_id=cursor, profil=istek_profili(request), **patient)
        # KT1c (istem 89 · Y411): satırın başlatma türü rozeti + bobin ayarlıysa değer aralığı (detay / PDF ile aynı kaynak).
        return [bobin_ayarlari.liste_satiri(s) for s in sessions]
    except Exception as e:
        logger.error(f"Error fetching history: {e}")
        raise HTTPException(status_code=500, detail=ceviri.t("gecmis.hata.islemBasarisiz"))


@router.get("/statistics")
def get_statistics(request: Request, db=Depends(get_db)):
    """Seans istatistiklerini getir (SG.G1: istek profili bildiriyorsa yalnız o profilin seansları)."""
    from pemf_backend.database.profile import istek_profili

    try:
        _p = istek_profili(request)
        stats = db.get_statistics(profil=_p) if _p else db.get_statistics()  # başlıksız çağrı BİREBİR eskisi
        return stats
    except Exception as e:
        logger.error(f"Error fetching statistics: {e}")
        raise HTTPException(status_code=500, detail=ceviri.t("gecmis.hata.islemBasarisiz"))


def _rapor_dosya_adi(pdf_gen, kimlikler: list) -> str:
    """BG21: seans raporunun adı — tek hastaysa adı, tek seanssa seansın günü, çoksa seans sayısı + bugün. Ad için okuma başarısızsa rapor
    yine verilir (yalnız tarihli ad)."""
    try:
        seanslar = pdf_gen.db.get_session_history(
            limit=len(kimlikler), internal_full=True, session_ids=sorted(set(kimlikler))
        )
        return export_format.file_name(
            "rapor",
            "pdf",
            names=[s.get("patient_name") for s in seanslar],
            count=len(seanslar),
            day=seanslar[0].get("session_date") if len(seanslar) == 1 else None,
        )
    except Exception:
        logger.warning("Rapor dosya adi icin seanslar okunamadi", exc_info=True)
        return export_format.file_name("rapor", "pdf")


@router.get("/export_pdf")
def export_pdf(
    session_ids: str = Query(..., description="Virgülle ayrılmış session id listesi. Örn: 1,2,3"),
    kaydet: int = Query(
        0,
        description="1 = dosyayı SUNUCUNUN çalıştığı makinenin masaüstüne yaz ve JSON yol döndür "
        "(masaüstü uygulaması için; tarayıcı indirmesi WebView2'de çalışmıyor). "
        "0 = normal akış indirmesi (web/mobil). D3.05: yalnız cihazın kendi ekranından; LAN / uzak isteğe akış döner.",
    ),
    kurum: str = Query(
        "", description="Rapor başlığındaki klinik / kurum adı (hesaptaki ad). Boş = kayıtlı klinik adı."
    ),
    pdf_gen=Depends(get_pdf_gen),
    request: Request = None,
):
    """Seçili seanslar için PDF raporu oluşturup indir.

    ⚠️ `kaydet=1` yalnız backend ile arayüz AYNI makinedeyken anlamlıdır; istemci bunu
    `apiBaseUrl` localhost'a bakıyorsa gönderir (bkz. TreatmentHistoryScreen)."""
    try:
        try:
            id_list = parse_row_ids(session_ids)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=ceviri.t("gecmis.hata.gecersizSessionIds")) from e
        if not id_list:
            raise HTTPException(status_code=400, detail=ceviri.t("gecmis.hata.gecersizSessionIds"))
        # PDF'i tmp bir yere üret
        tmp_dir = _app_data_dir / "temp_reports"
        tmp_dir.mkdir(exist_ok=True)
        _purge_old_reports()
        out_path = str(tmp_dir / f"report_{id_list[0]}_{int(time.time() * 1000)}.pdf")

        pdf_path = pdf_gen.generate_session_report(
            session_ids=id_list, output_path=out_path, **rapor_kurum_alani(kurum, request)
        )

        if _masaustune_yazilir_mi(kaydet, request):
            try:
                veri = Path(pdf_path).read_bytes()
            finally:
                _safe_unlink(pdf_path)  # geçici PII PDF'i her durumda sil
            return _diske_kaydet(veri, _rapor_dosya_adi(pdf_gen, id_list))

        return FileResponse(
            path=pdf_path,
            media_type='application/pdf',
            filename=_rapor_dosya_adi(pdf_gen, id_list),
            background=BackgroundTask(_safe_unlink, pdf_path),  # P1 audit: gonderim sonrasi PII PDF'i sil
        )
    except Exception as e:
        raise _failed_export(e, "PDF")


#: D2.16: CSV dışa aktarmasının geçmiş SAYFA boyu (tavan DEĞİL — sayfalar sonuna kadar okunur).
_CSV_SAYFA = 5000


#: D2-3.3: okuma sırasında geri yükleme oldu/sürüyor — dosya verilmez.
def _csv_geri_yukleme_suruyor() -> str:
    return ceviri.t("gecmis.hata.geriYukleme")


def _geri_yukleme_nesli(db) -> int:
    """D2-3.3: api_server `_ice_aktar`ın tedavi DB nesnesine yazdığı sayaç (yalnız örnek sözlüğünden — sahte/Mock DB'de 0)."""
    n = getattr(db, "__dict__", {}).get("_geri_yukleme_nesli", 0)
    return n if isinstance(n, int) else 0


@router.get("/export_csv")
def export_csv(
    session_ids: str = Query(
        "",
        description="Opsiyonel: virgülle ayrılmış id listesiyle SINIRLA (aktif operatör-kapsam/arama). Boş = tümü (geriye uyumlu).",
    ),
    kaydet: int = Query(0, description="1 = masaüstüne yaz + JSON yol döndür (bkz. export_pdf)."),
    db=Depends(get_db),
    request: Request = None,
):
    """Seans geçmişini CSV indir. session_ids verilirse YALNIZ o kayıtlar (ekranda görünen
    operatör-kapsam+arama) döner → 'Benim Seanslarım' seçiliyken tüm-klinik PII dökümü olmaz (KVKK)."""
    # ⚠️ O-A3.7 (2-B incelemesi) · S-D.1 [ÖNERİLEN UYGULANDI, Y123]: kimlik LİSTESİZ ("Tümünü") istek kliniğin TÜM seans geçmişini
    # (hasta adı, notlar) verir → kayıtlı operatörlü klinikte KİMLİK ister (jetonsuz 428; Y103 "kimse seçili değilse kayıt
    # gösterilmez" ilkesinin dışa aktarma yüzü). Kimlikli hekim tümünü alır (rol modeli yok — A-28); operatörsüz klinik (Kural 2)
    # ve kimlik listeli istek DEĞİŞMEZ. Kapı: backend/server/tests/test_csv_no_id_list_needs_id_in_registered_clinic_OA37.py
    if not session_ids.strip() and request is not None:
        from pemf_backend.security.auth import cozumlenmis_operator, kayitli_operator_var, kimliksiz_ret

        if kayitli_operator_var() and not cozumlenmis_operator(request):
            raise kimliksiz_ret(ceviri.t("gecmis.kimlik.disaAktar"))
    try:
        # DENETIM P3: session_ids SQL'e HIC girmiyordu → birkac seans istense bile 10.000 satir
        # 11 LEFT JOIN ile belleğe cekilip Python'da filtreleniyordu. Filtre artik SQL'de.
        _sid = session_ids.strip()
        _idset = None
        if _sid:
            try:
                _idset = parse_row_ids(_sid)
            except ValueError:
                return Response(
                    content=ceviri.t("gecmis.hata.gecersizSessionIds"), media_type="text/plain", status_code=400
                )
        # ⚠️ D2.16 (B-3.24): geçmiş anahtar kümesi (keyset, `before_id`) SAYFALARIYLA sonuna kadar okunur — sınır YOK. Eskiden
        # tek sorgu `limit=10000` ile kırpıyordu: yoğun klinikte "Tümünü dışa aktar" CSV'sinde EN ESKİ tıbbi kayıtlar işaretsiz
        # düşüyordu (ölçüldü: 10.001 seansta 10.000 satır). Kapı: backend/server/tests/test_csv_all_export_not_cut_D216.py
        # ⚠️ D2-3.3 (2-D incelemesi): sayfalar TEK anlık görüntü değil — okuma sürerken geri yükleme (REPLACE_ALL) başlar/biterse
        # dosya iki durumun karışımı ya da eski geçmişin ilk sayfası olur (AUTOINCREMENT: yeni kimlikler büyük → sonraki sayfa boş).
        # Nesil sayacı (`_ice_aktar`; tek = sürüyor) değiştiyse dosya VERİLMEZ, 409. Kapı: backend/server/tests/test_csv_all_no_cut_file_on_restore_across_pages_D233.py
        _nesil = _geri_yukleme_nesli(db)
        if _nesil % 2:
            return JSONResponse(status_code=409, content={"detail": _csv_geri_yukleme_suruyor()})
        sessions = []
        _once = None
        # SG.G1: "Tümünü dışa aktar" da ekrandaki listeyle AYNI profil kümesi (başlıksız eski istemci süzgeçsiz).
        from pemf_backend.database.profile import ARASTIRMA, EV_SAHIBI, istek_profili

        _profil = istek_profili(request) if request is not None else None
        while True:
            _sayfa = db.get_session_history(
                limit=_CSV_SAYFA, internal_full=True, session_ids=_idset, before_id=_once, profil=_profil
            )  # Audit P2: tam-export, 500'e kırpma
            sessions.extend(_sayfa)
            if len(_sayfa) < _CSV_SAYFA:
                break
            _once = _sayfa[-1]["id"]
        # T-d (Tezgâh-2 #9): seansın KOMUT edilen duty'si (bobin koşularından, toplu) — nesil denetiminden ÖNCE okunur (aynı anlık görüntü).
        _dutyler = db.get_session_duty_ozeti([s.get("id") for s in sessions]) if sessions else {}
        if _geri_yukleme_nesli(db) != _nesil:
            logger.warning("CSV disa aktarma: okuma sirasinda geri yukleme oldu — tutarsiz dosya VERILMEDI (409).")
            return JSONResponse(status_code=409, content={"detail": _csv_geri_yukleme_suruyor()})
        if not sessions:
            # ⚠️ ESKIDEN BU DA "indirilen dosya" oluyordu: istemci 200'ü başarı sayıp içinde
            # "Veri bulunamadi" yazan bir `PEMF_Gecmis.csv` kaydediyordu. Operatör dosyayı
            # açana kadar kayıt olmadığını anlamıyordu.
            if _masaustune_yazilir_mi(kaydet, request):
                return {"status": "bos", "mesaj": ceviri.t("gecmis.csv.kayitYok")}
            return Response(content=ceviri.t("gecmis.csv.veriYok"), media_type="text/plain")

        output = io.StringIO()
        writer = export_format.CsvWriter(output)  # BG10: TR'de ";" ayraç + ondalık virgül
        _csv_safe = export_format.csv_safe
        # BG62 / BG43: araştırmada "Örnek", hayvan sahibinde "Hayvan" (başlıksız eski istemci "Hasta")
        _ad_basligi = {
            ARASTIRMA: ceviri.t("gecmis.csv.hastaOrnek"),
            EV_SAHIBI: ceviri.t("gecmis.csv.hastaHayvan"),
        }.get(_profil, ceviri.t("gecmis.csv.hasta"))

        # Headers
        headers = [
            "ID",
            _ad_basligi,
            ceviri.t("gecmis.csv.hedef"),
            ceviri.t("gecmis.csv.mod"),
            ceviri.t("gecmis.csv.sure"),
            ceviri.t("gecmis.csv.frekans"),
            ceviri.t("gecmis.csv.ayarlanan"),
            ceviri.t("gecmis.csv.tarih"),
            ceviri.t("gecmis.csv.baslangic"),
            ceviri.t("gecmis.csv.durum"),
            ceviri.t("gecmis.csv.notlar"),
            # ⚠️ T-d (Tezgâh-2 #9): SONA eklendi (ilk 11 sütunun sırası ve başlığı DEĞİŞMEZ — eski okuyucu kırılmaz). "Ayarlanan(mT)"
            # operatörün yazdığı REÇETEDİR (cihaza gitmez; elle seansta boş); bobinleri süren parametre duty'dir ve dosyada YOKTU →
            # tezgâhta seansın %50'si "Ayarlanan(mT) = 50" sanıldı. Değer bobin koşularından (komut edilen; birden çoksa "25.0/50.0").
            ceviri.t("gecmis.csv.duty"),
            # KA KP13 (istem 112): AI Pro sürüş amacı (odaklı / hedefte en yüksek alan) — SONA (eski sütun sırası değişmez); AI Pro dışı boş.
            ceviri.t("pdf.seans.surusAmaci"),
        ]
        writer.writerow(headers)

        # ⚠️ SAHİP BİLDİRİMİ (2026-09-12): "bu csv de tamamlandı yazmalı ingilizce yazıyor
        # completed onu düzelt." Operatör ekranda "Tamamlandı", Excel'de "completed"
        # görüyordu — aynı kaydın iki farklı dili. Durum sütunu artık `durum_etiketi()`
        # ile çevrilir (arayüzle AYNI sözlük; bkz. session/session_status.py).
        # ⚠️ DB'deki ham değer DEĞİŞMEZ — çeviri yalnız bu dışa-aktarım sınırındadır.
        for s in sessions:
            writer.writerow(
                [
                    s.get("id", ""),
                    _csv_safe(removed_value.name_text(s.get("patient_name", ""))),
                    _csv_safe(hedef_etiketi(s.get("target_condition", ""))),
                    _csv_safe(mod_etiketi(s.get("treatment_mode", ""))),
                    _sure_hucresi(s),
                    writer.number(
                        bobin_ayarlari.satir_frekansi(s)
                    ),  # DT-K2: bobin ayarlı seansta karta giden frekans aralığı
                    s.get("intensity_mt", ""),
                    s.get("session_date", ""),
                    s.get("start_time", ""),
                    _csv_safe(
                        durum_etiketi(s.get("session_status", ""), s.get("durdurma_nedeni"), s.get("kapanis_nedeni"))
                    ),  # YS2 a · KP14
                    _csv_safe(removed_value.note_text(s.get("patient_notes", ""))),
                    writer.number(_dutyler.get(s.get("id"), "")),
                    surus_amaci_etiketi(s.get("odak_amac")),
                ]
            )

        csv_data = output.getvalue()
        output.close()

        # Excel (özellikle Türkçe Windows) BOM'suz UTF-8'i sistem codepage'i (Windows-1254)
        # sanıp Türkçe karakterleri bozuyor. utf-8-sig ile BOM ekleyip charset belirtiyoruz.
        csv_bytes = csv_data.encode("utf-8-sig")
        _ad = export_format.file_name("gecmis", "csv", names=[s.get("patient_name") for s in sessions])  # BG21

        if _masaustune_yazilir_mi(kaydet, request):
            return _diske_kaydet(csv_bytes, _ad)

        return Response(
            content=csv_bytes,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": export_format.content_disposition(_ad)},
        )
    except Exception as e:
        raise _failed_export(e, "CSV")


@router.get("/export_patient_pdf")
def export_patient_pdf(
    patient_name: str,
    kurum: str = "",
    patient_uuid: str | None = Query(None, min_length=1, max_length=200, description="Hastanın kimliği"),
    pdf_gen=Depends(get_pdf_gen),
    request: Request = None,
):
    """Belirli bir hasta için genel PDF raporu oluşturup indir.

    `patient_uuid` verilirse hasta kimliğiyle bulunur ve belgedeki ad defterdeki addır. Verilmezse adla bulunur; ad birden çok hastanınsa
    karışık rapor yerine 409 ve nedeni döner."""
    try:
        patient = {}
        if patient_uuid is not None:
            patient = {"patient_uuid": patient_uuid}
            patient_name = patient_identity.registered_name(patient_uuid) or patient_name
        tmp_dir = _app_data_dir / "temp_reports"
        tmp_dir.mkdir(exist_ok=True)
        out_path = str(tmp_dir / f"patient_report_{int(time.time() * 1000)}.pdf")

        pdf_path = pdf_gen.generate_patient_report(
            patient_name=patient_name, output_path=out_path, **patient, **rapor_kurum_alani(kurum, request)
        )

        return FileResponse(
            path=pdf_path,
            media_type='application/pdf',
            filename=export_format.file_name("rapor", "pdf", names=[patient_name]),  # BG21
            background=BackgroundTask(_safe_unlink, pdf_path),  # P1 audit: gonderim sonrasi PII PDF'i sil
        )
    except Exception as e:
        raise _failed_export(e, "patient_pdf")


def _seans_sahipligi(request: Request, db, kimlikler: list, olay: str, scope: str) -> dict:
    """⚠️ D2.72 (B-6.26 · Y92): seans (tıbbi kayıt) silme yalnız KENDİ kaydına; kimlik jetondan; operatörsüz klinik
    kısıtsız (Kural 2). Kural tek yerde: security/delete_auth.py. Kapı: backend/server/tests/test_delete_owner_from_token_D272_Y92.py.
    Denetlenen `{kimlik: sahip}` sözlüğünü döner (B2-1.3: DELETE yalnız bunlara)."""
    from pemf_backend.security.delete_auth import sahiplik_kapisi

    sahipler = db.seans_sahipleri(kimlikler)
    sahiplik_kapisi(request, sahipler, olay=olay, scope=scope)
    return sahipler


def _suruyor_detay() -> str:
    return ceviri.t("gecmis.hata.seansSuruyor")


def _suren_seans_reddi(request: Request, kimlikler, olay: str, scope: str) -> None:
    """⚠️ B2-1.5: SÜREN seansın satırı silinirse tedavi donanımda sürer ama doz satırları ebeveynsiz yazılır, ACİL DURDUR
    olayı FK'dan YAZILAMAZ (ölçüldü) → 409, hiçbir şey silinmez. ⚠️ Ö.4-Y8: `_session_lock` ALINMAZ (ACİL DURDUR beklemez;
    `dict.get` atomik). Kapı: backend/server/tests/test_live_session_record_no_delete_B2_1_5.py"""
    try:
        from pemf_backend.api import api_server as _api

        _s = _api._active_session
        aktif = _s.get("db_session_id") if _s.get("is_active") else None
    except Exception:
        aktif = None
    if aktif is None or int(aktif) not in {int(k) for k in kimlikler}:
        return
    from pemf_backend.security import audit_log as _iz

    _iz.kimlikli_yaz(request, olay, scope=scope, item_count=0, outcome="reddedildi", detail={"neden": "seans_suruyor"})
    raise HTTPException(status_code=409, detail=_suruyor_detay())


def _tekil_seans_sil(request: Request, db, session_id: int) -> dict:
    """İki tekil silme ucunun (`POST /delete`, `DELETE /{id}`) TEK gövdesi.

    ⚠️ D2.43 (B-2.7 · B-2.10): tedavi kaydının (uygulanan doz dahil) geri dönüşsüz silinmesi izsizdi ve olmayan seansı
    silmek 'success' dönüyordu → her silme `kimlikli_yaz` ile izlenir (kimlik sunucuda çözülür), olmayan seans 404
    (iz `bulunamadi`). Sıra: önce kimlik/sahiplik (D2.72 — kimliksize varlık bilgisi verilmez), sonra varlık.
    Kapı: backend/server/tests/test_session_delete_trail_404_D243.py.
    """
    from pemf_backend.security import audit_log as _iz
    from pemf_backend.security.delete_auth import sahiplik_kapisi, yok_hatasi

    scope = f"id={session_id}"
    sahipler = db.seans_sahipleri([session_id])
    sahiplik_kapisi(request, sahipler, olay="history.delete", scope=scope, tek=True)
    if not sahipler:
        _iz.kimlikli_yaz(request, "history.delete", scope=scope, item_count=0, outcome="bulunamadi")
        raise yok_hatasi(request, "gecmis.hata.seansYok")
    _suren_seans_reddi(request, [session_id], "history.delete", scope)
    # ⚠️ D2.17 (B-3.27): "bu hastanın acil durdurma kaydını ve dozunu kim sildi" — bağlı kayıtların SAYILARI silmeden
    # ÖNCE alınır ve ize girer (içerik değil). Özet okunamazsa silme KISITLANMAZ; iz bunu söyler.
    # Kapı: backend/server/tests/test_session_one_delete_in_trail_D217.py.
    try:
        ozet = db.seans_silme_ozeti(session_id)
    except Exception:
        logger.warning("Seans %s silme ozeti okunamadi — iz ozetsiz yaziliyor.", session_id, exc_info=True)
        ozet = {"ozet_okunamadi": True}
    try:
        db.delete_session(session_id)
    except Exception as e:
        logger.error(f"Error deleting session {session_id}: {e}")
        raise HTTPException(status_code=500, detail=ceviri.t("gecmis.hata.islemBasarisiz"))
    _iz.kimlikli_yaz(request, "history.delete", scope=scope, item_count=1, detail=ozet)
    return {"status": "success"}


@router.post("/delete", dependencies=[_DELETE_GATE])
def delete_session_compat(request: Request, payload: HistoryDeletePayload, db=Depends(get_db)):
    """Backward-compatible delete route used by the current Expo app."""
    return _tekil_seans_sil(request, db, payload.session_id)


class HistoryNotesPayload(BaseModel):
    session_id: BodyRowId
    notes: str = ""


@router.post("/delete_bulk", dependencies=[_DELETE_GATE])
def delete_sessions_bulk(request: Request, payload: HistoryBulkDeletePayload, db=Depends(get_db)):
    """SEÇİLİ seansları TEK İŞLEMDE siler (atomik).

    ⚠️ SAHİP BİLDİRİMİ (2026-09-12): "toplu sil seçeneği eksik seans geçmişi tabında
    kullanıcı tek tek silmek zorunda kalıyor."

    ⚠️ NEDEN SUNUCUDA TOPLU, NEDEN İSTEMCİDEN N KEZ /delete DEĞİL: N ayrı istek yarı yolda
    koparsa (ağ, kapanan pencere) operatör HANGİ kayıtların gittiğini bilemez. Geri alınamaz
    bir işlemde "kısmen oldu" en kötü sonuçtur — tek transaction ya hepsini siler ya hiçbirini.

    ⚠️ Denetim izi yazılır: seans silmek geri dönüşsüzdür ve toplu silme, tek-tek silmeden
    çok daha geniş bir eylemdir. Kayda seans ADI/PII girmez, yalnız sayı ve kimlikler.
    """
    if payload.confirm != "DELETE_SELECTED":
        raise HTTPException(
            status_code=400,
            detail=ceviri.t("hasta.hata.topluSilmeOnaySecili"),
        )
    istenen = sorted({int(x) for x in (payload.session_ids or [])})
    if not istenen:
        raise HTTPException(status_code=400, detail=ceviri.t("gecmis.hata.silinecekSecilmedi"))
    denetlenen = _seans_sahipligi(request, db, istenen, "history.delete_bulk", f"{len(istenen)} seans")
    _suren_seans_reddi(request, istenen, "history.delete_bulk", f"{len(istenen)} seans")
    # ⚠️ O-B.7 (D2.17'nin toplu ikizi): silinecek seansların bağlı kayıt SAYILARI (olay, ACİL DURDUR, doz = bobin koşusu, sensör)
    # silmeden ÖNCE ve YALNIZ silinecek (sahipliği denetlenmiş) kimliklerle alınıp ize girer — içerik değil. Özet okunamazsa silme
    # KISITLANMAZ; iz bunu söyler. Kapı: backend/server/tests/test_session_bulk_delete_in_trail_OB7.py
    _silinecek = sorted(set(istenen) & set(denetlenen))
    try:
        ozet = db.seans_silme_ozeti_toplu(_silinecek)
    except Exception:
        logger.warning("Toplu silme ozeti okunamadi — iz ozetsiz yaziliyor.", exc_info=True)
        ozet = {"ozet_okunamadi": True}
    try:
        silinen = db.delete_sessions_bulk(istenen, yalniz=set(denetlenen))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Toplu seans silme hatasi: {e}")
        raise HTTPException(status_code=500, detail=ceviri.t("gecmis.hata.islemBasarisiz"))
    try:
        from pemf_backend.security import audit_log as _iz

        _iz.kimlikli_yaz(
            request,
            "history.delete_bulk",
            scope=f"{len(istenen)} seans",
            item_count=silinen,
            outcome="ok" if silinen else "bulunamadi",
            detail=ozet,
        )
    except Exception:  # pragma: no cover — SAVUNMA: audit_log.kimlikli_yaz hatayı içeride yakalar
        logger.debug("Toplu silme denetim izi yazilamadi (non-fatal).", exc_info=True)
    # ⚠️ `istenen` ile `silinen` AYRI raporlanır: operatör bir başkasının aynı anda sildiği
    # kayıtları seçmiş olabilir. "5 sildim" demek yerine gerçeği söyle.
    return {"status": "success", "istenen": len(istenen), "silinen": silinen}


@router.post("/update_notes")
def update_notes(request: Request, payload: HistoryNotesPayload, db=Depends(get_db)):
    """Bir seansın notlarını günceller (Expo Geçmiş ekranı). /{session_id}'den ÖNCE tanımlı."""
    # ⚠️ Y107 (S-B.4 · O-B.9): kayıtlı operatörlü klinikte seans notu (tıbbi kayıt) KİMLİK ister — kimliksiz (jetonsuz LAN, kilit
    # sonrası eski jeton) 428, not değişmez, deneme izde `reddedildi`. Kimlikli HER hekim düzenler (klinik içi paylaşım; sahiplik
    # sorulmaz), iz düzenleyenin adına. Operatörsüz klinik (Kural 2) değişmez; kimlik DB'si okunamıyorsa Y113 iletisi.
    # Kapı: backend/server/tests/test_session_note_needs_id_Y107.py
    from pemf_backend.security import audit_log as _iz
    from pemf_backend.security.auth import cozumlenmis_operator, kayitli_operator_var, kimliksiz_ret

    if kayitli_operator_var() and not cozumlenmis_operator(request):  # beyan YOK → yalnız jeton
        _iz.kimlikli_yaz(request, "history.notes", scope=f"id={payload.session_id}", item_count=0, outcome="reddedildi")
        raise kimliksiz_ret(ceviri.t("gecmis.kimlik.notDuzenle"))
    try:
        yazildi = db.update_session_notes(payload.session_id, payload.notes)
    except Exception as e:
        logger.error(f"Error updating notes for session {payload.session_id}: {e}")
        raise HTTPException(status_code=500, detail=ceviri.t("gecmis.hata.islemBasarisiz"))
    if not yazildi:  # olmayan seansa «kaydedildi» denmez
        _iz.kimlikli_yaz(request, "history.notes", scope=f"id={payload.session_id}", item_count=0, outcome="bulunamadi")
        raise HTTPException(status_code=404, detail=ceviri.t("seans.hata.kayitYok"))
    # ⚠️ D2.43 (B-2.10): tıbbi kaydın değişmesi izlenir — kim, hangi seans. İÇERİK YAZILMAZ: not METNİ ize girmez
    # (denetim izi verinin ikinci kopyası olamaz), yalnız notun var olup olmadığı.
    _iz.kimlikli_yaz(
        request,
        "history.notes",
        scope=f"id={payload.session_id}",
        item_count=1,
        detail={"not_var": bool((payload.notes or "").strip())},
    )
    return {"status": "success"}


def _epoch_to_hms(epoch):
    """Wall-clock epoch -> 'HH:MM:SS'. None/gecersizde bos string."""
    if epoch is None:
        return ""
    try:
        return datetime.fromtimestamp(float(epoch)).strftime("%H:%M:%S")
    except (ValueError, OSError, OverflowError, TypeError):
        return ""


# ── Y308 (sahip 19-11): KABİN SENSÖRÜ (MLX) KONUMU — İSTEĞE BAĞLI, seans SONRASI giriş / düzeltme (canlı: /api/session/sensor_konumu)
def _sensor_konumu_kimlik(request: Request, session_id: int):
    """Y107 deseni: kayıtlı operatörlü klinikte seans kaydını değiştiren uç KİMLİK ister (kimliksiz → 428, iz `reddedildi`)."""
    from pemf_backend.security import audit_log as _iz
    from pemf_backend.security.auth import cozumlenmis_operator, kayitli_operator_var, kimliksiz_ret

    if kayitli_operator_var() and not cozumlenmis_operator(request):
        _iz.kimlikli_yaz(request, "history.sensorKonumu", scope=f"id={session_id}", item_count=0, outcome="reddedildi")
        raise kimliksiz_ret(ceviri.t("gecmis.kimlik.sensorKonumu"))


def _sensor_konumu_girdi(db, session_id: int, govde: SensorKonumuGovde):
    """Gövde → DB alanları + zaman (seans aralığında); seans yoksa 404, geçersizse 422."""
    from pemf_backend.cabin import sensor_pos as sk

    raw = db.get_session_details(session_id)
    if not raw:
        raise HTTPException(status_code=404, detail=ceviri.t("gecmis.sensorKonumu.bulunamadi"))
    try:
        alan = sk.dogrula(govde)
    except ValueError:
        raise HTTPException(status_code=422, detail=ceviri.t("gecmis.sensorKonumu.gecersiz")) from None
    zaman = govde.zamanEpoch if govde.zamanEpoch is not None else raw.get("started_epoch")
    if (
        not isinstance(zaman, (int, float))
        or not math.isfinite(float(zaman))
        or not sk.zaman_seansta_mi(float(zaman), raw.get("started_epoch"), raw.get("ended_epoch"))
    ):
        raise HTTPException(status_code=422, detail=ceviri.t("gecmis.sensorKonumu.zamanDisi"))
    return alan, float(zaman)


@router.post("/{session_id}/sensor_konumu")
def sensor_konumu_ekle(session_id: RowId, request: Request, govde: SensorKonumuGovde, db=Depends(get_db)):
    """Seans bittikten sonra konum girişi (başlangıç saati seçilerek). Yalnız JSON gövde (D5)."""
    from pemf_backend.security import audit_log as _iz

    _sensor_konumu_kimlik(request, session_id)
    alan, zaman = _sensor_konumu_girdi(db, session_id, govde)
    kimlik = db.sensor_konumu_ekle(session_id, zaman, **alan)
    _iz.kimlikli_yaz(request, "history.sensorKonumu", scope=f"id={session_id}", item_count=1, detail={"islem": "ekle"})
    return {"status": "success", "id": kimlik}


@router.put("/{session_id}/sensor_konumu/{kayit_id}")
def sensor_konumu_guncelle(
    session_id: RowId, kayit_id: RowId, request: Request, govde: SensorKonumuGovde, db=Depends(get_db)
):
    from pemf_backend.security import audit_log as _iz

    _sensor_konumu_kimlik(request, session_id)
    alan, zaman = _sensor_konumu_girdi(db, session_id, govde)
    if not db.sensor_konumu_guncelle(kayit_id, session_id, zaman, **alan):
        raise HTTPException(status_code=404, detail=ceviri.t("gecmis.sensorKonumu.bulunamadi"))
    _iz.kimlikli_yaz(
        request, "history.sensorKonumu", scope=f"id={session_id}", item_count=1, detail={"islem": "duzelt"}
    )
    return {"status": "success"}


@router.delete("/{session_id}/sensor_konumu/{kayit_id}")
def sensor_konumu_sil(session_id: RowId, kayit_id: RowId, request: Request, db=Depends(get_db)):
    from pemf_backend.security import audit_log as _iz

    _sensor_konumu_kimlik(request, session_id)
    if not db.sensor_konumu_sil(kayit_id, session_id):
        raise HTTPException(status_code=404, detail=ceviri.t("gecmis.sensorKonumu.bulunamadi"))
    _iz.kimlikli_yaz(request, "history.sensorKonumu", scope=f"id={session_id}", item_count=1, detail={"islem": "sil"})
    return {"status": "success"}


@router.get("/{session_id}/details")
def get_session_full_details(session_id: RowId, db=Depends(get_db)):
    """Asama-3: Bir seansin tam rapor sozlesmesi (seans + bobin calismalari +
    her run'in sensor ozeti + grafik icin sensor ornekleri)."""
    try:
        raw = db.get_session_details(session_id)
        if not raw:
            raise HTTPException(status_code=404, detail=ceviri.t("gecmis.hata.seansYok"))

        _bas, _bit = raw.get("started_epoch"), raw.get("ended_epoch")
        session = {
            "id": raw.get("id"),
            "session_date": raw.get("session_date"),
            "start_time": raw.get("start_time"),
            "end_time": raw.get("end_time"),
            "duration_minutes": raw.get("duration_minutes"),
            "started_epoch": _bas,
            "ended_epoch": _bit,
            "treatment_mode": raw.get("treatment_mode"),
            "target_condition": raw.get("target_condition"),
            "operator_name": raw.get("operator_name"),
            "patient_name": raw.get("patient_name"),
            "patient_notes": raw.get("patient_notes"),
            "session_status": raw.get("session_status"),
            # YS2 a (B1): AI Pro durdurma nedeni (plaka kaydı / plaka doğrulanamadı / hedef kaybı) — kod; gösterim istemcide.
            "durdurma_nedeni": ((raw.get("parameters") or {}).get("durdurma_nedeni") or {}).get("value"),
            # KA KP13 (istem 112): AI Pro sürüş amacı KODU (odakli / en_yuksek; eski / AI Pro dışı kayıtta None) — gösterim istemcide.
            "odak_amac": ((raw.get("parameters") or {}).get("odak_amac") or {}).get("value"),
            # KA KP14 (istem 112): durdurmadan sonra seansı operatör kapattıysa "operator" (zincir "plaka kaydı → operatör durdurdu").
            "kapanis_nedeni": ((raw.get("parameters") or {}).get("kapanis_nedeni") or {}).get("value"),
            # BG60 · Y776: AI Pro'da bobinlerin sürdüğü süre (sn); eski / AI Pro dışı kayıtta None (geçmiş listesiyle aynı alan).
            "surus_sn": surus_saniyesi(raw.get("parameters")),
            # GK6 YENİ-C2: başlangıç / bitiş damgasının farkı (sn), geçmiş listesiyle aynı alan; damgasız eski kayıtta None.
            "damga_sn": None if None in (_bas, _bit) else _bit - _bas,
        }
        # KT1b (istem 89 · Y402): Kontrol'ün hangi Başlat'ı + bobin başına PLANLANAN ayar ve aralıkları (PDF ile aynı kaynak).
        # Eski / Otomatik / AI Pro kaydında üçü de None — ekran satırı çizmez, kayıt bozulmadan okunur.
        _bobin_ayarlari = bobin_ayarlari.oku(raw.get("parameters"))
        session["baslatma_turu"] = bobin_ayarlari.baslatma_turu(raw.get("parameters"))
        session["bobin_ayarlari"] = _bobin_ayarlari
        session["bobin_ayar_araligi"] = bobin_ayarlari.araliklar(_bobin_ayarlari)

        summaries = db.get_run_summaries(session_id)
        runs = db.get_session_coil_runs(session_id)
        # CH4 · Y154: akım sensörü KAPALIYKEN eski kayıtlardaki akım (TD5 öncesi yüzen girişten SAHTE olabilir) VERİLMEZ; veri SİLİNMEZ.
        _akim = akim_olcumu_acik()
        coil_runs = []
        for r in runs:
            coil_runs.append(
                {
                    "coil_id": r.get("coil_id"),
                    "hw_type": r.get("hw_type"),
                    "started_epoch": r.get("started_epoch"),
                    "ended_epoch": r.get("ended_epoch"),
                    "duration_seconds": r.get("duration_seconds"),
                    "frequency_hz": r.get("frequency_hz"),
                    "duty_percent": r.get("duty_percent"),
                    "phase": r.get("phase"),
                    "intensity_mt": r.get("intensity_mt"),
                    "summary": _alan_notlu_ozet(_akimsiz_ozet(summaries.get(r.get("id")), _akim)),
                }
            )

        sensor_samples = []
        for s in db.get_sensor_samples(session_id):
            sensor_samples.append(
                {
                    "coil_id": s.get("coil_id"),
                    "sample_ts": s.get("sample_ts"),
                    "temperature_c": s.get("temperature_c"),
                    "ambient_temp_c": s.get("ambient_temp_c"),
                    "current_a": s.get("current_a") if _akim else None,
                    "magnetic_field_mt": s.get("magnetic_field_mt"),
                    # CH3 · Y152: bu dakikanın alanı ÷5 düzeltildi mi (grafik / rapor notu).
                    "alan_duzeltildi": mt_fix.duzeltildi_mi(s.get("alan_duzeltme")),
                    "coil_run_id": s.get("coil_run_id"),
                    "sample_count": s.get("sample_count"),
                }
            )
        # CH3 · Y152: seansın herhangi bir ölçülen alanı düzeltildiyse seans düzeyinde TEK not (ekran / rapor üstünde).
        _duzeltildi = any(s["alan_duzeltildi"] for s in sensor_samples) or any(
            (k.get("summary") or {}).get("alan_notu") for k in coil_runs
        )
        session["alan_notu"] = mt_fix.alan_notu_metni() if _duzeltildi else ""

        yanit = {
            "session": session,
            "coil_runs": coil_runs,
            "sensor_samples": sensor_samples,
        }
        # Y308: kabin sensörü konum girişleri VARSA girişler + dilimler (konum, süre, ort / tepe mT, model tahmini, fark %); yoksa
        # yanıt bugünküyle BİREBİR (anahtar eklenmez).
        konumlar = db.sensor_konumlari(session_id) if hasattr(db, "sensor_konumlari") else []
        if konumlar:
            from pemf_backend.cabin import sensor_pos as sk

            yanit["sensor_konumlari"] = konumlar
            yanit["konum_dilimleri"] = sk.dilimler(
                konumlar,
                raw.get("started_epoch"),
                raw.get("ended_epoch"),
                sensor_samples,
                runs,
                surus_kipi=sk.seans_surus_kipi(raw.get("parameters")),  # TY2d: tek yönlü seans → tek yönlü model
            )
        return _json_sonlu(yanit)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching session details {session_id}: {e}")
        raise HTTPException(status_code=500, detail=ceviri.t("gecmis.hata.islemBasarisiz"))


def _klasoru_ac(request: Request, cozucu, acilamadi) -> dict:
    """Y331 / Y342 ortak: yerel belge klasörünü bu bilgisayarın dosya gezgininde açar (arayüz eylemi, masaüstü uygulaması). YALNIZ
    cihazın kendi ekranından (`_masaustune_yazilir_mi` — LAN / uzak istemci sunucuda pencere AÇTIRAMAZ): uzak istek yalnız yolu alır.
    `acilamadi(yol)` → eylem söyleyen 500 iletisi (çeviri anahtarı çağıranda SABİT — K-3 dinamik çağrı yok). İçerik türü kapısı
    (JSON zorunlu, 415) ROTA gövdesinde kalır — D5 basit-POST envanteri rota gövdesini ölçer."""
    dizin, _ = cozucu()
    if not _masaustune_yazilir_mi(1, request):
        return {"status": "uzak", "yol": str(dizin)}
    try:
        os.startfile(str(dizin))  # noqa: S606 — yerel kullanıcının kendi eylemi; Gezgin
    except Exception as e:
        logger.warning("Klasor acilamadi (%s): %s", dizin, e)
        raise HTTPException(status_code=500, detail=acilamadi(str(dizin))) from None
    return {"status": "success", "yol": str(dizin)}


@router.post("/seans_csv_klasoru/ac")
def seans_csv_klasorunu_ac(request: Request):
    """Y331: Seans CSV klasörünü açar (`_klasoru_ac`)."""
    # D5 · 1-C §9 #14 (Sıfırla emsali): basit (ön-uçuşsuz) POST kabul EDİLMEZ — başka bir sayfa cihazın tarayıcısından Gezgin açtıramaz.
    if (request.headers.get("content-type") or "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(status_code=415, detail=ceviri.t("gecmis.csvKlasoru.json"))
    from pemf_backend.session import session_field_log as seans_alan_kaydi

    return _klasoru_ac(
        request, seans_alan_kaydi.seans_csv_dizini, lambda yol: ceviri.t("gecmis.csvKlasoru.acilamadi", yol=yol)
    )


@router.post("/raporlar_klasoru/ac")
def raporlar_klasorunu_ac(request: Request):
    """Y342: İndir düğmelerinin yazdığı Raporlar klasörünü açar (`_klasoru_ac`)."""
    # D5 · 1-C §9 #14 (Sıfırla emsali): basit (ön-uçuşsuz) POST kabul EDİLMEZ — başka bir sayfa cihazın tarayıcısından Gezgin açtıramaz.
    if (request.headers.get("content-type") or "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(status_code=415, detail=ceviri.t("gecmis.csvKlasoru.json"))
    from pemf_backend.session import session_field_log as seans_alan_kaydi

    return _klasoru_ac(
        request, seans_alan_kaydi.raporlar_dizini, lambda yol: ceviri.t("gecmis.raporKlasoru.acilamadi", yol=yol)
    )


@router.post("/csv_kaydet")
def sonuc_csv_kaydet(request: Request, payload: SonucCsvPayload):
    """2.4.5 #25: ekranın ürettiği sonuç tablosunu İndir'in öteki dosyaları gibi Raporlar klasörüne yazar (`_diske_kaydet`, Y342).
    YALNIZ cihazın kendi ekranından: ağdaki istemci bu bilgisayara dosya yazdıramaz, "uzak" yanıtıyla dosyayı kendisi indirir. Basit
    (ön-uçuşsuz) POST'u gövde modeli reddeder (422) — başka bir sayfa cihazın tarayıcısından dosya yazdıramaz.
    Kapı: backend/server/tests/test_result_csv_to_reports_folder_S245_25.py"""
    if not _masaustune_yazilir_mi(1, request):
        return {"status": "uzak"}
    ad = re.split(r"[\\/]", payload.ad)[-1].removesuffix(".csv") + ".csv"
    try:
        return _diske_kaydet(payload.metin.encode("utf-8-sig"), ad)
    except OSError as e:
        logger.error("Sonuc tablosu yazilamadi: %s", e)
        raise http_error(e, ceviri.t("gecmis.hata.csvKaydedilemedi")) from None


@router.post("/pemf_vet_klasoru/ac")
def pemf_vet_klasorunu_ac(request: Request):
    """DS-08 (K-d43): Raporlar ile Seans CSV'nin üst klasörünü açar — arayüzde tek "Klasörü aç" (`_klasoru_ac`)."""
    # D5 · 1-C §9 #14 (Sıfırla emsali): basit (ön-uçuşsuz) POST kabul EDİLMEZ — başka bir sayfa cihazın tarayıcısından Gezgin açtıramaz.
    if (request.headers.get("content-type") or "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(status_code=415, detail=ceviri.t("gecmis.csvKlasoru.json"))
    from pemf_backend.session import session_field_log as seans_alan_kaydi

    return _klasoru_ac(
        request, seans_alan_kaydi.pemf_vet_dizini, lambda yol: ceviri.t("gecmis.pemfVetKlasoru.acilamadi", yol=yol)
    )


@router.get("/{session_id}/coil_runs.csv")
def export_coil_runs_csv(
    session_id: RowId,
    kaydet: int = Query(0, description="1 = masaüstüne yaz + JSON yol döndür (bkz. export_csv)."),
    db=Depends(get_db),
    request: Request = None,
):
    """Asama-3: Bir seansin bobin calismalarini CSV olarak indir.

    YS2 b (B6, YG0 25-11): Seans Detayı'ndaki "Bu seansın CSV'si" düğmesi bu uca gider. Masaüstü uygulaması (WebView2) dosyayı
    ancak backend diske yazarsa alır (`downloadFileWithAuth` `kaydet=1`) — geçmiş CSV'siyle AYNI kural: yalnız cihazın kendi
    ekranından (`_masaustune_yazilir_mi`), LAN / uzak istek dosyayı yanıtta alır."""
    try:
        runs = db.get_session_coil_runs(session_id)
        if not runs and session_id not in db.seans_sahipleri([session_id]):  # olmayan seansa boş dosya inmez
            raise HTTPException(status_code=404, detail=ceviri.t("gecmis.hata.seansYok"))
        summaries = db.get_run_summaries(session_id)

        output = io.StringIO()
        writer = export_format.CsvWriter(output)  # BG10

        headers = [
            ceviri.t("gecmis.csv.bobin"),
            ceviri.t("gecmis.csv.donanim"),
            ceviri.t("gecmis.csv.baslangic"),
            ceviri.t("gecmis.csv.bitis"),
            ceviri.t("gecmis.csv.sureSn"),
            ceviri.t("gecmis.csv.frekans"),
            ceviri.t("gecmis.csv.duty"),
            ceviri.t("gecmis.csv.faz"),
            ceviri.t("gecmis.csv.ayarlanan"),
            ceviri.t("gecmis.csv.ortSicaklik"),
            ceviri.t("gecmis.csv.maksSicaklik"),
            ceviri.t("gecmis.csv.ortAkim"),
            ceviri.t("gecmis.csv.ortAlan"),
            ceviri.t("gecmis.csv.ornek"),
            # CH3 · Y152: SONA eklendi (mevcut sütun sırası değişmez) — ÷5 düzeltilmiş koşunun notu.
            ceviri.t("gecmis.csv.alanNotu"),
        ]
        writer.writerow(headers)

        _akim = akim_olcumu_acik()
        _kabin = []  # Y306 (madde 6): kabin sensörü (MLX) kanalının koşuları — alan AYRI satırda
        for r in runs:
            # CH4 · Y154: akım sensörü KAPALIYKEN "Ort.Akim(A)" sütunu BOŞ (sütun sırası — dışa aktarım biçimi — değişmez).
            summ = _akimsiz_ozet(summaries.get(r.get("id")) or {}, _akim)
            if kabin_sensoru_kanali_mi(r.get("coil_id")):
                _kabin.append((r, dict(summ)))
                summ = {**summ, "field_avg": "", "alan_duzeltme": None}
            writer.writerow(
                [
                    r.get("coil_id", ""),
                    r.get("hw_type", ""),
                    _epoch_to_hms(r.get("started_epoch")),
                    _epoch_to_hms(r.get("ended_epoch")),
                    _saniye_hucresi(r.get("duration_seconds")),
                    r.get("frequency_hz", ""),
                    r.get("duty_percent", ""),
                    r.get("phase", ""),
                    r.get("intensity_mt", ""),
                    summ.get("temp_avg", ""),
                    summ.get("temp_max", ""),
                    summ.get("current_avg", ""),
                    summ.get("field_avg", ""),
                    summ.get("sample_count", ""),
                    mt_fix.alan_notu(summ.get("alan_duzeltme")),
                ]
            )
        # Y306 (madde 6): MLX bir bobinin değil KABİNİN sensörü → bobin satırlarından AYRI satır (süre ağırlıklı ortalama, ÷5 notu).
        _kabin_alan = [(r, s) for r, s in _kabin if isinstance(s.get("field_avg"), (int, float))]
        if _kabin_alan:
            _w = [float(r.get("duration_seconds") or 0) or 1.0 for r, _ in _kabin_alan]
            _ort = sum(float(s["field_avg"]) * w for (_, s), w in zip(_kabin_alan, _w)) / sum(_w)
            _not = next(
                (mt_fix.alan_notu(s.get("alan_duzeltme")) for _, s in _kabin_alan if s.get("alan_duzeltme")), ""
            )
            writer.writerow(
                [ceviri.t("gecmis.csv.kabinSensoru")]
                + [""] * 11
                + [round(_ort, 4), sum(int(s.get("sample_count") or 0) for _, s in _kabin_alan) or "", _not]
            )

        # Y308: konum girişi VARSA aynı tablo (seans detayı / PDF ile aynı dilimler) boş satırdan sonra; yoksa CSV BİREBİR.
        konumlar = db.sensor_konumlari(session_id) if hasattr(db, "sensor_konumlari") else []
        if konumlar:
            from pemf_backend.cabin import sensor_pos as sk

            _det = db.get_session_details(session_id) or {}
            writer.writerow([])
            writer.writerow([ceviri.t("gecmis.csv.konumDilimleri")])
            writer.writerow(
                [
                    ceviri.t("gecmis.csv.baslangic"),
                    ceviri.t("gecmis.csv.sureSn"),
                    ceviri.t("gecmis.csv.konum"),
                    ceviri.t("gecmis.csv.ortMt"),
                    ceviri.t("gecmis.csv.tepeMt"),
                    ceviri.t("gecmis.csv.tahminMt"),
                    ceviri.t("gecmis.csv.farkYuzde"),
                    ceviri.t("gecmis.csv.not"),
                ]
            )
            for d in sk.dilimler(
                konumlar,
                _det.get("started_epoch"),
                _det.get("ended_epoch"),
                db.get_sensor_samples(session_id),
                runs,
                surus_kipi=sk.seans_surus_kipi(_det.get("parameters")),  # TY2d
            ):
                writer.writerow(
                    [
                        _epoch_to_hms(d["baslangic_epoch"]),
                        d["sure_sn"],
                        sk.konum_metni(d, ceviri.t("gecmis.csv.serbest")),
                        "" if d["ortalama_mt"] is None else d["ortalama_mt"],
                        "" if d["tepe_mt"] is None else d["tepe_mt"],
                        "" if d["tahmin_mt"] is None else d["tahmin_mt"],
                        "" if d["fark_yuzde"] is None else d["fark_yuzde"],
                        d["not"],
                    ]
                )

        csv_data = output.getvalue()
        output.close()

        # Excel (Türkçe Windows) BOM'suz UTF-8'i Windows-1254 sanip bozuyor;
        # utf-8-sig ile BOM ekleyip charset belirtiyoruz.
        csv_bytes = csv_data.encode("utf-8-sig")
        _seans = db.get_session_details(session_id) or {}
        _ad = export_format.file_name(  # BG21
            "bobinler", "csv", names=[_seans.get("patient_name")], day=_seans.get("session_date"), number=session_id
        )

        if _masaustune_yazilir_mi(kaydet, request):
            return _diske_kaydet(csv_bytes, _ad)

        return Response(
            content=csv_bytes,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": export_format.content_disposition(_ad)},
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error generating coil runs CSV for session {session_id}: {e}")
        raise http_error(e, ceviri.t("gecmis.hata.islemBasarisiz"))


@router.get("/{session_id}")
def get_session_detail(session_id: RowId, db=Depends(get_db)):
    """Bir seansın detaylı parametrelerini getir"""
    try:
        detail = db.get_session_details(session_id)
        if not detail:
            raise HTTPException(status_code=404, detail=ceviri.t("gecmis.hata.seansYok"))
        return detail
    except HTTPException:
        # DENETIM P3: genis `except Exception` KENDI 404'unu da yakalayip 500'e ceviriyordu →
        # istemci "seans yok" ile "sunucu hatasi"ni ayirt edemiyor; mobil taraf 500'u gecici
        # ariza sanip yeniden deniyor (silinmis seansta sonsuz retry). HTTPException'i gecir.
        raise
    except Exception as e:
        logger.error(f"Error fetching session {session_id}: {e}")
        raise HTTPException(status_code=500, detail=ceviri.t("gecmis.hata.islemBasarisiz"))


@router.delete("/{session_id}", dependencies=[_DELETE_GATE])
def delete_session(session_id: int, request: Request, db=Depends(get_db)):
    """Seans sil"""
    return _tekil_seans_sil(request, db, session_id)
