# Yedi bobinin alan dosyası

Simülasyon sekmesinin «Seçimlerine göre alan» bölümü yedi bobinin alanını buradan alır (sahip kararı Y812). Değerler **hesaptır, cihaz
ölçümü değildir**; seans ayarı önermez.

| Dosya | İçerik |
|---|---|
| `unit-fields.bin` | kedinin içindeki elektrik alanı: 7 bobin × 2 yerleşim, 1 A tepe ve 1 Hz başına, 5 424 yüzey + 74 807 hacim noktası (4 mm) |
| `unit-fields.mjs` | dosyanın tek okuyucusu; manyetik alanı da hesaplar (`decodeUnitFields` → `header`, `matches`, `fields`, `magnitude`) |
| `cat-mesh.npz` | ölçüsü yazılan kedinin hazır ağı (standart kedi, 32 716 dörtyüzlü), sahne noktalarının ağdaki yeri; yalnız sunucu okur. Aşağıda «Kendi kedinizin ölçüsü» |
| `unit-fields.test.mjs` | fizik denetimi: `node --test unit-fields.test.mjs`; Python süitinden [`test_unit_fields_suite.py`](../../ui/tests/test_unit_fields_suite.py) |

Kabin ve kedi ölçüleri Adnan Kaya'nın [PEMF / DEMA Studio](https://github.com/cellular1973-ai/pemf-dema-studio) uygulamasındandır (MIT).
Dosyanın başlığı iki ölçü dosyasının sha256'sını taşır; biri değişirse test kırmızı olur ve alan dosyası yeniden üretilir.

## Yöntem

