# Notera – yayına alma kontrol listesi

Sıra önemlidir: veritabanı → API → arayüz. `main` dalına push etmek siteyi otomatik yayınlar.

1. **Dal aç:** `git switch -c notera`, zip içeriğini proje köküne çıkar, `npm install`.
2. **Denetle:** `npm run build` ve `npx tsc -p functions/tsconfig.json` hatasız bitmeli.
3. **Test dalı:** Neon panelinde veritabanının bir dalını (branch) oluştur. `neon/migrations/001_notera.sql` dosyasını SQL Editor'de orada çalıştır. Hata yoksa 4. adıma geç.
4. **Asıl veritabanı:** aynı dosyayı asıl dalda çalıştır (tekrar çalıştırmak güvenlidir, veri silmez).
5. **API:** `neon deploy`. Çıktıdaki adresin `.env` / GitHub secret'larındaki `VITE_API_URL` ile aynı olduğunu doğrula. Yeni ortam değişkeni gerekmiyor.
6. **API kontrolü:** eski arayüz (yayındaki site) hâlâ giriş yapıp dersleri listeleyebilmeli.
7. **Arayüz:** `notera` dalını `main` ile birleştir; GitHub Actions siteyi yayınlar.
8. **İlk gerçek deneme:**
   - Bir ders ve konu ekle; sohbete metin yaz, ekran görüntüsü yapıştır (Ctrl+V), PDF ekle.
   - Aynı derste içeriklerin orta sütunda göründüğünü ve Arşiv'de listelendiğini gör.
   - Görseli aç: "Metin okundu" yazmalı. "Metin okunamadı" yazıyorsa nedeni ekranda görünür; bu durumda OCR (Tesseract) Neon Functions içinde çalışmıyor demektir, bana hatayı ilet.
   - Ayarlar → "Eski görselleri tara" ile eski görselleri sıraya al.
   - Arama: görseldeki bir kelimeyi yaz.
9. **Geri dönüş:** migration yalnızca ekleme yaptığı için eski API/arayüz çalışır. Ancak metin notu oluşturulduktan sonra eski API o notları listeleyemez; eski sürüme dönülecekse notlar önce silinmeli.

Bilinen: `npm audit` 8 uyarı veriyor (2 kritik). Bunlar bağımlılık güncellemesi gerektirir ve ayrıca ele alınmalıdır.
