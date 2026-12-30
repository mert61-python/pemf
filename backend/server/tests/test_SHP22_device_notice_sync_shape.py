# Author: mertaygn, cglrgrkn
"""SHP-22 / BLD-1…8 (D:G6a) — YAPI kapısı: hangi zil bildirimi telefona hangi türle gider TEK tabloda (SURUM-243 BLD satırları). Her
`_bildir(...)` çağrısının katalog anahtarı ↔ `meta=live_state.cihaz_meta("<tür>")` eşlemesi AST'den okunur: ESP yolları (bugün kapalı,
Y142) dahil HİÇBİR güvenlik bildirimi meta'sız kalamaz; "yalnız zil" olanlar (termal soğudu, uyku zil satırı) telefona GİTMEZ.
Davranış testleri `test_SHP22_BLDK_device_notice_chosen_subset.py`.
"""

from __future__ import annotations

import ast
import re

from pemf_testkit import kok

_KAYNAK = kok() / "backend" / "server" / "src" / "pemf_backend" / "api" / "api_server.py"

#: katalog anahtarı → beklenen tür (None = YALNIZ zil). Tabloda olmayan `_bildir` çağrısı serbest (meta'sız, yalnız zil).
BEKLENEN = {
    "bildirim.teyitsizStop": "BLD-1",
    "seans.uyari.stopDogrulanamadi": "BLD-1",
    "bildirim.telemetriYanitYokStopYok": "BLD-1",
    "bildirim.estopEspReddetti": "BLD-1",
    "bildirim.estopEspOnayYok": "BLD-1",
    "bildirim.acilDurdurTeyitsiz": "BLD-1?",  # INC-D-52; kart kopmasında BLD-3 olayına satır (`_estop_teyitsiz_meta`, INC-D-77)
    "bildirim.asiriSicaklik": "BLD-2",
    "bildirim.termalKesme": "BLD-2",
    "bildirim.bobinAlarm": "BLD-2",
    "bildirim.termalSogudu": None,
    "bildirim.mandalStmKopma": "BLD-3",
    "bildirim.stmKoptuSeansDurdu": "BLD-3",
    "bildirim.stmWatchdogSeansDurdu": "BLD-3",
    "bildirim.kapanisMandal": "BLD-3",
    "bildirim.kapanisMandalTeyitsiz": "BLD-3",
    "bildirim.stmRedSeansDurdu": "BLD-3",
    "bildirim.uykuSeansKesildi": None,  # K-d15: telefon `session.sleep_interrupted` abonesinden
    "bildirim.acilDurdurKartYaziliyor": "BLD-1?",
    "bildirim.beklenmedikCalisiyordu": "BLD-4",
    "bildirim.seansIkiDakika": "BLD-5",
    "bildirim.seansIkiDakikaOrnek": "BLD-5",  # Y778 (1): araştırma profili
    "bildirim.mlxDustu": "BLD-7?",  # yalnız seans sürerken (`_t_meta`)
    "bildirim.mlxGeriGeldi": "BLD-7?",
    "bildirim.acilDurdurUygulandi": "ACIL-DURDUR",
    "bildirim.seansTamamlandi": "SEANS-BITTI",
}


def _meta_kollari(meta: ast.AST) -> list:
    if isinstance(meta, ast.IfExp):
        return _meta_kollari(meta.body) + _meta_kollari(meta.orelse)
    if isinstance(meta, ast.BoolOp):
        return [k for v in meta.values for k in _meta_kollari(v)]
    return [meta]


def _meta_turu(cagri: ast.Call):
    meta = next((k.value for k in cagri.keywords if k.arg == "meta"), None)
    if meta is None and len(cagri.args) >= 3:
        meta = cagri.args[2]
    # INC-D-77 (9) TD-6: `meta=None` ve bir kolu None olan koşullu meta iletiyi yalnız zilde bırakır → meta YOK sayılır
    if meta is None or any(isinstance(n, ast.Constant) and n.value is None for n in _meta_kollari(meta)):
        return None
    # 2.4.5 #58: `{**cihaz_meta(…), "yalniz_zil": True}` — çözülebilir uyarı, telefona GİTMEZ (`_push_notification`) → meta YOK gibi
    if isinstance(meta, ast.Dict) and any(isinstance(k, ast.Constant) and k.value == "yalniz_zil" for k in meta.keys):
        return None
    if isinstance(meta, ast.Call) and getattr(meta.func, "attr", "") == "cihaz_meta":
        return meta.args[0].value
    if isinstance(meta, ast.Name) and meta.id == "_t_meta":
        return "BLD-7?"
    if isinstance(meta, ast.Call) and getattr(meta.func, "id", "") == "_estop_teyitsiz_meta":
        return "BLD-1?"
    return f"<{ast.dump(meta)[:40]}>"


