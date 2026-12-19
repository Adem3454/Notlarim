# Notera – kurulum ve yayına alma kontrol listesi

Sıra önemlidir: **veritabanı → API → arayüz**. `main` dalına push etmek siteyi (GitHub Actions ile) otomatik yayınlar.

## 1. Hazırlık
1. Ayrı bir dal aç: `git switch -c notera`. Zip içeriğini proje köküne çıkar.
2. `npm ci` (Node 22 önerilir; Vite 8 için en az Node 20.19 gerekir).
3. Denetle, ikisi de hatasız bitmeli:
   - `npm run build` (tip kontrolü + üretim derlemesi)
   - `npx tsc -p functions/tsconfig.json`

## 2. Veritabanı (Neon)
1. Neon panelinde veritabanının bir **test dalını (branch)** oluştur.
2. SQL Editor'de sırayla çalıştır: `neon/migrations/001_notera.sql`, sonra `neon/migrations/002_notera_v2.sql`.
3. Hata yoksa aynı iki dosyayı asıl dalda, aynı sırayla çalıştır. İkisi de yalnızca ekleme yapar, veri silmez, tekrar çalıştırmak güvenlidir.
   - 001: not/favori/silme alanları, arama, program, plan, ayarlar.
   - 002: sesli not türü, PDF sayfa işaretleri, konu durumu, sınav tarihleri.

## 3. API
1. `neon deploy`. Yeni ortam değişkeni gerekmiyor.
2. Çıktıdaki adresin, arayüzün kullandığı `VITE_API_URL` ile aynı olduğunu doğrula.
3. Kontrol: yayındaki **eski** arayüz hâlâ giriş yapıp dersleri listeleyebilmeli.

## 4. Arayüz
1. `notera` dalını `main` ile birleştir; GitHub Actions siteyi yayınlar.
2. Telefonda siteyi aç, "Ana ekrana ekle" ile kur. Tarayıcı güncelleme sonrası eski sürümü bir kez daha açabilir; sayfayı yenile.

## 5. İlk gerçek deneme (hepsini sırayla dene)
- Bir ders ve konu ekle; sohbete metin yaz, ekran görüntüsü yapıştır (Ctrl+V, Enter ile gönder), PDF ekle, birkaç dosyayı sürükle-bırak.
- İçerikler orta sütunda göründü mü? Arşiv'de listeleniyor mu?
- Görseli aç: "Metin okundu" yazmalı. **"Metin okunamadı" yazıyorsa** OCR (Tesseract) Neon Functions içinde çalışmıyor demektir; hata nedeni ekranda yazar, bana ilet. Ayarlar → "Eski görselleri tara" eski görselleri sıraya alır.
- Arama / Ctrl+K: görseldeki bir kelimeyi yaz.
- PDF'i aç: sayfa içinde görünmeli. **Boş kalırsa** depolama adresi sayfa içinde göstermeye izin vermiyordur (`X-Frame-Options`); "yeni sekmede aç" yine çalışır.
- Sesli not: mikrofon izni ver, kaydet, oynat (HTTPS gerekir).
- Telefonda: kamera düğmesiyle fotoğraf çek, Notlarım sekmesinden gönder.
- Uçak modu: not yaz → "Bağlantı bekleniyor"; bağlantı gelince kendiliğinden gitmeli.

## Bilinen sınırlar
- **Çevrimdışı:** Yalnızca açık sayfada yazılanlar kuyruğa girer. Uygulama tamamen çevrimdışı açılırsa oturum doğrulanamadığı için "Sunucuya ulaşılamıyor" ekranı çıkar; kuyruktaki öğeler cihazda saklanır ve bağlantı gelince uygulama açıldığında gönderilir.
- **OCR:** Basılı Türkçe metinde iyi, el yazısında ve formülde zayıf. Yetersizse harici bir görsel okuma servisine geçmek gerekir (API anahtarı ister).
- **PDF:** Açık sayfa otomatik algılanmaz; sayfa işaretinde numarayı sen yazarsın. PDF içindeki metin aranmaz, yalnızca dosya adı.
- **Güvenlik:** `npm audit` 6 uyarı veriyor (1 kritik); hepsi `@neondatabase/neon-js` zincirinden geliyor ve düzeltmesi bu paketin yeni ana sürümünü gerektiriyor. Neon yeni sürüm yayınladığında yükseltip giriş akışını yeniden dene.
- Uygulama tek kullanıcılıdır: ilk kayıt olan hesap sahip olur, diğer hesaplar reddedilir.
- Manifest dosyası `manifest.webmanifest` adını taşır (standart ad; `manifest.json` ile aynı işi görür).

## Geri dönüş
Migration'lar yalnızca ekleme yaptığı için eski API/arayüz çalışmaya devam eder. Ancak metin notu oluşturulduktan sonra eski API o notları listeleyemez; eski sürüme dönülecekse notlar önce silinmelidir.
