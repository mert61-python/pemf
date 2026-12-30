# -*- coding: utf-8 -*-
# Author: mertaygn
""" "BENİM / TÜM KLİNİK" KAPSAM SAHİPLİĞİ — sahip bildirimi 2026-09-12.

===============================================================================
NE İSTENDİ
===============================================================================
"klinik ve benim ayrımı düzgün çalışıyor mu incele. sonuçta herkes kendi maili ile
kayıt oluyor ya oraya dikkat edelim."

===============================================================================
DENETİMDE BULUNAN ARIZA
===============================================================================
Arayüzün kuralı: "Benim" = `operator_email` EŞLEŞEN **veya SAHİPSİZ** kayıtlar
(sahipsiz = eski/migrasyon kaydı kaybolmasın). Bu kural, sahiplik GERÇEKTEN yazıldığı
sürece doğrudur.

⚠️ ÖLÇÜLDÜ: otonom seansların DB satırı `operator_email` YAZMADAN açılıyordu
(`api_server.start_ai_session` → `_db.start_session(treatment_mode=mode, target_condition=None)`).
Yani HER AI Pro / AI (Auto) seansı SAHİPSİZ kaydediliyor ve "sahipsiz = benim" kuralı
yüzünden kliniğin HER hekimine "Benim Seanslarım"da görünüyordu. Çok operatörlü bir
klinikte ayrım AI tarafında fiilen YOKTU — sahibin tam olarak dikkat çektiği nokta.

===============================================================================
BU DOSYA NE ÖLÇER
===============================================================================
· Manuel seans sahipliği GERÇEKTEN yazılıyor mu (uçtan uca)
· Otonom (AI) seans sahipliği yazılıyor mu — arızanın kendisi
· Sahip SUNUCUDA çözülüyor mu (kanıtsız istemci beyanı sahiplik olmamalı)
· Seans satırı açan HER yol sahiplik taşıyor mu (sınıfın tamamı, tek nokta değil)
"""

from __future__ import annotations

import ast
import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()

_PF = KOK / "frontend" / "ui" / "src"

#: `db.start_session(...)` çağıran üretim dosyaları — seans satırı AÇAN her yol.
#: ⚠️ Yeni bir yol eklenirse bu liste değil, aşağıdaki AST taraması onu kendiliğinden bulur.
SEANS_ACAN_DOSYALAR = (
    "backend/server/src/pemf_backend/api/api_server.py",
    "backend/server/src/pemf_backend/api/session_router.py",
)


@pytest.fixture
def izole_db(tmp_path, monkeypatch):
    from pemf_backend.api import api_server
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    kok = tmp_path / "kapsam_gecmisi"
    kok.mkdir(parents=True, exist_ok=True)
    db = TreatmentHistoryDB(kok)
    monkeypatch.setattr(api_server, "_get_treatment_db", lambda: db)
    return db


# ============================================================================
# 1. ⚠️ ASIL KAPI — OTONOM SEANS SAHİPSİZ KALMAZ
# ============================================================================


def test_KRITIK_AI_seansi_SAHIPLI_kaydedilir(izole_db, monkeypatch):
    """MUTASYON: `start_ai_session`daki `operator_email=` argümanını `_db.start_session`
    çağrısından çıkar → KIRMIZI (kayıt sahipsiz olur).

    Sahadaki etki: otonom seanslar kliniğin HER hekimine "Benim Seanslarım"da görünür.
    """
    from pemf_backend.api import api_server

    api_server.start_ai_session(10.0, 25.0, 5, range(1, 3), "AI Pro · Test", operator_email="Hekim@Klinik.COM")
    try:
        seanslar = izole_db.get_session_history(limit=10)
        assert seanslar, "onkosul: AI seansi DB satiri acmadi"
        sahipler = {(s.get("operator_email") or "") for s in seanslar}
        assert "hekim@klinik.com" in sahipler, (
            f"AI seansi SAHIPSIZ kaydedildi: {sahipler} -> 'Benim/Tum Klinik' ayrimi AI tarafinda calismaz"
        )
    finally:
        with api_server._session_lock:
            api_server._active_session["is_active"] = False


