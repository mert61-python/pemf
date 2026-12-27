# web_static/ — Eski Statik Arayüz Kaynakları · **LEGACY / KULLANILMIYOR**

React'e geçmeden önceki **elle yazılmış vanilla JS/CSS** arayüzün kalıntısı (`css/main.css`, `js/main.js`, ~Haziran 2026).

- **Bugünkü durum:** Hiçbir Python kodu bu klasörü SERVİS ETMİYOR (yalnız paket yolu sabiti `apps/backend/utils/paket_yollari.py` `WEB_STATIC` var; `api_server.py` yalnız `/simulator` ve `/` = `frontend/dist`'i mount eder). **Ölü.**
- **Yerine geçen:** React arayüz — [`../apps/ui/`](../apps/ui/README.md) → `../frontend/dist`.
- Silinmeden referans olarak bırakıldı; runtime davranışını etkilemez — ama klasör HÂLÂ paketlenir: `build_tools/PEMF_Backend_onedir.spec` `web_static/`i `_internal/web_static` olarak gömer, `build_tools/paket_sozlesmesi.py` (`ZORUNLU_GIRDILER`) onu zorunlu izlenen girdi sayar; klasör yoksa derleme DURUR (`tools/ci/tests/test_silinecek_sanilan_dizinler_CANLI.py`).

---
İlgili: [proje geneli](../README.md) · [güncel arayüz: apps/ui/](../apps/ui/README.md)
