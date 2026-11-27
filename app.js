// 직원용 차량일지 앱
// 차량 QR(?v=번호) 또는 차량 목록 → 이름(팀원은 폰이 기억, 외부는 매번) → 5단계 입력 (+월말 안전용품 점검) → 확인 → 제출
const S = {
  boot: null,       // bootstrap 응답
  me: null,         // { name, external }
  target: null,     // QR로 들어온 차량번호
  vehicle: null,    // vehicleInfo 응답
  F: null,          // 입력 중인 운행 기록
  photos: [],       // 파손 사진(자동 저장하지 않음)
  stack: [],
  returnToConfirm: false,
  mine: null,       // 내 기록 목록(myTrips 응답)
  mineMonth: 0,     // 0 이번 달, 1 지난달
};

const CONFIRM = 'confirm';
const SAFETY_ITEMS = [['extinguisher', '소화기', ''], ['baton', '경광봉', ''], ['pouch', '안전용품 보관 파우치', '안전조끼'], ['umbrella', '우산 2개', ''], ['hammer', '비상탈출망치', '']];
const CATS = [['fuel', '⛽', '주유'], ['repair', '🔧', '수리'], ['damage', '⚠️', '손상/파손'], ['rent', '🚙', '개인 렌트'], ['etc', '✏️', '기타']];
const DMG_TYPES = ['긁힘', '찌그러짐', '사고', '경고등', '타이어', '유리', '실내 오염', '기타'];
const DMG_PARTS = ['앞', '뒤', '운전석 쪽', '조수석 쪽', '지붕', '실내', '기타'];
const TIMES = ['종일', '오전', '오후'];
const DRAFT_KEY = 'vl_draft';

/** 이번 운행에서 거칠 단계. 월말 점검 기간이면 확인 앞에 안전용품 점검이 들어간다. */
function flowSteps() {
  const steps = ['odo', 'time', 'purpose', 'people', 'extras'];
  if (S.vehicle && S.vehicle.needSafety) steps.push('safety');
  return steps.concat(CONFIRM);
}

/* ───── 화면 전환 (안드로이드 뒤로가기 지원) ───── */
function paint(id, dir) {
  const [scr, step] = id.split(':');
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === scr));
  if (scr === 's-flow') showStep(step);
  const el = scr === 's-flow' ? $('.pane[data-step="' + step + '"]') : $('#' + scr);
  if (el && dir) {
    el.classList.remove('enter-fwd', 'enter-back');
    void el.offsetWidth;
    el.classList.add(dir === 'back' ? 'enter-back' : 'enter-fwd');
  }
  window.scrollTo(0, 0);
}
function show(id) {
  S.stack.push(id);
  history.pushState({ depth: S.stack.length }, '');
  paint(id, 'fwd');
}
function replace(id) {
  S.stack[S.stack.length - 1] = id;
  paint(id, 'fwd');
}
function resetTo(id) {
  S.stack = [id];
  history.replaceState({ depth: 1 }, '');
  paint(id, 'fwd');
}
function back() { history.back(); }
window.addEventListener('popstate', () => {
  if (S.stack.length > 1) S.stack.pop();
  paint(S.stack[S.stack.length - 1] || 's-home', 'back');
});
document.addEventListener('click', e => {
  if (e.target.closest('[data-back]')) back();
  if (e.target.closest('[data-rename]')) renderNames();
  if (e.target.closest('[data-mine]')) openMine();
  if (e.target.closest('[data-sched]')) openSched();
});

function fail(err) {
  $('#err-msg').textContent = err.message;
  resetTo('s-error');
}
function md(d) { return Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일'; }
function vib() { if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(8); }
function won(n) { return n === '' || n == null ? '' : Number(n).toLocaleString('ko-KR'); }

/* ───── 시작 ───── */
async function start() {
  resetTo('s-loading');
  try {
    S.boot = await api('bootstrap', {});
  } catch (e) { fail(e); return; }
  const qv = new URLSearchParams(location.search).get('v');
  S.target = S.boot.vehicles.some(v => v.no === qv) ? qv : null;
  const saved = store.get('vl_name');
  S.me = S.boot.staff.indexOf(saved) >= 0 ? { name: saved, external: false } : null;
  if (!S.me) { renderNames(); return; }
  enter();
}
$('#err-retry').onclick = start;

function enter() {
  $$('[data-name]').forEach(el => { el.textContent = S.me.name; });
  renderHome();
  if (S.target) openFlow(S.target);
}

/* ───── 이름 선택 ───── */
function renderNames() {
  const g = $('#name-grid');
  g.innerHTML = '';
  S.boot.staff.forEach(name => {
    const b = document.createElement('button');
    b.className = 'pick' + (S.me && !S.me.external && S.me.name === name ? ' on' : '');
    b.textContent = name;
    b.onclick = () => {
      vib();
      S.me = { name, external: false };
      store.set('vl_name', name);
      enter();
    };
    g.appendChild(b);
  });
  const other = document.createElement('button');
  other.className = 'pick other';
  other.textContent = '+ 기타 (보건관리국 외)';
  other.onclick = () => { $('#ext-name').value = ''; show('s-ext'); setTimeout(() => $('#ext-name').focus(), 50); };
  g.appendChild(other);
  resetTo('s-name');
}

$('#ext-next').onclick = () => {
  const name = $('#ext-name').value.trim();
  if (name.length < 2) { toast('이름을 두 글자 이상 써 주세요.', 'error'); return; }
  // 외부 사람은 폰에 기억하지 않는다
  store.del('vl_name');
  S.me = { name, external: true };
  enter();
};
$('#ext-name').addEventListener('keydown', e => { if (e.key === 'Enter') $('#ext-next').click(); });

/* ───── 차량 목록 ───── */
function renderHome() {
  const t = S.boot.today;
  $('#home-hello').textContent = S.me.name + '님,\n어떤 차를 타셨나요?';
  $('#home-hello').style.whiteSpace = 'pre-line';
  $('#home-date').textContent = md(t) + ' ' + weekday(t) + '요일';
  const all = $('#home-all');
  all.innerHTML = '';
  S.boot.vehicles.forEach(v => {
    const b = document.createElement('button');
    b.className = 'vcard';
    b.innerHTML = '<span class="plate lg">' + esc(v.no) + '</span><span class="grp">' + esc(v.group || '') + '</span>';
    b.onclick = () => { vib(); openFlow(v.no); };
    all.appendChild(b);
  });
  resetTo('s-home');
}

/* ───── 자동 저장 ───── */
let draftTimer;
function saveDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    if (!S.F || !S.vehicle) return;
    store.set(DRAFT_KEY, JSON.stringify({ v: S.vehicle.no, who: S.me.name, step: curStep() || 'odo', F: S.F, at: Date.now() }));
  }, 300);
}
function readDraft(vehicleNo) {
  try {
    const d = JSON.parse(store.get(DRAFT_KEY) || 'null');
    if (d && d.v === vehicleNo && d.who === S.me.name && Date.now() - d.at < 24 * 3600 * 1000 && d.F && d.F.cats && typeof d.step === 'string') return d;
  } catch (e) { /* 깨진 임시 저장은 무시 */ }
  return null;
}
function clearDraft() { clearTimeout(draftTimer); store.del(DRAFT_KEY); }

