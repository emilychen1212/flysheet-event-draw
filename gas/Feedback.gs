/**
 * 活動回饋（自助掃碼＋活動有開「抽完獎顯示活動回饋」時）
 * 抽完獎拿到 feedbackToken →「前往活動回饋」→ 問卷：
 *   A. 整體感受（1～5）
 *   B. 每個體驗過的產品：幫助程度（1～5）、之後會使用嗎、想更進一步（複選，選填）
 *      產品清單＝這次活動全部的任務產品（不含推廣產品）；完成過任務的產品預先勾好且必填，其他可自己加勾
 *      沒有任務的活動才改用「推廣產品」當清單
 *   C. 其他產品有興趣了解哪些（複選，選填）
 *   D. 想對我們說的話（選填）
 * 追加填寫：同一人抽第 2 次以後，如果有「新完成任務、還沒評過」的產品，可以再填一次，
 *   只問那些新產品的 B（整體感受、C、D 只在第一次問）；沒有新產品才算「已經填過」。
 * B 的「想更進一步」與 C 的勾選，會用登記資料自動建立潛在客戶（Leads），不用再填一次聯絡方式。
 */
var FEEDBACK_SECONDS = 6 * 60 * 60;
var FEEDBACK_WILL_USE = ['already', 'often', 'sometimes', 'no'];
var FEEDBACK_INTENTS = { notOwned: ['recommend', 'trial', 'info'], owned: ['recommend', 'training', 'info'] };
var FEEDBACK_NOTE = '活動回饋';

function feedbackOn_(ev) {
  return ev.drawMode === 'self' && !!ev.promoEnabled;
}

/** 抽完獎發一張回饋憑證（每次抽獎一張；同一人填過就不能再填） */
function issueFeedbackToken_(ev, participantId, drawId) {
  var t = token_();
  cachePutJson_('fb_' + t, { eventId: ev.eventId, participantId: participantId || '', drawId: drawId }, FEEDBACK_SECONDS);
  return t;
}

/** 中獎後登記：把剛建立的參加者綁到回饋憑證上 */
function bindFeedbackToken_(ev, token, participantId) {
  var s = token ? cacheGetJson_('fb_' + token) : null;
  if (!s || s.eventId !== ev.eventId || s.participantId) return;
  s.participantId = participantId;
  cachePutJson_('fb_' + token, s, FEEDBACK_SECONDS);
}

function feedbackSession_(ev, token) {
  var s = token ? cacheGetJson_('fb_' + String(token)) : null;
  if (!s || s.eventId !== ev.eventId) throw appError_('回饋連結已過期，謝謝您的參與！', 'FEEDBACK_EXPIRED');
  return s;
}

/** 這個人（或這次抽獎）之前填過的回饋 */
function feedbackPrev_(ev, s) {
  return where_('Feedback', function (f) {
    return f.eventId === ev.eventId && (s.participantId ? f.participantId === s.participantId : f.drawId === s.drawId);
  });
}

/** 之前填過、評過分的產品（dbKey → true） */
function ratedProducts_(prev) {
  var rated = {};
  prev.forEach(function (f) { (f.products || []).forEach(function (x) { rated[dbKey_(x.name)] = true; }); });
  return rated;
}

/**
 * 回饋狀態：沒填過 → 第一次；填過但有新完成、還沒評過的產品 → 追加；否則已填過。
 * experienced＝這次要評的（完成過任務、還沒評過）產品
 */
function feedbackStatus_(ev, s) {
  var prev = feedbackPrev_(ev, s);
  var experienced = experiencedProducts_(ev, s.participantId);
  if (!prev.length) return { done: false, followUp: false, experienced: experienced, rated: {} };
  var rated = ratedProducts_(prev);
  var fresh = s.participantId && experienced ? experienced.filter(function (n) { return !rated[dbKey_(n)]; }) : [];
  return { done: !fresh.length, followUp: true, experienced: fresh, rated: rated };
}

/**
 * 活動的產品清單：有任務 → 只列任務的資料庫（依任務順序）；沒有任務 → 推廣產品。
 * 判斷貴單位是否已採購：客戶訂購的資料庫（推廣產品另外看自己勾的「已採購」）。
 */