def test_KRITIK_sahip_NORMALIZE_edilir(izole_db, monkeypatch):
    """⚠️ Arayüz karşılaştırmayı KÜÇÜK HARFLE yapıyor (`myEmail.toLowerCase()`). DB'ye
    "Hekim@Klinik.COM" yazılırsa eşleşme tutmaz ve hekim KENDİ seansını "Benim
    Seanslarım"da GÖREMEZ — sessiz, tersine bir kayıp.
    """
    from pemf_backend.api import api_server

    api_server.start_ai_session(10.0, 25.0, 5, range(1, 3), "AI · Test", operator_email="  AYNI@X.COM ")
    try:
        sahipler = {(s.get("operator_email") or "") for s in izole_db.get_session_history(limit=10)}
        assert "ayni@x.com" in sahipler, f"sahip normalize edilmedi: {sahipler}"
    finally:
        with api_server._session_lock:
            api_server._active_session["is_active"] = False


def test_bos_sahip_None_yazilir_bos_dizgi_DEGIL(izole_db):
    """Sahip çözülemediğinde kayıt SAHİPSİZ olmalı (eski davranış) — boş dizgi değil,
    çünkü boş dizgi bazı sorgularda "eşleşen sahip" gibi davranabilir."""
    from pemf_backend.api import api_server

    api_server.start_ai_session(10.0, 25.0, 5, range(1, 3), "AI · Test", operator_email="")
    try:
        sahipler = [s.get("operator_email") for s in izole_db.get_session_history(limit=10)]
        assert all(x in (None, "") for x in sahipler), sahipler
    finally:
        with api_server._session_lock:
            api_server._active_session["is_active"] = False


# ============================================================================
# 2. SINIFIN TAMAMI — SEANS AÇAN HER YOL SAHİPLİK TAŞIR
# ============================================================================


def _start_session_cagrilari(bagil: str):
    """`X.start_session(...)` çağrılarını AST'den çıkarır (yorum/metin sayma yok)."""
    agac = ast.parse((KOK / bagil).read_text(encoding="utf-8"))
    for d in ast.walk(agac):
        if isinstance(d, ast.Call) and isinstance(d.func, ast.Attribute) and d.func.attr == "start_session":
            yield d


def test_KRITIK_seans_satiri_acan_HER_yol_sahiplik_tasiyor():
    """⚠️ ARIZA TEK BİR ÇAĞRIDAYDI ama sınıf her seans-açan çağrıyı kapsıyor (manuel / AI).
    Birini elle düzeltmek, ötekini bir sonraki geliştiriciye bırakırdı.
    ⚠️ D1.78 (B-3.26): üçüncü yol (gözlem notu ucunun "seans yoksa start+end" fallback'i) KALDIRILDI — not ucu
    YENİ seans satırı AÇMAZ (kurtarılmış satırın yanına koşusuz ikinci 'completed' tedavi yazıyordu). Not ucunda
    `start_session` çağrısı geri gelirse aşağıdaki ikinci iddia KIRMIZI.

    Çıpa AST'ye pinli: yorum metni ya da benzer isimli bir fonksiyon kapıyı kandıramaz.

    MUTASYON: herhangi bir `db.start_session(...)` çağrısından `operator_email=` anahtarını
    sil → KIRMIZI.
    """
    eksik = []
    toplam = 0
    for bagil in SEANS_ACAN_DOSYALAR:
        for cagri in _start_session_cagrilari(bagil):
            toplam += 1
            if not any(kw.arg == "operator_email" for kw in cagri.keywords):
                eksik.append(f"{bagil}:{cagri.lineno}")
    assert toplam >= 2, f"onkosul: beklenenden az start_session cagrisi bulundu ({toplam}) -> capa bayatladi"
    not_ucu = list(_start_session_cagrilari("backend/server/src/pemf_backend/api/session_router.py"))
    assert not not_ucu, (
        "D1.78: gözlem notu ucu YENİ seans satırı açıyor (start_session) — kurtarılmış/bitmiş seansın yanına ikinci "
        f"'completed' tedavi: satır {[c.lineno for c in not_ucu]}"
    )
    assert not eksik, (
        "Seans satiri acan su cagri(lar) SAHIPLIK yazmiyor -> o seanslar 'sahipsiz' olur ve "
        f"kliniginin HER hekimine 'Benim Seanslarim'da gorunur: {eksik}"
    )