/* ───── 운행 기록 시작 ───── */
function blankTrip() {
  return {
    date: S.boot.today, endKm: '', depart: '', arrive: nowHM(), purpose: '',
    people: [],                       // [{name, kind: 'director'|'staff'|'external', time}]
    cats: { fuel: false, repair: false, damage: false, rent: false, etc: false },
    fuel: { amount: '', liters: '' },
    repair: { desc: '', amount: '' },
    dmg: { type: '', part: '', desc: '' },
    etc: { desc: '', amount: '' },
    safety: { extinguisher: '', baton: '', pouch: '', umbrella: '', hammer: '' },   // 'O' 있음 / 'X' 없음
    // 렌트차(사고·수리): 'start' 렌트차를 처음 탐, 'return' 수리 끝난 원래 차를 처음 탐
    rentMode: '', rentPlate: '', startKm: '', kp: 'end',
  };
}

async function openFlow(no) {
  show('s-loading');
  try {
    S.vehicle = await api('vehicleInfo', { vehicle: no });
  } catch (e) { back(); toast(e.message, 'error'); return; }
  $('#f-plate').textContent = S.vehicle.no;
  $('#f-who').textContent = S.me.name;
  const lv = S.vehicle;
  $('#f-last').textContent = lv.lastDrivers && lv.lastDrivers.length
    ? '전날주행: ' + lv.lastDrivers.join(', ') + (lv.lastDriveDate !== addDays(S.boot.today, -1) ? ' (' + Number(lv.lastDriveDate.slice(5, 7)) + '/' + Number(lv.lastDriveDate.slice(8)) + ')' : '')
    : '전날주행: 기록 없음';
  S.F = blankTrip();
  if (S.vehicle.needStartKm) S.F.kp = 'start';
  S.photos = [];
  S.receipt = null;
  S.returnToConfirm = false;
  $('#f-dmg-body').dataset.built = '';
  let startStep = 'odo';
  const draft = readDraft(S.vehicle.no);
  if (draft) {
    const cont = await ask('작성하던 기록이 있어요', '이어서 쓸까요?\n(사진은 다시 붙여야 해요)', [
      { label: '새로 쓰기', value: false }, { label: '이어서 쓰기', value: true, primary: true },
    ]);
    if (cont) { S.F = Object.assign(blankTrip(), draft.F); startStep = flowSteps().indexOf(draft.step) >= 0 ? draft.step : 'odo'; }
    else clearDraft();
  }
  replace('s-flow:odo');
  // 이어 쓰기면 앞 단계들을 기록에 쌓아 뒤로가기가 자연스럽게 되도록 한다
  const steps = flowSteps();
  for (let i = 1; i <= steps.indexOf(startStep); i++) show('s-flow:' + steps[i]);
}

/* ───── 단계 표시 ───── */
function showStep(name) {
  const steps = flowSteps();
  const i = steps.indexOf(name);
  const total = steps.length - 1;
  $$('#s-flow .pane').forEach(p => p.classList.toggle('hidden', p.dataset.step !== name));
  const label = $('.pane[data-step="' + name + '"] .step');
  if (label) label.textContent = (i + 1) + ' / ' + total;
  $('#f-progress').style.width = Math.min(100, ((i + 1) / total) * 100) + '%';
  $('#f-keypad').classList.toggle('hidden', name !== 'odo');
  ({ odo: drawOdo, time: drawTime, purpose: drawPurpose, people: drawPeople, extras: drawExtras, safety: drawSafety, confirm: drawConfirm })[name]();
  setNextLabel();
}
function curStep() { return (S.stack[S.stack.length - 1] || '').split(':')[1] || ''; }

function setNextLabel() {
  const n = curStep();
  const btn = $('#f-next');
  if (n === CONFIRM) btn.textContent = '제출하기';
  else if (S.returnToConfirm) btn.textContent = '확인 화면으로';
  else if (n === 'people' && !S.F.people.length) btn.textContent = '혼자 탔어요';
  else if (n === 'extras' && !Object.values(S.F.cats).some(Boolean)) btn.textContent = '없어요';
  else btn.textContent = '다음';
}

$('#f-next').onclick = () => {
  const n = curStep();
  if (n === CONFIRM) { submitTrip(); return; }
  const problem = checkStep(n);
  if (problem) { toast(problem, 'error'); return; }
  vib();
  saveDraft();
  if (S.returnToConfirm) { S.returnToConfirm = false; back(); return; }
  const steps = flowSteps();
  show('s-flow:' + steps[steps.indexOf(n) + 1]);
};

