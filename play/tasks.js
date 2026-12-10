/**
 * 前台體驗任務：一頁列出所有產品與任務（依產品分組）→ 驗證（工作人員 PIN／自行勾選）→ 達到門檻 → 抽獎
 * 不用先選資料庫；參加者第一次點進某個選做產品的任務時，記錄下來給報表用（public.openTask）。
 * 進度與資格一律由後端回傳，前端只負責顯示；PIN 由後端比對。
 */
import { api, getToken } from '../assets/js/api.js';
import { sfx } from './sound.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ARROW = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg>';

const PT_KEY = (code) => 'fed.pt.' + code;
/** 資料庫名稱比對：不分大小寫、忽略多餘空白（和後端一致） */
const dbKey = (n) => String(n || '').trim().toLowerCase().replace(/\s+/g, ' ');
export function savePt(code, pt) { try { pt ? localStorage.setItem(PT_KEY(code), pt) : localStorage.removeItem(PT_KEY(code)); } catch (e) { /* 無痕模式 */ } }
export function loadPt(code) { try { return localStorage.getItem(PT_KEY(code)) || ''; } catch (e) { return ''; } }

/** 規則一律由任務卡的必做／選做決定（數字來自後端的進度） */
function rulesText(p) {
  const req = p.requiredTotal || 0;
  const n = p.optionalNeed || 0;
  if (req && n) return `完成 ${req} 個必做任務＋任選 ${n} 個選做任務，就能參加抽獎`;
  if (req) return `完成 ${req} 個必做任務，就能參加抽獎`;
  return n === 1 ? '任選 1 個任務完成，就能參加抽獎' : `任選 ${n} 個任務完成，就能參加抽獎`;
}

function progressText(p, st) {
  if (p.eligible && st.moreNeed) return `已抽過 ${st.drawsUsed} 次，再完成 <b>${st.moreNeed}</b> 個任務就能再抽一次！`;
  if (p.eligible) return st.drawsUsed ? `🎉 可以抽第 ${st.drawsUsed + 1} 次了！` : '🎉 已達抽獎資格！';
  if (p.requiredLeft && p.optionalLeft) return `還差 <b>${p.requiredLeft}</b> 個必做、<b>${p.optionalLeft}</b> 個選做任務就能抽獎`;
  if (p.requiredLeft) return `還差 <b>${p.requiredLeft}</b> 個必做任務就能抽獎`;
  if (p.requiredTotal) return `必做都完成了！再完成 <b>${p.optionalLeft}</b> 個選做就能抽獎`;
  return `再完成 <b>${p.optionalLeft}</b> 個任務就能抽獎`;
}

/**
 * @param {HTMLElement} stage
 * @param {object} o  { code, data: public.getEvent, state: 後端狀態, pt, onReady(ticket), onRestart(), onLimit(message) }
 */
