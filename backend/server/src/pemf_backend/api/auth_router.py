# Author: mertaygn, cglrgrkn
"""Auth uçları (refactor B1: api_server.py'den ayrıldı — modüler router).

Davranış BİREBİR korunur. TEMASSIZ uzaktan-erişim token akışı:
- GET  /api/auth/token    — YEREL/LAN istemcisine cihaz api_token'ı (uzak/tünel → 403).
- POST /api/auth/exchange — 6-haneli pairing kodunu token'la takas (tünelden de erişilir;
                            kod=kimlik, auth-exempt; kaba-kuvvete karşı throttle).

2026-08-06 eklendi — MASAÜSTÜ OTURUM DEVRİ (çift giriş yok):
- POST/GET/DELETE /api/auth/desktop-session — Tauri client'ın Supabase oturumunu backend'e
  devretmesi; uygulama onu alıp kendi giriş ekranını atlar. YALNIZ BELLEKTE + SADECE loopback.

api_server iç durumuna BAĞIMLI DEĞİL: yalnız `pemf_backend.security.auth` + `pemf_backend.security.secrets_manager`
fonksiyonları (fonksiyon-içi import, api_server'daki gibi). `_exchange_throttle` bu uca
özeldi → route ile birlikte taşındı (aliaslama gerekmez). Yollar/yanıtlar/gövde aynen korunur.
"""

import asyncio
import hashlib
import json
import logging
import os
import re as _re
import threading
import time as _time

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response

from pemf_backend.security import access_store, module_gate

router = APIRouter(tags=["auth"])


@router.get("/api/auth/token")
async def _get_auth_token(request: Request):
    """TEMASSIZ uzaktan-erişim: YEREL/LAN istemcisine cihazın api_token'ını verir. Mobil app aynı
    WiFi'deyken token'ı çeker + saklar → farklı ağda tünel üzerinden gönderir (X-API-Key / ?token=).
    UZAK (Cloudflare tünel) istek → 403: token YALNIZ yerel ağdan alınabilir = güvenli (operatör
    token girmez, vet-dostu). Auth alanı kaldırıldığından uzaktan auth aksi halde imkânsızdı."""
    try:
        from pemf_backend.security.auth import (
            capraz_kokenli_mi,
            eslesmemis_govdesi,
            get_api_token,
            is_local_request,
            is_loopback_request,
        )

        _h = request.headers
        _via_proxy = bool(_h.get("cf-connecting-ip") or _h.get("cf-ray") or _h.get("x-forwarded-for"))
        _host = request.client.host if request.client else ""
        if not is_local_request(_host, _via_proxy):
            return Response(
                status_code=403,
                content=_json_govde(ceviri.t("oturum.hata.tokenYerel")),
                media_type="application/json",
            )
        # ⚠️ LE1 c1 (istem 68 · Y329): genel anahtar YALNIZ cihazın kendi ekranına (loopback). Eskiden klinik ağındaki HER cihaz bu
        # uçtan anahtarı sessizce alıyordu (yayındaki üç istemci sağlık yoklamasında — ölçüldü). LAN cihazı anahtarı yalnız
        # EŞLEŞTİRMEYLE (`/api/auth/exchange`, cihaz ekranındaki kod) alır; ileti eylem söyler, `kod` arayüzde rehberi açar.
        # GI3 · GI2-A.1 / GB-A1: loopback DIŞI Origin'li tarayıcı isteği (LAN sayfası cihazda açılmış) anahtarı ALAMAZ.
        if not is_loopback_request(_host, _via_proxy) or capraz_kokenli_mi(_h):
            return Response(
                status_code=403,
                content=json.dumps(eslesmemis_govdesi(ceviri.istekten_dil(request)), ensure_ascii=False),
                media_type="application/json",
            )
        # ⚠️ E2-4.1 (2-E incelemesi · Ö.4-Y8): sır deposu soğuk / okunamazken `get_api_token` `icacls` (alt süreç, 10 sn zaman
        # aşımı) ve dosya G/Ç'si yapar; satır içi koşunca olay döngüsü donuyor, o sürede ACİL DURDUR dağıtılamıyordu (3 sn'lik
        # icacls → 6,1 sn ölçüldü). Döngü dışında koşar. Kapı: backend/server/tests/test_auth_ends_secret_error_no_estop_delay_E2_4_1.py
        return {"token": await asyncio.to_thread(get_api_token)}
    except Exception:
        logging.exception("auth token endpoint hatasi")
        return Response(
            status_code=500, content=_json_govde(ceviri.t("oturum.hata.tokenAlinamadi")), media_type="application/json"
        )


# ══════════════════════════════════════════════════════════════════════════════════════════
# MASAÜSTÜ OTURUM DEVRİ (E-özelliği, 2026-08-06) — ÇİFT GİRİŞ YOK
#
# Akış: Tauri client Supabase ile giriş yapar → oturumu buraya POST eder → web/mobil uygulama
# GET ile alır ve KENDİ giriş ekranını ATLAR. DELETE = çıkış.
#
# ⚠️ OTURUM YALNIZ BELLEKTE. Diske YAZILMAZ: `security/secrets_manager.py` (pemf_secrets.json)
# KULLANILMAZ — o KALICI yazar ve Supabase access/refresh token'ı diske düşürmek, tokeni
# işletim-sistemi korumalı depoda tutan client tarafındaki kalıcılığı anlamsız kılardı.
# SONUÇ (KASITLI): backend yeniden başlarsa oturum KAYBOLUR; client açılışta yeniden devreder.
#
# ⚠️ SADECE 127.0.0.1/::1. `is_local_request` KULLANILMAZ — o LAN'ı da yerel sayar (bkz.
# security/auth.py::is_loopback_request gerekçesi).
#
# ⚠️ Token'lar HİÇBİR seviyede loglanmaz (ne INFO ne DEBUG); hata yolunda `logging.exception`
# yerine sabit kısa mesaj kullanılır — traceback istek gövdesini taşıyabilir.
#
# NOT: `security/auth.py::_EXEMPT_PREFIXES`e KASITLI OLARAK EKLENMEDİ. Klinik profilinde
# (PEMF_API_HOST=0.0.0.0) loopback zaten middleware'de auth-muaf → launcher token'sız çalışır;
# sunucu profilinde (loopback-bind + REQUIRE_AUTH=1) cihaz-token istenmesi DOĞRU davranıştır.
# ══════════════════════════════════════════════════════════════════════════════════════════
_desktop_session: dict = {}
_desktop_lock = threading.Lock()

