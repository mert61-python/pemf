from __future__ import annotations

import argparse
import logging
import os
import signal
import sys
import threading
import time
from logging.handlers import RotatingFileHandler
from pathlib import Path

# ── KAMERA AÇILIŞI (KD madde 0 · sahip bildirimi 2026-11-10) — HER ÜÇÜNCÜ TARAF İÇE AKTARMADAN ÖNCE ─────────────────────────
# "Kameraları tara" istemcide zaman aşımına düşüyordu, Canlı Kamera / Fotoğraf Çek 30–40 sn. ÖLÇÜLDÜ (bu makine, OpenCV 4.11 =
# paketteki, MSMF, kabin kamerası Pusat "FHD Camera" VID_1BCF&PID_28C4 — KD-1 düzeltmesi: ilk raporda "dahili" yazılmıştı):
# donanım dönüşümleri AÇIKKEN `VideoCapture` açılışı 7,8–9,1 sn + çözünürlük isteği 15–24 sn
# (tarama 25 sn, Fotoğraf Çek 23,6 sn); değişken "0" iken açılış 0,27 sn + istek ~0 sn. cv2 İÇE AKTARILDIKTAN SONRA kurmak ETKİSİZ
# (ölçüldü: 7,8 + 23,9 sn) → yalnız burada, giriş noktasında. `setdefault`: kullanıcının / kurulumun açık değeri EZİLMEZ.
# Kapı: backend/server/tests/test_KD_camera_open_MSMF_entry_point.py
os.environ.setdefault("OPENCV_VIDEOIO_MSMF_ENABLE_HW_TRANSFORMS", "0")

# ── IMPORT KOKU (2026-09-19 F-E · C8 2026-12-27) ──────────────────────────────
# Iki yol gerekir: `backend/server/src` (`pemf_backend` paketi) ve `backend/ai/src` (`pemf_ai` paketi; C9'a dek depo koku).
# ⚠️ SABIT DERINLIK KULLANILMADI (parents[2] gibi): bu depoda tam o varsayim
#    2026-09-18'de kod korumasini SESSIZCE kirdi. Kok, isaret dosyalariyla aranir;
#    donmus EXE'de `_MEIPASS` doner (bkz. pemf_backend.common.path_utils.kaynak_kokunu_bul).
# ⚠️ HER SEYDEN ONCE: asagidaki `pemf_backend.security.encrypted_import` ve `pemf_ai` buna bagli.
# C8: giriş dosyası paketin İÇİNDE. Betik olarak koşulunca paketi taşıyan `src` yola girer; paketin KENDİ klasörü (Python onu sys.path[0] yapar)
# yoldan çıkar — yoksa `config` / `ai` / `common` üst düzey ad gibi görünür ve üçüncü taraf modülü gölgeler. Donmuş EXE bu kola girmez.
if not getattr(sys, "frozen", False):
    _PAKET_DIZINI = Path(__file__).resolve().parent
    sys.path[:] = [_y for _y in sys.path if not _y or Path(_y).resolve() != _PAKET_DIZINI]
    if str(_PAKET_DIZINI.parent) not in sys.path:
        sys.path.insert(0, str(_PAKET_DIZINI.parent))

from pemf_backend.common.path_utils import ai_paket_koku  # noqa: E402

_AI_PAKET_KOKU = ai_paket_koku()
if _AI_PAKET_KOKU not in sys.path:
    sys.path.insert(0, _AI_PAKET_KOKU)


# ŞİFRELİ KAYNAK YÜKLEYİCİ (2026-08-06) — pemf_ai gibi `.pyenc`'e çevrilmiş modüller
# import edilebilsin diye HER ŞEYDEN ÖNCE kurulur (ilk AI importundan önce olmalı).
# Şifresiz build'de sessizce devre dışı kalır → geliştirme/test akışı ETKİLENMEZ.
try:
    from pemf_backend.security.encrypted_import import install as _install_enc_loader

    _install_enc_loader()
except Exception:  # yükleyici yoksa/başarısızsa uygulama normal (şifresiz) açılmaya devam eder
    pass

# ÇALIŞMA-ANI PİP YASAĞI (denetim 2026-08-28 #10) — ultralytics'ten ÖNCE olmalı: AUTOINSTALL
# bayrağı ultralytics import anında okunur. Ürün kendi EXE'sini `-m pip install` ile alt-süreç
# olarak başlatıyordu; paketlenmiş tıbbi cihaz yazılımı bağımlılıklarını çalışırken değiştirmez.
try:
    from pemf_backend.common.runtime_guards import pip_kurulumunu_yasakla as _pip_yasakla

    _pip_yasakla()
except Exception:  # kapı kurulamazsa uygulama açılmaya devam eder (davranış eskisi gibi)
    pass

# DIŞARIYA KULLANIM VERİSİ YOK (18K K3 · D3.13) — yine ultralytics / albumentations'tan ÖNCE: ultralytics içe aktarılırken DNS sorgular,
# açılışta Sentry kurar, her analizde Google Analytics'e olay yollar; albumentations pypi.org'a sürüm sorar. Yardımcı yoksa değerler
# doğrudan yazılır (gizlilik kilidi sessizce düşmesin).
try:
    from pemf_backend.common.runtime_guards import dis_ag_cagrilarini_kapat as _dis_ag_kapat

    _dis_ag_kapat()
except Exception:
    os.environ["YOLO_OFFLINE"] = "true"
    os.environ["NO_ALBUMENTATIONS_UPDATE"] = "1"

import uvicorn

from pemf_backend.common.path_utils import get_app_data_directory, initialize_database
from pemf_backend.device.hardware_controller import HardwareController
from pemf_backend.event_bus import get_event_bus
from pemf_backend.headless_core import HeadlessCore

# anon publishable anahtar, FE deviceRegistry.ts'dekiyle AYNI; backend registry'ye
# yazabilsin diye. service_role DEĞİL (sadece publishable/anon yetkisi).
_DEFAULT_SUPABASE_URL = "https://wmsxonunkphjeregpvuj.supabase.co"
_DEFAULT_SUPABASE_ANON_KEY = "sb_publishable_D2SaRML_PIhRtr3kqlXxaw_1cS75GKT"


class _JsonLogFormatter(logging.Formatter):
    """Yapısal (JSON) log satırı (audit B-5.2): PEMF_LOG_JSON=1 iken. Log toplama/sorgulama
    (Loki/ELK/CloudWatch) düz-metin regex yerine alan-bazlı çalışsın. Harici bağımlılık yok."""

    def format(self, record: logging.LogRecord) -> str:
        import json as _json

        from pemf_backend.api.request_context import get_request_id

        doc = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S"),
            "level": record.levelname,
            "logger": record.name,
            "rid": get_request_id(),
            "msg": record.getMessage(),
        }
        if record.exc_info:
            doc["exc"] = self.formatException(record.exc_info)
        return _json.dumps(doc, ensure_ascii=False)


#: Y41 (sahip, 2026-10-01): yığın izinin (ve `stack_info`'nun) HER satırı bu önekle yazılır. İzin son satırı
#: istisna METNİNİ taşır; metne gömülü satır sonu (`RuntimeError("a\n2026-… CRITICAL …")`) günlükte zaman
#: damgasıyla başlayan SAHTE bir kayıt satırı gibi görünüyordu. Önekle iz okunur kalır, sahte satır üretemez.
#: Mesaj satırının CR/LF nötrlemesinin (`formatMessage`, 5589d4a) tamamlayıcısıdır.
_IZ_ONEKI = "  | "


#: `str.splitlines()`'ın satır SAYDIĞI, LF DIŞINDAKİ ayırıcılar → görünür kaçış. 1-B bağımsız inceleme (i1/B4):
#: yalnız CR/LF nötrleniyordu; VT, FF, FS/GS/RS, NEL, U+2028/U+2029 gömülü metin `splitlines()` tabanlı okuyucularda
#: (Python araçları, bazı editörler) zaman damgalı SAHTE kayıt satırı üretiyordu.
_LF_DISI_AYIRICILAR = {
    ord(c): ("\\r" if c == "\r" else f"\\x{ord(c):02x}" if ord(c) < 0x100 else f"\\u{ord(c):04x}")
    for c in "\r\x0b\x0c\x1c\x1d\x1e\x85  "
}


def _satir_notrle(metin: str) -> str:
    """Tek satır kalması gereken metinde TÜM satır ayırıcılarını (LF dahil) görünür kaçışa çevirir."""
    return metin.translate(_LF_DISI_AYIRICILAR).replace("\n", "\\n")


def _iz_onekle(metin: str) -> str:
    """Çok satırlı izi önekli satırlara çevirir; LF dışı ayırıcılar görünür kaçışa döner (satır kesmesin)."""
    return "\n".join(_IZ_ONEKI + s for s in metin.translate(_LF_DISI_AYIRICILAR).split("\n"))


def _iz_onekli_mi(metin: str) -> bool:
    return metin.translate(_LF_DISI_AYIRICILAR) == metin and all(s.startswith(_IZ_ONEKI) for s in metin.split("\n"))


class _PlainLogFormatter(logging.Formatter):
    """Düz-metin (insan-okur, varsayılan) log + request-correlation-id (O-2). `rid` artık yalnız
    JSON-log'da değil, varsayılan formatta da her satıra [rid] olarak eklenir → 7/24 saha-cihazında
    normal-yol izlenebilirliği (istek başına id log+header'da eşleşir). İstek-dışı (arka-plan) → '-'."""

    def format(self, record: logging.LogRecord) -> str:
        if not hasattr(record, "rid"):
            try:
                from pemf_backend.api.request_context import get_request_id

                record.rid = get_request_id() or "-"
            except Exception:
                record.rid = "-"
        # Y41: logging izi kayıtta (`record.exc_text`) ÖNBELLEĞE alır — aynı kaydı önce başka bir handler'ın
        # düz biçimleyicisi işlediyse iz öneksiz gelir; burada öneklenir.
        if record.exc_text and not _iz_onekli_mi(record.exc_text):
            record.exc_text = _iz_onekle(record.exc_text)
        return super().format(record)

    def formatException(self, ei) -> str:
        return _iz_onekle(super().formatException(ei))

    def formatStack(self, stack_info: str) -> str:
        return _iz_onekle(super().formatStack(stack_info))

    def formatMessage(self, record: logging.LogRecord) -> str:
        # Audit P2: mesajdaki CR/LF'yi nötralize et — güvenilmez girdi (ör. anonim-broker MQTT topic'i
        # on_message except'inde loglanınca) kalıcı denetim-loguna SAHTE SATIR ekleyip kayıt-forgery
        # yapabilirdi. ⚠️ Bağımsız inceleme (r4, 2026-10-01): nötrleme eskiden getMessage() ÖNCESİNDE
        # yalnız `record.msg`'ye ve *str* argümanlara uygulanıyordu; istisna NESNESİ argümanda
        # (`"…: %s", e`) nötrlenmeden geçiyordu. Artık BİRLEŞMİŞ mesaja (argüman türünden bağımsız)
        # uygulanır. Traceback (exc_text) etkilenmez — `format()` onu bu adımdan SONRA ekler.
        # 1-B inceleme (i1/B4): CR/LF ile birlikte `splitlines()`'ın saydığı TÜM ayırıcılar (bkz. `_satir_notrle`).
        m = record.message
        n = _satir_notrle(m)
        if n != m:
            record.message = n
        return super().formatMessage(record)


