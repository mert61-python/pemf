# Author: mertaygn, cglrgrkn
"""Hasta ve seans SİLME yetkisi — sahiplik JETONDAN (D2.72 · B-6.26 · Y92).

⚠️ NEDEN VAR: silme uçları (`patient_router` tekil + toplu, `history_router` tekil ×2 + toplu) yalnız onay dizesine
bakıyordu; kimliksiz ev sahibi ya da başka bir hekim (jetonlu da olsa) bir hekimin hasta ve SEANS (tıbbi kayıt) kayıtlarını
geri dönüşsüz silebiliyordu (DENETIM-06 B-6.26, aday İG-6.4 ölçtü: 200 `7/7`, başka hekim satırı silindi).

KURAL (sahip kararı Y92 — plandan üstün):
  * Cihazda kayıtlı operatör YOKSA (Kural 2: tek hekimli klinik) kısıt YOK — bugünkü gibi silinir. A-01: LAN erişim
    sınıfı değişmez (kimlik kuralıdır, erişim kuralı değil).
  * Kayıtlı operatör VARSA silme kimliği YALNIZ jetondan (`cozumlenmis_operator` beyansız): kimliksiz → 428 "Hekim seçin".
  * Hedeflerden biri bile BAŞKA (cihazda kayıtlı) bir hekime aitse → 403 ve HİÇBİR kayıt silinmez (atomik: toplu silmenin "ya
    hepsi ya hiçbiri" sözleşmesiyle aynı). "Tüm Klinik" görünümü de değiştirmez.
  * ⚠️ Y104 (sahip kararı, önerilenden farklı): SAHİPSİZ kayıt — sahibi boş/NULL YA DA cihazda KAYITLI OLMAYAN bir e-posta
    (operatörler kurulmadan önce ortak giriş e-postasıyla yazılanlar) — kimlikli her hekim tarafından HER YERDEN (cihaz, LAN,
    tünel) silinebilir; iz o hekimin adına (uçların `kimlikli_yaz`ı jetondan). Kimlik DB'si okunamıyorsa yalnız sahibi BOŞ kayıt
    sahipsiz sayılır; sahibinin kayıtlı olup olmadığı bilinemeyen kayıt 403 (fail-closed). ⚠️ Risk kaydı (sahip): geri
    dönüşsüz silme yüzeyi geniş. Kapı: backend/server/tests/test_delete_unowned_with_id_any_vet_anywhere_Y104.py
  * Red izde `reddedildi` olarak kalır (sinyal kaybolmasın); iz kayıt adı/PII taşımaz, yalnız sayılar.
  * Var olmayan kimlikler sahiplik sorusuna girmez (uçların kendi "bulunamadı" davranışı sürer).
  * ⚠️ LE1 c3 (istem 68 · sahip Y329 (3) — Y104'ün TOPLU kolu DEĞİŞTİ): TOPLU istek (birden çok kayıt) SAHİPSİZ kayıt içeriyorsa
    YALNIZ cihazın kendi ekranından (loopback — A-03 / Y111 / Y112 deseni); telefondan / tünelden 403, hiçbiri silinmez (atomik), ileti
    eylem söyler. Tekil silme (tek kayıtlık seçim dahil) ve kendi kayıtlarının toplu silinmesi AYNEN; Kural 2 AYNEN.
    Kapı: backend/server/tests/test_LE1_c3_bulk_unowned_delete_only_device_Y329.py
  * ⚠️⚠️ Y349 (sahip 2026-11-28, D2.72 / A-28 — LE1 ek) YUKARIDAKİ Y92 / Y104 / c3 kollarının YERİNE GEÇER: cihaz DIŞINDAN yalnız
    KENDİ kayıt (tekil + toplu); başkasının ve sahipsiz kayıt YALNIZ cihazın kendi ekranından — orada kimlikli hekim TÜMÜNÜ siler.
  * 2.4.5 (Y839): yukarıdaki 403'lerin HEPSİ artık 404. Kapı: backend/server/tests/test_record_ownership_codes.py
Kliniğin TAMAMINI silme (`/api/patients/delete_all`) ayrı kural: A-03 · D2.11.
"""

from __future__ import annotations

from fastapi import HTTPException

from pemf_backend.common import translate as ceviri


def kimliksiz_detay() -> str:
    return ceviri.t("silme.kimliksiz")


def yabanci_detayi(n: int) -> str:
    return ceviri.t("silme.yabanci", count=n)


