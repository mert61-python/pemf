# PEMF / DEMA Studio

PEMF / DEMA Studio yerel model ve simülasyon çalışma alanıdır. Ana ekran kedi projelerine ayrılmıştır. Önceki CW‑FT‑50 proje dosyaları ayrı bobin çalışma alanında açılabilir. Uygulama varsayılan tarayıcıda açılır ve yalnızca bu bilgisayardan erişilebilir.

## Windows'ta açma

[Baslat.cmd](Baslat.cmd) dosyasına çift tıklayın. Ana ekranda sfenks pozisyonundaki yetişkin kedi için iki kafes yerleşiminden birini seçin. Daha önce kaydedilmiş bir dosyayı **Dosya → Proje aç** ile açabilir veya pencereye bırakabilirsiniz. Ana ekrandaki **Hazır örnekler** beş PODO VET bobin ayarını, SP‑FT‑180 karşılaştırmasını ve CW‑FT‑50 için arşivlenmiş Elmer çözümünü tek tıklamayla açar. Son kullanılan kedi projeleri bu tarayıcıda saklanır. Uygulamanın çalışması için komut penceresini açık bırakın.

## Kedi modeli

- Sfenks pozisyonundaki yaklaşık 4 kg yetişkin kedi geometrisi mevcut `cstsims/PEMF/cat_geom.py` modelinin parametrik katılarından alınmıştır. Model yan, üst ve ön görünümde incelenebilir. Vücut bölgeleri ayrı ayrı vurgulanabilir.
- İki yerleşim aynı vücut geometrisini kullanır. Konum 1 kafes kirişleri üzerindedir. Konum 2 alt bobin çiftinin üzerindedir. Görünüm vücut koordinatlarında, yerleşim bilgileri kafes koordinatlarındadır.
- Kedi proje dosyası model adını, yerleşimi, görünümü, seçili vücut bölgesini ve varsa fotoğraftan elde edilen gövde ölçülerini kaydeder. Fotoğraf dosyaya eklenmez.

## 3B kafes ve yedi bobin

**Model çalışma alanı → 3B** görünümünde kedi, kafes ve yedi bobin birlikte döndürülür. Her bobinin tepe akımı, fazı ve açık/kapalı durumu değiştirildiğinde kedi yüzeyindeki |B| haritası ve bölge tablosu hemen yenilenir. Tablo tüm vücut ve yedi vücut bölgesi için ortalama ve en yüksek |B| değerini mT olarak verir. Bir bölgeye tıklamak onu sahnede vurgular. Ayarlar kedi proje dosyasına kaydedilir.

- **Bu ayarı A olarak sabitle** düğmesi güncel yerleşimi ve bobin ayarlarını saklar. Sonraki değişiklikler B olur. İki senaryo ortak kamera ve ortak renk ölçeğiyle yan yana çizilir, tabloda bölge ortalamalarının yüzde farkı görünür. Sabitlenen senaryo da proje dosyasına yazılır.
- Bobinler 200 sarımlı, 120 mm yarıçaplı ince halkadır. Konum, eksen ve akım yönleri [model/cabinet.json](model/cabinet.json) dosyasındadır.
- **1 ve 2 numaralı bobinler** listesinden, Konum 2’de kedinin altındaki iki halka yerine SP‑FT‑180 torusu seçilebilir. Torus 37 poloidal ve 15 toroidal turlu tek teldir, üst yüzü kedinin 3 mm altındadır. Alanı, tel yolu üzerinde sonlu parça Biot–Savart toplamıdır.
- Alan, havada kapalı biçimli halka çözümünün süperpozisyonudur. Tüm bobinlerin aynı frekansta sinüs akımı taşıdığı kabul edilir. |B|, karmaşık bileşenlerin Öklid normudur.
- Alüminyum kafesin ve dokunun etkisi dahil değildir. Kedi, fotoğraf ölçülerinden bağımsız olarak standart boyuttadır. Sargıya birkaç milimetre yakın noktalardaki değerler yaklaşıktır.

`node --test tests/coil-field.test.mjs` halka çözümünü doğrudan Biot–Savart integraliyle, yedi bobinli alanı da önceki bağımsız hesapla karşılaştırır.

## Web sürümü

**https://cellular1973-ai.github.io/pemf-dema-studio/** adresinde kurulum gerekmeden açılır. 3B sahne, bölge tablosu, senaryo karşılaştırması, hazır örnekler, voksel anatomi ve kedi oyunu tarayıcıda çalışır. Açılan dosyalar tarayıcıdan dışarı gönderilmez. Yeni Elmer hesabı yalnızca bilgisayara kurulan sürümde yapılır.

