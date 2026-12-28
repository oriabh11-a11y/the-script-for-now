{
const $ = (s) => document.querySelector(s);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('sfn.' + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem('sfn.' + k) : localStorage.setItem('sfn.' + k, JSON.stringify(v)); } catch { /* private window */ } },
};
/** Builds elements. Script text, ideas and names only ever go in as text, never as markup. */
const el = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in node && k !== 'style' ? node[k] = v : node.setAttribute(k, v);
  node.append(...kids.filter((k) => k != null && k !== false));
  return node;
};

// The site finds its own repository from its address: owner.github.io/repository/
const REPO = location.hostname.endsWith('.github.io')
  ? { owner: location.hostname.split('.')[0], name: location.pathname.split('/')[1] }
  : { owner: 'oriabh11-a11y', name: 'the-script-for-now' };
const GITHUB = `https://github.com/${REPO.owner}/${REPO.name}`;

const FULL = { en: 'English', he: 'עברית', ar: 'العربية' };
const RTL = ['he', 'ar', 'fa', 'fa-AF', 'ur', 'ps', 'sd', 'ug', 'yi', 'dv', 'ckb', 'bal', 'ms-Arab', 'pa-Arab', 'bm-Nkoo'];
const COLOURS = { Deadpool: '#ff4b59', 'Blind Al': '#8db6f0', Wolverine: '#f4c734', 'TVA Shadow Protocol': '#ff8d36' };
const SPARE = ['#7fd6a4', '#d9a2ff', '#6fdbe0', '#ffa7c4', '#c9d65a'];

let lang = store.get('lang', null);
if (!lang) {
  const first = (navigator.language || 'en').toLowerCase();
  lang = first.startsWith('he') || first.startsWith('iw') ? 'he' : first.startsWith('ar') ? 'ar' : 'en';
}
const auto = !(lang in FULL);          // Google translates the English page
const words = TEXT[auto ? 'en' : lang];
const t = (key, vars = {}) => words[key].replace(/\{(\w+)\}/g, (_, k) => vars[k]);

let data, lock, key;                   // script, its locked envelope, the key that opens it
let role = store.get('role', ''), query = '', cues = store.get('cues', true);
let done = new Set(store.get('done', []));
let ideas = null, ideaLine = null, boothAt = 0;
let admin = false, draft = null, undo = [], editing = null;

const items = () => (admin && draft ? draft.items : data.items);
const lines = () => items().filter((i) => i.t === 'line');
const roles = () => [...new Set(lines().map((i) => i.s))];
const mine = () => lines().filter((i) => !role || i.s === role);
const numberOf = (id) => lines().findIndex((i) => i.id === id) + 1;
const say = (field) => (field && ((!auto && field[lang]) || field.en || field.he || field.ar)) || '';
const nameOf = (who) => (!auto && data.names?.[who]?.[lang]) || who;
const colour = (who) => COLOURS[who] || SPARE[roles().filter((r) => !COLOURS[r]).indexOf(who) % SPARE.length] || SPARE[0];
const toast = (text) => { $('#toast').textContent = text; clearTimeout(toast.id); toast.id = setTimeout(() => { $('#toast').textContent = ''; }, 3500); };

// --- Locking --------------------------------------------------------------------------------
const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const base64 = (buf) => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s); };
const clean = (code) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');
const secret = (text) => crypto.subtle.importKey('raw', new TextEncoder().encode(text), 'PBKDF2', false, ['deriveBits', 'deriveKey']);

async function unlock(code) {
  const made = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(lock.salt), iterations: lock.iterations },
    await secret(clean(code)), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(lock.iv) }, made, bytes(lock.data));
  data = JSON.parse(new TextDecoder().decode(plain));
  key = made;
  store.set('invite', clean(code));
}
async function lockUp(content) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(content)));
  return JSON.stringify({ v: 1, iterations: lock.iterations, salt: lock.salt, iv: base64(iv), data: base64(sealed) });
}
async function isAdmin(code) {
  const { salt, rounds, hash } = data.admin;
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salt), iterations: rounds }, await secret(code), 256);
  return base64(bits) === hash;
}