def _configure_logging(app_data_dir: Path, level: str) -> None:
    # Windows consoles and NSSM-redirected pipes default to the legacy ANSI
    # codepage (e.g. cp1254 on Turkish Windows), which raises UnicodeEncodeError
    # on log lines containing ✓ / → / Türkçe characters and spams the log with
    # "Logging error" tracebacks. Force UTF-8 so the 24/7 service logs cleanly.
    for _stream in (sys.stdout, sys.stderr):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

    log_dir = Path(os.environ.get("PEMF_LOG_DIR", app_data_dir / "logs"))
    log_level = getattr(logging, level.upper(), logging.INFO)

    # PEMF_LOG_JSON=1 → yapısal JSON log (toplama/sorgulama); aksi düz-metin (varsayılan, insan-okur).
    if os.environ.get("PEMF_LOG_JSON") == "1":
        formatter: logging.Formatter = _JsonLogFormatter()
    else:
        formatter = _PlainLogFormatter(
            "%(asctime)s %(levelname)s [%(name)s] [%(rid)s] %(message)s",
            datefmt="%Y-%m-%d %H:%M:%S",
        )

    def _dosya_handler(dizin: Path) -> RotatingFileHandler:
        dizin.mkdir(parents=True, exist_ok=True)
        return RotatingFileHandler(
            dizin / "backend_service.log",
            maxBytes=10 * 1024 * 1024,
            backupCount=5,
            encoding="utf-8",
        )

    # ⚠️ D2.45 (B-3.51): günlük dizini oluşturulamaz/açılamazsa (veri kökü başka bir Windows hesabına kilitli, disk
    # salt-okur) süreç BURADA — crash handler kurulmadan, hiçbir günlüğe yazmadan — ölüyordu (ikinci hesabın backend'i
    # hiç açılmıyor, sebep yok; ölçüldü). Artık kullanıcının geçici dizinine düşülür, neden ilk ERROR satırıdır ve
    # açılış sürer (DB açılamazsa DB'siz kısıtlı kip — Y9). Yedek de açılamazsa özgün hata yükselir.
    # Kapı: backend/server/tests/test_key_path_fail_closed_Decision6_D245.py.
    yedege_dusus = None
    try:
        file_handler = _dosya_handler(log_dir)
    except OSError as e:
        import tempfile

        yedek_dir = Path(tempfile.gettempdir()) / "PEMF_GUI" / "logs"
        try:
            file_handler = _dosya_handler(yedek_dir)
        except OSError:
            raise e from None
        yedege_dusus = (log_dir, e, yedek_dir)
    file_handler.setFormatter(formatter)

    # stdout StreamHandler'ı YALNIZ gerçek interaktif konsolda ekle. Frozen/headless serviste
    # (launcher CREATE_NO_WINDOW ya da NSSM stdout'u DRENAJSIZ pipe'a bağlar) stdout'a yazmak,
    # pipe buffer'ı dolunca `sys.stdout.flush()`'ı SÜRESİZ BLOKE eder → thread Python logging kilidini
    # tutarak asılır → o kilidi bekleyen TÜM AI model yüklemeleri + STM + telemetri DEADLOCK olur
    # (py-spy ile doğrulandı). RotatingFileHandler zaten her şeyi yakalar. (Launcher tarafı da backend
    # stdout'unu NUL'e yönlendirir → bu ikinci/derinlemesine savunma.)
    handlers = [file_handler]
    try:
        _interactive = bool(sys.stdout is not None and sys.stdout.isatty())
    except Exception:
        _interactive = False
    if _interactive and not getattr(sys, "frozen", False):
        stream_handler = logging.StreamHandler(sys.stdout)
        stream_handler.setFormatter(formatter)
        handlers.append(stream_handler)

    logging.basicConfig(level=log_level, handlers=handlers, force=True)
    if yedege_dusus is not None:
        _asil, _hata, _yedek = yedege_dusus
        logging.getLogger("backend_service").error(
            "GUNLUK DIZINI YAZILAMADI (%s: %s — %s) — gunluk gecici dizine yaziliyor: %s. Veri koku bu Windows "
            "hesabina kapali ya da salt-okur olabilir (cok hesapli kurulum?); acilis suruyor.",
            type(_hata).__name__,
            _hata,
            _asil,
            _yedek,
        )


def publish_bind_host(host: str) -> str:
    """GERÇEKTEN bağlanılan host'u PEMF_API_HOST'a yaz (tek gerçek kaynak).

    DENETIM P0 (proxy-auth): `backend/server/src/pemf_backend/security/auth._loopback_only_bind()` yerel/uzak kararını
    bağlanılan host'a göre verir ama bunu env'den okur. `--host` CLI'da verilebildiğinden
    (ör. `backend/server/scripts/install_backend_service.ps1` "--host 0.0.0.0" sabitler) env ile GERÇEK
    ayrışabiliyordu → güvenlik kararı yanlış girdiyle alınırdı. Ayrı fonksiyon: `main()`
    tüm servisi ayağa kaldırdığı için testten çağrılamaz; bu sözleşme tek başına sınanabilir.
    """
    os.environ["PEMF_API_HOST"] = str(host)
    return os.environ["PEMF_API_HOST"]


def publish_bind_port(port: int) -> int:
    """GERÇEKTEN dinlenen portu `PEMF_API_PORT`a yaz (`publish_bind_host`un kardeşi).

    ⚠️ DENETİM 2026-08-17: keşif kanalları (mDNS, `/api/discovery`, bulut cihaz-kaydı) portu
    `8000` olarak SABİT yayınlıyordu, oysa gerçek port dinamik (launcher `find_free_port` ile
    boş port arıyor; `infra/deploy/staging.env` 8010 veriyor). 8000 meşgulken telefon YANLIŞ porta
    bağlanıyordu. Aynı gerekçe `publish_bind_host`taki gibi: `--port` CLI'da verilebildiği için
    env ile GERÇEK ayrışabilir; tek gerçek kaynak burada yazılır."""
    os.environ["PEMF_API_PORT"] = str(int(port))
    return int(port)


def apply_discovery_choice(args: argparse.Namespace) -> None:
    """DS-23: `--no-headless-services` ağ keşfini de kapatır — lifespan'ın mDNS ilanı bu bayrağa bakmıyordu."""
    from pemf_backend.network.auto_discovery import set_announcements_enabled

    set_announcements_enabled(not args.no_headless_services)


_VARSAYILAN_PORT = 8000


def ortam_portu() -> tuple[int, str | None]:
    """`--port` VERİLMEDİĞİNDE `PEMF_API_PORT` → (port, uyarı metni | None).

    ⚠️ 1-A açık madde 6 · D1.14 (B-2.17) sınıfı: port eskiden `build_arg_parser()` İÇİNDE korumasız
    `int(os.environ.get("PEMF_API_PORT", "8000"))` ile okunuyordu — bozuk değer (`80O0`, `sekizbin`) parser
    KURULURKEN `ValueError` atıyor, launcher `--port` ile başlatsa bile (`launcher/core/src/backend.rs`)
    backend — dolayısıyla ACİL DURDUR ucu — HİÇ açılmıyordu. Artık env yalnız `--port` yoksa okunur; bozuk ya da
    aralık dışı değer → 8000 ve bayrağın ADIYLA uyarı (günlüğe yazılır)."""
    ham = os.environ.get("PEMF_API_PORT")
    if ham is None:
        return _VARSAYILAN_PORT, None
    try:
        port = int(ham)
    except (TypeError, ValueError):
        port = None
    if port is not None and 1 <= port <= 65535:
        return port, None
    return _VARSAYILAN_PORT, (
        f"PEMF_API_PORT={ham!r} gecersiz (1-65535 arasi tamsayi bekleniyor) -> varsayilan {_VARSAYILAN_PORT} kullaniliyor"
    )


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="PEMF headless backend service")
    parser.add_argument("--host", default=os.environ.get("PEMF_API_HOST", "0.0.0.0"))
    # Port ortamdan parser KURULURKEN okunmaz (bkz. `ortam_portu`); None → main() korumalı okur.
    parser.add_argument("--port", type=int, default=None)
    parser.add_argument("--log-level", default=os.environ.get("PEMF_LOG_LEVEL", "INFO"))
    parser.add_argument(
        "--no-headless-services",
        action="store_true",
        help="Do not start Mosquitto/network/UDP discovery support services or announce over mDNS.",
    )
    parser.add_argument(
        "--no-mosquitto-ensure",
        action="store_true",
        help="Monitor Mosquitto but do not try to start the broker automatically.",
    )
    return parser


def _safe_stop_outputs(api_server_module) -> None:
    """Best-effort safe output shutdown used during service stop."""
    logger = logging.getLogger("backend_service")
    try:
        if api_server_module.state.hardware:
            api_server_module.state.hardware.stop_all_coils()
            # STM STOP yalnız async _hw_send_queue'ye konuyor; sender thread core.quit() ile
            # join edilmeden ÖNCE seri porta yazdığından emin ol — kuyruk boşalana kadar kısa
            # süre bekle (audit #21). Aksi halde STOP gönderilmeden süreç kapanıp bobinler
            # firmware süre-watchdog'u dolana kadar çalışmaya devam edebilir.
            import time as _t

            _q = getattr(getattr(api_server_module.state, "core", None), "_hw_send_queue", None)
            if _q is not None:
                # D1.75 (B-1.29): bütçe MONOTONİK saatle — duvar saati (NTP/DST/elle) geri giderse `time.time` ile
                # ölçülen 1,5 sn'lik bütçe saniyelerce uzuyordu (ölçüldü 6,53 sn) → servis durdurma zaman aşımı aşılır.
                _deadline = _t.monotonic() + _STM_FLUSH_BUDGET_S
                while not _q.empty() and _t.monotonic() < _deadline:
                    _t.sleep(0.05)
    except Exception:
        logger.exception("STM safe stop failed")

    try:
        import threading
        import time

        from pemf_backend.device.live_state import ESP_COIL_IDS as _ESP_COIL_IDS

        # Audit P3: ESP STOP'larını PARALEL gönder + sıkı süre-bütçesi. Eskiden 6 publish SIRAYLA
        # (broker yavaşken ~14s worst-case) SCM/NSSM stop-timeout'unu aşıp süreç kill → ESP STOP almadan
        # bobinler firmware süre-watchdog'una kadar açık kalabiliyordu. emergency_stop zaten paralel.
        def _stop_esp(coil_id):
            command_id = f"service_stop_{coil_id}_{int(time.time() * 1000)}"
            payload = {
                "command": "stop",
                "command_id": command_id,
                "emergency": True,
                "source": "backend_service_shutdown",
                "timestamp": time.time(),
            }
            api_server_module._mqtt_publish(f"pemf/coil/{coil_id}/control", payload)
            api_server_module._mqtt_publish(f"pemf/esp32_{coil_id}/command", payload)

        # DENETIM P3: eskiden `with ThreadPoolExecutor(...) as _ex:` kullaniliyordu. Context
        # manager cikisi shutdown(wait=True) cagirir → `_cf.wait(timeout=3.0)` dolsa BILE blok
        # devam eder; ayrica concurrent.futures bir atexit kancasiyla is thread'lerini join eder.
        # Sonuc: "toplam ~3 sn butce" HIC uygulanmiyordu; broker erisilemezken kapanis
        # 3 bobin x ~2 sn x 2 publish kadar uzayip Windows SCM stop-timeout'unu asabiliyordu
        # (servis "durduruldu" sayilmadan oldurulur → kapanis mutabakati yarim kalir).
        # DAEMON thread + join(timeout): butce GERCEKTEN uygulanir, kalanlar surec bitince duser.
        _threads = [
            # ⚠️ FAZ 4 (2026-09-10): kapsam ELLE `range(6, 9)` yaziliydi. Bobin 6-7 STM'e
            # tasindiginda burasi hala MQTT'ye STOP basiyordu (dinleyen yok → bos yayin)
            # ve gercek ESP kapsami ile AYRISMIS bir ikinci kaynak olusturuyordu.
            # Tek kaynak: pemf_backend.device.live_state.ESP_COIL_IDS. Kapi: test_coil_topology.py
            threading.Thread(target=_stop_esp, args=(c,), daemon=True, name=f"shutdown-estop-{c}")
            for c in sorted(_ESP_COIL_IDS)
        ]
        for _t in _threads:
            _t.start()
        _deadline = time.monotonic() + _ESP_STOP_BUDGET_S  # ESP durdurma bütçesi
        for _t in _threads:
            _t.join(timeout=max(0.0, _deadline - time.monotonic()))
        if any(_t.is_alive() for _t in _threads):
            logger.warning(
                "Kapanis ESP STOP butcesi (3 sn) doldu — kalan publish'ler birakildi "
                "(bobinler firmware olu-adam devresiyle de durur)."
            )
    except Exception:
        logger.exception("MQTT safe stop failed")


def _install_crash_handler(app_data_dir: Path) -> None:
    """Yakalanmamış istisnaları (ana thread + worker thread'ler) AYRI bir crash.log'a + ana
    log'a CRITICAL yaz → saha cihazında çökme/güvenlik olayı görünür olsun (audit #24: merkezi
    telemetri yok). En azından adanmış, kolay-bulunur bir çökme kaydı + (varsa) cloud outbox'a not."""
    import threading as _th

    logger = logging.getLogger("backend_service")
    crash_log = Path(os.environ.get("PEMF_LOG_DIR", app_data_dir / "logs")) / "crash.log"

    def _record(exc_type, exc_value, exc_tb, where: str) -> None:
        try:
            import datetime as _dt
            import traceback as _tb

            crash_log.parent.mkdir(parents=True, exist_ok=True)
            with open(crash_log, "a", encoding="utf-8") as f:
                f.write(f"\n===== CRASH [{where}] {_dt.datetime.now().isoformat()} =====\n")
                _tb.print_exception(exc_type, exc_value, exc_tb, file=f)
        except Exception:
            pass
        logger.critical("YAKALANMAMIS ISTISNA (%s): %s", where, exc_value, exc_info=(exc_type, exc_value, exc_tb))

    def _sys_hook(exc_type, exc_value, exc_tb):
        if not issubclass(exc_type, KeyboardInterrupt):
            _record(exc_type, exc_value, exc_tb, "main")
        sys.__excepthook__(exc_type, exc_value, exc_tb)

    def _thread_hook(args):
        _record(args.exc_type, args.exc_value, args.exc_traceback, f"thread:{getattr(args.thread, 'name', '?')}")

    sys.excepthook = _sys_hook
    try:
        _th.excepthook = _thread_hook  # Python 3.8+
    except Exception:
        pass