def test_KRITIK_sahip_SUNUCUDA_cozulur_istemci_beyani_DEGIL():
    """⚠️ Kanıtsız bir istemci beyanı sahiplik olarak yazılırsa, "Benim Seanslarım" bir
    kimlik iddiası değil, bir dilek listesi olur (ve denetim izi iftiraya döner —
    bkz. `auth.cozumlenmis_operator` gerekçesi).

    MUTASYON: `cozumlenmis_operator(request, payload.operator_email)` yerine doğrudan
    `payload.operator_email` yaz → KIRMIZI.
    """
    src = (KOK / "backend" / "server" / "src" / "pemf_backend" / "api" / "api_server.py").read_text(encoding="utf-8")
    assert "        e = cozumlenmis_operator(request, payload.operator_email)\n        return e, " in src, (
        "seans sahibi artik SUNUCUDA cozulmuyor -> istemci baskasinin adina seans acabilir"
    )
    assert "_operator_kimligi, _operator_adi = await kimlik_is_parcaciginda(_operator_karari)" in src
    assert "operator_email=_operator_kimligi or None" in src, "cozumlenmis kimlik DB'ye yazilmiyor"


def test_KRITIK_AI_PRO_sahibi_ONAY_MUHRUNDEN_gelir():
    """⚠️ Otonom sürüşün sahibi, onu ONAYLAYAN hekimdir (sorumluluğu üstlenen kişi).
    İstemci gövdesinden ayrı bir alan okumak "başkasının adına seans açma"yı mümkün kılardı;
    organ/süre/model zaten aynı gerekçeyle mühürden okunuyor.

    MUTASYON: `operator_email=str(_onay.get("operator") or "")`i `payload.operator_email`e
    çevir → KIRMIZI (payload'da öyle bir alan bile yok).
    """
    src = (KOK / "backend" / "server" / "src" / "pemf_backend" / "api" / "ai_router.py").read_text(encoding="utf-8")
    assert 'operator_email=str(_onay.get("operator") or "")' in src, "AI Pro seans sahibi onay muhrunden OKUNMUYOR"


# ============================================================================
# 3. ARAYÜZ — İKİ EKRAN AYNI KURALI UYGULUYOR MU
# ============================================================================


def test_KRITIK_kapsam_filtresi_kucuk_harf_KIYASI_yapiyor():
    """⚠️ DB'de sahip küçük harfe normalize ediliyor; arayüz de öyle kıyaslamalı. Biri
    değişirse hekim kendi kayıtlarını GÖREMEZ (sessiz kayıp, hata mesajı yok).
    """
    # D5-F: eski düz skipif — İZLENEN ağaç, ZORUNLU kipte DÜŞER
    capraz.atla_yoksa("frontend/ui/src/screens", izlenen=True)
    from pemf_testkit.c_strip import c_soy

    # ⚠️ ÇIPA GERÇEK KIYASA PİNLİ. İlk yazımda yalnız "toLowerCase()" aranıyordu ve mutasyonla
    # ölçüldü (2026-09-12): sahip kıyası ham bırakılınca kapı YEŞİL kaldı, çünkü o çağrı
    # dosyada BAŞKA yerlerde de (myEmail hesabı) geçiyor. Kapı artık sahiplik okumasının
    # KENDİSİNİ ölçer.
    KIYAS = 'operator_email || "").toLowerCase()'
    # ⚠️ 2-B D2.70 (B-6.19 · Y103): `TreatmentHistoryScreen` kuralın KENDİ kopyasını taşıyordu (`scope === "mine" &&
    # myEmail`) ve kimlik düşünce o kopya da fail-open'dı. Artık tek kaynağa (`inScope`) bağlı → kıyas YALNIZ patientScope'ta;
    # Seans Geçmişi aşağıdaki "kendi kopyası YOK" listesine taşındı.
    for bagil in ("utils/patientScope.ts",):
        src = c_soy((_PF / bagil).read_text(encoding="utf-8"))
        assert KIYAS in src, f"{bagil}: sahiplik kiyasi kucuk harfe indirilmiyor -> hekim KENDI kaydini goremez"

    # ⚠️ KOPYA KURAL YASAĞI: sahiplik kıyasını KENDİ yazan ekran, `patientScope` ile
    # sessizce ayrışır ve "Benim / Tüm Klinik" ekrandan ekrana FARKLI davranır — sahibin
    # "düzgün çalışıyor mu?" sorusunun tam konusu.
    # ⚠️ Denetimde ÜÇÜNCÜ kopya bulundu (AiHistoryScreen); ilk birleştirme onu atlamıştı.
    # ⚠️ İKİ MEŞRU GEÇİT: `inScope(` doğrudan kullanım, `kapsamda(` ise ANALİZ kayıtlarına
    # özgü adlandırılmış sarmalayıcı (kendisi de `inScope`a devreder — bkz. utils/lastResult.ts).
    # Ayrı ad, `/ai/log` süzgecini hasta süzgecinden ayırt edebilmek için gerekliydi:
    # tek ada pinli kapı, PatientScreen'de HASTA süzmesi yüzünden mutasyonda yeşil kalıyordu.
    for ekran in ("screens/PatientScreen.tsx", "screens/AiHistoryScreen.tsx", "screens/TreatmentHistoryScreen.tsx"):
        src = c_soy((_PF / ekran).read_text(encoding="utf-8"))
        assert KIYAS not in src, f"{ekran} sahiplik kiyasini KENDI yaziyor -> patientScope ile sessizce ayrisir"
        assert ("inScope(" in src) or ("kapsamda(" in src), (
            f"{ekran} tek kaynak kapsam gecidini (inScope/kapsamda) kullanmiyor"
        )


