// ===== 設定（ここだけ書き換えればOK） =====
const API_ENDPOINT = 'https://yasou-worker.yasou305.workers.dev/identify';
const APP_KEY = 'yasou0612';   // Workers の APP_KEY と同じ合言葉
let USE_MOCK = false;           // true=ダミー動作 / false=本物のAPI（URLで ?mock=0 でも切替可）
const MAXP = 3;                 // 送れる写真の最大枚数
const qp = new URLSearchParams(location.search);
if (qp.get('mock') === '0') USE_MOCK = false;
if (qp.get('mock') === '1') USE_MOCK = true;

const $ = id => document.getElementById(id);
const UNK = ['わからない', '未回答'];
const TOX = ['トリカブト','ドクゼリ','ドクウツギ','スイセン','ヒガンバナ','キツネノボタン','ヨウシュヤマゴボウ','ハシリドコロ','バイケイソウ','ドクダミ似'];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const S = { imgs: [], q1: [], qs: [], ans: {}, base: [], used: false, res: null, idx: 0, pick: null, phase: 'capture', retry: null };

// ===== 見やすさ設定（文字サイズ・色）。端末に記憶 =====
const SET_KEY = 'yasou_set';
const FS_L = ['標準', '大', '特大'];
const TH_L = [['light', '標準'], ['dark', 'ダーク'], ['hc', '高コントラスト']];
let ST = {}; try { ST = JSON.parse(localStorage.getItem(SET_KEY)) || {}; } catch {}
if (![0, 1, 2].includes(ST.fs)) ST.fs = 0;
if (!TH_L.some(t => t[0] === ST.th)) ST.th = 'light';
function applySet() {
  document.documentElement.dataset.fs = ST.fs;
  document.documentElement.dataset.th = ST.th;
  $('fs').textContent = '文字：' + FS_L[ST.fs];
  $('th').textContent = '色：' + TH_L.find(t => t[0] === ST.th)[1];
  try { localStorage.setItem(SET_KEY, JSON.stringify(ST)); } catch {}
}
$('fs').onclick = () => { ST.fs = (ST.fs + 1) % 3; applySet(); };
$('th').onclick = () => { const i = TH_L.findIndex(t => t[0] === ST.th); ST.th = TH_L[(i + 1) % 3][0]; applySet(); };
applySet();

// ===== 画面切り替え =====
const PHASES = ['capture','loading','error','questions','result','history'];
function show(p) {
  S.phase = p;
  PHASES.forEach(x => $(x).hidden = x !== p);
  $('submit').hidden = p !== 'questions';
  $('early').hidden = !(p === 'questions' && S.used);
  $('tMain').classList.toggle('on', p !== 'history');
  $('tHist').classList.toggle('on', p === 'history');
  scrollTo(0, 0);
}

// ===== 画像処理（長辺を縮小してJPEG化。EXIF/GPSはここで消える） =====
function resize(src, max, q) {
  return new Promise((ok, ng) => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, max / Math.max(im.width, im.height));
      const c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      ok(c.toDataURL('image/jpeg', q));
    };
    im.onerror = ng; im.src = src;
  });
}

// ===== 写真の追加・削除（最大3枚） =====
function renderThumbs() {
  $('thumbs').innerHTML = S.imgs.map((s, i) =>
    `<div class="th"><img src="${s}" alt="写真${i + 1}"><button data-rm="${i}" aria-label="写真${i + 1}を削除">×</button></div>`).join('');
  $('cnt').textContent = `写真 ${S.imgs.length}/${MAXP}枚`;
  $('go').disabled = !S.imgs.length;
  $('pickCam').disabled = $('pickGal').disabled = S.imgs.length >= MAXP;
}
async function addFiles(files) {
  const room = MAXP - S.imgs.length;
  if (files.length > room) alert(`写真は最大${MAXP}枚です。先頭の${room}枚だけ追加します`);
  for (const f of files.slice(0, room)) {
    const u = URL.createObjectURL(f);
    try { S.imgs.push(await resize(u, 800, 0.75)); }
    catch { alert('この画像は読み込めませんでした。別の画像を選んでください'); }
    finally { URL.revokeObjectURL(u); }
  }
  renderThumbs();
}