// --- Drawing --------------------------------------------------------------------------------
function wording() {
  const rtl = RTL.includes(lang);
  document.documentElement.lang = auto ? 'en' : lang;
  document.documentElement.dir = rtl ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-t]').forEach((n) => { n.textContent = t(n.dataset.t); });
  document.querySelectorAll('[data-tp]').forEach((n) => { n.placeholder = t(n.dataset.tp); });
  document.querySelectorAll('[data-ta]').forEach((n) => n.setAttribute('aria-label', t(n.dataset.ta)));
}
function lit(text) {
  if (!query || !text) return [text];
  const out = [], low = text.toLowerCase();
  let at = 0, hit;
  while ((hit = low.indexOf(query, at)) >= 0) { out.push(text.slice(at, hit), el('mark', {}, text.slice(hit, hit + query.length))); at = hit + query.length; }
  return [...out, text.slice(at)];
}
const tag = (who) => el('span', { className: 'who' + (auto ? ' notranslate' : '') }, nameOf(who));
function spoken(item) {
  const text = say(item.x), tone = say(item.p), parts = [];
  if (tone) parts.push(el('p', { className: 'tone' }, ...lit(tone)));
  parts.push(text ? el('p', { className: 'say' }, ...lit(text)) : el('p', { className: 'say none' }, t('reaction')));
  if (text && !auto && !item.x[lang]) parts.push(el('span', { className: 'miss' }, t('untranslated')));
  else if (text && lang !== 'en' && item.x.en) parts.push(el('p', { className: 'orig notranslate', lang: 'en', dir: 'ltr' }, item.x.en));
  return parts;
}
function cueFor(item) {
  const all = items(), at = all.indexOf(item);
  for (let k = at - 1; k >= 0; k--) {
    const before = all[k], text = say(before.x) || say(before.p);
    if (before.t === 'line' && before.s === item.s && role) return null;  // Same voice carries straight on.
    if (text) return el('p', { className: 'cue' }, el('b', {}, t('cue') + ': '), before.t === 'line' ? nameOf(before.s) + ': ' : '', text.length > 170 ? '… ' + text.slice(-160) : text);
  }
  return null;
}
function tuning(item) {
  if (!admin) return null;
  const act = (label, run) => el('button', { type: 'button', onclick: run }, t(label));
  return el('div', { className: 'tune' }, act('edit', () => openEditor(item)), act('addBelow', () => openEditor(null, item)),
    act('up', () => move(item, -1)), act('down', () => move(item, 1)), act('remove', () => change((list) => list.splice(list.findIndex((i) => i.id === item.id), 1))));
}
function row(item) {
  if (item.t !== 'line') {
    return el('section', { className: 'scene' + (item.t === 'song' ? ' song' : ''), id: item.id }, item.t === 'song' && el('small', {}, t('song')), ...lit(say(item.x)), tuning(item));
  }
  const is = done.has(item.id), count = (ideas || []).filter((i) => i.line === item.id).length;
  const node = el('article', { className: 'line' + (is ? ' done' : ''), id: item.id, style: '--c:' + colour(item.s) },
    role && cues && cueFor(item),
    el('div', { className: 'num notranslate' }, String(numberOf(item.id))),
    el('div', {}, tag(item.s), ...spoken(item)),
    el('div', { className: 'acts' },
      el('button', { type: 'button', className: 'rec', 'aria-pressed': String(is), onclick: () => { mark(item.id, !done.has(item.id)); draw(); } }, t(is ? 'recorded' : 'markDone')),
      el('button', { type: 'button', onclick: () => openIdeas(item.id) }, t('ideas'), count > 0 && el('b', { className: 'notranslate' }, String(count)))),
    tuning(item));
  return node;
}
function draw() {
  if (role && !roles().includes(role)) role = '';
  const everyone = [['', t('full'), lines().length], ...roles().map((r) => [r, nameOf(r), lines().filter((i) => i.s === r).length])];
  $('#tabs').replaceChildren(...everyone.map(([id, label, n]) => el('button', {
    type: 'button', style: id ? '--c:' + colour(id) : '', className: id && auto ? 'notranslate' : '', 'aria-pressed': String(role === id),
    onclick: () => { role = id; store.set('role', id); draw(); },
  }, label, el('b', {}, String(n)))));
  $('#cueBox').hidden = !role;

  const hit = (i) => !query || [say(i.x), say(i.p), i.x?.en, i.p?.en, i.s, i.s && nameOf(i.s)].some((f) => f && f.toLowerCase().includes(query));
  const shown = items().filter((i) => (role ? i.t === 'line' && i.s === role : true) && hit(i));
  $('#list').replaceChildren(...(shown.length ? shown.map(row) : [el('p', { className: 'empty' }, t('nothing'))]));

  const all = mine(), got = all.filter((i) => done.has(i.id)).length, meter = $('#meter');
  meter.hidden = !got && !role;
  meter.style.setProperty('--c', role ? colour(role) : '');
  meter.firstChild.style.width = (all.length ? got / all.length * 100 : 0) + '%';
  meter.lastChild.textContent = t('progress', { done: got, all: all.length });

  const spokenWords = lines().map((i) => i.x.en || say(i.x)).join(' ').split(/\s+/).filter(Boolean).length;
  $('#subtitle').textContent = say(data.subtitle);
  $('#facts').textContent = t('facts', { lines: lines().length, roles: roles().length, min: Math.max(1, Math.round((spokenWords / 2.4 + lines().length * 1.4) / 60)) });
  $('#adminBar').hidden = !admin;
  if (admin) {
    $('#adminCount').textContent = draft?.count ? t('changes', { n: draft.count }) : t('noChanges');
    $('#adminUndo').disabled = !undo.length;
    $('#adminPublish').disabled = !draft?.count;
  }
}
function mark(id, on) { on ? done.add(id) : done.delete(id); store.set('done', [...done]); }

