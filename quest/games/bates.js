/**
 * 答題挑戰的遊戲型題庫：Bates 三模組配對碰（engine: "bates-match"）
 *   第 0 步：先進入資料庫（不計時）
 *   第 1 關：翻卡片，把影片卡片拖進正確的模組櫃子（拖不動也可以直接點櫃子）
 *   第 2 關起（題庫有幾題就幾關）：看臨床情境 → 選模組 → 打開影片 → 單選或泡泡複選
 * 題目、連結、答案都在 quests/{questId}.json（game.cards、questions）；答案是 base64(編號:答案)。
 * 進度存在 quest.js 的 S.p.g（localStorage），切去看影片再回來不會消失。
 * 完成後交回 quest.js：送出作答紀錄 → 工作人員 PIN → 回活動頁抽獎。
 *
 * 同一支引擎也跑「uptodate-hunt」（UpToDate 臨床尋寶王）：
 *   game.ui 換掉畫面文字、game.recap 換掉完成頁小卡；
 *   questions 有 steps（小題 A/B/C）＝尋寶關：情境＋關鍵字（可複製）→ 前往搜尋 → 依序作答小題。
 *   step.kind = "mod" 時，選項就是第 1 關的分類櫃子（game.mods）。
 */

const css = `
.bt{--bt-navy:#1E2B4D;--bt-navy2:#2E3F6E;--bt-soft:#E8ECF5;--bt-orange:#F5893A;--bt-osoft:#FFF1E6;--bt-bg:#F7F5F0;--bt-muted:#6B7591;--bt-ok:#2E9E6E;--bt-bad:#D9534F;
  color:var(--bt-navy);display:grid;gap:12px}
.bt *{box-sizing:border-box}
.bt button{font-family:inherit;cursor:pointer;border:0}
.bt p{line-height:1.6;margin:6px 0}
.bt h2{font-size:19px;margin:4px 0 10px;line-height:1.35;color:var(--bt-navy)}
.bt .muted{color:var(--bt-muted);font-size:14px}
.bt-card{background:#fff;border-radius:18px;padding:16px;box-shadow:0 2px 0 rgba(30,43,77,.06),0 6px 18px rgba(30,43,77,.06)}
.bt-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:15px 18px;border-radius:14px;font-size:17px;font-weight:700;background:var(--bt-navy);color:#fff;text-decoration:none;transition:transform .1s}
.bt-btn:active{transform:scale(.97)}
.bt-btn.orange{background:var(--bt-orange)}
.bt-btn.ghost{background:var(--bt-soft);color:var(--bt-navy)}
.bt-btn[disabled]{opacity:.35;pointer-events:none}
.bt-tag{display:inline-block;font-size:12px;font-weight:700;padding:3px 10px;border-radius:99px;background:var(--bt-osoft);color:var(--bt-orange)}
.bt-hud{position:sticky;top:0;z-index:20;background:var(--bt-navy);color:#fff;padding:10px 14px;border-radius:16px;box-shadow:0 4px 14px rgba(30,43,77,.18)}
.bt-hud-row{display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:700;font-size:14px}
.bt-timer{font-variant-numeric:tabular-nums;font-weight:800;font-size:19px;background:rgba(255,255,255,.12);padding:3px 12px;border-radius:999px;min-width:84px;text-align:center}
.bt-timer.warn{background:var(--bt-orange)}
.bt-timer.over{background:#fff;color:var(--bt-orange)}
.bt-bar{height:6px;background:rgba(255,255,255,.15);border-radius:99px;margin-top:8px;overflow:hidden}
.bt-bar i{display:block;height:100%;background:var(--bt-orange);border-radius:99px;transition:width .5s linear}
.bt-steps{display:flex;gap:6px;margin-top:8px}
.bt-steps span{flex:1;height:4px;border-radius:9px;background:rgba(255,255,255,.18)}
.bt-steps span.on{background:#fff}
.bt-steps span.done{background:var(--bt-orange)}
.bt-screen{animation:btUp .35s ease both}
@keyframes btUp{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
.bt-hero{text-align:center}
.bt-hero .icons{font-size:40px;letter-spacing:6px}
.bt-hero h2{font-size:23px;margin:6px 0}
.bt-howto{counter-reset:s;list-style:none;padding:0;margin:8px 0 14px}
.bt-howto li{counter-increment:s;position:relative;padding:8px 0 8px 38px;line-height:1.5;font-size:15px}
.bt-howto li::before{content:counter(s);position:absolute;left:0;top:7px;width:26px;height:26px;border-radius:50%;background:var(--bt-orange);color:#fff;font-weight:800;display:grid;place-items:center;font-size:14px}
.bt-check{display:flex;gap:10px;align-items:center;padding:12px;border-radius:12px;background:var(--bt-osoft);margin:10px 0 14px;font-weight:600;font-size:15px;cursor:pointer}
.bt-check input{width:22px;height:22px;accent-color:var(--bt-orange);flex:none}
.bt-dot{width:34px;height:34px;flex:none;border-radius:10px;display:grid;place-items:center;font-size:18px;color:#fff}
.bt-mods{display:grid;gap:8px;margin-top:8px}
.bt-mod{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:12px;background:var(--bt-bg)}
.bt-mod b{display:block;font-size:15px}
.bt-mod span{font-size:13px;color:var(--bt-muted)}
.bt-head{display:flex;justify-content:space-between;align-items:baseline}
.bt-deck{position:relative;height:210px;display:grid;place-items:center;margin:6px 0 4px}
.bt-shadow{position:absolute;width:236px;height:150px;border-radius:18px;background:var(--bt-navy2);transform:translate(6px,8px) rotate(3deg);opacity:.35}
.bt-shadow.b{transform:translate(-5px,10px) rotate(-4deg);opacity:.2}
.bt-g{position:relative;width:240px;height:156px;perspective:900px;touch-action:none;z-index:5;user-select:none;-webkit-user-select:none}
.bt-g.dragging{z-index:50;transition:none}
.bt-g .inner{position:absolute;inset:0;transform-style:preserve-3d;transition:transform .55s cubic-bezier(.3,1.4,.5,1)}
.bt-g.flipped .inner{transform:rotateY(180deg)}
.bt-face{position:absolute;inset:0;border-radius:18px;backface-visibility:hidden;-webkit-backface-visibility:hidden;display:flex;flex-direction:column;justify-content:center;align-items:center;padding:14px;text-align:center}
.bt-face.back{background:var(--bt-navy);color:#fff;background-image:radial-gradient(circle at 20% 20%,rgba(245,137,58,.5) 0 18px,transparent 19px),radial-gradient(circle at 80% 85%,rgba(255,255,255,.12) 0 30px,transparent 31px)}
.bt-face.back b{font-size:22px;letter-spacing:2px}
.bt-face.front{background:#fff;transform:rotateY(180deg);border:3px solid var(--bt-navy);box-shadow:0 10px 24px rgba(30,43,77,.2)}
.bt-face.front .zh{font-size:22px;font-weight:800;line-height:1.3}
.bt-face.front .en{font-size:13px;color:var(--bt-muted);margin-top:6px}
.bt-face.front .grab{position:absolute;bottom:8px;font-size:11px;color:var(--bt-orange);font-weight:700}
.bt-g.shake{animation:btShake .4s}
@keyframes btShake{20%,60%{transform:translateX(-10px)}40%,80%{transform:translateX(10px)}}
.bt-g.into{transition:transform .35s ease,opacity .35s ease;opacity:0}
.bt-cabs{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:6px}
.bt-cab{position:relative;border-radius:14px 14px 10px 10px;padding:10px 6px 8px;color:#fff;text-align:center;min-height:142px;display:flex;flex-direction:column;align-items:center;transition:transform .15s,box-shadow .15s;cursor:pointer}
.bt-cab .ico{font-size:22px}
.bt-cab .nm{font-size:13px;font-weight:800;line-height:1.25;margin-top:2px}
.bt-cab .en{font-size:10px;opacity:.8;line-height:1.2;margin-top:2px}
.bt-drawers{margin-top:auto;width:100%;display:grid;gap:4px;padding-top:6px}
.bt-drawer{height:14px;border-radius:5px;background:rgba(255,255,255,.18);position:relative}
.bt-drawer::after{content:"";position:absolute;left:50%;top:5px;width:18px;height:4px;margin-left:-9px;border-radius:3px;background:var(--bt-orange)}
.bt-cab .cnt{position:absolute;top:-8px;right:-6px;background:var(--bt-orange);color:#fff;font-weight:800;font-size:12px;min-width:24px;height:24px;border-radius:12px;display:grid;place-items:center;border:2px solid #fff}
.bt-cab.hover{transform:translateY(-6px) scale(1.04);box-shadow:0 0 0 4px var(--bt-orange)}
.bt-cab.pulse{animation:btPulse .45s}
@keyframes btPulse{50%{transform:scale(1.08)}}
.bt-tip{position:absolute;left:50%;bottom:calc(100% + 12px);transform:translateX(-50%) scale(.6);opacity:0;pointer-events:none;width:200px;background:var(--bt-navy);color:#fff;font-size:12.5px;line-height:1.45;padding:9px 11px;border-radius:12px;text-align:left;transition:all .18s;z-index:60;box-shadow:0 6px 16px rgba(0,0,0,.2)}
.bt-tip::after{content:"";position:absolute;top:100%;left:50%;margin-left:-7px;border:7px solid transparent;border-top-color:var(--bt-navy)}
.bt-tip b{color:var(--bt-orange)}
.bt-cab.tl .bt-tip{left:0;transform:translateX(0) scale(.6)}
.bt-cab.tl .bt-tip::after{left:28px}
.bt-cab.tr .bt-tip{left:auto;right:0;transform:translateX(0) scale(.6)}
.bt-cab.tr .bt-tip::after{left:auto;right:22px}
.bt-cab.hover .bt-tip{opacity:1;transform:translateX(-50%) scale(1)}
.bt-cab.tl.hover .bt-tip,.bt-cab.tr.hover .bt-tip{transform:translateX(0) scale(1)}
.bt-deck.short{height:178px;margin:0}
.bt-cabs.n5{grid-template-columns:repeat(6,1fr);row-gap:12px}
.bt-cabs.n5 .bt-cab{grid-column:span 2;min-height:108px}
.bt-cabs.n5 .bt-cab:nth-child(4){grid-column:2/span 2}
.bt-cabs.n5 .bt-drawers{grid-template-rows:repeat(2,12px)}
.bt-cabs.n5 .bt-drawer:nth-child(3){display:none}
.bt-face.front .zh.long{font-size:17px;line-height:1.45}
.bt-recap{width:min(480px,100%);margin:14px auto 0}
.bt-note{padding:10px 12px;border-radius:12px;background:var(--bt-bg);font-size:14.5px;line-height:1.6}
.bt-opts button .bt-zh{display:block;font-size:13.5px;font-weight:500;color:var(--bt-muted);margin-top:2px}
.bt-opts button.right .bt-zh{color:#1F6E4D}
.bt-kw{display:flex;align-items:center;gap:8px;margin:4px 0 10px;padding:10px 12px;border-radius:12px;background:var(--bt-soft)}
.bt-kw{flex-wrap:wrap;row-gap:4px}
.bt-kw .lbl{font-size:12px;font-weight:700;color:var(--bt-muted);flex:none;width:100%}
.bt-kw code{flex:1;min-width:0;font-family:ui-monospace,Menlo,monospace;font-size:16.5px;line-height:1.4;font-weight:800;color:var(--bt-navy);word-break:break-word}
.bt-kw button{flex:none;min-height:44px;padding:0 14px;border-radius:10px;background:var(--bt-navy);color:#fff;font-size:14px;font-weight:700}
.bt-kw button.ok{background:var(--bt-ok)}
.bt-done{display:flex;gap:8px;align-items:center;padding:10px 12px;border-radius:12px;background:#E5F5EE;color:#1F6E4D;font-size:14px;font-weight:600;line-height:1.45}
.bt-done b{flex:none}
.bt-sub{display:inline-block;width:26px;height:26px;border-radius:50%;background:var(--bt-orange);color:#fff;font-weight:800;font-size:14px;text-align:center;line-height:26px;margin-right:6px;vertical-align:1px}
.bt-fb{min-height:46px;margin-top:10px;font-size:14px;line-height:1.5;padding:10px 12px;border-radius:12px;background:var(--bt-soft);color:var(--bt-navy)}
.bt-fb.ok{background:#E5F5EE;color:#1F6E4D}
.bt-fb.bad{background:#FCEBEA;color:#A33B37}
.bt-scene{background:var(--bt-navy);color:#fff;border-radius:18px;padding:16px;position:relative;overflow:hidden}
.bt-scene::after{content:"";position:absolute;right:-30px;top:-30px;width:110px;height:110px;border-radius:50%;background:rgba(245,137,58,.25)}
.bt-scene .lbl{font-size:12px;font-weight:700;color:var(--bt-orange);letter-spacing:1px}
.bt-scene p{font-size:17px;font-weight:600;margin:6px 0 0;position:relative;z-index:1}
.bt-pick{display:grid;gap:8px;margin-top:10px}
.bt-pick button{display:flex;align-items:center;gap:10px;text-align:left;padding:12px 14px;border-radius:14px;background:#fff;border:2px solid #E3E6EE;font-size:15px;font-weight:700;color:var(--bt-navy)}
.bt-pick button .bt-dot{width:30px;height:30px;font-size:15px}
.bt-pick button small{display:block;font-weight:500;font-size:12px;color:var(--bt-muted)}
.bt-pick button.right{border-color:var(--bt-ok);background:#E5F5EE}
.bt-pick button.wrong{animation:btShake .4s;border-color:var(--bt-bad)}
.bt-vcard{display:flex;gap:12px;align-items:center;padding:14px;border-radius:14px;border:2px dashed var(--bt-orange);background:var(--bt-osoft);margin:10px 0}
.bt-vcard b{display:block;font-size:16px}
.bt-vcard span{display:block;font-size:12.5px;color:var(--bt-muted)}
.bt-task{font-size:14px;background:var(--bt-bg);border-radius:12px;padding:10px 12px;margin:8px 0;line-height:1.55}
.bt-task b{color:var(--bt-orange)}
.bt-opts{display:grid;gap:8px;margin-top:8px}
.bt-opts button{padding:14px;border-radius:14px;background:#fff;border:2px solid #E3E6EE;font-size:16px;font-weight:600;text-align:left;color:var(--bt-navy);line-height:1.45}
.bt-opts button.right{border-color:var(--bt-ok);background:#E5F5EE}
.bt-opts button.wrong{border-color:var(--bt-bad);background:#FCEBEA;animation:btShake .4s}
.bt-explain{margin-top:10px;padding:12px;border-radius:12px;background:#E5F5EE;color:#1F5C42;font-size:14px;line-height:1.6}
.bt-link{display:block;margin:8px auto 0;font-size:12.5px;color:var(--bt-muted);text-decoration:underline;background:none}
.bt-bubbles{position:relative;display:flex;flex-wrap:wrap;justify-content:center;gap:10px;padding:14px 4px;min-height:240px}
.bt-bub{width:96px;height:96px;border-radius:50%;display:grid;place-items:center;text-align:center;padding:10px;font-size:13.5px;font-weight:700;line-height:1.3;color:var(--bt-navy);
  background:radial-gradient(circle at 30% 28%,rgba(255,255,255,.95) 0 10%,rgba(255,255,255,.55) 11% 22%,transparent 23%),radial-gradient(circle at 50% 50%,#EEF3FF 0 55%,#D5DFF7 100%);
  border:2px solid rgba(58,143,183,.35)!important;box-shadow:inset -6px -8px 14px rgba(108,99,181,.15),0 6px 14px rgba(30,43,77,.1);animation:btFloat var(--d,4s) ease-in-out infinite;animation-delay:var(--dl,0s);transition:background .2s,border-color .2s}
@keyframes btFloat{0%,100%{transform:translateY(0) rotate(-2deg)}50%{transform:translateY(-12px) rotate(2deg)}}
.bt-bub.sel{background:radial-gradient(circle at 30% 28%,rgba(255,255,255,.9) 0 10%,rgba(255,255,255,.4) 11% 22%,transparent 23%),radial-gradient(circle at 50% 50%,#FFC79A 0 50%,var(--bt-orange) 100%);color:#fff;border-color:var(--bt-orange)!important}
.bt-bub.badsel{background:#F3B6B3;border-color:var(--bt-bad)!important;color:#fff}
.bt-bub.pop{animation:btPop .35s forwards}
@keyframes btPop{60%{transform:scale(1.25)}100%{transform:scale(1)}}
.bt-toast{position:fixed;left:50%;bottom:96px;transform:translateX(-50%);background:#fff;color:var(--bt-navy);font-weight:700;border:2px solid var(--bt-orange);box-shadow:0 8px 24px rgba(30,43,77,.25);padding:10px 16px;border-radius:99px;font-size:14px;z-index:500;animation:btToast .3s;width:max-content;max-width:86vw;text-align:center}
@keyframes btToast{from{opacity:0;transform:translate(-50%,10px)}to{opacity:1;transform:translate(-50%,0)}}
@media (prefers-reduced-motion:reduce){.bt *,.bt *::before,.bt *::after{animation:none!important;transition:none!important}}
`;

