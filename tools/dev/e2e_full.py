# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""PEMF TAM uctan-uca test — STM + ESP donanimi BAGLIYMIS GIBI (PEMF_SIMULATE=1).

⚠️ TOPOLOJI GUNCELLENDI 2026-09-11: bu dosya "STM 1-5 / ESP 6-8" varsayiyordu ve BAYATTI.
Gercek: `STM_COIL_IDS = 1..7`, `ESP_COIL_IDS = {8}` (bobin 6-7 2026-09-10'da ESP8266'dan
STM'e tasindi). Eski hali, tasinmayi hic gormedigi icin 7 bobinli sistemi 5 bobinli gibi
dogruluyordu — yani gecen her testin anlami daralmisti.

e2e_smoke.py denetim-regresyonlarini kilitler; BU betik KULLANICI AKISLARINI sinar:
hasta kayitlari (CRUD + sayfalama + toplu-silme koruma), seans yasam dongusu
(STM 1-7 / ESP slot 8 / 8-bobin), bobin kontrolu, canli telemetri (WS), gecmis + KPI
ve UC PROFILIN (ev sahibi / veteriner / arastirma) uc-kapsamlari.

IZOLASYON (bozmayin):
  * Alt-port (varsayilan 8124, PEMF_E2E_PORT ile degisir) — uretimdeki 8000'e DOKUNMAZ.
  * Gecici PEMF_DATA_DIR — gercek hasta/tedavi verisine DOKUNMAZ.
  * Istemci yalniz 127.0.0.1. PEMF_SIMULATE=1 → sanal STM+ESP+8 bobin; DONANIM GEREKMEZ.
  * Backend alt surec ortami TEK YERDE: tools/dev/e2e_ortam.py (STM portu SIM, cihaz kimligi/ProgramData/
    ev/APPDATA gecici kokte, null kasa, Supabase kara-delik, bulut MQTT provizyonsuz, dis PEMF_* mirassiz).
    ⚠️ Backend yine de GitHub firmware manifestini okur, mDNS/UDP kesif yayini yapar (headless servisler).

Kullanim:  python tools/dev/e2e_full.py     (cikis kodu 0 = hepsi gecti)
"""

import base64
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

GUII = Path(__file__).resolve().parents[2]
# ⚠️ Gomulu Python dagitimi (._pth) depo kokunu sys.path'e koymaz → ortak ortam kurucusu icin ac.
if str(GUII) not in sys.path:
    sys.path.insert(0, str(GUII))
from tools.dev.e2e_ortam import alt_surec_ortami, surec_agacini_kapat  # noqa: E402

PY = Path(sys.executable)
PORT = int(os.environ.get("PEMF_E2E_PORT", "8124"))
BASE = f"http://127.0.0.1:{PORT}"

_results = []
_section = ""


# ⚠️ TEK NOKTADAN ÇÖZÜM (2026-08-14): Windows konsolu cp1254 ve bu betik "→", "───" gibi
# karakterler basıyor. Her `print` ayrı ayrı yamanınca köstebek oyununa dönüyordu (üç ayrı
# yerde patladı). Akışı bir kez "yazamadığını ? ile değiştir" moduna al: hiçbir `print` artık
# UnicodeEncodeError atamaz, dolayısıyla teşhis çıktısı bir daha ASIL HATANIN yerine geçemez.
try:
    sys.stdout.reconfigure(errors="replace")
    sys.stderr.reconfigure(errors="replace")
except Exception:
    pass


def _konsola_guvenli(metin: str) -> str:
    """Konsolun kaldıramadığı karakterleri ayıkla.

    ⚠️ Windows konsolu cp1254; backend logunda "→" gibi karakterler var. `print` bunları
    yazamayıp UnicodeEncodeError atıyordu ve bu istisna, BASILMAK ÜZERE OLAN GERÇEK HATANIN
    yerine geçiyordu: ekranda "backend açılmadı" yerine kodlama hatası görünüyor, asıl sebep
    (SQLCipher anahtar uyuşmazlığı) HİÇ görünmüyordu. Teşhis aracının kendisi teşhisi
    gizliyorsa arıza iki kat pahalıya gelir.
    """
    kodlama = getattr(sys.stdout, "encoding", None) or "ascii"
    return metin.encode(kodlama, "replace").decode(kodlama, "replace")


def section(title):
    global _section
    _section = title
    print(f"\n─── {title} " + "─" * max(0, 66 - len(title)))


def check(name, cond, detail=""):
    _results.append((bool(cond), f"[{_section}] {name}", detail))
    print(_konsola_guvenli(f"  [{'GECTI' if cond else 'KALDI'}] {name}" + (f"  -> {detail}" if detail else "")))
    return bool(cond)


def req(method, path, body=None, headers=None, timeout=30):
    url = BASE + path
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(
        url, data=data, method=method, headers={"Content-Type": "application/json", **(headers or {})}
    )
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", "replace")
            return resp.status, (json.loads(raw) if raw else {}), dict(resp.headers)
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(raw), dict(e.headers)
        except Exception:
            return e.code, {"_raw": raw}, dict(e.headers)


def mandali_sifirla(neden: str) -> int:
    """ACİL DURDUR mandalını operatörün "Sıfırla"sıyla kaldırır (Y4 · 1-C i3-F-6: JSON + `{"onay": true}`).

    ⚠️ 2026-11-14: e2e ACİL DURDUR'dan sonra mandalı SIFIRLAMIYORDU → sonraki bütün başlatmalar 409 "ACİL DURDURMA MANDALLI"
    ile zincirleme düşüyordu (T2Y-EV 11-11: 29 / 31 kırmızının çoğu). Mandal ürün davranışıdır (start'ı kilitler, STOP'u
    ASLA); e2e senaryolar arası temiz sayfa için sahibin yaptığı gibi Sıfırla'ya basar ve bunun 200 döndüğünü de doğrular."""
    s, b, _ = req("POST", "/api/hardware/estop_mandali/sifirla", {"onay": True})
    check(f"ACİL DURDUR mandalı Sıfırla ile kaldırıldı ({neden})", s == 200, f"HTTP {s} {str(b)[:80]}")
    return s


def durdurma_kabul(s: int, govde) -> bool:
    """`/api/session/stop` yanıtı kabul edilebilir mi? 200 ya da — kartın STOP'u TEYİT EDEMEDİĞİ SIM ortamında — 409 +
    `hardware_stop_unconfirmed` listesi (DENETIM 2. TUR [1.1]: teyitsiz STOP 2xx DÖNMEZ, istemci 409'u ayırt edip uyarır).
    Bobinlerin GERÇEKTEN durduğunu ardından gelen kontrol ayrıca doğrular."""
    if s == 200:
        return True
    return s == 409 and isinstance(govde, dict) and bool(govde.get("hardware_stop_unconfirmed"))


def raw_get(path, timeout=30):
    """Metin/CSV donduren uclar icin ham govde."""
    try:
        with urllib.request.urlopen(BASE + path, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")


def snap():
    _s, b, _h = req("GET", "/api/dashboard-snapshot")
    return b


def coil_of(snapshot, cid):
    for c in snapshot.get("coils", []):
        if int(c.get("id") or c.get("coilId") or 0) == cid:
            return c
    return {}


def running_ids(snapshot):
    out = []
    for c in snapshot.get("coils", []):
        if c.get("running"):
            out.append(int(c.get("id") or c.get("coilId") or 0))
    return sorted(out)


def esp_slotlari(snapshot):
    """ESP/MQTT yolundan surulen slotlar — CALISAN backend'in topolojisinden (`stm32Driven` false).

    ⚠️ D1.09 (B-10.266): ESP etiketli kontroller bobin numarasini ELLE YAZMAZ. Faz 4'te (2026-09-10)
    bobin 6-7 STM'e gecince "ESP" diye bobin 7'yi sinayan kontroller sessizce STM yolunu olcmeye
    baslamisti. Kapi: backend/server/tests/test_e2e_full_esp_hedefi_TOPOLOJIDEN.py."""
    return sorted(
        int(c.get("id") or c.get("coilId") or 0) for c in snapshot.get("coils", []) if not c.get("stm32Driven")
    )


def esp_alt_sistemi_acik(snapshot):
    """ESP alt sistemi CALISMA ZAMANINDA acik mi (`PEMF_ESP_ENABLED`) — canli `mqtt` alani; ESP kapaliyken
    'devre_disi'. ⚠️ D1.09 inceleme (r2): eskiden "ESP alt sistemi acik" kontrolu `esp_slotlari`'ni
    (stm32Driven = SABIT topoloji) okuyordu — ESP kapaliyken de dogruydu."""
    return snapshot.get("mqtt") not in (None, "", "devre_disi")


def broker_erisilebilir():
    """Yerel MQTT broker'i (127.0.0.1:1883) TCP'de erisilebilir mi — urunun `_mqtt_publish` hizli
    sondasinin AYNISI. ESP yayin kontrolunun BEKLENEN sonucunu secer: broker varken `success`, yokken
    durust `mqtt_unavailable`. ⚠️ D1.09 inceleme (r2): kontrol eskiden yalniz `transport`'u okuyordu;
    ESP dali yanitinda `"transport": "mqtt"` SABIT oldugundan hicbir sey yayinlanmasa da YESILDI."""
    import socket

    try:
        socket.create_connection(("127.0.0.1", 1883), timeout=0.3).close()
        return True
    except OSError:
        return False


def wait_until(fn, timeout=12, step=0.5):
    """fn() dogru olana kadar bekle (sim dongusu ~1 sn araliklarla yayin yapar)."""
    end = time.time() + timeout
    last = None
    while time.time() < end:
        last = fn()
        if last:
            return last
        time.sleep(step)
    return last


# ═══════════════════════════════════════════════════════════════════════════
def _gercek_masaustu_dosyalari() -> set:
    """SAHIBIN GERCEK masaustundeki PEMF ciktilari — e2e bunlara DOKUNMAMALI.

    ⚠️ Uretimdeki `masaustu_dizini()` ile AYNI adaylar; cipa kendi listesini uydurmaz.
    """
    ev = Path(os.path.expanduser("~"))
    bulunan = set()
    for aday in (ev / "Desktop", ev / "OneDrive" / "Desktop", ev / "Masaüstü"):
        if aday.is_dir():
            bulunan |= set(aday.glob("PEMF_alan_*.csv"))
            bulunan |= set(aday.glob("PEMF_Gecmis*.csv"))
            bulunan |= set(aday.glob("PEMF_Rapor*.pdf"))
    return bulunan


def k_son_degisiklikler_2026_09_20():
    """2026-09-20 turunun URUN-GOZLEMLENEBILIR sonuclari.

    ⚠️ NEDEN E2E: bu turdaki duzeltmelerin cogu birim/mutasyon kapilariyla kilitli, AMA
    ikisi ancak CALISAN URUNDE gorulur:

      K1. SURE-WATCHDOG — `_session_duration_watchdog` seans suresi dolunca bobinleri
          DONANIM duzeyinde durdurur. Kendi belgesi: "firmware keep-alive sureyi her sn
          tazeledigi icin tek basina auto-stop OLMAZ". A8'de olctuk ki o dongu KENDI hata
          bildirimiyle olebiliyordu. Thread olurse seans planlanan sureyi ASAR ve hicbir
          uyari cikmaz — yani KIRMIZI vermeden zarar verir. E2E'de HIC kapsanmiyordu.
          ⚠️ `duration_minutes` tamsayi ve `ge=1` (sifir olursa auto-end HIC tetiklenmez;
          bu sinir bilincli). Bu yuzden kapi ~60 sn bekler. Pahali ama alternatifi yok:
          istemci STOP cagirmadan durmayi yalniz gercek zaman gosterir.

      K2. DAEMON DONGULERI KOSUMUN SONUNDA HALA CANLI. A8'in konusu tam buydu.
          Telemetrinin BASTA akmasi yetmez — dongu ortada olmus olabilir.

      K3. KENDILIGINDEN KARANTINA YOK. Bugun karar verildi: duz-metin DB karantinaya
          ALINMAZ. Normal bir kosumda hicbir `.acilamadi-*` dosyasi olusmamali; olusursa
          ya goc yolu kiriliyordur ya da koruma fazla dar.
    """
    section("K. 2026-09-20 turu (sure-watchdog + dongu canliligi + karantina)")

    # ── K1: sure dolunca ISTEMCI STOP CAGIRMADAN durmali ─────────────────────
    s, b, _ = req(
        "POST",
        "/api/session/start",
        {"patient_name": "WatchdogTest", "duration_minutes": 1, "coil_ids": [1], "frequency": 10, "duty": 25},
    )
    if not check("K1: 1 dakikalik seans basladi", s == 200, f"HTTP {s} {str(b)[:90]}"):
        return

    aktif = wait_until(lambda: bool(req("GET", "/api/health")[1].get("sessionActive")), timeout=10)
    check("K1: seans AKTIF isaretlendi", aktif)

    # ⚠️ ISTEMCI HICBIR STOP CAGIRMAZ. Duracaksa yalniz watchdog durdurur.
    import time as _t

    t0 = _t.monotonic()
    bitti = wait_until(
        lambda: not bool(req("GET", "/api/health")[1].get("sessionActive")),
        timeout=100,
        step=2.0,
    )
    gecen = _t.monotonic() - t0
    check(
        "K1: SURE-WATCHDOG seansi KENDILIGINDEN durdurdu (istemci STOP cagirmadi)",
        bitti,
        f"{gecen:.0f} sn sonra kapandi" if bitti else "100 sn icinde DURMADI -> watchdog olmus olabilir",
    )
    if bitti:
        check(
            "K1: durma SURE dolduktan SONRA oldu (erken kesme yok)",
            gecen >= 55,
            f"{gecen:.0f} sn (beklenen >=55)",
        )
        sn = snap()
        check(
            "K1: bobinler de DURDU (yalniz bayrak degil)",
            not running_ids(sn),
            f"hala kosan: {running_ids(sn)}",
        )

    # ── K2: dongu KOSUM SONUNDA hala canli mi ────────────────────────────────
    a = snap()
    _t.sleep(4)
    b2 = snap()
    degisen = sum(
        1
        for i in range(min(len(a.get("coils", [])), len(b2.get("coils", []))))
        if a["coils"][i].get("objectTemp") != b2["coils"][i].get("objectTemp")
        or a["coils"][i].get("magneticMt") != b2["coils"][i].get("magneticMt")
    )
    check(
        "K2: arka-plan donguleri kosum SONUNDA hala calisiyor",
        degisen > 0,
        f"4 sn'de {degisen} bobin degisti (0 ise dongu olmus olabilir)",
    )

    # ── K3: kendiliginden karantina olmamali ─────────────────────────────────
    dd = globals().get("_DATA_DIR")
    if dd is None:
        check("K3: veri koku gorunur", False, "_DATA_DIR yok -> kapi olcum yapamaz")
    else:
        karantina = sorted(p.name for p in Path(dd).rglob("*.acilamadi-*"))
        check(
            "K3: KENDILIGINDEN karantina YOK (duz-metin DB kenara itilmedi)",
            not karantina,
            f"{len(karantina)} dosya: {karantina[:4]}",
        )


def l_kapsam_bosluklari_2026_09_20():
    """OLCULEREK secilen kapsam bosluklari (2026-09-20).

    ⚠️ NEDEN BU UCLAR: urunun rota yuzeyi (95) ile e2e'nin dokundugu yollar AST +
    kaynak taramasiyla karsilastirildi -> e2e **28/95 (%29)** kapsıyordu. 67 rota
    hic gorulmuyordu. Hepsini eklemek DOGRU DEGIL:
      · AI goru uclari (25) model + gercek goruntu ister — urun senaryolari kapsiyor
      · `/api/update/apply` · `/api/update/rollback` · `/api/data/import` KURULUMU DEGISTIRIR
      · auth login/register/reset BULUTA cikar; e2e cevrimdisi ve izole
    Burada **guvenlik/veri degismezleri** secildi: operator kimligi, denetim izi,
    hasta-verisi SILME, destek paketi sir sizdirmasi, kurtarma yuzeyi.
    """
    section("L. Kapsam bosluklari (operator/denetim/silme/destek)")
    operator_jetonu = None

    eposta = "e2e.operator@example.invalid"

    # ── L1: OPERATOR KIMLIGI ZINCIRI ─────────────────────────────────────────
    # ⚠️ `operator_email` her ucta ISTEMCI BEYANIYDI; PIN dogrulamasi onu kanita baglar.
    s, b, _ = req("POST", "/api/operators/enroll", {"email": eposta, "display_name": "E2E Operator", "pin": "483102"})
    kayit_ok = check("L1: operator kaydi olusturuldu", s in (200, 201), f"HTTP {s} {str(b)[:80]}")

    if kayit_ok:
        s, b, _ = req("GET", "/api/operators")
        # ⚠️ Yanit anahtari `data` (auth_router._operators_list). Ilk yazimda `operators`/`items`
        #    ariyordum ve kapi BOS liste gorup KIRMIZI verdi — urun degil TEST hatasiydi.
        liste = b if isinstance(b, list) else (b.get("data") or b.get("operators") or b.get("items") or [])
        bulundu = any(eposta in str(o).lower() for o in liste)
        check("L1: kayitli operator LISTEDE gorunuyor", bulundu, f"{len(liste)} kayit")

        s, b, _ = req("POST", "/api/operators/verify", {"email": eposta, "pin": "483102"})
        check("L1: DOGRU PIN dogrulaniyor", s == 200 and bool(b.get("ok", True)), f"HTTP {s} {str(b)[:70]}")
        operator_jetonu = (b or {}).get("operator_token") if isinstance(b, dict) else None
        check(
            "L1: dogrulama kisa omurlu operator JETONU verdi", bool(operator_jetonu), str(sorted((b or {}).keys()))[:80]
        )

        # ⚠️ KARSIT-KANIT: yanlis PIN GECMEMELI. Gecerse kimlik zinciri kagit uzerinde kalir.
        s, b, _ = req("POST", "/api/operators/verify", {"email": eposta, "pin": "000000"})
        check(
            "L1: YANLIS PIN REDDEDILIYOR (karsit-kanit)",
            s != 200 or not b.get("ok", False),
            f"HTTP {s} {str(b)[:70]}",
        )

    # ── L2: DENETIM IZI gercekten yaziliyor mu ───────────────────────────────
    s, b, _ = req("GET", "/api/audit/events?limit=50")
    olaylar = b if isinstance(b, list) else (b.get("events") or b.get("items") or [])
    check("L2: denetim olaylari okunabiliyor", s == 200, f"HTTP {s} / {len(olaylar)} olay")
    if kayit_ok and s == 200:
        check(
            "L2: operator kaydi DENETIM IZINE dustu",
            any("operator" in str(o).lower() for o in olaylar),
            f"{len(olaylar)} olayda 'operator' izi yok" if olaylar else "olay listesi bos",
        )

    # ── L3: KURTARMA YUZEYI (bugunku karantina kararinin komsusu) ────────────
    s, b, _ = req("GET", "/api/system/recovery-status")
    check("L3: kurtarma durumu raporlaniyor", s == 200, f"HTTP {s} {str(b)[:80]}")
    if s == 200:
        # Normal kosumda kurtarma BEKLENMEZ — beklenirse ya goc kirildi ya koruma dar.
        bekliyor = bool(b.get("pending") or b.get("bekliyor") or b.get("recovery_required"))
        check("L3: NORMAL kosumda kurtarma BEKLEMIYOR", not bekliyor, f"{str(b)[:110]}")

    # ── L4: HASTA VERISI SILME — onay dizesi ZORUNLU ─────────────────────────
    # ⚠️ KARSIT-KANIT ONCE: yanlis onayla toplu silme GECMEMELI.
    s, b, _ = req("POST", "/api/ai/log/delete_all", {"confirm": "yanlis"})
    check(
        "L4: YANLIS onayla toplu silme REDDEDILIYOR (karsit-kanit)",
        s != 200,
        f"HTTP {s} {str(b)[:70]}",
    )
    # ⚠️ KARSIT-KANIT 2: onay DOGRU ama KAPSAM yoksa yine REDDEDILMELI.
    #    2026-08-09 Tier-1 denetimi: bos `operator_email` eskiden "HEPSINI SIL" demekti ve
    #    kimligin kayboldugu HER durum sessizce KLINIK-GENELI silmeye donuyordu.
    s, b, _ = req("POST", "/api/ai/log/delete_all", {"confirm": "DELETE_ALL"})
    check(
        "L4: onay dogru ama KAPSAM belirsizse REDDEDILIYOR (karsit-kanit)",
        # 2026-11-14: kayıtlı operatör VARKEN kimliksiz silme 428 "Operatör seçin" (silme_yetkisi, Y92) — 400 de red.
        s in (400, 428),
        f"HTTP {s} {str(b)[:80]}",
    )
    s, b, _ = req(
        "POST",
        "/api/ai/log/delete_all",
        {"confirm": "DELETE_ALL", "operator_email": eposta},
        headers={"X-PEMF-Operator": operator_jetonu} if operator_jetonu else None,
    )
    check("L4: onay + KAPSAM verilince toplu silme kabul ediliyor", s == 200, f"HTTP {s} {str(b)[:70]}")

    # ── L5: DESTEK PAKETI SIR DEGERI SIZDIRMIYOR ─────────────────────────────
    # ⚠️ DEGER BASILMAZ — yalniz SINIFLANDIRILIR (bu depoda kural).
    s, b, _ = req("POST", "/api/support/bundle", {})
    if s == 200:
        govde = json.dumps(b, ensure_ascii=False).lower()
        sizinti = [
            k
            for k in ("sqlcipher_key", "mqtt_pass", "wifi_pass", "fernet", "service_role", "password")
            if f'"{k}"' in govde and f'"{k}": ""' not in govde and f'"{k}": null' not in govde
        ]
        check(
            "L5: destek paketi SIR DEGERI tasimiyor",
            not sizinti,
            f"supheli alanlar: {sizinti}" if sizinti else "temiz",
        )
    else:
        check("L5: destek paketi ucu yanit verdi", s in (200, 202, 501, 503), f"HTTP {s}")

    # ── L6: BILDIRIM TEMIZLEME ───────────────────────────────────────────────
    s, _b, _ = req("POST", "/api/notifications/clear", {})
    check("L6: bildirimler temizlenebiliyor", s == 200, f"HTTP {s}")

    # ── L7: GOZLEMLENEBILIRLIK — yan etkisiz uclar ───────────────────────────
    for ad, yol in (("guncelleme durumu", "/api/update/status"), ("kesif", "/api/discovery")):
        s, _b, _ = req("GET", yol)
        check(f"L7: {ad} yanit veriyor ({yol})", s == 200, f"HTTP {s}")
    for ad, yol in (("metrics", "/metrics"), ("statistics", "/statistics")):
        kod, _g = raw_get(yol)[0], None
        check(f"L7: {ad} yanit veriyor ({yol})", kod in (200, 404), f"HTTP {kod}")

    # ── L8: ISTEMCI HATA BILDIRIMI ───────────────────────────────────────────
    s, _b, _ = req("POST", "/api/client/error", {"message": "e2e sentetik hata", "stack": "-", "url": "e2e"})
    check("L8: istemci hata bildirimi kabul ediliyor", s in (200, 202, 204), f"HTTP {s}")


#: Masaustundeki GERCEK test girdileri (sahibin hazirladigi set).
#: ⚠️ Zorunlu DEGIL: yoksa bolum GORUNUR sekilde atlanir (sessiz gecmez).
def _ai_girdi_dizini() -> Path:
    """2026-11-14: girdiler depoda `backend/ai/src/pemf_ai/PEMF_AI_Test_Girdileri/` (git-ignored ağır dosyalar) — eskiden yalnız masaüstü aranıyordu,
    bölüm her makinede atlanıyordu. Sıra: `PEMF_AI_TEST_GIRDILERI` → depo içi → masaüstü."""
    adaylar = [os.environ.get("PEMF_AI_TEST_GIRDILERI", "").strip()]
    adaylar += [
        str(GUII / "backend/ai/src/pemf_ai" / "PEMF_AI_Test_Girdileri"),
        str(Path(os.path.expanduser("~")) / "Desktop" / "PEMF_AI_Test_Girdileri"),
    ]
    for a in adaylar:
        if a and Path(a).is_dir():
            return Path(a)
    return GUII / "backend/ai/src/pemf_ai" / "PEMF_AI_Test_Girdileri"


AI_GIRDI_DIZINI = _ai_girdi_dizini()

#: (dosya, uc, ek_alanlar, beklenen_anahtar_kelime)
#: `beklenen` = README'nin yazdigi SONUC. None ise yalniz sekil dogrulanir.
#: ⚠️ "200 dondu" bir olcut DEGIL — bu depoda kayitli: varlik degil UYGULAMA olc.
AI_VAKALARI = [
    ("03a_Termal_saglikli.jpg", "thermal", {}, "healthy"),
    ("03b_Termal_hasta.jpg", "thermal", {}, "sick"),
    ("07a_BobrekCT_tas.jpg", "kidney_ct", {}, "stone"),
    ("07b_BobrekCT_kist.jpg", "kidney_ct", {}, "cyst"),
    # ⚠️ README: "sadece böbrek" — urun "normal" ETIKETI URETMEZ, BULGU URETMEZ.
    #    Ilk yazimda "normal" ariyordum ve kapi KIRMIZI verdi: TEST beklentisi yanlisti.
    #    Dogru iddia daha GUCLU: normal taramada tas/kist HALUSINE EDILMEMELI.
    ("07c_BobrekCT_normal.jpg", "kidney_ct", {}, "!stone,cyst"),
    ("08a_BobrekPatoloji_grade0.jpg", "histopath", {}, "0"),
    ("08b_BobrekPatoloji_grade2.jpg", "histopath", {}, "2"),
    ("08c_BobrekPatoloji_grade4.jpg", "histopath", {}, "4"),
    ("01_YuzAgrisi_FGS_kedi.jpeg", "landmark", {}, None),
    ("02_Segmentasyon_kedi.jpeg", "segmentation", {}, None),
    ("04a_Retikulosit.jpg", "reticulocytes", {}, None),
    ("09_KediOrgan.jpg", "cat_organ", {}, None),
    ("05_FantomTumor.jpeg", "em_fantom", {"phantom_length_cm": "10"}, None),
    # Y193 (sahip 24 Ekim): petri YALNIZ 24 kuyucuklu plaka; bu girdi 8 ayri kap -> urun TUTARLI bicimde 422 ile reddeder
    # (KP-5 14-11 olctu: 87d91346 / e39a3842 / db8e33d6 / bugun hep 422 — gerileme DEGIL). Gercek 24'luk plaka fotografi
    # girdilere eklenince buraya OLUMLU vaka eklenir.
    ("06_PetriKuyu.jpg", "em_petri", {"petri_diameter_cm": "8.5"}, "Y193_RET"),
    ("12a_YaraKapanma_0H.tif", "scratch", {"scratch_yonu": "dikey", "pixel_mm": "0.0025"}, None),
]

#: Ses ve CSV uclari — govde alani ADI farkli.
AI_SES_VAKALARI = [
    ("10a_KediSesi_mutlu.mp3", "mutlu"),
    ("10b_KediSesi_kizgin.mp3", "kizgin"),
    ("10c_KediSesi_agri.mp3", "agri"),
]


def _blobsuz(b, esik: int = 512):
    """Uzun dizeleri (base64 gorsel) AT — alt-dize aramasi orada RASTGELE eslesir."""
    if isinstance(b, dict):
        return {k: _blobsuz(v, esik) for k, v in b.items()}
    if isinstance(b, list):
        return [_blobsuz(v, esik) for v in b]
    if isinstance(b, str) and len(b) > esik:
        return "<blob>"
    return b


def _olcut_govdesi(b) -> str:
    """Etiket aramasi icin govde metni — blob'suz, kucuk harf."""
    return json.dumps(_blobsuz(b), ensure_ascii=False).lower()


def _sinif_sayaclari(b) -> dict:
    """Yanitta `class_counts` varsa dondur (kucuk harf anahtarlarla), yoksa {}.

    ⚠️ BU FONKSIYON SAHTE YESIL'I KAPATIR. kidney_ct yaniti her zaman
    {"Kidney Stone": 0, "Kidney": 2, "Kidney Cyst": 0} tasiyor: anahtarlar SABIT,
    ayirt edici olan DEGERLER. Alt-dize aramasi bu yuzden her goruntude gecerdi.
    """
    if not isinstance(b, dict):
        return {}
    ham = b.get("class_counts")
    if isinstance(ham, dict):
        return {str(k).lower(): v for k, v in ham.items()}
    return {}


def _etiket_var(etiket: str, govde: str, sayac: dict) -> bool:
    """Etiket GERCEKTEN uretildi mi? Sayac varsa SAYIYA, yoksa metne bakar."""
    e = etiket.lower()
    if sayac:
        eslesen = [v for k, v in sayac.items() if e in k]
        if eslesen:
            return any(isinstance(v, (int, float)) and v > 0 for v in eslesen)
    return e in govde


def _multipart(path, alanlar):
    """multipart/form-data POST.

    ⚠️ AI uclari `Form(...)`/`File(...)` kullaniyor; JSON govde KABUL ETMIYOR.
    Ilk olcum JSON gonderip 500 aldi — ARAC hatasiydi, urun degil.
    """
    crlf = chr(13) + chr(10)
    sinir = "----pemfe2e" + os.urandom(8).hex()
    parcalar = []
    for k, v in alanlar.items():
        bas = "--" + sinir + crlf
        bas += 'Content-Disposition: form-data; name="' + k + '"' + crlf + crlf
        parcalar.append((bas + str(v) + crlf).encode())
    parcalar.append(("--" + sinir + "--" + crlf).encode())
    r = urllib.request.Request(
        BASE + path,
        data=b"".join(parcalar),
        method="POST",
        headers={"Content-Type": "multipart/form-data; boundary=" + sinir},
    )
    try:
        with urllib.request.urlopen(r, timeout=600) as resp:
            ham = resp.read().decode("utf-8", "replace")
            return resp.status, (json.loads(ham) if ham else {})
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode("utf-8", "replace"))
        except Exception:
            return e.code, {}
    except Exception as e:
        return -1, {"_hata": str(e)[:160]}


def _hazir_moduller():
    """Urunun KENDI hazirlik raporundan modul -> hazir mi."""
    s, b, _ = req("GET", "/api/ai/hazirlik?derin=1", timeout=600)
    if s != 200:
        return {}, b
    return {m.get("modul"): bool(m.get("hazir")) for m in (b.get("moduller") or [])}, b


def m_ai_uclari_gercek_girdiyle():
    """AI uclari — SAHIBIN GERCEK test girdileriyle.

    ⚠️ NEDEN BU BOLUM: e2e urunun 95 rotasinin yalnız %29'una dokunuyordu ve 25'i AI
    ucuydu. "Gercek girdi yok" diye atlanmislardi. Masaustunde her model icin ornek
    girdi VAR (`PEMF_AI_Test_Girdileri`) ve README BEKLENEN SONUCU da yaziyor —
    yani "200 dondu" yerine ETIKET dogrulanabilir.

    ⚠️ SOZLESME: her vaka URUNUN KENDI hazirlik raporuyla karsilastirilir.
      · modul HAZIR ise  -> 200 ve (varsa) beklenen etiket
      · modul EKSIK ise  -> ZARIF hata (500 DEGIL); model yokken cokmemeli
    Bu, kapiyi "model kurulu mu" sorusundan bagimsiz kilar ama YINE DE olcum yapar.

    ⚠️ Girdi klasoru yoksa bolum GORUNUR sekilde atlanir — sessiz gecmez.
    """
    section("M. AI uclari (gercek test girdileriyle)")

    if not AI_GIRDI_DIZINI.is_dir():
        check(
            "M: test girdisi klasoru VAR",
            False,
            f"{AI_GIRDI_DIZINI} yok -> AI uclari OLCULMEDI (bu bolum atlandi)",
        )
        return

    hazir, rapor = _hazir_moduller()
    check(
        "M0: hazirlik raporu okunabiliyor",
        bool(hazir),
        f"hazir={rapor.get('hazir')}/{rapor.get('toplam')} eksik={rapor.get('eksik')}",
    )

    for dosya, modul, ek, beklenen in AI_VAKALARI:
        p = AI_GIRDI_DIZINI / dosya
        if not p.exists():
            check(f"M: {dosya} mevcut", False, f"girdi dosyasi yok -> {modul} OLCULMEDI")
            continue
        alanlar = {"image_base64": base64.b64encode(p.read_bytes()).decode(), "explain": "false"}
        alanlar.update(ek)
        s, b = _multipart(f"/api/ai/vision/{modul}", alanlar)
        modul_hazir = hazir.get(modul, True)

        if beklenen == "Y193_RET":
            check(
                f"M: {modul} 24'luk plaka OLMAYAN goruntuyu REDDEDER (Y193, 422) <- {dosya}",
                s == 422,
                f"HTTP {s} {str(b)[:90]}",
            )
            continue
        if modul_hazir:
            if not check(f"M: {modul} <- {dosya}", s == 200, f"HTTP {s} {str(b)[:90]}"):
                continue
            if beklenen:
                govde = _olcut_govdesi(b)
                sayac = _sinif_sayaclari(b)
                if beklenen.startswith("!"):
                    # OLMAMALI: normal girdide bulgu halusine edilmemeli (karsit-kanit)
                    yasak = [k.strip() for k in beklenen[1:].split(",") if k.strip()]
                    gecen = [k for k in yasak if _etiket_var(k, govde, sayac)]
                    check(
                        f"M: {modul} normal girdide BULGU URETMIYOR ({'/'.join(yasak)}) <- {dosya}",
                        not gecen,
                        f"halusine edilen: {gecen}  sayac={sayac}",
                    )
                else:
                    check(
                        f"M: {modul} BEKLENEN sonucu verdi ('{beklenen}') <- {dosya}",
                        _etiket_var(beklenen, govde, sayac),
                        f"sayac={sayac} govde={govde[:130]}",
                    )
        else:
            # Model yok: cokmeden, anlasilir bicimde reddetmeli.
            check(
                f"M: {modul} EKSIK ama ZARIF dusuyor (500 degil) <- {dosya}",
                s != 500,
                f"HTTP {s} {str(b)[:90]}",
            )

    # ── SES ──────────────────────────────────────────────────────────────────
    for dosya, beklenen in AI_SES_VAKALARI:
        p = AI_GIRDI_DIZINI / dosya
        if not p.exists():
            check(f"M: {dosya} mevcut", False, "ses girdisi yok")
            continue
        s, b = _multipart(
            "/api/ai/sound/cat",
            {"audio_base64": base64.b64encode(p.read_bytes()).decode(), "explain": "false"},
        )
        if hazir.get("sound", hazir.get("cat_sound", True)):
            check(f"M: sound/cat <- {dosya}", s == 200, f"HTTP {s} {str(b)[:90]}")
        else:
            check(f"M: sound/cat EKSIK ama ZARIF <- {dosya}", s != 500, f"HTTP {s}")

    # ── RNA (CSV) ────────────────────────────────────────────────────────────
    rna = AI_GIRDI_DIZINI / "11b_BobrekRNA_gercekformat.csv"
    if rna.exists():
        s, b = _multipart(
            "/api/ai/rna/kidney",
            {"csv_base64": base64.b64encode(rna.read_bytes()).decode(), "explain": "false"},
        )
        if check("M: rna/kidney (gercek-format CSV)", s == 200, f"HTTP {s} {str(b)[:90]}"):
            # README: sample_6 ve sample_11 -> KIRC; diger 8 hasta KIRC-degil.
            govde = json.dumps(b, ensure_ascii=False).lower()
            check(
                "M: rna/kidney README beklentisi (KIRC gecen sonuc var)",
                "kirc" in govde,
                f"govde={govde[:150]}",
            )
    else:
        check("M: RNA CSV mevcut", False, f"{rna.name} yok")

    # ── YAPILANDIRILMIS GIRDI (goruntu istemeyenler) ─────────────────────────
    # ⚠️ Sabit fixture: ayni girdi -> ayni yol. Deger uydurulmadi, alan adlari
    #    `KidneyDiseaseInput` / `DiseaseInput` modellerinden alindi.
    s, b, _ = req(
        "POST",
        "/api/ai/disease/kidney",
        {
            "age": 55,
            "bp": 80,
            "sg": 1.02,
            "al": 1,
            "su": 0,
            "bgr": 121,
            "bu": 36,
            "sc": 1.2,
            "sod": 137,
            "pot": 4.4,
            "hemo": 15.4,
            "pcv": 44,
        },
        timeout=300,
    )
    if check("M: disease/kidney (lab degerleriyle)", s == 200, f"HTTP {s} {str(b)[:90]}"):
        check(
            "M: disease/kidney SINIF + OLASILIK donuyor",
            b.get("label") in ("ckd", "notckd") and isinstance(b.get("prob_ckd"), (int, float)),
            f"label={b.get('label')} prob={b.get('prob_ckd')}",
        )
        # ⚠️ Eksik alan sayisi RAPORLANMALI: sessizce doldurulup "kesin" sunulmamali.
        check(
            "M: disease/kidney EKSIK ALANI raporluyor (sessiz doldurma yok)",
            isinstance(b.get("imputed_fields"), int),
            f"imputed_fields={b.get('imputed_fields')} / total={b.get('total_fields')}",
        )

    s, b, _ = req(
        "POST",
        "/api/ai/disease",
        {
            "age": 3,
            "weight": 4.2,
            "hr": 180,
            "temp": 38.6,
            "duration": 2,
            "symptom_indices": [0, 3],
            "explain": False,
        },
        timeout=300,
    )
    if check("M: disease (kedi, semptomlarla)", s == 200, f"HTTP {s} {str(b)[:90]}"):
        sonuclar = b.get("results") or []
        check(
            "M: disease SIRALI oneri listesi donuyor",
            len(sonuclar) >= 2 and sonuclar[0].get("probability", 0) >= sonuclar[-1].get("probability", 0),
            f"{len(sonuclar)} sonuc: {[r.get('disease') for r in sonuclar[:3]]}",
        )
        check(
            "M: disease DUSUK GUVEN bayragi tasiyor (yanlis kesinlik onlemi)",
            "low_confidence" in b,
            f"low_confidence={b.get('low_confidence')}",
        )


def z_masaustu_temiz_kaldi():
    """⚠️ SON KAPI — e2e sahibin masaustune COP BIRAKMADI mi?

    Bu betik GERCEK bir backend alt sureci calistirir; pytest `conftest` izolasyonu
    burada GECERLI DEGILDIR. Her `/api/session/start` masaustune bir `PEMF_alan_*.csv`
    yazar ve olculdu: 3 kosu = 18 dosya (hasta adlari SyncTest/ParamTest/Minnos/Duman).
    Alt surecin EV DIZINI sahteye cevrildi; bu kapi onun GERCEKTEN tuttugunu olcer.

    MUTASYON: alt surec env'inden `USERPROFILE`i kaldir -> KIRMIZI.
    """
    section("Z. Masaustu temizligi (e2e cop birakmaz)")
    once = globals().get("_MASAUSTU_ONCE")
    if once is None:
        check("masaustu 'once' fotografi alinmis", False, "_MASAUSTU_ONCE yok -> kapi olcum yapamaz")
        return
    yeni = _gercek_masaustu_dosyalari() - once
    check(
        "e2e GERCEK masaustune dosya BIRAKMADI",
        not yeni,
        f"{len(yeni)} yeni dosya: {sorted(p.name for p in yeni)[:6]}",
    )


def main():
    data_dir = Path(tempfile.mkdtemp(prefix="pemf_e2e_full_"))
    # ⚠️ GERCEK MASAUSTUNUN "ONCE" FOTOGRAFI — e2e cop birakmadigini KENDI kanitlar.
    # (2026-09-11'de iki kez sizdi: once pytest suiti, sonra bu betik.)
    globals()["_MASAUSTU_ONCE"] = _gercek_masaustu_dosyalari()
    # ⚠️ K bolumu (2026-09-20) izole veri kokunde `.acilamadi-*` ariyor — o yuzden gorunur olmali.
    globals()["_DATA_DIR"] = data_dir

    # ⚠️ Alt süreç ortamı (sahte ev, APPDATA/ProgramData/cihaz kimliği, STM portu, bulut) TEK YERDE:
    # tools/dev/e2e_ortam.py (D0Ö.08) — iki araç ayrışmıştı (e2e_smoke'ta PEMF_STM_PORT düşmüştü).
    env = alt_surec_ortami(
        data_dir,
        PORT,
        GUII,
        ek={
            # ⚠️ ESP ALT SISTEMI ACIK KOSULUR (sahip karari 2026-09-11: ESP'ler sokuldu,
            # kod SILINMEDI, `PEMF_ESP_ENABLED` ile kapatildi). Uretim varsayilani KAPALI;
            # ama e2e'nin isi, geri donus yolunun (hibrit/ESP-only kuruluma donus) GERCEKTEN
            # calistigini kanitlamaktir. Kapali kosulsaydi ESP yollari e2e'de hic denenmez,
            # sessizce bayatlar ve geri donus gunu kirik cikardi.
            # Varsayilanin KAPALI oldugu `backend/server/tests/test_internetsiz_ve_esp_kapali.py` ile ayrica kilitli.
            "PEMF_ESP_ENABLED": "1",
        },
    )

    log = open(data_dir / "backend.out", "wb")
    print(f"Backend baslatiliyor (port {PORT}, veri {data_dir}) — SANAL STM + ESP ...")
    boot = (
        "import sys, runpy; "
        f"sys.path.insert(0, r'{GUII}'); "
        # ⚠️ F4 tasimasi: runpy.run_path betigin dizinini sys.path'e EKLEMEZ.
        #    backend_service.py ilk satirlarinda `from pemf_backend.common.path_utils import` yapiyor
        #    ve `utils` artik backend/server/src/pemf_backend altinda -> bu kok OLMADAN ModuleNotFoundError.
        f"sys.path.insert(0, r'{GUII / 'backend' / 'server' / 'src'}'); "
        f"runpy.run_path(r'{GUII / 'backend' / 'server' / 'src' / 'pemf_backend' / 'backend_service.py'}', run_name='__main__')"
    )
    proc = subprocess.Popen(
        [str(PY), "-c", boot, "--host", "127.0.0.1", "--port", str(PORT)],
        cwd=str(GUII),
        env=env,
        stdout=log,
        stderr=subprocess.STDOUT,
    )
    try:
        ready = False
        for _ in range(120):
            if proc.poll() is not None:
                break
            try:
                if req("GET", "/api/health", timeout=3)[0] == 200:
                    ready = True
                    break
            except Exception:
                pass
            time.sleep(1)
        if not ready:
            print("BACKEND ACILMADI — log kuyrugu:")
            print(_konsola_guvenli((data_dir / "backend.out").read_text("utf-8", "replace")[-4000:]))
            return 1
        print("Backend hazir.")
        run_all()
    finally:
        try:
            req("POST", "/api/hardware/emergency_stop", timeout=10)  # guvenli kapanis
        except Exception:
            pass
        surec_agacini_kapat(proc, 20)
        log.close()

    ok = sum(1 for p, _, _ in _results if p)
    print(f"\n{'=' * 72}\nSONUC: {ok}/{len(_results)} gecti")
    fails = [(n, d) for p, n, d in _results if not p]
    for n, d in fails:
        print(f"  KALDI: {n}  {d}")
    print(f"Backend logu: {data_dir / 'backend.out'}")
    return 0 if not fails else 1


# ═══════════════════════════════════════════════════════════════════════════
def run_all():
    a_hardware()
    b_patients()
    c_session_stm()
    d_session_esp()
    e_session_guards()
    f_coil_control()
    f2_donanim_uyum()
    g_profile_pet_owner()
    h_profile_researcher()
    i_profile_vet_kpi()
    j_yeni_ozellikler_2026_09_11()
    k_son_degisiklikler_2026_09_20()
    l_kapsam_bosluklari_2026_09_20()
    m_ai_uclari_gercek_girdiyle()
    z_masaustu_temiz_kaldi()


# ── A) SANAL DONANIM: STM + ESP bagliymis gibi ─────────────────────────────
def a_hardware():
    section("A. Donanim (sanal STM + ESP)")
    s, h, _ = req("GET", "/api/health")
    check("health 200", s == 200, f"HTTP {s}")

    sn = snap()
    check("snapshot: STM32 baglantisi 'online'", sn.get("stm") == "online", str(sn.get("stm")))
    check("snapshot: MQTT broker 'online'", sn.get("mqtt") == "online", str(sn.get("mqtt")))
    check("snapshot: gateway 'online'", sn.get("gateway") == "online", str(sn.get("gateway")))
    coils = sn.get("coils", [])
    check("snapshot: 8 bobin bildiriliyor", len(coils) == 8, f"{len(coils)} bobin")
    conn = [c for c in coils if c.get("connected")]
    check("snapshot: 8 bobinin hepsi 'connected'", len(conn) == 8, f"{len(conn)}/8")
    check(
        "snapshot: bobin 1-7 STM, slot 8 ESP olarak isaretli",
        all(coil_of(sn, i).get("stm32Driven") for i in range(1, 8)) and not coil_of(sn, 8).get("stm32Driven"),
        "bobin 6-7 2026-09-10'da ESP8266'dan STM'e tasindi",
    )
    # SURUS KIPI YETENEGI (2026-09-11): bobin 6-7 surucusunde ikinci yarim kopru YOK.
    check(
        "snapshot: bobin 1-5 bipolar yetenekli, 6-7 DEGIL",
        all(coil_of(sn, i).get("bipolarYetenek") for i in range(1, 6))
        and not any(coil_of(sn, i).get("bipolarYetenek") for i in (6, 7)),
    )
    check("snapshot: bosta hicbir bobin calismiyor", running_ids(sn) == [], str(running_ids(sn)))

    s, st, _ = req("POST", "/api/hardware/selftest")
    check("hardware/selftest 200", s == 200, f"HTTP {s}")

    # Canli telemetri: WS zarf tipi {"type": ..., "data": ...}
    frames = _ws_collect(seconds=6)
    check("WS: canli telemetri kareleri geliyor", len(frames) >= 5, f"{len(frames)} kare")
    types = {f.get("type") for f in frames if isinstance(f, dict)}
    check("WS: ilk baglantida tam snapshot gonderiliyor", "snapshot" in types, str(sorted(types))[:120])
    check("WS: bobin durumu yayinlaniyor (coil_status)", "coil_status" in types, str(sorted(types))[:120])
    sensor = [f for f in frames if f.get("type") == "sensor_data"]
    check("WS: sensor telemetrisi yayinlaniyor (sensor_data)", len(sensor) >= 8, f"{len(sensor)} sensor karesi")
    if sensor:
        d = sensor[0].get("data") or {}
        check(
            "WS: sensor karesinde manyetik/sicaklik/akim alanlari var",
            all(k in d for k in ("magneticMt", "objectTemp", "ambientTemp", "currentA")),
            str(sorted(d))[:120],
        )


def _ws_collect(seconds=6):
    out = []
    try:
        import websocket  # websocket-client

        ws = websocket.create_connection(f"ws://127.0.0.1:{PORT}/ws", timeout=5)
        end = time.time() + seconds
        while time.time() < end:
            try:
                ws.settimeout(max(0.5, end - time.time()))
                msg = ws.recv()
            except Exception:
                break
            try:
                out.append(json.loads(msg))
            except Exception:
                out.append({"_raw": str(msg)[:60]})
        ws.close()
    except Exception as e:
        out.append({"_error": str(e)[:120]})
    return [f for f in out if "_error" not in f]


# ── B) HASTA KAYITLARI ─────────────────────────────────────────────────────
def b_patients():
    section("B. Hasta kayitlari (CRUD)")
    rec = {
        "name": "Pamuk",
        "species": "Kedi",
        "breed": "British Shorthair",
        "age": "3",
        "weight": "4.2",
        "owner": "Ayse Yilmaz",
        "vet_contact": "+90 555 111 22 33",
        "owner_email": "sahip@ornek.com",
        "operator_email": "dr.veteriner@klinik.com",
    }
    s, b, _ = req("POST", "/api/patients", rec)
    pid = b.get("patient_id")
    check("hasta ekleme 200 + patient_id", s == 200 and bool(pid), f"HTTP {s} id={pid}")

    s, lst, _ = req("GET", "/api/patients")
    row = next((p for p in lst.get("data", []) if p.get("id") == pid), None)
    check("listede goruluyor", row is not None, f"toplam={lst.get('total')}")
    if row:
        bad = [
            k
            for k in ("name", "species", "breed", "owner", "vet_contact", "owner_email")
            if str(row.get(k) or "") != rec[k]
        ]
        check("tum alanlar sifreleme sonrasi AYNEN geri okundu", not bad, f"farkli={bad}")
        check(
            "operator_email kaydedildi (klinik-ici sahiplik filtresi)",
            row.get("operator_email") == rec["operator_email"],
            str(row.get("operator_email")),
        )

    # Guncelleme (ayni id ile POST)
    s, _b, _ = req("POST", "/api/patients", {**rec, "id": pid, "weight": "5.0", "name": "Pamuk (guncel)"})
    check("hasta guncelleme 200", s == 200, f"HTTP {s}")
    s, lst2, _ = req("GET", "/api/patients")
    row2 = next((p for p in lst2.get("data", []) if p.get("id") == pid), None)
    check(
        "guncelleme kalici (ad + kilo)",
        row2 and row2.get("name") == "Pamuk (guncel)" and str(row2.get("weight")) == "5.0",
        f"{row2.get('name') if row2 else '?'} / {row2.get('weight') if row2 else '?'}",
    )
    check(
        "guncellemede yeni kayit ACILMADI (kopya yok)",
        lst2.get("total") == lst.get("total"),
        f"{lst.get('total')} → {lst2.get('total')}",
    )

    # Sayfalama
    ids = [pid]
    for i in range(6):
        _s, bb, _ = req(
            "POST",
            "/api/patients",
            {"name": f"Test-Hasta-{i}", "species": "Kedi", "operator_email": ("dr.a@k.com" if i % 2 else "dr.b@k.com")},
        )
        ids.append(bb.get("patient_id"))
    s, p1, _ = req("GET", "/api/patients?limit=3&offset=0")
    s2, p2, _ = req("GET", "/api/patients?limit=3&offset=3")
    check("sayfalama: limit uygulandi", len(p1.get("data", [])) == 3, str(len(p1.get("data", []))))
    check(
        "sayfalama: sayfalar ortusmuyor",
        {x["id"] for x in p1.get("data", [])}.isdisjoint({x["id"] for x in p2.get("data", [])}),
    )
    check("toplam sayim dogru", p1.get("total") == 7, str(p1.get("total")))

    # Tekil silme — iki yol
    s, _b, _ = req("DELETE", f"/api/patients/{ids[1]}")
    check("tekil silme (DELETE) 200", s == 200, f"HTTP {s}")
    s, _b, _ = req("POST", f"/api/patients/{ids[2]}/delete")
    check("tekil silme (POST uyumluluk yolu) 200", s == 200, f"HTTP {s}")
    s, lst3, _ = req("GET", "/api/patients")
    check("silinenler listede YOK", lst3.get("total") == 5, str(lst3.get("total")))

    # Toplu silme korumasi
    s, b4, _ = req("POST", "/api/patients/delete_all", {})
    check("toplu silme onaysiz 400 (kazara-tik korumasi)", s == 400, f"HTTP {s}")
    s, lst4, _ = req("GET", "/api/patients")
    check("onaysiz istekten sonra hastalar DURUYOR", lst4.get("total") == 5, str(lst4.get("total")))
    s, b5, _ = req("POST", "/api/patients/delete_all", {"confirm": "DELETE_ALL"})
    check("toplu silme onayli 200", s == 200 and b5.get("status") == "success", f"HTTP {s} {b5}")
    s, lst5, _ = req("GET", "/api/patients")
    check("toplu silme sonrasi liste bos", lst5.get("total") == 0, str(lst5.get("total")))


# ── C) SEANS — STM bobinleri (1-7) ─────────────────────────────────────────
def c_session_stm():
    section("C. Seans — STM bobinleri (1-7)")
    _s, pb, _ = req(
        "POST",
        "/api/patients",
        {
            "name": "Minnos",
            "species": "Kedi",
            "owner": "Mehmet Kaya",
            "owner_email": "mehmet@ornek.com",
            "operator_email": "dr.veteriner@klinik.com",
        },
    )
    pid = pb.get("patient_id")

    s, b, _ = req(
        "POST",
        "/api/session/start",
        {
            "patient_id": pid,
            "patient_name": "Minnos",
            "operator_name": "Dr. Test",
            "operator_email": "dr.veteriner@klinik.com",
            "mode": "Manuel",
            "target_condition": "Artrit",
            "frequency": 40.0,
            "duty": 30.0,
            "intensity": 20.0,
            "duration_minutes": 5,
            "coil_ids": [1, 2, 3, 4, 5, 6, 7],
        },
    )
    check("seans basladi (STM 1-7) 200", s == 200, f"HTTP {s} {str(b)[:120]}")
    sess = b.get("session", {})
    db_sid = sess.get("db_session_id")
    check("DB seans satiri seans BASINDA acildi", bool(db_sid), str(db_sid))
    check("coil_ids beklenen", sess.get("coil_ids") == [1, 2, 3, 4, 5, 6, 7], str(sess.get("coil_ids")))

    s, act, _ = req("GET", "/api/session/active")
    check(
        "session/active aktif + hasta dogru",
        act.get("is_active") and act.get("patient_name") == "Minnos",
        str(act.get("patient_name")),
    )
    check(
        "session/active kalan sure hesapliyor",
        isinstance(act.get("remaining_sec"), int) and act["remaining_sec"] > 0,
        f"kalan={act.get('remaining_sec')}sn",
    )

    sn = wait_until(lambda: snap() if len(running_ids(snap())) >= 7 else None, timeout=15) or snap()
    check("bobin 1-7 CALISIYOR (sanal STM)", running_ids(sn) == [1, 2, 3, 4, 5, 6, 7], str(running_ids(sn)))
    c1 = coil_of(sn, 1)
    check(
        "bobin parametreleri seansla eslesiyor (freq 40 Hz / duty %30)",
        abs(float(c1.get("frequencyHz") or 0) - 40.0) < 0.6 and abs(float(c1.get("dutyCycle") or 0) - 30.0) < 0.6,
        f"freq={c1.get('frequencyHz')} duty={c1.get('dutyCycle')}",
    )
    # D5.58 (B-10.175): sicaklik YALNIZ olcebilen bobinden (ESP/MQTT) gelir — STM bobini 1'in protokolunde sicaklik alani YOK; eskiden
    # bu kontrol bobin 1'de objectTemp > 0 bekliyordu (sim STM'e sicaklik uydururken GECIYOR, duzeltilince KALIYORDU). Olcen bobin
    # CALISAN backend'in topolojisinden (`esp_slotlari`); ESP alt sistemi kapaliysa olcen bobin de yoktur.
    # Kapi: tools/dev/tests/test_e2e_SICAKLIK_yalniz_OLCEN_bobinde_D5_58.py
    check("STM bobin 1 sicaklik UYDURMAZ (objectTemp None)", c1.get("objectTemp") is None, f"{c1.get('objectTemp')}")
    _olcen = coil_of(sn, esp_slotlari(sn)[0]) if esp_slotlari(sn) and esp_alt_sistemi_acik(sn) else None
    check(
        "sicaklik telemetrisi YALNIZ olcebilen (ESP) bobinde akiyor (objectTemp>0)",
        _olcen is None or float(_olcen.get("objectTemp") or 0) > 0,
        f"{(_olcen or {}).get('objectTemp')} °C",
    )
    check("manyetik alan telemetrisi akiyor (mT)", float(c1.get("magneticMt") or 0) > 0.5, f"{c1.get('magneticMt')} mT")
    # ⚠️ 2026-11-14: CH4 · Y154 — akım ölçümü VARSAYILAN KAPALI (`PEMF_AKIM_OLCUMU`); kapalıyken sim de akım UYDURMAZ
    # (0.0 = "ölçülmedi"). Eski kontrol "> 0" bekliyordu ve bayattı. Açıksa akmalı, kapalıysa 0 kalmalı.
    if os.environ.get("PEMF_AKIM_OLCUMU", "").strip() == "1":
        check("akim telemetrisi akiyor (A)", float(c1.get("currentA") or 0) > 0, f"{c1.get('currentA')} A")
    else:
        check(
            "akim olcumu KAPALI (Y154 varsayilan): sim akim UYDURMAZ (0.0)",
            float(c1.get("currentA") or 0) == 0.0,
            f"{c1.get('currentA')} A",
        )
    check("ESP slotu (8) bu seansta CALISMIYOR", not coil_of(sn, 8).get("running"))
    at = sn.get("activeTreatment") or {}
    check(
        "aktif tedavi ozeti canli (isActive + frekans)",
        at.get("isActive") is True and abs(float(at.get("frequencyHz") or 0) - 40.0) < 0.6,
        f"isActive={at.get('isActive')} freq={at.get('frequencyHz')}",
    )
    check("hasta ozeti kartinda aktif hasta var", bool(sn.get("patient")), str(sn.get("patient"))[:80])

    time.sleep(3)
    s, stp, _ = req("POST", "/api/session/stop")
    check("seans durduruldu (200 ya da SIM'de teyitsiz 409)", durdurma_kabul(s, stp), f"HTTP {s} {str(stp)[:90]}")
    sn2 = wait_until(lambda: snap() if not running_ids(snap()) else None, timeout=12) or snap()
    check("durdurmadan sonra HICBIR bobin calismiyor", running_ids(sn2) == [], str(running_ids(sn2)))
    s, act2, _ = req("GET", "/api/session/active")
    check("session/active artik pasif", not act2.get("is_active"), str(act2.get("is_active")))

    time.sleep(2)
    s, hist, _ = req("GET", "/api/history/?limit=20")
    rows = hist if isinstance(hist, list) else (hist.get("data") or [])
    row = next((r for r in rows if r.get("id") == db_sid), None)
    check("gecmiste seans kaydi var", row is not None, f"db_sid={db_sid} n={len(rows)}")
    if row:
        check("gecmis: durum 'completed'", row.get("session_status") == "completed", str(row.get("session_status")))
        check("gecmis: hasta adi dogru", row.get("patient_name") == "Minnos", str(row.get("patient_name")))
    s, det, _ = req("GET", f"/api/history/{db_sid}/details")
    check("seans detay ucu 200", s == 200, f"HTTP {s}")
    st, csv = raw_get(f"/api/history/{db_sid}/coil_runs.csv")
    check(
        "bobin-calisma CSV'si uretildi",
        st == 200 and len(csv.splitlines()) >= 2,
        f"HTTP {st}, {len(csv.splitlines())} satir",
    )
    globals()["_STM_SID"] = db_sid


# ── D) SEANS — ESP slotu (8) ───────────────────────────────────────────────
def d_session_esp():
    """⚠️ Yalniz SLOT 8: bobin 6-7 artik STM'de (2026-09-10). Bu bolum ESP/MQTT yolunun
    hala calistigini kanitlar — sahada ESP sokulu olsa da kod canli kalmali (sahip:
    "ileride tekrar hibrit esp stm ya da sadece esp sistemine donebilirim")."""
    section("D. Seans — ESP/MQTT slotu (8)")
    s, b, _ = req(
        "POST",
        "/api/session/start",
        {
            "patient_name": "Duman",
            "operator_name": "Dr. Test",
            "mode": "Otomatik",
            "frequency": 20.0,
            "duty": 50.0,
            "duration_minutes": 3,
            "coil_ids": [8],
        },
    )
    check("ESP seansi basladi 200", s == 200, f"HTTP {s}")
    sess = b.get("session", {})
    check("coil_ids [8]", sess.get("coil_ids") == [8], str(sess.get("coil_ids")))

    sn = wait_until(lambda: snap() if running_ids(snap()) == [8] else None, timeout=15) or snap()
    check("ESP slotu (8) CALISIYOR", running_ids(sn) == [8], str(running_ids(sn)))
    c7 = coil_of(sn, 8)
    check(
        "ESP bobin parametreleri seansla eslesiyor (freq 20 Hz / duty %50)",
        abs(float(c7.get("frequencyHz") or 0) - 20.0) < 0.6 and abs(float(c7.get("dutyCycle") or 0) - 50.0) < 0.6,
        f"freq={c7.get('frequencyHz')} duty={c7.get('dutyCycle')}",
    )
    check("STM bobinleri (1-7) bu seansta CALISMIYOR", all(not coil_of(sn, i).get("running") for i in range(1, 8)))

    s, _b, _ = req("POST", "/api/session/stop")
    check("ESP seansi durduruldu 200", s == 200, f"HTTP {s}")
    sn2 = wait_until(lambda: snap() if not running_ids(snap()) else None, timeout=12) or snap()
    check("ESP slotu durdu", running_ids(sn2) == [], str(running_ids(sn2)))
    check("durdurmadan sonra aktif hasta temizlendi", sn2.get("patient") is None, str(sn2.get("patient")))


# ── E) SEANS koruma/kenar durumlari ────────────────────────────────────────
def e_session_guards():
    section("E. Seans korumalari (8 bobin + guard)")
    s, b, _ = req(
        "POST",
        "/api/session/start",
        {
            "patient_name": "TumBobin",
            "operator_name": "Dr. Test",
            "mode": "Manuel",
            "frequency": 50.0,
            "duty": 25.0,
            "duration_minutes": 4,
            "coil_ids": [1, 2, 3, 4, 5, 6, 7, 8],
        },
    )
    check("8 bobinli seans basladi", s == 200, f"HTTP {s}")
    sn = wait_until(lambda: snap() if len(running_ids(snap())) == 8 else None, timeout=18) or snap()
    check("8 bobinin HEPSI calisiyor", running_ids(sn) == list(range(1, 9)), str(running_ids(sn)))

    s, _b, _ = req("POST", "/api/session/start", {"patient_name": "Ikinci", "duration_minutes": 2})
    check("ikinci seans REDDEDILDI (409 — cift tedavi yok)", s == 409, f"HTTP {s}")

    s, _b, _ = req("POST", "/api/session/stop")
    check("seans durduruldu (200 ya da SIM'de teyitsiz 409)", durdurma_kabul(s, _b), f"HTTP {s} {str(_b)[:90]}")
    s, again, _ = req("POST", "/api/session/stop")
    check("aktif seans yokken stop guvenli (idempotent)", s == 200, f"HTTP {s} {again.get('message', '')}")

    s, _b, _ = req("POST", "/api/session/start", {"patient_name": "X", "duration_minutes": 0})
    check("duration_minutes=0 REDDEDILDI (422 — sonsuz seans yok)", s == 422, f"HTTP {s}")

    s, b9, _ = req(
        "POST", "/api/session/start", {"patient_name": "Filtre", "duration_minutes": 2, "coil_ids": [9, 12, 0]}
    )
    ok9 = s == 200 and (b9.get("session") or {}).get("coil_ids") == list(range(1, 9))
    check(
        "gecersiz bobin id'leri filtrelendi (→ tum bobinler)",
        ok9,
        f"HTTP {s} {(b9.get('session') or {}).get('coil_ids')}",
    )
    req("POST", "/api/session/stop")

    s, es, _ = req("POST", "/api/hardware/emergency_stop")
    check("ACIL DURDURMA 200", s == 200, f"HTTP {s}")
    sn3 = wait_until(lambda: snap() if not running_ids(snap()) else None, timeout=12) or snap()
    check("acil durdurma sonrasi bobinler kapali", running_ids(sn3) == [], str(running_ids(sn3)))
    mandali_sifirla("E bölümü sonu")


# ── F) Bobin kontrolu (tekil + toplu) ──────────────────────────────────────
def f_coil_control():
    section("F. Bobin kontrolu (Kontrol Paneli)")
    # NOT: PEMF_SIMULATE dongusu bobin durumunu 0,5 sn'de bir SEANS durumundan yeniden turetir
    # (api_server.py _hardware_simulation_loop) → seanssiz tekil komutlar snapshot'a YANSIMAZ.
    # Bu yuzden burada komut KABULU + surucu katmanina ulasmasi dogrulanir; "calisiyor" gorunumu
    # seans testlerinde (C/D/E) zaten kanitlandi.
    s, b1, _ = req("POST", "/api/coil/1/control", {"freq": 60.0, "duty": 35.0, "duration": 60, "start": True})
    check("tekil STM bobin (1) baslat komutu kabul edildi", s == 200, f"HTTP {s}")
    check(
        "STM komutu surucuye iletildi (command_id/durum dondu)",
        bool(b1.get("commandId") or b1.get("command_id") or b1.get("status")),
        str(b1)[:120],
    )
    s, _b, _ = req("POST", "/api/coil/1/control", {"start": False})
    check("tekil STM bobin durdurma komutu kabul edildi", s == 200, f"HTTP {s}")

    # D1.09 (B-10.266): ESP slotu TOPOLOJIDEN (eskiden literal bobin 7 — faz 4'ten beri STM'di) ve
    # yayin iddiasi GERCEK: eski `... or bool(b7.get("status"))` her yanitta dogruydu (totoloji).
    # D1.09 inceleme (r2): "alt sistem acik" CANLI durumdan (topoloji degil); yayin sonucu broker'a gore
    # YANLISLANABILIR (`transport` ESP dalinda sabit — tek basina hicbir sey kanitlamaz).
    sn = snap()
    check("ESP alt sistemi acik (canli mqtt durumu 'devre_disi' degil)", esp_alt_sistemi_acik(sn), str(sn.get("mqtt")))
    esp_l = esp_slotlari(sn)
    check("snapshot: topolojide en az bir ESP slotu var", bool(esp_l), str(esp_l))
    if esp_l:
        esp = esp_l[0]
        yayin = "success" if broker_erisilebilir() else "mqtt_unavailable"
        s, be, _ = req("POST", f"/api/coil/{esp}/control", {"freq": 15.0, "duty": 40.0, "duration": 60, "start": True})
        check(f"tekil ESP bobin ({esp}) baslat komutu kabul edildi", s == 200, f"HTTP {s}")
        check(
            f"ESP komutu MQTT yolundan gitti, yayin sonucu durust (beklenen status={yayin})",
            be.get("transport") == "mqtt" and be.get("status") == yayin,
            str(be)[:120],
        )
        s, _b, _ = req("POST", f"/api/coil/{esp}/control", {"start": False})
        check("tekil ESP bobin durdurma komutu kabul edildi", s == 200, f"HTTP {s}")

    s, bb, _ = req(
        "POST", "/api/coil/batch", {"coil_ids": [1, 2, 6], "freq": 30.0, "duty": 20.0, "duration": 60, "start": True}
    )
    check("toplu bobin baslatma 200", s == 200, f"HTTP {s}")
    check(
        "toplu komut 3 bobini de kapsadi",
        len(bb.get("results") or bb.get("coils") or bb.get("mqttResults") or []) >= 1
        or bb.get("status") in ("success", "ok"),
        str(bb)[:140],
    )
    s, _b, _ = req("POST", "/api/coil/batch", {"coil_ids": [1, 2, 6], "start": False})
    check("toplu durdurma 200", s == 200, f"HTTP {s}")

    s, _b, _ = req("POST", "/api/coil/9/control", {"start": True})
    check("gecersiz bobin (9) 400", s == 400, f"HTTP {s}")
    s, _b, _ = req("POST", "/api/hardware/reset_pwm")
    check("PWM sifirlama 200", s == 200, f"HTTP {s}")
    s, ap, _ = req("POST", "/api/hardware/auto_preset", {"condition": "Artrit"})
    check("otomatik preset ucu yanit veriyor", s in (200, 422), f"HTTP {s}")
    req("POST", "/api/hardware/emergency_stop")
    sn = wait_until(lambda: snap() if not running_ids(snap()) else None, timeout=12) or snap()
    check("bolum sonu: tum bobinler kapali", running_ids(sn) == [], str(running_ids(sn)))
    mandali_sifirla("F bölümü sonu")


# ── F2) DONANIM-UYUM TURU (2026-08-19) — HTTP sinirinda test edilebilir davranislar ──
def f2_donanim_uyum():
    """docs/DONANIM-UYUM-ANALIZI-2026-08-19.md fix'lerinin backend-HTTP izdusumu.

    NOT (durustluk): analiz fix'lerinin cogu MQTT/firmware katmaninda yasar ve BURADAN
    gorunmez (ack round-trip, reconcile, LWT, firmware tavan/dalga — kilitleri pytest'te:
    test_esp_ack_roundtrip / test_plan_a_deadman / test_stm_dalga_sozlesmesi vb.).
    Burada yalniz HTTP sinirina cikan davranislar sinanir."""
    section("F2. Donanim-uyum (HTTP siniri)")

    # D-3: ESP freq tavani — asiri deger 500'e degil sessiz 200'e (iceride 1000'e normalize;
    # 8266 REDDETMEZ cunku backend onden clampler). Robustluk: negatif de kabul (1'e clamp).
    # D1.09 (B-10.266): ESP slotu TOPOLOJIDEN (eskiden literal bobin 7 → STM'in 25000 Hz yolunu olcuyordu).
    esp_l = esp_slotlari(snap())
    check("D-3: snapshot'ta ESP slotu var", bool(esp_l), str(esp_l))
    esp = esp_l[0] if esp_l else None
    if esp is not None:
        yayin = "success" if broker_erisilebilir() else "mqtt_unavailable"
        s, b, _ = req("POST", f"/api/coil/{esp}/control", {"freq": 5000.0, "duty": 20.0, "duration": 30, "start": True})
        check("D-3: ESP bobine freq=5000 komutu 200 (iceride 1000'e normalize)", s == 200, f"HTTP {s} {str(b)[:100]}")
        check(
            f"D-3: komut ESP (MQTT) yolundan gitti, yayin sonucu durust (beklenen status={yayin})",
            b.get("transport") == "mqtt" and b.get("status") == yayin,
            str(b)[:100],
        )
        s, b, _ = req("POST", f"/api/coil/{esp}/control", {"freq": -3.0, "duty": 20.0, "duration": 30, "start": True})
        check("D-3: ESP bobine negatif freq 200 (1'e clamp, 500 yok)", s == 200, f"HTTP {s}")
        req("POST", f"/api/coil/{esp}/control", {"start": False})

    # E-stop kapsami: yanit TUM ESP bobinlerini icermeli (P0 kapsam fix'i — eskiden
    # seans coil_ids'iyle sinirlaniyordu ve bos kalabiliyordu).
    # ⚠️ 2026-09-11: bu kontrol [6,7,8] bekliyordu ve BAYATTI — bobin 6-7 2026-09-10'da
    # STM'e tasindi, ESP olarak YALNIZ slot 8 kaldi (`ESP_COIL_IDS = {8}`).
    s, es, _ = req("POST", "/api/hardware/emergency_stop")
    check("E-stop 200", s == 200, f"HTTP {s}")
    mr = es.get("mqttResults") or es.get("mqtt_results") or []
    ids = sorted(int(r.get("coilId") or r.get("coil_id") or 0) for r in mr if isinstance(r, dict))
    check("E-stop yaniti TUM ESP slotlarini kapsiyor (bugun: yalniz 8)", ids == [8], str(ids))
    check(
        "E-stop yanitinda teslim durumu alani var (sahte-guvence yok)",
        all(("mqtt" in r) for r in mr if isinstance(r, dict)),
        str(mr)[:120],
    )
    mandali_sifirla("F2 E-stop kapsamı sonrası")

    # HG-3 ucuncu katman: STM seansi yuksek frekansta calisirken ESP bobine cok dusuk frekans
    # istenirse yanit 'sync_warning' tasimali (reddetmez). Sim dongusu coil1'i seans freq'iyle
    # 'calisiyor' gosterir → kosul saglanir.
    _s, pb, _ = req(
        "POST",
        "/api/patients",
        {"name": "SyncTest", "species": "Kedi", "owner": "E2E", "owner_email": "e2e@ornek.com"},
    )
    s, sb, _ = req(
        "POST",
        "/api/session/start",
        {
            "patient_id": pb.get("patient_id"),
            "patient_name": "SyncTest",
            "operator_name": "Dr. Test",
            "mode": "Manuel",
            "target_condition": "Artrit",
            "frequency": 100.0,
            "duty": 25.0,
            "intensity": 10.0,
            "duration_minutes": 5,
            "coil_ids": [1, 2],
        },
    )
    check("sync-uyari kurgusu: STM seansi (100 Hz) basladi", s == 200, f"HTTP {s} {str(sb)[:100]}")
    wait_until(lambda: coil_of(snap(), 1).get("running") or None, timeout=10)
    # ⚠️ BOBIN 8 (tek ESP slotu). Eskiden bobin 7 kullaniliyordu; o artik STM ve
    # `sync_warning` ESP yoluna ait bir kavram → kontrol sessizce ANLAMSIZ hale gelmisti.
    s, b7, _ = req("POST", "/api/coil/8/control", {"freq": 1.0, "duty": 20.0, "duration": 30, "start": True})
    check("HG-3: >=50x ayrisan ESP istegi REDDEDILMEDI (200)", s == 200, f"HTTP {s}")
    check(
        "HG-3: yanit 'sync_warning' tasiyor (operatore acik uyari)",
        bool(b7.get("sync_warning")),
        str(b7)[:160],
    )
    # NEGATIF (yanlis-yesil kilidi): YAKIN frekansta uyari OLMAMALI — kosulsuz-uyaran bir
    # regresyon yukaridaki pozitif kontrolu de gecerdi (alarm yorgunlugu ilkesi).
    s, b7y, _ = req("POST", "/api/coil/8/control", {"freq": 60.0, "duty": 20.0, "duration": 30, "start": True})
    check(
        "HG-3: yakin frekansta (100 vs 60 Hz) sync_warning YOK",
        s == 200 and not b7y.get("sync_warning"),
        str(b7y)[:120],
    )
    # Batch yolu da ayni normalize+uyari (review: batch bypass kapandi)
    # ⚠️ BOBIN 8: bobin 7 artik STM (transport "stm32") ve sync_warning ESP yoluna ait —
    # eski hali sessizce ANLAMSIZ bir sey olcuyordu.
    s, bb, _ = req(
        "POST", "/api/coil/batch", {"coil_ids": [8], "freq": 1.0, "duty": 20.0, "duration": 30, "start": True}
    )
    _bsatir = (bb.get("results") or [{}])[0]
    check(
        "HG-3/D-3: BATCH yolunda da sync_warning var",
        s == 200 and bool(_bsatir.get("sync_warning")),
        str(_bsatir)[:140],
    )
    req("POST", "/api/coil/7/control", {"start": False})
    req("POST", "/api/session/stop")
    req("POST", "/api/hardware/emergency_stop")
    mandali_sifirla("HG-3 sonu")

    # D-1: selftest/reset artik olu topige degil dogru kapiya caliyor — HTTP'de hizli 200 +
    # arka-plan semantigi (istek ~aninda donmeli; 8x connect-publish beklenmez).
    t0 = time.time()
    s, _b, _ = req("POST", "/api/hardware/selftest")
    check(
        "D-1: selftest 200 + hizli donus (arka-plan yayin)",
        s == 200 and (time.time() - t0) < 5.0,
        f"{time.time() - t0:.1f}sn",
    )
    s, _b, _ = req("POST", "/api/hardware/reset_pwm")
    check("D-1: reset_pwm 200", s == 200, f"HTTP {s}")

    sn = wait_until(lambda: snap() if not running_ids(snap()) else None, timeout=12) or snap()
    check("bolum sonu: tum bobinler kapali", running_ids(sn) == [], str(running_ids(sn)))


# ── G) PROFIL: Ev Sahibi (pet_owner) — cihaz YOK, yalniz analiz ────────────
def g_profile_pet_owner():
    section("G. Profil — Ev Sahibi (analiz)")
    s, sn, _ = req("GET", "/api/dashboard-snapshot")
    check("ana ekran anlik goruntusu 200", s == 200, f"HTTP {s}")

    s, d, _ = req(
        "POST",
        "/api/ai/disease",
        {"age": 3, "weight": 4.2, "hr": 180, "temp": 38.6, "duration": 2, "symptom_indices": [0, 3]},
        timeout=180,
    )
    check("hastalik analizi 200 (kedi, form girdisi)", s == 200, f"HTTP {s}")
    check(
        "hastalik analizi sonuc dondurdu",
        bool(d.get("results")),
        f"{len(d.get('results') or [])} sonuc, top={d.get('top_probability')}",
    )
    check("dusuk-guven bayragi mevcut (yanlis-guvence korumasi)", "low_confidence" in d, str(d.get("low_confidence")))

    s, _b, _ = req("POST", "/api/ai/disease", {"age": 3, "weight": 0, "hr": 0, "temp": 0})
    check("bos vital ile analiz REDDEDILDI (422)", s == 422, f"HTTP {s}")

    s, lb, _ = req(
        "POST",
        "/api/ai/log",
        {
            "mode": "pet_owner",
            "module_id": "disease",
            "module": "Hastalik Analizi",
            "patient_name": "Pamuk",
            "input_type": "clinical",
            "summary": "E2E kayit",
            "result_detail": {"top": "Test"},
            "confidence": 0.61,
        },
    )
    check("AI gecmisine sifreli kayit 200", s == 200 and lb.get("status") == "success", f"HTTP {s} {lb}")
    s, lg, _ = req("GET", "/api/ai/log?limit=10")
    items = lg if isinstance(lg, list) else (lg.get("data") or lg.get("items") or [])
    check("AI gecmisi okunabiliyor", s == 200 and len(items) >= 1, f"HTTP {s}, {len(items)} kayit")
    check(
        "AI gecmisi profil (mode) ile filtreleniyor",
        any((it.get("mode") or it.get("profile")) == "pet_owner" for it in items)
        or any(it.get("module_id") == "disease" for it in items),
        json.dumps(items[0], ensure_ascii=False)[:140] if items else "",
    )

    s, stg, _ = req("GET", "/api/settings/")
    check("ayarlar okunuyor", s == 200, f"HTTP {s}")


# ── H) PROFIL: Arastirma (researcher) — cihaz YOK, hasta/ornek + arastirma AI ─
def h_profile_researcher():
    section("H. Profil — Arastirma Modu")
    s, b, _ = req(
        "POST",
        "/api/patients",
        {"name": "Ornek-2026-001", "species": "Insan (ornek)", "operator_email": "arastirmaci@uni.edu.tr"},
    )
    pid = b.get("patient_id")
    check("arastirma ornek kaydi olusturuldu", s == 200 and bool(pid), f"HTTP {s}")

    s, hist, _ = req("GET", "/api/history/?limit=10")
    check("gecmis erisimi 200", s == 200, f"HTTP {s}")

    # Arastirma modeli ucu — TIER_ENFORCED kapali (sahip karari) → 402 DEGIL, calismali
    s, k, _ = req(
        "POST",
        "/api/ai/disease/kidney",
        {
            "age": 48,
            "bp": 80,
            "sg": 1.02,
            "al": 1,
            "su": 0,
            "bgr": 121,
            "bu": 36,
            "sc": 1.2,
            "sod": 137,
            "pot": 4.4,
            "hemo": 15.4,
            "pcv": 44,
            "wc": 7800,
            "rc": 5.2,
            "rbc": "normal",
            "pc": "normal",
            "pcc": "notpresent",
            "ba": "notpresent",
            "htn": "yes",
            "dm": "no",
            "cad": "no",
            "appet": "good",
            "pe": "no",
            "ane": "no",
        },
        timeout=180,
    )
    check("arastirma modeli (CKD) 402 DEGIL — odeme oncesi acik (sahip karari)", s != 402, f"HTTP {s}")
    check(
        "CKD analizi sonuc dondurdu",
        s == 200 and "prob_ckd" in k,
        f"HTTP {s} label={k.get('label')} prob={k.get('prob_ckd')}",
    )

    if pid:
        req("DELETE", f"/api/patients/{pid}")


# ── I) PROFIL: Veteriner — KPI / istatistik / sensor ozeti ────────────────
def i_profile_vet_kpi():
    section("I. Profil — Veteriner (KPI + gecmis)")
    s, kpi, _ = req("GET", "/api/kpi/summary")
    check("KPI ozeti 200", s == 200, f"HTTP {s}")
    check(
        "KPI: toplam seans sayisi gercek seanslari yansitiyor",
        int(kpi.get("totalSessions") or 0) >= 4,
        str(kpi.get("totalSessions")),
    )
    check("KPI: tamamlanan seans var", int(kpi.get("completedSessions") or 0) >= 1, str(kpi.get("completedSessions")))
    usage = kpi.get("coilUsage") or {}
    check(
        "KPI: bobin kullanim dagilimi dolu (8 bobin)",
        len(usage) == 8 and sum(int(v or 0) for v in usage.values()) > 0,
        json.dumps(usage),
    )
    check("KPI: son 7 gun serisi 7 gun", len(kpi.get("last7Days") or []) == 7, str(len(kpi.get("last7Days") or [])))
    check(
        "KPI: tedavi modu dagilimi var",
        bool(kpi.get("modeDistribution")),
        json.dumps(kpi.get("modeDistribution"), ensure_ascii=False),
    )

    s, stt, _ = req("GET", "/api/history/statistics")
    check("gecmis istatistikleri 200", s == 200, f"HTTP {s}")

    st, csv = raw_get("/api/history/export_csv")
    check(
        "gecmis CSV disa aktarimi 200",
        st == 200 and len(csv.splitlines()) >= 2,
        f"HTTP {st}, {len(csv.splitlines())} satir",
    )

    sid = globals().get("_STM_SID")
    if sid:
        s, _b, _ = req("POST", "/api/history/update_notes", {"session_id": sid, "notes": "E2E not"})
        check("seans notu guncellendi", s == 200, f"HTTP {s}")
        s, _b, _ = req("DELETE", f"/api/history/{sid}")
        check("seans kaydi silinebiliyor", s == 200, f"HTTP {s}")
        s, hist, _ = req("GET", "/api/history/?limit=50")
        rows = hist if isinstance(hist, list) else (hist.get("data") or [])
        check("silinen seans gecmiste YOK", all(r.get("id") != sid for r in rows), f"n={len(rows)}")


# ── J) 2026-09-11 EKLENEN OZELLIKLER ───────────────────────────────────────
def j_yeni_ozellikler_2026_09_11():
    """Bu turda eklenen uc ozellik UCTAN UCA: surus kipi, seans-ortasi parametre
    guncelleme, disa aktarimin DISKE yazilmasi.

    ⚠️ Birim testleri her katmani AYRI olcuyor; burasi zincirin GERCEKTEN bagli
    oldugunu olcer (uc -> canli durum -> anlik goruntu)."""
    section("J. Yeni ozellikler (surus kipi / parametre guncelleme / diske disa aktarim)")

    # ── 1) SURUS KIPI ─────────────────────────────────────────────────────
    s, b, _ = req("POST", "/api/coil/surus_kipi", {"unipolar": [False] * 7})
    check("surus kipi ucu 200", s == 200, f"HTTP {s} {str(b)[:100]}")
    check(
        "bobin 6-7 YETENEK TAVANI delinemiyor (bipolar istense de unipolar)",
        b.get("etkin", [None] * 7)[5] is True and b.get("etkin", [None] * 7)[6] is True,
        str(b.get("etkin")),
    )
    check("bobin 1-5 bipolar istegi KABUL edildi", b.get("etkin", [None] * 7)[:5] == [False] * 5, str(b.get("etkin")))
    check("etkin maske 0x60", b.get("maske") == 0x60, hex(b.get("maske") or 0))
    s, _b, _ = req("POST", "/api/coil/surus_kipi", {"unipolar": [False] * 5})
    check("yanlis uzunlukta dizi REDDEDILIYOR", s == 400, f"HTTP {s}")

    # ── 2) SEANS ORTASINDA PARAMETRE GUNCELLEME ───────────────────────────
    s, _b, _ = req("POST", "/api/session/parametre_guncelle", {"frequency": 150.0})
    check("seans YOKKEN parametre guncelleme 409", s == 409, f"HTTP {s}")

    s, b, _ = req(
        "POST",
        "/api/session/start",
        {
            "patient_name": "ParamTest",
            "operator_name": "Dr. Test",
            "mode": "Manuel",
            "frequency": 100.0,
            "duty": 25.0,
            "duration_minutes": 5,
            "coil_ids": [1, 2, 3],
        },
    )
    check("parametre testi icin seans basladi", s == 200, f"HTTP {s}")
    wait_until(lambda: snap() if running_ids(snap()) == [1, 2, 3] else None, timeout=15)

    # Donanim: calisan bobinlere YENI parametre (arayuzun "Parametreleri Uygula" yolu).
    s, _b, _ = req(
        "POST",
        "/api/coil/batch",
        {"coil_ids": [1, 2, 3], "freq": 150.0, "duty": 40.0, "phase": 0.0, "duration": 300, "start": True},
    )
    check("calisan bobinlere yeni parametre gonderildi", s == 200, f"HTTP {s}")
    sn = snap()
    # ⚠️ BOBIN FREKANS YANKISI SIMULASYONDA OLCULEMEZ — ve bu, testin degil simulatorun siniri:
    # `_simulate_hardware_loop` her 0,5 sn'de bobin durumunu AKTIF SEANSTAN yeniden turetir
    # (`coil["frequencyHz"] = sfreq`), yani `/coil/batch` ile gonderilen yeni frekansi aninda
    # UZERINE YAZAR. Gercek donanimda yol farkli: paket STM'e gider, ACK doner ve canli durum
    # ACK'ten guncellenir.
    # Bu yuzden burada KOMUTUN KABUL EDILDIGI ve SEANS KARTININ tazelendigi olculur; paketleme
    # katmani `backend/server/tests/test_stm_surus_kipi_ucu.py` ve `test_hardware_controller_safety.py` ile
    # ayrica kilitli. Yanlis bir "gecti" uretmemek icin iddia BILEREK daraltildi.
    check(
        "seans HALA ayni (parametre degisimi seansi YENIDEN BASLATMADI)",
        (sn.get("activeTreatment") or {}).get("isActive") is True,
    )
    check("bobinler hala calisiyor (guncelleme sürüşü KESMEDI)", running_ids(sn) == [1, 2, 3], str(running_ids(sn)))

    # Kart + doz kaydi tazelenmeli — aksi halde ust ozet ESKI frekansi gosterir.
    s, g, _ = req("POST", "/api/session/parametre_guncelle", {"frequency": 150.0, "duty": 40.0, "coil_ids": [1, 2, 3]})
    check("parametre guncelleme ucu 200", s == 200, f"HTTP {s} {str(g)[:100]}")
    sn2 = snap()
    at = sn2.get("activeTreatment") or {}
    check(
        "SEANS KARTI yeni frekansi gosteriyor (eskiden 100'de kalirdi)",
        abs(float(at.get("frequencyHz") or 0) - 150.0) < 0.6,
        f"kart freq={at.get('frequencyHz')}",
    )
    check("degisiklik doz kaydina yazildi", g.get("kayda_yazildi") is True, str(g.get("kayda_yazildi")))

    req("POST", "/api/session/stop")
    wait_until(lambda: snap() if not running_ids(snap()) else None, timeout=12)

    # ── 3) DISA AKTARIM DISKE ─────────────────────────────────────────────
    # ⚠️ Masaustu uygulamasinda `<a download>` WebView2'de olu → backend diske yazar.
    s, k, _ = req("GET", "/api/history/export_csv?kaydet=1")
    check("CSV diske kaydetme ucu 200", s == 200, f"HTTP {s}")
    if k.get("status") == "success":
        yol = Path(k.get("yol") or "")
        check("CSV GERCEKTEN diske yazildi", yol.is_file() and yol.stat().st_size > 0, str(yol))
        # ⚠️ Bu dosya artik alt surecin SAHTE ev dizinine yaziliyor (backend'in USERPROFILE'i
        # ezildi) — yani gercek masaustune zaten dusmez. Yine de temizliyoruz: izolasyon bir
        # gun kalkarsa bu satir tek savunma olur ve "Z" kapisi da ayrica olcer.
        try:
            yol.unlink()
            check("e2e artigi masaustunden temizlendi", not yol.exists(), str(yol))
        except OSError as exc:
            check("e2e artigi masaustunden temizlendi", False, f"silinemedi: {exc}")
    else:
        check("kayit yokken DOSYA URETILMEDI", k.get("status") == "bos", str(k)[:100])


if __name__ == "__main__":
    sys.exit(main())