# 2.4.5 #40: başlatıcı, internetliyken doğruladığı hesabı internetsizken yerelde açabilir. Şifresi değişen, silinen ya da çıkış yapan
# hesabın o kaydı silinsin diye GET bu iki alanı taşır (hesabın e-postası + bildirimin anı, Unix sn). Başlatıcı ~60 sn'de bir okur; bu
# yüzden araya giren yeni devir alanları DÜŞÜRMEZ (yoksa çıkıştan hemen sonra başka hesapla girilince kayıt kalırdı).
_SIL_ALANLARI = ("cevrimdisi_sil", "cevrimdisi_sil_an")


def offline_account() -> str:
    """Bu bilgisayarın ekranında internetsiz açılmış hesabın e-postası (şifreyi başlatıcı eşleştirdi); yoksa ""."""
    with _desktop_lock:
        return str(_desktop_session.get("email") or "").strip().lower() if _desktop_session.get("cevrimdisi") else ""


def _desktop_yaz(yeni: dict, silinecek: str) -> None:
    """Devir sözlüğünü baştan kur (`_desktop_lock` ALTINDA çağrılır); `silinecek` boşsa bekleyen silme bildirimi korunur."""
    if silinecek:
        bildirim = dict(zip(_SIL_ALANLARI, (silinecek, int(_time.time())), strict=True))
    else:
        bildirim = {k: _desktop_session[k] for k in _SIL_ALANLARI if k in _desktop_session}
    _desktop_session.clear()
    _desktop_session.update(yeni | bildirim)


# 2.4.5 #2: bellekteki bildirim, başlatıcı okumadan sunucu çökerse kayboluyordu ve eski şifre internetsiz açmayı sürdürüyordu. Bu yüzden
# başlatıcının verdiği dosyaya da yazılır; başlatıcı kaydı silince dosyayı kaldırır (Rust: `offline_account::isaretleri_uygula`).
_SIL_DOSYASI_ENV = "PEMF_CEVRIMDISI_SIL_DOSYASI"
_sil_dosyasi_lock = threading.Lock()


_SIL_DENEME = 20


def _isarete_ekle(yol: str, yeni: dict) -> None:
    """Dosyadaki işarete `yeni`yi ekler (atomik). Okunamayan / yazılamayan dosyada OSError; yok ya da bozuksa baştan yazılır."""
    try:
        with open(yol, encoding="utf-8") as f:
            isaret = json.load(f)
    except (FileNotFoundError, ValueError):
        isaret = None
    with open(yol + ".tmp", "w", encoding="utf-8") as f:
        json.dump((isaret if isinstance(isaret, dict) else {}) | yeni, f)
    os.replace(yol + ".tmp", yol)


def _sil_isareti_birak(eposta: str, cikis: bool = False) -> None:
    """Dosya `{hesabın özeti: an}` taşır (e-posta, şifre, jeton YOK); çıkışta ayrıca `"cikis": an` — başlatıcı «Beni hatırla» kaydını yalnız
    onu görünce siler (şifre değişikliği silmez). Yol yoksa (eski başlatıcı) iş yok; yazılamazsa çıkış yine olur."""
    yol = os.environ.get(_SIL_DOSYASI_ENV, "").strip()
    if not (yol and eposta):
        return
    ozet = hashlib.sha256(eposta.encode("utf-8", "replace").lower()).hexdigest()
    yeni = dict.fromkeys([ozet, "cikis"] if cikis else [ozet], int(_time.time()))
    with _sil_dosyasi_lock:
        # #Z4: başlatıcı işareti okuyup silerken dosyayı kapalı tutar (birkaç ms) → iki bildirimden biri kaybolmasın diye beklenir.
        for kalan in range(_SIL_DENEME, 0, -1):
            try:
                _isarete_ekle(yol, yeni)
                return
            except OSError as e:
                if kalan == 1:
                    logging.warning("internetsiz acilisi silme isareti diske yazilamadi (%s)", type(e).__name__)
                else:
                    _time.sleep(0.05)


# Bellek hijyeni: yerel de olsa sınırsız gövde kalıcı bir bellek sızıntısı olurdu (backend
# aylarca ayakta kalan bir servis). Supabase JWT'si ~1-2 KB → 8 KB fazlasıyla yeterli.
_DESKTOP_MAX_FIELD = 8 * 1024

# CORS SIZINTISINA KARŞI (savunmanın ikinci katmanı): soket-IP loopback olsa bile istek
# KULLANICININ TARAYICISINDAN gelebilir. api_server.py varsayılan `_LAN_ORIGIN_REGEX`
# 192.168/10/172.16/*.local kökenlerine ACAO veriyor → LAN'daki kötücül bir sayfa
# fetch('http://127.0.0.1:8000/api/auth/desktop-session') ile YANITI OKUYABİLİRDİ.
# Origin YOKSA geç (Tauri/reqwest yerel istemci başlık göndermez); VARSA yalnız loopback kökeni.
_LOOPBACK_ORIGIN_RE = _re.compile(
    r"^https?://(localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[::1\])(:\d+)?$", _re.IGNORECASE
)