let tick = 0;
const b64 = (s) => { try { const t = atob(s); return t.slice(t.indexOf(':') + 1); } catch (e) { return ''; } };
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fmt = (sec) => { const neg = sec < 0; sec = Math.abs(Math.round(sec)); return (neg ? '+' : '') + Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); };

/** 畫面文字：題庫 game.ui 沒寫的就用 Bates 原本的 */
const UI_DEFAULT = {
  heroIcons: '🩺💬📋',
  heroTitle: '2 分鐘認識<br>Bates 三大影片模組',
  openDb: '📚 打開圖書館資料庫',
  ready: '我已經進到 Bates 資料庫了',
  howto: '第 1 關：翻卡片，把影片拖進正確的模組櫃子<br>第 2～{last} 關：看情境、打開影片找答案',
  masterTip: '**{min} 分鐘內完成、影片尋寶一次答對**，還能拿到 🏆 挑戰達人！',
  cardBack: 'BATES', cardBackSub: 'Visual Guide',
  cardsTag: '第 1 關・影片收納櫃', cardsTitle: '把影片卡片拖進正確的櫃子', cardsIntro: '',
  cardsIdle: '拖曳時，櫃子上方會跳出提示，告訴你這個櫃子收什麼影片。',
  questTag: '影片尋寶'
};

