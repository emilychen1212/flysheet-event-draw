/**
 * 任務挑戰頁（答題挑戰）
 *   /quest/?event=活動代碼&task=任務卡ID   從活動頁的任務卡進入（需要先登記）
 *   /quest/?preview=題庫代碼               後台試玩：不連後端、不留紀錄、PIN 不檢查
 * 流程：選身分 → 一次一題（案例卡、檢索提示、答錯再查）→ 完成頁（完成碼）→ 工作人員輸入 PIN 確認
 *      → 回活動頁，任務自動顯示已完成、可以抽獎。
 * 題庫：quests/{questId}.json；答案是 base64(題號:選項)，只是避免一眼看到。
 *   兩種出題方式：roles（依身分出固定題目）或 draw.count（沒有身分，每局從題庫隨機抽幾題）
 *   題目可加 image（圖片，路徑相對 quests/）、caption（圖說）、link／linkText（查答案用的連結）
 * 作答進度存在 localStorage，切去 Sanford 查資料再回來不會消失。
 * 遊戲型題庫（engine）：bates-match、uptodate-hunt → quest/games/bates.js 負責遊戲，完成後走送出→工作人員 PIN（不顯示完成碼）。
 */
import { api } from '../assets/js/api.js';
import { sfx, setMuted, isMuted, unlock } from '../play/sound.js';
import { runBates, stopBates, batesRecapHtml } from './games/bates.js';

const params = new URLSearchParams(location.search);
const CODE = (params.get('event') || '').trim().toUpperCase();
const TASK = (params.get('task') || '').trim();
const PREVIEW = (params.get('preview') || '').trim();
const root = document.getElementById('app');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** 題庫文字只支援 **粗體** 和 *斜體*（先跳脫再轉換） */
const md = (v) => esc(v).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>');
const $ = (s, r = document) => r.querySelector(s);
const fmt = (sec) => { sec = Math.max(0, Math.round(sec || 0)); return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0'); };
const playUrl = () => `../play/?event=${encodeURIComponent(CODE)}`;
const PT_KEY = 'fed.pt.' + CODE;
const SAVE_KEY = PREVIEW ? 'fed.quest.preview.' + PREVIEW : `fed.quest.${CODE}.${TASK}`;

const ICON_SOUND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
const ICON_MUTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M22 9l-6 6M16 9l6 6"/></svg>';

const S = {
  pt: '',
  info: null,     // public.questState
  quest: null,    // 題庫 JSON
  p: null,        // 本機進度 { pt, role, startedAt, idx, answers, durationSec }
  timer: 0
};

/* ---------- localStorage（無痕模式可能不能用，一律包 try/catch） ---------- */
function loadLocal(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } }
function saveLocal(key, v) { try { v ? localStorage.setItem(key, JSON.stringify(v)) : localStorage.removeItem(key); } catch (e) { /* 無痕模式 */ } }
function loadPt() { try { return localStorage.getItem(PT_KEY) || ''; } catch (e) { return ''; } }
const save = () => saveLocal(SAVE_KEY, S.p);

/* ---------- 外框 ---------- */
function shell() {
  const ev = (S.info && S.info.event) || {};
  const q = S.quest;
  document.title = `${q.title}｜飛資得`;
  root.className = 'play self';
  root.innerHTML = `
    <header class="p-head">
      <span class="brand-logo"><span class="mark">F</span><span class="name">飛資得</span></span>
      ${ev.clientDisplayName ? `<span class="client">${esc(ev.clientDisplayName)}</span>` : ''}
      <div class="tools">
        ${ev.isTestMode ? '<span class="p-test">測試中</span>' : ''}${PREVIEW ? '<span class="p-test">預覽模式</span>' : ''}
        <span class="q-timer" id="timer" hidden></span>
        <button class="p-mute" id="mute" aria-label="切換音效"></button>
      </div>
    </header>
    <section class="p-hero q-hero">
      <h1>${esc(q.title)}</h1>
      ${q.subtitle ? `<p>${esc(q.subtitle)}</p>` : ''}
    </section>
    <main class="p-stage" id="stage"></main>
    <footer class="p-foot">飛資得醫學資訊 Flysheet Medical Information</footer>`;
  setMuted(ev.soundDefault === 'off');
  const btn = $('#mute');
  const paint = () => { btn.innerHTML = isMuted() ? ICON_MUTE : ICON_SOUND; btn.setAttribute('aria-pressed', String(isMuted())); };
  paint();
  btn.onclick = () => { setMuted(!isMuted()); paint(); if (!isMuted()) { unlock(); sfx.click(); } };
  document.addEventListener('pointerdown', () => unlock(), { once: true });
}

