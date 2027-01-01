# Author: mertaygn, cglrgrkn
"""Canlı-durum (live-state) çekirdeği — B-2.2 shared-state modül ayrımı.

api_server.py'nin WS/MQTT/session yollarının paylaştığı TEK gerçeklik kaynağı. Bu state + fonksiyonlar
eskiden api_server.py içindeydi (2400+ satır tek dosya); buraya taşındı → api_server yalnız HTTP/WS
yönlendirmesine odaklanır, canlı-durum mantığı bağımsız olarak sahiplenilir + test edilir
(bkz. backend/server/tests/test_live_state.py — refactor-ÖNCESİ davranış kilidi, sonrası AYNI yeşil).

DAVRANIŞ BİREBİR KORUNUR. api_server.py bu isimlere aynı-nesne alias'larıyla bağlanır (dict/list/lock
in-place mutasyon → çağrı yerleri değişmez). WS broadcast event-loop'a bağımlı: api_server lifespan
`set_event_loop()` çağırır; `_event_loop` None iken broadcast erken-return no-op (thread güvenli)."""

import contextvars
import json
import logging
import math
import re
import threading
import time
import uuid
from collections import deque
from datetime import datetime

from fastapi import WebSocket

from pemf_backend.common import translate as ceviri
from pemf_backend.common.path_utils import HARDWARE_VERSION, get_app_version
from pemf_backend.device import estop_latch
from pemf_backend.device.current_sensing import akim_olcumu_acik
from pemf_backend.security import module_gate

_APP_VERSION = get_app_version()

# ── WebSocket istemci kaydı + gönderim serileştirme ────────────────────────────
_ws_clients: list[WebSocket] = []
_ws_lock = threading.Lock()
# asyncio.Lock (event-loop'ta lazy olusturulur) — TUM broadcast send-donguelerini serilestirir.
# Cok sayida thread (MQTT/STM/sim/AI/bildirim) bagimsiz _send_all() coroutine'i planliyor →
# ayni WebSocket'e es-zamanli send_text = Starlette "Concurrent call to send()" / bozuk framing.
_ws_send_lock = None
_event_loop = None  # api_server lifespan'de set_event_loop() ile atanir


# SHP-6 (istem 136 G1): canlı soketi AÇAN eşleşme kimliği. Anahtar yalnız bağlanırken denetleniyordu; eşleşmesi kaldırılan telefonun
# AÇIK soketi uygulama kapanana / backend yeniden başlayana dek bobin, seans, hasta adı ve AI sonucu yayınını almayı sürdürüyordu.
# Yalnız eşleştirme anahtarıyla açılan soketler kayıtlıdır (cihazın kendisi / genel anahtar kayıtsız). id(ws) → (ws, kimlik, döngü).
_ws_kimlikleri: dict = {}


def ws_kimlik_kaydet(ws, kimlik: str, dongu) -> None:
    """Soket hangi eşleşmeyle açıldı (+ kendi olay döngüsü: kapatma oraya planlanır)."""
    with _ws_lock:
        _ws_kimlikleri[id(ws)] = (ws, str(kimlik), dongu)


def ws_kimlik_sil(ws) -> None:
    with _ws_lock:
        _ws_kimlikleri.pop(id(ws), None)


def ws_eslesme_kapat(kimlik: str) -> int:
    """SHP-6: eşleşmesi kaldırılan kimliğin AÇIK soketleri yayın listesinden HEMEN çıkar (sonraki yayın gitmez) ve kendi olay
    döngülerinde 1008 (politika — istemci "anahtar geçersiz" yoluna girer) ile kapanır. Öteki eşleşmelerin soketleri DOKUNULMAZ.
    Senkron: çağıranı (kaldırma ucu) bekletmez. @return kapatılan soket sayısı."""
    import asyncio

    with _ws_lock:
        hedef = [(ws, d) for (ws, k, d) in list(_ws_kimlikleri.values()) if k == str(kimlik)]
        for ws, _d in hedef:
            _ws_kimlikleri.pop(id(ws), None)
            if any(ws is c for c in _ws_clients):
                _ws_clients.remove(ws)
    for ws, dongu in hedef:
        kapat = ws.close(code=1008)
        try:
            asyncio.run_coroutine_threadsafe(kapat, dongu)
        except Exception:
            kapat.close()
            logging.getLogger(__name__).warning(
                "SHP-6: kaldirilan eslesmenin soketi kapatilamadi (yayin listesinden cikarildi)", exc_info=True
            )
    if hedef:
        logging.getLogger(__name__).info(
            "Eslesmesi kaldirilan %s icin %d canli soket kapatildi", str(kimlik)[:8], len(hedef)
        )
    return len(hedef)


def set_event_loop(loop) -> None:
    """api_server lifespan STARTUP'ta çağırır → thread'lerden gelen broadcast'ler bu loop'a planlanır."""
    global _event_loop
    _event_loop = loop


def _ws_send_lock_get():
    """Event-loop'ta çalışan coroutine'lerden çağrılır → asyncio.Lock lazy-init güvenli (tek-thread)."""
    global _ws_send_lock
    if _ws_send_lock is None:
        import asyncio as _a

        _ws_send_lock = _a.Lock()
    return _ws_send_lock


# DENETIM P2 (geri-basinc): her yayin icin AYRI bir _send_all() planlaniyordu ve hepsi TEK bir
# _ws_send_lock'ta sıraya giriyordu. Yavas/yari-acik tek bir istemci her turda 5 sn tuttugu icin
# arkada sinirsiz coroutine + JSON gövdesi birikiyordu (bellek + gecikme). Telemetri yayinlari
# PERIYODIK ANLIK GORUNTU oldugundan bekleyen is birikince ESKISINI dusurmek dogru davranistir:
# istemci bir sonraki turda zaten guncel durumu alir. Sinir normalde asla tetiklenmez.
# ⚠️ D1.71 (B-1.11): yorum "ESKISINI dusur" diyordu ama kod sinirda GELEN YENI iletiyi atiyordu — takilan bir istemci
# kuyrugu doldurunca saglikli istemciler de STM kopmasini, E-stop'u, seans bitisini HIC gormuyordu (11/11 kayip, durum
# kendiliginden duzelmez). Artik sinirda kuyruktaki EN ESKI PERIYODIK ileti dusurulur; TEK SEFERLIK gecis iletileri
# (asagidaki kume DISINDA kalan her tur: stm_status, session_update, emergency_stop, estop_*, notification…) ASLA
# dusmez — gerekirse sinir asilir (seyrek; bellek sinirli kalir).
_WS_MAX_PENDING_BROADCASTS = 64
#: Yenisi eskisinin YERINI TUTAN periyodik anlik goruntuler (her biri o anin TAM durumunu tasir). Bilinmeyen tur
#: DUSURULMEZ (yeni bir tek-seferlik tur sessizce dusmesin diye varsayilan guvenli taraftadir).
#: ⚠️ 1-E incelemesi (i-4.2): `snapshot` periyodik DEGIL — yalniz geciste yayinlanir (seans bitisi "Aktif hasta yok",
#: `set_live_patient`); dusen anlik goruntunun yerine yenisi gelmez (olculdu: Hasta Ozeti biten seansin hastasinda kaldi).
#: Y212 · S-D67.13: `efield_update` 2 Hz akar → periyodik (baskıda ilk o düşer; bitişteki tek `null` düşerse bar 5 sn sonra
#: "duraklandı" der — ACİL DURDUR / geçiş iletileri düşürülemez kalır).
#: GA (istem 53): `alan_haritasi` (canlı 3B alan, 1 Hz, yalnız abonelere) da periyodik — her ileti o anın TAM haritasıdır.
_WS_PERIYODIK_TURLER = frozenset(
    {"sensor_data", "coil_status", "stm_coil_update", "ai_vision", "gateway_status", "efield_update", "alan_haritasi"}
)
_ws_pending = 0
_ws_pending_lock = threading.Lock()
_ws_dropped_total = 0
#: Henuz gonderilmeye BASLAMAMIS yayin kayitlari (FIFO; `_ws_pending_lock` altinda). Ucustaki ileti buradan cikar ve
#: artik dusurulemez. Kayit: {"periyodik": bool, "dusuruldu": bool}.
_ws_bekleyenler: deque = deque()


def _ws_dusurme_kaydi(neden: str) -> None:
    """`_ws_pending_lock` ALTINDA çağrılır: düşürme sayacı + seyrek uyarı (log seli olmasın)."""
    global _ws_dropped_total
    _ws_dropped_total += 1
    if _ws_dropped_total % 100 == 1:
        logging.getLogger(__name__).warning(
            "WS yayin kuyrugu dolu (%d bekleyen) → %s (toplam %d). Yavas/yari-acik istemci olabilir.",
            _ws_pending,
            neden,
            _ws_dropped_total,
        )


def _ws_broadcast_sync(message: dict, alicilar: list | None = None) -> None:
    """Thread-safe senkron broadcast (MQTT callback'lerinden çağrılır). `alicilar` verilirse YALNIZ onlara (GA: canlı alan haritası
    yalnız abone istemcilere — abone olmayan mobil istemci 1 Hz ~14 KB taşımasın); verilmezse bütün istemcilere (değişmedi)."""
    import asyncio

    global _ws_pending
    if not _event_loop or not _ws_clients:
        return
    # D1.71 (B-1.27): serileştirme sayaçtan ÖNCE. Eskiden sayaç artırılıp `json.dumps` fırlatınca geri alınmıyordu: 64
    # serileştirilemeyen yayından sonra sınır kalıcı dolu kalıyor, bütün canlı akış ölüyordu (hata çağırana da —
    # ör. acil durdurma yoluna — sızıyordu). Serileştirilemeyen ileti günlüğe yazılıp ATLANIR.
    try:
        data = json.dumps(message, ensure_ascii=False)
    except Exception:
        logging.getLogger(__name__).exception(
            "WS yayini serilestirilemedi, atlandi (tur=%s)",
            (message or {}).get("type") if isinstance(message, dict) else "?",
        )
        return
    kayit = {"periyodik": message.get("type") in _WS_PERIYODIK_TURLER, "dusuruldu": False}
    with _ws_pending_lock:
        if _ws_pending >= _WS_MAX_PENDING_BROADCASTS:
            # D1.71 (B-1.11): sınırda GELEN ileti değil, kuyruktaki EN ESKİ periyodik ileti düşer.
            kurban = next((k for k in _ws_bekleyenler if k["periyodik"]), None)
            if kurban is not None:
                kurban["dusuruldu"] = True
                _ws_bekleyenler.remove(kurban)
                _ws_pending -= 1
                _ws_dusurme_kaydi("en eski periyodik anlik goruntu dusuruldu")
            elif kayit["periyodik"]:
                _ws_dusurme_kaydi("kuyrukta yalniz tek-seferlik ileti var, yeni periyodik ileti dusuruldu")
                return
            # Tek seferlik geçiş iletisi: sınır aşılsa da KABUL edilir (asla düşmez).
        _ws_pending += 1
        _ws_bekleyenler.append(kayit)
    with _ws_lock:
        clients = (
            list(_ws_clients) if alicilar is None else [ws for ws in _ws_clients if any(ws is a for a in alicilar)]
        )

    async def _send_all():
        global _ws_pending
        try:
            dead = []
            async with _ws_send_lock_get():
                with _ws_pending_lock:
                    if kayit["dusuruldu"]:
                        return  # sınırda düşürüldü (sayaç düşürmede geri sayıldı)
                    try:
                        _ws_bekleyenler.remove(kayit)  # artık UÇUŞTA: düşürülemez
                    except ValueError:
                        pass
                for ws in clients:
                    try:
                        # P-2: per-send timeout — yavaş/yarı-açık istemci tüm broadcast'i (→ tüm filoyu)
                        # bloklamasın; 5sn'de yanıtlamayan istemci DÜŞÜRÜLÜR (except Exception TimeoutError'ı
                        # da yakalar → dead). Sağlıklı istemci ms'de gönderir → davranış aynı.
                        await asyncio.wait_for(ws.send_text(data), timeout=5.0)
                    except Exception:
                        dead.append(ws)
            if dead:
                with _ws_lock:
                    for d in dead:
                        try:
                            _ws_clients.remove(d)
                        except ValueError:
                            pass
                # DENETIM P2: soket KAPATILMIYORDU — istemci yayin listesinden cikarilsa da
                # TCP baglantisi acik kaliyor, istemci kendini "bagli" sanip DONMUS telemetri
                # gostermeye devam ediyordu (yeniden baglanma da tetiklenmez). Acikca kapat →
                # istemci kopmayi gorur ve reconnect merdivenini calistirir.
                for d in dead:
                    try:
                        await d.close(code=1011)  # 1011 = internal error / sunucu dusurdu
                    except Exception:
                        pass
        finally:
            with _ws_pending_lock:
                if not kayit["dusuruldu"]:
                    _ws_pending -= 1
                try:
                    _ws_bekleyenler.remove(kayit)  # iptal edilen (hiç başlamamış) gönderim kuyrukta kalmasın
                except ValueError:
                    pass

    try:
        _event_loop.call_soon_threadsafe(lambda: asyncio.ensure_future(_send_all(), loop=_event_loop))
    except Exception:
        with _ws_pending_lock:
            if not kayit["dusuruldu"]:
                _ws_pending -= 1  # planlanamadi → sayaci geri al (sizinti olmasin)
            try:
                _ws_bekleyenler.remove(kayit)
            except ValueError:
                pass


