
/* ===== 単語（システム英単語の3秒クイズ）：画面側 =====
   ・単語データはサーバーの 単語データ.js（BOOT.tango）。[Stage, 番号, 単語, 発音, 意味, ページ, 品詞]。単語ID は「Stage-番号」
   ・app.html より先に読み込む（ここは関数と表だけ。ACT への登録・画面の切り替えは app.html）
   ・正規表現の中に引用符をそのまま書かない（\x27＝'）。GAS が画面を送り出すときに壊れるため（CLAUDE.md「気をつけること」） */
const TG_POS = ['動詞', '名詞', '形容詞', '副詞・その他'];
const TG = (BOOT.tango || []).map(([st, no, w, pr, m, pg, pos]) => ({id: st + '-' + no, st, no, w, pr, m, pg, pos}));
const TG_BY = Object.fromEntries(TG.map(x => [x.id, x]));
const TG_N = [1, 2, 3, 4].map(s => TG.filter(x => x.st === s).length);
const TG_NO = [1, 2, 3, 4].map(s => { const a = TG.filter(x => x.st === s).map(x => x.no); return a.length ? [Math.min(...a), Math.max(...a)] : [1, 1]; });
/* 単語データにある Stage（デモ版は Stage1 だけ） */
const TG_STS = [1, 2, 3, 4].filter(s => TG_N[s - 1]);
const TG_LIMIT = 3000;   // 制限時間（ミリ秒）
const TG_SET = 10;       // 1セットの問題数
const TG_MIX = 3;        // 多読の英文からまぜる単語の数（まで）
const tgStageName = st => st === 4 ? 'Stage4（多義語）' : 'Stage' + st;
const tgPlain = w => w.replace(/[¹²³]/g, '');
const tgShuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* 自分の状態 {単語ID: {ok: 覚えた, c: 正解回数, w: 間違い回数}}（setMine で入れる） */
let TGS = {};
/* 自分の単語の学習時間（秒）。メニューに出す。送ったぶんをその場で足す */
const TGTIME = {today: 0, total: 0};
function tgSetMine(list, time){
  TGTIME.today = Number(time && time[0]) || 0; TGTIME.total = Number(time && time[1]) || 0;
  TGS = {};
  (list || []).forEach(([id, ok, c, w]) => { if (TG_BY[id]) TGS[id] = {ok: Number(ok) === 1, c: Number(c) || 0, w: Number(w) || 0}; });
}
const tgLearned = st => TG.filter(x => x.st === st && TGS[x.id] && TGS[x.id].ok).length;
const tgLearnedAll = () => Object.values(TGS).filter(s => s.ok).length;

/* ===== 英文の中のシス単を見つける ===== */
/* 不規則な変化（よく出るもの）。変化形 → 元の形 */
const TG_IRR = Object.fromEntries(('went:go gone:go was:be were:be been:be had:have has:have did:do done:do does:do made:make took:take taken:take came:come gave:give given:give ' +
  'got:get gotten:get saw:see seen:see knew:know known:know thought:think found:find told:tell said:say left:leave felt:feel kept:keep brought:bring ' +
  'bought:buy built:build caught:catch taught:teach sought:seek fought:fight held:hold stood:stand understood:understand ran:run met:meet led:lead ' +
  'fed:feed fell:fall fallen:fall grew:grow grown:grow drew:draw drawn:draw threw:throw thrown:throw wrote:write written:write rode:ride ridden:ride ' +
  'rose:rise risen:rise drove:drive driven:drive spoke:speak spoken:speak broke:break broken:break chose:choose chosen:choose froze:freeze frozen:freeze ' +
  'woke:wake ate:eat eaten:eat began:begin begun:begin sang:sing sung:sing drank:drink swam:swim lain:lie paid:pay laid:lay sold:sell sent:send ' +
  'spent:spend lent:lend bent:bend meant:mean lost:lose shot:shoot sat:sit slept:sleep swept:sweep wept:weep dealt:deal won:win hung:hang ' +
  'struck:strike stuck:stick dug:dig shook:shake shaken:shake forgot:forget forgotten:forget hid:hide hidden:hide bit:bite bitten:bite flew:fly flown:fly ' +
  'wore:wear worn:wear tore:tear torn:tear bore:bear born:bear borne:bear swore:swear became:become overcame:overcome withdrew:withdraw withdrawn:withdraw ' +
  'heard:hear arose:arise arisen:arise fled:flee bred:breed bound:bind ground:grind wound:wind sank:sink sunk:sink shone:shine forbade:forbid forbidden:forbid ' +
  'children:child men:man women:woman feet:foot teeth:tooth mice:mouse lives:life wives:wife knives:knife leaves:leaf halves:half shelves:shelf thieves:thief ' +
  'better:good best:good worse:bad worst:bad').split(' ').map(x => x.split(':')));
/* -s / -ing を外すとまちがえる語 */
const TG_KEEP = new Set(('news always perhaps was has is its us as this his yes thus series species means ' +
  'evening morning thing things nothing something anything everything during ceiling spring string king ring sing wing bring').split(' '));