def _yalniz_kendi(request) -> bool:
    """Bu istek yalnız kendi kaydını mı silebilir (kayıtlı hekimli klinik + cihaz dışı)?"""
    from pemf_backend.security.auth import cihazin_kendisinden_mi, kayitli_operator_var

    return kayitli_operator_var() and not cihazin_kendisinden_mi(request)


def yok_hatasi(request, anahtar: str) -> HTTPException:
    """Tek kayıt silmede «kayıt yok» yanıtı. Yalnız kendi kaydını silebilen istekte, başkasının kaydıyla BAYT BAYT aynıdır: yanıt o numarada
    bir kayıt olduğunu söylemez (2.4.5 · Y839). Cihazın kendi ekranında ve hekimsiz klinikte ucun kendi iletisi (`anahtar`)."""
    return HTTPException(
        status_code=404, detail=ceviri.t("silme.yokYaDaSizinDegil" if _yalniz_kendi(request) else anahtar)
    )


def sahiplik_kapisi(request, sahipler: dict, *, olay: str, scope: str, tek: bool = False) -> None:
    """`sahipler` = {kayıt kimliği: kaydın operator_email'i} (YALNIZ var olan kayıtlar). İzinsizse HTTPException atar.

    Ret 404'tür (2.4.5 · Y839): 403 «kayıt var ama sizin değil» demekti. `tek`: tekil silme; ileti `yok_hatasi` ile aynı. Toplu silmede
    ileti seçimde kaç kaydın dışarıda kaldığını söyler (kimlikli hekim kliniğin listesini zaten görür).

    ⚠️ Y349 (sahip 2026-11-28, D2.72 / A-28 — LE1 ek): cihaz DIŞINDAN (telefon / LAN / tünel) kimlikli hekim YALNIZ KENDİ kaydını siler
    (tekil + toplu); BAŞKA hekimin kaydı ve SAHİPSİZ kayıt yalnız cihazın kendi ekranından (loopback) — orada kimlikli hekim TÜMÜNÜ
    siler. Y92 / Y104 / LE1 c3'ün yerine; Kural 2 ve kimliksiz 428 AYNEN. Rol modeli YOK (A-28). Kapı:
    backend/server/tests/test_LE1_Y349_others_and_unowned_records_only_device_screen.py"""
    from pemf_backend.security import audit_log as _iz
    from pemf_backend.security.auth import (
        cihazin_kendisinden_mi,
        cozumlenmis_operator,
        kayitli_operator_epostalari,
        kimlik_db_okunamiyor,
        kimliksiz_detayi,
    )

    kayitlilar = kayitli_operator_epostalari()  # None = okunamadı (fail-closed)
    if kayitlilar is not None and not kayitlilar:
        return  # Kural 2
    kimlik = cozumlenmis_operator(request)  # beyan YOK → yalnız jeton
    if not kimlik:
        # Y113: kimlik DB'si okunamıyorsa ileti arızayı ve çareyi söyler ("Hekim seçin" DEMEZ); iz nedeni ayırır.
        neden = "kimlik_db_okunamiyor" if kimlik_db_okunamiyor() else "kimliksiz"
        _iz.yaz(request, olay, scope=scope, item_count=0, outcome="reddedildi", detail={"neden": neden})
        raise HTTPException(status_code=428, detail=kimliksiz_detayi(kimliksiz_detay()))
    if cihazin_kendisinden_mi(request):
        return  # Y349: cihazın kendi ekranı + kimlikli hekim → tümü (iz uçta hekimin adına)

    def _yabanci(sahip) -> bool:
        s = (sahip or "").strip().lower()
        if s == kimlik or not s:
            return False
        return kayitlilar is None or s in kayitlilar  # kayıtlı BAŞKA hekim — ya da bilinemiyor (fail-closed)

    yabanci = sum(1 for sahip in sahipler.values() if _yabanci(sahip))
    sahipsiz = sum(1 for sahip in sahipler.values() if (sahip or "").strip().lower() != kimlik and not _yabanci(sahip))
    if yabanci or sahipsiz:
        _iz.yaz(
            request,
            olay,
            operator_email=kimlik,
            scope=scope,
            item_count=0,
            outcome="reddedildi",
            detail={
                "neden": "cihaz_disi_yalniz_kendi",
                "yabanci": yabanci,
                "sahipsiz": sahipsiz,
                "istenen": len(sahipler),
            },
        )
        if tek:
            raise yok_hatasi(request, "silme.yokYaDaSizinDegil")
        raise HTTPException(status_code=404, detail=yabanci_detayi(yabanci + sahipsiz))
