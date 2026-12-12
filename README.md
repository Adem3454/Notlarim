# Notlarım (Neon sürümü)

Arayüz GitHub Pages'te, geri kalan her şey Neon'da: giriş, veritabanı, dosyalar ve API (`functions/api.ts`).

PowerShell "running scripts is disabled" hatası verirse Komut İstemi (cmd) kullan.

## Kurulum (bilgisayarında)

1. neon.com'da hesap aç, `notlarim` adlı proje oluştur. Bölge: AWS Europe (Frankfurt).
2. Bu klasörde cmd aç: `npm install -g neon@latest`, `neon login`, `npm install`.
3. `neon link` (organizasyon, proje ve branch seç). `.neon` ve `.env` dosyaları oluşur.
4. Neon Console > SQL Editor'e `neon/schema.sql` içeriğini yapıştırıp çalıştır.
5. `functions/api.ts` içindeki `KULLANICI` yerine GitHub kullanıcı adını yaz, sonra `neon deploy`.
6. `neon functions get api -o yaml` çıktısında `status: completed` olunca `invocation_url` değerini kopyala (API adresin). Auth adresin `.env` içindeki `NEON_AUTH_BASE_URL` değeri.
7. Neon Console > Auth > güvenilir alan adlarına `http://localhost:5173` ekle.
8. `.env` dosyasının ÜZERİNE YAZMA, sonuna iki satır ekle:
   `VITE_NEON_AUTH_URL=` (Auth adresi) ve `VITE_API_URL=` (API adresi).
9. `npm run dev`, tarayıcıda aç, "Hesap oluştur" ile kayıt ol. İlk hesap sahip olur.

## Yayın (bilgisayarında çalıştıktan sonra)

10. GitHub'a push et. Settings > Pages > Source: GitHub Actions. Settings > Secrets'a `VITE_NEON_AUTH_URL` ve `VITE_API_URL` ekle.
11. Neon Auth güvenilir alan adlarına `https://KULLANICI.github.io` ekle.
12. iPhone: Safari ile aç > Paylaş > Ana Ekrana Ekle.

Görsel sıkıştırma kuralları `src/lib/compressImage.ts` başında.