# ══════════════════════════════════════════════════════════════════════════════
# ESP ALT SİSTEMİ — AÇIK/KAPALI (sahip kararı 2026-09-11: "espleri sistemden söktüm")
# ══════════════════════════════════════════════════════════════════════════════
# Sahip: "ilerde tekrar hibrit esp+stm ya da sadece esp sistemine dönebilirim" → ESP kodu
# SİLİNMEZ, yalnız DEVRE DIŞI bırakılır. Tek kaldıraç bu bayraktır:
#
#     PEMF_ESP_ENABLED=1  → eski davranış (MQTT + ESP bobinleri + MQTT durum rozeti)
#     (ayarlanmamış/0)    → ESP yok sayılır: MQTT'ye bağlanılmaz, "Sistem" rozeti
#                           KIRMIZI/SARI göstermez, ESP bobin slotları sürülmez.
#
# ⚠️ NEDEN BAYRAK, NEDEN YORUM SATIRI DEĞİL: kodu yorumlamak onu derlenmez/test edilemez
# hâle getirir; geri dönüşte "hangi satırlar açılacaktı?" sorusu kalır ve o satırlar
# sessizce bayatlar. Bayrakla kod CANLI kalır, testler ONU KOŞMAYA devam eder
# (`PEMF_ESP_ENABLED=1` ile) ve geri dönüş TEK satırlık bir ayardır.
#
# ⚠️ ÇALIŞMA ZAMANINDA OKUNUR (sabitlenmez): testler ortamı değiştirip iki dünyayı da
# ölçebilsin. Sıcak yolda değil, yalnız durum/komut sınırlarında çağrılır.
def esp_etkin() -> bool:
    """ESP alt sistemi (MQTT + ESP bobinleri) açık mı? Varsayılan KAPALI."""
    import os

    return os.environ.get("PEMF_ESP_ENABLED", "0") == "1"


# ── Canlı Durum (Live State) ───────────────────────────────────────
_live_state = {
    "gateway": "offline",
    # ⚠️ ESP KAPALIYKEN "devre_disi": eskiden varsayılan "warning" idi ve broker hiç
    # çalışmadığı için ORADA KALIYORDU → Dashboard'daki "Sistem" rozeti, kurulu olmayan
    # bir alt sistem yüzünden KALICI SARI/KIRMIZI duruyordu (sahip: "kırmızı dolu bir
    # ekran var"). Kurulu olmayan bir şey arızalı değildir.
    "mqtt": ("warning" if esp_etkin() else "devre_disi"),
    # İNTERNET — CİHAZ AĞINDAN AYRI (sahip bildirimi 2026-09-11).
    # ⚠️ Bu ürün internetsiz ÇALIŞIR; internet yalnız UZAKTAN ERİŞİM içindir. Eskiden
    # internet yokluğu `gateway`i "offline" yapıyor ve "Bağlantı" rozeti kırmızı
    # yanıyordu — oysa hotspot açık, STM kablolu, tüm donanım kusursuz çalışıyor.
    # Ayrı alan: arayüz bunu NÖTR bilgi olarak gösterir, arıza olarak DEĞİL.
    "internet": "offline",
    "stm": "warning",
    "coils": {
        i: {
            "id": i + 1,
            "connected": False,
            "running": False,
            "frequencyHz": 0,
            "dutyCycle": 0,
            "magneticMt": 0.0,
            "objectTemp": 0.0,
            "ambientTemp": 0.0,
            "currentA": 0.0,
            # ⚠️ i < 7 → bobin 1-7 STM (faz 4, 2026-09-10). Slot 8 ESP (cihaz yok).
            # İstemci bu alanı sürüş yolunu seçmek için okur (CoilParameterPanel: STM bobini
            # `stmConnected`e kapılanır, ESP bobini `command_id` ACK'i bekler).
            "stm32Driven": i < 7,
            # GERÇEKTEN ölçülmüş alanların adları. Boş = bu bobinde o sensör YOK →
            # arayüz kısa çizgi (—) gösterir. ⚠️ 0.0 ile "ölçülmedi" ayırt edilebilsin
            # diye var: bobin 1-5 yalnız akım, bobin 6-7 yalnız sıcaklık/alan ölçer ve
            # ölçülmeyen alan 0.0 olarak DURUR (aşağı akış 0.0 bekliyor, None değil).
            "measuredFields": [],
            # SÜRÜŞ KİPİ — firmware'in ETKİN olarak uyguladığı kip (ACK `K=` alanı).
            # None = firmware bildirmedi (eski sürüm) → arayüz "—" gösterir.
            # ⚠️ İSTENEN değil ETKİN: bobin 6-7 sürücüsü tek yönlü, istek ne olursa olsun
            # True kalır. Düğmenin gerçekte ne yaptığını gösteren TEK alan budur.
            "unipolar": None,
            # T-c (Tezgâh-2 #6, yalnız-ek alan): backend'in KAYITLI sürüş kipi isteği (`/api/coil/surus_kipi`; yetenekle
            # OR'lanmış — bir sonraki sürüşte karta GİDEN kip). Arayüz kutularını BUNDAN başlatır (yoksa kartın bildirdiği
            # `unipolar`dan); eskiden her açılışta sabit varsayılandan (1-5 BİP) başlıyordu → kart UNİ sürerken kutu BİP
            # yazıyordu. None = bu süreçte henüz istek yapılmadı (backend varsayılanı: yetenekli bobin bipolar).
            "unipolarIstek": None,
            # Bu bobin bipolar sürülebilir mi (donanım yeteneği). Arayüz düğmeyi buna göre
            # kilitler; yeteneksiz bobinde düğme gösterilmez.
            "bipolarYetenek": i < 5,
            # ⚠️ Y69 (sahip, S-G4): ETKİN duty (%) — kartın GERÇEKTEN uyguladığı oran (ACK `E=`). `dutyCycle` İSTENENDİR
            # (ACK `D=`); yüksek frekansta ölü-zaman tavanı/tick nicelemesi uygulananı düşürür (1 kHz bipolar %50 → %46,
            # 10 kHz %10 → 0). None = kart bildirmedi (eski firmware / ESP / kopuk) → arayüz "—"; 0 = sürülmüyor.
            "dutyEtkin": None,
        }
        for i in range(8)
    },
    "activeTreatment": {
        "mode": "Sistem Hazır",
        "frequencyHz": 0,
        # REÇETE yoğunluğu: operatörün yazdığı sayı. Cihaza GÖNDERİLMEZ (STM/ESP paketi mT
        # taşımaz), yalnız DB'ye kaydedilir → arayüzde "(kayıt)" etiketiyle gösterilir.
        "intensityMt": 0.0,
        # D1.89 (İNCELEME-2 §10 #5 · İG-6.47 sınıfı): duty GÜDÜMLÜ seansın (AI Pro) TEMSİL duty'si (%; bobin 1'in plan
        # duty'si). Eskiden `intensityMt`e yazılıyordu → arayüz "%37 duty"yi "37 mT" diye gösteriyordu. mT DEĞİLDİR;
        # None = bu seans duty temsil değeri taşımıyor (elle seans: reçete `intensityMt`).
        "dutyTemsilYuzde": None,
        # ODD K-11 (yalnız-ek): AI Pro ODAK seansının seçilen dozu (mT, mühür) + planın sürdüğü bobin sayısı; None = yok. Başlangıçta da
        # VAR — canlı durumun şekli seans türünden / sıradan bağımsız kalsın (D189 arayüz fikstürü kapısı).
        "odakDozMt": None,
        "odakBobinSayisi": None,
        # 2.4.5 #16: seansın hastası, hedefi (veri değeri) ve Kontrol'ün hangi Başlat'ı ("toplu" / "bobin"); yoksa / seans bitince None.
        "hastaAdi": None,
        "hedef": None,
        "baslatmaTuru": None,
        # ÖLÇÜLEN yoğunluk: STM'e bağlı MLX90393'ün seans boyunca gördüğü TEPE |B| (mT).
        # ⚠️ None = HİÇ ÖLÇÜM YOK (sensör bağlı değil / seans yok). 0.0 KOYULMAZ: aşağı
        # akış 0.0'ı "ölçüldü" sayar — bu deponun tekrarlayan arızası. Arayüz None iken
        # reçete değerine düşer ve ETİKETİ de "(kayıt)" olarak gösterir.
        "measuredIntensityMt": None,
        # Ölçümün geldiği bobin (tek manyetik sensör bobin 6'ya eşlenik). None = ölçüm yok.
        "measuredIntensityCoil": None,
        # SEANS BOYU TEPE (mT) — `measuredIntensityMt` ANLIK (son saniyenin tepesi) iken
        # bu, seansın TAMAMINDA görülen en büyük |B|. ⚠️ İKİSİ AYRI SORUNUN CEVABI:
        # "şu an ne veriyoruz" (anlık, sahip isteği 2026-09-11) ve "bu seansta en fazla
        # ne verdik" (tepe, kayda/PDF'e giren). Tek sayı ikisini birden söyleyemez:
        # bobinler birlikte anahtarlandığı için anlık değer darbe fazına göre oynar,
        # tepe ise asla düşmez. None = hiç ölçüm gelmedi (0.0 DEĞİL).
        "measuredPeakMt": None,
        "remainingMin": 0,
        # H4 (yalnız-ek): AI Pro seansında süre ŞU AN işliyor mu (bobinler sürülüyor); False = süre duruyor. None = seans yok ya da süresi
        # durmayan seans (elle / Otomatik).
        "sureIsliyor": None,
        "elapsedSec": 0,
        "durationSec": 0,
        "isActive": False,
    },
    # D1.E04 (İG-6.7): son ACİL DURDUR'un TEYİT durumu — "durdu" (`running:false`) ile "teyit edildi" AYRI. None = süreç
    # açıldığından beri E-stop yok. {"teyitli": bool, "kaynak": "estop" | "stm_ack", "zaman": epoch}.
    "estopTeyit": None,
    # Dashboard 'Hasta Özeti' kartının okuduğu aktif-seans hastası. None → aktif hasta yok.
    # Seans başlat/durdur'da set_live_patient/update_live_session_state ile güncellenir.
    "patient": None,
    "notifications": [],
    "system": {
        "softwareVersion": _APP_VERSION,
        "hardwareVersion": HARDWARE_VERSION,
        "deviceId": "PEMF-001",
        "startTime": datetime.now().isoformat(),
        "totalSessions": 0,
    },
}
_live_state_lock = threading.Lock()
#: S-DI.13 (istem 110 R1): aktif seansın GEÇEN süre tabanı — (monotonik an, o andaki geçen sn, duvar saati başlangıcı). Seans AKTİF
#: olurken (ya da çağıran geçen süreyi verince) kurulur, bitince düşer. `elapsedSec` eskiden yalnız başlat / durdur'da yazılıyordu
#: (hep 0 — ikiz `seans.gecenSn`, Y212 benimseme); artık canlı durum KOPYASI onu O ANDA hesaplar (`_aktif_tedavi_locked`).
#: BG60: ilk öge None = süre DURUYOR (AI Pro duraklatmada) — geçen süre donar.
_gecen_taban: tuple[float | None, float, float] | None = None
#: Bildirim kimliği SÜREÇLER ARASI benzersiz (1-G inceleme G-13.1): arayüz yerel "okundu" işaretini KİMLİĞE göre oturum
#: boyu saklar ve yeniden bağlanmada gelen snapshot'a uygular (`LiveDataContext` `readIdsRef`, #46). Sayaç her süreçte
#: 0'dan başlıyordu → arayüz açıkken backend yeniden başlayınca yeni süreçteki bildirimler (Y64 açılış bildirimi dahil)
#: önceki oturumda okunmuş kimlikleri alıp OKUNMUŞ görünüyordu (rozet yok — ölçüldü). Taban = süreç başlangıcının ms'si
#: (JS Number'da kesin, < 2^53); süreç içinde yine 1'er artar.
_notif_counter = time.time_ns() // 1_000_000
# ── BOBİN TOPOLOJİSİ ──────────────────────────────────────────────────────────
# FAZ 4 (sahip kararı 2026-09-10): bobin 6-7 ESP8266'dan STM32'ye TAŞINDI.
# Firmware `NUM_COILS = 7`, paket 120 bayt; bobin 6 → PE13, bobin 7 → PE15.
#
# ⚠️ SLOT 8 ESP'DE KALIYOR (sahip kararı "8. slot kalsın"): fiziksel bir bobin YOK, ama
# `_live_state["coils"]` 8 slotlu kalıyor → WS anlık-görüntü sözleşmesi ve `range(8)` geçen
# dokuz çağrı yeri DEĞİŞMİYOR. ESP yolu (MQTT/watchdog/E-stop aynası) böylece SİLİNMEDEN
# uykuda kalır; bir gün 8. bobin takılırsa tek satırla geri gelir.
#
# ⚠️ BU KÜMELER YÖNLENDİRMEYİ BELİRLER: `STM_COIL_IDS` seri porta, `ESP_COIL_IDS` MQTT'ye
# gider (`api_server` `/api/coil/{id}/control` ve batch yolları). Bir bobin YANLIŞ kümede
# olursa komut hiç ulaşmaz ve arayüz bunu göstermez — 2026-09-10'a kadar bobin 6-7 tam
# bu durumdaydı (kablo STM'e çekilmiş, komut MQTT'ye gidiyordu).
STM_COIL_IDS = set(range(1, 8))
ESP_COIL_IDS = {8}