const TG_IDX = {}, TG_PHR = [];
TG.forEach(x => {
  const k = tgPlain(x.w).toLowerCase().trim();
  if (/\s/.test(k)) { const t = k.split(/\s+/), ph = TG_PHR.find(p => p.k === k); ph ? ph.ids.push(x.id) : TG_PHR.push({k, t, ids: [x.id]}); }
  else (TG_IDX[k] = TG_IDX[k] || []).push(x.id);
});
/* その語の元の形の候補（そのまま → 不規則 → -s・-ed・-ing・-er・-est を外したもの） */
function tgCands(t){
  const c = [t], add = x => { if (x.length >= 3) c.push(x); };
  if (/[\x27’]s$/.test(t)) { t = t.slice(0, -2); c.push(t); }
  if (TG_IRR[t]) c.push(TG_IRR[t]);
  if (TG_KEEP.has(t)) return c;
  if (/ies$/.test(t)) add(t.slice(0, -3) + 'y');
  if (/(s|x|z|ch|sh|o)es$/.test(t)) add(t.slice(0, -2));
  if (/[^s]s$/.test(t)) add(t.slice(0, -1));
  if (/ied$/.test(t)) add(t.slice(0, -3) + 'y');
  if (/ed$/.test(t)) { add(t.slice(0, -2)); add(t.slice(0, -1)); if (/([b-df-hj-np-tv-z])\1ed$/.test(t)) add(t.slice(0, -3)); }
  if (/ing$/.test(t)) { add(t.slice(0, -3)); add(t.slice(0, -3) + 'e'); if (/([b-df-hj-np-tv-z])\1ing$/.test(t)) add(t.slice(0, -4)); if (/ying$/.test(t)) add(t.slice(0, -4) + 'ie'); }
  if (/ier$/.test(t)) add(t.slice(0, -3) + 'y');
  if (/iest$/.test(t)) add(t.slice(0, -4) + 'y');
  if (/er$/.test(t)) { add(t.slice(0, -2)); add(t.slice(0, -1)); }
  if (/est$/.test(t)) { add(t.slice(0, -3)); add(t.slice(0, -2)); }
  return c;
}
/* 1語 → 単語IDの配列（なければ null）。そのままの形で見つかれば、それを優先 */
function tgLookup(t){
  for (const c of tgCands(t.toLowerCase())) if (TG_IDX[c]) return TG_IDX[c];
  return null;
}
const TG_TOKEN = /[A-Za-z]+(?:[\x27’][A-Za-z]+)?/g;
/* 英文の中のシス単を探す → [{s: 始まり, e: 終わり, ids}] */
function tgFind(text){
  const toks = [...String(text).matchAll(TG_TOKEN)], out = [];
  for (let k = 0; k < toks.length; k++) {
    let ids = null, end = k;
    for (const ph of TG_PHR) {
      const n = ph.t.length;
      if (k + n > toks.length) continue;
      let ok = true;
      for (let j = 0; j < n && ok; j++) {
        const lw = toks[k + j][0].toLowerCase();
        ok = j < n - 1 ? lw === ph.t[j] : tgCands(lw).includes(ph.t[j]);
        if (ok && j) ok = /^\s+$/.test(text.slice(toks[k + j - 1].index + toks[k + j - 1][0].length, toks[k + j].index));
      }
      if (ok) { ids = ph.ids; end = k + n - 1; break; }
    }
    if (!ids) ids = tgLookup(toks[k][0]);
    if (!ids) continue;
    out.push({s: toks[k].index, e: toks[end].index + toks[end][0].length, ids});
    k = end;
  }
  return out;
}
/* 英文の文字 → シス単に下線をつけた HTML（生徒画面だけ。押すと意味が出る） */
function tgMark(text){
  text = String(text == null ? '' : text);
  if (!TG.length || S.mode !== 'student') return esc(text);
  let out = '', pos = 0;
  tgFind(text).forEach(h => {
    out += esc(text.slice(pos, h.s)) + `<span class="tw" data-act="tw" data-v="${h.ids.join(',')}" role="button" tabindex="0">${esc(text.slice(h.s, h.e))}</span>`;
    pos = h.e;
  });
  return out + esc(text.slice(pos));
}
/* 英文に出てくるシス単（1語につき1つ。多義語より Stage1〜3 を優先） */
function tgPassageIds(p){
  if (p._tg) return p._tg;
  const set = new Set();
  tgFind(p.en).forEach(h => { const ids = h.ids.slice().sort((a, b) => TG_BY[a].st - TG_BY[b].st); set.add(ids[0]); });
  return p._tg = [...set];
}
/* いちばん最近読んだ英文の、まだ覚えていないシス単（次のクイズにまぜる） */
function tgMix(){
  if (!S.user) return {p: null, ids: []};
  const mine = records.filter(r => r.cls === S.user.cls && r.no === S.user.no);
  const last = mine[mine.length - 1], p = last && byId(last.pid);
  if (!p) return {p: null, ids: []};
  return {p, ids: tgPassageIds(p).filter(id => !(TGS[id] && TGS[id].ok))};
}

/* ===== 単語の意味のふきだし（英文の下線を押したとき） ===== */
let TW_AT = null;   // ふきだしを出している語
function tgPopClose(){ const p = document.getElementById('twpop'); if (p) p.remove(); TW_AT = null; }
/* 語のすぐ下（下に入らなければ上）に置く。語が画面の外に出たら閉じる */
function tgPopPlace(){
  const pop = document.getElementById('twpop'), el = TW_AT;
  if (!pop || !el) return;
  const r = el.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight, w = pop.offsetWidth, h = pop.offsetHeight;
  if (!el.isConnected || r.bottom < 0 || r.top > vh) { tgPopClose(); return; }
  pop.style.left = Math.max(12, Math.min(r.left, vw - w - 12)) + 'px';
  pop.style.top = (r.bottom + 6 + h > vh - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
}
function tgPop(el){
  tgPopClose();
  const ids = el.dataset.v.split(',').filter(id => TG_BY[id]);
  if (!ids.length) return;
  const pop = document.createElement('div');
  pop.id = 'twpop'; pop.className = 'twpop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', '単語の意味');
  pop.innerHTML = `<div class="twh"><b lang="en">${esc(el.textContent)}</b>
      <button class="play tgsay" data-act="tgsay" data-v="${ids[0]}" aria-label="発音を聞く">▶</button>
      <button class="twx" data-act="twclose" aria-label="閉じる">×</button></div>` +
    ids.map(id => { const x = TG_BY[id], s = TGS[id];
      return `<div class="twi"><div class="twm">${x.st === 4 ? '<span class="tgpoly">多義語</span>' : ''}${esc(x.m)}</div>
        <div class="note"><span lang="en">${esc(x.w)}</span>（${esc(x.pr)}）　${tgStageName(x.st)}　No.${x.no}・${TG_POS[x.pos]}${s ? `　<b class="${s.ok ? 'ok' : 'ng'}">${s.ok ? '覚えた' : 'まだ'}</b>` : ''}</div></div>`; }).join('');
  document.body.appendChild(pop);
  TW_AT = el;
  tgPopPlace();
}
document.addEventListener('click', e => { if (!e.target.closest('#twpop, .tw')) tgPopClose(); }, true);
document.addEventListener('scroll', () => tgPopPlace(), true);
window.addEventListener('resize', () => tgPopPlace());

/* 学習時間の見せ方：1時間5分／12分／30秒 */
const tgMins = sec => { sec = Math.round(sec || 0); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60);
  return h ? `${h}<small>時間</small>${m}<small>分</small>` : m ? `${m}<small>分</small>` : `${sec}<small>秒</small>`; };
