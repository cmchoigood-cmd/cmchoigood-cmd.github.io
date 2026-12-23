/* 오늘의 설문·이벤트 모아 — app.js
 * 데이터: ./events.json (매일 이 파일만 갱신하면 됨)
 * 저장: 참여 완료 체크 / 빠른 복사 도우미 입력값 → 이 브라우저 localStorage에만 저장
 */
(function () {
  'use strict';

  var STORAGE_KEYS = {
    done: 'eventMoa.done.v1',
    profile: 'eventMoa.profile.v1',
    guideClosed: 'eventMoa.guideClosed.v1',
    hideDone: 'eventMoa.hideDone.v1'
  };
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
    eventType: 'all',
    quick: { nologin: false, today: false, winners100: false },
    region: 'all',
    hideDone: false,
    query: '',
    done: {},
    profile: { name: '', phone: '', region: '', comment: '' }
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
    var haystack = normalize([
      ev.organizer,
      ev.title,
      ev.prize,
      ev.targetBadge,
      ev.targetDetail,
      ev.region,
      catLabel(ev),
      EVENT_TYPE_LABELS[ev.eventType],
      ev.method,
      ev.loginNote,
      ev.notes
    ].join(' '));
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
  function matchesRegion(ev) {
    if (state.region === 'all') return true;
    if (state.region === 'nationwide') return ev.region === '전국';
    return ev.region === '전국' || ev.region === state.region;
  }
  function matchesVisibility(ev) {
    return matchesRegion(ev) && !(state.hideDone && state.done[ev.id]);
  }
  function matchesAll(ev, info) {
    if (info.expired) return false;
    if (!matchesVisibility(ev)) return false;
    if (state.eventType !== 'all' && ev.eventType !== state.eventType) return false;
    return matchesQuick(ev, info, null);
  }

  /* ---------- card renderer ---------- */
  function createCard(ev, info) {
    var card = el('article', 'card');
    var isDone = !!state.done[ev.id];
    if (isDone) card.classList.add('is-done');
    if (info.expired) card.classList.add('is-expired');
    if (info.isToday) card.classList.add('is-today');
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

    if (ev.loginRequired) {
      var loginNeedBadge = el('span', 'badge badge-login need', '🔐 로그인 필요');
      loginNeedBadge.title = ev.loginNote || '로그인이 필요합니다.';
      badges.appendChild(loginNeedBadge);
    } else {
      var semiBadge = el('span', 'badge badge-ease semi', '⚡ 반자동 추천');
      semiBadge.title = '로그인 없이 바로 응모 + 빠른 복사 도우미·PC 북마클릿으로 10초 자동채움';
      badges.appendChild(semiBadge);
      var loginFreeBadge = el('span', 'badge badge-login ok', '로그인 불필요');
      loginFreeBadge.title = ev.loginNote || '로그인 없이 참여할 수 있습니다.';
      badges.appendChild(loginFreeBadge);
    }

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
      if (state.hideDone && doneInput.checked) render();
      else updateResultLine();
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
    var openEvents = state.events.filter(function (ev) { return !deadlineInfo(ev, now).expired; });
    var doneCount = openEvents.filter(function (ev) { return !!state.done[ev.id]; }).length;
    var countBadge = document.getElementById('event-count-badge');
    if (countBadge) countBadge.textContent = '현재 열린 이벤트 ' + openEvents.length + '개';

    var line = document.getElementById('result-line');
    line.textContent = '';
    line.appendChild(document.createTextNode('열린 이벤트 ' + active.length + '개 · '));
    line.appendChild(el('strong', null, '표시 ' + shown.length + '개'));
    if (expiredHidden > 0) line.appendChild(document.createTextNode(' · 마감 ' + expiredHidden + '건 제외'));
    if (doneCount > 0) {
      line.appendChild(document.createTextNode(' '));
      line.appendChild(el('span', 'done-summary', '✓ 참여 완료 ' + doneCount + '건'));
    }

    // eventType chip counts (search + quick)
    var typeCounts = { all: 0, survey: 0, prize: 0 };
    active.forEach(function (ev) {
      var info = deadlineInfo(ev, now);
      if (!matchesVisibility(ev)) return;
      if (!matchesQuick(ev, info, null)) return;
      typeCounts.all++;
      if (typeCounts[ev.eventType] !== undefined) typeCounts[ev.eventType]++;
    });
    setCount('count-type-all', typeCounts.all);
    setCount('count-type-survey', typeCounts.survey);
    setCount('count-type-prize', typeCounts.prize);

    // quick chip counts (search + eventType + other quick chips)
    var quickKeys = ['nologin', 'today', 'winners100'];
    quickKeys.forEach(function (key) {
      var c = 0;
      active.forEach(function (ev) {
        var info = deadlineInfo(ev, now);
        if (!matchesVisibility(ev)) return;
        if (state.eventType !== 'all' && ev.eventType !== state.eventType) return;
        if (!matchesQuick(ev, info, key)) return;
        if (!quickConditionMet(ev, info, key)) return;
        c++;
      });
      setCount('count-quick-' + key, c);
    });

    // chip selected states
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
    var hideDoneToggle = document.getElementById('hide-done-toggle');
    if (hideDoneToggle) {
      hideDoneToggle.classList.toggle('is-on', state.hideDone);
      hideDoneToggle.setAttribute('aria-pressed', state.hideDone ? 'true' : 'false');
    }
    setCount('count-hide-done', doneCount);
    var regionSelect = document.getElementById('region-filter');
    if (regionSelect) regionSelect.classList.toggle('is-filtered', state.region !== 'all');
    var reset = document.getElementById('filter-reset');
    if (reset) reset.hidden = !(anyQuick || state.region !== 'all' || state.hideDone);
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

  /* ---------- PC bookmarklet generator ---------- */
  function bookmarkletMissing() {
    var missing = [];
    if (!(state.profile.name || '').trim()) missing.push('이름');
    if (!(state.profile.phone || '').trim()) missing.push('연락처');
    if (!(state.profile.comment || '').trim()) missing.push('한줄 소감');
    return missing;
  }

  function buildBookmarklet(profile) {
    var data = {
      name: (profile.name || '').trim(),
      phone: (profile.phone || '').trim(),
      region: (profile.region || '').trim(),
      comment: (profile.comment || '').trim()
    };
    // 값은 JSON 문자열로만 삽입해 코드 주입을 막습니다.
    var json = JSON.stringify(data)
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');

    var src = '(function(){' +
      'try{' +
      'var d=' + json + ';' +
      'var R=[[' + '"name",/name|성명|이름/i],' +
      '["phone",/tel|phone|연락처|휴대폰|휴대전화|mobile/i],' +
      '["region",/주소|거주|지역|address|region/i],' +
      '["comment",/소감|의견|기타|memo|comment|한마디|건의|바라는/i]];' +
      'function txt(el){' +
      'var t="";' +
      'if(el.labels&&el.labels.length){for(var i=0;i<el.labels.length;i++)t+=" "+(el.labels[i].textContent||"");}' +
      'if(el.getAttribute){var ab=el.getAttribute("aria-label");if(ab)t+=" "+ab;var al=el.getAttribute("aria-labelledby");if(al){al.split(/\\s+/).forEach(function(id){var n=document.getElementById(id);if(n)t+=" "+(n.textContent||"");});}}' +
      'if(!t&&el.id){var l=document.querySelector(\'label[for="\'+el.id+\'"]\');if(l)t+=" "+(l.textContent||"");}' +
      'if(!t&&el.closest){var w=el.closest("label");if(w)t+=" "+(w.textContent||"");}' +
      'return t;}' +
      'var n=0;' +
      '[].slice.call(document.querySelectorAll("input,textarea")).forEach(function(el){' +
      'var ty=(el.type||"").toLowerCase();' +
      'if(ty==="hidden"||ty==="checkbox"||ty==="radio"||ty==="file"||ty==="submit"||ty==="button"||ty==="email"||ty==="password"||ty==="url"||ty==="search"||ty==="number"||ty==="date"||ty==="month"||ty==="week"||ty==="time"||ty==="datetime-local"||el.disabled||el.readOnly)return;' +
      'if((el.value||"").trim())return;' +
      'var s=((el.name||"")+" "+(el.id||"")+" "+(el.placeholder||"")+" "+txt(el)).toLowerCase();' +
      'if(/이메일|email|e-mail|메일/i.test(s))return;' +
      'var k="";' +
      'for(var i=0;i<R.length;i++){if(R[i][1].test(s)){k=R[i][0];break;}}' +
      'if(!k||!d[k])return;' +
      'var proto=el.tagName==="TEXTAREA"?window.HTMLTextAreaElement.prototype:window.HTMLInputElement.prototype;' +
      'var desc=Object.getOwnPropertyDescriptor(proto,"value");' +
      'if(desc&&desc.set){desc.set.call(el,d[k]);}else{el.value=d[k];}' +
      'el.dispatchEvent(new Event("input",{bubbles:true}));' +
      'el.dispatchEvent(new Event("change",{bubbles:true}));' +
      'n++;' +
      '});' +
      'alert(n?"설문 자동채움: "+n+"개 칸을 채웠어요. 내용을 확인하고 제출해 주세요.":"입력할 빈 칸을 찾지 못했어요. (이미 입력됐거나 필드 이름이 달라요)");' +
      '}catch(e){alert("자동채움 오류: "+e.message);}' +
      '})();';
    return 'javascript:' + encodeURIComponent(src);
  }

  function updateBookmarklet() {
    var status = document.getElementById('bm-status');
    var codeBox = document.getElementById('bm-code');
    if (!status || !codeBox) return false;
    var missing = bookmarkletMissing();
    if (missing.length) {
      codeBox.value = '';
      status.textContent = '북마클릿을 만들려면 ' + missing.join('·') + ' 입력이 필요해요.';
      status.className = 'bm-status is-warn';
      return false;
    }
    codeBox.value = buildBookmarklet(state.profile);
    status.textContent = '✅ 북마클릿 준비 완료 — 아래 코드를 복사해 PC 크롬 북마크의 URL 칸에 붙여넣으세요.';
    status.className = 'bm-status is-ready';
    return true;
  }

  var bmSavedTimer = null;
  function flashBmSaved(text) {
    var node = document.getElementById('bm-saved');
    if (!node) return;
    node.textContent = text;
    if (bmSavedTimer) clearTimeout(bmSavedTimer);
    bmSavedTimer = setTimeout(function () { node.textContent = ''; }, 2400);
  }

  function initQuickCopy() {
    var fields = [
      { id: 'qc-name', key: 'name' },
      { id: 'qc-phone', key: 'phone' },
      { id: 'qc-region', key: 'region' },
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
        if (f.key === 'comment') {
          document.querySelectorAll('.preset-btn.is-active').forEach(function (b) { b.classList.remove('is-active'); });
        }
        updateBookmarklet();
      });
    });

    document.querySelectorAll('.copy-btn[data-copy-target]').forEach(function (btn) {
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

    // 한줄 소감 프리셋 칩 — 1클릭으로 소감 칸 채우기
    var presetBtns = document.querySelectorAll('.preset-btn[data-preset]');
    presetBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var text = btn.getAttribute('data-preset') || '';
        var input = document.getElementById('qc-comment');
        input.value = text;
        state.profile.comment = text;
        persistProfile();
        presetBtns.forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        flashSaved('소감 프리셋을 넣었어요 ✓');
        updateBookmarklet();
      });
    });

    // PC 북마클릿 코드 복사
    var bmCopyBtn = document.getElementById('bm-copy-btn');
    if (bmCopyBtn) {
      bmCopyBtn.addEventListener('click', function () {
        var ready = updateBookmarklet();
        if (!ready) {
          var missing = bookmarkletMissing();
          flashBmSaved(missing.join('·') + ' 입력이 필요해요');
          var firstId = missing[0] === '이름' ? 'qc-name' : (missing[0] === '연락처' ? 'qc-phone' : 'qc-comment');
          var firstInput = document.getElementById(firstId);
          if (firstInput) firstInput.focus();
          return;
        }
        var code = document.getElementById('bm-code').value;
        copyText(code).then(function () {
          var old = bmCopyBtn.textContent;
          bmCopyBtn.textContent = '복사됨 ✓';
          bmCopyBtn.classList.add('copied');
          flashBmSaved('북마클릿 코드를 복사했어요 — 크롬 북마크 URL에 붙여넣기');
          setTimeout(function () {
            bmCopyBtn.textContent = old;
            bmCopyBtn.classList.remove('copied');
          }, 1600);
        });
      });
    }

    updateBookmarklet();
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
    var regionSelect = document.getElementById('region-filter');
    if (regionSelect) {
      regionSelect.addEventListener('change', function () {
        state.region = regionSelect.value || 'all';
        render();
      });
    }
    var hideDoneToggle = document.getElementById('hide-done-toggle');
    if (hideDoneToggle) {
      hideDoneToggle.addEventListener('click', function () {
        state.hideDone = !state.hideDone;
        writeString(STORAGE_KEYS.hideDone, state.hideDone ? '1' : '0');
        render();
      });
    }
    var reset = document.getElementById('filter-reset');
    if (reset) {
      reset.addEventListener('click', function () {
        state.quick = { nologin: false, today: false, winners100: false };
        state.region = 'all';
        state.hideDone = false;
        writeString(STORAGE_KEYS.hideDone, '0');
        if (regionSelect) regionSelect.value = 'all';
        render();
      });
    }
    var emptyReset = document.getElementById('empty-reset');
    if (emptyReset) {
      emptyReset.addEventListener('click', function () {
        state.query = '';
        state.eventType = 'all';
        state.quick = { nologin: false, today: false, winners100: false };
        state.region = 'all';
        state.hideDone = false;
        writeString(STORAGE_KEYS.hideDone, '0');
        var search = document.getElementById('search');
        if (search) search.value = '';
        if (regionSelect) regionSelect.value = 'all';
        render();
      });
    }
  }

  function initRegionOptions() {
    var select = document.getElementById('region-filter');
    if (!select) return;
    var regions = [];
    state.events.forEach(function (ev) {
      if (ev.region && ev.region !== '전국' && regions.indexOf(ev.region) === -1) regions.push(ev.region);
    });
    regions.sort(function (a, b) { return a.localeCompare(b, 'ko'); });
    select.textContent = '';
    var allOption = document.createElement('option');
    allOption.value = 'all';
    allOption.textContent = '전체 지역';
    select.appendChild(allOption);
    var nationwideOption = document.createElement('option');
    nationwideOption.value = 'nationwide';
    nationwideOption.textContent = '전국만';
    select.appendChild(nationwideOption);
    regions.forEach(function (region) {
      var option = document.createElement('option');
      option.value = region;
      option.textContent = '전국 + ' + region;
      select.appendChild(option);
    });
    if (state.region !== 'all' && state.region !== 'nationwide' && regions.indexOf(state.region) === -1) {
      state.region = 'all';
    }
    select.value = state.region;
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
    state.profile = readJSON(STORAGE_KEYS.profile, { name: '', phone: '', region: '', comment: '' });
    state.profile.name = state.profile.name || '';
    state.profile.phone = state.profile.phone || '';
    state.profile.region = state.profile.region || '';
    state.profile.comment = state.profile.comment || '';
    state.hideDone = readString(STORAGE_KEYS.hideDone) === '1';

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
        initRegionOptions();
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
