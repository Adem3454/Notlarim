import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { attachDatabasePool } from '@neon/functions';

// Sitenin yayında açıldığı adres (kullanıcı adın farklıysa adem3454 yerine onu yaz, sonra `neon deploy`).
// Bilgisayarındaki geliştirme adresleri (localhost ve 127.0.0.1, her port) ayrıca otomatik izinlidir.
const ALLOWED_ORIGINS = ['https://adem3454.github.io'];
const isAllowedOrigin = (origin: string) =>
  ALLOWED_ORIGINS.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
const BUCKET = 'notlarim';
const MAX_BYTES = 50 * 1024 * 1024;

type ItemRow = { id: string; title: string; kind: string; path: string };

// DATABASE_URL, AWS_* ve NEON_AUTH_* değişkenlerini Neon çalışma anında kendisi ekler.
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
// Veritabanı boştayken uyuyup bağlantıyı koparırsa fonksiyonun çökmesini engeller (Neon'un önerdiği yöntem).
attachDatabasePool(db);
const jwks = createRemoteJWKSet(new URL(process.env.NEON_AUTH_JWKS_URL!));
const issuer = new URL(process.env.NEON_AUTH_BASE_URL!).origin;
const s3 = new S3Client({
  region: process.env.AWS_REGION,
  endpoint: process.env.AWS_ENDPOINT_URL_S3,
  forcePathStyle: true,
  requestChecksumCalculation: 'WHEN_REQUIRED',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
  },
});

const sign = (key: string) => getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn: 3600 });
const withUrls = (rows: ItemRow[]) => Promise.all(rows.map(async r => ({ ...r, url: await sign(r.path) })));
const ownsGroup = async (uid: string, id: string) =>
  (await db.query('select 1 from notlarim_groups where id = $1 and user_id = $2', [id, uid])).rowCount === 1;

// Adres başında/sonunda fazladan eğik çizgi (//groups) gelirse tek çizgiye indirir.
const app = new Hono<{ Variables: { uid: string } }>({
  getPath: req => new URL(req.url).pathname.replace(/\/{2,}/g, '/'),
});

app.use('*', cors({
  origin: origin => (isAllowedOrigin(origin) ? origin : null),
  allowHeaders: ['authorization', 'content-type'],
  allowMethods: ['GET', 'POST', 'OPTIONS'],
}));

// Giriş gerektirmeyen sağlık kontrolü: fonksiyon adresini tarayıcıda açınca çalıştığını görürsün.
app.get('/', c => c.text('Notlarim API calisiyor'));

// Her istekte: JWT doğrula. İlk giriş yapan hesap "sahip" olur, diğerleri reddedilir.
app.use('*', async (c, next) => {
  const h = c.req.header('authorization') ?? '';
  if (!h.toLowerCase().startsWith('bearer ')) return c.text('Unauthorized', 401);
  let uid: string;
  try {
    const { payload } = await jwtVerify(h.slice(7), jwks, { issuer });
    uid = String(payload.sub);
  } catch {
    return c.text('Unauthorized', 401);
  }
  await db.query('insert into notlarim_owner (id, user_id) values (1, $1) on conflict do nothing', [uid]);
  const owner = await db.query<{ user_id: string }>('select user_id from notlarim_owner where id = 1');
  if (owner.rows[0]?.user_id !== uid) return c.text('Forbidden', 403);
  c.set('uid', uid);
  await next();
});

app.get('/groups', async c => {
  const parent = c.req.query('parent');
  const uid = c.get('uid');
  const { rows } = parent
    ? await db.query('select id, name, parent_id from notlarim_groups where user_id = $1 and parent_id = $2', [uid, parent])
    : await db.query('select id, name, parent_id from notlarim_groups where user_id = $1 and parent_id is null', [uid]);
  return c.json(rows);
});

app.post('/groups', async c => {
  const uid = c.get('uid');
  const { name, parentId } = await c.req.json<{ name?: string; parentId?: string | null }>();
  if (!name?.trim()) return c.text('Name required', 400);
  if (parentId && !(await ownsGroup(uid, parentId))) return c.text('Unknown parent', 404);
  const { rows } = await db.query(
    'insert into notlarim_groups (user_id, parent_id, name) values ($1, $2, $3) returning id, name, parent_id',
    [uid, parentId ?? null, name.trim()],
  );
  return c.json(rows[0]);
});

app.get('/items', async c => {
  const group = c.req.query('group');
  if (!group) return c.text('group required', 400);
  const { rows } = await db.query<ItemRow>(
    'select id, title, kind, path from notlarim_items where user_id = $1 and group_id = $2 order by created_at desc',
    [c.get('uid'), group],
  );
  return c.json(await withUrls(rows));
});

app.get('/search', async c => {
  const q = (c.req.query('q') ?? '').trim();
  if (q.length < 2) return c.json([]);
  const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
  const { rows } = await db.query<ItemRow>(
    'select id, title, kind, path from notlarim_items where user_id = $1 and (title ilike $2 or ocr_text ilike $2) order by created_at desc limit 60',
    [c.get('uid'), like],
  );
  return c.json(await withUrls(rows));
});

app.post('/upload', async c => {
  const uid = c.get('uid');
  const form = await c.req.formData();
  const file = form.get('file');
  const groupId = String(form.get('groupId') ?? '');
  const title = String(form.get('title') ?? '').trim();
  if (!(file instanceof File) || !groupId) return c.text('file and groupId required', 400);
  if (file.size > MAX_BYTES) return c.text('File too large (max 50 MB)', 413);
  if (!(await ownsGroup(uid, groupId))) return c.text('Unknown group', 404);

  const key = `${uid}/${randomUUID()}-${file.name.replace(/[^\w.\-]+/g, '_')}`;
  const type = file.type || 'application/octet-stream';
  await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: new Uint8Array(await file.arrayBuffer()), ContentType: type }));
  const kind = type.startsWith('image/') ? 'image' : type === 'application/pdf' || /\.pdf$/i.test(file.name) ? 'pdf' : 'file';
  try {
    const { rows } = await db.query<ItemRow>(
      'insert into notlarim_items (user_id, group_id, title, kind, path, size_bytes) values ($1, $2, $3, $4, $5, $6) returning id, title, kind, path',
      [uid, groupId, title || file.name, kind, key, file.size],
    );
    return c.json((await withUrls(rows))[0]);
  } catch (e) {
    await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key })); // kayıtsız dosya kalmasın
    throw e;
  }
});

// Eşleşmeyen yolda hangi yolu gördüğünü de yazar, hata ayıklamayı kolaylaştırır.
app.notFound(c => c.text(`404 Not Found: ${new URL(c.req.url).pathname}`, 404));

export default app;
