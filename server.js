const express = require('express');
const multer = require('multer');
const AdmZip = require('adm-zip');
const crypto = require('crypto');
const path = require('path');
const { pool, init } = require('./db');

const HEAD = (process.env.HEAD_USERNAME || 'hcv').toLowerCase();
const HEAD_CODE = process.env.HEAD_CODE || '';
const AWARDS = ['Site of the Month', 'Site of the Year', 'Most Original Site', 'Best Quality Site'];
const MAX_ZIP_BYTES = 40 * 1024 * 1024, MAX_FILES = 400, MAX_PROJECTS_PER_USER = 20;

const app = express();
app.set('trust proxy', 1);
class Bad extends Error { constructor(m, status = 400) { super(m); this.status = status; } }
const A = fn => (req, res, next) => fn(req, res, next).catch(e => {
  if (e instanceof Bad) return res.status(e.status || 400).json({ error: e.message });
  console.error(e); res.status(500).json({ error: 'Server error' });
});
const q = (sql, p) => pool.query(sql, p).then(r => r.rows);
const tx = async fn => {
  const c = await pool.connect();
  try { await c.query('begin'); const r = await fn(c); await c.query('commit'); return r; }
  catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
};

/* ---------- Hosted sites: /p/<slug>/... (served before any app middleware) ---------- */
const MIME = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json', map: 'application/json',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  ico: 'image/x-icon', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', xml: 'application/xml',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp3: 'audio/mpeg', wav: 'audio/wav',
  mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm' };
const mimeOf = p => MIME[p.split('.').pop().toLowerCase()] || 'application/octet-stream';

app.get('/p/:slug', (req, res, next) => {
  if (req.path.endsWith('/')) return next(); // Express matches /p/x/ here too; without this check it redirects forever
  res.redirect(302, `/p/${encodeURIComponent(req.params.slug)}/`);
});
app.get('/p/:slug/*', A(async (req, res) => {
  let fp = path.posix.normalize('/' + (req.params[0] || '')).slice(1);
  if (!fp || fp.endsWith('/')) fp += 'index.html';
  const find = p => q(`select f.mime, f.data from project_files f join projects p on p.id=f.project_id
                       where p.slug=$1 and f.path=$2`, [req.params.slug, p]);
  let [f] = await find(fp);
  if (!f && !/\.[a-z0-9]+$/i.test(fp)) [f] = await find(fp + '/index.html');
  if (!f) return res.status(404).type('text').send('Not found');
  res.set({
    'Content-Type': f.mime,
    // Sandbox = uploaded sites run in an isolated origin and can never touch Filant accounts or cookies.
    'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads allow-pointer-lock',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'public, max-age=30',
  });
  res.send(f.data);
}));

/* ---------- Middleware ---------- */
app.use(express.json({ limit: '100kb' }));
const hits = new Map();
const limit = (req, res, next) => {
  const now = Date.now(), a = (hits.get(req.ip) || []).filter(t => now - t < 600000);
  if (a.length >= 30) return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
  a.push(now); hits.set(req.ip, a); next();
};
app.use(A(async (req, res, next) => {
  const m = /(?:^|; )fs_session=([a-f0-9]+)/.exec(req.headers.cookie || '');
  req.user = null; req.token = m && m[1];
  if (req.token) {
    const [u] = await q(`select u.id, u.username, u.display_name, u.bio, u.role, u.staff_title, u.theme, u.font
      from sessions s join users u on u.id=s.user_id where s.token=$1`, [req.token]);
    req.user = u || null;
  }
  next();
}));
const needAuth = (req, res, next) => req.user ? next() : res.status(401).json({ error: 'Log in first.' });
const isStaff = u => u && (u.role === 'staff' || u.role === 'head');
const needStaff = (req, res, next) => isStaff(req.user) ? next() : res.status(403).json({ error: 'Staff only.' });
const needHead = (req, res, next) => req.user && req.user.role === 'head' ? next() : res.status(403).json({ error: 'Head of Staff only.' });
const up = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

