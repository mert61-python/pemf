# Author: mertaygn, cglrgrkn
"""Audit P1 (test-boşluğu #6): GERÇEK HardwareController güvenlik davranışları.

Mevcut testler yalnız FakeHW kullanıyordu → gerçek kontrolcünün donanım-tarafı süre-limiti
(_tick deadline auto-stop), duration<=0 DURATION_MAX üst-kapağı, on_disconnect re-fire
engelleme ve düşen-STOP telafisi regrese olsa YAKALANMAZDI (bobin süresiz enerjili / bağlantı
dönünce kendiliğinden yeniden ateşleme). Donanımsız: sahte core (_hw_send_queue) +
monotonic monkeypatch ile deterministik.
"""

import queue
import struct
import zlib

import pytest
from pemf_backend.device import hardware_controller
from pemf_backend.device.hardware_controller import (
    GOZETIMSIZ_VARSAYILAN_DAKIKA,
    STM_BOBIN_SAYISI,  # faz 4: ESP kapsami TUM_ESP'ten turer (literal bobin numarasi YASAK)
    HardwareController,
)
from pemf_backend.device.stm32_protocol_limits import DURATION_MAX_MINUTES

from pemf_testkit.time_limit import DUZENEK_SN
from pemf_testkit.topology import TUM_STM

#: D1.05 (B-10.42): bobin kümesi TOPOLOJİDEN (`live_state.STM_COIL_IDS`) — literal 1..5 aralığı
#: DEĞİL (faz 4'te bobin 6-7 STM'e geçti; eski literal 6-7'yi hiç ölçmüyordu: on_disconnect'i
#: 1-5'e daraltan mutant YEŞİL kalıyordu) ve HC'nin KENDİ sabitinden de DEĞİL (sabit 5'e düşse
#: test onu izler, yine kör kalırdı).
_STM_BOBINLERI = sorted(TUM_STM)


class _FakeCore:
    def __init__(self):
        self._hw_send_queue = queue.Queue(maxsize=100)


@pytest.fixture
def hw():
    # ⚠️ STM "ONLINE" KURULUMU ŞART (2026-09-11): `update_coil`/`start_all_coils` artık STM
    # kopukken BAŞLATMAYI REDDEDİYOR (saha arızası: donanım yokken `{"status":"success"}`
    # dönüyordu — bkz. backend/server/tests/test_stm_unplugged_start_reject.py). `_live_state["stm"]`
    # varsayılanı "warning"dir, yani bu dosyadaki SÜRÜŞ testleri kapıya çarpar.
    # Bu kurulum kapıyı ETKİSİZLEŞTİRMEZ — kapının kendi kapısı ayrı dosyada ve
    # mutasyonla kanıtlı; burada yalnız "donanım bağlı" ön koşulu sağlanıyor.
    from pemf_backend.device import live_state as _ls

    with _ls._live_state_lock:
        _stm_eski = _ls._live_state["stm"]
        _ls._live_state["stm"] = "online"

    c = HardwareController(_FakeCore())
    # keep-alive thread'ini durdur → testler _tick'i DETERMİNİSTİK sürsün (arka-plan yarışı yok).
    c._keep_alive_stop.set()
    c._keep_alive_thread.join(timeout=DUZENEK_SN)
    try:
        yield c
    finally:
        c.stop()
        with _ls._live_state_lock:
            _ls._live_state["stm"] = _stm_eski


def _fake_clock(monkeypatch, holder):
    monkeypatch.setattr(hardware_controller.time, "monotonic", lambda: holder[0])


