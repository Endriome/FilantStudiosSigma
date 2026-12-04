const app = document.getElementById('app'), nav = document.getElementById('nav');
let me = null, AWARDS = [], avT = Date.now();
let prefs = { theme: 'light', font: 'classic' };
try { Object.assign(prefs, JSON.parse(localStorage.getItem('fs_prefs') || '{}')); } catch {}
function applyPrefs() {
  const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.font = prefs.font;
  try { localStorage.setItem('fs_prefs', JSON.stringify(prefs)); } catch {}
  if (typeof setActiveNav === 'function') requestAnimationFrame(setActiveNav);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => prefs.theme === 'system' && applyPrefs());
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = d => new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const isStaff = () => me && (me.role === 'staff' || me.role === 'head');

async function api(url, opt = {}) {
  const o = { credentials: 'same-origin', method: opt.method, body: opt.body };
  if (opt.json) { o.method = o.method || 'POST'; o.headers = { 'Content-Type': 'application/json' }; o.body = JSON.stringify(opt.json); }
  const r = await fetch(url, o);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong.');
  return d;
}
let toastT;
function toast(msg) {
  const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3200);
}

/* ---------- Pieces ---------- */
const av = (u, cls = '') => `<img class="av ${cls}" src="/api/users/${encodeURIComponent(u)}/avatar?t=${avT}" alt="">`;
const roleBadge = (role, title) => role === 'head' ? '<span class="badge solid">Head of Staff</span>'
  : role === 'staff' ? `<span class="badge solid">${esc(title || 'Staff')}</span>` : '';
const badges = p => (p.filant_project ? '<span class="badge solid">Filant Project</span>' : '') + p.awards.map(a => `<span class="badge">${esc(a)}</span>`).join('');
const thumb = p => `<a class="thumb" href="#/p/${esc(p.slug)}" tabindex="-1" aria-hidden="true">${p.has_image
  ? `<img loading="lazy" src="/api/projects/${esc(p.slug)}/image?t=${new Date(p.image_at).getTime()}" alt="">`
  : `<b>${esc(p.title.slice(0, 1).toUpperCase())}</b>`}</a>`;
const card = p => `<article class="card">${thumb(p)}<div class="body">
  <div>${badges(p)}</div>
  <h3><a href="#/p/${esc(p.slug)}">${esc(p.title)}</a></h3>
  <p>${esc(p.description.slice(0, 140))}</p>
  <div class="by">${av(p.username)}<a href="#/u/${esc(p.username)}">${esc(p.display_name)}</a>${roleBadge(p.role)}</div>
  <div class="row"><a class="btn sm" href="/p/${esc(p.slug)}/" target="_blank" rel="noopener">Open site</a>
  ${me && me.username === p.username ? `<a class="btn sm ghost" href="#/edit/${esc(p.slug)}">Edit</a>` : ''}
  ${p.is_public ? '' : '<span class="badge">Unlisted</span>'}</div></div></article>`;
const section = (t, l) => l.length ? `<h2>${t}</h2><div class="grid">${l.map(card).join('')}</div>` : '';
const staffCtl = p => `<div class="staffbox"><h3>Staff review</h3>
  <button class="btn sm ${p.filant_project ? '' : 'ghost'}" data-act="filant" data-slug="${esc(p.slug)}" data-on="${!p.filant_project}">${p.filant_project ? 'Filant Project (remove)' : 'Rate as Filant Project'}</button>
  ${AWARDS.map(a => { const on = p.awards.includes(a); return `<button class="btn sm ${on ? '' : 'ghost'}" data-act="award" data-slug="${esc(p.slug)}" data-award="${esc(a)}" data-on="${!on}">${on ? 'Remove: ' : 'Give: '}${esc(a)}</button>`; }).join('')}</div>`;

function renderNav() {
  nav.innerHTML = `<a class="logo" href="#/">Filant Studios</a>
    <div class="links"><i class="ind"></i><a data-nav="gallery" href="#/gallery">Gallery</a><a data-nav="forums" href="#/forums">Forums</a><a data-nav="upload" href="#/upload">Upload</a><a data-nav="settings" href="#/settings">Settings</a>${isStaff() ? '<a data-nav="staff" href="#/staff">Staff</a>' : ''}</div>
    <div class="acct">${me ? `${av(me.username)}<a href="#/u/${esc(me.username)}">${esc(me.display_name)}</a><button class="link" data-act="logout">Log out</button>`
      : '<a href="#/login">Log in</a><a class="btn sm" href="#/register">Create account</a>'}</div>`;
  setActiveNav();
}
async function loadMe() { const d = await api('/api/me'); me = d.user; AWARDS = d.awards;
  if (me && me.theme) prefs.theme = me.theme;
  if (me && me.font) prefs.font = me.font;
  applyPrefs(); renderNav(); }