def mqtt_mutabakat_bobinleri() -> list:
    """Açılış mutabakatının (çökme-kurtarma) MQTT STOP kapsamı — TEK KAYNAK (D1.75 · B-1.28), çağrı anında topolojiden.

    Topolojinin TAMAMI (STM ∪ ESP), ESP_COIL_IDS'e DARALTILMAZ: bugün MQTT START yalnız ESP bobinlerine gider ama ÖNCEKİ
    süreç eski bir sürüm olabilir (1.9.50 AI Pro bobin 6-7'ye `pemf/coil/{6,7}/control` START yayınlıyordu). Dinleyeni
    olmayan konuya STOP zararsızdır (Ö.4-Y8: STOP yalnız artar). Eskiden elle `range(1, 9)` idi — topoloji büyüyünce
    sessizce eksik kalırdı."""
    return sorted(set(STM_COIL_IDS) | set(ESP_COIL_IDS))


# ══════════════════════════════════════════════════════════════════════════════
# STM KOMUT REDDİ — "komut gitmiyor ama seans başlamış gibi görünüyor" (sahip, 2026-09-12)
# ══════════════════════════════════════════════════════════════════════════════
# SAHİP BİLDİRİMİ: "firmware sürüm uyumsuzluğundan dolayı bobinler komut almayacak bildirimi
# gelmesine ve gerçekten bobinlere komut gitmemesine rağmen seans başlatınca gerçekten
# başlıyormuş gibi her şey sorunsuz devam ediyor."
#
# ⚠️ NEDEN MEVCUT KAPILAR YAKALAMIYORDU (D1.52'den beri `HardwareController._stm_baslatma_engeli`
# bu kararı TÜM başlatma yollarında okur): `_stm_surus_hazir()` yalnız SERİ PORTUN AÇIK olup
# olmadığına bakar. Firmware uyuşmazlığında port AÇIKTIR, yazma BAŞARILIDIR — paketi reddeden
# KARTIN KENDİSİDİR ve bunu ASENKRON bir `STM_NACK: CRC` satırıyla söyler. Yani "yazabildim"
# ile "bobin çalıştı" arasındaki fark tam buraya düşüyordu: seans başlıyor, sayaç işliyor,
# geçmişe "Tamamlandı" yazılıyor — hiçbir bobin hiç enerjilenmemişken. Tıbbi kayıt YALAN oluyor.
#
# ⚠️ NEDEN "TEK NACK = RED" DEĞİL: tek bir NACK hat gürültüsü olabilir ve zaten yeniden
# gönderilir (`retry_last_payload`). SİSTEMATİK red, kartın HİÇBİR paketi ayrıştıramadığı
# durumdur. Ayırt edici ölçüt: ARADA KABUL (STM_OK) OLMADAN ard arda gelen NACK sayısı.
#: Ard arda bu kadar NACK "sistematik red" sayılır. Keep-alive 2 Hz → ~1,5 sn'de karar.
STM_RED_ESIGI = 3
#: Karar bu kadar süre tazelenmezse bayatlar (kalıcı kilitlenme olmasın).
#: ⚠️ Kart gerçekten reddediyorsa keep-alive her yarım saniyede yeni NACK üretir → karar taze kalır.
STM_RED_GECERLILIK_S = 10.0

_stm_red = {"ard_arda": 0, "son_an": 0.0, "son_mesaj": ""}
_stm_red_lock = threading.Lock()

#: D1.101 · Y20 (sahip): firmware duty ÜST sınırını NACK'ler (`main.c` Coil_DecodeAndValidatePacket) — satır biçimi
#: `RANGE coil=<n> field=duty value_milli=<istenen> max_milli=<tavan> kip=<bipolar|unipolar>`.
_DUTY_TAVANI_NACK = re.compile(
    r"RANGE coil=(\d+) field=duty value_milli=(-?\d+) max_milli=(\d+) kip=(bipolar|unipolar)"
)


def stm_duty_reddi_coz(mesaj: str) -> dict | None:
    """Firmware'in duty TAVANI NACK'i → {bobin, istenen_milli, tavan_milli, kip}; başka satır → None (D1.101).

    ⚠️ Backend tavanı BİLMEZ ve UYGULAMAZ (Ö.4-Y9, Y20): sayılar firmware satırından okunur — tavan firmware'de
    değişirse metin kendiliğinden doğru kalır."""
    m = _DUTY_TAVANI_NACK.search(str(mesaj or ""))
    if m is None:
        return None
    return {"bobin": int(m[1]), "istenen_milli": int(m[2]), "tavan_milli": int(m[3]), "kip": m[4]}


def stm_duty_reddi_metni(mesaj: str, sonuc: str = "", sifirla: bool = False, dil: str | None = None) -> str:
    """D1.101: duty tavanı NACK'i → operatörün EYLEM metni ("" = duty tavanı reddi değil). `sonuc`: sistemin ne
    yaptığı (ör. "seans DURDURULDU") — reddin hemen ardına yazılır.

    ⚠️ "Firmware uyuşmuyor, kartı yeniden programlayın" DENMEZ (`STM_RED_MESAJI`): kart güncel ve doğru çalışıyor;
    reddedilen İSTEKTİR. Operatör duty'yi düşürür ya da (bipolar) bobini Sürüş Kipi'nden Unipolar yapar.
    ⚠️ Y74 (sahip): `sifirla` — red ACİL DURDUR mandalını KURDUYSA (seansta red acil durdurma yolundan durdurur; mandal
    güvence katmanı olarak KALIR) metin eylemin İKİNCİ adımını da söyler: "… sonra 'Sıfırla'ya basın." Eskiden yalnız
    "duty'yi indirin" diyordu; operatör düzeltip başlatınca mandal 409'una çarpıyordu. Yalnız METİN — STOP yolu aynen.
    I18N-P1: `dil` — metin o dilde (`sonuc` HAZIR metin olarak o dilde verilir). Varsayılan `None` = etkin dil (istek / cihaz). ⚠️ ACİL DURDUR
    mandalının EYLEM metni ve günlük `dil="tr"` ile çağrılır (mandal yazısı değişmez)."""
    r = stm_duty_reddi_coz(mesaj)
    if r is None:
        return ""

    d = ceviri.gecerli_dil(dil) or ceviri.etkin_dil()

    def _yuzde(milli: int) -> str:
        return f"{milli / 10:g}".replace(".", ",") if d == "tr" else f"{milli / 10:g}"

    tavan = _yuzde(r["tavan_milli"])
    bipolar = r["kip"] == "bipolar"
    # TD6 · K3 (tezgâh Oturum 13): SADE metin — "çift / tek yönlü kip"; jargon ("bipolar", "UYGULANAMAZ", "REDDETTİ", milli)
    # YOK. Sayılar firmware satırından (tavan firmware'de değişirse metin kendiliğinden doğru kalır).
    kip = ceviri.t("bildirim.dutyReddi.kipCift", dil=d) if bipolar else ceviri.t("bildirim.dutyReddi.kipTek", dil=d)
    # Y74 (sahip) seçeneği KORUNUR: bipolar bobin Sürüş Kipi'nden Unipolar yapılabilir (K8 onayı DC bileşenini söyler).
    secenek = ceviri.t("bildirim.dutyReddi.secenek", dil=d) if bipolar else ""
    if sifirla:
        eylem = ceviri.t("bildirim.dutyReddi.eylemSifirla", dil=d, tavan=tavan, secenek=secenek)
    else:
        eylem = ceviri.t("bildirim.dutyReddi.eylem", dil=d, tavan=tavan, secenek=secenek)
    sonuc_eki = ("; " + sonuc) if sonuc else ""
    istenen = _yuzde(r["istenen_milli"])
    ek = {"bobin": r["bobin"], "kip": kip, "tavan": tavan, "istenen": istenen, "sonuc": sonuc_eki, "eylem": eylem}
    return ceviri.t("bildirim.dutyReddi.govde", dil=d, **ek)