def test_KRITIK_deadline_WALL_CLOCK_degil_MONOTONIC(hw, monkeypatch):
    """⚠️ HASTA GÜVENLİĞİ — saha/denetim 2026-08-30 (zaman-işleme denetimi).

    Bobin süre-kapağı MONOTONIC saatle ölçülmeli. Duvar saati geri alınsa (manuel düzeltme, DST
    geri-atlama, NTP sıçraması) bile bobin GERÇEK süre sonunda kapanmalı. Deadline duvar-saatine
    (time.time) bağlı olsaydı, saat geri gidince deadline HİÇ dolmaz → bobin süresiz çalışır =
    AŞIRI DOZ. Gerçek tedavi süresi bu değişmeze dayanır; kayıttaki duration_minutes'in wall-clock
    olması yalnız RAPORU etkiler (tedaviyi değil), asıl koruma budur."""
    clk = [1000.0]
    _fake_clock(monkeypatch, clk)  # monotonic = clk
    wall = [50000.0]
    monkeypatch.setattr(hardware_controller.time, "time", lambda: wall[0])  # duvar saati AYRI

    assert hw.update_coil(1, 100.0, 25.0, 0.0, duration=1) is True
    dl = hw._coil_deadline[1]
    # ⚠️ deadline monotonic tabanlı (~1060) olmalı, duvar-saati tabanlı (~50060) DEĞİL.
    assert dl == pytest.approx(1060.0), (
        f"deadline duvar-saatine bağlı görünüyor ({dl}) → saat değişimi bobin kapağını bozar"
    )

    # Duvar saati 1 saat GERİ alınır (DST/manuel), ama monotonic gerçek süre dolar:
    wall[0] = 50000.0 - 3600
    clk[0] = 1061.0
    hw._tick()
    assert hw.coils_state[1]["is_running"] is False, (
        "saat geri alınınca bobin süresinde KAPANMADI → duvar-saati kapağı (aşırı doz riski)"
    )


def test_deadline_auto_stop(hw, monkeypatch):
    clk = [1000.0]
    _fake_clock(monkeypatch, clk)
    assert hw.update_coil(1, 100.0, 25.0, 0.0, duration=1) is True  # deadline = 1000 + 1*60
    assert hw.coils_state[1]["is_running"] is True
    assert hw._coil_deadline[1] == pytest.approx(1060.0)
    # süre dolmadan: _tick DURDURMAZ
    clk[0] = 1059.0
    hw._tick()
    assert hw.coils_state[1]["is_running"] is True
    # süre dolunca: donanım-tarafı OTOMATİK durdurma (yazılım-watchdog'suz yolda son savunma)
    clk[0] = 1061.0
    hw._tick()
    assert hw.coils_state[1]["is_running"] is False
    assert hw.coils_state[1]["duty"] == 0.0
    assert hw._coil_deadline[1] is None
    # _tick expired'da 3 set eder, AYNI tick'te 1 azaltır → 2 kalır; sonraki tick'lerde STOP tekrar
    # Sabiti GÖMME: kadans (KEEP_ALIVE_INTERVAL_S) değişince wall-clock kapsama korunur.
    assert hw._force_send_left == hw.STOP_RESEND_TICKS - 1  # aynı tick'te 1 azaldı


def test_duration_zero_is_capped_not_unlimited(hw, monkeypatch):
    """duration<=0 → SINIRSIZ DEĞİL.

    ⚠️ KAPAK DEĞERİ DEĞİŞTİ (kampanya bulgusu S03, 2026-08-14) — testin NİYETİ aynı, hedefi
    düzeltildi. Kapak eskiden `DURATION_MAX_MINUTES` (9999) idi; o değer bir klinik sınır değil,
    STM32 firmware PROTOKOL sınırıdır. Üst-kapak olarak kullanılınca süre verilmeyen bobin
    ölçülen ~6,9 GÜN enerjili kalabiliyordu — "kapaklı" ama pratikte kapaksız. Artık klinik
    varsayılan (`GOZETIMSIZ_VARSAYILAN_DAKIKA`) kullanılıyor; protokol sabiti DOKUNULMADAN duruyor.
    """
    clk = [500.0]
    _fake_clock(monkeypatch, clk)
    hw.update_coil(2, 100.0, 25.0, 0.0, duration=0)
    assert hw._coil_deadline[2] is not None
    assert hw._coil_deadline[2] == pytest.approx(500.0 + GOZETIMSIZ_VARSAYILAN_DAKIKA * 60)
    assert GOZETIMSIZ_VARSAYILAN_DAKIKA < DURATION_MAX_MINUTES, (
        "gozetimsiz varsayilan protokol tavanina esitlenmis → asil kusur geri gelmis"
    )
    # Süre dolunca yine durur (keep-alive'a rağmen)
    clk[0] = 500.0 + GOZETIMSIZ_VARSAYILAN_DAKIKA * 60 + 1
    hw._tick()
    assert hw.coils_state[2]["is_running"] is False