function bare(icon, title, text, withBack) {
  root.className = 'play';
  root.innerHTML = `<header class="p-head"><span class="brand-logo"><span class="mark">F</span><span class="name">飛資得</span></span></header>
    <main class="p-stage" style="justify-content:center"><div class="panel p-msg"><div class="big">${icon}</div><h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}
    ${withBack && CODE ? `<div style="margin-top:18px"><a class="p-btn" style="display:grid;place-items:center;text-decoration:none" href="${playUrl()}">回到活動頁</a></div>` : ''}</div></main>
    <footer class="p-foot">飛資得醫學資訊 Flysheet Medical Information</footer>`;
}

const stage = () => $('#stage');
const top = () => window.scrollTo({ top: 0, behavior: 'smooth' });

/* ---------- 計時（從選完身分開始，右上角小字） ---------- */
function elapsed() {
  if (!S.p || !S.p.startedAt) return 0;
  if (S.p.durationSec !== undefined && S.p.durationSec !== null) return S.p.durationSec;
  return (Date.now() - S.p.startedAt) / 1000;
}
function startTimer() {
  const el = $('#timer');
  if (!el) return;
  clearInterval(S.timer);
  const tick = () => { el.textContent = '⏱ ' + fmt(elapsed()); };
  el.hidden = false;
  tick();
  S.timer = setInterval(tick, 1000);
}
function stopTimer(hide) { clearInterval(S.timer); if (hide && $('#timer')) $('#timer').hidden = true; }

/* ---------- 題庫 ---------- */
const GENERAL = 'general';   // 沒有身分分組的題庫
const hasRoles = () => (S.quest.roles || []).length > 0;
const roleOf = (id) => (S.quest.roles || []).find((r) => r.id === id) || (id === GENERAL && !hasRoles() ? { id: GENERAL, name: '參加者', questions: [] } : null);
const caseOf = (id) => (S.quest.cases || []).find((c) => c.id === id);
const qOf = (id) => S.quest.questions.find((q) => q.id === id);
const questionsOf = (role) => ((S.p && S.p.qids) || (roleOf(role) ? roleOf(role).questions : [])).map(qOf).filter(Boolean);
/** 隨機抽題（洗牌後取前 n 題） */
function drawIds(n) {
  const ids = S.quest.questions.map((q) => q.id);
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  return ids.slice(0, Math.max(1, Math.min(ids.length, n || 3)));
}
function answerOf(q) {
  try { const s = atob(q.answer); return s.slice(s.indexOf(':') + 1); } catch (e) { return ''; }
}
/** 遊戲型題庫（都由 games/bates.js 執行） */
const GAME_ENGINES = ['bates-match', 'uptodate-hunt'];
const isGame = () => GAME_ENGINES.includes(S.quest.engine);
/** 這一局做完了嗎（遊戲型看 gameDone） */
const allDone = () => (isGame() ? !!S.p.gameDone : S.p.idx >= questionsOf(S.p.role).length);
const masterNeed = () => (S.quest.masterRule && S.quest.masterRule.firstTryCorrectAtLeast) || 2;