// --- Booth ----------------------------------------------------------------------------------
function drawBooth() {
  const all = mine();
  boothAt = Math.max(0, Math.min(boothAt, all.length - 1));
  const item = all[boothAt];
  $('#boothOf').textContent = t('of', { n: boothAt + 1, all: all.length });
  $('#boothLine').style.setProperty('--c', colour(item.s));
  $('#boothLine').replaceChildren(...[cueFor(item), tag(item.s), ...spoken(item)].filter(Boolean));
  $('#boothLine').scrollTop = 0;
  $('#boothPrev').disabled = !boothAt;
  $('#boothNext').disabled = boothAt === all.length - 1;
}
const step = (by) => { boothAt += by; drawBooth(); };
$('#openBooth').onclick = () => { const next = mine().findIndex((i) => !done.has(i.id)); boothAt = Math.max(0, next); drawBooth(); $('#booth').showModal(); };
$('#boothPrev').onclick = () => step(-1);
$('#boothNext').onclick = () => step(1);
$('#boothDone').onclick = () => { mark(mine()[boothAt].id, true); boothAt < mine().length - 1 ? step(1) : $('#booth').close(); };
$('#booth').onclose = draw;
$('#booth').onkeydown = (e) => {
  const ahead = document.documentElement.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight', back = ahead === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
  if ([ahead, 'ArrowDown', 'PageDown'].includes(e.key)) { step(1); e.preventDefault(); }
  if ([back, 'ArrowUp', 'PageUp'].includes(e.key)) { step(-1); e.preventDefault(); }
};