def _harden_secret_file_acls(app_data_dir: Path, logger: logging.Logger) -> None:
    """Var olan sır/anahtar dosyalarının NTFS ACL'sini SYSTEM + Administrators + süreç hesabına kilitle (audit B-1.2; D2.79).
    Yeni yazımlar zaten kilitli üretiliyor; bu geçiş, ÖNCEDEN kurulmuş cihazlardaki (ACL'siz yazılmış)
    mevcut dosyaları da kapatır. Best-effort — hata servisi durdurmaz."""
    try:
        from pemf_backend.security.file_acl import lock_down_file
    except Exception:
        return
    candidates = []
    try:
        from pemf_backend.security.secrets_manager import secrets_path

        candidates.append(secrets_path())
    except Exception:
        pass
    try:
        from pemf_backend.security.auth import _token_file

        candidates.append(_token_file())
    except Exception:
        pass
    for name in (".sqlcipher_key", ".pemf_key_v2", ".pemf_key", "api_token.txt", "pemf_secrets.json"):
        candidates.append(app_data_dir / name)
    # op-doğrulama #8: mevcut *.plain.bak (migration düz-metin PII yedeği) dosyalarını da kilitle —
    # halihazırda dağıtılmış cihazlarda oluşturmada ACL yoktu → startup'ta geriye-dönük SYSTEM+Admin kilit.
    # ⚠️ `.plain.bak` AYRI LISTEDE: bunlar `keep_current_user=True` ile kilitlenir.
    # Varsayilan (False) Administrators SID'ini suzulen YUKSELTILMEMIS backend'i KENDI yedeginden
    # disari atiyordu; yarim-goc toparlamasi `[Errno 13]` ile dusup klinik gecmisini BOS
    # gosteriyordu (urunde OLCULDU 2026-09-13). `file_acl.lock_down_file` docstring'i bu sinifi
    # "DENETIM P3 — sahada yasandi" diye zaten kaydetmisti; ayni kor nokta burada tekrar etti.
    # Korunan sey KAYBOLMUYOR: Users / Authenticated Users her iki kipte de ERISEMEZ.
    # ⚠️ D2.47 (A-08): desen `*.plain.bak*` — kenara alınmış `*.plain.bak.<zaman>` kopyaları da aynı tam düz-metin PII'yi
    # taşır ve SİLİNMEZ (korumaya alınır); eskiden yalnız `*.plain.bak` kilitleniyor, onlar korumasız kalıyordu.
    plain_yedekler = []
    try:
        plain_yedekler = list(app_data_dir.glob("*.plain.bak*"))
    except Exception:
        pass
    # ⚠️ D2.79 (B-3.13 ikinci yarı): sır dosyaları da artık `keep_current_user=True` ile kilitlenir. Varsayılan (False) yükseltilmemiş
    # (launcher) backend'i KENDİ `pemf_secrets.json`undan dışarı atıyordu: sonraki açılışta okuma `PermissionError` → (D2.80 öncesi)
    # sağlam dosya "BOZUK" sayılıyordu. Bu değişiklik D-3.1 ile AYNI commit'te: kullanıcı ADIYLA (`getpass`) verilseydi LocalSystem'de
    # icacls 1332 ile düşer ve hep-ya-hiç yüzünden kilit TAMAMEN kalkardı; `file_acl` artık sürecin SID'ini verir (LocalSystem'de
    # S-1-5-18 = SYSTEM, yani servis kipinde sonuç yine yalnız SYSTEM + Administrators). Users / Authenticated Users yine DIŞARIDA.
    seen: set[str] = set()
    locked = 0
    basarisiz = 0
    for c in candidates + plain_yedekler:
        try:
            key = str(c).lower()
            if key in seen:
                continue
            seen.add(key)
            if lock_down_file(c, keep_current_user=True):
                locked += 1
            elif os.path.exists(str(c)):
                # ⚠️ E2-1.2 (2-E incelemesi): `lock_down_file` her hatayı YUTUP False döner (icacls hata kodu / zaman aşımı /
                # D2.79 "SID okunamadı") — aşağıdaki `except` bu yüzden ölü daldı. VAR olan dosyada False = kilit UYGULANAMADI.
                basarisiz += 1
        except Exception:
            # ⚠️ 2026-09-20 triyaji: burasi `pass` idi. Sayac dusuyordu ama ISTISNA ile
            # "zaten kilitli/atlandi" AYIRT EDILEMIYORDU — sir dosyasi korumasiz kalsa
            # bile ozet log yalnizca daha kucuk bir sayi basiyordu. Akis degismez.
            basarisiz += 1
            logger.warning("Sir dosyasi ACL kilidi uygulanamadi: %s", c, exc_info=True)
    if basarisiz:
        logger.error(
            "%d sir dosyasinin ACL kilidi UYGULANAMADI — bu dosyalar makinedeki diger "
            "kullanicilara okunabilir olabilir. YAPILACAK: backend'i bir kez yonetici "
            "olarak calistirin ya da dosyalari elle kisitlayin.",
            basarisiz,
        )
    if locked:
        logger.info("Sır dosyası ACL kilidi uygulandı: %d dosya (SYSTEM + Administrators + süreç hesabı).", locked)


def _veri_koku_ag_uyarisi(app_data_dir: Path, logger: logging.Logger) -> bool:
    """⚠️ Y118 (sahip kararı): veri klasörü AĞ PAYLAŞIMINDAYSA (UNC / eşlenmiş ağ sürücüsü) açılışta UYARI — SQLite'ın dosya kilitleri
    orada güvenilir değil. Desteklenmeyen kip; veri kökü değiştirilmez, açılış DURMAZ (ACİL DURDUR yolu etkilenmez). Arayüz aynı
    bilgiyi `/api/health` `veriKokuAgda` alanından gösterir. True = uyarıldı."""
    try:
        from pemf_backend.common.path_utils import veri_koku_ag_paylasiminda_mi

        if veri_koku_ag_paylasiminda_mi(app_data_dir):
            logger.warning(
                "Veri klasörü ağ paylaşımında (%s); SQLite bu kipte güvenilir değil — yerel diske taşıyın (PEMF_DATA_DIR).",
                app_data_dir,
            )
            return True
    except Exception:
        logger.debug("veri koku konum denetimi yapilamadi", exc_info=True)
    return False


def _lan_erisim_gecisi(logger: logging.Logger) -> None:
    """LE1 (istem 68 · sahip Y329): sahada LAN'a eşleştirmesiz dağıtılmış genel cihaz anahtarını BİR KEZ yeniler — eski kopyalar
    (güncellemeden önce klinik ağına girmiş her cihazda) LAN'dan da tünelden de geçmez; telefonlar bir kez eşleştirilir. Operatörün
    ortamla verdiği `PEMF_API_TOKEN` ve sunucu profili atlanır (`pemf_backend.security.pairing.genel_anahtari_bir_kez_yenile`). Best-effort:
    hata servisi DURDURMAZ, bir sonraki açılışta yeniden denenir. ACİL DURDUR / STOP bu anahtara bağlı DEĞİL."""
    try:
        from pemf_backend.security import pairing as eslesme

        logger.info("LAN erişim geçişi (Y329): genel anahtar %s", eslesme.genel_anahtari_bir_kez_yenile())
    except Exception:
        logger.exception("LAN erişim geçişi yapılamadı (bir sonraki açılışta yeniden denenecek)")


def _log_pairing_info(logger: logging.Logger) -> None:
    """Eşleştirme kodu + cihaz kimliğini GÖRÜNÜR logla → operatör LattePanda konsolunda
    okuyup mobil uygulamaya girebilsin (TEMASSIZ/QR'sız eşleştirme)."""
    try:
        from pemf_backend.common.path_utils import get_pairing_code, get_unique_device_id

        # Audit P3: eşleştirme kodu auth-bearer SIR (kod→/api/auth/exchange→token) → kalıcı log dosyasına
        # DÜZ yazma. Maskele; tam kodu operatör /api/system/info (local-gate) veya cihaz ekranından alır.
        _pc = get_pairing_code() or ""
        _pc_masked = (_pc[:1] + "*****") if len(_pc) >= 6 else "******"
        logger.info("=" * 60)
        logger.info(
            "EŞLEŞTİRME KODU: %s (tam kod: /api/system/info veya cihaz ekranı — güvenlik) | Cihaz Kimliği: %s",
            _pc_masked,
            get_unique_device_id(),
        )
        logger.info("=" * 60)
    except Exception:
        logger.exception("Eşleştirme kodu loglanamadı (non-fatal).")


def _initialize_database_safe(logger: logging.Logger) -> None:
    """Şemayı hazırla; başarısız olsa bile servis runtime DB açılışıyla devam etsin."""
    try:
        initialize_database()
    except Exception:
        logger.exception("Database initialization failed; continuing with runtime DB open.")


def _wire_api_server(core: HeadlessCore):
    """api_server modülünü HeadlessCore + HardwareController ile bağla ve modülü döndür."""
    from pemf_backend.api import api_server

    api_server.state.core = core
    api_server.state.hardware = HardwareController(core)
    # ⚠️ Y46 (sahip): ACİL DURDUR mandalı diskten — yeniden başlatmada "Sıfırla"ya basılana kadar kurulu kalır. API
    # START kabul etmeden ÖNCE yüklenir. Hata açılışı düşürmez (mandal bellekte; dosya okunamazsa KURULU sayılır).
    try:
        from pemf_backend.device import estop_latch

        estop_latch.kalicilik_kur(Path(core.app_data_dir) / "estop_mandali.json")
    except Exception:
        logging.getLogger(__name__).exception("ACIL DURDUR mandal kaliciligi kurulamadi")
    api_server._register_event_bus_handlers()
    _kacirilan_stm_durumunu_oku(core, api_server)
    return api_server


def _kacirilan_stm_durumunu_oku(core: HeadlessCore, api_server) -> None:
    """GK6 YENİ-C11: kart, olay dinleyicileri kaydolmadan bağlandıysa `hardware.stm.connected` ve `hardware.stm.uyum` kaçmıştır → çekirdeğin
    O ANKİ durumu bir kez okunur. Uyumlu kartta ilk `STM_OK` durumu düzeltiyordu; uyumsuz kart onu hiç göndermez, ekran "cihaz bulunamadı" diyordu.

    Uyum, çekirdeğin durum kilidi ALTINDA yazılır (karar da orada verilir): araya giren yeni karar eskisiyle ezilemez. Yalnız GÖRÜNÜRLÜK —
    STOP / ACİL DURDUR'a dokunmaz; hata açılışı düşürmez."""
    kilit = getattr(core, "_stm_state_lock", None)
    if kilit is None:
        return
    try:
        api_server._stm_cevrimici_iyilestir()
        from pemf_backend.device import live_state
        from pemf_backend.device.stm32_id import operator_metni

        with kilit:
            veri = {
                "uyumlu": getattr(core, "stm_uyumlu", None),
                "kod": getattr(core, "stm_uyum_kodu", None),
                "sebep": getattr(core, "stm_uyumsuzluk_sebebi", ""),
                "surum": getattr(core, "stm_uyum_surum", ""),
            }
            if any(v not in (None, "") for v in veri.values()):
                live_state.stm_uyum_yaz({**veri, "mesaj": operator_metni(veri["kod"], dil="tr")})
    except Exception:
        logging.getLogger(__name__).exception("Acilista kacirilan STM durumu okunamadi")