export function renderTasks(stage, o) {
  const ev = o.data.event;
  const tasks = o.data.tasks || [];
  let state = o.state;
  // 依產品分組（照任務順序）
  const groups = [];
  tasks.forEach((t) => {
    let g = groups.find((x) => dbKey(x.dbName) === dbKey(t.dbName));
    if (!g) { g = { dbName: t.dbName, intro: '', tasks: [] }; groups.push(g); }
    g.tasks.push(t);
    if (!g.intro && t.dbIntro) g.intro = t.dbIntro;
  });

  // 參加者點進過哪些產品（報表用；必做的產品本來就算，不用記）
  const opened = new Set((state.selectedDbs || []).map(dbKey));
  const markOpen = (t) => {
    if (!t || t.required) return;
    const k = dbKey(t.dbName);
    if (opened.has(k)) return;
    opened.add(k);
    api('public.openTask', { eventCode: o.code, pt: o.pt, eventTaskId: t.eventTaskId }).catch(() => {});
  };

  const apply = (st) => {
    state = st;
    if (st.progress.eligible && st.limitReached) return o.onLimit(st.message);
    if (st.progress.eligible && st.prizesGone && o.onSoldOut) return o.onSoldOut(st);
    list();
  };

  const taskCard = (t, showTag, optTag, done) => {
    const ok = done.has(t.eventTaskId);
    const tags = (showTag ? (t.required ? '<span class="tag req">必做</span>' : `<span class="tag">${optTag}</span>`) : '')
      + (ok ? '<span class="tag ok">✓ 已完成</span>' : '');
    return `<article class="t-card ${ok ? 'done' : ''}" data-id="${esc(t.eventTaskId)}">
      ${tags ? `<div class="t-top">${tags}</div>` : ''}
      <h3>${esc(t.title)}</h3>
      ${t.description ? `<p>${esc(t.description)}</p>` : ''}
      ${t.url ? `<a class="t-open" href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.actionText || '前往 ' + t.dbName)} ${ARROW}</a>` : ''}
      ${ok ? '' : t.verifyMethod === 'quest'
        ? `<a class="p-btn navy t-verify t-quest" href="../quest/?event=${encodeURIComponent(o.code)}&task=${encodeURIComponent(t.eventTaskId)}">開始挑戰 🔍</a>`
        : t.verifyMethod === 'staff_pin'
        ? '<button class="p-btn navy t-verify" data-pin>完成了！交給工作人員核銷</button>'
        : '<button class="p-btn navy t-verify" data-self>我完成了</button>'}
    </article>`;
  };

  /* ---------- 任務頁：一頁看完所有產品和任務 ---------- */
  const list = () => {
    const done = new Set(state.progress.completed);
    const p = state.progress;
    const total = Math.max(1, (p.requiredTotal || 0) + (p.optionalNeed || 0));
    const again = p.eligible && state.moreNeed;   // 抽過了，要再做任務才能再抽
    const pct = again ? Math.round(Math.max(0, (p.round - state.moreNeed) / p.round) * 100)
      : p.eligible ? 100 : Math.round(Math.max(0, Math.min(1, (total - p.need) / total)) * 100);
    const maxDraws = Math.min(ev.dailyLimit || 1, p.drawsMax || 1);
    const optTag = p.optionalNeed ? `選做・任選 ${p.optionalNeed} 個` : '選做（可不做）';
    const chips = [
      p.requiredTotal ? `<span class="t-chip req">必做 ${p.requiredTotal} 個</span>` : '',
      p.optionalNeed ? `<span class="t-chip">選做任選 ${p.optionalNeed} 個${p.optionalTotal > p.optionalNeed ? `（共 ${p.optionalTotal} 個可挑）` : ''}</span>` : '',
      maxDraws > 1 ? `<span class="t-chip">每人最多抽 ${maxDraws} 次</span>` : ''
    ].join('');
    stage.innerHTML = `<div class="panel t-panel">
      ${state.soldOut ? '<div class="t-gone">🎁 抽獎獎品已全數送出！一樣可以完成任務，完成後請向工作人員領取小禮物。</div>' : ''}
      <div class="t-rules">
        <div class="t-rules-hd">🎯 抽獎條件</div>
        <div class="t-rules-main">${esc(rulesText(p))}</div>
        <div class="t-chips">${chips}<span class="t-chip plain">共 ${groups.length} 個產品、${tasks.length} 個任務</span></div>
        ${maxDraws > 1 ? `<div class="t-rules-note">想多抽幾次？每多完成 ${p.round} 個${p.requiredTotal ? '選做' : ''}任務，就多一次抽獎機會！</div>`
          : p.optionalNeed && p.optionalTotal > p.optionalNeed ? `<div class="t-rules-note">選做不用全部完成，挑有興趣的 ${p.optionalNeed} 個就好！</div>` : ''}
      </div>
      <div class="t-progress ${p.eligible && !again ? 'ok' : ''}">
        <div class="t-ptext">${state.soldOut ? progressText(p, state).replace('就能抽獎', '就完成了') : progressText(p, state)}</div>
        <div class="t-bar"><i style="width:${pct}%"></i></div>
      </div>
      ${p.eligible && state.ticket ? '<button class="p-btn t-go" id="tGo">開始抽獎！</button>' : ''}
      <div class="t-prods">${groups.map((g) => {
        const allReq = g.tasks.every((t) => t.required);
        const allOpt = g.tasks.every((t) => !t.required);
        const doneN = g.tasks.filter((t) => done.has(t.eventTaskId)).length;
        const tag = allReq ? '<span class="tag req">必做</span>' : allOpt ? `<span class="tag">${optTag}</span>` : '';
        return `<section class="t-prod ${allReq ? 'req' : ''} ${doneN === g.tasks.length ? 'done' : ''}">
          <div class="t-prod-hd"><span class="nm">${esc(g.dbName)}</span>${tag}${g.tasks.length > 1 ? `<span class="cnt">${doneN}/${g.tasks.length} 完成</span>` : ''}</div>
          ${g.intro ? `<p class="t-prod-in">${esc(g.intro)}</p>` : ''}
          <div class="t-cards">${g.tasks.map((t) => taskCard(t, !allReq && !allOpt, optTag, done)).join('')}</div>
        </section>`;
      }).join('') || '<div class="muted">沒有任務</div>'}</div>
      <div id="tErr"></div>
    </div>`;
    stage.querySelector('#tGo')?.addEventListener('click', () => { sfx.click(); o.onReady(state.ticket); });
    stage.querySelectorAll('.t-card').forEach((card) => {
      const task = tasks.find((t) => t.eventTaskId === card.dataset.id);
      card.querySelectorAll('.t-open, .t-quest').forEach((a) => a.addEventListener('click', () => markOpen(task)));
      card.querySelector('[data-pin]')?.addEventListener('click', () => { markOpen(task); pinPad(task); });
      card.querySelector('[data-self]')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        markOpen(task);
        btn.classList.add('busy');
        try { apply(await api('public.completeTask', { eventCode: o.code, pt: o.pt, eventTaskId: task.eventTaskId })); sfx.win(); }
        catch (err) { handleErr(err, stage.querySelector('#tErr')); btn.classList.remove('busy'); }
      });
    });
    window.scrollTo({ top: 0 });
  };

  /* ---------- 工作人員輸入 PIN ---------- */
  const pinPad = (task) => {
    let pin = '';
    let busy = false;
    const ov = document.createElement('div');
    ov.className = 't-pin';
    ov.innerHTML = `<div class="t-pin-box" role="dialog" aria-modal="true" aria-label="工作人員核銷">
      <div class="t-pin-hd">🔐 工作人員核銷</div>
      <div class="t-pin-task">${esc(task.dbName)}｜${esc(task.title)}</div>
      <div class="t-dots">${'<i></i>'.repeat(4)}</div>
      <div class="t-pin-msg">請工作人員輸入 4 位數核銷碼</div>
      <div class="t-keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-n="${n}">${n}</button>`).join('')}
        <button data-c class="fn">清除</button><button data-n="0">0</button><button data-b class="fn" aria-label="刪除">⌫</button></div>
      <button class="t-link" data-close>取消</button></div>`;
    document.body.appendChild(ov);
    const dots = () => ov.querySelectorAll('.t-dots i').forEach((d, i) => d.classList.toggle('on', i < pin.length));
    const msg = (t, bad) => { const m = ov.querySelector('.t-pin-msg'); m.textContent = t; m.classList.toggle('bad', !!bad); };
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
    const submit = async () => {
      busy = true;
      msg('核銷中…');
      try {
        const st = await api('public.completeTask', { eventCode: o.code, pt: o.pt, eventTaskId: task.eventTaskId, pin, staffToken: getToken() });
        sfx.win();
        msg('✓ 核銷成功');
        ov.querySelector('.t-pin-box').classList.add('ok');
        setTimeout(() => { close(); apply(st); }, 700);
      } catch (err) {
        pin = '';
        dots();
        ov.querySelector('.t-pin-box').classList.remove('shake'); void ov.offsetWidth; ov.querySelector('.t-pin-box').classList.add('shake');
        msg(err.message, true);
        if (err.code === 'NEED_REGISTER') { setTimeout(() => { close(); o.onRestart(); }, 1200); }
      } finally { busy = false; }
    };
    const press = (k) => {
      if (busy) return;
      if (k === 'c') pin = '';
      else if (k === 'b') pin = pin.slice(0, -1);
      else if (pin.length < 4) pin += k;
      sfx.click();
      dots();
      if (pin.length === 4) submit();
    };
    const onKey = (e) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('b');
      else if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) { if (e.target === ov) close(); return; }
      if (b.dataset.close !== undefined) return close();
      if (b.dataset.n !== undefined) press(b.dataset.n);
      if (b.dataset.c !== undefined) press('c');
      if (b.dataset.b !== undefined) press('b');
    });
  };

  const handleErr = (err, box) => {
    if (err.code === 'NEED_REGISTER') return o.onRestart(err.message);
    if (box) box.innerHTML = `<div class="p-err">${esc(err.message)}</div>`;
  };

  apply(state);
}