def test_start_all_duration_zero_capped(hw, monkeypatch):
    """Aynı gerekçe (bkz. yukarıdaki test) — TÜM bobinler için."""
    clk = [0.0]
    _fake_clock(monkeypatch, clk)
    hw.start_all_coils(duration=0)
    for i in _STM_BOBINLERI:
        assert hw._coil_deadline[i] == pytest.approx(GOZETIMSIZ_VARSAYILAN_DAKIKA * 60)
        assert hw.coils_state[i]["is_running"] is True


def test_on_disconnect_resets_and_prevents_refire(hw):
    hw.start_all_coils(freq=100.0, duty=40.0, duration=30)
    assert any(hw.coils_state[i]["is_running"] for i in _STM_BOBINLERI)
    hw.on_disconnect()
    for i in _STM_BOBINLERI:
        assert hw.coils_state[i]["is_running"] is False
        assert hw.coils_state[i]["duty"] == 0.0
        assert hw.coils_state[i]["duration"] == 0
        assert hw._coil_deadline[i] is None
    # bağlantı kopuk → gönderim anlamsız (re-fire paketi ÜRETME)
    assert hw._force_send_left == 0


def test_KRITIK_kopus_sonrasi_keep_alive_HICBIR_STM_bobinini_yeniden_ATESLEMEZ(hw):
    """D1.05: STM kopup geri gelince keep-alive ESKİ duty ile yeniden ateşlememeli — bobin 6-7 DAHİL.
    Durum alanlarına değil, keep-alive'ın ÜRETTİĞİ pakete bakar."""
    hw.start_all_coils(freq=100.0, duty=40.0, duration=30)
    hw.on_disconnect()
    while not hw.core._hw_send_queue.empty():
        hw.core._hw_send_queue.get_nowait()
    for _ in range(3):
        hw._tick()
    assert hw.core._hw_send_queue.empty(), "STM kopuşundan sonra keep-alive paket üretti (ESKİ duty ile re-fire)"


def test_KRITIK_start_all_TUM_STM_bobinleri_sure_dolunca_DURUR(hw, monkeypatch):
    """D1.05: start_all'ın deadline'ı 6-7'ye de yazılmalı; yoksa onlar süre dolsa da sürer."""
    clk = [0.0]
    _fake_clock(monkeypatch, clk)
    assert hw.start_all_coils(freq=100.0, duty=40.0, duration=1) is True
    clk[0] = 61.0
    hw._tick()
    calisan = [i for i in _STM_BOBINLERI if hw.coils_state[i]["is_running"]]
    assert calisan == [], f"süre dolduğu hâlde çalışan STM bobini: {calisan}"


def test_stop_all_sets_force_send(hw):
    hw.start_all_coils(duration=30)
    hw.stop_all_coils()
    for i in _STM_BOBINLERI:
        assert hw.coils_state[i]["is_running"] is False
        assert hw.coils_state[i]["duty"] == 0.0
        assert hw._coil_deadline[i] is None
    assert hw._force_send_left == hw.STOP_RESEND_TICKS  # düşen STOP telafisi


def test_invalid_coil_id_rejected(hw):
    assert hw.update_coil(0, 100.0, 25.0, 0.0, 30) is False
    # FAZ 4: bobin 6-7 ARTIK GECERLI (STM). Kapsam disi ilk kimlik STM_BOBIN_SAYISI + 1.
    assert hw.update_coil(STM_BOBIN_SAYISI + 1, 100.0, 25.0, 0.0, 30) is False


