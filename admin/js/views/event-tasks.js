/**
 * 活動編輯頁的「體驗任務」區塊
 * 列出客戶訂購的資料庫 → 從範本複製成活動任務（預覽小卡片）→ 點卡片開視窗編輯說明、連結、驗證方式、PIN、必做
 */
import { cachedApi } from '../../../assets/js/api.js';
import { $, esc, ICON, toast, toastErr, modal, confirmBox } from '../ui.js';
import { VERIFY, loadQuests, productCatalog, questDbName, questPreviewUrl } from './templates.js';

const key = (n) => String(n || '').trim().toLowerCase().replace(/\s+/g, ' ');
const hasPinMethod = (v) => v === 'staff_pin' || v === 'quest';


export function tasksSectionHtml(ev, dis, num) {
  return `<section class="card" id="s-task">
    <h2 class="card-title"><span><span class="num">${num}</span>體驗任務</span></h2>
    <div class="notice warn" id="taskNeedBefore" hidden><span class="i">!</span><span>體驗任務要搭配「先登記再抽」，請到上方「登記設定」切換。</span></div>
    <label class="switch"><input type="checkbox" name="taskOn" ${dis}><span class="track"></span>使用體驗任務：參加者選資料庫、完成任務，達到門檻才能抽獎（資格由系統判斷）</label>
    <div class="notice warn" id="taskLegacy" hidden style="margin-top:12px"><span class="i">!</span><span>這個活動原本設定「完成任一任務」，現在改成依任務卡判斷：<b>勾了「必做」的任務卡一定要完成</b>。請確認規則後再儲存。</span></div>
    <div class="task-rule-row" id="taskRuleBox">
      <label class="nfield">選做任務至少要完成 <input class="input" type="number" name="taskMinOptional" min="0" max="30" ${dis}> 個</label>
      <div class="task-rule" id="taskRule"></div>
    </div>
    <input type="hidden" name="taskMode">
    <div id="taskBox">
      ${dis ? '' : `<div class="task-add-head"><b>加入任務卡</b><span class="muted small">① 先選產品　② 再選任務卡或答題挑戰。會複製成這個活動的任務，之後修改不影響範本。</span></div>
      <div class="task-add" id="taskAdd"></div>`}
      <div class="task-tools">
        <span class="small"><b>任務卡</b>（點卡片編輯）</span>
        ${dis ? '' : `<span class="pin-all"><span class="small muted">同一組 PIN 套用到全部：</span>
          <input class="input pin" id="pinAll" inputmode="numeric" maxlength="4" placeholder="1234"><button type="button" class="btn sm" id="pinAllBtn">套用</button></span>`}
      </div>
      <div class="mgrid" id="taskList"></div>
    </div>
  </section>`;
}

