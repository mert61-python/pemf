# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DA-30 (BLD-12, sahip kararı Y771) — seans izleme ön plan hizmetinin YERLİ tarafı (`frontend/ui/modules/session-watch`).

Kotlin bu depoda koşulmaz (derleme Android aracıyla): kapı kaynağın SIRASINI ve bildirimini ölçer. Ölçülen riskler:
  1. `startForeground` ilk iş değilse Android uygulamayı ÖLDÜRÜR (saha çökmesi 2026-08-29, bkz. test_foreground_service.py).
  2. Tür (`connectedDevice`) bildirilip izni ya da ağ izni istenmezse `startForeground` SecurityException atar — aynı çökme.
  3. Hizmet kendiliğinden dirilir ya da hiç bitmezse telefonun pili boşalır.
  4. Görevin bittiği yerel tarafa ulaşmazsa bildirim seanstan sonra da kalır (2.4.5 #10): React Native'in «görev bitti» modülü
     (`HeadlessJsTaskSupport`) 0.85'te yeni mimarinin paketinde kayıtlı değildi → bitişi kendi modülümüz bildirir. 0.86'da kayıtlı: ikisi de
     bildirir, `taskId != task` süzgeci ikinciyi boşa düşürür.
  5. JS ile Kotlin aynı görev adını kullanmazsa görev hiç başlamaz, hizmet sessizce boş durur.
JS kuralı (ne zaman başlar / biter): `useSessionWatch.DA30.test.tsx`; sarmalayıcı: `sessionWatch.test.ts`.
"""

from __future__ import annotations

import json
import re

from pemf_testkit import kok
from pemf_testkit.source_strip import kotlin_soy

_MODUL = kok() / "frontend" / "ui" / "modules" / "session-watch"
_ANA = _MODUL / "android" / "src" / "main"
_KT = _ANA / "java" / "expo" / "modules" / "sessionwatch"


def _oku(p) -> str:
    return p.read_text(encoding="utf-8")


def _govde(kaynak: str, imza: str) -> str:
    """`imza` ile başlayan işlevin gövdesi (süslü ayraç sayarak; yorumlar sökülmüş)."""
    kod = kotlin_soy(kaynak)
    a = kod.index("{", kod.index(imza))
    derinlik = 0
    for j in range(a, len(kod)):
        derinlik += {"{": 1, "}": -1}.get(kod[j], 0)
        if derinlik == 0:
            return kod[a : j + 1]
    raise AssertionError(f"blok kapanmadı: {imza}")


def test_KRITIK_on_plana_alma_ILK_is_ve_erken_donus_yok():
    govde = _govde(_oku(_KT / "SessionWatchService.kt"), "override fun onStartCommand")
    once = govde[: govde.index("startForeground(")]
    assert "return" not in once and "startTask(" not in once and "stopSelf(" not in once
    assert govde.count("startForeground(") == 2, "Android 10 öncesi / sonrası iki kol da ön plana almalı"
    assert "FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE" in govde


def test_KRITIK_gorev_bir_kez_baslar_ve_hizmet_kendiliginden_dirilmez():
    kaynak = _oku(_KT / "SessionWatchService.kt")
    govde = _govde(kaynak, "override fun onStartCommand")
    assert re.search(r"if \(!watching\) \{\s*watching = true\s*startTask\(", govde), (
        "yinelenen başlatma ikinci görev açar"
    )
    assert re.findall(r"\breturn (\w+)", govde) == ["START_NOT_STICKY"]


def test_KRITIK_son_sinir_var_gorev_sonsuza_kadar_surmez():
    kod = kotlin_soy(_oku(_KT / "SessionWatchService.kt"))
    m = re.search(r"BACKSTOP_MS = 4L \* 60L \* 60L \* 1000L", kod)
    assert m, "son sınır 4 saat olmalı (en uzun seans 2 saat + pay)"
    assert re.search(r"HeadlessJsTaskConfig\(TASK_KEY, Arguments\.createMap\(\), BACKSTOP_MS, true\)", kod)


def test_KRITIK_modul_erken_durdurma_SUNMAZ():
    """`stopService` hizmet ön plana geçmeden yetişirse uygulama ölür → bitiş yalnız JavaScript görevinin bitmesiyle."""
    kod = kotlin_soy(_oku(_KT / "SessionWatchModule.kt"))
    assert "stopService" not in kod
    assert "catch (e: Exception)" in _govde(_oku(_KT / "SessionWatchModule.kt"), 'AsyncFunction("start")')


def test_KRITIK_gorev_bitince_hizmet_kapanir():
    modul = kotlin_soy(_oku(_KT / "SessionWatchModule.kt"))
    assert re.search(r'Function\("finish"\) \{\s*SessionWatchService\.finish\(\)\s*\}', modul)
    kaynak = _oku(_KT / "SessionWatchService.kt")
    # Yalnız ön plana GEÇMİŞ hizmet kapatılır; daha başlamamışsa istek boşa gider, görev başlayınca JavaScript yeniden bildirir.
    baslat = _govde(kaynak, "override fun onStartCommand")
    assert baslat.rindex("startForeground(") < baslat.index("running = this") < baslat.index("startTask(")
    assert "UiThreadUtil.runOnUiThread { running?.finishTask() }" in kotlin_soy(kaynak)
    assert "running = null" in _govde(kaynak, "override fun onDestroy")
    # `stopSelf()` ulaşmamış yeni başlatmayı da durdurur → Android uygulamayı öldürür; yalnız gördüğümüz son başlatma durdurulur.
    bitis = _govde(kaynak, "override fun onHeadlessJsTaskFinish")
    assert "stopSelfResult(lastStartId)" in bitis and "watching = false" in bitis
    assert not re.search(r"\bstopSelf\(|super\.onHeadlessJsTaskFinish", kotlin_soy(kaynak))


def test_KRITIK_manifest_turu_izinleri_ve_kapanisi():
    m = _oku(_ANA / "AndroidManifest.xml")
    servis = re.search(r"<service\b[^>]*/>", m, re.S).group(0)
    assert "expo.modules.sessionwatch.SessionWatchService" in servis
    assert 'android:foregroundServiceType="connectedDevice"' in servis
    assert 'android:exported="false"' in servis
    assert 'android:stopWithTask="true"' in servis, (
        "uygulama kapatılınca hizmet de bitmeli (ayarın metni böyle söylüyor)"
    )
    izinler = set(re.findall(r'<uses-permission android:name="android\.permission\.(\w+)"', m))
    assert izinler == {"FOREGROUND_SERVICE", "FOREGROUND_SERVICE_CONNECTED_DEVICE", "CHANGE_NETWORK_STATE", "WAKE_LOCK"}


def test_KRITIK_gorev_ve_modul_adlari_JS_ile_ayni():
    js = _oku(_MODUL / "index.ts")
    gorev = re.search(r'SESSION_WATCH_TASK = "(\w+)"', js).group(1)
    assert f'TASK_KEY = "{gorev}"' in _oku(_KT / "SessionWatchService.kt")
    ad = re.search(r'requireOptionalNativeModule<\w+>\("(\w+)"\)', js).group(1)
    assert f'Name("{ad}")' in _oku(_KT / "SessionWatchModule.kt")
    kayit = json.loads(_oku(_MODUL / "expo-module.config.json"))
    assert kayit["android"]["modules"] == ["expo.modules.sessionwatch.SessionWatchModule"]


def test_bildirim_metinleri_JS_ten_gelir_yedek_TR_katalogla_ayni():
    s = _oku(_KT / "SessionWatchService.kt")
    yedek = dict(re.findall(r'getStringExtra\("(\w+)"\)\s*\?:\s*"([^"]*)"', s))
    tr = json.loads(_oku(kok() / "frontend/ui/src/i18n/tr/notice.json"))["izleme"]
    assert set(yedek) == {"title", "text", "channelName"}
    assert (yedek["title"], yedek["channelName"]) == (tr["baslik"], tr["kanal"])
    assert tr["metin"].startswith(yedek["text"])