/* ---------- 步驟 1：選身分 ---------- */
function chooseRole() {
  stopTimer(true);
  if (isGame()) return game();
  if (!hasRoles()) return intro();
  const identity = (S.info && S.info.reg && S.info.reg.identity) || '';
  const pre = (S.quest.roles.find((r) => (r.matchIdentity || []).includes(identity)) || {}).id || '';
  let picked = pre;
  const email = S.info && S.info.reg && S.info.reg.email;
  stage().innerHTML = `<div class="panel q-panel">
    <div><h2>選擇你的身分</h2><p class="lead" style="margin:0">依身分出 3 題，請打開 ${esc(S.quest.resource || '資料庫')} 查答案</p></div>
    ${email ? `<div class="q-who">登記 Email：<b>${esc(email)}</b></div>` : ''}
    <div class="q-roles">${S.quest.roles.map((r) => `<button type="button" class="q-role ${r.id === pre ? 'on' : ''}" data-role="${esc(r.id)}" aria-pressed="${r.id === pre}">
      <span class="ic" aria-hidden="true">${esc(r.icon || '⭐')}</span><span><span class="nm">${esc(r.name)}</span><span class="ds">${esc(r.desc || '')}</span></span></button>`).join('')}</div>
    <div id="err"></div>
    <button class="p-btn" id="go">開始挑戰</button>
  </div>`;
  stage().querySelectorAll('.q-role').forEach((b) => b.addEventListener('click', () => {
    picked = b.dataset.role;
    sfx.click();
    stage().querySelectorAll('.q-role').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
  }));
  $('#go').onclick = () => {
    if (!picked) { $('#err').innerHTML = '<div class="p-err">請先選擇身分</div>'; return; }
    sfx.click();
    S.p = { pt: S.pt, role: picked, startedAt: Date.now(), idx: 0, answers: {} };
    save();
    question();
  };
}

/** 沒有身分分組：說明＋開始按鈕（按下才開始計時、抽題） */
function intro() {
  const email = S.info && S.info.reg && S.info.reg.email;
  const n = (S.quest.draw && S.quest.draw.count) || 3;
  stage().innerHTML = `<div class="panel q-panel">
    <div><h2>挑戰說明</h2><p class="lead" style="margin:0">隨機 ${n} 題，請打開 ${esc(S.quest.resource || '資料庫')} 查答案</p></div>
    ${email ? `<div class="q-who">登記 Email：<b>${esc(email)}</b></div>` : ''}
    <ul class="q-rules"><li>每題點「🔍」連結到 ${esc(S.quest.resource || '資料庫')} 查證</li><li>答錯沒關係，照著提示再查一次</li><li>全部答對後，請工作人員確認就能抽獎</li></ul>
    <button class="p-btn" id="go">開始挑戰</button>
  </div>`;
  $('#go').onclick = () => {
    sfx.click();
    S.p = { pt: S.pt, role: GENERAL, qids: drawIds(n), startedAt: Date.now(), idx: 0, answers: {} };
    save();
    question();
  };
}

/** 遊戲型題庫：交給遊戲模組，玩完回來送出 */
function game() {
  stopTimer(true);
  if (!S.p) { S.p = { pt: S.pt, role: GENERAL, startedAt: 0, answers: {} }; save(); }
  if (S.p.gameDone) return finish();
  runBates({
    stage: stage(), quest: S.quest, p: S.p, save, md, esc, sfx,
    onFinish: (r) => {
      S.p.answers = r.answers;
      S.p.durationSec = r.durationSec;
      S.p.master = r.master;
      S.p.gameDone = true;
      save();
      top();
      finish();
    }
  });
}

