// 관리자 화면
const A = {
  key: store.get('vl_admin_key') || '',
  month: '',
  d: null,          // adminLoad 응답
  safety: {},       // vehicle → {extinguisher, baton, pouch, umbrella, hammer}
};
const SAFETY_ITEMS = [['extinguisher', '소화기'], ['baton', '경광봉'], ['pouch', '안전용품 보관 파우치(안전조끼)'], ['umbrella', '우산 2개'], ['hammer', '비상탈출망치']];

/** 주유·수리·기타 → 내용·금액·비고 칸 문자열(엑셀과 같은 규칙) */
const expenseCells = t => VLExcel.expenseCells(t);

/** 빨간 줄로 볼 기록: 확인필요 표시가 있거나, 영수증을 못 읽은 것 */
const needsCheck = t => !!t.flags || t.receiptStatus === '확인 필요';

const adminApi = (action, payload) => api(action, payload, { adminKey: A.key });

/* ── 로그인 ── */
function showLogin() {
  $('#main').classList.add('hidden');
  $('#login').classList.remove('hidden');
  $('#login-key').focus();
}
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  A.key = $('#login-key').value.trim();
  if (await load()) store.set('vl_admin_key', A.key);
});
$('#logout').onclick = () => { store.del('vl_admin_key'); A.key = ''; showLogin(); };

/* ── 데이터 ── */
function monthText(m) { return m.slice(0, 4) + '년 ' + Number(m.slice(5)) + '월'; }
function shiftMonth(m, n) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + n, 1);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

async function load() {
  if (!A.month) A.month = ymd(new Date()).slice(0, 7);
  try {
    A.d = await adminApi('adminLoad', { month: A.month });
  } catch (e) {
    toast(e.message, 'error');
    if (/관리자 키/.test(e.message)) showLogin();
    return false;
  }
  A.month = A.d.month;
  $('#login').classList.add('hidden');
  $('#main').classList.remove('hidden');
  $('#m-label').textContent = monthText(A.month);
  $$('.m-text').forEach(el => { el.textContent = monthText(A.month); });
  A.safety = {};
  A.d.safety.forEach(s => { A.safety[s.vehicle] = s; });
  renderAll();
  return true;
}

function renderAll() {
  fillVehicleSelect($('#f-vehicle'), '전체 차량');
  fillVehicleSelect($('#dm-vehicle'), '전체 차량');
  renderTrips();
  renderDamages();
  renderSched();
  renderQr();
  renderSafetyTab();
  renderSetup();
  const flagged = A.d.trips.filter(t => t.status !== '삭제' && needsCheck(t)).length;
  const openDmg = A.d.damages.filter(d => d.status === '미수리').length;
  setCount('#cnt-trips', flagged);
  setCount('#cnt-damages', openDmg);
}

function setCount(sel, n) {
  const el = $(sel);
  el.textContent = n;
  el.classList.toggle('hidden', !n);
}

function fillVehicleSelect(sel, allLabel) {
  const cur = sel.value;
  sel.innerHTML = (allLabel ? '<option value="">' + allLabel + '</option>' : '') +
    A.d.vehicles.map(v => '<option value="' + esc(v.no) + '">' + esc(v.no) + (v.group ? ' · ' + esc(v.group) : '') + (v.active === 'Y' ? '' : ' (중지)') + '</option>').join('');
  sel.value = cur;
}

/* ── 탭 ── */
$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  $$('#tabs button').forEach(x => x.classList.toggle('on', x === b));
  $$('.pane').forEach(p => p.classList.toggle('on', p.id === 'p-' + b.dataset.tab));
  if (b.dataset.tab === 'log') renderLog();
});
$('#m-prev').onclick = () => { A.month = shiftMonth(A.month, -1); load(); };
$('#m-next').onclick = () => { A.month = shiftMonth(A.month, 1); load(); };
$('#reload').onclick = () => load();

