# Author: mertaygn, cglrgrkn
"""Sistem/durum uçları (refactor B1 Faz A: api_server.py'den ayrıldı — modüler router).

Davranış BİREBİR korunur. Paylaşılan runtime durumu (`_APP_VERSION`, `state`, `_live_state`,
`_live_state_lock`, `_build_ws_snapshot`, `_ws_broadcast_sync`) çağrı-zamanı lazy import ile
`pemf_backend.api.api_server`'dan okunur — böylece circular import olmaz (api_server bu router'ı include
eder; router app'i yalnız handler ÇAĞRILINCA import eder). Yollar aynen korunur.

NOT (gelecek cleanup): paylaşılan durum ileride device/live_state.py'ye taşınmalı; şu an
davranış-koruyan ARTIMLI extraction için lazy-import deseni kullanılıyor.
"""

import asyncio
import concurrent.futures
import functools
import hashlib
import hmac
import logging
import os
import re
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel

from pemf_backend.common import translate as ceviri

# HARDWARE_VERSION: TEK donanim-surumu kaynagi (M6); leaf util, circular yok · get_paket_icerigi: YH-A4 calisan runtime'in
# icerik kimligi (/api/health `paketIcerigi`).
from pemf_backend.common.path_utils import HARDWARE_VERSION, get_paket_icerigi
from pemf_backend.network import hotspot_opening
from pemf_backend.security import module_gate

router = APIRouter(tags=["system"])


def _cloud_registry_status() -> str:
    """Bulut cihaz-registry yayin durumu (ok | secret_mismatch | rpc_missing | error | unknown).
    Lazy import: sync_worker opsiyoneldir, saglik ucunu ASLA bozmamali."""
    try:
        from pemf_backend.network.sync_worker import get_registry_status

        return get_registry_status()
    except Exception:
        return "unknown"


logger = logging.getLogger("system_router")


def _cihaz_ekrani(request: Request) -> bool:
    """LE1: istek cihazın KENDİSİNDEN mi (loopback; tünel / LAN değil) — `pemf_backend.security.auth.cihazin_kendisinden_mi` (tek kural, f2)."""
    from pemf_backend.security.auth import cihazin_kendisinden_mi

    return cihazin_kendisinden_mi(request)


@router.get("/api/system/info")
async def system_info(request: Request):
    """Return software/hardware version, device ID, uptime."""
    from pemf_backend.api import api_server as _api

    try:
        from pemf_backend.common.path_utils import get_unique_device_id

        device_id = get_unique_device_id()
    except Exception:
        device_id = "PEMF-001"
    # Eşleştirme kodu — FE bu cihazın kodunu kullanıcıya gösterir.
    # INC-G1-6: R4-A.3 okuma döngüsü PermissionError'da time.sleep ile bekler → olay döngüsünde DEĞİL (ACİL DURDUR beklemez);
    # INC-D-28: ortak havuzda da DEĞİL — tek uçuşlu daemon + süre sınırı (`_eslesme_kodu_dongu_disi`).
    pairing_code = await _eslesme_kodu_dongu_disi()
    try:
        from pemf_backend.network.tunnel_manager import get_tunnel_url

        tunnel_url = get_tunnel_url() or None
    except Exception:
        tunnel_url = None
    # Audit P3 (K1 tutarlılık): pairingCode/tunnelUrl UZAK (tünel) istemciye SIZDIRILMAZ — /api/health
    # bunu K1 ile _local'e kapatmıştı; system_info tutarsız kalmıştı. Yalnız YEREL/LAN'a ver.
    _h = request.headers
    _via_proxy = bool(_h.get("cf-connecting-ip") or _h.get("cf-ray") or _h.get("x-forwarded-for"))
    from pemf_backend.security.auth import is_local_request

    _local = is_local_request(request.client.host if request.client else "", _via_proxy)
    return {
        "softwareVersion": _api._APP_VERSION,
        "hardwareVersion": HARDWARE_VERSION,
        "deviceId": (device_id if _local else None),  # Audit P2: tenant-anahtarı uzak sızıntısı kapatıldı
        # ⚠️ LE1 c1 (istem 68 · Y329): kod YALNIZ cihazın kendi ekranına — LAN'daki eşleştirilmemiş cihaz kodu okuyup
        # `/api/auth/exchange` ile kendini eşleştiremesin (eskiden LAN'a veriliyordu, ölçüldü). Kod operatörün cihaz ekranından okuyup
        # telefona girdiği SIRDIR (A-60). Kapı: backend/server/tests/test_LE1_LAN_only_paired_device_Y329.py
        "pairingCode": (pairing_code if _cihaz_ekrani(request) else None),
        "tunnelUrl": ((tunnel_url or None) if _local else None),
        "stmConnected": _api.state.core.stm_is_connected if _api.state.core else False,
        # 2-F incelemesi §10 #7 (D5 · yalnız-ek): sensör telemetri kaydı yazılabiliyor mu (`hata`, `sonHata`, yazılan / atılan satır) —
        # eskiden yazım hatası yalnız DEBUG'dı ve `durum()` hiçbir uçta yoktu. Yol taşımaz; yalnız yerel/LAN, tünel (uzak) istemcisine None.
        # `/api/health`e DEĞİL buraya: sağlık ucu saniyede birkaç kez çekilir ve gzip eşiğinin (1024 B) altında kalmalı (test_gzip_compress).
        "sensorKaydi": (_sensor_kaydi_durumu() if _local else None),
        "timestamp": datetime.now().isoformat(timespec="seconds"),
    }


def _hotspot_dosyalari() -> list:
    """HU-242.1 (Y538): `backend/server/scripts/start_hotspot.ps1`in hotspot kimliği dosyaları — AYNI sıra (ProgramData, yazılamazsa kullanıcının
    LOCALAPPDATA'sı)."""
    return [
        Path(os.environ.get("ProgramData") or os.environ.get("PROGRAMDATA") or r"C:\ProgramData")
        / "PEMF_System"
        / "hotspot.json",
        Path(os.environ.get("LOCALAPPDATA") or "") / "PEMF_System" / "hotspot.json",
    ]


def _hotspot_kimligi() -> tuple:
    """HU-242.1: cihaz başına hotspot (SSID, parola); parola yoksa (None, None). Parola GÜNLÜĞE yazılmaz.

    R4b-F.1 (c): öncelik betiğin `Get-PemfHotspotKimligi`siyle AYNI — ortam değişkeni (PEMF_HOTSPOT_SSID / PEMF_HOTSPOT_PASS; backend
    betiği bu ortamla koşturur) → hotspot.json (sırayla) → varsayılan SSID. Parola ortamdan geliyorsa betik hotspot.json YAZMAZ; eskiden
    yalnız dosya okunduğu için ekran uygulanmış parolayı göstermiyor, "kapatıp yeniden açın" diyordu (sonuç vermez)."""
    import json

    ssid = os.environ.get("PEMF_HOTSPOT_SSID") or None
    parola = os.environ.get("PEMF_HOTSPOT_PASS") or None
    for yol in _hotspot_dosyalari():
        if ssid and parola:
            break
        try:
            if not yol.is_file():
                continue
            v = json.loads(yol.read_text(encoding="utf-8-sig"))
            if isinstance(v, dict):
                ssid = ssid or (str(v["ssid"]) if v.get("ssid") else None)
                parola = parola or (str(v["pass"]) if v.get("pass") else None)
        except Exception:
            logger.warning("hotspot kimliği okunamadı (%s)", yol.name)
    if not parola:
        return None, None
    return ssid or "PEMF-Gateway", parola


def _hotspot_durum_dosyalari() -> list:
    """R4b-F.1 (a): `start_hotspot.ps1`in açık erişim noktası durum dosyası — hotspot.json ile AYNI klasörler, AYNI sıra."""
    return [yol.with_name("hotspot_durum.json") for yol in _hotspot_dosyalari()]


def _hotspot_durum_kaydi() -> dict:
    """Betiğin açık erişim noktası kaydı (`hotspot_durum.json`): `yabanciSsid` (ağ PEMF'in değil) · `parolaUyusmuyor` (DS-09). Kayıt yoksa {}."""
    import json

    # INC-E-8 (G4a-3): kayıtların EN YENİSİ geçerli — başka Windows hesabının ProgramData'ya yazdığı kayıt bu hesaptan silinemez; betik o
    # durumda kullanıcı kopyasına (LOCALAPPDATA) DAHA YENİ bir `{"yabanciSsid": null}` işareti yazar. Eskiden ilk VAR olan dosya (ProgramData)
    # kazanıyordu → PEMF'in kendi ağı açıkken de "başka erişim noktası açık". Eşit zamanda eski sıra (ProgramData önce).
    adaylar = []
    for sira, yol in enumerate(_hotspot_durum_dosyalari()):
        try:
            if not yol.is_file():
                continue
            v = json.loads(yol.read_text(encoding="utf-8-sig"))
            if isinstance(v, dict):
                adaylar.append((yol.stat().st_mtime, -sira, v))
        except Exception:
            logger.warning("hotspot durum dosyası okunamadı (%s)", yol.name)
    return max(adaylar, key=lambda a: (a[0], a[1]))[2] if adaylar else {}


def _hotspot_yabanci_ssid() -> Optional[str]:
    """R4b-F.1 (a): betiğin son ölçümünde açık erişim noktası PEMF'in DEĞİLSE (kullanıcı Windows'ta kendi adıyla açmış) onun adı; değilse
    None. Betik bu durumda hotspot'a dokunmaz, `-Kapat` da kapatmaz → ekran PEMF parolasını / "kapatıp yeniden açın"ı göstermemeli."""
    ad = _hotspot_durum_kaydi().get("yabanciSsid")
    return str(ad) if ad else None


def _hotspot_parolasi_uyusmuyor() -> bool:
    """DS-09 (K-e35): PEMF'in ağı açık ama parolası hotspot.json'dakinden FARKLI (Windows ayarı süresinde uygulamadı, ağ önceki parolasıyla
    açıldı) → ekran çalışmayan parolayı ve karekodunu göstermez, "önceki parolasıyla açık, kapatıp yeniden açın" der."""
    return _hotspot_durum_kaydi().get("parolaUyusmuyor") is True


def _hotspot_pemf_acmiyor() -> bool:
    """R4b-F.1 (b): `PEMF_HOTSPOT=0` — backend hotspot betiğini hiç koşturmaz (`backend_service._start_hotspot_safe` ile AYNI kural);
    açık bir erişim noktası varsa PEMF'in değildir, parolasını PEMF bilmez ve kapatıp açmak sonuç vermez."""
    return os.environ.get("PEMF_HOTSPOT", "1").strip() in ("0", "false", "False")