- **Manyetik alan (B)** dosyada yoktur. Havadaki ince halkanın kapalı biçim alanıdır (Studio'nun kendi formülü). Zayıf iletken doku B'yi
  değiştirmez: 100 Hz'de etkisi milyonda birdir. Sarımın kesiti içinde alan merkeze doğru sıfıra iner.
- **Elektrik alanı (E)** sonlu elemanla hesaplanır. `E = −jω·e`, `e = A + ∇φ`; bobinin vektör potansiyeli `A` kapalı biçimden gelir,
  bilinmeyen `φ` kedi ağında çözülür (`div e = 0`, deriden akım çıkmaz). Ağ 178 738 ikinci derece dörtyüzlü, deride 3 mm, içeride 5,5 mm.
- E frekansla doğru orantılıdır, dosya bu yüzden tek değer taşır. Düzgün dokuda iletkenlikten de bağımsızdır; 0,3 S/m yalnız bağımsız
  denetimde (tam Elmer çözümü) kullanıldı.

## Varsayımlar

- Kedi tek ve düzgün dokudur (0,3 S/m); organ, kemik, tüy ve hava boşluğu ayrı değildir.
- Dosya yalnız Studio'nun standart sfenksi içindir. Ölçü yazılınca kullanılmaz, o kedi yeniden çözülür (aşağıda).
- Alüminyum kafes modele **girmez**: çubuk birleşimleri açıkken kedideki alanı %0,5, en çok etkilenen bölgede (kulak) %1,3 azaltır
  (bobin 7, aynı ağda kafesli ve kafessiz çözüm; sınır %2). İçi kanallı profil, dolu kutu + eşdeğer iletkenlikle (1,22·10⁷ S/m) temsil edildi.
  Birleşimler iletkense kafes kapalı halka gibi davranır ve alan %15'e kadar düşebilir; bu ancak kafeste ohm ölçümüyle bilinir.
- Sürülmeyen altı bobinin sarımı açık devredir, alanı değiştirmez.

## Denetim

**1 · Fizik (test her koşuda bakar).** B telin Biot–Savart toplamıyla on binde 1 içinde aynı. E'nin kapalı yol toplamı yoldan geçen akıyla
%2 içinde aynı (Faraday). Kedinin dört kesitinden geçen net akım, kesitteki toplamın %3'ünden az.

**2 · Ağ.** Bölge ortalaması |E|, 14 alan. İki kat kaba ağla (32 716) en büyük fark %2,7; ara ağla (91 535) %1,1 (ikisi de kuyrukta);
bütün kedide %0,2 ve %0,1. İstenen sınır %5'ti.

**3 · Bağımsız çözüm: Elmer.** Elmer FEM 26.1, tam `A–V` denklemi, açık havada gerçek kesitli sarımlar ve iletken kedi
([`elmer_check.py`](../../../tools/dev/unit_fields/elmer_check.py)); kapalı biçim kullanılmaz. Fark = bu dosya ÷ Elmer − 1, kedinin derisinden
en az 4 mm içeride; yön = iki alan arasındaki açının kosinüsü (ortanca).

| Yerleşim | Bobin | B, bütün kedi | E, bütün kedi | B, en büyük (kuyruk dışı bölge) | E, en büyük (kuyruk dışı bölge) | E, kuyruk |
|---|---|---|---|---|---|---|
| Konum 1 | 1 | +%0,6 | −%0,5 | +%1,9 (kulak) | +%3,4 (kulak) | −%8,9 |
| Konum 1 | 2 | +%0,2 | +%0,0 | +%1,3 (baş) | +%2,5 (kulak) | −%2,8 |
| Konum 1 | 3 | +%1,2 | +%0,4 | +%2,2 (arka bacak) | −%1,7 (kulak) | −%14,9 |
| Konum 1 | 4 | +%0,8 | +%0,5 | +%2,3 (arka bacak) | +%2,5 (kulak) | +%4,7 |
| Konum 1 | 5 | +%1,4 | +%0,8 | +%1,4 (gövde) | +%1,1 (gövde) | −%5,0 |
| Konum 1 | 6 | +%3,1 | +%2,6 | +%4,6 (ön bacak) | +%3,3 (ön bacak) | −%7,3 |
| Konum 1 | 7 | +%0,7 | +%0,3 | +%0,7 (gövde) | −%0,5 (arka bacak) | +%2,1 |
| Konum 2 | 1 | +%0,6 | +%0,3 | +%0,9 (ön bacak) | −%1,9 (kulak) | +%1,5 |
| Konum 2, 147 Hz | 1 | +%0,6 | +%0,3 | +%0,9 (ön bacak) | −%1,9 (kulak) | +%1,4 |
| Konum 2 | 2 | +%0,7 | −%0,5 | +%1,3 (kulak) | −%3,2 (ön bacak) | −%16,2 |
| Konum 2 | 3 | +%1,6 | +%1,1 | +%2,4 (ön bacak) | +%2,9 (kulak) | −%14,8 |
| Konum 2 | 4 | +%1,5 | +%1,2 | +%2,4 (ön bacak) | +%2,0 (arka bacak) | −%5,2 |
| Konum 2 | 5 | +%1,1 | +%0,6 | +%1,3 (kulak) | +%1,0 (kulak) | +%7,0 |
| Konum 2 | 6 | +%1,1 | +%0,3 | +%3,3 (baş) | +%5,8 (kulak) | −%10,6 |
| Konum 2 | 7 | +%0,9 | +%0,8 | +%2,3 (arka bacak) | +%2,8 (kulak) | +%4,7 |

Bütün kedide yön her satırda en az 0,999, her bölgede en az 0,988'dir; aynı bobinde 147 Hz ile 100 Hz aynı farkı verir (E frekansla
doğru orantılıdır).

Kuyruktaki eksi işaretli E farkları Elmer'in ağındandır: standart kedinin kuyruğu kalçaya dar bir yerden değer ve kapalı bir akım yolu oluşur; Elmer'in
birinci derece elemanları bu dar yerden geçen akımı fazla verir. Denendi: Elmer'in kendi kedi ağında bu dosyanın çözücüsü 14 durumda da
dosyayla %3,1 içinde aynı kuyruk değerini verir; aynı ağda birinci derece çözüm %9–38 yüksektir. Konum 1, bobin 1'de Elmer'in ağı deride
8 → 5 → 3 mm'ye inceldikçe fark −%8,9 → −%7,2 → −%5,4 küçülür: yakınsayan bu dosyadır.
Artı işaretli kuyruk farklarının (en çok %7) payı ayrıca ayrılmadı.