function checkStep(n) {
  const F = S.F;
  if (n === 'odo') {
    if (F.rentMode === 'start' && F.rentPlate.trim().length < 4) return '렌트차 번호를 써 주세요.';
    if (twoKm() && F.startKm === '') return '타기 전 주행누계를 입력하세요.';
    if (F.endKm === '') return twoKm() ? '내릴 때 주행누계를 입력하세요.' : '계기판 숫자를 입력하세요.';
    if (F.date > S.boot.today || F.date < addDays(S.boot.today, -S.boot.staffEditDays)) return '사용일자는 최근 ' + S.boot.staffEditDays + '일 안에서만 고를 수 있어요.';
    if (twoKm() && dist() < 0) return '내릴 때 숫자가 타기 전보다 작아요.';
    if (!twoKm() && dist() < 0 && F.date >= (S.vehicle.lastDate || '')) return '직전 기록보다 작아요. 계기판을 다시 확인하세요.';
  }
  if (n === 'time') {
    if (!F.depart || !F.arrive) return '출발·도착 시간을 입력하세요.';
    if (F.arrive < F.depart) return '도착시간이 출발시간보다 빨라요.';
  }
  if (n === 'purpose' && !F.purpose.trim()) return '어디를 다녀왔는지 적어 주세요.';
  if (n === 'people' && flowPeople && !flowPeople.flush()) return '이름을 두 글자 이상 써 주세요.';
  if (n === 'safety' && SAFETY_ITEMS.some(([k]) => !F.safety[k])) return '모든 항목에 있음/없음을 눌러 주세요.';
  if (n === 'extras') {
    const c = F.cats;
    if (c.fuel && !S.receipt) return '주유 영수증 사진을 찍어 주세요.';
    if (c.repair && !F.repair.desc.trim()) return '수리 내용을 입력하세요.';
    if (c.repair && !F.repair.amount) return '수리 금액을 입력하세요.';
    if (c.damage && !F.dmg.type) return '손상 종류를 골라 주세요.';
    if (c.damage && !F.dmg.part) return '손상 부위를 골라 주세요.';
    if (c.etc && !F.etc.desc.trim()) return '기타 내용을 입력하세요.';
  }
  return '';
}

/* ───── 1단계: 누계(키패드) ───── */
/** 타기 전·내릴 때 누계를 둘 다 쓰는 경우: 렌트 시작, 수리 끝난 차를 받음, 그 차의 첫 기록(시작누계가 빈 차) */
function twoKm() { return !!S.F.rentMode || !!S.vehicle.needStartKm; }
/** 오늘 주행: 위 경우에는 그 사람이 쓴 '타기 전 누계'부터 */
function dist() { return Number(S.F.endKm || 0) - (twoKm() ? Number(S.F.startKm || 0) : S.vehicle.prevKm); }

function drawRent() {
  const F = S.F;
  const r = S.vehicle.rental;
  const bar = $('#f-rent-bar');
  if (F.rentMode === 'start') {
    bar.innerHTML = '<div class="rent-on">🚙 사고·수리로 받은 렌트차를 타요<button type="button" data-rent="">취소</button></div>';
  } else if (F.rentMode === 'return') {
    bar.innerHTML = '<div class="rent-on ret">🔧 수리 끝난 ' + esc(S.vehicle.no) + '을 받았어요<button type="button" data-rent="">취소</button></div>';
  } else if (r) {
    bar.innerHTML = '<div class="rent-on">🚙 렌트차 ' + esc(r.plate) + ' 사용 중 (' + esc(md(r.startDate)) + '부터)<button type="button" data-rent="return">수리 끝난 차 받았어요</button></div>';
  } else {
    bar.innerHTML = (S.vehicle.needStartKm ? '<div class="rent-on first">📍 이 차의 첫 기록이에요. 타기 전 계기판 숫자도 써 주세요.</div>' : '') +
      '<button type="button" class="rent-btn" data-rent="start">🚙 사고·수리로 렌트차를 타나요? <b>렌트차 사용</b></button>';
  }
  $('#f-rent-fields').classList.toggle('hidden', !twoKm());
  $('#f-rent-plate').classList.toggle('hidden', F.rentMode !== 'start');
  $('#f-rent-plate').value = F.rentPlate;
  $('#f-start-lbl').textContent = F.rentMode === 'return' ? S.vehicle.no + ' 타기 전 주행누계' : F.rentMode ? '렌트차 타기 전 주행누계' : '타기 전 주행누계';
  const sv = $('#f-start-val');
  sv.textContent = F.startKm === '' ? '0' : Number(F.startKm).toLocaleString('ko-KR');
  sv.classList.toggle('ph', F.startKm === '');
  $('#f-start-box').classList.toggle('active', twoKm() && F.kp === 'start');
  $('#f-odo').classList.toggle('active', !twoKm() || F.kp === 'end');
  $('.pane[data-step="odo"]').classList.toggle('renting', twoKm());
}
$('#f-rent-bar').addEventListener('click', async e => {
  const b = e.target.closest('[data-rent]');
  if (!b) return;
  const mode = b.dataset.rent;
  if (mode === 'return') {
    const ok = await ask('수리 끝난 차를 받았나요?', S.vehicle.no + '을 다시 타기 시작해요.\n타기 전 계기판 숫자를 먼저 써 주세요.\n(맡긴 날부터 받은 날까지는 \'차량수리\'로 자동 기록돼요)', [
      { label: '아니요', value: false }, { label: '네, 받았어요', value: true, primary: true },
    ]);
    if (!ok) return;
  }
  vib();
  Object.assign(S.F, { rentMode: mode, startKm: '', kp: mode || S.vehicle.needStartKm ? 'start' : 'end' });
  if (!mode) S.F.rentPlate = '';
  drawOdo();
  saveDraft();
  if (mode === 'start') setTimeout(() => $('#f-rent-plate').focus(), 50);
});
$('#f-rent-plate').addEventListener('input', e => { S.F.rentPlate = e.target.value; saveDraft(); });
$('#f-start-box').onclick = () => { S.F.kp = 'start'; drawRent(); };
$('#f-odo').onclick = () => { if (twoKm()) { S.F.kp = 'end'; drawRent(); } };

function drawOdo() {
  const F = S.F;
  drawRent();
  $('#f-date-text').textContent = md(F.date) + ' (' + weekday(F.date) + ')' + (F.date === S.boot.today ? ' · 오늘' : '');
  const di = $('#f-date');
  di.value = F.date;
  di.max = S.boot.today;
  di.min = addDays(S.boot.today, -S.boot.staffEditDays);
  const val = $('#f-odo-val');
  val.textContent = F.endKm === '' ? '0' : Number(F.endKm).toLocaleString('ko-KR');
  val.classList.toggle('ph', F.endKm === '');
  const out = $('#f-dist');
  if (F.endKm === '') { out.className = 'dist'; out.innerHTML = ''; return; }
  const d = dist();
  if (d < 0) { out.className = 'dist bad'; out.innerHTML = '<span class="pill">직전 기록보다 작아요</span>'; }
  else if (d >= S.boot.longTripKm) { out.className = 'dist warn'; out.innerHTML = '<span class="pill">오늘 주행 ' + km(d) + ' km · 맞나요?</span>'; }
  else { out.className = 'dist good'; out.innerHTML = '<span class="pill">오늘 주행 ' + km(d) + ' km</span>'; }
}