/* 文字だけの形：1時間5分／12分（1分未満は0分） */
const tgMinsText = sec => { const m = Math.floor((sec || 0) / 60), h = Math.floor(m / 60); return h ? `${h}時間${m % 60}分` : `${m}分`; };
/* ===== 学習時間：操作と操作のあいだが60秒未満なら数える（60秒以上何もしなかった時間は数えない） ===== */
const TGT = {last: 0, ms: 0};
function tgTouch(){
  if (!S.user || S.mode !== 'student' || !/^tg/.test(S.view)) { TGT.last = 0; return; }
  const t = Date.now();
  if (TGT.last && t - TGT.last < 60000) TGT.ms += t - TGT.last;
  TGT.last = t;
}
document.addEventListener('pointerdown', tgTouch, true);
document.addEventListener('keydown', tgTouch, true);
document.addEventListener('visibilitychange', () => { if (document.hidden) TGT.last = 0; });
function tgTakeSec(){ const s = Math.floor(TGT.ms / 1000); TGT.ms -= s * 1000; return s; }

/* ===== 送る（送れなかった分はタブに残し、次に送る） ===== */
const TGQ_KEY = 'tadoku_tgq';
const TGQ = (() => { try { return JSON.parse(sessionStorage.getItem(TGQ_KEY) || '[]'); } catch (_) { return []; } })();
const tgQSave = () => { try { sessionStorage.setItem(TGQ_KEY, JSON.stringify(TGQ)); } catch (_) {} };
let TG_BUSY = false, TG_ERR = '';
function tgSend(payload){
  if (payload && payload.sec) { TGTIME.today += payload.sec; TGTIME.total += payload.sec; }
  if (payload && (payload.items.length || payload.sec)) { payload.uk = S.user.cls + '|' + S.user.no; TGQ.push(payload); tgQSave(); }
  return tgFlush();
}
function tgFlush(){
  if (TG_BUSY || !S.user) return Promise.resolve();
  const uk = S.user.cls + '|' + S.user.no;
  for (let i = TGQ.length - 1; i >= 0; i--) if (TGQ[i].uk !== uk) TGQ.splice(i, 1);   // ほかの生徒の分は捨てる
  if (!TGQ.length) { TG_ERR = ''; return Promise.resolve(); }
  TG_BUSY = true;
  const u = S.user, x = TGQ[0];
  return callServer('saveTango', u.token, {reqId: x.reqId, items: x.items, sec: x.sec}).then(() => {
    TG_BUSY = false;
    if (TGQ[0] === x) { TGQ.shift(); tgQSave(); }
    TG_ERR = '';
    return tgFlush();
  }, e => {
    TG_BUSY = false;
    TG_ERR = errText(e);
    if (/LOGIN\|/.test(String(e && e.message || e))) { TGQ.length = 0; tgQSave(); }
    throw e;
  });
}

/* ===== 3秒クイズ ===== */
/* 単語帳の種類。今はシステム英単語basic（単語データ.js）だけ。ready:false はプルダウンに出すが選べない */
const TG_BOOKS = [{k: 'sysbasic', name: 'システム英単語basic', ready: true}, {k: 'eiken', name: '英検（準備中）', ready: false}];
/* r：範囲。book：単語帳・sel：Stageごとに選んだ品詞 {1: [0, 1], 3: [2]}（品詞は 0〜3）・rand：覚えていない単語のみをランダムに
   mode：やり方（flash フラッシュカード／test 10問テスト）。q：いまの10問テスト。f：いまのフラッシュカード。open：開いている Stage
   範囲は「はじめる」を押したときに、やり方ごと・生徒ごとにその端末に覚え（localStorage tadoku_tgrange:生徒ID）、次に範囲を選ぶ画面を開くとその範囲になっている */
