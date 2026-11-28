
/* 文構造の読み取り。2つの書き方を読める
   ・前の書き方：S:Many people | V:keep | O:cats | M:as pets.
   ・本の書き方（スキル「tadoku-eibun-excel」2026年10月〜）：句は ( )、節は [ ] で、節の中は S’ V’ …（節の中の節は S’’ …）。
     役割に to do / do / doing / done もある。例：M:[M’:When | S’:I | V’:got | M’:home]（’ は実際は半角のアポストロフィ）, | S:I | V:slept.
   かたまり＝配列 [語句（句読点こみ）, 役割]。そのほかに k（w 語句／p 句／c 節）・d（節の深さ）・t（括弧の中）・tail（括弧の後ろの句読点）・c（節の中のかたまり）を持つ */
/* 正規表現の中に引用符をそのまま書かない（GAS が画面を送り出すとき、引用符を文字列の始まりとまちがえて、その後ろの「//」以降を消してしまうため）。\x27＝' \x22＝" */
const NOTE_ROLE = /^(to do|doing|done|do|SV|S|V|O|C|M)([\x27\u2019\u2032]*)\s*[:：]\s*([\s\S]*)$/i;
const NOTE_TAIL = /^[\s.,!?;:\u2026\x22\x27\u201d\u2019)]*$/;
/* いちばん外側の「|」だけで分ける（[ ] の中の「|」では分けない） */
function noteSplit(s){
  const out = []; let depth = 0, cur = '';
  for (const ch of String(s)) {
    if (ch === '[' || ch === '［') depth++;
    else if (ch === ']' || ch === '］') depth = Math.max(0, depth - 1);
    if (ch === '|' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map(x => x.trim()).filter(Boolean);
}
/* 開きかっこ（v[0]）に対応する閉じかっこの位置 */
function noteClose(v, open, close){
  let n = 0;
  for (let i = 0; i < v.length; i++) { if (open.includes(v[i])) n++; else if (close.includes(v[i]) && --n === 0) return i; }
  return -1;
}
function noteChunk(x, depth){
  const m = String(x).match(NOTE_ROLE);
  if (!m) return null;
  const role = /^(to do|doing|done|do)$/i.test(m[1]) ? m[1].toLowerCase() : m[1].toUpperCase();
  const v = m[3].trim();
  let node;
  if (/^[\[［]/.test(v)) {
    const e = noteClose(v, '[［', ']］'), tail = e < 0 ? '' : v.slice(e + 1).trim();
    if (e < 0 || !NOTE_TAIL.test(tail)) return null;
    const kids = noteSplit(v.slice(1, e)).map(y => noteChunk(y, depth + 1));
    if (!kids.length || kids.some(k => !k)) return null;
    node = [kids.map(k => k[0]).join(' ') + tail, role];
    Object.assign(node, {k:'c', c:kids, tail});
  } else if (/^[(（]/.test(v) && (e => e > 0 && NOTE_TAIL.test(v.slice(e + 1)))(noteClose(v, '(（', ')）'))) {
    const e = noteClose(v, '(（', ')）'), t = v.slice(1, e).trim(), tail = v.slice(e + 1).trim();
    if (!t) return null;
    node = [t + tail, role];
    Object.assign(node, {k:'p', t, tail});
  } else {
    if (!v) return null;
    node = [v, role];
    Object.assign(node, {k:'w', t:v, tail:''});
  }
  node.d = depth;
  return node;
}
/* 文構造の文字 → かたまりの並び（書き方がおかしければ null） */
function noteParse(s){
  const parts = noteSplit(s);
  if (!parts.length) return null;
  const out = parts.map(p => noteChunk(p, 0));
  return out.some(x => !x) ? null : out;
}
/* 本の書き方（句・節・節の中の役割・to do など）を使っているか */
function noteIsBook(sv){ return !!sv && sv.some(c => c.k !== 'w' || /^(to do|do|doing|done)$/.test(c[1])); }
function parseNote(s){ return noteParse(s); }
/* ===== 英文データ（サーバーの「英文」「英文問題」シートから） ===== */
/* gs：本文を隠して答える問題（概要）、q：本文を見て答える問題（詳細）、pre：読む前に問題を見せる */
const P = BOOT.passages.map((x, i) => ({
  id: i + 1, code: x.code, title: x.title, date: x.date, gs: x.gs || [], q: x.q || [], pre: !!x.pre,
  /* 文構造がない文（「英文と問題だけ」の登録）や書き方がおかしい文は、文全体を1つのかたまりとして出す */
  s: x.s.map(y => { const sv = parseNote(y.note || ''); return {ja: y.ja, sv: sv || [[y.en, 'M']], hasSv: !!sv, note: sv ? y.note : ''}; })
}));
P.forEach(passageDerive);
/* 本の書き方のかたまりに印をつける（同じ英文の中は同じ見え方にする） */
function markBook(sents){
  const book = sents.some(x => x.hasSv !== false && noteIsBook(x.sv));
  const walk = l => l.forEach(c => { c.book = book; if (c.k === 'c') walk(c.c); });
  sents.forEach(x => walk(x.sv));
}
/* 英文の文字・語数・文構造や和訳があるか */
function passageDerive(p){
  markBook(p.s);
  p.s.forEach(x => x.en = x.sv.map(c => c[0]).join(' '));
  p.en = p.s.map(x => x.en).join(' ');
  p.words = p.en.split(/\s+/).filter(w => /[A-Za-z0-9]/.test(w)).length;
  p.hasSv = p.s.some(x => x.hasSv !== false);
  p.hasJa = p.s.some(x => x.ja);
}
/* 問題の出し方：先に問題を見せる英文は、全部「本文を見て答える」にする */
const qsHide = p => p.pre ? [] : p.gs;
const qsShow = p => p.pre ? [...p.gs, ...p.q] : p.q;
const qCount = p => p.gs.length + p.q.length;
/* 英文番号のアルファベットに付けた名前（例：B → 1年自学用）。プルダウンに「B（1年自学用）」と出す */
const GROUPS = Object.assign({}, BOOT.groups || {});
const groupLabel = L => GROUPS[L] ? `${L}（${GROUPS[L]}）` : L;
/* 英文の番号（アルファベット-数字）。生徒はこの番号で英文を開く */
function codeCmp(a,b){ const [la,na] = a.split('-'), [lb,nb] = b.split('-'); return la===lb ? (+na)-(+nb) : la<lb ? -1 : 1; }
const byId = id => P.find(p => p.id === id);
const byCode = code => P.find(p => p.code === code);
const wpmCmp = (a,b) => codeCmp(a.code, b.code);
const ROLE_JA = {S:'主語', V:'動詞', O:'目的語', C:'補語', M:'修飾語', SV:'主語＋動詞（短縮形）', TD:'Oのあとに続く動詞の形'};

/* ===== クラスと名簿（サーバーの「名簿」シートから。パスワードと氏名は持たない） ===== */
const CLASSES = Object.keys(BOOT.classes);
const TEACHERS = BOOT.teachers || [];   // 先生画面のときだけ（暗証番号は持たない）
const ROSTER = Object.fromEntries(CLASSES.map(c => [c, BOOT.classes[c].map(([no, sid]) => ({no, sid, cls:c}))]));
const roster = cls => ROSTER[cls] || [];
/* 生徒ID（進級しても変わらない）。まだ割り振られていなければ「－」 */
const sid = (cls, no) => ((ROSTER[cls] || []).find(s => s.no === no) || {}).sid || '－';
/* 今の年度（4月始まり）。サーバーから届いた値があればそれを使う */
let FY = (d => d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1)(new Date());
const UNASSIGNED = [];
let DEMO_ADMIN = false;   // 西村先生だけ：管理 → デモ版の管理（サーバーの isDemoAdmin_）
let TEACHER_LOG = null;   // 管理者の先生の画面だけ：[[先生ID, 名前, 最終ログイン(ms)]]   // 先生画面：クラスから外れた生徒（未所属）
/* 先生画面：全部の年度の記録（生徒IDつき）。生徒個人の表で、進級前の記録も出すため */
const ALL_W = [], ALL_SP = [];
/* 先生画面の生徒のプルダウン：「3番　対馬 太郎」（氏名がなければ番号だけ） */
const stuLabel = s => esc(s.no + '番' + (s.name ? '　' + s.name : ''));
const stu = (cls, no) => roster(cls).find(s => s.no === no);
/* 生徒1人の全部の年度の記録（先生画面）。クラス・番号は今のものにそろえる */
/* 生徒IDの入っていない古い記録は、クラス・番号で見る */
const isPerson = s => r => r.sid ? r.sid === s.sid : !!s.cls && r.cls === s.cls && r.no === s.no;
const personW = s => s ? ALL_W.filter(isPerson(s)) : [];
const yrTag = r => r && r.yr && r.yr !== FY ? `<small class="muted">（${r.yr}年度）</small>` : '';
const personSp = s => s ? ALL_SP.filter(isPerson(s)) : [];
const fmtDT = t => { if (!t) return '－'; const d = new Date(t); return `${d.getMonth()+1}/${d.getDate()}（${'日月火水木金土'[d.getDay()]}）${d.getHours()}:${String(d.getMinutes()).padStart(2,'0')}`; };
/* 記録（ログインした生徒の分だけ。setMine で入れる） */
const records = [];
const rec = (cls, no, pid) => records.find(r => r.cls===cls && r.no===no && r.pid===pid && r.att===1);
const atts = (cls, no, pid) => records.filter(r => r.cls===cls && r.no===no && r.pid===pid);
function wordCounts(cls, no, list){
  const mine = list || records.filter(r => r.cls===cls && r.no===no);
  const first = mine.filter(r => r.att===1).reduce((s,r) => s + byId(r.pid).words, 0);
  const total = mine.reduce((s,r) => s + byId(r.pid).words, 0);
  const fw = mine.filter(r => r.att===1).map(r => r.wpm);
  return {first, total, retries: mine.filter(r => r.att>1).length, firstWpm: fw.length ? Math.round(avg(fw)) : null};
}
const pct = r => Math.round(r.correct / r.total * 100);
const avg = a => a.length ? a.reduce((x,y)=>x+y,0)/a.length : null;

/* ===== 状態 ===== */
const S = {sort: {}, sel: new Set(), bulkAsk: false, psel: new Set(), pbulkAsk: false,
  reg:null, gans:[], regWay:'simple', simple:null, ai:null, mode:'student', tmod:'students', user:null, teacher:null, delAsk:null, showPw:{}, view:'login', pid:null, rs:'ready', t0:0, ms:0, ans:[], gist:null, wL:'', wN:'', pimp:null, pedit:null, last:null, imp:null, showNames:false, lastMod:null, lastTab:null,
  showJa:true, showSv:true, rate:.9, voice:null, retry:false,
  tcls:CLASSES[0], ttab:'w_trend', tstu:1
};
let raf = null;
const esc = s => String(s).replace(/[&<>"]/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]));
const fmt = ms => { const s = Math.floor(ms/1000); return Math.floor(s/60) + ':' + String(s%60).padStart(2,'0'); };

function toast(msg, ms = 2200){
  const t = document.createElement('div'); t.className='toast'; t.textContent=msg; t.setAttribute('role','status');
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}

/* ===== 生徒画面 ===== */
function topbarStudent(title = '多読（WPMリーディング）'){
  return `<div class="topbar"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">${title?'<button class="btn2" data-act="menu">← メニュー</button>':''}<h1>${title || '英語学習'}</h1></div>
    <div style="display:flex;gap:10px;align-items:center"><span class="who">${esc(S.user.cls)} ${S.user.no}番（ID ${esc(S.user.sid || sid(S.user.cls,S.user.no))}）</span>
    <button class="btn2" data-act="logout">ログアウト</button></div></div>`;
}

function stuOptions(cls){ return roster(cls).map(s => `<option value="${s.no}">${s.no}番</option>`).join(''); }

/* 前にログインしたクラス・番号（この端末。localStorage tadoku_last）。名簿にいなければ先頭 */
function lastLogin(){
  let v = null;
  try { v = JSON.parse(localStorage.getItem('tadoku_last') || 'null'); } catch (_) {}
  const cls = v && CLASSES.includes(v.cls) ? v.cls : CLASSES[0];
  const L = roster(cls), no = v && cls === v.cls && L.some(s => s.no === v.no) ? v.no : (L[0] && L[0].no);
  return {cls, no};
}
function vLogin(){
  if (!CLASSES.length) return `<div class="page"><div class="login"><h2>ログイン</h2>
    <p class="note">まだ名簿が登録されていません。先生に知らせてください。</p></div></div>`;
  const last = lastLogin();
  return `<div class="page"><div class="login">
    <h2>ログイン</h2>
    <label class="f" for="lc">クラス</label>
    <select id="lc" data-chg="cls">${CLASSES.map(c=>`<option ${c===last.cls?'selected':''}>${c}</option>`).join('')}</select>
    <label class="f" for="ln">出席番号</label>
    <select id="ln" data-chg="sid">${stuOptions(last.cls).replace(`value="${last.no}"`, `value="${last.no}" selected`)}</select>
    <p class="note" style="margin:8px 0 0">あなたのID：<b id="sidv">${sid(last.cls, last.no)}</b></p>
    <label class="f" for="lp">パスワード（4桁）</label>
    <input id="lp" type="password" inputmode="numeric" maxlength="4" autocomplete="off" value="${esc(demoPw(last.cls, last.no))}">
    <p class="ng" id="lerr" role="alert" style="min-height:1.4em;margin:8px 0 0;font-size:.9rem"></p>
    <button class="primary" data-act="login" style="width:100%;margin-top:10px">ログイン</button>
    <p class="note lgnote demonote"><b>デモ版</b>　この生徒のパスワードは <b id="dpw">${esc(demoPw(last.cls, last.no) || '－')}</b> です（入力ずみ）。そのまま「ログイン」を押してください。ほかのクラス・番号でも入れます。</p>
    ${demoLink('teacher')}
  </div></div>`;
}
/* ===== デモ版：ログイン画面に出す暗証番号・パスワード（どれも架空。サーバーの demoBoot_） ===== */
const demoPw = (c, n) => (BOOT.demo && BOOT.demo.pw && BOOT.demo.pw[c + '|' + n]) || '';
const demoPin = id => (BOOT.demo && BOOT.demo.pins && BOOT.demo.pins[id]) || '';
/* 生徒画面と先生画面を行き来するリンク */
function demoLink(to){
  const u = BOOT.demo && BOOT.demo.url;
  if (!u) return '';
  return `<p class="note demolink"><a href="${esc(to === 'teacher' ? u + '?page=teacher' : u)}" target="_top">${to === 'teacher' ? '先生画面を見る →' : '生徒画面を見る →'}</a></p>`;
}

function wpmPicker(){
  const avail = P.filter(p => qCount(p));
  const letters = [...new Set(avail.map(p=>p.code.split('-')[0]))].sort();
  if (!letters.includes(S.wL)) S.wL = '';
  const nums = S.wL ? avail.filter(p=>p.code.split('-')[0]===S.wL).map(p=>+p.code.split('-')[1]).sort((a,b)=>a-b) : [];
  if (!nums.includes(+S.wN)) S.wN = '';
  const p = S.wL && S.wN ? byCode(`${S.wL}-${S.wN}`) : null;
  const done = p && rec(S.user.cls, S.user.no, p.id);
  return `<div class="pickrow">
      <div><label class="f" for="wL">アルファベット</label>
        <select id="wL" data-chg="wL" style="width:auto;min-width:5.5em"><option value="">－</option>${letters.map(L=>`<option value="${esc(L)}" ${L===S.wL?'selected':''}>${esc(groupLabel(L))}</option>`).join('')}</select></div>
      <span class="dash" aria-hidden="true">-</span>
      <div><label class="f" for="wN">数字</label>
        <select id="wN" data-chg="wN" ${S.wL?'':'disabled'}><option value="">－</option>${nums.map(n=>`<option ${String(n)===String(S.wN)?'selected':''}>${n}</option>`).join('')}</select></div>
      <button class="primary" data-act="open" ${p?'':'disabled'}>開く</button>
    </div>
    <p class="preview">${p ? `<span class="code">${esc(p.code)}</span>　<span class="pen">${esc(p.title)}</span>　<span class="muted">${p.words}語${done?'・読了（復習モードで開きます）':''}</span>`
      : `<span class="muted">アルファベットと数字を選ぶと、英文のタイトルが表示されます。</span>`}</p>`;
}
/* 多読のゴール：3年間で20万語（初回に読んだ語数で数える）。数字はここだけ直せば変わる */
const WPM_GOAL = 200000;
function goalBar(words){
  const r = Math.min(1, words / WPM_GOAL), pc = r * 100;
  const txt = pc >= 100 ? '100' : pc >= 10 ? pc.toFixed(0) : pc.toFixed(1);
  return `<div class="goalbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${txt}" aria-label="20万語までの進み具合"><span style="width:${Math.max(r ? 1.5 : 0, pc)}%"></span></div>
    <div class="goal-txt">ゴール ${WPM_GOAL.toLocaleString()}語まで <b>${txt}%</b>${pc < 100 ? '' : '<span class="ok">（達成！）</span>'}</div>`;
}
/* ===== シラクスへの道（『走れメロス』）：20万語を、対馬からシラクスまでの道のりにたとえる =====
   [何%の地点か, 地点, 国, そこから次の地点までの進み方（run 走る／swim 泳ぐ）]。地点を変えるときはこの表だけ直す */
const MELOS_ROUTE = [
  [0,   '対馬',         '日本',           'swim'],
  [2,   '釜山',         '韓国',           'run'],
  [5,   'ソウル',       '韓国',           'swim'],
  [9,   '青島',         '中国',           'run'],
  [13,  '北京',         '中国',           'run'],
  [19,  '西安',         '中国',           'run'],
  [26,  '敦煌',         '中国',           'run'],
  [33,  'カシュガル',   '中国',           'run'],
  [40,  'サマルカンド', 'ウズベキスタン', 'run'],
  [46,  'ブハラ',       'ウズベキスタン', 'run'],
  [52,  'テヘラン',     'イラン',         'run'],
  [58,  'タブリーズ',   'イラン',         'run'],
  [64,  'アンカラ',     'トルコ',         'run'],
  [70,  'イスタンブール', 'トルコ',       'run'],
  [76,  'テッサロニキ', 'ギリシャ',       'run'],
  [81,  'アテネ',       'ギリシャ',       'run'],
  [85,  'パトラ',       'ギリシャ',       'swim'],
  [95,  'シチリア島',   'イタリア',       'run'],
  [100, 'シラクス',     'イタリア',       '']
];
/* 今どこにいるか：通りすぎた地点・次の地点・走っているか泳いでいるか */
function melosWhere(words){
  const pc = Math.min(100, words / WPM_GOAL * 100);
  let i = 0; MELOS_ROUTE.forEach((x, k) => { if (pc >= x[0]) i = k; });
  const here = MELOS_ROUTE[i], next = MELOS_ROUTE[i + 1] || null;
  return {pc, here, next, mode: next ? here[3] : 'goal'};
}
/* メロスの絵（走る・泳ぐ・ゴール）。ひざ・ひじは入れ子のグループで曲げる。「動きを減らす」設定ではアニメーションしない（CSS） */
const MC = {skin:'#E9B48A', shade:'#CF9467', toga:'#F7F2E7', hair:'#4A3020', cape:'#B83227', gold:'#C9A227', sandal:'#6B4A2B', line:'#2A2420'};
/* 横顔（右向き）：髪・耳・目・まゆ・口 */
const melosHead = (x, y) => `<g class="m-head">
  <path d="M${x-3} ${y+6} L${x-2} ${y+11} L${x+3} ${y+11} L${x+3} ${y+6} Z" fill="${MC.shade}"/>
  <circle cx="${x}" cy="${y}" r="8.5" fill="${MC.skin}" stroke="${MC.line}" stroke-width="1.3"/>
  <path d="M${x-8.6} ${y+1} C${x-10} ${y-8} ${x-3} ${y-12} ${x+3} ${y-10} C${x+7} ${y-9} ${x+9} ${y-6} ${x+8.6} ${y-3} C${x+5} ${y-6} ${x} ${y-5} ${x-2} ${y-2} C${x-3} ${y+1} ${x-5} ${y+3} ${x-8.6} ${y+1} Z" fill="${MC.hair}"/>
  <circle cx="${x-8.4}" cy="${y-5}" r="2.4" fill="${MC.hair}"/><circle cx="${x-4}" cy="${y-9.6}" r="2.4" fill="${MC.hair}"/><circle cx="${x+1.5}" cy="${y-10.6}" r="2.3" fill="${MC.hair}"/>
  <ellipse cx="${x-2.5}" cy="${y+1}" rx="1.6" ry="2.3" fill="${MC.shade}"/>
  <circle cx="${x+4.6}" cy="${y-0.6}" r="1.15" fill="${MC.line}"/>
  <path d="M${x+2.6} ${y-3.4} L${x+7} ${y-4.2}" stroke="${MC.line}" stroke-width="1.2" stroke-linecap="round"/>
  <path d="M${x+5} ${y+4.6} L${x+7.6} ${y+4.2}" stroke="${MC.line}" stroke-width="1.1" stroke-linecap="round"/></g>`;
/* 曲がる手足：根元 (x,y) から a、ひじ・ひざから b。cls で動きを決める */
const melosLimb = (cls, x, y, a, b, w, color, tip) => `<g class="${cls}" style="transform-origin:${x}px ${y}px">
  <path d="M${x} ${y} l${a[0]} ${a[1]}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>
  <g class="${cls}-2" style="transform-origin:${x+a[0]}px ${y+a[1]}px"><path d="M${x+a[0]} ${y+a[1]} l${b[0]} ${b[1]}" stroke="${color}" stroke-width="${w-0.8}" stroke-linecap="round"/>${tip(x+a[0]+b[0], y+a[1]+b[1])}</g></g>`;
const sandal = (x, y) => `<path d="M${x-2} ${y+1.5} h7" stroke="${MC.sandal}" stroke-width="3" stroke-linecap="round"/>`;
const hand = (x, y) => `<circle cx="${x}" cy="${y}" r="2.4" fill="${MC.skin}" stroke="${MC.line}" stroke-width=".8"/>`;
function melosSvg(mode){
  if (mode === 'swim') return `<svg class="melos swim" viewBox="0 0 160 84" aria-hidden="true">
    <path class="m-wave2" d="M-40 57 q10 -5 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 V84 H-40 Z" fill="#9CC3E6"/>
    <g class="m-body">
      <path class="m-capefloat" d="M90 49 C78 45 66 50 54 47 C46 45 40 49 34 52 C44 53 52 51 60 54 C72 57 82 53 92 54 Z" fill="${MC.cape}" stroke="${MC.line}" stroke-width="1"/>
      ${melosLimb('m-kickB', 70, 54, [-12, 1], [-11, -2], 5.5, MC.shade, (x, y) => '')}
      ${melosLimb('m-strokeB', 98, 50, [0, -11], [0, -10], 4.5, MC.shade, hand)}
      <path d="M68 48 C80 45 92 45 100 47 L101 56 C90 58 78 58 68 58 Z" fill="${MC.toga}" stroke="${MC.line}" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M84 46.5 L84.5 57.5" stroke="${MC.gold}" stroke-width="2.4"/>
      ${melosLimb('m-kick', 70, 54, [-12, 1], [-11, -2], 6, MC.skin, (x, y) => '')}
      ${melosHead(110, 49)}
      ${melosLimb('m-stroke', 99, 50, [0, -11], [0, -10], 5, MC.skin, hand)}
    </g>
    <g class="m-splash"><circle cx="124" cy="52" r="2" fill="#fff"/><circle cx="129" cy="49" r="1.5" fill="#fff"/><circle cx="121" cy="47" r="1.3" fill="#fff"/></g>
    <path class="m-wave" d="M-40 59 q10 -5 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 V84 H-40 Z" fill="#3E78B0" opacity=".88"/>
    <path class="m-wave3" d="M-40 66 q10 -4 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 V84 H-40 Z" fill="#2B5C8A"/></svg>`;
  if (mode === 'goal') return `<svg class="melos goal" viewBox="0 0 160 84" aria-hidden="true">
    <g class="m-rays" style="transform-origin:80px 40px">${Array.from({length:12}, (_, i) => `<path d="M80 40 L${80 + 70 * Math.cos(i * Math.PI / 6)} ${40 + 70 * Math.sin(i * Math.PI / 6)}" stroke="#F2D35B" stroke-width="5" opacity=".35"/>`).join('')}</g>
    <path d="M30 81 H130" stroke="${MC.line}" stroke-width="1.5" opacity=".35"/>
    <path d="M73 30 C64 40 62 58 66 70 L94 70 C98 58 96 40 87 30 Z" fill="${MC.cape}" stroke="${MC.line}" stroke-width="1.2"/>
    <path d="M76 56 L74 79 M84 56 L86 79" stroke="${MC.skin}" stroke-width="5" stroke-linecap="round"/>${sandal(72, 79)}${sandal(85, 79)}
    <path d="M73 31 L87 31 C89 42 90 52 91 62 L69 62 C70 52 71 42 73 31 Z" fill="${MC.toga}" stroke="${MC.line}" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M71 50 L89 50" stroke="${MC.gold}" stroke-width="2.4"/>
    <path d="M74 33 L66 22 L62 10 M86 33 L94 22 L98 10" stroke="${MC.skin}" stroke-width="4.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>${hand(62, 9)}${hand(98, 9)}
    ${melosHead(80, 20)}
    <path d="M83 25 Q85 27 87.5 25" stroke="${MC.line}" stroke-width="1.1" fill="none" stroke-linecap="round"/>
    <g class="m-spark"><path d="M44 18 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 l5 -2 Z" fill="#F2D35B"/><path d="M116 14 l1.5 4 l4 1.5 l-4 1.5 l-1.5 4 l-1.5 -4 l-4 -1.5 l4 -1.5 Z" fill="#F2D35B"/></g></svg>`;
  return `<svg class="melos run" viewBox="0 0 160 84" aria-hidden="true">
    <path class="m-road" d="M0 81.5 H160" stroke="${MC.line}" stroke-width="1.5" stroke-dasharray="7 7" opacity=".35"/>
    <g class="m-dust"><circle cx="58" cy="77" r="3.5" fill="#B9AE9C" opacity=".5"/><circle cx="48" cy="74" r="2.5" fill="#B9AE9C" opacity=".35"/></g>
    <g class="m-body">
      <g class="m-cape" style="transform-origin:90px 30px"><path d="M90 30 C76 26 62 30 50 42 C58 40 64 44 70 42 C74 46 78 48 82 50 L87 42 Z" fill="${MC.cape}" stroke="${MC.line}" stroke-width="1.2" stroke-linejoin="round"/></g>
      ${melosLimb('m-legB', 85, 56, [4, 12], [-2, 11], 6, MC.shade, sandal)}
      ${melosLimb('m-armB', 91, 34, [-7, 8], [-4, -7], 4.5, MC.shade, hand)}
      <path d="M80 57 C78 46 83 35 89 29 L100 31 C100 41 98 50 97 57 Z" fill="${MC.toga}" stroke="${MC.line}" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M77 55 L98 56 L100 64 L75 63 Z" fill="${MC.toga}" stroke="${MC.line}" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M86 59 L85 63 M92 59 L92 63.5" stroke="${MC.line}" stroke-width=".8" opacity=".35"/>
      <path d="M81 49 L98 51" stroke="${MC.gold}" stroke-width="2.6"/>
      <path d="M89 30 L95 49" stroke="${MC.line}" stroke-width=".8" opacity=".35"/>
      ${melosLimb('m-leg', 87, 56, [4, 12], [-2, 11], 6.5, MC.skin, sandal)}
      ${melosHead(100, 19)}
      ${melosLimb('m-arm', 96, 33, [6, 9], [8, -4], 5, MC.skin, hand)}
      <path class="m-sweat" d="M92 9 q-2 3 0 4.5 q2 -1.5 0 -4.5 Z" fill="#9CC3E6"/>
    </g></svg>`;
}
/* 「今までに読んだ語数」と「シラクスへの道」を1枚にしたカード */
function melosCard(words){
  const W = melosWhere(words), [, place, country] = W.here;
  const now = W.mode === 'goal' ? 'シラクスに到着！セリヌンティウスを救った！'
    : W.pc === 0 ? '対馬を出発するところ' : `${country}・${place}を${W.mode === 'swim' ? '泳いで' : '走って'}${W.next[2] !== country ? `${W.next[2]}へ` : ''}`;
  /* 道のりの線：国が変わる地点に点を打つ */
  const marks = MELOS_ROUTE.filter((x, k) => k === 0 || x[2] !== MELOS_ROUTE[k-1][2]);
  return `<div class="stat melos-card">
    <div class="mc-top">
      <div class="mc-words"><div class="lbl">今までに読んだ語数（初回のみ）</div><b>${words.toLocaleString()}<small>語</small></b>${goalBar(words)}</div>
      <div class="mc-road"><div class="lbl">シラクスへの道</div>
        <div class="melos-now">現在 <b>${esc(country)}</b>　<span>${esc(now)}</span></div>
        ${melosSvg(W.mode)}</div>
    </div>
    <div class="melos-route" aria-label="対馬からシラクスまでの道のり。いま ${W.pc.toFixed(1)}%">
      <div class="mr-line"><span style="width:${W.pc}%"></span></div>
      ${marks.map(x => `<i class="mr-dot${W.pc >= x[0] ? ' on' : ''}" style="left:${x[0]}%" title="${esc(x[2])}"></i>`).join('')}
      <b class="mr-me" style="left:${W.pc}%" aria-hidden="true"></b>
    </div>
    <div class="mr-ends"><span>対馬</span>${W.next ? `<span class="mr-next">次は ${esc(W.next[2])}・${esc(W.next[1])}</span>` : ''}<span>シラクス</span></div>
  </div>`;
}
function vList(){
  const wc = wordCounts(S.user.cls, S.user.no);
  /* 取り組んだ英文（初回の順） */
  const mine = records.filter(r => r.cls===S.user.cls && r.no===S.user.no);
  const firsts = mine.filter(r => r.att===1);
  return topbarStudent() + `<div class="page"><div class="swrap">
    <div class="sphead">
      <div class="sp-left">
        <div class="card open">
          <div class="pick"><h2>英文を選ぶ</h2>
            <p class="note" style="margin:4px 0 4px">先生が言った英文（例：A-1）を選びましょう。</p>${wpmPicker()}</div>
        </div>
      </div>
      <div class="wpgrid">
        <div class="wp-w">${melosCard(wc.first)}</div>
        <div class="stat wp-b"><div class="lbl">初見の英文の平均WPM</div><b>${wc.firstWpm ?? '－'}<small>WPM</small></b></div>
        <div class="stat wp-b"><div class="lbl">読んだ英文</div><b>${firsts.length}<small>本</small></b></div>
        <div class="stat wp-b"><div class="lbl">再挑戦も含めた総語数</div><b>${wc.total.toLocaleString()}<small>語</small></b></div>
      </div>
    </div>
    <h2>これまでの記録</h2>
    ${firsts.length ? `<div class="tbl"><table><thead><tr><th>日付</th><th>英文</th><th class="c">語数</th><th class="c">WPM</th><th class="c">正答率</th><th class="c">再挑戦</th></tr></thead>
    <tbody>${firsts.map(r => { const p = byId(r.pid), re = mine.filter(x => x.pid===r.pid && x.att>1);
      const best = re.length ? Math.max(...re.map(x=>x.wpm)) : null;
      return `<tr><td>${esc(r.date)}</td>
        <td class="pen"><span class="code">${esc(p.code)}</span>　<button class="tlink" data-act="open" data-v="${p.id}">${esc(p.title)}</button></td>
        <td class="c">${p.words}</td>
        <td class="c"><b>${r.wpm}</b></td>
        <td class="c ${pct(r)>=80?'hi':pct(r)<60?'lo':''}">${pct(r)}%</td>
        <td class="c">${re.length?`${re.length}回<small class="muted">（最高 ${best}）</small>`:'<span class="muted">－</span>'}</td></tr>`; }).join('')}</tbody></table></div>
      <p class="note">タイトルを押すと復習モードが開きます（和訳・文構造・音声、もう一度計測）。正答率80%以上は緑、60%未満は赤です。</p>`
      : '<p class="muted">まだ記録がありません。上で英文を選んで始めましょう。</p>'}
  </div></div>`;
}

function vRead(){
  const p = byId(S.pid), ready = S.rs === 'ready';
  return topbarStudent() + `<div class="split">
    <section class="sheet${ready?' ready':''}" aria-label="英文">
      <div class="en"><h3>${esc(p.code)}　${esc(p.title)}</h3><p>${esc(p.en)}</p></div>
      ${ready ? (p.pre ? `<div class="cover pre"><div><p class="stage" style="margin:0 0 6px"><b>先に問題を読みましょう</b>（答えは、読み終わってから本文を見ながら選びます）</p>
          ${qsShow(p).map((q,i) => `<div class="preq"><b>問${i+1}</b>　${esc(q.q)}${q.t==='mc'?`<div class="note">${q.o.map((o,j)=>`${'ABCD'[j]}．${esc(o)}`).join('　')}</div>`:'<div class="note">正しい（T）／誤り（F）</div>'}</div>`).join('')}
          <p class="note" style="margin:10px 0 0">問題を読んだら「スタート」。英文が表示されます。読み終わったらすぐ「ストップ」を押しましょう。</p></div></div>`
        : '<div class="cover"><span>「スタート」を押すと英文が表示されます。<br>読み終わったらすぐ「ストップ」を押しましょう。</span></div>') : ''}
    </section>
    <aside class="panel">
      ${ready?'<button class="btn2" data-act="back">英文一覧へ戻る</button>':''}
      <div class="status" aria-live="polite">${ready?'準備ができたらスタート':'計測中…読み終わったらストップ'}</div>
      <div class="timer" id="timer">${ready?'0:00':fmt(performance.now()-S.t0)}</div>
      <button class="big${ready?'':' stop'}" id="rbtn" data-act="${ready?'start':'stop'}" ${!ready && stopLocked() ? 'disabled' : ''}>${ready?'スタート':'ストップ'}</button>
      ${ready ? '' : `<p class="note" id="rlock" style="margin:0;text-align:center${stopLocked() ? '' : ';visibility:hidden'}">${STOP_MIN}秒たつまでは、ストップを押せません。</p>`}
      <p class="note" style="margin:0;text-align:center">スペースキーでも操作できます。</p>
      ${attTable(p.id)}
    </aside></div>`;
}

function attTable(pid){
  const a = atts(S.user.cls, S.user.no, pid);
  const rows = Math.max(5, a.length);
  return `<div class="hist"><div class="lbl">この英文の記録</div><div class="hist-scroll"><table>
    <thead><tr><th>回</th><th>WPM</th><th>正答率</th></tr></thead>
    <tbody>${Array.from({length:rows}, (_,i) => { const r = a[i];
      return `<tr><td>${i+1}回目</td><td>${r?`<b>${r.wpm}</b>`:'－'}</td><td>${r?pct(r)+'%':'－'}</td></tr>`; }).join('')}</tbody></table></div></div>`;
}

function qHtml(q, i, cur, act, label){
  return `<div class="q">
    <div class="q-h"><small>${q.t==='mc'?'選択':'正誤'}</small>${label}　${esc(q.q)}</div>
    <div class="opts${q.t==='tf'?' tf':''}">
      ${q.t==='mc'
        ? q.o.map((o,j)=>`<button class="opt" data-act="${act}" data-q="${i}" data-v="${j}" aria-pressed="${cur===j}">${'ABCD'[j]}．${esc(o)}</button>`).join('')
        : [true,false].map(v=>`<button class="opt" data-act="${act}" data-q="${i}" data-v="${v}" aria-pressed="${cur===v}">${v?'正しい（T）':'誤り（F）'}</button>`).join('')}
    </div></div>`;
}
/* 1段階目：英文を見ずに、覚えている範囲で答える問題（本文を見て答える問題がなければ、ここで提出） */
function vQuiz1(){
  const p = byId(S.pid), hide = qsHide(p), n2 = qsShow(p).length, done = S.gans.every(a => a !== null);
  return topbarStudent() + `<div class="split">
    <section class="sheet" aria-label="問題">
      <p class="stage">${n2 ? 'ステップ 1 / 2　' : ''}<b>覚えている範囲で答える</b></p>
      <h2 style="margin-bottom:24px">どんな話だったかな？</h2>
      ${hide.map((q,i) => qHtml(q, i, S.gans[i], 'gans', `問${i+1}`)).join('')}
    </section>
    <aside class="panel">
      <div class="status">英文は見られません。読んだ内容を思い出して答えましょう。</div>
      ${n2 ? `<button class="primary" id="nextBtn" data-act="tostage2" ${done?'':'disabled'}>次へ（本文を見ながら${n2}問）</button>`
        : `<button class="primary submit" id="nextBtn" data-act="grade" ${done?'':'disabled'}>提出</button>`}
    </aside></div>`;
}
/* 2段階目：本文を見ながら答える問題 */
function vQuiz(){
  const p = byId(S.pid), show = qsShow(p), n1 = qsHide(p).length;
  const n = S.ans.filter(a => a !== null).length;
  return topbarStudent() + `<div class="split half">
    <section class="sheet" aria-label="英文">
      <div class="en"><h3>${esc(p.code)}　${esc(p.title)}</h3><p>${esc(p.en)}</p></div>
    </section>
    <section class="sheet qside" aria-label="問題">
      <p class="stage">${n1 ? 'ステップ 2 / 2　' : ''}<b>本文を見ながら答える</b></p>
      <h2 style="margin-bottom:20px">${n1 ? '細かいところを確かめよう' : '本文を見ながら答えよう'}</h2>
      ${show.map((q,i) => qHtml(q, i, S.ans[i], 'ans', `問${i+n1+1}`)).join('')}
      <div class="qfoot">
        <div><span class="note">回答した問題</span> <span class="count"><span id="cnt">${n}</span> / ${show.length}</span></div>
        <button class="primary submit" id="gradeBtn" data-act="grade" ${n<show.length?'disabled':''}>提出</button>
      </div>
    </section></div>`;
}

/* 文構造のかたまりを描く。book：本の書き方（句・節・to do など）の英文か
   ・本の書き方：句は ( )、節は ［ ］ でくくり、節の中の働きは S’ V’ のように ’ を付けて下に出す。M（修飾語）は線もラベルも出さない
   ・前の書き方：M はすべて ( ) でくくる（今までの見え方） */
const roleCls = r => /^(to do|do|doing|done)$/.test(r) ? 'TD' : r;
function chunkHtml(c, book){
  if (typeof book !== 'boolean') book = !!c.book;
  const pr = '’'.repeat(c.d || 0), isM = c[1] === 'M', cls = `chunk ${isM ? 'm' : 'r-' + roleCls(c[1])}${c.d ? ' in' : ''}`;
  const lab = c[1] === 'SV' ? `<span class="rs">S${pr}</span><span class="rv">V${pr}</span>` : esc(c[1] + pr);
  if (c.k === 'c') {
    return `<span class="${cls} cl"><span class="t"><span class="brk">［</span>${c.c.map(x => chunkHtml(x, true)).join('')}<span class="brk">］</span>${c.tail ? `<span class="tail">${esc(c.tail)}</span>` : ''}</span><span class="r">${lab}</span></span>`;
  }
  if (c.k === 'p' || (isM && !book)) {
    const m = c.k === 'p' ? [null, c.t, c.tail] : c[0].match(/^(.*?)([.,?!]*)$/);
    return `<span class="${cls}"><span class="t"><span class="paren">(</span>${tgMark(m[1])}<span class="paren">)</span>${esc(m[2])}</span><span class="r">${lab}</span></span>`;
  }
  return `<span class="${cls}"><span class="t">${tgMark(c[0])}</span><span class="r">${lab}</span></span>`;
}
/* 復習モードなどの凡例。使っている役割と書き方だけを出す */
function svLegend(sents){
  const all = [], walk = l => l.forEach(c => { all.push(c); if (c.k === 'c') walk(c.c); });
  sents.forEach(x => { if (x.hasSv !== false) walk(x.sv); });
  const has = r => all.some(c => c[1] === r), book = all.some(c => c.book);
  const keys = ['S','V','O','C'].concat(has('SV') ? ['SV'] : []);
  const td = ['to do','do','doing','done'].filter(has);
  return `<div class="legend">${keys.map(k=>`<span class="r-${k}">${k}＝${ROLE_JA[k]}</span>`).join('')}
    ${td.length ? `<span class="r-TD">${td.join(' / ')}＝${ROLE_JA.TD}</span>` : ''}
    ${book ? `<span class="lm"><span class="paren">(　)</span>＝句</span><span class="lm"><span class="brk">［　］</span>＝節</span>${all.some(c => c.d) ? '<span class="lm">S’ V’ …＝節の中の働き</span>' : ''}<span class="lm">線のない語句＝修飾語（M）</span>`
      : '<span class="lm"><span class="paren">(　)</span>＝修飾語</span>'}</div>`;
}

function ansText(q, v){ return q.t==='mc' ? `${'ABCD'[v]}．${q.o[v]}` : (v ? '正しい（T）' : '誤り（F）'); }

/* 英文の下のお知らせ：下線のシス単と、次の単語クイズにまぜること */
function tgNote(p){
  const n = TG.length ? tgPassageIds(p).length : 0;
  if (!n) return '';
  const left = tgPassageIds(p).filter(id => !(TGS[id] && TGS[id].ok)).length;
  return `<p class="note tgnote"><span class="tw-sample">下線</span>の語は、システム英単語の単語です（${n}語）。押すと意味が出ます。${left ? 'まだ覚えていない単語は、次の単語クイズにまざります。' : ''}</p>`;
}
function vResult(){
  const p = byId(S.pid), L = S.last;
  return topbarStudent() + `<div class="split">
    <section class="sheet" aria-label="解答と訳">
      <h2>解答</h2>
      ${qsHide(p).map((q,i)=>[q,L.gans[i],`問${i+1}（覚えている範囲で）`]).concat(qsShow(p).map((q,i)=>[q,L.ans[i],`問${i+qsHide(p).length+1}（本文を見ながら）`])).map(([q,v,lb]) => { const ok = v===q.a; return `<div class="pair">
        <div><span class="${ok?'ok':'ng'}">${ok?'○ 正解':'× 不正解'}</span>　${lb}　${esc(q.q)}</div>
        <div class="ans-line">あなたの答え：${esc(ansText(q,v))}${ok?'':`<br>正解：<b>${esc(ansText(q,q.a))}</b>`}</div>
      </div>`; }).join('')}
      <h2 class="sec">${p.hasJa ? '本文と訳' : '本文'}</h2>
      ${tgNote(p)}
      ${p.s.map(x => `<div class="pair"><div class="e">${tgMark(x.en)}</div>${x.ja?`<div class="j">${esc(x.ja)}</div>`:''}</div>`).join('')}
    </section>
    <aside class="panel">
      <div class="score"><div class="lbl">読む速さ${L.att>1?`（再挑戦 ${L.att-1}回目）`:''}</div><div><span class="wpm-num">${L.wpm}</span> <b>WPM</b></div>
        ${L.prev?`<div class="cmp ${L.wpm>=L.prev.wpm?'up':'down'}">前回 ${L.prev.wpm} WPM → ${L.wpm>=L.prev.wpm?'+':''}${L.wpm-L.prev.wpm}</div>`:''}
        <div class="note">${p.words}語 ／ ${fmt(L.ms)}（${(L.ms/1000).toFixed(1)}秒）</div></div>
      <div class="score"><div class="lbl">正答率</div><div class="acc-num">${Math.round(L.correct/L.total*100)}%</div>
        <div class="note">${L.total}問中 ${L.correct}問正解${L.gn && L.gans.length < L.total ? `<br>覚えている範囲：${L.gist}/${L.gn}　本文を見ながら：${L.detail}/${L.total-L.gn}` : ''}</div></div>
      <button class="primary" data-act="review" data-v="${p.id}">復習モードへ</button>
      <button class="btn2" data-act="back">英文一覧へ戻る</button>
    </aside></div>`;
}

function vReview(){
  const p = byId(S.pid), r = rec(S.user.cls, S.user.no, p.id);
  return topbarStudent() + `<div class="page"><div class="wrap">
    <button class="btn2" data-act="back">英文一覧へ戻る</button>
    <h2 style="margin-top:16px">${esc(p.code)}　${esc(p.title)}　<span class="muted" style="font-size:.9rem">復習モード</span></h2>
    ${(() => { const a = atts(S.user.cls, S.user.no, p.id), re = a.filter(x => x.att>1);
      const best = re.length ? Math.max(...re.map(x=>x.wpm)) : null;
      return `<p class="muted">初回：${r.wpm} WPM ／ 正答率 ${pct(r)}%（${esc(r.date)}）${re.length?`　再挑戦：${re.length}回（最高 ${best} WPM）`:''}</p>`; })()}
    <button class="primary retry" data-act="retry">もう一度WPMを計測して問題に挑戦する</button>
    <div class="controls">
      ${p.hasJa?`<button class="btn2 tog" data-act="tja" aria-pressed="${S.showJa}">和訳</button>`:''}
      ${p.hasSv?`<button class="btn2 tog" data-act="tsv" aria-pressed="${S.showSv}">文構造</button>`:''}
      <label class="note" for="rate">読み上げ速度</label>
      <select id="rate" data-chg="rate">${[[.7,'ゆっくり'],[.9,'ふつう'],[1.05,'はやめ']].map(([v,l])=>`<option value="${v}" ${S.rate==v?'selected':''}>${l}</option>`).join('')}</select>
      <label class="note" for="voice">音声</label>
      <select id="voice" data-chg="voice">${VOICES.length ? VOICES.map(v=>`<option value="${esc(v.voiceURI)}" ${v.voiceURI===S.voice?'selected':''}>${esc(v.name)}</option>`).join('') : '<option>英語の音声が見つかりません</option>'}</select>
      <button class="btn2" data-act="sayall">全文を聞く</button>
      <button class="btn2" data-act="hush">止める</button>
    </div>
    ${S.showSv&&p.hasSv?svLegend(p.s):''}
    ${tgNote(p)}
    <div style="max-width:52em">${p.s.map((x,i) => `<div class="sent">
      <button class="play" data-act="say" data-v="${i}" aria-label="${i+1}文目を聞く">▶</button>
      <div>${S.showSv && p.hasSv && x.hasSv !== false
        ? `<div class="svoc">${x.sv.map(c => chunkHtml(c)).join('')}</div>`
        : `<div class="plain">${tgMark(x.en)}</div>`}
        ${S.showJa&&x.ja?`<div class="jline">${esc(x.ja)}</div>`:''}</div>
    </div>`).join('')}</div>
    <details><summary>問題と解答</summary>
      ${qsHide(p).concat(qsShow(p)).map((q,i)=>`<div class="pair"><div>問${i+1}　${esc(q.q)}</div><div class="ans-line">正解：<b>${esc(ansText(q,q.a))}</b></div></div>`).join('')}
    </details>
  </div></div>`;
}

/* ===== 読み上げ ===== */
function say(text){
  if (!('speechSynthesis' in window)) { toast('この端末は読み上げに対応していません'); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US'; u.rate = S.rate;
  if (!VOICES.length) loadVoices();
  const v = VOICES.find(v => v.voiceURI === S.voice) || VOICES[0];
  if (v) { u.voice = v; u.lang = v.lang; }
  speechSynthesis.speak(u);
}
/* 英語の音声だけを集め、自然な音声を優先して並べる */
let VOICES = [];
function voiceScore(v){
  let s = 0;
  if (/natural|neural|enhanced|premium|siri/i.test(v.name)) s += 50;
  if (/Google US English|Samantha|Aria|Jenny|Ava|Allison|Guy|Zoe|Nicky/i.test(v.name)) s += 30;
  if (/^en[-_]US/i.test(v.lang)) s += 10;
  if (/Google UK English|Daniel|Karen|Moira/i.test(v.name)) s += 8;
  return s;
}
function loadVoices(){
  if (!('speechSynthesis' in window)) return;
  const had = VOICES.length;
  VOICES = speechSynthesis.getVoices().filter(v => /^en[-_]/i.test(v.lang)).sort((a,b) => voiceScore(b) - voiceScore(a));
  if (VOICES.length && !VOICES.some(v => v.voiceURI === S.voice)) S.voice = VOICES[0].voiceURI;
  if (!had && VOICES.length && S.mode === 'student' && S.view === 'review') render();
}
if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.addEventListener('voiceschanged', loadVoices); }

/* ===== 先生画面 ===== */
function classRecs(cls){ const nos = new Set(roster(cls).map(s => s.no)); return records.filter(r => r.cls === cls && r.att === 1 && nos.has(r.no)); }

function tSummary(){
  if (!P.length) return '<p class="muted">まだ英文が登録されていません。「英文の登録」タブから登録しましょう。</p>';
  const cr = classRecs(S.tcls);
  const latest = P[P.length-1];
  const doneLatest = cr.filter(r => r.pid === latest.id).length;
  return `    <div class="stats">
      <div class="stat"><div class="lbl">クラス平均WPM</div><b>${cr.length ? Math.round(avg(cr.map(r=>r.wpm))) : '－'}</b></div>
      <div class="stat"><div class="lbl">クラス平均正答率</div><b>${cr.length ? Math.round(avg(cr.map(pct))) + '%' : '－'}</b></div>
      <div class="stat"><div class="lbl">${esc(latest.code)}の読了</div><b>${doneLatest} / ${roster(S.tcls).length}人</b></div>
    </div>
    <div class="tbl"><table>
      <thead><tr><th>番号</th><th>タイトル</th><th>実施日</th><th>語数</th><th>読了</th><th>平均WPM</th><th>平均正答率</th><th>未読の生徒</th></tr></thead>
      <tbody>${P.map(p => {
        const rs = cr.filter(r => r.pid === p.id);
        const yet = roster(S.tcls).map(s => s.no).filter(n => !rs.some(r => r.no === n));
        const a = avg(rs.map(pct));
        return `<tr><td><b>${esc(p.code)}</b></td><td>${esc(p.title)}</td><td>${p.date}</td><td>${p.words}</td>
          <td>${rs.length} / ${roster(S.tcls).length}</td><td>${rs.length?Math.round(avg(rs.map(r=>r.wpm))):'－'}</td>
          <td class="${a===null?'':a>=80?'hi':a<60?'lo':''}">${a===null?'－':Math.round(a)+'%'}</td>
          <td style="white-space:normal;min-width:220px">${yet.length?yet.map(n=>n+'番').join('、'):'なし'}</td></tr>`;
      }).join('')}</tbody></table></div>
    <p class="note">正答率：80%以上は緑、60%未満は赤で表示しています。</p>`;
}

/* 一覧表の「氏名を表示」（生徒管理と同じ切り替え S.showNames） */
function nameToggle(list, what){
  const has = list.some(s => s.name);
  return `<div class="row-inline" style="margin:0 0 10px"><label class="tgl"><input type="checkbox" data-chg="names" ${S.showNames && has ? 'checked' : ''} ${has ? '' : 'disabled'}><span class="track"></span>氏名を表示</label>
    ${has ? '' : `<span class="note">${what || 'このクラス'}はまだ氏名が読み込まれていません</span>`}</div>`;
}
const nameTag = s => S.showNames && s.name ? `<span class="stu-name">${esc(s.name)}</span>` : '';
/* 見出しを押して並べ替え。S.sort[表] = {key, dir}（dir：-1 大きい順／1 小さい順）。key 'no' は番号順 */
function sortHead(tab, key, label, title, cls){
  const st = S.sort[tab] || {key:'no', dir:1}, on = st.key === key;
  const arr = on ? (key === 'no' ? '▲' : st.dir < 0 ? '▼' : '▲') : '';
  const how = key === 'no' ? '番号順に並べる' : on && st.dir < 0 ? '小さい順に並べかえる' : '大きい順に並べかえる';
  return `<th class="${key === 'no' ? '' : 'c'}${cls ? ' ' + cls : ''}" ${on ? `aria-sort="${st.dir < 0 ? 'descending' : 'ascending'}"` : ''}><button class="sortbtn ${on ? 'on' : ''}" data-act="gsort" data-v="${tab}|${esc(key)}" title="${esc((title ? title + '：' : '') + how)}">${label}<span class="arr" aria-hidden="true">${arr}</span></button></th>`;
}
/* 値のない生徒（未読・未入力・欠席）は、どちらの順でもいちばん下 */
function sortStudents(tab, list, valOf){
  const st = S.sort[tab];
  if (!st || st.key === 'no') return list;
  const v = s => valOf(s, st.key);
  return list.slice().sort((a, b) => {
    const x = v(a), y = v(b);
    if (x == null && y == null) return a.no - b.no;
    if (x == null) return 1;
    if (y == null) return -1;
    return (x - y) * st.dir || a.no - b.no;
  });
}
function tGrid(){
  if (!P.length) return '<p class="muted">まだ英文が登録されていません。</p>';
  const cr = classRecs(S.tcls), list = roster(S.tcls);
  const mineOf = n => cr.filter(r => r.no === n);
  /* 左のまとめの列：生徒画面と同じ数字（初見の英文の平均WPM・平均正答率、初回に読んだ語数、読んだ英文の数、再挑戦も含めた総語数）。進級前の記録もふくめる */
  const sumCache = new Map();
  const sumOf = st => {
    if (sumCache.has(st.no)) return sumCache.get(st.no);
    const pw = personW(st), firsts = pw.filter(r => r.att === 1), wc = wordCounts(S.tcls, st.no, pw);
    const v = {avgW: firsts.length ? avg(firsts.map(r => r.wpm)) : null, avgA: firsts.length ? avg(firsts.map(pct)) : null,
      first: firsts.length ? wc.first : null, read: firsts.length ? firsts.length : null, total: pw.length ? wc.total : null};
    sumCache.set(st.no, v); return v;
  };
  const SUMS = [['avgW', '平均<br>WPM', '初見の英文の平均WPM'], ['avgA', '平均<br>正答率', '初見の英文の平均正答率'], ['first', '語数<br><small>初回</small>', '今までに読んだ語数（初回のみ）'],
    ['read', '読んだ<br>英文', '読んだ英文の数'], ['total', '総語数<br><small>再挑戦も</small>', '再挑戦も含めた総語数']];
  const val = (s, key) => {
    if (SUMS.some(x => x[0] === key)) return sumOf(s)[key];
    const r = mineOf(s.no).find(x => 'p:' + x.pid === key); return r ? r.wpm : null;
  };
  const fmtSum = (k, v) => v == null ? '<span class="muted">－</span>' : k === 'avgA' ? Math.round(v) + '%' : k === 'avgW' ? `<b>${Math.round(v)}</b>` : k === 'read' ? v + '本' : v.toLocaleString();
  return `${nameToggle(list)}<div class="tbl"><table>
    <thead><tr>${sortHead('grid', 'no', '出席番号')}${SUMS.map(([k, l, t]) => sortHead('grid', k, l, t, 'sumh')).join('')}${P.map(p => sortHead('grid', 'p:' + p.id, esc(p.code), p.title)).join('')}</tr></thead>
    <tbody>${sortStudents('grid', list, val).map(st => {
      const n = st.no, mine = mineOf(n), sm = sumOf(st);
      return `<tr><td class="nocell"><button class="linkbtn" data-act="stu" data-v="${n}">${n}番</button>${nameTag(st)}</td>
        ${SUMS.map(([k], i) => `<td class="c sumcell${i === SUMS.length - 1 ? ' sumlast' : ''}">${fmtSum(k, sm[k])}</td>`).join('')}
        ${P.map(p => { const r = mine.find(x => x.pid === p.id);
          if (!r) return '<td class="c muted">未読</td>';
          const a = pct(r);
          return `<td class="c cell ${a===100?'hi':a<60?'lo':''}"><b>${r.wpm}</b><small>${a}%</small></td>`; }).join('')}</tr>`;
    }).join('')}</tbody></table></div>
    <p class="note">左の5列は、その生徒のまとめです（生徒画面と同じ数字。進級前の記録もふくみます）。英文の列は、上段がWPM、下段が正答率（今年度の初回）。正答率100%は緑、60%未満は赤。出席番号を押すと個人の伸びを表示します。見出しを押すと並べかえます（英文の列はWPMで並べます。記録のない生徒はいちばん下）。</p>`;
}

function chart(labels, series, min, max, label){
  const W=640, H=230, l=44, r=16, t=14, b=32, iw=W-l-r, ih=H-t-b;
  const x = i => l + (labels.length>1 ? i*iw/(labels.length-1) : iw/2);
  const y = v => t + ih - (v-min)/(max-min)*ih;
  let g = '';
  for (let k=0; k<=4; k++){ const v = min + (max-min)*k/4;
    g += `<line class="grid" x1="${l}" x2="${W-r}" y1="${y(v)}" y2="${y(v)}"/><text x="${l-8}" y="${y(v)+4}" text-anchor="end">${Math.round(v)}</text>`; }
  labels.forEach((lb,i) => g += `<text x="${x(i)}" y="${H-10}" text-anchor="middle">${lb}</text>`);
  series.forEach(s => {
    const pts = s.data.map((v,i) => v==null ? null : [x(i).toFixed(1), y(v).toFixed(1)]).filter(Boolean);
    g += `<polyline class="${s.cls}" points="${pts.map(p=>p.join(',')).join(' ')}"/>`;
    if (s.dots) pts.forEach(p => g += `<circle class="dot" cx="${p[0]}" cy="${p[1]}" r="4"/>`);
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(label)}">${g}</svg>`;
}

function tPerson(){
  if (!roster(S.tcls).some(s => s.no === S.tstu)) S.tstu = (roster(S.tcls)[0] || {}).no;
  if (!S.tstu) return '<p class="muted">このクラスには生徒がいません。</p>';
  const cr = classRecs(S.tcls), me = stu(S.tcls, S.tstu), pw = personW(me);
  /* その生徒の記録は全部の年度（進級前も）。クラス平均は今年度のこのクラス */
  const mine = P.map(p => pw.find(r => r.pid===p.id && r.att===1) || null);
  const cAvgW = P.map(p => { const a = avg(cr.filter(r=>r.pid===p.id).map(r=>r.wpm)); return a===null?null:Math.round(a); });
  const cAvgA = P.map(p => { const a = avg(cr.filter(r=>r.pid===p.id).map(pct)); return a===null?null:Math.round(a); });
  const done = mine.filter(Boolean);
  const all = [...done.map(r=>r.wpm), ...cAvgW.filter(v=>v!==null)];
  /* 記録がまだないときは 0〜200 の目盛りにする */
  const wMin = all.length ? Math.max(0, Math.floor((Math.min(...all)-10)/20)*20) : 0, wMax = all.length ? Math.ceil((Math.max(...all)+10)/20)*20 : 200;
  const labels = P.map(p => p.code);
  const growth = done.length >= 2 ? done[done.length-1].wpm - done[0].wpm : null;
  return `${wOddLine()}<div class="row-inline"><label for="stu" style="font-weight:700">生徒</label>
      <select id="stu" data-chg="stu">${roster(S.tcls).map(s=>`<option value="${s.no}" ${S.tstu===s.no?'selected':''}>${stuLabel(s)}</option>`).join('')}</select></div>
    <div class="stats">
      <div class="stat"><div class="lbl">最初 → 最新のWPM</div><b>${done.length?`${done[0].wpm} → ${done[done.length-1].wpm}`:'－'}</b></div>
      <div class="stat"><div class="lbl">WPMの伸び</div><b>${growth===null?'－':(growth>=0?'+':'')+growth}</b></div>
      <div class="stat"><div class="lbl">平均正答率</div><b>${done.length?Math.round(avg(done.map(pct)))+'%':'－'}</b></div>
      <div class="stat"><div class="lbl">最終ログイン日時</div><b style="font-size:1.25rem">${fmtDT((stu(S.tcls,S.tstu)||{}).lastLogin)}</b></div>
      <div class="stat"><div class="lbl">読了</div><b>${done.length} / ${P.length}</b></div>
      ${(() => { const wc = wordCounts(S.tcls, S.tstu, pw); return `<div class="stat"><div class="lbl">語数（初回／総数）</div><b>${wc.first}／${wc.total}</b></div>`; })()}
    </div>
    <div class="charts">
      <div class="chart"><h3>WPMの推移</h3>${chart(labels,[{data:cAvgW,cls:'ln-avg'},{data:mine.map(r=>r&&r.wpm),cls:'ln-me',dots:true}],wMin,wMax,'WPMの推移')}
        <div class="key"><span>── ${S.tstu}番</span><span>- - クラス平均</span></div></div>
      <div class="chart"><h3>正答率の推移（%）</h3>${chart(labels,[{data:cAvgA,cls:'ln-avg'},{data:mine.map(r=>r&&pct(r)),cls:'ln-me',dots:true}],0,100,'正答率の推移')}
        <div class="key"><span>── ${S.tstu}番</span><span>- - クラス平均</span></div></div>
    </div>
    <div class="tbl"><table><thead><tr><th>番号</th><th>タイトル</th><th>実施日</th><th>WPM</th><th>正答率</th><th>クラス平均WPM</th></tr></thead>
      <tbody>${P.map((p,i) => { const r = mine[i];
        return `<tr><td>${esc(p.code)}</td><td>${esc(p.title)}</td><td>${r?esc(r.date)+yrTag(r):'－'}</td><td>${r?`<b>${r.wpm}</b>`:'<span class="muted">未読</span>'}</td><td>${r?pct(r)+'%':'－'}</td><td>${cAvgW[i]??'－'}</td></tr>`; }).join('')}</tbody></table></div>
    ${wRecCard(me, pw)}`;
}
/* 要確認の記録：すぐストップした（STOP_MIN 秒未満）か、WPM が WPM_ODD 以上。まじめに読んでいない記録を見つけて消すため */
const WPM_ODD = 300;
const wOdd = r => (r.sec !== null && r.sec < STOP_MIN) || r.wpm >= WPM_ODD;
/* このクラスで要確認の記録がある生徒（今年度）。押すとその生徒を開く */
function wOddLine(){
  const by = {};
  const nos0 = new Set(roster(S.tcls).map(x => x.no));
  records.filter(r => r.cls === S.tcls && nos0.has(r.no) && wOdd(r)).forEach(r => { by[r.no] = (by[r.no] || 0) + 1; });
  const nos = Object.keys(by).map(Number).sort((a, b) => a - b);
  return `<p class="note" style="margin:0 0 10px">${nos.length
    ? `<b class="ng">要確認の記録がある生徒</b>（今年度）：${nos.map(n => `<button class="linkbtn" data-act="stu" data-v="${n}">${stuLabel(stu(S.tcls, n) || {no:n})}（${by[n]}件）</button>`).join('　')}`
    : `このクラスに要確認の記録はありません（${STOP_MIN}秒未満・WPM ${WPM_ODD}以上）。`}</p>`;
}
/* その生徒の多読の記録（再挑戦・前の年度もふくむ。新しい順）。1件ずつ削除できる */
function wRecCard(me, pw){
  const list = pw.slice().reverse();
  return `<div class="card" style="margin-top:16px">
    <h3 style="margin:0 0 4px">この生徒の記録（再挑戦もふくむ）</h3>
    <p class="note" style="margin:0 0 8px">すぐストップするなど、まじめに読んでいない記録を消せます。<span class="ng">要確認</span>は、${STOP_MIN}秒未満か WPM ${WPM_ODD}以上の記録です。消すと、残りの記録の「回」は1から付け直します（その英文の記録が全部消えると、生徒は1回目として読み直せます）。</p>
    ${list.length ? `<div class="tbl"><table><thead><tr><th>実施日</th><th>英文</th><th>回</th><th>秒</th><th>WPM</th><th>正答率</th><th></th></tr></thead>
      <tbody>${list.map(r => { const p = byId(r.pid), odd = wOdd(r);
        return `<tr${odd ? ' class="oddrow"' : ''}><td>${esc(r.date)}${yrTag(r)}</td><td>${esc(p.code)}　<span class="muted">${esc(p.title)}</span></td><td>${r.att}回目</td>
          <td>${r.sec === null ? '－' : r.sec + '秒'}</td><td><b>${r.wpm}</b>${odd ? ' <span class="ng" style="font-size:.8rem">要確認</span>' : ''}</td><td>${pct(r)}%</td>
          <td style="white-space:nowrap">${S.wdelAsk === r.k
            ? `<span class="ng" style="font-size:.9rem">この記録を削除しますか？</span> <button class="btn2" data-act="wdelyes" data-v="${r.k}" style="color:var(--stop)">削除する</button> <button class="btn2" data-act="wdelno">やめる</button>`
            : `<button class="btn2" data-act="wdel" data-v="${r.k}">削除</button>`}</td></tr>`; }).join('')}</tbody></table></div>`
      : '<p class="muted" style="margin:0">まだ記録がありません。</p>'}
  </div>`;
}

function importCard(){
  const I = S.imp;
  const ok = I ? I.rows.length : 0;
  const byCls = I ? I.rows.reduce((m,r) => (m[r.cls]=(m[r.cls]||0)+1, m), {}) : {};
  return `<div class="form imp">
    <h2>名簿の読み込み</h2>
    <ol class="steps3">
      <li><b>テンプレートをダウンロード</b><span class="note">今の名簿（全クラスのクラス・番号）が入ったExcelです。</span>
        <button class="btn2" data-act="tpl">名簿テンプレート（.xlsx）</button></li>
      <li><b>氏名を入力する</b><span class="note">「氏名」の列に入力します。クラスは「1-1」「1-2」…の形で、全クラスを1つのシートにまとめて入力してかまいません。行の追加・並べ替えも自由です。</span></li>
      <li><b>アップロードする</b><span class="note">保存したファイルを下に読み込むと、クラスの列を見て<b>自動でクラスごとに振り分け</b>ます。</span></li>
    </ol>
    <div class="fmt"><table><thead><tr><th>クラス</th><th>番号</th><th>氏名</th></tr></thead>
      <tbody><tr><td>1-1</td><td>1</td><td>対馬 太郎</td></tr><tr><td>1-1</td><td>2</td><td>厳原 花子</td></tr><tr><td>1-2</td><td>1</td><td>豊玉 健太</td></tr></tbody></table>
      <p class="note">テンプレート以外の名簿でも、1行目に「クラス・番号・氏名」の見出しがあれば読めます。クラスは「1年1組」と書いても、「学年」「組」を別の列にしてもかまいません。CSVも読めます。</p></div>
    <label class="drop" id="drop" for="impFile">
      <input type="file" id="impFile" accept=".xlsx,.xls,.csv" data-chg="impfile">
      <b>ファイルを選ぶ</b><span class="note">またはここにドラッグ＆ドロップ</span>
    </label>
    ${I ? `<div class="impres">
      <p><b>${esc(I.file)}</b>：${ok}人分を読み取り、クラスごとに振り分けました。${Object.entries(byCls).map(([c,n])=>`${esc(c)} ${n}人`).join('、')}${I.blank?`<span class="note">（氏名が空の${I.blank}行はとばしました）</span>`:''}</p>
      ${I.errors.length ? `<p class="ng" style="font-size:.9rem">読み取れなかった行：${I.errors.slice(0,8).map(esc).join('／')}${I.errors.length>8?` ほか${I.errors.length-8}行`:''}</p>` : ''}
      ${ok ? `<div class="tbl" style="max-height:220px;overflow:auto"><table><thead><tr><th>クラス</th><th>番号</th><th>氏名</th><th>反映</th></tr></thead><tbody>
        ${I.rows.slice(0,200).map(r => { const st = ROSTER[r.cls] && roster(r.cls).find(x=>x.no===r.no);
          return `<tr><td>${esc(r.cls)}</td><td>${r.no}</td><td>${esc(r.name)}</td><td class="note">${!ROSTER[r.cls]?'クラスごと追加':st?(st.name?(st.name===r.name?'同じ':'上書き'):'氏名を追加'):'生徒を追加'}</td></tr>`; }).join('')}
        </tbody></table></div>
        <div class="row-inline" style="margin:12px 0 0"><button class="primary" data-act="impapply">反映する</button><button class="btn2" data-act="impcancel">やめる</button></div>` : ''}
    </div>` : ''}
  </div>`;
}
/* ===== 名簿の貼り付け（新入生・進級）：Excelの氏名のセルをコピーして貼るだけ ===== */
const normName = v => String(v || '').normalize('NFKC').replace(/\s+/g, '');
/* 名簿の全員（未所属も）。進級の相手を名前で探すため */
function everyone(){
  const out = [];
  Object.entries(ROSTER).forEach(([cls, L]) => L.forEach(s => out.push({...s, cls})));
  UNASSIGNED.forEach(s => out.push({...s, cls:'', no:0}));
  return out.filter(s => s.sid);
}
/* 貼り付けた文字 → [{no, name}]。氏名だけなら上から1番、2番…（空の行は欠番）。「番号＋氏名」の2列なら番号を使う */
function parsePaste(text){
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  while (lines.length && !lines[lines.length-1].trim()) lines.pop();
  while (lines.length && !lines[0].trim()) lines.shift();
  const cells = lines.map(l => l.split('\t').map(c => c.trim()));
  if (cells.length && /^(氏名|名前|生徒名|生徒氏名)$/.test(cells[0][cells[0].length-1])) cells.shift();   // 見出しの行
  const twoCol = cells.length && cells.filter(c => c.filter(Boolean).length >= 2).every(c => /^\d+$/.test(z2h(c[0]))) && cells.some(c => c.filter(Boolean).length >= 2);
  const out = [];
  cells.forEach((c, i) => {
    if (twoCol) { const no = parseInt(z2h(c[0]), 10), name = c.slice(1).filter(Boolean).join(' '); if (no && name) out.push({no, name}); }
    else { const name = c.filter(Boolean).join(' '); if (name) out.push({no: i + 1, name}); }
  });
  return {rows: out, twoCol};
}
/* 貼り付けの確認：1行ごとに、だれとつなぐか（名前が同じ生徒／この番号にいる氏名なしの生徒／新規） */
function pasteRows(){
  const T = S.paste, cls = T.cls, all = everyone(), here = roster(cls).map(s => ({...s, cls}));
  return parsePaste(T.text).rows.map(r => {
    const same = all.filter(s => s.name && normName(s.name) === normName(r.name));
    const occ = here.find(s => s.no === r.no && !s.name);   // 氏名なしで作った生徒（記録があるかもしれない）
    const cands = [...same, ...(occ && !same.some(s => s.sid === occ.sid) ? [occ] : [])];
    const key = r.no + '|' + r.name;
    if (!(key in T.pick)) T.pick[key] = same.length === 1 ? same[0].sid : !same.length && occ ? occ.sid : same.length ? null : '';
    return {...r, key, cands, choice: T.pick[key]};
  });
}
const whereTxt = s => s.cls ? `${s.cls} ${s.no}番` : '未所属';
function pastePreview(){
  const T = S.paste, cls = T.cls, rows = pasteRows();
  if (!rows.length) return '<p class="note" style="margin:8px 0 0">氏名を貼り付けると、ここに確認の表が出ます。</p>';
  const chosen = rows.map(r => r.choice).filter(Boolean), dupSid = chosen.find((x, i) => chosen.indexOf(x) !== i);
  const nos = rows.map(r => r.no), dupNo = nos.find((x, i) => nos.indexOf(x) !== i);
  const undecided = rows.filter(r => r.choice === null).length;
  const keep = new Set(chosen), outList = roster(cls).filter(s => !keep.has(s.sid));
  const cnt = {new: rows.filter(r => r.choice === '').length, move: 0, same: 0};
  rows.forEach(r => { if (!r.choice) return; const s = r.cands.find(c => c.sid === r.choice); if (s && s.cls === cls && s.no === r.no) cnt.same++; else cnt.move++; });
  const status = r => {
    if (r.choice === null) return '<span class="ng">同じ名前の生徒が複数います。選んでください</span>';
    if (r.choice === '') return '<span class="ok">新しく追加</span>';
    const s = r.cands.find(c => c.sid === r.choice);
    if (!s) return '';
    if (s.cls === cls && s.no === r.no) return s.name ? 'そのまま' : '氏名を入れる（記録はそのまま）';
    return `<b>${s.cls && s.cls[0] !== cls[0] ? '進級' : '移動'}</b>：${esc(whereTxt(s))}から（記録・パスワードを引き継ぐ）`;
  };
  return `<div class="tbl pastetbl" style="max-height:340px;overflow:auto;margin-top:10px"><table><thead><tr><th>番号</th><th>氏名</th><th>だれとつなぐか</th><th>反映</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td>${r.no}番</td><td><b>${esc(r.name)}</b></td>
      <td>${r.cands.length ? `<select data-chg="pastepick" data-k="${esc(r.key)}">
        ${r.choice === null ? '<option value="?" selected>（選んでください）</option>' : ''}
        ${r.cands.map(c => `<option value="${esc(c.sid)}" ${r.choice===c.sid?'selected':''}>${esc(whereTxt(c))}　${esc(c.name || '（氏名なし）')}（ID ${esc(c.sid)}）</option>`).join('')}
        <option value="" ${r.choice===''?'selected':''}>新しい生徒として追加</option></select>` : '<span class="note">名簿にいない名前</span>'}</td>
      <td class="note">${status(r)}</td></tr>`).join('')}
  </tbody></table></div>
  <p class="note" style="margin:8px 0 0">${rows.length}人：新しく追加 ${cnt.new}人・進級／移動 ${cnt.move}人・そのまま ${cnt.same}人</p>
  ${outList.length ? `<p class="note" style="margin:4px 0 0"><b>${esc(cls)}から外れる生徒（${outList.length}人）</b>：${outList.slice(0, 15).map(s => esc(s.no + '番' + (s.name ? ' ' + s.name : ''))).join('、')}${outList.length > 15 ? ` ほか${outList.length - 15}人` : ''}<br>→「未所属」になります（記録は残ります。ほかのクラスに貼り付けると、そこへ移せます）。</p>` : ''}
  ${dupNo ? `<p class="ng">${dupNo}番が2回あります。</p>` : ''}${dupSid ? '<p class="ng">同じ生徒が2回選ばれています。</p>' : ''}
  <div class="row-inline" style="margin:12px 0 0"><button class="primary" data-act="pasteapply" ${undecided || dupNo || dupSid ? 'disabled' : ''}>${esc(cls)}に登録する</button>
    <button class="btn2" data-act="pasteclear">貼り付けを消す</button>${undecided ? `<span class="ng" style="font-size:.9rem">${undecided}人の「だれとつなぐか」を選んでください</span>` : ''}</div>`;
}
function pasteCard(){
  if (!S.paste) S.paste = {g: (S.tcls || '1年1組')[0], c: ((S.tcls || '').match(/年(\d+)組/) || [0, '1'])[1], text:'', pick:{}};
  const T = S.paste; T.cls = `${T.g}年${T.c}組`;
  return `<div class="form imp" style="max-width:none">
    <h2>名簿を貼り付け（新入生・進級）</h2>
    <ol class="steps3">
      <li><b>クラスを選ぶ</b>
        <span class="optrow">
          <select data-chg="pasteg" style="width:auto" aria-label="学年">${[1,2,3].map(g=>`<option value="${g}" ${String(g)===String(T.g)?'selected':''}>${g}年</option>`).join('')}</select>
          <select data-chg="pastec" style="width:auto" aria-label="組">${Array.from({length:10},(_,i)=>i+1).map(c=>`<option value="${c}" ${String(c)===String(T.c)?'selected':''}>${c}組</option>`).join('')}</select>
          <span class="note">${ROSTER[T.cls] ? `今 ${roster(T.cls).length}人` : '新しいクラス'}</span></span></li>
      <li><b>Excelの氏名のセルをコピーして、下に貼り付ける</b><span class="note">1番の生徒から順に、氏名の列だけを選んでコピーします。上から1番、2番…になります（空のセルは欠番）。番号の列と氏名の列を一緒にコピーしてもかまいません。</span></li>
      <li><b>確かめて「登録する」</b><span class="note">名簿にいる生徒と同じ名前なら、その生徒を<b>このクラスへ移します（進級。記録とパスワードはそのまま）</b>。いない名前は新しく追加し、パスワードを自動で作ります。</span></li>
    </ol>
    <textarea id="pasteText" data-inp="pastetext" class="pastebox" placeholder="ここに貼り付け（例：1番から40番までの氏名のセル）">${esc(T.text)}</textarea>
    <div id="pastePrev">${pastePreview()}</div>
  </div>`;
}
/* 貼り付けの確認表だけを描き直す（入力欄のカーソルが動かないように） */
function refreshPaste(){ const box = document.getElementById('pastePrev'); if (box) box.innerHTML = pastePreview(); else render(); }
/* 未所属の生徒（クラスから外れた生徒。卒業・転出など）。記録は残っている */
function unassignedCard(){
  if (!UNASSIGNED.length) return '';
  const sel = S.usel || (S.usel = new Set());
  return `<div class="form" style="max-width:none;margin-top:20px">
    <h2>未所属の生徒（${UNASSIGNED.length}人）</h2>
    <p class="note">名簿の貼り付けでクラスから外れた生徒です。ログインはできません。記録は残っているので、ほかのクラスに貼り付けると、記録ごとそのクラスへ移せます。卒業・転出した生徒は、選んで削除できます（記録も消えます）。</p>
    <div class="tbl" style="max-height:260px;overflow:auto"><table><thead><tr><th style="width:2.5em;padding:0"><label class="selcell"><input type="checkbox" data-chg="uselall" aria-label="未所属の生徒をすべて選ぶ" ${UNASSIGNED.every(s => sel.has(s.sid))?'checked':''}></label></th><th>氏名</th><th>ID</th><th>多読 読了</th><th>スピーチ</th><th>最終ログイン</th></tr></thead><tbody>
      ${UNASSIGNED.map(s => `<tr><td style="padding:0"><label class="selcell"><input type="checkbox" data-chg="usel" data-v="${esc(s.sid)}" ${sel.has(s.sid)?'checked':''} aria-label="${esc(s.name || s.sid)}を選ぶ"></label></td>
        <td>${S.showNames ? `<b>${esc(s.name || '（氏名なし）')}</b>` : '<span class="muted">（「氏名を表示」で表示）</span>'}</td><td>${esc(s.sid)}</td>
        <td>${new Set(personW(s).map(r => r.pid)).size}本</td><td>${personSp(s).filter(r => r.score !== null).length}回</td><td>${fmtDT(s.lastLogin)}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="row-inline" style="margin:10px 0 0">${S.uAsk && sel.size
      ? `<span class="ng" style="font-size:.9rem">${sel.size}人と、その記録（多読・スピーチ）が消えます。削除しますか？</span><button class="btn2" data-act="udelyes" style="color:var(--stop)">${sel.size}人を削除する</button><button class="btn2" data-act="udelno">やめる</button>`
      : `<button class="btn2" data-act="udelask" style="color:var(--stop)" ${sel.size?'':'disabled'}>選んだ生徒を削除（${sel.size}人）</button>`}</div>
  </div>`;
}
/* 先生の最終ログイン（管理者の先生の画面にだけ出る。「先生」シートの「管理者」列が ○） */
function teacherLogCard(){
  if (!TEACHER_LOG) return '';
  const list = TEACHER_LOG.slice().sort((a, b) => (b[2] || 0) - (a[2] || 0));
  return `<div class="form" style="max-width:none;margin-top:20px">
    <h2>先生の最終ログイン</h2>
    <p class="note">管理者の先生（「先生」シートの「管理者」列が ○）の画面にだけ出ます。ログインしたとき、または先生画面を開いたときの日時です。</p>
    <div class="tbl"><table><thead><tr><th>先生ID</th><th>名前</th><th>最終ログイン</th></tr></thead><tbody>
      ${list.map(([id, name, t]) => `<tr><td>${esc(id)}</td><td>${esc(name)}</td><td>${t ? fmtDT(t) + `<small class="muted">（${new Date(t).getFullYear()}年）</small>` : '<span class="muted">まだ記録がありません</span>'}</td></tr>`).join('')}
    </tbody></table></div>
  </div>`;
}
/* クラスをまとめて作る（氏名を使わないときや、名簿の読み込みの前に） */
function makeClassCard(){
  return `<div class="form" style="margin-top:20px">
      <h2>クラスをまとめて作る</h2>
      <div class="row-inline" style="margin:10px 0 0">
        <select id="mkG" style="width:auto" aria-label="学年">${[1,2,3].map(g=>`<option value="${g}">${g}年</option>`).join('')}</select>
        <select id="mkC" style="width:auto" aria-label="組">${Array.from({length:10},(_,i)=>i+1).map(c=>`<option value="${c}">${c}組</option>`).join('')}</select>
        <label class="note" for="mkN">人数</label><input id="mkN" inputmode="numeric" value="40" style="width:80px">
        <button class="primary" data-act="mkcls">作る</button>
      </div>
      <p class="note">1番から人数分の生徒を、氏名なしで作ります（パスワードは自動）。すでにいる番号はそのままです。氏名はあとから「名簿を貼り付け」で入れられます。</p>
    </div>`;
}
/* 選んだ生徒をまとめて削除するための帯（選んでいるときだけ出す） */
function bulkBar(list){
  const nos = list.filter(s => S.sel.has(S.tcls + '-' + s.no)).map(s => s.no);
  /* 何も選んでいなくても帯は出しておく（帯が出たり消えたりすると表がずれて、続けて押すと別の生徒に当たるため） */
  const names = nos.slice(0, 12).map(n => n + '番').join('、') + (nos.length > 12 ? ` ほか${nos.length - 12}人` : '');
  return `<div class="row-inline" role="region" aria-label="選んだ生徒" style="margin:10px 0 0;padding:10px 12px;border:1px solid var(--line);border-radius:6px;background:var(--paper);gap:8px 12px;min-height:3.4em;position:sticky;top:0;z-index:5;box-shadow:0 4px 12px rgba(0,0,0,.08)">
    ${!nos.length ? `<span class="note">左のチェック欄で生徒を選ぶと、まとめて削除できます。</span><button class="btn2" disabled>選んだ生徒を削除</button>` : `
    <b>${nos.length}人を選択中</b><span class="note">${names}</span>
    ${S.bulkAsk
      ? `<span class="ng" style="font-size:.9rem">${nos.length}人と、その記録（多読・スピーチ）が消えます。削除しますか？</span>
         <button class="btn2" data-act="bulkyes" style="color:var(--stop)">${nos.length}人を削除する</button><button class="btn2" data-act="bulkno">やめる</button>`
      : `<button class="btn2" data-act="bulkask" style="color:var(--stop)">選んだ生徒を削除</button><button class="btn2" data-act="selclear">選ぶのをやめる</button>`}`}
  </div>`;
}
/* チェックを押したときは、表を描き直さず「選択中」の帯とチェック欄だけを合わせる（続けて素早く押しても取りこぼさないように） */
function refreshBulk(){
  const bar = document.querySelector('[aria-label="選んだ生徒"]'), list = roster(S.tcls);
  if (!bar) { render(); return; }
  bar.outerHTML = bulkBar(list);
  document.querySelectorAll('[data-chg=selstu]').forEach(c => { c.checked = S.sel.has(S.tcls + '-' + c.dataset.v); });
  const all = document.querySelector('[data-chg=selall]');
  if (all) all.checked = list.length > 0 && list.every(s => S.sel.has(S.tcls + '-' + s.no));
}
/* 今までの「名簿の読み込み（Excel）」は、たたんでおく */
const importCardFold = () => `<details style="margin-top:14px"${S.imp?' open':''}><summary class="note" style="cursor:pointer">Excelのファイルから読み込む（テンプレートを使う今までの方法）</summary>${importCard()}</details>`;
/* ===== 生徒管理 → ログイン状況（最終ログインの新しい順） =====
   名簿の「最終ログイン」は1人1つ（前のログインは残らない）。ログインのあとにしたことは、その時刻より後の記録で数える：
   多読＝本数と読んだ時間、スピーチ＝結果を出した回数、単語＝最後の学習がログインより後なら今日の学習時間（今日の合計） */
const agoText = t => { const m = Math.floor((Date.now() - t) / 60000);
  if (m < 1) return 'たった今'; if (m < 60) return m + '分前';
  const h = Math.floor(m / 60); if (h < 24) return h + '時間前';
  return Math.floor(h / 24) + '日前'; };
const minText = sec => { sec = Math.round(sec || 0); if (sec < 60) return sec + '秒';
  const m = Math.round(sec / 60); return m < 60 ? m + '分' : Math.floor(m / 60) + '時間' + (m % 60 ? m % 60 + '分' : ''); };
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
function loginActs(s){
  const t0 = s.lastLogin; if (!t0) return [];
  const from = t0 - 60000;   /* 時計の小さなずれのぶん */
  const w = personW(s).filter(r => r.t && r.t >= from);
  const sp = personSp(s).filter(r => r.t && r.t >= from && r.score !== null);
  const tg = TGD.d && (TGD.d.stu || {})[s.sid], a = [];
  if (tg && tg[7] >= from) a.push(sameDay(t0, Date.now()) && tg[4] ? `コツコツ英単語を<b>${minText(tg[4])}</b><small class="muted">（今日の合計）</small>` : 'コツコツ英単語');
  if (w.length) a.push(`多読を<b>${w.length}本</b>（${minText(w.reduce((x, r) => x + (r.sec || 0), 0))}）`);
  if (sp.length) a.push(`1分間スピーチを<b>${sp.length}回</b>`);
  return a;
}
function tLogins(){
  if (!CLASSES.length) return '<p class="muted">まだ名簿がありません。「生徒の追加」で、名簿を貼り付けるかクラスを作りましょう。</p>';
  if (!TGD.d && !TGD.err) tgTeacherLoad();
  const cls = CLASSES.includes(S.lcls) ? S.lcls : '';
  const all = cls ? roster(cls) : CLASSES.flatMap(c => roster(c));
  const list = all.filter(s => s.lastLogin).sort((a, b) => b.lastLogin - a.lastLogin);
  const today = list.filter(s => sameDay(s.lastLogin, Date.now())).length, never = all.length - list.length;
  const shown = S.lmore ? list : list.slice(0, 100);
  const at = S.loadedAt ? new Date(S.loadedAt) : null;
  const who = s => S.showNames && s.name ? esc(s.name) : esc(s.sid || s.cls + s.no + '番');
  return `<div class="row-inline" style="margin:0 0 6px">
      <label for="lclsSel" class="note">クラス</label><select id="lclsSel" data-chg="lcls" style="width:auto"><option value="">全クラス</option>${CLASSES.map(c => `<option ${cls === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
      ${at ? `<span class="note">${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')} に読み込んだ記録です</span>` : ''}
      <button class="btn2" data-act="loginreload">読み直す</button>
      ${TGD.loading ? '<span class="note" role="status">単語の記録を読み込み中…</span>' : TGD.err ? `<span class="ng">単語の記録を読み込めませんでした（${esc(TGD.err)}）</span>` : ''}</div>
    ${nameToggle(all, cls ? 'このクラス' : 'どのクラスも')}
    <p class="note" style="margin:0 0 10px">今日ログインした生徒：<b>${today}</b>人　／　${cls || '全クラス'} ${all.length}人${never ? `（まだ一度もログインしていない生徒 ${never}人）` : ''}</p>
    ${list.length ? `<ul class="lglist">${shown.map(s => { const a = loginActs(s);
      return `<li class="${sameDay(s.lastLogin, Date.now()) ? 'today' : ''}"><span class="lgago">${agoText(s.lastLogin)}</span>
        <div><b>${who(s)}</b>さん<small class="muted">（${esc(s.cls)} ${s.no}番）</small>が${a.length ? `ログインし、${a.join('・')}しました` : 'ログインしました'}
        <div class="note">${fmtDT(s.lastLogin)}${a.length ? '' : '　まだ記録はありません'}</div></div></li>`; }).join('')}</ul>
      ${!S.lmore && list.length > 100 ? `<p><button class="linkbtn" data-act="lmore">${list.length}人まで全部見る</button></p>` : ''}`
      : '<p class="muted">まだだれもログインしていません。</p>'}
    <p class="note">ログインした日時は、生徒ごとに最後の1回だけ残ります。そのあとにしたこと：多読は読んだ本数と読んだ時間、スピーチは結果を出した回数、コツコツ英単語は今日の学習時間の合計（最後の学習がログインより後のとき）。新しいログインを見るときは「読み直す」を押してください。</p>`;
}
/* 生徒管理 → 先生の管理（管理者の先生だけ） */
function tTeachers(){
  return teacherLogCard() + '<p class="note" style="margin-top:12px">先生の追加・暗証番号の変更・管理者の指定は、スプレッドシートの「先生」シートで行います。</p>';
}
/* 生徒管理 → 生徒の追加（1人ずつ・名簿の貼り付け・Excel・クラスをまとめて作る） */
function tStuAdd(){
  const list = CLASSES.length ? roster(S.tcls) : [];
  const next = list.length ? Math.max(...list.map(s => s.no)) + 1 : 1;
  return `${CLASSES.length ? `<div class="form" style="margin-bottom:20px">
      <h2>生徒を1人追加</h2>
      <div class="row-inline" style="margin:10px 0 0">
        <span class="note">クラス：<b>${esc(S.tcls)}</b>（右上で選べます）</span>
        <label class="note" for="addNo">出席番号</label><input id="addNo" inputmode="numeric" value="${next}" style="width:90px">
        <button class="primary" data-act="addstu">追加</button>
      </div>
      <p class="note">パスワードは4桁の数字が自動で作られます。追加した生徒は、生徒画面のログインですぐ選べます。</p>
    </div>` : ''}${pasteCard()}${importCardFold()}${makeClassCard()}`;
}
/* 生徒管理 → 生徒一覧（パスワード・削除） */
function tStudents(){
  if (!CLASSES.length) return '<p class="muted">まだ名簿がありません。「生徒の追加」で、名簿を貼り付けるかクラスを作りましょう。</p>' + unassignedCard();
  const list = roster(S.tcls);
  const hasNames = list.some(s => s.name);
  return `<div class="row-inline"><b>${esc(S.tcls)}の生徒（${list.length}名）</b>
      <button class="btn2" data-act="pwcards" title="このクラスの氏名・パスワードを、A4 1枚に8人の切り取りカードにしてExcelで保存します">パスワードカード（Excel）</button>
      <button class="btn2" data-act="pwall">${Object.values(S.showPw).some(Boolean)?'パスワードをすべて隠す':'パスワードをすべて表示'}</button>
      <label class="tgl"><input type="checkbox" id="showNames" data-chg="names" ${S.showNames?'checked':''} ${hasNames?'':'disabled'}><span class="track"></span>氏名を表示</label>
      ${hasNames?'':'<span class="note">このクラスはまだ氏名が読み込まれていません</span>'}</div>
    <div class="stickbox">${bulkBar(list)}
    <div class="tbl"><table>
      <thead><tr><th style="width:2.5em;padding:0"><label class="selcell"><input type="checkbox" data-chg="selall" aria-label="このクラスの生徒をすべて選ぶ" ${list.length && list.every(s => S.sel.has(S.tcls + '-' + s.no)) ? 'checked' : ''}></label></th><th>出席番号</th>${S.showNames&&hasNames?'<th>氏名</th>':''}<th>ID</th><th>パスワード</th><th>多読 読了</th><th>スピーチ</th><th>最終ログイン</th><th>操作</th></tr></thead>
      <tbody>${list.map(s => { const key = S.tcls + '-' + s.no, shown = S.showPw[key];
        const done = new Set(personW(s).map(r => r.pid)).size;
        return `<tr><td style="padding:0"><label class="selcell"><input type="checkbox" data-chg="selstu" data-v="${s.no}" aria-label="${s.no}番を選ぶ" ${S.sel.has(key)?'checked':''}></label></td><td>${s.no}番</td>${S.showNames&&hasNames?`<td><b>${esc(s.name||'')}</b>${s.name?'':'<span class="muted">（未登録）</span>'}</td>`:''}<td>${esc(s.sid || '－')}</td>
          <td><span style="font-variant-numeric:tabular-nums;display:inline-block;min-width:3.2em">${shown ? `<b>${s.pw}</b>` : '••••'}</span>
            <button class="linkbtn" data-act="pw" data-v="${s.no}" style="font-size:.9rem;margin-left:6px">${shown?'隠す':'表示'}</button>
            <button class="linkbtn" data-act="pwnew" data-v="${s.no}" style="font-size:.9rem;margin-left:10px">再発行</button></td>
          <td>${done} / ${P.length}</td>
          <td>${personSp(s).filter(r => r.score!==null).length}回</td>
          <td>${fmtDT(s.lastLogin)}</td>
          <td>${S.delAsk === key
            ? `<span class="ng" style="font-size:.9rem">記録も消えます。削除しますか？</span> <button class="btn2" data-act="delyes" data-v="${s.no}" style="color:var(--stop)">削除する</button> <button class="btn2" data-act="delno">やめる</button>`
            : `<button class="btn2" data-act="del" data-v="${s.no}">削除</button>`}</td></tr>`; }).join('')}</tbody></table></div></div>
    <p class="note">生徒を足すときは「生徒の追加」のタブへ。</p>${unassignedCard()}`;
}

/* かたまりの並び → 文構造の文字（読み取ったときの書き方で書き戻す） */
function toNote(sv){
  const one = c => `${c[1]}${"'".repeat(c.d || 0)}:` + (c.k === 'c' ? `[${c.c.map(one).join(' | ')}]${c.tail}` : c.k === 'p' ? `(${c.t})${c.tail}` : c[0]);
  return sv.map(one).join(' | ');
}
/* ===== Excel（スキル「tadoku-eibun-excel」で作ったもの）から英文を登録 ===== */
function parsePassageBook(wb, file){
  const rowsOf = name => wb.Sheets[name] ? XLSX.utils.sheet_to_json(wb.Sheets[name], {header:1, defval:'', raw:false}) : null;
  const A = rowsOf('英文'), Q = rowsOf('問題');
  if (!A) return {file, items:[], fatal:'「英文」シートが見つかりません。スキルで作ったExcelを選んでください。'};
  const H = A[0].map(x => String(x).trim()), ci = n => H.indexOf(n);
  const need = ['英文番号','タイトル','英文'];
  const miss = need.filter(n => ci(n) < 0);
  if (miss.length) return {file, items:[], fatal:`「英文」シートに ${miss.join('・')} の列がありません。`};
  const map = new Map();
  A.slice(1).forEach((r, i) => {
    const code = z2h(r[ci('英文番号')]).toUpperCase().replace(/\s/g,'');
    if (!code) return;
    const how = ci('出し方') >= 0 && String(r[ci('出し方')]).trim() === '先に問題';
    if (!map.has(code)) map.set(code, {code, title:String(r[ci('タイトル')]).trim(), s:[], gs:[], q:[], errs:[], notes:[], pre:how});
    const it = map.get(code), en = String(r[ci('英文')]).trim(), note = ci('文構造') >= 0 ? String(r[ci('文構造')]).trim() : '', sv = parseNote(note);
    const row = i + 2;
    if (!en) return;
    /* 文構造は空でもよい（英文と問題だけ）。書いてあれば、書き方と英文との一致を確かめる */
    if (note && !sv) { it.errs.push(`英文シート${row}行目：文構造の書き方が違います`); return; }
    if (sv && sv.map(c=>c[0]).join(' ') !== en) it.errs.push(`英文シート${row}行目：文構造をつなげても英文と一致しません`);
    it.s.push({sv: sv || [[en, 'M']], hasSv: !!sv, note: sv ? note : '', ja: ci('和訳') >= 0 ? String(r[ci('和訳')]).trim() : ''});
    const chk = ci('要確認') >= 0 ? String(r[ci('要確認')]).trim() : '';
    if (chk) it.notes.push(`${it.s.length}文目：${chk}`);
  });
  if (Q) {
    const QH = Q[0].map(x => String(x).trim()), qi = n => QH.indexOf(n);
    Q.slice(1).forEach((r, i) => {
      const code = z2h(r[qi('英文番号')]).toUpperCase().replace(/\s/g,''), it = map.get(code);
      if (!it) return;
      const type = String(r[qi('形式')]).trim(), stage = String(r[qi('段階')]).trim(), ans = z2h(r[qi('正解')]).toUpperCase(), text = String(r[qi('問題文')]).trim();
      let q;
      if (type === '選択') { const o = ['選択肢A','選択肢B','選択肢C','選択肢D'].map(n => String(r[qi(n)] ?? '').trim()).filter(Boolean); q = {t:'mc', q:text, o, a:'ABCD'.indexOf(ans)}; if (o.length < 2 || q.a < 0 || q.a >= o.length) { it.errs.push(`問題シート${i+2}行目：選択肢（2〜4つ）と正解（A〜D）が必要です`); return; } }
      else if (type === '正誤') { if (!['T','F'].includes(ans)) { it.errs.push(`問題シート${i+2}行目：正解は T か F です`); return; } q = {t:'tf', q:text, a: ans === 'T'}; }
      else { it.errs.push(`問題シート${i+2}行目：形式は「選択」か「正誤」です`); return; }
      if (!text) { it.errs.push(`問題シート${i+2}行目：問題文が空です`); return; }
      if (stage === '概要') it.gs.push(q); else it.q.push(q);
    });
  }
  const items = [...map.values()];
  items.forEach(it => {
    /* 英文番号は確認表のプルダウンで選び直せる。最初は Excel の番号 */
    const m = it.code.match(/^([A-Z])-(\d+)$/);
    it.L = m ? m[1] : 'A'; it.N = m ? String(+m[2]) : '';
    if (!it.s.length) it.errs.push('英文がありません');
    if (!qCountIt(it)) it.errs.push('問題がありません');
    if (qCountIt(it) > Q_MAX) it.errs.push(`問題が${qCountIt(it)}問あります（${Q_MAX}問までにしてください）`);
    it.words = it.s.reduce((n,x)=>n+x.sv.map(c=>c[0]).join(' ').split(/\s+/).filter(w=>/[A-Za-z0-9]/.test(w)).length,0);
  });
  pimpCheck(items);
  return {file, items};
}
const Q_MAX = 10;   // 1つの英文の問題は10問まで（サーバーも同じ）
const qCountIt = it => it.gs.length + it.q.length;
/* 選んだ英文番号を確かめる：未選択・登録済み・同じファイルの中での重なり */
function pimpCheck(items){
  items.forEach(it => { it.code = it.L && it.N ? `${it.L}-${it.N}` : ''; });
  items.forEach(it => {
    it.codeErr = !it.code ? '英文番号を選んでください'
      : byCode(it.code) ? `${it.code} はすでに登録済みです。番号を選び直してください`
      : items.some(o => o !== it && o.code === it.code) ? `${it.code} がこのファイルの中で重なっています。番号を選び直してください` : '';
    it.dup = !!it.codeErr;
  });
}
/* 英文番号のプルダウン（登録済みの番号と、同じファイルのほかの英文が選んだ番号は選べない） */
function pimpCodeSel(it, i){
  const used = new Set(P.filter(p => p.code.split('-')[0] === it.L).map(p => +p.code.split('-')[1]));
  const taken = new Set(S.pimp.items.filter(o => o !== it && o.L === it.L && o.N).map(o => +o.N));
  const max = Math.max(30, ...used, ...taken, +it.N || 0) + 10;
  return `<div class="row-inline" style="gap:4px;flex-wrap:nowrap">
    <select data-chg="pimpL" data-i="${i}" aria-label="英文番号のアルファベット" style="width:auto">${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(L=>`<option value="${L}" ${L===it.L?'selected':''}>${esc(groupLabel(L))}</option>`).join('')}</select>
    <span aria-hidden="true">-</span>
    <select data-chg="pimpN" data-i="${i}" aria-label="英文番号の数字" style="width:auto"><option value="">－</option>${Array.from({length:max},(_,k)=>k+1).map(n => {
      const off = used.has(n) || taken.has(n);
      return `<option value="${n}" ${off?'disabled':''} ${String(n)===it.N?'selected':''}>${n}${used.has(n)?'（使用中）':taken.has(n)?'（ほかの英文）':''}</option>`; }).join('')}</select>
  </div>`;
}
async function readPassageFile(f){
  try { const wb = XLSX.read(await f.arrayBuffer(), {type:'array'}); S.pimp = parsePassageBook(wb, f.name); }
  catch (e) { S.pimp = {file:f.name, items:[], fatal:'ファイルを読み込めませんでした。Excel（.xlsx）を選んでください。'}; }
  render();
}
/* ===== 英文の登録：3つの方法（Excelから／かんたん入力／AIで作る）。どれも最後は同じ確認表から登録する ===== */
/* 「AIで作る」（passageAiCard）は一旦使わない。戻すときは ['ai','AIで作る（文構造・和訳つき）'] を足す */
const REG_WAYS = [['simple','かんたん入力（英文と問題だけ）'], ['excel','Excelから']];
function passageWayTabs(){
  return `<div class="row-inline" role="tablist" aria-label="登録の方法" style="margin:0 0 14px;gap:8px">${REG_WAYS.map(([k,l]) =>
    `<button class="${S.regWay===k?'primary':'btn2'}" role="tab" aria-selected="${S.regWay===k}" data-act="regway" data-v="${k}">${l}</button>`).join('')}</div>`;
}
function passageExcelCard(){
  return `<div class="form imp" style="max-width:none;margin-bottom:22px">
    <h2>Excelから登録</h2>
    <p class="note">Claudeのスキル「tadoku-eibun-excel」で作ったExcelを読み込みます（文構造・和訳・問題がまとめて登録されます）。1つのファイルに複数の英文が入っていてもかまいません。</p>
    <p class="note">同じ形のExcelなら、「文構造」「和訳」の列が空でも登録できます。問題は「段階」が<b>概要＝本文を隠して答える</b>、<b>詳細＝本文を見て答える</b>で、合わせて1〜${Q_MAX}問です。</p>
    <label class="drop" id="pdrop" for="pFile">
      <input type="file" id="pFile" accept=".xlsx" data-chg="pfile">
      <b>Excelを選ぶ</b><span class="note">またはここにドラッグ＆ドロップ</span>
    </label>
  </div>`;
}
/* 問題の一覧（確認表の中身・かんたん入力のプレビュー） */
const qListHtml = (gs, qs, pre) => (pre ? [] : gs).map(q => [q,'本文を隠して']).concat((pre ? [...gs, ...qs] : qs).map(q => [q,'本文を見て'])).map(([q,lb],i) =>
  `<div class="pair"><div>問${i+1}（${lb}）　${esc(q.q)}</div><div class="ans-line">${q.t==='mc'?q.o.map((o,j)=>`${'ABCD'[j]}．${esc(o)}`).join('　')+'<br>':''}正解：<b>${esc(ansText(q,q.a))}</b></div></div>`).join('');
const preSel = (it, i) => `<select data-chg="pimpPre" data-i="${i}" aria-label="問題の出し方" style="width:auto;font-size:.9rem">
  <option value="" ${it.pre?'':'selected'}>読んでから問題</option><option value="1" ${it.pre?'selected':''}>先に問題を読む</option></select>`;
function passageConfirmCard(){
  const I = S.pimp;
  const okN = I.items ? I.items.filter(it => !it.errs.length && !it.codeErr).length : 0;
  return `<div class="form imp" style="max-width:none;margin-bottom:22px">
    <h2>登録する前の確認</h2>
    <div class="impres" style="margin-top:6px">
      ${I.fatal ? `<p class="ng">${esc(I.fatal)}</p><div class="row-inline"><button class="btn2" data-act="pimpcancel">やめる</button></div>` : `
      <p><b>${esc(I.file)}</b>：英文 ${I.items.length}本を読み取りました。</p>
      <div class="tbl"><table><thead><tr><th>英文番号</th><th>タイトル</th><th class="c">文</th><th class="c">語数</th><th class="c">問題<br><small>隠す＋見る</small></th><th>出し方</th><th>状態</th></tr></thead><tbody>
        ${I.items.map((it, i) => `<tr><td>${pimpCodeSel(it, i)}</td><td>${esc(it.title)}</td><td class="c">${it.s.length}</td><td class="c">${it.words}</td><td class="c">${it.pre?`${qCountIt(it)}（全部 見る）`:`${it.gs.length}＋${it.q.length}`}</td>
          <td>${it.pattern ? `<span class="note">${esc(it.pattern)}</span>` : preSel(it, i)}</td>
          <td style="white-space:normal;min-width:16em">${it.errs.length ? `<span class="ng">登録できません</span><br><small>${it.errs.slice(0,4).map(esc).join('<br>')}</small>`
            : it.codeErr ? `<span class="ng">${esc(it.codeErr)}</span>` : '<span class="ok">登録できます</span>'}
            ${it.notes.length?`<br><small class="muted">要確認：${it.notes.slice(0,4).map(esc).join('／')}${it.notes.length>4?` ほか${it.notes.length-4}件`:''}</small>`:''}
            ${!it.errs.length && !it.s.some(x=>x.hasSv)?`<br><small class="muted">文構造なし（復習モードは本文${it.s.some(x=>x.ja)?'・和訳':''}と読み上げ）</small>`:''}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="note" style="margin:8px 0 0">英文番号は、左のプルダウンで選び直せます。「使用中」の番号は選べません。「出し方」：<b>読んでから問題</b>＝読む→（本文を隠す問題）→本文を見る問題、<b>先に問題を読む</b>＝読む前に問題を見せ、読み終わったら本文を見ながら全部答える。</p>
      ${I.items.filter(it => !it.errs.length).map(it => `<details><summary>${esc(it.code || '（番号未選択）')}　${esc(it.title)} の中身を確認</summary>
        ${it.s.some(x=>x.hasSv)?`<div style="margin:10px 0">${(markBook(it.s), svLegend(it.s))}</div>`:''}
        ${it.s.map((x,i) => `<div class="sent" style="grid-template-columns:2.2em 1fr"><b class="muted">${i+1}</b><div>${x.hasSv?`<div class="svoc">${x.sv.map(c => chunkHtml(c)).join('')}</div>`:`<div class="plain">${esc(x.sv[0][0])}</div>`}${x.ja?`<div class="jline">${esc(x.ja)}</div>`:''}</div></div>`).join('')}
        ${qListHtml(it.gs, it.q, it.pre)}
      </details>`).join('')}
      <div class="row-inline" style="margin:12px 0 0"><button class="primary" data-act="pimpapply" ${okN?'':'disabled'}>${okN}本を登録する</button><button class="btn2" data-act="pimpcancel">${I.src==='simple'?'入力にもどる':'やめる'}</button></div>`}
    </div>
  </div>`;
}

/* ----- かんたん入力：英文を貼り付け、問題を1問ずつ入れる（文構造・和訳なし） ----- */
/* 出題のパターン（あとで増やすときは、ここに足す）。gist：概要の問題（本文を隠して1問）があるか */
const SQ_PATTERNS = [
  {k:'gist', name:'概要1問＋詳細', gist:true, flow:['英文を読む', '概要 1問<small>本文を隠して</small>', '詳細 数問<small>本文を見ながら</small>'],
   note:'読み終わったら英文を消して、まず内容をざっくり問う1問。そのあと本文を見ながら細かいところを答えます。'},
  {k:'detail', name:'詳細だけ', gist:false, flow:['英文を読む', '詳細 数問<small>本文を見ながら</small>'],
   note:'読み終わったら、本文を見ながら問題に答えます。'}
];
function simpleDraft(){
  /* qtext：問題をまとめて書く欄。ans：プレビューで押した正解（問題の順に。選択は 0〜3、正誤は true/false） */
  if (!S.simple) S.simple = {pattern:'gist', title:'', text:'', qtext:'', ans:[], ja:''};
  return S.simple;
}
const sqPat = () => SQ_PATTERNS.find(x => x.k === S.simple.pattern) || SQ_PATTERNS[0];
/* 問題の欄を読み取る。空の行で問題を区切り、1行目が問題文、2行目からが選択肢（2〜4つ）。
   先頭の番号（1. 問1 Q1 など）と選択肢の記号（A. (A) ア. ① など）は外す。
   選択肢が「T」「F」の2つなら正誤問題として登録する（生徒画面は「正しい（T）／誤り（F）」） */
function parseQText(text){
  const blocks = String(text || '').replace(/\r/g, '').split(/\n\s*\n/).map(b => b.split('\n').map(l => l.trim()).filter(Boolean)).filter(b => b.length);
  return blocks.map(lines => {
    const q = (lines[0] || '').replace(/^(?:(?:問|Q)\s*\d+\s*[.．、)）:：]?|[(（]?\d+[.．、)）:：])\s*/i, '').trim();
    const o = lines.slice(1).map(l => l.replace(/^[(（]?(?:[A-DＡ-Ｄa-dａ-ｄ]|[ア-エ]|[①-④]|[1-4１-４])[)）.．:：、]\s*/, '').replace(/^[(（](?:[A-Da-d]|[ア-エ])[)）]\s*/, '').trim());
    const tf = o.length === 2 && z2h(o[0]).toUpperCase() === 'T' && z2h(o[1]).toUpperCase() === 'F';
    const x = {q, o, t: tf ? 'tf' : 'mc', err:'', a:null};
    if (!q) x.err = '問題文がありません';
    else if (o.length < 2) x.err = '選択肢を2〜4つ、問題文の次の行から1行ずつ書いてください';
    else if (o.length > 4) x.err = `選択肢が${o.length}つあります（4つまで）`;
    return x;
  });
}
/* 読み取った問題に、プレビューで押した正解を合わせる（正誤問題は T＝0・F＝1 で押す） */
function sqQuestions(){
  const D = S.simple;
  return parseQText(D.qtext).map((x, i) => {
    const a = D.ans[i];
    if (typeof a === 'number' && a < x.o.length) x.a = x.t === 'tf' ? a === 0 : a;
    return x;
  });
}
/* 英文を文に分ける（. ! ? のあと。Mr. などの後では分けない） */
function splitSentences(text){
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (!t) return [];
  const out = []; let cur = '';
  t.split(' ').forEach((w, i, a) => {
    cur += (cur ? ' ' : '') + w;
    const next = a[i + 1];
    if (/[.!?]["'”’)\]]*$/.test(w) && !/^(Mr|Mrs|Ms|Dr|St|Mt|vs|etc|e\.g|i\.e|No)\.$/i.test(w) && (!next || /^["“‘'(\[]?[A-Z0-9]/.test(next))) { out.push(cur); cur = ''; }
  });
  if (cur) out.push(cur);
  return out;
}
/* 和訳を英文の文に合わせる：1行1文。1行だけなら「。！？」で分ける。多すぎる分は最後の文につける */
function sqJaList(n){
  let lines = String(S.simple.ja || '').replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length === 1 && n > 1) lines = lines[0].split(/(?<=[。！？!?])/).map(l => l.trim()).filter(Boolean);
  const out = Array.from({length:n}, (_, i) => lines[i] || '');
  if (n && lines.length > n) out[n-1] = lines.slice(n-1).join('');
  return {list: out, count: lines.length};
}
function sqJaPreview(){
  const sents = splitSentences(S.simple.text), n = sents.length;
  if (!String(S.simple.ja || '').trim()) return '<p class="note" style="margin:8px 0 0">和訳を書くと、ここに英文との組み合わせが出ます。</p>';
  if (!n) return '<p class="note" style="margin:8px 0 0">先に英文を入れてください。</p>';
  const J = sqJaList(n);
  return `<p class="${J.count === n ? 'ok' : 'ng'}" style="margin:8px 0 4px;font-size:.9rem">英文 ${n}文 ／ 和訳 ${J.count}文${J.count === n ? '（そろっています）' : J.count < n ? '：和訳が足りない文は、和訳なしになります' : '：多い分は最後の文につなげます'}</p>
    ${sents.map((en, i) => `<div class="pair" style="padding:6px 0"><div class="e" style="font-size:.9rem">${i+1}. ${esc(en)}</div><div class="j" style="font-size:.9rem">${J.list[i] ? esc(J.list[i]) : '<span class="muted">（和訳なし）</span>'}</div></div>`).join('')}`;
}
function refreshSqJa(){ const box = document.getElementById('sqJaPrev'); if (box) box.innerHTML = sqJaPreview(); }
/* 問題のプレビュー（選択肢を押して正解を選ぶ） */
function sqPreview(){
  const D = S.simple, pat = sqPat(), qs = sqQuestions();
  if (!qs.length) return '<p class="note" style="margin:8px 0 0">問題を書くと、ここにプレビューが出ます。</p>';
  const need = pat.gist ? 2 : 1;
  const head = `<p class="note" style="margin:8px 0 4px">${qs.length}問を読み取りました${pat.gist ? `（問1が概要、問2〜が詳細）` : '（すべて詳細）'}。${qs.some(x => x.a === null && !x.err) ? '<b>選択肢を押して、正解を選んでください。</b>' : ''}</p>
    ${qs.length < need ? `<p class="ng" style="margin:0 0 4px">「${esc(pat.name)}」は、問題が${need}問以上いります。</p>` : ''}${qs.length > Q_MAX ? `<p class="ng" style="margin:0 0 4px">問題は${Q_MAX}問までです（今 ${qs.length}問）。</p>` : ''}`;
  return head + qs.map((x, i) => {
    const gist = pat.gist && i === 0;
    const btn = (v, label, on) => `<button class="opt sqopt" data-act="sq_pick" data-q="${i}" data-v="${v}" aria-pressed="${on}">${label}</button>`;
    return `<div class="qedit" style="border-left:4px solid ${gist ? 'var(--stop)' : 'var(--accent)'}">
      <div class="row-inline" style="margin:0;gap:8px"><b>問${i+1}</b><span class="sqsec ${gist ? 'hide' : 'show'}" style="margin:0;padding:2px 8px;font-size:.8rem">${gist ? '概要（本文を隠して）' : '詳細（本文を見ながら）'}</span>${x.err ? '' : `<span class="note">${x.t === 'mc' ? `選択（${x.o.length}つ）` : '正誤（T/F）'}</span>`}
        ${x.a === null ? (x.err ? '' : '<span class="ng" style="font-size:.85rem">正解が未選択</span>') : `<span class="ok" style="font-size:.85rem">正解：${x.t === 'mc' ? 'ABCD'[x.a] : x.a ? 'T' : 'F'}</span>`}</div>
      ${x.err ? `<p class="ng" style="margin:6px 0 0">${esc(x.err)}</p>` : `<div style="margin:6px 0">${esc(x.q)}</div>
      <div class="opts${x.t === 'tf' ? ' tf' : ''}">${x.t === 'mc' ? x.o.map((o, j) => btn(j, `${'ABCD'[j]}．${esc(o)}`, x.a === j)).join('') : btn(0, '正しい（T）', x.a === true) + btn(1, '誤り（F）', x.a === false)}</div>`}
    </div>`;
  }).join('');
}
function refreshSq(){ const box = document.getElementById('sqPrev'); if (box) box.innerHTML = sqPreview(); else render(); }
/* 出題パターンを選ぶカード（流れを図で見せる） */
function sqPatternPicker(){
  return `<div class="sqpats" role="radiogroup" aria-label="出題のパターン">${SQ_PATTERNS.map(x => `<button class="sqpat${S.simple.pattern===x.k?' on':''}" role="radio" aria-checked="${S.simple.pattern===x.k}" data-act="sq_pat" data-v="${x.k}">
      <span class="sqpat-h"><span class="sqdot" aria-hidden="true"></span>${esc(x.name)}</span>
      <span class="sqflow">${x.flow.map((f, i) => `${i?'<span class="sqarrow" aria-hidden="true">→</span>':''}<span class="sqstep${i===0?' read':f.includes('隠して')?' hide':' show'}">${f}</span>`).join('')}</span>
      <span class="note">${esc(x.note)}</span></button>`).join('')}</div>`;
}
const SQ_EXAMPLE = 'What is the story mainly about?\nA trip to Kyoto\nA school festival\nA new friend\n\nKen went to the station by bus.\nT\nF\n\nWhere did they eat lunch?\nAt a park\nAt a restaurant\nAt home';
function passageSimpleCard(){
  const D = simpleDraft(), pat = sqPat(), sents = splitSentences(D.text);
  const words = sents.join(' ').split(/\s+/).filter(w => /[A-Za-z0-9]/.test(w)).length;
  return `<div class="form imp" style="max-width:none;margin-bottom:22px">
    <h2>かんたん入力（英文と問題だけ）</h2>
    <p class="note">文構造（SVOC）は入れずに、英文と問題（と、あれば和訳）を登録します。生徒の復習モードは「本文・読み上げ・もう一度計測」（和訳を入れたら和訳も）になります。</p>
    <h3 style="margin:14px 0 6px">① 出題のパターン</h3>
    ${sqPatternPicker()}
    <h3 style="margin:18px 0 6px">② 英文</h3>
    <div><label class="f" for="sqTitle">タイトル</label><input id="sqTitle" data-inp="sq_title" value="${esc(D.title)}" placeholder="例：My Summer Vacation"></div>
    <div style="margin-top:10px"><label class="f" for="sqText">英文（WordやPDFからそのまま貼り付けてかまいません）</label>
      <textarea id="sqText" data-inp="sq_text" rows="8" class="pastebox" placeholder="英文を貼り付けます">${esc(D.text)}</textarea>
      <p class="note" id="sqInfo" style="margin:4px 0 0">${sents.length ? `${sents.length}文・${words}語として登録します（文の区切りは読み上げに使います）。` : ''}</p></div>
    <h3 style="margin:18px 0 4px">③ 問題</h3>
    <p class="note" style="margin:0 0 6px">問題と問題のあいだは<b>空の行</b>で区切ります。1行目が問題文、2行目から選択肢（2〜4つ）を1行ずつ。正誤問題は、選択肢を「T」「F」の2行にします。正解は、右のプレビューで選択肢を押して選びます。${pat.gist ? '<b>最初の1問が概要の問題</b>（本文を隠して答える）、2問目からが詳細の問題です。' : ''}</p>
    <div class="sqcols">
      <div><textarea id="sqQ" data-inp="sq_qtext" rows="14" class="pastebox" placeholder="${esc(SQ_EXAMPLE)}">${esc(D.qtext)}</textarea></div>
      <div id="sqPrev" aria-live="polite">${sqPreview()}</div>
    </div>
    <h3 style="margin:18px 0 4px">④ 復習用の和訳（任意）</h3>
    <p class="note" style="margin:0 0 6px">生徒が復習モードで見る和訳です。英文1文ごとに1行で書きます（「。」で終わる文をまとめて貼り付けても、自動で1文ずつに分けます）。空のままでもかまいません。</p>
    <div class="sqcols">
      <div><textarea id="sqJa" data-inp="sq_ja" rows="8" class="pastebox" placeholder="和訳を貼り付けます（1文ごとに1行）">${esc(D.ja || '')}</textarea></div>
      <div id="sqJaPrev" aria-live="polite">${sqJaPreview()}</div>
    </div>
    <div class="row-inline" style="margin-top:14px"><button class="primary" data-act="sq_check">確認する</button><button class="btn2" data-act="sq_clear">入力を消す</button></div>
  </div>`;
}
/* かんたん入力 → 確認表の形 */
function simpleToItem(){
  const D = S.simple, pat = sqPat(), errs = [], sents = splitSentences(D.text);
  if (!sents.length) errs.push('英文を入れてください');
  const all = sqQuestions(), need = pat.gist ? 2 : 1;
  if (!all.length) errs.push('問題を書いてください');
  else if (all.length < need) errs.push(`「${pat.name}」は、問題が${need}問以上いります`);
  if (all.length > Q_MAX) errs.push(`問題は${Q_MAX}問までです`);
  all.forEach((x, i) => {
    if (x.err) errs.push(`問${i+1}：${x.err}`);
    else if (x.a === null) errs.push(`問${i+1}：正解を選んでください（プレビューの選択肢を押す）`);
  });
  const qobj = x => x.t === 'tf' ? {t:'tf', q:x.q, a:x.a} : {t:'mc', q:x.q, o:x.o, a:x.a};
  const gs = pat.gist ? all.slice(0, 1).map(qobj) : [];
  const qs = (pat.gist ? all.slice(1) : all).map(qobj);
  const ja = sqJaList(sents.length).list;
  const it = {code:'', title:D.title.trim() || '（タイトルなし）', s: sents.map((en, i) => ({sv:[[en,'M']], hasSv:false, ja: ja[i] || ''})),
    gs, q: qs, errs, notes:[], pre:false, pattern:pat.name};
  it.words = sents.join(' ').split(/\s+/).filter(w => /[A-Za-z0-9]/.test(w)).length;
  const L = (P.length ? P.slice().sort(wpmCmp)[P.length-1].code.split('-')[0] : 'A');
  it.L = L; it.N = String(Math.max(0, ...P.filter(p => p.code.split('-')[0] === L).map(p => +p.code.split('-')[1])) + 1);
  return it;
}

/* ----- AIで作る：指示文をコピー → ChatGPT・Gemini・Claude などに英文と一緒に渡す → 返事（JSON）を貼り付ける ----- */
function aiPrompt(){
  const A = S.ai;
  const parts = [];
  parts.push('あなたは高校英語の教材を作る先生のアシスタントです。下の【英文】から、多読（速読）アプリに登録するデータを作ってください。');
  parts.push('');
  parts.push('# 作るもの');
  parts.push('- 英文を1文ずつに分ける（英文の文字・記号は一切変えない。改行は空白にする）');
  if (A.sv) parts.push('- 各文の文構造：「役割:語句」を「 | 」でつなぐ。役割は S（主語）・V（動詞）・O（目的語）・C（補語）・M（修飾語）・SV（I’m などの短縮形）。語句を半角スペースでつなぐと、元の文と完全に一致すること（例：S:Many people | V:keep | O:cats | M:as pets.）');
  if (A.ja) parts.push('- 各文の自然な和訳');
  parts.push(`- 問題：「本文を隠して答える問題（stage: "概要"）」を${A.gn}問、「本文を見て答える問題（stage: "詳細"）」を${A.dn}問`);
  parts.push(`  - 概要の問題：英文全体の内容をざっくり問う。詳細の問題：本文の細かい内容を問う`);
  parts.push(`  - 形式：${A.type==='mc'?'4択（type: "選択"、choices に4つ、answer は A〜D）':A.type==='tf'?'正誤（type: "正誤"、choices は空、answer は T か F）':'4択（type: "選択"）と正誤（type: "正誤"）をまぜる'}`);
  parts.push(`  - 問題文と選択肢は${A.lang==='en'?'英語':'日本語'}で書く`);
  parts.push('');
  parts.push('# 出力の形（これ以外の文は書かず、JSONだけを1つのコードブロックで出す）');
  parts.push('```json');
  parts.push(JSON.stringify({title:'英文のタイトル（英語）', sentences:[{en:'1文目の英文', ...(A.sv?{sv:'S:... | V:... | O:...'}:{}), ...(A.ja?{ja:'1文目の和訳'}:{})}],
    questions:[{stage:'概要', type:'選択', q:'問題文', choices:['A','B','C','D'], answer:'A'}, {stage:'詳細', type:'正誤', q:'問題文', choices:[], answer:'T'}]}, null, 2));
  parts.push('```');
  parts.push('');
  parts.push('【英文】');
  parts.push('（ここに英文を貼り付ける）');
  return parts.join('\n');
}
function passageAiCard(){
  if (!S.ai) S.ai = {sv:true, ja:true, gn:1, dn:3, type:'mix', lang:'en', text:''};
  const A = S.ai, num = (k, v) => `<select data-chg="ai_set" data-k="${k}" style="width:auto">${[0,1,2,3,4,5].map(n=>`<option ${n===v?'selected':''}>${n}</option>`).join('')}</select>`;
  return `<div class="form imp" style="max-width:none;margin-bottom:22px">
    <h2>AIで作る（文構造・和訳つきでも、問題だけでも）</h2>
    <ol class="steps3">
      <li><b>作るものを選ぶ</b>
        <span class="optrow">
          <label class="note" style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" data-chg="ai_set" data-k="sv" ${A.sv?'checked':''} style="width:auto;margin:0">文構造（SVOC）</label>
          <label class="note" style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" data-chg="ai_set" data-k="ja" ${A.ja?'checked':''} style="width:auto;margin:0">和訳</label>
          <span class="note">本文を隠す問題 ${num('gn', A.gn)} 問</span><span class="note">本文を見る問題 ${num('dn', A.dn)} 問</span>
          <select data-chg="ai_set" data-k="type" style="width:auto"><option value="mix" ${A.type==='mix'?'selected':''}>選択と正誤</option><option value="mc" ${A.type==='mc'?'selected':''}>選択だけ</option><option value="tf" ${A.type==='tf'?'selected':''}>正誤だけ</option></select>
          <select data-chg="ai_set" data-k="lang" style="width:auto"><option value="en" ${A.lang==='en'?'selected':''}>問題は英語</option><option value="ja" ${A.lang==='ja'?'selected':''}>問題は日本語</option></select>
        </span></li>
      <li><b>指示文をコピーして、AIに渡す</b><span class="note">ChatGPT・Gemini・Claude などに貼り付け、最後の「（ここに英文を貼り付ける）」を英文に置きかえて送ります。</span>
        <button class="btn2" data-act="ai_copy">指示文をコピー</button></li>
      <li><b>AIの返事を貼り付ける</b><span class="note">返ってきたJSON（{ から } まで。コードブロックごとでもよい）を下に貼り付けて「確認する」。文構造と英文が合っているかは、ここで確かめます。</span></li>
    </ol>
    <textarea id="aiText" data-inp="ai_text" rows="8" class="pastebox" placeholder="AIの返事を貼り付けます">${esc(A.text)}</textarea>
    <div class="row-inline" style="margin-top:10px"><button class="primary" data-act="ai_check">確認する</button></div>
    <details style="margin-top:10px"><summary>指示文の中身を見る</summary><pre style="white-space:pre-wrap;font-size:.85rem;background:var(--bg);padding:10px;border-radius:6px">${esc(aiPrompt())}</pre></details>
  </div>`;
}
/* AIの返事（JSON）→ 確認表の形。1本でも、{passages:[…]} や配列でもよい */
function parseAiResult(text){
  let t = String(text || '').replace(/```(?:json)?/gi, '').trim();
  const a = Math.min(...['{','['].map(c => { const i = t.indexOf(c); return i < 0 ? Infinity : i; }));
  const b = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if (!Number.isFinite(a) || b < a) return {file:'AIの返事', items:[], fatal:'JSON が見つかりません。AIの返事の { から } までを貼り付けてください。'};
  let d;
  try { d = JSON.parse(t.slice(a, b + 1).replace(/[“”]/g, '"')); }
  catch (e) { return {file:'AIの返事', items:[], fatal:'JSON として読めませんでした。途中で切れていないか確かめて、もう一度貼り付けてください。'}; }
  const list = Array.isArray(d) ? d : Array.isArray(d.passages) ? d.passages : [d];
  const items = list.map((x, k) => {
    const it = {code:'', title:String(x.title || '').trim() || '（タイトルなし）', s:[], gs:[], q:[], errs:[], notes:[], pre:false};
    (Array.isArray(x.sentences) ? x.sentences : []).forEach((y, i) => {
      const en = String(y.en || '').replace(/\s+/g, ' ').trim(), note = String(y.sv || '').trim(), sv = note ? parseNote(note) : null;
      if (!en) return;
      /* AIの文構造は英文と少しずれることがある。登録は止めず、その文だけ文構造なしにして知らせる */
      if (note && !sv) it.notes.push(`${i+1}文目は文構造の書き方が違うので、文構造なしで登録します`);
      else if (sv && sv.map(c=>c[0]).join(' ') !== en) it.notes.push(`${i+1}文目は文構造が英文と合わないので、文構造なしで登録します`);
      it.s.push({sv: sv && sv.map(c=>c[0]).join(' ') === en ? sv : [[en,'M']], hasSv: !!sv && sv.map(c=>c[0]).join(' ') === en, ja:String(y.ja || '').trim()});
    });
    (Array.isArray(x.questions) ? x.questions : []).forEach((y, i) => {
      const text = String(y.q || '').trim(), ans = z2h(y.answer).toUpperCase(), type = String(y.type || '').trim();
      let q;
      if (!text) { it.errs.push(`問題${i+1}：問題文が空です`); return; }
      if (type === '正誤' || ans === 'T' || ans === 'F') { if (!['T','F'].includes(ans)) { it.errs.push(`問題${i+1}：正解は T か F です`); return; } q = {t:'tf', q:text, a: ans === 'T'}; }
      else { const o = (Array.isArray(y.choices) ? y.choices : []).map(c => String(c).replace(/^[A-D][.．:：)]\s*/, '').trim()).filter(Boolean).slice(0, 4);
        q = {t:'mc', q:text, o, a:'ABCD'.indexOf(ans)};
        if (o.length < 2 || q.a < 0 || q.a >= o.length) { it.errs.push(`問題${i+1}：選択肢（2〜4つ）と正解（A〜D）が必要です`); return; } }
      (String(y.stage || '').trim() === '概要' ? it.gs : it.q).push(q);
    });
    if (!it.s.length) it.errs.push('英文がありません');
    if (!qCountIt(it)) it.errs.push('問題がありません');
    if (qCountIt(it) > Q_MAX) it.errs.push(`問題が${qCountIt(it)}問あります（${Q_MAX}問までにしてください）`);
    it.words = it.s.reduce((n,x)=>n+x.sv.map(c=>c[0]).join(' ').split(/\s+/).filter(w=>/[A-Za-z0-9]/.test(w)).length,0);
    const L = (P.length ? P.slice().sort(wpmCmp)[P.length-1].code.split('-')[0] : 'A');
    it.L = L; it.N = String(Math.max(0, ...P.filter(p => p.code.split('-')[0] === L).map(p => +p.code.split('-')[1])) + 1 + k);
    return it;
  });
  pimpCheck(items);
  return {file:'AIの返事', items, src:'ai'};
}
/* ===== 登録済みの英文の編集（タイトル・文構造・和訳） ===== */
const svText = sv => sv.map(c => c[0]).join(' ');
/* 英文をまとめて削除するための帯（いつも出しておく。出たり消えたりすると表がずれるため） */
function pbulkBar(){
  const sel = P.filter(p => S.psel.has(p.id)).sort(wpmCmp);
  const names = sel.slice(0, 15).map(p => p.code).join('、') + (sel.length > 15 ? ` ほか${sel.length - 15}本` : '');
  const n = new Set(ALL_W.filter(r => sel.some(p => p.id === r.pid)).map(r => r.sid || r.cls + '-' + r.no)).size;
  return `<div class="row-inline" role="region" aria-label="選んだ英文" style="margin:10px 0;padding:10px 12px;border:1px solid var(--line);border-radius:6px;background:var(--paper);gap:8px 12px;min-height:3.4em;position:sticky;top:0;z-index:5;box-shadow:0 4px 12px rgba(0,0,0,.08)">
    ${!sel.length ? '<span class="note">左のチェック欄で英文を選ぶと、まとめて削除できます。</span><button class="btn2" disabled>選んだ英文を削除</button>' : `
    <b>${sel.length}本を選択中</b><span class="note">${esc(names)}</span>
    ${S.pbulkAsk
      ? `<span class="ng" style="font-size:.9rem">${sel.length}本の英文と問題${n ? `、${n}人分の記録` : ''}が消えます。削除しますか？</span>
         <button class="btn2" data-act="pbulkyes" style="color:var(--stop)">${sel.length}本を削除する</button><button class="btn2" data-act="pbulkno">やめる</button>`
      : `<button class="btn2" data-act="pbulkask" style="color:var(--stop)">選んだ英文を削除</button><button class="btn2" data-act="pselclear">選ぶのをやめる</button>`}`}
  </div>`;
}
/* チェックを押したときは、表を描き直さず帯とチェック欄だけを合わせる */
function refreshPbulk(){
  const bar = document.querySelector('[aria-label="選んだ英文"]');
  if (!bar) { render(); return; }
  bar.outerHTML = pbulkBar();
  document.querySelectorAll('[data-chg=psel]').forEach(c => { c.checked = S.psel.has(+c.dataset.v); });
  const all = document.querySelector('[data-chg=pselall]');
  if (all) all.checked = P.length > 0 && P.every(p => S.psel.has(p.id));
}
function passageListCard(){
  const list = P.slice().sort(wpmCmp);
  return `<div class="form imp" style="max-width:none;margin-bottom:22px">
    <h2>登録済みの英文</h2>
    <p class="note">「編集」を押すと、タイトル・文構造（SVOC）・和訳を直せます（文構造は空のままでもかまいません）。「削除」を押すと、英文と問題、その英文の生徒の記録が消えます（確認が出ます）。左のチェック欄で選ぶと、まとめて削除できます。</p>
    ${pbulkBar()}
    <div class="tbl"><table><thead><tr><th style="width:2.5em;padding:0"><label class="selcell"><input type="checkbox" data-chg="pselall" aria-label="英文をすべて選ぶ" ${list.length && list.every(p => S.psel.has(p.id)) ? 'checked' : ''}></label></th><th>英文番号</th><th>タイトル</th><th class="c">文</th><th class="c">語数</th><th class="c">問題</th><th class="c">読了</th><th></th></tr></thead><tbody>
      ${list.map(p => { const n = new Set(ALL_W.filter(r=>r.pid===p.id).map(r=>r.sid || r.cls+'-'+r.no)).size;
        return `<tr><td style="padding:0"><label class="selcell"><input type="checkbox" data-chg="psel" data-v="${p.id}" aria-label="${esc(p.code)}を選ぶ" ${S.psel.has(p.id)?'checked':''}></label></td><td class="code">${esc(p.code)}</td><td>${esc(p.title)}</td><td class="c">${p.s.length}</td><td class="c">${p.words}</td>
        <td class="c">${qCount(p)}問${p.pre?'<br><small class="muted">先に問題</small>':''}</td><td class="c">${new Set(records.filter(r=>r.pid===p.id).map(r=>r.cls+'-'+r.no)).size}人</td>
        <td style="white-space:nowrap">${S.pdelAsk === p.id
          ? `<span class="ng" style="font-size:.9rem">${esc(p.code)} を削除しますか？${n ? `（${n}人分の記録も消えます）` : ''}</span> <button class="btn2" data-act="pdelyes" data-v="${p.id}" style="color:var(--stop)">削除する</button> <button class="btn2" data-act="pdelno">やめる</button>`
          : `<button class="btn2" data-act="pedit" data-v="${p.id}">編集</button> <button class="btn2" data-act="pdel" data-v="${p.id}" style="color:var(--stop)">削除</button>`}</td></tr>`; }).join('')}
    </tbody></table></div>
  </div>`;
}
function passageEditor(){
  const E = S.pedit, p = byId(E.pid);
  const bad = E.sents.filter(x => !x.sv.length).length;
  const changed = E.sents.filter((x,i) => x.sv.length && svText(x.sv) !== p.s[i].en).length;
  return `<div class="form imp" style="max-width:none">
    <div class="row-inline" style="margin:0"><button class="btn2" data-act="peditcancel">← 一覧へ戻る</button><h2 style="margin:0">${esc(p.code)} の編集</h2></div>
    <div><label class="f" for="petitle">タイトル</label><input id="petitle" data-inp="petitle" value="${esc(E.title)}"></div>
    <div style="margin:4px 0">${svLegend(E.sents)}</div>
    <p class="note" style="margin:0">文構造は「役割:語句」を「 | 」で区切って書きます。役割は S・V・O・C・M・SV と to do・do・doing・done。<br>
      本の書き方：句は <code>M:(in the morning).</code>、節は <code>M:[M&#39;:When | S&#39;:I | V&#39;:got | M&#39;:home],</code> のように ( ) と [ ] でくくり、節の中の役割に &#39; を付けます（節の中の節は &#39;&#39;）。<br>
      前の書き方（<code>S:Ken | V:got | O:a new bike | M:last Sunday.</code>）も使えます。</p>
    ${E.sents.map((x,i) => `<div class="sent" style="grid-template-columns:2.2em 1fr">
      <b class="muted">${i+1}</b>
      <div>
        <div class="svoc" id="ppv${i}">${!x.hasSv ? `<span class="plain">${esc(svText(x.sv))}</span>` : x.sv.length ? x.sv.map(c => chunkHtml(c, noteIsBook(x.sv))).join('') : '<span class="ng" style="font-size:.9rem">書き方を確認してください</span>'}</div>
        <p class="ng" id="pdiff${i}" style="font-size:.85rem;margin:6px 0 0">${x.sv.length && svText(x.sv) !== p.s[i].en ? '英文が元と変わっています（語数が変わるとWPMの計算も変わります）' : ''}</p>
        <label class="note" for="pnt${i}" style="display:block;margin-top:8px">文構造</label>
        <input id="pnt${i}" data-inp="pnote" data-i="${i}" value="${esc(x.note)}" style="font-family:ui-monospace,Menlo,monospace;font-size:.9rem">
        <label class="note" for="pja${i}" style="display:block;margin-top:8px">和訳</label>
        <input id="pja${i}" data-inp="pja" data-i="${i}" value="${esc(x.ja)}">
      </div></div>`).join('')}
    <div class="row-inline" style="margin:8px 0 0">
      <button class="primary" data-act="peditsave">保存する</button><button class="btn2" data-act="peditcancel">やめる</button>
      <span class="note" id="pestat">${bad ? `<span class="ng">${bad}文の文構造に書き方の誤りがあります</span>` : changed ? `<span class="ng">${changed}文で英文が元と変わっています</span>` : ''}</span>
    </div>
  </div>`;
}
function tRegister(){
  if (S.pimp) return passageConfirmCard();
  return passageWayTabs() + ({excel:passageExcelCard, simple:passageSimpleCard}[S.regWay] || passageSimpleCard)();
}
/* 英文の編集（登録済みの英文の一覧 → 編集） */
function tPassEdit(){
  if (S.pedit) return passageEditor();
  return groupCard() + (P.length ? passageListCard() : '<p class="muted">まだ英文が登録されていません。「英文の登録」タブから登録しましょう。</p>');
}
/* 英文の分類：アルファベットごとの名前（使っている記号と、名前のある記号を出す） */
function groupCard(){
  const used = [...new Set([...P.map(p => p.code.split('-')[0]), ...Object.keys(GROUPS)])].sort();
  const free = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter(L => !used.includes(L));
  return `<div class="form imp" style="max-width:none;margin-bottom:22px">
    <h2>英文の分類（記号の名前）</h2>
    <p class="note">英文番号のアルファベットに名前を付けると、生徒のプルダウンに「B（1年自学用）」のように出ます。名前を消して保存すると、記号だけに戻ります。</p>
    <div class="tbl"><table><thead><tr><th>記号</th><th>名前</th><th class="c">英文</th><th></th></tr></thead><tbody>
      ${used.map(L => `<tr><td class="code">${L}</td><td><input id="gn${L}" value="${esc(GROUPS[L] || '')}" placeholder="例：1年自学用" maxlength="20" style="max-width:16em"></td>
        <td class="c">${P.filter(p => p.code.split('-')[0] === L).length}本</td>
        <td><button class="btn2" data-act="gsave" data-v="${L}">保存</button></td></tr>`).join('')}
      <tr><td><select id="gnNewL" style="width:auto" aria-label="新しい記号">${free.map(L => `<option>${L}</option>`).join('')}</select></td>
        <td><input id="gnNew" placeholder="まだ英文のない記号に名前を付ける" maxlength="20" style="max-width:16em"></td><td></td>
        <td><button class="btn2" data-act="gsave" data-v="">保存</button></td></tr>
    </tbody></table></div>
  </div>`;
}

/* =====================================================================
   1分間スピーチ（One Minute Speech）
   ===================================================================== */
let SP_TOPICS = BOOT.topics.slice();   // お題（サーバーの「お題」シートから）
const spRecords = [];   // {id,cls,no,code,goal,score,date,memo:[]}
let SP_SEQ = 0;

const spTopic = code => SP_TOPICS.find(t => t.code === code);
const spText = code => (spTopic(code)||{}).text || '（削除されたお題）';
/* A-1, A-2 … A-10, B-1 の順に並べる */

const spSorted = () => SP_TOPICS.slice().sort((a,b)=>codeCmp(a.code,b.code));
const spToday = () => { const d = new Date(); return `${d.getMonth()+1}/${d.getDate()}`; };
/* そのお題の今年度の記録（去年度に同じお題をやっていても、今年度はまた取り組める） */
const spRec = (c,n,code) => spRecords.find(r => r.cls===c && r.no===n && r.code===code && (r.yr == null || r.yr === FY));
/* その生徒の記録（取り組んだ順）と、その時点までの平均 */
function spHistory(c,n){ return spHistoryOf(spRecords.filter(r => r.cls===c && r.no===n)); }
function spHistoryOf(list){
  const mine = list.filter(r => r.score!==null).sort((a,b) => a.id-b.id);
  let sum = 0;
  return mine.map((r,i) => { sum += r.score; return {...r, run: Math.round(sum/(i+1)*10)/10}; });
}
/* 取り組まれた順に並べたお題 */
function spUsed(filter){
  const first = new Map();
  spRecords.forEach(r => { if ((!filter || filter(r)) && (!first.has(r.code) || first.get(r.code) > r.id)) first.set(r.code, r.id); });
  return [...first.entries()].sort((a,b)=>a[1]-b[1]).map(x=>x[0]).filter(code => spTopic(code));
}
const gradeClasses = g => CLASSES.filter(c => c[0] === String(g));
const SP = {lines:{me:true, run:true, cls:true, goal:true}, code:null, editGoal:false, memoDraft:[''], justSaved:null, pickL:'', pickN:'', tL:'A', tN:'',
            hideCls:new Set(), mcls:'all', mcode:'all', mNames:true, mDedupe:false, edit:null, delAsk:null, grade:'1', bcls:'all', border:'done'};

/* ----- 生徒：スピーチのホーム ----- */
/* 自分だけ取り組んでいないお題（クラスの半数以上が結果を入れたのに、自分は結果も欠席もない） */
function spMissing(){
  return (S.classDone || []).filter(code => { const r = spRec(S.user.cls, S.user.no, code); return !(r && (r.score !== null || r.absent)); });
}
function spMissingCard(miss){
  return `<div class="card" style="border-left:4px solid var(--stop)" role="region" aria-label="未取組のお題">
    <h2 style="margin:0">未取組のお題があります</h2>
    <p class="note" style="margin:4px 0 10px">クラスのみんなが取り組んだお題で、まだ記録がないものです。結果を入力するか、欠席だった場合は「欠席だった」を選びましょう。</p>
    <div style="display:flex;flex-direction:column;gap:10px">${miss.map(code => `<div class="srow" style="justify-content:space-between;gap:8px 14px;flex-wrap:wrap">
      <div><span class="code">${esc(code)}</span>　<span class="pen">${esc(spText(code))}</span></div>
      <div class="srow" style="gap:8px">${SP.absAsk === code
        ? `<span class="ng" style="font-size:.9rem">欠席として記録しますか？</span><button class="btn2" data-act="sp_absyes" data-v="${esc(code)}" style="color:var(--stop)">欠席として記録</button><button class="btn2" data-act="sp_absno">やめる</button>`
        : `<button class="primary" data-act="sp_openc" data-v="${esc(code)}">結果を入力</button><button class="btn2" data-act="sp_absask" data-v="${esc(code)}">欠席だった</button>`}</div>
    </div>`).join('')}</div>
  </div>`;
}
/* 未取組のお題があっても新しいお題は選べる（2026-11-10 から。前は済ませるまで選べなかった。お知らせ spMissingCard だけ出す） */
function spPicker(){
  const letters = [...new Set(SP_TOPICS.map(t=>t.code.split('-')[0]))].sort();
  if (!letters.includes(SP.pickL)) SP.pickL = '';
  const nums = SP.pickL ? SP_TOPICS.filter(t=>t.code.split('-')[0]===SP.pickL).map(t=>+t.code.split('-')[1]).sort((a,b)=>a-b) : [];
  if (!nums.includes(+SP.pickN)) SP.pickN = '';
  const code = SP.pickL && SP.pickN ? `${SP.pickL}-${SP.pickN}` : null;
  const r = code ? spRec(S.user.cls,S.user.no,code) : null;
  return `<div class="pickrow">
      <div><label class="f" for="pickL">アルファベット</label>
        <select id="pickL" data-chg="sp_pickL"><option value="">－</option>${letters.map(L=>`<option ${L===SP.pickL?'selected':''}>${esc(L)}</option>`).join('')}</select></div>
      <span class="dash" aria-hidden="true">-</span>
      <div><label class="f" for="pickN">数字</label>
        <select id="pickN" data-chg="sp_pickN" ${SP.pickL?'':'disabled'}><option value="">－</option>${nums.map(n=>`<option ${String(n)===String(SP.pickN)?'selected':''}>${n}</option>`).join('')}</select></div>
      <button class="primary" data-act="sp_open" ${code?'':'disabled'}>開く</button>
    </div>
    <p class="preview">${code ? `<span class="code">${esc(code)}</span>　<span class="pen">${esc(spText(code))}</span>${r?(r.absent?'<span class="muted">（欠席）</span>':r.score===null?'<span class="muted">（目標のみ入力済み）</span>':'<span class="muted">（済）</span>'):''}` : '<span class="muted">アルファベットと数字を選ぶと、お題が表示されます。</span>'}</p>`;
}
function spStatsOf(c,n){
  const h = spHistory(c,n), last = h[h.length-1];
  return {h, last, best: h.length ? Math.max(...h.map(r=>r.score)) : null, words: h.reduce((s,r)=>s+r.score,0), mins: h.length};
}
const minsTxt = m => m >= 60 ? `${Math.floor(m/60)}<small>時間</small>${m%60}<small>分</small>` : `${m}<small>分</small>`;
/* ===== ランク（英語で話した合計語数）と ツシマヤマネコ（英語で話した合計時間） ===== */
/* 数字を変えるときはこの表だけ直す。from 以上で、そのランク・段階になる */
const SP_RANKS = [
  {name:'ビギナー',   from:0,     c1:'#4FB3E6', c2:'#A9DDF6', bg:'#4FB3E6', fg:'#fff'},
  {name:'ブロンズ',   from:300,   c1:'#8C5428', c2:'#E0A46C', bg:'#A86A35', fg:'#fff'},
  {name:'シルバー',   from:1000,  c1:'#8D97A2', c2:'#E8ECF0', bg:'#A7B0BA', fg:'#fff'},
  {name:'ゴールド',   from:2000,  c1:'#B68E00', c2:'#F4E05A', bg:'#CFA915', fg:'#fff'},
  {name:'プラチナ',   from:3500,  c1:'#9AA7B4', c2:'#F7FAFC', bg:'#BCC6CF', fg:'#fff'},
  {name:'ダイヤモンド', from:5500, c1:'#2FB3CE', c2:'#C8F5FD', bg:'#2FB3CE', fg:'#fff'},
  {name:'マスター',   from:8500,  c1:'#6A3FA3', c2:'#BE97EE', bg:'#7C4DB8', fg:'#fff'},
  {name:'レジェンド', from:12000, c1:'#E2453B', c2:'#F7C23C', c3:'#7A44E0', bg:'linear-gradient(90deg,#E2453B,#F09A2E,#7A44E0)', fg:'#fff'}
];
const CAT_STAGES = [
  {name:'たまご', from:0}, {name:'赤ちゃんやまねこ', from:10}, {name:'子どもやまねこ', from:40},
  {name:'若者やまねこ', from:100}, {name:'おとなやまねこ', from:200}
];
const stageOf = (list, v) => { let i = 0; list.forEach((x, k) => { if (v >= x.from) i = k; }); return i; };

/* 合計語数の輪（見本の画像のような、金属っぽい輪の中に数字） */
function rankRing(words){
  const i = stageOf(SP_RANKS, words), R = SP_RANKS[i], next = SP_RANKS[i + 1];
  const id = 'rg' + i, fs = String(words).length >= 5 ? 26 : String(words).length === 4 ? 31 : 36;
  const stops = R.c3 ? `<stop offset="0" stop-color="${R.c1}"/><stop offset=".5" stop-color="${R.c2}"/><stop offset="1" stop-color="${R.c3}"/>`
    : `<stop offset="0" stop-color="${R.c1}"/><stop offset=".45" stop-color="${R.c2}"/><stop offset=".55" stop-color="${R.c2}"/><stop offset="1" stop-color="${R.c1}"/>`;
  return `<div class="rank">
    <svg viewBox="0 0 120 120" class="rank-ring" role="img" aria-label="英語で話した合計語数 ${words}語、ランク ${R.name}">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient></defs>
      <circle cx="60" cy="60" r="51" fill="var(--paper)" stroke="url(#${id})" stroke-width="10"/>
      <circle cx="60" cy="60" r="45.5" fill="none" stroke="rgba(0,0,0,.08)" stroke-width="1"/>
      <text x="60" y="44" text-anchor="middle" class="rr-l">合計語数</text>
      <text x="60" y="${62 + fs * .3}" text-anchor="middle" class="rr-n" style="font-size:${fs}px">${words.toLocaleString()}</text>
      <text x="60" y="94" text-anchor="middle" class="rr-u">語</text>
    </svg>
    <div class="rank-side">
      <div class="rank-band" style="background:${R.bg};color:${R.fg}">${R.name}</div>
      <p class="rank-next">${next ? `ランクアップまで<br>あと <b>${(next.from - words).toLocaleString()}</b> 語` : '<b>最高ランク！</b>'}</p>
    </div>
  </div>`;
}

/* ツシマヤマネコ（たまご → おとな）。頭は (0,0) を中心に描き、段階ごとに大きさと位置を変える */
const CAT = {fur:'#B48C63', dark:'#5B4130', light:'#F4E8D6', nose:'#C9786A', eye:'#2A1D14'};
function catHead(x, y, sc, baby){
  const e = baby ? 1.3 : 1, C = CAT;
  const ear = sx => `<path d="M${-17*sx},-9 Q${-21*sx},-27 ${-8*sx},-19 Z" fill="${C.fur}" stroke="${C.dark}" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M${-15.5*sx},-11 Q${-17.5*sx},-22 ${-10*sx},-18 Z" fill="${C.light}"/>`;
  const cheek = sx => `<path d="M${-12*sx},4 q${-5*sx},1 ${-8*sx},4" stroke="${C.dark}" stroke-width="1.3" fill="none" stroke-linecap="round"/>
    <path d="M${-12*sx},8 q${-4*sx},1 ${-7*sx},4" stroke="${C.dark}" stroke-width="1.1" fill="none" stroke-linecap="round"/>`;
  const eye = sx => `<ellipse cx="${8*sx}" cy="-1" rx="${3.3*e}" ry="${3.9*e}" fill="${C.eye}"/><circle cx="${8*sx + 1.1*e}" cy="${-2.3*e}" r="${1.1*e}" fill="#fff"/>
    <path d="M${(8-3.5*e)*sx},${3*e} q${3.5*e*sx},${2*e} ${7*e*sx},0" stroke="#fff" stroke-width="1.2" fill="none" opacity=".9"/>`;
  return `<g transform="translate(${x} ${y}) scale(${sc})">
    ${ear(1)}${ear(-1)}
    <ellipse cx="0" cy="0" rx="22" ry="19" fill="${C.fur}" stroke="${C.dark}" stroke-width="1.5"/>
    <path d="M-2.5,-17 L-2,-6 M2.5,-17 L2,-6" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".9"/>
    <path d="M-6,-17 L-5.5,-8 M6,-17 L5.5,-8" stroke="${C.dark}" stroke-width="1.6" stroke-linecap="round"/>
    <circle cx="-12" cy="-11" r="1.4" fill="${C.dark}"/><circle cx="12" cy="-11" r="1.4" fill="${C.dark}"/><circle cx="-15" cy="-5" r="1.2" fill="${C.dark}"/><circle cx="15" cy="-5" r="1.2" fill="${C.dark}"/>
    <ellipse cx="0" cy="8" rx="9.5" ry="6.5" fill="${C.light}"/>
    ${cheek(1)}${cheek(-1)}${eye(1)}${eye(-1)}
    <path d="M-2.2,4.2 L2.2,4.2 L0,6.6 Z" fill="${C.nose}"/>
    <path d="M0,6.6 q-2.5,3.2 -5.5,1.6 M0,6.6 q2.5,3.2 5.5,1.6" stroke="${C.dark}" stroke-width="1" fill="none" stroke-linecap="round"/>
  </g>`;
}
function catBody(cx, cy, rx, ry){
  const C = CAT, spots = [[-.45,-.25],[.4,-.35],[-.1,.1],[.5,.2],[-.55,.35],[.15,.5],[-.25,-.55],[.2,-.15]];
  return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${C.fur}" stroke="${C.dark}" stroke-width="1.5"/>
    <ellipse cx="${cx}" cy="${cy + ry*.25}" rx="${rx*.45}" ry="${ry*.62}" fill="${C.light}"/>
    ${spots.map(([a, b]) => `<ellipse cx="${(cx + a*rx).toFixed(1)}" cy="${(cy + b*ry).toFixed(1)}" rx="${(rx*.09).toFixed(1)}" ry="${(ry*.07).toFixed(1)}" fill="${C.dark}" opacity=".85"/>`).join('')}
    <ellipse cx="${cx - rx*.38}" cy="${cy + ry*.92}" rx="${rx*.22}" ry="${ry*.14}" fill="${C.fur}" stroke="${C.dark}" stroke-width="1.2"/>
    <ellipse cx="${cx + rx*.38}" cy="${cy + ry*.92}" rx="${rx*.22}" ry="${ry*.14}" fill="${C.fur}" stroke="${C.dark}" stroke-width="1.2"/>`;
}
function catTail(d, w){
  return `<path d="${d}" stroke="${CAT.dark}" stroke-width="${w + 3}" fill="none" stroke-linecap="round"/>
    <path d="${d}" stroke="${CAT.fur}" stroke-width="${w}" fill="none" stroke-linecap="round"/>
    <path d="${d}" stroke="${CAT.dark}" stroke-width="${w}" fill="none" stroke-dasharray="3 5" opacity=".75"/>`;
}
function catSvg(stage){
  const C = CAT;
  const art = [
    /* たまご（ヤマネコ模様） */
    `<ellipse cx="50" cy="56" rx="25" ry="31" fill="${C.light}" stroke="${C.dark}" stroke-width="1.6"/>
     ${[[40,40],[57,36],[48,52],[62,58],[38,64],[52,72],[60,44],[43,78]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="3.4" ry="2.6" fill="${C.fur}"/>`).join('')}`,
    /* 赤ちゃん：からから顔を出す */
    `${catHead(50, 50, .78, true)}
     <path d="M24,58 L31,52 L37,59 L44,51 L50,59 L56,51 L63,59 L69,52 L76,58 L76,74 Q76,90 50,90 Q24,90 24,74 Z" fill="${C.light}" stroke="${C.dark}" stroke-width="1.6" stroke-linejoin="round"/>
     ${[[36,72],[52,80],[64,70]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="3.2" ry="2.4" fill="${C.fur}"/>`).join('')}`,
    /* 子ども */
    `${catTail('M66,80 Q82,78 80,64', 5)}${catBody(50, 72, 18, 15)}${catHead(50, 45, .82, true)}`,
    /* 若者 */
    `${catTail('M70,82 Q92,80 88,58', 6)}${catBody(50, 70, 22, 19)}${catHead(48, 38, .9, false)}`,
    /* おとな */
    `${catTail('M74,84 Q98,84 94,56 Q92,46 86,44', 7)}${catBody(52, 68, 26, 23)}${catHead(44, 33, 1, false)}`
  ][stage];
  return `<svg viewBox="0 0 100 100" class="cat-svg" aria-hidden="true">${art}</svg>`;
}
/* 合計時間とヤマネコ */
function catBox(mins){
  const i = stageOf(CAT_STAGES, mins), st = CAT_STAGES[i];
  return `<div class="catbox" role="img" aria-label="英語で話した合計時間 ${mins}分、${st.name}">
    ${catSvg(i)}
    <div class="cat-txt">
      <div class="cat-time">${minsTxt(mins)}</div>
      <div class="cat-name">${st.name}</div>
    </div>
  </div>`;
}

function vSpHome(){
  const {h, last, best, words, mins} = spStatsOf(S.user.cls, S.user.no);
  const mine = spRecords.filter(r => r.cls===S.user.cls && r.no===S.user.no).sort((a,b)=>a.id-b.id);
  return topbarStudent('1分間スピーチ') + `<div class="page"><div class="swrap">
    <div class="sphead">
      <div class="sp-left">
        <div class="card open">
          <div class="pick"><h2>今日のお題</h2>
            <p class="note" style="margin:4px 0 4px">先生が言ったお題（例：A-1）を選びましょう。</p>${spPicker()}</div>
        </div>
      </div>
      <div class="spgrid">
        <div class="stat stat-lg"><div class="lbl">英語で話した合計語数</div>${rankRing(words)}</div>
        <div class="stat stat-lg"><div class="lbl">英語で話した合計時間</div>${catBox(mins)}</div>
        <div class="stat"><div class="lbl">今の平均語数</div><b>${last?last.run:'－'}<small>語</small></b></div>
        <div class="stat"><div class="lbl">最高記録</div><b>${best??'－'}<small>語</small></b></div>
      </div>
    </div>
    ${(m => m.length ? spMissingCard(m) : '')(spMissing())}
    ${h.length>1?`<div class="chart"><h3>語数の推移</h3>${spChart(h.map(r=>r.code), [{data:h.map(r=>r.run),cls:'ln-avg'},{data:h.map(r=>r.score),cls:'ln-me',dots:true}], h.map(r=>r.goal))}
      <div class="key"><span>── 語数</span><span>- - その時点の平均</span><span><i>○</i> 目標</span></div></div>`:''}
    <h2>これまでの記録</h2>
    ${mine.length ? `<div class="tbl"><table><thead><tr><th>日付</th><th>お題</th><th class="c">目標</th><th class="c">語数</th><th class="c">達成</th></tr></thead>
    <tbody>${mine.map(r => `<tr><td>${esc(r.date)}</td>
        <td class="pen"><span class="code">${esc(r.code)}</span>　<button class="tlink" data-act="sp_openc" data-v="${esc(r.code)}">${esc(spText(r.code))}</button></td>
        <td class="c">${r.goal ?? '－'}</td>
        <td class="c">${r.absent?'<span class="muted">欠席</span>':r.score===null?'<span class="muted">未入力</span>':`<b>${r.score}</b>`}</td>
        <td class="c">${r.score===null?'':r.score>=r.goal?'<span class="ok">達成</span>':`<span class="muted">あと${r.goal-r.score}</span>`}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="muted">まだ記録がありません。上でお題を選んで始めましょう。</p>'}
  </div></div>`;
}
function vSpTopic(){
  const t = spTopic(SP.code), r = spRec(S.user.cls, S.user.no, SP.code);
  const hasGoal = r && r.goal != null && !SP.editGoal, hasScore = r && r.score !== null && !SP.editScore;
  const h = spHistory(S.user.cls, S.user.no), last = h[h.length-1];
  return topbarStudent('1分間スピーチ') + `<div class="page"><div class="swrap narrow">
    <button class="btn2" data-act="sp_home" style="align-self:flex-start">記録一覧へ戻る</button>
    <div class="card">
      <div class="topic-no">お題 ${esc(t.code)}</div>
      <p class="topic-text">${esc(t.text)}</p>
    </div>
    <div class="card" style="display:flex;flex-direction:column;gap:22px">
      <div class="step ${hasGoal?'done':''}"><span class="n">1</span><div class="body">
        <h3>目標語数を入力</h3>
        ${hasGoal
          ? `<div class="srow"><span class="fixed">${r.goal}</span><b>語</b>${hasScore?'':'<button class="linkbtn" data-act="sp_editgoal">変更する</button>'}</div>`
          : `<p class="note">${last?`前回は ${last.score}語、今の平均は ${last.run}語です。`:'はじめてのスピーチです。'}話し始める前に決めましょう。</p>
             <div class="bigin"><input id="goal" inputmode="numeric" value="${r && r.goal != null ? r.goal : ''}" aria-label="目標語数"><span class="u">語</span>
             <button class="primary submit" data-act="sp_setgoal">提出</button></div>`}
      </div></div>
      <div class="step ${hasGoal?(hasScore?'done':''):'off'}"><span class="n">2</span><div class="body">
        <h3>結果の語数を入力</h3>
        ${hasScore
          ? `<div class="srow"><span class="fixed">${r.score}</span><b>語</b><button class="linkbtn" data-act="sp_editscore">直す</button></div>`
          : `<p class="note">${hasGoal?'1分話し終わったら、ペアが数えた語数を入れましょう。':'先に目標語数を決めると入力できます。'}</p>
             <div class="bigin"><input id="score" inputmode="numeric" ${hasGoal?'':'disabled'} aria-label="結果の語数"><span class="u">語</span>
             <button class="primary submit" data-act="sp_setscore" ${hasGoal?'':'disabled'}>提出</button></div>`}
      </div></div>
    </div>
    ${hasScore?`<button class="btn2" data-act="sp_memo" style="align-self:flex-start">言えなかった表現メモを開く（${r.memo.length}件）</button>`:''}
  </div></div>`;
}
function vSpMemo(){
  const t = spTopic(SP.code), r = spRec(S.user.cls, S.user.no, SP.code), J = SP.justSaved;
  return topbarStudent('1分間スピーチ') + `<div class="page"><div class="swrap narrow">
    ${J?`<div class="resbar">
      <div><div class="note">今回の語数</div><span class="big-n">${r.score}</span> <b>語</b></div>
      <div>${r.score>=r.goal?`<span class="ok">目標達成！</span>（目標 ${r.goal}語）`:`<span class="muted">目標まであと ${r.goal-r.score}語</span>（目標 ${r.goal}語）`}</div>
      <div><div class="note">平均語数</div><b style="font-size:1.3rem">${J.before??'－'} → ${J.after}</b> 語</div>
    </div>`:''}
    <div class="card" style="display:flex;flex-direction:column;gap:14px">
      <div><h2>言いたいけど言えなかった表現</h2>
        <p class="note" style="margin-top:4px">お題 ${esc(t.code)}「${esc(t.text)}」で、英語にできなかったことを日本語でメモしましょう。1つの欄に1つずつ書きます。あとで先生がまとめて配ります。</p></div>
      <div class="memo-list">${SP.memoDraft.map((m,i) => `<div class="memo-row">
        <input id="memo${i}" data-inp="memo" data-i="${i}" value="${esc(m)}" placeholder="例：部活の引退試合" aria-label="メモ${i+1}">
        <button class="btn2 x" data-act="sp_memodel" data-v="${i}" aria-label="メモ${i+1}を消す">消す</button></div>`).join('')}</div>
      <button class="btn2" data-act="sp_memoadd" style="align-self:flex-start">＋ 欄を増やす</button>
      <div class="srow" style="margin-top:6px"><button class="primary" data-act="sp_memosave">保存して記録一覧へ</button>
        <button class="btn2" data-act="sp_home">メモなしで戻る</button></div>
    </div>
  </div></div>`;
}

/* ----- グラフ ----- */
function spChart(labels, series, goals){
  const W=640, H=220, l=40, r=14, t=12, b=30, iw=W-l-r, ih=H-t-b;
  const vals = series.flatMap(s=>s.data).concat(goals||[]).filter(v=>v!=null);
  const min = Math.max(0, Math.floor((Math.min(...vals)-5)/10)*10), max = Math.ceil((Math.max(...vals)+5)/10)*10;
  const x = i => l + (labels.length>1 ? i*iw/(labels.length-1) : iw/2);
  const y = v => t + ih - (v-min)/(max-min)*ih;
  let g = '';
  for (let k=0;k<=4;k++){ const v = min+(max-min)*k/4; g += `<line class="grid" x1="${l}" x2="${W-r}" y1="${y(v)}" y2="${y(v)}"/><text x="${l-8}" y="${y(v)+4}" text-anchor="end">${Math.round(v)}</text>`; }
  const step = Math.ceil(labels.length/12);
  labels.forEach((lb,i) => { if (i%step===0 || i===labels.length-1) g += `<text x="${x(i)}" y="${H-8}" text-anchor="middle">${esc(lb)}</text>`; });
  series.forEach(s => {
    const pts = s.data.map((v,i)=> v==null?null:[x(i).toFixed(1),y(v).toFixed(1)]).filter(Boolean);
    g += `<polyline class="${s.cls}" points="${pts.map(p=>p.join(',')).join(' ')}"/>`;
    if (s.dots) pts.forEach((p,i) => g += `<circle class="dot" cx="${p[0]}" cy="${p[1]}" r="${i===pts.length-1?5.5:3.5}"/>`);
  });
  if (goals) goals.forEach((v,i) => { if (v!=null) g += `<circle class="ln-goal" cx="${x(i)}" cy="${y(v)}" r="4"/>`; });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="語数の推移">${g}</svg>`;
}
/* o：多読でも使う（unit 単位・title 横軸の名前・aria 説明）。省略するとスピーチ用 */
function multiChart(codes, series, o){
  o = Object.assign({unit:'語', title: c => spText(c), aria:'クラスごとの平均語数の推移', none:'未実施'}, o || {});
  const W=720, H=280, l=40, r=70, t=16, b=30, iw=W-l-r, ih=H-t-b;
  const vals = series.flatMap(s=>s.data).filter(v=>v!=null);
  if (!vals.length) return '<p class="muted">まだ記録がありません。</p>';
  const min = Math.max(0, Math.floor((Math.min(...vals)-3)/10)*10), max = min + Math.ceil((Math.max(...vals)+3-min)/20)*20;
  const x = i => l + (codes.length>1 ? i*iw/(codes.length-1) : iw/2);
  const y = v => t + ih - (v-min)/(max-min)*ih;
  let g = '';
  for (let k=0;k<=4;k++){ const v = min+(max-min)*k/4; g += `<line class="grid" x1="${l}" x2="${W-r}" y1="${y(v)}" y2="${y(v)}"/><text x="${l-8}" y="${y(v)+4}" text-anchor="end">${Math.round(v)}</text>`; }
  codes.forEach((c,i) => g += `<text x="${x(i)}" y="${H-8}" text-anchor="middle">${esc(c)}</text>`);
  series.forEach(s => {
    let seg = [];
    const flush = () => { if (seg.length>1) g += `<polyline class="mline ${s.cls}" points="${seg.join(' ')}"/>`; seg = []; };
    s.data.forEach((v,i) => { if (v==null) flush(); else seg.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`); }); flush();
    s.data.forEach((v,i) => { if (v!=null) g += `<circle class="mdot ${s.cls}" cx="${x(i)}" cy="${y(v)}" r="4"/>`; });
  });
  const ends = series.map(s => { let i = s.data.length-1; while (i>=0 && s.data[i]==null) i--; return i<0?null:{s, i, yy:y(s.data[i])}; }).filter(Boolean).sort((a,b)=>a.yy-b.yy);
  for (let k=1;k<ends.length;k++) if (ends[k].yy - ends[k-1].yy < 15) ends[k].yy = ends[k-1].yy + 15;
  ends.forEach(e => { const last = e.i === codes.length-1;
    g += last ? `<text class="mend" x="${x(e.i)+9}" y="${e.yy+4}">${esc(e.s.name)}</text>`
              : `<text class="mend" x="${x(e.i)}" y="${y(e.s.data[e.i])-10}" text-anchor="middle">${esc(e.s.name)}</text>`; });
  codes.forEach((c,i) => { const w = codes.length>1 ? iw/(codes.length-1) : iw;
    g += `<rect class="hz" x="${x(i)-w/2}" y="${t}" width="${w}" height="${ih}"><title>${esc(c)}　${esc(o.title(c))}\n${series.map(s=>`${s.name}：${s.data[i]==null?o.none:s.data[i]+o.unit}`).join('\n')}</title></rect>`; });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(o.aria)}">${g}</svg>`;
}

/* ----- 先生：多読の推移・比較（スピーチの「推移・比較」と同じ形） -----
   学年を選び、クラスごとの平均（初見＝1回目の記録。今のクラスの生徒・今年度）の推移と、英文ごとの比較。指標は平均WPMか平均正答率 */
const WT = {grade:'1', metric:'wpm', hideCls:new Set(), hideSer:new Set(), bcls:'all', border:'done'};
/* 英文の番号の頭の文字（A-1 なら A）。推移のグラフと表に出す英文を、この文字ごとにチェックで選ぶ */
const serOf = code => String(code).split('-')[0];
const WT_METRIC = {wpm:{name:'平均WPM', unit:' WPM', val:r => r.wpm}, acc:{name:'平均正答率', unit:'%', val:r => pct(r)}};
/* その学年で読まれた英文（最初に読まれた順。records はシートの順＝記録した順） */
function wUsed(gcs){
  const seen = [];
  gcs.forEach(c => classRecs(c).forEach(r => { if (!seen.includes(r.pid)) seen.push(r.pid); }));
  const order = new Map(); records.forEach((r, i) => { if (seen.includes(r.pid) && !order.has(r.pid)) order.set(r.pid, i); });
  return seen.sort((a, b) => order.get(a) - order.get(b));
}
const wAvgOf = rs => rs.length ? Math.round(avg(rs.map(WT_METRIC[WT.metric].val)) * 10) / 10 : null;
function tWTrend(){
  if (!P.length) return '<p class="muted">まだ英文が登録されていません。</p>';
  const gcs = gradeClasses(WT.grade), M = WT_METRIC[WT.metric];
  const pids0 = wUsed(gcs), crOf = new Map(gcs.map(c => [c, classRecs(c)]));
  /* 推移のグラフと表には、そのクラスの半分以上が読んだ英文だけを出す（1人がまちがえて読んだ英文が載らないように）。横軸は番号順 */
  const recsIn = (c, id) => crOf.get(c).filter(r => r.pid === id);
  const halfOk = (c, id) => { const rs = recsIn(c, id); return rs.length > 0 && new Set(rs.map(r => r.no)).size * 2 >= roster(c).length; };
  const pids = pids0.filter(id => gcs.some(c => halfOk(c, id))).sort((a, b) => codeCmp(byId(a).code, byId(b).code));
  const sers = [...new Set(pids.map(id => serOf(byId(id).code)))].sort();
  const tpids = pids.filter(id => !WT.hideSer.has(serOf(byId(id).code))), codes = tpids.map(id => byId(id).code);
  const series = gcs.map((c, i) => ({name:c.slice(2), cls:'s'+(i%10+1), c, data:tpids.map(id => halfOk(c, id) ? wAvgOf(recsIn(c, id)) : null)}));
  const shown = series.filter(x => !WT.hideCls.has(x.c));
  if (WT.bcls !== 'all' && !gcs.includes(WT.bcls)) WT.bcls = 'all';
  const scope = WT.bcls;
  const ordered = WT.border === 'code' ? pids0.slice().sort((a, b) => codeCmp(byId(a).code, byId(b).code)) : pids0;
  const recsOf = id => (scope === 'all' ? gcs : [scope]).flatMap(c => classRecs(c)).filter(r => r.pid === id);
  const rows = ordered.map(id => { const rs = recsOf(id), p = byId(id);
    return {p, n:rs.length, v:wAvgOf(rs), other: rs.length ? (WT.metric === 'wpm' ? `正答率 ${Math.round(avg(rs.map(pct)))}%` : `${Math.round(avg(rs.map(r => r.wpm)))} WPM`) : ''}; }).filter(x => x.v !== null);
  const vmax = Math.max(...rows.map(x => x.v), 1);
  const bcls = scope === 'all' ? 'sall' : 's'+(gcs.indexOf(scope)%10+1);
  const titleOf = code => (byCode(code) || {}).title || '';
  return `<div class="srow"><label for="wtg" style="font-weight:700">学年</label><select id="wtg" data-chg="wt_grade" style="width:auto">${['1','2','3'].map(g=>`<option value="${g}" ${WT.grade===g?'selected':''}>${g}年</option>`).join('')}</select>
      <label for="wtm" style="font-weight:700;margin-left:6px">指標</label><select id="wtm" data-chg="wt_metric" style="width:auto">${Object.entries(WT_METRIC).map(([k, m]) => `<option value="${k}" ${WT.metric===k?'selected':''}>${m.name}</option>`).join('')}</select></div>
    <div class="chart">
      <div class="srow" style="justify-content:space-between"><h3>クラスごとの${M.name}の推移</h3>
        <div class="clspick" role="group" aria-label="グラフに出すクラス">${series.map(x=>`<label class="${x.cls}"><input type="checkbox" data-chg="wt_cls" data-v="${esc(x.c)}" ${WT.hideCls.has(x.c)?'':'checked'}><span class="sw"></span>${esc(x.name)}</label>`).join('')}
          <button class="linkbtn" data-act="wt_clsall" style="font-size:.85rem">${shown.length===series.length?'すべて外す':'すべて表示'}</button></div></div>
      ${sers.length > 1 ? `<div class="srow" style="justify-content:flex-end"><div class="clspick" role="group" aria-label="グラフに出す英文"><span style="font-weight:700;font-size:.85rem">英文</span>${sers.map(x=>`<label><input type="checkbox" data-chg="wt_ser" data-v="${esc(x)}" ${WT.hideSer.has(x)?'':'checked'}>${esc(x)}</label>`).join('')}
          ${sers.some(x => WT.hideSer.has(x)) ? '<button class="linkbtn" data-act="wt_serall" style="font-size:.85rem">すべて表示</button>' : ''}</div></div>` : ''}
      ${!pids0.length ? '<p class="muted" style="padding:30px 0;text-align:center">この学年は、まだ記録がありません。</p>'
        : !pids.length ? '<p class="muted" style="padding:30px 0;text-align:center">まだ、クラスの半分以上が読んだ英文がありません。</p>'
        : !codes.length ? '<p class="muted" style="padding:30px 0;text-align:center">グラフに出す英文を選んでください。</p>'
        : shown.length ? multiChart(codes, shown, {unit:M.unit, title:titleOf, aria:`クラスごとの${M.name}の推移`, none:'未読'}) : '<p class="muted" style="padding:30px 0;text-align:center">グラフに出すクラスを選んでください。</p>'}
      <p class="note" style="padding:0 4px 6px">横軸は英文の番号順です。そのクラスの半分以上が読んだ英文だけを出します（半分に届かないクラスは点がなく、表では人数を（ ）で出します）。「英文」のチェックで、A・Bなど番号の頭の文字ごとに出す英文を選べます。下の表と「全体」も、ここで出している英文だけで計算します。初見（1回目）の記録の平均です。点の上にマウスを置くと数値が出ます。</p>
    </div>
    <div class="tbl"><table><thead><tr><th>クラス</th>${codes.map(c=>`<th class="c" title="${esc(titleOf(c))}">${esc(c)}</th>`).join('')}<th class="c">全体</th></tr></thead>
      <tbody>${gcs.map((c,i) => { const all = wAvgOf(tpids.filter(id => halfOk(c, id)).flatMap(id => recsIn(c, id)));
        return `<tr><td class="s${i%10+1}"><span class="sw"></span><b>${esc(c)}</b></td>${series[i].data.map((v,j)=>{ const n = v === null ? new Set(recsIn(c, tpids[j]).map(r => r.no)).size : 0;
          return `<td class="c">${v ?? (n ? `<span class="muted" title="半分に届いていないので、グラフには出していません">（${n}人）</span>` : '<span class="muted">－</span>')}</td>`; }).join('')}<td class="c"><b>${all??'－'}</b></td></tr>`; }).join('')}</tbody></table></div>
    <div class="card" style="display:flex;flex-direction:column;gap:14px">
      <div class="srow" style="justify-content:space-between">
        <h3>英文ごとの${M.name}の比較</h3>
        <div class="srow">
          <label for="wbcls" style="font-weight:700">対象</label><select id="wbcls" data-chg="wt_bcls" style="width:auto"><option value="all">${WT.grade}年全体</option>${gcs.map(c=>`<option ${c===scope?'selected':''}>${c}</option>`).join('')}</select>
          <label for="wborder" style="font-weight:700;margin-left:6px">並び</label><select id="wborder" data-chg="wt_border" style="width:auto"><option value="done">読まれた順</option><option value="code" ${WT.border==='code'?'selected':''}>番号順</option></select>
        </div>
      </div>
      ${rows.length?`<div class="bars ${bcls}">${rows.map(x => `<div class="bl">${esc(x.p.code)}<small>${esc(x.p.title)}（${x.p.words}語）</small></div>
        <div class="track" title="${esc(x.p.code)}：${M.name} ${x.v}${M.unit}（${x.n}人）"><div class="bar" style="width:${(x.v/vmax*100).toFixed(1)}%"></div></div>
        <div class="bv"><b>${x.v}</b>${M.unit.trim()}<small>${x.other}・${x.n}人</small></div>`).join('')}</div>`:'<p class="muted">まだ記録がありません。</p>'}
      <p class="note">初見（1回目）の記録の平均です（今このクラスにいる生徒・今年度）。WPMが低く正答率も低い英文は、難しかった英文です。</p>
    </div>`;
}

/* ----- 先生：スピーチ ----- */
const gradeSel = () => `<label for="spg" style="font-weight:700">学年</label><select id="spg" data-chg="sp_grade" style="width:auto">${['1','2','3'].map(g=>`<option value="${g}" ${SP.grade===g?'selected':''}>${g}年</option>`).join('')}</select>`;

function tSpClass(){
  const cr = spRecords.filter(r => r.cls===S.tcls);
  const codes = spUsed(r => r.cls===S.tcls);
  const latest = codes[codes.length-1], N = roster(S.tcls).length;
  const lr = latest ? cr.filter(r=>r.code===latest) : [];
  const done = cr.filter(r=>r.score!==null);
  const list = roster(S.tcls), runOf = {};
  list.forEach(s => { const h = spHistory(S.tcls, s.no); runOf[s.no] = h.length ? h[h.length-1].run : null; });
  const val = (s, key) => { if (key === 'run') return runOf[s.no]; const r = spRec(S.tcls, s.no, key.slice(2)); return r && r.score !== null ? r.score : null; };
  return `<div class="sstats" style="max-width:560px">
      <div class="stat"><div class="lbl">クラス平均語数</div><b>${done.length?Math.round(avg(done.map(r=>r.score))*10)/10:'－'}<small>語</small></b></div>
      <div class="stat"><div class="lbl">目標達成率</div><b>${done.length?Math.round(done.filter(r=>r.score>=r.goal).length/done.length*100):'－'}<small>%</small></b></div>
    </div>
    ${nameToggle(list)}<div class="tbl"><table><thead><tr>${sortHead('sp_class', 'no', '番号')}${codes.map(c => sortHead('sp_class', 't:' + c, esc(c), spText(c))).join('')}${sortHead('sp_class', 'run', '現在の平均')}</tr></thead>
    <tbody>${sortStudents('sp_class', list, val).map(s => `<tr><td class="nocell"><button class="linkbtn" data-act="sp_stu" data-v="${s.no}">${s.no}番</button>${nameTag(s)}</td>
      ${codes.map(c => { const r = spRec(S.tcls, s.no, c);
        if (!r) return '<td class="c muted">－</td>';
        if (r.absent) return '<td class="c muted">欠席</td>';
        if (r.score===null) return `<td class="c cell pend"><span class="muted">未入力</span><small>目標 ${r.goal}</small></td>`;
        return `<td class="c cell ${r.score>=r.goal?'hi':''}"><b>${r.score}</b><small>目標 ${r.goal}</small></td>`; }).join('')}
      <td class="c"><b>${runOf[s.no]??'－'}</b></td></tr>`).join('')}</tbody></table></div>
    <p class="note">列は取り組んだ順です。上段が語数、下段が目標。目標達成は緑、目標だけ入れて結果が未入力の生徒は黄色、「－」はまだ開いていない生徒、「欠席」は欠席だったと記録した生徒です。番号を押すと個人の記録を表示します。見出しを押すと並べかえます（お題の列は語数で並べます。未入力・欠席の生徒はいちばん下）。</p>`;
}

const spClsAvg = (c, code) => { const a = avg(spRecords.filter(r=>r.cls===c && r.code===code && r.score!==null).map(r=>r.score)); return a===null?null:Math.round(a*10)/10; };
/* ===== 先生：授業で前に映すスライド（お題＋1分のタイマー） =====
   推移・比較の表の「－」（そのクラスがまだのお題）、表の上の「スライドで映す」、お題の登録の「映す」から開く。
   画面いっぱいに出し、時間が0になったら「ピコンピコン」と鳴らす（Web Audio。音はスタートを押したときに使えるようにする） */
const SLIDE_SEC = 60;
const SL = {code:null, left:SLIDE_SEC * 1000, end:0, run:false, done:false, iv:0, ac:null};
const slCodes = () => SP_TOPICS.map(t => t.code).sort(codeCmp);
const slLeft = () => SL.run ? Math.max(0, SL.end - performance.now()) : SL.left;
const slFmt = ms => { const t = Math.ceil(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
function slStop(){ clearInterval(SL.iv); SL.iv = 0; }
function slReset(){ slStop(); SL.left = SLIDE_SEC * 1000; SL.run = false; SL.done = false; }
function slOpen(code){ SL.code = code; slReset(); render(); }
function slClose(){ slReset(); SL.code = null; try { if (document.fullscreenElement) document.exitFullscreen(); } catch (_) {} render(); }
function slDraw(){
  const t = document.getElementById('sltime'); if (t) t.textContent = slFmt(slLeft());
  const box = document.getElementById('sltimer'); if (box) box.classList.toggle('done', SL.done);
  const b = document.getElementById('slgo'); if (b) b.textContent = SL.done ? 'もう一度' : SL.run ? '一時停止' : SL.left < SLIDE_SEC * 1000 ? '再開' : 'スタート';
}
function slToggle(){
  if (SL.done) { slReset(); slDraw(); return; }
  if (SL.run) { SL.left = slLeft(); SL.run = false; slStop(); slDraw(); return; }
  slSoundReady();
  SL.end = performance.now() + SL.left; SL.run = true;
  slStop(); SL.iv = setInterval(() => {
    if (SL.run && slLeft() <= 0) { SL.run = false; SL.left = 0; SL.done = true; slStop(); slBeep(); }
    slDraw();
  }, 100);
  slDraw();
}
/* 音：iPad などはボタンを押したときでないと鳴らせないので、スタートで準備しておく */
function slSoundReady(){
  try { SL.ac = SL.ac || new (window.AudioContext || window.webkitAudioContext)(); if (SL.ac.state === 'suspended') SL.ac.resume(); } catch (_) {}
}
/* ピコンピコン（高い音→少し低い音 を2回）を2セット */
function slBeep(){
  const ac = SL.ac; if (!ac) return;
  const tone = (at, f, len) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.6, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g); g.connect(ac.destination); o.start(at); o.stop(at + len + 0.02);
  };
  const t0 = ac.currentTime + 0.05;
  [0, 0.42, 1.2, 1.62].forEach(d => { tone(t0 + d, 1976, 0.12); tone(t0 + d + 0.13, 1480, 0.2); });
}
function slMove(step){
  const cs = slCodes(), i = cs.indexOf(SL.code);
  if (!cs.length) return;
  SL.code = cs[(i + step + cs.length) % cs.length]; slReset(); render();
}
function slFull(){
  const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
  const tip = () => toast('この画面では全画面にできません。ブラウザの全画面（Windows：F11、Mac：control＋command＋F）を使ってください', 5000);
  if (document.fullscreenElement) { document.exitFullscreen(); return; }
  try { const r = req && req.call(el); if (r && r.catch) r.catch(tip); else if (!req) tip(); } catch (_) { tip(); }
}
function vSlide(){
  if (!SL.code || !spTopic(SL.code)) return '';
  const cs = slCodes();
  return `<div class="slide" role="dialog" aria-modal="true" aria-label="スライド ${esc(SL.code)}">
    <div class="sltools">
      <button class="sltb" data-act="sl_prev" aria-label="前のお題">◀</button>
      <select data-chg="sl_code" aria-label="お題を選ぶ">${cs.map(c => `<option ${c===SL.code?'selected':''}>${esc(c)}</option>`).join('')}</select>
      <button class="sltb" data-act="sl_next" aria-label="次のお題">▶</button>
      <button class="sltb" data-act="sl_full">全画面</button>
      <button class="sltb" data-act="sl_close">× 閉じる</button>
    </div>
    <div class="sllabel">お題 ${esc(SL.code)}</div>
    <div class="sltext" lang="en">${esc(spText(SL.code))}</div>
    <div class="slctl">
      <p class="slkeys">スペース：スタート／一時停止　R：リセット　←→：お題　Esc：閉じる</p>
      <button class="sltb" id="slgo" data-act="sl_go">スタート</button>
      <button class="sltb" data-act="sl_reset">リセット</button>
      <button class="sltimer${SL.done?' done':''}" id="sltimer" data-act="sl_go" aria-label="タイマー（押すとスタート／一時停止）"><span id="sltime">${slFmt(slLeft())}</span></button>
    </div>
  </div>`;
}
/* 推移・比較の上：まだどのクラスもしていないお題のうち、いちばん番号の小さいものから映す */
function slFirst(used){ const cs = slCodes(); return cs.find(c => !used.includes(c)) || cs[0]; }

function tSpTrend(){
  const gcs = gradeClasses(SP.grade);
  const codes = spUsed(r => gcs.includes(r.cls));
  /* 色は組の順に s1〜s10。チェックを外したクラスはグラフに出さない（SP.hideCls） */
  const series = gcs.map((c,i) => ({name:c.slice(2), cls:'s'+(i%10+1), c, data:codes.map(code => spClsAvg(c,code))}));
  const shown = series.filter(s => !SP.hideCls.has(s.c));
  if (SP.bcls!=='all' && !gcs.includes(SP.bcls)) SP.bcls = 'all';
  const scope = SP.bcls;
  const ordered = SP.border==='code' ? codes.slice().sort(codeCmp) : codes;
  const rows = ordered.map(code => { const rs = spRecords.filter(r=>r.code===code && r.score!==null && (scope==='all' ? gcs.includes(r.cls) : r.cls===scope));
    return {code, n:rs.length, v: rs.length ? Math.round(avg(rs.map(r=>r.score))*10)/10 : null,
      ach: rs.length ? Math.round(rs.filter(r=>r.score>=r.goal).length/rs.length*100) : null}; }).filter(x=>x.v!==null);
  const vmax = Math.max(...rows.map(x=>x.v), 1);
  const bcls = scope==='all' ? 'sall' : 's'+(gcs.indexOf(scope)%10+1);
  const first = slFirst(codes);
  return `<div class="srow">${gradeSel()}${first ? `<button class="btn2" data-act="sl_open" data-v="${esc(first)}" style="margin-left:auto">スライドで映す</button>` : ''}</div>
    <div class="chart">
      <div class="srow" style="justify-content:space-between"><h3>クラスごとの平均語数の推移</h3>
        <div class="clspick" role="group" aria-label="グラフに出すクラス">${series.map(s=>`<label class="${s.cls}"><input type="checkbox" data-chg="sp_cls" data-v="${esc(s.c)}" ${SP.hideCls.has(s.c)?'':'checked'}><span class="sw"></span>${esc(s.name)}</label>`).join('')}
          <button class="linkbtn" data-act="sp_clsall" style="font-size:.85rem">${shown.length===series.length?'すべて外す':'すべて表示'}</button></div></div>
      ${shown.length ? multiChart(codes, shown) : '<p class="muted" style="padding:30px 0;text-align:center">グラフに出すクラスを選んでください。</p>'}
      <p class="note" style="padding:0 4px 6px">横軸は取り組んだ順のお題です。まだ実施していないお題は点がありません。点の上にマウスを置くと数値が出ます。</p>
    </div>
    <div class="tbl"><table><thead><tr><th>クラス</th>${codes.map(c=>`<th class="c" title="${esc(spText(c))}">${esc(c)}</th>`).join('')}<th class="c">全体</th></tr></thead>
      <tbody>${gcs.map((c,i) => { const all = spRecords.filter(r=>r.cls===c && r.score!==null).map(r=>r.score);
        return `<tr><td class="s${i%10+1}"><span class="sw"></span><b>${esc(c)}</b></td>${series[i].data.map((v,j)=>`<td class="c">${v??`<button class="sldash" data-act="sl_open" data-v="${esc(codes[j])}" title="${esc(codes[j])} をスライドで映す" aria-label="${esc(codes[j])} をスライドで映す">－</button>`}</td>`).join('')}<td class="c"><b>${all.length?Math.round(avg(all)*10)/10:'－'}</b></td></tr>`; }).join('')}</tbody></table></div>
    <div class="card" style="display:flex;flex-direction:column;gap:14px">
      <div class="srow" style="justify-content:space-between">
        <h3>お題ごとの平均語数の比較</h3>
        <div class="srow">
          <label for="bcls" style="font-weight:700">対象</label><select id="bcls" data-chg="sp_bcls" style="width:auto"><option value="all">${SP.grade}年全体</option>${gcs.map(c=>`<option ${c===scope?'selected':''}>${c}</option>`).join('')}</select>
          <label for="border" style="font-weight:700;margin-left:6px">並び</label><select id="border" data-chg="sp_border" style="width:auto"><option value="done">取り組んだ順</option><option value="code" ${SP.border==='code'?'selected':''}>番号順</option></select>
        </div>
      </div>
      ${rows.length?`<div class="bars ${bcls}">${rows.map(x => `<div class="bl">${esc(x.code)}<small>${esc(spText(x.code))}</small></div>
        <div class="track" title="${esc(x.code)}：平均 ${x.v}語（${x.n}人）"><div class="bar" style="width:${(x.v/vmax*100).toFixed(1)}%"></div></div>
        <div class="bv"><b>${x.v}</b>語<small>達成率 ${x.ach}%・${x.n}人</small></div>`).join('')}</div>`:'<p class="muted">まだ記録がありません。</p>'}
      <p class="note">結果を入力した生徒の平均です。同じお題の1回目と2回目（例：A-1 と B-1）を比べると、伸びがわかります。</p>
    </div>`;
}

/* 先生：生徒個人の語数の推移。チェックで表示する線を選ぶ（語数・その子の平均・クラス平均・目標） */
const SP_LINES = [['me','語数'], ['run','その子の平均'], ['cls','クラス平均（その回）'], ['goal','目標']];
function spPersonChart(h, cAvg){
  const on = SP.lines, series = [];
  if (on.cls) series.push({data:cAvg, cls:'ln-avg'});
  if (on.run) series.push({data:h.map(r=>r.run), cls:'ln-run'});
  if (on.me) series.push({data:h.map(r=>r.score), cls:'ln-me', dots:true});
  const goals = on.goal ? h.map(r=>r.goal) : null;
  const key = {me:`<span>── ${S.tstu}番の語数</span>`, run:'<span class="k-run">‥‥ その子の平均</span>', cls:'<span>- - クラス平均（その回）</span>', goal:'<span><i>○</i> 目標</span>'};
  return `<div class="chart"><h3>語数の推移</h3>
    <div class="srow" style="gap:6px 16px;margin:4px 0 8px" role="group" aria-label="グラフに出すもの">${SP_LINES.map(([k,l]) =>
      `<label class="note" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;white-space:nowrap"><input type="checkbox" data-chg="sp_line" data-v="${k}" ${on[k]?'checked':''} style="width:auto;margin:0">${l}</label>`).join('')}</div>
    ${series.length || goals ? spChart(h.map(r=>r.code), series, goals) : '<p class="muted" style="padding:30px 0;text-align:center">グラフに出すものを選んでください。</p>'}
    <div class="key">${SP_LINES.filter(([k]) => on[k]).map(([k]) => key[k]).join('')}</div></div>`;
}
function tSpPerson(){
  if (!roster(S.tcls).some(s => s.no === S.tstu)) S.tstu = (roster(S.tcls)[0] || {}).no;
  if (!S.tstu) return '<p class="muted">このクラスには生徒がいません。</p>';
  /* その生徒の記録は全部の年度（進級前も）。クラス平均は今年度のこのクラス */
  const ps = personSp(stu(S.tcls, S.tstu)), h = spHistoryOf(ps);
  const cAvg = h.map(r => { if (r.yr !== null && r.yr !== FY) return null; const a = avg(spRecords.filter(x=>x.cls===S.tcls && x.code===r.code && x.score!==null).map(x=>x.score)); return a===null?null:Math.round(a); });
  const all = ps.slice().sort((a,b)=>a.id-b.id);
  return `<div class="srow"><label for="stu" style="font-weight:700">生徒</label>
      <select id="stu" data-chg="stu" style="width:auto">${roster(S.tcls).map(s=>`<option value="${s.no}" ${s.no===S.tstu?'selected':''}>${stuLabel(s)}</option>`).join('')}</select></div>
    <div class="sstats">
      <div class="stat"><div class="lbl">最初 → 最新</div><b>${h.length?`${h[0].score} → ${h[h.length-1].score}`:'－'}</b></div>
      <div class="stat"><div class="lbl">現在の平均</div><b>${h.length?h[h.length-1].run:'－'}<small>語</small></b></div>
      <div class="stat"><div class="lbl">目標達成</div><b>${h.filter(r=>r.score>=r.goal).length}<small>/ ${h.length}回</small></b></div>
      <div class="stat"><div class="lbl">合計語数</div><b>${h.reduce((n,r)=>n+r.score,0).toLocaleString()}<small>語</small></b></div>
    </div>
    ${h.length>1?spPersonChart(h, cAvg):''}
    <div class="tbl"><table><thead><tr><th>日付</th><th>お題</th><th class="c">目標</th><th class="c">語数</th><th class="c">平均</th><th>言えなかった表現</th></tr></thead>
    <tbody>${all.length?all.map(r => { const hr = h.find(x=>x.id===r.id);
      return `<tr><td>${esc(r.date)}${yrTag(r)}</td><td class="pen"><span class="code">${esc(r.code)}</span>　${esc(spText(r.code))}</td><td class="c">${r.goal ?? '－'}</td>
        <td class="c">${r.absent?'<span class="muted">欠席</span>':r.score===null?'<span class="muted">未入力</span>':`<b>${r.score}</b>`}</td><td class="c">${hr?hr.run:'－'}</td>
        <td class="wrapc">${r.memo.length?r.memo.map(esc).join('／'):'<span class="muted">なし</span>'}</td></tr>`; }).join(''):'<tr><td colspan="6" class="muted">まだ記録がありません。</td></tr>'}</tbody></table></div>`;
}

function spNextCode(L){
  const ns = SP_TOPICS.filter(t=>t.code.split('-')[0]===L).map(t=>+t.code.split('-')[1]);
  return `${L}-${ns.length?Math.max(...ns)+1:1}`;
}
function tSpTopics(){
  const gcs = gradeClasses(SP.grade);
  const used = new Set(SP_TOPICS.filter(t=>t.code.split('-')[0]===SP.tL).map(t=>+t.code.split('-')[1]));
  const nx = +spNextCode(SP.tL).split('-')[1]; if (!SP.tN || used.has(+SP.tN)) SP.tN = String(nx);
  return `<div class="card" style="display:flex;flex-direction:column;gap:12px;max-width:820px">
      <h2>お題を追加</h2>
      <div class="srow" style="align-items:flex-end">
        <div><label class="f s0" for="tL">アルファベット</label><select id="tL" data-chg="sp_tL" style="width:6em">${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(L=>`<option ${L===SP.tL?'selected':''}>${L}</option>`).join('')}</select></div>
        <div><label class="f s0" for="tN">数字</label><select id="tN" data-chg="sp_tN" style="width:7em">${Array.from({length:Math.max(30,nx+10)},(_,i)=>i+1).map(n=>`<option value="${n}" ${used.has(n)?'disabled':''} ${String(n)===SP.tN?'selected':''}>${n}${used.has(n)?'（使用中）':''}</option>`).join('')}</select></div>
        <div style="flex:1;min-width:240px"><label class="f s0" for="ttext">お題（英語）</label><input id="ttext" placeholder="例：What is your favorite season?"></div>
        <button class="primary" data-act="sp_tadd">追加</button>
      </div>
      <p class="note">番号はアルファベットと数字を選びます（例：A-1、S-1）。使用中の数字は選べません。生徒も同じようにアルファベットと数字を選んでお題を開きます。<br>下の表のクラス欄は、結果を入力した生徒がクラスの半数以上なら「実施済み」、1人以上なら「途中」と表示します。</p>
    </div>
    <div class="srow">${gradeSel()}</div>
    <div class="tbl"><table><thead><tr><th>番号</th><th>お題</th>${gcs.map(c=>`<th class="c">${esc(c)}</th>`).join('')}<th>操作</th></tr></thead>
    <tbody>${spSorted().map(t => { const n = spRecords.filter(r=>r.code===t.code).length;
      const st = gcs.map(c => { const k = spRecords.filter(r=>r.code===t.code && r.cls===c && r.score!==null).length, all = roster(c).length;
        return k*2 >= all && k ? `<td class="c cell hi"><b class="ok">実施済み</b><small>${k}/${all}人</small></td>` : k ? `<td class="c cell pend">途中<small>${k}/${all}人</small></td>` : '<td class="c muted">－</td>'; }).join('');
      if (SP.edit===t.code) return `<tr><td class="code">${esc(t.code)}</td>
        <td class="wrapc"><input id="et" value="${esc(t.text)}"></td>${st}
        <td><button class="btn2" data-act="sp_tsave" data-v="${esc(t.code)}">保存</button> <button class="btn2" data-act="sp_tcancel">やめる</button></td></tr>`;
      return `<tr><td class="code">${esc(t.code)}</td><td class="pen">${esc(t.text)}</td>${st}
        <td>${SP.delAsk===t.code
          ? `<span class="ng" style="font-size:.88rem">${n?`${n}人分の記録も消えます。`:''}削除しますか？</span> <button class="btn2" data-act="sp_tdelyes" data-v="${esc(t.code)}" style="color:var(--stop)">削除する</button> <button class="btn2" data-act="sp_tcancel">やめる</button>`
          : `<button class="btn2" data-act="sl_open" data-v="${esc(t.code)}">映す</button> <button class="btn2" data-act="sp_tedit" data-v="${esc(t.code)}">編集</button> <button class="btn2" data-act="sp_tdel" data-v="${esc(t.code)}">削除</button>`}</td></tr>`; }).join('')}</tbody></table></div>`;
}

function spMemoItems(){
  const rs = spRecords.filter(r => (SP.mcls==='all'||r.cls===SP.mcls) && (SP.mcode==='all'||r.code===SP.mcode) && r.memo.length);
  const order = spUsed();
  const groups = {};
  rs.forEach(r => r.memo.forEach(m => (groups[r.code] ||= []).push({m, who:`${r.cls} ${r.no}番`})));
  return Object.keys(groups).sort((a,b)=>order.indexOf(a)-order.indexOf(b)).map(code => {
    let items = groups[code];
    if (SP.mDedupe) { const map = new Map(); items.forEach(x => { const k = x.m.trim(); if (!map.has(k)) map.set(k,{m:k,n:0}); map.get(k).n++; }); items = [...map.values()]; }
    return {code, items};
  });
}
function spMemoText(g){
  const lines = ['以下は高校生が英語の1分間スピーチで「言いたいけど英語で言えなかった表現」を日本語で書き出したものです。', ''];
  g.forEach(({code,items}) => {
    lines.push(`【${code}】${spText(code)}`);
    items.forEach(x => lines.push(`- ${x.m}${SP.mDedupe&&x.n>1?`（${x.n}人）`:''}${SP.mNames&&!SP.mDedupe?`（${x.who}）`:''}`));
    lines.push('');
  });
  return lines.join('\n').trim();
}
function tSpMemo(){
  const g = spMemoItems(), total = g.reduce((n,x)=>n+x.items.length,0);
  return `<div class="srow">
      <label for="mcls" style="font-weight:700">クラス</label><select id="mcls" data-chg="sp_mcls" style="width:auto"><option value="all">すべて</option>${CLASSES.map(c=>`<option ${c===SP.mcls?'selected':''}>${c}</option>`).join('')}</select>
      <label for="mcode" style="font-weight:700;margin-left:8px">お題</label><select id="mcode" data-chg="sp_mcode" style="width:auto"><option value="all">すべて</option>${spUsed().map(c=>`<option value="${esc(c)}" ${c===SP.mcode?'selected':''}>${esc(c)}</option>`).join('')}</select>
      <label class="chk" style="margin-left:8px"><input type="checkbox" id="mded" data-chg="sp_mded" ${SP.mDedupe?'checked':''}>同じ表現をまとめる</label>
      <label class="chk"><input type="checkbox" id="mnm" data-chg="sp_mnm" ${SP.mNames?'checked':''} ${SP.mDedupe?'disabled':''}>クラス・番号をつける</label>
    </div>
    <div class="sstats" style="max-width:520px">
      <div class="stat"><div class="lbl">表現の数</div><b>${total}<small>件</small></b></div>
      <div class="stat"><div class="lbl">お題の数</div><b>${g.length}<small>題</small></b></div>
    </div>
    <div class="card" style="display:flex;flex-direction:column;gap:18px">
      ${g.length ? g.map(({code,items}) => `<div class="memo-group">
        <h3><span class="code">${esc(code)}</span>　<span class="pen">${esc(spText(code))}</span></h3>
        <ul>${items.map(x=>`<li>${esc(x.m)}${SP.mDedupe?(x.n>1?`<small>${x.n}人</small>`:''):(SP.mNames?`<small>${esc(x.who)}</small>`:'')}</li>`).join('')}</ul></div>`).join('')
        : '<p class="muted">この条件のメモはありません。</p>'}
    </div>
    <div class="card" style="display:flex;flex-direction:column;gap:10px">
      <div class="srow"><h2 style="flex:1;margin:0">AIに渡す用テキスト</h2><button class="primary" data-act="sp_mcopy">コピーする</button></div>
      <p class="note">このまま生成AIに貼り付けて「英語表現の一覧にして」などと頼むと、配布用プリントの元になります。</p>
      <textarea id="mexp" class="export" readonly>${esc(spMemoText(g))}</textarea>
    </div>`;
}

/* ----- スピーチの操作 ----- */
function spSaveScore(sc, date){
  /* 直したときは、前の結果を除いた平均を「前」とする */
  const r = spRec(S.user.cls,S.user.no,SP.code); r.score = null;
  const h = spHistory(S.user.cls,S.user.no), before = h.length ? h[h.length-1].run : null;
  r.score = sc; r.date = date || spToday(); SP.editScore = false;
  const h2 = spHistory(S.user.cls,S.user.no);
  SP.justSaved = {before, after:h2[h2.length-1].run}; spStartMemo();
}
const spNum = id => { const v = (document.getElementById(id)||{}).value; const n = parseInt(String(v||'').replace(/[０-９]/g, d => String.fromCharCode(d.charCodeAt(0)-0xFEE0)),10); return isNaN(n)?null:n; };
function spOpen(code){
  if (!code || !spTopic(code)) { toast('お題を選んでください'); return; }
  SP.code = code; SP.editGoal = false; SP.editScore = false; S.view = 'sptopic'; render();
  const r = spRec(S.user.cls,S.user.no,code);
  const f = document.getElementById(r && r.goal != null ? 'score' : 'goal'); if (f && !f.disabled) f.focus();
}
function spStartMemo(){ const r = spRec(S.user.cls,S.user.no,SP.code); SP.memoDraft = r.memo.length ? [...r.memo, ''] : ['','','']; S.view='spmemo'; render(); }
/* 提出ボタンが「ポン」とはじけて「完了」になってから次へ進む */
/* 波形のふちの丸（バッジ）の形を作る */
const BADGE_PATH = (() => { const n = 12, pts = []; for (let i = 0; i <= 240; i++) { const t = i / 240 * Math.PI * 2, r = 25 + 1.8 * Math.cos(n * t); pts.push(`${(28 + r * Math.cos(t)).toFixed(2)},${(28 + r * Math.sin(t)).toFixed(2)}`); } return 'M' + pts.join('L') + 'Z'; })();
/* 提出ボタンがバッジに変わり、チェックが描かれてから次へ進む */
function popDone(btn, next){
  if (!btn || btn.classList.contains('done')) return;
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  btn.style.width = btn.offsetWidth + 'px';
  btn.innerHTML = `<span class="lbl0">${btn.textContent}</span>`;
  btn.classList.add('done'); btn.style.pointerEvents = 'none'; btn.setAttribute('aria-label', '完了');
  const w = document.createElement('span'); w.className = 'badge-wrap';
  w.innerHTML = `<span class="badge-halo"></span>
    <svg class="badge-svg" viewBox="0 0 56 56" aria-hidden="true"><path class="shape" d="${BADGE_PATH}"/>
      <circle class="arc" cx="28" cy="28" r="17"/><path class="chk" d="M18 29 l7 7 l13 -14"/></svg>
    <span class="badge-txt">完了</span>`;
  btn.appendChild(w);
  setTimeout(next, reduce ? 400 : 1350);
}
const SP_ACT = {
  sp_home: () => { S.view='sphome'; SP.justSaved=null; render(); },
  sp_open: () => spOpen(`${SP.pickL}-${SP.pickN}`),
  sp_openc: el => spOpen(el.dataset.v),
  sp_absask: el => { SP.absAsk = el.dataset.v; render(); },
  sp_absno: () => { SP.absAsk = null; render(); },
  sp_absyes: el => {
    const code = el.dataset.v;
    if (el.disabled) return;
    el.disabled = true; el.textContent = '記録中…'; sending(true);
    callServer('saveSpeechAbsent', S.user.token, code).then(res => {
      sending(false); SP.absAsk = null; spPending(code, null);
      const r = spRec(S.user.cls, S.user.no, code);
      if (r) { r.id = res.id; r.absent = true; r.goal = null; r.score = null; delete r.pending; }
      else spRecords.push({id:res.id, cls:S.user.cls, no:S.user.no, code, goal:null, score:null, date:res.date, memo:[], absent:true, yr:FY});
      SP_SEQ = Math.max(SP_SEQ, res.id);
      if (S.view === 'sphome') render();
      toast(`${code} を欠席として記録しました`);
    }, e => { sending(false); el.disabled = false; el.textContent = '欠席として記録'; toast(errText(e), 6000); });
  },
  sp_setgoal: el => {
    const g = spNum('goal'); if (!g || g<1 || g>400){ toast('目標語数を数字で入れてください'); return; }
    document.getElementById('goal').disabled = true;
    const code = SP.code;
    /* 目標はここでは送らない（結果の「提出」でまとめて送る）。画面とタブ（sessionStorage）に覚えておく */
    popDone(el, () => {
      const r = spRec(S.user.cls,S.user.no,code), at = Date.now();
      if (r) { r.goal = g; if (r.score === null) { r.pending = true; r.goalAt = r.goalAt || at; } }
      else spRecords.push({id:PENDING_ID + at, cls:S.user.cls, no:S.user.no, code, goal:g, score:null, date:spToday(), memo:[], pending:true, goalAt:at, yr:FY});
      const x = spRec(S.user.cls,S.user.no,code); if (x.pending) spPending(code, {goal:g, at:x.goalAt});
      if (S.view !== 'sptopic' || SP.code !== code) return;
      SP.editGoal=false; render(); const f=document.getElementById('score'); if (f) f.focus();
    });
  },
  sp_editgoal: () => { SP.editGoal=true; render(); document.getElementById('goal').focus(); },
  sp_setscore: el => {
    const sc = spNum('score'); if (sc===null || sc<0 || sc>400){ toast('語数を数字で入れてください'); return; }
    document.getElementById('score').disabled = true;
    const code = SP.code;
    const r0 = spRec(S.user.cls,S.user.no,code);
    submitWith(el, callServer('saveSpeechBoth', S.user.token, code, r0.goal, sc, r0.goalAt || null), res => {
      const r = spRec(S.user.cls,S.user.no,code);
      r.id = res.id; delete r.pending; r.absent = false; spPending(code, null);
      SP_SEQ = Math.max(SP_SEQ, res.id);
      if (S.view === 'sptopic' && SP.code === code) spSaveScore(sc, res.date);
      else { r.score = sc; r.date = res.date; }
    }, e => {
      if (S.view !== 'sptopic' || SP.code !== code) return;
      render(); const f = document.getElementById('score'); if (f) f.value = sc; toast(failMsg(e), 6000);
    });
  },
  sp_editscore: () => { SP.editScore=true; render(); const f=document.getElementById('score'); f.value=''; f.focus(); },
  sp_memo: () => { SP.justSaved=null; spStartMemo(); },
  sp_memoadd: () => { SP.memoDraft.push(''); render(); document.getElementById('memo'+(SP.memoDraft.length-1)).focus(); },
  sp_memodel: el => { SP.memoDraft.splice(+el.dataset.v,1); if (!SP.memoDraft.length) SP.memoDraft=['']; render(); },
  sp_memosave: el => {
    if (el.disabled) return;
    const code = SP.code, memo = SP.memoDraft.map(m=>m.trim()).filter(Boolean);
    el.disabled = true; el.textContent = '保存中…'; sending(true);
    callServer('saveSpeechMemo', S.user.token, code, memo).then(res => {
      sending(false);
      const r = spRec(S.user.cls,S.user.no,code); r.memo = res.memo;
      if (S.view !== 'spmemo') return;
      S.view='sphome'; SP.justSaved=null; render(); toast(r.memo.length?`メモを${r.memo.length}件保存しました`:'保存しました');
    }, e => {
      sending(false); el.disabled = false; el.textContent = '保存して記録一覧へ';
      toast(failMsg(e).replace('「提出」を', ''), 6000);
    });
  },
  sp_stu: el => { S.tstu=+el.dataset.v; S.ttab='sp_person'; render(); },
  wt_serall: () => { WT.hideSer.clear(); render(); },
  wt_clsall: () => { const gcs = gradeClasses(WT.grade); if (gcs.some(c => WT.hideCls.has(c))) gcs.forEach(c => WT.hideCls.delete(c)); else gcs.forEach(c => WT.hideCls.add(c)); render(); },
  sp_clsall: () => { const gcs = gradeClasses(SP.grade); if (gcs.some(c => SP.hideCls.has(c))) gcs.forEach(c => SP.hideCls.delete(c)); else gcs.forEach(c => SP.hideCls.add(c)); render(); },
  sp_tadd: () => {
    const code = `${SP.tL}-${SP.tN}`, text = document.getElementById('ttext').value.trim();
    if (spTopic(code)){ toast(`${code} はすでに使われています`); return; }
    if (!text){ toast('お題を入れてください'); return; }
    teacherCall(document.querySelector('[data-act=sp_tadd]'), '追加中…', 'addTopic', code, text).then(res => {
      SP_TOPICS.push({code:res.code, text:res.text}); SP.tN=''; render(); toast(`${code} を登録しました`);
    });
  },
  sp_tedit: el => { SP.edit=el.dataset.v; SP.delAsk=null; render(); },
  sp_tcancel: () => { SP.edit=null; SP.delAsk=null; render(); },
  sp_tsave: el => {
    const t = spTopic(el.dataset.v); const tx = document.getElementById('et').value.trim(); if (!tx){ toast('お題を入れてください'); return; }
    teacherCall(el, '保存中…', 'updateTopic', t.code, tx).then(() => { t.text=tx; SP.edit=null; render(); toast('保存しました'); });
  },
  sp_tdel: el => { SP.delAsk=el.dataset.v; SP.edit=null; render(); },
  sp_tdelyes: el => {
    const v = el.dataset.v;
    teacherCall(el, '削除中…', 'deleteTopic', v).then(() => {
      SP_TOPICS = SP_TOPICS.filter(t=>t.code!==v); dropLocal(r => r.code === v && 'goal' in r);
      SP.delAsk=null; render(); toast(`${v} を削除しました`);
    });
  },
  sp_mcopy: () => {
    const ta = document.getElementById('mexp');
    const fallback = () => { ta.focus(); ta.select(); toast('選択しました。コピーしてください'); };
    try { navigator.clipboard.writeText(ta.value).then(()=>toast('コピーしました'), fallback); } catch(_) { fallback(); }
  }
};
const SP_CHG = {
  sp_cls: el => { el.checked ? SP.hideCls.delete(el.dataset.v) : SP.hideCls.add(el.dataset.v); render(); },
  sp_pickL: el => { SP.pickL=el.value; SP.pickN=''; render(); const n=document.getElementById('pickN'); if (n && !n.disabled) n.focus(); },
  sp_pickN: el => { SP.pickN=el.value; render(); },
  sp_tL: el => { SP.tL=el.value; SP.tN=''; render(); },
  sp_tN: el => { SP.tN=el.value; },
  sp_line: el => { SP.lines[el.dataset.v] = el.checked; render(); },
  sp_grade: el => { SP.grade=el.value; SP.bcls='all'; render(); },
  wt_grade: el => { WT.grade = el.value; WT.bcls = 'all'; render(); },
  wt_metric: el => { WT.metric = el.value; render(); },
  wt_ser: el => { el.checked ? WT.hideSer.delete(el.dataset.v) : WT.hideSer.add(el.dataset.v); render(); },
  wt_cls: el => { el.checked ? WT.hideCls.delete(el.dataset.v) : WT.hideCls.add(el.dataset.v); render(); },
  wt_bcls: el => { WT.bcls = el.value; render(); },
  wt_border: el => { WT.border = el.value; render(); },
  sp_bcls: el => { SP.bcls=el.value; render(); },
  sp_border: el => { SP.border=el.value; render(); },
  sp_mcls: el => { SP.mcls=el.value; render(); },
  sp_mcode: el => { SP.mcode=el.value; render(); },
  sp_mded: el => { SP.mDedupe=el.checked; render(); },
  sp_mnm: el => { SP.mNames=el.checked; render(); }
};

/* ----- 生徒のメニュー ----- */
function vMenu(){
  const wc = wordCounts(S.user.cls, S.user.no), sp = spStatsOf(S.user.cls, S.user.no);
  const v = x => S.loading || S.loadErr ? '…' : x;   // 記録を読み込むまでは数字を出さない
  return topbarStudent('') + `<div class="page"><div class="swrap">
    <h2>今日は何をしますか？</h2>
    ${S.loading ? '<p class="note" role="status">記録を読み込み中…</p>' : ''}
    ${S.loadErr ? `<p class="ng" role="alert" style="font-size:.95rem">${esc(S.loadErr)}　<button class="linkbtn" data-act="reloadmine">もう一度読み込む</button></p>` : ''}
    <div class="menu">
      <button class="mcard m-tg" data-act="gotg">
        <span class="mk">単語</span>
        <span class="mt">コツコツ英単語</span>
        <span class="md">フラッシュカードと10問テストで、英単語を覚えます。</span>
        <span class="mstats"><span><small>今日の学習時間</small><b>${v(tgMins(TGTIME.today))}</b></span><span><small>これまでの学習時間</small><b>${v(tgMins(TGTIME.total))}</b></span></span>
      </button>
      <button class="mcard m-read" data-act="gowpm">
        <span class="mk">多読</span>
        <span class="mt">WPMリーディング</span>
        <span class="md">英文を読んで速さ（WPM）を測り、内容の問題に答えます。</span>
        <span class="mstats"><span><small>読んだ語数</small><b>${v(wc.first.toLocaleString())}</b>語</span><span><small>平均</small><b>${v(wc.firstWpm ?? '－')}</b>WPM</span></span>
      </button>
      <button class="mcard m-sp" data-act="gosp">
        <span class="mk">スピーキング</span>
        <span class="mt">1分間スピーチ</span>
        <span class="md">お題について1分話し、ペアが数えた語数と言えなかった表現を記録します。</span>
        <span class="mstats"><span><small>話した時間</small><b>${v(minsTxt(sp.mins))}</b></span><span><small>平均</small><b>${v(sp.last?sp.last.run:'－')}</b>語</span></span>
      </button>
    </div>
  </div></div>`;
}
/* お知らせ：ホーム画面に追加（2026-11-09 からメニューに出していない。戻すときは vMenu に ${homeNotice()} を足す）。入口ページ（github.io）の中で開いたときは、このまま追加できるので手順だけ。
   これまでのリンク（script.google.com）で開いたときは、ここからは追加できないので、入口のリンクを文字で知らせる。
   「閉じる」と、その端末では出さない（localStorage） */
const HOME_URL = ['https:', '', 'nishimura2858.github.io', 'eigo', ''].join('/');   // 入口ページ（「//」を書かない。CLAUDE.md の注意を参照）
const HOME_KEY = 'tadoku_homenote_closed';
function homeNotice(){
  let closed = false;
  try { closed = localStorage.getItem(HOME_KEY) === '1'; } catch (_) {}
  if (closed) return '';
  return `<div class="card homenote" role="region" aria-label="お知らせ">
    <div class="hn-head"><span class="hn-tag">お知らせ</span><b>ホーム画面に「英語学習」のアイコンを追加できます</b>
      <button class="linkbtn" data-act="homenote_close" style="margin-left:auto;font-size:.85rem">閉じる</button></div>
    ${BOOT.viaHome ? `<p class="note" style="margin:6px 0 0">追加すると、次からはアイコンを押すだけでこのログイン画面が開きます。</p>
    <ol class="hn-steps">
      <li><b>iPad（Safari）</b>：上の共有ボタン（四角から矢印）→「ホーム画面に追加」→「追加」</li>
      <li><b>パソコン（Chrome）</b>：︙ →「保存して共有」→「ショートカットを作成」（「ウィンドウとして開く」にチェック）</li>
      <li><b>パソコン（Edge）</b>：… →「アプリ」→「このサイトをアプリとしてインストール」</li>
    </ol>`
    : `<p class="note" style="margin:6px 0 0">このリンクからは追加できません。<b>${esc(HOME_URL)}</b> から開くと、そのページで「ホーム画面に追加」ができます。</p>`}
  </div>`;
}

function vTeacherLogin(){
  if (!TEACHERS.length) return `<div class="page"><div class="login"><h2>先生ログイン</h2>
    <p class="note">スプレッドシートの「先生」シートに、先生ID・名前・暗証番号を入れてから開き直してください。</p></div></div>`;
  return `<div class="page"><div class="login">
    <h2>先生ログイン</h2>
    <label class="f" for="tid">先生ID</label>
    <select id="tid" data-chg="demotid">${TEACHERS.map(t=>`<option value="${t.id}">${t.id}　${esc(t.name)}</option>`).join('')}</select>
    <label class="f" for="tp">暗証番号</label>
    <input id="tp" type="password" inputmode="numeric" autocomplete="off" autocomplete="off" value="${esc(demoPin(TEACHERS[0].id))}">
    <p class="ng" id="terr" role="alert" style="min-height:1.4em;margin:8px 0 0;font-size:.9rem"></p>
    <button class="primary" data-act="tlogin" style="width:100%;margin-top:10px">ログイン</button>
    <p class="note" style="margin-top:16px">先生は全員、すべてのクラスの記録を見られます。</p>
    <p class="note lgnote demonote"><b>デモ版</b>　この先生の暗証番号は <b id="dpin">${esc(demoPin(TEACHERS[0].id) || '－')}</b> です（入力ずみ）。そのまま「ログイン」を押してください。</p>
    ${demoLink('student')}
  </div></div>`;
}

const TMODS = [['tango','コツコツ英単語'],['wpm','多読（WPM）'],['sp','1分間スピーチ'],['students','管理']];
const TMOD_FIRST = {wpm:'w_trend', sp:'sp_trend', tango:'tg_status', students:'s_login'};
function vTeacher(){
  const W = [['w_trend','推移・比較'],['summary','英文ごとの集計'],['grid','クラス一覧表'],['person','個人の伸び'],['reg','英文の登録'],['pedit','英文の編集']];
  const SPT = [['sp_trend','推移・比較'],['sp_class','結果一覧'],['sp_person','生徒個人'],['sp_topics','お題の登録'],['sp_memo','表現メモ']];
  const TGT_TABS = [['tg_status','学習状況'],['tg_rank','よく間違える単語']];
  /* 管理（前の名前は生徒管理）：ログイン状況（最初）／生徒一覧／生徒の追加／先生の管理（管理者の先生だけ）／デモ版の管理（西村先生だけ） */
  const STU = [['s_login','ログイン状況'],['students','生徒一覧'],['s_add','生徒の追加']].concat(TEACHER_LOG ? [['s_teacher','先生の管理']] : []).concat(DEMO_ADMIN ? [['s_demo','デモ版の管理']] : []);
  const tabs = S.tmod==='sp' ? SPT : S.tmod==='tango' ? TGT_TABS : S.tmod==='students' ? STU : W;
  if (!tabs.some(t=>t[0]===S.ttab)) S.ttab = tabs[0][0];
  const noCls = !CLASSES.length && S.tmod !== 'students' && !['reg','pedit','sp_topics','sp_memo'].includes(S.ttab);
  const body = noCls ? '<p class="muted">まだ名簿がありません。上の「管理」で、名簿を読み込むかクラスを作りましょう。</p>' : {w_trend:tWTrend, summary:tSummary, grid:tGrid, person:tPerson, students:tStudents, reg:tRegister, pedit:tPassEdit,
    sp_class:tSpClass, sp_trend:tSpTrend, sp_person:tSpPerson, sp_topics:tSpTopics, sp_memo:tSpMemo, tg_status:tTgStatus, tg_rank:tTgRank, s_login:tLogins, s_add:tStuAdd, s_teacher:tTeachers, s_demo:tDemo}[S.ttab]();
  const showCls = CLASSES.length && ['summary','grid','person','students','s_add','sp_class','sp_person','tg_status','tg_rank'].includes(S.ttab);
  return `<div class="topbar"><div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap"><h1>先生画面</h1>
      <div class="modsw" role="tablist" aria-label="活動"><span class="pill" aria-hidden="true"></span>${TMODS.map(([k,l])=>`<button role="tab" aria-selected="${S.tmod===k}" data-act="tmod" data-v="${k}">${l}</button>`).join('')}</div></div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      ${showCls?`<label for="tclsSel" class="note">クラス</label><select id="tclsSel" data-chg="tcls" style="width:auto">${CLASSES.map(c=>`<option ${S.tcls===c?'selected':''}>${c}</option>`).join('')}</select><span class="note">${roster(S.tcls).length}名</span>`:''}
      <span class="who">${esc(S.teacher.id)} ${esc(S.teacher.name)}</span>
      <button class="btn2" data-act="tlogout">ログアウト</button></div>
    </div>
    <div class="page"><div class="wrap">
      ${`<div class="tabs subtabs" role="tablist" aria-label="表示"><span class="pill" aria-hidden="true"></span>${tabs.map(([k,l])=>`<button class="tab" role="tab" data-act="ttab" data-v="${k}" aria-selected="${S.ttab===k}">${l}</button>`).join('')}</div>`}
      <div class="tbody">${S.tmod==='sp' || S.ttab==='w_trend' ? `<div class="swrap">${body}</div>` : body}</div>
    </div></div>${vSlide()}`;
}

const INP = {
  memo: el => { SP.memoDraft[+el.dataset.i] = el.value; },
  sq_title: el => { S.simple.title = el.value; },
  sq_text: el => {
    S.simple.text = el.value;
    const sents = splitSentences(el.value), words = sents.join(' ').split(/\s+/).filter(w => /[A-Za-z0-9]/.test(w)).length;
    const info = document.getElementById('sqInfo'); if (info) info.textContent = sents.length ? `${sents.length}文・${words}語として登録します（文の区切りは読み上げに使います）。` : '';
    refreshSqJa();
  },
  sq_ja: el => { S.simple.ja = el.value; refreshSqJa(); },
  sq_qtext: el => { S.simple.qtext = el.value; refreshSq(); },
  ai_text: el => { S.ai.text = el.value; },
  pastetext: el => { S.paste.text = el.value; refreshPaste(); },
  petitle: el => { S.pedit.title = el.value; },
  pja: el => { S.pedit.sents[+el.dataset.i].ja = el.value; },
  pnote: el => {
    const i = +el.dataset.i, x = S.pedit.sents[i], p = byId(S.pedit.pid), empty = !el.value.trim();
    /* 空なら文構造なし（英文はそのまま） */
    const sv = empty ? [[p.s[i].en, 'M']] : parseNote(el.value);
    x.note = el.value; x.sv = sv || []; x.hasSv = !empty;
    document.getElementById('ppv' + i).innerHTML = empty ? `<span class="plain">${esc(p.s[i].en)}</span>` : sv ? sv.map(c => chunkHtml(c, noteIsBook(sv))).join('') : '<span class="ng" style="font-size:.9rem">書き方を確認してください（例：S:Ken | V:got | O:a new bike | M:(last Sunday).　節は M:[M&#39;:When | S&#39;:I | V&#39;:got | M&#39;:home], のように書きます）</span>';
    el.style.borderColor = sv ? '' : 'var(--stop)';
    document.getElementById('pdiff' + i).textContent = sv && svText(sv) !== p.s[i].en ? '英文が元と変わっています（語数が変わるとWPMの計算も変わります）' : '';
  },
};
document.addEventListener('input', e => { const el = e.target.closest('[data-inp]'); if (el && INP[el.dataset.inp]) INP[el.dataset.inp](el); });

/* ===== 描画 ===== */
/* 同じ画面の中で描き直すとき、スクロールの位置と、押したばかりの部品のフォーカスを保つ
   （チェックを押すたびに画面の先頭へ戻らないように） */
const SCROLLERS = '.page, .sheet, .tbl, .hist-scroll';
function keepView(){
  const app = document.getElementById('app'), se = document.scrollingElement || document.documentElement;
  const pos = [...app.querySelectorAll(SCROLLERS)].map(e => [e.scrollTop, e.scrollLeft]);
  const win = [se.scrollTop, se.scrollLeft];
  const a = document.activeElement, sel = a && app.contains(a)
    ? (a.id ? '#' + CSS.escape(a.id) : ['data-act','data-chg','data-inp'].filter(k => a.hasAttribute(k)).map(k => `[${k}="${CSS.escape(a.getAttribute(k))}"]`).join('') + (a.dataset.v != null ? `[data-v="${CSS.escape(a.dataset.v)}"]` : ''))
    : '';
  return () => {
    [...app.querySelectorAll(SCROLLERS)].forEach((e, i) => { if (pos[i]) { e.scrollTop = pos[i][0]; e.scrollLeft = pos[i][1]; } });
    se.scrollTop = win[0]; se.scrollLeft = win[1];
    if (sel) { const f = app.querySelector(sel); if (f) f.focus({preventScroll:true}); }
  };
}
function render(){
  const app = document.getElementById('app');
  tgPopClose();   // 単語の意味のふきだし
  if (S.mode === 'teacher') {
    const prevMod = S.lastMod, prevTab = S.lastTab;
    const restore = keepView();
    app.innerHTML = S.teacher ? vTeacher() : vTeacherLogin();
    if (!S.teacher) { S.lastMod = S.lastTab = null; return; }
    const modChanged = prevMod != null && prevMod !== S.tmod;
    const tabChanged = !modChanged && prevTab != null && prevTab !== S.ttab;
    if (prevMod != null && !modChanged && !tabChanged) restore();   // 同じタブの中の変化なら、位置を保つ
    slidePill('.modsw', modChanged ? TMODS.findIndex(m => m[0] === prevMod) : null);
    const tabBtns = [...app.querySelectorAll('.subtabs .tab')];
    slidePill('.subtabs', tabChanged ? tabBtns.findIndex(b => b.dataset.v === prevTab) : null);
    if (modChanged) app.querySelector('.wrap').classList.add('fadein');
    else if (tabChanged) app.querySelector('.tbody').classList.add('fadein');
    S.lastMod = S.tmod; S.lastTab = S.ttab;
    return;
  }
  const key = S.view + '|' + (S.user ? S.user.cls + S.user.no : '');
  const changed = key !== S.lastKey; S.lastKey = key;
  const restore = keepView();
  app.innerHTML = ({login:vLogin, menu:vMenu, list:vList, read:vRead, quiz:vQuiz, result:vResult, review:vReview, quiz1:vQuiz1, sphome:vSpHome, sptopic:vSpTopic, spmemo:vSpMemo,
    tghome:vTgHome, tgrange:vTgRange, tgquiz:vTgQuiz, tgdone:vTgDone, tgcard:vTgCard})[S.view]();
  /* 生徒画面の切り替えもふわっと表示（上のバーは動かさない） */
  if (changed) { const body = app.querySelector('.page, .split'); if (body) body.classList.add('fadein'); }
  else restore();   // 同じ画面の中の変化なら、位置を保つ
}
/* 切替ボタンの背景が、前に選んでいたところから新しいところへすべるように動く */
function slidePill(sel, from){
  const sw = document.querySelector(sel); if (!sw) return;
  const pill = sw.querySelector('.pill'), btns = sw.querySelectorAll('button'), on = sw.querySelector('[aria-selected="true"]');
  if (!pill || !on) return;
  const put = b => { pill.style.width = b.offsetWidth + 'px'; pill.style.height = b.offsetHeight + 'px'; pill.style.transform = `translate(${b.offsetLeft}px,${b.offsetTop}px)`; };
  pill.style.transition = 'none';
  put(from != null && from >= 0 && btns[from] ? btns[from] : on);
  void pill.offsetWidth;
  pill.style.transition = '';
  if (from != null && from >= 0) requestAnimationFrame(() => put(on));
}
/* 画面幅が変わったら背景の位置を合わせ直す */
window.addEventListener('resize', () => { slidePill('.modsw', null); slidePill('.subtabs', null); });
/* 読む：はじめの STOP_MIN 秒はストップを押せない（すぐ止めて平均をくずすのを防ぐ） */
const STOP_MIN = 15;
const stopLocked = () => performance.now() - S.t0 < STOP_MIN * 1000;
function tick(){
  const el = document.getElementById('timer'); if (el) el.textContent = fmt(performance.now()-S.t0);
  const b = document.getElementById('rbtn');
  if (b && b.disabled && !stopLocked()) { b.disabled = false; const n = document.getElementById('rlock'); if (n) n.style.visibility = 'hidden'; }
  raf = requestAnimationFrame(tick);
}

/* ===== サーバーとのやりとり ===== */
/* google.script.run を Promise にする。混雑などで失敗したら、少し待って最大3回まで自動で再送する。
   サーバーが「NG|…」「LOGIN|…」で返した失敗（パスワード違いなど）は再送しない */
function callServer(fn, ...args){
  return new Promise((resolve, reject) => {
    let tries = 0;
    const go = () => google.script.run
      .withSuccessHandler(resolve)
      .withFailureHandler(e => {
        if (/(NG|LOGIN)\|/.test(String(e && e.message || e)) || ++tries > 3) return reject(e);
        setTimeout(go, 1500 * tries + Math.random() * 1500);
      })[fn](...args);
    go();
  });
}
function errText(e){
  const m = String(e && e.message || e).match(/(?:NG|LOGIN|BUSY)\|(.*)$/);
  return m ? m[1] : '送信できませんでした。通信の状態を確かめてください。';
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
/* 画面下の「送信中…」 */
function sending(on){
  let el = document.getElementById('sending');
  if (on && !el) { el = document.createElement('div'); el.id = 'sending'; el.className = 'sending'; el.setAttribute('role', 'status'); el.textContent = '送信中…'; document.body.appendChild(el); }
  if (!on && el) el.remove();
}
/* 「提出」ボタン：演出（popDone）と保存を同時に進める。演出が終わってもまだ保存中なら「送信中…」を出す */
function submitWith(btn, req, ok, ng){
  let settled = false; req.then(() => settled = true, () => settled = true);
  const anim = new Promise(res => popDone(btn, res));
  anim.then(() => { if (!settled) sending(true); });
  Promise.all([req, anim]).then(([res]) => { sending(false); ok(res); }, e => { sending(false); ng(e); });
}
/* 通信の失敗・混雑のときだけ「もう一度」と添える（サーバーが断ったときは、その理由だけを出す） */
const failMsg = e => errText(e) + (/(NG|LOGIN)\|/.test(String(e && e.message || e)) ? '' : '（もう一度「提出」を押してください）');
/* ログインした生徒の記録を裏で読み込む。届いたらメニューの数字を出し直す */
function loadMine(){
  const u = S.user;
  S.loading = true; S.loadErr = '';
  callServer('getStudentData', u.token).then(d => {
    if (S.user !== u) return;   // そのあいだにログアウトした
    setMine(d); S.loading = false;
    if (S.view === 'menu') render();
  }, e => {
    if (S.user !== u) return;
    S.loading = false;
    if (/LOGIN\|/.test(String(e && e.message || e))) { ACT.logout(); toast(errText(e), 5000); return; }
    S.loadErr = '記録を読み込めませんでした。';
    if (S.view === 'menu') render();
  });
}
/* 記録を読み込むまでは、英文やお題を開かせない（読んだ英文を「1回目」として読み直さないように） */
function notReady(){
  if (S.loading) { toast('記録を読み込み中です。少し待ってから押してください'); return true; }
  if (S.loadErr) { toast('記録を読み込めていません。「もう一度読み込む」を押してください', 4000); return true; }
  return false;
}
/* まだ送っていない目標（結果の「提出」で送る）。ページを開き直しても消えないよう、タブ（sessionStorage）にも置く */
const PENDING_ID = 1e13;   // 送る前の仮の記録ID（本物のIDより大きくして、並びの最後にする）
function spPendingAll(){ try { return JSON.parse(sessionStorage.getItem('tadoku_spgoal') || '{}'); } catch (_) { return {}; } }
function spPending(code, val){
  const all = spPendingAll(), k = S.user.cls + '|' + S.user.no + '|' + code;
  if (val) all[k] = val; else delete all[k];
  try { sessionStorage.setItem('tadoku_spgoal', JSON.stringify(all)); } catch (_) {}
}
/* ログインした生徒の記録を、デモと同じ形（records / spRecords）に入れる */
function setMine(d){
  const u = S.user;
  records.length = 0; spRecords.length = 0;
  if (!u) return;
  if (d.fy) FY = d.fy;
  /* 進級前の記録も、今のクラス・番号の記録として入れる（ランク・ヤマネコ・これまでの記録は全部の年度で数える） */
  d.wpm.forEach(r => { const p = byCode(r.code); if (p) records.push({cls:u.cls, no:u.no, pid:p.id, att:r.att, wpm:r.wpm, correct:r.correct, total:r.total, date:r.date, yr:numOrNull(r.yr)}); });
  d.sp.forEach(r => spRecords.push({id:r.id, cls:u.cls, no:u.no, code:r.code, goal:numOrNull(r.goal), score:numOrNull(r.score), date:r.date, memo:r.memo || [], absent:!!r.absent, yr:numOrNull(r.yr)}));
  S.classDone = d.classDone || [];
  tgSetMine(d.tango, d.tangoTime);
  SP_SEQ = Math.max(0, ...spRecords.map(r => r.id));
  /* まだ送っていない目標を戻す（結果がもう保存されているお題の分は捨てる） */
  Object.entries(spPendingAll()).forEach(([k, v]) => {
    const [cls, no, code] = k.split('|');
    if (cls !== u.cls || +no !== u.no) return;
    const r = spRec(u.cls, u.no, code);
    if (r && r.score !== null) { spPending(code, null); return; }
    if (r) { r.goal = v.goal; r.pending = true; r.goalAt = v.at; }
    else spRecords.push({id:PENDING_ID + v.at, cls:u.cls, no:u.no, code, goal:v.goal, score:null, date:spToday(), memo:[], pending:true, goalAt:v.at, yr:FY});
  });
}
/* サーバーから届いた「空」は、null のほか undefined になることもあるので、数でなければ null にそろえる */
const numOrNull = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) ? null : Number(v);
/* パスワードがなかった生徒に、サーバーが割り振ったときのお知らせ */
function pwNotice(d){ if (d && d.pwAssigned) toast(`パスワードがなかった${d.pwAssigned}人に割り振りました（「管理」で確認できます）`, 6000); }
/* 先生：全クラスの記録を、デモと同じ形（records / spRecords / ROSTER の最終ログイン）に入れる */
/* クラスの表（records / spRecords）は今年度の分だけ。全部の年度は ALL_W / ALL_SP（生徒個人の表で使う） */
/* 管理 → デモ版の管理（西村先生だけ）。デモ版（不特定多数に見せている別のアプリ）の訪問の記録をまとめて出す（サーバーの getDemoStats） */
const DMS = {d: null, loading: false, err: ''};
function demoLoad(force){
  if (DMS.loading || (DMS.d && !force)) return;
  DMS.loading = true; DMS.err = '';
  const done = () => { DMS.loading = false; if (S.mode === 'teacher' && S.ttab === 's_demo') render(); };
  callServer('getDemoStats', S.teacher.token).then(d => { DMS.d = d; done(); }, e => { DMS.err = errText(e); done(); });
}
function tDemo(){
  if (!DMS.d && !DMS.err) demoLoad();
  const d = DMS.d;
  const head = `<div class="row-inline" style="margin:0 0 10px">
      ${d ? `<span class="note">${fmtDT(d.at)} に読み込んだ記録です</span>` : ''}
      <button class="btn2" data-act="demoreload" ${DMS.loading ? 'disabled' : ''}>${DMS.loading ? '読み込み中…' : '読み直す'}</button>
      ${DMS.err ? `<span class="ng">読み込めませんでした（${esc(DMS.err)}）</span>` : ''}</div>`;
  if (!d) return head + (DMS.err ? '' : '<p class="muted">デモ版の記録を読み込み中…</p>');
  const tile = (title, x, sub) => `<div class="dmtile"><h3>${title}</h3>
      <div class="dmnum"><b>${x.people.toLocaleString()}</b>人</div>
      <div class="note">訪問 ${x.visits.toLocaleString()}回・使った時間 ${minText(x.sec)}</div>${sub ? `<div class="note">${sub}</div>` : ''}</div>`;
  const md = ymd => { const [y, m, dd] = ymd.split('-').map(Number), w = '日月火水木金土'[new Date(y, m - 1, dd).getDay()]; return `${m}/${dd}（${w}）`; };
  const pmax = Math.max(1, ...d.byDay.map(r => r[1]));
  const kv = m => Object.keys(m).sort((a, b) => m[b] - m[a]).map(k => `${esc(k)} ${m[k]}回`).join('　') || '－';
  const login = Object.keys(d.login).filter(k => k !== '（なし）').map(k => `${esc(k)}でログイン ${d.login[k]}回`).join('　') || 'まだありません';
  return head + `<div class="dmgrid">
      ${tile('これまでの合計', d.all, d.first ? `${fmtDT(d.first)} から` : 'まだ記録がありません')}
      ${tile('今日', d.today)}${tile('この7日', d.week)}${tile('この30日', d.month)}</div>
    <div class="form" style="max-width:none">
      <h2>日ごとの利用（この14日）</h2>
      <div class="tbl"><table><thead><tr><th>日付</th><th class="c">人数</th><th class="c">訪問</th><th class="c">使った時間</th><th style="min-width:140px"></th></tr></thead><tbody>
        ${d.byDay.slice().reverse().map(([ymd, p, v, sec]) => `<tr><td>${md(ymd)}</td><td class="c">${p || '<span class="muted">0</span>'}</td><td class="c">${v || '<span class="muted">0</span>'}</td><td class="c">${sec ? minText(sec) : '<span class="muted">－</span>'}</td>
          <td><div class="dmbar" style="width:${(p / pmax * 100).toFixed(1)}%" aria-hidden="true"></div></td></tr>`).join('')}
      </tbody></table></div>
      <p class="note">開いた画面：${kv(d.page)}　／　端末：${kv(d.dev)}　／　${login}　／　2日以上来た人：${d.repeat}人</p>
    </div>
    <div class="form" style="max-width:none;margin-top:20px">
      <h2>最近の訪問（新しい順・50件まで）</h2>
      ${d.recent.length ? `<ul class="lglist">${d.recent.map(([t0, t1, no, nth, page, sec, lg, dev]) => `<li class="${sameDay(t0, Date.now()) ? 'today' : ''}"><span class="lgago">${agoText(t1)}</span>
        <div><b>${no}人目の人</b><small class="muted">（${nth === 1 ? 'はじめて' : nth + '回目'}・${esc(dev)}）</small>が${esc(page)}画面を開き${lg ? `、${esc(lg)}でログインし` : ''}、<b>${minText(sec)}</b>使いました
        <div class="note">${fmtDT(t0)}〜${fmtDT(t1).replace(/^.*）/, '')}</div></div></li>`).join('')}</ul>` : '<p class="muted">まだだれも来ていません。</p>'}
    </div>
    <p class="note" style="margin-top:12px">デモ版（データはすべて架空・毎晩元に戻る）を開いた記録です。「人」は端末のブラウザごとに数えます（同じ人でもパソコンとスマホで開けば2人、ブラウザのデータを消したり、プライベートブラウズで開いたりすると新しい人）。氏名やメールアドレスは記録しません。使った時間は、画面を開いていて1分以内に操作があった時間だけで、2分ごとに送るので少し短めに出ます。</p>`;
}
function setAll(d){
  records.length = 0; spRecords.length = 0; ALL_W.length = 0; ALL_SP.length = 0;
  if (d.fy) FY = d.fy;
  (d.wpm || []).forEach(([cls, no, code, att, wpm, correct, total, date, sid, yr, sec, t], k) => { const p = byCode(code); if (p) ALL_W.push({k, cls, no, pid:p.id, att, wpm, correct, total, date, sid:sid || '', yr:numOrNull(yr), sec:numOrNull(sec), t:numOrNull(t)}); });
  (d.sp || []).forEach(([id, cls, no, code, goal, score, date, memo, absent, sid, yr, t]) => ALL_SP.push({id, cls, no, code, goal: numOrNull(goal), score: numOrNull(score), date, memo: String(memo || '').split('\n').map(x => x.trim()).filter(Boolean), absent: !!absent, sid:sid || '', yr:numOrNull(yr), t:numOrNull(t)}));
  S.loadedAt = Date.now();
  records.push(...ALL_W.filter(r => r.yr === null || r.yr === FY));
  spRecords.push(...ALL_SP.filter(r => r.yr === null || r.yr === FY));
  SP_SEQ = Math.max(0, ...ALL_SP.map(r => r.id));
  /* 名簿は先生のときだけ、パスワード・氏名つきで作り直す */
  Object.keys(ROSTER).forEach(k => delete ROSTER[k]);
  addLocal((d.roster || []).map(([cls, no, lastLogin, pw, name, sid]) => ({cls, no, lastLogin, pw, name, sid})));
  /* 管理者の先生だけ：先生の最終ログイン */
  TEACHER_LOG = d.teachers || null;
  DEMO_ADMIN = !!d.demoAdmin;
  UNASSIGNED.length = 0;
  (d.unassigned || []).forEach(([, , lastLogin, pw, name, sid]) => UNASSIGNED.push({sid, name, lastLogin, pw}));
}
/* 先生画面の記録から消す（生徒・お題を消したとき） */
function dropLocal(test){
  [records, spRecords, ALL_W, ALL_SP].forEach(a => { for (let j = a.length - 1; j >= 0; j--) if (test(a[j])) a.splice(j, 1); });
}
/* 名簿（ROSTER / CLASSES）に生徒を足す。クラスが新しければクラスも足す */
const clsCmp = (a, b) => { const x = a.match(/\d+/g), y = b.match(/\d+/g); return (x[0]-y[0]) || (x[1]-y[1]); };
function addLocal(list){
  list.forEach(x => { const L = ROSTER[x.cls] = ROSTER[x.cls] || []; if (!L.some(s => s.no === x.no)) L.push({no:x.no, lastLogin:x.lastLogin || null, pw:x.pw, name:x.name || '', sid:x.sid || '', cls:x.cls}); });
  Object.values(ROSTER).forEach(L => L.sort((a,b) => a.no - b.no));
  CLASSES.length = 0; CLASSES.push(...Object.keys(ROSTER).sort(clsCmp));
  if (!CLASSES.includes(S.tcls)) S.tcls = CLASSES[0];
}
/* 先生の書き込み：ボタンを押せなくして「送信中…」。失敗したら理由を出してボタンを戻す */
function teacherCall(btn, label, fn, ...args){
  if (btn && btn.disabled) return new Promise(() => {});
  const old = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = label; }
  sending(true);
  return new Promise(resolve => callServer(fn, S.teacher.token, ...args).then(r => { sending(false); resolve(r); }, e => {
    sending(false);
    if (btn && document.body.contains(btn)) { btn.disabled = false; btn.textContent = old; }
    toast(errText(e), 6000);
  }));
}
/* 採点（画面に出す値と、サーバーに送る値を同じにする） */
function scoreNow(){
  const p = byId(S.pid), hide = qsHide(p), show = qsShow(p);
  const detail = show.filter((q,i) => S.ans[i] === q.a).length;
  const gist = hide.filter((q,i) => S.gans[i] === q.a).length;
  const prevAll = atts(S.user.cls, S.user.no, p.id);
  return {detail, gist, gn: hide.length, correct: detail + gist, total: hide.length + show.length, wpm: Math.round(p.words / (S.ms/60000)),
          att: prevAll.length + 1, prev: prevAll[prevAll.length-1] || null};
}

/* ===== 操作 ===== */
const ACT = {
  login: el => {
    const cls = document.getElementById('lc').value, no = +document.getElementById('ln').value, pw = z2h(document.getElementById('lp').value);
    const err = document.getElementById('lerr');
    if (!/^\d{4}$/.test(pw)) { err.textContent = 'パスワードは4桁の数字です。'; return; }
    if (el.disabled) return;
    el.disabled = true; el.textContent = '確認中…'; err.textContent = '';
    callServer('login', cls, no, pw, true).then(res => {
      S.user = {cls, no, token: res.token, sid: res.sid || ''}; setMine({wpm:[], sp:[]});
      try { sessionStorage.setItem('tadoku_user', JSON.stringify(S.user)); } catch (_) {}
      try { localStorage.setItem('tadoku_last', JSON.stringify({cls, no})); } catch (_) {}
      S.view = 'menu'; loadMine(); render();
    }, e => {
      el.disabled = false; el.textContent = 'ログイン'; err.textContent = errText(e);
    });
  },
  logout: () => {
    tgLeave();
    cancelAnimationFrame(raf); S.user = null; S.view = 'login'; S.loading = false; S.loadErr = ''; setMine({wpm:[], sp:[]});
    try { sessionStorage.removeItem('tadoku_user'); } catch (_) {}
    render();
  },
  back: () => { cancelAnimationFrame(raf); if ('speechSynthesis' in window) speechSynthesis.cancel(); S.view = 'list'; render(); },
  open: el => {
    const p = el.dataset.v ? byId(+el.dataset.v) : byCode(`${S.wL}-${S.wN}`);
    if (!p) { toast('英文を選んでください'); return; }
    S.pid = p.id;
    if (rec(S.user.cls, S.user.no, S.pid)) { S.view = 'review'; }
    else { S.view = 'read'; S.rs = 'ready'; }
    render();
  },
  start: () => { S.rs = 'reading'; S.t0 = performance.now(); render(); tick(); },
  stop: () => {
    if (stopLocked()) return;
    S.ms = performance.now() - S.t0; cancelAnimationFrame(raf);
    const p = byId(S.pid);
    S.ans = qsShow(p).map(() => null); S.gans = qsHide(p).map(() => null); S.reqId = newId(); S.view = S.gans.length ? 'quiz1' : 'quiz'; render();
  },
  gans: el => {
    const i = +el.dataset.q, q = qsHide(byId(S.pid))[i];
    S.gans[i] = q.t === 'mc' ? +el.dataset.v : el.dataset.v === 'true';
    el.parentElement.querySelectorAll('.opt').forEach(b => b.setAttribute('aria-pressed', b === el));
    document.getElementById('nextBtn').disabled = S.gans.some(a => a === null);
  },
  tostage2: () => { S.view = 'quiz'; render(); },
  ans: el => {
    const i = +el.dataset.q, q = qsShow(byId(S.pid))[i];
    S.ans[i] = q.t === 'mc' ? +el.dataset.v : el.dataset.v === 'true';
    el.parentElement.querySelectorAll('.opt').forEach(b => b.setAttribute('aria-pressed', b === el));
    const n = S.ans.filter(a => a !== null).length;
    document.getElementById('cnt').textContent = n;
    document.getElementById('gradeBtn').disabled = n < S.ans.length;
  },
  grade: el => {
    document.querySelectorAll('.qside .opt, .sheet .opt').forEach(b => b.disabled = true);
    const p = byId(S.pid), R = scoreNow();
    const req = callServer('saveWpmRecord', S.user.token, {reqId:S.reqId, code:p.code, sec:S.ms/1000, words:p.words, wpm:R.wpm,
      gist:R.gist, gn:R.gn, detail:R.detail, correct:R.correct, total:R.total, att:R.att});
    submitWith(el, req, res => ACT.gradeNow(R, res), e => { if (S.view === 'quiz' || S.view === 'quiz1') { render(); toast(failMsg(e), 6000); } });
  },
  gradeNow: (R, res) => {
    const p = byId(S.pid);
    records.push({cls:S.user.cls, no:S.user.no, pid:p.id, att:R.att, wpm:R.wpm, correct:R.correct, total:R.total, date:(res && res.date) || spToday(), yr:FY});
    S.last = {ans:[...S.ans], gans:[...S.gans], gist:R.gist, gn:R.gn, detail:R.detail, wpm:R.wpm, correct:R.correct, total:R.total, ms:S.ms, att:R.att, prev:R.prev};
    S.reqId = null; S.view = 'result'; render();
  },
  review: el => { S.pid = +el.dataset.v; S.view = 'review'; render(); },
  retry: () => { if ('speechSynthesis' in window) speechSynthesis.cancel(); S.view = 'read'; S.rs = 'ready'; render(); },
  tja: () => { S.showJa = !S.showJa; render(); },
  tsv: () => { S.showSv = !S.showSv; render(); },
  say: el => say(byId(S.pid).s[+el.dataset.v].en),
  sayall: () => say(byId(S.pid).en),
  hush: () => { if ('speechSynthesis' in window) speechSynthesis.cancel(); },
  tcls: el => { S.tcls = el.dataset.v; S.sel.clear(); S.bulkAsk = false; render(); },
  ttab: el => { S.ttab = el.dataset.v; render(); },
  lmore: () => { S.lmore = true; render(); },
  /* ログイン状況の「読み直す」：最終ログイン・記録と、単語の記録を読み直す */
  demoreload: el => { el.disabled = true; el.textContent = '読み込み中…'; demoLoad(true); },
  loginreload: el => {
    el.disabled = true; el.textContent = '読み込み中…';
    callServer('getTeacherData', S.teacher.token).then(d => { setAll(d); tgTeacherLoad(true); render(); },
      e => { toast(errText(e), 6000); render(); });
  },
  stu: el => { S.tstu = +el.dataset.v; S.ttab = 'person'; render(); },
  tlogin: el => {
    const id = document.getElementById('tid').value, pin = z2h(document.getElementById('tp').value), err = document.getElementById('terr');
    if (!pin) { err.textContent = '暗証番号を入れてください。'; return; }
    if (el.disabled) return;
    el.disabled = true; el.textContent = '読み込み中…'; err.textContent = '';
    callServer('teacherLogin', id, pin).then(res => {
      S.teacher = {id, name: res.name, token: res.token}; setAll(res.data);
      try { sessionStorage.setItem('tadoku_teacher', JSON.stringify(S.teacher)); } catch (_) {}
      S.tmod = 'students'; S.ttab = TMOD_FIRST[S.tmod]; render(); pwNotice(res.data);   /* 開いたら 生徒管理 → ログイン状況 */
    }, e => { el.disabled = false; el.textContent = 'ログイン'; err.textContent = errText(e); });
  },
  tmod: el => { if (S.tmod === el.dataset.v) return; S.tmod = el.dataset.v; S.ttab = TMOD_FIRST[S.tmod]; S.delAsk = null; render(); },
  menu: () => { tgLeave(); cancelAnimationFrame(raf); if ('speechSynthesis' in window) speechSynthesis.cancel(); S.view = 'menu'; render(); },
  gowpm: () => { if (notReady()) return; S.view = 'list'; render(); },
  gosp: () => { if (notReady()) return; S.view = 'sphome'; SP.justSaved = null; render(); },
  reloadmine: () => { loadMine(); render(); },
  homenote_close: () => { try { localStorage.setItem(HOME_KEY, '1'); } catch (_) {} render(); },
  tlogout: () => {
    S.teacher = null; setAll({wpm:[], sp:[], roster:[]});
    try { sessionStorage.removeItem('tadoku_teacher'); } catch (_) {}
    render();
  },
  pw: el => { const k = S.tcls + '-' + el.dataset.v; S.showPw[k] = !S.showPw[k]; render(); },
  pwall: () => { const any = Object.values(S.showPw).some(Boolean); S.showPw = {}; if (!any) roster(S.tcls).forEach(s => S.showPw[S.tcls + '-' + s.no] = true); render(); },
  pwnew: el => {
    const cls = S.tcls, s = roster(cls).find(x => x.no === +el.dataset.v);
    teacherCall(el, '再発行中…', 'resetPassword', cls, s.no).then(res => { s.pw = res.pw; S.showPw[cls + '-' + s.no] = true; render(); toast(`${s.no}番のパスワードを再発行しました`); });
  },
  del: el => { S.delAsk = S.tcls + '-' + el.dataset.v; render(); },
  gsort: el => {
    const [tab, key] = el.dataset.v.split('|'), st = S.sort[tab];
    S.sort[tab] = key === 'no' ? {key:'no', dir:1} : st && st.key === key ? {key, dir:-st.dir} : {key, dir:-1};
    render();
  },
  bulkask: () => { S.bulkAsk = true; refreshBulk(); },
  bulkno: () => { S.bulkAsk = false; refreshBulk(); },
  selclear: () => { S.sel.clear(); S.bulkAsk = false; refreshBulk(); },
  bulkyes: el => {
    const cls = S.tcls, nos = roster(cls).filter(s => S.sel.has(cls + '-' + s.no)).map(s => s.no);
    if (!nos.length) return;
    teacherCall(el, '削除中…', 'deleteStudents', cls, nos).then(() => {
      const set = new Set(nos), list = roster(cls);
      const sids = new Set(list.filter(s => set.has(s.no)).map(s => s.sid).filter(Boolean));
      dropLocal(r => r.sid ? sids.has(r.sid) : r.cls === cls && set.has(r.no));
      for (let j = list.length - 1; j >= 0; j--) if (set.has(list[j].no)) list.splice(j, 1);
      S.sel.clear(); S.bulkAsk = false; S.delAsk = null; render(); toast(`${cls}の${nos.length}人を削除しました`);
    });
  },
  delno: () => { S.delAsk = null; render(); },
  delyes: el => {
    const cls = S.tcls, no = +el.dataset.v;
    teacherCall(el, '削除中…', 'deleteStudent', cls, no).then(() => {
      const list = roster(cls), i = list.findIndex(s => s.no === no), one = list[i];
      dropLocal(r => one && one.sid && r.sid ? r.sid === one.sid : r.cls === cls && r.no === no);
      if (i >= 0) list.splice(i, 1);
      S.delAsk = null; render(); toast(`${cls} ${no}番を削除しました`);
    });
  },
  addstu: el => {
    const cls = S.tcls, no = parseInt(z2h(document.getElementById('addNo').value), 10);
    if (!no || no < 1 || no > 99) return toast('出席番号を入れてください');
    if (roster(cls).some(s => s.no === no)) return toast(`${no}番はすでにいます`);
    teacherCall(el, '追加中…', 'addStudents', cls, [no]).then(res => {
      addLocal(res.added); S.showPw[cls + '-' + no] = true; render(); toast(`${cls} ${no}番を追加しました（パスワードは「生徒一覧」で見られます）`, 5000);
    });
  },
  /* クラスをまとめて作る（氏名なし。1〜人数番） */
  mkcls: el => {
    const g = document.getElementById('mkG').value, c = document.getElementById('mkC').value, n = parseInt(z2h(document.getElementById('mkN').value), 10);
    if (!n || n < 1 || n > 60) return toast('人数を数字で入れてください（1〜60）');
    const cls = `${g}年${c}組`;
    teacherCall(el, '作成中…', 'addStudents', cls, Array.from({length:n}, (_, i) => i + 1)).then(res => {
      addLocal(res.added); S.tcls = cls; render();
      toast(res.added.length ? `${cls}に${res.added.length}人を作りました` : `${cls}の1〜${n}番はもういます`);
    });
  }
};
const CHG = {
  cls: () => { const c = document.getElementById('lc').value; document.getElementById('ln').innerHTML = stuOptions(c); CHG.sid(); },
  sid: () => {
    const c = document.getElementById('lc').value, n = +document.getElementById('ln').value;
    document.getElementById('sidv').textContent = sid(c, n);
    /* デモ版：選んだ生徒のパスワードを出して入れておく */
    const pw = demoPw(c, n), d = document.getElementById('dpw'), lp = document.getElementById('lp');
    if (d) d.textContent = pw || '－';
    if (lp) lp.value = pw;
  },
  demotid: el => {
    const pin = demoPin(el.value), d = document.getElementById('dpin'), tp = document.getElementById('tp');
    if (d) d.textContent = pin || '－';
    if (tp) tp.value = pin;
  },
  rate: el => { S.rate = +el.value; },
  voice: el => { S.voice = el.value; say('Hello. This is a sample voice.'); },
  wL: el => { S.wL = el.value; S.wN = ''; render(); const n = document.getElementById('wN'); if (n && !n.disabled) n.focus(); },
  wN: el => { S.wN = el.value; render(); },
  sl_code: el => { SL.code = el.value; slReset(); render(); },
  stu: el => { S.tstu = +el.value; render(); },
  tcls: el => { S.tcls = el.value; S.delAsk = null; S.sel.clear(); S.bulkAsk = false; render(); },
  lcls: el => { S.lcls = el.value; S.lmore = false; render(); },
  selstu: el => { const k = S.tcls + '-' + el.dataset.v; el.checked ? S.sel.add(k) : S.sel.delete(k); S.bulkAsk = false; refreshBulk(); },
  selall: el => { roster(S.tcls).forEach(s => { const k = S.tcls + '-' + s.no; el.checked ? S.sel.add(k) : S.sel.delete(k); }); S.bulkAsk = false; refreshBulk(); }
};
/* ===== 名簿の読み込み ===== */
const z2h = v => String(v ?? '').replace(/[０-９Ａ-Ｚａ-ｚ]/g, d => String.fromCharCode(d.charCodeAt(0)-0xFEE0)).trim();
function normCls(v, g){
  const t = z2h(v);
  if (g != null && /^\d+$/.test(z2h(g)) && /^\d+/.test(t)) return `${+z2h(g)}年${parseInt(t,10)}組`;
  const m = t.match(/(\d)\s*(?:年|-|ー|－|\/|_|\.)?\s*(\d+)\s*組?/);
  return m ? `${+m[1]}年${+m[2]}組` : null;
}
function parseRoster(rows, file){
  const hi = rows.findIndex(r => r.some(c => /氏名|名前|生徒名/.test(String(c))));
  if (hi < 0) return {file, rows:[], errors:['「氏名」の見出しが見つかりません']};
  const H = rows[hi].map(c => String(c).trim());
  const col = re => H.findIndex(h => re.test(h));
  const cName = col(/氏名|名前|生徒名/), cNo = col(/番号|出席|^No/i), cG = col(/学年/), cC = col(/クラス|組/);
  const out = [], errors = []; let blank = 0;
  rows.slice(hi+1).forEach((r, i) => {
    if (!r.some(c => String(c).trim())) return;
    const cls = normCls(r[cC], cG >= 0 && cG !== cC ? r[cG] : null);
    const no = parseInt(z2h(r[cNo]), 10), name = String(r[cName] ?? '').trim();
    if (cls && no && !name) { blank++; return; }
    if (!cls || !no || !name) { errors.push(`${hi+i+2}行目`); return; }
    out.push({cls, no, name});
  });
  out.sort((a,b) => a.cls.localeCompare(b.cls, 'ja', {numeric:true}) || a.no - b.no);
  return {file, rows: out, errors, blank};
}
async function readRosterFile(f){
  try {
    const buf = await f.arrayBuffer();
    let wb;
    if (/\.csv$/i.test(f.name)) {
      let text; try { text = new TextDecoder('utf-8', {fatal:true}).decode(buf); } catch (_) { text = new TextDecoder('shift_jis').decode(buf); }
      wb = XLSX.read(text.replace(/^\uFEFF/, ''), {type:'string'});
    } else wb = XLSX.read(buf, {type:'array'});
    const sheet = wb.Sheets['名簿'] || wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, {header:1, defval:'', raw:false});
    S.imp = parseRoster(rows, f.name);
  } catch (e) { S.imp = {file:f.name, rows:[], errors:['ファイルを読み込めませんでした。Excel（.xlsx）かCSVで保存し直してください']}; }
  render();
}
/* ===== パスワードカード（印刷用Excel）：A4縦に 2列×4段＝8人。切り取り線つき ===== */
/* 罫線・文字の大きさ・用紙設定を書けるよう、このときだけ ExcelJS を読み込む */
function loadExcelJS(){
  return new Promise((ok, ng) => {
    if (window.ExcelJS) return ok();
    const sc = document.createElement('script');
    sc.src = ['https:', '', 'cdnjs.cloudflare.com', 'ajax', 'libs', 'exceljs', '4.4.0', 'exceljs.min.js'].join('/');   // 「//」を書かない（上の注意を参照）
    sc.onload = () => ok(); sc.onerror = () => ng(new Error('ExcelJS'));
    document.head.appendChild(sc);
  });
}
async function makePwCards(cls){
  await loadExcelJS();
  const list = roster(cls).slice().sort((a, b) => a.no - b.no);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(cls, {pageSetup: {paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    horizontalCentered: true, margins: {left: .4, right: .4, top: .45, bottom: .5, header: .2, footer: .25}}});
  ws.views = [{showGridLines: false}];   // 画面で開いたときも見やすく（印刷には枠線だけが出る）
  ws.headerFooter.oddFooter = `&C&9 ${cls}　パスワードカード（&P / &N）`;   // 「&9」は文字の大きさ。数字がくっつかないよう空白を入れる
  ws.columns = [{width: 46}, {width: 4}, {width: 46}];   // カード・すきま・カード
  /* カード1枚 = 5行 ＋ すきま1行（URLは長くて折り返せず切れてしまうので、カードには入れない） */
  const H = [26, 40, 20, 46, 30], GAP = 22;
  const dash = {style: 'dashed', color: {argb: 'FF8A94A6'}};
  const card = (r0, col, s) => {
    const cells = H.map((_, i) => ws.getCell(r0 + i, col));
    const sidTxt = s.sid || '－';
    cells[0].value = `${cls}　${s.no}番`;               cells[0].font = {size: 12, bold: true};
    cells[1].value = s.name || '（氏名なし）';              cells[1].font = {size: 20, bold: true, color: {argb: s.name ? 'FF1F2A44' : 'FF8A94A6'}};
    cells[2].value = `ID ${sidTxt}`;                       cells[2].font = {size: 10, color: {argb: 'FF5C6A80'}};
    cells[3].value = {richText: [{text: 'パスワード　', font: {size: 11, bold: true}}, {text: String(s.pw || '－'), font: {size: 26, bold: true}}]};
    cells[4].value = '先生から配られたURLを開き、クラスと出席番号を選んで\nパスワードを入れる';  cells[4].font = {size: 9, color: {argb: 'FF5C6A80'}};
    cells.forEach((c, i) => {
      c.alignment = {horizontal: 'center', vertical: 'middle', wrapText: true};
      c.border = {left: dash, right: dash, ...(i === 0 ? {top: dash} : {}), ...(i === H.length - 1 ? {bottom: dash} : {})};
    });
  };
  const per = H.length + 1;
  for (let k = 0; k < list.length; k += 2) {
    const band = k / 2, r0 = band * per + 1;
    H.forEach((h, i) => { ws.getRow(r0 + i).height = h; });
    ws.getRow(r0 + H.length).height = GAP;
    card(r0, 1, list[k]);
    if (list[k + 1]) card(r0, 3, list[k + 1]);
    if (band % 4 === 3 && k + 2 < list.length) ws.getRow(r0 + H.length).addPageBreak();   // 8人ごとに改ページ
  }
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  const a = document.createElement('a'); a.href = url; a.download = `パスワードカード_${cls}.xlsx`; a.target = '_self';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return list.length;
}

/* 名簿テンプレート（今の名簿入り）を作って渡す */
async function downloadTemplate(){
  if (typeof XLSX === 'undefined') { toast('Excelを作る部品を読み込めませんでした。ページを開き直してください'); return; }
  const rows = [['クラス','番号','氏名']];
  CLASSES.forEach(c => { const m = c.match(/(\d)年(\d+)組/); roster(c).forEach(s => rows.push([`${m[1]}-${m[2]}`, s.no, s.name || ''])); });
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{wch:8},{wch:6},{wch:20}];
  ws['!autofilter'] = {ref:`A1:C${rows.length}`};
  const how = XLSX.utils.aoa_to_sheet([
    ['名簿テンプレートの使い方'], [''],
    ['1. 「名簿」シートの「氏名」の列に、生徒の氏名を入力します。'],
    ['2. クラスは「1-1」「1-2」のように「学年-組」で書きます。全クラスを同じシートにまとめて入力できます。'],
    ['3. 生徒を増やすときは、行を足してクラス・番号・氏名を入れます。'],
    ['4. 見出し（1行目）は消さずに保存し、アプリの「名簿の読み込み」からアップロードします。'],
    ['5. 氏名が空の行は読み込み時にとばします。']
  ]);
  how['!cols'] = [{wch:90}];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '名簿');
  XLSX.utils.book_append_sheet(wb, how, '書き方');
  const buf = XLSX.write(wb, {type:'array', bookType:'xlsx'});
  const url = URL.createObjectURL(new Blob([buf], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  const a = document.createElement('a'); a.href = url; a.download = '名簿テンプレート.xlsx'; a.target = '_self';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast('テンプレートを保存しました（ダウンロードを確認してください）');
}
Object.assign(ACT, {
  tpl: () => downloadTemplate(),
  pwcards: el => {
    if (el.disabled) return;
    const cls = S.tcls, old = el.textContent;
    el.disabled = true; el.textContent = '作成中…';
    makePwCards(cls).then(n => { toast(`${cls}の${n}人分のパスワードカードを保存しました（A4 1枚に8人）`, 4000); },
      () => { toast('Excelを作れませんでした。通信の状態を確かめて、もう一度押してください', 6000); })
      .finally(() => { el.disabled = false; el.textContent = old; });
  },
  impcancel: () => { S.imp = null; render(); },
  impapply: el => {
    teacherCall(el, '反映中…', 'importRoster', S.imp.rows.map(r => ({cls:r.cls, no:r.no, name:r.name}))).then(res => {
      S.imp.rows.forEach(r => { const st = ROSTER[r.cls] && stu(r.cls, r.no); if (st) st.name = r.name; });
      addLocal(res.added);
      S.imp = null; S.showNames = true; render();
      toast(`氏名を${res.updated}人分反映しました${res.added.length?`（${res.added.length}人を追加）`:''}`);
    });
  }
});
Object.assign(ACT, {
  pedit: el => {
    const p = byId(+el.dataset.v);
    S.pedit = {pid:p.id, title:p.title, sents:p.s.map(x => ({sv:x.sv, ja:x.ja, note:x.hasSv === false ? '' : (x.note || toNote(x.sv)), hasSv:x.hasSv !== false}))};
    render(); window.scrollTo(0,0);
  },
  peditcancel: () => { S.pedit = null; render(); },
  gsave: el => {
    const L = el.dataset.v || document.getElementById('gnNewL').value;
    const name = (document.getElementById(el.dataset.v ? 'gn' + L : 'gnNew') || {}).value || '';
    teacherCall(el, '保存中…', 'setGroupName', L, name).then(res => {
      if (res.name) GROUPS[L] = res.name; else delete GROUPS[L];
      render(); toast(res.name ? `${L} を「${groupLabel(L)}」にしました` : `${L} の名前を消しました`);
    });
  },
  pbulkask: () => { S.pbulkAsk = true; refreshPbulk(); },
  pbulkno: () => { S.pbulkAsk = false; refreshPbulk(); },
  pselclear: () => { S.psel.clear(); S.pbulkAsk = false; refreshPbulk(); },
  pbulkyes: el => {
    const sel = P.filter(p => S.psel.has(p.id));
    if (!sel.length) return;
    teacherCall(el, '削除中…', 'deletePassages', sel.map(p => p.code)).then(res => {
      const ids = new Set(sel.map(p => p.id));
      for (let i = P.length - 1; i >= 0; i--) if (ids.has(P[i].id)) P.splice(i, 1);
      dropLocal(r => ids.has(r.pid));
      S.psel.clear(); S.pbulkAsk = false; S.pdelAsk = null; render();
      toast(`${res.passages}本の英文を削除しました${res.deleted ? `（記録 ${res.deleted}件も削除）` : ''}`, 5000);
    });
  },
  pdel: el => { S.pdelAsk = +el.dataset.v; render(); },
  sl_open: el => slOpen(el.dataset.v),
  sl_close: () => slClose(),
  sl_go: () => slToggle(),
  sl_reset: () => { slReset(); slDraw(); },
  sl_prev: () => slMove(-1),
  sl_next: () => slMove(1),
  sl_full: () => slFull(),
  wdel: el => { S.wdelAsk = +el.dataset.v; render(); },
  wdelno: () => { S.wdelAsk = null; render(); },
  wdelyes: el => {
    const r = ALL_W.find(x => x.k === +el.dataset.v), p = r && byId(r.pid);
    if (!r || !p) return;
    teacherCall(el, '削除中…', 'deleteWpmRecord', {sid:r.sid, cls:r.cls, no:r.no, code:p.code, att:r.att}).then(() => {
      dropLocal(x => x === r);
      /* 残りの記録の「回」を付け直す（サーバーと同じ。ALL_W は日時の順） */
      ALL_W.filter(x => x.pid === r.pid && (r.sid ? x.sid === r.sid : !x.sid && x.cls === r.cls && x.no === r.no)).forEach((x, i) => { x.att = i + 1; });
      S.wdelAsk = null; render();
      toast(`${p.code}（${r.att}回目・WPM ${r.wpm}）の記録を削除しました`);
    });
  },
  pdelno: () => { S.pdelAsk = null; render(); },
  pdelyes: el => {
    const p = byId(+el.dataset.v);
    if (!p) return;
    teacherCall(el, '削除中…', 'deletePassage', p.code).then(res => {
      /* 画面の英文と、その英文の記録を消す */
      const i = P.indexOf(p); if (i >= 0) P.splice(i, 1);
      dropLocal(r => r.pid === p.id);
      S.pdelAsk = null; render();
      toast(`${p.code} を削除しました${res.deleted ? `（記録 ${res.deleted}件も削除）` : ''}`);
    });
  },
  peditsave: () => {
    const E = S.pedit, p = byId(E.pid);
    const bad = E.sents.findIndex(x => !x.sv.length);
    if (bad >= 0) { toast(`${bad+1}文目の文構造の書き方を確認してください`); document.getElementById('pnt'+bad).focus(); return; }
    if (S.busy) return;
    const btn = document.querySelector('[data-act=peditsave]'); S.busy = true; btn.disabled = true; btn.textContent = '保存中…'; sending(true);
    callServer('updatePassage', S.teacher.token, p.code, E.title, E.sents.map(x => ({en:svText(x.sv), note:x.hasSv ? x.note.trim() : '', ja:x.ja}))).then(() => {
      S.busy = false; sending(false); ACT.peditdone(E, p);
    }, e => { S.busy = false; sending(false); btn.disabled = false; btn.textContent = '保存する'; toast(errText(e), 6000); });
  },
  peditdone: (E, p) => {
    p.title = E.title.trim() || p.title;
    p.s = E.sents.map(x => ({sv:x.sv, ja:x.ja.trim(), hasSv:x.hasSv, note:x.hasSv ? x.note.trim() : ''}));
    const before = p.words;
    passageDerive(p);
    S.pedit = null; render();
    toast(`${p.code} を保存しました${before !== p.words ? `（語数 ${before} → ${p.words}）` : ''}`);
  },
  pimpcancel: () => { S.pimp = null; render(); },
  pasteclear: () => { S.paste.text = ''; S.paste.pick = {}; render(); },
  pasteapply: el => {
    const T = S.paste, rows = pasteRows();
    if (!rows.length || rows.some(r => r.choice === null)) return;
    const cls = T.cls;
    teacherCall(el, '登録中…', 'applyClassList', cls, rows.map(r => ({no:r.no, name:r.name, sid:r.choice || ''}))).then(res => {
      /* 名簿が大きく変わるので、記録ごと読み直す */
      callServer('getTeacherData', S.teacher.token).then(d => {
        setAll(d); S.paste = null; S.tcls = cls; S.showNames = true; S.sel.clear(); render();
        toast(`${cls}に登録しました：新しく追加 ${res.added}人・進級／移動 ${res.moved}人${res.out ? `・クラスから外れた ${res.out}人（未所属）` : ''}`, 7000);
      }, () => { toast('登録しました。ページを開き直すと反映されます', 6000); });
    });
  },
  udelask: () => { S.uAsk = true; render(); },
  udelno: () => { S.uAsk = false; render(); },
  udelyes: el => {
    const sids = [...S.usel];
    if (!sids.length) return;
    teacherCall(el, '削除中…', 'deleteUnassigned', sids).then(res => {
      const set = new Set(sids);
      dropLocal(r => set.has(r.sid));
      for (let j = UNASSIGNED.length - 1; j >= 0; j--) if (set.has(UNASSIGNED[j].sid)) UNASSIGNED.splice(j, 1);
      S.usel.clear(); S.uAsk = false; render(); toast(`未所属の${res.deleted}人を削除しました`);
    });
  },
  regway: el => { S.regWay = el.dataset.v; render(); },
  sq_pat: el => { S.simple.pattern = el.dataset.v; render(); },
  sq_pick: el => { S.simple.ans[+el.dataset.q] = +el.dataset.v; refreshSq(); },
  sq_clear: () => { S.simple = null; render(); },
  sq_check: () => {
    const it = simpleToItem();
    if (it.errs.length) { toast(it.errs[0], 5000); return; }
    pimpCheck([it]); S.pimp = {file:'かんたん入力', items:[it], src:'simple'}; render(); window.scrollTo(0, 0);
  },
  ai_copy: () => {
    const text = aiPrompt();
    const done = () => toast('指示文をコピーしました。AIに貼り付けて、英文を入れて送ってください', 4000);
    const fallback = () => { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (_) { toast('コピーできませんでした。「指示文の中身を見る」から選んでコピーしてください', 5000); } ta.remove(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
  },
  ai_check: () => {
    if (!S.ai.text.trim()) { toast('AIの返事を貼り付けてください'); return; }
    S.pimp = parseAiResult(S.ai.text); render(); window.scrollTo(0, 0);
  },
  pimpapply: el => {
    pimpCheck(S.pimp.items);
    const ok0 = S.pimp.items.filter(it => !it.errs.length && !it.codeErr);
    if (!ok0.length || el.disabled) return;
    el.disabled = true; el.textContent = '登録中…'; sending(true);
    const send = ok0.map(it => ({code:it.code, title:it.title, s:it.s.map(x => ({en:svText(x.sv), note:x.hasSv ? (x.note || toNote(x.sv)) : '', ja:x.ja})), gs:it.gs, q:it.q, pre:!!it.pre}));
    callServer('importPassages', S.teacher.token, send).then(res => {
      sending(false); ACT.pimpdone(ok0.filter(it => res.added.includes(it.code)), res);
    }, e => { sending(false); el.disabled = false; el.textContent = `${ok0.length}本を登録する`; toast(errText(e), 6000); });
  },
  pimpdone: (ok, res) => {
    const date = res.date;
    ok.forEach(it => {
      const p = {id: Math.max(0, ...P.map(x => x.id)) + 1, code: it.code, title: it.title || '（タイトルなし）', date, s: it.s.map(x => ({sv:x.sv, ja:x.ja, hasSv:x.hasSv !== false, note:x.hasSv !== false ? (x.note || toNote(x.sv)) : ''})), gs: it.gs, q: it.q, pre: !!it.pre};
      passageDerive(p);
      P.push(p);
    });
    P.sort((a,b) => a.id - b.id);
    if (S.pimp.src === 'simple' && ok.length) S.simple = null;
    if (S.pimp.src === 'ai' && ok.length && S.ai) S.ai.text = '';
    S.pimp = null; S.ttab = 'summary'; render();
    const sk = res.skipped.map(x => `${x.code}（${x.err}）`).join('、');
    toast((ok.length ? `${ok.map(it=>it.code).join('、')} を登録しました。生徒画面で選べます` : '登録した英文はありません') + (sk ? `。登録しなかったもの：${sk}` : ''), sk ? 8000 : 3000);
  }
});
Object.assign(CHG, {
  pasteg: el => { S.paste.g = el.value; S.paste.pick = {}; render(); },
  pastec: el => { S.paste.c = el.value; S.paste.pick = {}; render(); },
  pastepick: el => { S.paste.pick[el.dataset.k] = el.value === '?' ? null : el.value; refreshPaste(); },
  usel: el => { el.checked ? S.usel.add(el.dataset.v) : S.usel.delete(el.dataset.v); S.uAsk = false; render(); },
  uselall: el => { UNASSIGNED.forEach(s => el.checked ? S.usel.add(s.sid) : S.usel.delete(s.sid)); S.uAsk = false; render(); },
  psel: el => { const id = +el.dataset.v; el.checked ? S.psel.add(id) : S.psel.delete(id); S.pbulkAsk = false; refreshPbulk(); },
  pselall: el => { P.forEach(p => el.checked ? S.psel.add(p.id) : S.psel.delete(p.id)); S.pbulkAsk = false; refreshPbulk(); },
  pimpPre: el => { S.pimp.items[+el.dataset.i].pre = !!el.value; render(); },
  ai_set: el => { const k = el.dataset.k; S.ai[k] = el.type === 'checkbox' ? el.checked : /^(gn|dn)$/.test(k) ? +el.value : el.value; render(); },
  pimpL: el => { const it = S.pimp.items[+el.dataset.i]; it.L = el.value; it.N = ''; pimpCheck(S.pimp.items); render(); },
  pimpN: el => { const it = S.pimp.items[+el.dataset.i]; it.N = el.value; pimpCheck(S.pimp.items); render(); },
  pfile: el => { const f = el.files && el.files[0]; if (f) readPassageFile(f); },
  impfile: el => { const f = el.files && el.files[0]; if (f) readRosterFile(f); },
  names: el => { S.showNames = el.checked; render(); }
});
document.addEventListener('dragover', e => { const d = e.target.closest && e.target.closest('#drop, #pdrop'); if (d) { e.preventDefault(); d.classList.add('over'); } });
document.addEventListener('dragleave', e => { const d = e.target.closest && e.target.closest('#drop, #pdrop'); if (d) d.classList.remove('over'); });
document.addEventListener('drop', e => { const d = e.target.closest && e.target.closest('#drop, #pdrop'); if (!d) return; e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) (d.id === 'pdrop' ? readPassageFile : readRosterFile)(f); });
Object.assign(ACT, SP_ACT); Object.assign(CHG, SP_CHG);
Object.assign(ACT, TG_ACT); Object.assign(CHG, TG_CHG);
document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el && ACT[el.dataset.act]) ACT[el.dataset.act](el); });
document.addEventListener('change', e => { const el = e.target.closest('[data-chg]'); if (el && CHG[el.dataset.chg]) CHG[el.dataset.chg](el); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.isComposing) return;
  const map = {lp:'login', tp:'tlogin', goal:'sp_setgoal', score:'sp_setscore', ttext:'sp_tadd'};
  const act = map[e.target.id];
  if (act) { e.preventDefault(); document.querySelector(`[data-act="${act}"]`)?.click(); }
});
/* スライド：スペース＝スタート／一時停止、R＝リセット、←→＝お題、Esc＝閉じる（プルダウンの操作中は除く） */
document.addEventListener('keydown', e => {
  if (S.mode !== 'teacher' || !SL.code || e.isComposing || e.target.tagName === 'SELECT') return;
  const k = e.key;
  if (k === ' ' || k === 'Spacebar') { e.preventDefault(); if (!e.repeat) slToggle(); }
  else if (k === 'Escape') { if (!document.fullscreenElement) slClose(); }
  else if (k === 'r' || k === 'R') { slReset(); slDraw(); }
  else if (k === 'ArrowLeft') slMove(-1);
  else if (k === 'ArrowRight') slMove(1);
});
document.addEventListener('keydown', e => {
  if (S.mode !== 'student' || S.view !== 'read' || e.code !== 'Space' || e.repeat) return;
  e.preventDefault(); S.rs === 'ready' ? ACT.start() : ACT.stop();
});
/* ===== はじめの表示 ===== */
/* ほかのサイトに埋めこまれていないか（クリックジャッキング対策）。
   このアプリは入口ページ（github.io）の中に出せるようにしているので、埋めこんでいるページが Google か入口ページ以外なら、何も出さない。
   ancestorOrigins は Chrome・Safari・Edge にある（ないブラウザでは確かめられないので、そのまま出す） */
const FRAME_OK = (() => {
  const ok = o => /^https:\x2f\x2f(script\.google\.com|[a-z0-9-]+\.script\.googleusercontent\.com|[a-z0-9-]+-script\.googleusercontent\.com|nishimura2858\.github\.io)$/.test(o);
  try { const a = location.ancestorOrigins; return !a || [...a].every(ok); } catch (_) { return true; }
})();
if (!FRAME_OK) {
  document.getElementById('app').innerHTML = '<div class="page"><p class="muted" style="text-align:center;margin-top:40px">このページでは表示できません。先生から配られたリンクから開いてください。</p></div>';
  throw new Error('framed by an unknown site');
}
if (BOOT.page === 'teacher') S.mode = 'teacher';
/* ===== デモ版：訪問の記録（サーバーは デモ.js の demoPing。本番の「管理 → デモ版の管理」で見る） =====
   端末ID はこの端末のブラウザに覚えさせた乱数（氏名などは送らない）。使った時間は、画面を開いていて60秒以内に操作があった時間だけ数える。
   送るのは、開いたとき・2分ごと（時間が増えていれば）・画面を隠したとき */
const DEMO_TRK = (() => {
  const rid = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  let vid = '';
  try { vid = localStorage.getItem('demo_vid') || ''; if (!vid) { vid = rid(); localStorage.setItem('demo_vid', vid); } } catch (_) { vid = rid(); }
  const ua = navigator.userAgent;
  const dev = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : 'PC';
  return {visit: rid(), vid, dev, sec: 0, sent: -1, last: Date.now(), tick: Date.now()};
})();
function demoSend(){
  const T = DEMO_TRK, sec = Math.round(T.sec);
  if (sec === T.sent) return;
  T.sent = sec;
  try { google.script.run.withFailureHandler(() => {}).demoPing({visit: T.visit, vid: T.vid, page: BOOT.page, sec, login: S.teacher ? 'T' : S.user ? 'S' : '', dev: T.dev}); } catch (_) {}
}
['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach(ev => document.addEventListener(ev, () => { DEMO_TRK.last = Date.now(); }, {passive: true, capture: true}));
setInterval(() => {
  const T = DEMO_TRK, now = Date.now();
  if (document.visibilityState === 'visible' && now - T.last < 60000) T.sec += Math.min(10, (now - T.tick) / 1000);
  T.tick = now;
}, 5000);
setInterval(demoSend, 120000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') demoSend(); });
demoSend();
/* ページを開き直したときは、ログインしたままにする（タブを閉じると消える） */
(() => {
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem('tadoku_user') || 'null'); } catch (_) {}
  /* 一時期あった「この端末ではログインしたままにする」で端末に残ったものを消す */
  try { localStorage.removeItem('tadoku_keep'); } catch (_) {}
  if (S.mode === 'teacher') {
    let t = null; try { t = JSON.parse(sessionStorage.getItem('tadoku_teacher') || 'null'); } catch (_) {}
    if (!t) { render(); return; }
    document.getElementById('app').innerHTML = '<div class="page"><p class="muted" style="text-align:center;margin-top:40px">読み込み中…</p></div>';
    callServer('getTeacherData', t.token).then(d => { S.teacher = t; setAll(d); S.tmod = 'students'; S.ttab = TMOD_FIRST[S.tmod]; render(); pwNotice(d); }, () => {
      try { sessionStorage.removeItem('tadoku_teacher'); } catch (_) {}
      render();
    });
    return;
  }
  if (!saved || !ROSTER[saved.cls]) { render(); return; }
  S.user = saved; S.view = 'menu';
  loadMine(); render();
})();