@router.get("/api/gateway/status")
async def gateway_status(request: Request = None):  # HU-242.1: doğrudan çağrı (testler / iç) → cihaz ekranı değil
    """Return Mosquitto/Network/Bridge status."""
    from pemf_backend.api import api_server as _api

    with _api._live_state_lock:
        mqtt_state = _api._live_state.get("mqtt", "warning")
        gateway_state = _api._live_state.get("gateway", "offline")
        stm_state = _api._live_state.get("stm", "warning")
    service_status = (
        _api.state.core.get_service_status()
        if _api.state.core and hasattr(_api.state.core, "get_service_status")
        else {}
    )
    mosquitto_status = service_status.get("mosquitto", {})
    network_status = service_status.get("network", {})
    hotspot_acik = bool(network_status.get("hotspot_active"))
    # HU-242.1 · Y538: hotspot kimliği YALNIZ cihazın kendi ekranına (loopback; LAN / tünel None — `pairingCode` ile aynı kural).
    # Dosya okuması döngü dışında.
    ekran = request is not None and _cihaz_ekrani(request)
    hotspot_ssid, hotspot_parola = await asyncio.to_thread(_hotspot_kimligi) if ekran else (None, None)
    # R4b-F.1 (a) / (b): açık erişim noktası PEMF'in değil → parolası PEMF'te yok; ekran nedenini söyler (yalnız cihazın kendi ekranı).
    # DS-09 (K-e27): telefon da öğrenir, ama yalnız EVET / HAYIR olarak (`hotspotYabanciAcik`) — ağın adı cihaz ekranında kalır.
    yabanci_ad = await asyncio.to_thread(_hotspot_yabanci_ssid) if hotspot_acik else None
    hotspot_yabanci = yabanci_ad if ekran else None
    pemf_acmiyor = ekran and _hotspot_pemf_acmiyor()
    if hotspot_yabanci or pemf_acmiyor:
        hotspot_ssid = hotspot_parola = None
    elif hotspot_parola and hotspot_acik and await asyncio.to_thread(_hotspot_parolasi_uyusmuyor):
        hotspot_ssid = hotspot_parola = None
    return {
        "mqttConnected": mqtt_state == "online" or bool(mosquitto_status.get("port_open")),
        "brokerRunning": bool(mosquitto_status.get("running") or mosquitto_status.get("port_open")),
        "bridgeConnected": gateway_state == "online",
        "gatewayState": gateway_state,
        "stmConnected": stm_state == "online",
        # ⚠️ `networkOnline` = İNTERNET, cihaz ağı DEĞİL (sahip bildirimi 2026-09-12).
        # Eskiden `or gateway_state == "online" or mqtt_state == "online"` vardı. `gateway`
        # hotspot ya da herhangi bir mod açıkken online olur; `mqtt` ise 127.0.0.1'deki YEREL
        # mosquitto'dur — ikisi de internetin VARLIĞINI kanıtlamaz. Sonuç: "İnternet Bağlantısı"
        # satırı kablo çekiliyken bile YEŞİL kalıyordu, yani hiçbir zaman "Kapalı" diyemiyordu.
        # Yalan-yeşil, yalan-kırmızıdan daha tehlikelidir: operatörün bakacağı satır odur.
        # Cihaz ağı bilgisi kaybolmadı — `bridgeConnected` / `hotspotActive` alanlarında duruyor.
        "networkOnline": bool(network_status.get("internet_connected")),
        # T-e (Tezgâh-2 #8, yalnız-ek alanlar): ağ izleme servisi YOK ya da henüz ÖLÇMEDİ (`gateway_mode` "unknown" = ilk ölçüm
        # öncesi varsayılan) → arayüz "Bilinmiyor" der; eskiden `networkOnline: false` → "Kapalı" (kırmızı) — ölçülmemiş şey
        # ölçülmüş gibi. `networkOnline` eski istemciler (APK 2.3.34) için bool KALIR.
        "internetBilinmiyor": ("internet_connected" not in network_status)
        or network_status.get("gateway_mode") == "unknown",
        # ESP alt sistemi BİLİNÇLİ kapalı mı (`PEMF_ESP_ENABLED`, Ö.4-Y7: kod silinmez) — "Cihaz Köprüsü" arıza değil "Devre dışı".
        "espEtkin": _api.live_state.esp_etkin(),
        "hotspotActive": hotspot_acik,
        # YALNIZ-EK (Y782): ağ kapalıyken açılış sürüyor mu — "aciliyor" · "hala_aciliyor" (100 sn aşıldı; hata DEĞİL) · null.
        "hotspotAcilis": hotspot_opening.state(hotspot_acik),
        # YALNIZ-EK (HU-242.1 · Y538): cihaz başına hotspot SSID / parolası — telefon bu ağa bağlanmak için parolayı CİHAZ EKRANINDAN okur.
        "hotspotSsid": hotspot_ssid,
        "hotspotParola": hotspot_parola,
        # YALNIZ-EK (R4-A.1): hotspot açık ama cihaza özel parola henüz üretilmedi (güncellemede önceki parolasıyla açık kaldı; betik açık
        # hotspot'ta üretmez) → ekran satırı sessizce boş bırakmaz, nedeni ve yapılacağı yazar.
        # R4b-F.1: PEMF'in açmadığı erişim noktasında (a: başka ad, b: PEMF_HOTSPOT=0) ve parola ortamdan geliyorsa (c) "bekliyor" DENMEZ.
        "hotspotParolaBekliyor": ekran
        and hotspot_acik
        and hotspot_parola is None
        and not hotspot_yabanci
        and not pemf_acmiyor,
        # YALNIZ-EK (R4b-F.1 a): açık erişim noktası PEMF'in değil → adı (ekran "telefonu o ağa bağlayın ya da kapatıp yeniden açın" der).
        "hotspotYabanciSsid": hotspot_yabanci,
        # YALNIZ-EK (R4b-F.1 b): bu kurulumda PEMF Wi-Fi açmıyor (PEMF_HOTSPOT=0) — yalnız cihazın kendi ekranında true.
        "hotspotPemfAcmiyor": bool(pemf_acmiyor and hotspot_acik),
        # YALNIZ-EK (DS-09 · K-e27): açık Wi-Fi PEMF'in değil — telefona da gider, ADSIZ (telefonda "Cihaz Wi-Fi'si: Aktif" yalancı yeşili).
        "hotspotYabanciAcik": bool(hotspot_acik and (yabanci_ad or _hotspot_pemf_acmiyor())),
        "mosquitto": mosquitto_status,
        "network": network_status,
    }


def _wifi_karekod_dizgesi(ssid: str, parola: str) -> str:
    """SHP-4: telefon kameralarının tanıdığı Wi-Fi karekodu metni (`WIFI:T:WPA;S:<ad>;P:<parola>;;`); ad / parolada `\\ ; , " :` ters
    bölüyle kaçar (biçimin kuralı — kaçmazsa `;` içeren ad / parola yanlış ağa / parolaya okunur)."""

    def kac(s: str) -> str:
        return re.sub(r'([\\;,":])', r"\\\1", s)

    return f"WIFI:T:WPA;S:{kac(ssid)};P:{kac(parola)};;"


def _karekod_png(metin: str) -> bytes:
    """SHP-4 · K1: karekod OpenCV ile (`cv2.QRCodeEncoder`, deps'te var — yeni bağımlılık YOK); modül başına 8 px, en yakın komşu ile büyütülür
    (ekranda bulanıklaşmaz). İçerik GÜNLÜĞE yazılmaz."""
    import cv2

    kare = cv2.QRCodeEncoder.create().encode(metin)
    # INC-E-10: cv2 kodlayıcısı yalnız 2 modül sessiz bölge bırakıyor (standart ≥ 4); koyu / desenli ekran zemininde telefon kamerası
    # karekodu seçemeyebilir → her kenara 4 modül beyaz (toplam 6). Test yapay kenar EKLEMEDEN çözer ve bölgeyi ölçer.
    kare = cv2.copyMakeBorder(kare, 4, 4, 4, 4, cv2.BORDER_CONSTANT, value=255)
    ok, png = cv2.imencode(".png", cv2.resize(kare, None, fx=8, fy=8, interpolation=cv2.INTER_NEAREST))
    # INC-E-11 (Y242): kodlayıcının başarısız kolu testle kapsanır (sahte `imencode` → uç 503 `karekodUretilemedi`); bozuk arabellek DÖNMEZ.
    if not ok:
        raise RuntimeError("png kodlanamadı")
    return png.tobytes()


@router.get("/api/gateway/hotspot-karekod")
async def hotspot_karekod(request: Request):
    """SHP-4: cihaz Wi-Fi'sinin karekodu — telefonun kamerasıyla okutulur, parola elle yazılmaz. YALNIZ cihazın kendi ekranına (loopback; LAN /
    tünel 403 — `hotspotParola` ile aynı kural); PEMF'in açmadığı ağda (R4b-F.1 a / b), parola yokken ya da açık ağın parolası başkayken
    (DS-09) 404. Parola / karekod GÜNLÜĞE ve
    önbelleğe GİRMEZ (`no-store`). Yanıt `{"karekod": "data:image/png;base64,…"}` — arayüz kimlik başlıklı `apiGet` ile alır."""
    import base64

    from fastapi.responses import JSONResponse

    if not _cihaz_ekrani(request):
        raise HTTPException(status_code=403, detail={"kod": "yalnizCihazEkrani"})
    ssid, parola = await asyncio.to_thread(_hotspot_kimligi)
    kayit = await asyncio.to_thread(_hotspot_durum_kaydi)
    if not parola or _hotspot_pemf_acmiyor() or kayit.get("yabanciSsid") or kayit.get("parolaUyusmuyor") is True:
        raise HTTPException(status_code=404, detail={"kod": "parolaYok"})
    try:
        png = await asyncio.to_thread(_karekod_png, _wifi_karekod_dizgesi(ssid, parola))
    except Exception:
        logger.warning("hotspot karekodu üretilemedi")  # içerik (parola) bilerek YAZILMAZ
        raise HTTPException(status_code=503, detail={"kod": "karekodUretilemedi"}) from None
    return JSONResponse(
        {"karekod": "data:image/png;base64," + base64.b64encode(png).decode("ascii")},
        headers={"Cache-Control": "no-store"},
    )


@router.get("/api/dashboard-snapshot")
async def get_dashboard_snapshot():
    """Donanımdan ve broker'dan alınan gerçek zamanlı veriler (React Native için)."""
    from pemf_backend.api import api_server as _api

    snapshot = _api._build_ws_snapshot()

    # 'patient' artık _build_ws_snapshot() içinde (aktif seansın GERÇEK hastası ya da None) — eski
    # sabit "Bilinmeyen" placeholder'ı KALDIRILDI (Hasta Özeti kartı yanlış/boş gösteriyordu).
    snapshot.setdefault("patient", None)
    snapshot["sessions"] = []

    return snapshot