function feedbackProducts_(ev) {
  var owned = {};
  clientDbsOf_(ev.clientId).forEach(function (x) { owned[dbKey_(x.dbName)] = true; });
  var list = [];
  var seen = {};
  var add = function (name, o) {
    var k = dbKey_(name);
    if (!k || seen[k]) return;
    seen[k] = list.length + 1;
    list.push({ name: name, owned: o === undefined ? !!owned[k] : !!o });
  };
  var tasks = hasTasks_(ev) ? eventTasksOf_(ev.eventId) : [];
  tasks.forEach(function (t) { add(t.dbName); });
  if (tasks.length) return list;
  (ev.promoProducts || []).forEach(function (p) {
    var k = dbKey_(p.name);
    if (seen[k]) { if (p.owned) list[seen[k] - 1].owned = true; return; }
    add(p.name, p.owned || owned[k]);
  });
  return list;
}

/** 參加者完成過任務的產品（問卷預先勾好、必填；沒有任務或沒登記 → null） */
function experiencedProducts_(ev, participantId) {
  if (!participantId || !hasTasks_(ev)) return null;
  var done = {};
  completionsOf_(ev, participantId).forEach(function (c) { done[c.eventTaskId] = 1; });
  var names = [];
  var seen = {};
  eventTasksOf_(ev.eventId).forEach(function (t) {
    if (done[t.eventTaskId] && !seen[dbKey_(t.dbName)]) { seen[dbKey_(t.dbName)] = 1; names.push(t.dbName); }
  });
  return names.length ? names : null;
}

function apiPublicFeedbackState_(p) {
  var ev = findEventByCode_(p.eventCode);
  if (!ev) throw appError_('找不到這個活動', 'NOT_FOUND');
  if (!feedbackOn_(ev)) throw appError_('這個活動沒有開放回饋', 'FEEDBACK_OFF');
  var s = feedbackSession_(ev, p.token);
  var person = s.participantId ? find_('Participants', s.participantId) : null;
  var st = feedbackStatus_(ev, s);
  return {
    eventTitle: ev.title,
    name: person ? person.name : '',
    hasContact: !!(person && (person.email || person.phone)),
    // 追加時只列還沒評過的產品
    products: feedbackProducts_(ev).filter(function (x) { return !st.rated[dbKey_(x.name)]; }),
    experienced: st.experienced,
    followUp: st.followUp,
    submitted: st.done
  };
}

function apiPublicFeedbackSubmit_(p) {
  var ev = findEventByCode_(p.eventCode);
  if (!ev) throw appError_('找不到這個活動', 'NOT_FOUND');
  if (!feedbackOn_(ev)) throw appError_('這個活動沒有開放回饋', 'FEEDBACK_OFF');
  return withLock_(function () {
    var s = feedbackSession_(ev, p.token);
    var st = feedbackStatus_(ev, s);
    if (st.done) throw appError_('您已經填過回饋了，謝謝！', 'FEEDBACK_DONE');
    var overall = st.followUp ? '' : Number(p.overall);
    if (!st.followUp && !(overall >= 1 && overall <= 5 && overall % 1 === 0)) throw appError_('請選擇整體感受');

    var all = feedbackProducts_(ev);
    var byKey = {};
    all.forEach(function (x) { byKey[dbKey_(x.name)] = x; });
    var experienced = st.experienced;
    var seen = {};
    var products = (Array.isArray(p.products) ? p.products : []).slice(0, 30).map(function (x) {
      var g = byKey[dbKey_(x && x.name)];
      if (!g) throw appError_('找不到這個產品：' + str_(x && x.name, 60));
      if (seen[dbKey_(g.name)] || st.rated[dbKey_(g.name)]) return null;
      seen[dbKey_(g.name)] = 1;
      var helpful = Number(x.helpful);
      if (!(helpful >= 1 && helpful <= 5 && helpful % 1 === 0)) throw appError_('請為「' + g.name + '」選擇幫助程度');
      var willUse = oneOf_(x.willUse, FEEDBACK_WILL_USE, '');
      if (!willUse) throw appError_('請選擇之後會不會使用「' + g.name + '」');
      var allowed = g.owned ? FEEDBACK_INTENTS.owned : FEEDBACK_INTENTS.notOwned;
      var intents = (Array.isArray(x.intents) ? x.intents : []).filter(function (i, n, a) {
        return allowed.indexOf(i) >= 0 && a.indexOf(i) === n;
      });
      return { name: g.name, owned: g.owned, helpful: helpful, willUse: willUse, intents: intents };
    }).filter(Boolean);
    if (experienced) {
      var missing = experienced.filter(function (n) { return !seen[dbKey_(n)]; });
      if (missing.length) throw appError_('請為「' + missing[0] + '」填寫回饋');
    }
    if (st.followUp && !products.length) throw appError_('請至少填寫一個產品的回饋');
    var interests = [];
    (st.followUp ? [] : Array.isArray(p.interests) ? p.interests : []).slice(0, 30).forEach(function (n) {
      var g = byKey[dbKey_(n)];
      if (g && !seen[dbKey_(g.name)] && interests.indexOf(g.name) < 0) interests.push(g.name);
    });

    var person = s.participantId ? find_('Participants', s.participantId) : null;
    var row = insert_('Feedback', {
      eventId: ev.eventId, participantId: s.participantId || '', drawId: s.drawId || '',
      overall: overall, products: products, interests: interests, comment: st.followUp ? '' : str_(p.comment, 1000),
      isTest: ev.isTestMode   // 追加填寫：overall 留空
    });

    // 想更進一步／有興趣了解 → 潛在客戶（用登記資料聯絡）
    var leads = 0;
    if (person && (person.email || person.phone)) {
      var lead = function (type, g) {
        insert_('Leads', {
          eventId: ev.eventId, participantId: person.participantId, type: type, productName: g.name, productOwned: g.owned,
          message: '', name: person.name, organization: person.organization, email: person.email, phone: person.phone,
          note: FEEDBACK_NOTE, isTest: ev.isTestMode
        });
        leads++;
      };
      products.forEach(function (x) { x.intents.forEach(function (i) { lead(i, x); }); });
      interests.forEach(function (n) { lead('info', byKey[dbKey_(n)]); });
    }
    return { feedbackId: row.feedbackId, leads: leads };
  });
}