/* ---------- 步驟 2：一次一題 ---------- */
function question() {
  const list = questionsOf(S.p.role);
  if (!list.length) { S.p = null; save(); return chooseRole(); }
  if (S.p.idx >= list.length) return finish();
  startTimer();
  const q = list[S.p.idx];
  const a = S.p.answers[q.id] = S.p.answers[q.id] || { correct: false, wrong: 0, hint: false, firstTry: false, tried: [] };
  const c = caseOf(q.case);
  const right = answerOf(q);
  const n = S.p.idx + 1;
  const isLast = n === list.length;
  stage().innerHTML = `<div class="panel q-panel">
    <div class="q-prog"><span>第 ${n}／${list.length} 題</span><span class="bar"><i style="width:${Math.round(((S.p.idx + (a.correct ? 1 : 0)) / list.length) * 100)}%"></i></span><span>${hasRoles() ? esc(roleOf(S.p.role).name) : ''}</span></div>
    ${c ? `<details class="q-case" ${S.p.caseClosed && S.p.caseClosed[c.id] ? '' : 'open'} data-case="${esc(c.id)}"><summary>📋 ${esc(c.title)}</summary>
      <ul>${(c.lines || []).map((l) => `<li>${md(l)}</li>`).join('')}</ul></details>` : ''}
    <p class="q-q"><span class="no">Q${n}</span>${md(q.text)}</p>
    ${q.image ? `<figure class="q-fig"><img src="../quests/${esc(q.image)}" alt="${esc(q.caption || '題目圖片')}" loading="eager">${q.caption ? `<figcaption>${md(q.caption)}</figcaption>` : ''}</figure>` : q.caption ? `<p class="q-cap">${md(q.caption)}</p>` : ''}
    ${q.link ? `<a class="q-link" href="${esc(q.link)}" target="_blank" rel="noopener" data-link>🔍 ${esc(q.linkText || '前往查看')} ↗</a>` : ''}
    <div class="q-opts">${q.options.map((o) => {
      const cls = a.correct ? (o.id === right ? 'right' : 'dim') : (a.tried || []).includes(o.id) ? 'wrong' : '';
      return `<button type="button" class="q-opt ${cls}" data-o="${esc(o.id)}" ${a.correct || (a.tried || []).includes(o.id) ? 'disabled' : ''}><span class="k">${esc(o.id)}</span><span>${md(o.text)}</span></button>`;
    }).join('')}</div>
    <div id="fb">${feedback(q, a, isLast)}</div>
  </div>`;
  bindQuestion(q, a, right, isLast);
}

function feedback(q, a, isLast) {
  if (a.correct) {
    return `<div class="q-explain"><b><span class="q-check">✅</span> 答對了！</b>${md(q.explain)}</div>
      <button class="p-btn" id="next" style="margin-top:12px">${isLast ? '完成挑戰 🎉' : '下一題'}</button>`;
  }
  const retry = a.wrong ? '<div class="q-retry">不是這個喔，照著提示再查一次 💪</div>' : '';
  const hint = a.hint ? `<div class="q-hint"><b>🔍 檢索提示</b>${md(q.hint)}</div>` : '<button type="button" class="q-hintbtn" id="hint">🔍 檢索提示</button>';
  return `<div style="display:flex;flex-direction:column;gap:10px">${retry}${hint}</div>`;
}

function bindQuestion(q, a, right, isLast) {
  const box = stage();
  box.querySelector('details.q-case')?.addEventListener('toggle', (e) => {
    S.p.caseClosed = S.p.caseClosed || {};
    S.p.caseClosed[e.target.dataset.case] = !e.target.open;
    save();
  });
  const refresh = () => { $('#fb').innerHTML = feedback(q, a, isLast); bindFb(); };
  const bindFb = () => {
    $('#hint')?.addEventListener('click', () => { sfx.click(); a.hint = true; a.asked = true; save(); refresh(); });
    $('#next')?.addEventListener('click', () => { sfx.click(); S.p.idx++; save(); question(); top(); });
  };
  box.querySelectorAll('.q-opt').forEach((b) => b.addEventListener('click', () => {
    if (a.correct || b.disabled) return;
    const id = b.dataset.o;
    if (id === right) {
      a.correct = true;
      a.firstTry = a.wrong === 0;
      save();
      sfx.win();
      box.querySelectorAll('.q-opt').forEach((x) => { x.disabled = true; x.classList.toggle('right', x === b); if (x !== b && !x.classList.contains('wrong')) x.classList.add('dim'); });
      const bar = box.querySelector('.q-prog .bar i');
      const total = questionsOf(S.p.role).length;
      if (bar) bar.style.width = Math.round(((S.p.idx + 1) / total) * 100) + '%';
      refresh();
      $('#fb').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      a.wrong++;
      a.tried = (a.tried || []).concat(id);
      a.hint = true;   // 答錯不給答案，自動打開檢索提示
      save();
      sfx.lose();
      b.classList.add('wrong');
      b.disabled = true;
      refresh();
    }
  }));
  bindFb();
}