const TG_RKEY = 'tadoku_tgrange';
function tgRNorm(v){
  v = v && typeof v === 'object' ? v : {};
  const nums = (a, ok) => (Array.isArray(a) ? a : a == null ? [] : [a]).map(Number).filter(ok);
  const isPos = i => i >= 0 && i <= 3, sel = {};
  if (v.sel && typeof v.sel === 'object') TG_STS.forEach(st => { const a = nums(v.sel[st], isPos); if (a.length) sel[st] = a; });
  else nums(v.st, i => TG_STS.includes(i)).forEach(st => { const a = nums(v.pos == null ? [0, 1, 2, 3] : v.pos, isPos); if (a.length) sel[st] = a; });   // 前の形（Stage と品詞を別々）も読む
  return {book: TG_BOOKS.some(b => b.k === v.book && b.ready) ? v.book : 'sysbasic', sel, rand: !!v.rand};
}
const TQ = {r: tgRNorm(null), mode: 'test', q: null, f: null, open: new Set()};
const tgSel = st => TQ.r.sel[st] || [];
const tgRKey = () => TG_RKEY + ':' + (S.user ? S.user.sid || S.user.cls + '|' + S.user.no : '');
function tgRAll(){ try { const v = JSON.parse(localStorage.getItem(tgRKey()) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } }
/* 範囲を選ぶ画面を開くとき：そのやり方で前回はじめた範囲（なければ、もう一方のやり方の範囲）にする */
function tgRLoad(mode){
  const all = tgRAll();
  let v = all[mode] || all[mode === 'flash' ? 'test' : 'flash'];
  if (!v) { try { v = JSON.parse(localStorage.getItem(TG_RKEY) || 'null'); } catch (_) {} }   // 前の版で覚えた範囲
  TQ.r = tgRNorm(v);
  TQ.open = new Set(Object.keys(TQ.r.sel).map(Number));   // 選んである Stage は開いておく
}
/* 「はじめる」を押したとき：この範囲を覚える */
function tgRSave(mode){ const all = tgRAll(); all[mode] = TQ.r; try { localStorage.setItem(tgRKey(), JSON.stringify(all)); } catch (_) {} }
/* 出題のもとになる単語（ランダムのときは、全Stageの覚えていない単語＝まだ・まだ出ていない） */
function tgPool(){
  const R = TQ.r;
  if (R.rand) return TG.filter(x => !(TGS[x.id] && TGS[x.id].ok));
  return TG.filter(x => tgSel(x.st).includes(x.pos));
}
/* 始められないときの理由（始められるなら空） */
function tgWhyNot(){
  const R = TQ.r;
  if (R.rand) return tgPool().length ? '' : 'すべての単語を覚えています！';
  if (!Object.keys(R.sel).length) return 'Stage を押して、出題する品詞を選んでください。';
  return tgPool().length ? '' : 'この範囲には単語がありません。';
}
/* 10問を選ぶ：多読の英文から（3語まで）＋「まだ」（6語まで）→ まだ出ていない単語（本の順）→ 残りの「まだ」→ 覚えた単語（復習に1語） */
function tgPick(size){
  size = size || TG_SET;
  const st = id => TGS[id];
  /* 同じつづりの単語（Stage1 と Stage4 の help、lie¹ と lie² など）は、同じ回に1つだけ */
  const spell = id => tgPlain(TG_BY[id].w).toLowerCase(), seen = new Set();
  const take = (ids, n) => { const out = []; for (const id of ids) { if (out.length >= n) break; if (!seen.has(spell(id))) { seen.add(spell(id)); out.push(id); } } return out; };
  const mix = take(tgShuffle(tgMix().ids), TG_MIX);
  const used = new Set(mix);
  const free = tgPool().filter(x => !used.has(x.id));
  const ids = a => a.map(x => x.id);
  let pick;
  if (TQ.r.rand) pick = take(ids(tgShuffle(free)), size - mix.length);
  else {
    const mada = tgShuffle(free.filter(x => st(x.id) && !st(x.id).ok)), fresh = free.filter(x => !st(x.id)), known = tgShuffle(free.filter(x => st(x.id) && st(x.id).ok));
    const n = size - mix.length, rev = known.length && mada.length + fresh.length >= n ? 1 : 0;
    pick = take(ids([...mada.slice(0, 6), ...fresh, ...mada.slice(6)]), n - rev);
    pick = pick.concat(take(ids(known), n - pick.length));
    if (pick.length < n) pick = pick.concat(take(ids([...mada, ...fresh]), n - pick.length));   // 復習の1語が入らなかったとき
  }
  return tgShuffle(pick.map(id => ({id})).concat(mix.map(id => ({id, mix: true}))));
}
/* 選択肢：正解＋同じStage・同じ品詞のほかの意味3つ */
function tgOpts(x){
  const other = y => y.st === x.st && y.id !== x.id && y.m !== x.m && tgPlain(y.w) !== tgPlain(x.w);
  const same = TG.filter(y => other(y) && y.pos === x.pos), src = same.length >= 3 ? same : TG.filter(other);
  const seen = new Set([x.m]), ds = [];
  for (const y of tgShuffle(src)) { if (!seen.has(y.m)) { seen.add(y.m); ds.push(y.id); } if (ds.length === 3) break; }
  return tgShuffle([x.id, ...ds]);
}
function tgStart(){
  const list = tgPick();
  if (!list.length) { toast(tgWhyNot() || 'この範囲には単語がありません'); return; }
  tgRSave('test');
  tgFlush().catch(() => {});
  TQ.q = {list, i: 0, res: {}, wrong: [], again: {}, phase: 'q', pick: null, opts: [], reqId: newId(), saved: null};
  S.view = 'tgquiz';
  tgShow();
}
function tgShow(){
  const q = TQ.q;
  clearTimeout(q.timer);
  if (q.i >= q.list.length) { tgFinish(); return; }
  q.phase = 'q'; q.pick = null; q.opts = tgOpts(TG_BY[q.list[q.i].id]);
  render();
  q.t0 = performance.now();
  const at = q.i;
  q.timer = setTimeout(() => { if (TQ.q === q && q.i === at && q.phase === 'q' && S.view === 'tgquiz') tgAnswer(null); }, TG_LIMIT);
}
/* 答えた（choice が null なら時間切れ） */
function tgAnswer(choice){
  const q = TQ.q, it = q.list[q.i], dt = performance.now() - q.t0;
  if (q.phase !== 'q') return;
  clearTimeout(q.timer);
  const ok = choice === it.id && dt <= TG_LIMIT + 50;
  /* 最初に出たときの答えで「覚えた」「まだ」を決める（再出題で正解しても まだ のまま。次のセットで3秒以内に正解すれば 覚えた） */
  if (!it.re) {
    q.res[it.id] = ok;
    const s = TGS[it.id] || {ok: false, c: 0, w: 0};
    TGS[it.id] = {ok, c: s.c + (ok ? 1 : 0), w: s.w + (ok ? 0 : 1)};
    if (!ok) q.wrong.push(it.id);
  }
  /* 間違えたら、3問あとにもう一度（1つの単語につき2回まで） */
  if (!ok && (q.again[it.id] || 0) < 2) {
    q.again[it.id] = (q.again[it.id] || 0) + 1;
    q.list.splice(Math.min(q.i + 4, q.list.length), 0, {id: it.id, mix: it.mix, re: true});
  }
  q.phase = ok ? 'ok' : 'ng'; q.pick = choice;
  render();
  if (ok) { const at = q.i; setTimeout(() => { if (TQ.q === q && q.i === at && q.phase === 'ok' && S.view === 'tgquiz') { q.i++; tgShow(); } }, 650); }
  else say(tgPlain(TG_BY[it.id].w));
}
function tgNext(){ const q = TQ.q; if (!q || q.phase !== 'ng') return; q.i++; tgShow(); }
/* セットの終わり：保存して結果へ */
function tgFinish(){
  const q = TQ.q;
  q.phase = 'done'; S.view = 'tgdone';
  tgSaveSet(q);
  render();
}
function tgSaveSet(q){
  if (q.saved) return;
  const items = Object.keys(q.res).map(id => [id, q.res[id]]);
  q.saved = 'saving';
  tgSend({reqId: q.reqId, items, sec: tgTakeSec()}).then(() => { q.saved = 'ok'; if (S.view === 'tgdone') render(); },
    () => { q.saved = 'ng'; if (S.view === 'tgdone') render(); });
}
/* 単語の画面を離れるとき：途中までの答えと学習時間を送る */
function tgLeave(){
  const q = TQ.q;
  if (q) clearTimeout(q.timer);
  if (!S.user || !/^tg/.test(S.view)) return;
  if (q && q.phase !== 'done' && Object.keys(q.res).length) { tgSaveSet(q); TQ.q = null; }
  else { const sec = tgTakeSec(); if (sec) tgSend({reqId: newId(), items: [], sec}).catch(() => {}); }
  TGT.last = 0;
}

/* ===== フラッシュカード =====
   英単語と発音（カタカナ。表から出す）→ めくると意味。「わかった」で次へ、「もう一度」はこの回の後ろにもう一度出す。
   自分で決めるので「覚えた／まだ」は変えない（変わるのは10問テストだけ）。学習時間は数える */
const TG_FC = 20;
function tgFlashStart(){
  const list = tgPick(TG_FC);
  if (!list.length) { toast(tgWhyNot() || 'この範囲には単語がありません'); return; }
  tgRSave('flash');
  tgFlush().catch(() => {});
  TQ.f = {list, i: 0, flip: false, again: 0, known: 0};
  S.view = 'tgcard'; render();
}
function tgFlip(){ const f = TQ.f; if (!f || f.i >= f.list.length) return; f.flip = !f.flip; render(); }
function tgCardNext(again){
  const f = TQ.f; if (!f || !f.flip) return;
  if (again) { f.list.push(Object.assign({}, f.list[f.i], {re: true})); f.again++; }
  else if (!f.list[f.i].re) f.known++;
  f.i++; f.flip = false; render();
}
function vTgCard(){
  const f = TQ.f;
  if (f.i >= f.list.length) {
    const first = f.list.filter(y => !y.re).length;
    return topbarStudent('コツコツ英単語') + `<div class="page"><div class="tgwrap">
      <div class="card tgsec" style="text-align:center">
        <h2>フラッシュカード　おわり</h2>
        <p style="font-size:1.1rem;margin:14px 0 4px">${first}枚のうち、<b>${f.known}</b>枚は「わかった」でした。</p>
        <p class="note" style="margin:0">「覚えた」になるのは10問テストで3秒以内に正解したときです。続けてテストしてみましょう。</p>
        <div class="tgbtns" style="justify-content:center"><button class="primary" data-act="tgstart">10問テスト（同じ範囲）</button>
          <button class="btn2" data-act="tgflash">もう1回（${TG_FC}枚）</button><button class="btn2" data-act="tgrange" data-v="flash">範囲を選ぶ</button></div>
      </div></div></div>`;
  }
  const it = f.list[f.i], x = TG_BY[it.id], s = TGS[x.id];
  const firsts = f.list.filter(y => !y.re).length, nth = f.list.slice(0, f.i + 1).filter(y => !y.re).length;
  return topbarStudent('コツコツ英単語') + `<div class="page"><div class="tgwrap">
    <div class="tgtop"><span class="tgcount">${it.re ? 'もう一度' : `${nth} / ${firsts}`}</span>
      ${it.mix ? '<span class="tgtag">多読の英文から</span>' : ''}<span style="flex:1"></span>
      <button class="btn2" data-act="tgrange" data-v="flash">やめる</button></div>
    <div class="tgcard tgflash${f.flip ? ' back' : ''}" aria-live="polite">
      <span class="tgmeta">${x.st === 4 ? '<span class="tgpoly">多義語</span>' : ''}${tgStageName(x.st)}　No.${x.no}　${TG_POS[x.pos]}${s ? `　<b class="${s.ok ? 'ok' : 'ng'}">${s.ok ? '覚えた' : 'まだ'}</b>` : ''}</span>
      <span class="tgw" lang="en">${esc(x.w)}</span>
      <span class="tgpr">${esc(x.pr)}</span>
      ${f.flip ? `<span class="tgmean">${esc(x.m)}</span>` : '<span class="tghint">意味を思い出したら「めくる」</span>'}
    </div>
    <div class="tgfcbtns">
      <button class="play tgsay big2" data-act="tgsay" data-v="${x.id}" aria-label="発音を聞く">▶</button>
      ${f.flip ? `<button class="btn2 tgagain" data-act="tgcagain">もう一度</button><button class="primary" data-act="tgcok">わかった</button>`
        : '<button class="primary" data-act="tgflip">めくる</button>'}
    </div>
    <p class="note" style="text-align:center;margin:0">パソコンでは スペース：めくる　→：わかった　←：もう一度</p>
  </div></div>`;
}

/* ===== 生徒画面 ===== */
function tgStageBars(){
  return TG_STS.map(st => { const n = TG_N[st - 1], k = tgLearned(st), pc = n ? Math.round(k / n * 100) : 0;
    return `<div class="tgbar"><div class="tgbl"><b>${tgStageName(st)}</b><span><b>${k}</b> / ${n}語</span><span class="tgpc">${pc}%</span></div>
      <div class="goalbar" role="img" aria-label="${tgStageName(st)} ${k}/${n}語 覚えた"><span style="width:${pc}%"></span></div></div>`; }).join('');
}
function tgRangeInfo(){
  const R = TQ.r, pool = tgPool(), st = id => TGS[id], why = tgWhyNot();
  if (why) return `<span class="${R.rand ? 'ok' : 'note'}">${why}</span>`;
  if (R.rand) return `出題のもと：<b>${pool.length.toLocaleString()}</b>語（全Stageの「まだ」と、まだ出ていない単語）`;
  const ok = pool.filter(x => st(x.id) && st(x.id).ok).length, mada = pool.filter(x => st(x.id) && !st(x.id).ok).length;
  return `この範囲：<b>${pool.length.toLocaleString()}</b>語<span class="tgsum"><span class="tgdot ok"></span>覚えた ${ok}<span class="tgdot ng"></span>まだ ${mada}<span class="tgdot"></span>まだ出ていない ${pool.length - ok - mada}</span>`;
}
const TG_ICON_CARD = '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="9" y="12" width="26" height="30" rx="4" fill="none" stroke="currentColor" stroke-width="3" transform="rotate(-8 22 27)"/><rect x="15" y="7" width="26" height="30" rx="4" fill="var(--paper)" stroke="currentColor" stroke-width="3"/><path d="M22 20h12M22 26h8" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
const TG_ICON_TEST = '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="27" r="15" fill="none" stroke="currentColor" stroke-width="3"/><path d="M24 27V18M20 6h8M24 6v6" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M24 27l7 4" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
const TG_MODES = {
  flash: {name: 'フラッシュカード', icon: TG_ICON_CARD, cls: 'm-card', desc: `英単語を見て意味を思い出し、カードをめくって確かめます。時間制限なし。20枚ずつ。`},
  test: {name: '10問テスト', icon: TG_ICON_TEST, cls: 'm-test', desc: '3秒以内に日本語の意味を選びます。3秒以内に正解すると「覚えた」、間違いや時間切れは「まだ」になります。'}
};
/* コツコツ英単語のはじめ：やり方を選ぶ（フラッシュカード／10問テスト）→ どちらも「範囲を選ぶ」へ */
function vTgHome(){
  return topbarStudent('コツコツ英単語') + `<div class="page"><div class="swrap tghome">
    <section class="card tgsec" aria-labelledby="tgh2">
      <h2 id="tgh2">やり方を選ぶ</h2>
      <div class="tgmodes">${['flash', 'test'].map(k => { const m = TG_MODES[k];
        return `<button class="tgmode ${m.cls}" data-act="tgmode" data-v="${k}">
          <span class="tgmi">${m.icon}</span><span class="tgmt">${m.name}</span><span class="tgmd">${m.desc}</span><span class="tgmgo">範囲を選ぶ →</span></button>`; }).join('')}</div>
    </section>
    ${tgLearnedCard()}
  </div></div>`;
}
/* チェックのボタン（品詞） */
const tgChip = (chg, v, on, label, sub, off) => `<label class="tgchip"><input type="checkbox" data-chg="${chg}" data-v="${v}" ${on ? 'checked' : ''} ${off ? 'disabled' : ''}><span>${label}${sub ? `<small>${sub}</small>` : ''}</span></label>`;
/* Stage 1つ分：Stage の名前を押すと、その Stage の品詞のチェックが開く */
function tgStageBlock(st, off){
  const open = TQ.open.has(st), sel = tgSel(st), posN = i => TG.filter(x => x.st === st && x.pos === i).length;
  const n = TG.filter(x => x.st === st && sel.includes(x.pos)).length;
  const pick = sel.length === 4 ? 'すべての品詞' : sel.map(i => TG_POS[i]).join('・');
  return `<div class="tgst${open ? ' open' : ''}${sel.length ? ' has' : ''}">
    <button class="tgsthead" data-act="tgstopen" data-v="${st}" aria-expanded="${open}" aria-controls="tgSt${st}" ${off ? 'disabled' : ''}>
      <span class="tgchev" aria-hidden="true"></span>
      <span class="tgstname">${tgStageName(st)}<small>${TG_N[st - 1]}語</small></span>
      <span class="tgstpick">${sel.length ? `<b>${esc(pick)}</b>　${n}語` : '選んでいません'}</span>
    </button>
    ${open ? `<div class="tgstbody" id="tgSt${st}" role="group" aria-label="${tgStageName(st)}の品詞">
      ${TG_POS.map((p, i) => posN(i) ? tgChip('tgpos', st + ':' + i, sel.includes(i), p, posN(i) + '語', off) : '').join('')}
      <button class="linkbtn tgall" data-act="tgposall" data-v="${st}" ${off ? 'disabled' : ''}>${sel.length === TG_POS.filter((_, i) => posN(i)).length ? 'すべて外す' : 'すべて選ぶ'}</button>
    </div>` : ''}
  </div>`;
}
/* 範囲を選ぶ → スタート */
function vTgRange(){
  const R = TQ.r, off = R.rand, m = TG_MODES[TQ.mode], book = TG_BOOKS.find(b => b.k === R.book), why = tgWhyNot(), mix = tgMix();
  return topbarStudent('コツコツ英単語') + `<div class="page"><div class="swrap tghome">
    <div class="tgtop"><button class="btn2" data-act="gotg">← やり方を選ぶ</button>
      <span class="tgmodetag ${m.cls}"><span class="tgmi sm">${m.icon}</span>${m.name}</span></div>
    <section class="card tgsec" aria-labelledby="tgh1">
      <div class="tgrhead">
        <div class="tgrleft">
          <h2 id="tgh1">範囲を選ぶ</h2>
          <div class="tgfield">
            <label class="tgflabel" for="tgBook">単語帳</label>
            <select id="tgBook" data-chg="tgbook">${TG_BOOKS.map(b => `<option value="${b.k}" ${b.k === R.book ? 'selected' : ''} ${b.ready ? '' : 'disabled'}>${b.name}</option>`).join('')}</select>
          </div>
        </div>
        <button class="tggo ${m.cls}" data-act="${TQ.mode === 'flash' ? 'tgflash' : 'tgstart'}" ${why ? 'disabled' : ''} aria-label="${m.name}をはじめる"><b>はじめる</b><small>合計学習時間${tgMinsText(TGTIME.total)}</small></button>
      </div>
      ${book ? `<div class="tgfield${off ? ' off' : ''}">
        <div class="tgflabel">Stage と品詞 <small>（Stage を押すと品詞が出ます。いくつでも選べます）</small></div>
        <div class="tgstlist">${TG_STS.map(st => tgStageBlock(st, off)).join('')}</div>
      </div>
      <div class="tgor" aria-hidden="true"><span>または</span></div>
      <label class="tgrand${R.rand ? ' on' : ''}"><input type="checkbox" data-chg="tgrand" ${R.rand ? 'checked' : ''}>
        <span><b>覚えていない単語のみをランダムに出題</b><small>Stage・品詞を決めずに、全Stageの「まだ」と、まだ出ていない単語から出します。</small></span></label>` : ''}
      <p class="tginfo" id="tgInfo" aria-live="polite">${tgRangeInfo()}</p>
      ${!why && mix.ids.length ? `<p class="note tgmixnote">多読で最後に読んだ英文（${esc(mix.p.code)}）の単語を${Math.min(TG_MIX, mix.ids.length)}語まぜます。</p>` : ''}
    </section>
  </div></div>`;
}
/* 覚えた単語 */
function tgLearnedCard(){
  return `<section class="card tgsec" aria-labelledby="tgh3">
    <h2 id="tgh3">覚えた単語</h2>
    <div class="tgbars tgbars4">${tgStageBars()}</div>
  </section>`;
}
const tgWordRow = x => `<tr><td><button class="play tgsay" data-act="tgsay" data-v="${x.id}" aria-label="${esc(tgPlain(x.w))} の発音を聞く">▶</button></td>
  <td><b lang="en" class="tgen">${esc(x.w)}</b>${x.st === 4 ? ' <span class="tgpoly">多義語</span>' : ''}<div class="note">${esc(x.pr)}</div></td><td>${esc(x.m)}</td>
  <td class="note">${tgStageName(x.st)}　No.${x.no}<br>${TG_POS[x.pos]}</td></tr>`;
function vTgQuiz(){
  const q = TQ.q, it = q.list[q.i], x = TG_BY[it.id], done = q.phase !== 'q';
  const firsts = q.list.filter(y => !y.re).length, nth = q.list.slice(0, q.i + 1).filter(y => !y.re).length;
  return topbarStudent('コツコツ英単語') + `<div class="page"><div class="tgwrap">
    <div class="tgtop"><span class="tgcount">${it.re ? 'もう一度' : `${nth} / ${firsts}`}</span>
      ${it.mix ? '<span class="tgtag">多読の英文から</span>' : ''}<span style="flex:1"></span>
      <button class="btn2" data-act="tgquit">やめる</button></div>
    <div class="tgcard">
      <div class="tgmeta">${x.st === 4 ? '<span class="tgpoly">多義語</span>' : ''}${tgStageName(x.st)}　No.${x.no}　${TG_POS[x.pos]}</div>
      <div class="tgw" lang="en">${esc(x.w)}</div>
      <div class="tgpr">${esc(x.pr)}${done ? ` <button class="play tgsay" data-act="tgsay" data-v="${x.id}" aria-label="発音を聞く">▶</button>` : ''}</div>
      <div class="tgtime${done ? '' : ' run'}" aria-hidden="true"><span></span></div>
    </div>
    <div class="tgopts">${q.opts.map((id, k) => { const y = TG_BY[id];
      const cls = done && id === x.id ? ' right' : done && id === q.pick ? ' wrong' : '';
      return `<button class="opt tgopt${cls}" data-act="tga" data-v="${id}" ${done ? 'disabled' : ''}><span class="tgk" aria-hidden="true">${k + 1}</span>${esc(y.m)}</button>`; }).join('')}</div>
    <div class="tgfb" aria-live="polite">${q.phase === 'ok' ? '<b class="ok">○ 正解</b>'
      : q.phase === 'ng' ? `<div><b class="ng">${q.pick ? '× 不正解' : '時間切れ'}</b>　正解：<b>${esc(x.m)}</b><div class="note">あとでもう一度出ます。</div></div>
        <button class="primary" data-act="tgnext" id="tgNextBtn">次へ</button>` : ''}</div>
  </div></div>`;
}
function vTgDone(){
  const q = TQ.q, ids = Object.keys(q.res), ok = ids.filter(id => q.res[id]).length;
  const sv = q.saved === 'ok' ? '<span class="ok">保存しました</span>' : q.saved === 'ng' ? `<span class="ng">保存できませんでした（${esc(TG_ERR || '通信の状態を確かめてください')}）。次のセットのときに、もう一度送ります。</span>` : '<span class="note">保存中…</span>';
  return topbarStudent('コツコツ英単語') + `<div class="page"><div class="swrap">
    <div class="sphead">
      <div class="card"><h2>結果</h2>
        <div class="stat" style="margin-top:12px"><div class="lbl">3秒以内に正解（覚えた）</div><b>${ok}<small> / ${ids.length}問</small></b></div>
        <p class="note" role="status" style="margin:10px 0 0">${sv}</p>
        <div class="tgbtns"><button class="primary" data-act="tgstart">もう1セット（同じ範囲）</button>
          <button class="btn2" data-act="tgrange" data-v="test">範囲を選ぶ</button></div>
      </div>
      <div class="card"><h2>覚えた単語</h2><div class="tgbars">${tgStageBars()}</div></div>
    </div>
    <h2>間違えた単語${q.wrong.length ? `（${q.wrong.length}語）` : ''}</h2>
    ${q.wrong.length ? `<div class="tbl"><table class="tgwtbl"><tbody>${q.wrong.map(id => tgWordRow(TG_BY[id])).join('')}</tbody></table></div>
      <p class="note">間違えた単語は「まだ」になりました。次のセットで3秒以内に正解すると「覚えた」になります。</p>` : '<p class="muted">ありません。全問3秒以内に正解しました！</p>'}
  </div></div>`;
}

/* ===== 先生画面：単語 ===== */
const TGD = {d: null, loading: false, err: '', at: 0, rankSt: '', rankAll: false};
function tgTeacherLoad(force){
  if (TGD.loading || (TGD.d && !force)) return;
  TGD.loading = true; TGD.err = '';
  callServer('getTangoSummary', S.teacher.token).then(d => {
    TGD.d = d; TGD.loading = false; TGD.at = Date.now();
    if (S.mode === 'teacher' && (S.tmod === 'tango' || S.ttab === 's_login')) render();
  }, e => {
    TGD.loading = false; TGD.err = errText(e);
    if (S.mode === 'teacher' && (S.tmod === 'tango' || S.ttab === 's_login')) render();
  });
}
const tgTime = sec => { sec = Math.round(sec || 0); if (!sec) return '<span class="muted">－</span>';
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60);
  return h ? `${h}<small>時間</small>${String(m).padStart(2, '0')}<small>分</small>` : m ? `${m}<small>分</small>` : `${sec}<small>秒</small>`; };