def _desktop_403() -> Response:
    """HER çağrıda TAZE Response — tek bir modül-düzeyi nesneyi paylaşmak, ara katmanların
    (güvenlik başlıkları/CORS) aynı nesnenin başlıklarını istekler arası mutasyona uğratmasına
    yol açar. Bu dosyadaki öteki hata yanıtları da aynı desende (her dönüşte yeni Response)."""
    return Response(
        status_code=403,
        content=_json_govde(ceviri.t("oturum.hata.masaustuYerel")),
        media_type="application/json",
    )


def _desktop_forbidden(request: Request) -> bool:
    """Uç sıkı-loopback + Origin denetimini geçemiyorsa True (403 dönülmeli)."""
    _h = request.headers
    _via_proxy = bool(_h.get("cf-connecting-ip") or _h.get("cf-ray") or _h.get("x-forwarded-for"))
    from pemf_backend.security.auth import is_loopback_request

    if not is_loopback_request(request.client.host if request.client else "", _via_proxy):
        return True
    origin = (_h.get("origin") or "").strip()
    if origin and not _LOOPBACK_ORIGIN_RE.match(origin):
        return True
    return False


@router.post("/api/auth/desktop-session")
async def _set_desktop_session(request: Request):
    """Client → backend: Supabase oturumunu devret. Gövde: {access_token, refresh_token, email, expires_at}.

    2.4.5 #40 — jetonsuz ikinci biçim: {"cevrimdisi": true, "email": …}. Başlatıcı internetsizken e-posta + şifreyi bu bilgisayardaki son
    başarılı girişle eşleştirdi; arayüz hesabı yerelde açar, bulut işleri yeniden giriş ister. Gerçek (jetonlu) oturumu EZMEZ.
    Ek alan `cevrimdisi_sil` (arayüz gönderir): bu hesabın şifresi değişti ya da hesap silindi (bkz. `_SIL_ALANLARI`).

    Gövde pydantic MODELİYLE ALINMAZ: bir tip uyuşmazlığında (ör. Supabase `expires_at`'i sayı
    gönderir, model `str` beklerdi) FastAPI'nin 422'si GİRDİYİ yanıta geri yansıtır → token
    hem yanıt gövdesine hem de istemci loglarına sızardı. Elle çözülüp str'e zorlanıyor:
    doğrulama HİÇ patlamaz."""
    if _desktop_forbidden(request):
        return _desktop_403()
    try:
        body = await request.json()
    except Exception:
        body = {}
    if not isinstance(body, dict):
        body = {}

    def _s(key: str) -> str:
        v = body.get(key)
        return "" if v is None else str(v)

    access = _s("access_token")
    yerel = not access and body.get("cevrimdisi") is True and bool(_s("email").strip())
    if not access and not yerel:
        return Response(
            status_code=422,
            content=_json_govde(ceviri.t("oturum.hata.accessTokenGerekli")),
            media_type="application/json",
        )
    exp = body.get("expires_at")
    exp_val = exp if isinstance(exp, (int, float)) and not isinstance(exp, bool) else _s("expires_at")
    oturum = {"access_token": access, "refresh_token": _s("refresh_token"), "email": _s("email"), "expires_at": exp_val}
    if yerel:
        oturum = {"cevrimdisi": True, "email": _s("email")}
    silinecek = _s("cevrimdisi_sil").strip()
    if any(isinstance(v, str) and len(v) > _DESKTOP_MAX_FIELD for v in (*oturum.values(), silinecek)):
        return Response(
            status_code=413, content=_json_govde(ceviri.t("oturum.hata.alanlarBuyuk")), media_type="application/json"
        )
    with _desktop_lock:
        if not (yerel and _desktop_session.get("access_token")):
            _desktop_yaz(oturum, silinecek)
    await asyncio.to_thread(_sil_isareti_birak, silinecek)
    await asyncio.to_thread(access_store.forget, silinecek)
    if access and module_gate.KIP != "kapali":
        access_store.refresh_soon(access)  # giriş, hesap değişimi, açılış: hak bilgisi ilk istekten önce okunsun
    # Token DEĞİL, yalnız devrin GERÇEKLEŞTİĞİ loglanır (tanı için yeterli, sızıntı yok).
    logging.info("masaustu oturumu devralindi (e-posta var=%s, cevrimdisi=%s)", bool(oturum["email"]), yerel)
    return {"ok": True}


@router.get("/api/auth/desktop-session")
async def _get_desktop_session(request: Request):
    """Uygulama → backend: devredilen oturumu al (yoksa {} + HTTP 200 → 'giriş ekranını göster')."""
    if _desktop_forbidden(request):
        return _desktop_403()
    with _desktop_lock:
        return dict(_desktop_session)


@router.delete("/api/auth/desktop-session")
async def _clear_desktop_session(request: Request):
    """Çıkış — idempotent (oturum yoksa da 200; client tekrar denemek zorunda kalmasın).

    ⚠️ 2026-10-18 (auth_session.bin kaybı, sahip kararı): çıkış İŞARETİ bırakılır — sonraki GET `{"cikis": true}` döner
    (jeton YOK). Launcher'ın çekme döngüsü bunu görüp kendi "Beni hatırla" kaydını HEMEN siler; eskiden boş devri `{}`
    "oturum yok" sayıp yok sayıyor, ölü jeton diskte kalıyor ve sonraki açılışta kayıt SESSİZCE siliniyordu. Yeni devir
    (POST) sözlüğü baştan kurar → işaret kalkar. Backend yeniden başlarsa bellekteki işaret gider (`{}` ≠ çıkış), diskteki kalır
    (`_sil_isareti_birak`): sunucu başlatıcı okumadan çökse de çıkan kişi içeride kalmaz.
    2.4.5 #40: çıkış yapan hesap internetsiz de açılmasın diye adı `cevrimdisi_sil` ile bırakılır (yeni devir onu düşürmez)."""
    if _desktop_forbidden(request):
        return _desktop_403()
    with _desktop_lock:
        cikan = str(_desktop_session.get("email") or "").strip()
        _desktop_yaz({"cikis": True}, cikan)
    await asyncio.to_thread(_sil_isareti_birak, cikan, True)
    await asyncio.to_thread(access_store.forget, cikan)
    return {"ok": True}