/* ---------- Router ---------- */
const routes = [];
const route = (re, fn) => routes.push([re, fn]);
const bar = document.getElementById('bar');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let lastHash = null, chain = Promise.resolve(), pending = 0;
function setActiveNav() {
  const seg = location.hash.slice(2).split('/')[0];
  const key = { gallery: 'gallery', browse: 'gallery', p: 'gallery', edit: 'gallery', forums: 'forums', upload: 'upload', settings: 'settings', staff: 'staff' }[seg];
  let on = null;
  nav.querySelectorAll('.links a').forEach(a => { const is = a.dataset.nav === key; a.classList.toggle('active', is); if (is) on = a; });
  const ind = nav.querySelector('.ind');
  if (!ind) return;
  if (on) { ind.style.width = on.offsetWidth + 'px'; ind.style.transform = `translateX(${on.offsetLeft}px)`; ind.style.opacity = 1; }
  else ind.style.opacity = 0;
}
function stagger() {
  app.querySelectorAll('.grid>*, .list>*').forEach((el, i) => el.style.setProperty('--i', Math.min(i, 10)));
  app.classList.remove('in'); void app.offsetWidth; app.classList.add('in');
}
async function doRender() {
  const h = location.hash.slice(1) || '/';
  const changed = h !== lastHash; lastHash = h;
  setActiveNav();
  if (changed && !reduce && app.childElementCount) { app.classList.add('leaving'); await sleep(160); }
  bar.className = 'busy';
  let hit = false;
  for (const [re, fn] of routes) {
    const m = h.match(re);
    if (m) { hit = true; try { await fn(...m.slice(1).map(decodeURIComponent)); } catch (e) { app.innerHTML = `<p class="err">${esc(e.message)}</p>`; } break; }
  }
  if (!hit) app.innerHTML = '<h1>Page not found</h1><p><a href="#/">Go home</a></p>';
  bar.className = 'done';
  app.classList.remove('leaving');
  if (changed) { scrollTo(0, 0); stagger(); }
}
function render() { pending++; chain = chain.then(() => (--pending > 0 ? null : doRender())); return chain; }
addEventListener('hashchange', render);
addEventListener('resize', setActiveNav);
if (document.fonts) document.fonts.ready.then(setActiveNav);

/* ---------- Pages ---------- */
route(/^\/$/, async () => {
  const [aw, fp, all] = await Promise.all([api('/api/projects?filter=awarded'), api('/api/projects?filter=filant'), api('/api/projects')]);
  app.innerHTML = `<section class="hero"><h1>Upload it.<br>Get a link.</h1>
    <p>Drop in a .zip or .html file and Filant hosts it on its own address, free.</p>
    <a class="btn" href="#/upload">Host a site</a><a class="btn ghost" href="#/gallery">See what's live</a></section>
    ${section('Award winners', aw)}${section('Filant Projects', fp)}${section('Newest sites', all.slice(0, 6))}
    ${all.length ? '' : '<p class="muted">No sites yet. Yours could be the first.</p>'}`;
});