function pressKey(k) {
  const F = S.F;
  const f = twoKm() && F.kp === 'start' ? 'startKm' : 'endKm';
  if (k === 'C') F[f] = '';
  else if (k === 'B') F[f] = String(F[f]).slice(0, -1);
  else if (String(F[f]).length < 7) F[f] = (String(F[f]) + k).replace(/^0+/, '');
  drawOdo();
  saveDraft();
}
$('#f-keypad').addEventListener('click', e => {
  const b = e.target.closest('[data-k]');
  if (!b) return;
  vib();
  pressKey(b.dataset.k);
});
document.addEventListener('keydown', e => {
  if (curStep() !== 'odo' || !$('#s-flow').classList.contains('on') || e.target.tagName === 'INPUT') return;
  if (/^\d$/.test(e.key)) pressKey(e.key);
  else if (e.key === 'Backspace') pressKey('B');
  else if (e.key === 'Enter') $('#f-next').click();
});
$('#f-date-btn').onclick = () => {
  const di = $('#f-date');
  di.classList.toggle('hidden');
  if (!di.classList.contains('hidden')) { try { di.showPicker(); } catch (e) { di.focus(); } }
};
$('#f-date').addEventListener('change', e => {
  if (e.target.value) S.F.date = e.target.value;
  e.target.classList.add('hidden');
  drawOdo();
  saveDraft();
});

/* ───── 2단계: 시간 ───── */
function drawTime() {
  $('#f-depart').value = S.F.depart;
  $('#f-arrive').value = S.F.arrive;
}
$('#f-depart').addEventListener('input', e => { S.F.depart = e.target.value; saveDraft(); });
$('#f-arrive').addEventListener('input', e => { S.F.arrive = e.target.value; saveDraft(); });

/* ───── 3단계: 운행내용 ───── */
function drawPurpose() { $('#f-purpose').value = S.F.purpose; drawSuggest(); }
$('#f-purpose').addEventListener('input', e => { S.F.purpose = e.target.value; saveDraft(); drawSuggest(); });

/** 지난달까지의 기록에서 운행내용 추천: 비어 있으면 이 차로 자주 간 곳, 치는 중이면 글자가 들어간 것 */
function drawSuggest() {
  const sg = S.vehicle.suggest || { vehicle: [], all: [] };
  const q = S.F.purpose.trim();
  const list = q ? sg.all.filter(x => x !== q && x.indexOf(q) >= 0).slice(0, 5) : sg.vehicle;
  const box = $('#f-suggest');
  box.innerHTML = list.length ? '<span class="lbl">' + (q ? '이전 기록에서 찾았어요' : '이 차로 자주 간 곳') + '</span>' : '';
  list.forEach(x => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = x;
    b.onclick = () => { vib(); S.F.purpose = x; $('#f-purpose').value = x; saveDraft(); drawSuggest(); };
    box.appendChild(b);
  });
}

/* ───── 4단계: 함께 탄 사람 ───── */
const PEOPLE_MARKUP =
  '<div class="people" data-p="list"></div>' +
  '<span class="sub-label">원장님</span><div class="chips" data-p="directors"></div>' +
  '<span class="sub-label">동승자</span><div class="chips" data-p="staff"></div>' +
  '<span class="sub-label">기타 (보건관리국 외)</span>' +
  '<div class="add-row"><input class="input" data-p="ext" maxlength="20" placeholder="이름 쓰고 추가" aria-label="보건관리국 외 동승자 이름"><button type="button" class="btn soft" data-p="ext-add">추가</button></div>';

/**
 * 함께 탄 사람 고르기(원장님·동승자·외부, 종일/오전/오후). 운행 4단계와 '내 기록 수정'에서 같이 쓴다.
 * state.people = [{name, kind: 'director'|'staff'|'external', time}]
 */
function peoplePicker(root, state, exclude, onChange) {
  root.innerHTML = PEOPLE_MARKUP;
  const r = k => $('[data-p="' + k + '"]', root);
  let justAdded = null;
  const has = name => state.people.some(p => p.name === name);
  const chips = (el, names, kind) => {
    el.innerHTML = '';
    names.forEach(name => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = name;
      b.setAttribute('aria-pressed', String(has(name)));
      b.onclick = () => {
        vib();
        if (has(name)) state.people = state.people.filter(p => p.name !== name);
        else { state.people.push({ name, kind, time: '종일' }); justAdded = name; }
        draw();
      };
      el.appendChild(b);
    });
  };
  const draw = () => {
    chips(r('directors'), S.boot.directors || [], 'director');
    chips(r('staff'), S.boot.staff.filter(n => n !== exclude), 'staff');
    const box = r('list');
    box.innerHTML = '';
    state.people.forEach(p => {
      const row = document.createElement('div');
      row.className = 'person' + (justAdded === p.name ? ' new' : '');
      row.innerHTML = '<span class="nm">' + esc(p.name) + '<small>' + (p.kind === 'director' ? '원장님' : p.kind === 'external' ? '외부' : '') + '</small></span>' +
        '<div class="seg" role="group" aria-label="' + esc(p.name) + ' 시간"></div><button type="button" class="x" aria-label="빼기">✕</button>';
      const seg = $('.seg', row);
      TIMES.forEach(t => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = t;
        b.setAttribute('aria-pressed', String(p.time === t));
        b.onclick = () => { p.time = t; draw(); };
        seg.appendChild(b);
      });
      $('.x', row).onclick = () => { state.people = state.people.filter(x => x !== p); draw(); };
      box.appendChild(row);
    });
    justAdded = null;
    onChange();
  };
  // 이름 칸에 써 두고 '추가'를 안 눌렀으면 다음으로 갈 때 넣어 준다
  const flush = () => {
    const name = r('ext').value.trim();
    if (!name) return true;
    if (name.length < 2) { toast('이름을 두 글자 이상 써 주세요.', 'error'); return false; }
    if (!has(name)) { state.people.push({ name, kind: 'external', time: '종일' }); justAdded = name; }
    r('ext').value = '';
    draw();
    return true;
  };
  r('ext-add').onclick = () => { vib(); flush(); };
  r('ext').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); flush(); } });
  draw();
  return { flush };
}

