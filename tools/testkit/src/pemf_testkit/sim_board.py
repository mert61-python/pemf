# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""TEST YARDIMCISI — DT (istem 100 · Y440): SANAL KART — sahte EN ALT katta (pyserial `Serial` + port listesi). ⚠️ pytest TOPLAMAZ.

(`test_` ön eki yok; `recorder_hardware.py` / `topology.py` ile aynı desen.)

NEDEN VAR: KT1'in kök nedeni — "Başlat" kart değerlerini HİÇ okumuyordu; kapsam %100'dü çünkü testler "kod ne yapıyor"a göre
yazılmıştı. `recorder_hardware.gercek_hc` paketi HC → donanım KUYRUĞU sınırında kaydeder: HWSender, seri yazım, kartın ACK / NACK
yanıtı ve yanıtın ürüne geri dönüşü o aparatta YOK. Bu araç zinciri KABLOYA kadar GERÇEK koşturur:

  TestClient → GERÇEK FastAPI ucu → GERÇEK HardwareController (keep-alive dahil) → GERÇEK HeadlessCore HWSender + okuyucu
  → GERÇEK `Stm32SerialTransport` (port seçimi COM10, el sıkışma, kimlik sorgusu, doğrulama yoklaması)
  → SAHTE `serial.Serial` (bu dosya: kablo) → firmware aynası `tools.dev.stm32_simulator.Stm32SimClient` (simülatörün KENDİ kodu:
  paket çözümü + CRC, ACK `-> STM_OK: … K= E=`, `-> STM_NACK: <sebep>`, kimlik yanıtı, 1,5 sn bekçi).

Kartın satırları GERÇEK okuyucuya döner → `_handle_stm_line` → taze olay veriyolu → GERÇEK `api_server` işleyicileri (NACK →
ACİL DURDUR + mandal, coil_update → canlı durum).

