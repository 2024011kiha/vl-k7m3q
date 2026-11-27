// 직원 앱·관리자 화면 공통
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 사생활 보호 모드 등 */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* 무시 */ } },
};

function deviceId() {
  let id = store.get('vl_device');
  if (!id) {
    id = (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')).toLowerCase();
    store.set('vl_device', id);
  }
  return id;
}

class ApiError extends Error {}

async function api(action, payload = {}, extra = {}) {
  const cfg = window.APP_CONFIG;
  let res;
  try {
    res = await fetch(cfg.API_URL, {
      method: 'POST',
      body: JSON.stringify(Object.assign({ appKey: cfg.APP_KEY, action, payload }, extra)),
    });
  } catch (e) {
    throw new ApiError('인터넷 연결을 확인하세요. 신호가 약한 곳이면 밖으로 나와 다시 시도하세요.');
  }
  let j;
  try { j = await res.json(); } catch (e) { throw new ApiError('서버 응답을 읽지 못했습니다. 잠시 후 다시 시도하세요.'); }
  if (!j.ok) throw new ApiError(j.error);
  return j.data;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function km(n) {
  return n === '' || n == null ? '' : Number(n).toLocaleString('ko-KR');
}

function ymd(d) {
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return ymd(new Date(y, m - 1, d + n));
}

function weekday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return '일월화수목금토'[new Date(y, m - 1, d).getDay()];
}

function isOffDay(dateStr, holidays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay();
  return dow === 0 || dow === 6 || holidays.indexOf(dateStr) >= 0;
}

function nowHM() {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

let toastTimer;
function toast(msg, kind) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = msg;
  el.className = 'show ' + (kind || '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, 3200);
}

/** 확인 대화상자. buttons: [{label, value, primary}] → 누른 버튼의 value */
function ask(title, body, buttons) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><h3></h3><p></p><div class="modal-btns"></div></div>';
    $('h3', wrap).textContent = title;
    $('p', wrap).textContent = body;
    buttons.forEach(b => {
      const btn = document.createElement('button');
      btn.className = 'btn ' + (b.primary ? 'primary' : '');
      btn.textContent = b.label;
      btn.onclick = () => { wrap.remove(); resolve(b.value); };
      $('.modal-btns', wrap).appendChild(btn);
    });
    document.body.appendChild(wrap);
  });
}

/** 사진을 긴 변 1280px JPEG로 줄인다 */
function shrinkImage(file, max = 1280, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('사진을 읽지 못했습니다.')); };
    img.src = url;
  });
}

function showPhoto(dataUrl) {
  const wrap = document.createElement('div');
  wrap.className = 'photo-view';
  wrap.innerHTML = '<img alt="파손 사진"><button class="btn" aria-label="닫기">닫기</button>';
  $('img', wrap).src = dataUrl;
  wrap.onclick = () => wrap.remove();
  document.body.appendChild(wrap);
}