def stm_red_duty_metni(sonuc: str = "", dil: str | None = None) -> str:
    """Y74 / 1-G §8 #2: kart ŞU AN sistematik reddediyorsa ve son red bir DUTY reddiyse (kart güncel, istek geçersiz)
    operatörün eylem metni — ACİL DURDUR mandalı kuruluysa "sonra 'Sıfırla'ya basın" ile; değilse "" (çağıran firmware
    uyuşmazlığı metnine düşer). Ret sonrası dar pencerede `/session/start`, AI Pro ve HC başlatma engeli "firmware sürümü
    uyuşmuyor, kartı yeniden programlayın" diyordu — yanlış eylem."""
    import time as _t

    with _stm_red_lock:
        reddediyor = (
            _stm_red["ard_arda"] >= STM_RED_ESIGI and (_t.monotonic() - _stm_red["son_an"]) <= STM_RED_GECERLILIK_S
        )
        son = _stm_red["son_mesaj"]
    if not reddediyor or stm_duty_reddi_coz(son) is None:
        return ""
    try:
        mandal = bool(estop_latch.mandalli_mi())
    except Exception:
        mandal = False
    return stm_duty_reddi_metni(son, sonuc, sifirla=mandal, dil=dil)


def stm_komut_reddi_bildir(mesaj: str = "") -> bool:
    """Karttan bir NACK geldi. Eşiğe ULAŞILDIYSA True döner (bu çağrıyla sistematik red oldu)."""
    import time as _t

    with _stm_red_lock:
        simdi_an = _t.monotonic()
        # ⚠️ D1.51 (B-1.1): son NACK'ten bu yana karar geçerliliği dolduysa bu NACK YENİ bir dizi başlatır. Eskiden
        # sayaç yalnız KABUL'de sıfırlanıyordu: kart hiç kabul etmezse kenar (<3 → ≥3) SÜREÇ ÖMRÜNDE BİR KEZ
        # oluşuyor, karar bayatlayıp yeni seans başladıktan sonra gelen NACK'ler 4, 5, 6… sayılıp seansı HİÇ
        # durdurmuyordu (sahte "Tamamlandı"). Taze kararda yeni NACK yeni kenar ÜRETMEZ (bildirim/E-stop seli yok).
        if (simdi_an - _stm_red["son_an"]) > STM_RED_GECERLILIK_S:
            _stm_red["ard_arda"] = 0
        onceki = _stm_red["ard_arda"] >= STM_RED_ESIGI
        _stm_red["ard_arda"] += 1
        # ⚠️ D1.101 · Y20: duty TAVANI reddi hat gürültüsü DEĞİLDİR — CRC'den geçmiş paketin İÇERİĞİ geçersiz, kart aynı
        # paketi her keep-alive'da yine reddeder → TEK NACK sistematik karardır. Eşiği beklemek, reddedilen durum
        # keep-alive'da dururken o paketlerdeki BAŞKA bobinlerin STOP'larını da (bütün paket reddedilir) ~1,5 sn
        # bekletirdi (Ö.4-Y8: STOP geciktirilmez). Kenar yine bir kez: taze kararda sonraki NACK kenar üretmez.
        if stm_duty_reddi_coz(mesaj) is not None:
            _stm_red["ard_arda"] = max(_stm_red["ard_arda"], STM_RED_ESIGI)
        _stm_red["son_an"] = simdi_an
        _stm_red["son_mesaj"] = str(mesaj or "")[:200]
        simdi = _stm_red["ard_arda"] >= STM_RED_ESIGI
    return simdi and not onceki


def stm_komut_kabulu_bildir() -> None:
    """Karttan KABUL (STM_OK) geldi → sayaç sıfırlanır.

    ⚠️ SIFIRLAMA ŞART: aksi halde aylar önceki tek bir gürültü NACK'i sayacı sonsuza dek
    yukarıda tutar ve sağlam bir kartta seans başlatmayı engelleriz — düzelttiğimiz arızanın
    tam tersi, ama aynı ölçüde yanlış.
    """
    with _stm_red_lock:
        _stm_red["ard_arda"] = 0
        _stm_red["son_mesaj"] = ""


def stm_komutlari_reddediyor() -> bool:
    """Kart ŞU AN komutları sistematik olarak reddediyor mu (firmware/protokol uyuşmazlığı)?"""
    import time as _t

    with _stm_red_lock:
        if _stm_red["ard_arda"] < STM_RED_ESIGI:
            return False
        return (_t.monotonic() - _stm_red["son_an"]) <= STM_RED_GECERLILIK_S


def stm_red_ozeti() -> dict:
    """Teşhis/arayüz için: reddediyor mu, kaç ard arda, son ham mesaj.

    ⚠️ `stm_komutlari_reddediyor()` BURADAN ÇAĞRILMAZ: `_stm_red_lock` yeniden-girişli
    değildir (`threading.Lock`), kilit altında çağırmak süreci kilitlerdi. Karar burada
    aynı ölçütle yeniden hesaplanır.
    """
    import time as _t

    with _stm_red_lock:
        ard_arda = _stm_red["ard_arda"]
        taze = (_t.monotonic() - _stm_red["son_an"]) <= STM_RED_GECERLILIK_S
        return {
            "reddediyor": ard_arda >= STM_RED_ESIGI and taze,
            "ard_arda": ard_arda,
            "son_mesaj": _stm_red["son_mesaj"],
        }


#: Bobinin sürücüdeki süre sınırını (`time.monotonic`, sn; yoksa None) OKUYAN işlev; `api_server` bağlar. Süreyi uygulayan sürücüdür.
bobin_son_tarihi = None


def _kalan_sureli(coil: dict) -> dict:
    """Bobinin yayın kopyası + `remainingSec` (yalnız-ek): çalışan bobinin kendi süresinin bitmesine kalan sn; çalışmıyorsa ya da
    bilinmiyorsa None. Saat değil süre gider: telefonun saati sunucununkinden kayık olabilir."""
    kalan = None
    if coil.get("running") and bobin_son_tarihi is not None:
        try:
            son = bobin_son_tarihi(coil["id"])
            kalan = None if son is None else max(0, math.ceil(son - time.monotonic()))
        except Exception:
            logging.getLogger(__name__).warning("bobinin kalan süresi okunamadı", exc_info=True)
    return {**coil, "remainingSec": kalan}


def _sync_stm_coils_locked() -> list[dict]:
    """Bobin 1-7'yi canlı STM bağlantı durumundan türetir (faz 4: 5 → 7).

    ⚠️ Bu döngü `STM_COIL_IDS` ile AYNI kapsamda olmalı. Ayrışırsa bobin 6-7 `connected`
    alanını hiç güncellemez → STM çevrimdışıyken kart "Hazır"da asılı kalır (2026-09-10'da
    ESP tarafında ölçülen arızanın aynısı).
    """
    stm_online = _live_state["stm"] == "online"
    snapshots = []
    for idx in range(len(STM_COIL_IDS)):
        coil = _live_state["coils"][idx]
        coil["stm32Driven"] = True
        coil["connected"] = stm_online
        if not stm_online:
            coil["running"] = False
            # ⚠️ ETKİN SÜRÜŞ KİPİ DE UNUTULUR. Bu alan "kartın BANA BİLDİRDİĞİ kip"tir;
            # kart gittiğinde artık kimse doğrulamıyor demektir. Eski değeri tutmak,
            # yeniden bağlanan (belki YENİDEN PROGRAMLANMIŞ, belki BAŞKA) bir kart için
            # doğrulanmamış bir kipi doğrulanmış gibi göstermek olurdu. None → arayüz
            # kısa çizgi gösterir ve ilk ACK'te gerçek kip geri gelir.
            coil["unipolar"] = None
            # Y69: ETKİN duty de "kartın bildirdiği"dir — aynı gerekçeyle unutulur (ilk ACK'te geri gelir).
            coil["dutyEtkin"] = None
        snapshots.append(dict(coil))
    return snapshots


def update_live_coil_kip(coil_id: int, unipolar: bool) -> None:
    """Bobinin ETKİN sürüş kipini canlı duruma yazar (ACK `K=` alanından)."""
    idx = coil_id - 1
    if not (0 <= idx < 8):
        return
    with _live_state_lock:
        if _live_state["coils"][idx].get("unipolar") == bool(unipolar):
            return  # değişmedi → boşuna yayın yapma
        _live_state["coils"][idx]["unipolar"] = bool(unipolar)
        snapshot = dict(_live_state["coils"][idx])
    _ws_broadcast_sync({"type": "coil_status", "coilId": coil_id, "data": snapshot})


def update_live_coil_kip_istegi(etkin_maske: int, bobin_sayisi: int) -> None:
    """T-c: backend'in KAYITLI sürüş kipi isteğini (bit i = bobin i+1 unipolar; yetenekle OR'lanmış) canlı duruma yazar ve değişen
    bobini yayınlar — başka istemci / yeniden açılan ekran kutularını bundan başlatır. Kartın bildirdiği `unipolar`a DOKUNMAZ."""
    degisen = []
    with _live_state_lock:
        for idx in range(min(int(bobin_sayisi), 8)):
            yeni = bool((int(etkin_maske) >> idx) & 1)
            coil = _live_state["coils"][idx]
            if coil.get("unipolarIstek") is not yeni:
                coil["unipolarIstek"] = yeni
                degisen.append((idx + 1, dict(coil)))
    for coil_id, snapshot in degisen:
        _ws_broadcast_sync({"type": "coil_status", "coilId": coil_id, "data": snapshot})


def update_live_coil_etkin_duty(coil_id: int, yuzde: float) -> None:
    """Y69: bobinin ETKİN duty'sini (%) canlı duruma yazar (ACK `E=` alanından). Sürüşe/istenen duty'ye DOKUNMAZ."""
    idx = coil_id - 1
    if not (0 <= idx < 8):
        return
    with _live_state_lock:
        if _live_state["coils"][idx].get("dutyEtkin") == float(yuzde):
            return  # değişmedi → boşuna yayın yapma
        _live_state["coils"][idx]["dutyEtkin"] = float(yuzde)
        snapshot = dict(_live_state["coils"][idx])
    _ws_broadcast_sync({"type": "coil_status", "coilId": coil_id, "data": snapshot})


def stm_surus_hazir() -> bool:
    """STM sürüş yolu komut KABUL EDEBİLİR durumda mı?

    ⚠️ NEDEN VAR (saha, 2026-09-11): STM kopukken `/api/coil/1/control`
    `{"status":"success","transport":"stm32"}` döndürüyordu. Donanım yokken, hiçbir şey
    çalışmayacakken "başarılı" — bu deponun tekrarlayan SESSİZ BAŞARISIZLIK sınıfı.
    `stm_is_connected` backend'in hiçbir yerinde kontrol edilmiyordu; tek kapı istemci
    tarafındaydı (`CoilParameterPanel`), yani mobil/AI/doğrudan-API çağrıları kapısızdı.

    ⚠️ NEDEN `core.stm_is_connected` DEĞİL, BU ALAN: aynı EXE sunucuda `PEMF_SIMULATE=1`
    ile demo koşuyor ve simülasyon döngüsü `core.stm_is_connected`i AYARLAMAZ — yalnız
    `_live_state["stm"]`i "online" yapar. Kapıyı core alanına bağlamak demo/sunucu
    dağıtımında HİÇBİR bobinin başlatılamamasına yol açardı. Bu alan ayrıca arayüzün
    okuduğu alandır → backend artık ekranda görünenle AYNI şeyi söyler.

    Kapı: backend/server/tests/test_stm_unplugged_start_reject.py
    """
    with _live_state_lock:
        return _live_state["stm"] == "online"


#: `_bildir`in iki dilli metni — `_push_notification` imzası (message, level) DEĞİŞMEZ (çağıranlar / test yakalayıcıları 2 argümanlıdır).
_BILDIRIM_MESAJLARI: contextvars.ContextVar[dict | None] = contextvars.ContextVar(
    "pemf_bildirim_mesajlari", default=None
)