// ===== API通信 =====
async function callApi(payload) {
  if (USE_MOCK) return mockApi(payload);
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 45000);
  try {
    const r = await fetch(API_ENDPOINT, { method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY }, body: JSON.stringify(payload) });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error?.message || 'error');
    return j;
  } finally { clearTimeout(t); }
}
async function mockApi(p) {
  await new Promise(r => setTimeout(r, 800));
  if (p.step === 'questions') return { ok: true, type: 'questions', data: { photo_ok: true, questions: [
    { id: 'q1', text: '茎の中は空洞ですか？（切って確認）', options: ['空洞', '詰まっている', 'わからない'] },
    { id: 'q2', text: '葉のつき方は？', options: ['互い違い（互生）', '向かい合って2枚（対生）', '根元から放射状（ロゼット）', 'わからない'] },
    { id: 'q3', text: '白っぽい毛はありますか？', options: ['ほぼない', 'うすくある', 'びっしり', 'わからない'] }] } };
  if (!p.forceFinal) return { ok: true, type: 'followup', data: { reason: '候補が割れています', questions: [
    { id: 'f1', text: 'つぼみは下向きに垂れていますか？', options: ['垂れている', '垂れていない', 'わからない'] }] } };
  return { ok: true, type: 'result', data: { confidence_score: 72, is_decisive: false, info_shortage: false,
    candidates: [
      { rank: 1, name_ja: 'ハルジオン', scientific_name: 'Erigeron philadelphicus', family_ja: 'キク科', aliases: ['貧乏草'], score: 72 },
      { rank: 2, name_ja: 'ヒメジョオン', scientific_name: 'Erigeron annuus', family_ja: 'キク科', aliases: [], score: 20 }],
    reasoning: ['茎が空洞という回答がハルジオンに合います'],
    lookalikes: [{ name_ja: 'ヒメジョオン', how_to_distinguish: '茎の中が白く詰まり、つぼみは垂れません' }],
    toxicity_warning: { has_warning: true, level: 'caution', message: 'テスト表示：似た有毒種がある場合はここに出ます', dangerous_lookalikes: [] } } };
}

// ===== 通信の実行（失敗時は写真・回答を保持して再試行） =====
async function run(fn) {
  S.retry = () => run(fn); show('loading');
  try { await fn(); } catch (e) { console.error(e); show('error'); }
}
const fixQs = (list, max) => (list || []).slice(0, max).map(q => {
  const o = (q.options || []).filter(x => x !== 'わからない'); o.push('わからない');
  return { id: q.id, text: q.text, options: o };
});

// ===== フロー =====
function start() {
  run(async () => {
    const r = await callApi({ step: 'questions', images: S.imgs, month: new Date().getMonth() + 1, qa: [], forceFinal: false });
    if (r.data.photo_ok === false) { alert(r.data.photo_advice || '撮り直してください'); show('capture'); return; }
    S.q1 = fixQs(r.data.questions, 3); resetQ(); show('questions');
  });
}
function resetQ() { S.qs = S.q1; S.ans = {}; S.base = []; S.used = false; $('qnote').hidden = false; renderQs(); }
function renderQs() {
  $('qlist').innerHTML = S.qs.map((q, i) => `<div class="q"><b>Q${i + 1}. ${esc(q.text)}</b>` +
    q.options.map(o => `<button class="btn opt${S.ans[q.id] === o ? ' sel' : ''}" data-q="${q.id}" data-o="${esc(o)}">${esc(o)}</button>`).join('') + '</div>').join('');
}
function submit(force) {
  const qa = S.base.concat(S.qs.map(q => ({ id: q.id, question: q.text, answer: S.ans[q.id] || '未回答', round: S.used ? 2 : 1 })));
  const forceFinal = force || S.used;
  run(async () => {
    const r = await callApi({ step: 'judge', images: S.imgs, month: new Date().getMonth() + 1, qa, forceFinal });
    if (r.type === 'followup' && !forceFinal) {
      S.base = qa; S.used = true; S.qs = fixQs(r.data.questions, 2); S.ans = {}; renderQs(); show('questions');
    } else { S.res = r.data; S.idx = 0; S.pick = null; await save(); renderResult(); show('result'); }
  });
}

