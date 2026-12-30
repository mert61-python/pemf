# backend/server/scripts/ — Ürün Betikleri (servis kurulumu · hotspot · kaldırma)

Kullanıcı makinesinde koşan PowerShell betikleri; pakete `scripts/` adıyla girer (`tools/build/make_base_zip.py::ADD_SCRIPTS`, launcher ve Inno `.iss` oradan çağırır). Geliştirici / yayın / CI araçları burada DEĞİL: [`tools/`](../../../tools/README.md). Depo kökü ve profil dosyası (`infra/deploy/<Mode>.env`) YALNIZ betik gerçekten `backend/server/scripts/` altındayken üç üst klasörde aranır — kurulu üründe bir üst (`<kurulum>\deploy\`) kullanılır.

## Servis kurulumu (klinik/sunucu)
| Script | Görev |
|---|---|
| `setup_services.ps1` | Dağıtılmış yerleşimde üretim kurulumu — `{app}`'ten backend+mosquitto servisleri; `-Mode device\|server\|staging`, `-Uninstall`; Inno `.iss` çağırır |
| `install_backend_service.ps1` | **İkinci desteklenen kurulum yolu** (A-11; sahadaki yol launcher'dır): `PemfBackend`'i NSSM Windows servisi olarak kurar (frozen EXE'yi tercih eder); servis ortamı `deploy\<Mode>.env` profilinden — `setup_services.ps1` ile aynı ayrıştırma (at-rest şifreleme, veri kökü, STM portu, izinli adlar); profil yoksa servise dokunmadan durur; SCM `depend=` YOK; tünel yalnız `-EnableTunnel` ile |
| `install_mosquitto.ps1` | ⛔ **KULLANIMDAN KALKTI** (Y205 · S-D5.15) — eski ağ geçidi broker kurulumu; desteklenen hiçbir yol çağırmaz (D5 H-2 kapısı). Dosya silinmedi; sahada bıraktığı izlerin temizliği sahibin işi |
| `install_mosquitto_service.ps1` | Mosquitto bağımsız oto-başlar servis (offline) |

## Gateway / hotspot (LattePanda klinik mini-PC)
| Script | Görev |
|---|---|
| `setup_gateway.ps1` | ⛔ **KULLANIMDAN KALKTI** (Y205 · S-D5.15) — eski açılış betiği (hotspot + Mosquitto + GUI); desteklenen yol başlatıcıdır. Dosya silinmedi; sahada açılışa bağlanmışsa kaldırılması sahibin işi |
| `start_hotspot.ps1` | `PEMF-Gateway` Wi-Fi hotspot'unu başlat (çıkış: 0 = açık / yapılacak yok · 1 = açılamadı · 3 = 100 sn doldu, hâlâ açılıyor; mobil istemciler katılır; ESP kartları 2026-09-11'de söküldü); logon Scheduled Task (bekçi `-BekciKipi`: backend yoksa ya da `PEMF_HOTSPOT` kapalıysa — süreç / kullanıcı / makine ortamı — hotspot açmaz, INC-E-8). Parola CİHAZ BAŞINA (HU-242.1 · Y538): hotspot kapalıyken ilk açılışta rastgele üretilir — SHP-4: OKUNUR (5 sık Türkçe kelime + 2 rakam, kriptografik; 2.4.2'nin 16 karakterlik parolası hotspot kapalıyken BİR KEZ okunura çevrilir, aynı koşuda uygulanır; dosyaya ancak AP'ye uygulandıktan SONRA yazılır — uygulanamazsa eski parola sürer, INC-E-7; aynı hotspot.json için tek koşu, adlandırılmış kilit) (açık hotspot'ta üretilmez — kapandıktan sonraki koşu üretir ve uygular; R4-A.1), cihazın hotspot.json dosyasına (ProgramData, yazılamazsa LOCALAPPDATA) yazılır; telefon onu cihaz ekranındaki Sistem Durumu'ndan okur. Açık erişim noktası PEMF'in adı değilse (kullanıcının kendi hotspot'u) adını yalnız okuyup hotspot.json'un yanındaki durum dosyasına (hotspot_durum.json, çalışma anında oluşur) yazar — ekran PEMF parolası yerine nedeni söyler (R4b-F.1). DS-09: betiğin TOPLAM süresi 100 sn ile sınırlı (arka uç 120 sn'de keser); açık ağın gerçek parolası dosyadakinden farklıysa aynı kayda işaret konur ve ekran parola göstermez; `-Kapat` kilidi alamazsa da kapatır; koşu sürerken PEMF kapanırsa ağ açılmaz, açılmışsa geri kapatılır |
| `install_hotspot_task.ps1` | `PEMF-Hotspot` **keep-alive görevini** kullanıcı kapsamında kurar/kaldırır. ⚠️ 2026-09-10'da `setup_services.ps1` içinden ayrıldı: launcher ile kurulan makineler görevi HİÇ almıyordu, hotspot ağ değişiminde/yeniden başlatmada düşüyordu |

## Kaldırma / teardown (KVKK-farkında)
| Script | Görev |
|---|---|
| `pemf_footprint.ps1` | **Tek-kaynak** — PEMF'in oluşturduğu her artefakt (servis/task/firewall/registry/data); tüm kaldırıcılar bunu tüketir |
| `pemf_teardown.ps1` | Birleşik teardown motoru (`pemf_footprint.ps1` tüketir; backend/tüm-kapsamlar) |
| `pemf_uninstall_all.ps1` | Bağımsız tam kaldırıcı — üç installer'ın izini tek komutta siler (destek/sıfırlama + KVKK kanıtı) |

## ⚠️ Dikkat
- Cihaz-güvenliği: teardown/uninstall bobinleri **her kill'den önce** E-stop'lar (regresyon yapma).
- `pemf_footprint.ps1` tek-kaynaktır — yeni artefakt eklersen önce burayı güncelle.

---
İlgili: [docs/BUILD.md](../../../docs/BUILD.md) · [infra/deploy/](../../../infra/deploy/README.md) · [tools/](../../../tools/README.md) · [launcher/](../../../launcher/README.md)
