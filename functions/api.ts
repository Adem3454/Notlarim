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

const QUOTA_BYTES = 5 * 1024 ** 3; // Neon ücretsiz plan sınırı

type ItemRow = { id: string; path: string | null };
const COLS = `id, group_id, title, kind, path, body, size_bytes, mime_type, source, archived,
  is_favorite, ocr_status, created_at, updated_at`;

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
const withUrls = (rows: ItemRow[]) => Promise.all(rows.map(async r => ({ ...r, url: r.path ? await sign(r.path) : null })));
const ownsGroup = async (uid: string, id: string) =>
  (await db.query('select 1 from notlarim_groups where id = $1 and user_id = $2', [id, uid])).rowCount === 1;

// Adres başında/sonunda fazladan eğik çizgi (//groups) gelirse tek çizgiye indirir.
const app = new Hono<{ Variables: { uid: string } }>({
  getPath: req => new URL(req.url).pathname.replace(/\/{2,}/g, '/'),
});

app.use('*', cors({
  origin: origin => (isAllowedOrigin(origin) ? origin : null),
  allowHeaders: ['authorization', 'content-type'],
  allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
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

const autoArchive = async (uid: string) =>
  (await db.query('select auto_archive from notlarim_settings where user_id = $1', [uid])).rows[0]?.auto_archive ?? true;
const byClientId = async (uid: string, clientId: string | null) =>
  clientId
    ? (await db.query<ItemRow>(`select ${COLS} from notlarim_items where user_id = $1 and client_id = $2`, [uid, clientId])).rows[0]
    : undefined;

// Ders sayıları alt konulardaki içerikleri de kapsar.
app.get('/groups', async c => {
  const { rows } = await db.query(
    `select g.id, g.name, g.parent_id, g.icon, g.color,
       (with recursive t as (select g.id union all select x.id from notlarim_groups x join t on x.parent_id = t.id)
        select count(*)::int from notlarim_items i
        where i.group_id in (select id from t) and i.user_id = $1 and i.archived and i.deleted_at is null) as item_count
     from notlarim_groups g where g.user_id = $1 and g.parent_id is not distinct from $2::uuid order by g.name`,
    [c.get('uid'), c.req.query('parent') || null],
  );
  return c.json(rows);
});

app.post('/groups', async c => {
  const uid = c.get('uid');
  const { name, parentId, icon, color } = await c.req.json<{ name?: string; parentId?: string; icon?: string; color?: string }>();
  if (!name?.trim()) return c.text('Name required', 400);
  if (parentId && !(await ownsGroup(uid, parentId))) return c.text('Unknown parent', 404);
  const { rows } = await db.query(
    'insert into notlarim_groups (user_id, parent_id, name, icon, color) values ($1,$2,$3,$4,$5) returning id, name, parent_id, icon, color',
    [uid, parentId || null, name.trim(), icon ?? null, color ?? null],
  );
  return c.json(rows[0]);
});

// ?group= (alt konularla), ?kind=, ?favorite=1, ?chat=1 (sohbet akışı), ?sort=old
app.get('/items', async c => {
  const { group, kind, favorite, chat, sort } = c.req.query();
  const args: unknown[] = [c.get('uid')];
  const where = ['user_id = $1', 'deleted_at is null', chat ? "source = 'chat'" : 'archived'];
  if (group) {
    args.push(group);
    where.push(`group_id in (with recursive t as (select $${args.length}::uuid as id
      union all select x.id from notlarim_groups x join t on x.parent_id = t.id) select id from t)`);
  }
  if (kind) { args.push(kind); where.push(`kind = $${args.length}`); }
  if (favorite) where.push('is_favorite');
  const { rows } = await db.query<ItemRow>(
    `select ${COLS} from notlarim_items where ${where.join(' and ')} order by created_at ${sort === 'old' ? 'asc' : 'desc'}`,
    args,
  );
  return c.json(await withUrls(rows));
});

// Metin notu veya sohbet mesajı. clientId sayesinde tekrar deneme çift kayıt oluşturmaz.
app.post('/items', async c => {
  const uid = c.get('uid');
  const b = await c.req.json<{ groupId?: string; body?: string; title?: string; clientId?: string; source?: string }>();
  const body = b.body?.trim();
  if (!body || !b.groupId) return c.text('body and groupId required', 400);
  if (!(await ownsGroup(uid, b.groupId))) return c.text('Unknown group', 404);
  const source = b.source === 'chat' ? 'chat' : 'upload';
  const { rows } = await db.query<ItemRow>(
    `insert into notlarim_items (user_id, group_id, title, kind, body, source, archived, client_id)
     values ($1,$2,$3,'note',$4,$5,$6,$7) on conflict (user_id, client_id) do nothing returning ${COLS}`,
    [uid, b.groupId, b.title?.trim() || body.split('\n')[0].slice(0, 80), body, source,
      source === 'chat' ? await autoArchive(uid) : true, b.clientId ?? null],
  );
  const row = rows[0] ?? (await byClientId(uid, b.clientId ?? null));
  return c.json((await withUrls([row!]))[0]);
});

app.patch('/items/:id', async c => {
  const b = await c.req.json<{ title?: string; body?: string; isFavorite?: boolean; archived?: boolean }>();
  const { rows } = await db.query<ItemRow>(
    `update notlarim_items set title = coalesce($3, title), body = coalesce($4, body),
       is_favorite = coalesce($5, is_favorite), archived = coalesce($6, archived), updated_at = now()
     where id = $1 and user_id = $2 and deleted_at is null returning ${COLS}`,
    [c.req.param('id'), c.get('uid'), b.title?.trim() || null, b.body?.trim() || null, b.isFavorite ?? null, b.archived ?? null],
  );
  return rows[0] ? c.json((await withUrls(rows))[0]) : c.text('Not found', 404);
});

// Önce gizle, sonra depodan sil, en son satırı kaldır. Depo hatasında satır kalır ve sonraki silmede tekrar denenir.
async function purge(uid: string) {
  const { rows } = await db.query<ItemRow>('select id, path from notlarim_items where user_id = $1 and deleted_at is not null', [uid]);
  for (const r of rows) {
    try {
      if (r.path) await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: r.path }));
      await db.query('delete from notlarim_items where id = $1 and user_id = $2', [r.id, uid]);
    } catch (e) {
      console.error('silme ertelendi', r.id, e);
    }
  }
}

