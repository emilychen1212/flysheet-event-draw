/**
 * ===== 答題挑戰（任務卡驗證方式「quest」）=====
 * 題庫是前端的 quests/{questId}.json（答案只做簡單混淆，現場有工作人員 PIN 把關）。
 * 流程：任務卡「開始挑戰」→ /quest/ 作答 → questSubmit 寫入作答紀錄、拿完成碼
 *      → 工作人員在參加者手機輸入 PIN（questVerify）→ 寫入 TaskCompletions → 回活動頁自動解鎖抽獎。
 * 每位參加者、每個任務只有一筆作答紀錄，重送就更新（已確認的不再改）。
 */

var QUEST_PIN_FAILS = 5;            // 同一 Email 5 分鐘內最多錯幾次
var QUEST_PIN_WINDOW = 5 * 60;      // 計算錯誤次數的時間窗
var QUEST_PIN_LOCK = 5 * 60;        // 鎖定時間
var QUEST_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function questTaskOf_(ev, eventTaskId) {
  var task = eventTasksOf_(ev.eventId).filter(function (t) { return t.eventTaskId === eventTaskId; })[0];
  if (!task || task.verifyMethod !== 'quest') throw appError_('找不到這個挑戰任務，請回活動頁重新進入', 'NOT_FOUND');
  return task;
}

function questSubmissionOf_(ev, task, participantId) {
  return where_('QuestSubmissions', function (s) {
    return s.eventId === ev.eventId && s.eventTaskId === task.eventTaskId && s.participantId === participantId;
  })[0] || null;
}

function questCode_() {
  var s = '';
  for (var i = 0; i < 6; i++) s += QUEST_CODE_CHARS.charAt(Math.floor(Math.random() * QUEST_CODE_CHARS.length));
  return s;
}

/** 回前端的作答紀錄（不含任何 PIN 相關資料） */
function questSubmissionOut_(s) {
  if (!s) return null;
  return {
    role: s.role, answers: s.answers || {}, wrongAttempts: s.wrongAttempts, hintsUsed: s.hintsUsed,
    durationSec: s.durationSec, completionCode: s.completionCode, isMaster: s.isMaster,
    completedAt: s.completedAt, verified: !!s.verifiedAt, verifiedAt: s.verifiedAt
  };
}

function questContext_(p) {
  var o = loadOpenEvent_(p.eventCode, true);
  var ev = o.ev;
  if (!hasTasks_(ev)) throw appError_('這個活動沒有體驗任務');
  var person = participantFromToken_(ev, p.pt);
  var task = questTaskOf_(ev, p.eventTaskId);
  return { ev: ev, person: person, task: task };
}

/** 任務頁一進來：任務資訊、登記資料（Email 自動帶入）、之前的作答紀錄 */
function apiPublicQuestState_(p) {
  var c = questContext_(p);
  var done = completionsOf_(c.ev, c.person.participantId).some(function (x) { return x.eventTaskId === c.task.eventTaskId; });
  return {
    event: { eventCode: c.ev.eventCode, title: c.ev.title, clientDisplayName: c.ev.clientDisplayName, isTestMode: c.ev.isTestMode,
      soundDefault: c.ev.soundDefault },
    task: { eventTaskId: c.task.eventTaskId, title: c.task.title, questId: c.task.questId },
    reg: { name: c.person.name, email: c.person.email, identity: c.person.identity },
    submission: questSubmissionOut_(questSubmissionOf_(c.ev, c.task, c.person.participantId)),
    taskDone: done
  };
}

/** 整理前端送來的各題作答統計 */
function cleanQuestAnswers_(raw) {
  var out = {};
  var n = 0;
  Object.keys(raw && typeof raw === 'object' ? raw : {}).slice(0, 10).forEach(function (qid) {
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(qid)) return;
    var a = raw[qid] || {};
    out[qid] = {
      correct: bool_(a.correct), wrong: Math.max(0, Math.min(99, int_(a.wrong, 0))),
      hint: bool_(a.hint), firstTry: bool_(a.firstTry)
    };
    n++;
  });
  if (!n) throw appError_('沒有收到作答紀錄，請重新作答');
  return out;
}