function injectCss() {
  if (document.getElementById('bt-css')) return;
  const s = document.createElement('style');
  s.id = 'bt-css';
  s.textContent = css;
  document.head.appendChild(s);
}

/** 完成頁下方的「記住三大模組」小卡 */
export function batesRecapHtml(quest, md) {
  const g = quest.game || {};
  injectCss();
  if (g.recap) {
    const r = g.recap;
    return `<div class="bt bt-recap"><div class="bt-card" style="text-align:left">
      <b>${md(r.title || '')}</b>
      <div class="bt-mods">${(r.items || []).map((t) => `<div class="bt-note">${md(t)}</div>`).join('')}</div>
      ${quest.resourceUrl ? `<a class="bt-btn ghost" style="margin-top:12px" href="${quest.resourceUrl}" target="_blank" rel="noopener">${md(r.link || '📚 圖書館資料庫入口')}</a>` : ''}
    </div></div>`;
  }
  return `<div class="bt bt-recap"><div class="bt-card" style="text-align:left">
    <b>記住 Bates 三大模組 👇</b>
    <div class="bt-mods">${Object.values(g.mods || {}).map((m) => `<div class="bt-mod"><div class="bt-dot" style="background:${m.color}">${m.emoji}</div>
      <div><b>${md(m.name)}</b><span>${md(String(m.hint || '').replace(/\*\*/g, '').replace(m.name + '：', ''))}</span></div></div>`).join('')}</div>
    ${quest.resourceUrl ? `<a class="bt-btn ghost" style="margin-top:12px" href="${quest.resourceUrl}" target="_blank" rel="noopener">📚 之後從圖書館資料庫找 Bates</a>` : ''}
  </div></div>`;
}