app.delete('/items/:id', async c => {
  const uid = c.get('uid');
  const r = await db.query(
    'update notlarim_items set deleted_at = now() where id = $1 and user_id = $2 and deleted_at is null',
    [c.req.param('id'), uid],
  );
  if (!r.rowCount) return c.text('Not found', 404);
  await purge(uid);
  return c.json({ ok: true });
});

app.get('/search', async c => {
  const q = (c.req.query('q') ?? '').trim();
  if (q.length < 2) return c.json([]);
  const { rows } = await db.query<ItemRow>(
    `select ${COLS}, ocr_text from notlarim_items where user_id = $1 and archived and deleted_at is null
       and search_text like '%' || notera_fold($2) || '%' order by created_at desc limit 60`,
    [c.get('uid'), q.replace(/[\\%_]/g, '\\$&')],
  );
  return c.json(await withUrls(rows));
});

app.get('/storage', async c => {
  const { rows } = await db.query('select coalesce(sum(size_bytes),0)::text as used from notlarim_items where user_id = $1', [c.get('uid')]);
  return c.json({ used: Number(rows[0].used), quota: QUOTA_BYTES });
});

app.get('/settings', async c => {
  const { rows } = await db.query('select auto_archive, theme from notlarim_settings where user_id = $1', [c.get('uid')]);
  return c.json(rows[0] ?? { auto_archive: true, theme: 'light' });
});

app.put('/settings', async c => {
  const b = await c.req.json<{ autoArchive?: boolean; theme?: string }>();
  const { rows } = await db.query(
    `insert into notlarim_settings (user_id, auto_archive, theme) values ($1, coalesce($2, true), coalesce($3, 'light'))
     on conflict (user_id) do update set auto_archive = coalesce($2, notlarim_settings.auto_archive),
       theme = coalesce($3, notlarim_settings.theme), updated_at = now() returning auto_archive, theme`,
    [c.get('uid'), b.autoArchive ?? null, b.theme ?? null],
  );
  return c.json(rows[0]);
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
  const clientId = String(form.get('clientId') ?? '') || null;
  const existing = await byClientId(uid, clientId);
  if (existing) return c.json((await withUrls([existing]))[0]);
  const source = form.get('source') === 'chat' ? 'chat' : 'upload';
  const archived = source === 'chat' ? await autoArchive(uid) : true;

  const key = `${uid}/${randomUUID()}-${file.name.replace(/[^\w.\-]+/g, '_')}`;
  const type = file.type || 'application/octet-stream';
  await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: new Uint8Array(await file.arrayBuffer()), ContentType: type }));
  const kind = type.startsWith('image/') ? 'image' : type === 'application/pdf' || /\.pdf$/i.test(file.name) ? 'pdf' : 'file';
  try {
    const { rows } = await db.query<ItemRow>(
      `insert into notlarim_items (user_id, group_id, title, kind, path, size_bytes, mime_type, source, archived, client_id, ocr_status)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning ${COLS}`,
      [uid, groupId, title || file.name, kind, key, file.size, type, source, archived, clientId, kind === 'image' ? 'pending' : 'none'],
    );
    return c.json((await withUrls(rows))[0]);
  } catch (e) {
    await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key })); // kayıtsız dosya kalmasın
    throw e;
  }
});

// Eşleşmeyen yolda hangi yolu gördüğünü de yazar, hata ayıklamayı kolaylaştırır.
app.onError((e, c) => {
  const code = (e as { code?: string }).code;
  if (code === '22P02' || code === '23514') return c.text('Geçersiz istek', 400);
  console.error(e);
  return c.text('Sunucu hatası', 500);
});

app.notFound(c => c.text(`404 Not Found: ${new URL(c.req.url).pathname}`, 404));

export default app;
