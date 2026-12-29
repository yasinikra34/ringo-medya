# İstanbul Taksi: Yasin'in getirdiği modeller (29 Ara 2026 akşam)

Hepsi Yasin'in Meshy modelleri (lisans: Yasin'in, Meshy Pro). Asıllar 17-280 MB'tı (GitHub 100 MB sınırı yüzünden depoya giremez);
burada oyuna hazır küçültülmüş hali var: `ringo-oyunlar/oyun/istanbul-taksi/arac/meshy/kucult.mjs <giris> <cikis> <hedef üçgen> 0.01`
(kaynak / yinelenen köşe birleştirme, meshopt sadeleştirme, doku webp 1024, nicemleme). Boyutlar -1..1 kutuya ölçekli (Meshy), oyunda gerçek ölçüye büyütülecek.
Hiçbiri henüz oyuna YERLEŞTİRİLMEDİ (sıradaki sohbetin işi). Önce markalara / logolara bak (otobüs, taksi, tanker: boyanacak).

| dosya | ne | üçgen | nereye (öneri) |
|---|---|---|---|
| simit-arabasi.glb | kırmızı ahşap simit arabası | 9,6 bin | kaldırım (Eminönü, Taksim, İstiklal); eski simit.glb'nin yerine ya da yanına |
| ust-gecit-merdiven.glb | beyaz çelik yaya üst geçidi (merdivenli) | 20 bin | ana caddelerde OSM 'footway bridge=yes' yerleri (Kennedy Cad., D-100) |
| direk.glb | süslü siyah İstanbul sokak lambası direği | 8 bin | lamba.glb'nin yerine (tarihi yarımada, sahil) |
| bogaz-koprusu.glb | asma köprü (iki yakasıyla) | 60 bin | 15 Temmuz Şehitler Köprüsü: şimdiki kopru-kule.glb + kodla kurulan köprüyle karşılaştır, kulesi / halatı daha iyiyse onu al |
| balikci-eminonu.glb | balık ekmek tezgâhı (mavi tenteli) | 50 bin | Eminönü sahili, Galata Köprüsü ayağı (balıkçı zip'i aynı modelin FBX'i çıktı, ayrıca alınmadı) |
| iett-otobus.glb | İETT otobüsü (sarı-yeşil, körüksüz) | 30 bin | trafik.js 'otobus' türü; otobus-sari.glb ile karışık |
| sandal.glb | balıkçı sandalı / tekne | 10 bin | sahil.js kayık yerleri (Kumkapı, Arnavutköy, Kuruçeşme) |
| apartman.glb | eski beyaz 4-5 katlı apartman | 30 bin | OSM apartman kutularının bir kısmının yerine (Cihangir, Kurtuluş, Fatih) |
| su-tankeri.glb | su / yakıt tankeri kamyon | 30 bin (9,5 MB: UV taşıyor, nicemlenemedi) | trafik (seyrek ağır araç) |
| towers.glb | ikiz yüksek konut kulesi (havuzlu site) | 80 bin | Ataşehir / Zincirlikuyu çevresi yüksek bina kutularının yerine |
| renault-megane-taksi.glb | sarı Renault Megane taksi | 30 bin | trafikte öteki taksiler (oyuncu taksisi taksi.glb kalır) |
| bogaz-evi-1.glb | ahşap Osmanlı köşkü (kahverengi) | 30 bin | Boğaz kıyısı köşk kutuları (kosk-kirmizi ile karışık) |
| bogaz-evi-2.glb | kiremit çatılı bahçeli ev | 30 bin | Boğaz sırtları (Kandilli, Arnavutköy) |
| bogaz-evleri-4.glb | taş konak (kuleli) | 40 bin | Boğaz kıyısı / Yeniköy |
| bogaz-yalisi.glb | modern yamaç villası (havuzlu) | 60 bin | Boğaz sırtı (Bebek / Ulus), denize bakan |
| haydarpasa-gari.glb | Haydarpaşa Garı | 80 bin (5 MB) | Kadıköy, gerçek yerine (OSM 'Haydarpaşa Garı' binası) |
| hastane.glb | çok katlı hastane | 40 bin | OSM amenity=hospital büyük binalarından biri |
