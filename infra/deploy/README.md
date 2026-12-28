# PEMF Backend — Dağıtım Rehberi (Klinik PC + 24/7 Sunucu)

> ## ⚠️ ESP ALT SİSTEMİ ŞU AN DEVRE DIŞI (2026-09-11)
>
> Sahip ESP kartlarını sistemden **söktü**. Bobin 6-7 zaten 2026-09-10'da STM32'ye taşınmıştı;
> geriye ESP olarak yalnız **slot 8** kalmıştı ve o da artık takılı değil.
>
> **Tek kaldıraç:** `PEMF_ESP_ENABLED` (varsayılan `0`) → `backend/server/src/pemf_backend/device/live_state.esp_etkin()`
> * `0` — MQTT dinleyicisi hiç başlamaz, `_mqtt_publish` yayın yapmadan `False` döner,
>   arayüzde "ESP / MQTT" rozeti çizilmez (durum `devre_disi`, arıza değil).
> * `1` — aşağıda anlatılan her şey **aynen** geri gelir.
>
> ⚠️ **KOD SİLİNMEDİ, SİLİNMEYECEK** (sahip: "ileride tekrar hibrit ESP+STM ya da sadece ESP
> sistemine dönebilirim"). Bu belgedeki MQTT/Mosquitto anlatımı **geçerlidir** — yalnız bugün
> kullanılmıyor. Kapı: `backend/server/tests/test_internetsiz_ve_esp_kapali.py`.


**Ana fikir:** Aynı frozen EXE (`PEMF_Backend.exe`) her yerde çalışır. Fark **yalnız ortam
değişkenleri** ile → `infra/deploy/device.env` (klinik), `infra/deploy/server.env` (sunucu/demo),
`infra/deploy/staging.env` (üretim-benzeri doğrulama — audit B-9.4); pakette `_internal\deploy\` altındadır. Python kodu değişmez; kurulum scripti
`setup_services.ps1 -Mode device|server|staging` doğru profili okur.

> **Profil dosyaları UTF-8 kaydedilir (Y205 · S-D5.21):** `deploy\*.env` elle düzenlenirse UTF-8 olarak kaydedin. Kurulum betikleri
> (`setup_services.ps1`, `install_backend_service.ps1` — `Read-PemfProfilEnv`) profili hem PowerShell 5.1'de hem 7'de UTF-8 okur;
> Not Defteri'nde "ANSI" ile kaydedilen dosyada ASCII dışı değerler (Türkçe karakterli yol / ad) bozuk okunur.

> **Staging (B-9.4):** Bir release'i GERÇEK klinik cihazına deploy ETMEDEN önce sınamak için
> üretim-benzeri profil: simülasyon (donanımsız) + auth/at-rest-şifreleme AÇIK. **AYRI (D2.74):** servis adı
> (`PemfBackendStaging`), veri/log kökü (`C:\ProgramData\PEMF_Staging`), bulut cihaz kimliği, API portu (8010), güvenlik duvarı
> kuralı; kurulum/kaldırma klinik servisini durdurmaz/silmez, klinik backend'ini öldürmez, klinik ACİL DURDUR'unu göndermez.
> **PAYLAŞILAN:** UDP keşif portu 5051 (aynı makinede keşif yalnız birinde çalışır) → QA için **ayrı makine önerilir**.
> Staging paketi **ayrı bir dizine** açılır; klinik kurulum dizininden (`PemfBackend` servisinin dizini) koşulursa betik hiçbir şey
> değiştirmeden durur: `setup_services.ps1 -AppDir C:\PEMF_Staging -Mode staging` (kaldırma: `… -Mode staging -Uninstall`;
> staging veri kökü korunur).

---

## 1) Dağıtım dosya listesi

| Dosya / klasör | Amaç | Kim için |
|---|---|---|
| `dist\PEMF_Backend\PEMF_Backend.exe` + `_internal\` | Backend (FastAPI:8000), self-contained, Python gerekmez | **BOTH** |
| `_internal\bin\mosquitto\` | MQTT broker 1883 — ESP slot 8 (offline gömülü). ⚠️ ESP kapalıyken KULLANILMAZ | DEVICE |
| `_internal\frontend\dist\` | React web UI (FastAPI `/` kökünden serve) | **BOTH** |
| `_internal\deploy\device.env` / `server.env` | Profil knob'ları (EXE'ye bundle edilir) | her biri |
| `_internal\bin\cloudflared\cloudflared.exe` | Uzaktan erişim tüneli — **elle eklenir** (bkz. §4) | DEVICE |
| `nssm.exe` | Windows servis sarmalayıcı (çökme→5sn restart) | **BOTH** |
| `setup_services.ps1` | Üretim kurulum (`-Mode device|server`) | **BOTH** |
| `install_mosquitto_service.ps1` | Mosquitto'yu ayrı servis yapar | DEVICE |
| `PEMF_Backend_Setup.iss` (`tools\build\`) → `PEMFBackendSetup_<mod>_v<sürüm>.exe` | Tek-tık Inno installer (klinik; ALTERNATİF kanal — sahadaki asıl kurulum launcher, bkz. §8 ve `BUILD.md` §3b) | DEVICE |
| `VC_redist.x64.exe` | VC++ 2015-2022 | **BOTH** |

> 🔒 Supabase yalnız **anon (publishable)** key gömülür. `service_role` **ASLA** dağıtılmaz.

---

## 2) Klinik (device) — gerçek donanım, uzaktan erişim AÇIK

1. **Ön koşul:** Windows 10/11, Administrator. STM32 USB sürücüsü kurulu (ST-Link VCP). VC++ redist.
2. `PEMFBackendSetup_device_v<sürüm>.exe`'yi Administrator çalıştır → dosyalar `C:\Program Files\PEMF Backend`'e kopyalanır (`DefaultDirName={autopf}\PEMF Backend`).
3. Installer `setup_services.ps1 -AppDir {app} -Mode device` çağırır:
   - Bundled **mosquitto** → Windows servisi (1883).
   - **PemfBackend** servisi (NSSM) + `deploy\device.env` env'leri.
   - Firewall: TCP 8000 (API — `PEMF_API_PORT`), TCP 1883 YALNIZ hotspot alt ağından (192.168.137.0/24 — ESP bobin 8; ESP kapalıyken de kurulur), UDP 5051 (keşif).
4. **STM portu OTOMATİK** bulunur (ST-Link USB VID). Tutmazsa `device.env`'e `PEMF_STM_PORT=COMx` yaz.
5. **Uzaktan erişim** `device.env`'de açık (`PEMF_ENABLE_TUNNEL=1` + `PEMF_REQUIRE_AUTH=1`). cloudflared gerekir (§4).
6. Doğrula: `http://localhost:8000/api/health` → STM connected, **7 bobin** (slot 8 ESP'ydi, sökülü). Mobil aynı WiFi → mDNS ile bağlanır.

---

## 3) Sunucu (server) — donanımsız demo/simülasyon, public + TLS

1. **Ön koşul:** Windows (Server da olur), Administrator. Donanım YOK. **Reverse-proxy (IIS/Nginx/Caddy) + TLS** hazırla.
2. `dist\PEMF_Backend\` klasörünü sunucuya kopyala (örn `C:\PEMF`). **Mosquitto KURMA.**
3. `setup_services.ps1 -AppDir C:\PEMF -Mode server` çalıştır:
   - Mosquitto **atlanır** (donanım yok).
   - `deploy\server.env`: `PEMF_SIMULATE=1`, `PEMF_REQUIRE_AUTH=1`, `PEMF_API_HOST=127.0.0.1`, CORS daraltılmış, tünel kapalı.
4. **Reverse-proxy** `https://<domain>` → `http://127.0.0.1:8000` (TLS proxy'de sonlanır). Dışarıya yalnız **443**.
   **Proxy gerçek istemci IP'sini İLETMELİ** — aşağıdaki uyarıya bakın.
5. `server.env`'de `PEMF_CORS_ORIGINS`'i kendi web domain'inizle değiştir. `PEMF_ENCRYPT_AT_REST=1` → `/api/health`'te `atRestEncrypted` doğrula.
6. Doğrula: `https://<domain>/api/health` 200, token'sız kontrol endpoint'i **401**.

### ⚠️ Ters-proxy başlıkları (DENETİM P0)

Yerel/uzak kararı soket kaynak-IP'sine bakar. Proxy loopback'ten bağlandığı için backend her
isteği `127.0.0.1`'den görür. **Nginx `proxy_pass` `X-Forwarded-For`'u kendiliğinden EKLEMEZ.**
Bu iki gerçek birleşince internetten gelen her istek "yerel" sanılıp **auth'tan muaf** olurdu.

İki koruma katmanı devrede: kod (loopback'e bağlıyken loopback ≠ yerel) ve `server.env`'deki
`PEMF_TRUSTED_PROXIES=127.0.0.1,::1`. **`server.env`'den o satırı silmeyin.** Buna rağmen doğru
oran-sınırlama (rate-limit) için proxy'nin gerçek istemci IP'sini iletmesi gerekir:

**Nginx**
```nginx
location / {
    proxy_pass         http://127.0.0.1:8000;
    proxy_set_header   Host              $host;
    proxy_set_header   X-Real-IP         $remote_addr;
    proxy_set_header   X-Forwarded-For   $remote_addr;   # append DEĞİL: istemcinin gönderdiğini EZ
    proxy_set_header   X-Forwarded-Proto $scheme;
    proxy_http_version 1.1;                              # WebSocket (canlı telemetri)
    proxy_set_header   Upgrade           $http_upgrade;
    proxy_set_header   Connection        "upgrade";
    proxy_read_timeout 3600s;
}
```
`X-Forwarded-For $remote_addr` (`$proxy_add_x_forwarded_for` DEĞİL) — aksi halde istemcinin
kendi gönderdiği sahte IP zincire girer ve oran-sınırlama sahte IP döndürerek atlatılır.

**Caddy** `reverse_proxy 127.0.0.1:8000` — `X-Forwarded-For`'u zaten kendi ekler, ek ayar gerekmez.

**IIS (ARR)** URL Rewrite ile `X-Forwarded-For` = `{REMOTE_ADDR}` sunucu değişkenini **set** edin
(append eden varsayılan kuralı değil).

> ⚠️ **Cihazın ÜZERİNDE yerel ters proxy (S-A3.2 · 2-C incelemesi):** "isteğin cihazın kendisinden geldiği" kararı
> (`auth.cihazin_kendisinden_mi` — kliniğin tamamını silme, AI Geçmişi "Tüm Klinik" silmesinin TAMAMI; A-03, Y112) yalnız
> `X-Forwarded-For` ve `cf-*` başlıklarını vekil (proxy) işareti sayar. Cihazın üzerinde bir yerel ters proxy çalıştırılacaksa
> **mutlaka `X-Forwarded-For` eklemelidir**: yalnız `X-Real-IP` / `Forwarded` / `Via` ekleyen bir proxy arkasında ağdaki başka
> bir cihazın isteği "cihazın kendisi" sayılır. (Klinik profilinde cihaz üzerinde böyle bir proxy yoktur.)

---

## 4) cloudflared (klinik uzaktan erişim için ZORUNLU)

Klinikler farklı WiFi'den bağlanacaksa tünel gerekir; binary repoda yok:
1. İndir: https://github.com/cloudflare/cloudflared/releases → `cloudflared-windows-amd64.exe`
2. Şuraya koy: `guii\bin\cloudflared\cloudflared.exe`
3. EXE'yi yeniden derle (`build_backend_exe.ps1`) — spec artık `backend/server/bin/cloudflared`'ı otomatik bundle eder.
4. Klinik kurulumunda tünel zaten `device.env` ile açık; ilk açılışta `tunnel_url` Supabase `devices`'a yazılır.

---

## 5) Token dağıtımı (auth açıkken)

`PEMF_REQUIRE_AUTH=1` iken kontrol endpoint'leri token ister:
- İlk açılışta backend `app_data\api_token.txt` üretir.
- Operatör bu token'ı **web + 8 mobil** istemciye (Ayarlar → API token) güvenli kanaldan girer.
- `emergency_stop` / `health` / discovery muaftır (token'sız çalışır).

---

## 6) Güvenlik kontrol listesi

- [ ] Sunucu public → `PEMF_REQUIRE_AUTH=1` **+** reverse-proxy/TLS **+** CORS daraltma (asla `*`).
- [ ] `service_role` anahtarı hiçbir yere konmadı (yalnız anon/publishable gömülü).
- [ ] Klinik tünel açıksa auth **otomatik zorunlu**: backend tüneli açarken `PEMF_REQUIRE_AUTH=1`'i kendisi zorlar (`backend_service._force_auth_for_tunnel`); `deploy\device.env` ikisini birlikte açar. `-EnableTunnel` kurucunun (Inno → `setup_services.ps1`, tüneli profilden okur) değil, `install_backend_service.ps1`'in (A-11) parametresidir.
- [ ] Klinik MQTT (A-04 · D1.104): broker tabanı **anonimdir** (`allow_anonymous true` — `backend\server\bin\mosquitto\mosquitto.conf`,
  `setup_services.ps1`, `install_mosquitto_service.ps1`); ESP bugün kapalı. Tabana `allow_anonymous false` **yazmayın**: kimliksiz ESP
  firmware'i bağlanamaz, bobin 8'in STOP yolu kopar. Kimlik ESP dönüşünde tek adımla gelir — yönetici PowerShell'de
  `PEMF_Backend.exe --mqtt-kimlik hazirla --firmware <sketch dizini>`: kimlik deposu (`C:\ProgramData\PEMF_System\mqtt_kimlik.json`) +
  broker parola / yetki dosyaları + anonimi ezen kimlik yönergeleri (servis kipinde yalnız yöneticiye yazılabilir `conf.d\pemf_kimlik.conf`;
  launcher kurulumunda hesaba özel çalışma kopyasında satır içi — Y203). Sonra ESP'ler bu başlıkla yakılır ve broker yeniden başlatılır
  (servis kurulumu: `Restart-Service mosquitto`; launcher kurulumu: uygulamayı kapatıp açın). Durum: `PEMF_Backend.exe --mqtt-kimlik durum`.
  `PEMF_MQTT_USER/PASS` broker'ı kimlikli **YAPMAZ** — yalnız kimlik hazırlanmamışken backend'in gönderdiği operatör kimliğidir.
- [ ] Hasta verisi (PII) buluta GİTMİYOR (`PEMF_CLOUD_PATIENT_SYNC=0`) — yalnız local şifreli SQLite.
- [ ] Sunucu: `atRestEncrypted` doğrulandı (sqlcipher binding gömülü mü).

---

## 7) Build notu

`tools\build\PEMF_Backend_onedir.spec` artık `infra/deploy/` (env profilleri) ve (varsa) `backend/server/bin/cloudflared`'ı
da bundle eder. Build: `tools\build\build_backend_exe.ps1` → `<BuildRoot>\dist\PEMF_Backend\` (varsayılan `guii\PEMF_BUILD\dist\PEMF_Backend\`; derin hedefte MAX_PATH için `-BuildRoot C:\PEMF_BUILD`).

---

## 8) Çok hesaplı klinik — ikinci Windows hesabı (Y96 · Y182 · S-LN.5)

Saha kurulumu launcher'dır. Hasta veri dizini `C:\ProgramData\PEMF_System\PEMF_GUI` onu ilk kuran Windows hesabına kilitlidir
(backend `backend/server/src/pemf_backend/security/file_acl.py`). Aynı bilgisayarda İKİNCİ bir Windows hesabı launcher'ı açarsa uygulama hasta kayıtlarını
açamaz (görünür arıza, veri bölünmez) ve launcher **Paylaşımı kur (yönetici)** düğmesini gösterir. Elle grup / ortam değişkeni adımı GEREKMEZ:

1. Düğme tek seferlik yönetici izniyle (UAC) `PEMF Data Users` yerel grubunu kurar (yoksa), bu hesabı ve veriyi kuran hesabı gruba ekler ve
   gruba YALNIZ `PEMF_GUI` ağacında `Değiştir` hakkı verir; kök `PEMF_System` (broker yapılandırması, kimlik depoları) gruba AÇILMAZ (Y202).
   Users / Authenticated Users / Everyone'a hak verilmez (Y96).
2. Hasta verisi bu bilgisayarda gruptaki Windows hesapları arasında **PAYLAŞILIR** (KVKK açısından sahibin bilinçli kararı, Y182).
3. Grup üyeliği Windows oturumu yeniden açılınca geçerli olur: **bu hesapta VE veriyi kuran hesapta** oturumu kapatıp açın, sonra uygulamayı
   başlatın.
4. Ağaçta bağlantı noktası / sembolik bağ / sabit bağ varsa adım hiçbir hak yazmadan durur; UAC reddedilirse hiçbir şey değişmez.

Launcher grubu ADIYLA bulur ve backend'e `PEMF_DATA_GROUP_SID` ortam değişkeniyle verir (`launcher/core/src/install.rs`); backend kilitleri o
grubu korur. Değişken makinede elle tanımlanmışsa yalnız bu makinenin yerel grubu (`S-1-5-21-…`) kabul edilir.
