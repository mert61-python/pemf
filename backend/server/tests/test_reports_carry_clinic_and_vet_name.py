# -*- coding: utf-8 -*-
"""DS-07 (2.4.4 · INC-A-55 klinik adı, INC-D-38 veteriner adı) — rapor kliniğin adıyla çıkar; AI Pro seansı veterinerin ADINI da yazar.

KUSUR 1: `_add_header` yalnız sabit "PEMF TEDAVİ RAPORU" basıyordu. Klinik / kurum adı hesapta (arayüz) ve sunucu ayarında (`clinic_name`)
vardı, hiçbir rapor ucu onu almıyordu.
KUSUR 2: AI Pro onayı yalnız e-postayı mühürlüyordu → seans satırının `operator_name`i HEP boş, raporda "Veteriner: Belirtilmemiş" (elle
seansta aynı hekimin adı yazılıyordu).
SÖZLEŞME: ad = istekteki `kurum` (hesaptaki ad), yoksa kayıtlı klinik adı, ikisi de yoksa başlık bugünkü gibi. Geçmiş seansa açık hesabın adı
YAZILMAZ (seansı yürüten bilinmiyorsa "Belirtilmemiş" kalır). AI Pro adı elle seansla AYNI kurala bağlı (`cozumlenmis_operator_adi`).
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from pemf_testkit import cross as capraz
from pemf_testkit.shared.ai_report_pdf import analiz  # noqa: F401
from pemf_testkit.shared.TE7_pdf_session_report_patient_coil_version import _pdf_metni, _seans, o  # noqa: F401

fitz = capraz.paket_yoksa_atla("fitz", sebep="PyMuPDF yok -> PDF metni cikarilamaz")
CLINIC = "Çınaraltı Veteriner Kliniği"


@pytest.fixture
def routes(monkeypatch, tmp_path):
    """Rapor uçları + kayıtçı üretici; ayar dosyası geçici."""
    from pemf_backend.api import api_server, settings_router
    from pemf_backend.api import history_router as hr

    monkeypatch.setattr(settings_router, "_settings_file", tmp_path / "system_settings.json")
    monkeypatch.setattr(hr, "_app_data_dir", tmp_path)
    calls = []

    def _write(output_path, **k):
        calls.append(k)
        with open(output_path, "wb") as f:
            f.write(b"%PDF-1.4\n")
        return output_path

    gen = SimpleNamespace(generate_session_report=_write, generate_patient_report=_write)
    api_server.app.dependency_overrides[hr.get_pdf_gen] = lambda: gen
    try:
        yield SimpleNamespace(
            c=TestClient(api_server.app, client=("127.0.0.1", 51240)), calls=calls, settings=settings_router
        )
    finally:
        api_server.app.dependency_overrides.pop(hr.get_pdf_gen, None)


@pytest.mark.parametrize("path", ["export_pdf?session_ids=1", "export_patient_pdf?patient_name=Mia"])
def test_report_routes_prefer_the_account_then_the_saved_clinic_name(routes, path):
    assert routes.c.get(f"/api/history/{path}").status_code == 200
    assert "kurum" not in routes.calls[-1], "ad yokken üretici bugünkü imzasıyla çağrılır"
    routes.settings.save_settings({"clinic_name": f"  {CLINIC}\n "})
    assert routes.c.get(f"/api/history/{path}").status_code == 200
    assert routes.calls[-1]["kurum"] == CLINIC
    assert routes.c.get(f"/api/history/{path}&kurum=Ege%20%20Vet%07").status_code == 200
    assert routes.calls[-1]["kurum"] == "Ege Vet", "hesaptaki ad öne geçer; boşluk ve denetim karakteri temizlenir"
    assert routes.c.get(f"/api/history/{path}&kurum=%20").status_code == 200
    assert routes.calls[-1]["kurum"] == CLINIC, "boş ad kayıtlı adı silmez"
    assert routes.c.get(f"/api/history/{path}&kurum={'a' * 400}").status_code == 200
    assert len(routes.calls[-1]["kurum"]) == 120


def test_unreadable_settings_never_block_the_report(routes, monkeypatch):
    def _broken():
        raise OSError("ayar okunamadı")

    monkeypatch.setattr(routes.settings, "load_settings", _broken)
    assert routes.c.get("/api/history/export_pdf?session_ids=1").status_code == 200
    assert "kurum" not in routes.calls[-1]


@pytest.mark.parametrize("lang", ["tr", "en"])
def test_session_pdf_starts_with_the_clinic_name_and_stays_on_one_page(o, tmp_path, lang):  # noqa: F811
    from pemf_backend.common import translate as ceviri

    sid = _seans(o)
    token = ceviri.istek_dili_var.set(lang)
    try:
        path = o.g.generate_session_report(
            session_ids=[sid], output_path=str(tmp_path / f"r_{lang}.pdf"), kurum="Can & Ece <Vet>"
        )
    finally:
        ceviri.istek_dili_var.reset(token)
    text = _pdf_metni(path)
    assert text.lstrip().startswith("Can & Ece <Vet>"), text[:200]
    with fitz.open(path) as d:
        assert d.page_count == 1, "klinik adı satırı tek seans raporunu ikinci sayfaya taşırdı (UX-019)"


def test_patient_pdf_carries_the_clinic_name(o, tmp_path):  # noqa: F811
    _seans(o)
    path = o.g.generate_patient_report(patient_name="Pamuk", output_path=str(tmp_path / "p.pdf"), kurum=CLINIC)
    assert CLINIC in _pdf_metni(path)


def test_ai_analysis_pdf_carries_the_clinic_name(analiz):  # noqa: F811
    from pemf_backend.api import api_server

    _, aid = analiz
    c = TestClient(api_server.app, client=("127.0.0.1", 51241))
    r = c.get(f"/api/ai/log/{aid}/pdf", params={"kurum": CLINIC})
    assert r.status_code == 200, r.text[:300]
    with fitz.open(stream=r.content, filetype="pdf") as d:
        assert CLINIC in d[0].get_text()


@pytest.mark.parametrize(
    "path", ["export_pdf?session_ids={sid}", "export_patient_pdf?patient_name=Pamuk", "/api/ai/log/{aid}/pdf"]
)
def test_real_pdf_carries_the_name_for_the_vet_and_never_for_the_pet_owner(routes, o, analiz, path):  # noqa: F811
    """Uç + üretici + PDF gerçek. Aynı bilgisayarı iki profil kullanabilir: kayıtlı klinik adı hayvan sahibinin raporuna düşmez."""
    from pemf_backend.api import api_server
    from pemf_backend.api import history_router as hr

    api_server.app.dependency_overrides[hr.get_pdf_gen] = lambda: o.g
    url = path.format(sid=_seans(o), aid=analiz[1])
    url = url if url.startswith("/") else f"/api/history/{url}"

    def _text(profile, name=""):
        ask = f"{url}{'&' if '?' in url else '?'}kurum={name}" if name else url
        r = routes.c.get(ask, headers={"X-PEMF-Profil": profile} if profile else {})
        assert r.status_code == 200 and r.content.startswith(b"%PDF"), r.text[:300]
        with fitz.open(stream=r.content, filetype="pdf") as d:
            return d[0].get_text()

    assert CLINIC in _text("veterinarian", CLINIC)
    assert CLINIC not in _text("pet_owner")
    routes.settings.save_settings({"clinic_name": CLINIC})
    assert CLINIC in _text("veterinarian")
    assert CLINIC in _text(None), "profil bildirmeyen eski istemci bugünkü gibi"
    assert CLINIC not in _text("pet_owner")


# ── AI Pro seansında veteriner adı ──────────────────────────────────────────────────────────────────────────────────────


@pytest.fixture
def pro(monkeypatch, tmp_path):
    from pemf_backend.security import operator_tokens

    from pemf_testkit import ai_pro_rig as apa
    from pemf_testkit.recorder_hardware import gercek_hc

    ns = apa.kur(monkeypatch, tmp_path)
    ns.local = TestClient(ns.api.app, client=("127.0.0.1", 51242), backend_options=dict(apa.ISTEMCI_SECENEKLERI))

    def _forget():
        operator_tokens.temizle_hepsi()
        for op in ns.local.get("/api/operators").json().get("data", []):
            ns.local.post("/api/operators/remove", json={"email": op["email"]})

    _forget()
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            yield ns
            ns.local.post("/api/ai/pro/stop")
    finally:
        _forget()
        ns.geri()


def _drive(ns, token=""):
    """Öner → onayla (e-posta + ad beyanıyla) → başlat; açılan seans satırı."""
    from pemf_backend.ai import ai_approval

    pid = ai_approval.create("ai_pro", {"organ_id": 0, "duration_minutes": 5, "model": "kedi"})["id"]
    head = {"X-PEMF-Operator": token} if token else {}
    body = {"proposal_id": pid, "operator_email": "ece@klinik.com", "operator_name": "Dr. Beyan"}
    r = ns.local.post("/api/ai/pro/approve", json=body, headers=head)
    assert r.status_code == 200, r.text[:300]
    r = ns.local.post("/api/ai/pro/start", json={"proposal_id": pid})
    assert r.status_code == 200, r.text[:300]
    return ns.db.get_session_history(limit=1)[0]


def test_ai_pro_session_takes_the_registered_vet_name_not_the_claim(pro):
    enroll = {"email": "ece@klinik.com", "display_name": "Dr. Ece", "pin": "123456"}
    assert pro.local.post("/api/operators/enroll", json=enroll).status_code == 200
    token = pro.local.post("/api/operators/verify", json={"email": "ece@klinik.com", "pin": "123456"}).json()[
        "operator_token"
    ]
    row = _drive(pro, token)
    assert (row["operator_email"], row["operator_name"]) == ("ece@klinik.com", "Dr. Ece")


def test_ai_pro_session_without_proof_stays_unattributed(pro):
    enroll = {"email": "ece@klinik.com", "display_name": "Dr. Ece", "pin": "123456"}
    assert pro.local.post("/api/operators/enroll", json=enroll).status_code == 200
    row = _drive(pro)
    assert not row["operator_email"] and not row["operator_name"], row


def test_ai_pro_session_in_a_single_vet_clinic_takes_the_account_name(pro):
    row = _drive(pro)
    assert (row["operator_email"], row["operator_name"]) == ("ece@klinik.com", "Dr. Beyan")


@pytest.mark.parametrize(
    "profile,shown", [("veterinarian", "Mert Yılmaz"), ("pet_owner", "Klinik 0000"), (None, "Mert Yılmaz")]
)
def test_pet_owner_account_is_never_printed_as_the_vet(profile, shown):
    from pemf_backend.common import translate as ceviri
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    g = PDFReportGenerator.__new__(PDFReportGenerator)
    token = ceviri.istek_dili_var.set("tr")
    try:
        rows = g._session_info_rows(
            {"operator_name": "Mert Yılmaz", "profil": profile}, {}, False, hasta={"vet_contact": "Klinik 0000"}
        )
    finally:
        ceviri.istek_dili_var.reset(token)
    assert dict(map(tuple, rows))["Veteriner"] == shown