SAHTE OLANLAR (yalnız donanım / saat sınırı): `serial.Serial` (COM10'dan başka port AÇILMAZ — gerçek COM'a asla), `serial.tools.
list_ports.comports`, ESP UDP soketi (`headless_core.socket`; ESP kapalı, gönderim kaydedilir), kart açılış gecikmeleri
(`VCP_SETTLE_TIME_SEC`, simülatör `READY_DELAY_S`). ESP KAPALI kalır (ürün varsayılanı): gerçek `_mqtt_publish` ağa çıkmadan
döner — onu sahtelemek ESP-kapalı kapısını atlatır (sahte üst katta); çağıran fikstür yalnız 1883 sondasını (`_broker_reachable`) keser.
"""

from __future__ import annotations

import contextlib
import logging
import queue
import socket as _gercek_soket
import threading
import time
import types
from pathlib import Path

from pemf_testkit import kok

_KOK = kok()

#: ST-Link VCP kimliği (ürünün oto-algılamasının aradığı VID / PID) — sanal kartın port listesindeki satırı.
_ST_VID, _ST_PID = 0x0483, 0x374B
PORT = "COM10"  # ürünün sabit varsayılanı (`stm32_transport.FIXED_STM32_PORT`); PEMF_STM_PORT test boyunca SİLİNİR


def bekle(kosul, sure: float = 5.0, aralik: float = 0.01) -> bool:
    son = time.monotonic() + sure
    while time.monotonic() < son:
        if kosul():
            return True
        time.sleep(aralik)
    return bool(kosul())


class _Hat:
    """Kablonun TEK yönü (bayt akışı). Yazan `yaz`; okuyan `oku` (en çok n bayt) ya da `satir` (pyserial `readline` gibi:
    satır sonu ya da zaman aşımı — zaman aşımında elde ne varsa, yarım satır dahil)."""

    def __init__(self):
        self._t = bytearray()
        self._k = threading.Condition()
        self.kapali = False

    def yaz(self, b: bytes) -> None:
        with self._k:
            self._t += b
            self._k.notify_all()

    def kapat(self) -> None:
        with self._k:
            self.kapali = True
            self._k.notify_all()

    def bosalt(self) -> None:
        with self._k:
            self._t.clear()

    def oku(self, n: int) -> bytes:
        with self._k:
            self._k.wait_for(lambda: self._t or self.kapali)
            b = bytes(self._t[:n])
            del self._t[:n]
            return b

    def satir(self, zaman_asimi: float) -> bytes:
        with self._k:
            self._k.wait_for(lambda: b"\n" in self._t or self.kapali, timeout=zaman_asimi)
            i = self._t.find(b"\n")
            n = i + 1 if i >= 0 else len(self._t)
            b = bytes(self._t[:n])
            del self._t[:n]
            return b


class _KartSoketi:
    """Simülatörün gördüğü soket (`recv` / `sendall` / `close`) — kablonun kart ucu."""

    def __init__(self, kart: "SanalKart", porta: _Hat, pcye: _Hat):
        self._kart, self._porta, self._pcye = kart, porta, pcye

    def recv(self, n: int) -> bytes:
        return self._porta.oku(n)

    def sendall(self, b: bytes) -> None:
        self._kart._satir_kaydet(b)
        self._pcye.yaz(b)

    def close(self) -> None:
        self._pcye.kapat()


class _SanalSeriPort:
    """pyserial `Serial` yerine: açılınca kart "açılır" (simülatör istemcisi kendi iş parçacığında koşar)."""

    def __init__(self, kart: "SanalKart", device: str, *_a, timeout: float = 0.3, **_k):
        import tools.dev.stm32_simulator as sim

        self._kart = kart
        self.port = device
        self.timeout = timeout
        self.is_open = True
        self.dtr = False
        self.rts = False
        self._porta = _Hat()
        self._pcye = _Hat()
        self._sim = sim.Stm32SimClient(_KartSoketi(kart, self._porta, self._pcye), ("sanal-kart", device))
        self._is = threading.Thread(target=self._sim.run, daemon=True, name="DT-sanal-kart")
        self._is.start()

    def reset_input_buffer(self) -> None:
        self._pcye.bosalt()

    def reset_output_buffer(self) -> None:
        pass

    def write(self, b: bytes) -> int:
        import serial

        if not self.is_open:
            raise serial.SerialException("sanal kart: port kapalı")
        if self._kart.yazim_gecikmesi:
            time.sleep(self._kart.yazim_gecikmesi)  # yavaş kablo / dolu port tamponu: yazım bu kadar sürer
        self._kart._yazim_kaydet(bytes(b))
        self._porta.yaz(bytes(b))
        return len(b)

    def readline(self) -> bytes:
        import serial

        if not self.is_open:
            raise serial.SerialException("sanal kart: port kapalı")
        return self._pcye.satir(self.timeout)

    def close(self) -> None:
        if self.is_open:
            self.is_open = False
            self._porta.kapat()  # simülatörün recv'i b"" döner → run() biter (bekçi / süre işçileri durur)
            self._is.join(timeout=3)


class SanalKart:
    """Masadaki kart: kablo (port) yeniden açılsa da kayıt aynı. `yazilanlar` porta yazılan HER yazım (an, bayt), `satirlar`
    kartın gönderdiği her satır (an, metin)."""

    def __init__(self):
        #: >0 → her yazım bu kadar sn sürer (yavaş kablo): kuyrukta bekleyen paket birikir (STOP önceliği — BI-B1).
        self.yazim_gecikmesi = 0.0
        self.yazilanlar: list[tuple[float, bytes]] = []
        #: `yazilanlar` ile aynı sırada: porta yazan iş parçacığının adı (STOP / RUN sırası teşhisi).
        self.yazanlar: list[str] = []
        self.satirlar: list[tuple[float, str]] = []
        self.portlar: list[_SanalSeriPort] = []
        self._kilit = threading.Lock()

    # ── pyserial yerine geçenler ──
    def serial_fabrikasi(self, device, *a, **k):
        import serial

        if str(device).upper() != PORT:
            raise serial.SerialException(f"sanal kart: {device!r} yok (yalnız {PORT})")
        p = _SanalSeriPort(self, str(device), *a, **k)
        with self._kilit:
            self.portlar.append(p)
        return p

    def comports(self):
        return [
            types.SimpleNamespace(
                device=PORT, vid=_ST_VID, pid=_ST_PID, description="STMicroelectronics STLink Virtual COM Port"
            )
        ]

    # ── kayıt ──
    def _yazim_kaydet(self, b: bytes) -> None:
        with self._kilit:
            self.yazilanlar.append((time.monotonic(), b))
            self.yazanlar.append(threading.current_thread().name)

    def _satir_kaydet(self, b: bytes) -> None:
        an = time.monotonic()
        with self._kilit:
            for s in b.decode("utf-8", errors="ignore").splitlines():
                if s.strip():
                    self.satirlar.append((an, s.strip()))

    def kapat(self) -> None:
        with self._kilit:
            portlar = list(self.portlar)
        for p in portlar:
            p.close()

    # ── okuma ──
    def paketler(self, sonra: float = 0.0) -> list[bytes]:
        """`sonra` anından sonra porta yazılan 121 baytlık komut paketleri (kimlik sorgusu hariç)."""
        import tools.dev.stm32_simulator as sim

        with self._kilit:
            return [b for an, b in self.yazilanlar if an >= sonra and len(b) == sim.PKT_SIZE and b[:2] == b"\xaa\x55"]

    def cozulmus(self, sonra: float = 0.0, reddedileni_atla: bool = False) -> list[tuple]:
        """Paketler firmware aynasıyla çözülür → (duty, faz, freq, süre_dk, ref_ms, kip). Kartın REDDEDECEĞİ paket AssertionError
        (`reddedileni_atla` → kartın UYGULADIĞI paketler: reddedilen atlanır — kart reddi akışı)."""
        import tools.dev.stm32_simulator as sim

        cikti = []
        for b in self.paketler(sonra):
            sonuc, sebep = sim.decode_packet(b)
            if sonuc is None and reddedileni_atla:
                continue
            assert sonuc is not None, f"porta yazılan paket kartça REDDEDİLİR: {sebep!r}"
            cikti.append(sonuc)
        return cikti

    def reddedilenler(self, sonra: float = 0.0) -> list[str]:
        """`sonra`dan sonra porta yazılıp firmware aynasının REDDETTİĞİ paketlerin ret sebepleri (sırayla)."""
        import tools.dev.stm32_simulator as sim

        return [s for s in (sim.decode_packet(b)[1] for b in self.paketler(sonra)) if s]

    def calisan_paketler(self, sonra: float = 0.0) -> list[tuple]:
        """En az bir bobinde duty > 0 olan (RUN) paketler."""
        return [p for p in self.cozulmus(sonra) if any(d > 0 for d in p[0])]

    def yanitlar(self, onek: str, sonra: float = 0.0) -> list[str]:
        with self._kilit:
            return [s for an, s in self.satirlar if an >= sonra and s.startswith(onek)]


class _UdpKaydi:
    def __init__(self):
        self.gonderilen: list = []

    def setsockopt(self, *_a):
        pass

    def sendto(self, veri, adres):
        self.gonderilen.append((bytes(veri), adres))

    def close(self):
        pass


def _cekirdek(event_bus, tmp_path):
    """`HeadlessCore.__init__`'in DB açılışı ve ağ hizmetleri (MQTT / mDNS / UDP keşif) DIŞINDAKİ alanları — aynı değerlerle
    (KP-1 `test_KP_headless_core_hwsender_loop._cekirdek` deseni). Gönderici iş parçacığı GERÇEK `_hw_sender_worker`."""
    import pemf_backend.headless_core as hcm
    from pemf_backend.common.simple_signal import SimpleSignal

    c = hcm.HeadlessCore.__new__(hcm.HeadlessCore)
    c.logger = logging.getLogger("HeadlessCore")
    c.app_data_dir = Path(tmp_path)
    c.api_port = 8123
    c.event_bus = event_bus
    c.stm_connected_signal = SimpleSignal()
    c.stm_is_connected = False
    c.stm_kimlik = None
    c.stm_uyumlu = None
    c.stm_uyumsuzluk_sebebi = ""
    c.stm_uyum_kodu = None
    c._stm_state_lock = threading.RLock()
    c.stm_connected_signal.connect(c._on_stm_connected_slot)
    c.db_acilis_hatalari = {}
    c.db_acilis_ayrintilari = {}
    c.mosquitto_supervisor = None
    c.network_status_service = None
    c.udp_discovery_service = None
    c._hw_send_queue = queue.Queue(maxsize=4)
    c._hw_sender_stop = threading.Event()
    c._hw_izlemeyi_kur()
    return c


@contextlib.contextmanager
def sanal_kartli_sistem(monkeypatch, tmp_path):
    """Blok boyunca: GERÇEK çekirdek (HWSender + okuyucu) + GERÇEK HC (keep-alive AÇIK) + `api.state` bağlı + taze olay veriyolu
    (GERÇEK api_server işleyicileri kayıtlı) + sanal kart COM10'da bağlı ve doğrulanmış. Verir: (kart, core, hc, bus).
    Çıkışta: HC durur, gönderici / okuyucu / kart iş parçacıkları kapanır, canlı STM durumu geri alınır."""
    import pemf_backend.event_bus as eb
    import pemf_backend.headless_core as hcm
    import serial
    from pemf_backend.api import api_server as api
    from pemf_backend.device import live_state as ls
    from pemf_backend.device import stm32_transport as st
    from pemf_backend.device.hardware_controller import HardwareController
    from serial.tools import list_ports

    import tools.dev.stm32_simulator as sim

    kart = SanalKart()
    monkeypatch.delenv("PEMF_STM_PORT", raising=False)
    monkeypatch.setattr(serial, "Serial", kart.serial_fabrikasi)
    monkeypatch.setattr(list_ports, "comports", kart.comports)
    monkeypatch.setattr(st, "VCP_SETTLE_TIME_SEC", 0.0)
    monkeypatch.setattr(sim, "READY_DELAY_S", 0.02)
    udp = _UdpKaydi()
    monkeypatch.setattr(
        hcm,
        "socket",
        types.SimpleNamespace(
            socket=lambda *_a: udp,
            AF_INET=_gercek_soket.AF_INET,
            SOCK_DGRAM=_gercek_soket.SOCK_DGRAM,
            SOL_SOCKET=_gercek_soket.SOL_SOCKET,
            SO_BROADCAST=_gercek_soket.SO_BROADCAST,
        ),
    )
    bus = eb.EventBus()
    monkeypatch.setattr(eb, "_event_bus_instance", bus)
    monkeypatch.setattr(api, "_event_bus_registered", False)
    api._register_event_bus_handlers()
    with ls._live_state_lock:
        eski_stm = ls._live_state.get("stm")
    ls.stm_komut_kabulu_bildir()

    core = _cekirdek(bus, tmp_path)
    gonderici = threading.Thread(target=core._hw_sender_worker, daemon=True, name="HWSender")
    core._hw_sender_thread = gonderici
    gonderici.start()
    hc = None
    try:
        assert bekle(lambda: core.stm_is_connected, 8.0), "sanal kart: el sıkışma bitmedi (STM bağlanmadı)"
        assert bekle(lambda: core.stm_uyumlu is True, 8.0), (
            f"sanal kart: doğrulama yoklaması kartı uyumlu bulmadı ({core.stm_uyumlu!r} · {core.stm_uyumsuzluk_sebebi!r})"
        )
        assert bekle(lambda: ls._live_state.get("stm") == "online", 3.0), "sanal kart: canlı durum STM çevrimiçi olmadı"
        # Bağlantının doğrulama yoklaması (kimlik sorgusu + sıfır-duty paket) testin ilk isteğiyle AYNI anda porta düşebiliyordu
        # (ölçüldü DT2: 14 koşuda 2) → test o yoklama paketini "STOP" sanıyordu. Port 0,3 sn susana dek beklenir.
        assert bekle(lambda: time.monotonic() - (kart.yazilanlar[-1][0] if kart.yazilanlar else 0.0) > 0.3, 3.0), (
            "sanal kart: bağlantı yoklaması bitmedi (port susmadı)"
        )
        hc = HardwareController(core)
        monkeypatch.setattr(api.state, "hardware", hc)
        monkeypatch.setattr(api.state, "core", core)
        yield kart, core, hc, bus
    finally:
        if hc is not None:
            hc.stop()
            hc._keep_alive_thread.join(timeout=3)
        core._hw_sender_stop.set()
        gonderici.join(timeout=5)
        kart.kapat()
        bekle(
            lambda: (
                not [
                    t
                    for t in threading.enumerate()
                    if t.name in ("STM32Reader", "STM32Reconnect", "DT-sanal-kart") and t.is_alive()
                ]
            ),
            5.0,
        )
        with ls._live_state_lock:
            ls._live_state["stm"] = eski_stm


# ── ORTAK SÖZLEŞME FİKSTÜRLERİ (arayüz jest yarısıyla AYNI dosyalar) ──────────────────────────────────────────────────────
SOZLESME_DIZINI = _KOK / "frontend" / "ui" / "src" / "screens" / "__tests__" / "__fixtures__" / "behavior"


def sozlesme(ad: str) -> dict:
    """`frontend/ui/src/screens/__tests__/__fixtures__/behavior/<ad>.json` — kullanıcı girdisi → beklenen HTTP gövdesi → beklenen kart
    paketi. Jest yarısı aynı dosyayı `require` eder: biri değişirse öteki de kırmızı."""
    import json

    return json.loads((SOZLESME_DIZINI / f"{ad}.json").read_text(encoding="utf-8"))


def bilinmeyen_alanlar(model, govde, yol: str = "") -> list[str]:
    """Gövdedeki, Pydantic modelinde KARŞILIĞI OLMAYAN alanlar (iç içe liste / model dahil). Modeller `extra="ignore"` (varsayılan):
    arayüz bir alan adını değiştirirse sunucu alanı SESSİZCE yok sayar ve bütün bobinler toplu satırla sürülür (KT1 sınıfı) — iki
    yarının testleri de yeşil kalırdı. Boş liste = sözleşme tam."""
    import typing

    from pydantic import BaseModel

    eksik: list[str] = []
    # Gövdedeki anahtar = sunucunun KABUL ettiği ad: takma ad (alias) varsa o; ada göre doldurma açıksa ad da.
    ada_gore = bool(model.model_config.get("populate_by_name"))
    alanlar = {}
    for ad, bilgi in model.model_fields.items():
        if bilgi.alias is None or ada_gore:
            alanlar[ad] = bilgi
        if bilgi.alias is not None:
            alanlar[bilgi.alias] = bilgi
    for ad, deger in govde.items():
        if ad not in alanlar:
            eksik.append(f"{yol}{ad}")
            continue
        tip = alanlar[ad].annotation
        ic = [a for a in typing.get_args(tip) if isinstance(a, type) and issubclass(a, BaseModel)]
        if isinstance(deger, list) and ic:
            for i, oge in enumerate(deger):
                if isinstance(oge, dict):
                    eksik += bilinmeyen_alanlar(ic[0], oge, f"{yol}{ad}[{i}].")
    return eksik


def paket_alanlari(paket: tuple) -> dict:
    """Çözülmüş paket → {bobin: (frekans_hz, duty_yuzde, faz_derece, sure_dk)} + kip isteği (anahtar "kip")."""
    duty, faz, frek, sure, _ref, kip = paket
    alan = {i + 1: (frek[i], round(duty[i] * 100.0, 4), faz[i], sure[i]) for i in range(len(duty))}
    alan["kip"] = kip
    return alan


def beklenen_paket(kart_sozlesmesi: dict, bobin_sayisi: int = 7) -> dict:
    """Sözleşmenin `kart` bölümü → `paket_alanlari` biçimi; sözleşmede olmayan bobin = sürülmüyor (duty 0)."""
    alan: dict = {}
    for b in kart_sozlesmesi["bobinler"]:
        alan[b["bobin"]] = (float(b["frekans_hz"]), float(b["duty_yuzde"]), float(b["faz_derece"]), int(b["sure_dk"]))
    alan["kip"] = int(kart_sozlesmesi.get("kip_istegi", 0))
    alan["_surulmeyen"] = [i for i in range(1, bobin_sayisi + 1) if i not in alan]
    return alan


def paket_farki(paket: tuple, kart_sozlesmesi: dict) -> list[str]:
    """Kartın aldığı paket ile sözleşme arasındaki her fark (boş = birebir). Sürülmeyen bobinde yalnız duty 0 aranır."""
    import math

    g = paket_alanlari(paket)
    b = beklenen_paket(kart_sozlesmesi, bobin_sayisi=len(paket[0]))
    farklar = []
    for bobin, (f, d, p, t) in ((k, v) for k, v in b.items() if isinstance(k, int)):
        gf, gd, gp, gt = g[bobin]
        if not (
            math.isclose(gf, f, abs_tol=1e-3)
            and math.isclose(gd, d, abs_tol=1e-3)
            and math.isclose(gp, p, abs_tol=1e-3)
            and gt == t
        ):
            farklar.append(
                f"bobin {bobin}: kartta {gf:g} Hz / %{gd:g} / {gp:g}° / {gt} dk — beklenen {f:g} Hz / %{d:g} / {p:g}° / {t} dk"
            )
    for bobin in b["_surulmeyen"]:
        if g[bobin][1] != 0:
            farklar.append(f"bobin {bobin}: sürülmemeli (duty 0) — kartta %{g[bobin][1]:g}")
    if g["kip"] != b["kip"]:
        farklar.append(f"kip isteği: kartta {g['kip']} — beklenen {b['kip']}")
    return farklar


# ── DT ORTAMI + ÖLÇÜTLER (test dosyaları ortak kullanır) ────────────────────────────────────────────────────────────────


@contextlib.contextmanager
def dt_ortami(monkeypatch, tmp_path):
    """DT davranış testlerinin ORTAK ortamı (`ortam` fikstürünün gövdesi): tmp tedavi DB'si + sanal kartlı sistem + TestClient.
    Verir: SimpleNamespace(api, kart, core, hc, db, c, ileri) — `ileri[0]` HardwareController saatini ileri sarar (sn)."""
    import pemf_backend.database.treatment_history_db as thdb
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server as api
    from pemf_backend.api import history_router
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB
    from pemf_backend.device import hardware_controller as hcm
    from pemf_backend.device import live_state as ls
    from pemf_backend.reports import pdf_report_generator as pdfm
    from pemf_backend.session import coil_run_tracker

    db = TreatmentHistoryDB(tmp_path / "tedavi")
    monkeypatch.setattr(api, "_get_treatment_db", lambda: db)
    monkeypatch.setattr(coil_run_tracker, "_treatment_db_getter", lambda: db)
    monkeypatch.setattr(thdb, "get_treatment_db", lambda *_a, **_k: db)
    # Geçmiş listesi / ayrıntı / PDF (akış 7) AYNI DB'yi okur: adı doğrudan içe aktaran modüller + PDF üreticisinin tekil örneği
    # (taze üretilir, bu DB'yle) + geçici rapor dizini tmp'de. Sahte DEĞİL — aynı gerçek DB nesnesi.
    monkeypatch.setattr(history_router, "get_treatment_db", lambda *_a, **_k: db)
    monkeypatch.setattr(history_router, "_app_data_dir", tmp_path / "veri")
    (tmp_path / "veri").mkdir(exist_ok=True)
    monkeypatch.setattr(pdfm, "get_treatment_db", lambda *_a, **_k: db)
    monkeypatch.setattr(pdfm.get_pdf_generator, "_instance", None, raising=False)
    # ESP KAPALI (ürün varsayılanı, Ö.4-Y7): GERÇEK `_mqtt_publish` ağa çıkmadan döner ("devre_disi"). Yalnız 1883 sondası sahte
    # (yasak port). ⚠️ `_mqtt_publish`'i sahtelemek ESP-kapalı kapısını da atlatırdı (sahte üst katta — DT2'de ölçüldü).
    monkeypatch.delenv("PEMF_ESP_ENABLED", raising=False)
    monkeypatch.setattr(api, "_broker_reachable", lambda timeout=0.3: False)
    # Saat YALNIZ HardwareController modülünde ileri sarılır (bobin son tarihi); gerçek zaman da akar (keep-alive turu).
    ileri = [0.0]
    monkeypatch.setattr(
        hcm,
        "time",
        types.SimpleNamespace(monotonic=lambda: time.monotonic() + ileri[0], sleep=time.sleep, time=time.time),
    )
    with api._session_lock:
        eski = dict(api._active_session)
        api._active_session.clear()
    # Kart reddi (NACK) tekrar-bastırması süreç geneli: önceki testin reddi bu testin AYNI reddini yutmasın (ve sızmasın).
    with api._stm_nack_lock:
        api._stm_nack_son.clear()
    with sanal_kartli_sistem(monkeypatch, tmp_path / "cekirdek") as (kart, core, hc, bus):
        c = TestClient(api.app, raise_server_exceptions=False)
        try:
            yield types.SimpleNamespace(api=api, kart=kart, core=core, hc=hc, db=db, c=c, ileri=ileri)
        finally:
            c.post("/api/session/stop")
            with api._session_lock:
                api._active_session.clear()
                api._active_session.update(eski)
            with api._stm_nack_lock:
                api._stm_nack_son.clear()
            ls.stm_komut_kabulu_bildir()  # kartın ret sayacı sonraki teste sızmasın


def gonder(o, s: dict):
    """Sözleşmenin isteğini GERÇEK uca gönderir; isteğin hemen öncesindeki an (paket süzgeci) ile yanıtı döner."""
    t0 = time.monotonic()
    r = o.c.post("/api" + s["istek"]["yol"], json=s["istek"]["govde"])
    return t0, r


def ilk_calisan(o, t0: float, sure: float = 3.0) -> tuple:
    assert bekle(lambda: o.kart.calisan_paketler(t0), sure), (
        "karta hiçbir çalıştırma paketi YAZILMADI (porta giden bayt yok) — ekran 'başladı' dese de bobinler sürülmüyor"
    )
    return o.kart.calisan_paketler(t0)[0]


def bobin_degeri(kart_sozlesmesi: dict, bobin: int):
    """Sözleşmede bobinin (frekans, duty %, faz)'ı; sözleşmede yoksa None (= sürülmüyor)."""
    k = next((x for x in kart_sozlesmesi["bobinler"] if x["bobin"] == bobin), None)
    return None if k is None else (float(k["frekans_hz"]), float(k["duty_yuzde"]), float(k["faz_derece"]))