def _start_startup_reconcile(api_server, logger: logging.Logger) -> None:
    """Çökme-kurtarma mutabakatı (audit #15): önceki süreç seans ortasında çöktüyse ESP bobinleri
    firmware kendi süresince çalışmaya devam edebilir (STM keep-alive durduğundan STM kendi
    duration'ı bitince durur). Yeni süreç TEMİZ başlasın diye broker/STM hazır olunca bir kez
    TÜM bobinlere STOP gönder. Eşzamanlı kilit yalnız in-memory olduğundan bu, crash sonrası
    orphan/ghost donanım durumunu temizler."""

    def _reconcile() -> None:
        try:
            import time as _t

            from pemf_backend.device import live_state as _ls

            _t.sleep(3.0)  # broker + STM bağlantısının oturması için
            # ⚠️ D1.75 (B-1.28): "aktif seans yok" KARARI ile STM STOP'u AYNI kritik bölgede. Eskiden karar kilit altında
            # verilip kilit BIRAKILIYOR, `stop_all_coils` SONRA çağrılıyordu → aradaki anda başlayan seansın bobinleri
            # durduruluyordu (seans "sürüyor" görünür, tel STOP). `stop_all_coils` yalnız kuyruğa koyar — beklemez.
            with api_server._session_lock:
                if api_server._active_session.get("is_active"):
                    logger.info("Başlangıç mutabakatı atlandı: bu arada aktif seans başlatılmış.")
                    return
                if api_server.state.hardware:
                    api_server.state.hardware.stop_all_coils()
            # ⚠️ 1-C inceleme i6-F-1: kimlik SÜREÇ BAŞINA benzersiz (ms eki; ≤ S3 sınırı 35 kr). SABİT
            # `startup_reconcile_{bobin}` iken 8266 tekrar önbelleği (8 girdilik halka, yalnız ESP açılışında sıfırlanır)
            # önceki sürecin AYNI kimlikli STOP'unu hatırlıyor ve bu STOP'u UYGULAMADAN yalnız ACK(true) dönüyordu —
            # önceki süreç seans ortasında öldüyse bobin enerjili kalırdı (araya ≤7 komut girdiyse; ölçüldü).
            # D1.75 (B-1.28): kapsam TEK KAYNAKTAN (topoloji; elle `range(1, 9)` değil). Yayın saniyeler sürebilir →
            # oturum kilidi altında YAPILMAZ (E-stop ve seans başlatma o kilidi bekler); her bobinden hemen önce bakılır:
            # o arada başlamış seansın KENDİ bobinine STOP gitmez (bobin seansındır), seans dışı bobinlere gider.
            for _cid in _ls.mqtt_mutabakat_bobinleri():
                with api_server._session_lock:
                    _s = api_server._active_session
                    # coil_ids yoksa seans tüm bobinlerin sayılır (E-stop'la aynı varsayılan).
                    _seansin = bool(_s.get("is_active")) and _cid in (_s.get("coil_ids") or list(range(1, 9)))
                if _seansin:
                    logger.info("Başlangıç mutabakatı: bobin %s yeni seansın — STOP gönderilmedi.", _cid)
                    continue
                api_server._mqtt_publish(
                    f"pemf/coil/{_cid}/control",
                    {"command": "stop", "command_id": f"startup_reconcile_{_cid}_{int(_t.time() * 1000)}"},
                )
            logger.info("Başlangıç donanım mutabakatı: tüm bobinlere STOP (orphan/ghost temizliği).")
        except Exception:
            logger.warning("Başlangıç mutabakatı başarısız (non-fatal).", exc_info=True)

    import threading

    threading.Thread(target=_reconcile, daemon=True, name="startup-reconcile").start()


def _resolve_supabase_credentials() -> tuple[str, str]:
    """Supabase URL + anon anahtarını çözümle: SecretsManager → env → pemf_backend.config → gömülü
    varsayılan (TEK-DOSYA: pemf_secrets.json embedded; varsayılan anon key dahil)."""
    try:
        from pemf_backend.security.secrets_manager import get_secret

        sb_url = get_secret("supabase_url")
        sb_key = get_secret("supabase_anon_key")
    except Exception as e:
        # ⚠️ D2.45 (B-3.51): sessiz yutuluyordu — sır dosyası okunamazken (bozuk / başka Windows hesabına kilitli veri
        # kökü) ortam/varsayılana düşüş görünmüyordu. Değer YAZILMAZ, yalnız neden.
        logging.getLogger(__name__).warning(
            "Supabase kimligi SecretsManager'dan okunamadi (%s: %s) — ortam/yapilandirma/gomulu varsayilana dusuldu.",
            type(e).__name__,
            e,
        )
        sb_url = os.environ.get("SUPABASE_URL", "")
        sb_key = os.environ.get("SUPABASE_KEY", "")
    if not (sb_url and sb_key):
        try:
            from pemf_backend.config import get_config

            cfg = get_config()
            sb_url = sb_url or cfg.get("supabase_url", _DEFAULT_SUPABASE_URL)
            sb_key = sb_key or cfg.get("supabase_key", "") or _DEFAULT_SUPABASE_ANON_KEY
        except Exception:
            sb_url = sb_url or _DEFAULT_SUPABASE_URL
            sb_key = sb_key or _DEFAULT_SUPABASE_ANON_KEY
    return sb_url, sb_key


def _start_cloud_sync(logger: logging.Logger) -> None:
    """Cloud sync + device registry (offline-first + TEMASSIZ uzaktan erişim). Headless servis,
    güncel tunnel URL'sini/IP'sini Supabase 'devices' tablosuna yazar; mobil uygulama farklı
    ağdayken device_id ile QR'sız bağlanabilir."""
    try:
        from pemf_backend.network.sync_worker import init_cloud_sync

        sb_url, sb_key = _resolve_supabase_credentials()
        init_cloud_sync(supabase_url=sb_url, supabase_key=sb_key)
        logger.info("Cloud sync + device registry started.")
    except Exception:
        logger.exception("Cloud sync init failed (non-fatal).")


def _start_db_maintenance(core: HeadlessCore, logger: logging.Logger) -> None:
    """DB bakım/retention/PII-redaction/backup/disk-check (Qt'siz). Eskiden yalnız legacy GUI'de
    çalışıyordu → headless üretimde KVKK/GDPR retention + yedek HİÇ çalışmıyordu."""
    try:
        from pemf_backend.maintenance.headless_db_maintenance import start_headless_db_maintenance

        start_headless_db_maintenance(getattr(core, "app_data_dir", None))
        logger.info("Headless DB maintenance started.")
    except Exception:
        logger.exception("DB maintenance init failed (non-fatal).")


def _force_auth_for_tunnel(logger: logging.Logger) -> None:
    """GÜVENLİK (fail-closed): Tünel cihazı İNTERNETE açar → auth ZORUNLU olmalı. Operatör
    PEMF_REQUIRE_AUTH'u kapalı bıraktıysa burada ZORLA aç → internete KİMLİKSİZ donanım/hasta
    erişimi engellenir. (Eskiden coupling yalnız .env'e güveniyordu = fail-open risk.)"""
    if os.environ.get("PEMF_REQUIRE_AUTH") == "1":
        return
    os.environ["PEMF_REQUIRE_AUTH"] = "1"
    try:
        from pemf_backend.security import auth as _auth

        _auth._require = True  # lazy-cache'i de güncelle (ilk isteği beklemeden)
    except Exception:
        pass
    logger.warning(
        "GÜVENLİK: Tünel AÇIK → PEMF_REQUIRE_AUTH=1 ZORLA etkinleştirildi "
        "(internete kimliksiz erişim engellendi). API token'ı istemcilere dağıtın."
    )


def _maybe_start_tunnel(port: int, logger: logging.Logger) -> None:
    """Cloudflare tünel (OPT-IN) — DEPLOYMENT.md'de vaat edilen farklı-ağdan TEMASSIZ uzaktan
    erişim. Cihazı internete açtığından VARSAYILAN KAPALI; PEMF_ENABLE_TUNNEL=1 ile aç. Eskiden
    tunnel_manager headless serviste HİÇ çağrılmıyordu → yalnız LAN çalışıyordu (audit P1)."""
    if os.environ.get("PEMF_ENABLE_TUNNEL") != "1":
        return
    _force_auth_for_tunnel(logger)
    try:
        from pemf_backend.network.tunnel_manager import start_tunnel_watchdog

        # Tek-seferlik start yerine WATCHDOG (SIFIR-MÜDAHALE): internet gelince/giderse veya
        # cloudflared ölürse tüneli OTOMATİK (yeniden) başlatır → "WiFi sonradan bağlanınca
        # uzaktan erişim otomatik açılır", boot'ta internetsizse yerel çalışmaya devam eder.
        start_tunnel_watchdog(port=port)
        logger.info("Cloudflare tunnel watchdog aktif (uzaktan erişim internet geldikçe otomatik).")
    except Exception:
        logger.exception("Tunnel watchdog init failed (non-fatal).")


def _start_update_checker_safe(logger: logging.Logger) -> None:
    """Oto-güncelleme denetleyici (BİLDİRİM + tek-tık onay): GitHub 'exe' branch latest.json'ı
    periyodik kontrol eder → yeni sürüm varsa UI'da bildirilir (UYGULAMAZ; operatör
    /api/update/apply ile onaylar → indir+SHA256+aktif-tedavi-yoksa sessiz kur). Tünelden bağımsız."""
    try:
        from pemf_backend.update.update_manager import start_update_checker

        start_update_checker()
    except Exception:
        logger.exception("Update checker init failed (non-fatal).")


# ═════════════════════════════════════════════════════════════════════════════════════════════
# PEMF-Gateway HOTSPOT — BACKEND BAŞLARKEN OTOMATİK (2026-08-10, sahip kararı)
# ─────────────────────────────────────────────────────────────────────────────────────────────
# ⚠️ NEDEN BURADA: ESP bobinleri (6-8) `PEMF-Gateway` WiFi'sine bağlanıp yerel mosquitto'ya MQTT
# yapar. Hotspot'u kuran tek yol `setup_services.ps1 -Mode device`in kaydettiği logon-task'tı —
# ama SİTEDEN İNDİRİP KURAN yol (PEMF Vet Client) `setup_services.ps1`i HİÇ ÇALIŞTIRMIYOR
# (2026-08-10'da ölçüldü: launcher kaynağında ne `setup_services` ne `schtasks` geçiyor).
# Sonuç: launcher ile kuran HER kullanıcıda hotspot hiç açılmıyor ve 8 bobinin 3'ü bağlanamıyordu.
#
# ⚠️ NEDEN ÇALIŞIR: Windows Mobile Hotspot API'si KULLANICI OTURUMU ister; LocalSystem servisi
# (session 0) başlatamaz. Launcher backend'i KENDİ oturumunda çocuk süreç olarak başlatır
# (`launcher/core/src/backend.rs` → `Command::spawn`), yani bu kısıt burada GEÇERLİ DEĞİLDİR.
# Eski servis kurulumunda ise `_oturum_var_mi()` False döner ve bu yol kendini devre dışı bırakır
# — logon-task orada zaten işi yapıyor, iki başlatıcı çakışmasın.
#
# SSID/parola: `backend/server/scripts/start_hotspot.ps1` TEK KAYNAK — HU-242.1 (Y538): parola cihaz başına (ilk açılışta üretilir, hotspot.json);
# burada parametre GEÇİLMEZ (komut satırında sır olmasın).
#
# Kapatmak için: PEMF_HOTSPOT=0
# ═════════════════════════════════════════════════════════════════════════════════════════════


def _oturum_var_mi() -> bool:
    """Etkileşimli bir kullanıcı oturumunda mıyız? (session 0 = servis → Mobile Hotspot açamaz)"""
    if os.name != "nt":
        return False
    try:
        import ctypes

        pid = ctypes.windll.kernel32.GetCurrentProcessId()
        oturum = ctypes.c_ulong()
        if not ctypes.windll.kernel32.ProcessIdToSessionId(pid, ctypes.byref(oturum)):
            return False
        return oturum.value != 0
    except Exception:
        return False


def _hotspot_betigi():
    """Paketlenmiş `start_hotspot.ps1`in yolu (exe yanı); kaynak kipinde YOK → None, hotspot açılmaz."""
    from pathlib import Path

    adaylar = []
    try:
        from pemf_backend.common.path_utils import packaged_resource_path

        adaylar.append(Path(packaged_resource_path("start_hotspot.ps1")))
    except Exception:
        pass
    try:
        adaylar.append(Path(sys.executable).resolve().parent / "start_hotspot.ps1")
    except Exception:
        pass
    # ⚠️ Depodaki betiğe (backend/server/scripts) BİLEREK bakılmaz: kaynak kipinde geliştirici makinesinin Wi-Fi'sini açardı,
    # paketli kipte üç üst dizin kurulumun DIŞIdır (oradaki yabancı .ps1 çalıştırılmamalı).
    for p in adaylar:
        try:
            if p.is_file():
                return p
        except Exception:
            continue
    return None


def _a9_kilidinde(fn, *arg, logger: logging.Logger):
    """SHP-15 (R243 D:G2a): `fn`i A9 süreç-geneli ağır içe aktarma kilidi (`pemf_backend.ai.heavy_import._KILIT`, RLock) ALTINDA çağır.

    ÖLÇÜLDÜ (istem 135 DY düzeneği, gerçek backend): ses ısıtması modülü kilitle alıp `audio_to_mel_image`'ı kilit DIŞINDA
    çağırıyordu — librosa ilk çağrıda sklearn / scipy … TEMBEL içe aktarır; aynı anda `scratch-warmup` kilit altında celldetection →
    albumentations / huggingface_hub kuruyordu → yara ısıtması 9 açılışın 6'sında `KeyError: '<modül>'` ile düştü (A9 yarış imzası;
    yarım modül öteki AI uçlarını da zehirleyebilir). Kilit `_KILIT_BEKLEME_SN` içinde alınamazsa `agir_import` ile AYNI kural:
    kilitsiz + UYARI (donmak 500'den kötü). Kapı: backend/server/tests/test_SHP15_ses_isitmasi_A9_KILIDINDE_*.py"""
    from pemf_backend.ai import heavy_import as _ai

    if not _ai._KILIT.acquire(timeout=_ai._KILIT_BEKLEME_SN):
        logger.warning(
            "SHP-15: A9 içe aktarma kilidi %.0f sn içinde alınamadı — ön-işleme KİLİTSİZ çağrılıyor (eşzamanlı içe aktarma yarışı mümkün)",
            _ai._KILIT_BEKLEME_SN,
        )
        return fn(*arg)
    try:
        return fn(*arg)
    finally:
        _ai._KILIT.release()