def _eslemeler() -> dict[str, set]:
    agac = ast.parse(_KAYNAK.read_text(encoding="utf-8"))
    bulunan: dict[str, set] = {}
    for d in ast.walk(agac):
        if isinstance(d, ast.Call) and isinstance(d.func, ast.Name) and d.func.id == "_bildir" and d.args:
            anahtarlar = {
                n.value
                for n in ast.walk(d.args[0])
                if isinstance(n, ast.Constant) and isinstance(n.value, str) and re.fullmatch(r"[a-z]+(\.\w+)+", n.value)
            }
            for a in anahtarlar:
                bulunan.setdefault(a, set()).add(_meta_turu(d))
    return bulunan


def test_KRITIK_SHP22_her_BLD_bildirimi_beklenen_turle_telefona_gider():
    b = _eslemeler()
    yanlis = {a: sorted(map(str, b.get(a, {"<çağrı YOK>"}))) for a, t in BEKLENEN.items() if b.get(a) != {t}}
    assert yanlis == {}, f"telefon eşlemesi tablodan farklı (anahtar → bulunan türler): {yanlis}"


def test_BEKLENEN_turler_live_state_tablosunda():
    from pemf_backend.device import live_state as ls

    for t in {t.rstrip("?") for t in BEKLENEN.values() if t}:
        assert t in ls.CIHAZ_BILDIRIM_TURLERI, t


# ── INC-D-52: `error` düzeyli HİÇBİR ileti telefondan sessizce düşmez (dinamik metin DAHİL) ───────────────────────────────────────────
_SUNUCULAR = _KAYNAK.parent

#: "dosya · işlev · metni üreten anahtar / çağrı" → neden YALNIZ zilde. Buraya satır eklemek bilinçli karardır; güvenlik iletisi EKLENMEZ.
YALNIZ_ZIL = {
    "api_server.py · _uyku_kesintisi_bildir · bildirim.uykuSeansKesildi": "telefon `session.sleep_interrupted` abonesinden (K-d15)",
    "api_server.py · _stm_duty_reddini_isle · stm_duty_reddi_metni": "aynı reddin tekrarı; seansı durduran ilk ileti telefona gitti",
    "api_server.py · _stm_duty_reddini_isle · _duty_cikislar_metni": "seans YOK: operatör elle sürüşte ekranın başında",
    "api_server.py · _handle_backend_event · stm_red_mesaji": "seans YOK: kart komutu kabul etmedi, sürüş başlamadı",
    "api_server.py · _handle_backend_event · _push_notification:_ham": "seans YOK: kart komutu kabul etmedi, sürüş başlamadı",
    "api_server.py · _on_mqtt_message_api · bildirim.selfTestBasarisiz": "ESP açılış testi, sürüş yok",
    "api_server.py · _on_mqtt_message_api · bildirim.komutReddetti": "ESP komutu almadı, bobin başlamadı",
    "api_server.py · _start_ack_watch · bildirim.startReddedildi": "ESP başlatmayı almadı, bobin çalışmıyor",
    "api_server.py · _start_ack_watch · bildirim.kosuKaydiDuzeltildi": "ESP başlatmayı almadı, bobin çalışmıyor",
    "api_server.py · estop_mandalini_sifirla · yazim.get": "mandal dosyası yazılamadı: kurulum arızası, bobin durumu değil",
    "api_server.py ·  · yazim.get": "mandal dosyası yazılamadı: kurulum arızası, bobin durumu değil",
}


def _metin_kaynaklari(ifade: ast.AST) -> set:
    """Metin nereden geliyor: katalog anahtarları + (anahtar yoksa) metni üreten çağrıların adı."""
    anahtar = {
        n.value
        for n in ast.walk(ifade)
        if isinstance(n, ast.Constant) and isinstance(n.value, str) and re.fullmatch(r"[a-z]+(\.\w+)+", n.value)
    }
    if anahtar:
        return anahtar
    cagri = set()
    for n in ast.walk(ifade):
        if isinstance(n, ast.Call):
            if isinstance(n.func, ast.Name):
                cagri.add(n.func.id)
            elif isinstance(n.func, ast.Attribute):
                cagri.add("yazim.get" if n.func.attr == "get" else n.func.attr)
    return cagri or {f"_push_notification:{getattr(ifade, 'id', '?')}"}