/* ---------- Auth ---------- */
const hash = p => { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + crypto.scryptSync(p, s, 64).toString('hex'); };
const check = (p, h) => {
  const [s, k] = h.split(':'), a = Buffer.from(k, 'hex'), b = crypto.scryptSync(p, s, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
async function startSession(req, res, userId) {
  const t = crypto.randomBytes(32).toString('hex');
  await q('insert into sessions(token,user_id) values($1,$2)', [t, userId]);
  res.setHeader('Set-Cookie', `fs_session=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${req.secure ? '; Secure' : ''}`);
}

app.post('/api/register', limit, A(async (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const dn = String(req.body.display_name || '').trim().slice(0, 40) || username;
  if (!/^[a-z0-9_]{3,20}$/.test(username)) throw new Bad('Username must be 3 to 20 letters, numbers or underscores.');
  if (password.length < 8 || password.length > 200) throw new Bad('Password must be at least 8 characters.');
  let role = 'user';
  if (username === HEAD) {
    if (!HEAD_CODE) throw new Bad('This handle is locked until HEAD_CODE is set on the server.');
    if (req.body.staff_code !== HEAD_CODE) throw new Bad('This handle is reserved. Enter the staff code to claim it.');
    role = 'head';
  }
  try {
    const [u] = await q('insert into users(username,display_name,password_hash,role) values($1,$2,$3,$4) returning id',
      [username, dn, hash(password), role]);
    await startSession(req, res, u.id);
    res.json({ ok: true });
  } catch (e) { if (e.code === '23505') throw new Bad('That username is taken.'); throw e; }
}));

app.post('/api/login', limit, A(async (req, res) => {
  const [u] = await q('select id, password_hash from users where username=$1', [String(req.body.username || '').trim().toLowerCase()]);
  if (!u || !check(String(req.body.password || ''), u.password_hash)) throw new Bad('Wrong username or password.');
  await startSession(req, res, u.id);
  res.json({ ok: true });
}));

app.post('/api/logout', A(async (req, res) => {
  if (req.token) await q('delete from sessions where token=$1', [req.token]);
  res.setHeader('Set-Cookie', 'fs_session=; Path=/; HttpOnly; Max-Age=0');
  res.json({ ok: true });
}));

app.get('/api/me', (req, res) => res.json({ user: req.user, awards: AWARDS }));

app.patch('/api/me', needAuth, A(async (req, res) => {
  const dn = String(req.body.display_name || '').trim().slice(0, 40);
  if (!dn) throw new Bad('Display name can\'t be empty.');
  await q('update users set display_name=$1, bio=$2 where id=$3', [dn, String(req.body.bio || '').slice(0, 300), req.user.id]);
  res.json({ ok: true });
}));

app.patch('/api/me/prefs', needAuth, A(async (req, res) => {
  const { theme, font } = req.body;
  if (!['light', 'dark', 'system'].includes(theme) || !['classic', 'sans', 'serif', 'mono'].includes(font)) throw new Bad('Unknown theme or font.');
  await q('update users set theme=$1, font=$2 where id=$3', [theme, font, req.user.id]);
  res.json({ ok: true });
}));

app.post('/api/me/avatar', needAuth, up.single('file'), A(async (req, res) => {
  const f = req.file;
  if (!f || !/^image\/(png|jpeg|gif|webp)$/.test(f.mimetype)) throw new Bad('Choose a PNG, JPG, GIF or WebP image.');
  if (f.size > 2 * 1024 * 1024) throw new Bad('Profile pictures can be up to 2 MB.');
  await q('update users set avatar=$1, avatar_type=$2 where id=$3', [f.buffer, f.mimetype, req.user.id]);
  res.json({ ok: true });
}));

app.get('/api/users/:u/avatar', A(async (req, res) => {
  const [u] = await q('select avatar, avatar_type from users where username=$1', [req.params.u.toLowerCase()]);
  res.set('Cache-Control', 'public, max-age=60');
  if (u && u.avatar) return res.type(u.avatar_type).send(u.avatar);
  const ch = (req.params.u[0] || '?').toUpperCase().replace(/[^A-Z0-9?]/g, '?');
  res.type('image/svg+xml').send(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#000"/><text x="50" y="68" font-size="52" font-weight="700" text-anchor="middle" fill="#fff" font-family="Arial,sans-serif">${ch}</text></svg>`);
}));

app.get('/api/users/:u', A(async (req, res) => {
  const [u] = await q('select id, username, display_name, bio, role, staff_title, created_at from users where username=$1', [req.params.u.toLowerCase()]);
  if (!u) throw new Bad('No such user.', 404);
  const mine = req.user && req.user.id === u.id;
  const projects = await q(`${PSEL} where p.owner_id=$1 and (p.is_public or $2) order by p.created_at desc`, [u.id, !!mine]);
  delete u.id;
  res.json({ user: u, projects });
}));

/* ---------- Projects ---------- */
const PSEL = `select p.slug, p.title, p.description, p.is_public, p.filant_project, p.created_at, (p.image is not null) as has_image, p.image_at,
  u.username, u.display_name, u.role,
  coalesce((select array_agg(a.award order by a.given_at) from awards a where a.project_id=p.id), '{}') as awards
  from projects p join users u on u.id=p.owner_id`;

function cleanName(n) {
  const p = path.posix.normalize(String(n).replace(/\\/g, '/').replace(/\s+/g, '-')).replace(/^\/+/, '');
  if (!p || p.startsWith('..') || p.split('/').some(x => x.startsWith('.'))) throw new Bad('That file name isn’t allowed.');
  return p;
}
function unzip(buf, needIndex) {
  let files = [], total = 0, entries;
  try { entries = new AdmZip(buf).getEntries(); } catch { throw new Bad('That zip file could not be read.'); }
  for (const e of entries) {
    if (e.isDirectory) continue;
    const p = path.posix.normalize(e.entryName.replace(/\\/g, '/'));
    if (p.startsWith('..') || p.startsWith('/') || p.startsWith('__MACOSX/') || p.split('/').some(x => x.startsWith('.'))) continue;
    total += e.header.size;
    if (total > MAX_ZIP_BYTES || files.length >= MAX_FILES) throw new Bad('Site is too large (max 40 MB and 400 files).');
    files.push({ path: p, data: e.getData() });
  }
  if (needIndex) {
    if (!files.some(x => x.path === 'index.html')) {
      const roots = new Set(files.map(x => x.path.split('/')[0]));
      if (roots.size === 1 && files.every(x => x.path.includes('/'))) files = files.map(x => ({ ...x, path: x.path.split('/').slice(1).join('/') }));
    }
    if (!files.some(x => x.path === 'index.html')) throw new Bad('Your zip needs an index.html at the top level.');
  }
  return files;
}
function extract(f) {
  const ext = path.extname(f.originalname).toLowerCase();
  if (ext === '.html' || ext === '.htm') return [{ path: 'index.html', data: f.buffer }];
  if (ext !== '.zip') throw new Bad('Upload a .zip of your site or a single .html file.');
  return unzip(f.buffer, true);
}
async function saveFiles(c, id, files) {
  await c.query('delete from project_files where project_id=$1', [id]);
  for (const f of files) await c.query('insert into project_files(project_id,path,mime,data) values($1,$2,$3,$4)', [id, f.path, mimeOf(f.path), f.data]);
}
async function ownedProject(req) {
  const [p] = await q('select id, owner_id from projects where slug=$1', [req.params.slug]);
  if (!p) throw new Bad('Project not found.', 404);
  return p;
}

app.get('/api/projects', A(async (req, res) => {
  let w = 'p.is_public';
  if (req.query.filter === 'filant') w += ' and p.filant_project';
  if (req.query.filter === 'awarded') w += ' and exists(select 1 from awards a where a.project_id=p.id)';
  res.json(await q(`${PSEL} where ${w} order by p.created_at desc limit 200`));
}));

app.get('/api/projects/:slug', A(async (req, res) => {
  const [p] = await q(`${PSEL} where p.slug=$1`, [req.params.slug]);
  if (!p) throw new Bad('Project not found.', 404);
  res.json(p);
}));

app.post('/api/projects', needAuth, up.single('file'), A(async (req, res) => {
  const title = String(req.body.title || '').trim().slice(0, 60);
  if (!title) throw new Bad('Give your project a title.');
  if (!req.file) throw new Bad('Choose a .zip or .html file to upload.');
  const [{ n }] = await q('select count(*)::int n from projects where owner_id=$1', [req.user.id]);
  if (n >= MAX_PROJECTS_PER_USER) throw new Bad(`You can host up to ${MAX_PROJECTS_PER_USER} projects.`);
  const files = extract(req.file);
  const slug = (title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'site') + '-' + crypto.randomBytes(3).toString('hex');
  await tx(async c => {
    const r = await c.query('insert into projects(slug,owner_id,title,description,is_public) values($1,$2,$3,$4,$5) returning id',
      [slug, req.user.id, title, String(req.body.description || '').slice(0, 500), req.body.is_public !== 'off']);
    await saveFiles(c, r.rows[0].id, files);
  });
  res.json({ slug });
}));

app.put('/api/projects/:slug/file', needAuth, up.single('file'), A(async (req, res) => {
  const p = await ownedProject(req);
  if (p.owner_id !== req.user.id) throw new Bad('Not your project.', 403);
  if (!req.file) throw new Bad('Choose a file.');
  const files = extract(req.file);
  await tx(c => saveFiles(c, p.id, files));
  res.json({ ok: true });
}));

app.patch('/api/projects/:slug', needAuth, A(async (req, res) => {
  const p = await ownedProject(req);
  if (p.owner_id !== req.user.id) throw new Bad('Not your project.', 403);
  const b = req.body;
  if (typeof b.is_public === 'boolean') await q('update projects set is_public=$1 where id=$2', [b.is_public, p.id]);
  if (typeof b.title === 'string' && b.title.trim()) await q('update projects set title=$1 where id=$2', [b.title.trim().slice(0, 60), p.id]);
  if (typeof b.description === 'string') await q('update projects set description=$1 where id=$2', [b.description.slice(0, 500), p.id]);
  res.json({ ok: true });
}));

app.delete('/api/projects/:slug', needAuth, A(async (req, res) => {
  const p = await ownedProject(req);
  if (p.owner_id !== req.user.id && !isStaff(req.user)) throw new Bad('Not your project.', 403);
  await q('delete from projects where id=$1', [p.id]);
  res.json({ ok: true });
}));

/* ---------- Editing a project: cover image and files ---------- */
const IMG = /^image\/(png|jpeg|gif|webp)$/;
async function mine(req) {
  const p = await ownedProject(req);
  if (!req.user || p.owner_id !== req.user.id) throw new Bad('Not your project.', 403);
  return p;
}
app.get('/api/projects/:slug/image', A(async (req, res) => {
  const [p] = await q('select image, image_type from projects where slug=$1', [req.params.slug]);
  if (!p || !p.image) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=300').type(p.image_type).send(p.image);
}));
app.post('/api/projects/:slug/image', needAuth, up.single('file'), A(async (req, res) => {
  const p = await mine(req);
  if (!req.file || !IMG.test(req.file.mimetype)) throw new Bad('Choose a PNG, JPG, GIF or WebP image.');
  if (req.file.size > 3 * 1024 * 1024) throw new Bad('Project images can be up to 3 MB.');
  await q('update projects set image=$1, image_type=$2, image_at=now() where id=$3', [req.file.buffer, req.file.mimetype, p.id]);
  res.json({ ok: true });
}));
app.delete('/api/projects/:slug/image', needAuth, A(async (req, res) => {
  const p = await mine(req);
  await q('update projects set image=null, image_type=null, image_at=now() where id=$1', [p.id]);
  res.json({ ok: true });
}));
app.get('/api/projects/:slug/files', needAuth, A(async (req, res) => {
  const p = await mine(req);
  res.json(await q('select path, octet_length(data) as size from project_files where project_id=$1 order by path', [p.id]));
}));
app.post('/api/projects/:slug/files', needAuth, up.array('files', 50), A(async (req, res) => {
  const p = await mine(req);
  if (!req.files || !req.files.length) throw new Bad('Choose at least one file.');
  const add = [];
  for (const f of req.files) {
    if (/\.zip$/i.test(f.originalname)) add.push(...unzip(f.buffer, false));
    else add.push({ path: cleanName(f.originalname), data: f.buffer });
  }
  await tx(async c => {
    for (const f of add) await c.query(`insert into project_files(project_id,path,mime,data) values($1,$2,$3,$4)
      on conflict (project_id,path) do update set mime=excluded.mime, data=excluded.data`, [p.id, f.path, mimeOf(f.path), f.data]);
    const { rows: [t] } = await c.query('select count(*)::int n, coalesce(sum(octet_length(data)),0)::bigint s from project_files where project_id=$1', [p.id]);
    if (t.n > MAX_FILES || Number(t.s) > MAX_ZIP_BYTES) throw new Bad('That would make the site too large (max 40 MB and 400 files).');
  });
  res.json({ added: add.length });
}));
app.delete('/api/projects/:slug/files', needAuth, A(async (req, res) => {
  const p = await mine(req);
  const fp = String(req.query.path || '');
  if (fp === 'index.html') throw new Bad('index.html is your home page. Upload a new index.html to replace it instead.');
  await q('delete from project_files where project_id=$1 and path=$2', [p.id, fp]);
  res.json({ ok: true });
}));

/* ---------- Forums ---------- */
app.get('/api/threads', A(async (req, res) => res.json(await q(`
  select t.id, t.title, t.created_at, u.username, u.display_name, u.role,
    (select count(*)::int from replies r where r.thread_id=t.id) as replies
  from threads t join users u on u.id=t.user_id order by t.created_at desc limit 100`))));

app.get('/api/threads/:id', A(async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  const [thread] = await q(`select t.id, t.title, t.body, t.created_at, u.username, u.display_name, u.role
    from threads t join users u on u.id=t.user_id where t.id=$1`, [id]);
  if (!thread) throw new Bad('Thread not found.', 404);
  const replies = await q(`select r.id, r.body, r.created_at, u.username, u.display_name, u.role
    from replies r join users u on u.id=r.user_id where r.thread_id=$1 order by r.created_at`, [id]);
  res.json({ thread, replies });
}));

app.post('/api/threads', needAuth, A(async (req, res) => {
  const title = String(req.body.title || '').trim().slice(0, 120), body = String(req.body.body || '').trim().slice(0, 5000);
  if (!title || !body) throw new Bad('Add a title and a message.');
  const [t] = await q('insert into threads(user_id,title,body) values($1,$2,$3) returning id', [req.user.id, title, body]);
  res.json({ id: t.id });
}));

app.post('/api/threads/:id/replies', needAuth, A(async (req, res) => {
  const body = String(req.body.body || '').trim().slice(0, 5000);
  if (!body) throw new Bad('Write a reply first.');
  const [t] = await q('select id from threads where id=$1', [parseInt(req.params.id, 10) || 0]);
  if (!t) throw new Bad('Thread not found.', 404);
  await q('insert into replies(thread_id,user_id,body) values($1,$2,$3)', [t.id, req.user.id, body]);
  res.json({ ok: true });
}));

app.delete('/api/threads/:id', needAuth, A(async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  const [t] = await q('select user_id from threads where id=$1', [id]);
  if (!t) throw new Bad('Thread not found.', 404);
  if (t.user_id !== req.user.id && !isStaff(req.user)) throw new Bad('Not your thread.', 403);
  await q('delete from threads where id=$1', [id]);
  res.json({ ok: true });
}));

app.delete('/api/replies/:id', needAuth, A(async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  const [r] = await q('select user_id from replies where id=$1', [id]);
  if (!r) throw new Bad('Reply not found.', 404);
  if (r.user_id !== req.user.id && !isStaff(req.user)) throw new Bad('Not your reply.', 403);
  await q('delete from replies where id=$1', [id]);
  res.json({ ok: true });
}));