function tgTeacherHead(){
  if (!TGD.d && !TGD.err) tgTeacherLoad();
  const t = TGD.at ? new Date(TGD.at) : null;
  return `<div class="row-inline">${TGD.loading ? '<span class="note" role="status">読み込み中…（記録が多いと少しかかります）</span>' : ''}
    ${TGD.err ? `<span class="ng" role="alert">${esc(TGD.err)}</span>` : ''}
    ${t && !TGD.loading ? `<span class="note">${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')} に読み込んだ記録です</span>` : ''}
    <button class="btn2" data-act="tgreload" ${TGD.loading ? 'disabled' : ''}>読み直す</button></div>`;
}
function tTgStatus(){
  const head = tgTeacherHead();
  if (!TGD.d) return head;
  const list = roster(S.tcls), stu = TGD.d.stu || {};
  const K = {s1: 0, s2: 1, s3: 2, s4: 3, today: 4, week: 5, total: 6, last: 7};
  const val = (s, key) => { const a = stu[s.sid]; if (!a) return null; const v = a[K[key]]; return key === 'last' ? (v || null) : v; };
  const active = list.filter(s => (val(s, 'week') || 0) > 0).length;
  const stCell = (s, st) => { const k = val(s, 's' + st), n = TG_N[st - 1];
    if (k == null) return '<td class="c muted">－</td>';
    const pc = n ? Math.round(k / n * 100) : 0;
    return `<td class="c cell"><b>${k}</b><small>/${n}語 ${pc}%</small><div class="goalbar tgmini"><span style="width:${pc}%"></span></div></td>`; };
  return head + `${nameToggle(list)}
    <p class="note" style="margin:0 0 10px">今週（月曜から）学習した生徒：<b>${active}</b> / ${list.length}人</p>
    <div class="tbl"><table>
    <thead><tr>${sortHead('tg', 'no', '出席番号')}${sortHead('tg', 'today', '今日', '今日の学習時間')}${sortHead('tg', 'week', '今週', '今週（月曜から）の学習時間')}${sortHead('tg', 'total', '合計', 'これまでの学習時間')}
      ${TG_STS.map(st => sortHead('tg', 's' + st, st === 4 ? 'Stage4<br><small>多義語</small>' : 'Stage' + st, tgStageName(st) + 'の覚えた語数')).join('')}
      ${sortHead('tg', 'last', '最後に<br>学習', '最後に単語クイズをした日時')}</tr></thead>
    <tbody>${sortStudents('tg', list, val).map(s => `<tr><td class="nocell">${s.no}番${nameTag(s)}</td>
      <td class="c">${tgTime(val(s, 'today'))}</td><td class="c">${tgTime(val(s, 'week'))}</td><td class="c">${tgTime(val(s, 'total'))}</td>
      ${TG_STS.map(st => stCell(s, st)).join('')}
      <td class="c note">${val(s, 'last') ? fmtDT(val(s, 'last')) : '－'}</td></tr>`).join('')}</tbody></table></div>
    <p class="note">学習時間は、単語の画面で操作していた時間です（60秒以上操作がなかった時間は数えません）。覚えた語数は、最後に出たとき3秒以内に正解した単語の数です（進級前の分もふくみます）。見出しを押すと並べかえます。</p>`;
}
function tTgRank(){
  const head = tgTeacherHead();
  if (!TGD.d) return head;
  const all = ((TGD.d.rank || {})[S.tcls] || []).filter(r => TG_BY[r[0]] && (!TGD.rankSt || TG_BY[r[0]].st === Number(TGD.rankSt)));
  const rows = TGD.rankAll ? all : all.slice(0, 30);
  return head + `<div class="row-inline"><label for="tgrst" style="font-weight:700">Stage</label>
      <select id="tgrst" data-chg="tgrankst"><option value="">すべて</option>${TG_STS.map(s => `<option value="${s}" ${TGD.rankSt === String(s) ? 'selected' : ''}>${tgStageName(s)}</option>`).join('')}</select></div>
    ${rows.length ? `<div class="tbl"><table>
      <thead><tr><th class="c">順位</th><th>単語</th><th>意味</th><th>Stage・番号</th><th class="c">間違えた<br>回数</th><th class="c">間違えた<br>人数</th><th class="c">今「まだ」<br>の人数</th></tr></thead>
      <tbody>${rows.map((r, i) => { const x = TG_BY[r[0]];
        return `<tr><td class="c"><b>${i + 1}</b></td><td><b lang="en" class="tgen">${esc(x.w)}</b>${x.st === 4 ? ' <span class="tgpoly">多義語</span>' : ''}<div class="note">${esc(x.pr)}</div></td>
          <td>${esc(x.m)}</td><td class="note">${tgStageName(x.st)}　No.${x.no}<br>${TG_POS[x.pos]}</td>
          <td class="c"><b>${r[1]}</b></td><td class="c">${r[2]}人</td><td class="c">${r[3]}人</td></tr>`; }).join('')}</tbody></table></div>
      ${!TGD.rankAll && all.length > 30 ? `<p><button class="linkbtn" data-act="tgrankall">${all.length}語まで全部見る</button></p>` : ''}`
      : '<p class="muted">このクラスでは、まだ間違えた単語がありません。</p>'}
    <p class="note">間違えた回数＝3秒クイズで不正解・時間切れだった回数の合計（今このクラスにいる生徒の分）。間違えた人数＝1回でも間違えたことのある生徒の数。今「まだ」の人数＝最後に出たとき間違えた生徒の数。</p>`;
}

/* ===== 操作 ===== */
const TG_ACT = {
  gotg: () => { if (notReady()) return; tgLeave(); TQ.q = null; TQ.f = null; S.view = 'tghome'; TGT.last = Date.now(); render(); },
  tgflash: () => { TGT.last = TGT.last || Date.now(); TQ.mode = 'flash'; tgFlashStart(); },
  tgflip: () => tgFlip(),
  tgcok: () => tgCardNext(false),
  tgcagain: () => tgCardNext(true),
  tgposall: el => { const st = Number(el.dataset.v), all = [0, 1, 2, 3].filter(i => TG.some(x => x.st === st && x.pos === i));
    if (tgSel(st).length === all.length) delete TQ.r.sel[st]; else TQ.r.sel[st] = all; render(); },
  tgstopen: el => { const st = Number(el.dataset.v); TQ.open.has(st) ? TQ.open.delete(st) : TQ.open.add(st); render(); },
  tgstart: () => { TGT.last = TGT.last || Date.now(); TQ.mode = 'test'; tgStart(); },
  tga: el => tgAnswer(el.dataset.v),
  tgnext: () => tgNext(),
  tgquit: () => { tgLeave(); TQ.q = null; S.view = 'tgrange'; TGT.last = Date.now(); render(); },
  tgmode: el => { TQ.mode = el.dataset.v === 'flash' ? 'flash' : 'test'; tgRLoad(TQ.mode); S.view = 'tgrange'; render(); },
  tgrange: el => { tgLeave(); TQ.q = null; TQ.f = null; TQ.mode = el.dataset.v === 'flash' ? 'flash' : 'test'; tgRLoad(TQ.mode); S.view = 'tgrange'; TGT.last = Date.now(); render(); },
  tgsay: el => { const x = TG_BY[el.dataset.v]; if (x) say(tgPlain(x.w)); },
  tw: el => tgPop(el),
  twclose: () => tgPopClose(),
  tgreload: () => { tgTeacherLoad(true); render(); },
  tgrankall: () => { TGD.rankAll = true; render(); }
};
const TG_CHG = {
  tgbook: el => { const b = TG_BOOKS.find(x => x.k === el.value && x.ready); if (b) TQ.r.book = b.k; render(); },
  tgpos: el => { const [st, i] = el.dataset.v.split(':').map(Number), cur = tgSel(st);
    const next = el.checked ? [...new Set([...cur, i])].sort() : cur.filter(x => x !== i);
    if (next.length) TQ.r.sel[st] = next; else delete TQ.r.sel[st]; render(); },
  tgrand: el => { TQ.r.rand = el.checked; render(); },
  tgrankst: el => { TGD.rankSt = el.value; TGD.rankAll = false; render(); }
};
/* パソコン：1〜4キーで答える、Enter で次へ */
document.addEventListener('keydown', e => {
  if (S.mode !== 'student' || S.view !== 'tgquiz' || !TQ.q || e.repeat || e.isComposing) return;
  const q = TQ.q;
  if (q.phase === 'q' && /^[1-4]$/.test(e.key) && q.opts[+e.key - 1]) { e.preventDefault(); tgAnswer(q.opts[+e.key - 1]); }
  else if (q.phase === 'ng' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tgNext(); }
});
/* フラッシュカード：スペース＝めくる、→＝わかった、←＝もう一度 */
document.addEventListener('keydown', e => {
  if (S.mode !== 'student' || S.view !== 'tgcard' || !TQ.f || e.repeat || e.isComposing) return;
  if (e.target.closest && e.target.closest('button') && (e.key === ' ' || e.key === 'Enter')) return;   // ボタンの上ではボタンの動き
  if (e.key === ' ') { e.preventDefault(); tgFlip(); }
  else if (e.key === 'ArrowRight' && TQ.f.flip) { e.preventDefault(); tgCardNext(false); }
  else if (e.key === 'ArrowLeft' && TQ.f.flip) { e.preventDefault(); tgCardNext(true); }
});
/* 英文の下線：キーボードでも開ける */
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('tw')) { e.preventDefault(); tgPop(e.target); }
});