@router.post("/api/notifications/clear")
async def clear_notifications(request: Request):
    """Clear in-memory notifications shown in React clients.

    Y204 (S-D5.8): yalnız `application/json` isteği yürütülür (Sıfırla emsali) — basit (ön-uçuşsuz) çapraz kökenli POST güvenlik
    bildirimlerini (mandal yazılamadı, ACİL DURDUR uyarısı) silemesin. Arayüz ve APK 2.3.34 `apiPost(…, {})` ile JSON gönderir."""
    if (request.headers.get("content-type") or "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(status_code=415, detail=ceviri.t("sistem.hata.bildirimTemizleJson"))
    from pemf_backend.api import api_server as _api

    with _api._live_state_lock:
        _api._live_state["notifications"].clear()
    _api._ws_broadcast_sync({"type": "notifications_cleared", "data": {"timestamp": time.time()}})
    return {"status": "success"}


#: GI3 GB-A3: launcher meydan okuması — onaltılık küçük harf, 32-128 hane (launcher 64 hane üretir; başka biçim kanıt ALMAZ).
_MEYDAN_OKUMA = re.compile(r"[0-9a-f]{32,128}")


def _sahiplik_kaniti(request: Request, loopback_only: bool) -> Optional[str]:
    """GI3 GB-A3: launcher'ın "bu backend'i BEN mi başlattım?" sorusunun SIRLA kanıtı. Launcher çocuğa `PEMF_SAHIPLIK_SIRRI` verir
    (kopyası yalnız kullanıcıya özel kurulum kökünde); sır HİÇBİR yanıtta görünmez. `?launcherChallenge=<hex>` gelirse YALNIZ loopback'e
    `HMAC-SHA256(sır, "<meydan>:<dinlenen port>")` döner. Ham `launcherNonce` sahiplenmeye yetmiyordu: her yerel sürece (başka Windows
    hesabı dahil) yansıtılır, toplanıp sahte dinleyiciden tekrar oynatılabilirdi. Port = bu sürecin DİNLEDİĞİ soket (`scope["server"]`,
    Host başlığı DEĞİL) → başka porttaki dinleyici meydan okumayı buraya aktarsa da kanıt onun portunu tutmaz."""
    sir = os.getenv("PEMF_SAHIPLIK_SIRRI", "").strip()
    meydan = request.query_params.get("launcherChallenge", "")
    if not (sir and loopback_only and _MEYDAN_OKUMA.fullmatch(meydan)):
        return None
    sunucu = request.scope.get("server") or ()
    port = sunucu[1] if len(sunucu) > 1 else None
    if not isinstance(port, int):  # soket portu yoksa (unix soketi / ASGI `server` alanı boş) kanıt YOK — fail-closed
        return None
    return hmac.new(sir.encode("utf-8"), f"{meydan}:{port}".encode("utf-8"), hashlib.sha256).hexdigest()


@router.get("/api/health")
async def health_check(request: Request):
    """Sistemin ayakta olup olmadığını kontrol eder. Otomatik keşf için de kullanılır."""
    from pemf_backend.api import api_server as _api
    from pemf_backend.network.auto_discovery import _get_local_ip
    from pemf_backend.network.tunnel_manager import get_tunnel_url

    local_ip = _get_local_ip()
    tunnel_url = get_tunnel_url()
    try:
        from pemf_backend.common.path_utils import get_unique_device_id

        device_id = get_unique_device_id()
    except Exception:
        device_id = "PEMF-001"
    # Eşleştirme kodu — FE bu cihazın kodunu kullanıcıya gösterir.
    # INC-G1-6: R4-A.3 okuma döngüsü PermissionError'da time.sleep ile bekler → olay döngüsünde DEĞİL (ACİL DURDUR beklemez);
    # INC-D-28: ortak havuzda da DEĞİL — tek uçuşlu daemon + süre sınırı (`_eslesme_kodu_dongu_disi`).
    pairing_code = await _eslesme_kodu_dongu_disi()
    # K1 fix (uzaktan auth-bypass): pairingCode/tunnelUrl UZAK (tünel) istemciye SIZDIRILMAZ — aksi
    # halde health→kod→/api/auth/exchange→token zinciri KİMLİKSİZ token verir. Yalnız YEREL/LAN'a ver;
    # uzak app pairing-kodunu operatörden (cihaz ekranından) OUT-OF-BAND alır.
    _h = request.headers
    _via_proxy = bool(_h.get("cf-connecting-ip") or _h.get("cf-ray") or _h.get("x-forwarded-for"))
    from pemf_backend.security.auth import is_local_request

    _local = is_local_request(request.client.host if request.client else "", _via_proxy)
    service_status = (
        _api.state.core.get_service_status()
        if _api.state.core and hasattr(_api.state.core, "get_service_status")
        else {}
    )
    # At-rest şifreleme durumu (görünürlük — düz-metin fallback'i sessizce gizleme).
    # ⚠️ DENETİM 2026-08-09: TIBBİ KAYIT DB'Sİ HAZIR MI (dbReady).
    # `/api/session/start` ile AYNI kaynaktan hesaplanır (api_server._kayit_db_hazir) — aksi hâlde
    # "sağlık yeşil ama seans 503" gibi teşhis edilemez bir tutarsızlık çıkardı. Bu alan olmadan
    # DB arızası ancak veteriner seans başlatmayı DENEYİNCE, yani hasta masadayken görülüyordu.
    # Sağlığın kendisini DÜŞÜRMEZ: backend ayakta ve acil durdurma yolu çalışıyor.
    # ⚠️ A-8 / A-9 (2-E incelemesi · S-E2I.10 · Ö.4-Y8): ikisi de OLAY DÖNGÜSÜNDE DEĞİL — tek-uçuşlu daemon, süre sınırlı
    # (`_saglik_db_durumu_dongu_disi`). Eskiden asılı veri kökünde (ilk çağrıda mkdir + sqlite3.connect + şema) 13 yoklama sırayla
    # döngüyü tutuyor, ACİL DURDUR 39 sn bekliyordu (ölçüldü). Kapı: backend/server/tests/test_health_and_recovery_state_off_loop_A8_A9.py
    at_rest_encrypted, db_ready, _hazir_sebep = await _saglik_db_durumu_dongu_disi(_api)
    # D1.37 (B-3.8): DB'siz (kısıtlı) açılışta NEDEN — ör. "Hasta veritabanı göç bekliyor …".
    # Yalnız açılış kaydından (yol/istisna ayrıntısı yok: bu uç auth-muaf ve tünelden erişilebilir).
    # D1.77 (B-3.9): disk kritikse o nedenin KENDİSİ (sabit metin + MB; yol/istisna içermez — `is_ready`).
    db_sebep = None
    if not db_ready:
        try:
            _disk = str(_hazir_sebep or "") if _disk_kritik_sebebi_mi(_hazir_sebep) else ""
            _yanitsiz = str(_hazir_sebep or "") if str(_hazir_sebep or "").startswith(_db_yanitsiz()) else ""
            db_sebep = _api._db_acilis_hatasi() or _disk or _yanitsiz or ceviri.t("sistem.hata.dbHazirDegil")
        except Exception:
            db_sebep = ceviri.t("sistem.hata.dbHazirDegil")
    # ── DENETİM 2026-08-04 (P2 #13): LAUNCHER NONCE'U ────────────────────────────────────
    # SORUN: launcher `find_free_port` ile portu bind edip HEMEN BIRAKIYOR; frozen backend'in
    # o portu gerçekten bind etmesi onlarca saniye sürüyor. Bu pencerede loopback'e bağlanabilen
    # HERHANGİ bir yerel süreç portu kapabilir ve `wait_for_health` yalnız HTTP 200'e baktığı için
    # launcher onu "backend hazır" sanardı. Sonuç TIBBİ: kapanışta gönderilen
    # `POST /api/hardware/emergency_stop` SALDIRGANIN dinleyicisine gider → E-stop SESSİZCE
    # "başarılı" görünür, gerçek bobinler HASTANIN ÜZERİNDE çalışmaya devam eder.
    # ÇÖZÜM: launcher, çocuk sürece `PEMF_HEALTH_NONCE` ortam değişkeniyle tek-seferlik rastgele
    # bir değer verir; yalnız GERÇEK backend onu geri yansıtabilir (port kapan süreç bilemez).
    #
    # ⚠️ YALNIZ LOOPBACK'e verilir. `/api/health` auth-muaftır ve tünelden de erişilebilir;
    # nonce LAN'a/tünele sızarsa doğrulama anlamsızlaşır. LAN de yeterli DEĞİL — launcher
    # daima 127.0.0.1'den sorar.
    _health_nonce = os.getenv("PEMF_HEALTH_NONCE", "").strip()
    _peer = (request.client.host if request.client else "") or ""
    # ⚠️ DENETİM 2026-08-04 (P3): loopback kontrolü ham soket-IP'siydi. Ama CLOUDFLARED DE
    # 127.0.0.1'DEN BAĞLANIR — tünelden gelen bir istek proxy başlığı taşımıyorsa `_via_proxy`
    # False kalır ve nonce + aktif-seans bilgisi TÜNELE SIZARDI. `is_local_request` bu tuzağa
    # karşı `_trusted_proxies()`i ayrıca eler; burada da elemek gerekiyordu.
    # NOT: `is_local_request`'in KENDİSİ kullanılamaz — o LAN'ı da yerel sayar, oysa bu iki alan
    # için kasıtlı olarak YALNIZ loopback yeterlidir (launcher daima 127.0.0.1'den sorar).
    _peer_proxy = False
    try:
        import ipaddress as _ipa

        from pemf_backend.security.auth import _trusted_proxies as _tp

        _ip = _ipa.ip_address(_peer.strip())
        _peer_proxy = any(_ip in net for net in _tp())
    except Exception:
        _peer_proxy = False
    _loopback_only = (not _via_proxy) and (not _peer_proxy) and _peer in ("127.0.0.1", "::1")

    # Aktif tedavi bayrağı — okuma ASLA health'i düşürmemeli (fail-safe: bilinmiyorsa "aktif" say,
    # böylece launcher şüphede kalırsa tedaviyi kesmek yerine güncellemeyi erteler).
    #
    # ⚠️ DENETİM 2026-08-04 (P3): burada YALNIZ `_active_session["is_active"]` okunuyordu. Oysa
    # AYNI tehlike için olgun bir kontrol zaten var: `update_manager._has_active_treatment()` —
    # o, resmi seans DIŞINDA sürülen bobinleri de (`/api/coil/{id}/control`, AI Pro kare akışı)
    # AKTİF sayar ve fail-closed'dur. Ayrışma somut bir boşluk yaratıyordu: veteriner bobinleri
    # manuel sürerken `is_active` False olur → launcher "seans yok" deyip SESSİZ güncellemeyi
    # sürdürür → NSIS `taskkill` → bobinler HASTANIN ÜZERİNDE kontrolcüsüz kalır.
    # Tek kaynağa bağlandı. Yalnız loopback için hesaplanır (dışarıya zaten verilmiyor).
    _session_active = True
    if _loopback_only:
        try:
            from pemf_backend.update.update_manager import _has_active_treatment

            _session_active = bool(_has_active_treatment())
        except Exception:
            _session_active = True

    # ⚠️ E2-3.10 (Ö.4-Y8): sürücü türü sorgusu (GetDriveTypeW — ağ sürücüsünde asılabilir) olay döngüsünde KOŞMAZ; satır içi
    # çağrıda asılınca ACİL DURDUR bekliyordu (ölçüldü 2,1 sn / 3 sn benzetim). Ortak havuzda (`to_thread`) da DEĞİL: zaman aşımı
    # yalnız bekleyeni bırakır, asılı işi değil — her yoklama bir havuz iş parçacığı sızdırıp havuzu tüketiyordu (25 yoklamada 20,
    # ölçüldü). Kendi daemon iş parçacığında, TEK uçuşta; bilinemezse None (arayüz susar).
    _veri_agda = await _veri_koku_agda_dongu_disi(_api) if _local else None

    return {
        "status": "online",
        "service": "PEMF-Vet",
        # ── SÜRÜM GÖRÜNÜRLÜĞÜ (2026-08-09 denetimi, Tier 3) ─────────────────────────────────
        # `/api/health` saha teşhisinin ilk durağı ama sürümü HİÇ söylemiyordu; destek telefonda
        # "hangi sürüm" diye sorup operatöre menü tarif etmek zorunda kalıyordu. `buildId`
        # sürümün söyleyemediğini söyler: aynı 1.9.5 farklı paket içeriği çalıştırabilir.
        "version": _api._APP_VERSION,
        "buildId": (_api._BUILD_ID or None),
        # YH-A4 (Tezgâh-2 listesi 5): `paketIcerigi` ÇALIŞAN dosyaların kimliğidir (app katmanı içerik özeti, `_app_roots.json`).
        # S-YH.1 (sahip Y294): `buildId` launcher kaydı diskteki runtime'la EŞLEŞİYORSA manifest sha'sı (sözleşme [5.5] — CHANGELOG
        # eşleşmesi AYNEN), değilse çalışan paketin içerik kimliği (= `paketIcerigi`) → iki alan çelişmez (`get_build_id`).
        # Kaynaktan / eski pakette None (uydurma YOK).
        "paketIcerigi": (get_paket_icerigi() or None),
        # Launcher'ın "bu port GERÇEKTEN benim başlattığım backend mi?" doğrulaması (bkz. üstteki not).
        "launcherNonce": (_health_nonce if (_health_nonce and _loopback_only) else None),
        # GI3 GB-A3: sahiplenme / jeton devri kanıtı (HMAC, yalnız loopback + meydan okuma; sır ASLA yanıtta değil).
        "launcherProof": _sahiplik_kaniti(request, _loopback_only),
        # ── DENETİM 2026-08-04: AKTİF TEDAVİ BAYRAĞI (launcher oto-güncellemesi için) ─────────
        # Launcher açılışta manifest'e bakıp yeni sürümü SESSİZCE indirip `/S` ile kurar. NSIS
        # yükseltme kancası `taskkill /F /IM PEMF_Backend.exe` çalıştırır → HASTA ÜZERİNDE SÜREN
        # bir seans yarıda kesilir. (E-stop kancası bobinleri güvene alır, yani hasta güvenliği
        # korunur; ama tedavi kaydı yarım kalır ve veteriner sebebini göremez.) Launcher artık
        # güncellemeden ÖNCE bunu okuyup seans varsa ERTELİYOR.
        # ⚠️ launcherNonce ile aynı gerekçeyle YALNIZ loopback: `/api/health` auth-muaftır ve
        # tünelden erişilebilir; "şu an tedavi sürüyor" bilgisi dışarıya sızmamalı.
        "sessionActive": (_session_active if _loopback_only else None),
        # Audit P2: deviceId de _local'e kapatıldı — bulut RPC'lerinin tek tenant/yetki anahtarı;
        # uzak sızıntısı upsert_device-zehirleme + cross-tenant-IDOR zincirlerini köprülüyordu.
        "deviceId": (device_id if _local else None),
        # ⚠️ LE1 c1 (istem 68 · Y329): kod YALNIZ cihazın kendi ekranına — LAN'daki eşleştirilmemiş cihaz kodu okuyup
        # `/api/auth/exchange` ile kendini eşleştiremesin (eskiden LAN'a veriliyordu, ölçüldü). Kod operatörün cihaz ekranından okuyup
        # telefona girdiği SIRDIR (A-60). Kapı: backend/server/tests/test_LE1_LAN_only_paired_device_Y329.py
        "pairingCode": (pairing_code if _cihaz_ekrani(request) else None),
        # SHP-18 (b): `localIp` KALIR — telefon tünelden bağlıyken aynı Wi-Fi'de LAN'a geçmek için okur (`discovery.preferLanIfReachable`).
        # `deviceId` KALIR (K2: keşif / yanlış-cihaz koruması / anahtar halkası). `tunnelUrl` artık YALNIZ cihazın kendi ekranına:
        # telefon tünel adresini buluttan (kimlik + eşleştirme sırrıyla) alır; eşleşmemiş LAN istemcisine cihazın internet adresi verilmez.
        "localIp": local_ip,
        "tunnelUrl": ((tunnel_url or None) if _cihaz_ekrani(request) else None),
        "core_initialized": _api.state.core is not None,
        "stmConnected": bool(getattr(_api.state.core, "stm_is_connected", False)) if _api.state.core else False,
        # ⚠️ "BAĞLI" ile "UYUMLU" AYRI SORULARDIR (2026-09-18). Kart konuşuyor olabilir ama
        # backend'in gönderdiği paket genişliğini anlamayan bir firmware koşuyor olabilir;
        # o hâlde gösterge YEŞİL, hata yok, HİÇBİR bobin çalışmıyor. `stmConnected` bu ayrımı
        # yapamaz, o yüzden AYRI alan. Üç durum: true=uyumlu · false=KESİN uyumsuz (seans
        # reddedilir) · null=banner okunamadı/henüz görülmedi (seans ENGELLENMEZ).
        "stmUyumlu": getattr(_api.state.core, "stm_uyumlu", None) if _api.state.core else None,
        "stmUyumsuzlukSebebi": (getattr(_api.state.core, "stm_uyumsuzluk_sebebi", "") if _api.state.core else ""),
        # TD1 (yalnız-ek): `stmUyumsuzlukSebebi` DESTEK metnidir (teknik); operatör kodu ayrı (FW-PAKET / FW-KIMLIK). Operatör
        # metni canlı durumda (`stmUyum`, WS `stm_uyum`) — sağlık yanıtı küçük kalır (gzip eşiği 1024 B, saniyede birkaç çağrı).
        "stmUyumKodu": (getattr(_api.state.core, "stm_uyum_kodu", None) if _api.state.core else None),
        "atRestEncrypted": at_rest_encrypted,
        # Tıbbi kayıt yazılabilir mi. false → yeni seans REDDEDİLİR (bkz. /api/session/start).
        "dbReady": db_ready,
        # Başlatıcı bunu `true` görünce eski sürümden kalan kedi organ modellerini (~209 MB) uygulama açıkken de siler; alan yoksa bekler.
        "cekirdekModelPakette": (_cekirdek_modeller_pakette() if _loopback_only else None),
        # dbReady false iken nedeni (true iken null). Launcher yalnız `dbReady`e bakar.
        "dbSebep": db_sebep,
        # DENETIM P2: bulut cihaz-registry'sinin son yayin durumu. 'secret_mismatch' KALICI bir
        # durumdur (TOFU muhru — yeniden kurulum sonrasi device_secret degisti) ve eskiden yalnizca
        # log'a dusuyordu; operator uzaktan erisimin neden sessizce guncellenmedigini goremiyordu.
        "cloudRegistry": _cloud_registry_status(),
        "services": service_status,
        # D1.81 · Y4 (yalnız-ek): ACİL DURDURMA MANDALI — kuruluyken hiçbir START kabul edilmez; arayüz (oturumsuz
        # Karşılama/Giriş ekranları dahil) durumu ve "Sıfırla"yı buradan/WS'ten gösterir. Neden/zaman ayrıntısı
        # yalnız yerel/LAN'a (bu uç auth-muaf ve tünelden erişilebilir); uzak istemci yalnız `aktif`i görür.
        "estopMandali": (_estop_mandali_durumu() if _local else {"aktif": _estop_mandali_durumu().get("aktif")}),
        # D1.116 · B-4.11 (yalnız-ek): oto-firmware durumu — açılış denetiminin kararı (eylem/gerekçe) ve son yakma sonucu
        # (`hata` = "[kod] …"). Eskiden yalnız servis günlüğündeydi ("fail-quiet ≠ fail-silent" vaadi fiilen gizliydi).
        # Gerekçe/hata metni ayrıntı (sürüm, yol) taşır → yalnız yerel/LAN; tünel (uzak) istemcisine None.
        "firmwareGuncelleme": (_firmware_guncelleme_durumu() if _local else None),
        # Y118 (yalnız-ek): veri klasörü AĞ PAYLAŞIMINDA mı (SQLite bu kipte güvenilir değil — arayüz bandı). Yalnız bayrak (yol
        # günlükte); yalnız yerel/LAN'a, tünel (uzak) istemcisine None.
        "veriKokuAgda": _veri_agda,
    }


_veri_agda_ucusta = None  # (anahtar, concurrent.futures.Future) — sürmekte olan TEK sürücü türü sorgusu
_veri_agda_kilit = threading.Lock()


#: A-8 / A-9: süre sınırında yanıt gelmezse sağlığın söylediği neden (yol / istisna içermez — uç auth-muaf ve tünelden erişilebilir).
def _db_yanitsiz() -> str:
    return ceviri.t("sistem.hata.dbYanitsiz")


def _disk_kritik_sebebi_mi(sebep) -> bool:
    from pemf_backend.database.treatment_history_db import disk_kritik_sebebi_mi

    return disk_kritik_sebebi_mi(sebep)


def _saat_suphesi_metni(neden):
    """`clockSuspect`: DB'deki Türkçe VERİ → istek dilinde gösterim (TR bayt bayt aynı; tanınmayan değer aynen)."""
    from pemf_backend.database.thdb_maint import saat_suphesi_metni

    return saat_suphesi_metni(neden)


_saglik_db_ucusta = None  # (anahtar, concurrent.futures.Future) — sürmekte olan TEK sağlık DB sorgusu
_saglik_db_kilit = threading.Lock()


@functools.lru_cache(maxsize=1)
def _cekirdek_modeller_pakette() -> bool:
    """`model_downloader.cekirdek_modeller_pakette`, süreç boyunca bir kez bakılır (paket çalışırken değişmez; sağlık sık sorulur)."""
    try:
        from pemf_backend.ai.model_downloader import cekirdek_modeller_pakette

        return cekirdek_modeller_pakette()
    except Exception:
        logging.getLogger(__name__).warning(
            "çekirdek modellerin yeri okunamadı (eski kopyalar silinmez)", exc_info=True
        )
        return False


def _saglik_db_durumu(_api) -> tuple:
    """(at_rest_encrypted | None, db_ready, sebep) — tedavi DB'si kurulumu/okuması ve `_kayit_db_hazir` (G/Ç). ASLA istisna atmaz."""
    at_rest = None
    try:
        from pemf_backend.database.treatment_history_db import get_treatment_db

        at_rest = bool(getattr(get_treatment_db(_api._app_data_dir()), "at_rest_encrypted", False))
    except Exception:
        pass
    try:
        hazir, sebep = _api._kayit_db_hazir()
    except Exception:
        hazir, sebep = False, ""
    return at_rest, bool(hazir), str(sebep or "")


_eslesme_ucusta = None  # concurrent.futures.Future — sürmekte olan TEK eşleştirme kodu okuması (INC-D-28)
_eslesme_kilit = threading.Lock()
_eslesme_son = (-1, None)  # DS-14: (kod nesli, son başarıyla okunan kod)


async def _eslesme_kodu_dongu_disi(sinir_sn: float = 1.0):
    """INC-D-28 (erken inceleme D-G2a INCG16): eşleştirme kodu kendi daemon iş parçacığında (`_saglik_db_durumu_dongu_disi` deseni) —
    INC-G1-6 okumayı ortak `asyncio.to_thread` havuzuna bağlamıştı; asılı diskte her yoklama bir havuz işçisini sonsuza dek tutar.
    Önceki okuma bitmediyse YENİSİ BAŞLAMAZ (N eşzamanlı yoklama → tek okuma). `sinir_sn` (R4-A.3 PermissionError yeniden denemesi
    ≈ 0,8 sn'yi kapsar) içinde sonuç yoksa ya da okuma hata verirse son başarılı kod (DS-14: yavaş diskte kod ekrandan kaybolmasın);
    kod bu arada yenilendiyse ya da hiç okunmadıysa None — kod uydurulmaz, uç yine 200."""
    global _eslesme_ucusta
    with _eslesme_kilit:
        f = _eslesme_ucusta
        if f is None or f.done():
            f = concurrent.futures.Future()

            def _is(gelecek=f):
                global _eslesme_son
                try:
                    from pemf_backend.common.path_utils import eslestirme_kodu_nesli, get_pairing_code

                    nesil = (
                        eslestirme_kodu_nesli()
                    )  # okumadan ÖNCE: okurken yenilenen kod eski nesle yazılır, gösterilmez
                    kod = get_pairing_code()
                    _eslesme_son = (nesil, kod)
                    gelecek.set_result(kod)
                except BaseException:
                    gelecek.set_result(None)

            threading.Thread(target=_is, daemon=True, name="pemf-eslesme-kodu").start()
            _eslesme_ucusta = f
    try:
        kod = await asyncio.wait_for(asyncio.shield(asyncio.wrap_future(f)), timeout=sinir_sn)
    except Exception:
        kod = None
    if kod is not None:
        return kod
    from pemf_backend.common.path_utils import eslestirme_kodu_nesli

    nesil, son = _eslesme_son
    return son if nesil == eslestirme_kodu_nesli() else None


async def _saglik_db_durumu_dongu_disi(_api, sinir_sn: float = 2.5) -> tuple:
    """A-8 / A-9 (2-E incelemesi · S-E2I.10): `_saglik_db_durumu` kendi daemon iş parçacığında (E2-3.10 kalıbı); önceki sorgu bitmediyse
    YENİSİ BAŞLAMAZ (N eşzamanlı yoklama → tek sorgu; ortak havuz tükenmez). `sinir_sn` içinde sonuç yoksa DÜRÜST yanıt: dbReady
    BİLİNMİYOR (`None` → JSON null) + "yanıt vermiyor" nedeni; eski / bayat sonuç döndürülmez.
    ⚠️ `False` DEĞİL: launcher güncellemeden sonra sağlığa TEK istek atar (3 sn) ve `dbReady == false`'ta güncellemeyi GERİ ALIR
    (`launcher/app/src/main.rs` · `backend::db_hazir_mi`); yavaş ama sağlam ilk açılış "bozuk" sayılırdı. `null` = bilinmiyor → normal onay
    (eski backend kuralıyla aynı); arayüz bandı yalnız `=== false`'ta çıkar. Sınır launcher'ın 3 sn'sinin altında."""
    global _saglik_db_ucusta
    # `is_ready` metni (disk kritik …) istek dilinde üretilsin: yeni iş parçacığı bağlamı MİRAS ALMAZ → dil taşınır; tek-uçuş anahtarı dili
    # içerir (farklı dilde istekler birbirinin metnini almaz; aynı dilde N eşzamanlı yoklama hâlâ TEK sorgu).
    dil = ceviri.etkin_dil()
    try:
        anahtar = (str(_api._app_data_dir()), dil)
    except Exception:
        anahtar = None
    with _saglik_db_kilit:
        onceki = _saglik_db_ucusta
        f = onceki[1] if onceki and onceki[0] == anahtar else None
        if f is None or f.done():
            f = concurrent.futures.Future()

            def _is(gelecek=f, dil=dil):
                ceviri.istek_dili_var.set(dil)
                try:
                    gelecek.set_result(_saglik_db_durumu(_api))
                except BaseException:
                    gelecek.set_result((None, False, ""))

            threading.Thread(target=_is, daemon=True, name="pemf-saglik-db").start()
            _saglik_db_ucusta = (anahtar, f)
    try:
        return await asyncio.wait_for(asyncio.shield(asyncio.wrap_future(f)), timeout=sinir_sn)
    except Exception:
        return None, None, ceviri.t("sistem.hata.dbYanitsizAyrinti", onek=_db_yanitsiz())


async def _veri_koku_agda_dongu_disi(_api, sinir_sn: float = 2.0):
    """E2-3.10: `_veri_koku_agda`yı kendi daemon iş parçacığında koşar; önceki sorgu bitmediyse YENİSİNİ BAŞLATMAZ, onu bekler.
    `sinir_sn` içinde sonuç yoksa None (sorgu arka planda sürer, sonraki yoklama onu yeniden kullanır)."""
    global _veri_agda_ucusta
    try:
        from pemf_backend.common import path_utils as _pu

        anahtar = (
            str(_api._app_data_dir()),
            id(_pu._surucu_turu),
        )  # üretimde sabit; testte kök/sorgu değişince yeni uçuş
    except Exception:
        anahtar = None
    with _veri_agda_kilit:
        onceki = _veri_agda_ucusta
        f = onceki[1] if onceki and onceki[0] == anahtar else None
        if f is None or f.done():
            f = concurrent.futures.Future()

            def _is(gelecek=f):
                try:
                    gelecek.set_result(_veri_koku_agda(_api))
                except BaseException:
                    gelecek.set_result(None)

            threading.Thread(target=_is, daemon=True, name="pemf-veri-koku-ag").start()
            _veri_agda_ucusta = (anahtar, f)
    try:
        return await asyncio.wait_for(asyncio.shield(asyncio.wrap_future(f)), timeout=sinir_sn)
    except Exception:
        return None


def _veri_koku_agda(_api):
    """Y118: veri kökü ağ paylaşımında mı (bilinemezse None — arayüz susar)."""
    try:
        from pemf_backend.common.path_utils import veri_koku_ag_paylasiminda_mi

        return bool(veri_koku_ag_paylasiminda_mi(_api._app_data_dir()))
    except Exception:
        return None


def _estop_mandali_durumu() -> dict:
    from pemf_backend.device import estop_latch

    return estop_latch.durum()


def _firmware_guncelleme_durumu() -> dict | None:
    """D1.116: `firmware_manager.durum()` anlık görüntüsü; okunamazsa None (sağlık ucu ASLA düşmez)."""
    try:
        from pemf_backend.update import firmware_manager

        return firmware_manager.durum()
    except Exception:
        return None


def _sensor_kaydi_durumu() -> dict | None:
    """2-F incelemesi §10 #7 (D5): sensör telemetri kaydının sağlığı (`sensor_recorder.durum()`; YOL YOK). Kaydedici henüz kurulmadıysa
    YARATILMAZ (kurucu veri kökünü `mkdir` eder — sağlık ucunda disk G/Ç'si yok, A-8/A-9). Okunamazsa None (sağlık ucu düşmez).
    Kapı: backend/server/tests/test_sensor_record_error_visible_half_line_apart_D5E7.py"""
    try:
        from pemf_backend.device import sensor_recorder as _sk

        k = _sk._kaydedici
        if k is None:
            return {"acik": _sk._acik_mi(), "hata": False, "sonHata": None, "yazilan": 0, "atilan": 0}
        d = k.durum()
        return {
            "acik": d["acik"],
            "hata": d["hata"],
            "sonHata": d["son_hata"],
            "yazilan": d["yazilan"],
            "atilan": d["atilan"],
        }
    except Exception:
        logger.debug("sensor kaydi durumu okunamadi", exc_info=True)
        return None


@router.get("/favicon.ico")
async def favicon():
    # Tek kaynak ikon (pemf_heart_emf_icon.ico) — dev + frozen fallback'li servis.
    import sys
    from pathlib import Path

    from pemf_backend.common.path_utils import kaynak_kokunu_bul

    bases = [kaynak_kokunu_bul(__file__)]
    if getattr(sys, "frozen", False):
        bases += [Path(getattr(sys, "_MEIPASS", ".")), Path(sys.executable).resolve().parent]
    for base in bases:
        ico = base / "assets" / "brand" / "icons" / "pemf_heart_emf_icon.ico"
        try:
            if ico.exists():
                return Response(content=ico.read_bytes(), media_type="image/x-icon")
        except Exception:
            pass
    return Response(status_code=204)


@router.get("/api/discovery")
async def discovery_info(request: Request):
    """Otomatik keşf endpoint'i. Telefon uygulaması bu endpoint'i sorgular."""
    from pemf_backend.api import api_server as _api
    from pemf_backend.network.auto_discovery import _get_local_ip, get_api_port
    from pemf_backend.network.tunnel_manager import get_tunnel_url

    # DENETIM P3: bu uc auth-MUAF (kesif icin) ve tunnelUrl'yi KOSULSUZ veriyordu → K1 ile _local'e kapatildi. SHP-18 (b): eşleşmemiş
    # LAN istemcisi de cihazın INTERNET adresini almaz — yalnız cihazın kendi ekranı (telefon tünel adresini buluttan alır).
    return {
        "service": "PEMF-Vet",
        "version": _api._APP_VERSION,
        "localIp": _get_local_ip(),
        "port": get_api_port(),  # ⚠️ GERÇEK port (denetim 2026-08-17); env yoksa 8000
        "tunnelUrl": (
            (get_tunnel_url() or None) if _cihaz_ekrani(request) else None
        ),  # SHP-18 (b): yalnız cihaz ekranı
        "capabilities": ["rest", "websocket", "mqtt", "ai", "database"],
    }


#: SHP-9 (a1): KPI "tamamlanmayan" sayımının DIŞINDA kalan durumlar (küçük harf) — tamamlanan ve AÇIK (sürüyor) seans. Geri kalan HER
#: durum (iptal, durdurma, hata, kesinti, acil durdurma, donanım reddi …) tamamlanmayandır; yazıcının `SEANS_DURUMU_*` sabitleri buraya GİRMEZ.
KPI_TAMAMLANMAYAN_DISI = ("completed", "active")


@router.get("/api/kpi/summary")
def get_kpi_summary(request: Request = None):
    """KPI Özeti — DB'den seans istatistikleri.

    SG.G1 (2026-10-14): istek `X-PEMF-Profil` bildiriyorsa yalnız o profilin seansları sayılır (`database/profil.seans_profili`);
    bildirmeyen eski istemci bugünkü gibi tüm seansları görür. Bobin kullanımı da aynı seans kümesiyle süzülür."""
    from pemf_backend.api import api_server as _api
    from pemf_backend.database.profile import istek_profili, sqlite_islevleri
    from pemf_backend.database.thdb_session import ORTALAMA_SURE_SQL, ortalama_dakika

    _p = istek_profili(request) if request is not None else None  # doğrudan çağrı (iç okuyucu / test): süzgeç YOK
    _ks, _kp = ("pemf_seans_profil(profil, treatment_mode) = ?", (_p,)) if _p else ("1 = 1", ())

    result = {
        "totalSessions": 0,
        "completedSessions": 0,
        "stoppedSessions": 0,
        "avgDurationMin": 0.0,
        "coilUsage": {str(i): 0 for i in range(1, 9)},
        "modeDistribution": {},
        "last7Days": [],
    }
    try:
        # P2 audit 2026-06-28: Eskiden duz sqlite3.connect ile DB okunuyordu; SQLCipher sifreli iken
        # (PEMF_ENCRYPT_AT_REST=1) acilamiyor → 'except: pass' yutuyor → KPI SESSIZCE BOS. SQLCipher-
        # farkindali _get_treatment_db()._get_connection() kullan.
        # Audit 2026-07-01: Eskiden son 200 satir RAM'e cekilip Python'da toplaniyordu →
        # 200+ seansli klinikte "Toplam Seans" 200'de takiliyor, oran/grafik yaniltici oluyordu.
        # Simdi tum agregasyon SQL'de (LIMIT yok) → dogru toplam/oran; ayni SQLCipher baglantisi.
        db = _api._get_treatment_db()
        if db is None:
            return result
        from datetime import timedelta

        with db._get_connection() as conn:
            if _p:
                sqlite_islevleri(conn)
            cur = conn.cursor()

            cur.execute(f"SELECT COUNT(*) FROM treatment_sessions WHERE {_ks}", _kp)
            total = int(cur.fetchone()[0] or 0)

            cur.execute(
                "SELECT COUNT(*) FROM treatment_sessions WHERE LOWER(COALESCE(session_status,'')) = 'completed' "
                f"AND {_ks}",
                _kp,
            )
            completed = int(cur.fetchone()[0] or 0)

            # ⚠️ ACİL DURDURMA da "durdurulan" sayılır (kampanya bulgusu S09, 2026-08-14).
            # SHP-9 (a1): elle sayılmış durum listesi (stopped / error / interrupted / EMERGENCY_STOPPED / %abort%) `cancelled`
            # ("İptal Edildi") ve HARDWARE_REJECTED'i KAÇIRIYORDU → 27 seansın 1'i hiçbir yerde yoktu. Tamamlanmayan = tamamlanan ve AÇIK
            # (sürüyor) DIŞINDAKİ her durum: toplam = tamamlanan + tamamlanmayan + açık; yazıcıya yeni durum eklenince KPI kaçırmaz.
            cur.execute(
                "SELECT COUNT(*) FROM treatment_sessions "
                f"WHERE LOWER(COALESCE(session_status,'')) NOT IN ({','.join('?' * len(KPI_TAMAMLANMAYAN_DISI))}) "
                f"AND {_ks}",
                (*KPI_TAMAMLANMAYAN_DISI, *_kp),
            )
            stopped = int(cur.fetchone()[0] or 0)

            cur.execute(
                f"SELECT {ORTALAMA_SURE_SQL} FROM treatment_sessions WHERE duration_minutes IS NOT NULL AND {_ks}",
                _kp,
            )
            avg_dur = ortalama_dakika(cur.fetchone()[0])

            modes = {}
            for _r in cur.execute(
                f"SELECT COALESCE(treatment_mode,'Manuel') AS m, COUNT(*) FROM treatment_sessions WHERE {_ks} GROUP BY m",
                _kp,
            ).fetchall():
                modes[str(_r[0] or "Manuel")] = int(_r[1] or 0)

            # Son 7 TAKVIM gunu (bugun dahil geriye 7); bos gunler 0 ile doldurulur.
            # Eskiden yalniz seans OLAN gunler donuyordu → ardisik olmayan tarihler bitisik
            # cizilip "son 7 gun trendi" gibi yaniltiyordu.
            now_local = datetime.now()
            since = (now_local - timedelta(days=6)).strftime("%Y-%m-%d")
            day_counts = {}
            for _r in cur.execute(
                "SELECT substr(session_date,1,10) AS d, COUNT(*) FROM treatment_sessions "
                f"WHERE substr(session_date,1,10) >= ? AND {_ks} GROUP BY d",
                (since, *_kp),
            ).fetchall():
                if _r[0]:
                    day_counts[str(_r[0])] = int(_r[1] or 0)
            # En yeni gun once (FE .reverse() ile eskiden yeniye cizer) — eski sozlesme korunur.
            last7 = [
                {
                    "date": (now_local - timedelta(days=_i)).strftime("%Y-%m-%d"),
                    "count": day_counts.get((now_local - timedelta(days=_i)).strftime("%Y-%m-%d"), 0),
                }
                for _i in range(0, 7)
            ]

            # coilUsage: bobin-bazli kosum sayisi (ayni SQLCipher-farkindali baglanti)
            try:
                # SG.G1: profil yoksa sorgu BİREBİR eskisi (seanssız koşular dahil); profilde yalnız o profilin seanslarının koşuları.
                _kq = (
                    "SELECT coil_id, COUNT(*) FROM session_coil_runs WHERE session_id IN "
                    f"(SELECT id FROM treatment_sessions WHERE {_ks}) GROUP BY coil_id"
                    if _p
                    else "SELECT coil_id, COUNT(*) FROM session_coil_runs GROUP BY coil_id"
                )
                for _row in cur.execute(_kq, _kp).fetchall():
                    _cid = int(_row[0]) if _row[0] is not None else 0
                    if 1 <= _cid <= 8:
                        result["coilUsage"][str(_cid)] = int(_row[1] or 0)
            except Exception:
                pass  # session_coil_runs yok/bos → coilUsage 0 kalir

        result.update(
            {
                "totalSessions": total,
                "completedSessions": completed,
                "stoppedSessions": stopped,
                "avgDurationMin": avg_dur,
                "modeDistribution": modes,
                "last7Days": last7,
            }
        )
    except Exception:
        logging.getLogger(__name__).exception("KPI ozeti hesaplanamadi")  # P2: sessiz yutma yerine logla
    return result


@router.post("/api/client/error")
async def log_client_error(request: Request):
    """F-7: Frontend ErrorBoundary crash raporu (fire-and-forget). client_errors.jsonl'e ekler;
    boyut-sınırlı. Hata olsa da 200 döner (istemci akışını bozmaz). Not: stack kod-yolu içerir,
    hasta PII genelde bulunmaz; dosya app_data'da (ACL-bağlamlı) yerel kalır."""
    import json as _json

    try:
        body = await request.json()
    except Exception:
        body = {}
    body = body or {}
    try:
        from pemf_backend.api import api_server as _api

        app_data = _api._app_data_dir()
        app_data.mkdir(parents=True, exist_ok=True)
        rec = {
            "ts": datetime.now().isoformat(timespec="seconds"),
            "message": str(body.get("message") or "")[:500],
            "stack": str(body.get("stack") or "")[:2000],
            "route": str(body.get("route") or "")[:80],
        }
        log_path = app_data / "client_errors.jsonl"
        # Audit P2: sinirsiz append → dolu-disk → SQLCipher tedavi DB'si yazamaz (LAN'da auth+rate-limit
        # muaf, ErrorBoundary flood mumkun). ~2MB'ta tek-dosya rotasyon (.jsonl + .1 = ~4MB tavan).
        try:
            if log_path.exists() and log_path.stat().st_size > 2_000_000:
                bak = app_data / "client_errors.jsonl.1"
                if bak.exists():
                    bak.unlink()
                log_path.rename(bak)
        except Exception:
            try:
                log_path.write_text("", encoding="utf-8")
            except Exception:
                pass
        with open(log_path, "a", encoding="utf-8") as f:
            f.write(_json.dumps(rec, ensure_ascii=False) + "\n")
    except Exception:
        logging.getLogger("system_router").exception("client error log yazılamadı")
    return {"status": "ok"}


# ══════════════════════════════════════════════════════════════════════════════════════════
# FELAKET KURTARMA GÖRÜNÜRLÜĞÜ (2026-08-09 denetimi, ENGEL'in ikinci yarısı)
#
# `maintenance/backup_recovery.py` 150-bitlik bir kurtarma kodu üretir ve anahtarları o koda bağlı bir
# zarfla yedeklerin yanına yazar. Kod ise `<veri-dizini>\KURTARMA-KODU.txt` dosyasına yazılıp
# YALNIZCA LOG'a bir uyarı düşüyordu. Veteriner log okumaz.
#
# SONUÇ: kod, şifreli veritabanıyla AYNI diskte duruyor. Disk ölürse ikisi de gider ve off-site
# yedekler — zarf orada olsa bile — SONSUZA DEK açılamaz. Yani kurtarma mekanizması, operatör
# kodu makine dışına kopyalamadıkça HİÇBİR ŞEY korumuyordu; operatöre ise varlığı hiç söylenmiyordu.
#
# ⚠️ KOD, DURUM UCUNDAN DÖNMEZ. Kod tüm hasta verisinin ana anahtarıdır; `/api/health` gibi
# LAN'dan/tünelden erişilebilen bir yere sızarsa at-rest şifreleme anlamsızlaşır. Kodun kendisi
# YALNIZ loopback'ten (cihazın kendi ekranı) okunur — `desktop-session` ile aynı gerekçe.
_KURTARMA_ONAY_ANAHTARI = "recovery_code_acknowledged_at"
# ⚠️ D2.13 (B-3.39): onay KODA bağlıdır. Onay anındaki `KURTARMA-KODU.txt` içeriğinin parmak izi saklanır; kod değişip dosya yeniden
# yazılınca parmak izi tutmaz → onay YENİ kodu onaylamış SAYILMAZ, uyarı bandı geri gelir (operatör kasadaki eski kodla kalmaz).
# Parmak izi DOSYA İÇERİĞİNİN tek yönlü özetidir (16 hex); kodun kendisi saklanmaz/döndürülmez. Parmak izi olmayan eski onaylar
# (bu sürümden önce verilmiş) mevcut koda verilmiş sayılır — güncellemede herkes yeniden uyarılmasın.
_KURTARMA_ONAY_IZI_ANAHTARI = "recovery_code_acknowledged_fp"


def _kod_dosyasi_izi(kod_dosyasi) -> str:
    """`KURTARMA-KODU.txt`deki KODUN parmak izi (yoksa / okunamazsa ""). ⚠️ E2-1.9: eskiden dosya METNİNİN özetiydi → yalnız metin
    şablonu değişince (kod AYNI) onay düşüyor, bant geri geliyordu. Kod 150 bit — 16 hex özeti kaba kuvvetle açılamaz."""
    import hashlib
    import re

    try:
        metin = kod_dosyasi.read_text(encoding="utf-8")
    except Exception:
        return ""
    m = re.search(r"[A-Z2-7]{5}(?:-[A-Z2-7]{5}){5}", metin)
    govde = ("kod:" + m.group(0)).encode("ascii") if m else metin.encode("utf-8")
    return hashlib.sha256(govde).hexdigest()[:16]


_KOD_DESENI = r"[A-Z2-7]{5}(?:-[A-Z2-7]{5}){5}"


def _kod_metinden(metin: str) -> str | None:
    """`KURTARMA-KODU.txt` metnindeki kod (biçimli: 6 × 5 karakter) — yoksa None."""
    import re

    m = re.search(_KOD_DESENI, metin or "")
    return m.group(0) if m else None


def _kurtarma_kodu_oku() -> str | None:
    """Bu cihazın `KURTARMA-KODU.txt`indeki kod (dosya yok / okunamıyor → None). Kod yalnız DOĞRULAMA / BELGE için okunur."""
    from pathlib import Path

    from pemf_backend.api import api_server as _api
    from pemf_backend.maintenance.backup_recovery import CODE_FILE_NAME

    try:
        return _kod_metinden((Path(_api._app_data_dir()) / CODE_FILE_NAME).read_text(encoding="utf-8"))
    except OSError:
        return None


# ⚠️ GY-B2 (Y337 · istem 61 5b): "Kaydettim" yalnız BEYANDI — kodu hiç kaydetmeden basılabiliyor, bant bir daha çıkmıyordu. Onay artık
# DOĞRULANIR: operatör kaydettiği kodun RASTGELE seçilmiş bir grubunu (5 karakter) yeniden yazar. Soru SUNUCUDA tutulur (istemci grubu
# seçemez) ve her denemede TÜKENİR; kaba kuvvete karşı pencere içinde sınırlı yanlış deneme. Yanlışsa onay YAZILMAZ → bant kalır.
_KURTARMA_GRUP_SAYISI = 6
_KURTARMA_SORU: dict = {}
_KURTARMA_YANLIS: list = []
_KURTARMA_YANLIS_SINIRI = 5
_KURTARMA_YANLIS_PENCERE_SN = 600.0


def _loopback_mu(request: Request) -> bool:
    """SADECE 127.0.0.1/::1. `is_local_request` KULLANILMAZ — o LAN'ı da yerel sayar."""
    from pemf_backend.security.auth import capraz_kokenli_mi, is_loopback_request

    h = request.headers
    via_proxy = bool(h.get("cf-connecting-ip") or h.get("cf-ray") or h.get("x-forwarded-for"))
    # GI3 · GI2-A.1: LAN kökenli sayfa cihazın tarayıcısından loopback'e gelse de kurtarma kodu VERİLMEZ.
    return is_loopback_request(request.client.host if request.client else "", via_proxy) and not capraz_kokenli_mi(h)


def _kurtarma_durumu():
    """(at_rest, kod_dosyasi_var, onay_zamani|None, kod_dosyasi_yolu)."""
    from pathlib import Path

    from pemf_backend.api import api_server as _api
    from pemf_backend.maintenance.backup_recovery import CODE_FILE_NAME

    app_data = Path(_api._app_data_dir())
    kod_dosyasi = app_data / CODE_FILE_NAME
    at_rest = False
    onay = None
    try:
        from pemf_backend.database.treatment_history_db import get_treatment_db

        tdb = get_treatment_db(app_data)
        at_rest = bool(getattr(tdb, "at_rest_encrypted", False))
        onay = tdb._get_system_setting(_KURTARMA_ONAY_ANAHTARI)
        # D2.13: onay bugünkü kod dosyasına verilmemişse (kod değişti) onay YOK sayılır → uyarı geri gelir.
        onay_izi = tdb._get_system_setting(_KURTARMA_ONAY_IZI_ANAHTARI)
        if onay and onay_izi and onay_izi != _kod_dosyasi_izi(kod_dosyasi):
            onay = None
    except Exception:
        logging.getLogger("system_router").debug("kurtarma durumu okunamadi", exc_info=True)
    try:
        kod_var = kod_dosyasi.exists()
    # #22: bu Windows hesabı veri köküne erişemiyor — uç 500 yerine "kod yok / bilinmiyor" (bant çıkmaz)
    except OSError:
        logging.getLogger("system_router").warning("kurtarma kodu dosyasi denetlenemedi (erisim yok?)", exc_info=True)
        kod_var = False
    return at_rest, kod_var, onay, str(kod_dosyasi)


@router.get("/api/system/recovery-status")
async def recovery_status(request: Request):
    """Kurtarma kodu var mı ve operatör makine dışına kopyaladığını ONAYLADI mı?

    Kodun KENDİSİNİ döndürmez (bkz. üstteki not). Arayüz bunu okuyup onaylanana kadar kalıcı
    bir uyarı gösterir — uyarının amacı tam olarak "diskiniz ölürse yedekleriniz açılmaz"
    durumunu operatöre önceden anlatmaktır.
    """
    from pemf_backend.security.auth import enforce_privileged

    enforce_privileged(request)
    # ⚠️ A-8 (2-E incelemesi · Ö.4-Y8): tedavi DB'si okuması ve kod dosyası izi (G/Ç) olay döngüsü DIŞINDA — eskiden asılı veri kökünde
    # döngüyü tutuyordu. Ayrıcalıklı, seyrek yoklanan uç → `to_thread` yeterli. Kapı: backend/server/tests/test_health_and_recovery_state_off_loop_A8_A9.py
    at_rest, kod_var, onay, yol = await asyncio.to_thread(_kurtarma_durumu)
    return {
        "atRestEncrypted": at_rest,
        "codeExists": kod_var,
        "acknowledged": bool(onay),
        "acknowledgedAt": onay,
        # Operatör dosyayı bulup kopyalayabilsin diye YOL verilir; içerik verilmez.
        "codeFilePath": yol,
        # Uyarı gösterilmeli mi: kod VAR ama operatör (bu koda) henüz onay vermedi. ⚠️ D2.60 (B-3.64): şifreleme KAPALIYKEN de —
        # zarf `patient_fernet_key`i taşır (hasta alanları onunla şifreli); kod dosyası yalnız kurtarılacak anahtar varken yazılır.
        "warn": bool(kod_var and not onay),
    }


@router.get("/api/system/recovery-code")
async def recovery_code(request: Request):
    """Kurtarma kodunu göster — YALNIZ LOOPBACK (cihazın kendi ekranı).

    ⚠️ LAN/tünel KESİNLİKLE HAYIR: bu kod tüm hasta verisinin ana anahtarıdır ve zarfla
    birleştiğinde at-rest şifrelemeyi tamamen geçersiz kılar.
    """
    from fastapi import HTTPException

    if not _loopback_mu(request):
        raise HTTPException(status_code=403, detail=ceviri.t("sistem.hata.kurtarmaEkran"))
    from pathlib import Path

    from pemf_backend.api import api_server as _api
    from pemf_backend.maintenance.backup_recovery import CODE_FILE_NAME

    yol = Path(_api._app_data_dir()) / CODE_FILE_NAME
    if not yol.exists():
        # D2.60 (B-3.94): "şifreleme kapalı olabilir" demiyor — dosya, kod üretilmiş ama yazılamamışken ya da operatör kodu dışarı
        # alıp sildikten sonra da yok olabilir (o durumda geri yazılmaz).
        raise HTTPException(
            status_code=404,
            detail=ceviri.t("sistem.hata.kurtarmaDosyaYok"),
        )
    try:
        icerik = yol.read_text(encoding="utf-8")
    except Exception:
        logging.getLogger("system_router").exception("kurtarma kodu okunamadi")
        raise HTTPException(status_code=500, detail=ceviri.t("sistem.hata.kurtarmaOkunamadi"))
    # GY-B1: arayüz kodu KENDİ penceresinde gösterir (bant yalnız gizli klasördeki dosya yolunu veriyordu) + takılı USB bellekler
    # ("USB'ye kaydet" hedefleri). Uç ZATEN yalnız loopback (yukarıdaki kapı).
    from pemf_backend.reports.recovery_sheet import cikarilabilir_suruculer

    return {
        "status": "success",
        "codeFilePath": str(yol),
        "content": icerik,
        "kod": _kod_metinden(icerik),
        "usbSuruculeri": await asyncio.to_thread(cikarilabilir_suruculer),
    }


class _KurtarmaBelge(BaseModel):
    #: "raporlar" (kullanıcının `PEMF Vet\Raporlar` klasörü) ya da `usbSuruculeri`nden bir kök (`E:\`).
    hedef: str


@router.post("/api/system/recovery-code/kaydet")
async def recovery_code_kaydet(payload: _KurtarmaBelge, request: Request):
    """GY-B1: kurtarma kodunu PDF olarak (yalnız kod + talimat; hasta verisi YOK) belge klasörüne ya da takılı USB belleğe yaz —
    YALNIZ LOOPBACK (kod gibi belge de cihazın kendi ekranından). USB hedefi yalnız çıkarılabilir sürücü köklerinden biri olabilir."""
    from pathlib import Path

    from pemf_backend.api import api_server as _api
    from pemf_backend.reports.recovery_sheet import kaydet

    if not _loopback_mu(request):
        raise HTTPException(status_code=403, detail=ceviri.t("sistem.hata.kurtarmaEkran"))
    kod = await asyncio.to_thread(_kurtarma_kodu_oku)
    if not kod:
        raise HTTPException(status_code=404, detail=ceviri.t("sistem.hata.kurtarmaDosyaYok"))
    try:
        yol = await asyncio.to_thread(kaydet, kod, payload.hedef, Path(_api._app_data_dir()))
    except ValueError:
        raise HTTPException(status_code=400, detail=ceviri.t("sistem.hata.kurtarmaUsbYok"))
    except OSError:
        logging.getLogger("system_router").exception("kurtarma kodu belgesi yazilamadi")
        raise HTTPException(status_code=500, detail=ceviri.t("sistem.hata.kurtarmaBelgeYazilamadi"))
    return {"status": "success", "yol": str(yol)}


@router.get("/api/system/recovery-challenge")
async def recovery_challenge(request: Request):
    """GY-B2: "Kaydettim" doğrulaması — kodun RASTGELE bir grubunu sorar (grup sunucuda tutulur; kodun kendisi DÖNMEZ)."""
    import secrets

    from pemf_backend.security.auth import enforce_privileged

    enforce_privileged(request)
    if not await asyncio.to_thread(_kurtarma_kodu_oku):
        raise HTTPException(status_code=404, detail=ceviri.t("sistem.hata.kurtarmaDosyaYok"))
    grup = secrets.randbelow(_KURTARMA_GRUP_SAYISI) + 1
    _KURTARMA_SORU["grup"] = grup
    return {"grup": grup, "grupSayisi": _KURTARMA_GRUP_SAYISI}


class _KurtarmaOnay(BaseModel):
    grup: int
    deger: str


@router.post("/api/system/recovery-ack")
async def recovery_ack(payload: _KurtarmaOnay, request: Request):
    """Operatör kodu makine DIŞINA kopyaladığını onayladı → uyarıyı sustur. GY-B2: onay, sunucunun sorduğu grubun DOĞRU yazılmasına
    bağlıdır (JSON gövde zorunlu — basit çapraz kökenli POST onay veremez)."""
    import re

    from fastapi import HTTPException

    from pemf_backend.security.auth import enforce_privileged

    enforce_privileged(request)
    simdi = time.monotonic()
    _KURTARMA_YANLIS[:] = [z for z in _KURTARMA_YANLIS if simdi - z < _KURTARMA_YANLIS_PENCERE_SN]
    if len(_KURTARMA_YANLIS) >= _KURTARMA_YANLIS_SINIRI:
        raise HTTPException(status_code=429, detail=ceviri.t("sistem.hata.kurtarmaCokDeneme"))
    soru = _KURTARMA_SORU.pop("grup", None)
    kod = await asyncio.to_thread(_kurtarma_kodu_oku)
    if soru is None or payload.grup != soru or not kod:
        raise HTTPException(status_code=409, detail=ceviri.t("sistem.hata.kurtarmaSoruYok"))
    if re.sub(r"[\s-]", "", payload.deger).upper() != kod.split("-")[soru - 1]:
        _KURTARMA_YANLIS.append(simdi)
        raise HTTPException(status_code=400, detail=ceviri.t("sistem.hata.kurtarmaGrupYanlis"))
    from pathlib import Path

    from pemf_backend.api import api_server as _api

    try:
        from pemf_backend.database.treatment_history_db import get_treatment_db

        def _yaz():
            from pemf_backend.maintenance.backup_recovery import CODE_FILE_NAME

            app_data = Path(_api._app_data_dir())
            tdb = get_treatment_db(app_data)
            # D2.13: onay, operatörün GÖRDÜĞÜ kod dosyasına bağlanır (önce iz, sonra zaman — yarım yazımda iz eski onayı bozmasın).
            tdb._set_system_setting(
                _KURTARMA_ONAY_IZI_ANAHTARI,
                _kod_dosyasi_izi(app_data / CODE_FILE_NAME),
                "Onaylanan KURTARMA-KODU.txt iceriginin parmak izi (kod degisirse onay gecersiz)",
            )
            tdb._set_system_setting(
                _KURTARMA_ONAY_ANAHTARI,
                datetime.now().isoformat(timespec="seconds"),
                "Operator kurtarma kodunu makine disina kopyaladigini onayladi",
            )
            # E2-1.10: yedek turu (DB'ye bağlanmadan) "operatör kodu aldı" bilgisini görsün → onaydan sonra silinen dosya geri yazılmaz,
            # onaysız yok olan dosya bir kez daha yazılır. İşaret yazılamazsa onay yine geçerli (yalnız dosya bir kez geri gelebilir).
            try:
                from pemf_backend.maintenance.backup_recovery import ONAY_ISARETI_ADI

                (app_data / ONAY_ISARETI_ADI).write_text(_kod_dosyasi_izi(app_data / CODE_FILE_NAME), encoding="utf-8")
            except Exception:
                logging.getLogger("system_router").warning("kurtarma onay isareti yazilamadi", exc_info=True)

        # C2-4.1 (Ö.4-Y8): DB yazımı olay döngüsünde DEĞİL — tedavi DB'si kilitliyken döngü donup ACİL DURDUR beklemesin.
        await asyncio.to_thread(_yaz)
    except Exception:
        logging.getLogger("system_router").exception("kurtarma onayi yazilamadi")
        raise HTTPException(status_code=500, detail=ceviri.t("sistem.hata.onayKaydedilemedi"))
    return {"status": "success"}


# ══════════════════════════════════════════════════════════════════════════════════════════
# VERİ SAKLAMA / PII MASKELEME AYARI (2026-08-09 denetimi, Tier 1)
#
# Seans kayıtlarındaki hasta/operatör adı ve notlar, süre dolunca `[REDACTED]` ile GERİ DÖNÜŞSÜZ maskelenir — YALNIZ operatör, kaç kaydın
# etkileneceğini görüp onaylarsa (A-09). DS-10 (Y549, sahip): süre SABİT 5 yıl (`thdb_pii.PII_SAKLAMA_GUN`); Kapalı / 1 / 2 yıl seçenekleri
# ve `PEMF_RETAIN_PII_DAYS` ortam değişkeni kalktı. Ayarlar'daki kart yalnız karar beklenirken çıkar (`needsDecision`).


def _pii_ayar_db():
    from pathlib import Path

    from pemf_backend.api import api_server as _api
    from pemf_backend.database.treatment_history_db import get_treatment_db

    return get_treatment_db(Path(_api._app_data_dir()))


@router.get("/api/settings/retention")
async def retention_durumu(request: Request):
    """Saklama süresi + kaç kaydın maskelenmeyi beklediği + onay durumu."""
    from pemf_backend.security.auth import enforce_privileged

    enforce_privileged(request)

    def _oku():
        db = _pii_ayar_db()
        gun = db.PII_SAKLAMA_GUN
        return (
            gun,
            db.pii_onayi_var_mi(gun),
            db.pii_onayi_oku(),
            db.redaksiyon_bekleyen_sayisi(gun),
            db.saat_supheli_mi(),
        )

    try:
        # C2-4.1 (Ö.4-Y8): DB okumaları olay döngüsünde DEĞİL (tedavi DB'si kilitliyken döngü donup ACİL DURDUR beklemesin).
        gun, onayli, onay, bekleyen, saat_supheli = await asyncio.to_thread(_oku)
        anonim = await asyncio.to_thread(_anonimlestirme_durumu)
        # Onay yoksa VE maskelenecek kayıt varsa arayüz sormalı.
        bekleyen = 0 if onayli else bekleyen
        saat_metni = _saat_suphesi_metni(saat_supheli)
        # DS-10: kart yalnız karar beklenirken çıkar. Sayılamayan kayıt (None) da karar bekler; onaylanmış iş beklemez.
        kararsiz = bekleyen != 0 or (not anonim["acknowledged"] and anonim["pending"] != 0)
        return {
            "days": gun,
            "fixed": True,
            "needsDecision": bool(kararsiz or saat_metni),
            "acknowledged": onayli,
            "pending": bekleyen,
            # D2.55 · A-09: onay BU süreye ve kapsama mı verildi? Kayıtlı ama geçersiz onay (başka süreye verilmiş, kapsam değişmiş ya da
            # süresiz eski biçim) → `approvalStale`; arayüz "önceki onay N gün içindi, yeni onay gerekiyor" der.
            "approvedDays": (onay or {}).get("gun"),
            "approvedCount": (onay or {}).get("sayi"),
            "approvalStale": bool(onay) and not onayli,
            # D2.54 · A-06: 5 yıl inaktif hasta anonimleştirmesi — onay yoksa bekleyen sayı gösterilir ve arayüz sorar.
            "anonymization": anonim,
            # F2-1.2 · A-73: onaylanmamış saat şüphesi (neden) — varken anonimleştirme / maskeleme / saklama silmesi KOŞMAZ.
            "clockSuspect": saat_metni,
        }
    except Exception:
        logger.exception("retention durumu okunamadi")
        raise HTTPException(status_code=500, detail=ceviri.t("sistem.hata.ayarOkunamadi"))


# ═══════════════════════════════════════════════════════════════════════════════════════════
# DENETİM İZİ OKUMA (2026-08-09 denetimi, Tier 3)
# Yazılıp hiç bakılmayan bir iz, olmayan izle aynıdır. Bu uç kliniğe "cihazımda ne oldu"
# sorusunun cevabını verir; destek paketine de buradan girer.
# ⚠️ enforce_privileged: iz, kimin ne sildiğini gösterir — LAN'daki rastgele bir cihaz
# okuyamamalı. Kayıt İÇERİĞİ zaten yazılmaz, ama kapsam+kimlik bile hassastır.
# ═══════════════════════════════════════════════════════════════════════════════════════════


@router.get("/api/audit/events")
async def denetim_olaylari(request: Request, limit: int = 200, event_type: str = ""):
    """Son denetim olayları (en yeni önce). Ekleme-only tablodan salt-okuma."""
    from pemf_backend.security.auth import enforce_privileged

    enforce_privileged(request)

    def _oku():
        db = _pii_ayar_db()
        n = max(1, min(int(limit), 1000))
        return {
            "status": "success",
            "total": db.denetim_sayisi(),
            "events": db.denetim_oku(n, (event_type or "").strip()[:64]),
        }

    try:
        # C2-4.1 (Ö.4-Y8): DB okuması olay döngüsünde DEĞİL (tedavi DB'si kilitliyken döngü donup ACİL DURDUR beklemesin).
        return await asyncio.to_thread(_oku)
    except Exception:
        logger.exception("denetim izi okunamadi")
        raise HTTPException(status_code=500, detail=ceviri.t("sistem.hata.denetimOkunamadi"))


@router.post("/api/support/bundle")
async def destek_paketi(request: Request):
    """Tek tuşla PII-maskeli destek paketi (base64 zip).

    ⚠️ Saha teşhisi bugüne kadar "telefonda operatöre ProgramData yolunu tarif etmek"ti; log
    dosyaları 60 MB ve içlerinde hasta adı geçebiliyor — yani "logu yolla" demek kontrolsüz bir
    kişisel veri aktarımı istemekti. Bu uç, cihazdaki GERÇEK hasta/sahip adlarını ve operatör
    e-postalarını (DB'den okuyup) maskeler; sır dosyaları ve veritabanları pakete GİRMEZ.
    Paket bir `OZET.json` taşır: ne alındı, ne atlandı, kaç eşleşme maskelendi.
    """
    import asyncio as _a
    import base64 as _b64
    from pathlib import Path as _Path

    from pemf_backend.security.auth import enforce_privileged

    enforce_privileged(request)
    # F2-2.4 (O-A2.3 kalıbı): kimlik İŞLEMDEN ÖNCE bir kez çözülür (istek kapsamında saklanır — C2-3.3); eskiden başarı izi sonda ilk kez
    # çözüyordu → paket üretilirken "Kilitle" izi SAHİPSİZ bırakıyordu (ölçüldü).
    # Kapı: backend/server/tests/test_support_package_trail_lock_race_authorizer_F2_2_4.py
    from pemf_backend.security.auth import cozumlenmis_operator

    await _a.to_thread(cozumlenmis_operator, request)
    try:
        from pemf_backend.api import api_server as _api
        from pemf_backend.maintenance.support_bundle import dosya_adi, olustur

        veri, ozet = await _a.to_thread(olustur, _Path(_api._app_data_dir()))
    except Exception:
        logger.exception("destek paketi olusturulamadi")
        raise HTTPException(status_code=500, detail=ceviri.t("sistem.hata.destekPaketi"))
    # Paketin üretilmesi de bir dışa-aktarma olayıdır: denetim izine yazılır.
    try:
        from pemf_backend.security import audit_log as _iz

        _iz.kimlikli_yaz(
            request,
            "support.bundle",
            scope="teshis",
            item_count=len(ozet.get("alinan_dosyalar") or []),
            detail={"maskelenen": ozet.get("maskelenen_eslesme")},
        )
    except Exception:
        pass
    return {
        "status": "success",
        "filename": dosya_adi(),
        "data_b64": _b64.b64encode(veri).decode("ascii"),
        "summary": ozet,
    }


def _anonimlestirme_durumu() -> dict:
    """D2.54 · A-06 / A-09: anonimleştirme eşiği, onayın BU eşiğe verilip verilmediği ve bekleyen hasta sayısı (sayılamazsa None —
    arayüz "sayılamadı" der; "0 bekleyen" yalanı yok). Olay döngüsü DIŞINDA çağrılır."""
    from pemf_backend.database.patient_database import get_patient_database
    from pemf_backend.maintenance import kvkk_anonymization as _kv

    db = _pii_ayar_db()
    onay = db.anonim_onayi_oku()
    onayli = bool(onay) and int(onay.get("gun") or 0) == int(_kv.ESIK_GUN)
    try:
        bekleyen = _kv.bekleyen_sayisi(get_patient_database(), _kv.ESIK_GUN)
    except Exception:
        logger.warning("KVKK anonimlestirme bekleyen sayisi okunamadi", exc_info=True)
        bekleyen = None
    return {
        "days": int(_kv.ESIK_GUN),
        "acknowledged": onayli,
        "pending": bekleyen,
        "approvedAt": (onay or {}).get("zaman") if onayli else None,
        "approvedCount": (onay or {}).get("sayi") if onayli else None,
        # S-F2-1.1 (2-F incelemesi · Y123): son anonimleştirme turunun zamanı (UTC) ve sayısı — denetim izinden; tur yoksa None.
        "lastRun": _son_anonim_turu(db),
    }


def _son_anonim_turu(db) -> Optional[dict]:
    try:
        son = db.denetim_oku(1, "kvkk.anonimlestirildi")
    except Exception:
        logger.warning("son anonimlestirme turu okunamadi", exc_info=True)
        return None
    return {"at": son[0].get("ts_utc"), "count": son[0].get("item_count")} if son else None


class _RetentionAyar(BaseModel):
    #: Eski ekranların gönderdiği süre. DS-10: süre SABİT 5 yıl — başka değer 400 (hiçbir şey yazılmaz).
    days: Optional[int] = None
    #: Operatör geri dönüşsüz maskelemeyi anladığını onaylıyor.
    acknowledge: bool = False
    #: D2.55 · A-09: onay ekranının GÖSTERDİĞİ süre — etkin süreden farklıysa onay yazılmaz (409; bayat ekrandan onay yok).
    acknowledge_days: Optional[int] = None
    #: D2.54 · A-06: operatör 5 yıl inaktif hastaların geri dönüşsüz anonimleştirmesini onaylıyor (o anki bekleyen sayıyla kayda geçer).
    anonymize_acknowledge: bool = False
    #: S-F2-1.1 (2-F incelemesi · Y123 · A-06): operatör anonimleştirme onayını GERİ ALIYOR (sonraki turlar yeni hastaya dokunmaz).
    anonymize_revoke: bool = False
    #: F2-1.2 · A-73: operatör cihaz saatinin DOĞRU olduğunu onaylıyor (saat şüphesi kalkar, geri dönüşsüz saklama adımları sürer).
    clock_confirm: bool = False


@router.post(
    "/api/settings/retention",
    dependencies=[Depends(module_gate.access_required(permission="record.delete", deferred=True))],
)
async def retention_ayarla(payload: _RetentionAyar, request: Request):
    """Geri dönüşsüz maskelemeyi / anonimleştirmeyi onayla, anonimleştirme onayını geri al ya da cihaz saatini doğrula.

    ⚠️ Operatör "anladım" demeden hiçbir kayıt maskelenmez (bkz. apply_data_retention_policy). DS-10: süre SABİT 5 yıl, değiştirilemez.
    """
    from pemf_backend.security.auth import enforce_privileged

    enforce_privileged(request)
    if payload.anonymize_acknowledge and payload.anonymize_revoke:
        raise HTTPException(status_code=400, detail=ceviri.t("sistem.hata.anonimGeriAlma"))
    if (
        payload.acknowledge or payload.anonymize_acknowledge
    ):  # Y839: geri dönüşsüz maskeleme = kayıt silme; geri alma ve saat onayı serbest
        await module_gate.check_async(request)
    from pemf_backend.database.thdb_pii import PiiKarisimi

    gun = PiiKarisimi.PII_SAKLAMA_GUN
    if payload.days is not None and payload.days != gun:
        raise HTTPException(status_code=400, detail=ceviri.t("sistem.hata.saklamaSabit"))
    try:
        # D2.55 (Ö.4-Y8): onay yazımları da olay döngüsü DIŞINDA — eskiden döngüde senkron yazılıyordu (D2.54 yalnız
        # anonimleştirme onayını taşımıştı); tedavi DB'si kilitliyken döngü donup ACİL DURDUR bekliyordu.
        db = await asyncio.to_thread(_pii_ayar_db)
        from pemf_backend.security import audit_log as _iz

        def _pii_yaz():
            """⚠️ D2.55 · A-09: onay SÜREYE + kapsama + etkilenecek kayıt SAYISINA bağlı yazılır. `acknowledge_days` (ekranın gösterdiği
            süre) sabit süreden farklıysa HİÇBİR ŞEY yazılmaz → 409: operatör görmediği kapsamı onaylamış olmasın (ör. 1 yıl gösteren
            eski ekran)."""
            from pemf_backend.security.auth import cozumlenmis_operator

            # ⚠️ F2-1.6 (2-F incelemesi · A-09): `acknowledge_days` ZORUNLU. Eskiden alan gönderilmezse denetim atlanıyor, ekran 365/1 seans
            # gösterirken 30/3 seans onaylanıp maskeleniyordu (ölçüldü).
            if payload.acknowledge_days is None:
                return {"gun_yok": True}
            if int(payload.acknowledge_days) != gun:
                return {"cakisma": True}
            # D2.58 (B-3.90): etkilenecek kayıt sayısı okunamıyorsa HİÇBİR ŞEY yazılmaz (A-09: sayı gösterilmeden onay yok).
            sayi = db.redaksiyon_bekleyen_sayisi(gun)
            if sayi is None:
                return {"sayilamadi": True}
            db.pii_onayla(gun=gun, sayi=sayi, kim=cozumlenmis_operator(request))
            return {"onay_sayi": sayi}

        s = await asyncio.to_thread(_pii_yaz) if payload.acknowledge else {}
        if s.get("gun_yok"):
            raise HTTPException(
                status_code=409,
                detail=ceviri.t("sistem.hata.onaySaklamaSuresi"),
            )
        if s.get("cakisma"):
            raise HTTPException(
                status_code=409,
                detail=ceviri.t("sistem.hata.saklamaDegisti", gun=gun),
            )
        if s.get("sayilamadi"):
            raise HTTPException(
                status_code=503,
                detail=ceviri.t("sistem.hata.maskelenecekOkunamadi"),
            )
        if payload.acknowledge:
            logger.warning(
                "KVKK: operatör geri dönüşsüz PII maskelemesini ONAYLADI (%d gün, %d kayıt).", gun, s["onay_sayi"]
            )
            # ⚠️ Bu onay, geri dönüşsüz maskelemenin ANAHTARIDIR. Kimin ve ne zaman verdiği
            # kayıtlı olmazsa, aylar sonra ortaya çıkan [REDACTED] kayıtların sorumlusu
            # bulunamaz — ve klinik haklı olarak "ben onaylamadım" der.
            _iz.kimlikli_yaz(
                request,
                "retention.onay",
                scope="pii",
                item_count=s["onay_sayi"],
                outcome="onaylandi",
                detail={"gun": gun},
            )
        if payload.anonymize_acknowledge:
            # ⚠️ D2.54 · A-06 / A-09: onay ESİĞE ve o anki bekleyen SAYIYA bağlı yazılır (eşik değişirse geçersiz); kim, ne zaman, kaç
            # hasta — denetim izinde. DB işleri olay döngüsü DIŞINDA (Ö.4-Y8).
            def _anonim_onayla():
                from pemf_backend.database.patient_database import get_patient_database
                from pemf_backend.maintenance import kvkk_anonymization as _kv
                from pemf_backend.security.auth import cozumlenmis_operator

                sayi = _kv.bekleyen_sayisi(get_patient_database(), _kv.ESIK_GUN)
                db.anonim_onayi_yaz(gun=_kv.ESIK_GUN, sayi=sayi, kim=cozumlenmis_operator(request))
                return int(_kv.ESIK_GUN), sayi

            esik, sayi = await asyncio.to_thread(_anonim_onayla)
            logger.warning("KVKK: operator 5 yil inaktif hasta anonimlestirmesini ONAYLADI (%d hasta bekliyor).", sayi)
            _iz.kimlikli_yaz(
                request,
                "retention.anonim_onay",
                scope="kvkk",
                item_count=sayi,
                outcome="onaylandi",
                detail={"gun": esik},
            )
        if payload.anonymize_revoke:
            onceki_onay = await asyncio.to_thread(db.anonim_onayi_iptal)
            logger.warning(
                "KVKK: operator 5 yil inaktif hasta anonimlestirme onayini GERI ALDI (onceki: %s).", onceki_onay
            )
            _iz.kimlikli_yaz(
                request,
                "retention.anonim_onay_iptal",
                scope="kvkk",
                outcome="geri_alindi",
                detail={"onceki": onceki_onay},
            )
        if payload.clock_confirm:
            onceki_suphe = await asyncio.to_thread(db.saat_supheli_mi)
            await asyncio.to_thread(db.saat_onayla)
            _iz.kimlikli_yaz(
                request, "retention.saat_onay", scope="a73", outcome="onaylandi", detail={"suphe": onceki_suphe}
            )
        return {"status": "success"}
    except HTTPException:
        raise
    except Exception:
        logger.exception("retention ayarlanamadi")
        raise HTTPException(status_code=500, detail=ceviri.t("sistem.hata.ayarKaydedilemedi"))


@router.get("/api/jeton/bakiye")
async def jeton_bakiye(request: Request):
    """Kullanıcının kalan jeton hakkı — arayüzdeki rozet bunu okur.

    ⚠️ NEDEN `ai_router`DA DEĞİL: o router'ın bağımlılıklarında `jeton_gate` var ve
    `_islem_turu` tanımadığı yolu "goruntu" (1 jeton) sınıfına düşürür → **bakiyeyi
    sormak jeton yakardı**. Sistem router'ı kapısızdır.

    ⚠️ Sözleşme `jeton.bakiye_ozeti` içinde: bayrak kapalıyken `etkin:false` (rozet
    çizilmez), okunamazsa `bilinmiyor:true` (arayüz "—" gösterir). Hiçbir koşulda
    UYDURMA bir sayı dönmez — "0 jeton" yazmak, sınırsız çalışan bir klinikte hakkı
    bitmiş gibi görünmek demektir.
    """
    from pemf_backend.security.token import bakiye_ozeti

    return await asyncio.to_thread(bakiye_ozeti, request)
