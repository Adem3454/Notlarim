import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { attachDatabasePool, waitUntil } from '@neon/functions';
import { recognize } from './ocr';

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
  is_favorite, ocr_status, ocr_error, created_at, updated_at`;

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
    `select g.id, g.name, g.parent_id, g.icon, g.color, g.status,
       (with recursive t as (select g.id union all select x.id from notlarim_groups x join t on x.parent_id = t.id)
        select count(*)::int from notlarim_items i
        where i.group_id in (select id from t) and i.user_id = $1 and i.archived and i.deleted_at is null) as item_count
     from notlarim_groups g where g.user_id = $1 and g.parent_id is not distinct from $2::uuid order by g.name`,
    [c.get('uid'), c.req.query('parent') || null],
  );
  return c.json(rows);
});

// Bir grubun hangi dersin (kök) ve hangi konunun (kökün doğrudan çocuğu) altında olduğunu söyler.
app.get('/groups/:id/locate', async c => {
  const { rows } = await db.query<{ id: string }>(
    `with recursive up as (select id, parent_id, 0 as d from notlarim_groups where id = $1 and user_id = $2
       union all select g.id, g.parent_id, up.d + 1 from notlarim_groups g join up on g.id = up.parent_id where g.user_id = $2)
     select id from up order by d desc`, [c.req.param('id'), c.get('uid')]);
  if (!rows.length) return c.text('Not found', 404);
  return c.json({ courseId: rows[0].id, topicId: rows[1]?.id ?? null });
});

const STATUSES = ['todo', 'review', 'done'];
app.patch('/groups/:id', async c => {
  const b = await c.req.json<{ status?: string }>();
  if (!b.status || !STATUSES.includes(b.status)) return c.text('Geçersiz durum', 400);
  const { rows } = await db.query('update notlarim_groups set status = $3 where id = $1 and user_id = $2 returning id, name, parent_id, status', [c.req.param('id'), c.get('uid'), b.status]);
  return rows[0] ? c.json(rows[0]) : c.text('Not found', 404);
});
// Son içerik eklenen ders/konular (hızlı erişim).
app.get('/recent-groups', async c => {
  const { rows } = await db.query(
    `select g.id, g.name, g.status, g.parent_id, p.name as parent_name, max(i.created_at) as last_at
     from notlarim_items i join notlarim_groups g on g.id = i.group_id left join notlarim_groups p on p.id = g.parent_id
     where i.user_id = $1 and i.deleted_at is null and i.archived
     group by g.id, g.name, g.status, g.parent_id, p.name order by last_at desc limit 6`, [c.get('uid')]);
  return c.json(rows);
});
app.get('/exams', async c => {
  const { rows } = await db.query(
    `select e.id, e.title, e.kind, e.exam_at, e.group_id, g.name as course from notlarim_exams e
     left join notlarim_groups g on g.id = e.group_id where e.user_id = $1 and e.exam_at >= now() - interval '1 day' order by e.exam_at limit 50`, [c.get('uid')]);
  return c.json(rows);
});
app.post('/exams', async c => {
  const uid = c.get('uid');
  const b = await c.req.json<{ title?: string; examAt?: string; groupId?: string; kind?: string }>();
  if (!b.title?.trim() || !b.examAt) return c.text('title and examAt required', 400);
  if (b.groupId && !(await ownsGroup(uid, b.groupId))) return c.text('Unknown group', 404);
  const { rows } = await db.query('insert into notlarim_exams (user_id, group_id, title, kind, exam_at) values ($1,$2,$3,$4,$5) returning id',
    [uid, b.groupId || null, b.title.trim().slice(0, 120), ['vize', 'final'].includes(b.kind ?? '') ? b.kind : 'diger', b.examAt]);
  return c.json(rows[0]);
});
app.delete('/exams/:id', async c => {
  const r = await db.query('delete from notlarim_exams where id = $1 and user_id = $2', [c.req.param('id'), c.get('uid')]);
  return r.rowCount ? c.json({ ok: true }) : c.text('Not found', 404);
});

app.post('/groups', async c => {
  const uid = c.get('uid');
  const { name, parentId, icon, color } = await c.req.json<{ name?: string; parentId?: string; icon?: string; color?: string }>();
  if (!name?.trim()) return c.text('Name required', 400);
  if (parentId && !(await ownsGroup(uid, parentId))) return c.text('Unknown parent', 404);
  const { rows } = await db.query(
    'insert into notlarim_groups (user_id, parent_id, name, icon, color) values ($1,$2,$3,$4,$5) returning id, name, parent_id, icon, color, status',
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

app.get('/schedule', async c => {
  const { rows } = await db.query(
    `select s.id, s.group_id, g.name as course, s.weekday, to_char(s.starts,'HH24:MI') as starts, to_char(s.ends,'HH24:MI') as ends, s.topic
     from notlarim_schedule s join notlarim_groups g on g.id = s.group_id where s.user_id = $1 order by s.weekday, s.starts`, [c.get('uid')]);
  return c.json(rows);
});
app.post('/schedule', async c => {
  const uid = c.get('uid');
  const b = await c.req.json<{ groupId?: string; weekday?: number; starts?: string; ends?: string; topic?: string }>();
  if (!b.groupId || !(await ownsGroup(uid, b.groupId))) return c.text('Unknown group', 404);
  const { rows } = await db.query(
    'insert into notlarim_schedule (user_id, group_id, weekday, starts, ends, topic) values ($1,$2,$3,$4,$5,$6) returning id',
    [uid, b.groupId, b.weekday, b.starts, b.ends, b.topic?.trim() || null]);
  return c.json(rows[0]);
});
app.delete('/schedule/:id', async c => {
  const r = await db.query('delete from notlarim_schedule where id = $1 and user_id = $2', [c.req.param('id'), c.get('uid')]);
  return r.rowCount ? c.json({ ok: true }) : c.text('Not found', 404);
});
app.get('/plans', async c => {
  const { rows } = await db.query(
    `select p.id, p.title, p.due_at, p.done, p.group_id, g.name as course from notlarim_study_plans p
     left join notlarim_groups g on g.id = p.group_id where p.user_id = $1 order by p.done, p.due_at limit 50`, [c.get('uid')]);
  return c.json(rows);
});
app.post('/plans', async c => {
  const uid = c.get('uid');
  const b = await c.req.json<{ title?: string; dueAt?: string; groupId?: string }>();
  if (!b.title?.trim() || !b.dueAt) return c.text('title and dueAt required', 400);
  if (b.groupId && !(await ownsGroup(uid, b.groupId))) return c.text('Unknown group', 404);
  const { rows } = await db.query('insert into notlarim_study_plans (user_id, group_id, title, due_at) values ($1,$2,$3,$4) returning id',
    [uid, b.groupId || null, b.title.trim(), b.dueAt]);
  return c.json(rows[0]);
});
app.patch('/plans/:id', async c => {
  const b = await c.req.json<{ done?: boolean }>();
  const r = await db.query('update notlarim_study_plans set done = $3 where id = $1 and user_id = $2', [c.req.param('id'), c.get('uid'), !!b.done]);
  return r.rowCount ? c.json({ ok: true }) : c.text('Not found', 404);
});
app.delete('/plans/:id', async c => {
  const r = await db.query('delete from notlarim_study_plans where id = $1 and user_id = $2', [c.req.param('id'), c.get('uid')]);
  return r.rowCount ? c.json({ ok: true }) : c.text('Not found', 404);
});

// OCR arka planda çalışır; yükleme yanıtı beklemez. Hata olursa dosya kayıtlı kalır, durum "failed" olur.
async function runOcr(uid: string, id: string) {
  const { rows } = await db.query<{ path: string }>(
    `update notlarim_items set ocr_status = 'processing', ocr_error = null, updated_at = now()
     where id = $1 and user_id = $2 and kind = 'image' and path is not null and deleted_at is null
       and (ocr_status in ('pending','failed','none') or (ocr_status = 'processing' and updated_at < now() - interval '20 minutes'))
     returning path`, [id, uid]);
  if (!rows[0]) return;
  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: rows[0].path }));
    const text = await recognize(Buffer.from(await obj.Body!.transformToByteArray()));
    await db.query("update notlarim_items set ocr_text = $3, ocr_status = 'done', updated_at = now() where id = $1 and user_id = $2", [id, uid, text]);
  } catch (e) {
    console.error('OCR hatası', id, e);
    await db.query("update notlarim_items set ocr_status = 'failed', ocr_error = $3, updated_at = now() where id = $1 and user_id = $2",
      [id, uid, String(e instanceof Error ? e.message : e).slice(0, 300)]);
  }
}

app.post('/ocr/:id', async c => {
  waitUntil(runOcr(c.get('uid'), c.req.param('id')));
  return c.json({ ok: true });
});
// Eski görselleri toplu tarar (her çağrıda en fazla 25).
app.post('/ocr', async c => {
  const uid = c.get('uid');
  const { rows } = await db.query<{ id: string }>(
    `select id from notlarim_items where user_id = $1 and kind = 'image' and deleted_at is null
       and (ocr_status = 'pending' or (ocr_status = 'processing' and updated_at < now() - interval '20 minutes')) order by created_at desc limit 25`, [uid]);
  waitUntil((async () => { for (const r of rows) await runOcr(uid, r.id); })());
  return c.json({ queued: rows.length });
});

// PDF sayfa işaretleri: yalnızca kullanıcının kendi PDF'i için okunur/yazılır.
const ownPdf = async (uid: string, id: string) =>
  (await db.query("select 1 from notlarim_items where id = $1 and user_id = $2 and kind = 'pdf' and deleted_at is null", [id, uid])).rowCount! > 0;
app.get('/items/:id/marks', async c => {
  const uid = c.get('uid'), id = c.req.param('id');
  if (!(await ownPdf(uid, id))) return c.text('Not found', 404);
  const { rows } = await db.query('select id, page, note, created_at from notlarim_pdf_marks where item_id = $1 and user_id = $2 order by page, created_at', [id, uid]);
  return c.json(rows);
});
app.post('/items/:id/marks', async c => {
  const uid = c.get('uid'), id = c.req.param('id');
  const b = await c.req.json<{ page?: number; note?: string }>();
  if (!Number.isInteger(b.page) || b.page! < 1 || b.page! > 100000) return c.text('Geçersiz sayfa', 400);
  if (!(await ownPdf(uid, id))) return c.text('Not found', 404);
  const { rows } = await db.query('insert into notlarim_pdf_marks (user_id, item_id, page, note) values ($1,$2,$3,$4) returning id, page, note, created_at',
    [uid, id, b.page, (b.note ?? '').trim().slice(0, 200)]);
  return c.json(rows[0]);
});
app.delete('/marks/:id', async c => {
  const r = await db.query('delete from notlarim_pdf_marks where id = $1 and user_id = $2', [c.req.param('id'), c.get('uid')]);
  return r.rowCount ? c.json({ ok: true }) : c.text('Not found', 404);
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
  const kind = type.startsWith('image/') ? 'image' : type === 'application/pdf' || /\.pdf$/i.test(file.name) ? 'pdf' : type.startsWith('audio/') ? 'audio' : 'file';
  try {
    const { rows } = await db.query<ItemRow>(
      `insert into notlarim_items (user_id, group_id, title, kind, path, size_bytes, mime_type, source, archived, client_id, ocr_status)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning ${COLS}`,
      [uid, groupId, title || file.name, kind, key, file.size, type, source, archived, clientId, kind === 'image' ? 'pending' : 'none'],
    );
    if (kind === 'image') waitUntil(runOcr(uid, rows[0].id));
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