#: UX-113 + INC-D-46 (Y658): aynı (düzey, metin) bildirimi İLKİNDEN bu süre içinde yeniden gelirse YENİ satır açılmaz — var olan
#: satırın `tekrar` sayacı artar, yayın gitmez (zil aynı saniyedeki iki "Acil durdurma uygulandı" ile dolmaz). Pencere YALNIZ aynı olayın
#: çift iletisini kapsar: eski 60 sn, AYRI bir güvenlik olayını (40 sn sonra ikinci ACİL DURDUR / watchdog / teyitsiz STOP) da yutuyordu —
#: yayın yok, satır eski kimlik + istemcide "okundu" → zilde İZ YOKTU. BLD-K'nin "aynı olay 60 sn içinde tek CİHAZ bildirimi" kuralı
#: zil değil telefon katmanıdır (G6a `cihaz_bildirimi`). Yalnız BİLDİRİMİ etkiler — STOP yolları buraya bağlı değildir.
BILDIRIM_TEKRAR_PENCERESI_S = 2.0
#: Birleştirme saati (monoton; testte sahtelenir).
_bildirim_saati = time.monotonic
#: (düzey, metin) → (satırın kimliği, ilk görülme anı). `_live_state_lock` altında.
_son_bildirim: dict[tuple[str, str], tuple[int, float]] = {}


def _tekrari_birlestir_locked(message: str, level: str) -> tuple[bool, float | None]:
    """`_live_state_lock` ALTINDA: aynı bildirim pencere içinde zaten listedeyse sayacını artırır → (True, _). Değilse (False, şimdi).
    ⚠️ I18NI-O.1: ASLA fırlatmaz — saat / durum okunamazsa birleştirme yapılmaz, bildirim YENİ satır olarak eklenir (kayıp yok)."""
    try:
        simdi = float(_bildirim_saati())
        onceki = _son_bildirim.get((level, message))
        if onceki is not None and simdi - onceki[1] < BILDIRIM_TEKRAR_PENCERESI_S:
            var = next((n for n in _live_state["notifications"] if n.get("id") == onceki[0]), None)
            if var is not None:  # zil temizlendi / 50 sınırıyla düştüyse eski kimliğe sayaç YAZILMAZ
                var["tekrar"] = int(var.get("tekrar", 1)) + 1
                var["sonTimestamp"] = datetime.now().isoformat()
                return True, simdi
        for k in [k for k, (_i, t0) in _son_bildirim.items() if simdi - t0 >= BILDIRIM_TEKRAR_PENCERESI_S]:
            del _son_bildirim[k]
        return False, simdi
    except Exception:
        logging.getLogger(__name__).warning(
            "bildirim tekrar birleştirmesi yapılamadı — bildirim YENİ satır", exc_info=True
        )
        return False, None


# ── SHP-22 / BLD-K (D:G6a) — TELEFON (cihaz) BİLDİRİMİ: zilin SEÇİLMİŞ alt kümesi ─────────────────────────────────────────────────
#: Hangi tür telefona gider, hangi kanalla (Güvenlik yüksek / sesli · Seans · Bilgi sessiz). Çağıran `_bildir(..., meta=cihaz_meta(tür))`
#: verir; meta `_BILDIRIM_META` contextvar'ıyla `_push_notification`'a taşınır (2 argümanlı imza DEĞİŞMEZ). Meta'sız bildirim YALNIZ zilde.
CIHAZ_BILDIRIM_TURLERI: dict[str, str] = {
    "BLD-1": "guvenlik",  # durdurma DOĞRULANAMADI — bobinler hâlâ çalışıyor olabilir
    "BLD-2": "guvenlik",  # bobin alarmı / aşırı sıcaklık uyarısı (soğudu: yalnız zil)
    "BLD-3": "guvenlik",  # kart koptu / kart gözetimi (watchdog) / kapanışta mandal / uyku kesintisi (SHP-22 "seans kesildi")
    "BLD-4": "guvenlik",  # beklenmedik çalışan bobin → güvenlik durdurması
    "BLD-5": "seans",  # seansa 2 dk kaldı (telefonda seçimli, varsayılan AÇIK)
    "BLD-6": "seans",  # AI Pro kendiliğinden durdu (kaynak `ai_router._kendiliginden_durdu_bildir` / `_sabit_numune_stopu`, DS-05)
    "BLD-7": "seans",  # kabin alan sensörü (yalnız seans sürerken)
    "BLD-8": "guvenlik",  # cihaz eşleşti (`auth_router._yeni_eslesme_bildir`, DS-05) / eşleşme kaldırıldı (`_eslesme_kaldirildi_bildir`, Y778)
    "BLD-10": "bilgi",  # uzun yapay zekâ analizi bitti (kaynak `ai_router._bitince_haber_ver`) — ev sahibine giden TEK tür
    "ACIL-DURDUR": "guvenlik",  # SHP-22: ACİL DURDUR basıldı
    "SEANS-BITTI": "seans",  # SHP-22: seans süresi doldu, tamamlandı
}
#: BLD-K "aynı olay 60 sn içinde TEK bildirim": aynı (tür, olay) İLKİNDEN bu süre içinde yeniden gelirse AYNI `kimlik` → telefon var olan
#: bildirimi DEĞİŞTİRİR (yeni bildirim açmaz). Aynı metin → `tekrar` artar (OLAY sayısı, INC-D-77 (7)); farklı metin (INC-D-53: kablo çıkınca "kilit kuruldu" +
#: "seans durduruldu") → aynı bildirime SATIR eklenir, hiçbir ileti kaybolmaz. Olay verilmemişse metnin kendisi. Zil ayrı (INC-D-46: ≤ 2 sn).
CIHAZ_TEKRAR_PENCERESI_S = 60.0
_BILDIRIM_META: contextvars.ContextVar[dict | None] = contextvars.ContextVar("pemf_bildirim_meta", default=None)
#: (tür, olay ya da TR metin) → (kimlik, ilk görülme anı, satırlar {(TR, EN): kaç kez}). `_live_state_lock` altında.
_cihaz_son: dict[tuple[str, str], tuple[str, float, dict[tuple[str, str], int]]] = {}
_cihaz_sayac = 0
#: Süreç başına önek: sunucu yeniden başlayınca kimlik telefondaki ESKİ bildirimin yerine geçmez.
_CIHAZ_ONEK = uuid.uuid4().hex[:6]


def cihaz_meta(tur: str, olay: str | None = None) -> dict:
    """`_bildir(..., meta=…)` için meta. Bilinmeyen tür = çağıran hatası (KeyError, modül yüklenirken / testte yakalanır).
    `olay`: TEK fiziksel olayın birden çok iletisini telefonda tek bildirimde toplayan ad (ör. "stm_disconnected") — INC-D-53."""
    return {"tur": tur, "kanal": CIHAZ_BILDIRIM_TURLERI[tur], "olay": olay}


# ── 2.4.5 #58 / #22 — ÇÖZÜLEN UYARI: neden ortadan kalkınca zil satırı `cozuldu` + `read` olur (Ana Ekran kırmızı kalmaz) ────────────
#: «durma»: bobinler durmamış olabilir — kartın GERÇEK tüm-sıfır yanıtı ya da teyitli ACİL DURDUR çözer. «kilit»: kopma / kesinti / ACİL
#: DURDUR uygulandı — ayrıca kilit AÇILMALI. Sınıf telefon türünden gelir; meta `cozum` verirse o geçerli. Listede olmayan tür ÇÖZÜLMEZ.
#: «seans» ve «dosya» süren iştir, kanıtla değil iş bitince kapanır (`satirlari_kapat`).
_COZUM_SINIFI = {"BLD-1": "durma", "BLD-3": "kilit", "ACIL-DURDUR": "kilit"}
#: Çözüm bekleyen satırlar: bildirim kimliği → {"sinif", "durdu": bu satırdan SONRA durma kanıtı geldi mi}. `_live_state_lock` altında.
_cozum_bekleyen: dict[int, dict] = {}


def _cozum_sinifi(meta: dict | None) -> str | None:
    return (meta or {}).get("cozum") or _COZUM_SINIFI.get((meta or {}).get("tur"))


def _suren_uyariyi_cikar_locked(message: str, meta: dict | None) -> dict | None:
    """YE-13: «bobinler durmamış olabilir» bir DURUMDUR, kanıt gelene dek sürer. Kart yokken ACİL DURDUR'a her basış aynı cümleden bir satır
    daha açıyor, Ana Ekran'ın altı görünmüyordu. Aynı cümlenin çözülmemiş satırı listeden çıkar (dönen değer), yerine yenisi girer: yeni
    kimlik ve saatle, okunmamış olarak. Olayın denetim kaydı ve telefon bildirimi her basışta yine gider. Tek olayın toplanan iletileri
    (`olay`, kablo çekilişi) buraya girmez: ikinci çekiliş ayrı satırdır."""
    if _cozum_sinifi(meta) != "durma" or (meta or {}).get("olay"):
        return None
    satirlar = _live_state["notifications"]
    eski = next((n for n in satirlar if n.get("message") == message and n.get("id") in _cozum_bekleyen), None)
    if eski is not None:
        satirlar.remove(eski)
    return eski


def _cozum_kaydet_locked(kimlik: int, meta: dict | None) -> None:
    """Yeni ya da yinelenen uyarı satırını beklemeye alır: olay yeniden olduysa eski kanıt GEÇMEZ. Listeden düşen satırın kaydı silinir."""
    tur = (meta or {}).get("tur")
    sinif = _cozum_sinifi(meta)
    if sinif:
        # "ACİL DURDUR uygulandı" yalnız durdurma TEYİTLİYKEN yazılır (INC-D-52) → kanıtı baştan var, kilidin açılmasını bekler.
        _cozum_bekleyen[kimlik] = {"sinif": sinif, "durdu": tur == "ACIL-DURDUR"}
    if _cozum_bekleyen:
        duran = {n.get("id") for n in _live_state["notifications"]}
        for k in [k for k in _cozum_bekleyen if k not in duran]:
            del _cozum_bekleyen[k]


def uyarilari_coz(durdu: bool = False) -> bool:
    """Nedeni ortadan kalkan uyarıları çözer — TEK yer. `durdu`: bobinlerin durduğu ŞU AN kanıtlandı (kartın tüm-sıfır yanıtı ya da
    teyitli ACİL DURDUR); kilit açılınca (`Sıfırla`) argümansız çağrılır. Satırın metni ve düzeyi DEĞİŞMEZ (iz kalır); `cozuldu: true` +
    `read: true` yazılır ve tam anlık görüntü yayınlanır. Yalnız GÖRÜNÜRLÜK — STOP / ACİL DURDUR'a dokunmaz (Ö.4-Y8). @return değişti mi."""
    if not _cozum_bekleyen:
        return False  # kart her sıfır yanıtında çağırır: bekleyen yokken kilit de yayın da yok
    kilitli = estop_latch.mandalli_mi()
    with _live_state_lock:
        for b in _cozum_bekleyen.values():
            b["durdu"] = b["durdu"] or durdu
        cozulen = {
            k
            for k, b in _cozum_bekleyen.items()
            if b["durdu"] and (b["sinif"] == "durma" or b["sinif"] == "kilit" and not kilitli)
        }
        for k in cozulen:
            del _cozum_bekleyen[k]
        satirlar = _live_state["notifications"]
        degisen = [i for i, n in enumerate(satirlar) if n.get("id") in cozulen]
        for i in degisen:
            satirlar[i] = {**satirlar[i], "cozuldu": True, "read": True}
        for k in [k for k, (kimlik, _t0) in _son_bildirim.items() if kimlik in cozulen]:
            del _son_bildirim[k]  # aynı uyarı yeniden gelirse çözülmüş satırın sayacı değil YENİ satır
    if degisen:
        _ws_broadcast_sync({"type": "snapshot", "data": _build_ws_snapshot()})
    return bool(degisen)


