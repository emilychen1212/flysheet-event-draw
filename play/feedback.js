/**
 * 活動回饋（自助掃碼＋活動有開「抽完獎顯示活動回饋」時）
 * 抽完獎在結果卡片放「前往活動回饋」按鈕，點了用全螢幕面板開問卷（底下的中獎畫面保留，方便領獎）。
 *   A. 整體感受（表情 5 級）
 *   B. 體驗過的產品：幫助程度（表情 5 級）、之後會使用嗎、想更進一步（選填）
 *      列出這次活動全部的產品讓參加者勾選；完成過任務的產品預先勾好（鎖定，一定要填）
 *   C. 其他產品有興趣了解哪些（選填）
 *   D. 想對我們說的話（選填）
 * 追加填寫（st.followUp）：抽第 2 次以後，只問新完成、還沒評過的產品的 B，不問 A、C、D。
 */
import { api } from '../assets/js/api.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const OVERALL = [['😞', '不太好'], ['😐', '普通'], ['🙂', '不錯'], ['😄', '很棒'], ['🤩', '超讚']];
const HELPFUL = [['😞', '沒幫助'], ['😐', '普通'], ['🙂', '有一點'], ['😄', '很有幫助'], ['🤩', '超有幫助']];
const WILL_USE = [['already', '已經在用'], ['often', '會常用'], ['sometimes', '偶爾會用'], ['no', '應該不會']];
const INTENTS = {
  notOwned: [['recommend', '推薦給圖書館採購'], ['trial', '想試用'], ['info', '想收到產品資訊']],
  owned: [['recommend', '推薦圖書館續訂'], ['training', '申請教育訓練'], ['info', '想收到產品資訊']]
};

let seq = 0;

function scaleHtml(name, items, label) {
  return `<div class="fb-scale" role="radiogroup" aria-label="${esc(label)}">${items.map(([e, t], i) =>
    `<label><input type="radio" name="${name}" value="${i + 1}"><span><b>${e}</b><small>${t}</small></span></label>`).join('')}</div>`;
}
function chipsHtml(name, items, type = 'checkbox') {
  return `<div class="chips">${items.map(([v, t]) =>
    `<label class="chip"><input type="${type}" name="${name}" value="${esc(v)}"><span>${esc(t)}</span></label>`).join('')}</div>`;
}

function productCard(p, i) {
  const n = 'p' + i;
  return `<article class="fb-prod" data-name="${esc(p.name)}">
    <div class="fb-prod-top"><h3>${esc(p.name)}</h3>${p.owned ? '<span class="tag">貴單位已採購</span>' : ''}</div>
    <div class="p-field"><span class="lbl">對您的工作或學習有幫助嗎？<span class="req">*</span></span>${scaleHtml(n + 'h', HELPFUL, p.name + ' 幫助程度')}</div>
    <div class="p-field"><span class="lbl">之後會使用嗎？<span class="req">*</span></span>${chipsHtml(n + 'u', WILL_USE, 'radio')}</div>
    <div class="p-field"><span class="lbl">想更進一步嗎？<em>（選填，可複選）</em></span>${chipsHtml(n + 'i', p.owned ? INTENTS.owned : INTENTS.notOwned)}</div>
  </article>`;
}

/**
 * 在結果卡片加上「前往活動回饋」按鈕
 * @param {HTMLElement} box  結果卡片（.p-result）
 * @param {{eventCode:string, token:string}} o
 */
export function feedbackButton(box, o) {
  if (!o.token) return;
  const wrap = document.createElement('div');
  wrap.className = 'fb-entry';
  wrap.innerHTML = `<button class="p-btn navy" type="button">📝 前往活動回饋</button>
    <p>花 1 分鐘告訴我們您的體驗 🙏</p>`;
  box.appendChild(wrap);
  const btn = wrap.querySelector('button');
  btn.addEventListener('click', () => openSurvey(o, () => {
    wrap.innerHTML = '<div class="p-done">✅ 已收到您的回饋，謝謝！</div>';
  }));
}

