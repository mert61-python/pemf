# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GK6 YENİ-A8 — PDF'in "Sonucu en çok etkileyen belirtiler" bölümünde yalnız kullanıcının SEÇTİĞİ belirtiler yazar (iki profil).

ÖLÇÜLEN: İştah Kaybı, Kusma ve İshal seçildi; ekran "Halsizlik", "Burun akıntısı", "Kilo kaybı" da yazdı, PDF aynı kayıttan besleniyordu. Kayıt
gövdesi arayüz testinin ölçtüğü gövdedir (`aiHub.UX015_UX055.diseaseCard.web.test.tsx`, ortak dosya). Uçlar gerçek, DB geçici; PDF metni okunur."""

from __future__ import annotations

import json

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit.shared.ai_report_pdf import analiz  # noqa: F401

ORNEK = json.loads(
    (kok() / "frontend/ui/src/screens/__tests__/__fixtures__/symptomRecord.A8.json").read_text(encoding="utf-8")
)
KAYIT = ORNEK["kayit"]
#: dil → (bölüm başlığı, seçilen üç belirti, seçilmeyenler)
SOZLER = {
    "tr": ("Sonucu en çok etkileyen belirtiler", ("İshal:", "Kusma:", "İştahsızlık:"), ("Halsizlik", "Burun akıntısı", "Kilo kaybı", "Şikâyetin süresi")),
    "en": ("Signs that influenced", ("Diarrhea:", "Vomiting:", "Loss of appetite:"), ("Lethargy", "Nasal discharge", "Weight loss", "Duration of the complaint")),
}  # fmt: skip


def _pdf(profil: str, dil: str, xai: dict) -> str:
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server

    fitz = capraz.paket_yoksa_atla("fitz", sebep="PyMuPDF yok -> PDF metni cikarilamaz")
    govde = {**KAYIT, "mode": profil, "patient_name": "Mia", "result_detail": {**KAYIT["result_detail"], "xai": xai}}
    with TestClient(api_server.app, client=("127.0.0.1", 51234)) as c:
        y = c.post("/api/ai/log", json=govde, headers={"X-PEMF-Dil": dil})
        assert y.status_code == 200, y.text
        r = c.get(f"/api/ai/log/{y.json()['id']}/pdf", headers={"X-PEMF-Dil": dil})
    assert r.status_code == 200, r.text
    with fitz.open(stream=r.content, filetype="pdf") as d:
        return " ".join(" ".join(sayfa.get_text().split()) for sayfa in d)


@pytest.mark.parametrize("dil", ["tr", "en"])
@pytest.mark.parametrize("profil", ["pet_owner", "veterinarian"])
def test_KRITIK_raporda_yalniz_secilen_belirtiler(analiz, profil, dil):  # noqa: F811
    baslik, secilen, secilmeyen = SOZLER[dil]
    metin = _pdf(profil, dil, KAYIT["result_detail"]["xai"])
    assert baslik in metin, metin
    assert [x for x in secilen if metin.count(x) != 1] == [], metin
    assert [x for x in secilmeyen if x in metin] == [], metin


def test_eski_kayit_degismez_ve_bos_listede_bolum_yazilmaz(analiz):  # noqa: F811
    """Eski kayıtta hangi belirtinin seçildiği yazmaz → süzülmez (olduğu gibi). Girilen hiçbir değer etkili değilse bölüm hiç yok."""
    baslik, _secilen, secilmeyen = SOZLER["tr"]
    eski = _pdf("veterinarian", "tr", ORNEK["yanit"]["xai"])
    assert baslik in eski and "Halsizlik:" in eski and secilmeyen[1] in eski, eski
    assert baslik not in _pdf("veterinarian", "tr", {"disease": "Gastroenteritis", "top_features": []})
