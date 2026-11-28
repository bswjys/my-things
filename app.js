/* 내 물건 · 구매·보증 관리 (v5)
 *  - localStorage 한 곳에만 저장 (실시간 공유 없음)
 *  - 영수증·모델명 사진은 고를 때 자르기(크롭) 모달을 거쳐 canvas 로 900px 이하 JPEG 압축 후 저장
 *  - 보증/렌탈 만료일과 D-day, 산 지 N년 N개월을 자동 계산
 *  - 상단 요약 카드는 접기/펼치기 (접힘 상태는 localStorage 에 기억)
 *  - v1/v2 가 자동으로 담아 두던 기본 예시 3개만 남아 있으면 한 번 자동 정리
 *  - 목록 카드에서 물건을 하나씩 바로 삭제
 *  - 시트를 열면 뒤 배경은 스크롤·가로 흔들림 없이 고정
 */
(() => {
  'use strict';

  const KEY = 'mythings.v1';
  const UI_KEY = 'mythings.ui';
  const MIGRATE_KEY = 'mythings.migrated.v4';
  const VERSION = 5;

  const CATS = [
    { id: 'appliance', label: '대형가전' },
    { id: 'it', label: 'IT/디지털' },
    { id: 'living', label: '생활/주방' },
    { id: 'etc', label: '기타' },
  ];
  const CAT_LABEL = Object.fromEntries(CATS.map((c) => [c.id, c.label]));
  const CAT_EMOJI = { appliance: '🧊', it: '💻', living: '🍳', etc: '📦' };
  // 사진이 없을 때 카드에 쓸 그림 — 품목 이름으로 먼저 찾고, 없으면 카테고리 그림
  const ITEM_EMOJI = [
    ['냉장고', '🧊'], ['김치냉장고', '🧊'], ['와인냉장고', '🍷'],
    ['세탁기', '🧺'], ['건조기', '🧺'], ['의류관리기', '🧺'],
    ['에어컨', '❄️'], ['선풍기', '🌀'], ['제습기', '💧'], ['가습기', '💦'],
    ['공기청정기', '🍃'], ['청소기', '🧹'], ['로봇청소기', '🤖'],
    ['티비', '📺'], ['TV', '📺'], ['프로젝터', '📽️'],
    ['노트북', '💻'], ['맥북', '💻'], ['그램', '💻'], ['데스크톱', '🖥️'], ['PC', '🖥️'], ['모니터', '🖥️'],
    ['아이패드', '📱'], ['태블릿', '📱'], ['휴대폰', '📱'], ['아이폰', '📱'], ['갤럭시', '📱'],
    ['워치', '⌚'], ['이어폰', '🎧'], ['헤드폰', '🎧'], ['스피커', '🔊'], ['카메라', '📷'],
    ['전자레인지', '🍳'], ['오븐', '🍞'], ['에어프라이어', '🍟'], ['밥솥', '🍚'], ['인덕션', '🔥'],
    ['정수기', '💧'], ['커피머신', '☕'], ['믹서기', '🥤'], ['토스터', '🍞'],
    ['프린터', '🖨️'], ['복합기', '🖨️'], ['스캐너', '🖨️'], ['공유기', '📶'],
    ['자전거', '🚲'], ['킥보드', '🛴'], ['가구', '🪑'], ['책상', '🪑'], ['의자', '🪑'],
    ['침대', '🛏️'], ['매트리스', '🛏️'], ['소파', '🛋️'],
  ];
  const itemEmoji = (item) => {
    const name = String(item.name || '').toUpperCase();
    const hit = ITEM_EMOJI.find(([k]) => name.includes(String(k).toUpperCase()));
    return hit ? hit[1] : CAT_EMOJI[item.category];
  };

  const QUICK_ITEMS = [
    { name: '냉장고', cat: 'appliance' },
    { name: '세탁기', cat: 'appliance' },
    { name: 'TV', cat: 'appliance' },
    { name: '에어컨', cat: 'appliance' },
    { name: 'PC', cat: 'it' },
    { name: '노트북', cat: 'it' },
    { name: '휴대폰', cat: 'it' },
    { name: '워치', cat: 'it' },
    { name: '청소기', cat: 'living' },
    { name: '전자레인지', cat: 'living' },
    { name: '공기청정기', cat: 'appliance' },
    { name: '밥솥', cat: 'living' },
  ];

  const DEFAULT_STORES = ['쿠팡', '삼성스토어', 'LG베스트샵', '네이버'];

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  /* ── 날짜·숫자 ───────────────────────── */
  const pad2 = (n) => String(n).padStart(2, '0');
  const isoOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const todayISO = () => isoOf(new Date());

  function parseISO(s) {
    const [y, m, d] = String(s || '').split('-').map(Number);
    return new Date(y || 1970, (m || 1) - 1, d || 1);
  }

  function addMonths(iso, months) {
    const d = parseISO(iso);
    const target = new Date(d.getFullYear(), d.getMonth() + Number(months || 0), 1);
    const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(d.getDate(), last));
    return isoOf(target);
  }

  function daysUntil(iso) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((parseISO(iso) - today) / 86400000);
  }

  function elapsedMonths(iso) {
    const s = parseISO(iso);
    const t = new Date();
    const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    let months = (today.getFullYear() - s.getFullYear()) * 12 + (today.getMonth() - s.getMonth());
    if (today.getDate() < s.getDate()) months -= 1;
    return months;
  }

  function elapsedText(iso, kind) {
    const verb = kind === 'rent' ? '렌탈한 지' : '산 지';
    const months = elapsedMonths(iso);
    if (months < 0) return `${verb} 0일`;
    if (months < 1) {
      const t = new Date();
      const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
      const days = Math.max(0, Math.round((today - parseISO(iso)) / 86400000));
      return `${verb} ${days}일`;
    }
    const y = Math.floor(months / 12);
    const m = months % 12;
    if (y && m) return `${verb} ${y}년 ${m}개월`;
    if (y) return `${verb} ${y}년`;
    return `${verb} ${m}개월`;
  }

  const prettyDate = (iso) => {
    const d = parseISO(iso);
    return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
  };
  const fullDate = (iso) => {
    const d = parseISO(iso);
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
  };

  const digits = (s) => String(s == null ? '' : s).replace(/[^\d]/g, '');
  const toNum = (s) => Number(digits(s) || 0);
  const won = (n) => `${Math.round(Number(n) || 0).toLocaleString('ko-KR')}원`;
  const uid = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

  /* ── 상태 ───────────────────────── */
  const state = {
    items: [],
    cat: 'all',
    kind: 'all',
    q: '',
    detailId: null,
  };
  let form = null;
  let toastTimer = null;
  let confirmResolver = null;
  const ui = { summaryCollapsed: false };

  const els = {};

  function cacheEls() {
    const ids = [
      'sumCount', 'sumBuy', 'sumRent', 'sumRentRow', 'sumCaption', 'sumBrief',
      'summaryCard', 'summaryToggle', 'summaryBody',
      'alertCard', 'alertCount', 'alertList',
      'searchInput', 'searchClear', 'catFilters', 'kindFilters', 'listCount',
      'itemList', 'emptyState', 'emptyTitle', 'emptyDesc',
      'addBtn', 'addWrap', 'addClose', 'addSave', 'addTitle', 'addBody',
      'fDate', 'dateLabel', 'kindSeg', 'priceField', 'fPrice', 'rentField', 'fMonthly',
      'termChips', 'termCustom', 'fTermNum', 'fTermUnit', 'rentCalc',
      'fName', 'quickItems', 'catSeg',
      'warrantySeg', 'warrantyField', 'warrantyChips', 'warrantyCustom',
      'fWarrantyNum', 'fWarrantyUnit', 'warrantyCalc',
      'fStore', 'storeChips', 'photoGrid', 'photoInput', 'fMemo',
      'detailWrap', 'detailName', 'detailClose', 'detailBody', 'detailEdit', 'detailDelete',
      'zoomWrap', 'zoomImg', 'zoomClose',
      'moreBtn', 'moreWrap', 'moreClose', 'moreInfo', 'backupBtn', 'restoreBtn', 'restoreInput',
      'clearAllBtn',
      'confirmWrap', 'confirmTitle', 'confirmDesc', 'confirmOk', 'confirmCancel',
      'toast',
    ];
    ids.forEach((id) => { els[id] = document.getElementById(id); });
  }

  /* ── 저장 ───────────────────────── */
  function normalize(i) {
    const src = i || {};
    return {
      id: src.id || uid(),
      name: String(src.name || '').trim() || '(이름 없음)',
      kind: src.kind === 'rent' ? 'rent' : 'buy',
      category: CAT_LABEL[src.category] ? src.category : 'etc',
      date: /^\d{4}-\d{2}-\d{2}$/.test(src.date || '') ? src.date : todayISO(),
      price: Number(src.price) || 0,
      monthly: Number(src.monthly) || 0,
      months: Number(src.months) || 0,
      warranty: !!src.warranty,
      warrantyMonths: Number(src.warrantyMonths) || 0,
      store: String(src.store || '').trim(),
      memo: String(src.memo || ''),
      photos: Array.isArray(src.photos) ? src.photos.filter((p) => typeof p === 'string' && p).slice(0, 2) : [],
      createdAt: Number(src.createdAt) || Date.now(),
      updatedAt: Number(src.updatedAt) || Date.now(),
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const data = JSON.parse(raw);
        const list = Array.isArray(data) ? data : (data && data.items) || [];
        state.items = list.filter((i) => i && i.name).map(normalize);
      }
    } catch (err) {
      console.warn('저장된 목록을 읽지 못했어요', err);
    }
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ version: VERSION, items: state.items }));
      return true;
    } catch (err) {
      toast('저장 공간이 가득 찼어요. 사진을 줄이거나 백업 후 정리해 주세요.');
      return false;
    }
  }

  /* ── v1/v2 예시 데이터 자동 정리 ─────────────────
   * v2까지 빈 화면의 '예시로 먼저 둘러보기'로 담기던 기본 예시 3개가
   * 그대로 남아 있는 기기는, 사용자가 직접 담거나 고친 물건이 없을 때만
   * 한 번 깔끔히 비워 빈 목록으로 시작한다. (한 번만 — flag 로 기억) */
  const LEGACY_SAMPLES = [
    { name: '냉장고', kind: 'buy', category: 'appliance', price: 1890000, monthly: 0, months: 0, warranty: true, warrantyMonths: 24, store: '삼성스토어', memo: '4도어 · 설치일 3월 5일' },
    { name: '정수기', kind: 'rent', category: 'living', price: 0, monthly: 29900, months: 36, warranty: false, warrantyMonths: 0, store: '코웨이', memo: '36개월 약정 · 방문 관리' },
    { name: '맥북 에어', kind: 'buy', category: 'it', price: 1590000, monthly: 0, months: 0, warranty: true, warrantyMonths: 12, store: '쿠팡', memo: '국내 정품' },
  ];

  // 예시 3개가 손대지 않은 그대로인지 (이름·구분·금액·산 곳·메모·보증·사진까지)
  function isLegacySample(item) {
    if (!item || item.photos.length) return false;
    return LEGACY_SAMPLES.some((s) => (
      item.name === s.name
      && item.kind === s.kind
      && item.category === s.category
      && item.price === s.price
      && item.monthly === s.monthly
      && item.months === s.months
      && item.warranty === s.warranty
      && item.warrantyMonths === s.warrantyMonths
      && item.store === s.store
      && item.memo === s.memo
    ));
  }

  function resetLegacyExamples() {
    let done = false;
    try { done = localStorage.getItem(MIGRATE_KEY) === '1'; } catch (err) { done = false; }
    if (done) return false;

    // 남은 물건이 전부 예시(1~3개)라면 사용자가 직접 담은 물건은 없다
    const onlySamples = state.items.length > 0
      && state.items.length <= LEGACY_SAMPLES.length
      && state.items.every(isLegacySample);

    if (onlySamples) {
      const prev = state.items.slice();
      state.items = [];
      if (!save()) state.items = prev;
    }
    try { localStorage.setItem(MIGRATE_KEY, '1'); } catch (err) { /* 남기지 못해도 앱은 그대로 */ }
    return onlySamples;
  }

  /* ── 화면 설정(접힘) 기억 ───────────────────────── */
  function loadUi() {
    try {
      const raw = localStorage.getItem(UI_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (data && typeof data === 'object') ui.summaryCollapsed = !!data.summaryCollapsed;
    } catch (err) {
      /* 설정을 읽지 못해도 앱은 그대로 연다 */
    }
  }

  function saveUi() {
    try {
      localStorage.setItem(UI_KEY, JSON.stringify({ summaryCollapsed: ui.summaryCollapsed }));
    } catch (err) {
      /* 저장 공간이 꽉 차도 화면은 동작 */
    }
  }

  function applySummaryState() {
    const collapsed = ui.summaryCollapsed;
    els.summaryCard.classList.toggle('is-collapsed', collapsed);
    els.summaryToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    els.summaryBody.hidden = collapsed;
  }

  function toggleSummary() {
    ui.summaryCollapsed = !ui.summaryCollapsed;
    saveUi();
    applySummaryState();
  }

  /* ── 계산 ───────────────────────── */
  function warrantyEnd(item) {
    return item.warranty && item.warrantyMonths > 0 ? addMonths(item.date, item.warrantyMonths) : null;
  }
  function rentEnd(item) {
    return item.kind === 'rent' && item.months > 0 ? addMonths(item.date, item.months) : null;
  }

  function statusFor(item) {
    const out = [];
    const wEnd = warrantyEnd(item);
    if (wEnd) {
      const d = daysUntil(wEnd);
      out.push({
        type: 'warranty',
        end: wEnd,
        days: d,
        cls: d < 0 ? 'off' : (d <= 30 ? 'warn' : 'ok'),
        text: d < 0 ? '무상 A/S 만료됨' : `무상 A/S D-${d}`,
      });
    } else if (item.kind === 'buy') {
      out.push({ type: 'none', end: null, days: null, cls: 'none', text: '보증 없음' });
    }
    const rEnd = rentEnd(item);
    if (rEnd) {
      const d = daysUntil(rEnd);
      out.push({
        type: 'rent',
        end: rEnd,
        days: d,
        cls: d < 0 ? 'off' : (d <= 30 ? 'warn' : 'rent-status'),
        text: d < 0 ? '렌탈 만료됨' : `렌탈 만료 D-${d}`,
      });
    }
    return out;
  }

  function expiringSoon(limit = 30) {
    const out = [];
    state.items.forEach((item) => {
      const wEnd = warrantyEnd(item);
      if (wEnd) {
        const d = daysUntil(wEnd);
        if (d >= 0 && d <= limit) out.push({ item, label: '무상 A/S', end: wEnd, days: d });
      }
      const rEnd = rentEnd(item);
      if (rEnd) {
        const d = daysUntil(rEnd);
        if (d >= 0 && d <= limit) out.push({ item, label: '렌탈 만료', end: rEnd, days: d });
      }
    });
    return out.sort((a, b) => a.days - b.days);
  }

  /* ── 목록 렌더 ───────────────────────── */
  function filtered() {
    const q = state.q.trim().toLowerCase();
    return state.items
      .filter((it) => {
        if (state.cat !== 'all' && it.category !== state.cat) return false;
        if (state.kind !== 'all' && it.kind !== state.kind) return false;
        if (!q) return true;
        return [it.name, it.store, it.memo].join(' ').toLowerCase().includes(q);
      })
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.createdAt - a.createdAt);
  }

  function renderSummary() {
    const buyItems = state.items.filter((i) => i.kind === 'buy');
    const rentItems = state.items.filter((i) => i.kind === 'rent');
    const buyTotal = buyItems.reduce((s, i) => s + i.price, 0);
    const rentTotal = rentItems.reduce((s, i) => s + i.monthly, 0);
    els.sumCount.textContent = String(state.items.length);
    els.sumBrief.textContent = `${state.items.length}개`;
    els.sumBuy.textContent = won(buyTotal);
    els.sumRent.textContent = won(rentTotal);
    els.sumRentRow.hidden = rentItems.length === 0;
    els.sumCaption.textContent = `구매 ${buyItems.length} · 렌탈 ${rentItems.length}`;
  }

  function renderAlerts() {
    const soon = expiringSoon(30);
    els.alertCard.hidden = soon.length === 0;
    els.alertCount.textContent = String(soon.length);
    els.alertList.innerHTML = soon.map((s) => `
      <li>
        <button type="button" data-alert="${esc(s.item.id)}" aria-label="${esc(s.item.name)} ${esc(s.label)} D-${s.days} 상세 보기">
          <strong>${esc(s.item.name)}</strong>
          <span>${esc(s.label)} D-${s.days}</span>
        </button>
      </li>`).join('');
  }

  function renderFilters() {
    $$('#catFilters button').forEach((b) => {
      b.setAttribute('aria-selected', b.dataset.cat === state.cat ? 'true' : 'false');
    });
    $$('#kindFilters button').forEach((b) => {
      b.setAttribute('aria-selected', b.dataset.kind === state.kind ? 'true' : 'false');
    });
  }

  function itemCardHTML(item) {
    const badges = statusFor(item)
      .map((b) => `<span class="badge ${b.cls}">${esc(b.text)}</span>`)
      .join('');
    const thumb = item.photos.length
      ? `<div class="item-thumb has-photo">
           <img src="${item.photos[0]}" alt="${esc(item.name)} 사진">
           ${item.photos.length > 1 ? `<span class="thumb-more">+${item.photos.length - 1}</span>` : ''}
         </div>`
      : `<div class="item-thumb" aria-hidden="true">${itemEmoji(item)}</div>`;

    const money = item.kind === 'rent' ? `월 ${won(item.monthly)}` : won(item.price);
    const meta = `${item.store || CAT_LABEL[item.category]} · ${prettyDate(item.date)}`;
    const since = elapsedText(item.date, item.kind);

    return `<li class="item" data-id="${esc(item.id)}">
      <button type="button" class="item-btn" data-open="${esc(item.id)}" aria-label="${esc(item.name)} 상세 보기">
        ${thumb}
        <div class="item-body">
          <div class="item-badges">
            <span class="badge kind ${item.kind}">${item.kind === 'rent' ? '렌탈' : '구매'}</span>
            ${badges}
          </div>
          <p class="item-name">${esc(item.name)}</p>
          <p class="item-meta">${esc(meta)}</p>
          <p class="item-since">${esc(since)}</p>
          <p class="item-price">${money}${item.kind === 'rent' && item.months ? ` <span class="muted">· ${item.months}개월 약정</span>` : ''}</p>
        </div>
      </button>
      <button type="button" class="item-del" data-del="${esc(item.id)}" aria-label="${esc(item.name)} 삭제" title="삭제">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path d="M4 7h16M10 11v6M14 11v6M6 7l1.1 12.1A2 2 0 0 0 9.1 21h5.8a2 2 0 0 0 2-1.9L18 7M9 7V5.2A1.2 1.2 0 0 1 10.2 4h3.6A1.2 1.2 0 0 1 15 5.2V7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
    </li>`;
  }

  function renderList() {
    const list = filtered();
    els.itemList.innerHTML = list.map(itemCardHTML).join('');

    const label = state.cat !== 'all'
      ? CAT_LABEL[state.cat]
      : (state.q.trim() ? '검색' : (state.kind === 'rent' ? '렌탈' : (state.kind === 'buy' ? '구매' : '전체')));
    els.listCount.textContent = `${label} ${list.length}개`;

    els.searchClear.hidden = !state.q;

    if (list.length === 0) {
      els.emptyState.hidden = false;
      if (state.items.length === 0) {
        els.emptyTitle.textContent = '아직 등록한 물건이 없어요';
        els.emptyDesc.innerHTML = '산 날짜와 보증기간만 적어 두면<br>무상 A/S 끝나는 날을 알아서 세어 드려요.<br><span class="empty-cta">＋ 물건 추가를 눌러 첫 물건을 담아 보세요</span>';
      } else {
        els.emptyTitle.textContent = '조건에 맞는 물건이 없어요';
        els.emptyDesc.innerHTML = '필터를 바꾸거나 검색어를 지워 보세요.';
      }
    } else {
      els.emptyState.hidden = true;
    }
  }

  function render() {
    renderSummary();
    renderAlerts();
    renderFilters();
    renderList();
  }

  /* ── 토스트 ───────────────────────── */
  function hideToast() {
    clearTimeout(toastTimer);
    els.toast.classList.remove('show');
    els.toast.hidden = true;
  }

  function toast(message) {
    els.toast.textContent = message;
    els.toast.hidden = false;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('show');
      setTimeout(() => { els.toast.hidden = true; }, 220);
    }, 2400);
  }

  /* ── 오버레이 ─────────────────────────
   * 시트가 열려 있는 동안 뒤 배경은 position:fixed 로 묶어
   * 스크롤이 따라 움직이거나 화면이 좌우로 흔들리지 않게 한다.
   * 닫힐 때는 열기 전 스크롤 위치로 그대로 돌아간다. */
  let lockedScrollY = null;

  function lockBody() {
    const anyOpen = ['addWrap', 'detailWrap', 'moreWrap', 'confirmWrap'].some((k) => els[k] && !els[k].hidden);
    const isLocked = document.body.classList.contains('modal-open');

    if (anyOpen && !isLocked) {
      lockedScrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
      document.body.style.top = `-${lockedScrollY}px`;
      document.body.classList.add('modal-open', 'locked');
    } else if (!anyOpen && isLocked) {
      document.body.classList.remove('modal-open', 'locked');
      document.body.style.top = '';
      const backY = lockedScrollY || 0;
      lockedScrollY = null;
      window.scrollTo(0, backY);
    }
  }

  function askConfirm({ title, desc, ok = '확인', tone = 'primary' }) {
    els.confirmTitle.textContent = title;
    els.confirmDesc.innerHTML = desc || '';
    els.confirmOk.textContent = ok;
    els.confirmOk.className = `btn ${tone === 'danger' ? 'danger' : 'primary'}`;
    els.confirmWrap.hidden = false;
    lockBody();
    return new Promise((resolve) => { confirmResolver = resolve; });
  }

  function resolveConfirm(value) {
    els.confirmWrap.hidden = true;
    lockBody();
    const fn = confirmResolver;
    confirmResolver = null;
    if (fn) fn(value);
  }

  /* ── 사진 ───────────────────────── */
  function compressImage(file, maxSide = 900, quality = 0.7) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          if (!w || !h) throw new Error('empty image');
          const scale = Math.min(1, maxSide / Math.max(w, h));
          const cw = Math.max(1, Math.round(w * scale));
          const ch = Math.max(1, Math.round(h * scale));
          const cv = document.createElement('canvas');
          cv.width = cw;
          cv.height = ch;
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          URL.revokeObjectURL(url);
          resolve(cv.toDataURL('image/jpeg', quality));
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('이미지를 읽지 못했어요'));
      };
      img.src = url;
    });
  }

  function renderPhotoGrid() {
    if (!form) return;
    const cells = form.photos.map((src, idx) => `
      <div class="photo-cell">
        <button type="button" class="photo" data-photo="${idx}" aria-label="첨부 사진 ${idx + 1} 크게 보기">
          <img src="${src}" alt="첨부 사진 ${idx + 1}">
        </button>
        <button type="button" class="photo-del" data-remove="${idx}" aria-label="첨부 사진 ${idx + 1} 빼기">×</button>
      </div>`).join('');
    const add = form.photos.length < 2
      ? `<button type="button" class="photo-add" id="photoAdd"><span aria-hidden="true">＋</span><small>사진 추가</small></button>`
      : '';
    els.photoGrid.innerHTML = cells + add;
  }

  async function handlePhotoFiles(files) {
    if (!form) return;
    const list = Array.from(files || []);
    if (!list.length) return;
    els.photoInput.value = '';
    const room = 2 - form.photos.length;
    if (room <= 0) {
      toast('사진은 2장까지 붙일 수 있어요');
      return;
    }
    const use = list.slice(0, room);
    if (list.length > room) toast(`사진은 2장까지라 ${room}장만 넣었어요`);

    // 고른 사진마다 자르기 모달을 거친다 (원본 그대로 / 자르기 적용)
    const picked = (window.CropKit && window.CropKit.open)
      ? await window.CropKit.open(use)
      : use;
    if (!form) return;

    let failed = 0;
    for (const file of picked) {
      if (!String(file.type || '').startsWith('image/')) { failed += 1; continue; }
      try {
        const data = await compressImage(file);
        if (form.photos.length < 2) form.photos.push(data);
      } catch (err) {
        failed += 1;
      }
    }
    if (failed) toast('사진을 읽지 못했어요. 다른 사진으로 해 주세요.');
    renderPhotoGrid();
  }

  function openZoom(src) {
    if (!src) return;
    els.zoomImg.src = src;
    els.zoomWrap.hidden = false;
  }

  /* ── 폼 ───────────────────────── */
  function blankForm() {
    return {
      editing: null,
      kind: 'buy',
      cat: 'etc',
      warranty: true,
      warrantyMonths: 12,
      warrantyCustom: false,
      termMonths: 36,
      termCustom: false,
      photos: [],
    };
  }

  function buildStaticChips() {
    els.catSeg.innerHTML = CATS.map((c) => (
      `<button type="button" role="tab" data-cat="${c.id}" aria-selected="false">${c.label}</button>`
    )).join('');
    els.quickItems.innerHTML = QUICK_ITEMS.map((q) => (
      `<button type="button" data-quick="${esc(q.name)}" data-quick-cat="${q.cat}">${esc(q.name)}</button>`
    )).join('');
  }

  function renderStoreChips() {
    const recent = state.items
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((i) => i.store)
      .filter(Boolean);
    const uniq = [];
    recent.concat(DEFAULT_STORES).forEach((s) => {
      if (!uniq.includes(s) && uniq.length < 5) uniq.push(s);
    });
    els.storeChips.innerHTML = uniq.map((s) => (
      `<button type="button" data-store="${esc(s)}">${esc(s)}</button>`
    )).join('');
  }

  function openForm(id = null) {
    hideToast();
    const item = id ? state.items.find((i) => i.id === id) : null;
    if (!els.detailWrap.hidden) closeDetail();

    form = blankForm();
    if (item) {
      form.editing = item.id;
      form.kind = item.kind;
      form.cat = item.category;
      form.warranty = item.warranty;
      form.warrantyMonths = item.warrantyMonths || 12;
      form.warrantyCustom = ![12, 24, 36].includes(form.warrantyMonths);
      form.termMonths = item.months || 36;
      form.termCustom = ![12, 24, 36, 60].includes(form.termMonths);
      form.photos = item.photos.slice(0, 2);
    }

    els.addTitle.textContent = item ? '물건 수정' : '물건 추가';
    els.fDate.value = item ? item.date : todayISO();
    els.fName.value = item ? item.name : '';
    els.fPrice.value = item && item.kind === 'buy' && item.price ? item.price.toLocaleString('ko-KR') : '';
    els.fMonthly.value = item && item.kind === 'rent' && item.monthly ? item.monthly.toLocaleString('ko-KR') : '';
    els.fStore.value = item ? item.store : '';
    els.fMemo.value = item ? item.memo : '';

    els.fTermNum.value = form.termCustom ? String(form.termMonths || '') : '';
    els.fTermUnit.value = 'month';
    els.fWarrantyNum.value = form.warrantyCustom ? String(form.warrantyMonths || '') : '';
    els.fWarrantyUnit.value = 'month';

    renderStoreChips();
    renderPhotoGrid();
    syncForm();

    els.addWrap.hidden = false;
    lockBody();
    els.addBody.scrollTop = 0;
  }

  function closeForm() {
    els.addWrap.hidden = true;
    form = null;
    els.photoInput.value = '';
    lockBody();
  }

  function syncSegs() {
    $$('#kindSeg button').forEach((b) => b.setAttribute('aria-selected', b.dataset.kind === form.kind ? 'true' : 'false'));
    $$('#warrantySeg button').forEach((b) => b.setAttribute('aria-selected', (b.dataset.warranty === 'yes') === form.warranty ? 'true' : 'false'));
    $$('#catSeg button').forEach((b) => b.setAttribute('aria-selected', b.dataset.cat === form.cat ? 'true' : 'false'));

    $$('#termChips button').forEach((b) => {
      const m = b.dataset.months;
      const on = m === 'custom' ? form.termCustom : (!form.termCustom && Number(m) === form.termMonths);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('#warrantyChips button').forEach((b) => {
      const m = b.dataset.months;
      const on = m === 'custom' ? form.warrantyCustom : (!form.warrantyCustom && Number(m) === form.warrantyMonths);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  function updateCalcs() {
    const date = els.fDate.value || todayISO();

    if (form.kind === 'rent' && form.termMonths > 0) {
      const end = addMonths(date, form.termMonths);
      const d = daysUntil(end);
      els.rentCalc.textContent = `${fullDate(end)} 만료 · ${d >= 0 ? `D-${d}` : '이미 만료'}`;
      els.rentCalc.classList.toggle('warn', d < 0);
    } else {
      els.rentCalc.textContent = '';
      els.rentCalc.classList.remove('warn');
    }

    if (form.warranty && form.warrantyMonths > 0) {
      const end = addMonths(date, form.warrantyMonths);
      const d = daysUntil(end);
      els.warrantyCalc.textContent = `보증 만료 ${fullDate(end)} · ${d >= 0 ? `무상 A/S D-${d}` : '이미 만료'}`;
      els.warrantyCalc.classList.toggle('warn', d < 0);
    } else {
      els.warrantyCalc.textContent = '';
      els.warrantyCalc.classList.remove('warn');
    }
  }

  function syncForm() {
    if (!form) return;
    const isRent = form.kind === 'rent';
    els.priceField.hidden = isRent;
    els.rentField.hidden = !isRent;
    els.dateLabel.textContent = isRent ? '렌탈 시작일' : '구매일';
    els.termCustom.hidden = !form.termCustom;
    els.warrantyField.hidden = !form.warranty;
    els.warrantyCustom.hidden = !form.warrantyCustom;
    syncSegs();
    updateCalcs();
  }

  function saveItem() {
    if (!form) return;
    const name = els.fName.value.trim();
    if (!name) { toast('품목명을 적어 주세요'); els.fName.focus(); return; }
    if (!els.fDate.value) { toast('날짜를 골라 주세요'); els.fDate.focus(); return; }
    if (form.kind === 'buy' && !digits(els.fPrice.value)) { toast('가격을 적어 주세요'); els.fPrice.focus(); return; }
    if (form.kind === 'rent' && !digits(els.fMonthly.value)) { toast('월 렌탈료를 적어 주세요'); els.fMonthly.focus(); return; }
    if (form.kind === 'rent' && !(form.termMonths > 0)) { toast('약정 기간을 정해 주세요'); return; }
    if (form.warranty && !(form.warrantyMonths > 0)) { toast('보증기간을 정해 주세요'); return; }

    const base = form.editing ? state.items.find((i) => i.id === form.editing) : null;
    const prev = state.items.slice();
    const item = normalize({
      ...(base || {}),
      id: base ? base.id : uid(),
      name,
      kind: form.kind,
      category: form.cat,
      date: els.fDate.value,
      price: form.kind === 'buy' ? toNum(els.fPrice.value) : 0,
      monthly: form.kind === 'rent' ? toNum(els.fMonthly.value) : 0,
      months: form.kind === 'rent' ? form.termMonths : 0,
      warranty: form.warranty,
      warrantyMonths: form.warranty ? form.warrantyMonths : 0,
      store: els.fStore.value.trim(),
      memo: els.fMemo.value.trim(),
      photos: form.photos.slice(0, 2),
      createdAt: base ? base.createdAt : Date.now(),
      updatedAt: Date.now(),
    });

    const editing = !!base;
    if (base) state.items = state.items.map((i) => (i.id === base.id ? item : i));
    else state.items = state.items.concat(item);

    if (!save()) {
      state.items = prev;
      render();
      return;
    }
    closeForm();

    // 지금 필터/검색에 걸리지 않는 물건이면 필터를 풀어서 담은 물건이 보이게 한다
    const hiddenByCat = state.cat !== 'all' && state.cat !== item.category;
    const hiddenByKind = state.kind !== 'all' && state.kind !== item.kind;
    if (hiddenByCat || hiddenByKind || state.q.trim()) {
      state.cat = 'all';
      state.kind = 'all';
      state.q = '';
      els.searchInput.value = '';
    }

    render();
    toast(editing ? '수정했어요' : '물건을 담았어요');
    requestAnimationFrame(() => {
      const card = document.querySelector(`[data-id="${item.id}"]`);
      if (card) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }

  /* ── 상세 ───────────────────────── */
  function statusLineHTML(kindLabel, dateISO, value, cls) {
    return `<div class="status-line">
      <span class="status-kind">${esc(kindLabel)}</span>
      <span class="status-date">${dateISO ? esc(dateISO) : ''}</span>
      <strong class="status-value ${cls}">${esc(value)}</strong>
    </div>`;
  }

  function openDetail(id) {
    hideToast();
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    state.detailId = id;

    const lines = [];
    const wEnd = warrantyEnd(item);
    if (wEnd) {
      const d = daysUntil(wEnd);
      lines.push(statusLineHTML('무상 A/S', `${fullDate(wEnd)}까지`, d >= 0 ? `D-${d}` : '만료됨', d < 0 ? 'off' : (d <= 30 ? 'warn' : 'ok')));
    } else {
      lines.push(statusLineHTML('무상 A/S', item.warranty ? '' : '보증 없음', '—', 'off'));
    }
    const rEnd = rentEnd(item);
    if (rEnd) {
      const d = daysUntil(rEnd);
      lines.push(statusLineHTML('렌탈 만료', `${fullDate(rEnd)}까지`, d >= 0 ? `D-${d}` : '만료됨', d < 0 ? 'off' : (d <= 30 ? 'warn' : 'ok')));
    }

    const infoRows = [];
    infoRows.push(`<div><dt>산 곳</dt><dd>${esc(item.store || '—')}</dd></div>`);
    if (item.kind === 'rent') {
      infoRows.push(`<div><dt>월 렌탈료</dt><dd>${won(item.monthly)}</dd></div>`);
      if (item.months) infoRows.push(`<div><dt>약정</dt><dd>${item.months}개월</dd></div>`);
    } else {
      infoRows.push(`<div><dt>가격</dt><dd>${won(item.price)}</dd></div>`);
    }
    infoRows.push(`<div><dt>산 날짜</dt><dd>${fullDate(item.date)}</dd></div>`);
    if (item.warranty && item.warrantyMonths) {
      infoRows.push(`<div><dt>보증기간</dt><dd>${item.warrantyMonths}개월</dd></div>`);
    }
    if (item.memo) infoRows.push(`<div><dt>메모</dt><dd>${esc(item.memo)}</dd></div>`);

    const photos = item.photos.length
      ? `<div class="detail-photos">${item.photos.map((src, idx) => `
          <button type="button" class="${item.photos.length === 1 ? 'solo' : ''}" data-zoom="${idx}" aria-label="사진 ${idx + 1} 크게 보기">
            <img src="${src}" alt="첨부 사진 ${idx + 1}">
          </button>`).join('')}</div>
        <p class="field-hint">사진을 누르면 크게 볼 수 있어요.</p>`
      : '';

    els.detailName.textContent = '상세';
    els.detailName.setAttribute('aria-label', item.name + ' 상세');
    els.detailBody.innerHTML = `
      <div class="detail-top">
        <span class="badge kind ${item.kind}">${item.kind === 'rent' ? '렌탈' : '구매'}</span>
        <span class="badge cat">${CAT_LABEL[item.category]}</span>
      </div>
      <h3 class="detail-name">${esc(item.name)}</h3>
      <p class="detail-sub">${esc([item.store, prettyDate(item.date), elapsedText(item.date, item.kind)].filter(Boolean).join(' · '))}</p>
      <div class="status-card">${lines.join('')}</div>
      <dl class="info">${infoRows.join('')}</dl>
      ${photos}
    `;
    els.detailBody.dataset.id = item.id;
    els.detailDelete.textContent = '삭제';
    els.detailWrap.hidden = false;
    lockBody();
    els.detailBody.scrollTop = 0;
  }

  function closeDetail() {
    els.detailWrap.hidden = true;
    state.detailId = null;
    lockBody();
  }

  // 목록 카드에서 바로 지우든 상세에서 지우든 같은 확인 창을 거친다
  async function deleteItem(id) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    const ok = await askDeleteConfirm(item);
    if (!ok) return;
    const prev = state.items.slice();
    state.items = state.items.filter((i) => i.id !== id);
    if (!save()) { state.items = prev; render(); return; }
    if (!els.detailWrap.hidden && state.detailId === id) closeDetail();
    render();
    toast('삭제했어요');
  }

  function deleteCurrent() {
    return deleteItem(state.detailId);
  }

  function askDeleteConfirm(item) {
    return askConfirm({
      title: `'${item.name}'을(를) 지울까요?`,
      desc: '사진과 메모도 함께 사라져요. 되돌릴 수 없어요.',
      ok: '삭제',
      tone: 'danger',
    });
  }

  /* ── 백업·복원 ───────────────────────── */
  function openMore() {
    hideToast();
    const photos = state.items.reduce((s, i) => s + i.photos.length, 0);
    let bytes = 0;
    try { bytes = new Blob([JSON.stringify({ version: VERSION, items: state.items })]).size; } catch (e) { bytes = 0; }
    const kb = bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;
    els.moreInfo.textContent = `물건 ${state.items.length}개 · 사진 ${photos}장 · 저장 용량 약 ${kb}`;
    els.moreWrap.hidden = false;
    lockBody();
  }

  function backup() {
    const payload = {
      app: 'my-things',
      version: VERSION,
      exportedAt: new Date().toISOString(),
      items: state.items,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `my-things-backup-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    els.moreWrap.hidden = true;
    lockBody();
    toast('백업 파일을 내려받았어요');
  }

  async function restoreFromFile(file) {
    if (!file) return;
    let data = null;
    try {
      data = JSON.parse(await file.text());
    } catch (err) {
      toast('백업 파일을 읽을 수 없어요');
      return;
    }
    const list = Array.isArray(data) ? data : (data && data.items);
    if (!Array.isArray(list)) {
      toast('백업 파일이 아니에요');
      return;
    }
    const clean = list.filter((i) => i && i.name && i.date).map(normalize);
    if (!clean.length) {
      toast('불러올 물건이 없어요');
      return;
    }

    els.moreWrap.hidden = true;
    lockBody();

    const ok = await askConfirm({
      title: `백업 ${clean.length}개를 불러올까요?`,
      desc: '지금 등록된 목록은 백업에 있는 내용으로 바뀌어요.',
      ok: '불러오기',
    });
    if (!ok) return;

    const prev = state.items.slice();
    state.items = clean;
    if (!save()) { state.items = prev; render(); return; }
    render();
    toast(`${clean.length}개를 불러왔어요`);
  }

  /* ── 전체 비우기 ─────────────────
   * 한 번에 빈 목록으로 되돌리고 새로 시작하고 싶을 때 쓴다. */
  async function clearAllItems() {
    if (!state.items.length) {
      toast('비울 물건이 없어요');
      return;
    }
    els.moreWrap.hidden = true;
    lockBody();

    const ok = await askConfirm({
      title: '등록한 물건을 모두 비울까요?',
      desc: `등록한 <strong>${state.items.length}개</strong>가 모두 사라져요.<br>사진과 메모도 함께 지워지고, 되돌릴 수 없어요.<br>필요하면 먼저 백업 파일을 내려받아 두세요.`,
      ok: '전체 비우기',
      tone: 'danger',
    });
    if (!ok) return;

    const prev = state.items.slice();
    state.items = [];
    if (!save()) { state.items = prev; render(); return; }

    state.cat = 'all';
    state.kind = 'all';
    state.q = '';
    els.searchInput.value = '';
    render();
    toast('모두 비웠어요. 내 물건을 하나씩 담아 보세요.');
  }

  /* ── 이벤트 ───────────────────────── */
  function bindEvents() {
    els.addBtn.addEventListener('click', () => openForm());

    // 요약 카드 접기/펼치기
    els.summaryToggle.addEventListener('click', toggleSummary);

    // 목록 — 카드의 작은 삭제 버튼은 상세를 열지 않고 바로 지운다
    els.itemList.addEventListener('click', (e) => {
      const del = e.target.closest('[data-del]');
      if (del) {
        e.preventDefault();
        e.stopPropagation();
        deleteItem(del.dataset.del);
        return;
      }
      const btn = e.target.closest('[data-open]');
      if (btn) openDetail(btn.dataset.open);
    });
    els.alertList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-alert]');
      if (btn) openDetail(btn.dataset.alert);
    });

    // 필터
    els.catFilters.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-cat]');
      if (!btn) return;
      state.cat = btn.dataset.cat;
      renderFilters();
      renderList();
    });
    els.kindFilters.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-kind]');
      if (!btn) return;
      state.kind = btn.dataset.kind;
      renderFilters();
      renderList();
    });

    let searchTimer = null;
    els.searchInput.addEventListener('input', (e) => {
      state.q = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(renderList, 90);
    });
    els.searchClear.addEventListener('click', () => {
      els.searchInput.value = '';
      state.q = '';
      renderList();
      els.searchInput.focus();
    });

    // 추가·수정 시트
    els.addClose.addEventListener('click', closeForm);
    els.addSave.addEventListener('click', saveItem);

    els.kindSeg.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-kind]');
      if (!btn || !form) return;
      form.kind = btn.dataset.kind;
      syncForm();
    });

    els.termChips.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-months]');
      if (!btn || !form) return;
      if (btn.dataset.months === 'custom') {
        form.termCustom = true;
        if (!form.termMonths) form.termMonths = 36;
        els.fTermNum.focus();
      } else {
        form.termCustom = false;
        form.termMonths = Number(btn.dataset.months);
        els.fTermNum.value = '';
      }
      syncForm();
    });
    els.fTermNum.addEventListener('input', () => {
      if (!form) return;
      const n = Number(digits(els.fTermNum.value));
      const unit = els.fTermUnit.value === 'year' ? 12 : 1;
      form.termMonths = n > 0 ? n * unit : 0;
      updateCalcs();
      syncSegs();
    });
    els.fTermUnit.addEventListener('change', () => {
      if (!form) return;
      const n = Number(digits(els.fTermNum.value));
      const unit = els.fTermUnit.value === 'year' ? 12 : 1;
      form.termMonths = n > 0 ? n * unit : 0;
      updateCalcs();
    });

    els.fPrice.addEventListener('input', (e) => {
      const v = digits(e.target.value);
      e.target.value = v ? Number(v).toLocaleString('ko-KR') : '';
    });
    els.fMonthly.addEventListener('input', (e) => {
      const v = digits(e.target.value);
      e.target.value = v ? Number(v).toLocaleString('ko-KR') : '';
    });
    els.fWarrantyNum.addEventListener('input', () => {
      if (!form) return;
      const n = Number(digits(els.fWarrantyNum.value));
      const unit = els.fWarrantyUnit.value === 'year' ? 12 : 1;
      form.warrantyMonths = n > 0 ? n * unit : 0;
      updateCalcs();
      syncSegs();
    });
    els.fWarrantyUnit.addEventListener('change', () => {
      if (!form) return;
      const n = Number(digits(els.fWarrantyNum.value));
      const unit = els.fWarrantyUnit.value === 'year' ? 12 : 1;
      form.warrantyMonths = n > 0 ? n * unit : 0;
      updateCalcs();
    });

    els.fDate.addEventListener('change', updateCalcs);

    els.quickItems.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-quick]');
      if (!btn || !form) return;
      els.fName.value = btn.dataset.quick;
      form.cat = btn.dataset.quickCat;
      syncSegs();
    });

    els.catSeg.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-cat]');
      if (!btn || !form) return;
      form.cat = btn.dataset.cat;
      syncSegs();
    });

    els.warrantySeg.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-warranty]');
      if (!btn || !form) return;
      form.warranty = btn.dataset.warranty === 'yes';
      if (form.warranty && !(form.warrantyMonths > 0)) form.warrantyMonths = 12;
      syncForm();
    });
    els.warrantyChips.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-months]');
      if (!btn || !form) return;
      if (btn.dataset.months === 'custom') {
        form.warrantyCustom = true;
        if (!form.warrantyMonths) form.warrantyMonths = 12;
        els.fWarrantyNum.focus();
      } else {
        form.warrantyCustom = false;
        form.warrantyMonths = Number(btn.dataset.months);
        els.fWarrantyNum.value = '';
      }
      syncForm();
    });

    els.storeChips.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-store]');
      if (!btn) return;
      els.fStore.value = btn.dataset.store;
    });

    els.photoGrid.addEventListener('click', (e) => {
      if (!form) return;
      if (e.target.closest('#photoAdd')) { els.photoInput.click(); return; }
      const del = e.target.closest('[data-remove]');
      if (del) {
        form.photos.splice(Number(del.dataset.remove), 1);
        renderPhotoGrid();
        return;
      }
      const ph = e.target.closest('[data-photo]');
      if (ph) openZoom(form.photos[Number(ph.dataset.photo)]);
    });
    els.photoInput.addEventListener('change', (e) => handlePhotoFiles(e.target.files));

    // 상세
    els.detailClose.addEventListener('click', closeDetail);
    els.detailEdit.addEventListener('click', () => {
      const id = state.detailId;
      if (id) openForm(id);
    });
    els.detailDelete.addEventListener('click', deleteCurrent);
    els.detailBody.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-zoom]');
      if (!btn) return;
      const item = state.items.find((i) => i.id === state.detailId);
      if (item) openZoom(item.photos[Number(btn.dataset.zoom)]);
    });

    // 확대
    els.zoomClose.addEventListener('click', () => { els.zoomWrap.hidden = true; });
    els.zoomWrap.addEventListener('click', (e) => {
      if (e.target === els.zoomWrap) els.zoomWrap.hidden = true;
    });

    // 더보기·백업
    els.moreBtn.addEventListener('click', openMore);
    els.moreClose.addEventListener('click', () => { els.moreWrap.hidden = true; lockBody(); });
    els.backupBtn.addEventListener('click', backup);
    els.restoreBtn.addEventListener('click', () => els.restoreInput.click());
    els.clearAllBtn.addEventListener('click', clearAllItems);
    els.restoreInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) restoreFromFile(file);
    });

    // 확인 창
    els.confirmOk.addEventListener('click', () => resolveConfirm(true));
    els.confirmCancel.addEventListener('click', () => resolveConfirm(false));
    els.confirmWrap.addEventListener('click', (e) => {
      if (e.target === els.confirmWrap) resolveConfirm(false);
    });

    // 바깥 누르면 닫기 (시트)
    ['addWrap', 'detailWrap', 'moreWrap'].forEach((key) => {
      els[key].addEventListener('click', (e) => {
        if (e.target !== els[key]) return;
        if (key === 'addWrap') closeForm();
        else if (key === 'detailWrap') closeDetail();
        else { els.moreWrap.hidden = true; lockBody(); }
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!els.zoomWrap.hidden) { els.zoomWrap.hidden = true; return; }
      if (!els.confirmWrap.hidden) { resolveConfirm(false); return; }
      if (!els.moreWrap.hidden) { els.moreWrap.hidden = true; lockBody(); return; }
      if (!els.detailWrap.hidden) { closeDetail(); return; }
      if (!els.addWrap.hidden) closeForm();
    });
  }

  /* ── 시작 ───────────────────────── */
  function init() {
    cacheEls();
    buildStaticChips();
    bindEvents();
    loadUi();
    load();
    resetLegacyExamples();
    render();
    applySummaryState();
    document.documentElement.dataset.ready = '1';

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
  }

  window.__mythings = {
    version: VERSION,
    get items() { return state.items; },
    get filter() { return { cat: state.cat, kind: state.kind, q: state.q }; },
    get ui() { return { summaryCollapsed: ui.summaryCollapsed }; },
    get scrollLocked() { return document.body.classList.contains('modal-open'); },
    addMonths,
    daysUntil,
    elapsedMonths,
    elapsedText,
    statusFor,
    compressImage,
    resetLegacyExamples,
    isLegacySample,
    get form() { return form; },
  };

  init();
})();
