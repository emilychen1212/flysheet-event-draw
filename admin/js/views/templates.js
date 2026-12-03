/**
 * 體驗任務範本庫：依產品分組，列出任務卡範本（存在 Sheet）與答題挑戰（repo 的 quests/）。
 * 任務卡範本所有人共用、看得到全部，只能編輯自己建立的（管理者可編輯全部）；答題挑戰由開發者新增題庫檔。
 * 每一項都能「加入活動…」直接變成某個活動的任務卡。
 */
import { api, cachedApi } from '../../../assets/js/api.js';
import { $, esc, modal, toast, toastErr, confirmBox, emptyHtml, ICON } from '../ui.js';

export const VERIFY = {
  staff_pin: { label: '工作人員核銷（PIN）', short: '工作人員核銷', cls: 'navy' },
  self_check: { label: '自行勾選完成', short: '自行勾選', cls: 'green' },
  quest: { label: '答題挑戰（題庫＋工作人員 PIN）', short: '答題挑戰', cls: 'orange' },
  quiz: { label: '答題自動判定（第二版）', short: '答題', cls: 'yellow' }
};

export function templateForm(t, products) {
  return modal({
    title: t && t.templateId ? '編輯任務卡範本' : '新增任務卡範本',
    width: 600,
    body: `
      <div class="form-grid">
        <div class="field" id="tDbBox"><label>產品<span class="req">*</span></label>
          ${productSelectHtml(t ? t.dbName : '', products, { allowOther: true, otherLabel: '＋ 新產品（自行輸入）' })}
          <div class="hint">選現有產品，或新增一個產品名稱；客戶「訂購的資料庫」、推廣產品都會用這份產品清單</div></div>
        <div class="field"><label>驗證方式</label><select class="input" id="tVerify">
          <option value="staff_pin">${VERIFY.staff_pin.label}</option><option value="self_check">${VERIFY.self_check.label}</option></select></div>
        <div class="field span-2"><label>任務標題<span class="req">*</span></label><input class="input" id="tTitle" maxlength="100" value="${esc(t ? t.title : '')}" placeholder="例：和工作人員一起完成一次臨床問題搜尋"></div>
        <div class="field span-2"><label>任務說明</label><textarea class="input" id="tDesc" maxlength="500" placeholder="參加者要做什麼、怎麼算完成（選填）">${esc(t ? t.description : '')}</textarea></div>
        <div class="field span-2"><label>資料庫簡介</label><textarea class="input" id="tIntro" maxlength="300" style="min-height:70px" placeholder="一兩句話介紹這個資料庫，參加者選擇資料庫時會看到">${esc(t ? t.dbIntro : '')}</textarea></div>
        <div class="field"><label>行動按鈕文字</label><input class="input" id="tAction" maxlength="30" value="${esc(t ? t.actionText : '')}" placeholder="留空則為「前往 資料庫名稱」"></div>
        <div class="field"><label>預設連結</label><input class="input" id="tUrl" maxlength="500" value="${esc(t ? t.defaultUrl : '')}" placeholder="https://…"></div>
      </div>
      <div class="hint">連結優先順序：活動覆寫 ＞ 客戶的該校連結 ＞ 這裡的預設連結</div>`,
    onOpen: (m) => { $('#tVerify', m).value = t && t.verifyMethod === 'self_check' ? 'self_check' : 'staff_pin'; bindProductSelect($('#tDbBox', m)); },
    actions: [{ label: '取消', kind: 'ghost', value: null }, {
      label: '儲存', kind: 'primary', onClick: (m) => api('templates.save', {
        templateId: t && t.templateId ? t.templateId : '',
        dbName: readProduct($('#tDbBox', m)), title: $('#tTitle', m).value, description: $('#tDesc', m).value, dbIntro: $('#tIntro', m).value,
        actionText: $('#tAction', m).value, defaultUrl: $('#tUrl', m).value, verifyMethod: $('#tVerify', m).value
      })
    }]
  });
}


const pkey = (n) => String(n || '').trim().toLowerCase().replace(/\s+/g, ' ');