def _start_ai_warmup_safe(logger: logging.Logger) -> None:
    """Ses hattının numba/JIT maliyetini AÇILIŞTA, arka planda öde (ölçüm 2026-08-12).

    ARIZA: Kedi-sesi analizi diğer modellerden belirgin şekilde geç sonuç veriyordu ve
    peş peşe analiz başlatıldığında istemci zaman aşımına düşüyordu.

    ÖLÇÜM (bu makine, temiz süreç, adım adım):
        librosa.load (ilk)                 36,7 sn   ← baskın maliyet
        librosa.effects.trim (ilk)          6,5 sn
        imageio_ffmpeg yol çözümü           3,0 sn
        ffmpeg dönüştürme                   0,09 sn
        mel + delta + power_to_db           0,03 sn
        ONNX yükle + çalıştır               0,17 sn
        ────────────────────────────────  46,9 sn (numba önbelleği BOŞken = yeni kurulum)
    Numba derlediğini `librosa/*/__pycache__/*.nbi|nbc` içine yazdığı için sonraki
    SÜREÇLERDE maliyet ~4,5 sn'ye iner; aynı süreçte sonraki çağrılar ~0,08 sn.

    NEDEN YALNIZ BU MODEL: ses, numba-JIT ön-işleme (librosa) kullanan TEK model. Diğerleri
    saf ONNX — runtime grafiği açar, biter. Kıyas (aynı koşullar): böbrek CT 0,6 sn (model
    42,7 MB), böbrek hastalığı 1,7 sn, ses 4,5 sn (model 14,1 MB). Yani maliyet MODELDE
    DEĞİL, librosa katmanında: CT'nin modeli 3 kat büyük ama 7 kat hızlı yükleniyor.

    ÇÖZÜM: maliyeti kullanıcı profil seçerken/giriş yaparken arka planda öde. Model
    çıktısına etkisi YOKTUR — yalnız aynı kod yolu bir kez ısıtılır. Sentetik ses üretilir
    (ffmpeg/dosya bağımlılığı yok) ve modelin KENDİ ön-işleme fonksiyonu çağrılır ki
    ısıtılan yol ile çıkarımda kullanılan yol AYRIŞAMASIN.

    ⚠️ Alternatifler ölçülüp ELENDİ: (a) derlenmiş önbelleği pakete gömmek — numba önbelleği
    CPU hedefine göre anahtarlanır, farklı donanımda ıskalar; (b) librosa'yı bırakmak —
    sayısal çıktı değişir, altın değerlerin yeniden doğrulanmasını gerektirir.
    """
    if os.environ.get("PEMF_AI_WARMUP", "1").strip() in ("0", "false", "False"):
        logger.info("AI ısıtma KAPALI (PEMF_AI_WARMUP=0).")
        return

    import threading

    def _calistir() -> None:
        import tempfile
        import time
        import wave

        yol = None
        t0 = time.perf_counter()
        try:
            # Sentetik 0,5 sn sessizlik (22050 Hz mono 16-bit). Gerçek ses dosyası GEREKMEZ;
            # ısıtılan şey librosa'nın derlenmiş kod yolları, içeriğin kendisi değil.
            with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
                yol = tf.name
            with wave.open(yol, "wb") as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(22050)
                w.writeframes(b"\x00\x00" * 11025)

            # Modelin KENDİ ön-işlemesi — ısıtma ile çıkarım yolu ayrışmasın diye.
            # ⚠️ A9: bu thread ağır modül import eder; süreç-geneli kilitten GEÇMELİ.
            from pemf_backend.ai.heavy_import import agir_import

            _ses = agir_import("pemf_ai.inference_cat_sound.inference_cat_sound")

            _a9_kilidinde(_ses.audio_to_mel_image, yol, logger=logger)
            logger.info("AI ısıtma tamam (ses ön-işleme): %.1f sn", time.perf_counter() - t0)
        except Exception as e:  # noqa: BLE001 — ısıtma ASLA servisi düşürmez
            # 🔴 ÖLÇÜLEN ZARAR (A9, 2026-09-20): burası `logger.info(... %s, e)` idi ve
            # torch'un YARIM kalmasının kök nedenini GİZLEDİ. Logda "AI ısıtma atlandı"
            # yazıyordu; gerçekte o süreçteki TÜM AI uçları 500 veriyordu. Kök neden ancak
            # `exc_info` açılınca (KeyError: 'sympy.assumptions.cnf' zinciri) göründü.
            # Isıtma düşerse ÖLÇÜLEBİLİR sonuç: ilk analiz ~33 sn + torch zehirlenme riski.
            logger.warning(
                "AI ısıtma BAŞARISIZ (%s) — ilk ses analizi yavaş kalır ve ağır import "
                "yarısında kalmış olabilir; tam zincir aşağıda",
                type(e).__name__,
                exc_info=True,
            )
        finally:
            if yol:
                try:
                    os.remove(yol)
                except OSError:
                    pass

    # daemon: kapanışı GECİKTİRMEZ (ısıtma yarıda kalsa da sorun değil, sonraki açılış tamamlar).
    threading.Thread(target=_calistir, name="ai-warmup", daemon=True).start()


#: D1.121 (B-1.5): STM bu sürede el sıkışmazsa YALNIZ ÖLÇÜM yapılır (`stm_bagli=False`, `uygula=False` → yakma YOK);
#: gerçek karar ilk bağlantıya kalır.
DONANIM_KARAR_YEDEK_S = 20.0
#: D1.121: el sıkışma sessiz karta sıfır-duty yoklamasıyla tamamlanırsa banner bu kadar beklenir (yoksa sürüm okunamaz →
#: karar verilmez/BEKLE — fail-safe).
DONANIM_BANNER_BEKLEME_S = 3.0


#: Y809 (2.4.5): ertelenen kart denetiminin yeniden deneme yoklaması (sn) — yalnız süreç içi durum okunur (seans / bobin / kilit, internet).
DONANIM_TEKRAR_YOKLAMA_S = 5.0
#: İnternet bekleyen denetim, "internet geldi" haberi hiç gelmese de bu aralıkla yeniden denenir (yayına ulaşılamıyor olabilir).
DONANIM_INTERNET_YEDEK_S = 600.0
#: Y843: seans / bobin / hazırlık bittikten sonra önerilen kart yazılımı için programın kesintisiz boş kalacağı süre (sn) — hekim arka arkaya
#: seans başlatırken araya ~25 sn'lik yazma girmesin.
DONANIM_BOSTA_S = 60.0
#: Y843: yazımı yarıda kesilen (konuşmayan) kartın yoklama aralığı ve yazıldıktan sonra yeniden bağlanması için en az beklenecek süre (sn).
DONANIM_YARIM_YOKLAMA_S = 3.0
DONANIM_ONARIM_BEKLEME_S = 30.0
#: Y843: yeni takılan kart bu kadar (sn) susmadan yarım sayılıp yazılmaz — sağlam kart açılıp el sıkışana dek de sessizdir.
DONANIM_SESSIZLIK_S = 12.0
#: Y843: süren nöbetin durdurma işareti — yeni kurulum öncekini bitirir (süreçte TEK nöbet); süit de her testin nöbetini bununla bitirir.
_yarim_nobet_dur = threading.Event()


def _internet_var() -> bool:
    from pemf_backend.device import live_state

    with live_state._live_state_lock:
        return live_state._live_state.get("internet") == "online"


def _donanim_guncellemesi_kur(core, logger: logging.Logger, event_bus=None) -> None:
    """D1.121 · B-1.5 — donanım güncellemesi kararı EL SIKIŞMADAN SONRA verilir.

    Eskiden `_donanim_guncellemesi_safe` `main()`'de SENKRON, HeadlessCore kurulduktan ~0,9 sn sonra çağrılıyordu; STM el
    sıkışması ~2,4 sn'de bitiyordu → karar her açılışta `stm_bagli=False`, `firmware_surum=''` ile veriliyordu (1-H (a)0
    ölçümü: kanca el sıkışmadan ~1,2 sn ÖNCE). Artık:
      * Y809 (2.4.5): HER gerçek bağlantıda (`hardware.stm.connected`) kart AYRI bir iş parçacığında denetlenir — program açıkken takılan
        başka kart da (eskiden süreç başına BİR karar vardı). Olay / seri okuyucu iş parçacığı beklemez (yakma uzun sürer); denetim sürerken
        gelen bağlantılar TEK yeni denetimde birleşir, iki denetim yan yana koşmaz;
      * el sıkışma bu kurulumdan önce olmuşsa (olay kaçtıysa) hemen;
      * STM `DONANIM_KARAR_YEDEK_S` içinde bağlanmazsa YALNIZ ÖLÇÜM (`stm_bagli=False`, `uygula=False` → yakma YOK; durum
        `/api/health`'te görünür) — gerçek karar ilk bağlantıya kalır;
      * 2.4.5 (İNC-L): önceki sunucu yazma ortasında çöktüyse yakıcısı sürüyor olabilir → denetim ve yedek ölçüm onun bitmesini bekler
        (`firmware_manager.yetim_yakiciyi_karsila`; seansları kapatan pencere HTTP açılmadan önce, burada açılır);
      * Y809: ertelenen denetim (`firmware_manager.bekleme_nedeni`) nedeni kalkınca kendiliğinden yeniden koşar: internet gelince, seans /
        bobin sürüşü bitince, ACİL DURDUR kilidi açılınca. Kart çıkarılınca bekleyen deneme düşer.
    ⚠️ Y321: yakma kurulu üründe varsayılan AÇIK (`firmware_manager.otomatik_yakma`); Y2: klon / tezgâh backend'inde 0. Karar tablosu kapısı:
    `backend/server/tests/test_hardware_update_after_handshake_decision_table_D1120_D1121.py`; yeniden deneme:
    `backend/server/tests/test_board_check_offline_and_every_connection_Y809.py`; önerilen yazılım ve yarım kalan kart:
    `backend/server/tests/test_board_recommended_firmware_Y843.py`."""
    global _yarim_nobet_dur
    from pemf_backend.update import firmware_manager as fm

    _yarim_nobet_dur.set()
    nobet_dur = _yarim_nobet_dur = threading.Event()
    bus = event_bus or get_event_bus()
    verildi = threading.Event()
    kilit = threading.Lock()
    hal = {"istek": False, "kosuyor": False, "bekliyor": False, "baglanti": 0}  # `kilit` altında
    # Gerçek karar ile yedek ölçüm AYNI ANDA koşmaz: yedek sürerken el sıkışma olursa gerçek karar yedeğin bitmesini
    # bekler ve SONRA koşar (son durum gerçek karardır); gerçek karar verildiyse yedek HİÇ koşmaz.
    karar_kilidi = threading.Lock()

    def _gercek() -> None:
        while True:
            with kilit:
                if not hal["istek"]:
                    hal["kosuyor"] = False
                    return
                hal["istek"] = False
                no = hal["baglanti"]
            with karar_kilidi:
                internet_vardi = _internet_var()  # denetimden ÖNCE: o sürerken gelen internet de haberdir
                _donanim_guncellemesi_safe(core, logger, kart_degisti=lambda no=no: hal["baglanti"] != no)
                if not getattr(core, "stm_is_connected", False):
                    fm.kart_ayrildi()  # denetim sürerken çıkarılan kartın sonucu ekranda KALMAZ
            with kilit:
                bekle = bool(fm.bekleme_nedeni()) and not hal["bekliyor"]
                hal["bekliyor"] = hal["bekliyor"] or bekle
            if bekle:
                threading.Thread(
                    target=_bekle_ve_yinele, args=(internet_vardi,), name="donanim-guncellemesi-tekrar", daemon=True
                ).start()

    def _karar(neden: str) -> None:
        with kilit:
            hal["istek"] = True
            if hal["kosuyor"]:
                return
            hal["kosuyor"] = True
        verildi.set()
        logger.info("Donanım güncellemesi kararı tetiklendi: %s", neden)
        threading.Thread(target=_gercek, name="donanim-guncellemesi", daemon=True).start()

    def _bekle_ve_yinele(internet_vardi: bool) -> None:
        baslangic = time.monotonic()
        bostan_beri = None  # Y843: önerilen yazılım, seans bittiği an DEĞİL program bir süre boş kalınca yazılır
        while True:
            with kilit:  # "beklenen kalmadı" kararı ile işaret AYNI kilitte: arada verilen yeni bekleme kaybolmaz
                neden = fm.bekleme_nedeni()
                if not neden:
                    hal["bekliyor"] = False
                    return
            internet = _internet_var()
            if neden == fm.BK_MESGUL:
                hazir = not fm.guvenlik_engeli()[0]
            elif neden == fm.BK_BOSTA:
                bostan_beri = None if fm.onerilen_engeli() else bostan_beri or time.monotonic()
                hazir = bostan_beri is not None and time.monotonic() - bostan_beri >= DONANIM_BOSTA_S
            else:
                hazir = (internet and not internet_vardi) or (
                    neden == fm.BK_INTERNET and time.monotonic() - baslangic >= DONANIM_INTERNET_YEDEK_S
                )
            if hazir:
                break
            internet_vardi = internet
            time.sleep(DONANIM_TEKRAR_YOKLAMA_S)
        with kilit:
            hal["bekliyor"] = False
        _karar(f"ertelenen denetim yeniden ({neden})")

    def _baglandi(_olay) -> None:
        with kilit:
            hal["baglanti"] += 1
        fm.kart_takildi()
        _karar("STM el sıkışması (hardware.stm.connected)")

    def _koptu(_olay) -> None:
        with kilit:
            hal["baglanti"] += 1
        fm.kart_ayrildi()

    def _yarim_nobeti() -> None:
        """Y843: yazımı yarıda kesilen kart konuşmaz → bağlantı olayı gelmez. Kaydı duruyorsa ve kart bağlı değilse aralıkla onarılır."""
        while not nobet_dur.wait(DONANIM_YARIM_YOKLAMA_S):
            if fm.yarim_kart_konustu(getattr(core, "stm_banner_isareti", lambda: 0)()):
                _karar("yarım kalan kart yeniden konuştu")
                continue
            if getattr(core, "stm_is_connected", False) or not fm.onarilacak_kart_var():
                continue
            with karar_kilidi:
                if not getattr(core, "stm_is_connected", False):
                    _yarim_karti_onar_safe(core, logger)

    try:
        yakiciyi_bekle = fm.yetim_yakiciyi_karsila()
    except Exception:  # noqa: BLE001 — süreç listesi / ekran hatası kart denetimini durdurmaz
        yakiciyi_bekle = None
        logger.warning("Donanım güncellemesi: önceki sunucunun yakıcısı aranamadı", exc_info=True)
    if yakiciyi_bekle is not None:
        karar_kilidi.acquire()  # `_yedek` bırakır: yakıcı bitene dek ne denetim ne yedek ölçüm koşar

    def _yedek() -> None:
        if yakiciyi_bekle is not None:
            try:
                yakiciyi_bekle()
            finally:
                karar_kilidi.release()
        if verildi.wait(DONANIM_KARAR_YEDEK_S):
            return
        with karar_kilidi:
            if verildi.is_set():
                return
            logger.info(
                "Donanım güncellemesi: STM %.0f sn içinde bağlanmadı — YALNIZ ÖLÇÜM (yakma YOK); karar ilk bağlantıda",
                DONANIM_KARAR_YEDEK_S,
            )
            _donanim_guncellemesi_safe(core, logger, yalniz_olcum=True)

    try:
        bus.subscribe("hardware.stm.connected", _baglandi, "donanim-guncellemesi")
        bus.subscribe("hardware.stm.disconnected", _koptu, "donanim-guncellemesi")
    except Exception:  # noqa: BLE001 — abonelik olmazsa yedek ölçüm yine koşar; servis düşmez
        logger.warning("Donanım güncellemesi: STM bağlantı olayına abone olunamadı", exc_info=True)
    if getattr(core, "stm_is_connected", False):
        _karar("STM zaten bağlı (el sıkışma kurulumdan önce)")
    threading.Thread(target=_yedek, name="donanim-guncellemesi-yedek", daemon=True).start()
    if fm.otomatik_yakma()[0]:
        threading.Thread(target=_yarim_nobeti, name="donanim-guncellemesi-yarim-kart", daemon=True).start()