def test_stm_packet_crc_roundtrip(hw, monkeypatch):
    clk = [10.0]
    _fake_clock(monkeypatch, clk)
    while not hw.core._hw_send_queue.empty():
        hw.core._hw_send_queue.get_nowait()
    hw.update_coil(1, 100.0, 50.0, 0.0, duration=5)  # bir paket kuyruğa gider
    stm_msg, _udp, _ip, _port = hw.core._hw_send_queue.get_nowait()
    # header 0xAA,0x55 + crc32 gövde ile tutarlı olmalı (struct/crc round-trip)
    assert stm_msg[0] == 0xAA and stm_msg[1] == 0x55
    body, crc = stm_msg[:-4], struct.unpack("<I", stm_msg[-4:])[0]
    assert zlib.crc32(body) & 0xFFFFFFFF == crc


def test_keepalive_has_margin_against_firmware_deadman(hw):
    """DENETIM P2 regresyonu: keep-alive kadansı firmware ölü-adam watchdog'una PAY bırakmalı.

    Hata: 1 Hz keep-alive vs firmware 1500 ms watchdog → yalnız ~500 ms pay. Windows'ta tek bir
    GC duraklaması, ağır AI çıkarımı veya DÜŞEN tek bir seri paket bu payı yiyip firmware'in TÜM
    bobinleri sıfırlamasına yol açabiliyordu (fail-safe yönde ama tedavi ortasında kesinti).
    En az bir kaçırılmış paketi tolere edecek pay olmalı: 2 * aralık < watchdog.
    """
    interval_ms = hw.KEEP_ALIVE_INTERVAL_S * 1000.0
    assert 2 * interval_ms < hw._FIRMWARE_DEADMAN_MS, (
        f"tek paket kaybı tolere edilmeli: 2*{interval_ms}ms >= {hw._FIRMWARE_DEADMAN_MS}ms"
    )
    # STOP telafi penceresi wall-clock olarak ~3 sn kalmalı (kadanstan bağımsız)
    resend_s = hw.STOP_RESEND_TICKS * hw.KEEP_ALIVE_INTERVAL_S
    assert 2.0 <= resend_s <= 4.0, f"düşen-STOP telafi penceresi ~3 sn olmalı, hesaplanan {resend_s}s"


def test_update_coil_does_not_partially_apply_on_bad_param(hw):
    """DENETIM P2 regresyonu: normalize hatası bobini YARIM güncellenmiş bırakmamalı.

    Hata: normalize_* çağrıları state'e YAZARKEN çalışıyordu; duty_percent_to_ratio içindeki
    float(percent) sayısal olmayan girdide ValueError verir (clamp_float'un try'ı DIŞINDA) →
    bobin is_running=True + YENİ freq ama ESKİ duty/faz ve deadline YOK durumda kalıyor,
    keep-alive bu karma durumu sürerken API 'başarısız' dönüyordu.
    """
    hw.update_coil(1, 100.0, 25.0, 0.0, duration=10)  # sağlıklı başlangıç
    before = dict(hw.coils_state[1])
    before_deadline = hw._coil_deadline[1]

    ok = hw.update_coil(1, 250.0, "bozuk-duty", 0.0, duration=10)  # duty sayısal değil

    assert ok is False, "geçersiz parametre başarısız dönmeli"
    assert hw.coils_state[1] == before, "bobin durumu HİÇ değişmemeli (kısmi uygulama yok)"
    assert hw._coil_deadline[1] == before_deadline, "deadline değişmemeli"