/* ---------- Staff tab ---------- */
app.get('/api/staff', needStaff, A(async (req, res) => res.json({
  staff: await q(`select username, display_name, role, staff_title from users where role in ('staff','head') order by role desc, created_at`),
  users: await q(`select username, display_name, role from users order by created_at desc limit 200`),
})));

app.post('/api/staff/promote', needHead, A(async (req, res) => {
  const u = String(req.body.username || '').trim().toLowerCase();
  const title = String(req.body.title || '').trim().slice(0, 40) || 'Staff';
  const r = await q(`update users set role='staff', staff_title=$1 where username=$2 and role<>'head' returning id`, [title, u]);
  if (!r.length) throw new Bad('No account with that username.');
  res.json({ ok: true });
}));

app.post('/api/staff/demote', needHead, A(async (req, res) => {
  await q(`update users set role='user', staff_title=null where username=$1 and role='staff'`, [String(req.body.username || '').toLowerCase()]);
  res.json({ ok: true });
}));

app.post('/api/projects/:slug/rate', needStaff, A(async (req, res) => {
  const r = await q('update projects set filant_project=$1 where slug=$2 returning id', [!!req.body.on, req.params.slug]);
  if (!r.length) throw new Bad('Project not found.', 404);
  res.json({ ok: true });
}));

app.post('/api/projects/:slug/awards', needStaff, A(async (req, res) => {
  const award = String(req.body.award || '');
  if (!AWARDS.includes(award)) throw new Bad('Unknown award.');
  const [p] = await q('select id from projects where slug=$1', [req.params.slug]);
  if (!p) throw new Bad('Project not found.', 404);
  if (req.body.on) await q('insert into awards(project_id,award) values($1,$2) on conflict do nothing', [p.id, award]);
  else await q('delete from awards where project_id=$1 and award=$2', [p.id, award]);
  res.json({ ok: true });
}));

/* ---------- Static site + errors ---------- */
app.use(express.static(path.join(__dirname, 'public')));
app.use((e, req, res, next) => res.status(400).json({ error: e.code === 'LIMIT_FILE_SIZE' ? 'File too large (max 25 MB).' : 'Bad request.' }));

const PORT = process.env.PORT || 3000;
init().then(() => app.listen(PORT, () => console.log(`Filant Studios running on port ${PORT}`)))
  .catch(e => { console.error('Database error:', e.message); process.exit(1); });