function apiPublicQuestSubmit_(p) {
  var c = questContext_(p);
  var role = str_(p.role, 30);
  if (!/^[a-z_]{1,30}$/.test(role)) throw appError_('請先選擇身分');
  var answers = cleanQuestAnswers_(p.answers);
  var keys = Object.keys(answers);
  if (keys.some(function (k) { return !answers[k].correct; })) throw appError_('還有題目沒有答對，請再查一次');
  var data = {
    role: role, answers: answers,
    wrongAttempts: keys.reduce(function (s, k) { return s + answers[k].wrong; }, 0),
    hintsUsed: keys.filter(function (k) { return answers[k].hint; }).length,
    durationSec: Math.max(0, Math.min(24 * 3600, int_(p.durationSec, 0))),
    isMaster: keys.filter(function (k) { return answers[k].firstTry; }).length >= Math.max(1, Math.min(keys.length, int_(p.masterNeed, 2))),
    completedAt: now_()
  };
  // 遊戲型題庫自己判斷挑戰達人（例如限時內完成＋全部一次答對）；只是徽章，不影響抽獎
  if (p.master !== undefined && p.master !== null) data.isMaster = bool_(p.master);
  return withLock_(function () {
    var old = questSubmissionOf_(c.ev, c.task, c.person.participantId);
    if (old && old.verifiedAt) return questSubmissionOut_(old);   // 已經確認過就不再改
    var saved;
    if (old) {
      saved = update_('QuestSubmissions', old.submissionId, data);
    } else {
      data.eventId = c.ev.eventId;
      data.eventTaskId = c.task.eventTaskId;
      data.questId = c.task.questId;
      data.participantId = c.person.participantId;
      data.email = c.person.email;
      data.completionCode = questCode_();
      data.isTest = c.ev.isTestMode;
      saved = insert_('QuestSubmissions', data);
    }
    return questSubmissionOut_(saved);
  });
}

/** 工作人員在參加者手機輸入 PIN 確認 → 任務完成（同一 Email 5 分鐘內錯 5 次就鎖 5 分鐘） */
function apiPublicQuestVerify_(p) {
  var c = questContext_(p);
  var who = c.person.email || c.person.participantId;
  var lockKey = 'qlock_' + c.task.eventTaskId + '_' + who;
  var failKey = 'qfail_' + c.task.eventTaskId + '_' + who;
  var taskKey = 'pinfailt_' + c.task.eventTaskId;
  if (cache_().get(lockKey)) throw appError_('PIN 錯誤太多次，請 5 分鐘後再試', 'PIN_LOCKED');
  if (Number(cache_().get(taskKey) || 0) >= PIN_TASK_FAILS_PER_MIN) throw appError_('暫時無法確認，請 1 分鐘後再試', 'PIN_LOCKED');
  var sub = questSubmissionOf_(c.ev, c.task, c.person.participantId);
  if (!sub) throw appError_('還沒有完成挑戰，請先作答', 'QUEST_NOT_DONE');

  var pin = String(p.pin || '').trim();
  if (!c.task.pinHash || !/^\d{4,6}$/.test(pin) || hashPin_(pin) !== c.task.pinHash) {
    var fails = Number(cache_().get(failKey) || 0) + 1;
    cache_().put(taskKey, String(Number(cache_().get(taskKey) || 0) + 1), 60);
    if (fails >= QUEST_PIN_FAILS) {
      cache_().put(lockKey, '1', QUEST_PIN_LOCK);
      cacheRemove_(failKey);
      throw appError_('PIN 錯誤太多次，請 5 分鐘後再試', 'PIN_LOCKED');
    }
    cache_().put(failKey, String(fails), QUEST_PIN_WINDOW);
    throw appError_('PIN 錯誤，還可以再試 ' + (QUEST_PIN_FAILS - fails) + ' 次', 'PIN_WRONG');
  }
  cacheRemove_(failKey);

  return withLock_(function () {
    var s = questSubmissionOf_(c.ev, c.task, c.person.participantId);
    if (!s.verifiedAt) s = update_('QuestSubmissions', s.submissionId, { verifiedAt: now_() });
    var already = completionsOf_(c.ev, c.person.participantId).some(function (x) { return x.eventTaskId === c.task.eventTaskId; });
    if (!already) {
      insert_('TaskCompletions', {
        participantId: c.person.participantId, eventId: c.ev.eventId, eventTaskId: c.task.eventTaskId, completedAt: now_(),
        verifyMethod: 'quest', staffUserId: '', isTest: c.ev.isTestMode
      });
    }
    return { submission: questSubmissionOut_(s), progress: taskProgress_(c.ev, c.person.participantId) };
  });
}