/**
 * 開始／接續遊戲
 * @param {object} o { stage: HTMLElement, quest, p: S.p（進度，會寫入 p.g）, save(), md, esc, sfx, onFinish({answers, durationSec, master}) }
 */
export function runBates(o) {
  injectCss();
  const { stage, quest, p, save, md, esc, sfx } = o;
  const G = quest.game;
  const MODS = G.mods;
  const LIMIT = G.limitSec || 120;
  const CARDS = G.cards;
  const QUESTS = quest.questions.filter((q) => q.scene);
  if (!p.g) p.g = { phase: 'intro', loggedIn: false, order: shuffle(CARDS.map((_, i) => i)), ci: 0, placed: {}, cardErr: 0, q: 0, qStep: 'pick', opened: {}, qWrong: QUESTS.map(() => 0) };
  const S = p.g;
  S.sub = S.sub || QUESTS.map(() => 0);
  const UI = Object.assign({}, UI_DEFAULT, G.ui || {});
  const fill = (t) => String(t || '').replace('{last}', QUESTS.length + 1).replace('{min}', Math.round(LIMIT / 60)).replace(/第 (\d+)～\1 關/g, '第 $1 關');
  Object.keys(MODS).forEach((k) => { S.placed[k] = S.placed[k] || 0; });
  const $ = (s) => stage.querySelector(s);
  const elapsed = () => (p.startedAt ? (Date.now() - p.startedAt) / 1000 : 0);
  const toast = (t) => { document.querySelectorAll('.bt-toast').forEach((x) => x.remove()); const d = document.createElement('div'); d.className = 'bt-toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 1800); };

  const hud = () => {
    const idx = S.phase === 'cards' ? 0 : S.q + 1;
    return `<div class="bt-hud"><div class="bt-hud-row"><span>${S.phase === 'cards' ? '第 1 關' : `第 ${S.q + 2} 關`}／共 ${QUESTS.length + 1} 關</span><span class="bt-timer" id="btTimer"></span></div>
      <div class="bt-bar"><i id="btBar"></i></div>
      <div class="bt-steps">${Array.from({ length: QUESTS.length + 1 }, (_, i) => `<span class="${i < idx ? 'done' : i === idx ? 'on' : ''}"></span>`).join('')}</div></div>`;
  };
  const paintTimer = () => {
    const t = $('#btTimer');
    if (!t) return;
    const left = LIMIT - elapsed();
    t.textContent = '⏱ ' + fmt(left);
    t.classList.toggle('warn', left <= 20 && left >= 0);
    t.classList.toggle('over', left < 0);
    $('#btBar').style.width = Math.max(0, (left / LIMIT) * 100) + '%';
  };
  const startTick = () => { clearInterval(tick); tick = setInterval(paintTimer, 500); paintTimer(); };

  const render = () => {
    if (S.phase === 'intro') return renderIntro();
    if (S.phase === 'cards') return renderCards();
    return QUESTS[S.q].steps ? renderHunt() : renderQuest();
  };

  /* ---------- 第 0 步：先進資料庫（不計時） ---------- */
  function renderIntro() {
    clearInterval(tick);
    stage.innerHTML = `<div class="bt bt-screen">
      <div class="bt-card bt-hero"><div class="icons">${UI.heroIcons}</div><h2>${UI.heroTitle}</h2>
        <p class="muted">用你的手機闖 ${QUESTS.length + 1} 關，完成就能回活動頁抽獎！</p></div>
      <div class="bt-card">
        <span class="bt-tag">開始前・不計時</span>
        <h2 style="margin-top:8px">第 0 步：先進入資料庫</h2>
        <ol class="bt-howto">${(G.dbSteps || []).map((s) => `<li>${md(s)}</li>`).join('')}</ol>
        ${quest.resourceUrl ? `<a class="bt-btn ghost" href="${esc(quest.resourceUrl)}" target="_blank" rel="noopener">${esc(UI.openDb)}</a>` : ''}
        <label class="bt-check"><input type="checkbox" id="btReady" ${S.loggedIn ? 'checked' : ''}> ${esc(UI.ready)}</label>
        <button class="bt-btn orange" id="btGo" ${S.loggedIn ? '' : 'disabled'}>開始挑戰 ▶（計時 ${Math.round(LIMIT / 60)} 分鐘）</button>
      </div>
      <div class="bt-card"><b>遊戲怎麼玩</b>
        <p class="muted" style="margin-top:6px">${fill(UI.howto).split('<br>').map((x) => md(x)).join('<br>')}<br>${md(quest.masterRule && quest.masterRule.timeLimitSec ? fill(UI.masterTip) : '')}</p></div>
    </div>`;
    $('#btReady').onchange = (e) => { S.loggedIn = e.target.checked; save(); $('#btGo').disabled = !S.loggedIn; };
    $('#btGo').onclick = () => { sfx.click(); S.phase = 'cards'; p.startedAt = Date.now(); save(); render(); window.scrollTo({ top: 0 }); };
  }

  /* ---------- 第 1 關：影片收納櫃 ---------- */
  function renderCards() {
    if (S.ci >= CARDS.length) { S.phase = 'quest'; S.q = 0; S.qStep = 'pick'; save(); return render(); }
    const card = CARDS[S.order[S.ci]];
    stage.innerHTML = `<div class="bt">${hud()}<div class="bt-card bt-screen">
      <div class="bt-head"><span class="bt-tag">${esc(UI.cardsTag)}</span><span class="muted"><b>${S.ci + 1}</b> / ${CARDS.length}</span></div>
      <h2 style="margin-top:8px">${esc(UI.cardsTitle)}</h2>${UI.cardsIntro ? `<p class="muted" style="margin-top:-4px">${md(UI.cardsIntro)}</p>` : ''}
      <div class="bt-deck ${Object.keys(MODS).length > 3 ? 'short' : ''}"><div class="bt-shadow b"></div><div class="bt-shadow"></div>
        <div class="bt-g" id="btCard"><div class="inner">
          <div class="bt-face back"><b>${esc(UI.cardBack)}</b><span style="font-size:12px;opacity:.7;margin-top:4px">${esc(UI.cardBackSub)}</span></div>
          <div class="bt-face front"><div class="zh ${card.zh.length > 12 ? 'long' : ''}">${esc(card.zh)}</div>${card.en ? `<div class="en">${esc(card.en)}</div>` : ''}<div class="grab">✋ 按住拖到下方櫃子（也可以直接點櫃子）</div></div>
        </div></div></div>
      <div class="bt-cabs n${Object.keys(MODS).length}">${Object.entries(MODS).map(([k, m], i, all) => `<div class="bt-cab ${tipSide(i, all.length)}" data-m="${k}" style="background:${m.color}" role="button" tabindex="0" aria-label="放進${esc(m.name)}">
        <div class="bt-tip">${md(m.hint)}</div><span class="cnt">${S.placed[k]}</span>
        <div class="ico">${m.emoji}</div><div class="nm">${esc(m.name)}</div><div class="en">${esc(m.en)}</div>
        <div class="bt-drawers"><div class="bt-drawer"></div><div class="bt-drawer"></div><div class="bt-drawer"></div></div></div>`).join('')}</div>
      <div class="bt-fb" id="btFb">${md(UI.cardsIdle)}</div>
    </div></div>`;
    startTick();
    const g = $('#btCard');
    setTimeout(() => g.classList.add('flipped'), 250);
    setupDrag(g, card);
    stage.querySelectorAll('.bt-cab').forEach((c) => {
      c.addEventListener('click', () => { if (!g.dataset.busy) drop(g, card, c); });
      c.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !g.dataset.busy) { e.preventDefault(); drop(g, card, c); } });
    });
  }

  /** 提示框靠左／靠右，免得跑出畫面（3 個一排；5 個時是 3＋2） */
  function tipSide(i, n) {
    if (n === 5) return i === 0 || i === 3 ? 'tl' : i === 2 || i === 4 ? 'tr' : '';
    return i % 3 === 0 ? 'tl' : i % 3 === 2 || i === n - 1 ? 'tr' : '';
  }

  function setupDrag(g, card) {
    let sx = 0, sy = 0, drag = false, hover = null;
    const cabs = [...stage.querySelectorAll('.bt-cab')];
    const under = (x, y) => cabs.find((c) => { const r = c.getBoundingClientRect(); return x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 30 && y <= r.bottom + 10; });
    g.addEventListener('pointerdown', (e) => {
      if (g.dataset.busy) return;
      drag = true; sx = e.clientX; sy = e.clientY; g.setPointerCapture(e.pointerId); g.classList.add('dragging');
    });
    g.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      g.style.transform = `translate(${dx}px,${dy}px) rotate(${dx / 18}deg) scale(.8)`;
      const c = under(e.clientX, e.clientY);
      if (c !== hover) { hover && hover.classList.remove('hover'); hover = c; c && c.classList.add('hover'); }
    });
    const end = () => {
      if (!drag) return; drag = false; g.classList.remove('dragging');
      const c = hover; hover && hover.classList.remove('hover'); hover = null;
      if (c) drop(g, card, c);
      else { g.style.transition = 'transform .3s'; g.style.transform = ''; setTimeout(() => { g.style.transition = ''; }, 300); }
    };
    g.addEventListener('pointerup', end);
    g.addEventListener('pointercancel', end);
  }

  function drop(g, card, cab) {
    const m = cab.dataset.m;
    const fb = $('#btFb');
    const right = b64(card.answer);
    if (m === right) {
      g.dataset.busy = '1';
      sfx.win();
      const r = cab.getBoundingClientRect(), gr = g.getBoundingClientRect();
      const cur = g.style.transform || '';
      const tx = parseFloat((cur.match(/translate\(([-\d.]+)px/) || [0, 0])[1]) || 0;
      const ty = parseFloat((cur.match(/,\s*([-\d.]+)px\)/) || [0, 0])[1]) || 0;
      g.classList.add('into');
      g.style.transform = `translate(${(r.left + r.width / 2) - (gr.left + gr.width / 2) + tx}px,${(r.top + r.height / 2) - (gr.top + gr.height / 2) + ty}px) scale(.15)`;
      cab.classList.add('pulse');
      S.placed[m]++;
      cab.querySelector('.cnt').textContent = S.placed[m];
      fb.className = 'bt-fb ok';
      fb.innerHTML = '✅ 答對了！' + esc(card.why);
      S.ci++;
      save();
      setTimeout(renderCards, 900);
    } else {
      S.cardErr++;
      save();
      sfx.lose();
      g.style.transition = 'transform .3s'; g.style.transform = '';
      setTimeout(() => { g.style.transition = ''; g.classList.add('shake'); setTimeout(() => g.classList.remove('shake'), 400); }, 300);
      fb.className = 'bt-fb bad';
      fb.innerHTML = `🤔 不是「${esc(MODS[m].name)}」喔，再想想看！<br><span style="font-size:13px">${esc((MODS[right] || {}).wrongHint || '')}</span>`;
    }
  }

  /* ---------- 第 2 關起：影片尋寶 ---------- */
  function renderQuest() {
    const Q = QUESTS[S.q];
    const mod = b64(Q.mod);
    const opened = !!S.opened[S.q];
    let html = `<div class="bt">${hud()}<div class="bt-screen" style="display:grid;gap:12px">
      <div><span class="bt-tag">第 ${S.q + 2} 關・${esc(UI.questTag)}</span></div>
      <div class="bt-scene"><div class="lbl">📍 臨床情境</div><p>${md(Q.scene)}</p></div>`;
    if (S.qStep === 'pick') {
      html += `<div class="bt-card"><h2>要去哪個模組找影片？</h2>
        <div class="bt-pick">${Object.entries(MODS).map(([k, m]) => `<button type="button" data-m="${k}"><span class="bt-dot" style="background:${m.color}">${m.emoji}</span><span>${esc(m.name)}<small>${esc(m.en)}</small></span></button>`).join('')}</div>
        <div class="bt-fb" id="btFb" hidden></div></div>`;
    } else {
      const m = MODS[mod];
      html += `<div class="bt-card">
        <div class="bt-vcard"><div class="bt-dot" style="background:${m.color};width:46px;height:46px;font-size:22px;border-radius:14px">${m.emoji}</div>
          <div><span>🎯 目標影片｜${esc(m.name)}</span><b>${esc(Q.video.zh)}</b><span>${esc(Q.video.en)}・${esc(Q.video.len)}</span></div></div>
        <div class="bt-task">🔍 任務：${md(Q.task)}</div>
        <a class="bt-btn orange" href="${esc(Q.video.url)}" target="_blank" rel="noopener" id="btVideo">▶ 前往影片（另開分頁）</a>
        <p class="muted" style="text-align:center;font-size:12.5px">看完請切回這個分頁作答</p>
        ${opened ? '' : '<button type="button" class="bt-link" id="btSkip">連結打不開？直接作答</button>'}
      </div>
      <div id="btQa" ${opened ? '' : 'hidden'}><div class="bt-card"><h2>${md(Q.text)}</h2>${Q.type === 'multi' ? bubblesHtml(Q) : singleHtml(Q)}<div id="btEx"></div></div></div>`;
    }
    stage.innerHTML = html + '</div></div>';
    startTick();

    if (S.qStep === 'pick') {
      stage.querySelectorAll('.bt-pick button').forEach((b) => { b.onclick = () => {
        const fb = $('#btFb');
        fb.hidden = false;
        if (b.dataset.m === mod) {
          sfx.win();
          b.classList.add('right');
          fb.className = 'bt-fb ok';
          fb.innerHTML = '✅ 沒錯！就是這個模組。';
          setTimeout(() => { S.qStep = 'video'; save(); renderQuest(); }, 650);
        } else {
          S.qWrong[S.q]++;
          save();
          sfx.lose();
          b.classList.add('wrong');
          setTimeout(() => b.classList.remove('wrong'), 400);
          fb.className = 'bt-fb bad';
          fb.innerHTML = '🤔 再想想！' + md(MODS[b.dataset.m].hint) + '。這個情境比較適合別的櫃子喔。';
        }
      }; });
      return;
    }
    const reveal = () => {
      S.opened[S.q] = true;
      save();
      $('#btQa').hidden = false;
      $('#btSkip')?.remove();
      setTimeout(() => $('#btQa').scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
    };
    $('#btVideo').addEventListener('click', () => setTimeout(reveal, 400));
    $('#btSkip')?.addEventListener('click', reveal);
    if (Q.type === 'multi') bindBubbles(Q); else bindSingle(Q);
  }

  const answerSet = (Q) => new Set(b64(Q.answer).split(','));

  function singleHtml(Q) {
    return `<div class="bt-opts">${Q.options.map((x) => `<button type="button" data-o="${esc(x.id)}">${md(x.text)}</button>`).join('')}</div>`;
  }
  function bindSingle(Q) {
    const ok = answerSet(Q);
    stage.querySelectorAll('.bt-opts button').forEach((b) => { b.onclick = () => {
      if (ok.has(b.dataset.o)) {
        b.classList.add('right');
        stage.querySelectorAll('.bt-opts button').forEach((x) => { x.disabled = true; });
        finishQ(Q);
      } else {
        S.qWrong[S.q]++;
        save();
        sfx.lose();
        b.classList.remove('wrong'); void b.offsetWidth; b.classList.add('wrong');
        toast('再看一次影片頁的說明 👀');
      }
    }; });
  }

  function bubblesHtml(Q) {
    const order = shuffle(Q.options.map((_, i) => i));
    return `<p class="muted" style="margin:0">可以複選，選好按「送出」。<b style="color:var(--bt-orange)">選錯沒關係！</b>再點一下泡泡就能取消，重新送出即可</p>
      <div class="bt-bubbles">${order.map((i) => `<button type="button" class="bt-bub" data-o="${esc(Q.options[i].id)}" style="--d:${(3.2 + Math.random() * 1.8).toFixed(2)}s;--dl:-${(Math.random() * 3).toFixed(2)}s">${md(Q.options[i].text)}</button>`).join('')}</div>
      <button type="button" class="bt-btn" id="btSub">送出答案</button>`;
  }
  function bindBubbles(Q) {
    const ok = answerSet(Q);
    const bs = [...stage.querySelectorAll('.bt-bub')];
    bs.forEach((b) => { b.onclick = () => { sfx.click(); b.classList.toggle('sel'); b.classList.remove('pop', 'badsel'); void b.offsetWidth; b.classList.add('pop'); }; });
    $('#btSub').onclick = () => {
      let allOk = true;
      bs.forEach((b) => {
        const want = ok.has(b.dataset.o), sel = b.classList.contains('sel');
        b.classList.remove('badsel');
        if (want !== sel) { allOk = false; if (sel) b.classList.add('badsel'); }
      });
      if (allOk) { bs.forEach((b) => { b.disabled = true; }); $('#btSub').remove(); finishQ(Q); return; }
      S.qWrong[S.q]++;
      save();
      sfx.lose();
      const nSel = bs.filter((b) => b.classList.contains('sel')).length;
      toast(nSel < ok.size ? '還有正確的泡泡沒選到，再選選看再送出！' : '紅色泡泡選錯了，點一下取消後再送出');
    };
  }

  function finishQ(Q) {
    sfx.win();
    const last = S.q >= QUESTS.length - 1;
    $('#btEx').innerHTML = `<div class="bt-explain">✅ <b>答對了！</b>${md(Q.explain)}</div>
      <button type="button" class="bt-btn orange" id="btNext" style="margin-top:12px">${last ? '完成挑戰 🎉' : '下一關 ▶'}</button>`;
    $('#btNext').scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('#btNext').onclick = () => nextLevel(last);
  }

  function nextLevel(last) {
      sfx.click();
      if (!last) { S.q++; S.qStep = 'pick'; save(); render(); window.scrollTo({ top: 0 }); return; }
      clearInterval(tick);
      const durationSec = Math.round(elapsed());
      const answers = { CARDS: { correct: true, wrong: S.cardErr, hint: false, firstTry: S.cardErr === 0 } };
      QUESTS.forEach((q, i) => { answers[q.id] = { correct: true, wrong: S.qWrong[i], hint: false, firstTry: S.qWrong[i] === 0 }; });
      const limit = quest.masterRule && quest.masterRule.timeLimitSec;
      const master = (!limit || durationSec <= limit) && S.qWrong.every((n) => n === 0);
      o.onFinish({ answers, durationSec, master });
  }

  /* ---------- 尋寶關（questions[].steps）：關鍵字 → 前往搜尋 → 小題 A/B/C ---------- */
  function renderHunt() {
    const Q = QUESTS[S.q];
    const steps = Q.steps;
    const si = S.sub[S.q] || 0;
    const opened = !!S.opened[S.q];
    const zh = (x) => (x && x.zh ? `<small class="bt-zh">${esc(x.zh)}</small>` : '');
    const optText = (st, id) => {
      if (st.kind === 'mod') { const m = MODS[id] || {}; return `${m.emoji || ''} ${esc(m.name || id)} ${esc(m.en || '')}`; }
      const x = (st.options || []).find((y) => y.id === id);
      return x ? md(x.text) + (x.zh ? `（${esc(x.zh)}）` : '') : esc(id);
    };
    const goBox = `<div class="bt-kw"><span class="lbl">搜尋關鍵字</span><code id="btKw">${esc(Q.keyword)}</code><button type="button" id="btCopy">📋 複製</button></div>
        <a class="bt-btn orange" href="${esc(Q.url)}" target="_blank" rel="noopener" id="btGoUtd">📲 直接前往 UpToDate 搜尋結果</a>
        <p class="muted" style="text-align:center;font-size:12.5px">會另開分頁、已帶入關鍵字，找到後請切回這個分頁作答</p>
        ${opened ? '' : '<button type="button" class="bt-link" id="btSkip">連結打不開？直接作答</button>'}`;
    let html = `<div class="bt">${hud()}<div class="bt-screen" style="display:grid;gap:12px">
      <div><span class="bt-tag">第 ${S.q + 2} 關・${esc(Q.tag || UI.questTag)}</span></div>
      <div class="bt-scene"><div class="lbl">📍 情境</div><p>${md(Q.scene)}</p></div>`;
    steps.forEach((st, i) => {
      if (i < si) html += `<div class="bt-done"><b>✅ ${esc(st.id)}</b><span>${optText(st, b64(st.answer))}</span></div>`;
    });
    if (si < steps.length) {
      const st = steps[si];
      const opts = st.kind === 'mod'
        ? `<div class="bt-pick">${Object.entries(MODS).map(([k, m]) => `<button type="button" data-o="${k}"><span class="bt-dot" style="background:${m.color}">${m.emoji}</span><span>${esc(m.name)}<small>${esc(m.en)}</small></span></button>`).join('')}</div>`
        : `<div class="bt-opts">${st.options.map((x) => `<button type="button" data-o="${esc(x.id)}">${md(x.text)}${zh(x)}</button>`).join('')}</div>`;
      html += `<div class="bt-card bt-screen" id="btStep"><h2><span class="bt-sub">${esc(st.id)}</span>${md(st.text)}</h2>
        ${st.hint ? `<div class="bt-task">🔍 任務提示：${md(st.hint)}</div>` : ''}
        ${si === 0 || !opened ? goBox : `<a class="bt-link" href="${esc(Q.url)}" target="_blank" rel="noopener">↗ 再打開一次 UpToDate 搜尋結果</a>`}
        <div id="btQa" ${opened ? '' : 'hidden'} style="margin-top:12px">${opts}</div>
      </div>`;
    } else {
      const last = S.q >= QUESTS.length - 1;
      html += `<div class="bt-card"><div class="bt-explain" style="margin-top:0">✅ <b>這關全部答對！</b>${md(Q.explain || '')}</div>
        <button type="button" class="bt-btn orange" id="btNext" style="margin-top:12px">${last ? '完成挑戰 🎉' : '下一關 ▶'}</button></div>`;
    }
    stage.innerHTML = html + '</div></div>';
    startTick();

    const copyBtn = $('#btCopy');
    if (copyBtn) copyBtn.onclick = async () => {
      sfx.click();
      let ok = false;
      try { await navigator.clipboard.writeText(Q.keyword); ok = true; } catch (e) {
        const t = document.createElement('textarea');
        t.value = Q.keyword; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;opacity:0';
        document.body.appendChild(t); t.select();
        try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
        t.remove();
      }
      if (ok) { copyBtn.textContent = '✅ 已複製'; copyBtn.classList.add('ok'); setTimeout(() => { copyBtn.textContent = '📋 複製'; copyBtn.classList.remove('ok'); }, 1800); }
      else { const r = document.createRange(); r.selectNodeContents($('#btKw')); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); toast('請長按關鍵字複製'); }
    };
    const reveal = () => {
      if (S.opened[S.q]) return;
      S.opened[S.q] = true;
      save();
      if ($('#btQa')) $('#btQa').hidden = false;
      $('#btSkip')?.remove();
      setTimeout(() => $('#btQa')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
    };
    $('#btGoUtd')?.addEventListener('click', () => setTimeout(reveal, 400));
    $('#btSkip')?.addEventListener('click', reveal);

    if (si >= steps.length) { $('#btNext').onclick = () => nextLevel(S.q >= QUESTS.length - 1); return; }
    const st = steps[si];
    const right = b64(st.answer);
    stage.querySelectorAll('#btStep button[data-o]').forEach((b) => { b.onclick = () => {
      if (b.dataset.o === right) {
        sfx.win();
        b.classList.add('right');
        stage.querySelectorAll('#btStep button[data-o]').forEach((x) => { x.disabled = true; });
        setTimeout(() => {
          S.sub[S.q] = si + 1;
          save();
          renderHunt();
          setTimeout(() => ($('#btStep') || $('#btNext'))?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
        }, 650);
      } else {
        S.qWrong[S.q]++;
        save();
        sfx.lose();
        b.classList.remove('wrong'); void b.offsetWidth; b.classList.add('wrong');
        toast('再想想！看看任務提示 👀');
      }
    }; });
  }

  render();
}

export function stopBates() { clearInterval(tick); }