/** 答題挑戰的題庫清單（repo 裡的 quests/index.json） */
let questList = null;
export function loadQuests() {
  if (!questList) questList = fetch('../quests/index.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : [])).catch(() => []);
  return questList;
}
export const questDbName = (q) => q.dbName || q.resource || '答題挑戰';
export const questPreviewUrl = (id) => new URL(`../quest/?preview=${encodeURIComponent(id)}`, location.href).href;

/**
 * 依產品整理：[{ key, name, intro, templates, quests }]
 * extraNames：要排在最前面、即使沒有範本也要列出的產品（例如客戶訂購的資料庫）
 */
export function productCatalog(tpls, quests, extraNames = []) {
  const map = new Map();
  const get = (name) => {
    const k = pkey(name);
    if (!map.has(k)) map.set(k, { key: k, name, intro: '', templates: [], quests: [] });
    return map.get(k);
  };
  extraNames.forEach((n) => get(n));
  tpls.forEach((t) => { const g = get(t.dbName); g.templates.push(t); if (!g.intro && t.dbIntro) g.intro = t.dbIntro; });
  quests.forEach((q) => { const g = get(questDbName(q)); g.quests.push(q); if (!g.intro && q.resource) g.intro = q.resource; });
  const first = new Set(extraNames.map(pkey));
  return [...map.values()].sort((a, b) => (first.has(b.key) - first.has(a.key)) || a.name.localeCompare(b.name, 'zh-Hant'));
}

/* ---------- 產品選單（範本庫的產品名稱標準化） ---------- */
const OTHER = '__other__';

/** 範本庫裡的產品（有任務卡範本或答題挑戰的） */
export async function loadProducts() {
  const [tpls, quests] = await Promise.all([cachedApi('templates.list').catch(() => []), loadQuests()]);
  return productCatalog(tpls, quests).filter((g) => g.templates.length || g.quests.length);
}

/**
 * 產品下拉選單。value 不在範本庫時：allowOther → 選「其他」並帶入文字；否則多一個「（範本庫沒有）」選項，避免舊資料消失。
 * 讀值用 readProduct(容器)，記得呼叫 bindProductSelect(容器) 切換「其他」輸入框。
 */
export function productSelectHtml(value, products, { allowOther = false, otherLabel = '其他（自行輸入）', dis = '', id = '' } = {}) {
  const v = String(value || '').trim();
  const hit = products.find((g) => pkey(g.name) === pkey(v));
  const isOther = !!v && !hit && allowOther;
  const legacy = !!v && !hit && !allowOther;
  return `<span class="psel"><select class="input" data-k="product" ${id ? `id="${id}"` : ''} ${dis}>
      <option value="">請選擇產品</option>
      ${products.map((g) => `<option value="${esc(g.name)}" ${hit === g ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
      ${legacy ? `<option value="${esc(v)}" selected>${esc(v)}（範本庫沒有這個產品）</option>` : ''}
      ${allowOther ? `<option value="${OTHER}" ${isOther ? 'selected' : ''}>${esc(otherLabel)}</option>` : ''}
    </select>
    ${allowOther ? `<input class="input" data-k="productOther" maxlength="60" value="${isOther ? esc(v) : ''}" placeholder="輸入產品名稱" ${isOther ? '' : 'hidden'} ${dis}>` : ''}</span>`;
}
export function readProduct(box) {
  const sel = box.querySelector('[data-k=product]');
  if (!sel) return '';
  return (sel.value === OTHER ? (box.querySelector('[data-k=productOther]') || {}).value || '' : sel.value).trim();
}
export function bindProductSelect(box, onChange) {
  box.addEventListener('change', (e) => {
    if (e.target.dataset.k !== 'product') return;
    const other = e.target.closest('.psel').querySelector('[data-k=productOther]');
    if (other) { other.hidden = e.target.value !== OTHER; if (!other.hidden) other.focus(); }
    if (onChange) onChange(e.target.value === OTHER ? '' : e.target.value, e.target);
  });
}

/** 把一張任務卡加進某個活動（範本庫用）。item: { kind: 'tpl'|'quest', data } */
export async function addToEvent(item) {
  const isQuest = item.kind === 'quest';
  const d = item.data;
  const verify = isQuest ? 'quest' : (d.verifyMethod === 'self_check' ? 'self_check' : 'staff_pin');
  const needPin = verify !== 'self_check';
  const pinLen = isQuest ? '4～6' : '4';
  const evs = (await cachedApi('events.list').catch(() => [])).filter((e) => e.canEdit && e.status !== 'ended')
    .sort((a, b) => (a.regMode !== 'before') - (b.regMode !== 'before'));   // 可以加任務的活動排前面
  if (!evs.length) { toastErr('目前沒有你可以編輯、還沒結束的活動'); return; }
  return modal({
    title: `加入活動｜${d.title}`,
    width: 520,
    body: `<div class="field"><label>加入哪個活動<span class="req">*</span></label><select class="input" id="aEv">
        ${evs.map((e) => `<option value="${esc(e.eventId)}" ${e.regMode !== 'before' ? 'data-bad="1"' : ''}>${esc(e.title)}（${esc(e.eventCode)}・${esc(e.clientName || '')}）${e.regMode !== 'before' ? '－需先改成先登記再抽' : ''}</option>`).join('')}
      </select></div>
      <div class="form-grid">
        <div class="field"><label>必做／選做</label><div class="seg" style="align-self:flex-start">
          <label><input type="radio" name="aReq" value="1" ${isQuest ? 'checked' : ''}><span>必做</span></label>
          <label><input type="radio" name="aReq" value="0" ${isQuest ? '' : 'checked'}><span>選做</span></label></div></div>
        ${needPin ? `<div class="field"><label>${isQuest ? '工作人員確認 PIN' : '核銷 PIN'}（${pinLen} 位數）<span class="req">*</span></label>
          <input class="input pin" id="aPin" inputmode="numeric" maxlength="${isQuest ? 6 : 4}" placeholder="例：1234" style="width:100%"></div>` : ''}
      </div>
      <div class="hint">加入後可以到活動編輯頁修改標題、說明、排序；活動還沒開體驗任務會自動打開。</div>`,
    onOpen: (m) => { $('#aPin', m)?.addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, isQuest ? 6 : 4); }); },
    actions: [{ label: '取消', kind: 'ghost', value: null }, {
      label: '加入', kind: 'primary', onClick: async (m) => {
        const opt = $('#aEv', m).selectedOptions[0];
        if (opt.dataset.bad) { toastErr('這個活動不是「先登記再抽」，請先到活動編輯頁修改登記設定'); return false; }
        const pin = needPin ? $('#aPin', m).value.trim() : '';
        if (needPin && !(isQuest ? /^\d{4,6}$/ : /^\d{4}$/).test(pin)) { toastErr(`請設定 ${pinLen} 位數字的 PIN`); return false; }
        const task = isQuest
          ? { dbName: questDbName(d), title: d.title, description: d.subtitle || '', dbIntro: d.resource || '', verifyMethod: 'quest', questId: d.questId }
          : { templateId: d.templateId, dbName: d.dbName, title: d.title, description: d.description, dbIntro: d.dbIntro, actionText: d.actionText, verifyMethod: verify };
        task.pin = pin;
        task.required = $('input[name=aReq]:checked', m).value === '1';
        try {
          const r = await api('events.addTask', { eventId: opt.value, task });
          toast(`已加入「${r.title}」${r.turnedOn ? '，並打開體驗任務' : ''}`);
          return r;
        } catch (err) { toastErr(err); return false; }
      }
    }]
  });
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('已複製試玩連結'); }
  catch (e) { window.prompt('複製這個連結：', text); }
}

export async function render(root, _p, app) {
  const [list, quests] = await Promise.all([cachedApi('templates.list'), loadQuests()]);
  const products = productCatalog(list, quests);
  const dbNames = products;   // 範本表單的產品選單

  const tplRow = (t) => `<div class="tpl">
    <div class="tpl-main"><b><span class="badge ${VERIFY[t.verifyMethod]?.cls || ''}">📋 任務卡</span> ${esc(t.title)}</b>
      <div class="small muted">${t.description ? esc(t.description) + '・' : ''}${VERIFY[t.verifyMethod]?.short || esc(t.verifyMethod)}
        ${t.defaultUrl ? `・<a href="${esc(t.defaultUrl)}" target="_blank" rel="noopener">${esc(t.defaultUrl)}</a>` : ''}</div>
      <div class="small muted">建立者：${esc(t.ownerName || '—')}</div></div>
    <div class="tpl-act"><button class="btn sm accent" data-addev="tpl:${esc(t.templateId)}">${ICON.plus}加入活動…</button>${t.canEdit
      ? `<button class="btn sm" data-edit="${esc(t.templateId)}">${ICON.edit}編輯</button><button class="btn sm ghost" data-del="${esc(t.templateId)}" title="刪除">${ICON.trash}</button>`
      : `<button class="btn sm" data-copy="${esc(t.templateId)}">${ICON.copy}複製成我的範本</button>`}</div>
  </div>`;
  const questRow = (q) => `<div class="tpl quest">
    <div class="tpl-main"><b><span class="badge orange">🧩 答題挑戰</span> ${esc(q.title)}</b>
      <div class="small muted">${q.subtitle ? esc(q.subtitle) + '・' : ''}答題＋工作人員 PIN 確認・題庫 ${esc(q.questId)}</div></div>
    <div class="tpl-act"><button class="btn sm accent" data-addev="quest:${esc(q.questId)}">${ICON.plus}加入活動…</button>
      <a class="btn sm" href="${esc(questPreviewUrl(q.questId))}" target="_blank" rel="noopener">試玩 ↗</a>
      <button class="btn sm ghost" data-copylink="${esc(q.questId)}" title="複製試玩連結">${ICON.copy}複製連結</button></div>
  </div>`;

  root.innerHTML = `
    <div class="page-head">
      <div><h1>體驗任務範本庫</h1><div class="sub">依產品整理任務卡與答題挑戰，所有業務共用。按「加入活動…」或在活動編輯頁加入，都是複製一份，之後修改不影響範本。</div></div>
      <div class="actions"><button class="btn accent" id="btnAdd">${ICON.plus}新增任務卡範本</button></div>
    </div>
    <div class="notice" style="margin-bottom:16px"><span class="i">i</span><span>🧩 答題挑戰的題庫由開發者新增（repo 的 <code>quests/</code> 資料夾），想為某個產品做新的挑戰，把題目交給開發者即可。</span></div>
    ${products.length ? products.map((g) => `<section class="card tpl-group">
      <h2 class="card-title"><span>${esc(g.name)}</span><span class="muted small">${[g.templates.length ? `${g.templates.length} 張任務卡` : '', g.quests.length ? `${g.quests.length} 個答題挑戰` : ''].filter(Boolean).join('・')}</span></h2>
      ${g.intro ? `<p class="muted small" style="margin:-6px 0 12px">${esc(g.intro)}</p>` : ''}
      <div class="tpl-list">${g.templates.map(tplRow).join('')}${g.quests.map(questRow).join('')}</div></section>`).join('')
    : `<div class="card">${emptyHtml({ title: '還沒有任務範本', text: '新增範本後，就能在活動中加入任務卡' })}</div>`}`;

  const reload = () => render(root, _p, app);
  $('#btnAdd').onclick = async () => { if (await templateForm(null, dbNames)) { toast('已新增範本'); reload(); } };
  root.addEventListener('click', async (e) => {
    const get = (id) => list.find((t) => t.templateId === id);
    const add = e.target.closest('[data-addev]');
    if (add) {
      const [kind, id] = add.dataset.addev.split(':');
      return addToEvent(kind === 'quest' ? { kind, data: quests.find((q) => q.questId === id) } : { kind, data: get(id) });
    }
    const link = e.target.closest('[data-copylink]');
    if (link) return copyText(questPreviewUrl(link.dataset.copylink));
    const ed = e.target.closest('[data-edit]');
    if (ed && await templateForm(get(ed.dataset.edit), dbNames)) { toast('已更新'); reload(); }
    const cp = e.target.closest('[data-copy]');
    if (cp) {
      const src = get(cp.dataset.copy);
      if (await templateForm(Object.assign({}, src, { templateId: '' }), dbNames)) { toast('已複製成你的範本'); reload(); }
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      const t = get(del.dataset.del);
      if (!(await confirmBox(`確定要刪除範本「${t.title}」嗎？已經建立的活動任務不受影響。`, { ok: '刪除', danger: true }))) return;
      try { await api('templates.delete', { templateId: t.templateId }); toast('已刪除'); reload(); } catch (err) { toastErr(err); }
    }
  });
}
