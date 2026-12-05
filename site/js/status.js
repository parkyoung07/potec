import { byId, contactLinks, element, link, request } from './ui.js';

const idField = byId('order-number');
const lastFourField = byId('last-four');
const notice = byId('lookup-notice');
const result = byId('result');
const controls = ['search', 'confirm', 'revise'].map(byId);
let credentials;
let order;
let draftUrl;
let draftReady = false;
let busy = false;

idField.value = new URL(location.href).searchParams.get('orderId')?.slice(0, 16) ?? '';

function clearResult() {
  result.hidden = true;
  if (draftUrl) URL.revokeObjectURL(draftUrl);
  draftUrl = undefined;
  draftReady = false;
  byId('draft').replaceChildren();
  byId('revision-notes').value = '';
  credentials = undefined;
  order = undefined;
}

async function operation(action) {
  if (busy) return;
  busy = true;
  for (const control of controls) control.disabled = true;
  notice.textContent = '';
  try {
    await action();
  } catch (error) {
    notice.textContent = error.message || '다시 시도해 주세요.';
  } finally {
    busy = false;
    for (const control of controls) control.disabled = false;
  }
}

function statusRequest(data) {
  return request('/api/status', { method: 'POST', data: { ...credentials, ...data } });
}

async function render(next, refreshImage) {
  order = next;
  byId('status').textContent = next.status;
  byId('memo').textContent = next.memo;
  byId('memo').hidden = !next.memo;
  byId('decision').hidden = true;
  const contacts = byId('contacts');
  contacts.hidden = !['확정', '제작 중', '발송 완료'].includes(next.status);
  contacts.replaceChildren();
  result.hidden = false;
  if (next.hasDraft && refreshImage) {
    const response = await statusRequest({ action: 'image', draftVersion: next.draftVersion });
    draftUrl = URL.createObjectURL(await response.blob());
    const img = element('img');
    img.alt = '주문 시안';
    img.src = draftUrl;
    const download = link('시안 내려받기', draftUrl);
    download.download = '포텍 시안';
    byId('draft').append(img, download);
    try {
      await img.decode();
      draftReady = true;
    } catch {
      img.replaceWith(element('p', '시안 이미지를 열 수 없습니다. 주문 상담 채널에 문의해 주세요.'));
    }
  }
  byId('decision').hidden = next.status !== '시안 도착' || !draftReady;
  if (!contacts.hidden) {
    const settings = await (await request('/api/settings')).json();
    contactLinks(contacts, settings, next.orderId);
  }
}

byId('lookup').addEventListener('submit', event => {
  event.preventDefault();
  void operation(async () => {
    clearResult();
    credentials = { orderId: idField.value.trim().toUpperCase(), lastFour: lastFourField.value };
    const next = await (await statusRequest({})).json();
    await render(next, true);
  });
});

byId('confirm').addEventListener('click', () => operation(async () => {
  if (!order || !window.confirm('현재 시안을 확정할까요?')) return;
  const next = await (await statusRequest({ action: 'confirm', draftVersion: order.draftVersion })).json();
  await render(next, false);
}));

byId('revision').addEventListener('submit', event => {
  event.preventDefault();
  void operation(async () => {
    if (!order) return;
    const next = await (await statusRequest({
      action: 'revise', notes: byId('revision-notes').value, draftVersion: order.draftVersion
    })).json();
    byId('revision-notes').value = '';
    await render(next, false);
  });
});