/* ---------- 報表 ---------- */
function feedbackRows_(ev) {
  return where_('Feedback', function (f) { return f.eventId === ev.eventId && !f.isTest; })
    .sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; });
}

function feedbackReport_(ev, base) {
  var rows = feedbackRows_(ev);
  if (!rows.length && !feedbackOn_(ev)) return null;
  var dist = [0, 0, 0, 0, 0];
  var sum = 0;
  var prods = {};
  var order = [];
  var interests = {};
  var firsts = rows.filter(function (f) { return f.overall >= 1; });   // 追加填寫沒有整體感受，不算份數
  rows.forEach(function (f) {
    if (f.overall >= 1) { dist[f.overall - 1]++; sum += f.overall; }
    (f.products || []).forEach(function (x) {
      var k = dbKey_(x.name);
      if (!prods[k]) {
        prods[k] = { name: x.name, owned: x.owned, n: 0, sum: 0, helpful: [0, 0, 0, 0, 0], willUse: {}, intents: {} };
        order.push(k);
      }
      var o = prods[k];
      o.n++;
      o.sum += x.helpful;
      o.helpful[x.helpful - 1]++;
      o.willUse[x.willUse] = (o.willUse[x.willUse] || 0) + 1;
      (x.intents || []).forEach(function (i) { o.intents[i] = (o.intents[i] || 0) + 1; });
    });
    (f.interests || []).forEach(function (n) { interests[n] = (interests[n] || 0) + 1; });
  });
  return {
    responses: firsts.length,
    followUps: rows.length - firsts.length,
    base: base,
    rate: base ? firsts.length / base : null,
    overallAvg: firsts.length ? sum / firsts.length : null,
    overall: dist,
    products: order.map(function (k) {
      var o = prods[k];
      return { name: o.name, owned: o.owned, n: o.n, avgHelpful: o.n ? o.sum / o.n : null, helpful: o.helpful, willUse: o.willUse, intents: o.intents };
    }),
    interests: Object.keys(interests).map(function (n) { return { name: n, count: interests[n] }; })
      .sort(function (a, b) { return b.count - a.count; }),
    comments: rows.filter(function (f) { return f.comment; }).map(function (f) { return { text: f.comment, overall: f.overall, createdAt: f.createdAt }; })
  };
}

function feedbackDetail_(ev, byId) {
  return feedbackRows_(ev).map(function (f) {
    var x = byId[f.participantId] || {};
    return { createdAt: f.createdAt, name: x.name || '', organization: x.organization || '', email: x.email || '',
      overall: f.overall, products: f.products || [], interests: f.interests || [], comment: f.comment || '' };
  });
}