def satirlari_kapat(sinif: str, uret, cozuldu: bool = False) -> bool:
    """Süren bir işin satırını iş BİTİNCE kapatır (meta `cozum`): «seans» (Seans başladı · bitiş …) ve «dosya» (kilit dosyasının yazımı
    sürüyor). `uret(dil, satir)` metni satırınkinin YERİNE geçer. İşin bittiğini çağıran bilir; durma kanıtı ve kilit bunları
    kapatmaz (`uyarilari_coz`). Yalnız görünürlük; durdurmaya dokunmaz. @return değişti mi."""
    if not any(b["sinif"] == sinif for b in list(_cozum_bekleyen.values())):
        return False  # her durdurma yolu çağırır: bekleyen yokken kilit de yayın da yok
    with _live_state_lock:
        kapanan = {k for k, b in _cozum_bekleyen.items() if b["sinif"] == sinif}
        for k in kapanan:
            del _cozum_bekleyen[k]
        satirlar = _live_state["notifications"]
        degisen = [i for i, n in enumerate(satirlar) if n.get("id") in kapanan]
        for i in degisen:
            mesajlar = {dil: uret(dil, satirlar[i]) for dil in ceviri.DILLER}
            satirlar[i] = {**satirlar[i], "message": mesajlar[ceviri.YEDEK_DIL], "mesajlar": mesajlar}
            if cozuldu:
                satirlar[i].update(cozuldu=True, read=True)
        for k in [k for k, (kimlik, _t0) in _son_bildirim.items() if kimlik in kapanan]:
            del _son_bildirim[k]  # iş yeniden başlarsa kapanmış satırın sayacı değil YENİ satır
    if degisen:
        _ws_broadcast_sync({"type": "snapshot", "data": _build_ws_snapshot()})
    return bool(degisen)


def cihaz_bildirimi_yayinla(meta, mesajlar, level: str = "info") -> None:
    """WS `cihaz_bildirimi` — telefon bildirimi çekirdeğinin (`frontend/ui` `useDeviceNotice`) TEK girdisi. Yük YALNIZ kimlik / tür / kanal /
    düzey / iki dilli metin / tekrar / zaman taşır: hasta adı, profil, dosya yolu YOK (kilit ekranı). Bulut push YOK — yalnız mevcut WS.
    ⚠️ I18NI-O.1: HİÇBİR koşulda FIRLATMAZ (bazı yollarda STOP'tan ÖNCE koşar)."""
    global _cihaz_sayac
    try:
        tur = (meta or {}).get("tur")
        kanal = CIHAZ_BILDIRIM_TURLERI.get(tur)
        if kanal is None or not isinstance(mesajlar, dict):
            return
        tr = str(mesajlar.get("tr") or "")
        if not tr:
            return
        en = str(mesajlar.get("en") or tr)
        simdi = float(_bildirim_saati())
        with _live_state_lock:
            for k in [k for k, v in _cihaz_son.items() if simdi - v[1] >= CIHAZ_TEKRAR_PENCERESI_S]:
                del _cihaz_son[k]
            anahtar = (tur, str(meta.get("olay") or tr))
            onceki = _cihaz_son.get(anahtar)
            if onceki is None:
                _cihaz_sayac += 1
                kimlik, t0, satirlar = f"{_CIHAZ_ONEK}-{_cihaz_sayac}", simdi, {(tr, en): 1}
            else:
                kimlik, t0, satirlar = onceki[0], onceki[1], {**onceki[2]}
                satirlar[(tr, en)] = satirlar.get((tr, en), 0) + 1
            # INC-D-77 (7): sayaç OLAYI sayar — iki satırlı olay iki kez olunca her satır 2 kez gelir (toplam değil, en çok gelen satır)
            tekrar = max(satirlar.values())
            _cihaz_son[anahtar] = (kimlik, t0, satirlar)
        veri = {
            "kimlik": kimlik,
            "tur": tur,
            "kanal": kanal,
            "duzey": str(level),
            "mesajlar": {"tr": "\n".join(s[0] for s in satirlar), "en": "\n".join(s[1] for s in satirlar)},
            "tekrar": tekrar,
            "zaman": datetime.now().isoformat(),
        }
        _ws_broadcast_sync({"type": "cihaz_bildirimi", "data": veri})
    except Exception:
        logging.getLogger(__name__).warning("cihaz bildirimi yayınlanamadı (zil SÜRER)", exc_info=True)


def _push_notification(message: str, level: str = "info", mesajlar: dict | None = None) -> None:
    """Bildirimi canlı duruma ekler ve WS ile yayınlar. `message` HER ZAMAN Türkçedir (eski istemci / günlük / denetim). `mesajlar`
    ({"tr": …, "en": …}) varsa arayüz KENDİ dilindekini gösterir (I18N-P1 · KURALLAR §4.9: sunucu metnine göre dallanılmaz, alan eklenir).
    UX-113 / INC-D-46: aynı (düzey, metin) 2 sn içinde yeniden gelirse (aynı olayın çift iletisi) var olan satırın `tekrar` sayacı
    artar, yeni satır / yayın YOK; ayrı olay (≥ 2 sn) YENİ satır + yayın."""
    global _notif_counter
    if mesajlar is None:
        mesajlar = _BILDIRIM_MESAJLARI.get()
    with _live_state_lock:
        birlesti, simdi = _tekrari_birlestir_locked(message, level)
        if birlesti:
            _cozum_kaydet_locked(_son_bildirim[(level, message)][0], _BILDIRIM_META.get())
            return
        # Audit P3: ID artışını KİLİT altına al — paho MQTT callback + STM seri-loop thread'leri
        # aynı anda okuyup yazarsa iki bildirim aynı id'yi paylaşır (ID'ye göre dedup eden React
        # istemci birini düşürür/yanlış render eder).
        _notif_counter += 1
        notif = {"id": _notif_counter, "message": message, "level": level, "timestamp": datetime.now().isoformat()}
        if mesajlar:
            notif["mesajlar"] = dict(mesajlar)
        eski = _suren_uyariyi_cikar_locked(message, _BILDIRIM_META.get())
        if eski is not None:
            notif["tekrar"] = int(eski.get("tekrar", 1)) + 1
        olay = (_BILDIRIM_META.get() or {}).get("olay")
        # 2.4.5 #6: tek olayın (kablo çekildi) iletileri zilde ayrı durur; arayüz aynı `olay`ı tek satırda gösterir
        if olay:
            notif["olay"] = olay
        _live_state["notifications"].insert(0, notif)
        if len(_live_state["notifications"]) > 50:
            _live_state["notifications"].pop()
        if simdi is not None:
            _son_bildirim[(level, message)] = (notif["id"], simdi)
        meta = _BILDIRIM_META.get()
        _cozum_kaydet_locked(notif["id"], meta)
    _ws_broadcast_sync({"type": "notification", "data": notif})
    if meta and not meta.get(
        "yalniz_zil"
    ):  # SHP-22: seçilmiş alt küme telefona (zil çift iletisi yukarıda birleşti → telefona da gitmez)
        cihaz_bildirimi_yayinla(meta, notif.get("mesajlar") or {"tr": message}, level)
    if eski is not None:  # istemci eski satırı listesinden ancak tam görüntüyle düşürür
        _ws_broadcast_sync({"type": "snapshot", "data": _build_ws_snapshot()})


def _bildir(uret, level: str = "info", gonder=None, meta: dict | None = None) -> None:
    """İKİ DİLLİ bildirim (I18N-P1): `uret(dil) -> str` her dil için metni üretir (`ceviri.t("…", dil=dil, …)`). Bildirim bir istek
    bağlamında DEĞİL, arka plan iş parçacığında (MQTT / STM seri / bekçi) doğar → dili o an bilinmez; İKİ dilde de üretilir, arayüz
    seçili dilini gösterir. `message` = Türkçe (bayt bayt eskisi); `mesajlar` = {tr, en}.

    ⚠️ I18NI-O.1 (Ö.4-Y8): HİÇBİR koşulda FIRLATMAZ. Güvenlik yollarında (STM kopması / watchdog'u, ESP alarmı, seansta komut reddi)
    `_bildir` `_emergency_stop_async`'ten ÖNCE ve aynı try gövdesinde koşar — metin üretimi atsaydı STOP tetiklenmezdi. Bir dilin metni
    üretilemezse öteki dilinki kullanılır; ikisi de üretilemezse bildirim yalnız günlüğe yazılır (STOP yine tetiklenir).
    SHP-22: `meta` (`cihaz_meta(tür)`) verilirse bildirim telefona da gider (`cihaz_bildirimi_yayinla`, contextvar ile)."""
    mesajlar = {}
    for dil in ceviri.DILLER:
        try:
            mesajlar[dil] = str(uret(dil))
        except Exception:
            logging.getLogger(__name__).exception(
                "bildirim metni uretilemedi (dil=%s) — bildirim/STOP akisi SURER", dil
            )
    if not mesajlar:
        return
    for dil in ceviri.DILLER:
        mesajlar.setdefault(dil, next(iter(mesajlar.values())))
    jeton = _BILDIRIM_MESAJLARI.set(mesajlar)
    jeton_meta = _BILDIRIM_META.set(meta)
    try:
        (gonder or _push_notification)(mesajlar[ceviri.YEDEK_DIL], level)
    finally:
        _BILDIRIM_META.reset(jeton_meta)
        _BILDIRIM_MESAJLARI.reset(jeton)


def _efield_snapshot():
    """Canlı E-alanı önbelleğini oku. İçe aktarma HATA verirse (paket yok / model yok)
    snapshot BOZULMAZ — alan None kalır ve UI bar'ı hiç göstermez."""
    try:
        from pemf_backend.field import efield_live

        return efield_live.get_live()
    except Exception:
        return None


def _gecen_locked() -> float:
    """Aktif seansın o andaki geçen süresi (sn; kilit ALTINDA). Süre duruyorsa (AI Pro duraklatmada) donduğu değer."""
    mono, gecen, _epoch = _gecen_taban
    return gecen if mono is None else gecen + max(0.0, time.monotonic() - mono)


def _aktif_tedavi_locked() -> dict:
    """S-DI.13: kilit ALTINDA `activeTreatment` KOPYASI — aktifse `elapsedSec` seans tabanından O ANDA hesaplanır ve `baslangicEpoch`
    (yalnız-ek; duvar saati, sn) verilir; aktif değilse `baslangicEpoch` None (ölçülmeyen null)."""
    d = dict(_live_state["activeTreatment"])
    if d.get("isActive") and _gecen_taban is not None:
        mono, gecen, epoch = _gecen_taban
        d["elapsedSec"] = int(_gecen_locked())
        # BG60 · Y776: süre duruyor → istemcinin başlangıçtan saydığı süre de aynı kalsın
        d["baslangicEpoch"] = time.time() - gecen if mono is None else epoch
    else:
        d["baslangicEpoch"] = None
    return d


def aktif_tedavi_kopyasi() -> dict:
    """S-DI.13: canlı `activeTreatment` kopyası (geçen süre hesaplanmış) — kilidi kendisi alır."""
    with _live_state_lock:
        return _aktif_tedavi_locked()