#: `/api/ai/log` ÇAĞIRAN her ekran — uç operatör süzgeci DESTEKLEMEZ.
#: ⚠️ Bu liste denetimde (2026-09-12, ikinci geçiş) doğdu: ev sahibi eklentileri için eklenen
#: İKİ yeni çağrı (`PatientScreen` son-analiz özeti, `AiHubScreen` "kaldığın yerden" şeridi)
#: süzgeci ATLAMIŞTI ve "Benim Hastalarım" kartının altında BAŞKA hekimin analizi görünüyordu.
#: ⚠️ INC-A-38 (Y666): artık YALNIZ ön koşul (çapa) — çağıranlar aşağıda KAYNAKTAN türetilir (`_liste_okuyuculari`).
AI_LOG_CAGIRAN_EKRANLAR = (
    "screens/AiHistoryScreen.tsx",
    "screens/PatientScreen.tsx",
    "hooks/useRecentAnalyses.ts",  # 2.4.4 TG2c: AiHubScreen'in üç okuması (yan sütun, "kaldığın yerden", son analizler) tek kancada
    "screens/DashboardScreen.tsx",
)

#: INC-A-38 (Y666 · erken inceleme A:G5b-1b G5b1b-K2): LİSTE ucunun yol dizgesi (sorgulu ya da sorgusuz) dosyanın HERHANGİ bir yerinde —
#: `apiGet`'in ilk argümanı OLMASA da (genel bir liste kancasına argüman: `useAnaEkranListesi("/patients?limit=30", …)`) — geçiyorsa o dosya
#: OKUYUCUDUR. Eski kapılar literal `apiGet("/patients"` deseni ve elle tutulan 3 ekranlık `/ai/log` listesiyle Ana Ekran'ın kancasını
#: GÖRMÜYORDU (kancanın içi `apiGet(yol)`): kimliksiz cihazda Ana Ekran hasta / örnek adlarını gösterirken iki kapı da YEŞİLDİ.
#: Yazma çağrısının argümanı (`apiPost("/patients", …)` — kayıt ekleme) okuyucu SAYILMAZ; alt yollar (`/patients/<id>`, `/ai/log/delete`,
#: `/history/statistics`) liste değildir. Yorumlar `c_soy` ile sökülür (yorumdaki yol okuyucu yapmaz).
_YAZMA_CAGRISI_ONU = re.compile(r"""api(?:Post|Put|Patch|Delete)\s*(?:<[^()]*>)?\s*\(\s*$""")


def _okuma_sayisi(src: str, uc: str) -> int:
    """`src` (yorumları sökülmüş kaynak) `uc` LİSTE ucunu KAÇ yerde okuyor — yol dizgesi yazma çağrısının argümanı olmayan yerler."""
    desen = re.compile(r"""["'`]""" + re.escape(uc) + r"""(?:\?[^"'`]*)?["'`]""")
    return sum(1 for m in desen.finditer(src) if not _YAZMA_CAGRISI_ONU.search(src[max(0, m.start() - 80) : m.start()]))