# Kod→token takas throttle (tek-cihaz, global; kaba-kuvvete karşı).
_exchange_throttle: dict = {}  # Audit P3: trusted-IP -> {"fails","until"} (eskiden GLOBAL kova → tek saldırgan herkesi kilitliyordu)
# INC-E-12 (R243 E:G4b2): SEC-1'in kaldırdığı login / reset / admin-code uçlarına ait `_throttle_*` yardımcıları, `_THROTTLE_*` sabitleri ve
# `_safe_compare` (son çağıranları o uçlardı) SİLİNDİ — çağıransız gövdeler kapsam tabanını harcıyordu (Y439). Eşleştirme kodunun
# karşılaştırması `eslesme.kodu_tuket`te; bu dosyada kalan TEK kısıtlama takas ucunun aşağıdaki kendi kovası.
# Kapı: backend/server/tests/test_INCE12_auth_router_no_dead_helper.py


def _exchange_bucket(ip: str) -> dict:
    # Audit P3: exchange throttle per-IP → tek saldırgan tüm kullanıcıları kilitleyemesin.
    if len(_exchange_throttle) > 1000:
        now = _time.time()
        for k in [k for k, v in _exchange_throttle.items() if v.get("until", 0.0) < now]:
            _exchange_throttle.pop(k, None)
    return _exchange_throttle.setdefault(ip or "unknown", {"fails": 0, "until": 0.0})


@router.post("/api/auth/exchange")
async def _exchange_code_for_token(request: Request):
    """TEMASSIZ UZAKTAN PAIRING: 6-haneli eşleştirme kodunu cihaz api_token'ıyla takas eder.
    Hiç LAN'a girmemiş telefon (kod-yolu) uzaktan token alabilsin diye TÜNELDEN de erişilir —
    kodun KENDİSİ kimlik (auth-exempt). Kaba-kuvvete karşı 8 hatada 60sn global kilit. Yanlış→403."""
    import time as _t

    now = _t.time()
    # Audit P3: throttle per-IP (eskiden GLOBAL kova → 8 yanlış kodla saldırgan TÜM kullanıcıları 429'da
    # tutup uzaktan-pairing'i DoS ediyordu). D3.34 (B-2.5): kova anahtarı GÜVENİLİR istemci adresi — `cf-connecting-ip`
    # yalnız loopback (cihazdaki cloudflared) / beyanlı proxy'den; eskiden başlığa KOŞULSUZ güveniliyordu → LAN'dan her
    # istekte yeni başlık = yeni kova, 8 deneme kilidi atlanıyordu.
    from pemf_backend.security.auth import istemci_adresi

    _cip = istemci_adresi(request)
    _bkt = _exchange_bucket(_cip)
    if _bkt["until"] > now:
        return Response(
            status_code=429, content=_json_govde(ceviri.t("oturum.hata.cokFazlaDeneme")), media_type="application/json"
        )
    try:
        body = await request.json()
    except Exception:
        body = {}
    code = str((body or {}).get("code") or "").strip().upper()
    from pemf_backend.security import pairing as eslesme

    # ⚠️ TE-8 (Y529-3, tezgâh 15-12: aynı kod 8 dk sonra ikinci istemciyi eşleştirdi): kod TEK KULLANIMLIK — karşılaştırma + tüketim
    # (yeni kod: ekran + sır + bulut) `eslesme.kodu_tuket`te AYNI kilitte; LAN ve uzak (tünel) yolu bu uçtan geçer. Sır deposu okuması /
    # yazımı olay döngüsü DIŞINDA (E2-4.1 · Ö.4-Y8). Kod harcanamıyorsa anahtar VERİLMEZ (fail-closed — yoksa kod yeniden kullanılırdı).
    try:
        tuketildi = await asyncio.to_thread(eslesme.kodu_tuket, code)
    except Exception:
        logging.exception("exchange: eslestirme kodu tuketilemedi — eslestirme YAPILMADI")
        return Response(
            status_code=503, content=_json_govde(ceviri.t("oturum.hata.kodTuketilemedi")), media_type="application/json"
        )
    if not tuketildi:
        _bkt["fails"] += 1
        if _bkt["fails"] >= 8:
            _bkt["until"] = now + 60.0
            _bkt["fails"] = 0
        return Response(
            status_code=403, content=_json_govde(ceviri.t("oturum.hata.eslestirmeKodu")), media_type="application/json"
        )
    _bkt["fails"] = 0
    # ⚠️ LE1 (istem 68 · Y329): doğru kod artık CİHAZA ÖZEL anahtar verir (eskiden cihazın TEK genel anahtarı → bir telefonu
    # kaldırmak imkânsızdı). Kayıt (`pemf_backend.security.pairing`) diske yalnız özet yazar; yazım `icacls` koşabilir → olay döngüsü DIŞINDA
    # (E2-4.1 · Ö.4-Y8). `ad`: istemcinin verdiği cihaz adı; eski istemci göndermez → tarayıcı / uygulama kimliği (yalnız liste için).
    ad = _istemci_cihaz_adi((body or {}).get("ad")) or str(request.headers.get("user-agent") or "")
    try:
        anahtar, kayit = await asyncio.to_thread(eslesme.eslestir, ad)
        sir = await asyncio.to_thread(
            eslesme.cozumleme_sirri
        )  # LE1 f: uzaktan kimlikle çözümleme sırrı (bulut sırrı DEĞİL)
    except eslesme.KayitDolu:
        return Response(
            status_code=409,
            content=_json_govde(ceviri.t("kimlik.hata.eslesmeKaydiDolu", azami=eslesme.AZAMI_CIHAZ)),
            media_type="application/json",
        )
    except Exception:
        logging.exception("exchange eslestirme kaydi yazilamadi")
        return Response(
            status_code=500, content=_json_govde(ceviri.t("oturum.hata.tokenAlinamadi")), media_type="application/json"
        )
    # S-242.3 / TE-2 (kök 15-12): telefon anahtarı CİHAZINA bağlayarak saklar (anahtar halkası) — tek yuvada başka cihazla eşleşmek
    # öncekinin anahtarını eziyordu (09-12 LattePanda → 11-12 PC 401 → 15-12 LattePanda 401). Kimlik yalnız DOĞRU kodla gelen yanıtta:
    # kodu çözen telefon onu zaten bilir (LAN `/api/health` · uzak kayıt çözümlemesi).
    try:
        from pemf_backend.common.path_utils import get_unique_device_id

        cihaz_kimligi = str(get_unique_device_id() or "")
    except Exception:
        cihaz_kimligi = ""
    _yeni_eslesme_bildir(kayit)
    return {"token": anahtar, "cihaz": kayit, "eslestirmeSirri": sir, "deviceId": cihaz_kimligi}


