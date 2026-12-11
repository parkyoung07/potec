import { statuses, templates, maxPhotoBytes, aiStyles } from './catalog.js';
import { loadImage, original, renderCorrection } from './photo.js';
import { byId, button, download, element, request } from './ui.js';

const key = 'potec.admin.password';
const notice = byId('admin-notice');
const metricKeys = ['manualMinutes', 'reviewMinutes', 'revisedCount'];
const settingsFields = { storeUrl: 'storeUrl', kakaoUrl: 'kakaoUrl', email: 'settings-email', phone: 'settings-phone', retentionDays: 'retentionDays' };
let password = sessionStorage.getItem(key) ?? '';
let order;
let busy = false;
const urls = new Set();

for (const status of statuses) {
  byId('filter').append(new Option(status));
  byId('admin-status').append(new Option(status));
}

async function api(path, options = {}) {
  return request(`/api/admin/${path}`, { ...options, headers: { 'X-Admin-Password': password } });
}

function clearImages() {
  for (const url of urls) URL.revokeObjectURL(url);
  urls.clear();
  byId('photo-view').replaceChildren();
  byId('admin-draft').replaceChildren();
}

function logout() {
  sessionStorage.removeItem(key);
  password = '';
  order = null;
  clearImages();
  byId('details').replaceChildren();
  byId('order-list').replaceChildren();
  byId('admin-photos').replaceChildren();
  byId('restore').replaceChildren();
  byId('review').reset();
  byId('draft-form').reset();
  byId('settings-form').reset();
  byId('login').hidden = false;
  byId('workspace').hidden = true;
}

async function operate(control, action) {
  if (busy) return;
  busy = true;
  if (control) control.disabled = true;
  notice.textContent = '';
  try {
    await action();
  } catch (error) {
    if (error.status === 401) logout();
    notice.textContent = error.message || '다시 시도해 주세요.';
  } finally {
    busy = false;
    if (control) control.disabled = false;
  }
}

function show(section) {
  if (section !== 'detail') {
    order = null;
    clearImages();
  }
  for (const id of ['orders', 'detail', 'settings-form']) byId(id).hidden = section !== id;
}

async function listOrders() {
  const filter = byId('filter').value;
  const records = await (await api(`orders?status=${encodeURIComponent(filter)}`)).json();
  show('orders');
  const list = byId('order-list');
  list.replaceChildren();
  if (!records.length) list.append(element('p', '해당 주문이 없습니다.'));
  for (const item of records) {
    const card = element('div');
    card.className = 'card row';
    const open = button(item.deleting ? '삭제 재시도' : item.orderId, () => operate(open, async () => {
      if (item.deleting) {
        if (window.confirm(`${item.orderId}의 사진 삭제를 다시 시도할까요?`)) await deleteOrder(item.orderId);
      } else {
        await openOrder(item.orderId);
      }
    }));
    card.append(open, element('span', `${item.deleting ? item.orderId + ' · 삭제 진행 중' : item.status} · ${new Date(item.receivedAt).toLocaleString('ko-KR')}`),
      element('span', templates[item.template]?.[0] ?? '이전 주문'));
    list.append(card);
  }
}

function row(list, title, value) {
  if (value === undefined || value === null || value === '') return;
  const item = element('div');
  item.append(element('dt', title), element('dd', value));
  list.append(item);
}

function imagePath(query = {}) {
  return 'images?' + new URLSearchParams({ id: order.orderId, ...query });
}

async function getImage(query) {
  return (await api(imagePath(query))).blob();
}

function displayBlob(blob, alt) {
  const url = URL.createObjectURL(blob);
  urls.add(url);
  const img = element('img');
  img.alt = alt;
  img.src = url;
  return img;
}

function releaseImages(container) {
  for (const img of container.querySelectorAll('img')) {
    URL.revokeObjectURL(img.src);
    urls.delete(img.src);
  }
  container.replaceChildren();
}

async function viewOriginal(index) {
  const photo = order.photos[index];
  const blob = await getImage({ photo: index });
  const panel = byId('photo-view');
  releaseImages(panel);
  const img = displayBlob(blob, photo.name);
  panel.append(element('h2', photo.name), img);
  img.addEventListener('error', () => {
    img.replaceWith(element('p', '이 브라우저에서 열 수 없습니다. 원본을 내려받아 확인해 주세요.'));
    URL.revokeObjectURL(img.src);
    urls.delete(img.src);
  }, { once: true });
}