// --- Ideas: each one is a GitHub issue whose title starts with [idea] ---------------------------
async function loadIdeas(force) {
  const kept = store.get('ideas', null);
  if (!force && kept && Date.now() - kept.at < 120000) { ideas = kept.list; return; }
  const found = [];
  for (let page = 1; page < 6; page++) {
    const reply = await fetch(`https://api.github.com/repos/${REPO.owner}/${REPO.name}/issues?state=open&per_page=100&page=${page}`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!reply.ok) throw new Error('GitHub ' + reply.status);
    const batch = await reply.json();
    found.push(...batch);
    if (batch.length < 100) break;
  }
  ideas = found.filter((i) => !i.pull_request && /^\[idea\]/i.test(i.title)).map((i) => {
    const body = i.body || '', by = body.match(/^From: (.*)$/m), line = body.match(/^Line: (\w+)/m);
    return { line: line && line[1] !== 'general' ? line[1] : null, by: by ? by[1] : i.user.login, at: i.created_at, replies: i.comments, url: i.html_url,
      text: body.replace(/\r/g, '').split('\n---\n')[0].trim() || i.title.replace(/^\[idea\]\s*/i, '') };
  });
  store.set('ideas', { at: Date.now(), list: ideas });
}
function drawIdeas(state) {
  $('#ideasTitle').textContent = ideaLine ? t('ideasFor', { n: numberOf(ideaLine) }) : t('ideasAll');
  const item = ideaLine && lines().find((i) => i.id === ideaLine);
  $('#ideasLine').textContent = item ? say(item.x) || say(item.p) : '';
  const box = $('#ideasList'), total = (ideas || []).length;
  $('#ideaTotal').hidden = !total;
  $('#ideaTotal').textContent = total;
  if (state) return box.replaceChildren(el('p', { className: 'note' }, t(state)));
  const list = (ideas || []).filter((i) => !ideaLine || i.line === ideaLine);
  box.replaceChildren(...(list.length ? list.map((i) => el('div', { className: 'idea' }, el('p', { dir: 'auto' }, i.text), el('div', { className: 'by' },
    el('span', { className: 'notranslate', dir: 'auto' }, i.by), el('span', {}, new Date(i.at).toLocaleDateString(auto ? 'en' : lang, { day: 'numeric', month: 'short' })),
    !ideaLine && (i.line && numberOf(i.line) ? el('button', { type: 'button', onclick: () => goTo(i.line) }, t('onLine', { n: numberOf(i.line) })) : el('span', {}, t('general'))),
    el('a', { href: i.url, target: '_blank', rel: 'noopener' }, i.replies ? t('replies', { n: i.replies }) : t('reply')))))
    : [el('p', { className: 'note' }, t('ideaEmpty'))]));
}
async function refreshIdeas(force) {
  if (!ideas) drawIdeas('ideaLoading');
  try { await loadIdeas(force); drawIdeas(); draw(); } catch { ideas ? drawIdeas() : drawIdeas('ideaFail'); if (force) toast(t('ideaFail')); }
}
function openIdeas(id) {
  ideaLine = id;
  $('#ideaPart').replaceChildren(el('option', { value: '' }, t('noPart')), ...roles().map((r) => el('option', { value: r, className: 'notranslate' }, nameOf(r))));
  $('#ideaPart').value = role || store.get('part', '');
  $('#ideaName').value = store.get('name', '');
  $('#ideaNote').textContent = t('sendNote');
  drawIdeas();
  $('#ideas').showModal();
  $('#ideas').scrollTop = 0;
  refreshIdeas(false);
}
function goTo(id) {
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  if (!document.getElementById(id)) { role = ''; query = ''; $('#search').value = ''; draw(); }
  const node = document.getElementById(id);
  node.scrollIntoView({ block: 'center' });
  node.classList.add('flash');
  setTimeout(() => node.classList.remove('flash'), 1600);
}
function ideaParts() {
  const text = $('#ideaText').value.trim(), part = $('#ideaPart').value, name = $('#ideaName').value.trim();
  store.set('name', name); store.set('part', part);
  return { text, from: part ? `${name} (${part})` : name, where: ideaLine ? `line ${numberOf(ideaLine)}` : 'general' };
}
$('#ideaForm').onsubmit = (e) => {
  e.preventDefault();
  const { text, from, where } = ideaParts();
  const title = `[idea] ${where}: ${text.replace(/\s+/g, ' ').slice(0, 70)}`;
  const body = `${text}\n\n---\nFrom: ${from}\nLine: ${ideaLine || 'general'}`;
  window.open(`${GITHUB}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`, '_blank', 'noopener');
  $('#ideaNote').textContent = t('sent');
};
$('#ideaCopy').onclick = async () => {
  if (!$('#ideaForm').reportValidity()) return;
  const { text, from, where } = ideaParts();
  await navigator.clipboard.writeText(`${where[0].toUpperCase() + where.slice(1)}\n${text}\n${from}`);
  toast(t('copied'));
};
$('#openIdeas').onclick = () => openIdeas(null);
$('#ideasRefresh').onclick = () => refreshIdeas(true);