def _okuyucu_mu(src: str, uc: str) -> bool:
    """`src` (yorumları sökülmüş kaynak) `uc` LİSTE ucunu okuyor mu — yol dizgesi yazma çağrısının argümanı olmayan bir yerde geçiyor mu."""
    return _okuma_sayisi(src, uc) > 0


# SHP-23 (1) (A:G8.1): tanıtım kipinin sahte sunucusu bu uçları YANITLAR (örnek veri, sahipsiz `operator_email: null`), OKUMAZ — yanıtı
# okuyan ekranlar kapsamı zaten uygular (tanıtım verisi de `inScope`'tan geçer). Kendi kapısı: `test_tanitim_yanitlayicisi_OKUMAZ`.
_TANITIM_YANITLAYICI = {"tutorial/tourCard.ts"}
_AG_OKUYUCU = re.compile(r"\b(?:apiGet|fetch|korunanFetch|useAnaEkranListesi)\b")


def _liste_okuyuculari(uc: str) -> list[str]:
    """`frontend/ui/src` altında (testler hariç) `uc` liste ucunu okuyan dosyalar — ELLE TUTULMAZ, kaynaktan türetilir."""
    from pemf_testkit.c_strip import c_soy

    return sorted(
        p.relative_to(_PF).as_posix()
        for p in _PF.rglob("*.ts*")
        if "__tests__" not in p.parts
        and p.relative_to(_PF).as_posix() not in _TANITIM_YANITLAYICI
        and _okuyucu_mu(c_soy(p.read_text(encoding="utf-8")), uc)
    )


def test_tanitim_yanitlayicisi_OKUMAZ():
    """İstisnanın kendi kapısı: tanıtım yanıtlayıcısı ağa ÇIKMAZ (apiGet / fetch / korunanFetch yok) — yalnız yanıtlar."""
    from pemf_testkit.c_strip import c_soy

    for d in _TANITIM_YANITLAYICI:
        okur = _AG_OKUYUCU.findall(c_soy((_PF / d).read_text(encoding="utf-8")))
        assert not okur, f"{d}: {okur} — tanıtım yanıtlayıcısı OKUYUCU oldu; istisnadan çıkar"


@pytest.mark.parametrize(
    ("kod", "okuyucu"),
    [
        ('apiGet<{ data?: Hasta[] }>("/patients", null)', True),  # projedeki çağrıların neredeyse tamamı tür argümanlı
        ('apiGet("/patients", null)', True),
        ("const oku = apiGet;", True),  # takma adla da kaçamaz
        ("void fetch(url)", True),
        ('import { tanitimGecidiKur } from "@/services/tourGateway";', False),
        ('tanitimDeposu.yanitla("POST", "/patients", govde)', False),
    ],
)
def test_ag_okuyucu_deseni_KENDI_ornekleri(kod, okuyucu):
    """INC-A-63 (TD-9): istisna kapısı `apiGet(` dizgesini arıyordu, `apiGet<…>(` biçimini GÖRMÜYORDU."""
    assert bool(_AG_OKUYUCU.search(kod)) is okuyucu


@pytest.mark.parametrize(
    ("src", "uc", "beklenen"),
    [
        ('apiGet<{ data?: Hasta[] }>("/patients", null)', "/patients", True),
        ('useAnaEkranListesi<AnaHasta>(arastirma ? null : "/patients?limit=30", true, 3, tazele)', "/patients", True),
        ("useAnaEkranListesi<AnaSeans>(a ? `/history/?limit=${N}` : null, false)", "/history/", True),
        ("apiGet(`/ai/log?limit=${N}&before_id=${b}`, null)", "/ai/log", True),
        ('const y = "/patients"; apiGet(y)', "/patients", True),
        ('apiPost<{ status: string }>("/patients", payload)', "/patients", False),
        ('apiPost("/ai/log", { module_id })', "/ai/log", False),
        ('apiPost("/ai/log/delete", { id })', "/ai/log", False),
        ("apiGet(`/patients/${id}`, null)", "/patients", False),
        ('apiGet("/history/statistics", null)', "/history/", False),
        ('apiGet("/patientsX", null)', "/patients", False),
    ],
)
def test_INCA38_okuyucu_turetimi_degisken_yolu_ve_kancayi_gorur(src, uc, beklenen):
    """Kapının kendi kapısı (INC-A-38): türetim yol dizgesini genel kanca argümanında da görür, yazma çağrısını ve alt yolu SAYMAZ.
    MUTASYON: desen yeniden `apiGet\\s*\\(\\s*"…` biçimine daraltılırsa kanca satırları KIRMIZI; yazma süzgeci silinirse apiPost satırları."""
    assert _okuyucu_mu(src, uc) is beklenen