def _yeni_eslesme_bildir(kayit: dict) -> None:
    """TE-8 (Y529-3): HER yeni eşleşmede cihaz ekranında görünür UYARI bildirimi (iki dilde; kod / anahtar YOK) — sahibin haberi olmadan
    cihaz eklenemesin. DS-05 (BLD-8): eşleşmiş telefonlara da gider (Güvenlik kanalı). Günlük satırı `eslesme.eslestir`te ("Eşleştirildi: …",
    S-242.3 (e)). Bildirim takası ASLA düşürmez."""
    try:
        from pemf_backend.api import api_server
        from pemf_backend.device import live_state

        ad = str(kayit.get("ad") or "") or "-"
        kimlik = str(kayit.get("kimlik") or "")[:8]
        api_server._bildir(
            lambda d: ceviri.t("bildirim.yeniEslesme", dil=d, ad=ad, kimlik=kimlik),
            "warning",
            meta=live_state.cihaz_meta("BLD-8"),
        )
    except Exception:
        logging.exception("yeni eslesme bildirimi gonderilemedi (eslesme TAMAM)")


def _eslesme_kaldirildi_bildir(ad: str, kimlik: str) -> None:
    """Y778 (2): eşleşmiş telefon silinince de cihaz ekranına ve ÖTEKİ telefonlara haber (Güvenlik kanalı; kaldırılanın soketi zaten
    kapandı). `olay` cihaza özgü: bir dakika içinde önce eşleşip sonra kaldırılan cihazın iki haberi birbirine karışmaz. Kaldırmayı ASLA
    düşürmez."""
    try:
        from pemf_backend.api import api_server
        from pemf_backend.device import live_state

        kisa = str(kimlik or "")[:8]
        api_server._bildir(
            lambda d: ceviri.t("bildirim.eslesmeKaldirildi", dil=d, ad=ad or "-", kimlik=kisa),
            "warning",
            meta=live_state.cihaz_meta("BLD-8", olay=f"kaldirildi:{kisa}"),
        )
    except Exception:
        logging.exception("eslesme kaldirildi bildirimi gonderilemedi (kaldirma TAMAM)")


def _istemci_cihaz_adi(ad) -> str:
    """S-242.4: istemcinin verdiği cihaz adı YALNIZ geçerliyse (metin, kırpılmış 1–64 karakter, denetim / biçim karakteri YOK) — değilse ""
    (çağıran eski davranışa, tarayıcı / uygulama kimliğine düşer; eşleşme adı yüzünden REDDEDİLMEZ)."""
    import unicodedata

    if not isinstance(ad, str):
        return ""
    ad = ad.strip()
    if not ad or len(ad) > 64 or any(unicodedata.category(ch) in ("Cc", "Cf") for ch in ad):
        return ""
    return ad


# ══════════════════════════════════════════════════════════════════════════════════════════
# LE1 b — EŞLEŞMİŞ CİHAZLAR (cihaz ekranında liste + Kaldır). YALNIZ cihazın kendisinden (`cihazin_kendisinden_mi` — loopback;
# tünel / LAN, eşleştirilmiş telefon dahil, 403): telefon kendi ya da başkasının eşleştirmesini yönetemez. Kaldırılan anahtar
# ANINDA 401 (kayıt + önbellek aynı yazımda). Anahtar / özet DÖNMEZ — yalnız kimlik, ad, tarih.
# ══════════════════════════════════════════════════════════════════════════════════════════
def _cihaz_ekrani_degil(request: Request):
    from pemf_backend.security.auth import cihazin_kendisinden_mi

    if cihazin_kendisinden_mi(request):
        return None
    return Response(
        status_code=403, content=_json_govde(ceviri.t("kimlik.hata.yalnizCihazEkrani")), media_type="application/json"
    )