// --- Languages ------------------------------------------------------------------------------
function chooseLanguage(code) {
  store.set('lang', code);
  document.cookie = code in FULL ? 'googtrans=; path=/; max-age=0' : `googtrans=/en/${code}; path=/; SameSite=Lax`;
  location.reload();
}
function langButton(code, own, english) {
  return el('button', { type: 'button', 'aria-pressed': String(lang === code), onclick: () => chooseLanguage(code) }, own, own !== english && el('small', {}, english));
}
function drawLanguages() {
  const wanted = $('#langSearch').value.trim().toLowerCase();
  const rest = LANGUAGES.map(([code, english]) => {
    let own = english;
    try { const said = new Intl.DisplayNames([code], { type: 'language', fallback: 'none' }).of(code); if (said && Intl.DisplayNames.supportedLocalesOf(code).length) own = said; } catch { /* not a code this browser can name */ }
    return [code, own, english];
  }).filter((l) => !wanted || l.some((s) => s.toLowerCase().includes(wanted)));
  $('#langRest').replaceChildren(...(rest.length ? rest.map((l) => langButton(...l)) : [el('p', { className: 'note' }, t('langNone'))]));
}
function openLanguages() {
  $('#langMain').replaceChildren(langButton('en', 'English', 'English'), langButton('he', 'עברית', 'Hebrew'), langButton('ar', 'العربية', 'Arabic'));
  $('#langSearch').placeholder = t('langSearch', { n: LANGUAGES.length + 3 });
  $('#langSearch').setAttribute('aria-label', $('#langSearch').placeholder);
  $('#langSearch').value = '';
  drawLanguages();
  $('#lang').showModal();
}
$('#openLang').onclick = $('#footLang').onclick = openLanguages;
$('#langSearch').oninput = drawLanguages;
function startGoogle() {
  document.cookie = `googtrans=/en/${lang}; path=/; SameSite=Lax`;
  window.googleReady = () => new google.translate.TranslateElement({ pageLanguage: 'en', autoDisplay: false }, 'gt');
  document.head.append(el('script', { src: 'https://translate.google.com/translate_a/element.js?cb=googleReady', onerror: () => toast(t('autoFail')) }));
}