def test_KRITIK_ai_log_cagiran_HER_ekran_KAPSAM_suzuyor():
    """⚠️ `/api/ai/log` OPERATÖR SÜZGECİ DESTEKLEMEZ — tüm kliniğin analizlerini döndürür.
    Süzmeyen her çağrı, kapsam ayrımını O EKRANDA delen bir sızıntıdır.

    Kapı YAPISALDIR: ucu çağıran bir dosya `inScope(` kullanmıyorsa KIRMIZI. Böylece
    "yeni bir ekran ekledim, süzmeyi unuttum" sessizce geçemez.

    MUTASYON: herhangi bir ekrandan `inScope(` süzgecini kaldır → KIRMIZI.
    """
    # D5-F: eski düz skipif — İZLENEN ağaç, ZORUNLU kipte DÜŞER
    capraz.atla_yoksa("frontend/ui/src/screens", izlenen=True)
    from pemf_testkit.c_strip import c_soy

    eksik = []
    cagiranlar = _liste_okuyuculari("/ai/log")
    for ekran in AI_LOG_CAGIRAN_EKRANLAR:
        if ekran not in cagiranlar:
            eksik.append(f"{ekran}: onkosul kayboldu (/ai/log liste okumasi yok) -> capa bayat")
    for ekran in cagiranlar:
        src = c_soy((_PF / ekran).read_text(encoding="utf-8"))
        # ⚠️ ÇIPA `kapsamda(`YA PİNLİ, `inScope(`E DEĞİL. Mutasyonla ölçüldü (2026-09-12):
        # `PatientScreen` HASTA süzmesi için zaten `inScope` kullanıyor, bu yüzden ANALİZ
        # süzgeci silinse bile kapı YEŞİL kalıyordu. `kapsamda` analiz kayıtlarına özgü,
        # adlandırılmış geçittir (bkz. utils/lastResult.ts).
        if "kapsamda(" not in src:
            eksik.append(f"{ekran}: /ai/log cagiriyor ama KAPSAM SUZMUYOR")
    assert not eksik, "AI analiz gecmisi kapsam sizintisi: " + " | ".join(eksik)


def test_KRITIK_patients_OKUYAN_HER_dosya_KAPSAM_suzuyor_D268():
    """D2.68 (B-6.12): `GET /patients` sahip süzgeci DESTEKLEMEZ — tüm kliniğin hastalarını döndürür. Onu okuyan HER
    arayüz dosyası `inScope(` uygulamalı; `PatientGate` uygulamıyordu → ev sahibi başka sahibin hayvanını seçip ona AI
    analizi yazdırabiliyordu (davranış kapısı: `PatientGate.D268.scope.test.tsx`).

    Liste ELLE TUTULMAZ: `/patients` okuyan dosyalar kaynaktan türetilir (yeni bir seçici süzmeyi unutursa KIRMIZI).
    MUTASYON: PatientGate'ten `inScope(` süzgecini kaldır → KIRMIZI."""
    # D5-F: eski düz skipif — İZLENEN ağaç, ZORUNLU kipte DÜŞER
    capraz.atla_yoksa("frontend/ui/src/screens", izlenen=True)
    from pemf_testkit.c_strip import c_soy

    # INC-A-38: türetim yol dizgesine bakar (genel liste kancasının argümanı da) — eski `apiGet("/patients"` deseni Ana Ekran'ı görmüyordu.
    cagiranlar = _liste_okuyuculari("/patients")
    for capa in ("components/domain/PatientGate.tsx", "screens/PatientScreen.tsx", "screens/DashboardScreen.tsx"):
        assert capa in cagiranlar, f"onkosul: /patients okuyucu turetimi bayat ({capa} yok) -> {cagiranlar}"
    eksik = [d for d in cagiranlar if "inScope(" not in c_soy((_PF / d).read_text(encoding="utf-8"))]
    assert not eksik, f"/patients okuyup KAPSAM SUZMEYEN dosya (KVKK + yanlis hastaya yazma): {eksik}"
    # INC-A-56 (3) (Y701 · R4a16-TD-2): INC-A-30 PatientGate'e İKİNCİ `/patients` okuması + `inScope(` ekledi — dosyada TEK `inScope(` dizgesi
    # aramak seçicinin süzgeci silinse de yeşildi. Her okuma yerine en az bir süzgeç: okuma sayısı ≤ `inScope(` sayısı.
    az = {}
    for d in cagiranlar:
        kod = c_soy((_PF / d).read_text(encoding="utf-8"))
        if kod.count("inScope(") < _okuma_sayisi(kod, "/patients"):
            az[d] = (_okuma_sayisi(kod, "/patients"), kod.count("inScope("))
    assert not az, (
        f"/patients OKUMA sayisi > inScope( sayisi (bir okuma suzulmuyor olabilir) — dosya: (okuma, suzgec) {az}"
    )