def gecis_dogru(o, t0: float, onceki_kart: dict, sonraki_kart: dict, sure: float = 1.0) -> None:
    """Değişiklik (`t0`) sonrası karta giden paketler: (1) `sure` içinde sözleşmenin TAM durumu gelir ve sonra hep o kalır;
    (2) arada her bobin ya ESKİ ya YENİ değerindedir — üçüncü bir değer (ör. toplu satır / varsayılan) karta HİÇ gitmez;
    (3) yeni durumda durdurulan bobin, durduğu paketten sonra bir daha sürülmez. (Ölçüldü DT2: 0 Hz bobini ~30 ms önce ayrı
    paketle durdurulur, ötekiler sonraki pakette güncellenir — insan algısı altı ve güvenli yönde; kusur sayılmaz.)"""
    assert bekle(lambda: any(not paket_farki(p, sonraki_kart) for p in o.kart.cozulmus(t0)), sure), (
        f"{sure} sn içinde karta sözleşmenin durumu gitmedi — son paket farkı: "
        f"{paket_farki(o.kart.cozulmus(t0)[-1], sonraki_kart) if o.kart.cozulmus(t0) else 'paket yok'}"
    )
    time.sleep(0.6)  # en az bir keep-alive tazelemesi daha
    paketler = o.kart.cozulmus(t0)
    k = next(i for i, p in enumerate(paketler) if not paket_farki(p, sonraki_kart))
    for p in paketler[k:]:
        assert paket_farki(p, sonraki_kart) == [], f"yeni durum geri döndü / bozuldu: {paket_farki(p, sonraki_kart)}"
    durmus: set[int] = set()
    for p in paketler[:k]:
        g = paket_alanlari(p)
        for b in range(1, len(p[0]) + 1):
            f, d, ph, _t = g[b]
            simdi = None if d == 0 else (round(f, 3), round(d, 3), round(ph, 3))
            izinli = {
                None if v is None else tuple(round(x, 3) for x in v)
                for v in (bobin_degeri(onceki_kart, b), bobin_degeri(sonraki_kart, b))
            }
            assert simdi in izinli, f"bobin {b} geçişte ne eski ne yeni değerde sürüldü: {simdi} (izinli {izinli})"
            if simdi is None and bobin_degeri(sonraki_kart, b) is None:
                durmus.add(b)
            assert not (b in durmus and simdi is not None), f"bobin {b} durdurulduktan sonra YENİDEN sürüldü"


def calisan_bobinler(paket: tuple) -> list[int]:
    return [i + 1 for i, d in enumerate(paket[0]) if d > 0]


def acik_kosular(db) -> dict:
    with db._get_connection() as conn:
        return {
            int(r[0]): (r[1], r[2], r[3])
            for r in conn.execute(
                "SELECT coil_id, frequency_hz, duty_percent, phase FROM session_coil_runs WHERE ended_epoch IS NULL"
            ).fetchall()
        }


def yanit_uyar(r, beklenen: dict, yol: str) -> None:
    """GERÇEK yanıt, sözleşmenin yanıtını kapsar (sözleşmedeki her anahtar AYNI değerde) — arayüz yarısı bu yanıtla karar verir."""
    assert r.status_code == 200, (yol, r.status_code, r.text[:300])
    g = r.json()
    assert {k: g.get(k) for k in beklenen} == beklenen, f"{yol} GERÇEK yanıtı sözleşmeden farklı: {g}"


def sozlesme_isteklerini_gonder(o, s: dict) -> None:
    for i in s["istekler"]:
        yanit_uyar(o.c.post("/api" + i["yol"], json=i["govde"]), s["yanitlar"][i["yol"]], i["yol"])