def _build_ws_snapshot() -> dict:
    """Anlık durum özeti (WebSocket'e ilk bağlanıldığında gönderilir)."""
    with _live_state_lock:
        _sync_stm_coils_locked()
        coils_list = [_kalan_sureli(_live_state["coils"][i]) for i in range(8)]
        return {
            "gateway": _live_state["gateway"],
            "mqtt": _live_state["mqtt"],
            "internet": _live_state["internet"],
            "stm": _live_state["stm"],
            "activeTreatment": _aktif_tedavi_locked(),
            "coils": coils_list,
            "notifications": _live_state["notifications"][:10],
            "system": _live_state["system"],
            "patient": _live_state.get("patient"),
            # CANLI E-ALANI (2026-08-06): yalnız ÖNBELLEK okunur — ONNX bu istek yolunda
            # ÇALIŞMAZ (bkz. field/efield_live.py). Bağlam/seans yoksa None → UI bar'ı gizler.
            "eField": _efield_snapshot(),
            # D1.81 · Y4 (yalnız-ek): acil durdurma mandalı — arayüz (Karşılama/Giriş dahil) "Sıfırla"yı gösterir.
            "estopMandali": estop_latch.durum(),
            # D1.E04 (yalnız-ek): son E-stop teyitsizse arayüz kayan ACİL DURDUR'u "(teyitsiz)" ile ekranda tutar.
            "estopTeyit": _live_state.get("estopTeyit"),
            # TD1 (yalnız-ek): kart ↔ uygulama paket uyumu — arayüz kalıcı bandı (K1 / K2) ve "Donanım" rozeti buradan.
            "stmUyum": _live_state.get("stmUyum"),
            # OF1 e(i) (yalnız-ek): otomatik kart güncellemesi gerekli ama yapılamıyor (yakıcı / ST-Link yok) → arayüz kart bandı eylemi.
            "kartGuncelleme": _live_state.get("kartGuncelleme"),
            # CH4 · Y154 (yalnız-ek): akım sensörü bayrağı (`pemf_backend.device.current_sensing`, varsayılan KAPALI) — arayüz akım satırlarını YALNIZ
            # `true` iken çizer (alanı göndermeyen eski backend → gizli).
            "akimOlcumu": akim_olcumu_acik(),
            # Y230 (BE 3 · yalnız-ek): ESP alt sistemi açık mı — arayüzün ESP / MQTT yüzeylerini çizmesinin TEK kaynağı (alanı göndermeyen
            # eski backend → gizli; ESP bugün sahada kapalı).
            "espEtkin": esp_etkin(),
            # Y839 (yalnız-ek): erişim kilidi "off" | "log" | "on" — arayüz `/api/access/me`yi yalnız "on" iken ister (alan yoksa "off").
            "moduleLock": module_gate.lock_state(),
        }


def stm_uyum_yaz(veri: dict) -> dict:
    """TD1: çekirdeğin `hardware.stm.uyum` kararını canlı duruma yaz ve yayınla (`stm_uyum`). Yalnız GÖRÜNÜRLÜK — STOP /
    ACİL DURDUR'a dokunmaz (Ö.4-Y8). `ayrinti` destek metnidir (teknik); operatöre `mesaj` gösterilir."""
    v = veri if isinstance(veri, dict) else {}
    durum = {
        "uyumlu": v.get("uyumlu") if v.get("uyumlu") in (True, False) else None,
        "kod": v.get("kod") or None,
        "mesaj": str(v.get("mesaj") or ""),
        "ayrinti": str(v.get("sebep") or ""),
        # İstem 110 R1 (yalnız-ek): kartın beyan ettiği yazılım sürümü (ör. "DDS v2.6"); bilinmiyorsa "" — Ayarlar "Kart yazılımı".
        "surum": str(v.get("surum") or ""),
    }
    with _live_state_lock:
        _live_state["stmUyum"] = durum
    _ws_broadcast_sync({"type": "stm_uyum", "data": dict(durum)})
    return durum


#: OF1 e(i): arayüzün bant çizdiği kart güncelleme kodları (makine-okur; metin arayüz kataloğunda — sunucu metnine göre dallanılmaz).
KART_GUNCELLEME_KODLARI = ("FW-YAKICI", "FW-STLINK")
#: Y809 (2.4.5): kart denetiminin son hâli ve operatörün yapacağı iş (makine-okur; anlamları `update/firmware_manager.KD_*` / `EY_*`).
#: Y843: `eski_surumle` = önerilen yazılım tutmadı, kart eski yazılımıyla çalışıyor · `yarim_kaldi` = yazım kesildi, kart konuşmuyor.
KART_DURUMLARI = (
    "uyumlu",
    "guncellenecek",
    "internet_bekleniyor",
    "guncelleniyor",
    "basarisiz",
    "eski_surumle",
    "yarim_kaldi",
)
KART_EYLEMLERI = (
    "yok",
    "internet",
    "seansi_bitir",
    "kilidi_ac",
    "yakici",
    "stlink",
    "yeniden_baslat",
    "destek",
    "kabloyu_tak",
)


def kart_guncelleme_yaz(veri: dict) -> dict:
    """OF1 e(i) · Y321: otomatik kart güncellemesi GEREKLİ ama yapılamıyor (yakıcı yok `FW-YAKICI` / ST-Link seçilemedi `FW-STLINK`) →
    canlı durum + WS `kart_guncelleme`; `kod: None` bandı kaldırır. Yalnız GÖRÜNÜRLÜK — STOP / ACİL DURDUR'a dokunmaz (Ö.4-Y8).
    `ayrinti` destek metnidir (teknik, Türkçe); operatör metni arayüz kataloğunda (`guvenlik.stmUyum.*`).
    Y809 (yalnız-ek): `durum` (kart yok / karar yok → None) · `eylem` · `kartSurum` / `hedefSurum` (kısa sürüm ya da "")."""
    v = veri if isinstance(veri, dict) else {}
    durum = {
        "kod": v.get("kod") if v.get("kod") in KART_GUNCELLEME_KODLARI else None,
        "ayrinti": str(v.get("ayrinti") or "")[:600],
        "durum": v.get("durum") if v.get("durum") in KART_DURUMLARI else None,
        "eylem": v.get("eylem") if v.get("eylem") in KART_EYLEMLERI else "yok",
        "kartSurum": str(v.get("kartSurum") or "")[:20],
        "hedefSurum": str(v.get("hedefSurum") or "")[:20],
    }
    with _live_state_lock:
        _live_state["kartGuncelleme"] = durum
    _ws_broadcast_sync({"type": "kart_guncelleme", "data": dict(durum)})
    return durum


_ALAN_YOK = object()


def estop_teyidi_yaz(teyitli: bool, kaynak: str = "estop", calisiyordu=_ALAN_YOK) -> dict:
    """D1.E04 · İG-6.7: ACİL DURDUR'un TEYİT durumunu yaz ve yayınla (`estop_teyit`). Teyitten BAĞIMSIZ `running:false`
    yayını (canlı durum sıfırlaması) "durdu" kanıtı DEĞİLDİR; istemci görünür durdurmayı bu alana göre tutar.
    Yalnız RAPOR — STOP'u kapılamaz, gönderimi azaltmaz (Ö.4-Y8).

    Y227 (BE 2b): `calisiyordu` = durdurma ANINDA bobin / seans var mıydı (True / False / None = okunamadı). İstemci "teyitsiz" düğmeyi
    YALNIZ `calisiyordu` False DEĞİLKEN tutar (alan yoksa eski davranış). ⚠️ YAPIŞKAN: teyitsiz bir durdurma çalışırken (ya da durum
    bilinmezken) geldiyse, teyit gelene dek sonraki teyitsiz durdurmalar onu "boştaydı"ya İNDİREMEZ — istemci aynı basışta İKİ istek
    gönderir (`emergencyStop.ts` 1. ve 2. adım) ve ikincisi bobinleri zaten durmuş görür."""
    import time as _t

    veri = {"teyitli": bool(teyitli), "kaynak": str(kaynak), "zaman": _t.time()}
    with _live_state_lock:
        if calisiyordu is not _ALAN_YOK:
            c = calisiyordu if calisiyordu in (True, False) else None
            onceki = _live_state.get("estopTeyit")
            if not teyitli and c is not True and onceki and onceki.get("teyitli") is False:
                onceki_c = onceki.get("calisiyordu") if "calisiyordu" in onceki else None
                if onceki_c is not False:
                    c = onceki_c
            veri["calisiyordu"] = c
        _live_state["estopTeyit"] = veri
        _ws_broadcast_sync({"type": "estop_teyit", "data": dict(veri)})
    if teyitli:
        uyarilari_coz(durdu=True)
    return veri


def estop_teyidi_stm_ack() -> bool:
    """Kart GERÇEK bir ACK'le TÜM çıkışlarını sıfır bildirdi: bekleyen (teyitsiz) E-stop STM tarafından teyit edilir ve «durmadı olabilir»
    uyarıları çözülür (2.4.5 #58; kablo yeniden takılınca kanıt el sıkışmanın sıfır-duty yoklamasının yanıtıdır).
    Yalnız ESP kapalıyken (A-63: teyit STM'e göre) — ESP açıkken STM ACK'i ESP'yi teyit etmez. @return teyit verildi mi."""
    if esp_etkin():
        return False
    with _live_state_lock:
        mevcut = _live_state.get("estopTeyit")
        bekliyor = bool(mevcut) and not mevcut.get("teyitli")
    if bekliyor:
        estop_teyidi_yaz(True, "stm_ack")
    else:
        uyarilari_coz(durdu=True)
    return bekliyor


def update_live_stm_status(connected: bool) -> None:
    """STM32 bağlantı durumunu günceller."""
    with _live_state_lock:
        _live_state["stm"] = "online" if connected else "warning"
        stm_state = _live_state["stm"]
        coil_snapshots = _sync_stm_coils_locked()
    _ws_broadcast_sync({"type": "stm_status", "data": {"stm": stm_state, "connected": connected}})
    for coil in coil_snapshots:
        _ws_broadcast_sync({"type": "stm_coil_update", "coilId": coil["id"], "data": coil})


def update_live_coil_from_stm(
    coil_id: int, duty: float, freq: float, phase: float, duration_min: int, running: bool
) -> None:
    """STM32 USB verisiyle bobin durumunu günceller.

    ⚠️ D1.74 (B-1.19): STM BAĞLANTI DURUMUNA DOKUNMAZ. Eskiden her `coil_update` `_live_state["stm"] = "online"`
    yazıp `stm_status{online}` yayınlıyordu; firmware watchdog satırının SENTETİK sıfırlama yayını da `coil_update`
    olduğundan STM koptuktan sonra (ya da başarısız bir el sıkışmada) okunan bir satır başlatma kapısını
    (`stm_surus_hazir`) yeniden açıyordu — kart yokken START kabul ediliyordu (ölçüldü). "online" yalnız
    `update_live_stm_status(True)`'dan gelir (gerçek `STM_READY`/`STM_OK` → `hardware.stm.connected`). Bobinin
    `connected` alanı da canlı STM durumundan türer (`_sync_stm_coils_locked` ile aynı ölçüt)."""
    coil_index = coil_id - 1
    if not (0 <= coil_index < 8):
        return
    with _live_state_lock:
        coil = _live_state["coils"][coil_index]
        coil.update(
            {
                "connected": _live_state["stm"] == "online",
                "running": running,
                "frequencyHz": round(float(freq), 2),  # BG59: 7,83 Hz sürülürken "7 Hz" yazıyordu
                "dutyCycle": float(duty),
                "phase": float(phase),
                "durationMin": int(duration_min),
                "stm32Driven": True,
            }
        )
        snapshot = _kalan_sureli(coil)
    _ws_broadcast_sync({"type": "stm_coil_update", "coilId": coil_id, "data": snapshot})