def _yarim_karti_onar_safe(core, logger: logging.Logger) -> None:
    """Y843: konuşmayan (yazımı yarıda kesilmiş) kartın onarımı. Nöbet döngüsü hiçbir hatada ÖLMEZ."""
    from pemf_backend.update import firmware_manager as fm
    from pemf_backend.update.stm_flash import BannerKaynagi

    def _bekle(isaret: int, sure: float) -> str | None:
        # Kart yazılınca çekirdek ona YENİDEN bağlanır: el sıkışma açılış satırını kaçırdıysa kimlik yanıtı (`STM_ID`) aynı kanıttır.
        son = time.monotonic() + max(sure, DONANIM_ONARIM_BEKLEME_S)
        while time.monotonic() < son:
            satir = core.stm_banner_bekle(isaret, 0.5)
            kimlik = next((k for k in _bu_baglantinin_kimligi(core) if k is not None), None)
            if satir or (kimlik is not None and getattr(core, "stm_is_connected", False)):
                return satir or kimlik.ham
        return None

    try:
        if fm.yarim_karti_onar(BannerKaynagi(isaret=core.stm_banner_isareti, bekle=_bekle), DONANIM_SESSIZLIK_S):
            logger.info("Donanım güncellemesi: yazımı yarıda kesilen kart onarıldı")
    except Exception:  # noqa: BLE001 — bir sonraki yoklamada yeniden denenir
        logger.warning("Donanım güncellemesi: yazımı yarıda kesilen kart onarılamadı", exc_info=True)


#: S-OF2.1: açılış kararının kart sürümü KAYNAĞI (günlükte kod olarak yazılır — `_karar_surumu`).
KAYNAK_BANNER, KAYNAK_SORGU, KAYNAK_CELISKI, KAYNAK_YOK = "banner", "sorgu", "celiski", "yok"


def _karar_surumu(banner_kimligi, sorgu_kimligi) -> tuple[str, str]:
    """S-OF2.1 (OF2 tezgâhı 02-12, Y376) — açılış kararının kart sürümü ve KAYNAĞI: (sürüm, kaynak kodu).

    Kart resetlenmeden bağlanınca `STM_READY` banner'ı gelmez (kart onu yalnız ilk pakete dek basar) ama kimlik sorgusunun yanıtı
    (`STM_ID`, Y68 — gövdesi firmware'de banner'dan türer, AYNI ayrıştırıcı `stm32_id.banner_ayristir`) sürümü taşır; eskiden
    karar yalnız banner'a baktığı için "karar verilemedi" diyordu (tezgâhta iki kez). Kural:
      banner var, sorgu yok ya da AYNI sürüm → banner · banner yok, sorgu var → sorgu ·
      ikisi de var ama sürümleri FARKLI → "" (ÇELİŞKİ: hangisinin doğru olduğu bilinmeden karar VERİLMEZ) · ikisi de yok → "".
    ⚠️ "" → `acilis_denetimi` bugünkü fail-safe'i AYNEN uygular ("karar verilemedi → dokunulmuyor": yazma YOK, geri alma sinyali
    YOK). Kaynak günlüğe yazılır."""
    from pemf_backend.device import stm32_id

    b = None if banner_kimligi is None else stm32_id.firmware_surumu(getattr(banner_kimligi, "surum", ""))
    s = None if sorgu_kimligi is None else stm32_id.firmware_surumu(getattr(sorgu_kimligi, "surum", ""))
    if b is not None and s is not None and b != s:
        return "", KAYNAK_CELISKI
    if b is not None:
        return b, KAYNAK_BANNER
    if s is not None:
        return s, KAYNAK_SORGU
    return "", KAYNAK_YOK


def _bu_baglantinin_kimligi(core) -> tuple:
    """(banner kimliği, `STM_ID` kimliği) — YALNIZ bu bağlantıda okunanlar (`HeadlessCore.stm_bu_baglanti_kimligi`).

    Y809: denetim artık her bağlantıda koşar. Çekirdek önceki bağlantının kimliğini korur (kart resetlenmeden bağlanırsa ekran sürümü yitirmesin);
    o kimlikle karar vermek, yeni takılan BAŞKA kartı eskisinin sürümüne göre yakardı."""
    oku = getattr(core, "stm_bu_baglanti_kimligi", None)
    if callable(oku):
        return oku()
    return getattr(core, "stm_kimlik", None), None


def _donanim_guncellemesi_safe(core, logger: logging.Logger, *, yalniz_olcum: bool = False, kart_degisti=None) -> None:
    """DONANIM GÜNCELLEMESİ — client kontrolünden SONRA; D1.121'den beri STM EL SIKIŞMASINDAN SONRA
    (`_donanim_guncellemesi_kur`).

    Sahip kararı 2026-09-22: *"ilk açılışta client güncelleme kontrol ediyor zaten,
    ardından stm için de güncelleme kontrol etcek donanım güncellemesi ismi altında,
    varsa güncelleyecek sonra açılacak."*

    ⚠️ SIRA: `_start_update_checker_safe`ten SONRA kurulur — client sürümü belli olmadan
    uyum kararı verilemez.
    ⚠️ `yalniz_olcum`: STM bağlanmadan yapılan yedek ölçüm — `stm_bagli=False`, `uygula=False` (bu koşu ASLA yakmaz).
    ⚠️ ASLA SERVİSİ DÜŞÜRMEZ: her hata yutulur ama TAM ZİNCİRLE loglanır (A9 dersi).
    ⚠️ Y321 (sahip, 2026-11-25; Y1 DEĞİŞTİ) — KURULU ÜRÜNDE VARSAYILAN AÇIK: donmuş EXE + launcher çocuğunda
       `PEMF_FW_AUTO_UPDATE` tanımsızsa kart uyumsuzsa yazılır; kaynaktan koşu / klon / test / tezgâh (Y2) yalnız ÖLÇER. Açık
       değer her yerde kazanır: yalnız '1' açar, '0' (kill-switch) ve başka HER değer ('false', 'true', boş…) kapatır. Karar
       TEK yerde: `firmware_manager.otomatik_yakma`. Kapılar (değer davranışla ölçülür, D1.107):
       `backend/server/tests/test_firmware_manager.py::test_KRITIK_kill_switch_DEGERI_olculur_Y1_D1107` (kaynak) +
       `backend/server/tests/test_OF1d_auto_firmware_default_on_in_product_Y321.py` (kurulu ürün tablosu).
    ⚠️ STM bağlı değilse / internet yoksa hiçbir şey yakılmaz; durum `/api/health`te görünür
       (fail-quiet ≠ fail-silent).
    """
    try:
        from pemf_backend.update import firmware_manager as fm

        stm_bagli = (not yalniz_olcum) and bool(getattr(core, "stm_is_connected", False))
        banner_var = callable(getattr(core, "stm_banner_isareti", None)) and callable(
            getattr(core, "stm_banner_bekle", None)
        )
        # D1.121: el sıkışma sessiz karta sıfır-duty yoklamasıyla tamamlandıysa kimlik henüz yoktur — banner kısa bekle.
        isaret = core.stm_banner_isareti() if banner_var else 0
        kimlik, sorgu = _bu_baglantinin_kimligi(core)
        if stm_bagli and kimlik is None and sorgu is None and banner_var:
            core.stm_banner_bekle(isaret, DONANIM_BANNER_BEKLEME_S)
            kimlik, sorgu = _bu_baglantinin_kimligi(core)
        # S-OF2.1 (OF2 tezgâhı, Y376): kart resetlenmeden bağlandıysa banner YOK ama kimlik sorgusunun yanıtı (`STM_ID`) sürümü taşır.
        ham_surum = getattr(kimlik, "surum", "") or ""
        firmware_surum, kaynak = _karar_surumu(kimlik, sorgu)
        if kaynak == KAYNAK_CELISKI:
            logger.warning(
                "Donanım güncellemesi: kartın banner sürümü (%r) ile kimlik sorgusu yanıtı (STM_ID %r) ÇELİŞİYOR — hangisinin doğru "
                "olduğu bilinmeden karar VERİLMEZ, karta dokunulmuyor (fail-safe)",
                ham_surum,
                getattr(sorgu, "surum", ""),
            )
        # D1.114 (B-4.6): yakma sonrası kart kimliği portu BIRAKMADAN çekirdeğin KENDİ okuyucusundan.
        banner_kaynagi = None
        if banner_var:
            from pemf_backend.update.stm_flash import BannerKaynagi

            banner_kaynagi = BannerKaynagi(isaret=core.stm_banner_isareti, bekle=core.stm_banner_bekle)
        durum = fm.acilis_denetimi(
            # ⚠️ D1.120 (B-4.2): banner'ın sürüm alanı (`DDS v2.3`) SAYIYA (`2.3`) çevrilir — ham alan ayrıştırılamıyordu,
            # karar her açılışta "sürüm ayrıştırılamadı"ydı. Sayı yoksa "" → BEKLE (fail-safe). S-OF2.1: banner yoksa `STM_ID`'den;
            # ikisi çelişirse "" (karar verilmez) — `_karar_surumu`.
            firmware_surum=firmware_surum,
            stm_bagli=stm_bagli,
            # OF1 d · Y321: karar TEK yerde (`firmware_manager.otomatik_yakma`): kurulu üründe tanımsız = AÇIK, kaynakta KAPALI.
            uygula=(not yalniz_olcum) and fm.otomatik_yakma()[0],
            banner_kaynagi=banner_kaynagi,
            # YH B2 · S-YLI.4: yedek ölçüm SON karar değil — `/api/health` `yedekOlcum: true`; launcher geç el sıkışmadaki kararı bekler.
            yedek_olcum=yalniz_olcum,
            kart_degisti=kart_degisti,
        )
        logger.info(
            "Donanım güncellemesi: %s — %s (kart sürümü kaynak: %s · banner sürümü %r · STM_ID sürümü %r)",
            durum.get("eylem"),
            durum.get("gerekce"),
            kaynak,
            ham_surum,
            getattr(sorgu, "surum", "") or "",
        )
    except Exception as e:  # noqa: BLE001 — güncelleme bir KOLAYLIK, servisi ASLA düşürmez
        logger.warning(
            "Donanım güncellemesi kontrolü BAŞARISIZ (%s) — servis normal açılıyor; "
            "firmware uyumsuzsa seans 409 ile reddedilecek. Tam zincir aşağıda",
            type(e).__name__,
            exc_info=True,
        )