/* ── 운행기록 ── */
function sortTrips(list) {
  return list.slice().sort((a, b) => {
    const ka = a.vehicle + ' ' + a.date + ' ' + a.depart + ' ' + a.createdAt;
    const kb = b.vehicle + ' ' + b.date + ' ' + b.depart + ' ' + b.createdAt;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

function renderTrips() {
  const fv = $('#f-vehicle').value;
  const onlyFlag = $('#f-flag').checked;
  const withDel = $('#f-deleted').checked;
  let list = A.d.trips.filter(t => (!fv || t.vehicle === fv) && (withDel || t.status !== '삭제') && (!onlyFlag || needsCheck(t)));
  list = fv ? sortTrips(list) : list.slice().sort((a, b) => (a.date + a.depart < b.date + b.depart ? 1 : -1));
  const live = list.filter(t => t.status !== '삭제');
  $('#f-summary').textContent = live.length + '건 · 총 ' + km(live.reduce((s, t) => s + (Number(t.distance) || 0), 0)) + ' km';
  const head = '<tr><th>사용일자</th><th>차량</th><th>운전자</th><th>전일주행</th><th>당일주행</th><th>주행누계</th><th>시간</th><th>운행내용</th><th>동승자</th><th>원장님</th><th>주유·기타</th><th>비고</th><th>확인필요</th></tr>';
  const rows = list.map(t => '<tr class="click ' + (t.status === '삭제' ? 'deleted' : needsCheck(t) ? 'flag' : '') + '" data-id="' + esc(t.id) + '">' +
    '<td>' + (t.kind === '수리' && t.rangeFrom ? esc(t.rangeFrom.slice(5)) + '~' : '') + esc(t.date.slice(5)) + ' (' + weekday(t.date) + ')</td>' +
    '<td>' + esc(t.vehicle) + (t.kind === '렌트' ? ' <span class="badge blue">렌트 ' + esc(t.rentPlate) + '</span>' : '') + '</td>' +
    '<td>' + esc(t.driver) + (t.driverExternal === 'Y' ? ' <span class="badge yellow">외부</span>' : '') + '</td>' +
    '<td class="num">' + km(t.prevKm) + '</td><td class="num"><b>' + km(t.distance) + '</b></td><td class="num">' + km(t.endKm) + '</td>' +
    '<td>' + (t.kind === '수리' ? '—' : esc(t.depart) + '~' + esc(t.arrive)) + '</td>' +
    '<td class="wrap">' + esc(t.purpose) + '</td><td>' + esc(t.passengers) + '</td><td>' + esc(t.directors) + '</td>' +
    '<td class="wrap">' + esc([expenseCells(t).items, expenseCells(t).amounts && expenseCells(t).amounts + '원'].filter(Boolean).join(' · ')) +
    (t.receipt ? ' <span class="badge ' + (t.receiptStatus === '확인 필요' ? 'red' : 'green') + '">📷 ' + esc(t.receiptStatus === '자동' ? '영수증 자동' : t.receiptStatus === '확인 필요' ? '영수증 확인 필요' : '영수증 확인함') + '</span>' : '') + '</td>' +
    '<td>' + esc(expenseCells(t).note) + '</td>' +
    '<td>' + (t.status === '삭제' ? '<span class="badge">삭제됨</span>' : (t.flags || '').split(', ').filter(Boolean).map(f => '<span class="badge red">' + esc(f) + '</span>').join(' ')) +
    (t.editedBy ? ' <span class="badge yellow" title="' + esc(String(t.editedBy).split(';').map(x => x.split('|')[0]).join(', ')) + ' 수정">직원 수정</span>' : '') + '</td>' +
    '</tr>').join('');
  $('#trip-tbl').innerHTML = head + (rows || '<tr><td colspan="13" class="muted">기록이 없습니다.</td></tr>');
}
['#f-vehicle', '#f-flag', '#f-deleted'].forEach(s => $(s).addEventListener('change', renderTrips));
$('#trip-tbl').addEventListener('click', e => {
  const tr = e.target.closest('tr[data-id]');
  if (tr) tripDialog(A.d.trips.find(t => t.id === tr.dataset.id));
});
$('#add-trip').onclick = () => tripDialog(null);
function dialog(html) {
  const wrap = document.createElement('div');
  wrap.className = 'dlg-wrap';
  wrap.innerHTML = '<div class="dlg" role="dialog" aria-modal="true">' + html + '</div>';
  wrap.addEventListener('click', e => { if (e.target === wrap) wrap.remove(); });
  document.body.appendChild(wrap);
  return wrap;
}

async function tripDialog(t) {
  const isNew = !t;
  t = t || { date: ymd(new Date()), vehicle: $('#f-vehicle').value || A.d.vehicles[0].no, driver: '', endKm: '', depart: '09:00', arrive: '18:00', purpose: '', passengers: '', directors: '', fuelAmount: '', fuelLiters: '', repairDesc: '', repairAmount: '', etcDesc: '', etcAmount: '', note: '', rent: '' };
  const staffOpts = A.d.staff.map(s => '<option>' + esc(s.name) + '</option>').join('');
  const w = dialog(
    '<h2>' + (isNew ? '운행 추가' : '운행 기록 수정') + '</h2>' +
    (isNew ? '' : '<p class="muted small" style="margin-top:0">입력: ' + esc(t.createdAt) + (t.updatedAt ? ' · 마지막 수정: ' + esc(t.updatedAt) : '') + ' · 전일주행 ' + km(t.prevKm) + ' → 당일 ' + km(t.distance) + ' km (저장하면 자동 재계산)</p>') +
    '<div class="form-grid">' +
    '<div><label>사용일자</label><input class="input" type="date" name="date"></div>' +
    '<div><label>차량</label><select class="input" name="vehicle"></select></div>' +
    '<div><label>운전자</label><select class="input" name="driver"><option value="">선택</option>' + staffOpts + '</select></div>' +
    '<div><label>주행누계 (km)</label><input class="input" name="endKm" inputmode="numeric"></div>' +
    '<div><label>출발</label><input class="input" type="time" name="depart"></div>' +
    '<div><label>도착</label><input class="input" type="time" name="arrive"></div>' +
    '<div class="full"><label>운행내용</label><input class="input" name="purpose"></div>' +
    '<div class="full"><label>동승자 (예: 김아영, 이정민(오후) — 종일은 이름만)</label><input class="input" name="passengers"></div>' +
    '<div class="full"><label>원장님 (예: 박정선, 김태완(오전) — 종일은 이름만)</label><input class="input" name="directors"></div>' +
    '<div><label>주유 금액 (원)</label><input class="input" name="fuelAmount" inputmode="numeric"></div>' +
    '<div><label>주유량 (L, 소수점 셋째 자리까지)</label><input class="input" name="fuelLiters" inputmode="decimal"></div>' +
    '<div><label>수리 내용</label><input class="input" name="repairDesc"></div>' +
    '<div><label>수리 금액 (원)</label><input class="input" name="repairAmount" inputmode="numeric"></div>' +
    '<div><label>기타 내용</label><input class="input" name="etcDesc"></div>' +
    '<div><label>기타 금액 (원)</label><input class="input" name="etcAmount" inputmode="numeric"></div>' +
    '<div><label>비고</label><input class="input" name="note"></div>' +
    '<div><label>&nbsp;</label><label style="display:flex;gap:8px;align-items:center;font-size:15px;color:var(--ink)"><input type="checkbox" name="rent"> 개인 렌트(직원이 회사 차를 빌림)</label></div>' +
    '<div class="full"><label>수정 사유 (필수, 로그에 남음)</label><input class="input" name="reason" placeholder="예) 직원 요청 — 계기판 사진 확인"></div>' +
    '</div>' +
    (t.receipt ? '<div class="notice ' + (t.receiptStatus === '확인 필요' ? 'yellow' : 'blue') + '" style="margin-top:12px">' +
      (t.receiptStatus === '확인 필요' ? '영수증을 자동으로 읽지 못했어요. 사진을 보고 주유 금액·주유량을 채운 뒤 저장하세요.' : '주유 금액·주유량은 영수증 사진에서 자동으로 읽은 값이에요.') +
      ' <button class="btn" data-act="receipt" style="min-height:34px;margin-left:8px">영수증 사진 보기</button></div>' : '') +
    '<div class="btn-row">' +
    (isNew ? '' : '<button class="btn ' + (t.status === '삭제' ? '' : 'danger') + '" data-act="status">' + (t.status === '삭제' ? '복구' : '삭제') + '</button>') +
    '<button class="btn" data-act="close">닫기</button><button class="btn primary" data-act="save">저장</button></div>' +
    (isNew ? '' : '<div class="hist"><b>이 기록의 이력</b><ul id="hist-list"><li class="muted">불러오는 중…</li></ul></div>')
  );
  const f = name => $('[name="' + name + '"]', w);
  fillVehicleSelect(f('vehicle'));
  ['date', 'vehicle', 'driver', 'endKm', 'depart', 'arrive', 'purpose', 'passengers', 'directors', 'fuelAmount', 'fuelLiters', 'repairDesc', 'repairAmount', 'etcDesc', 'etcAmount', 'note'].forEach(k => { f(k).value = t[k] == null ? '' : t[k]; });
  f('rent').checked = t.rent === 'Y';

  w.addEventListener('click', async e => {
    const act = e.target.dataset && e.target.dataset.act;
    if (!act) return;
    if (act === 'close') { w.remove(); return; }
    if (act === 'receipt') {
      e.target.disabled = true;
      try { showPhoto(await adminApi('adminPhoto', { id: t.receipt })); } catch (err) { toast(err.message, 'error'); }
      e.target.disabled = false;
      return;
    }
    const reason = f('reason').value.trim();
    if (!reason) { toast('수정 사유를 입력하세요.', 'error'); f('reason').focus(); return; }
    e.target.disabled = true;
    try {
      if (act === 'status') {
        await adminApi('adminSetTripStatus', { id: t.id, status: t.status === '삭제' ? '정상' : '삭제', reason });
      } else {
        const v = {};
        ['date', 'vehicle', 'driver', 'endKm', 'depart', 'arrive', 'purpose', 'passengers', 'directors', 'fuelAmount', 'fuelLiters', 'repairDesc', 'repairAmount', 'etcDesc', 'etcAmount', 'note'].forEach(k => { v[k] = f(k).value.trim(); });
        v.endKm = v.endKm.replace(/[^\d]/g, '');
        ['fuelAmount', 'repairAmount', 'etcAmount'].forEach(k => { v[k] = v[k].replace(/[^\d]/g, ''); });
        v.rent = f('rent').checked ? 'Y' : '';
        if (isNew) await adminApi('adminAddTrip', Object.assign(v, { rent: v.rent === 'Y', reason }));
        else await adminApi('adminSaveTrip', { id: t.id, changes: v, reason });
      }
      w.remove();
      toast('저장했습니다.');
      load();
    } catch (err) {
      toast(err.message, 'error');
      e.target.disabled = false;
    }
  });

  if (!isNew) {
    try {
      const hist = await adminApi('adminHistory', { id: t.id });
      $('#hist-list', w).innerHTML = hist.map(h => '<li>' + esc(h.ts) + ' · <b>' + esc(h.actor) + '</b> · ' + esc(h.action) +
        (h.before ? ' · 전: <code>' + esc(h.before) + '</code>' : '') + (h.after ? ' · 후: <code>' + esc(h.after) + '</code>' : '') +
        (h.reason ? ' · 사유: ' + esc(h.reason) : '') + (h.deviceId ? ' <span class="muted">[기기 ' + esc(h.deviceId.slice(0, 8)) + ']</span>' : '') + '</li>').join('') || '<li class="muted">이력 없음</li>';
    } catch (err) { $('#hist-list', w).innerHTML = '<li class="muted">' + esc(err.message) + '</li>'; }
  }
}

/* ── 파손 ── */
function renderDamages() {
  const mode = $('#dm-filter').value;
  const fv = $('#dm-vehicle').value;
  const shown = d => mode === 'open' ? d.status === '미수리' : mode === 'deleted' ? d.status === '삭제' : d.status !== '삭제';
  const list = A.d.damages.filter(d => shown(d) && (!fv || d.vehicle === fv)).reverse();
  $('#dmg-list').innerHTML = list.map(d => {
    const photos = d.photos ? String(d.photos).split(',') : [];
    const del = d.status === '삭제';
    return '<div class="card dmg-card" data-id="' + esc(d.id) + '"' + (del ? ' style="opacity:.6"' : '') + '><div>' +
      '<b style="font-size:18px">' + esc(d.vehicle) + '</b> · ' + esc(d.type) + ' · ' + esc(d.part) + ' ' +
      (del ? '<span class="badge">삭제됨</span>' : d.status === '수리완료' ? '<span class="badge green">수리완료 ' + esc(d.repairedAt) + '</span>' : '<span class="badge red">미수리</span>') +
      '<div>' + esc(d.desc) + '</div>' +
      '<div class="muted small">' + esc(d.createdAt) + ' · ' + esc(d.reporter) + ' 신고' + (d.repairNote ? ' · 수리메모: ' + esc(d.repairNote) : '') + '</div>' +
      (photos.length && !del ? '<button class="btn ghost" data-photos="' + esc(photos.join(',')) + '" style="padding:0;min-height:34px">사진 ' + photos.length + '장 보기</button><div class="thumbs"></div>' : '') +
      '</div><div style="display:flex;flex-direction:column;gap:6px">' +
      (del
        ? '<button class="btn" data-act="restore">복구</button>'
        : '<button class="btn" data-act="toggle">' + (d.status === '수리완료' ? '미수리로 되돌리기' : '수리완료 처리') + '</button><button class="btn ghost" data-act="delete" style="color:var(--danger)">삭제</button>') +
      '</div></div>';
  }).join('') || '<p class="muted">해당하는 신고가 없습니다.</p>';
}
['#dm-filter', '#dm-vehicle'].forEach(s => $(s).addEventListener('change', renderDamages));
$('#dmg-list').addEventListener('click', async e => {
  const card = e.target.closest('[data-id]');
  if (!card) return;
  const d = A.d.damages.find(x => x.id === card.dataset.id);
  const pb = e.target.closest('[data-photos]');
  if (pb) {
    pb.disabled = true;
    try {
      for (const id of pb.dataset.photos.split(',')) {
        const src = await adminApi('adminPhoto', { id });
        const img = document.createElement('img');
        img.src = src; img.alt = '파손 사진'; img.onclick = () => showPhoto(src);
        pb.nextElementSibling.appendChild(img);
      }
      pb.remove();
    } catch (err) { pb.disabled = false; toast(err.message, 'error'); }
    return;
  }
  if (e.target.dataset.act === 'toggle') {
    const done = d.status !== '수리완료';
    const note = done ? prompt('수리 메모 (선택)', '') : '';
    if (note === null) return;
    try {
      await adminApi('adminDamage', { id: d.id, status: done ? '수리완료' : '미수리', repairNote: note });
      toast('저장했습니다.');
      load();
    } catch (err) { toast(err.message, 'error'); }
  }
  if (e.target.dataset.act === 'delete' || e.target.dataset.act === 'restore') {
    const restore = e.target.dataset.act === 'restore';
    const reason = prompt(restore ? '복구 사유를 입력하세요.' : '삭제 사유를 입력하세요. (예: 테스트 입력)\n목록에서만 숨겨지고 원본은 남아 복구할 수 있습니다.', '');
    if (reason === null) return;
    if (!reason.trim()) { toast('사유를 입력하세요.', 'error'); return; }
    try {
      await adminApi('adminDeleteDamage', { id: d.id, reason: reason.trim(), restore });
      toast(restore ? '복구했습니다.' : '삭제했습니다.');
      load();
    } catch (err) { toast(err.message, 'error'); }
  }
});

/* ── 차량일정(배차표 사진) ── */
function renderSched() {
  const list = A.d.schedules || [];
  const grid = $('#sched-grid');
  grid.innerHTML = list.map(s => '<div class="sched-card" data-id="' + esc(s.id) + '">' +
    '<img alt="차량일정" data-photo="' + esc(s.photo) + '">' +
    '<div class="row"><span class="muted small">' + esc(s.createdAt) + ' 올림</span><button class="btn ghost" data-del style="color:var(--danger);min-height:34px">삭제</button></div></div>').join('') ||
    '<p class="muted">' + monthText(A.month) + ' 일정이 아직 없습니다. 사진을 올리거나 캡처한 뒤 Ctrl+V 하세요.</p>';
  $$('img[data-photo]', grid).forEach(async img => {
    try { img.src = await adminApi('adminPhoto', { id: img.dataset.photo }); } catch (e) { img.alt = e.message; }
  });
}

async function uploadSched(files) {
  const imgs = files.filter(f => /^image\//.test(f.type));
  if (!imgs.length) { toast('사진 파일을 골라 주세요.', 'error'); return; }
  toast('올리는 중… (' + imgs.length + '장)');
  const grid = $('#sched-grid');
  if (!grid.querySelector('.sched-card')) grid.innerHTML = '';
  try {
    for (const f of imgs) {
      // 일정표 글씨가 보이도록 크게(긴 변 2400px) 줄인다
      const photo = await shrinkImage(f, 2400, 0.85);
      // 서버에 올라가기 전에 바로 미리보기
      const card = document.createElement('div');
      card.className = 'sched-card pending';
      card.innerHTML = '<img alt="올리는 중인 차량일정"><div class="row"><span class="muted small">올리는 중…</span></div>';
      card.querySelector('img').src = photo;
      grid.prepend(card);
      await adminApi('adminAddSchedule', { month: A.month, photo });
      card.querySelector('.small').textContent = '올렸어요';
    }
    toast(monthText(A.month) + ' 일정 ' + imgs.length + '장을 올렸습니다.');
    load();
  } catch (err) { toast(err.message, 'error'); }
}
$('#sched-file').addEventListener('change', e => {
  const files = Array.from(e.target.files);
  e.target.value = '';
  uploadSched(files);
});
// 차량일정 탭을 보고 있을 때 Ctrl+V로 캡처 붙여넣기
document.addEventListener('paste', e => {
  if (!$('#p-sched').classList.contains('on')) return;
  const files = Array.from((e.clipboardData && e.clipboardData.files) || []);
  if (!files.length) return;
  e.preventDefault();
  uploadSched(files);
});
$('#sched-grid').addEventListener('click', async e => {
  if (!e.target.closest('[data-del]')) {
    const img = e.target.closest('img[src]');
    if (img) showPhoto(img.src);
    return;
  }
  const id = e.target.closest('[data-id]').dataset.id;
  const ok = await ask('이 일정 사진을 지울까요?', '직원 앱에서도 바로 사라져요.', [{ label: '취소', value: false }, { label: '지우기', value: true, primary: true }]);
  if (!ok) return;
  try { await adminApi('adminDeleteSchedule', { id }); toast('지웠습니다.'); load(); } catch (err) { toast(err.message, 'error'); }
});

/* ── QR 스티커 ── */
let QR_PROMISE = null;
function loadQr() {
  if (window.qrcode) return Promise.resolve();
  QR_PROMISE = QR_PROMISE || new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('QR 도구를 불러오지 못했습니다.'));
    document.head.appendChild(s);
  });
  return QR_PROMISE;
}

function qrBase() {
  return store.get('vl_qr_base') || location.href.split(/[?#]/)[0].replace(/admin\.html$/, 'index.html');
}

function qrSvg(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}

function sticker(v, base) {
  return '<div class="sticker"><div class="st-title">차량운행일지</div><div class="st-qr">' + qrSvg(base + '?v=' + encodeURIComponent(v.no)) + '</div>' +
    '<div class="st-no">' + esc(v.no) + '</div><div class="st-hint">카메라로 찍고 기록하세요</div></div>';
}

async function renderQr() {
  $('#qr-base').value = qrBase();
  try { await loadQr(); } catch (e) { $('#qr-grid').textContent = e.message; return; }
  const base = qrBase();
  $('#qr-grid').innerHTML = A.d.vehicles.filter(v => v.active === 'Y').map(v => sticker(v, base)).join('');
}
$('#qr-base').addEventListener('change', () => {
  const val = $('#qr-base').value.trim();
  if (!/^https?:\/\//.test(val)) { toast('http로 시작하는 주소를 넣으세요.', 'error'); return; }
  store.set('vl_qr_base', val);
  renderQr();
});
$('#qr-print').onclick = async () => {
  await renderQr();
  const vs = A.d.vehicles.filter(v => v.active === 'Y');
  const pages = [];
  for (let i = 0; i < vs.length; i += 18) pages.push('<div class="page qr-page">' + vs.slice(i, i + 18).map(v => sticker(v, qrBase())).join('') + '</div>');
  $('#print-area').innerHTML = pages.join('');
  window.print();
};

/* ── 안전점검 ── */
function renderSafetyTab() {
  const vs = A.d.vehicles.filter(v => v.active === 'Y');
  const cnt = no => A.d.trips.filter(t => t.vehicle === no && t.status !== '삭제').length;
  $('#safety-tbl').innerHTML = '<tr><th>차량</th><th>이번 달 운행</th>' + SAFETY_ITEMS.map(i => '<th>' + i[1] + '</th>').join('') + '<th>점검</th></tr>' +
    vs.map(v => {
      const s = A.safety[v.no] || {};
      return '<tr><td><b>' + esc(v.no) + '</b> ' + esc(v.group || '') + '</td><td>' + cnt(v.no) + '건</td>' +
        SAFETY_ITEMS.map(([k]) => { const val = s[k] === 'X' ? 'X' : 'O'; return '<td><button class="ox ' + (val === 'X' ? 'x' : '') + '" data-v="' + esc(v.no) + '" data-k="' + k + '">' + val + '</button></td>'; }).join('') +
        '<td class="small">' + (s.checkedBy ? esc(s.checkedBy) + ' <span class="muted">' + esc(String(s.checkedAt).slice(5, 16)) + '</span>' : '<span class="badge yellow">미점검</span>') + '</td></tr>';
    }).join('');
}
$('#safety-tbl').addEventListener('click', e => {
  const b = e.target.closest('.ox');
  if (!b) return;
  const s = A.safety[b.dataset.v] = A.safety[b.dataset.v] || { vehicle: b.dataset.v };
  s[b.dataset.k] = (s[b.dataset.k] === 'X') ? 'O' : 'X';
  b.textContent = s[b.dataset.k];
  b.classList.toggle('x', s[b.dataset.k] === 'X');
});
$('#safety-save').onclick = async () => {
  const rows = A.d.vehicles.filter(v => v.active === 'Y').map(v => {
    const s = A.safety[v.no] || {};
    return { vehicle: v.no, extinguisher: s.extinguisher || 'O', baton: s.baton || 'O', pouch: s.pouch || 'O', umbrella: s.umbrella || 'O', hammer: s.hammer || 'O' };
  });
  try { await adminApi('adminSaveSafety', { month: A.month, rows }); toast('점검을 저장했습니다.'); load(); } catch (err) { toast(err.message, 'error'); }
};

/* ── 엑셀 내려받기: 사용자가 준 양식(template.xlsx)에 그달 기록을 차량별 시트로 채운다 ── */
let JSZIP_PROMISE = null;
function loadJsZip() {
  if (window.JSZip) return Promise.resolve();
  JSZIP_PROMISE = JSZIP_PROMISE || new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
    s.onload = resolve;
    s.onerror = () => { JSZIP_PROMISE = null; reject(new Error('엑셀 도구를 불러오지 못했습니다. 인터넷 연결을 확인하세요.')); };
    document.head.appendChild(s);
  });
  return JSZIP_PROMISE;
}

$('#excel-btn').onclick = async () => {
  const live = A.d.trips.filter(t => t.status !== '삭제');
  const vehicles = A.d.vehicles.filter(v => v.active === 'Y');
  const saved = {};
  A.d.safety.forEach(s => { saved[s.vehicle] = s; });
  const receipts = live.filter(t => t.receiptStatus === '확인 필요').length;
  const unchecked = vehicles.filter(v => !saved[v.no]).length;
  if (receipts || unchecked) {
    const go = await ask('확인할 게 남아 있어요',
      [receipts ? '영수증 확인 필요 ' + receipts + '건 (주유 금액·주유량이 비어 있어요)' : '', unchecked ? '안전점검 미저장 ' + unchecked + '대 (안전용품 칸이 비어 있어요)' : ''].filter(Boolean).join('\n') + '\n그래도 내려받을까요?',
      [{ label: '취소', value: false }, { label: '그래도 내려받기', value: true, primary: true }]);
    if (!go) return;
  }
  const btn = $('#excel-btn');
  btn.disabled = true;
  btn.textContent = '만드는 중…';
  try {
    await loadJsZip();
    const res = await fetch('template.xlsx', { cache: 'no-store' });
    if (!res.ok) throw new Error('엑셀 양식(template.xlsx)을 찾지 못했습니다.');
    const data = {
      month: A.month,
      vehicles: vehicles.map(v => ({ no: v.no, trips: live.filter(t => t.vehicle === v.no), safety: saved[v.no] || null })),
    };
    const bytes = await VLExcel.build(await res.arrayBuffer(), data, window.JSZip);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = '차량운행일지_' + A.month.slice(0, 4) + '년' + Number(A.month.slice(5)) + '월.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('엑셀 파일을 내려받았습니다.');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '📥 엑셀 내려받기';
  }
};

/* ── 차량·직원·공휴일 ── */
function renderSetup() {
  $('#veh-tbl').innerHTML = '<tr><th>차량</th><th>담당사업장</th><th>시작누계</th><th>시작일</th><th>사용</th><th></th></tr>' +
    A.d.vehicles.map(v => '<tr data-no="' + esc(v.no) + '"><td><b>' + esc(v.no) + '</b></td>' +
      '<td><input class="input" name="group" value="' + esc(v.group) + '" style="width:110px"></td>' +
      '<td><input class="input" name="startKm" value="' + esc(v.startKm) + '" inputmode="numeric" style="width:110px"></td>' +
      '<td><input class="input" name="startDate" type="date" value="' + esc(v.startDate) + '"></td>' +
      '<td><input type="checkbox" name="active"' + (v.active === 'Y' ? ' checked' : '') + '></td>' +
      '<td><button class="btn" data-save-veh>저장</button></td></tr>').join('');
  $('#staff-chips').innerHTML = A.d.staff.map(s => '<button class="chip" aria-pressed="' + (s.active === 'Y') + '" data-staff="' + esc(s.name) + '">' + esc(s.name) + '</button>').join('');
  $('#hol-text').value = A.d.holidays.map(h => h.date + ' ' + h.name).join('\n');
  const rentals = (A.d.rentals || []).slice().sort((a, b) => (a.startDate < b.startDate ? 1 : -1));
  $('#rent-tbl').innerHTML = '<tr><th>차량</th><th>렌트차</th><th>시작일</th><th>렌트 시작 누계</th><th>맡길 때 누계</th><th>받은 날</th><th>받을 때 누계</th><th>상태</th><th></th></tr>' +
    (rentals.map(r => '<tr><td><b>' + esc(r.vehicle) + '</b></td><td>' + esc(r.plate) + '</td><td>' + esc(r.startDate) + '</td>' +
      '<td class="num">' + km(r.startKm) + '</td><td class="num">' + km(r.baseKm) + '</td><td>' + esc(r.endDate) + '</td><td class="num">' + km(r.returnKm) + '</td>' +
      '<td><span class="badge ' + (r.status === '진행중' ? 'blue' : r.status === '취소' ? '' : 'green') + '">' + esc(r.status) + '</span></td>' +
      '<td>' + (r.status === '진행중' ? '<button class="btn" data-rent-cancel="' + esc(r.id) + '">렌트 취소</button>' : '') + '</td></tr>').join('') ||
      '<tr><td colspan="9" class="muted">렌트 기록이 없습니다.</td></tr>');
}
$('#rent-tbl').addEventListener('click', async e => {
  const b = e.target.closest('[data-rent-cancel]');
  if (!b) return;
  const reason = prompt('렌트를 취소하는 사유를 입력하세요. (예: 잘못 눌러서 시작됨)\n이미 입력된 운행 기록은 그대로 남습니다.', '');
  if (reason === null) return;
  if (!reason.trim()) { toast('사유를 입력하세요.', 'error'); return; }
  try { await adminApi('adminRental', { id: b.dataset.rentCancel, status: '취소', reason: reason.trim() }); toast('렌트를 취소했습니다.'); load(); } catch (err) { toast(err.message, 'error'); }
});
$('#veh-tbl').addEventListener('click', async e => {
  if (!e.target.closest('[data-save-veh]')) return;
  const tr = e.target.closest('tr');
  const g = n => $('[name="' + n + '"]', tr);
  try {
    await adminApi('adminSaveVehicle', { no: tr.dataset.no, group: g('group').value.trim(), startKm: g('startKm').value.replace(/[^\d]/g, ''), startDate: g('startDate').value, active: g('active').checked });
    toast(tr.dataset.no + ' 저장했습니다.');
    load();
  } catch (err) { toast(err.message, 'error'); }
});
$('#add-veh').onclick = async () => {
  const no = $('#new-veh-no').value.trim();
  const startKm = $('#new-veh-km').value.replace(/[^\d]/g, '');
  if (!no || !startKm) { toast('차량번호와 시작누계를 입력하세요.', 'error'); return; }
  try {
    await adminApi('adminSaveVehicle', { no, group: $('#new-veh-group').value.trim(), startKm, startDate: ymd(new Date()), active: true });
    toast('차량을 추가했습니다.');
    load();
  } catch (err) { toast(err.message, 'error'); }
};
$('#staff-chips').addEventListener('click', async e => {
  const b = e.target.closest('[data-staff]');
  if (!b) return;
  const active = b.getAttribute('aria-pressed') !== 'true';
  try { await adminApi('adminSaveStaff', { name: b.dataset.staff, active }); load(); } catch (err) { toast(err.message, 'error'); }
});
$('#add-staff').onclick = async () => {
  const name = $('#new-staff').value.trim();
  if (!name) return;
  try { await adminApi('adminSaveStaff', { name, active: true }); $('#new-staff').value = ''; load(); } catch (err) { toast(err.message, 'error'); }
};
$('#hol-save').onclick = async () => {
  const list = $('#hol-text').value.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const m = /^(\d{4}-\d{2}-\d{2})\s*(.*)$/.exec(l);
    return m ? { date: m[1], name: m[2] } : null;
  });
  if (list.some(x => !x)) { toast('"2026-12-25 성탄절" 형식이 아닌 줄이 있습니다.', 'error'); return; }
  try { await adminApi('adminSaveHolidays', { list }); toast('공휴일을 저장했습니다.'); load(); } catch (err) { toast(err.message, 'error'); }
};

/* ── 로그 ── */
async function renderLog() {
  $('#log-tbl').innerHTML = '<tr><td class="muted">불러오는 중…</td></tr>';
  try {
    const list = await adminApi('adminLog', { limit: 300 });
    $('#log-tbl').innerHTML = '<tr><th>일시</th><th>주체</th><th>작업</th><th>대상</th><th>변경 전</th><th>변경 후</th><th>사유</th><th>기기</th></tr>' +
      list.map(l => '<tr><td>' + esc(l.ts) + '</td><td>' + esc(l.actor) + '</td><td>' + esc(l.action) + '</td><td>' + esc(l.target) + '</td>' +
        '<td class="wrap small">' + esc(l.before) + '</td><td class="wrap small">' + esc(l.after) + '</td><td>' + esc(l.reason) + '</td><td class="small muted">' + esc(String(l.deviceId).slice(0, 8)) + '</td></tr>').join('');
  } catch (err) { $('#log-tbl').innerHTML = '<tr><td>' + esc(err.message) + '</td></tr>'; }
}

/* ── 시작 ── */
if (A.key) load(); else showLogin();