/* ---------- 步驟 3：完成 → 送出 ---------- */
async function finish() {
  if (S.p.durationSec === undefined || S.p.durationSec === null) { S.p.durationSec = Math.round((Date.now() - S.p.startedAt) / 1000); save(); }
  stopTimer(false);
  startTimer();
  const answers = {};
  if (isGame()) Object.assign(answers, S.p.answers);
  else questionsOf(S.p.role).forEach((q) => {
    const a = S.p.answers[q.id] || {};
    // hint＝有按「檢索提示」（答錯自動顯示的不算）
    answers[q.id] = { correct: !!a.correct, wrong: a.wrong || 0, hint: !!a.asked, firstTry: !!a.firstTry };
  });
  if (PREVIEW) {
    const keys = Object.keys(answers);
    sfx.win();
    return done({
      role: S.p.role, answers, durationSec: S.p.durationSec, completionCode: 'PREVIEW', verified: false,
      isMaster: isGame() ? !!S.p.master : keys.filter((k) => answers[k].firstTry).length >= masterNeed()
    });
  }
  stage().innerHTML = '<div class="panel p-msg"><div class="big">📨</div><h2>送出中…</h2></div>';
  try {
    const sub = await api('public.questSubmit', { eventCode: CODE, pt: S.pt, eventTaskId: TASK, role: S.p.role, answers, durationSec: S.p.durationSec, masterNeed: masterNeed(), ...(isGame() ? { master: !!S.p.master } : {}) });
    S.p.submitted = true;
    save();
    sfx.win();
    done(sub);
  } catch (e) {
    if (e.code === 'NEED_REGISTER') return expired();
    stage().innerHTML = `<div class="panel p-msg"><div class="big">📡</div><h2>送出失敗</h2><p>${esc(e.message)}</p>
      <div style="margin-top:16px"><button class="p-btn" id="retry">再試一次</button></div></div>`;
    $('#retry').onclick = finish;
  }
}

/* ---------- 完成頁＋工作人員確認 ---------- */
function done(sub) {
  if (sub.verified) return verified();
  if ($('#timer')) { stopTimer(false); $('#timer').textContent = '⏱ ' + fmt(sub.durationSec); $('#timer').hidden = false; }
  const role = roleOf(sub.role);
  const limit = isGame() && S.quest.game && S.quest.game.limitSec;
  const over = limit ? Math.round(sub.durationSec - limit) : 0;
  stage().innerHTML = `<div class="panel q-done">
    <div class="big">🎉</div>
    <h2>${isGame() ? '全部答對！' : '挑戰完成！'}</h2>
    ${isGame() ? '' : `<div class="q-code-lbl" style="margin-top:12px">完成碼</div>
    <div class="q-code">${esc(sub.completionCode)}</div>`}
    <div class="q-meta">${hasRoles() ? `<div>身分<b>${esc(role ? role.name : sub.role)}</b></div>` : isGame() ? `<div>完成關卡<b>${Object.keys(sub.answers || {}).length || '—'} 關</b></div>` : `<div>完成題數<b>${Object.keys(sub.answers || {}).length || '—'} 題</b></div>`}<div>${isGame() ? '總用時' : '完成時間'}<b>${fmt(sub.durationSec)}</b></div>${over > 0 ? `<div>超時<b style="color:var(--danger,#D9534F)">+${over} 秒</b></div>` : ''}</div>
    ${sub.isMaster ? '<div class="q-badge">🏆 挑戰達人</div>' : ''}
    <div class="q-show">${isGame() ? '📱 請把這個畫面給工作人員看，就可以抽獎！' : '📱 請出示此畫面給活動人員'}</div>
    <form class="q-staff" id="staff" novalidate autocomplete="off">
      <h3>🔐 活動人員確認</h3>
      <div class="note">${esc(S.quest.staffCheck || '請確認參與者已完成任務')}</div>
      <input class="p-input q-pin" id="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="向工作人員索取 PIN 碼" aria-label="工作人員 PIN 碼（向工作人員索取）" autocomplete="off">
      <div id="err"></div>
      <button class="p-btn navy" type="submit">確認</button>
      ${PREVIEW ? '<div class="muted small" style="text-align:center;font-size:13px;color:var(--text-muted)">預覽模式：輸入任意 4～6 位數字即可</div>' : ''}
    </form>
  </div>${isGame() ? batesRecapHtml(S.quest, md) : ''}`;
  const pinEl = $('#pin');
  pinEl.addEventListener('input', () => { pinEl.value = pinEl.value.replace(/\D/g, '').slice(0, 6); });
  $('#staff').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = pinEl.value.trim();
    const err = $('#err');
    if (!/^\d{4,6}$/.test(pin)) { err.innerHTML = '<div class="p-err">請輸入 4～6 位數字的 PIN</div>'; return; }
    const btn = e.target.querySelector('[type=submit]');
    btn.classList.add('busy');
    err.innerHTML = '';
    try {
      if (!PREVIEW) await api('public.questVerify', { eventCode: CODE, pt: S.pt, eventTaskId: TASK, pin });
      verified();
    } catch (ex) {
      if (ex.code === 'NEED_REGISTER') return expired();
      pinEl.value = '';
      err.innerHTML = `<div class="p-err">${esc(ex.message)}</div>`;
    } finally { btn.classList.remove('busy'); }
  });
}

