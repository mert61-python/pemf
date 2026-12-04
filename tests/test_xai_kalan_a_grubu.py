# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""XAI §KALAN A-GRUBU — backend davranış kilitleri (docs/xai-entegrasyon-plani.md §KALAN-2026-08-26).

A4: landmark yanıtı `fgs_bantlari` taşır (thresholds_calibrated.json p5/p95 — UI
    'ölçülen değer vs popülasyon bandı' paneli buradan çizilir; dosya yoksa boş dict → panel gizli).
A5: em_fantom/em_petri modülleri em_kedi ile AYNI hafif canlı-sensitivity sarmalayıcısını taşır
    (7+1 forward, PNG/SHAP yok) ve router yanıt meta'sına bağlıdır.
A6: termal/ses uçlarında CAM yöntemi dışa açıldı — allowlist DIŞI değer 422 (sessiz düşüş değil).
"""

from __future__ import annotations

import ast
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi.testclient import TestClient

KOK = Path(__file__).resolve().parents[1]

_BEKLENEN_OLCUMLER = {
    "ear_angle",
    "ear_elev",
    "ear_spread",
    "eye_ratio_avg",
    "mouth_aspect",
    "muzzle_compact",
    "whisker_tension",
    "head_center_y",
}


# ── A4: fgs bantları ─────────────────────────────────────────────────────────
def test_KRITIK_fgs_bantlari_yukleniyor_ve_GECERLI():
    import servers.ai_router as air

    air._FGS_BANTLARI_CACHE = None  # modül-cache'i sıfırla → gerçek dosyadan yüklensin
    bant = air._fgs_bantlari()
    assert set(bant) == _BEKLENEN_OLCUMLER, f"bant anahtarları kalibrasyonla uyuşmuyor: {sorted(bant)}"
    for ad, b in bant.items():
        assert set(b) == {"p5", "p95"}, f"{ad}: fazla/eksik alan sızdı (UI sözleşmesi p5/p95): {b}"
        assert b["p5"] < b["p95"], f"{ad}: p5 >= p95 ({b}) — bant dejenere"
    # cache davranışı: ikinci çağrı AYNI nesneyi döndürür (her istekte disk okunmaz)
    assert air._fgs_bantlari() is bant


def test_KARSIT_KANIT_dosya_yokken_bos_dict_ZARIF(monkeypatch):
    """Kalibrasyon dosyası okunamazsa panel GİZLENİR (boş dict) — landmark yanıtı DÜŞMEZ."""
    import servers.ai_router as air

    monkeypatch.setattr(air, "_FGS_BANTLARI_CACHE", None)
    monkeypatch.setattr(air, "project_root", str(KOK / "OLMAYAN_DIZIN"))
    assert air._fgs_bantlari() == {}
    air._FGS_BANTLARI_CACHE = None  # sonraki testler gerçek dosyayı görsün


def _anahtarlar(sozluk: ast.Dict) -> dict:
    """Sözlük sabitinin dizge anahtarları → değer düğümü (yalnız KOD; yorumdaki satır sayılmaz)."""
    return {
        k.value: v
        for k, v in zip(sozluk.keys, sozluk.values)
        if isinstance(k, ast.Constant) and isinstance(k.value, str)
    }


def _yayilanlar(sozluk: ast.Dict) -> set:
    """`{**ad, ...}` yayılımlarının adları."""
    return {v.id for k, v in zip(sozluk.keys, sozluk.values) if k is None and isinstance(v, ast.Name)}


def _cagri_adi(dugum) -> str | None:
    if isinstance(dugum, ast.Call):
        f = dugum.func
        return f.id if isinstance(f, ast.Name) else (f.attr if isinstance(f, ast.Attribute) else None)
    return None


def _donus_sozlukleri(fn) -> list:
    """Ucun YANIT sözlükleri: `return {…}` ya da `return JSONResponse({…})` / `JSONResponse(content={…})` ile DÖNEN ve `"status"`
    anahtarı taşıyan sözlük sabitleri (hata gövdeleri — `{"error": …}` — ve ara sözlükler, ör. `hw_params = {…}`, SAYILMAZ)."""
    sozlukler = []
    for d in ast.walk(fn):
        if not isinstance(d, ast.Return) or d.value is None:
            continue
        v = d.value
        if isinstance(v, ast.Call) and _cagri_adi(v) == "JSONResponse":
            adaylar = list(v.args[:1]) + [k.value for k in v.keywords if k.arg == "content"]
        else:
            adaylar = [v]
        sozlukler += [s for s in adaylar if isinstance(s, ast.Dict) and "status" in _anahtarlar(s)]
    return sozlukler


def test_YAPISAL_landmark_yaniti_bantlari_tasir():
    """Çıpa GERÇEK çağrıya pinli (yapısal-çıpa kırılganlığı dersi): landmark JSONResponse
    gövdesi `fgs_bantlari` alanını _fgs_bantlari() ÇAĞRISIYLA doldurur.

    ⚠️ D5.57 (B-10.172): eskiden `'"fgs_bantlari": _fgs_bantlari(),' in src` + 600 karakterlik pencere — satır `# ` ile yoruma alınınca
    YEŞİLDİ. Artık AST: KODDAKİ bir yanıt sözlüğünde `"fgs_bantlari"` anahtarının değeri `_fgs_bantlari()` çağrısı ve AYNI sözlükte
    `"fgs_total"` var.
    ⚠️ TUR 2 (çürütücü dc): "dosyadaki HERHANGİ bir sözlük" kabul ediliyordu — alan yanıttan silinip `hw_params = {"fgs_total": …,
    "fgs_bantlari": _fgs_bantlari()}` iç sözlüğüne taşınınca YEŞİLDİ. Artık YALNIZ `/api/ai/vision/landmark` ucunun DÖNDÜRDÜĞÜ
    (`return JSONResponse(content={…})`) sözlük. Değer akışı: `test_KRITIK_D557_landmark_yaniti_FGS_alanlarini_UST_DUZEYDE_tasir`."""
    src = (KOK / "apps/backend/servers/ai_router.py").read_text(encoding="utf-8")
    donus = _donus_sozlukleri(_uc_dugumu(src, "/api/ai/vision/landmark"))
    assert donus, "aparat: landmark ucunun yanıt sözlüğü bulunamadı (çıpa kaymış)"
    for s in donus:
        a = _anahtarlar(s)
        assert _cagri_adi(a.get("fgs_bantlari")) == "_fgs_bantlari", (
            "landmark YANITI bant alanını kaybetti (A4 regresyonu) — dönen sözlükte `\"fgs_bantlari\": _fgs_bantlari()` yok: "
            f"{sorted(a)}"
        )
        assert "fgs_total" in a, "bant alanı landmark yanıt gövdesinden ayrı düşmüş"


def _uc_dugumu(src: str, yol: str):
    """Route dekoratörünün ilk argümanı `yol` olan fonksiyonun AST düğümü.

    ⚠️ `src[i : i + 4000]` karakter penceresinin yerine geçer (ADIM 2 ve ADIM 3'te, 2026-09-11, pencere ucun yanıt sözlüğüne yorum
    eklenince aranan alanı dışarıda bırakıp SAHTE KIRMIZI verdi). ⚠️ D5.57 (B-10.172): eski `_uc_govdesi` / `_fonksiyon_govdesi`
    gövdeyi METİN döndürüyordu → yoruma alınmış alan satırı da "var" sayılıyordu; artık düğüm döner, alanlar `_anahtarlar` /
    `_yayilanlar` ile KODDAN okunur. Dekoratör çağrısının argümanı karşılaştırılır (yorum / docstring'deki yol sayılmaz).
    """
    for d in ast.walk(ast.parse(src)):
        if isinstance(d, (ast.FunctionDef, ast.AsyncFunctionDef)):
            for dek in d.decorator_list:
                if isinstance(dek, ast.Call) and dek.args and getattr(dek.args[0], "value", None) == yol:
                    return d
    raise AssertionError(f"{yol} rotasini tasiyan fonksiyon BULUNAMADI (uc silinmis olabilir)")


# ── Kapı-paritesi (düşman-doğrulama 2026-08-27): landmark + cat_organ GPU yolu ──
def test_KRITIK_fgs_bantlari_TEK_KAYNAK_paritesi():
    """Kanonik modül fonksiyonu (ai_service bunu kullanır) router'ın döndürdüğüyle BİREBİR
    aynı olmalı — ayrışırsa GPU ve gömülü profil farklı bant gösterir."""
    import servers.ai_router as air

    from ai_hub.cat_landmark.inference_cat_landmark import fgs_bantlari

    air._FGS_BANTLARI_CACHE = None
    assert fgs_bantlari() == air._fgs_bantlari(), "modül bantları ile router bantları ayrıştı"
    assert set(fgs_bantlari()) == _BEKLENEN_OLCUMLER


def test_YAPISAL_ai_service_landmark_ve_cat_organ_PARITESI():
    """GPU mikroservis yanıtları A2/A4 alanlarını taşımalı (düşman-doğrulama: taşımıyordu —
    rozetler + ölçüm-band paneli GPU dağıtımında sessizce ölüydü)."""
    src = (KOK / "ai_service/app.py").read_text(encoding="utf-8")

    # ⚠️ Çıpa AST'ye pinli: `src[i : i + 4000]` karakter penceresi, ucun gövdesine yorum ya da
    # yeni alan girdiğinde aranan alanı dışarıda bırakır (ADIM 2 ve ADIM 3'te iki kez ölçüldü).
    # ⚠️ D5.57 (B-10.172): uç gövdesi METİN olarak aranıyordu → yoruma alınmış `# "fgs_bantlari": …` satırı da sayılıyordu.
    # Artık ucun KODUNDAKİ sözlük sabitlerinin anahtarları (AST; yorum görünmez).
    # ⚠️ TUR 2 (çürütücü de): ucun TÜM sözlüklerinin anahtarları BİRLEŞTİRİLİYORDU — `raw_fgs` ana yanıttan silinip 400 hata
    # gövdesine taşınınca YEŞİLDİ. Artık ucun DÖNDÜRDÜĞÜ her YANIT sözlüğü (`"status"` taşıyan `return {…}`) alanları TEK TEK taşır.
    def _yanit_sozlukleri(yol: str) -> list:
        donus = [_anahtarlar(s) for s in _donus_sozlukleri(_uc_dugumu(src, yol))]
        assert donus, f"aparat: ai_service {yol} yanıt sözlüğü bulunamadı (çıpa kaymış)"
        return donus

    for anahtar in _yanit_sozlukleri("/infer/landmark"):
        for alan in ("fgs_bantlari", "raw_fgs", "action_units"):
            assert alan in anahtar, f"ai_service landmark yanıtı {alan!r} taşımıyor (A4 GPU'da ölü): {sorted(anahtar)}"
        assert _cagri_adi(anahtar["fgs_bantlari"]) == "_fgs_bantlari_tek", (
            "ai_service landmark bantları TEK-KAYNAK modülden değil"
        )
    for anahtar in _yanit_sozlukleri("/infer/cat_organ"):
        for alan in ("mirror_warning", "anatomic_consistency"):
            assert alan in anahtar, f"ai_service cat_organ yanıtı {alan!r} taşımıyor (A2 GPU'da ölü): {sorted(anahtar)}"


class _Dizi:
    """torch tensörü taklidi — landmark uçlarının okuduğu yüzey: `[i]`, `len()`, `.cpu()`, `.numpy()`."""

    def __init__(self, a):
        self._a = np.asarray(a, dtype=np.float32)

    def __getitem__(self, i):
        return _Dizi(self._a[i])

    def __len__(self):
        return len(self._a)

    def cpu(self):
        return self

    def numpy(self):
        return self._a


def _sahte_poz_modeli(kp_piksel: np.ndarray, kutu: list):
    """YOLO-pose sonucu taklidi: tek kedi yüzü, 48 nokta (piksel), nokta güveni YOK (sevk edilen modelle aynı)."""
    sonuc = SimpleNamespace(
        keypoints=SimpleNamespace(xy=_Dizi([kp_piksel]), conf=None),
        boxes=[SimpleNamespace(xyxy=_Dizi([kutu]))],
    )
    return SimpleNamespace(predict=lambda *a, **k: [sonuc])


def _renkli_jpg() -> bytes:
    import cv2

    ok, buf = cv2.imencode(".jpg", (np.random.default_rng(57).random((96, 96, 3)) * 255).astype(np.uint8))
    assert ok, "aparat: JPEG kodlanamadı"
    return buf.tobytes()


@pytest.mark.parametrize("profil", ["gomulu", "servis"])
def test_KRITIK_D557_landmark_yaniti_FGS_alanlarini_UST_DUZEYDE_tasir(profil, monkeypatch):
    """TUR 2 (çürütücü dc / de) — DAVRANIŞ: GERÇEK landmark ucu (gömülü `/api/ai/vision/landmark` ve :8100 `/infer/landmark`;
    süreç içi TestClient, port YOK) + sahte YOLO-pose sonucu (48 nokta, tohumlu). Yanıtın ÜST DÜZEYİNDE: `detected` true,
    `fgs_total` = Σ eylem birimi = `raw_fgs.fgs_total` (ürünün `compute_fgs`i ile AYNI girdi → aynı sonuç), `action_units` =
    `raw_fgs.action_units`, `fgs_bantlari` TEK-KAYNAK bantlar (8 ölçüm, p5/p95). MUTASYON: bantlar `hw_params` iç sözlüğüne (dc) /
    `raw_fgs` hata gövdesine (de) taşınır, değer `{}` olur → KIRMIZI.
    TUR 3 (çürütücü 2 y9): sahte kutu KAREYDİ (100 × 100) — y eksenini GENİŞLİKLE ölçekleyen uç (`/ bw`) görünmezdi. Kutu artık
    100 × 200 (gerçek kedi yüzü kutusu kare değil) ve `raw_fgs.measurements` beklenenle BİREBİR; ayrıca baş konumu ölçümü
    (`head_center_y` = normalize y ortalaması) testte SABİT tohumlu girdiden bağımsız hesaplanır."""
    from ai_hub.cat_landmark.inference_cat_landmark import compute_fgs, fgs_bantlari

    x1, y1, gen, yuk = 10.0, 20.0, 100.0, 200.0  # KARE DEĞİL: eksen karışması (x/y ölçek takası) görünür olsun
    kutu = [x1, y1, x1 + gen, y1 + yuk]
    kp_norm = np.random.default_rng(557).random((48, 2)).astype(np.float32)
    kp_piksel = kp_norm * np.array([gen, yuk], dtype=np.float32) + np.array([x1, y1], dtype=np.float32)
    beklenen = compute_fgs((kp_piksel - np.array([x1, y1], dtype=np.float32)) / np.array([gen, yuk], dtype=np.float32))
    assert beklenen["fgs_total"] >= 0, (
        "48 noktalı tohumlu girdide compute_fgs skor üretmiyor (-1) — landmark ucu hiçbir yüzü tespit edemez"
    )
    model = _sahte_poz_modeli(kp_piksel, kutu)
    jpg = _renkli_jpg()
    if profil == "gomulu":
        import servers.ai_router as air
        import servers.api_server as apis
        from utils import image_domain

        monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
        monkeypatch.setattr(air, "_get_or_load_model", lambda ad, yukleyici: model)
        monkeypatch.setattr(image_domain, "check", lambda *a, **k: None)  # modalite kapısı bu kapının konusu değil
        import base64

        r = TestClient(apis.app).post("/api/ai/vision/landmark", data={"image_base64": base64.b64encode(jpg).decode()})
        bant_beklenen = air._fgs_bantlari()
    else:
        import ai_service.app as sapp

        monkeypatch.setattr(sapp, "_kapi", lambda *a, **k: None)
        monkeypatch.setattr(sapp.predictors, "get", lambda ad: model)
        r = TestClient(sapp.app).post("/infer/landmark", files={"file": ("y.jpg", jpg, "image/jpeg")})
        bant_beklenen = fgs_bantlari()
    assert r.status_code == 200, f"{profil}: landmark ucu {r.status_code}: {r.text[:200]}"
    j = r.json()
    assert j.get("detected") is True, f"{profil}: aparat — sahte yüz tespit sayılmadı: {sorted(j)}"
    eksik = [a for a in ("fgs_total", "raw_fgs", "action_units", "fgs_bantlari") if a not in j]
    assert not eksik, f"{profil}: landmark YANITI üst düzeyde {eksik} taşımıyor (A2 / A4 alanı düştü): {sorted(j)}"
    assert set(bant_beklenen) == _BEKLENEN_OLCUMLER and j["fgs_bantlari"] == bant_beklenen, (
        f"{profil}: yanıttaki bantlar TEK-KAYNAK bantlar değil: {sorted(j['fgs_bantlari'] or {})}"
    )
    puanlar = [au["score"] for au in (j["action_units"] or {}).values()]
    assert j["fgs_total"] == beklenen["fgs_total"] == sum(puanlar), (
        f"{profil}: fgs_total {j['fgs_total']!r} ≠ compute_fgs {beklenen['fgs_total']!r} / Σ AU {sum(puanlar)}"
    )
    assert (j["raw_fgs"] or {}).get("fgs_total") == j["fgs_total"], (
        f"{profil}: raw_fgs yanıtla çelişiyor: {j['raw_fgs']!r}"
    )
    assert j["action_units"] == (j["raw_fgs"] or {}).get("action_units"), (
        f"{profil}: action_units raw_fgs ile çelişiyor"
    )
    olcum = (j["raw_fgs"] or {}).get("measurements") or {}
    assert olcum == beklenen["measurements"], (
        f"{profil}: kare OLMAYAN kutuda ölçümler kutuya göre normalize edilmemiş (eksen karışması?): "
        f"{ {k: olcum.get(k) for k in ('head_center_y', 'eye_aperture_ratio', 'ear_spread')} } ≠ "
        f"{ {k: beklenen['measurements'][k] for k in ('head_center_y', 'eye_aperture_ratio', 'ear_spread')} }"
    )
    assert abs(float(olcum["head_center_y"]) - float(kp_norm[:, 1].mean())) < 1e-3, (
        f"{profil}: head_center_y {olcum['head_center_y']} ≠ normalize y ortalaması {float(kp_norm[:, 1].mean()):.4f} "
        "(y ekseni kutu YÜKSEKLİĞİYLE ölçeklenmiyor)"
    )


@pytest.mark.parametrize("profil", ["gomulu", "servis"])
def test_KRITIK_D557_landmark_IKI_tespitte_olcumler_ILK_tespitin_KUTUSUYLA(profil, monkeypatch):
    """TUR 3b (çürütücü 3 d1) — DAVRANIŞ: yukarıdaki kolun aparatı TEK tespit veriyordu; servis ucunda `r.boxes[0]` → `r.boxes[-1]`
    (noktalar İLK tespitten, kutu SON tespitten) geniş kümede (331 passed) YEŞİLDİ — iki kedi yüzlü karede ölçümler yanlış kutuyla
    normalize edilir. Kapı: sahte YOLO-pose sonucu İKİ tespit (ikinci kutu ve noktaları farklı, kare değil); yanıtın
    `raw_fgs.measurements` ve `fgs_total`i İLK tespitin noktaları İLK tespitin kutusuyla normalize edilerek hesaplanan `compute_fgs` ile
    BİREBİR (iki profil). MUTASYON: kutu / nokta başka tespitten (son / ilk karışması) → KIRMIZI."""
    import base64

    from ai_hub.cat_landmark.inference_cat_landmark import compute_fgs

    kutu1, kutu2 = [10.0, 20.0, 110.0, 220.0], [300.0, 40.0, 380.0, 100.0]  # 100 × 200 ve 80 × 60 — ikisi de kare DEĞİL
    kp_norm = np.random.default_rng(557).random((48, 2)).astype(np.float32)
    kp1 = kp_norm * np.array([100.0, 200.0], dtype=np.float32) + np.array([10.0, 20.0], dtype=np.float32)
    kp2 = np.random.default_rng(9).random((48, 2)).astype(np.float32) * np.array(
        [80.0, 60.0], dtype=np.float32
    ) + np.array([300.0, 40.0], dtype=np.float32)
    beklenen = compute_fgs(
        (kp1 - np.array([10.0, 20.0], dtype=np.float32)) / np.array([100.0, 200.0], dtype=np.float32)
    )
    assert beklenen["fgs_total"] >= 0, "aparat: tohumlu ilk yüz skor üretmiyor (-1) — kıyas vakumda"
    sonuc = SimpleNamespace(
        keypoints=SimpleNamespace(xy=_Dizi([kp1, kp2]), conf=None),
        boxes=[SimpleNamespace(xyxy=_Dizi([kutu1])), SimpleNamespace(xyxy=_Dizi([kutu2]))],
    )
    model = SimpleNamespace(predict=lambda *a, **k: [sonuc])
    jpg = _renkli_jpg()
    if profil == "gomulu":
        import servers.ai_router as air
        import servers.api_server as apis
        from utils import image_domain

        monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
        monkeypatch.setattr(air, "_get_or_load_model", lambda ad, yukleyici: model)
        monkeypatch.setattr(image_domain, "check", lambda *a, **k: None)  # modalite kapısı bu kapının konusu değil
        r = TestClient(apis.app).post("/api/ai/vision/landmark", data={"image_base64": base64.b64encode(jpg).decode()})
    else:
        import ai_service.app as sapp

        monkeypatch.setattr(sapp, "_kapi", lambda *a, **k: None)
        monkeypatch.setattr(sapp.predictors, "get", lambda ad: model)
        r = TestClient(sapp.app).post("/infer/landmark", files={"file": ("y.jpg", jpg, "image/jpeg")})
    assert r.status_code == 200, f"{profil}: landmark ucu {r.status_code}: {r.text[:200]}"
    j = r.json()
    assert j.get("detected") is True, f"{profil}: aparat — sahte yüz tespit sayılmadı: {sorted(j)}"
    olcum = (j.get("raw_fgs") or {}).get("measurements") or {}
    fark = {k: (olcum.get(k), v) for k, v in beklenen["measurements"].items() if olcum.get(k) != v}
    assert not fark and set(olcum) == set(beklenen["measurements"]), (
        f"{profil}: İKİ tespitte ölçümler ilk tespitin KUTUSUYLA normalize edilmemiş (kutu / nokta eşleşmesi; (yanıt, beklenen)): {fark}"
    )
    assert j.get("fgs_total") == beklenen["fgs_total"], (
        f"{profil}: İKİ tespitte fgs_total {j.get('fgs_total')!r} ≠ ilk tespitin compute_fgs'i {beklenen['fgs_total']!r}"
    )


_EM_UCLARI = {
    # uç: (predictors anahtarı, XAI modülü, sahte yük, analiz alanları)
    "em_fantom": (
        "em_fantom",
        "ai_hub.inference_em_fantom.inference_em_fantom",
        {
            "tumor_regions": [
                {"organ_id": 1, "label": "tumor", "centroid_cabin_mm": [12.0, -4.0, 30.0], "area_mm2": 9.5}
            ],
            "healthy_regions": [],
        },
        (
            "success",
            "method",
            "n_tumor",
            "n_healthy",
            "tumor_regions",
            "healthy_regions",
            "mm_per_px",
            "status",
            "error",
        ),
    ),
    "em_petri": (
        "em_petri",
        "ai_hub.inference_em_petri.inference_em_petri",
        {
            "wells": [{"organ_id": 1, "label": "cancer", "centroid_cabin_mm": [5.0, 6.0, 7.0]}],
            "plausibility": {"ok": True},
        },
        (
            "success",
            "method",
            "n_wells",
            "n_cancer",
            "n_healthy",
            "wells",
            "plausibility",
            "mm_per_px",
            "status",
            "error",
        ),
    ),
}


def test_KRITIK_ai_service_termal_ses_allowlist_422():
    """A6 GERÇEK paritesi: :8100'e doğrudan geçersiz CAM yöntemi 422 almalı (eskiden zarif
    düşüşe yutuluyordu — çağıran yazım hatasını asla öğrenemiyordu)."""
    from ai_service.app import app as svc_app

    svc = TestClient(svc_app)
    for uc in ("/infer/thermal", "/infer/sound"):
        r = svc.post(uc, files={"file": ("x.bin", b"0" * 400)}, data={"xai_method": "grad-cam"})
        assert r.status_code == 422 and "xai_method" in r.text, f"{uc}: {r.status_code} {r.text[:120]}"
        # KARŞIT: geçerli yöntem allowlist'e TAKILMAZ (girdi-kapısı vs. farklı hata dönebilir)
        r = svc.post(uc, files={"file": ("x.bin", b"0" * 400)}, data={"xai_method": "eigencam"})
        assert not (r.status_code == 422 and "xai_method" in r.text), f"{uc}: geçerli yöntem reddedildi"


# ── A6: termal/ses xai_method allowlist ──────────────────────────────────────
@pytest.fixture(scope="module")
def client():
    import servers.api_server as apis

    return TestClient(apis.app)


@pytest.mark.parametrize("uc", ["/api/ai/vision/thermal", "/api/ai/sound/cat"])
def test_KRITIK_gecersiz_xai_method_422(client, uc):
    r = client.post(uc, data={"xai_method": "shap_deep"})  # allowlist dışı
    assert r.status_code == 422, f"{uc}: geçersiz CAM yöntemi sessizce yutuldu ({r.status_code})"
    assert "xai_method" in r.text, r.text


@pytest.mark.parametrize("uc", ["/api/ai/vision/thermal", "/api/ai/sound/cat"])
@pytest.mark.parametrize("yontem", ["gradcam++", "gradcam", "eigencam", "hirescam"])
def test_KARSIT_KANIT_gecerli_yontem_allowliste_TAKILMAZ(client, uc, yontem):
    """Geçerli yöntem, girdi eksik olsa bile allowlist 422'sine TAKILMAMALI —
    dönen hata (girdi-yok) xai_method'dan bahsetmez."""
    r = client.post(uc, data={"xai_method": yontem})
    assert not (r.status_code == 422 and "xai_method" in r.text), (
        f"{uc}/{yontem}: allowlist geçerli yöntemi reddetti — UI seçenekleri kilitlenir"
    )