let flowPeople = null;
function drawPeople() {
  flowPeople = peoplePicker($('#f-people-box'), S.F, S.me.name, () => {
    saveDraft();
    if (curStep() === 'people') setNextLabel();
  });
}

/* ───── 5단계: 주유·수리·손상/파손·렌트·기타 ───── */
function chipPick(el, options, value, onPick) {
  el.innerHTML = '';
  options.forEach(o => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = o;
    b.setAttribute('aria-pressed', String(value === o));
    b.onclick = () => { vib(); onPick(value === o ? '' : o); };
    el.appendChild(b);
  });
}

/** 파손 입력칸(종류·부위·설명·사진) */
function damageForm(box, state, photos, onChange) {
  box.innerHTML = '<div class="chips" data-r="type" aria-label="종류"></div>' +
    '<div class="chips" data-r="part" aria-label="부위"></div>' +
    '<textarea class="input" data-r="desc" maxlength="500" placeholder="언제, 어떻게 생겼는지 (선택)" aria-label="손상 설명" style="min-height:84px"></textarea>' +
    '<div class="photos" data-r="photos"></div>' +
    '<input type="file" accept="image/*" capture="environment" class="hidden" data-r="file">';
  const r = k => $('[data-r="' + k + '"]', box);
  const draw = () => {
    chipPick(r('type'), DMG_TYPES, state.type, v => { state.type = v; draw(); onChange(); });
    chipPick(r('part'), DMG_PARTS, state.part, v => { state.part = v; draw(); onChange(); });
    const ph = r('photos');
    ph.innerHTML = '';
    photos.forEach((src, i) => {
      const slot = document.createElement('div');
      slot.className = 'slot';
      slot.innerHTML = '<img alt="첨부 사진"><button type="button" aria-label="사진 빼기">✕</button>';
      $('img', slot).src = src;
      $('button', slot).onclick = () => { photos.splice(i, 1); draw(); };
      ph.appendChild(slot);
    });
    if (photos.length < 3) {
      const add = document.createElement('button');
      add.type = 'button';
      add.innerHTML = '<svg class="i"><use href="#i-camera"/></svg>사진 ' + photos.length + '/3';
      add.style.cssText = 'width:84px;height:84px;border-radius:14px;border:1.5px dashed #c9d0d8;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;color:var(--muted);font-size:12px;font-weight:650;background:#fff';
      add.onclick = () => r('file').click();
      ph.appendChild(add);
    }
  };
  r('desc').value = state.desc || '';
  r('desc').addEventListener('input', e => { state.desc = e.target.value; onChange(); });
  r('file').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { photos.push(await shrinkImage(file)); draw(); } catch (err) { toast(err.message, 'error'); }
  });
  draw();
}