async function viewCorrected(index, save) {
  const photo = order.photos[index];
  const blob = await getImage({ photo: index });
  const url = URL.createObjectURL(blob);
  try {
    let image;
    try {
      image = await loadImage(url);
    } catch {
      throw new Error('이 브라우저에서 사진을 열 수 없습니다. 원본을 내려받아 보정해 주세요.');
    }
    const correction = order.correction?.[index] ?? original;
    const canvas = renderCorrection(image, correction, save ? Infinity : 850);
    if (save) {
      const output = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!output) throw new Error('보정 파일을 만들 수 없습니다.');
      download(output, `${photo.name.replace(/\.[^.]+$/, '')}-보정.png`);
    } else {
      const panel = byId('photo-view');
      releaseImages(panel);
      panel.append(element('h2', `${photo.name} · 보정 적용`), canvas);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

function photoCards() {
  const container = byId('admin-photos');
  container.replaceChildren();
  const draftSource = order.selected ?? [];
  order.photos.forEach((photo, index) => {
    const card = element('div');
    card.className = 'card photo-card';
    const analysis = order.analysis?.[index];
    const position = draftSource.indexOf(index);
    card.append(element('strong', `${index + 1}. ${photo.name}`));
    if (position !== -1) card.append(element('p', `고객 선택 순서 ${position + 1}`));
    if (analysis) card.append(element('p', `${analysis.label} · ${analysis.reason}`));
    const correction = order.correction?.[index] ?? original;
    const modes = { original: '원본', auto: '자동', mono: '흑백' };
    card.append(element('p', `보정 ${modes[correction.mode]} · 밝기 ${correction.brightness} · 대비 ${correction.contrast}`));
    const ai = order.ai?.[index];
    if (ai && ai.style !== 'original' && aiStyles[ai.style]) {
      const style = aiStyles[ai.style];
      card.append(element('p', `AI 스타일: ${style.name}${style.variants ? ` · ${style.variants[ai.variant]?.[0] ?? ''}` : ''}`));
    }
    for (const [title, action] of [
      ['원본 보기', () => viewOriginal(index)],
      ['원본 내려받기', async () => download(await getImage({ photo: index, download: '' }), photo.name)],
      ['보정 적용본 보기', () => viewCorrected(index, false)],
      ['보정 적용본 내려받기', () => viewCorrected(index, true)]
    ]) {
      const control = button(title, () => operate(control, action));
      card.append(control);
    }
    container.append(card);
  });
}

async function registerDraft(file, candidate) {
  const form = new FormData();
  form.set('orderId', order.orderId);
  form.set('version', order.version);
  if (file) form.set('image', file);
  if (candidate) form.set('candidate', candidate);
  const id = order.orderId;
  await api('images', { method: 'POST', body: form });
  await openOrder(id);
  notice.textContent = '시안을 등록했습니다.';
}

function restorationControls() {
  const container = byId('restore');
  container.replaceChildren();
  if (!order.restoreConfigured) {
    container.append(element('p', 'AI 후보를 생성하려면 GEMINI_API_KEY와 GEMINI_IMAGE_MODEL을 설정해 주세요.'));
  } else if (!order.consent?.ai) {
    container.append(element('p', '이 주문에는 AI 처리 동의가 없습니다.'));
  } else {
    const source = element('select');
    source.setAttribute('aria-label', 'AI로 처리할 원본');
    const indices = order.selected ?? order.photos.map((_, index) => index);
    source.append(...indices.map(index => new Option(order.photos[index].name, index)));
    const restore = button('AI 후보 생성(고객이 고른 스타일)', () => operate(restore, async () => {
      const id = order.orderId;
      notice.textContent = 'AI 후보를 생성하고 있습니다. 1분 정도 걸릴 수 있습니다.';
      await api('restore', { method: 'POST', data: { orderId: id, photo: Number(source.value) } });
      await openOrder(id);
      notice.textContent = 'AI 후보를 저장했습니다.';
    }));
    container.append(source, restore);
  }
  for (const [index, candidate] of Object.keys(order.candidates ?? {}).entries()) {
    const card = element('div');
    card.className = 'card stack';
    const show = button('후보 보기', () => operate(show, async () => {
      releaseImages(card);
      card.append(displayBlob(await getImage({ candidate }), 'AI 후보'));
    }));
    const use = button('이 후보를 시안으로 등록', () => operate(use, async () => {
      if (window.confirm('이 후보를 고객 시안으로 등록할까요?')) await registerDraft(null, candidate);
    }));
    card.append(element('p', `AI 후보 ${index + 1}`), show, use);
    container.append(card);
  }
}

async function openOrder(id) {
  const record = await (await api(`orders?id=${encodeURIComponent(id)}`)).json();
  clearImages();
  order = record;
  show('detail');
  const detail = byId('details');
  detail.replaceChildren();
  byId('detail-heading').textContent = id;
  byId('detail-heading').focus();
  byId('draft-form').reset();
  for (const [title, value] of [
    ['접수 시간', new Date(record.receivedAt).toLocaleString('ko-KR')],
    ['이름', record.customer.name], ['연락처', record.customer.phone],
    ['이메일', record.customer.email], ['고객 요청', record.customer.notes],
    ['수정 요청', record.revisionNotes], ['템플릿', templates[record.template]?.[0]],
    ['개인정보 동의', record.consent?.privacy === true ? '동의' : '기록 없음'],
    ['사진 보관', record.consent?.retentionDays && `${record.consent.retentionDays}일`],
    ['AI 처리 동의', record.consent?.ai ? '동의' : '동의 없음']
  ]) row(detail, title, value);
  const labels = {
    paper: '용지', size: '크기', frame: '액자', mat: '매트', kelvin: '색온도', resolution: '해상도',
    space: '설치 공간', mood: '분위기', caption: '기념 문구', engine: '엔진', warranty: '보증', platform: '플랫폼'
  };
  for (const [field, label] of Object.entries(labels)) row(detail, label, record.selections?.[field]);
  for (const [field, label] of [
    ['photoCount', '사진 수'], ['totalBytes', '총 용량 (바이트)'],
    ['analysisMs', '자동 선별 시간 (ms)'], ['changedRecommendations', '추천 변경 수']
  ]) row(detail, label, record.metrics?.[field]);
  for (const field of metricKeys) byId(field).value = record.metrics?.[field] ?? '';
  byId('admin-status').value = record.status ?? '접수';
  byId('admin-memo').value = record.memo ?? '';
  photoCards();
  restorationControls();
  if (record.draft) {
    const view = button('등록된 시안 보기', () => operate(view, async () => {
      const panel = byId('admin-draft');
      releaseImages(panel);
      panel.append(displayBlob(await getImage({}), '등록된 시안'));
    }));
    byId('admin-draft').append(view);
  } else {
    byId('admin-draft').append(element('p', '등록된 시안이 없습니다.'));
  }
}

async function deleteOrder(id) {
  await api(`orders?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  await listOrders();
  notice.textContent = '주문과 사진을 삭제했습니다.';
}

function bindClick(id, action) {
  const control = byId(id);
  control.addEventListener('click', () => operate(control, action));
}

function bindSubmit(form, control, action) {
  byId(form).addEventListener('submit', event => {
    event.preventDefault();
    void operate(byId(control), action);
  });
}

async function login() {
  await listOrders();
  sessionStorage.setItem(key, password);
  byId('password').value = '';
  byId('login').hidden = true;
  byId('workspace').hidden = false;
}

bindSubmit('login', 'login-button', async () => {
  password = byId('password').value;
  await login();
});
bindClick('logout', logout);
bindClick('show-orders', listOrders);
byId('filter').addEventListener('change', () => operate(null, listOrders));
bindClick('show-settings', async () => {
  const settings = await (await api('settings')).json();
  show('settings-form');
  for (const [key, id] of Object.entries(settingsFields)) byId(id).value = settings[key];
});
bindClick('csv', async () => download(await (await api('orders?csv')).blob(), 'potec-metrics.csv'));
bindSubmit('settings-form', 'save-settings', async () => {
  const data = Object.fromEntries(Object.entries(settingsFields).map(([key, id]) => [key, byId(id).value]));
  data.retentionDays = Number(data.retentionDays);
  await api('settings', { method: 'PUT', data });
  notice.textContent = '안내 설정을 저장했습니다.';
});
bindSubmit('review', 'save-review', async () => {
  const { orderId, version } = order;
  const metrics = Object.fromEntries(metricKeys.map(key => [key, byId(key).value === '' ? null : Number(byId(key).value)]));
  await api('orders', { method: 'PATCH', data: {
    orderId, version, ...metrics, status: byId('admin-status').value, memo: byId('admin-memo').value
  } });
  await openOrder(orderId);
  notice.textContent = '검수 기록을 저장했습니다.';
});
bindSubmit('draft-form', 'upload-draft', async () => {
  const file = byId('draft-file').files[0];
  if (!file || file.size > maxPhotoBytes) throw new Error('15MB 이하의 시안을 선택해 주세요.');
  await registerDraft(file);
});
bindClick('delete', async () => {
  if (order && window.confirm(`${order.orderId} 주문과 사진을 모두 삭제할까요?`)) await deleteOrder(order.orderId);
});
if (password) void operate(null, login);
