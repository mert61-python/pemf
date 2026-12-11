# templates/ — Eski Sunucu-Tarafı HTML Şablonu · **LEGACY / KULLANILMIYOR**

Daha eski, **sunucu-render** bir mobil görünümün kalıntısı: `mobile.html` (~Haziran 2026) + `static/pemf_heart_icon.png`.

- **Bugünkü durum:** Kod tabanında Jinja2 / `TemplateResponse` / `render_template` **yok** → bu şablon hiç kullanılmıyor. **Ölü.**
- **Yerine geçen:** Arayüz artık React — [`../apps/ui/`](../apps/ui/README.md) → `../frontend/dist`.
- Silinmeden bırakıldı; runtime davranışını etkilemez — ama klasör HÂLÂ paketlenir: `build_tools/PEMF_Backend_onedir.spec` `templates/`i `_internal/templates` olarak gömer, `build_tools/paket_sozlesmesi.py` (`ZORUNLU_GIRDILER`) onu zorunlu izlenen girdi sayar; klasör yoksa derleme DURUR.

---
İlgili: [proje geneli](../README.md) · [güncel arayüz: apps/ui/](../apps/ui/README.md)