def _hotspot_hala_aciliyor(logger: logging.Logger) -> None:
    logger.info("Hotspot: cihaz Wi-Fi'si hâlâ açılıyor (Windows isteği sürüyor; bekçi 3 dakikada bir yeniden dener).")


def _start_hotspot_safe(logger: logging.Logger) -> None:
    """PEMF-Gateway hotspot'unu ARKA PLANDA başlat. Açılışı ASLA bloklamaz, ASLA düşürmez."""
    if os.environ.get("PEMF_HOTSPOT", "1").strip() in ("0", "false", "False"):
        logger.info("Hotspot otomatik başlatma KAPALI (PEMF_HOTSPOT=0).")
        return
    if os.name != "nt":
        return
    if not _oturum_var_mi():
        # Servis (session 0) → Mobile Hotspot API çalışmaz; logon-task'ın işi.
        logger.info("Hotspot: servis oturumunda (session 0) — başlatma ATLANDI (logon-task'ın işi).")
        return
    betik = _hotspot_betigi()
    if betik is None:
        logger.warning("Hotspot: start_hotspot.ps1 bulunamadı → PEMF-Gateway açılmayacak (ESP'ler bağlanamaz).")
        return

    # ⚠️ `threading` bu modülde FONKSİYON İÇİNDE import ediliyor (mevcut desen) — modül düzeyinde
    # yok; buraya da öyle alınır, yoksa NameError.
    import threading

    from pemf_backend.network import hotspot_opening

    def _calistir() -> None:
        import subprocess

        kod = 1
        try:
            # PowerShell 5.1 yeter; `-WindowStyle Hidden` + CREATE_NO_WINDOW → pencere YOK.
            bayrak = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            r = subprocess.run(
                [
                    "powershell.exe",
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-WindowStyle",
                    "Hidden",
                    "-File",
                    str(betik),
                ],
                capture_output=True,
                text=True,
                timeout=120,
                creationflags=bayrak,
            )
            kod = r.returncode
            if kod == 0:
                logger.info("Hotspot: PEMF-Gateway hazır (ESP bobinleri bağlanabilir).")
            elif kod == hotspot_opening.STILL_OPENING_EXIT:
                _hotspot_hala_aciliyor(logger)
            else:
                # ÇÖKERTME YOK: hotspot yoksa STM bobinleri (1-5) ve tüm arayüz çalışmaya devam eder.
                logger.warning(
                    "Hotspot başlatılamadı (rc=%s): %s", r.returncode, (r.stdout or r.stderr or "").strip()[-300:]
                )
        except subprocess.TimeoutExpired:
            # Y782: betik kendi süresini de aştı — Windows isteği sürer, bekçi yeniden dener
            kod = hotspot_opening.STILL_OPENING_EXIT
            _hotspot_hala_aciliyor(logger)
        except Exception:
            logger.exception("Hotspot başlatma hatası (non-fatal).")
        finally:
            hotspot_opening.end(kod)

    hotspot_opening.begin()
    threading.Thread(target=_calistir, name="PemfHotspot", daemon=True).start()


# ⚠️ TIBBİ GÜVENLİK — uvicorn graceful-shutdown TAVANI (denetim 2026-08-04, P2).
#
# Bu değer VERİLMEZSE uvicorn.Config varsayılanı `None`'dır ve kapanış
# `asyncio.wait_for(self._wait_tasks_to_complete(), timeout=None)` ile SINIRSIZ bekler.
# `_wait_tasks_to_complete` şu döngüdedir: `while self.server_state.connections and not
# self.force_exit`. `force_exit` YALNIZCA İKİNCİ bir SIGINT'te set edilir; SIGTERM/SIGBREAK
# kaç kez gelirse gelsin ASLA set etmez — NSSM servisi tam da böyle durdurur.
#
# Bu üründe AÇIK WEBSOCKET bağlantıları vardır (klinik UI tarayıcıda açık durur). Yani
# `server_state.connections` boşalmaz → `server.run()` DÖNMEZ → `main()`'deki
# `finally: _shutdown(...)` HİÇ ÇALIŞMAZ → `_safe_stop_outputs()` çağrılmaz → ne STM
# `stop_all_coils()` ne de ESP 6-8 MQTT STOP'ları gönderilir. Operatör servisi durdurur,
# bobinler HASTANIN ÜZERİNDE enerjili kalır (ESP'nin link-watchdog'u yoktur).
#
# 8 sn: uçuşan HTTP istekleri bitsin ama kapanış DAİMA ilerlesin. Bütçe:
#   8 sn (graceful) + ~3 sn (_shutdown güvenli-durdurma) = ~11 sn < NSSM AppStopMethodConsole 15 sn.
# ⚠️ DENETİM 2026-08-04 (P3): güvenli-durdurma bütçeleri koda GÖMÜLÜ sayılardı ve
# `test_graceful_shutdown_nssm_butcesine_sigiyor` bunları ELLE 3.0 diye kopyalamıştı — YANLIŞ:
# gerçek toplam 1.5 (STM kuyruk flush) + 3.0 (ESP stop) = 4.5 sn. Test yanlış bir marj
# doğruluyordu. Sabitler adlandırıldı; test artık BURADAN türetiyor (kopya sürüklenmesi biter).
_STM_FLUSH_BUDGET_S = 1.5
_ESP_STOP_BUDGET_S = 3.0
_SAFE_STOP_BUDGET_S = _STM_FLUSH_BUDGET_S + _ESP_STOP_BUDGET_S
_GRACEFUL_SHUTDOWN_TIMEOUT_S = 8


def _build_server(app, args: argparse.Namespace) -> uvicorn.Server:
    """Uvicorn sunucusunu servis argümanlarıyla kur (access-log kapalı — NSSM zaten yakalıyor)."""
    config = uvicorn.Config(
        app,
        host=args.host,
        port=args.port,
        log_level=args.log_level.lower(),
        access_log=False,
        # Bkz. yukarıdaki not: bu OLMADAN açık bir WebSocket kapanışı SÜRESİZ bloklar ve
        # bobin-STOP yolu hiç çalışmaz.
        timeout_graceful_shutdown=_GRACEFUL_SHUTDOWN_TIMEOUT_S,
    )
    return uvicorn.Server(config)


def _kapanis_erken_durdurma(api_server, logger: logging.Logger) -> None:
    """1-G inceleme G-1.1 (Ö.4-Y8): kapanış İSTENİR İSTENMEZ — `server.run()`'ın dönmesini BEKLEMEDEN — kapanış durumu
    (START reddi) + donanım STOP'u. `_shutdown` (`main()`'in `finally`'si) yalnız `server.run()` döndükten sonra koşar;
    uvicorn'un `asyncio_run` kapanışı (`shutdown_default_executor`) olay döngüsünün ortak havuzundaki BİTMEYEN bir
    `to_thread` işini (asılı disk: DB yazımı) SÜRESİZ bekliyordu → `_shutdown` hiç koşmuyor, bobinler NSSM'in sert
    sonlandırmasına (15 sn) + firmware ölü-adamına dek sürülüyordu (ölçüldü). Sıra D1.75 ile aynı: kapanış STOP'tan
    ÖNCE. `_shutdown` koşarsa aynısını yineler (STOP idempotent; seans kaydını o kapatır)."""
    try:
        from pemf_backend.device import estop_latch

        estop_latch.kapanis_kur()
    except Exception:
        logger.exception("Kapanis (erken) mandali kurulamadi (durdurma SURUYOR)")
    try:
        _safe_stop_outputs(api_server)
    except Exception:
        logger.exception("Kapanis (erken) donanim STOP'u basarisiz")


def _install_signal_handlers(server: uvicorn.Server, logger: logging.Logger, api_server=None) -> None:
    """SIGINT/SIGTERM/SIGBREAK'i yakala → uvicorn'a temiz kapanış (should_exit) sinyali ver.

    `api_server` verilirse (G-1.1) ilk kapanış isteğinde donanım STOP'u KENDİ iş parçacığında hemen başlar. ⚠️ uvicorn
    `serve()` sürerken sinyalleri KENDİ `handle_exit`'iyle yakalar (`capture_signals` — aşağıdaki işleyiciler o sırada
    çağrılmaz) → onun işleyicisi de sarılır (`signal.signal(sig, self.handle_exit)` örnek özniteliğini görür)."""
    import threading

    _erken = threading.Event()

    def _erken_durdur() -> None:
        if api_server is None or _erken.is_set():
            return
        _erken.set()
        try:
            threading.Thread(
                target=_kapanis_erken_durdurma, args=(api_server, logger), name="kapanis-erken-stop", daemon=True
            ).start()
        except Exception:
            logger.exception("Kapanis (erken) STOP is parcacigi acilamadi — STOP _shutdown'a kaldi")

    def request_shutdown(signum=None, frame=None) -> None:
        logger.info("Shutdown requested%s", f" by signal {signum}" if signum else "")
        server.should_exit = True
        _erken_durdur()

    _uvicorn_handle_exit = getattr(server, "handle_exit", None)
    if callable(_uvicorn_handle_exit):  # açılış ASLA bu adımda düşmez (ACİL DURDUR ucu ayakta kalmalı)

        def handle_exit(sig, frame) -> None:
            _erken_durdur()
            _uvicorn_handle_exit(sig, frame)

        try:
            server.handle_exit = handle_exit
        except Exception:
            logger.warning("uvicorn kapanis isleyicisi sarilamadi — erken STOP yalniz sinyal isleyicisinden")

    for sig_name in ("SIGINT", "SIGTERM", "SIGBREAK"):
        sig = getattr(signal, sig_name, None)
        if sig is not None:
            try:
                signal.signal(sig, request_shutdown)
            except Exception:
                pass


def _shutdown(logger: logging.Logger, api_server, core: HeadlessCore, event_bus) -> None:
    """Servis dururken donanımı güvene al + tüm alt sistemleri sırayla kapat (her adım best-effort;
    biri hata verse de diğerleri denenir). Zeroconf EN SON kapanır (servisler kendi kayıtlarını
    önce unregister etti)."""
    logger.info("PEMF backend service stopping")
    # ⚠️ D1.75 (B-1.22) — SIRA: (1) kapanış: süreç sonuna dek START reddi + nesil++ (1-C mandalının ikinci durumu;
    # ayrı mandal YOK — `estop_latch.kapanis_kur`), (2) aktif seans bellekte kapanır (AI Pro döngü bayrağı iner),
    # (3) donanım STOP'u, (4) seans kaydı "Kesintiye Uğradı" (DB yazımı STOP'u geciktirmesin diye STOP'tan SONRA).
    # Eskiden seans hiç kapanmıyordu (satır 'active' → sonraki açılışta "Elektrik Kesintisi") ve niyet bağlamı olmayan
    # bir START kapanış sürerken geçebiliyordu. Her adım best-effort: biri patlasa da STOP KOŞAR (Ö.4-Y8).
    _kapanis_seansi = None
    try:
        from pemf_backend.device import estop_latch

        estop_latch.kapanis_kur()
    except Exception:
        logger.exception("Kapanis mandali kurulamadi (durdurma SURUYOR)")
    try:
        _pasife_al = getattr(api_server, "kapanis_seansi_pasife_al", None)
        if callable(_pasife_al):
            _kapanis_seansi = _pasife_al()
    except Exception:
        logger.exception("Kapanista aktif seans pasife alinamadi (durdurma SURUYOR)")
    try:
        _safe_stop_outputs(api_server)
    except Exception:
        logger.exception("Safe output shutdown failed")
    try:
        _kaydi_kapat = getattr(api_server, "kapanis_seans_kaydini_kapat", None)
        if callable(_kaydi_kapat):
            _kaydi_kapat(_kapanis_seansi)
    except Exception:
        logger.exception("Kapanista seans kaydi kapatilamadi")
    try:
        if api_server.state.hardware:
            api_server.state.hardware.stop()
    except Exception:
        logger.exception("HardwareController shutdown failed")
    try:
        from pemf_backend.network.sync_worker import get_cloud_sync

        cloud = get_cloud_sync()
        if cloud:
            cloud.stop()
    except Exception:
        logger.exception("Cloud sync shutdown failed")
    try:
        from pemf_backend.network.tunnel_manager import stop_tunnel

        stop_tunnel()
    except Exception:
        logger.exception("Tunnel shutdown failed")
    try:
        from pemf_backend.maintenance.headless_db_maintenance import stop_headless_db_maintenance

        stop_headless_db_maintenance()
    except Exception:
        logger.exception("DB maintenance shutdown failed")
    try:
        core.quit()
    except Exception:
        logger.exception("HeadlessCore shutdown failed")
    try:
        from pemf_backend.network.zeroconf_singleton import close_shared_zeroconf

        close_shared_zeroconf()
    except Exception:
        logger.exception("Zeroconf shutdown failed")
    try:
        event_bus.shutdown()
    except Exception:
        logger.exception("EventBus shutdown failed")
    logger.info("PEMF backend service stopped")