// ===== 見本写真（Wikipedia日本語版。無料・キー不要） =====
const SAMPLE = new Map();
function getSample(c) {
  const key = (c.name_ja || '') + '|' + (c.scientific_name || '');
  if (!SAMPLE.has(key)) SAMPLE.set(key, (async () => {
    for (const t of [c.name_ja, c.scientific_name]) {
      if (!t) continue;
      try {
        const r = await fetch('https://ja.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(t.trim().replace(/ /g, '_')));
        if (!r.ok) continue;
        const j = await r.json();
        const src = j.thumbnail && j.thumbnail.source;
        if (j.type !== 'disambiguation' && src && src.startsWith('https://')) return { img: src, page: j.content_urls?.desktop?.page || '' };
      } catch (e) { console.warn(e); }
    }
    return null;
  })());
  return SAMPLE.get(key);
}
const gurl = x => 'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent((x.name_ja || '') + ' 野草');

// ===== 結果表示 =====
const label = s => s >= 80 ? ['高い', ''] : s >= 50 ? ['中程度', 'mid'] : ['低い', 'low'];
function renderResult() {
  const r = S.res, c = r.candidates || [], answers = (S.base.length ? S.base : []).concat(S.qs.map(q => S.ans[q.id] || '未回答'));
  const unk = answers.filter(a => UNK.includes(a.answer || a)).length;
  const multi = !r.is_decisive || r.confidence_score < 80 || r.info_shortage || (answers.length && unk / answers.length >= 0.5);
  const tw = r.toxicity_warning || {};
  const hit = c.some(x => TOX.some(t => (x.name_ja || '').includes(t)));
  let h = '';
  if (tw.level === 'danger' || hit) h += `<div class="warn">⚠ 有毒の可能性がある植物です。絶対に口にしないでください。${esc(tw.message || '')}</div>`;
  else if (tw.has_warning) h += `<div class="warn caution">⚠ 似た有毒種があります。${esc(tw.message || '')}</div>`;
  const [lb, cls] = label(r.confidence_score);
  if (multi) {
    h += `<p class="big">断定できません</p><p>可能性の高い順の候補です（確信度：<span class="label ${cls}">${lb}</span>）</p>`;
    $('next').hidden = true;
  } else {
    const x = c[S.idx] || c[0], [l2, c2] = label(x.score);
    h += `<p class="big">${esc(x.name_ja)}</p><p>${esc(x.family_ja)}　<small>${esc(x.scientific_name)}</small><br>${(x.aliases || []).length ? '別名：' + esc(x.aliases.join('、')) + '<br>' : ''}確信度：<span class="label ${c2}">${l2}</span></p>`;
    $('next').hidden = c.length < 2; $('next').textContent = S.idx === 0 ? '第2候補を見る' : '第1候補に戻る';
  }
  // 見本写真と見比べて「これに近い」を選ぶ（選択は画面の強調表示のみ）
  const cs = c.slice(0, 3);
  h += '<h3>見本写真と見比べる</h3>';
  if (S.pick != null && cs[S.pick]) h += `<p class="note">あなたが選んだ：${esc(cs[S.pick].name_ja)}</p>`;
  h += cs.map((x, i) => {
    const on = S.pick === i;
    return `<div class="card${on ? ' sel' : ''}"><b>${i + 1}. ${esc(x.name_ja)}</b>（${esc(x.family_ja)}）<br><small>${esc(x.scientific_name)}</small>` +
      `<div class="simg" id="simg${i}"><small>見本写真を読み込み中…</small></div>` +
      `<button class="btn${on ? ' sel' : ''}" data-pick="${i}">${on ? '✔ これに近い（選択中）' : 'これに近い'}</button>` +
      `<a class="btn" target="_blank" rel="noopener" href="${esc(gurl(x))}">🔍 Google画像検索で見る</a></div>`;
  }).join('');
  h += '<h3>判断の理由</h3><ul>' + (r.reasoning || []).map(x => `<li>${esc(x)}</li>`).join('') + '</ul>';
  h += '<h3>似ている種との見分け方</h3>' + (r.lookalikes || []).map(x => `<div class="card"><b>${esc(x.name_ja)}</b><br>${esc(x.how_to_distinguish)}</div>`).join('');
  $('resBox').innerHTML = h;
  cs.forEach((x, i) => getSample(x).then(s => {
    const el = $('simg' + i); if (!el) return;
    el.innerHTML = s ? `<img src="${esc(s.img)}" alt="${esc(x.name_ja)}の見本写真">` +
      (s.page ? `<small>出典：<a href="${esc(s.page)}" target="_blank" rel="noopener">Wikipedia</a></small>` : '')
      : '<small>見本写真が見つかりませんでした。下のボタンで検索できます</small>';
  }));
}

// ===== 履歴（localStorage） =====
const HK = 'yasou_history';
const loadH = () => { try { return JSON.parse(localStorage.getItem(HK)) || []; } catch { return []; } };
const saveH = a => { try { localStorage.setItem(HK, JSON.stringify(a.slice(0, 30))); } catch (e) { console.warn(e); } };
async function save() {
  const thumb = await resize(S.imgs[0], 100, 0.5), c = (S.res.candidates || [])[0] || {};
  const a = loadH(); a.unshift({ id: Date.now(), date: new Date().toLocaleString('ja-JP'), thumb, name: c.name_ja, family: c.family_ja, label: label(S.res.confidence_score)[0], result: S.res });
  saveH(a);
}
function renderHist() {
  const a = loadH();
  $('hList').innerHTML = a.length ? a.map(x => `<div class="hi" data-id="${x.id}"><img src="${x.thumb}" alt=""><div class="t"><b>${esc(x.name)}</b>（${esc(x.family)}）<br><small>${esc(x.date)}／確信度${esc(x.label)}</small></div><button data-del="${x.id}">削除</button></div>`).join('') : '<p>まだ履歴はありません</p>';
  show('history');
}

// ===== イベント =====
$('mockBadge').hidden = !USE_MOCK;
$('pickCam').onclick = () => $('fileCam').click();
$('pickGal').onclick = () => $('fileGal').click();
const onFiles = e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) addFiles(fs); };
$('fileCam').onchange = onFiles;
$('fileGal').onchange = onFiles;
$('thumbs').onclick = e => { const b = e.target.closest('[data-rm]'); if (!b) return; S.imgs.splice(+b.dataset.rm, 1); renderThumbs(); };
$('go').onclick = start;
$('qlist').onclick = e => { const b = e.target.closest('[data-q]'); if (!b) return; S.ans[b.dataset.q] = b.dataset.o; renderQs(); };
$('submit').onclick = () => submit(false);
$('early').onclick = () => submit(true);
$('retry').onclick = () => S.retry && S.retry();
$('errBack').onclick = () => show('capture');
$('next').onclick = () => { S.idx = S.idx ? 0 : 1; renderResult(); };
$('resBox').onclick = e => {
  const b = e.target.closest('[data-pick]'); if (!b) return;
  const i = +b.dataset.pick; S.pick = S.pick === i ? null : i; renderResult();
};
$('redo').onclick = () => { if (S.q1.length) { resetQ(); show('questions'); } };
$('again').onclick = () => { S.imgs = []; S.q1 = []; S.pick = null; renderThumbs(); show('capture'); };
$('tMain').onclick = () => show(S.res && S.phase === 'history' ? 'result' : S.phase === 'history' ? 'capture' : S.phase);
$('tHist').onclick = renderHist;
$('hList').onclick = e => {
  const d = e.target.dataset.del; const a = loadH();
  if (d) { saveH(a.filter(x => String(x.id) !== d)); renderHist(); return; }
  const it = e.target.closest('[data-id]'); if (!it) return;
  const x = a.find(y => String(y.id) === it.dataset.id); if (x) { S.res = x.result; S.idx = 0; S.pick = null; S.base = []; S.qs = []; renderResult(); show('result'); }
};
$('hClear').onclick = () => { if (confirm('履歴をすべて削除しますか？')) { saveH([]); renderHist(); } };
renderThumbs();
show('capture');
