# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""2.4.5 #41 (deneme B07) — arka uç beklenmedik kapanınca başlatıcı ekranı ve kaldırıcı.

SAHA: arka uç çökünce ekran süresiz "PEMF Vet çalışıyor" diyordu ve ne yapılacağını söylemiyordu. Rust artık süreci izler ve yeniden açar
(`main.rs` `arka_uc_bekcisi_turu`, orada testli); burada EKRANIN o durumu söylediği ölçülür: `index.html`'in GERÇEK işlevleri, durumun geç /
yanlış anda geldiği sıralarla (`pemf_testkit.launcher_order_rig`). Son test: Ayarlar'dan kaldırırken bekçi arka ucu geri açmasın.
"""

import json
import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit import launcher_order_rig as d

_needs_node = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")

_EYE = r"""
$("bar").appendChild(document.createElement("i")); for (const id of ["error", "notice", "fw-unread"]) $(id).hidden = true; // sayfadaki başlangıç
const look = () => ({ running: appRunning, title: $("t-ready-title").textContent, lead: $("t-ready-lead").textContent, button: $("t-start").textContent, tick: !$("ready-check").hidden,
  err: $("error").hidden ? null : $("error").textContent, note: $("notice").hidden ? null : $("notice").textContent, state: backendState });
const poll = async (d) => { CEVAP.arka_uc_durumu = d; await aralikTik(); return look(); };
const RESTARTING = (n) => ({ durum: "yeniden_basliyor", deneme: n, azami: 3 });
CEVAP.app_window_open = true; CEVAP.start_installed = "http://127.0.0.1:1/"; CEVAP.kendiliginden_baslatilabilir = true;
setRunningUi(true);
"""


def _run(scenario: str, tmp_path, lang: str = "tr") -> dict:
    parts = [*d.flow_parts(), d.varsa_satir(d.ham(), "setInterval(watchBackend, ")]
    return d.kos(_EYE + scenario, parts, tmp_path, dil=lang, ad="crash")


def _text(lang: str, key: str, **values) -> str:
    js = d.KATALOG.read_text(encoding="utf-8")
    text = json.loads(re.search(r"=\s*(\{.*\});?\s*$", js, re.S).group(1))[lang][key]
    return re.sub(r"\{\{\s*(\w+)\s*\}\}", lambda m: str(values[m.group(1)]), text)


@_needs_node
@pytest.mark.parametrize("lang", ["tr", "en"])
def test_KRITIK_41_crash_is_SAID_then_recovery_or_restart_button(tmp_path, lang):
    out = _run(
        """
  OUT.healthy = await poll({ durum: "calisiyor", yeniden: 0 });
  OUT.first = await poll(RESTARTING(1)); OUT.second = await poll(RESTARTING(2));
  OUT.back = await poll({ durum: "calisiyor", yeniden: 1 }); clearNotice(); OUT.later = await poll({ durum: "calisiyor", yeniden: 1 });
  OUT.stopped = await poll({ durum: "durdu" }); await syncRunningState(); OUT.focused = look();
  CEVAP.arka_uc_durumu = { durum: "calisiyor", yeniden: 1 };
  await $("btn-start").onclick(); OUT.restarted = look(); OUT.starts = KAYIT.cagri.filter((c) => c === "start_installed").length;