async function openSurvey(o, onDone) {
  const sheet = document.createElement('div');
  sheet.className = 'fb-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', '活動回饋');
  sheet.innerHTML = '<div class="panel fb-panel"><div class="p-dots" style="display:flex;justify-content:center;padding:30px"><i></i><i></i><i></i></div></div>';
  document.body.appendChild(sheet);
  document.body.classList.add('fb-open');
  const panel = sheet.querySelector('.fb-panel');
  const close = () => { sheet.remove(); document.body.classList.remove('fb-open'); };
  const closeBtn = '<button type="button" class="fb-close" aria-label="關閉">×</button>';
  sheet.addEventListener('click', (e) => { if (e.target.closest('.fb-close') || e.target.closest('[data-close]')) close(); });

  const message = (big, title, text, done) => {
    panel.innerHTML = `${closeBtn}<div class="p-msg"><div class="big">${big}</div><h2>${title}</h2><p>${text}</p></div>
      <button class="p-btn navy" type="button" data-close style="margin-top:18px">回到抽獎結果</button>`;
    if (done) onDone();
  };

  let st;
  try {
    st = await api('public.feedbackState', { eventCode: o.eventCode, token: o.token });
  } catch (ex) {
    return message('⏰', '無法開啟問卷', esc(ex.message));
  }
  if (st.submitted) return message('💌', '您已經填過囉', '謝謝您的回饋！', true);

  const id = ++seq;
  const follow = !!st.followUp;
  const products = st.products || [];
  const fixed = new Set(st.experienced || []); // 完成過任務的產品：預先勾好、不能取消
  const byName = Object.fromEntries(products.map((p) => [p.name, p]));
  panel.innerHTML = `${closeBtn}
    <div class="fb-head"><span class="spark">📝</span><h2>活動回饋</h2>
      <p>${follow ? `${st.name ? esc(st.name) + '，' : ''}謝謝您又完成了新的任務！只要再幫這次的產品評分就好` : `${st.name ? esc(st.name) + '，' : ''}謝謝您今天的參與！大約 1 分鐘就能完成`}</p></div>
    <form class="p-form fb-form" novalidate>
      ${follow ? '' : `<section class="fb-sec"><div class="p-field"><span class="lbl">今天的活動，整體感受如何？<span class="req">*</span></span>${scaleHtml('overall' + id, OVERALL, '整體感受')}</div></section>`}
      ${products.length ? `<section class="fb-sec">
        <div class="p-field"><span class="lbl">${follow ? '這次又體驗了哪些產品？' : '今天有體驗到哪些產品？'}<em>（可複選）</em></span>${chipsHtml('exp', products.map((p) => [p.name, p.name]))}
          ${fixed.size ? '<div class="fb-hint">已完成任務的產品幫您勾好了，也可以再勾其他有體驗到的</div>' : ''}</div>
        <div class="fb-prods"></div>
      </section>
      ${follow ? '' : `<section class="fb-sec" data-others hidden><div class="p-field"><span class="lbl">其他產品，有興趣了解哪些？<em>（選填，可複選）</em></span><div data-others-chips></div></div></section>`}` : ''}
      ${follow ? '' : `<section class="fb-sec"><div class="p-field"><label for="fbc${id}">想對我們說的話<em>（選填）</em></label>
        <textarea class="p-input" id="fbc${id}" name="comment" maxlength="1000" placeholder="活動建議、想了解的主題、或任何想法都歡迎～"></textarea></div></section>`}
      <p class="fb-note" hidden>${st.hasContact ? '勾選「想更進一步」或「有興趣了解」，業務會用您登記的聯絡方式與您聯繫，不用再填一次。'
        : '沒有您的聯絡方式，業務無法主動聯繫；需要協助請洽現場工作人員。'}</p>
      <div class="err"></div>
      <button class="p-btn" type="submit">送出回饋</button>
    </form>`;
  const f = panel.querySelector('form');
  const prodBox = f.querySelector('.fb-prods');
  const othersSec = f.querySelector('[data-others]');

  f.querySelectorAll('input[name=exp]').forEach((i) => { if (fixed.has(i.value)) { i.checked = true; i.disabled = true; } });
  const experienced = () => [...f.querySelectorAll('input[name=exp]:checked')].map((i) => i.value);
  const renderProducts = () => {
    const names = experienced();
    // 保留已經填的答案：只新增／移除卡片
    const have = new Map([...prodBox.querySelectorAll('.fb-prod')].map((c) => [c.dataset.name, c]));
    have.forEach((c, n) => { if (!names.includes(n)) c.remove(); });
    names.forEach((n) => {
      let c = have.get(n);
      if (!c) {
        const t = document.createElement('div');
        t.innerHTML = productCard(byName[n] || { name: n }, id + '_' + products.findIndex((p) => p.name === n));
        c = t.firstElementChild;
      }
      prodBox.appendChild(c);
    });
    if (!othersSec) return;
    const kept = new Set([...othersSec.querySelectorAll('input:checked')].map((i) => i.value));
    const others = products.filter((p) => !names.includes(p.name));
    othersSec.hidden = !others.length;
    othersSec.querySelector('[data-others-chips]').innerHTML = chipsHtml('interest', others.map((p) => [p.name, p.name]));
    othersSec.querySelectorAll('input').forEach((i) => { i.checked = kept.has(i.value); });
  };
  if (prodBox) renderProducts();
  const note = f.querySelector('.fb-note');
  const updNote = () => { note.hidden = !f.querySelector('.fb-prod .chips input[type=checkbox]:checked, input[name=interest]:checked'); };
  f.addEventListener('change', (e) => {
    if (e.target.name === 'exp') renderProducts();
    updNote();
  });

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = f.querySelector('.err');
    const val = (n) => (f.querySelector(`input[name="${n}"]:checked`) || {}).value;
    const show = (msg, el) => {
      err.innerHTML = `<div class="p-err">${esc(msg)}</div>`;
      (el || err).scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    const overall = follow ? 0 : Number(val('overall' + id) || 0);
    if (!follow && !overall) return show('請選擇今天的整體感受', f.querySelector('.fb-scale'));
    const items = [];
    for (const c of f.querySelectorAll('.fb-prod')) {
      const n = c.dataset.name;
      const q = (s) => c.querySelector(s);
      const helpful = Number((q('.fb-scale input:checked') || {}).value || 0);
      const willUse = (q('.chips input[type=radio]:checked') || {}).value || '';
      if (!helpful) return show(`請選擇「${n}」的幫助程度`, c);
      if (!willUse) return show(`請選擇之後會不會使用「${n}」`, c);
      items.push({ name: n, helpful, willUse, intents: [...c.querySelectorAll('.chips input[type=checkbox]:checked')].map((i) => i.value) });
    }
    if (follow && !items.length) return show('請至少勾選一個產品並填寫回饋');
    const btn = f.querySelector('[type=submit]');
    btn.classList.add('busy');
    err.innerHTML = '';
    try {
      await api('public.feedbackSubmit', {
        eventCode: o.eventCode, token: o.token, overall, products: items,
        interests: [...f.querySelectorAll('input[name=interest]:checked')].map((i) => i.value),
        comment: f.elements.comment ? f.elements.comment.value.trim() : ''
      });
      message('💌', '謝謝您的回饋！', '您的意見會幫助我們把活動辦得更好', true);
      sheet.scrollTop = 0;
    } catch (ex) {
      if (ex.code === 'FEEDBACK_DONE') return message('💌', '您已經填過囉', '謝謝您的回饋！', true);
      show(ex.message);
    } finally {
      btn.classList.remove('busy');
    }
  });
}
