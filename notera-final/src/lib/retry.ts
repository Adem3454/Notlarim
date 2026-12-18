const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// Veritabanı uyurken ilk istek başarısız olabilir. Yalnızca GET istekleri (tekrar göndermek zararsız)
// iki kez daha denenir. Yükleme gibi POST istekleri tekrarlanmaz, böylece aynı dosya iki kez eklenmez.
export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  fetchFn: typeof fetch = fetch,
  delayMs = 1500,
): Promise<Response> {
  const canRetry = (init.method ?? 'GET').toUpperCase() === 'GET';
  const attempts = canRetry ? 3 : 1;
  for (let i = 1; ; i++) {
    try {
      const res = await fetchFn(url, init);
      if (canRetry && i < attempts && res.status >= 502 && res.status <= 504) {
        await sleep(delayMs);
        continue;
      }
      return res;
    } catch (e) {
      if (i >= attempts) throw e;
      await sleep(delayMs);
    }
  }
}