#: DS-20 (INC-D-74 TD-1 · INC-A-53 (4) TD-3): süzgeç SAYISI hangi listenin süzüldüğünü söylemez — Ana Ekran'da hasta süzgeci silinse deney
#: süzgeci, Hastalar'da liste süzgeci silinse "Benim" sayacı kapıyı yeşil tutuyordu. İki listesi olan ekranda her liste kendi satırında aranır.
LISTE_SUZGECLERI = {
    "screens/DashboardScreen.tsx": {
        "son hastalar": r"gorunenListe\(hamHastalar,[^;]*?=>\s*inScope\(",
        "son deneyler": r"gorunenListe\(hamDeneyler,[^;]*?=>\s*inScope\(",
    },
    "screens/PatientScreen.tsx": {
        "hasta listesi": r"const scopedPatients = patients\.filter\(\(?p\)? => inScope\(",
        "Benim sayacı": r"mineCount = [^;]*patients\.filter\(\(?p\)? => inScope\(",
    },
}


def suzulmeyen_listeler(kaynaklar: dict[str, str]) -> list[str]:
    return [
        f"{dosya}: {liste}"
        for dosya, listeler in LISTE_SUZGECLERI.items()
        for liste, desen in listeler.items()
        if not re.search(desen, kaynaklar[dosya])
    ]


def test_KRITIK_iki_listeli_ekranda_HER_liste_AYRI_suzulur_DS20():
    capraz.atla_yoksa("frontend/ui/src/screens", izlenen=True)
    from pemf_testkit.c_strip import c_soy

    kod = {d: c_soy((_PF / d).read_text(encoding="utf-8")) for d in LISTE_SUZGECLERI}
    assert suzulmeyen_listeler(kod) == []
    # Her süzgeç tek tek kaldırılınca YALNIZ o liste bildirilir (öteki süzgeç yerini tutmaz)
    for dosya, listeler in LISTE_SUZGECLERI.items():
        for liste, desen in listeler.items():
            bulunan = re.search(desen, kod[dosya]).group(0)
            bozuk = kod[dosya].replace(bulunan, bulunan.replace("inScope(", "(() => true)("), 1)
            assert suzulmeyen_listeler({**kod, dosya: bozuk}) == [f"{dosya}: {liste}"]


def test_KRITIK_history_OKUYAN_HER_dosya_KAPSAM_suzuyor_INCA38():
    """INC-A-38 (Y666): `GET /history/` de operatör süzgeci UYGULAMAZ (yalnız profil) — seans listesini okuyan HER arayüz dosyası
    `inScope(` uygulamalı (D2.70 · Y103: kimliksizken kayıt yok). Ana Ekran'ın 'Son deneyler' kartı süzmüyordu (örnek adları sızıyordu).
    Yalnız süzgecin VARLIĞINA bakar; hangi listenin süzüldüğünü yukarıdaki DS-20 kapısı ölçer."""
    capraz.atla_yoksa("frontend/ui/src/screens", izlenen=True)
    from pemf_testkit.c_strip import c_soy

    cagiranlar = _liste_okuyuculari("/history/")
    for capa in ("screens/TreatmentHistoryScreen.tsx", "screens/DashboardScreen.tsx"):
        assert capa in cagiranlar, f"onkosul: /history/ okuyucu turetimi bayat ({capa} yok) -> {cagiranlar}"
    eksik = [d for d in cagiranlar if "inScope(" not in c_soy((_PF / d).read_text(encoding="utf-8"))]
    assert not eksik, f"/history/ okuyup KAPSAM SUZMEYEN dosya (KVKK): {eksik}"


