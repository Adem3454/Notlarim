import { createRequire } from 'node:module';
import path from 'node:path';
import type { Worker } from 'tesseract.js';

// tesseract.js ilk kullanımda yüklenir: yüklenemezse API çalışmaya devam eder, yalnızca OCR "failed" olur.
let worker: Promise<Worker> | null = null;
const getWorker = () => (worker ??= (async () => {
  const { createWorker } = await import('tesseract.js');
  const dir = path.dirname(createRequire(import.meta.url).resolve('@tesseract.js-data/tur/4.0.0_best_int/tur.traineddata.gz'));
  // errorHandler olmazsa okunamayan görsel işlemi çökertir.
  return createWorker('tur', 1, { langPath: dir, cachePath: '/tmp', gzip: true, errorHandler: e => console.error('tesseract', e) });
})().catch(e => { worker = null; throw e; }));

// PNG, JPEG, WebP, GIF, BMP, TIFF imzaları; bozuk dosyayı işçiye hiç göndermeyiz.
const known = (b: Buffer) =>
  (b.length > 12 && ((b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x47 && b[1] === 0x49) ||
    (b[0] === 0x42 && b[1] === 0x4d) || (b[0] === 0x49 && b[1] === 0x49) || (b[0] === 0x4d && b[1] === 0x4d) ||
    (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP')));

export async function recognize(image: Buffer): Promise<string> {
  if (!known(image)) throw new Error('Görsel biçimi okunamadı');
  const w = await getWorker();
  try {
    const { data } = await Promise.race([
      w.recognize(image),
      new Promise<never>((_, no) => setTimeout(() => no(new Error('Metin okuma zaman aşımına uğradı')), 120_000)),
    ]);
    return data.text.trim();
  } catch (e) {
    worker = null; // işçi bozulmuş olabilir; sonraki işte yenisi açılır
    w.terminate().catch(() => {});
    throw new Error(String((e as Error)?.message ?? e) || 'Görsel okunamadı');
  }
}