@router.get("/api/auth/eslesmis-cihazlar")
async def _eslesmis_cihazlar(request: Request):
    red = _cihaz_ekrani_degil(request)
    if red is not None:
        return red
    from pemf_backend.security import pairing as eslesme

    try:
        cihazlar = await asyncio.to_thread(eslesme.listele)
    except Exception:
        logging.exception("eslesmis cihaz listesi okunamadi")
        return Response(
            status_code=503,
            content=_json_govde(ceviri.t("kimlik.hata.eslesmeKaydiOkunamiyor")),
            media_type="application/json",
        )
    # TE-8 (Y529-3): kod her başarılı eşleşmede yenilenir → cihaz ekranı (5 sn'lik liste yoklaması) güncel kodu buradan da alır (GEÇ GELEN
    # VERİ). Bu uç YALNIZ cihazın kendi ekranına açık (kod `/api/health` `pairingCode` ile aynı kural); okunamazsa alan yok (liste AYNEN).
    # INC-E-31 (1) (R4a-8 R4a8-1 / VG-2): ortak `to_thread` havuzu DEĞİL — INC-D-28'in tek uçuşlu daemon + süre sınırı (ekran bu ucu 5 sn'de
    # bir yoklar; asılı diskte her yoklama bir havuz işçisini sonsuza dek tutuyordu). Sınırda / hatada None → `kod` alanı yok, liste AYNEN.
    from pemf_backend.api.system_router import _eslesme_kodu_dongu_disi

    kod = await _eslesme_kodu_dongu_disi()
    if kod is None:
        logging.warning("eslestirme kodu okunamadi / sure siniri (liste yine doner)")
        return {"cihazlar": cihazlar}
    return {"cihazlar": cihazlar, "kod": kod}