function drawExtras() {
  const F = S.F;
  const box = $('#f-cats');
  box.innerHTML = '';
  CATS.forEach(([key, ico, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cat';
    b.setAttribute('aria-pressed', String(F.cats[key]));
    b.innerHTML = '<span class="ico" aria-hidden="true">' + ico + '</span>' + label;
    b.onclick = () => {
      vib();
      F.cats[key] = !F.cats[key];
      drawExtras();
      saveDraft();
      if (F.cats[key]) {
        const body = $('.cat-body[data-cat="' + key + '"]');
        setTimeout(() => body.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
      }
    };
    box.appendChild(b);
  });
  $$('.cat-body').forEach(el => el.classList.toggle('hidden', !F.cats[el.dataset.cat]));
  drawReceipt();
  $('#f-repair-desc').value = F.repair.desc;
  $('#f-repair-amount').value = won(F.repair.amount);
  $('#f-etc-desc').value = F.etc.desc;
  $('#f-etc-amount').value = won(F.etc.amount);
  if (F.cats.damage) {
    renderDamages($('#f-dmg-history'), S.vehicle.damages);
    const body = $('#f-dmg-body');
    if (!body.dataset.built) { damageForm(body, F.dmg, S.photos, saveDraft); body.dataset.built = '1'; }
  }
  if (curStep() === 'extras') setNextLabel();
}

// 금액: 숫자만, 천 단위 쉼표
function moneyInput(sel, set) {
  $(sel).addEventListener('input', e => {
    const n = e.target.value.replace(/[^\d]/g, '').slice(0, 9);
    set(n);
    e.target.value = won(n);
    saveDraft();
  });
}
moneyInput('#f-repair-amount', n => { S.F.repair.amount = n; });
moneyInput('#f-etc-amount', n => { S.F.etc.amount = n; });

/** 주유 영수증 사진 한 장(금액·주유량은 서버에서 사진을 읽어 채운다) */
function drawReceipt() {
  const box = $('#f-receipt');
  box.innerHTML = '';
  if (S.receipt) {
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.innerHTML = '<img alt="주유 영수증"><button type="button" aria-label="사진 빼기">✕</button>';
    $('img', slot).src = S.receipt;
    $('button', slot).onclick = () => { S.receipt = null; drawReceipt(); };
    box.appendChild(slot);
  } else {
    const add = document.createElement('button');
    add.type = 'button';
    add.innerHTML = '<svg class="i"><use href="#i-camera"/></svg>영수증 찍기';
    add.style.cssText = 'width:120px;height:84px;border-radius:14px;border:1.5px dashed #c9d0d8;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:var(--muted);font-size:13px;font-weight:650;background:#fff';
    add.onclick = () => $('#f-receipt-file').click();
    box.appendChild(add);
  }
}
$('#f-receipt-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  // 영수증 글자를 읽어야 해서 파손 사진보다 크게 보낸다
  try { S.receipt = await shrinkImage(file, 1800, 0.85); drawReceipt(); } catch (err) { toast(err.message, 'error'); }
});
$('#f-repair-desc').addEventListener('input', e => { S.F.repair.desc = e.target.value; saveDraft(); });
$('#f-etc-desc').addEventListener('input', e => { S.F.etc.desc = e.target.value; saveDraft(); });

function renderDamages(box, list) {
  const open = list.filter(d => d.status !== '수리완료');
  const closed = list.filter(d => d.status === '수리완료');
  const item = d => '<div class="dmg"><div class="row"><span class="title">' + esc(d.type) + ' · ' + esc(d.part) + '</span>' +
    (d.status === '수리완료' ? '<span class="badge green">수리완료</span>' : '<span class="badge red">지금 있음</span>') + '</div>' +
    (d.desc ? '<div class="desc">' + esc(d.desc) + '</div>' : '') +
    '<div class="meta">' + esc(md(d.date)) + ' · ' + esc(d.reporter) + ' 신고' + (d.repairedAt ? ' · ' + esc(md(d.repairedAt)) + ' 수리' : '') + '</div>' +
    (d.photos.length ? '<button type="button" class="linkbtn" data-photos="' + esc(d.photos.join(',')) + '">사진 ' + d.photos.length + '장 보기</button><div class="thumbs"></div>' : '') +
    '</div>';
  box.className = 'mini-hist';
  if (!list.length) { box.innerHTML = '<div class="empty">이 차에 신고된 손상이 없어요</div>'; return; }
  box.innerHTML = '<span class="sub-label" style="margin:10px 0 0">이 차의 지난 이력</span>' +
    (open.length ? open.map(item).join('') : '<div class="empty">지금 남아 있는 손상은 없어요</div>') +
    (closed.length ? '<details class="past"><summary>수리 끝난 이력 ' + closed.length + '건 ›</summary>' + closed.map(item).join('') + '</details>' : '');
  $$('[data-photos]', box).forEach(btn => {
    btn.onclick = async () => {
      const wrap = btn.nextElementSibling;
      btn.disabled = true;
      btn.textContent = '불러오는 중…';
      try {
        for (const id of btn.dataset.photos.split(',')) {
          const src = await api('photo', { id });
          const img = document.createElement('img');
          img.src = src;
          img.alt = '파손 사진';
          img.onclick = () => showPhoto(src);
          wrap.appendChild(img);
        }
        btn.remove();
      } catch (e) { btn.disabled = false; btn.textContent = '다시 불러오기'; toast(e.message, 'error'); }
    };
  });
}

/* ───── 안전용품 점검(월말) ───── */
function drawSafety() {
  const box = $('#f-safety');
  box.innerHTML = '';
  SAFETY_ITEMS.forEach(([key, label, sub]) => {
    const row = document.createElement('div');
    row.className = 'safety-item';
    row.innerHTML = '<div><b>' + label + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</div><div class="seg" role="group" aria-label="' + label + '"></div>';
    [['O', '있음'], ['X', '없음']].forEach(([v, t]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = t;
      if (v === 'X') b.className = 'no';
      b.setAttribute('aria-pressed', String(S.F.safety[key] === v));
      b.onclick = () => { vib(); S.F.safety[key] = v; drawSafety(); saveDraft(); };
      $('.seg', row).appendChild(b);
    });
    box.appendChild(row);
  });
}

/* ───── 확인 ───── */
function personText(p) { return p.name + (p.time === '종일' ? '' : '(' + p.time + ')'); }

function drawConfirm() {
  const F = S.F;
  const c = F.cats;
  $('#c-dist').textContent = km(dist()) + ' km';
  const rows = [
    ['운전자', esc(S.me.name), ''],
    ['사용일자', esc(md(F.date)) + ' (' + weekday(F.date) + ')', 'odo'],
    ['계기판', (twoKm() ? km(F.startKm) + ' → ' : '') + km(F.endKm) + ' km', 'odo'],
    ['시간', esc(F.depart) + ' – ' + esc(F.arrive), 'time'],
    ['운행내용', esc(F.purpose), 'purpose'],
    ['함께 탄 사람', esc(F.people.map(personText).join(', ') || '없음'), 'people'],
  ];
  if (F.rentMode === 'start') rows.splice(1, 0, ['렌트차', esc(F.rentPlate.trim()) + ' (사고·수리)', 'odo']);
  else if (F.rentMode === 'return') rows.splice(1, 0, ['차량', '수리 끝난 ' + esc(S.vehicle.no) + ' 받음', 'odo']);
  else if (S.vehicle.rental) rows.splice(1, 0, ['렌트차', esc(S.vehicle.rental.plate), 'odo']);
  if (c.fuel) rows.push(['주유', '영수증 사진 (금액·주유량 자동)', 'extras']);
  if (c.repair) rows.push(['수리', esc(F.repair.desc) + ' · ' + won(F.repair.amount) + '원', 'extras']);
  if (c.damage) rows.push(['손상/파손', esc(F.dmg.type + ' · ' + F.dmg.part) + (S.photos.length ? ' · 사진 ' + S.photos.length + '장' : ''), 'extras']);
  if (c.rent) rows.push(['개인 렌트', '회사 차를 개인적으로 빌림', 'extras']);
  if (c.etc) rows.push(['기타', esc(F.etc.desc) + (F.etc.amount ? ' · ' + won(F.etc.amount) + '원' : ''), 'extras']);
  if (!Object.values(c).some(Boolean)) rows.push(['주유·기타', '없음', 'extras']);
  if (S.vehicle.needSafety) {
    const missing = SAFETY_ITEMS.filter(([k]) => F.safety[k] === 'X').map(([, l]) => l);
    rows.push(['안전용품', missing.length ? '<span style="color:var(--danger)">' + esc(missing.join(', ')) + ' 없음</span>' : '모두 있음', 'safety']);
  }
  const box = $('#c-rows');
  // 운전자는 이 화면에서 바꾸지 않는다(바꾸면 처음부터 다시 시작해야 함)
  box.innerHTML = rows.map(r => r[2]
    ? '<button type="button" class="r" data-go="' + r[2] + '"><span class="k">' + r[0] + '</span><span class="v">' + r[1] + '</span></button>'
    : '<div class="r"><span class="k">' + r[0] + '</span><span class="v">' + r[1] + '</span></div>').join('');
  $$('[data-go]', box).forEach(b => {
    b.onclick = () => {
      S.returnToConfirm = true;
      show('s-flow:' + b.dataset.go);
    };
  });
}

async function submitTrip() {
  const F = S.F;
  const c = F.cats;
  const btn = $('#f-next');
  const t = {
    deviceId: deviceId(), name: S.me.name, external: S.me.external,
    vehicle: S.vehicle.no, date: F.date, endKm: Number(F.endKm), depart: F.depart, arrive: F.arrive, purpose: F.purpose.trim(),
    directors: F.people.filter(p => p.kind === 'director').map(p => ({ name: p.name, time: p.time })),
    passengers: F.people.filter(p => p.kind !== 'director').map(p => ({ name: p.name, time: p.time, external: p.kind === 'external' })),
    receipt: c.fuel ? S.receipt : null,
    repairDesc: c.repair ? F.repair.desc.trim() : '', repairAmount: c.repair ? F.repair.amount : '',
    etcDesc: c.etc ? F.etc.desc.trim() : '', etcAmount: c.etc ? F.etc.amount : '',
    damage: c.damage ? { type: F.dmg.type, part: F.dmg.part, desc: F.dmg.desc.trim(), photos: S.photos } : null,
    safety: S.vehicle.needSafety ? F.safety : null,
  };
  if (F.rentMode === 'start') t.rentStart = { plate: F.rentPlate.trim(), startKm: Number(F.startKm) };
  if (F.rentMode === 'return') t.rentReturn = { returnKm: Number(F.startKm) };
  if (!F.rentMode && S.vehicle.needStartKm) t.firstStartKm = Number(F.startKm);
  const renting = F.rentMode === 'start' || (!F.rentMode && S.vehicle.rental);
  if (c.rent) t.rent = true;
  else if (!renting && isOffDay(t.date, S.boot.holidays)) {
    const rent = await askRent(t.date);
    if (rent === null) return;
    t.rent = rent;
  }
  if (dist() >= S.boot.longTripKm) {
    if (!(await askLong(dist()))) return;
    t.confirmLong = true;
  }
  btn.disabled = true;
  btn.textContent = '보내는 중…';
  try {
    let r;
    for (;;) {
      try {
        r = await api('submitTrip', t);
        break;
      } catch (e) {
        // 서버가 다시 계산해 보니 확인이 필요한 경우
        if (e.message === 'OFF_DAY') { const rent = await askRent(t.date); if (rent === null) return; t.rent = rent; continue; }
        if (e.message === 'LONG_TRIP') { if (!(await askLong(dist()))) return; t.confirmLong = true; continue; }
        if (e.message === 'START_KM') throw new Error('이 차의 첫 기록이라 타기 전 주행누계가 필요해요. 차량을 다시 골라 처음부터 써 주세요.');
        throw e;
      }
    }
    clearDraft();
    $('#done-title').textContent = '제출했어요';
    $('#done-body').textContent = S.vehicle.no + ' · ' + md(F.date) + ' · ' + S.me.name;
    $('#done-km').textContent = '오늘 주행 ' + km(r.distance) + ' km';
    $('#done-km').classList.remove('hidden');
    const fuel = r.fuel;
    $('#done-fuel').classList.toggle('hidden', !fuel);
    if (fuel) {
      $('#done-fuel').className = 'notice ' + (fuel.status === '자동' ? 'blue' : 'yellow');
      $('#done-fuel').textContent = fuel.status === '자동'
        ? '⛽ 영수증에서 ' + won(fuel.amount) + '원 · ' + fuel.liters + 'L를 읽었어요.'
        : '⛽ 영수증 글자를 다 읽지 못했어요. 관리자가 사진을 보고 채울게요.';
    }
    $('#done-warn').classList.toggle('hidden', !r.damageError);
    $('#done-warn').textContent = r.damageError ? '운행은 저장됐지만 손상 신고는 저장하지 못했어요(' + r.damageError + '). 관리자에게 말씀해 주세요.' : '';
    resetTo('s-done');
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    btn.disabled = false;
    setNextLabel();
  }
}

function askRent(date) {
  return ask('주말·공휴일 운행이에요', md(date) + ' (' + weekday(date) + ')\n회사 차를 개인적으로 빌린(개인 렌트) 운행인가요?', [
    { label: '취소', value: null },
    { label: '아니요, 업무 운행이에요', value: false },
    { label: '네, 개인 렌트예요', value: true, primary: true },
  ]);
}
function askLong(d) {
  return ask('주행거리를 확인해 주세요', '오늘 주행이 ' + km(d) + ' km로 계산됐어요.\n계기판 숫자가 맞나요?', [
    { label: '다시 확인할게요', value: false },
    { label: '네, 맞아요', value: true, primary: true },
  ]);
}

$('#done-ok').onclick = () => {
  S.target = null;
  S.vehicle = null;
  S.F = null;
  history.replaceState(null, '', location.pathname);
  if (S.me.external) S.me = null;
  start();
};

/* ───── 차량일정(관리자가 올린 배차표 사진) ───── */
async function openSched() {
  show('s-loading');
  let r;
  try { r = await api('schedule', {}); } catch (e) { back(); toast(e.message, 'error'); return; }
  replace('s-sched');
  const m = Number(r.month.slice(5)) + '월';
  $('#sc-title').textContent = m + ' 차량일정';
  const last = r.items.map(x => x.createdAt).sort().pop();
  $('#sc-meta').textContent = !r.items.length ? '아직 올라온 일정이 없어요.'
    : (r.fallback ? '이번 달 일정은 아직 안 올라와서 ' + m + ' 일정을 보여드려요. · ' : '')
      + Number(last.slice(5, 7)) + '월 ' + Number(last.slice(8, 10)) + '일 올림 · 두 손가락으로 확대해서 보세요';
  const box = $('#sc-list');
  box.innerHTML = '';
  for (const it of r.items) {
    const img = document.createElement('img');
    img.alt = m + ' 차량일정';
    box.appendChild(img);
    try {
      const src = await api('photo', { id: it.id });
      img.src = src;
      img.onclick = () => showPhoto(src);
    } catch (e) { img.alt = '사진을 불러오지 못했어요'; }
  }
}

/* ───── 내 기록 보기·수정 ───── */
async function openMine() {
  show('s-loading');
  try {
    S.mine = await api('myTrips', { name: S.me.name });
  } catch (e) { back(); toast(e.message, 'error'); return; }
  replace('s-mine');
  renderMine();
}

function mineMonths() {
  const t = S.boot.today;
  return [t.slice(0, 7), addDays(t.slice(0, 8) + '01', -1).slice(0, 7)];
}

function renderMine() {
  const months = mineMonths();
  const seg = $('#mine-month');
  seg.innerHTML = '';
  months.forEach((m, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = Number(m.slice(5)) + '월' + (i === 0 ? ' (이번 달)' : '');
    b.setAttribute('aria-pressed', String(S.mineMonth === i));
    b.onclick = () => { S.mineMonth = i; renderMine(); };
    seg.appendChild(b);
  });
  const list = S.mine.filter(t => t.date.slice(0, 7) === months[S.mineMonth]);
  const box = $('#mine-list');
  box.innerHTML = '';
  if (!list.length) { box.innerHTML = '<div class="empty">이 달에 내가 탄 기록이 없어요</div>'; return; }
  list.forEach(t => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mine-card';
    b.innerHTML = '<div class="row"><span class="when">' + esc(md(t.date)) + ' (' + weekday(t.date) + ')</span>' +
      '<span class="badge ' + (t.role === '운전자' ? 'blue' : '') + '">' + t.role + '</span>' +
      (t.kind === '렌트' ? '<span class="badge">렌트 ' + esc(t.rentPlate) + '</span>' : '') + '</div>' +
      '<div class="mid"><span class="plate">' + esc(t.vehicle) + '</span><span class="km">' + km(t.distance) + ' km</span>' +
      '<span class="muted small">' + esc(t.depart) + '–' + esc(t.arrive) + (t.role === '동승자' ? ' · ' + esc(t.driver) + ' 운전' : '') + '</span></div>' +
      '<div class="what">' + esc(t.purpose) + '</div>';
    b.onclick = () => openEdit(t);
    box.appendChild(b);
  });
}

