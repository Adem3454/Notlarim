// Kurallar:
// 1) 700 KB altı, GIF/SVG, görsel olmayanlar (PDF vb.) olduğu gibi yüklenir.
// 2) Uzun kenar 1800 px'i aşarsa küçültülür (ekran görüntüleri genelde altında kalır).
// 3) WebP kalite 0.8: yazılar net kalır.
// 4) Sonuç orijinalin %90'ından küçük değilse orijinal kullanılır.
// 5) Tarayıcı WebP üretemezse (Safari) orijinal kullanılır.
const MIN_BYTES = 700 * 1024;
const MAX_SIDE = 1800;
const QUALITY = 0.8;

export async function prepareImage(file: File, keepOriginal = false): Promise<File> {
  const skip = keepOriginal || !file.type.startsWith('image/') || /gif|svg/.test(file.type) || file.size < MIN_BYTES;
  if (skip) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/webp', QUALITY));
    if (!blob || blob.type !== 'image/webp' || blob.size > file.size * 0.9) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.webp', { type: 'image/webp' });
  } catch {
    return file;
  }
}
