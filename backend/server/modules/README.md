# Geliştirici modülleri

Bu klasördeki her alt klasör bir **kontrol modülüdür** (istem 53, sahip kararları Y298 / Y299). Modüller satılan üründe
**varsayılan olarak gizlidir**; Ayarlar → Servis (kurulumu yapan) → Geliştirici modülleri açılınca Seans (araştırmada Deney) ekranındaki modül seçicide görünürler.
Aynı anda yalnızca **bir** modül sürülebilir.

Her modül klasöründe şunlar bulunur:

| dosya | içerik |
|---|---|
| `modul.json` | kimlik (klasör adıyla aynı), görünen ad (TR + EN), sürüm, bağlantı türü, parametre sınırları, kart bekçisi süresi (`bekci_ms` ≥ 1500), kart bilgisi |
| `KART.md` | kart bilgi formu (mikroişlemci, sürme kartı, bağlantı, bobin, akım sınırı, bekçi) |
| `surucu.py` | `class Surucu(BobinSurucusu)` (`backend/server/src/pemf_backend/modules/module_driver.py`); sunucudan **ayrı bir süreçte** çalışır |

Panel kodu `frontend/ui/src/modules/<kimlik>/` altında bulunur.

Kurallar (PLAN §2 A + B) kabul testleriyle ve sürücü denetleyicisiyle (`backend/server/src/pemf_backend/modules/module_checker.py`) ölçülür. Örnek ölçüm için
`backend/server/tests/test_GA_B4_example_module_ok.py` ve `backend/server/tests/test_GA_B5_driver_checker.py` dosyalarına bakın. Kuralları geçmeyen modül
birleştirilmez.

`ornek/` klasörü sahte kartla (`fake_board.py`, ayrı süreçte çalışır, ağ portu dinlemez) uçtan uca çalışan örnek modüldür.
Kartsız geliştirme bu modülle yapılır.