/** "김아영(오후), 홍길동" + 원장님 문자열 → [{name, kind, time}] */
function parsePeople(t) {
  const out = [];
  const add = (str, isDirector) => String(str || '').split(',').map(x => x.trim()).filter(Boolean).forEach(x => {
    const m = /^(.*?)(?:\((오전|오후)\))?$/.exec(x);
    const name = m[1].trim();
    out.push({ name, time: m[2] || '종일', kind: isDirector ? 'director' : S.boot.staff.indexOf(name) >= 0 ? 'staff' : 'external' });
  });
  add(t.directors, true);
  add(t.passengers, false);
  return out;
}

function cleanLiters(v) {
  v = String(v).replace(/[^\d.]/g, '');
  const i = v.indexOf('.');
  if (i >= 0) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, '').slice(0, 3);
  return v.replace(/^(\d{3})\d+/, '$1');
}

let editPeople = null;
function openEdit(t) {
  S.edit = { t, people: parsePeople(t) };
  $('#e-plate').textContent = t.vehicle;
  $('#e-meta').textContent = t.role === '운전자' ? '내가 운전한 기록이에요.' : t.driver + '님이 운전하고 내가 동승한 기록이에요.';
  $('#e-date').value = t.date;
  $('#e-depart').value = t.depart;
  $('#e-arrive').value = t.arrive;
  $('#e-purpose').value = t.purpose;
  $('#e-km').value = km(t.endKm);
  $('#e-km').readOnly = !t.isLast;
  $('#e-km-box').classList.toggle('readonly', !t.isLast);
  $('#e-km-hint').textContent = t.isLast ? '마지막 기록이라 고칠 수 있어요' : '그 뒤에 다른 사람이 타서 관리자에게 요청하세요';
  $('#e-fuel-amount').value = won(t.fuelAmount);
  $('#e-fuel-liters').value = t.fuelLiters || '';
  $('#e-repair-desc').value = t.repairDesc || '';
  $('#e-repair-amount').value = won(t.repairAmount);
  $('#e-etc-desc').value = t.etcDesc || '';
  $('#e-etc-amount').value = won(t.etcAmount);
  $('#e-rent').checked = t.rent === 'Y';
  editPeople = peoplePicker($('#e-people'), S.edit, t.driver, () => {});
  show('s-edit');
}