def test_KRITIK_EV_SAHIBI_tum_klinige_CIKAMAZ():
    """⚠️ KVKK kapısı (2026-08-08): ev sahibi profili "Tüm Klinik" kapsamına asla çıkamaz —
    sekme gizli olsa bile mantık `patientScope.effectiveScope`te kilitli.

    MUTASYON: `effectiveScope`u `return istenen` yap → KIRMIZI.

    ⚠️ Y115 (2-C): ev sahibinin kapsamı kayıtlı operatörlü cihazda "sahibi" (sahipsiz HARİÇ), operatörsüz cihazda "mine" —
    ikisi de "all" DEĞİL; pin iki satırı birlikte ister. Davranış: frontend/ui/src/screens/__tests__/petOwnerScope.Y115.web.test.tsx.
    """
    # D5-F: eski düz skipif — İZLENEN ağaç, ZORUNLU kipte DÜŞER
    capraz.atla_yoksa("frontend/ui/src/utils", izlenen=True)
    from pemf_testkit.c_strip import c_soy

    src = c_soy((_PF / "utils" / "patientScope.ts").read_text(encoding="utf-8"))
    assert "if (isExpert || isResearcher) return istenen;" in src and (
        'return operatorKayitli ? "sahibi" : "mine";' in src
    ), "ev sahibi profili 'Tum Klinik' kapsamina cikabilir hale gelmis (KVKK kapisi)"


def _usecallback_govdesi(src: str, ad: str) -> str:
    """`const <ad> = useCallback(` ile başlayan gövde — bağımlılık dizisinin satırına (`\n  }, [`) kadar."""
    bas = src.find(f"const {ad} = useCallback(")
    assert bas >= 0, f"onkosul: {ad} tanimi bulunamadi (yapi degisti — kapiyi guncelleyin)"
    son = src.find("\n  }, [", bas)
    assert son > bas, f"onkosul: {ad} govdesinin sonu bulunamadi"
    return src[bas:son]


def test_KRITIK_AI_gecmisi_KIMLIK_kapisi_TEK_kaynak_OB4():
    """O-B.4 (2-B §6): AI Geçmişi'nde değerlendirme (`submitReview`), tekil silme (`kaydiSil`) ve toplu silme (`tumunuSil`)
    AYNI kimlik kapısından geçer — `patientScope.deleteScope(...).izinli` → `kimlikYok`. Eskiden değerlendirme kendi
    `!myEmail` koşulunu, tekil silme ikisini birden taşıyordu (bugün eşdeğer; biri değişince sessizce ayrışır — D2.42 notu).
    Davranış kolu: screens/__tests__/aiIdGate.OB4.web.test.tsx.

    MUTASYON: `submitReview`e kendi `!myEmail` kapısını geri koymak → KIRMIZI."""
    # D5-F: eski düz skipif — İZLENEN ağaç, ZORUNLU kipte DÜŞER
    capraz.atla_yoksa("frontend/ui/src/screens", izlenen=True)
    from pemf_testkit.c_strip import c_soy

    src = c_soy((_PF / "screens" / "AiHistoryScreen.tsx").read_text(encoding="utf-8"))
    assert "const kimlikYok = !silmeKapsami.izinli;" in src and "deleteScope(" in src, "onkosul: tek kaynak kapı yok"
    for ad in ("submitReview", "kaydiSil", "tumunuSil"):
        g = _usecallback_govdesi(src, ad)
        assert "if (kimlikYok)" in g, f"{ad} tek kaynak kimlik kapısını (kimlikYok) kullanmıyor"
        assert "!myEmail" not in g, f"{ad} kendi kimlik koşulunu taşıyor (iki kapı ayrışabilir)"
    # INC-D-70 (TD-9): dördüncü yol — Seç kipinin toplu silmesi (düz async işlev)
    bas = src.index("const secilenleriSil = async () => {")
    g = src[bas : src.index("\n  };", bas)]
    assert "if (kimlikYok)" in g and "!myEmail" not in g, (
        "secilenleriSil tek kaynak kimlik kapısını (kimlikYok) kullanmıyor"
    )