def _duzey(c: ast.Call):
    return c.args[1] if len(c.args) > 1 else next((k.value for k in c.keywords if k.arg == "level"), None)


def _meta_siz_hatalar(kaynak: str, dosya: str) -> set:
    """`error` düzeyine çıkabilen, meta'sız her bildirim çağrısı → "dosya · işlev · metin kaynağı"."""
    bulunan: set = set()

    def gez(dugum, islev):
        for c in ast.iter_child_nodes(dugum):
            ic = c.name if isinstance(c, (ast.FunctionDef, ast.AsyncFunctionDef)) else islev
            if ic != "_bildir" and isinstance(c, ast.Call) and c.args:
                ad = getattr(c.func, "id", getattr(c.func, "attr", ""))
                duzey = _duzey(c)
                hata = duzey is not None and any(
                    isinstance(n, ast.Constant) and n.value == "error" for n in ast.walk(duzey)
                )
                if ad in ("_bildir", "_push_notification") and hata and _meta_turu(c) is None:
                    bulunan.update(f"{dosya} · {ic} · {k}" for k in _metin_kaynaklari(c.args[0]))
            gez(c, ic)

    gez(ast.parse(kaynak), "")
    return bulunan


def test_KRITIK_INCD52_error_duzeyli_her_ileti_META_li_ya_da_gerekceli_YALNIZ_ZIL():
    bulunan: set = set()
    for p in sorted(_SUNUCULAR.glob("*.py")):
        bulunan |= _meta_siz_hatalar(p.read_text(encoding="utf-8"), p.name)
    assert bulunan - set(YALNIZ_ZIL) == set(), (
        "telefona gitmeyen `error` iletisi: meta ver ya da gerekçeyle YALNIZ_ZIL'e yaz"
    )
    assert set(YALNIZ_ZIL) - bulunan == set(), "YALNIZ_ZIL'de artık olmayan çağrı: satırı sil"


def test_INCD52_kapi_DINAMIK_metni_ve_kosullu_duzeyi_gorur():
    """Kapının kendisi: katalog anahtarı taşımayan çağrı (kart kimliği metni), koşullu düzey, adla verilen düzey."""
    k = (
        "def f(a):\n"
        "    _bildir(lambda d: '⛔ ' + _stm32_kimlik.estop_kart_red_metni(d), 'error')\n"
        "    _bildir(lambda d: ceviri.t('bildirim.x', dil=d), 'error' if a else 'info')\n"
        "    _bildir(lambda d: ceviri.t('bildirim.y', dil=d), level='error')\n"
        "    _bildir(lambda d: ceviri.t('bildirim.z', dil=d), 'error', meta=live_state.cihaz_meta('BLD-1'))\n"
        "    _bildir(lambda d: ceviri.t('bildirim.w', dil=d), 'warning')\n"
        "    _bildir(lambda d: ceviri.t('bildirim.bos', dil=d), 'error', meta=None)\n"
        "    _bildir(lambda d: ceviri.t('bildirim.kosullu', dil=d), 'error', meta=cihaz_meta('BLD-1') if a else None)\n"
        "    _bildir(lambda d: ceviri.t('bildirim.veya', dil=d), 'error', None, a and None)\n"
        "    _bildir(lambda d: ceviri.t('bildirim.zilde', dil=d), 'error', meta={**x.cihaz_meta('BLD-3'), 'yalniz_zil': True})\n"
        "    _bildir(lambda d: ceviri.t('bildirim.dolu', dil=d), 'error', meta=x.cihaz_meta('BLD-1') if a else x.cihaz_meta('BLD-3'))\n"
    )
    assert _meta_siz_hatalar(k, "x.py") == {
        "x.py · f · estop_kart_red_metni",
        "x.py · f · bildirim.x",
        "x.py · f · bildirim.y",
        "x.py · f · bildirim.bos",
        "x.py · f · bildirim.kosullu",
        "x.py · f · bildirim.veya",
        "x.py · f · bildirim.zilde",
    }