def update_live_session_state(
    is_active: bool,
    mode: str = "Sistem Hazır",
    freq: float = 0,
    intensity: float = 0,
    remaining_min: int = 0,
    elapsed_sec: float = 0,
    duration_sec: int = 0,
    surus_nesli: int | None = None,
    duty_temsil: float | None = None,
    odak_doz: float | None = None,
    odak_bobin: int | None = None,
    sure_isliyor: bool | None = None,
    hasta_adi: str | None = None,
    hedef: str | None = None,
    baslatma_turu: str | None = None,
) -> bool:
    """React/WebSocket tarafındaki aktif tedavi özetini günceller. @return yazıldı mı (False = "aktif" yazımı ATLANDI).

    D1.81 (İG-5.36) — iki kural, durum kilidi altında (acil durdurmanın yazımıyla sıralı):
      * Mandal kuruluyken ya da çağıranın `surus_nesli` bayatken "AKTİF" yazımı YAPILMAZ: ölçüldü, uçuştaki AI turu
        acil durdurmadan SONRA `isActive:true` yayınlıyordu (8'de 3) ve etiketi eziyordu.
      * Mandal kuruluyken "Sistem Hazır" yazılmaz → "Acil Durdurma" kalır (döngü sonu / AI durdurma / seans durdurma
        etiketi eziyordu, 8'de 7). Mandal operatörün "Sıfırla"sıyla kalkınca normal etiket döner.
    1-C inceleme i2-F3: dönüş değeri, "aktif" yazımının kilit ALTINDA reddedildiğini çağırana söyler — seans başlatma
    buna göre CSV açmaz ve "success" demez (denetim ile yazım arasındaki durdurma da tek karar noktasında görülür)."""
    with _live_state_lock:
        if is_active and estop_latch.baslatma_engeli(surus_nesli):
            logging.getLogger(__name__).info(
                "Canli durum 'aktif' yazimi ATLANDI (acil durdurma mandali / bayat surus nesli): %s", mode
            )
            return False
        if not is_active and mode == "Sistem Hazır" and estop_latch.mandalli_mi():
            mode = "Acil Durdurma"
        # S-DI.13: geçen süre tabanı — seans AKTİF olurken (ya da çağıran geçen süreyi verince) kurulur; AI Pro'nun her tur yazımı
        # (geçen süre vermez) tabanı SIFIRLAMAZ; seans bitince düşer.
        global _gecen_taban
        if not is_active:
            _gecen_taban = None
        elif sure_isliyor is not None:
            # BG60 · Y776: AI Pro'da geçen süre bobinlerin SÜRDÜĞÜ süredir; her tur kendi ölçtüğünü verir, duraklarken donar.
            _gecen_taban = (time.monotonic() if sure_isliyor else None, float(elapsed_sec), time.time() - elapsed_sec)
        elif elapsed_sec or _gecen_taban is None or not _live_state["activeTreatment"].get("isActive"):
            _gecen_taban = (time.monotonic(), int(elapsed_sec or 0), time.time() - int(elapsed_sec or 0))
        _live_state["activeTreatment"].update(
            {
                "isActive": bool(is_active),
                "mode": mode,
                "frequencyHz": freq,
                "intensityMt": intensity,
                "dutyTemsilYuzde": duty_temsil,  # D1.89: duty mT alanına YAZILMAZ (bkz. ilk durum)
                # ODD K-11 (YALNIZ-EK): AI Pro ODAK seansında seçilen doz (mT, mühür) + planın sürdüğü bobin sayısı; yoksa None.
                "odakDozMt": odak_doz,
                "odakBobinSayisi": odak_bobin,
                # 2.4.5 #16: "sürüyor" iletisiyle AYNI yazımda — ad sonradan gelince kart önce adsız ya da önceki hayvanla açılıyordu.
                "hastaAdi": hasta_adi if is_active else None,
                "hedef": hedef if is_active else None,
                "baslatmaTuru": baslatma_turu if is_active else None,
                "remainingMin": remaining_min,
                "sureIsliyor": bool(sure_isliyor) if is_active and sure_isliyor is not None else None,
                "elapsedSec": int(elapsed_sec),
                "durationSec": duration_sec,
            }
        )
        # ⚠️ ÖLÇÜM SEANSA AİTTİR — BAŞLARKEN DE BİTERKEN DE SIFIRLANIR. Yalnız bitişte
        # temizlemek yetmez: yeni seansın ilk telemetrisi gelene kadar arayüz ÖNCEKİ
        # seansın tepe değerini "bu seansın ölçülen yoğunluğu" diye gösterirdi.
        _live_state["activeTreatment"]["measuredIntensityMt"] = None
        _live_state["activeTreatment"]["measuredIntensityCoil"] = None
        _live_state["activeTreatment"]["measuredPeakMt"] = None
        if not is_active:
            # Seans bitti (durdur/watchdog/acil) → Hasta Özeti "Aktif hasta yok"a dönsün. TÜM stop
            # yolları buradan geçtiği için hasta temizliği tek noktada garanti (kilit içinde, hafif).
            _live_state["patient"] = None
        snapshot = _aktif_tedavi_locked()
        # ⚠️ 1-C inceleme i2-F4: yayın YAZIMLA AYNI kilit altında PLANLANIR (`call_soon_threadsafe` FIFO + gönderim kilidi
        # FIFO → istemci yazım sırasını görür). Eskiden kilit bırakıldıktan SONRA planlanıyordu: E-stop'tan ÖNCE denetimi
        # geçen bir "aktif" yazımının yayını E-stop'un "Acil Durdurma" yayınından SONRAYA kalabiliyor, istemcinin aldığı
        # son ileti `isActive:true` oluyordu (ölçüldü 30/30, zorlanmış zamanlama). Kilit sırası güvenli: `_ws_broadcast_sync`
        # yalnız `_ws_pending_lock` / `_ws_lock` alır, onları tutup `_live_state_lock` alan yol yok.
        _ws_broadcast_sync({"type": "session_update", "data": snapshot})
    if not is_active:
        # patient session_update ile TAŞINMAZ → tam snapshot yayınla ki kart canlı temizlensin.
        _ws_broadcast_sync({"type": "snapshot", "data": _build_ws_snapshot()})
    return True


def sure_durdu(gecen_s: float) -> bool:
    """H4: AI Pro sürüşü duraklatıldı → canlı kartın süresi `gecen_s`te HEMEN donar ve yayınlanır (döngünün sonraki turu ölçümde
    saniyelerce gecikebilir; telefon yolunda duran kare canlı durumu hiç yazmaz). Zaten donmuşsa / seans yoksa dokunmaz. @return yazıldı mı."""
    global _gecen_taban
    with _live_state_lock:
        at = _live_state["activeTreatment"]
        if not at.get("isActive") or at.get("sureIsliyor") is False:
            return False
        at["sureIsliyor"] = False
        _gecen_taban = (None, float(gecen_s), time.time() - gecen_s)
        _ws_broadcast_sync({"type": "session_update", "data": _aktif_tedavi_locked()})
    return True


def sure_degisti(bitis_mono: float, surus_nesli: int | None = None) -> bool:
    """Seans sürerken süre değişti → kartın toplamı ve kalanı seansın GERÇEK bitişine (`bitis_mono`, bekçinin kullandığı an) göre yenilenir ve
    yazımla aynı kilit altında yayınlanır. Arayüz kalan süreyi ve "tamamlandı / durduruldu" haberini `durationSec`ten hesaplar; eski toplam
    kalınca ikisi de yanlıştı. Geçen süre tabanı, kip, doz ve ölçülen değerler DEĞİŞMEZ (`update_live_session_state` ölçümü sıfırlardı).
    Seans yoksa, acil durdurma mandalı kuruluysa ya da istek bir durdurmadan önce alınmışsa (`surus_nesli` bayat) yazılmaz. @return yazıldı mı.
    Kapı: backend/server/tests/test_live_card_follows_a_changed_duration.py"""
    with _live_state_lock:
        at = _live_state["activeTreatment"]
        if not (at.get("isActive") and _gecen_taban) or estop_latch.baslatma_engeli(surus_nesli):
            return False
        kalan = max(0.0, bitis_mono - time.monotonic())
        at["durationSec"] = round(_gecen_locked() + kalan)
        # Saat farkı kayan noktada 300 yerine 300,0000000000001 çıkabilir (yeni açılmış bilgisayar); yuvarlamadan önce binde bire kırpılır.
        at["remainingMin"] = math.ceil(round(kalan, 3) / 60)
        _ws_broadcast_sync({"type": "session_update", "data": _aktif_tedavi_locked()})
    return True


def update_measured_intensity(mt: float | None, coil_id: int | None, tepe: float | None = None) -> bool:
    """Aktif seansın ÖLÇÜLEN yoğunluğunu yazar ve değiştiyse yayınlar.

    SAHİP KARARI 2026-09-11: "aktif seans ... ordaki yoğunluk değeri stm e bağlı olan
    SENSÖRDEN GELSİN" + "ANLIK yazdırmalı". Reçete alanı (`intensityMt`) DEĞİŞTİRİLMEZ —
    ikisi farklı şeydir (bkz. session/session_field_log.py başlığı).

    @param mt    ANLIK değer: SON SANİYENİN tepesi (`SeansAlanKaydi.son_deger`).
                 ⚠️ Gerçek "o mikrosaniyedeki" örnek DEĞİL ve olamaz: bobinler ~425 Hz
                 örneklenirken darbe fazına göre 0 ile tam alan arasında zıplar. Saniyelik
                 tepe, "şu an ne veriyoruz" sorusunun ölçülebilir en dürüst cevabıdır.
    @param tepe  SEANS BOYU en büyük |B| (`SeansAlanKaydi.zirve`). Kayda/PDF'e giren budur.

    ⚠️ SEANS YOKKEN YAZMAZ: ölçüm seansa aittir; boştaki cihazın okuduğu alan (dünyanın
    manyetik alanı dahil) "uygulanan doz" değildir ve arayüzde öyle görünmemelidir.
    ⚠️ DEĞİŞMEDİYSE YAYINLAMAZ: telemetri saniyede bir gelir; hiçbir şey değişmemişken
    `session_update` basmak WS'i ve istemci render'ını boşuna meşgul eder.

    @return yayın yapıldıysa True.
    """
    with _live_state_lock:
        at = _live_state["activeTreatment"]
        if not at.get("isActive"):
            return False
        yeni = None if mt is None else round(float(mt), 3)
        yeni_tepe = None if tepe is None else round(float(tepe), 3)
        if (
            (at.get("measuredIntensityMt") == yeni)
            and (at.get("measuredIntensityCoil") == coil_id)
            and (at.get("measuredPeakMt") == yeni_tepe)
        ):
            return False
        at["measuredIntensityMt"] = yeni
        at["measuredIntensityCoil"] = None if yeni is None else coil_id
        at["measuredPeakMt"] = yeni_tepe
        snapshot = _aktif_tedavi_locked()
    _ws_broadcast_sync({"type": "session_update", "data": snapshot})
    return True


def set_live_patient(patient) -> None:
    """Aktif seansın hastasını canlı-duruma yazar (Dashboard 'Hasta Özeti' kartı okur).
    patient=dict {name,species,breed,owner} veya None (aktif hasta yok). Yazımdan sonra TAM snapshot
    yayınlar → kart canlı güncellenir (session_update patient taşımadığı için full snapshot şart).
    Not: _build_ws_snapshot() kilidi kendisi alır → burada kilit BIRAKILDIKTAN sonra çağrılır (deadlock yok)."""
    with _live_state_lock:
        _live_state["patient"] = dict(patient) if isinstance(patient, dict) else None
    _ws_broadcast_sync({"type": "snapshot", "data": _build_ws_snapshot()})