`main` dalına gönderilen her değişiklik `.github/workflows/pages.yml` ile yayınlanır. Aynı dosyalar yerelde `python scripts/build_web.py <hedef klasör>` ile oluşturulur.

Ana ekrandaki **Öneri veya hata bildir** bağlantısı GitHub’da yeni bir kayıt açar. Bir kod değişikliğiniz varsa GitHub’da bir pull request oluşturabilirsiniz. [Öneri veya hata bildir](https://github.com/cellular1973-ai/pemf-dema-studio/issues/new) · [Kod katkıları](https://github.com/cellular1973-ai/pemf-dema-studio/pulls)

## Ortak Elmer sunucusu

`py -3.12 shared.py` komutu, davet edilen kişilerin kedi hesabını bu bilgisayardaki Elmer ile yapabildiği ayrı bir sunucu açar. Komut penceresi `#davet=` ile biten bağlantıyı yazar. Kod her açılışta yenilenir, `--code` ile sabitlenebilir.

- Hesaplar geliş sırasıyla, tek tek çalışır. Bekleyen kullanıcı önündeki hesap sayısını görür.
- Yeni hesap için davet kodu gerekir. Kişi başına saatte 60 hesap ve sırada en çok 5 hesap kabul edilir.
- Elmer dosyaları hesap bitince silinir. Sonuçlar yalnızca bellekte, en çok 24 saat tutulur ve sunucu kapanınca kaybolur.
- CW‑FT‑50 hesabı ortak sunucuda kapalıdır.
- Sunucu yalnızca `127.0.0.1:8770` adresini dinler. Başkalarının ulaşması için HTTPS sağlayan bir tünel gerekir. Tünel çalıştığı sürece sayfa internete açıktır.

## Alan bulmacası

**Kedi oyunu → Alan bulmacası** her gün herkese aynı bulmacayı verir. Oyuncu yedi bobini turuncu yön, mavi yön veya kapalı yaparak alanı istenen vücut bölgesinde toplar, bir bölgeyi alandan korur ya da alanı eşit dağıtır. Her bulmacada bir bobin arızalıdır ve beş ölçüm ve iki ipucu hakkı vardır.

- Alan, 3B sahneyle aynı halka çözümünden gelir (Konum 2, bobin başına 1 A). Tarayıcı izin verilen bütün ayarları hesaplar. %100 bunların en iyisi, %0 ortanca ayar veya daha kötüsüdür.
- Çizimdeki her vücut bölümü rengini, modeldeki aynı bölgenin hesaplanan alanından alır. Çizilen baş modeldekinden büyüktür.
- Sonuç WhatsApp’ta paylaşılabilir. Paylaşılan metin çözümü içermez. `#bulmaca` ile biten bağlantı bulmacayı doğrudan açar.
- Günün sonucu ve üst üste oynanan gün sayısı yalnızca bu tarayıcıda saklanır. **Serbest bulmaca** sınırsız oynanır.
- Bulmaca bir oyundur, tedavi ayarı önermez.

## Kedi oyunu

Üst menüdeki **Kedi oyunu** bölümünde kedinin adını, gündüz veya gün batımı ışığını ve 10, 20 ya da 30 saniyelik oyun süresini seçin. Alnı, yanağı ve sırtı fareyle, dokunarak veya bölge düğmeleriyle okşayabilirsiniz. İlk, dördüncü ve sekizinci okşamalar kalp kazandırır. Topladığınız kalpler ve okşama sayısı oyun sonunda hatıra kartında görünür. Mırıltı sesi isteğe bağlıdır. Animasyon ana ekrandaki tekir görselini kullanır.

## Voksel anatomi

**Model çalışma alanı → Voksel anatomi** ile SPARC CatSpine3 bel–sakrum örneği açılır. Altı doku etiketi aksiyel, koronal ve sagital kesitlerde milimetre ölçeğiyle incelenebilir. [Veri kaynağı, lisans ve etiketler](model/sparc/README.md)

**NIfTI etiket dosyası aç** düğmesi fiziksel voksel ölçeği içeren, 0–255 arası etiketli, tek dosyalı 3B NIfTI-1 haritalarını (`.nii` ve `.nii.gz`) tarayıcıda işler.

**Voksel anatomi → Kedi BT** ile tek dosyalı 3B NIfTI-1 veya ham/gzip NRRD (`.nrrd`) hacimleri ayrı bir gri tonlu görünümde açılır. Kesitlerin siyah ve beyaz yoğunluk sınırları ayarlanabilir. Dosyalar tarayıcıda işlenir. Anatomik yönler başlıktan güvenle okunabildiğinde gösterilir. Bu panel anatomik inceleme içindir. Sonlu eleman hesabı çalışma alanındaki mevcut kedi geometrisiyle yapılır.

- 3D Anatomy Studios, aynı evcil kedi diseksiyon örneğinin farklı bölgelerini BT ile taradı. MorphoSource serisi DICOM biçimindedir ve erişim için hesap gerekir. Kuyruk ucuna uzanan arka seride diz ve ayak bölgelerinde görüntü alanı kesintileri vardır. DICOM serisini 3D Slicer'da NIfTI veya NRRD olarak dışa aktarın. Yerel görüntüleyici 160 milyon voksele ve 352 MiB açılmış piksel verisine kadar destekler. Daha büyük seriler için dışa aktarmadan önce çözünürlüğü düşürün. [3D Anatomy Studios](https://3danatomystudios.com/portfolio/digital-rendering-of-a-complete-cat-skeleton/) · [MorphoSource arka gövde kaydı ve kullanım koşulları](https://www.morphosource.org/concern/media/000360846?locale=en)
- KrauseriV’nin göğüs ve karın BT hacmi NRRD biçiminde listelenmiştir. [Embodi3D veri kaydı](https://www.embodi3d.com/files/file/67709-abdomen-soft-tissue/)

## Fotoğrafla manyetik alan önizlemesi

Fotoğraf eklemeden hesaplamak için **Model çalışma alanı** içinde **Elmer ile B alanını hesapla** düğmesine tıklayın. Yan kesit için varsayılan standart kedi modeli 30 cm uzunluk ve 14,4 cm gövde yüksekliği kullanır. Fotoğrafla ölçü almak için aşağıdaki adımları izleyin.

1. Ana ekrandan **Kedimin fotoğrafıyla başla** seçeneğini açın. Yandan çekilmiş bir JPG, PNG veya WebP seçin. Görüntü tarayıcı belleğinde kalır.
2. Yandan fotoğrafta omuz, sağrı, sırt ve karın noktalarını işaretleyin. Omuz–sağrı uzunluğunu cm cinsinden girin. İsteğe bağlı üstten fotoğrafta omuz, sağrı ve gövdenin iki kenarını işaretleyerek genişlik tahmini ekleyin. İkinci fotoğrafla gövde ortası yüksekliğinde yatay bir B kesiti açılır. Proje dosyasına ölçüler kaydedilir.
3. Kedi çalışma alanında **Frekans ve darbe** düğmesiyle sürüş paneline gidin. 1–10.000 Hz arasında sinüs, tek veya çift kutuplu trapez darbe seçin. Darbede doluluk, yükselme ve düşme süreleri girilir. Çift kutuplu darbede doluluk her yarım periyoda uygulanır. Ayarlar kedi proje dosyasına kaydedilir.
4. **Elmer ile B alanını hesapla** düğmesi, seçili dairesel bobinin 1 amper-sarım referans alanını iki boyutlu eksenel simetride çözer. İlk seçenek, proje kayıtlarındaki 200 sarımlı bobinin 130 mm ortalama yarıçaplı yaklaşık sarım modelidir. 100 mm yarıçaplı tek sarım referans halkası da seçilebilir. Şablonun altı referans düzleminden 30 mm yukarıdadır. Kafes yerleşimleri ayrı bir geometri önizlemesidir.
5. Hesap tamamlanınca **Sonuçlar** ekranında zaman sürgüsüyle bir periyot içinde gezinin. Birim alan, anlık akım büyüklüğü ve sarım sayısıyla ölçeklenir. Açık renkler daha yüksek, koyu renkler daha düşük B değerlerini gösterir. Renk aralığı yan ve üst kesitler arasında sabittir. Frekans, kullanılan statik yaklaşımda periyodu belirler.
6. **Dışa aktar** menüsünden seçili kesitin haritasını PNG, örnekleme noktalarını CSV olarak indirin. Her ikisi de sürgüde seçili zamana aittir. CSV, tüm örnekleme ızgarasını, model koordinatlarını, akım ve bobin bilgilerini ve µT cinsinden alan değerlerini içerir.

### PODO VET H köprüsü

**Dalga biçimi** listesinden **H köprüsü · Tam kare** veya **H köprüsü · Üç seviyeli** seçin. Başlangıç beslemesi 24 V’tur ve 12–36 V arasında ayarlanır. Kaynak araçta tam kare için 100 ve 107 Hz, üç seviyeli sürüş için 100 Hz örnekleri bulunur. Grafik bir periyottaki köprü gerilimini ve bobin akımını kendi ölçeklerinde gösterir. [Kaynak araç ve kart animasyonu](https://cellular1973-ai.github.io/kutu-h-koprusu/)

Akım, tek kanalın periyodik R–L modelinden gelir. Hesapta 20,7 mH endüktans, 13 Ω bobin direnci ve 0,2 Ω köprü direnci kullanılır. Elmer, seçilen halka geometrisinin birim B alanını hesaplar. Harita ve CSV bu alanı H köprüsü modelinin anlık akımı ve seçilen bobinin sarım sayısıyla ölçekler. CSV’de ayrıca besleme ve anlık köprü gerilimi yer alır.

Model ortamı hava kabul edilir. Darbe harmonikleri Elmer’de ayrı çözülmez. Fotoğrafla iç anatomi, doku elektrik özellikleri, indüklenen E alanı veya klinik kullanım parametreleri belirlenmez.

Bobin doğrulama sırası 200 sarımlı dairesel bobin ve diğer dairesel bobinler, ardından CW‑FT‑50, son olarak SP‑FT‑180 ve diğer toroidal bobinlerdir. Yazılımdaki analitik ince halka denetimi sayısal alan hesabını sınar. Fiziksel bobin doğrulaması ölçülen akım ve prob konumu ile karşılaştırılır.

İlk pilotta veteriner hekimler haritanın nasıl yorumlandığını, kedi sahipleri ise iki fotoğrafı çekme, işaretleme ve renk ölçeğini okuma adımlarını değerlendirir. Klinik değerlendirme ve varsa tedavi planı veteriner hekime aittir.

## CW‑FT‑50 arşivi

Elinizdeki eski CW‑FT‑50 `.pemf.json` dosyasını **Dosya → Proje aç** ile açarak bobin çalışma alanına ulaşabilirsiniz.

Yeni kurulumda Python 3.12 kullanın. Arşiv örneği yalnızca Python ile açılır. Yeni Elmer çözümleri için NumPy ve VTK gerekir.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Uygulama kurulu ElmerSolver'ı, `ELMER_HOME` değerini ve bilinen yerel Elmer kurulumunu kontrol eder. Farklı bir konum kullanıyorsanız PowerShell'de yolu belirtin ve aynı pencereden uygulamayı çalıştırın.

```powershell
$env:PEMF_ELMER_SOLVER = 'C:\Elmer\bin\ElmerSolver.exe'
.\.venv\Scripts\python.exe app.py
```

### Bobin çalışma akışı

1. **Geometri** sekmesinde iki tel yolunu inceleyin.
2. **Çözüm ayarları** bölümünde A (aynı yönlü seri) veya B (ters seri) bağlantısını, frekansı ve tepe akımını seçin. **Elmer ile çöz** düğmesi ağ ve SIF şablonuyla yeni bir koşu başlatır.
3. **B kesiti**, **E kesiti** ve **Profiller** sekmelerinde çözümü inceleyin. Kesitler Elmer'in VTU alanlarından y = 0 mm düzleminde 1 mm aralıkla örneklenir. Gösterilen değerler karmaşık bileşenlerin Öklid normuna göre hesaplanan alan genlikleridir. Renk ölçeği seçili kesite göre belirlenir.
4. **Profiller** sekmesinde önce B ekseni veya bir E derinliği seçin. **Ölçüm CSV ekle** ile iki sütunlu veri ekleyin. B için konum z (mm) ve değer µT, E için konum x (mm) ve değer mV/m cinsindendir. Ondalık ayırıcı noktadır.
5. **Dosya → Projeyi kaydet** proje adını, sürüş ayarlarını, Elmer referans sonucunu ve ölçümleri tek `.pemf.json` dosyasına yazar. Önceki sürümün proje dosyaları sinüs sürüşüyle açılır. **CSV indir** çizgi profillerini ve ölçüm noktalarını dışa aktarır.

```csv
position_mm,value
10,695
12,701.5
```

## Darbe karşılaştırması

- Sürüş bölümünde tek kutuplu veya ardışık pozitif-negatif çift kutuplu trapez darbe seçin. Yükselme ve düşme sürelerinin toplamı açık kalma süresini aşamaz. Çift kutuplu sürüşte doluluk her yarım periyoda uygulanır.
- Karşılaştırma aynı bağlantıdaki Elmer çözümünü referans alır. |B|, akımın mutlak değeriyle; |E|, akım değişim hızının mutlak değeriyle ölçeklenir. Bu, alan şeklinin ve transfer katsayılarının frekans boyunca sabit kaldığı düşük frekans yaklaşımıdır. Darbe doğrudan zaman alanında çözülmez ve harmoniklerin ayrı ayrı çözülmesi bu sürümün dışındadır.
- Zaman sürgüsü ile bir periyot içinde gezinin. Grafikte akım, B eksen değeri ve 0,5 mm derinlikteki E profilinin en yüksek değeri görünür. **Anlık B kesiti** veya **Anlık E kesiti** aynı zaman konumundaki yaklaşık alanı gösterir. Kesit renk ölçeği darbenin tepesine sabitlenir. **Zaman serisi CSV** akımı, dI/dt ve tahmini B/E değerlerini dışa aktarır.
- Arşiv referansı ve varsayılan şablonla (100 Hz, 1 A, %25 doluluk, 0,5 ms yükselme ve düşme) B tepesi yaklaşık 703 µT kalır. E profilinin tepesi sinüste 1,529 mV/m, darbede yaklaşık 4,87 mV/m olur. Düz tepede E tahmini sıfırdır. Hızlı darbe kenarlarının 10 kHz üzerinde spektral bileşenler içerebileceği arayüzde belirtilir.

## Model ve sonuç dosyaları

- Geometri ve sonlu eleman ağı mevcut CW‑FT‑50 modelinden gelir. İlk sürüm sabit ağı kullanır. Giriş aralıkları 1–10.000 Hz ve 0,01–10 A tepe akımıdır. Uygulama seçilen sinüsoidal frekansta harmonik çözüm yapar. Karşılaştırma örneği 100 Hz, 1 A, B bağlantısıdır.
- CW‑FT‑50 için kaynak telin sayısal iletkenliği `1e-4 / f` S/m olarak atanır. `f` Hz cinsinden sürüş frekansıdır. CoilSolver toleransı `1e-8`, harmonik çözücünün toleransı `1e-6` değerindedir. Bu değerler çözücü yakınsaması içindir ve fiziksel doğruluk ölçütü olarak kullanılmaz.
- Model ortamı arşiv SIF dosyasındaki ölçekli `2.0e4 S/m` iletkenliği kullanır. E kesiti ve renk ölçeği iletken model ortamına aittir. Profil ve kesit değerleri yedi anlamlı basamakla kaydedilir. Alanların fiziksel doğruluğu için ölçüm ve ağ yakınsaması frekansa göre değerlendirilir.
- Harmonik alan çözücüsü yakınsama ölçütüne ulaşamadığında koşu başarısız olarak işaretlenir. İşlem 30 dakikada tamamlanmazsa durdurulur. Her iki durumda da Elmer günlüğü saklanır.
- Her çözümün ham VTU dosyası, SIF girdisi ve günlük dosyası ayrı bir `runs/` klasöründe saklanır. Bir ham VTU dosyası yaklaşık 144 MB olabilir. Proje JSON dosyası görüntülenen kesitleri ve çizgi profillerini içerir. Ham VTU dosyası çözüm klasöründe bulunur.
- Elmer ayrı kurulup ayrı bir işlem olarak çalıştırılır. Uygulamayla Elmer ikilileri dağıtılmaz.

### CW‑FT‑50 gerileme testleri

Python 3.12 ortamına `requirements.txt` dosyasındaki bağımlılıkları kurduktan sonra `py -3.12 -m unittest discover -s tests -v` ile SIF oluşturma, düşük genlikli E profilleri ve E kesiti testlerini çalıştırın. Elmer kuruluysa aynı komutu `PEMF_RUN_ELMER_TESTS=1` ortam değişkeniyle çalıştırarak 1 Hz, 100 Hz ve 10 kHz’de her iki bağlantının çözümünü de sınayın.

Bu çalışma alanının kaynak kodu MIT lisansı ile sunulur. Elmer, NumPy ve VTK kendi lisanslarına tabidir.