def test_start_all_coils_does_not_partially_apply_on_bad_param(hw, monkeypatch):
    """DENETİM 2026-08-17: aynı P2 koruması `start_all_coils`'e TAŞINMAMIŞTI.

    duty TEK skalerdir ve 5 bobinde paylaşılır → `duty_percent_to_ratio`'nun ValueError'ı
    (`float(percent)`, `clamp_float`'ın try'ı DIŞINDA) HER ZAMAN i=1'de patlar: bobin 1 YENİ freq
    + `is_running=True` alır, bobin 2-5 dokunulmaz kalır, HİÇBİR bobinin deadline'ı yazılmaz.
    Karma durum KALICI olur ve çağırana istisna SIZAR (HTTP 500).
    """
    clk = [1000.0]
    _fake_clock(monkeypatch, clk)
    assert hw.start_all_coils(freq=10.0, duty=20.0, phase=0.0, duration=30) is True
    before = {i: dict(hw.coils_state[i]) for i in _STM_BOBINLERI}
    before_dl = dict(hw._coil_deadline)

    clk[0] = 1100.0  # deadline yeniden yazılırsa yakalanacak kadar ilerlet
    ok = hw.start_all_coils(freq=90.0, duty="bozuk-duty", phase=0.0, duration=30)

    assert ok is False, "geçersiz parametre False dönmeli (istisna SIZMAMALI)"
    for i in _STM_BOBINLERI:
        assert hw.coils_state[i] == before[i], f"bobin {i} kısmi güncellendi (atomik yazım yok)"
        assert hw._coil_deadline[i] == before_dl[i], f"bobin {i} deadline değişti"


def test_start_all_coils_bad_param_leaves_no_capless_running_coil(hw, monkeypatch):
    """Bobinler BOŞTA iken bozuk duty: bobin 1 `is_running=True` + `_coil_deadline=None` kalıyordu.

    `_tick` süre-aşımı kontrolü `_coil_deadline[i] is not None` koşuluna bağlı olduğu için bu
    bobin ASLA süre-aşımına düşmez → SÜRESİZ "çalışıyor" göstergesi + sonsuz keep-alive
    (ölçüldü: 50 tick → 50 paket, `is_running` hâlâ True). Manyetik olarak ölü (duty=0.0) ama
    firmware ölü-adam sayacı süresiz beslenir ve operatör bobini çalışıyor sanır.
    """
    clk = [0.0]
    _fake_clock(monkeypatch, clk)

    ok = hw.start_all_coils(freq=90.0, duty=None, phase=0.0, duration=30)

    assert ok is False
    for i in _STM_BOBINLERI:
        assert hw.coils_state[i]["is_running"] is False, f"bobin {i} 'çalışıyor' takıldı"
        # KAPAKSIZ ÇALIŞAN BOBİN OLAMAZ: is_running=True iken deadline None YASAK
        assert not (hw.coils_state[i]["is_running"] and hw._coil_deadline[i] is None), (
            f"bobin {i} kapaksız çalışıyor: is_running=True ama deadline=None"
        )
    # Hiçbir bobin sürülmüyorken keep-alive PAKET ÜRETMEMELİ.
    # ⚠️ Kuyruk _tick'ten HEMEN ÖNCE boşaltılır: __init__ keep-alive thread'ini hemen başlatıyor
    # ve fixture'ın stop'undan önce bir tick koşmuş olabilir (yanlış-kırmızı olurdu).
    while not hw.core._hw_send_queue.empty():
        hw.core._hw_send_queue.get_nowait()
    clk[0] = 10**9  # çok ileri bir an: deadline'ı olan hiçbir bobin yok
    hw._tick()
    assert hw.core._hw_send_queue.empty(), "hiçbir bobin sürülmemeliyken keep-alive paket üretti"


def test_start_all_coils_basarili_yolda_TUM_STM_bobinleri_istenen_degeri_ALIR(hw, monkeypatch):
    """⚠️ SAHİP KARARI KAPISI: freq/duty Python tarafında CLAMP EDİLMEZ.

    `stm32_protocol_limits.py:12-14` → `STM32_DUTY_MAX_RATIO = None` ("firmware/timer fiziksel
    olarak saturate eder"). Atomiklik yaması bunu BOZMAMALI: biri "düzeltme" adına Python tarafına
    freq/duty limiti geri eklerse bu test kırılır. Aynı zamanda başarılı yolun çıktısının
    BİT BİT AYNI kaldığının kanıtıdır.
    """
    clk = [0.0]
    _fake_clock(monkeypatch, clk)
    assert hw.start_all_coils(freq=90.0, duty=200.0, phase=0.0, duration=30) is True
    for i in _STM_BOBINLERI:
        assert hw.coils_state[i]["freq"] == pytest.approx(90.0), f"bobin {i} 90 Hz'e alınmadı"
        assert hw.coils_state[i]["duty"] == pytest.approx(2.0), "Python tarafı duty clamp'i GERİ EKLENMİŞ"
        assert hw.coils_state[i]["is_running"] is True
        assert hw._coil_deadline[i] == pytest.approx(30 * 60)