route(/^\/(?:gallery|browse)$/, async () => {
  const all = await api('/api/projects');
  const mine = me ? (await api('/api/users/' + encodeURIComponent(me.username))).projects : [];
  const tabs = [['all', 'All'], ['filant', 'Filant Projects'], ['awarded', 'Award winners'], ...(me ? [['mine', 'My projects']] : [])];
  app.innerHTML = `<h1>Gallery</h1>
    <div class="row" style="margin-bottom:18px"><input id="search" placeholder="Search by title or creator" aria-label="Search sites"></div>
    <div class="tabs">${tabs.map(([k, l], i) => `<button class="btn sm ${i ? 'ghost' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
    <div class="grid" id="grid"></div>`;
  let f = 'all';
  const grid = document.getElementById('grid');
  const draw = () => {
    const t = document.getElementById('search').value.toLowerCase();
    const l = (f === 'mine' ? mine : all).filter(p => (f !== 'filant' || p.filant_project) && (f !== 'awarded' || p.awards.length)
      && (p.title + ' ' + p.display_name + ' ' + p.username).toLowerCase().includes(t));
    grid.innerHTML = l.map(card).join('') || (f === 'mine' ? '<p class="muted">You haven’t uploaded anything yet. <a href="#/upload">Host your first site</a>.</p>' : '<p class="muted">Nothing matches yet.</p>');
    grid.querySelectorAll(':scope>*').forEach((el, i) => el.style.setProperty('--i', Math.min(i, 10)));
  };
  document.getElementById('search').oninput = draw;
  app.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
    f = b.dataset.f; app.querySelectorAll('[data-f]').forEach(x => x.classList.toggle('ghost', x !== b)); draw();
  });
  draw();
});

route(/^\/p\/([^/]+)$/, async slug => {
  const p = await api('/api/projects/' + encodeURIComponent(slug));
  const own = me && me.username === p.username;
  app.innerHTML = `${p.has_image ? `<img class="cover wide" src="/api/projects/${esc(p.slug)}/image?t=${new Date(p.image_at).getTime()}" alt="">` : ''}<div>${badges(p)}</div><h1>${esc(p.title)}</h1>
    <p>${esc(p.description)}</p>
    <div class="by" style="margin-bottom:18px">${av(p.username)}<a href="#/u/${esc(p.username)}">${esc(p.display_name)}</a>${roleBadge(p.role)}<span class="muted">${fmt(p.created_at)}</span></div>
    <p><a class="btn" href="/p/${esc(p.slug)}/" target="_blank" rel="noopener">Open full site</a>
    <button class="btn ghost" data-act="copy" data-link="${location.origin}/p/${esc(p.slug)}/">Copy link</button></p>
    ${isStaff() ? staffCtl(p) : ''}
    <iframe class="frame" title="${esc(p.title)}" src="/p/${esc(p.slug)}/" sandbox="allow-scripts allow-forms allow-popups allow-modals"></iframe>
    ${own || isStaff() ? `<div class="staffbox"><h3>Manage</h3>
      ${own ? `<button class="btn sm ghost" data-act="toggle-public" data-slug="${esc(p.slug)}" data-on="${!p.is_public}">${p.is_public ? 'Make unlisted' : 'List publicly'}</button>
      <a class="btn sm" href="#/edit/${esc(p.slug)}">Edit project</a>` : ''}
      <button class="btn sm ghost" data-act="del-project" data-slug="${esc(p.slug)}">Delete project</button></div>` : ''}`;
});

route(/^\/u\/([^/]+)$/, async name => {
  const { user: u, projects } = await api('/api/users/' + encodeURIComponent(name));
  app.innerHTML = `<div class="row" style="align-items:flex-start;gap:20px;margin-bottom:30px">${av(u.username, 'lg')}
    <div><h1 style="margin-bottom:.1em">${esc(u.display_name)}</h1>
    <div class="muted">@${esc(u.username)} · joined ${fmt(u.created_at)}</div>
    <div>${roleBadge(u.role, u.staff_title)}</div><p>${esc(u.bio) || '<span class="muted">No bio yet.</span>'}</p></div></div>
    ${projects.length ? section('Projects', projects) : '<p class="muted">No projects yet.</p>'}`;
});

const authForm = (kind) => `<h1>${kind === 'login' ? 'Log in' : 'Create your account'}</h1>
  <form class="stack" data-form="${kind}">
    <label>Username<input name="username" autocomplete="username" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_]+"></label>
    ${kind === 'register' ? '<label>Display name<input name="display_name" maxlength="40"></label>' : ''}
    <label>Password<input type="password" name="password" autocomplete="${kind === 'login' ? 'current-password' : 'new-password'}" required minlength="8"></label>
    ${kind === 'register' ? '<label>Staff code (only for reserved handles)<input name="staff_code" autocomplete="off"></label>' : ''}
    <button class="btn">${kind === 'login' ? 'Log in' : 'Create account'}</button>
  </form>
  <p>${kind === 'login' ? 'New here? <a href="#/register">Create an account</a>.' : 'Already have one? <a href="#/login">Log in</a>.'}</p>`;
route(/^\/login$/, async () => { app.innerHTML = authForm('login'); });
route(/^\/register$/, async () => { app.innerHTML = authForm('register'); });

route(/^\/settings$/, async () => {
  const sel = (k, opts) => `<select data-pref="${k}">${opts.map(([v, l]) => `<option value="${v}"${v === prefs[k] ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  app.innerHTML = `<h1>Settings</h1><h2>Appearance</h2>
    <div style="display:grid;gap:14px;max-width:520px">
      <label>Theme${sel('theme', [['light', 'Light'], ['dark', 'Dark'], ['system', 'Match my device']])}</label>
      <label>Font${sel('font', [['classic', 'Classic (sans headings, serif text)'], ['sans', 'Sans'], ['serif', 'Serif'], ['mono', 'Mono']])}</label>
      <p class="muted">${me ? 'Saved to your account, so it follows you to every device.' : 'Saved on this device. Log in to keep it on all your devices.'}</p>
    </div>
    ${me ? `<h2 style="margin-top:36px">Profile</h2>
    <form class="stack" data-form="avatar"><div class="row">${av(me.username, 'lg')}<label>Profile picture (PNG, JPG, GIF, WebP, up to 2 MB)<input type="file" name="file" accept="image/png,image/jpeg,image/gif,image/webp" required></label></div><button class="btn">Save picture</button></form>
    <hr style="margin:28px 0;border:0;border-top:1px solid var(--line)">
    <form class="stack" data-form="settings">
      <label>Display name<input name="display_name" maxlength="40" required value="${esc(me.display_name)}"></label>
      <label>Bio<textarea name="bio" maxlength="300">${esc(me.bio)}</textarea></label>
      <button class="btn">Save profile</button></form>` : ''}`;
});

route(/^\/upload$/, async () => {
  if (!me) { app.innerHTML = '<h1>Host a site</h1><p><a href="#/login">Log in</a> or <a href="#/register">create an account</a> to upload.</p>'; return; }
  app.innerHTML = `<h1>Host a site</h1>
    <p class="muted">Upload a .zip with an index.html at the top, or a single .html file. Up to 25 MB.</p>
    <form class="stack" data-form="upload">
      <label>Project title<input name="title" maxlength="60" required></label>
      <label>Description<textarea name="description" maxlength="500"></textarea></label>
      <label>File<input type="file" name="file" accept=".zip,.html,.htm" required></label>
      <button class="btn">Upload and publish</button></form>`;
});

route(/^\/forums$/, async () => {
  const t = await api('/api/threads');
  app.innerHTML = `<h1>Forums</h1>
    ${me ? `<form class="stack" data-form="thread" style="margin-bottom:30px"><h3>Start a thread</h3>
      <label>Title<input name="title" maxlength="120" required></label>
      <label>Message<textarea name="body" maxlength="5000" required></textarea></label><button class="btn">Post thread</button></form>`
      : '<p><a href="#/login">Log in</a> to post. Anyone can read.</p>'}
    <div class="list">${t.map(x => `<a href="#/forums/${x.id}"><h3 style="margin:0">${esc(x.title)}</h3>
      <span class="muted">${esc(x.display_name)} · ${fmt(x.created_at)} · ${x.replies} ${x.replies === 1 ? 'reply' : 'replies'}</span></a>`).join('') || '<p class="muted">No threads yet. Start the first one.</p>'}</div>`;
});

route(/^\/forums\/(\d+)$/, async id => {
  const { thread: t, replies } = await api('/api/threads/' + id);
  const post = (x, kind) => `<div class="post"><div class="by" style="margin-bottom:8px">${av(x.username)}<a href="#/u/${esc(x.username)}">${esc(x.display_name)}</a>${roleBadge(x.role)}<span class="muted">${fmt(x.created_at)}</span></div>${esc(x.body)}
    ${me && (me.username === x.username || isStaff()) ? `<div><button class="btn sm ghost" data-act="del-${kind}" data-id="${x.id}">Delete</button></div>` : ''}</div>`;
  app.innerHTML = `<p><a href="#/forums">Back to forums</a></p><h1>${esc(t.title)}</h1>${post(t, 'thread')}
    <h2>${replies.length} ${replies.length === 1 ? 'reply' : 'replies'}</h2>${replies.map(r => post(r, 'reply')).join('')}
    ${me ? `<form class="stack" data-form="reply" data-id="${t.id}"><label>Your reply<textarea name="body" maxlength="5000" required></textarea></label><button class="btn">Post reply</button></form>`
      : '<p><a href="#/login">Log in</a> to reply.</p>'}`;
});

route(/^\/staff$/, async () => {
  if (!isStaff()) { app.innerHTML = '<p class="err">The Staff tab is for staff only.</p>'; return; }
  const [s, all] = await Promise.all([api('/api/staff'), api('/api/projects')]);
  const head = me.role === 'head';
  app.innerHTML = `<h1>Staff</h1>
    <h2>Team</h2><table><tr><th>Account</th><th>Role</th>${head ? '<th></th>' : ''}</tr>
    ${s.staff.map(x => `<tr><td><a href="#/u/${esc(x.username)}">${esc(x.display_name)}</a> (@${esc(x.username)})</td><td>${x.role === 'head' ? 'Head of Staff' : esc(x.staff_title || 'Staff')}</td>
      ${head ? `<td>${x.role === 'staff' ? `<button class="btn sm ghost" data-act="demote" data-user="${esc(x.username)}">Remove from staff</button>` : ''}</td>` : ''}</tr>`).join('')}</table>
    ${head ? `<h2 style="margin-top:36px">Promote an account</h2>
      <form class="row" data-form="promote"><input name="username" list="users" placeholder="username" required aria-label="Username">
      <datalist id="users">${s.users.filter(u => u.role === 'user').map(u => `<option value="${esc(u.username)}">`).join('')}</datalist>
      <input name="title" placeholder="Title, e.g. Moderator" maxlength="40" aria-label="Staff title"><button class="btn">Promote</button></form>` : ''}
    <h2 style="margin-top:36px">Review public projects</h2>
    ${all.map(p => `<div class="post" style="white-space:normal"><h3><a href="#/p/${esc(p.slug)}">${esc(p.title)}</a> <span class="muted">by ${esc(p.display_name)}</span></h3>${badges(p)}${staffCtl(p)}</div>`).join('') || '<p class="muted">No public projects to review yet.</p>'}`;
});

route(/^\/edit\/([^/]+)$/, async slug => {
  if (!me) { location.hash = '#/login'; return; }
  const p = await api('/api/projects/' + encodeURIComponent(slug));
  if (p.username !== me.username) throw new Error('You can only edit your own projects.');
  const files = await api(`/api/projects/${encodeURIComponent(slug)}/files`);
  const kb = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  const s = esc(slug);
  app.innerHTML = `<p><a href="#/gallery">Back to gallery</a></p><h1>Edit project</h1>
    <section class="panel"><h2>Details</h2>
      <form class="stack" data-form="editproject" data-slug="${s}">
        <label>Project name<input name="title" maxlength="60" required value="${esc(p.title)}"></label>
        <label>Description<textarea name="description" maxlength="500">${esc(p.description)}</textarea></label>
        <label class="check"><input type="checkbox" name="is_public" ${p.is_public ? 'checked' : ''}> Show in the public gallery</label>
        <p class="muted">Renaming keeps your site’s link the same.</p>
        <button class="btn">Save details</button></form></section>
    <section class="panel"><h2>Cover image <span class="muted">(optional)</span></h2>
      ${p.has_image ? `<img class="cover" src="/api/projects/${s}/image?t=${new Date(p.image_at).getTime()}" alt="">` : '<p class="muted">No cover image yet. Gallery cards show the first letter of your project name instead.</p>'}
      <form class="stack" data-form="cover" data-slug="${s}" style="margin-top:14px"><input type="file" name="file" accept="image/png,image/jpeg,image/gif,image/webp" required>
        <div class="row"><button class="btn sm">${p.has_image ? 'Replace image' : 'Upload image'}</button>
        ${p.has_image ? `<button type="button" class="btn sm ghost" data-act="rm-cover" data-slug="${s}">Remove image</button>` : ''}</div></form></section>
    <section class="panel"><h2>Files</h2>
      <div class="files">${files.map(f => `<div class="file"><span class="fname">${esc(f.path)}</span><span class="muted">${kb(f.size)}</span>
        ${f.path === 'index.html' ? '<span class="badge">Home page</span>' : `<button class="btn sm ghost" data-act="del-file" data-slug="${s}" data-path="${esc(f.path)}">Remove</button>`}</div>`).join('')}</div>
      <form class="stack" data-form="addfiles" data-slug="${s}" style="margin-top:16px"><label>Add or replace files<input type="file" name="files" multiple required></label>
        <p class="muted">A file with the same name replaces the old one. A .zip is unpacked into the project.</p><button class="btn sm">Upload files</button></form></section>
    <p><a class="btn ghost" href="#/p/${s}">View project</a> <a class="btn ghost" href="/p/${s}/" target="_blank" rel="noopener">Open live site</a></p>`;
});

/* ---------- Actions ---------- */
const forms = {
  async login(f, fd) { await api('/api/login', { json: Object.fromEntries(fd) }); await loadMe(); location.hash = '#/'; },
  async register(f, fd) { await api('/api/register', { json: Object.fromEntries(fd) }); await loadMe(); location.hash = '#/'; },
  async settings(f, fd) { await api('/api/me', { method: 'PATCH', json: Object.fromEntries(fd) }); await loadMe(); toast('Profile saved.'); },
  async avatar(f, fd) { await api('/api/me/avatar', { method: 'POST', body: fd }); avT = Date.now(); renderNav(); toast('Picture saved.'); render(); },
  async upload(f, fd) { const r = await api('/api/projects', { method: 'POST', body: fd }); toast('Published.'); location.hash = '#/p/' + r.slug; },
  async replace(f, fd) { await api(`/api/projects/${f.dataset.slug}/file`, { method: 'PUT', body: fd }); toast('Files replaced.'); render(); },
  async thread(f, fd) { const r = await api('/api/threads', { json: Object.fromEntries(fd) }); location.hash = '#/forums/' + r.id; },
  async reply(f, fd) { await api(`/api/threads/${f.dataset.id}/replies`, { json: Object.fromEntries(fd) }); render(); },
  async editproject(f, fd) { await api('/api/projects/' + f.dataset.slug, { method: 'PATCH', json: { title: fd.get('title'), description: fd.get('description'), is_public: fd.has('is_public') } }); toast('Details saved.'); render(); },
  async cover(f, fd) { await api(`/api/projects/${f.dataset.slug}/image`, { method: 'POST', body: fd }); toast('Image saved.'); render(); },
  async addfiles(f, fd) { const r = await api(`/api/projects/${f.dataset.slug}/files`, { method: 'POST', body: fd }); toast(`${r.added} file${r.added === 1 ? '' : 's'} added.`); render(); },
  async promote(f, fd) { await api('/api/staff/promote', { json: Object.fromEntries(fd) }); toast('Promoted.'); render(); },
};
document.addEventListener('submit', async e => {
  const f = e.target, name = f.dataset.form;
  if (!name) return;
  e.preventDefault();
  const btn = f.querySelector('button'); if (btn) btn.disabled = true;
  try { await forms[name](f, new FormData(f)); } catch (err) { toast(err.message); }
  if (btn) btn.disabled = false;
});

const acts = {
  async logout() { await api('/api/logout', { method: 'POST' }); me = null; renderNav(); location.hash = '#/'; render(); },
  async copy(d) { await navigator.clipboard.writeText(d.link); toast('Link copied.'); },
  async 'toggle-public'(d) { await api('/api/projects/' + d.slug, { method: 'PATCH', json: { is_public: d.on === 'true' } }); render(); },
  async 'del-project'(d) { if (confirm('Delete this project for good?')) { await api('/api/projects/' + d.slug, { method: 'DELETE' }); toast('Project deleted.'); location.hash = '#/gallery'; } },
  async filant(d) { await api(`/api/projects/${d.slug}/rate`, { json: { on: d.on === 'true' } }); render(); },
  async award(d) { await api(`/api/projects/${d.slug}/awards`, { json: { award: d.award, on: d.on === 'true' } }); render(); },
  async demote(d) { if (confirm('Remove this account from staff?')) { await api('/api/staff/demote', { json: { username: d.user } }); render(); } },
  async 'del-file'(d) { if (confirm(`Remove ${d.path} from this project?`)) { await api(`/api/projects/${d.slug}/files?path=${encodeURIComponent(d.path)}`, { method: 'DELETE' }); toast('File removed.'); render(); } },
  async 'rm-cover'(d) { await api(`/api/projects/${d.slug}/image`, { method: 'DELETE' }); toast('Image removed.'); render(); },
  async 'del-thread'(d) { if (confirm('Delete this thread?')) { await api('/api/threads/' + d.id, { method: 'DELETE' }); location.hash = '#/forums'; } },
  async 'del-reply'(d) { if (confirm('Delete this reply?')) { await api('/api/replies/' + d.id, { method: 'DELETE' }); render(); } },
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b || !acts[b.dataset.act]) return;
  try { await acts[b.dataset.act](b.dataset); } catch (err) { toast(err.message); }
});

document.addEventListener('change', async e => {
  const k = e.target.dataset && e.target.dataset.pref;
  if (!k) return;
  prefs[k] = e.target.value; applyPrefs();
  if (me) { try { await api('/api/me/prefs', { method: 'PATCH', json: { theme: prefs.theme, font: prefs.font } }); } catch (err) { toast(err.message); } }
});

loadMe().then(render);