function verified() {
  stopTimer(false);
  stopBates();
  sfx.bigWin();
  saveLocal(SAVE_KEY, null);
  stage().innerHTML = `<div class="panel q-ok">
    <div class="big">✅</div>
    <h2>已確認！請回到活動頁面抽獎</h2>
    <p class="lead" style="margin-top:8px">任務已完成，回到活動頁就可以開始抽獎</p>
    ${PREVIEW ? '<button class="p-btn" id="again">再玩一次（預覽）</button>' : `<a class="p-btn" style="display:grid;place-items:center;text-decoration:none" href="${playUrl()}">回到活動頁抽獎</a>`}
  </div>`;
  $('#again')?.addEventListener('click', () => { S.p = null; chooseRole(); top(); });
  top();
}

function expired() {
  saveLocal(SAVE_KEY, null);
  bare('⏰', '登記資料已過期', '請回到活動頁重新登記，再從任務卡進入挑戰', true);
}

/* ---------- 啟動 ---------- */
async function loadQuest(id) {
  if (!/^[a-z0-9-]{1,60}$/.test(id || '')) throw new Error('題庫代碼不正確');
  const res = await fetch(`../quests/${id}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error('找不到題庫「' + id + '」');
  return res.json();
}

function resume() {
  const p = loadLocal(SAVE_KEY);
  // 同一支手機換人登記（憑證不同）就重新開始
  S.p = p && (PREVIEW || p.pt === S.pt) && roleOf(p.role) ? p : null;
  const sub = S.info && S.info.submission;
  if (S.info && S.info.taskDone) return verified();
  if (sub && !sub.verified && (!S.p || S.p.submitted || allDone())) {
    S.p = S.p || { pt: S.pt, role: sub.role, startedAt: Date.now() - sub.durationSec * 1000, idx: 99, answers: {}, durationSec: sub.durationSec, submitted: true };
    return done(sub);
  }
  if (sub && sub.verified) return verified();
  if (S.p) return isGame() ? game() : question();
  chooseRole();
}

(async function boot() {
  try {
    if (PREVIEW) {
      S.quest = await loadQuest(PREVIEW);
      shell();
      return resume();
    }
    if (!CODE || !TASK) return bare('🔗', '網址不完整', '請回到活動頁，從任務卡的「開始挑戰」進入', !!CODE);
    S.pt = loadPt();
    if (!S.pt) return bare('📝', '請先登記', '請先回到活動頁完成登記，再從任務卡進入挑戰', true);
    try {
      S.info = await api('public.questState', { eventCode: CODE, pt: S.pt, eventTaskId: TASK });
    } catch (e) {
      if (e.code === 'NEED_REGISTER') return expired();
      if (e.code && e.code.indexOf('STATE_') === 0) return bare('🎐', e.message, '', true);
      return bare('📡', '連線失敗', e.message + '　請重新整理頁面再試一次', true);
    }
    S.quest = await loadQuest(S.info.task.questId);
    shell();
    resume();
  } catch (e) {
    bare('🔍', '讀取題庫失敗', e.message, !!CODE);
  }
})();

// iPhone 從其他 App 回來時可能直接顯示舊畫面：重新整理讓進度和後端一致
window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