/** 報表：答題挑戰統計（不含測試資料） */
function questReport_(ev, people) {
  var tasks = eventTasksOf_(ev.eventId).filter(function (t) { return t.verifyMethod === 'quest'; });
  if (!tasks.length) return null;
  var ids = {};
  people.forEach(function (x) { ids[x.participantId] = 1; });
  return tasks.map(function (t) {
    var subs = where_('QuestSubmissions', function (s) {
      return s.eventId === ev.eventId && s.eventTaskId === t.eventTaskId && !s.isTest && ids[s.participantId];
    });
    var roles = {};
    var qs = {};
    subs.forEach(function (s) {
      roles[s.role] = (roles[s.role] || 0) + 1;
      var a = s.answers || {};
      Object.keys(a).forEach(function (qid) {
        var q = qs[qid] = qs[qid] || { qid: qid, answered: 0, wrong: 0, firstTry: 0, hint: 0 };
        q.answered++;
        q.wrong += Number(a[qid].wrong) || 0;
        if (a[qid].firstTry) q.firstTry++;
        if (a[qid].hint) q.hint++;
      });
    });
    var totalSec = subs.reduce(function (sum, s) { return sum + (Number(s.durationSec) || 0); }, 0);
    return {
      eventTaskId: t.eventTaskId, title: t.title, questId: t.questId,
      completed: subs.length,
      verified: subs.filter(function (s) { return s.verifiedAt; }).length,
      masters: subs.filter(function (s) { return s.isMaster; }).length,
      usedHint: subs.filter(function (s) { return s.hintsUsed > 0; }).length,
      avgSec: subs.length ? Math.round(totalSec / subs.length) : null,
      roles: Object.keys(roles).map(function (r) { return { role: r, count: roles[r] }; }).sort(function (a, b) { return b.count - a.count; }),
      questions: Object.keys(qs).sort().map(function (k) {
        var q = qs[k];
        q.firstTryRate = q.answered ? q.firstTry / q.answered : null;
        return q;
      })
    };
  });
}

/** 報表明細：任務紀錄（含 Email，只有負責人與管理者） */
function questDetail_(ev, byId) {
  var taskTitle = {};
  eventTasksOf_(ev.eventId).forEach(function (t) { taskTitle[t.eventTaskId] = t.title; });
  return where_('QuestSubmissions', function (s) { return s.eventId === ev.eventId && !s.isTest; })
    .sort(function (a, b) { return a.completedAt < b.completedAt ? -1 : 1; })
    .map(function (s) {
      var x = byId[s.participantId] || {};
      return { completedAt: s.completedAt, verifiedAt: s.verifiedAt, taskTitle: taskTitle[s.eventTaskId] || '', questId: s.questId,
        name: x.name || '', email: s.email, organization: x.organization || '', role: s.role, durationSec: s.durationSec,
        wrongAttempts: s.wrongAttempts, hintsUsed: s.hintsUsed, isMaster: s.isMaster, completionCode: s.completionCode };
    });
}