def _kurtarma_mi(argv: list[str] | None) -> list[str] | None:
    """`--kurtarma` verilmişse KALAN argümanları döndür, yoksa None.

    ⚠️ DENETİM 2026-08-09 (ENGEL) — KURTARMA YOLU SAHADA ULAŞILAMAZDI.
    Felaket kurtarma mekanizmasının tamamı vardı (`backend/server/src/pemf_backend/maintenance/backup_recovery.py` zarfı +
    `backend/server/src/pemf_backend/recovery.py` aracı) ama aracın çalıştırılma yolu `python backend/server/src/pemf_backend/recovery.py` idi.
    Sahadaki üründe PYTHON YOK (frozen EXE) ve `tools/` pakete girmiyordu. Yani senaryonun
    tam olarak hedeflediği kişi — anakartı ölmüş, elinde yalnız yedek dizini, kurtarma kodu ve
    yeni bir kurulum olan veteriner — kurtarma aracını ÇALIŞTIRAMIYORDU. Yedekler şifreli,
    zarf açılamıyor: koruma kâğıt üzerinde vardı, pratikte yoktu.
    ÇÖZÜM: araç, sahaya ZATEN giden tek çalıştırılabilirin (PEMF_Backend.exe) alt komutu oldu:
        PEMF_Backend.exe --kurtarma --zarf E:\\PEMF_Yedek\\kurtarma-zarfi.enc --yaz   (kod gizli istemle SORULUR — GY-B5)
    `argparse` KULLANILMAZ: ana ayrıştırıcı bilinmeyen argümanlarda çıkar; alt komutun kendi
    bayrakları (`--zarf`, `--kod`, `--yaz`) ona sızmamalı.
    """
    av = list(sys.argv[1:] if argv is None else argv)
    if "--kurtarma" not in av:
        return None
    av.remove("--kurtarma")
    return av


def _mqtt_kimlik_mi(argv: list[str] | None) -> list[str] | None:
    """`--mqtt-kimlik` verilmişse KALAN argümanları döndür, yoksa None (A-04 · D1.104).

    Sahada Python YOK: yerel broker kimliğini hazırlama aracı (`pemf_backend.network.mqtt_id`) kurtarma gibi PEMF_Backend.exe'nin
    alt komutudur (ESP dönüşünde, ağ geçidinde): `PEMF_Backend.exe --mqtt-kimlik hazirla [--firmware DİZİN]` /
    `... --mqtt-kimlik durum`. Kendi bayrakları ana ayrıştırıcıya sızmasın diye argparse'tan ÖNCE ayrılır."""
    av = list(sys.argv[1:] if argv is None else argv)
    if "--mqtt-kimlik" not in av:
        return None
    av.remove("--mqtt-kimlik")
    return av


def _destek_paketi_mi(argv: list[str] | None) -> list[str] | None:
    """`--destek-paketi` verilmişse KALAN argümanları döndür, yoksa None (D6.47 · B-10.60 · sahip kararı Y32).

    Sahada Python YOK: backend ÇÖKMÜŞKEN destek paketi (PII maskeli zip — `pemf_backend.maintenance.support_bundle`) kurtarma gibi
    PEMF_Backend.exe'nin alt komutuyla alınır: `PEMF_Backend.exe --destek-paketi [--cikti X.zip] [--veri-dizini DİZİN]`.
    Eskiden RUNBOOK "backend çökmüşse: python backend\\server\\src\\pemf_backend\\support_cli.py" diyordu — sahada çalışmayan bir yol. Kendi bayrakları
    ana ayrıştırıcıya sızmasın diye argparse'tan ÖNCE ayrılır. Kapı: backend/server/tests/test_support_package_EXE_flag_field_D6_47.py"""
    av = list(sys.argv[1:] if argv is None else argv)
    if "--destek-paketi" not in av:
        return None
    av.remove("--destek-paketi")
    return av


def _alt_surec_mi(argv: list[str] | None) -> list[str] | None:
    """`--alt-surec <ad> …` verilmişse KALAN argümanları (ad dahil) döndür, yoksa None (GA · istem 53).

    Ana sunucunun yardımcı alt süreçleri (canlı alan hesabı — `pemf_backend.common.subprocesses`): sahada Python YOK, alt süreç aynı EXE'nin alt komutudur.
    Sunucu / port / donanım / veritabanı AÇILMAZ; ebeveyn stdin'i kapatınca çıkar."""
    av = list(sys.argv[1:] if argv is None else argv)
    if not av or av[0] != "--alt-surec":
        return None
    return av[1:]


def main(argv: list[str] | None = None) -> int:
    alt_surec_argv = _alt_surec_mi(argv)
    if alt_surec_argv is not None:
        from pemf_backend.common.subprocesses import calistir as _alt_surec_calistir

        return _alt_surec_calistir(alt_surec_argv)

    kurtarma_argv = _kurtarma_mi(argv)
    if kurtarma_argv is not None:
        # Sunucuyu BAŞLATMADAN kurtarma aracını çalıştır: kurtarma anında backend'in çalışması
        # ne gerekli ne de istenir (donanım/port/DB'ye dokunmaz).
        from pemf_backend.recovery import main as _kurtarma_main

        return _kurtarma_main(kurtarma_argv)

    mqtt_kimlik_argv = _mqtt_kimlik_mi(argv)
    if mqtt_kimlik_argv is not None:
        # Sunucuyu BAŞLATMADAN yerel broker kimliğini hazırla/raporla (donanım/port/DB'ye dokunmaz; sır basmaz).
        from pemf_backend.network.mqtt_id import main as _mqtt_kimlik_main

        return _mqtt_kimlik_main(mqtt_kimlik_argv)

    destek_argv = _destek_paketi_mi(argv)
    if destek_argv is not None:
        # Sunucuyu BAŞLATMADAN destek paketini üret (backend çökmüşken de): port / donanım / MQTT açılmaz;
        # sır dosyaları, veritabanları ve kurtarma zarfı pakete GİRMEZ (`pemf_backend.maintenance.support_bundle`).
        from pemf_backend.support_cli import main as _destek_paketi_main

        return _destek_paketi_main(destek_argv)

    args = build_arg_parser().parse_args(argv)
    _port_uyarisi = None
    if args.port is None:
        args.port, _port_uyarisi = ortam_portu()
    os.environ.setdefault("PEMF_HEADLESS", "1")
    publish_bind_host(args.host)
    publish_bind_port(args.port)
    apply_discovery_choice(args)

    app_data_dir = get_app_data_directory()
    _configure_logging(app_data_dir, args.log_level)
    _install_crash_handler(app_data_dir)
    logger = logging.getLogger("backend_service")
    if _port_uyarisi:
        logger.warning(_port_uyarisi)
    logger.info("PEMF backend service starting: host=%s port=%s", args.host, args.port)
    # KD madde 0: kamera açılış ayarının ETKİN değeri (donmuş EXE'de de dosyanın başındaki `setdefault` geçerli mi — saha tanısı).
    logger.info(
        "kamera: OPENCV_VIDEOIO_MSMF_ENABLE_HW_TRANSFORMS=%s",
        os.environ.get("OPENCV_VIDEOIO_MSMF_ENABLE_HW_TRANSFORMS"),
    )
    _veri_koku_ag_uyarisi(app_data_dir, logger)  # Y118: ağ paylaşımındaki veri kökü — günlük (+ arayüz: /api/health)

    # Opsiyonel uzaktan hata-izleme (audit B-5.1) — yalnız PEMF_SENTRY_DSN set + sentry-sdk varsa.
    try:
        from pemf_backend.maintenance.telemetry import init_telemetry

        init_telemetry()
    except Exception:
        logger.debug("Telemetri init atlandı", exc_info=True)
    # ⚠️ SIRA ONEMLI — TOPARLAMA ONCE. Eskiden `_harden_secret_file_acls` once kosuyordu ve
    # `*.plain.bak` dosyalarini SYSTEM+Administrators'a kilitliyordu; hemen ardindan gelen
    # yarim-goc toparlamasi kendi kilitledigimiz dosyayi acamayip `[Errno 13]` ile dusuyor,
    # yerine SABLON konuyor ve klinik gecmisi BOS gorunuyordu (urunde OLCULDU 2026-09-13).
    # Toparlama, kilitlemeden ONCE kosar; kilitleme sonrasinda zaten yerinde duran dosyalara
    # uygulanir.
    _initialize_database_safe(logger)
    _harden_secret_file_acls(app_data_dir, logger)
    _log_pairing_info(logger)
    _lan_erisim_gecisi(logger)

    event_bus = get_event_bus()
    core = HeadlessCore(
        app_data_dir,
        api_port=args.port,
        start_headless_services=not args.no_headless_services,
        ensure_mosquitto=not args.no_mosquitto_ensure,
        event_bus=event_bus,
    )
    api_server = _wire_api_server(core)

    # Başlangıç mutabakatı + opsiyonel alt sistemler — hepsi best-effort (biri patlarsa servis yine kalkar).
    _start_startup_reconcile(api_server, logger)
    _start_cloud_sync(logger)
    _start_db_maintenance(core, logger)
    _maybe_start_tunnel(args.port, logger)
    _start_update_checker_safe(logger)
    # ⚠️ SIRA: client kontrolünden SONRA (sahip kararı 2026-09-22). Firmware uyumu
    #    client sürümüne bağlı; o belli olmadan karar verilemez.
    # ⚠️ D1.121 (B-1.5): karar burada VERİLMEZ, kurulur — ilk STM el sıkışmasında (`hardware.stm.connected`) verilir.
    _donanim_guncellemesi_kur(core, logger, event_bus)
    # ESP bobinleri (6-8) PEMF-Gateway WiFi'sine bağlanır → backend ile BİRLİKTE açılmalı.
    _start_hotspot_safe(logger)
    # ⚠️ A9 — SIRA ÖNEMLİ, ÖLÇÜLEREK KONDU. torch, ISITMA THREAD'LERİNDEN ÖNCE ve SENKRON
    # kurulur (ölçüm 1,92 sn). `_start_ai_warmup_safe` `ai-warmup` daemon'ını başlatır; o
    # thread `pemf_ai.inference_cat_sound` → `import torch` yapar. İzci ölçümü (2026-09-20):
    #     1.500 sn  ai-warmup    pemf_ai.inference_cat_sound
    #     1.547 sn  MainThread   torch
    # İki taraf aynı anda torch kurarken biri `sys.modules`'tan yarım modülü siliyor →
    # `KeyError: 'sympy.assumptions.cnf'` (modül adı koşumdan koşuma DEĞİŞİYOR) → torch
    # yarım kalıyor → süreç boyunca HER AI ucu `NameError: _C` ile 500.
    # ⚠️ Bu satırı `_start_ai_warmup_safe`in ALTINA almak arızayı aynen geri getirir.
    from pemf_backend.ai.heavy_import import torch_isit as _torch_isit

    _torch_isit()
    # Ses hattının JIT maliyetini kullanıcı profil seçerken öde (bkz. fonksiyon notu).
    _start_ai_warmup_safe(logger)

    server = _build_server(api_server.app, args)
    _install_signal_handlers(server, logger, api_server)

    try:
        server.run()
        return 0
    except Exception:
        logger.exception("Backend service crashed")
        return 1
    finally:
        _shutdown(logger, api_server, core, event_bus)


if __name__ == "__main__":
    raise SystemExit(main())