// --- Editing --------------------------------------------------------------------------------
async function tryCode(code) {
  if (!data || admin || !(await isAdmin(code))) return false;
  admin = true;
  sessionStorage.setItem('sfn.admin', '1');
  startEditing();
  return true;
}
function startEditing() {
  draft = store.get('draft', null);
  if (draft && draft.rev === data.rev) { draft = null; store.set('draft', null); }  // Already published.
  undo = [];
  draw();
}
function change(edit) {
  draft ??= { items: structuredClone(data.items), count: 0 };
  undo.push(structuredClone(draft));
  edit(draft.items);
  delete draft.rev;  // Changed again since it was last published.
  draft.count++;
  store.set('draft', draft);
  draw();
}
function move(item, by) {
  const at = items().findIndex((i) => i.id === item.id);
  if (at + by < 0 || at + by >= items().length) return;
  change((list) => { const [one] = list.splice(at, 1); list.splice(at + by, 0, one); });
}
const FIELDS = ['xEn', 'xHe', 'xAr', 'pEn', 'pHe', 'pAr'];
const fieldOf = (id) => [id[0], id.slice(1).toLowerCase()];
function openEditor(item, after) {
  editing = { item, after };
  $('#editorTitle').textContent = t(item ? 'editTitle' : 'addTitle');
  $('#eType').value = item ? item.t : 'line';
  $('#eWho').value = item?.s || (after?.t === 'line' ? '' : role) || '';
  $('#people').replaceChildren(...roles().map((r) => el('option', { value: r })));
  for (const id of FIELDS) { const [part, code] = fieldOf(id); $('#' + id).value = item?.[part]?.[code] || ''; }
  $('#editError').textContent = '';
  $('#eType').onchange();
  $('#editor').showModal();
}
$('#eType').onchange = () => document.querySelectorAll('.only-line').forEach((n) => { n.hidden = $('#eType').value !== 'line'; });
$('#editForm').onsubmit = (e) => {
  e.preventDefault();
  const type = $('#eType').value, made = { id: editing.item?.id || 'n' + Date.now().toString(36), t: type, x: {} };
  if (type === 'line') { made.s = $('#eWho').value.trim(); made.p = {}; }
  for (const id of FIELDS) { const [part, code] = fieldOf(id), text = $('#' + id).value.trim(); if (made[part]) made[part][code] = text; }
  if (type === 'line' && !made.s) return void ($('#editError').textContent = t('needWho'));
  if (!say(made.x) && !say(made.p)) return void ($('#editError').textContent = t('needWords'));
  change((list) => {
    const at = list.findIndex((i) => i.id === (editing.item || editing.after).id);
    list.splice(editing.item ? at : at + 1, editing.item ? 1 : 0, made);
  });
  $('#editor').close();
  goTo(made.id);
};
$('#adminUndo').onclick = () => { draft = undo.pop(); store.set('draft', draft.count ? draft : null); draw(); };
$('#adminExit').onclick = () => { admin = false; sessionStorage.removeItem('sfn.admin'); draw(); };
$('#adminPublish').onclick = () => { $('#pubNote').textContent = ''; $('#publish').showModal(); };
$('#pubGo').onclick = async () => {
  draft.rev = Date.now();
  store.set('draft', draft);
  await navigator.clipboard.writeText(await lockUp({ ...data, items: draft.items, rev: draft.rev }));
  $('#pubNote').textContent = t('pubDone');
  window.open(`${GITHUB}/edit/main/script.json`, '_blank', 'noopener');
};
let taps = [], typed = '';
$('#title').onclick = () => {
  taps = [...taps.filter((at) => Date.now() - at < 2500), Date.now()];
  if (taps.length < 5 || !data || admin) return;
  taps = [];
  $('#codeInput').value = $('#codeError').textContent = '';
  $('#code').showModal();
};
$('#codeForm').onsubmit = async (e) => {
  e.preventDefault();
  if (await tryCode($('#codeInput').value.trim())) $('#code').close();
  else $('#codeError').textContent = t('wrong');
};
addEventListener('keydown', (e) => {
  if (e.target.closest('input,textarea,select,dialog') || !/^\d$/.test(e.key)) { typed = ''; return; }
  typed = (typed + e.key).slice(-6);
  if (typed.length === 6) tryCode(typed);
});

// --- Start ----------------------------------------------------------------------------------
document.querySelectorAll('dialog').forEach((d) => {
  d.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) d.close(); });
  d.addEventListener('pointerdown', (e) => {
    const box = d.getBoundingClientRect(), inside = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
    if (e.target === d && !inside && d.id !== 'editor') d.close();  // An unsaved edit only closes with its button.
  });
});
$('#search').oninput = () => { query = $('#search').value.trim().toLowerCase(); draw(); };
$('#cues').checked = cues;
$('#cues').onchange = () => { cues = $('#cues').checked; store.set('cues', cues); draw(); };

function show() {
  document.body.classList.remove('locked');
  $('#bar').hidden = $('#list').hidden = false;
  if (sessionStorage.getItem('sfn.admin')) { admin = true; startEditing(); } else draw();
  refreshIdeas(false);
}
addEventListener('hashchange', () => { if (location.hash.includes('key=')) location.reload(); });
$('#gate').onsubmit = async (e) => {
  e.preventDefault();
  $('#gateError').textContent = '';
  try { await unlock($('#invite').value); show(); } catch { $('#gateError').textContent = t(lock ? 'badCode' : 'loadFail'); }
};
(async () => {
  wording();
  if (auto) startGoogle();
  const invited = new URLSearchParams(location.hash.slice(1)).get('key');
  if (invited) history.replaceState(null, '', location.pathname + location.search);  // Keep the key out of screenshots.
  try {
    lock = await (await fetch('script.json', { cache: 'no-cache' })).json();
  } catch { $('#gateError').textContent = t('loadFail'); return; }
  for (const code of [invited, store.get('invite', '')]) {
    if (!code) continue;
    try { await unlock(code); show(); return; } catch { /* try the next one, or ask */ }
  }
  if (invited) $('#gateError').textContent = t('badCode');
})();
}