export async function bindTasks(root, form, ev, { ro, markDirty }) {
  const F = (n) => form.elements[n];
  const on = !!ev.taskMode && ev.taskMode !== 'none';
  F('taskOn').checked = on;
  F('taskMode').value = on ? 'cards' : 'none';
  const legacyAny = ev.taskMode === 'any';
  const hadRequired = (ev.tasks || []).some((t) => t.required);
  // 舊的「完成任一任務」沒有必做時，等於選做至少 1 個
  F('taskMinOptional').value = legacyAny && !hadRequired ? Math.max(1, ev.taskMinOptional || 0) : (ev.taskMinOptional || 0);
  const tasks = (ev.tasks || []).map((t) => ({ ...t, pin: '' }));
  let tpls = [];
  let cdbs = [];
  const quests = await loadQuests();
  const questName = (id) => (quests.find((q) => q.questId === id) || {}).title || id || '（未選題庫）';

  const sync = () => {
    const isOn = F('taskOn').checked;
    F('taskMode').value = isOn ? 'cards' : 'none';
    const regMode = (form.querySelector('input[name=regMode]:checked') || {}).value;
    $('#taskRuleBox', root).hidden = !isOn;
    $('#taskBox', root).hidden = !isOn && !tasks.length;
    $('#taskNeedBefore', root).hidden = !(isOn && regMode !== 'before');
    $('#taskLegacy', root).hidden = !(isOn && legacyAny && tasks.some((t) => t.required));
    // 即時白話規則
    const req = tasks.filter((t) => t.required).length;
    const opt = tasks.length - req;
    let n = Math.max(0, parseInt(F('taskMinOptional').value, 10) || 0);
    if (!req && n < 1 && opt) n = 1;
    const box = $('#taskRule', root);
    if (!tasks.length) { box.className = 'task-rule muted'; box.textContent = '還沒有加入任務卡'; return; }
    const bad = n > opt ? `選做任務只有 ${opt} 個，不能要求完成 ${n} 個` : '';
    const parts = [req ? `<b>${req} 個必做</b>` : '', n ? `${req ? '＋' : ''}至少 <b>${n} 個選做</b>` : ''].filter(Boolean).join('');
    box.className = 'task-rule' + (bad ? ' bad' : '');
    box.innerHTML = bad || `參加者要完成 ${parts}，最少共 <b>${req + n}</b> 個任務才能抽獎${req ? '' : '（沒有必做時至少 1 個）'}`;
  };

  const linkOf = (t) => t.url || t.clientUrl || t.templateUrl || '';
  const inherited = (t) => t.url ? '' : (t.clientUrl ? `留空＝沿用該校連結：${t.clientUrl}` : t.templateUrl ? `留空＝沿用範本預設連結：${t.templateUrl}` : '還沒有連結');
  const pinStatus = (t) => !hasPinMethod(t.verifyMethod) ? '' : (t.pin || t.hasPin) ? `🔐 PIN ${t.pin ? '已更新' : '已設定'}` : '<span class="warn-t">⚠ 尚未設定 PIN</span>';

  /** 這個產品在客戶「訂購的資料庫」裡嗎？決定活動回饋「想更進一步嗎？」出現哪一組選項 */
  const ownStatus = (t) => {
    const cid = F('clientId').value;
    if (!cid) return '';
    const owned = cdbs.some((c) => key(c.dbName) === key(t.dbName));
    return `<div class="mc-own">${owned ? '<span class="tag ok">已訂購</span>' : '<span class="tag">尚未採購</span>'}
      <a href="#/clients/${esc(cid)}" data-client title="在客戶頁的「訂購的資料庫」修改">到客戶頁修改</a></div>`;
  };

  const draw = () => {
    $('#taskList', root).innerHTML = tasks.map((t, i) => `<article class="mcard tcard ${t.required ? 'req' : ''}" data-i="${i}" ${ro ? '' : 'tabindex="0" role="button" aria-label="編輯 ' + esc(t.title) + '"'}>
        <div class="mc-top"><span class="mc-db">${esc(t.dbName)}</span>
          <span class="tag ${t.required ? 'req' : ''}">${t.required ? '必做' : '選做'}</span>
          ${ro ? '' : `<span class="mc-acts"><button type="button" class="mc-mv" data-left title="往前">‹</button><button type="button" class="mc-mv" data-right title="往後">›</button>
            <button type="button" class="mc-edit" data-edit title="編輯">${ICON.edit}</button></span>`}</div>
        <div class="mc-name">${esc(t.title)}</div>
        ${t.description ? `<div class="mc-desc">${esc(t.description)}</div>` : ''}
        ${t.verifyMethod === 'quest' ? `<div class="mc-link">🧩 題庫：${esc(questName(t.questId))}</div>`
          : `<div class="mc-link ${linkOf(t) ? '' : 'none'}">${esc(t.actionText || '前往 ' + t.dbName)} ↗</div>`}
        ${ownStatus(t)}
        <div class="mc-meta">${VERIFY[t.verifyMethod]?.short || ''}${hasPinMethod(t.verifyMethod) ? '・' + pinStatus(t) : ''}
          ${t.verifyMethod === 'quest' && t.questId ? `・<a href="../quest/?preview=${encodeURIComponent(t.questId)}" target="_blank" rel="noopener" data-preview>試玩 ↗</a>` : ''}</div>
      </article>`).join('') || '<div class="muted small">還沒有加入任務卡</div>';
    sync();
    drawAdd();   // 產品按鈕上的已加入數量
  };

  const editTask = async (i) => {
    const t = tasks[i];
    const r = await modal({
      title: `編輯任務卡｜${t.dbName}`,
      width: 600,
      body: `<div class="field"><label>任務標題<span class="req">*</span></label><input class="input" id="eTitle" maxlength="100" value="${esc(t.title)}"></div>
        <div class="field"><label>任務說明</label><textarea class="input" id="eDesc" maxlength="500" style="min-height:70px" placeholder="參加者要做什麼（選填）">${esc(t.description)}</textarea></div>
        <div class="form-grid">
          <div class="field"><label>必做／選做</label><div class="seg" style="align-self:flex-start">
            <label><input type="radio" name="eReq" value="1" ${t.required ? 'checked' : ''}><span>必做</span></label>
            <label><input type="radio" name="eReq" value="0" ${t.required ? '' : 'checked'}><span>選做</span></label></div></div>
          <div class="field"><label>驗證方式</label><select class="input" id="eVerify">
            <option value="staff_pin" ${t.verifyMethod === 'staff_pin' ? 'selected' : ''}>${VERIFY.staff_pin.label}</option>
            <option value="self_check" ${t.verifyMethod === 'self_check' ? 'selected' : ''}>${VERIFY.self_check.label}</option>
            <option value="quest" ${t.verifyMethod === 'quest' ? 'selected' : ''}>${VERIFY.quest.label}</option></select></div>
          <div class="field span-2" id="eQuestBox"><label>題庫</label><div class="row" style="gap:8px;flex-wrap:nowrap">
            <select class="input" id="eQuest" style="flex:1">${quests.map((q) => `<option value="${esc(q.questId)}" ${q.questId === t.questId ? 'selected' : ''}>${esc(q.title)}（${esc(q.questId)}）</option>`).join('') || '<option value="">quests/index.json 沒有題庫</option>'}</select>
            <a class="btn sm" id="eQuestPreview" target="_blank" rel="noopener">試玩 ↗</a></div>
            <div class="hint">參加者按任務卡的「開始挑戰」進入答題頁；完成後由工作人員在參加者手機輸入 PIN 確認，任務就完成了。</div></div>
          <div class="field" id="ePinBox"><label id="ePinLbl">核銷 PIN（4 位數）</label><input class="input pin" id="ePin" inputmode="numeric" maxlength="6" value="${esc(t.pin)}" placeholder="${t.hasPin ? '已設定，留空不變' : '例：1234'}" style="width:100%"></div>
          <div class="field" id="eActionBox"><label>按鈕文字</label><input class="input" id="eAction" maxlength="30" value="${esc(t.actionText)}" placeholder="前往 ${esc(t.dbName)}"></div>
          <div class="field span-2" id="eUrlBox"><label>連結</label><input class="input" id="eUrl" maxlength="500" value="${esc(t.url)}" placeholder="https://…"><div class="hint">${esc(inherited(t))}</div></div>
        </div>`,
      onOpen: (m) => {
        const sync2 = () => {
          const v = $('#eVerify', m).value;
          $('#ePinBox', m).hidden = !hasPinMethod(v);
          $('#eQuestBox', m).hidden = v !== 'quest';
          $('#eActionBox', m).hidden = $('#eUrlBox', m).hidden = v === 'quest';
          $('#ePinLbl', m).textContent = v === 'quest' ? '工作人員確認 PIN（4～6 位數）' : '核銷 PIN（4 位數）';
          $('#ePin', m).value = $('#ePin', m).value.slice(0, v === 'quest' ? 6 : 4);
          $('#eQuestPreview', m).href = '../quest/?preview=' + encodeURIComponent($('#eQuest', m).value);
        };
        $('#eVerify', m).addEventListener('change', sync2);
        $('#eQuest', m).addEventListener('change', sync2);
        $('#ePin', m).addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, $('#eVerify', m).value === 'quest' ? 6 : 4); });
        sync2();
      },
      actions: [
        { label: '移除任務', kind: 'danger', value: 'del' },
        { label: '取消', kind: 'ghost', value: null },
        { label: '完成', kind: 'primary', onClick: (m) => {
          const title = $('#eTitle', m).value.trim();
          const verify = $('#eVerify', m).value;
          const pin = $('#ePin', m).value.trim();
          const url = $('#eUrl', m).value.trim();
          if (!title) { toastErr('請填寫任務標題'); return false; }
          if (url && !/^https?:\/\//i.test(url)) { toastErr('連結要以 http:// 或 https:// 開頭'); return false; }
          if (verify === 'staff_pin' && pin && !/^\d{4}$/.test(pin)) { toastErr('PIN 要是 4 位數字'); return false; }
          if (verify === 'staff_pin' && !pin && !t.hasPin) { toastErr('工作人員核銷的任務要設定 4 位數 PIN'); return false; }
          const questId = verify === 'quest' ? $('#eQuest', m).value : '';
          if (verify === 'quest' && !questId) { toastErr('請選擇題庫'); return false; }
          if (verify === 'quest' && pin && !/^\d{4,6}$/.test(pin)) { toastErr('PIN 要是 4～6 位數字'); return false; }
          if (verify === 'quest' && !pin && !t.hasPin) { toastErr('答題挑戰要設定工作人員確認用的 PIN（4～6 位數）'); return false; }
          return { title, description: $('#eDesc', m).value.trim(), required: $('input[name=eReq]:checked', m).value === '1',
            verifyMethod: verify, pin: hasPinMethod(verify) ? pin : '', actionText: $('#eAction', m).value.trim(), url, questId };
        } }
      ]
    });
    if (r === 'del') {
      if (!(await confirmBox(`確定要移除任務卡「${t.title}」嗎？按「儲存變更」後才會真正移除，報表也不會再顯示這張任務卡的統計。`, { title: '移除任務卡', ok: '移除', danger: true }))) return editTask(i);
      tasks.splice(i, 1); draw(); markDirty(); toast('已移除，記得按「儲存變更」');
      return;
    }
    if (!r || typeof r !== 'object') return;
    Object.assign(t, r);
    draw(); markDirty();
  };

  let product = '';   // 目前選的產品（key）
  const drawAdd = () => {
    const box = $('#taskAdd', root);
    if (!box) return;
    const owned = cdbs.map((c) => c.dbName);
    // 產品一律以範本庫為準（有任務卡範本或答題挑戰的才列出）；客戶有訂購的排前面、標「已訂購」
    const cat = productCatalog(tpls, quests, owned).filter((x) => x.templates.length || x.quests.length);
    const ownedKeys = new Set(owned.map(key));
    if (product && !cat.some((g) => g.key === product)) product = '';
    const g = cat.find((x) => x.key === product);
    const used = (pk) => tasks.filter((t) => key(t.dbName) === pk).length;
    box.innerHTML = `<div class="task-prods" role="group" aria-label="選擇產品">${cat.map((x) => `<button type="button" class="prod ${x.key === product ? 'on' : ''} ${ownedKeys.has(x.key) ? 'owned' : ''}" data-prod="${esc(x.key)}" aria-pressed="${x.key === product}">
        ${esc(x.name)}${ownedKeys.has(x.key) ? '<small>已訂購</small>' : ''}${used(x.key) ? `<i>${used(x.key)}</i>` : ''}</button>`).join('') || '<span class="muted small">範本庫還沒有任何產品</span>'}</div>
      ${!cdbs.length ? `<div class="muted small" style="margin-top:6px">小提醒：到<a href="#/clients/${esc(F('clientId').value)}">客戶頁</a>設定「訂購的資料庫」，那些產品會排在最前面並帶入該校連結。</div>` : ''}
      ${g ? `<div class="task-prod-items">
        <div class="col"><div class="hd">📋 任務卡</div>${g.templates.map((t) => `<button type="button" class="btn sm" data-add="${esc(t.templateId)}">${ICON.plus}${esc(t.title)}</button>`).join('') || '<span class="muted small">這個產品還沒有任務卡範本，可以到「體驗任務範本庫」新增</span>'}</div>
        <div class="col"><div class="hd">🧩 答題挑戰</div>${g.quests.map((q) => `<span class="qrow"><button type="button" class="btn sm" data-quest="${esc(q.questId)}">${ICON.plus}${esc(q.title)}</button>
          <a class="small" href="${esc(questPreviewUrl(q.questId))}" target="_blank" rel="noopener">試玩 ↗</a></span>`).join('') || '<span class="muted small">這個產品還沒有答題挑戰，想做的話把題目交給開發者</span>'}</div>
      </div>` : (cat.length ? '<div class="muted small" style="margin-top:8px">👆 先點一個產品，再選要加入的任務卡或答題挑戰</div>' : '')}`;
  };

  const loadClient = async () => {
    const clientId = F('clientId').value;
    cdbs = clientId ? await cachedApi('clientDbs.list', { clientId }).catch(() => []) : [];
    const m = {};
    cdbs.forEach((c) => { m[key(c.dbName)] = c.url; });
    tasks.forEach((t) => { t.clientUrl = m[key(t.dbName)] || ''; });
    drawAdd();
    draw();
  };

  if (!ro) {
    tpls = await cachedApi('templates.list').catch(() => []);
    F('clientId').addEventListener('change', loadClient);
  }
  await loadClient();

  form.addEventListener('input', (e) => { if (e.target.name === 'taskMinOptional') sync(); });
  form.addEventListener('change', (e) => {
    if (!['taskOn', 'regMode', 'taskMinOptional'].includes(e.target.name)) return;
    if (e.target.name === 'taskOn' && e.target.checked && !tasks.some((t) => t.required) && !(parseInt(F('taskMinOptional').value, 10) > 0)) F('taskMinOptional').value = 1;
    sync();
  });
  $('#taskBox', root).addEventListener('click', (e) => {
    if (e.target.closest('[data-preview], [data-client]')) return;   // 試玩／客戶頁連結：照連結走，不要打開編輯視窗
    const addQ = e.target.closest('[data-quest]');
    if (addQ) {
      const q = quests.find((x) => x.questId === addQ.dataset.quest);
      const cq = cdbs.find((x) => key(x.dbName) === key(questDbName(q)));
      tasks.push({ eventTaskId: '', templateId: '', dbName: cq ? cq.dbName : questDbName(q), title: q.title, description: q.subtitle || '',
        dbIntro: q.resource || '', actionText: '', url: '', verifyMethod: 'quest', questId: q.questId, pin: '', hasPin: false, required: true,
        clientUrl: '', templateUrl: '' });
      if (!F('taskOn').checked) F('taskOn').checked = true;
      draw(); markDirty();
      editTask(tasks.length - 1);
      toast(`已加入「${q.title}」，請設定工作人員 PIN`);
      return;
    }
    const pb = e.target.closest('[data-prod]');
    if (pb) { product = product === pb.dataset.prod ? '' : pb.dataset.prod; drawAdd(); return; }
    const add = e.target.closest('[data-add]');
    if (add) {
      const t = tpls.find((x) => x.templateId === add.dataset.add);
      const c = cdbs.find((x) => key(x.dbName) === key(t.dbName));
      tasks.push({ eventTaskId: '', templateId: t.templateId, dbName: c ? c.dbName : t.dbName, title: t.title, description: t.description,
        dbIntro: t.dbIntro, actionText: t.actionText, url: '', verifyMethod: t.verifyMethod === 'self_check' ? 'self_check' : 'staff_pin',
        pin: '', hasPin: false, required: false, clientUrl: c ? c.url : '', templateUrl: t.defaultUrl });
      if (!F('taskOn').checked) { F('taskOn').checked = true; if (!(parseInt(F('taskMinOptional').value, 10) > 0)) F('taskMinOptional').value = 1; }
      draw(); markDirty();
      toast(`已加入「${t.title}」，點卡片可以編輯`);
      return;
    }
    if (ro) return;
    const card = e.target.closest('.tcard');
    if (!card) return;
    const i = Number(card.dataset.i);
    const mv = e.target.closest('[data-left]') ? -1 : e.target.closest('[data-right]') ? 1 : 0;
    if (mv) {
      if (tasks[i + mv]) { [tasks[i], tasks[i + mv]] = [tasks[i + mv], tasks[i]]; draw(); markDirty(); }
      return;
    }
    editTask(i);
  });
  $('#taskList', root).addEventListener('keydown', (e) => {
    const card = e.target.closest('.tcard');
    if (card && !ro && (e.key === 'Enter' || e.key === ' ') && e.target === card) { e.preventDefault(); editTask(Number(card.dataset.i)); }
  });
  $('#pinAllBtn', root)?.addEventListener('click', () => {
    const v = $('#pinAll', root).value.trim();
    if (!/^\d{4}$/.test(v)) return toastErr('PIN 要是 4 位數字');
    let n = 0;
    tasks.forEach((t) => { if (hasPinMethod(t.verifyMethod)) { t.pin = v; n++; } });
    draw(); markDirty();
    toast(n ? `已套用到 ${n} 個任務，記得儲存` : '目前沒有工作人員核銷的任務');
  });
  $('#pinAll', root)?.addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });

  return {
    collect: () => ({
      taskMode: F('taskMode').value,
      taskMinOptional: F('taskMinOptional').value,
      tasks: tasks.map((t) => ({
        eventTaskId: t.eventTaskId || '', templateId: t.templateId || '', dbName: t.dbName, title: t.title, description: t.description,
        dbIntro: t.dbIntro, actionText: t.actionText, url: t.url, verifyMethod: t.verifyMethod, pin: t.pin, required: !!t.required,
        questId: t.verifyMethod === 'quest' ? t.questId || '' : ''
      }))
    }),
    validate: (regMode) => {
      if (!F('taskOn').checked) return null;
      if (regMode !== 'before') return ['體驗任務要搭配「先登記再抽」，請到登記設定切換'];
      if (!tasks.length) return ['已開啟體驗任務，請至少加入一個任務'];
      const req = tasks.filter((t) => t.required).length;
      const n = parseInt(F('taskMinOptional').value, 10) || 0;
      if (!req && n < 1) return ['沒有必做任務時，「選做任務至少要完成幾個」至少要填 1'];
      if (n > tasks.length - req) return [`選做任務只有 ${tasks.length - req} 個，「選做任務至少要完成幾個」不能填 ${n}`];
      const bad = tasks.find((t) => t.verifyMethod === 'staff_pin' && !t.pin && !t.hasPin);
      if (bad) return [`「${bad.title}」是工作人員核銷，請設定 4 位數 PIN`];
      const badQ = tasks.find((t) => t.verifyMethod === 'quest' && ((!t.pin && !t.hasPin) || !t.questId));
      if (badQ) return [`「${badQ.title}」是答題挑戰，請選題庫並設定工作人員 PIN`];
      return null;
    }
  };
}
