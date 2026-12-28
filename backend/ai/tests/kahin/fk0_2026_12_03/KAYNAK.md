# FK0 tezgâh kareleri (2026-12-03) — FK1 fantom AYAR GÜDÜMLÜ tespit kapısı aparatı

Kaynak: `DENETIM\odak\kesif_2026-12-03\fantom\` (istem 58 FK0, rapor `DENETIM\FANTOM-KEDI.md`). Kamera Pusat "FHD Camera" (`VID_1BCF&PID_28C4`),
1920×1080, tavan camının üstünde; kabin içi (taban camı, yeşil bobin halkaları, kâğıt "1" / "2" etiketleri, sahibin silikon fantomu:
kedi başı biçimli krem silikon 128 × 73 × 30 mm, üst yüzde üç düz mavi tümör). Kişisel içerik YOK.
Depoya JPEG (kalite 88, OpenCV 4.11 `imencode`) olarak alındı — boyut için; özgün PNG'ler değişmedi.

| dosya | özgün kare | özgün PNG SHA-256 | JPEG SHA-256 | içerik |
|---|---|---|---|---|
| `p1.jpg` | `1_p1_durgun/kare_1796290961899.png` | 14d4689185ffcb89beacd1901d57505f9d7a920051d10da0b08aac47203ec35c | 445b637ad000e474d2cf8aed4406c5ff2db41d9730fb3d76e2fd76b1c5198e20 | fantom sol halka "2" üstünde (P1) |
| `p2.jpg` | `2_p2_durgun/kare_1796291164045.png` | 54fa10baad42db06c7da81b5e41e94c5b526679f97bd1250ab36fea79f3e878e | 64adcacd59f415fda0688c1fca20a64e6f8b3c4777a41da0571ec57917efe1de | fantom kabin ortasında (P2) |
| `p2b.jpg` | `2_p2_durgun/kare_1796291176269.png` | 2b710fe6c4e30c767d52a3ee6cb6cc8ade1d589f9cbd1da4498bf10027ce3c48 | ab8d8f21d93df46f3a328887e9fc45bc1fe292e10dbce079d2cbf144036e627e | P2, silüet kubbe yan duvarıyla geniş (BGR GrabCut'ta boy engeli, Lab ile geçer) |
| `sensor.jpg` | `5_sensor_kablo/kare_1796291684311.png` | 03a8a032608f2328981bec0542db4bec04137522ac6d39ac9387d2609bd16510 | fa95b8b3b61e23427b8ddffa7d6253c55e9e7e2eab25638153c68dd22ae1ba3a | P2 + MLX kartı ve kablosu yanında |
| `bos.jpg` | `4_kaldirma/kare_1796291534167.png` | 2dc578b42bd9be41e90148ab44ce8a2dbf7db10e7f19b7339b4241c969fd3ab1 | 91a93b1877284b6bee4e5a9241e93a66fe9bdf62a298478a1a24906f14d68622 | fantom kaldırıldı (boş kabin) |
| `karanlik.jpg` | `6_isik_ac_kapa/kare_1796291858309.png` | 799f5a9276743a4c048e05800e4b2d3ebc472138a5f568cb13a6b684696ee6cd | ef77b0d6244d4b8cef1a853187d5df551fb263984c28f852469dcf760a6aec72 | oda ışığı kapalı |

`kabin_kalibrasyonu/` = o günün sabit düzlem kalibrasyonu (FK0 `_kalibrasyon` kopyası; `duzlem_kalibrasyonu.json` 38f5a2cb… → depoda 49ec461a…,
`duzlem_referans.png` 9ed4a98c…), `kabin_kamerasi.json` 9084dec3… → depoda 55038d1e… (kamera indeksi + kimliği). İki JSON'a pre-commit
dosya sonu satırı ekledi — içerik ve kalibrasyonun bütünlük özeti aynı (testler geçiyor). Fantom ayarı testte geçici kökte ürünün
`fantom_ayari_yaz`ıyla eklenir (dosyalar değişmez).
Ölçülen (FK1 c): eski kodla P1 / P2 karelerinde 0 hedef (`fantom_boyu_farkli`); ayar güdümlü tespitle 3 tümör, konum FK0 kamera
ölçümüne ≤ 1 mm; `bos` / `karanlik` 0 hedef.
