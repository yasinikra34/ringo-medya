# Formula Ringo — 3D GLB Model Bilgileri

## Dosya
- **Yol:** `araba-3b/formula-ringo.glb`
- **Format:** Standart glTF 2.0 Binary (`.glb`) — **ek decoder (Draco / Meshopt) gerektirmez**, Three.js `GLTFLoader` ile doğrudan 0 hatayla yüklenir.
- **Dosya Boyutu:** ~2.68 MB (web ve mobil tarayıcılarda hızlı yükleme için optimize)
- **Üçgen Sayısı (Polycount):** 74.572 üçgen

## Ölçek, Konum ve Yön (Three.js / glTF 2.0)
- **Boyutlar (metre, gerçek F1 ölçeği):**
  - Uzunluk (Z): **5.47 m** (`-2.734` .. `+2.734`)
  - Genişlik (X): **1.91 m** (`-0.955` .. `+0.955`)
  - Yükseklik (Y): **1.10 m** (`0.000` .. `+1.096`)
- **Merkez ve Zemin:** `X = 0, Z = 0` merkezli; dört tekerleğin tamamı tam olarak **`Y = 0.000`** zemin düzlemine oturur.
- **Burun Yönü (Forward Axis):** **`+Z`** (resmi glTF 2.0 standardı). Eğer oyun motorun `-Z` ileri yönünü kullanıyorsa yükledikten sonra `model.rotation.y = Math.PI` vermen yeterlidir.

## Ayrıştırılmış Animasyon Düğümleri (Nodes)
Oyun içinde tekerlek döndürme, direksiyon veya parça kontrolü için hazır düğüm isimleri:
- `Formula_Ringo` (ana kök)
  - `front-left-wheel`, `front-right-wheel`, `rear-left-wheel`, `rear-right-wheel`
  - `front-wing`, `rear-wing`, `bodywork`, `floor`, `cockpit`, `mirrors`, `cameras`, `front-suspension`, `rear-suspension`, `exhaust`, `rain-light`
- `driver-helmet` (kokpit içi parlak beyaz kask + koyu vizör)

## Kaplama (Formula Ringo Livery)
- Parlak metalik siyah gövde (`#0c0d12`), ince neon pembe (`#ff2d95`) ve elektrik mor (`#7c3aed`) aerodinamik şeritler
- Sol ve sağ yan podlarda okunaklı beyaz **`RINGO`** yazısı
- 2×2 dokuma karbon fiber ön kanat, arka kanat, taban ve halo (albedo + normal map)
- Mat siyah slick lastikler, koyu aero jant kapakları, parlayan kırmızı FIA arka yağmur ışığı
- Düz parlak beyaz sürücü kaskı (gerçek dünya markası / sponsor logosu **yoktur**)

## Neden Bu Yöntem Seçildi?
1. Ücretsiz AI image-to-3D servisleri (Hugging Face ZeroGPU) ya anonim kota sınırına takılıyor ya da ince ön kanat, süspansiyon salıncağı ve yuvarlak tekerleklerde geometrik bozulma yaratıyor.
2. Bunun yerine gerçekçi modern Formula 1 geometrisine sahip, **CC BY 4.0** ticari lisanslı jenerik açık tekerlekli şasi temel alınıp standart glTF 2.0'a dönüştürüldü ve baştan aşağı özgün **Formula Ringo** PBR kaplaması + sürücü kaskı uygulandı. Hem jilet gibi 3D gerçekçilik hem de 4 ayrı tekerlek düğümüyle doğrudan oyun motoruna hazır yapı elde edildi.

## Ticari Lisans ve Atıf (0 ₺ — Kiralama & Ticari Kullanıma Uygun)
- **Lisans:** **CC BY 4.0 (Creative Commons Attribution 4.0 International)** — ticari kiralama, satış ve gelir elde etme dahil tüm ticari kullanımlar için serbesttir; gerçek F1 takımı, marka veya lastik logosu içermez.
- **Zorunlu Tek Satır Atıf (Oyunun Hakkında / Lisanslar bölümüne eklenecek):**
  > 3D F1 base mesh adapted from "Formula F226" by CarlosCG31 (Sketchfab), licensed under CC BY 4.0, with custom Formula Ringo PBR livery and driver helmet.