**4 · CST Studio Suite.** Aynı kabin ve kedinin, dış kutulu ve kafesli CST çözümleri (Konum 2, 100 Hz).

| Karşılaştırma | Bobin 1 | Bobin 7 |
|---|---|---|
| Elmer (CST'nin kutusu, kafesi ve boştaki bobinleriyle) ↔ CST, B | −%0,7 · yön 1,000 | +%4,2 · yön 0,999 |
| aynı, E | −%0,5 · yön 0,999 | +%4,8 · yön 0,997 |

İstenen sınır B için %3, E için %10'du: bobin 7'de B sınırı aşar, öbürleri içindedir. Yedi bobinde kapalı biçim + kutu ↔ CST, bütün kedide B:
+%0,8 · +%0,5 · −%2,2 · −%1,5 · +%6,0 · +%6,9 · +%6,8 (yön en az 0,999).

Bobin 5–7'deki fark, bulgulara göre **CST modelinin dış kutusundan** gelir. Bu üç bobin kutunun duvarına çok yakındır ve kedideki alanın %24–41'i
duvarın etkisidir. CST alanı bobinin kendi alanı ile duvar payına ayrıldığında kendi alan formülle uyuşur (bobin 1–4 %2, 5–7 %4–7 içinde),
duvar payı ise bobin 1–4'te %5 içinde aynı, bobin 5–7'de %20–25 daha zayıftır. Aynı kutuda Elmer ile kapalı biçim birbirini %0,4 içinde tutar.
Gerçek kabinde ve bu dosyada kutu duvarı yoktur, bu pay sonuca girmez. CST'nin ağı inceltilip yeniden çözülmedi; neden bu yüzden ayrıştırmaya
dayanır, doğrudan bir yakınsama sınamasına değil.

## Kendi kedinizin ölçüsü

Sekmede ölçü yazılınca (Y848) standart kedi biçimlendirilir ve elektrik alan o kedide **yeniden çözülür**; bu klasördeki dosya ölçeklenmez.

**Biçim.** Boy, yükseklik ve genişlik oranı `a`, `b`, `c`; gövdenin payı `f(x)` kedinin arkasından x = 20 mm'ye dek 1'dir, x = 170 mm'de 0'a iner:
`x' = a·x`, `y' = taban + (a + (b − a)·f)·(y − taban)`, `z' = (a + (c − a)·f)·z`. Baş ve ön bacaklar boyla, gövde kilo ve sırtla büyür; karın hep aynı
düzlemdedir. Kural iki yerdedir ve ortak örnekle eş tutulur: `frontend/dema-simulator/src/own-cat.ts`, `backend/server/src/pemf_backend/simulation/own_cat.py`.

**Hangi ölçü sorulur.** Standart kedide, yedi bobin 1 A, ortalama alanın değişimi (ilk sayı kafes kirişlerinin, ikincisi alt bobinlerin üstünde):

| Değişen | \|B\| | \|E\| | Karar |
|---|---|---|---|
| omuz–sağrı uzunluğu +%10 / −%10 (kilo aynı) | +0,9 · +4,9 / −9,1 · −4,6 | −5,9 · +1,3 / −0,9 · −2,3 | sorulur |
| kilo +%20 / −%20 (boy aynı) | −6,2 · −4,3 / +5,9 · +5,1 | +2,7 · +3,0 / −5,4 · −4,6 | sorulur |
| yatarken sırt yüksekliği +%10 / −%10 (boy, kilo aynı) | −0,8 · −2,3 / −2,6 · +2,2 | −6,0 · −7,9 / +4,7 · +9,2 | isteğe bağlı sorulur |
| göğüs çevresi (boy, kilo aynı) | — | — | sorulmaz: boy ve kilo kesiti zaten belirler, geriye yalnız yassılık kalır, onu sırt yüksekliği verir |
| kedi 2 cm önde / arkada | −11,0 · +1,8 / +16,8 · −0,8 | −8,6 · +0,5 / +10,9 · +0,6 | sorulmaz, ekranda söylenir |

Boş bırakılan ölçü ötekilerden kestirilir (standart orantıyla) ve ekranda «kestirildi» yazar.

**Kabindeki yer.** Kedi bobine ya da kafese değiyorsa değmeyen en yakın yere kaydırılır (kirişlerin üstünde yalnız öne, en çok 4 cm; alt bobinlerin üstünde iki
yana) ve bu yazılır. Yer yoksa alan gösterilmez. Kuyruk esnek sayılır, denetlenmez. Kirişlerin üstüne yaklaşık 34 cm'den uzun kedi sığmaz.

**Hesap.** Ağın düğümleri taşınır, iki yatış yerinin 14 alanı birlikte çözülür (eşlenik gradyan; ön koşul: köşelerde doğrudan çözüm + kenarlarda Chebyshev,
11–14 adım). Hızlı bir çekirdekte 5,3 sn, en çok 370 MB; ayrı süreçte, düşük öncelikle. Nokta sırası ve dosya biçimi `unit-fields.bin` ile aynıdır.

**Denetim.** Testler her koşuda biçimlendirilmiş bir kedide Faraday'ı ve dört kesitin net akımını denetler (`test_simulation_own_cat.py`, ikisi de %3); aşağıdaki ölçülerin gösterilen bütün alanlarında
Faraday en çok %0,04, net akım en çok %2,3. Beş uç
ölçüde 5,5 kat ince ağla (178 738) bölge ortalaması farkı: bütün kedi en çok %0,3, kuyruk dışı bölge %1,3 (kulak), kuyruk %3,3.

**Bağımsız çözüm: Elmer.** Tam `A–V` çözümü ([`elmer_check.py`](../../../tools/dev/unit_fields/elmer_check.py) `--shape`; 100 Hz, derinin en az 4 mm altı), aralığın köşelerindeki dokuz ölçü ve standart kedi,
yedi bobin: 126 karşılaştırma. Fark = bu hesap ÷ Elmer − 1; her hücrede yedi bobinin en büyüğü, ayraçta bobin (`cabinet.json` sırası) ve bölge. Sınır: bütün kedide %3, kuyruk dışı bölgede %6.

| Ölçü | Yatış yeri | \|B\|, bütün kedi | \|E\|, bütün kedi | \|B\|, kuyruk dışı bölge | \|E\|, kuyruk dışı bölge | \|E\|, kuyruk |
|---|---|---|---|---|---|---|
| 18 cm · 0,53 kg | kafes kirişleri | +%0,7 (3) | −%1,6 (2) | +%1,0 (5, kulak) | −%2,5 (1, boyun) | −%49,8 |
| 18 cm · 0,53 kg | alt bobinler | +%0,7 (4) | −%1,8 (3) | +%0,9 (2, kulak) | −%2,8 (3, boyun) | −%35,8 |
| 18 cm · 1,0 kg | kafes kirişleri | +%1,2 (5) | −%1,0 (6) | +%1,9 (4, arka bacak) | −%3,2 (6, kulak) | −%19,9 |
| 18 cm · 1,0 kg | alt bobinler | +%1,9 (3) | +%1,1 (4) | +%2,6 (3, ön bacak) | −%4,3 (1, kulak) | −%8,8 |
| 18 cm · 1,4 kg | kafes kirişleri | +%0,6 (3) | −%1,0 (6) | +%1,1 (3, kulak) | −%3,4 (6, kulak) | −%10,8 |
| 18 cm · 1,4 kg | alt bobinler | +%0,5 (7) | −%0,7 (6) | +%0,7 (4, ön bacak) | −%4,0 (1, kulak) | −%10,1 |
| 26 cm · 2,6 kg · sırt 14,8 | kafes kirişleri | +%1,1 (3) | −%0,9 (6) | +%2,2 (4, arka bacak) | +%2,0 (1, kulak) | −%9,8 |
| 26 cm · 2,6 kg · sırt 14,8 | alt bobinler | +%1,6 (3) | +%0,9 (4) | +%3,0 (6, kulak) | +%3,7 (6, kulak) | −%11,2 |
| 26 cm · 2,9 kg · sırt 11,6 | kafes kirişleri | +%1,2 (5) | +%0,6 (4) | +%2,2 (4, arka bacak) | −%2,3 (2, ön bacak) | −%7,5 |
| 26 cm · 2,9 kg · sırt 11,6 | alt bobinler | +%1,7 (3) | +%1,6 (4) | +%2,8 (6, baş) | +%3,5 (6, kulak) | −%6,5 |
| 30 cm · 4,0 kg (standart) | kafes kirişleri | +%1,1 (5) | −%0,6 (6) | +%2,3 (4, arka bacak) | +%2,7 (1, kulak) | −%8,0 |
| 30 cm · 4,0 kg (standart) | alt bobinler | +%1,5 (3) | +%1,4 (4) | +%3,3 (6, kulak) | +%4,6 (6, kulak) | −%7,4 |
| 34 cm · 3,55 kg | kafes kirişleri | +%1,1 (5) | −%0,8 (6) | +%2,3 (1, kulak) | +%3,2 (1, kulak) | −%21,7 |
| 34 cm · 3,55 kg | alt bobinler | +%1,6 (4) | +%1,3 (4) | +%2,5 (7, arka bacak) | +%2,5 (4, arka bacak) | −%9,7 |
| 34 cm · 9,4 kg | kafes kirişleri | +%1,1 (5) | +%0,8 (5) | +%2,1 (4, arka bacak) | −%2,9 (2, ön bacak) | −%8,0 |
| 34 cm · 9,4 kg | alt bobinler | +%1,2 (3) | +%1,2 (3) | +%3,6 (6, kulak) | −%4,6 (2, ön bacak) | −%5,8 |
| 38 cm · 5,0 kg | alt bobinler | +%1,5 (4) | +%1,4 (4) | +%3,8 (6, baş) | +%4,6 (6, kulak) | −%8,6 |
| 38 cm · 12,6 kg | alt bobinler | +%1,1 (3) | +%1,1 (3) | +%3,9 (6, kulak) | −%5,2 (2, ön bacak) | −%5,5 |

Hepsi sınırın içindedir; yön her bölgede (kuyruk dışında) en az 0,990'dır. 38 cm'lik kedi kirişlerin üstüne sığmaz, orada karşılaştırılmadı ve ekranda gösterilmez. Kuyruk farkı Elmer'in
birinci derece elemanındandır: Elmer'in kendi kedi ağında bu çözücünün ikinci derece çözümü ürünle kuyrukta %1,5, bütün kedide %0,1 içinde aynıdır, birinci derece çözüme göre ise ürün kuyrukta
%17–35 düşüktür (üç durum denendi). Gerçek kedide kuyruktaki değer kuyruğun duruşuna göre değişir.

Kirişlerin üstünde (ve 34 cm · 3,55 kg'da alt bobinlerin üstünde) bobin 2 ve 6 ile 18 cm'nin 0,53 ve 1,4 kg'lık kedilerinde hesap küresi 3 m'dir (`--outer 3000 --air 300`), ötekilerde 1,5 m. Nedeni: kürenin duvarı uzaktaki bobinin alanını azaltır, yaklaşık (uzaklık ÷ yarıçap)³ kadar. 1,5 m'de bobin
6'nın |B| farkı altı ölçüde +%2,7–3,7 çıkıyordu; 3 m'de −%0,0 ile +%0,1. Havadaki ağı inceltmek farkı azaltmaz (denendi: +%3,7 → +%4,0). Standart tablodaki «Konum 1, bobin 6» satırının +%3,1'i de bu duvardandır.

Aralık bu köşelerle sınırlıdır: boy 18–38 cm, gövdenin boya göre kalınlığı 0,70–1,35, yassılığı 0,73–1,35. Dışındaki ölçü ekranda reddedilir.


**Sınırlar.** Organ ve kemik ayrımı yoktur, hastada ölçülmedi. Yavrunun oransal büyük başı, kısa bacaklı ırk, gebelik ve eksik bacak temsil edilmez. Kilo hacimle
orantılı alınır ve standart kedi hocanın verdiği adla 4 kg sayılır; modelin hacmi 4,77 litredir, yani gövde gerçek 4 kg'lık kediden biraz kalındır. Bu pay
standart kedide de vardır, ölçülü kediye aynı oranda geçer.

## Sınırlar

- **Tek noktadaki en büyük E güvenilmez:** parçaların birleştiği sivri girintilerde ağ inceldikçe %20–50 oynar. Ortalama ve yüzde 99'luk
  değer %1–2 içinde sabittir; en yüksek değer yerine yüzde 99'luk kullanılmalıdır.
- Konum 1'de kuyruk ucu birinci bobinin sarımına değer (Studio'nun sahnesi, 32 hacim noktası). O birkaç santimetrede değer yaklaşıktır.
- Kuyruğun kalçaya değmesi standart kedinin çizimindendir; gerçek kedide kuyruktaki değer kuyruğun duruşuna göre değişir.
- Buradaki alan ideal bobinindir (200 sarım, bilinen akım). Ekranda gösterilmeden önce bobin başına bir çarpanla AI Pro'nun ölçümle
  ayarlanmış alanına getirilir (Simülasyon sekmesinin bobin eşleme tablosu, sahip kararı Y816); çarpan |B| ve
  |E| için aynıdır. 297 tezgâh ölçümünde ortanca hata %13,9'dan %6,7'ye iner (AI Pro'nun kendisi %6,1). Birinci bobinin sargısının hemen yanında (6 noktada ölçüldü)
  bu bobinin değeri ~%20 düşük, oraya ikinci ve üçüncü bobinden gelen değer ~%26–31 yüksek çıkar: ölçümler birinci bobini çizimdeki
  yerinden ~26 mm kaymış gösterir, tek çarpan yeri düzeltmez. Öbür bobinlerin sargı yanı ölçülmedi.
- Seans kararları AI Pro'nun kendi tablosuyla verilir, bu dosya kullanılmaz.

## Yeniden üretme

Betikler [`tools/dev/unit_fields/`](../../../tools/dev/unit_fields/make_unit_fields.py) altındadır; ayrı bir sanal ortam ister (numpy, scipy,
gmsh, vtk), ürünün bağımlılıklarına girmez. Üretim ~20 dakika, 2 GB bellek.

```bash
node scene_points.mjs <upstream> points.json
python make_unit_fields.py --studio <upstream> --points points.json --out unit-fields.bin --report report.json
python make_cat_mesh.py --studio <upstream> --points points.json --out cat-mesh.npz
python elmer_check.py mesh    <vaka> --studio <upstream> --placement coils
python elmer_check.py solve   <vaka> --studio <upstream> --placement coils --elmer <ElmerFEM> --coil 1
python elmer_check.py compare <vaka> --studio <upstream> --placement coils --points points.json --fields report.npz --coil 1
```

Ölçülü kedi: biçim dosyası (`{"scale": [a, b, c], "shift": [kiriş, alt bobin]}`) `--shape` ile verilir, alanı `own_fields.py` üretir; `--second` aynı çözümde ikinci
bobini sanal akımla sürer (iki alan karışmaz).

```bash
python own_fields.py  --shape bicim.json --out alan.npz
python elmer_check.py mesh    <vaka> --studio <upstream> --placement coils --shape bicim.json
python elmer_check.py solve   <vaka> --studio <upstream> --placement coils --shape bicim.json --elmer <ElmerFEM> --coil 1 --second 7
python elmer_check.py compare <vaka> --studio <upstream> --placement coils --shape bicim.json --points points.json --fields alan.npz --coil 1 --second 7
```

`<upstream>` bu klasörün yanındaki `upstream/`dır.