['#e-km', '#e-fuel-amount', '#e-repair-amount', '#e-etc-amount'].forEach(sel => {
  $(sel).addEventListener('input', e => {
    const n = e.target.value.replace(/[^\d]/g, '').slice(0, 9);
    e.target.value = n ? Number(n).toLocaleString('ko-KR') : '';
  });
});
$('#e-fuel-liters').addEventListener('input', e => { e.target.value = cleanLiters(e.target.value); });

$('#e-save').onclick = async () => {
  const t = S.edit.t;
  if (!editPeople.flush()) return;
  const num = sel => $(sel).value.replace(/[^\d]/g, '');
  const ch = {
    date: $('#e-date').value, depart: $('#e-depart').value, arrive: $('#e-arrive').value, purpose: $('#e-purpose').value.trim(),
    directors: S.edit.people.filter(p => p.kind === 'director').map(p => ({ name: p.name, time: p.time })),
    passengers: S.edit.people.filter(p => p.kind !== 'director').map(p => ({ name: p.name, time: p.time, external: p.kind === 'external' })),
    fuelAmount: num('#e-fuel-amount'), fuelLiters: $('#e-fuel-liters').value.trim(),
    repairDesc: $('#e-repair-desc').value.trim(), repairAmount: num('#e-repair-amount'),
    etcDesc: $('#e-etc-desc').value.trim(), etcAmount: num('#e-etc-amount'),
    rent: $('#e-rent').checked,
  };
  if (t.isLast) ch.endKm = num('#e-km');
  const problem =
    !ch.date ? '사용일자를 고르세요.' :
    !ch.depart || !ch.arrive ? '출발·도착 시간을 입력하세요.' :
    ch.arrive < ch.depart ? '도착시간이 출발시간보다 빨라요.' :
    !ch.purpose ? '운행내용을 입력하세요.' :
    t.isLast && !ch.endKm ? '계기판 숫자를 입력하세요.' :
    !!ch.fuelAmount !== !!ch.fuelLiters ? '주유는 금액과 주유량을 모두 입력하세요.' :
    ch.fuelLiters && !/^\d{1,3}(\.\d{1,3})?$/.test(ch.fuelLiters) ? '주유량은 소수점 셋째 자리까지 입력하세요.' :
    !!ch.repairDesc !== !!ch.repairAmount ? '수리는 내용과 금액을 모두 입력하세요.' :
    ch.etcAmount && !ch.etcDesc ? '기타 내용을 입력하세요.' : '';
  if (problem) { toast(problem, 'error'); return; }
  const btn = $('#e-save');
  btn.disabled = true;
  btn.textContent = '저장하는 중…';
  try {
    const r = await api('editTrip', { deviceId: deviceId(), name: S.me.name, external: S.me.external, id: t.id, changes: ch });
    S.mine = await api('myTrips', { name: S.me.name });
    toast(r.changed ? '고쳤어요.' : '바뀐 내용이 없어요.');
    back();
    renderMine();
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '저장하기';
  }
};

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

start();