""",
        tmp_path,
        lang,
    )
    assert out["healthy"]["running"] is True and out["healthy"]["err"] is None and out["healthy"]["note"] is None, out
    for when, key, values in (
        ("first", "crashRestarting", {"n": 1, "m": 3}),
        ("second", "crashRestarting", {"n": 2, "m": 3}),
        ("stopped", "crashStopped", {}),
        ("focused", "crashStopped", {}),
    ):
        seen = out[when]
        assert seen["running"] is False, f"#41 {when}: arka uç kapalıyken ekran 'çalışıyor' diyor: {seen}"
        assert seen["tick"] is False, f"#41 {when}: program kapalıyken yeşil onay işareti duruyor"
        assert seen["err"] == _text(lang, key, **values), seen
        assert seen["lead"] == _text(lang, "crashLead") and seen["button"] == _text(lang, "restartApp"), seen
    assert out["back"]["running"] is True and out["back"]["err"] is None and out["back"]["tick"] is True, out["back"]
    assert out["back"]["note"] == _text(lang, "crashRestarted"), "yeniden açıldığı ve seansın durduğu söylenmedi"
    assert out["later"]["note"] is None, "aynı yeniden başlatma ikinci kez bildirildi"
    assert out["starts"] == 1 and out["restarted"]["running"] is True and out["restarted"]["err"] is None, out


@_needs_node
def test_KRITIK_41_restart_missed_between_two_polls_is_still_told(tmp_path):
    out = _run('OUT.a = await poll({ durum: "calisiyor", yeniden: 1 });', tmp_path)
    assert out["a"]["note"] == _text("tr", "crashRestarted") and out["a"]["running"] is True, out


@_needs_node
def test_KRITIK_41_LATE_answer_does_not_overwrite_what_started_meanwhile(tmp_path):
    """Durum sorulurken akış başladı / pencere kapandı / uygulama başka nedenle kapalı → geç gelen yanıt ekranı ezmez; komut yoksa sessiz."""
    out = _run(
        """
  const late = async (meanwhile) => {
    CEVAP.arka_uc_durumu = "ertele"; watchBackend(); await bekle(); meanwhile();
    coz("arka_uc_durumu", { durum: "durdu" }); await bekle(); return look();
  };
  OUT.busy = await late(() => { busy = true; }); busy = false;
  OUT.pending = await late(() => { setBackendState("pending"); });
  OUT.other = await late(() => { setBackendState("closed", "kilit"); });
  setBackendState("ok"); OUT.window = await late(() => { setRunningUi(false); }); setRunningUi(true);
  OUT.missing = await poll(new Error("command not found")); OUT.none = await poll(null);
  const before = KAYIT.cagri.length; busy = true; await aralikTik(); busy = false; setRunningUi(false); await aralikTik();
  OUT.asked = KAYIT.cagri.slice(before).filter((c) => c === "arka_uc_durumu").length;
""",
        tmp_path,
    )
    assert out["busy"]["state"] == "ok" and out["busy"]["err"] is None, out["busy"]
    assert out["pending"]["state"] == "pending" and out["pending"]["err"] is None, out["pending"]
    assert out["other"]["err"] == _text("tr", "uygulamaKapaliBaskaPencere"), out["other"]
    assert out["window"]["state"] == "ok" and out["window"]["err"] is None, out["window"]
    assert out["missing"]["running"] is True and out["none"]["running"] is True, out
    assert out["asked"] == 0, "akış sürerken / pencere kapalıyken yoklandı"


@_needs_node
def test_41_language_change_redraws_crash_text_and_button(tmp_path):
    out = _run(
        'OUT.tr = await poll(RESTARTING(1)); LANG = "en"; setRunningUi(appWindowOpen); OUT.en = look();', tmp_path
    )
    assert out["tr"]["err"] == _text("tr", "crashRestarting", n=1, m=3), out
    assert out["en"]["err"] == _text("en", "crashRestarting", n=1, m=3), out
    assert out["en"]["button"] == _text("en", "restartApp") and out["en"]["lead"] == _text("en", "crashLead"), out


def test_KRITIK_41_uninstaller_removes_ownership_file_BEFORE_killing_backend():
    """Ayarlar'dan kaldırma açık başlatıcıyı uyarmadan arka ucu öldürür; bekçi bu dosya yokken yeniden AÇMAZ (`arka_uc_yeniden_acilabilir`)."""
    text = (kok() / "launcher/app/windows/hooks.nsi").read_text(encoding="utf-8")
    text = "\n".join(s for s in text.splitlines() if not s.lstrip().startswith(";"))
    body = text[text.index("!macro NSIS_HOOK_PREUNINSTALL") : text.index("!macro NSIS_HOOK_POSTUNINSTALL")]
    stop, kill = body.index("pemf_estop_done:"), body.index("taskkill /F /IM PEMF_Backend.exe")
    for root in ("$INSTDIR", r"$LOCALAPPDATA\PEMF Vet Client"):
        gone = body.index(f'Delete "{root}\\backend.sahiplik"')
        assert stop < gone < kill, (
            f"{root}: dosya süreç öldürüldükten sonra siliniyor ya da bobin STOP'unu geciktiriyor"
        )