@router.post("/api/auth/eslestirme-kodu/yenile")
async def _eslestirme_kodunu_yenile(request: Request):
    """LE1 S-LE.3 (sahip 28-11): cihaz ekranında "Eşleştirme kodunu yenile" — YALNIZ cihazın kendisinden ve bilinçli JSON isteğiyle
    (çapraz köken basit POST kodu değiştiremesin). Eski kod hemen geçersiz; eşleşmiş telefonlar etkilenmez. Sır deposu yazımı `icacls`
    koşabilir → olay döngüsü DIŞINDA (E2-4.1)."""
    red = _cihaz_ekrani_degil(request)
    if red is not None:
        return red
    if (request.headers.get("content-type") or "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(status_code=415, detail=ceviri.t("kimlik.hata.kaldirJson"))
    from pemf_backend.security import pairing as eslesme

    try:
        yeni = await asyncio.to_thread(eslesme.kodu_yenile)
    except Exception:
        logging.exception("eslestirme kodu yenilenemedi")
        return Response(
            status_code=503, content=_json_govde(ceviri.t("kimlik.hata.kodYenilenemedi")), media_type="application/json"
        )
    return {"kod": yeni}


@router.post("/api/auth/eslesmis-cihazlar/{kimlik}/kaldir")
async def _eslesmeyi_kaldir(kimlik: str, request: Request):
    red = _cihaz_ekrani_degil(request)
    if red is not None:
        return red
    # Çapraz köken (cihazdaki tarayıcıda açılmış kötü sayfa) "basit POST"la eşleştirme kaldıramasın: yalnız bilinçli JSON isteği
    # (Sıfırla emsali `estop_mandalini_sifirla`; envanter kapısı backend/server/tests/test_simple_post_accepting_ends_inventory_D5.py).
    if (request.headers.get("content-type") or "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(status_code=415, detail=ceviri.t("kimlik.hata.kaldirJson"))
    from pemf_backend.security import pairing as eslesme

    def _kaldir():
        # Y778 (2): haber cihazın ADINI söyler → ad silmeden ÖNCE okunur (okunamazsa kaldırma yine yapılır, haber adsız gider).
        try:
            ad = next((str(c.get("ad") or "") for c in eslesme.listele() if c.get("kimlik") == kimlik), "")
        except Exception:
            ad = ""
        return eslesme.kaldir(kimlik), ad

    try:
        kaldirildi, _ad = await asyncio.to_thread(_kaldir)
    except Exception:
        logging.exception("eslesme kaldirilamadi")
        return Response(
            status_code=503,
            content=_json_govde(ceviri.t("kimlik.hata.eslesmeKaydiOkunamiyor")),
            media_type="application/json",
        )
    if not kaldirildi:
        return Response(
            status_code=404,
            content=_json_govde(ceviri.t("kimlik.hata.eslesmeBulunamadi")),
            media_type="application/json",
        )
    # SHP-6 (istem 136 G1): kaldırılan telefonun AÇIK canlı soketi HEMEN kapanır (anahtar yalnız bağlanırken denetleniyordu → canlı
    # yayın sürüyordu). Öteki telefonların soketleri ve ACİL DURDUR (anahtarsız) etkilenmez. Kapatma hatası kaldırmayı geri almaz.
    try:
        from pemf_backend.device import live_state

        live_state.ws_eslesme_kapat(kimlik)
    except Exception:
        logging.exception("SHP-6: kaldirilan eslesmenin canli soketleri kapatilamadi (eslesme KALDIRILDI)")
    _eslesme_kaldirildi_bildir(_ad, kimlik)
    return {"ok": True, "kimlik": kimlik}


# ── Operatör hesapları: e-posta/şifre KAYIT + GİRİŞ (yerel; PBKDF2). AUTH-EXEMPT (kullanıcı-katmanı cihaz-
# token'dan bağımsız; cihaz-token tüm GERÇEK API aksiyonlarını yine de gate'ler). Kayıt = ANINDA giriş. ──
from pydantic import BaseModel

from pemf_backend.common import translate as ceviri


def _json_govde(mesaj: str, alan: str = "detail", **ek) -> str:
    """Hata gövdesi (JSON) — iletisi isteğin dilinde; TR (ASCII) bayt bayt eskisiyle aynı."""
    return json.dumps({**ek, alan: mesaj}, separators=(",", ":"))


# ─────────────── CİHAZ OPERATÖRLERİ: tek makine, çoklu veteriner (2026-08-08) ───────────────
# Bir kliniği 3-4 veteriner paylaşıyor ama uygulamaya TEK e-postayla giriliyordu → her kayda
# AYNI `operator_email` yazılıyor, "Benim Hastalarım / Tüm Klinik" ayrımı anlamsız kalıyordu.
# Kimlik bir kez Supabase ile doğrulanır (client girişi), sonraki geçişler yerel PIN ile
# ÇEVRİMDIŞI yapılır — internetsiz klinikte de operatör değişebilmeli.


def _yetki_iste(request: Request) -> None:
    """Operatör kaydı/çıkarma kapısı — LAN muafiyeti YOK (bkz. security/auth.enforce_privileged)."""
    from pemf_backend.security.auth import enforce_privileged

    enforce_privileged(request)


def _cihaz_ekrani_iste(request: Request) -> None:
    """INC-E-20 (R4 artımlı R4a-4 · Y634): hekim kaydını ÇIKARMAK yalnız cihazın KENDİ ekranından (loopback; tünel / ters-proxy SAYILMAZ,
    eşleşmiş telefonun cihaz anahtarı KABUL EDİLMEZ — `auth.cihazin_kendisinden_mi`). Eskiden `enforce_privileged` (loopback VEYA cihaz
    anahtarı) yetiyordu: hiçbir istemcinin çağırmadığı bu uçla eşleşmiş HER telefon bir hekimin PIN kaydını silip ardından `enroll` ile
    AYNI e-postayı kendi PIN'iyle açabilirdi (iki adımda kimlik ele geçirme). Uç KALDIRILMADI: cihazın kendisi (yerel yönetim, testler)
    kullanır; arayüzde eylem yok."""
    from pemf_backend.security.auth import cihazin_kendisinden_mi

    if not cihazin_kendisinden_mi(request):
        raise HTTPException(status_code=403, detail=ceviri.t("kimlik.hata.operatorCikarmaCihazdan"))


class _OperatorEnroll(BaseModel):
    email: str = ""
    display_name: str = ""
    pin: str = ""
    # ⚠️ 2026-08-09: MEVCUT bir kaydın PIN'ini değiştirmek ESKİ PIN ister (bkz. auth_db).
    # Yeni kayıtta boş bırakılır.
    eski_pin: str = ""


class _OperatorPin(BaseModel):
    email: str = ""
    pin: str = ""


class _OperatorRemove(BaseModel):
    email: str = ""


@router.get("/api/operators")
async def _operators_list():
    """Bu cihazda kayıtlı operatörler (hızlı geçiş listesi). SIR İÇERMEZ."""
    from pemf_backend.security.auth_db import get_auth_db

    # ⚠️ B2-1.1 / B2-3.2 (2-B incelemesi): okunamayan liste 200 `[]` DEĞİL — boş liste "operatörsüz klinik" (Kural 2)
    # demektir; arayüz "bilinmiyor"u ondan ayırabilsin (B2-3.1).
    try:
        veri = await asyncio.to_thread(get_auth_db().list_operators, True)
    except Exception:
        from pemf_backend.security.auth import KIMLIK_DB_BASLIGI, kimlik_db_okunamiyor_metni

        # Y113: arıza + çare
        raise HTTPException(status_code=503, detail=kimlik_db_okunamiyor_metni(), headers=KIMLIK_DB_BASLIGI) from None
    return {"ok": True, "data": veri}


@router.post("/api/operators/enroll")
async def _operators_enroll(payload: _OperatorEnroll, request: Request):
    """Operatörü bu cihaza kaydet / PIN'ini güncelle.

    ⚠️ Bu uç KİMLİK DOĞRULAMAZ: çağıran (client) Supabase girişini ZATEN yapmış olmalıdır.
    Amaç kimlik kanıtlamak değil, doğrulanmış kimliğe hızlı-geçiş PIN'i bağlamaktır.
    """
    _yetki_iste(request)
    from pemf_backend.security.auth_db import get_auth_db

    # PBKDF2 200k tur → event-loop'u bloklama (register ucundaki P1 dersinin aynısı).
    ok, err = await asyncio.to_thread(
        get_auth_db().enroll_operator, payload.email, payload.display_name, payload.pin, payload.eski_pin
    )
    if not ok:
        if err == "locked":
            raise HTTPException(status_code=423, detail=ceviri.t("kimlik.hata.operatorKilitli"))
        if err == "wrong_old_pin":
            # 401: kimlik kanıtlanamadı. Mevcut bir kaydın PIN'i sahibi olmadan değiştirilemez.
            raise HTTPException(status_code=401, detail=ceviri.t("kimlik.hata.epostaKayitli"))
        mesaj = {
            "invalid_email": ceviri.t("kimlik.hata.gecersizEposta"),
            "invalid_pin": ceviri.t("kimlik.hata.pinHane"),
        }.get(err, ceviri.t("kimlik.hata.operatorKaydedilemedi"))
        raise HTTPException(status_code=400, detail=mesaj)
    _e = (payload.email or "").strip().lower()
    # ⚠️ 2026-08-09 (Tier 1): kaydolan kişi ANINDA aktif olur (PIN yeniden sorulmaz) — dolayısıyla
    # jetonu da burada almalı. Almazsa şu tuzağa düşerdi: kayıttan sonra artık "kayıtlı operatör"
    # olduğu için jetonsuz yazmaları `cozumlenmis_operator` tarafından REDDEDİLİR ve İLK
    # operatörün tüm kayıtları sessizce SAHİPSİZ yazılırdı.
    # Denetim izi (2026-08-09, Tier 3): kimin bu cihaza operatör olarak eklendiği/PIN'inin
    # değiştirildiği, tıbbi kaydın ATFI açısından belirleyicidir. Sonradan "bu kaydı ben
    # yazmadım" denildiğinde kimliğin ne zaman ve nereden bağlandığı görülebilmelidir.
    from pemf_backend.security import audit_log as _iz
    from pemf_backend.security import operator_tokens

    _iz.yaz(
        request, "operator.enroll", operator_email=_e, scope="cihaz", detail={"pin_guncelleme": bool(payload.eski_pin)}
    )
    return {
        "ok": True,
        "email": _e,
        "operator_token": operator_tokens.uret(_e),
        "expires_in": operator_tokens.TTL_SANIYE,
    }


@router.post("/api/operators/verify")
async def _operators_verify(payload: _OperatorPin):
    """PIN doğrula → aktif operatör değişimi için izin. Hatalarda kilitlenme uygulanır."""
    from pemf_backend.security.auth_db import get_auth_db

    ok, err = await asyncio.to_thread(get_auth_db().verify_pin, payload.email, payload.pin)
    if ok:
        _e = (payload.email or "").strip().lower()
        # ⚠️ DENETİM 2026-08-09 (Tier 1): doğrulama artık BİR ŞEYE YARIYOR. Eskiden yalnız
        # `{ok, email}` dönüyordu; doğrulama ile sonraki yazmalar arasında hiçbir bağ yoktu ve
        # `operator_email` her uçta istemci beyanıydı → cihaza erişen herkes başka bir hekimin
        # adıyla seans/AI/hasta kaydı yazabiliyordu. Artık kısa ömürlü bir jeton veriliyor ve
        # yazma yollarında e-posta JETONDAN türetiliyor (bkz. pemf_backend.security.auth.cozumlenmis_operator).
        from pemf_backend.security import operator_tokens

        return {
            "ok": True,
            "email": _e,
            "operator_token": operator_tokens.uret(_e),
            "expires_in": operator_tokens.TTL_SANIYE,
        }
    if err == "locked":
        # 423 Locked: istemci "PIN yanlış" değil "kilitli" demeli (kullanıcı boşuna denemesin).
        raise HTTPException(status_code=423, detail=ceviri.t("kimlik.hata.operatorKilitli"))
    # ⚠️ 'no_operator' ile 'bad_pin' AYNI mesaj: hangi e-postaların kayıtlı olduğunu sızdırma.
    raise HTTPException(status_code=401, detail=ceviri.t("kimlik.hata.pinHatali"))


@router.post("/api/operators/lock")
async def _operators_lock(request: Request):
    """Aktif operatörü SUNUCUDA kilitle: istekteki `X-PEMF-Operator` jetonu İPTAL edilir (D2.E14 · İG-6.63).

    Eskiden "Kilitle" jetonu yalnız istemciden siliyordu; jetonu elinde tutan her kopya (ikinci sekme, eski mobil)
    kilitlenen hekimin adına kayıt yazmayı sürdürüyordu (kayan TTL ile 47,9 sa — ölçüldü). Y89: mutlak üst ömür EKLENMEZ.
    Yetki = jetonun KENDİSİ: yalnız gönderilen jeton düşer, başka bir hekim kilitlenemez. ACİL DURDUR/STOP'a DOKUNMAZ.
    Kapı: backend/server/tests/test_operator_lock_end_E14.py."""
    from pemf_backend.security import operator_tokens
    from pemf_backend.security.auth import _operator_jetonu

    jeton = _operator_jetonu(request)
    return {"ok": True, "iptal": bool(jeton) and operator_tokens.iptal(jeton)}


@router.post("/api/operators/remove")
async def _operators_remove(payload: _OperatorRemove, request: Request):
    """Operatörü cihazdan çıkar. ⚠️ Tıbbi KAYITLARI SİLMEZ (yasal saklama + klinik sürekliliği). YALNIZ cihazın kendi ekranından (INC-E-20)."""
    _cihaz_ekrani_iste(request)
    from pemf_backend.security.auth import _jeton_kimligi
    from pemf_backend.security.auth_db import get_auth_db

    # S-F2-2.3 (2-F incelemesi · Y123): iz kimin ÇIKARDIĞINI da taşır — istekte operatör jetonu varsa `cikaran`. Jeton çıkarmadan ÖNCE
    # çözülür (hekim kendini çıkarırsa jetonu aşağıda düşer); `operator_email` = çıkarılan hekim (anlamı değişmez); jetonsuz istek yazmaz.
    # Kapı: backend/server/tests/test_operator_remove_trail_has_remover_SF223.py
    cikaran = await asyncio.to_thread(_jeton_kimligi, request)
    ok = await asyncio.to_thread(get_auth_db().remove_operator, payload.email)
    if not ok:
        raise HTTPException(status_code=404, detail=ceviri.t("kimlik.hata.operatorYok"))
    # ⚠️ Jetonları da düşür: aksi hâlde cihazdan ÇIKARILMIŞ bir hekim, elindeki jeton süresi
    # dolana kadar (12 saat) onun adına kayıt yazmaya devam ederdi.
    from pemf_backend.security import operator_tokens

    operator_tokens.iptal_email(payload.email)
    from pemf_backend.security import audit_log as _iz

    _iz.yaz(
        request,
        "operator.remove",
        operator_email=(payload.email or "").strip().lower(),
        scope="cihaz",
        detail={"cikaran": cikaran} if cikaran else None,
    )
    return {"ok": True}


# SEC-1 (Y572 · istem 137 OK1 `OLU-KOD.md` S-OK1.1 · R243 E:G4b): `POST /api/auth/register` · `/login` · `/reset` ve
# `GET /api/auth/admin-code` KALDIRILDI — sahadaki 2.4.1 / 2.4.2 masaüstü + APK (kaynak, kurulu 2.4.2 demeti, PEMFVetClient.exe) ve
# web hiçbirini çağırmıyordu (operatör girişi Supabase + cihaz PIN'i: `/api/operators/*`); ilk üçü KİMLİKSİZ (muaf) açık saldırı
# yüzeyiydi. Bu commit tek başına geri alınabilir. Kapı: backend/server/tests/test_SEC1_unused_id_ends_removed.py