# ═══════════════════════════════════════════════════════════════════════════════════════════
# STOP'UN DÖNÜŞÜ DÜRÜST OLMALI (2026-08-09 denetimi, ENGEL — HASTA GÜVENLİĞİ)
#
# ARIZA: `stop_all_coils()` KOŞULSUZ `True` dönüyordu. Paket kuyruğa hiç alınamamış olsa bile
# (kuyruk dolu / core yok) True dönüyor, `_emergency_stop_all` bunu `stmStopped` olarak yayınlıyor
# ve arayüz "çıktılar kesildi" diyordu. Yani STOP'un DÜŞTÜĞÜ durum ile başarılı durum operatöre
# AYNI görünüyordu — acil durdurmada mümkün olan en kötü hata sınıfı.
# ═══════════════════════════════════════════════════════════════════════════════════════════


def test_stop_all_coils_basarili_yolda_True_doner(hw):
    hw.update_coil(1, 100.0, 25.0, 0.0, duration=5)
    assert hw.stop_all_coils() is True
    assert hw.coils_state[1]["is_running"] is False


def test_KRITIK_kuyruk_DOLUYKEN_stop_all_coils_YALAN_SOYLEMEZ(hw):
    """Kuyruk dolu ve tüketici yoksa STOP paketi GÖNDERİLEMEZ → dönüş False olmalı.

    `_send_stm_manual_update` 3 kez dener, her denemede en eskiyi atıp yer açmaya çalışır; bu
    testte kuyruğu maxsize'a kadar doldurup `get_nowait`'i devre dışı bırakarak gerçek 'yer
    açılamadı' durumunu modelliyoruz."""
    q = hw.core._hw_send_queue
    while not q.full():
        q.put_nowait(("dolgu", b"", "", 0))

    def _yer_acma(*_a, **_k):
        raise queue.Empty  # en eskiyi atma denemesi de sonuçsuz

    hw.core._hw_send_queue.get_nowait = _yer_acma

    assert hw.stop_all_coils() is False, "paket kuyruga alinamadi ama STOP 'basarili' bildirildi"


def test_KRITIK_core_YOKKEN_stop_all_coils_False_doner():
    """Core/kuyruk hiç yoksa STM'e tek bayt gitmez. Eskiden bu da True dönüyordu."""
    c = HardwareController(None)
    c._keep_alive_stop.set()
    c._keep_alive_thread.join(timeout=DUZENEK_SN)
    try:
        assert c.stop_all_coils() is False
    finally:
        c.stop()


def test_stop_all_coils_False_donse_bile_DURUMU_SIFIRLAR(hw):
    """Gönderim başarısız olsa bile yerel durum 'çalışmıyor' olmalı: keep-alive artık
    'çalışıyor' paketi TAZELEMESİN (yoksa bobin sonsuza dek sürülür)."""
    q = hw.core._hw_send_queue
    hw.update_coil(1, 100.0, 25.0, 0.0, duration=5)
    while not q.full():
        q.put_nowait(("dolgu", b"", "", 0))
    hw.core._hw_send_queue.get_nowait = lambda *_a, **_k: (_ for _ in ()).throw(queue.Empty)

    assert hw.stop_all_coils() is False
    assert hw.coils_state[1]["is_running"] is False, "gonderim basarisiz diye durum acik kaldi"
    assert hw.coils_state[1]["duty"] == 0.0


def test_send_stm_manual_update_kuyruga_alinca_True_doner(hw):
    """Diğer çağıranlar dönüşü yok sayar; sözleşme yine de doğru olmalı."""
    assert hw._send_stm_manual_update() is True
    assert not hw.core._hw_send_queue.empty()
