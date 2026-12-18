/* 오늘의 설문·이벤트 모아 — app.js
 * 데이터: ./events.json (매일 이 파일만 갱신하면 됨)
 * 저장: 참여 완료 체크 / 빠른 복사 도우미 입력값 → 이 브라우저 localStorage에만 저장
 */
(function () {
  'use strict';

  var STORAGE_KEYS = {
    done: 'eventMoa.done.v1',
    profile: 'eventMoa.profile.v1',
    guideClosed: 'eventMoa.guideClosed.v1'
  };
  var PRESET_COMMENT = '유익한 설문 감사합니다. 앞으로도 좋은 정책 부탁드립니다.';
  var KST_OFFSET_MS = 9 * 60 * 60 * 1000;
  var CATEGORY_LABELS = {
    public: '공공·지자체',
    corporate: '기업·브랜드',
    research: '대학·연구'
  };
  var EVENT_TYPE_LABELS = {
    survey: '설문',
    prize: '경품·퀴즈'
  };

  var state = {
    events: [],
    updatedAt: '',
    baseDate: '',
    category: 'all',
    eventType: 'all',
    quick: { nologin: false, today: false, winners100: false },
    query: '',
    done: {},
    profile: { name: '', phone: '', comment: '' }
  };

  /* ---------- storage helpers ---------- */
  function readJSON(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function writeJSON(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 저장 불가 환경 무시 */ }
  }
  function readString(key) {
    try { return window.localStorage.getItem(key) || ''; } catch (e) { return ''; }
  }
  function writeString(key, value) {
    try { window.localStorage.setItem(key, value); } catch (e) { /* 무시 */ }
  }

  /* ---------- date helpers (Asia/Seoul 기준) ---------- */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function kstParts(date) {
    var t = new Date(date.getTime() + KST_OFFSET_MS);
    return {
      y: t.getUTCFullYear(),
      m: t.getUTCMonth() + 1,
      d: t.getUTCDate(),
      hh: t.getUTCHours(),
      mm: t.getUTCMinutes()
    };
  }
  function kstDayNumber(date) {
    var t = new Date(date.getTime() + KST_OFFSET_MS);
    return Math.floor(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()) / 86400000);
  }
  function formatUpdatedLabel(iso, baseDate) {
    if (!iso) return '기준일 정보 없음';
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '기준일 정보 없음';
    var p = kstParts(date);
    var base = baseDate || (p.y + '.' + pad2(p.m) + '.' + pad2(p.d));
    if (baseDate && /^\d{4}-\d{2}-\d{2}$/.test(baseDate)) {
      base = baseDate.replace(/-/g, '.');
    }
    return '기준일 ' + base + ' · 마지막 업데이트 ' + pad2(p.hh) + ':' + pad2(p.mm);
  }
  function formatAnnounce(iso) {
    if (!iso) return '';
    var date = new Date(iso + 'T00:00:00+09:00');
    if (isNaN(date.getTime())) return '';
    var p = kstParts(date);
    var week = ['일', '월', '화', '수', '목', '금', '토'][new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()];
    return p.y + '.' + p.m + '.' + p.d + '(' + week + ')';
  }
  function deadlineInfo(ev, now) {
    var dl = new Date(ev.deadline);
    if (isNaN(dl.getTime())) return { expired: false, isToday: false, dday: 99, text: '일정 확인', cls: 'dday' };
    if (now.getTime() >= dl.getTime()) {
      return { expired: true, isToday: false, dday: -1, text: '마감', cls: 'expired' };
    }
    var dday = kstDayNumber(dl) - kstDayNumber(now);
    if (dday <= 0) return { expired: false, isToday: true, dday: 0, text: '오늘 마감', cls: 'today' };
    return { expired: false, isToday: false, dday: dday, text: 'D-' + dday, cls: 'dday' };
  }

  /* ---------- dom helpers ---------- */
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  /* ---------- filtering ---------- */
  function normalize(str) {
    return (str || '').toString().toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function matchesQuery(ev, query) {
    if (!query) return true;
    var haystack = normalize([ev.organizer, ev.title, ev.prize, ev.targetBadge].join(' '));
    var terms = query.split(' ').filter(Boolean);
    return terms.every(function (term) { return haystack.indexOf(term) !== -1; });
  }
  function quickConditionMet(ev, info, key) {
    if (key === 'nologin') return !ev.loginRequired;
    if (key === 'today') return info.isToday;
    if (key === 'winners100') return Number(ev.winners) >= 100;
    return true;
  }
  function matchesQuick(ev, info, skipKey) {
    var keys = ['nologin', 'today', 'winners100'];
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      if (state.quick[key] && key !== skipKey && !quickConditionMet(ev, info, key)) return false;
    }
    return true;
  }
  function matchesAll(ev, info) {
    if (info.expired) return false;
    if (state.category !== 'all' && ev.category !== state.category) return false;
    if (state.eventType !== 'all' && ev.eventType !== state.eventType) return false;
    return matchesQuick(ev, info, null);
  }

  /* ---------- card renderer ---------- */
  function createCard(ev, info) {
    var card = el('article', 'card');
    var isDone = !!state.done[ev.id];
    if (isDone) card.classList.add('is-done');
    if (info.expired) card.classList.add('is-expired');
    card.dataset.id = ev.id;
    card.dataset.category = ev.category || 'public';
    card.dataset.eventType = ev.eventType || 'survey';
    card.dataset.loginRequired = ev.loginRequired ? 'true' : 'false';
    card.dataset.winners = String(ev.winners || 0);
    card.dataset.deadlineState = info.isToday ? 'today' : (info.expired ? 'expired' : 'dday');

    // top badges + done toggle
    var top = el('div', 'card-top');
    var badges = el('div', 'badges');

    var typeKey = EVENT_TYPE_LABELS[ev.eventType] ? ev.eventType : 'survey';
    var typeBadge = el('span', 'badge badge-type ' + typeKey, EVENT_TYPE_LABELS[typeKey]);
    typeBadge.title = '이벤트 형태 · ' + EVENT_TYPE_LABELS[typeKey] + (catLabel(ev) ? ' / 주최 ' + catLabel(ev) : '');
    badges.appendChild(typeBadge);

    var loginBadge = el('span', 'badge badge-login ' + (ev.loginRequired ? 'need' : 'ok'),
      ev.loginRequired ? '로그인 필요' : '로그인 불필요');
    loginBadge.title = ev.loginNote || (ev.loginRequired ? '로그인이 필요합니다.' : '로그인 없이 참여할 수 있습니다.');
    badges.appendChild(loginBadge);

    var dBadge = el('span', 'badge badge-deadline ' + info.cls, info.text);
    dBadge.title = ev.deadlineNote ? ('마감 ' + ev.deadlineNote) : info.text;
    badges.appendChild(dBadge);

    if (ev.targetBadge) {
      var tBadge = el('span', 'badge badge-target', ev.targetBadge);
      tBadge.title = ev.targetDetail || ev.targetBadge;
      badges.appendChild(tBadge);
    }
    top.appendChild(badges);

    var doneLabel = el('label', 'done-toggle');
    doneLabel.title = '참여 완료로 표시 (이 브라우저에만 저장됩니다)';
    var doneInput = document.createElement('input');
    doneInput.type = 'checkbox';
    doneInput.className = 'done-check';
    doneInput.checked = isDone;
    doneInput.setAttribute('aria-label', ev.title + ' 참여 완료 표시');
    doneInput.addEventListener('change', function () {
      if (doneInput.checked) state.done[ev.id] = true;
      else delete state.done[ev.id];
      writeJSON(STORAGE_KEYS.done, state.done);
      card.classList.toggle('is-done', doneInput.checked);
      updateResultLine();
    });
    doneLabel.appendChild(doneInput);
    doneLabel.appendChild(document.createTextNode(' 참여 완료'));
    top.appendChild(doneLabel);
    card.appendChild(top);

    // title + organizer
    card.appendChild(el('h2', 'card-title', ev.title));
    var orgLine = '🏛️ ' + ev.organizer;
    var catText = catLabel(ev);
    if (catText) orgLine += ' · ' + catText;
    card.appendChild(el('p', 'organizer', orgLine));

    // facts
    var facts = el('dl', 'facts');

    function addFact(icon, label, valueNode) {
      var wrap = el('div', 'fact');
      wrap.appendChild(el('dt', null, icon + ' ' + label));
      var dd = el('dd');
      dd.appendChild(valueNode);
      wrap.appendChild(dd);
      facts.appendChild(wrap);
    }

    var prizeLine = el('span', 'prize-line');
    prizeLine.appendChild(document.createTextNode(ev.prize));
    if (ev.winnerNote || ev.winners) {
      prizeLine.appendChild(el('span', 'winner-pill', ev.winnerNote || (ev.winners + '명 추첨')));
    }
    addFact('🎁', '경품', prizeLine);

    var timeWrap = el('span');
    timeWrap.appendChild(document.createTextNode('약 ' + ev.estimatedMinutes + '분'));
    if (ev.method) timeWrap.appendChild(el('span', 'fact-sub', ev.method));
    addFact('⏱️', '예상 시간', timeWrap);

    var targetWrap = el('span');
    targetWrap.appendChild(document.createTextNode(ev.targetDetail || ev.targetBadge || '누구나'));
    if (ev.region && ev.region !== '전국') targetWrap.appendChild(el('span', 'fact-sub', '지역 · ' + ev.region));
    addFact('🎯', '참여 대상', targetWrap);

    var deadlineWrap = el('span');
    deadlineWrap.appendChild(document.createTextNode(ev.deadlineNote || info.text));
    var subBits = [];
    if (ev.loginNote) subBits.push(ev.loginNote);
    var announce = formatAnnounce(ev.announceDate);
    if (announce) subBits.push('당첨 발표 ' + announce);
    if (subBits.length) deadlineWrap.appendChild(el('span', 'fact-sub', subBits.join(' · ')));
    addFact('📅', '마감', deadlineWrap);

    card.appendChild(facts);

    if (ev.notes) {
      card.appendChild(el('p', 'card-note', '💡 ' + ev.notes));
    }

    card.appendChild(el('span', 'done-stamp', '✓ 참여 완료'));

    // actions
    var actions = el('div', 'card-actions');
    var apply = document.createElement('a');
    apply.className = 'apply-btn';
    apply.href = ev.url;
    apply.target = '_blank';
    apply.rel = 'noopener noreferrer';
    apply.textContent = '응모하러 가기 →';
    apply.setAttribute('aria-label', '응모하러 가기 — ' + ev.title + ' (새 창에서 열림)');
    if (ev.urlLabel) apply.title = ev.urlLabel;
    actions.appendChild(apply);

    if (ev.sourceUrl) {
      var src = document.createElement('a');
      src.className = 'source-link';
      src.href = ev.sourceUrl;
      src.target = '_blank';
      src.rel = 'noopener noreferrer';
      src.textContent = ev.sourceLabel || '공고 원문';
      actions.appendChild(src);
    }
    card.appendChild(actions);

    return card;
  }

  function catLabel(ev) {
    return CATEGORY_LABELS[ev.category] || '';
  }

  /* ---------- result line + chip counts ---------- */
  function setCount(id, value) {
    var node = document.getElementById(id);
    if (node) node.textContent = value;
  }
  function updateResultLine() {
    var now = new Date();
    var searchMatched = state.events.filter(function (ev) { return matchesQuery(ev, state.query); });
    var active = searchMatched.filter(function (ev) { return !deadlineInfo(ev, now).expired; });
    var shown = active.filter(function (ev) { return matchesAll(ev, deadlineInfo(ev, now)); });
    var expiredHidden = searchMatched.length - active.length;
    var doneCount = Object.keys(state.done).filter(function (k) { return state.done[k]; }).length;

    var line = document.getElementById('result-line');
    line.textContent = '';
    line.appendChild(document.createTextNode('열린 이벤트 ' + active.length + '개 · '));
    line.appendChild(el('strong', null, '표시 ' + shown.length + '개'));
    if (expiredHidden > 0) line.appendChild(document.createTextNode(' · 마감 ' + expiredHidden + '건 제외'));
    if (doneCount > 0) {
      line.appendChild(document.createTextNode(' '));
      line.appendChild(el('span', 'done-summary', '✓ 참여 완료 ' + doneCount + '건'));
    }

    // category chip counts (search + eventType + quick)
    var catCounts = { all: 0, public: 0, corporate: 0, research: 0 };
    active.forEach(function (ev) {
      var info = deadlineInfo(ev, now);
      if (state.eventType !== 'all' && ev.eventType !== state.eventType) return;
      if (!matchesQuick(ev, info, null)) return;
      catCounts.all++;
      if (catCounts[ev.category] !== undefined) catCounts[ev.category]++;
    });
    setCount('count-cat-all', catCounts.all);
    setCount('count-cat-public', catCounts.public);
    setCount('count-cat-corporate', catCounts.corporate);
    setCount('count-cat-research', catCounts.research);

    // eventType chip counts (search + category + quick)
    var typeCounts = { all: 0, survey: 0, prize: 0 };
    active.forEach(function (ev) {
      var info = deadlineInfo(ev, now);
      if (state.category !== 'all' && ev.category !== state.category) return;
      if (!matchesQuick(ev, info, null)) return;
      typeCounts.all++;
      if (typeCounts[ev.eventType] !== undefined) typeCounts[ev.eventType]++;
    });
    setCount('count-type-all', typeCounts.all);
    setCount('count-type-survey', typeCounts.survey);
    setCount('count-type-prize', typeCounts.prize);

    // quick chip counts (search + category + eventType + other quick chips)
    var quickKeys = ['nologin', 'today', 'winners100'];
    quickKeys.forEach(function (key) {
      var c = 0;
      active.forEach(function (ev) {
        var info = deadlineInfo(ev, now);
        if (state.category !== 'all' && ev.category !== state.category) return;
        if (state.eventType !== 'all' && ev.eventType !== state.eventType) return;
        if (!matchesQuick(ev, info, key)) return;
        if (!quickConditionMet(ev, info, key)) return;
        c++;
      });
      setCount('count-quick-' + key, c);
    });

    // chip selected states
    document.querySelectorAll('#filter-category .chip').forEach(function (chip) {
      var activeChip = chip.getAttribute('data-category') === state.category;
      chip.classList.toggle('is-active', activeChip);
      chip.setAttribute('aria-pressed', activeChip ? 'true' : 'false');
    });
    document.querySelectorAll('#filter-eventtype .chip').forEach(function (chip) {
      var activeChip = chip.getAttribute('data-eventtype') === state.eventType;
      chip.classList.toggle('is-active', activeChip);
      chip.setAttribute('aria-pressed', activeChip ? 'true' : 'false');
    });
    var anyQuick = false;
    document.querySelectorAll('#filter-quick .chip-toggle').forEach(function (chip) {
      var key = chip.getAttribute('data-quick');
      var on = !!state.quick[key];
      if (on) anyQuick = true;
      chip.classList.toggle('is-on', on);
      chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var reset = document.getElementById('filter-reset');
    if (reset) reset.hidden = !anyQuick;
  }

  /* ---------- render ---------- */
  function render() {
    var now = new Date();
    var list = document.getElementById('event-list');
    var empty = document.getElementById('empty-state');
    list.textContent = '';

    var matched = state.events
      .filter(function (ev) { return matchesQuery(ev, state.query); })
      .map(function (ev) { return { ev: ev, info: deadlineInfo(ev, now) }; })
      .filter(function (item) { return matchesAll(item.ev, item.info); })
      .sort(function (a, b) {
        var ta = new Date(a.ev.deadline).getTime();
        var tb = new Date(b.ev.deadline).getTime();
        if (ta !== tb) return ta - tb;
        return (Number(b.ev.winners) || 0) - (Number(a.ev.winners) || 0);
      });

    var frag = document.createDocumentFragment();
    matched.forEach(function (item) { frag.appendChild(createCard(item.ev, item.info)); });
    list.appendChild(frag);

    empty.hidden = matched.length > 0;
    updateResultLine();
  }

  /* ---------- quick copy helper ---------- */
  var savedTimer = null;
  function flashSaved(text) {
    var saved = document.getElementById('qc-saved');
    saved.textContent = text;
    if (savedTimer) clearTimeout(savedTimer);
    savedTimer = setTimeout(function () { saved.textContent = ''; }, 2200);
  }
  function persistProfile() {
    writeJSON(STORAGE_KEYS.profile, state.profile);
  }
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* 무시 */ }
    document.body.removeChild(ta);
  }

  function initQuickCopy() {
    var fields = [
      { id: 'qc-name', key: 'name' },
      { id: 'qc-phone', key: 'phone' },
      { id: 'qc-comment', key: 'comment' }
    ];

    fields.forEach(function (f) {
      var input = document.getElementById(f.id);
      var savedVal = state.profile[f.key] || '';
      if (savedVal) input.value = savedVal;
      input.addEventListener('input', function () {
        state.profile[f.key] = input.value;
        persistProfile();
        flashSaved('저장됨 ✓');
      });
    });

    document.querySelectorAll('.copy-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var targetId = btn.getAttribute('data-copy-target');
        var input = document.getElementById(targetId);
        var value = (input.value || '').trim();
        if (!value) {
          input.focus();
          flashSaved('내용을 먼저 입력해 주세요');
          return;
        }
        copyText(value).then(function () {
          var old = btn.textContent;
          btn.textContent = '복사됨 ✓';
          btn.classList.add('copied');
          flashSaved('복사됐어요! 설문 칸에 붙여넣기(Ctrl+V / 길게 눌러 붙여넣기)');
          setTimeout(function () {
            btn.textContent = old;
            btn.classList.remove('copied');
          }, 1500);
        });
      });
    });

    document.getElementById('qc-preset').addEventListener('click', function () {
      var input = document.getElementById('qc-comment');
      input.value = PRESET_COMMENT;
      state.profile.comment = PRESET_COMMENT;
      persistProfile();
      input.focus();
      flashSaved('소감 예시를 넣었어요 ✓');
    });
  }

  /* ---------- guide banner ---------- */
  function initGuideBanner() {
    var banner = document.getElementById('guide-banner');
    if (readString(STORAGE_KEYS.guideClosed) === '1') banner.hidden = true;
    document.getElementById('guide-close').addEventListener('click', function () {
      banner.hidden = true;
      writeString(STORAGE_KEYS.guideClosed, '1');
    });
  }

  /* ---------- controls ---------- */
  function initControls() {
    var search = document.getElementById('search');
    search.addEventListener('input', function () {
      state.query = normalize(search.value);
      render();
    });

    document.querySelectorAll('#filter-category .chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        state.category = chip.getAttribute('data-category') || 'all';
        render();
      });
    });
    document.querySelectorAll('#filter-eventtype .chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        state.eventType = chip.getAttribute('data-eventtype') || 'all';
        render();
      });
    });
    document.querySelectorAll('#filter-quick .chip-toggle').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var key = chip.getAttribute('data-quick');
        if (!key) return;
        state.quick[key] = !state.quick[key];
        render();
      });
    });
    var reset = document.getElementById('filter-reset');
    if (reset) {
      reset.addEventListener('click', function () {
        state.quick = { nologin: false, today: false, winners100: false };
        render();
      });
    }
  }

  /* ---------- boot ---------- */
  function showLoadError() {
    var list = document.getElementById('event-list');
    list.textContent = '';
    var box = el('div', 'empty-state');
    box.appendChild(el('span', 'empty-emoji', '⚠️'));
    box.appendChild(el('strong', null, '이벤트 목록을 불러오지 못했어요'));
    box.appendChild(el('span', null, '잠시 후 새로고침해 주세요.'));
    list.appendChild(box);
    document.getElementById('updated-badge').textContent = '기준일 확인 불가';
    document.getElementById('event-count-badge').textContent = '목록을 불러오지 못함';
    document.getElementById('result-line').textContent = '';
  }

  function init() {
    state.done = readJSON(STORAGE_KEYS.done, {});
    state.profile = readJSON(STORAGE_KEYS.profile, { name: '', phone: '', comment: '' });
    state.profile.name = state.profile.name || '';
    state.profile.phone = state.profile.phone || '';
    state.profile.comment = state.profile.comment || '';

    initGuideBanner();
    initQuickCopy();
    initControls();

    fetch('./events.json?ts=' + Date.now(), { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        state.events = Array.isArray(data.events) ? data.events : [];
        state.updatedAt = data.updatedAt || '';
        state.baseDate = data.baseDate || '';
        document.getElementById('updated-badge').textContent = formatUpdatedLabel(state.updatedAt, state.baseDate);
        document.getElementById('event-count-badge').textContent = '현재 열린 이벤트 ' + state.events.length + '개';
        render();
      })
      .catch(function (err) {
        if (window.console && console.error) console.error('events.json load failed:', err);
        showLoadError();
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
