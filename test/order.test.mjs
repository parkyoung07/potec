import assert from 'node:assert/strict';
import test from 'node:test';
import { onRequestPost as order } from '../functions/api/order.js';
import { onRequestPost as status } from '../functions/api/status.js';
import { onRequestGet as publicSettings } from '../functions/api/settings.js';
import { onRequest as authenticate } from '../functions/api/admin/_middleware.js';
import { onRequestPut as settings } from '../functions/api/admin/settings.js';
import { onRequestGet as orders, onRequestPatch as review, onRequestDelete as remove } from '../functions/api/admin/orders.js';
import { onRequestGet as image, onRequestPost as draft } from '../functions/api/admin/images.js';
import { onRequestPost as restore } from '../functions/api/admin/restore.js';
import { onRequestPost as aiPreview, PREVIEW_LIMIT } from '../functions/api/ai-preview.js';
import { mats, mouldings, papers, sizes, maxPhotoBytes } from '../site/js/catalog.js';
import { analyse, dpi, hamming } from '../site/js/photo.js';

const bytes = Uint8Array.of(255, 216, 255, 217);
const imageBlob = new Blob([bytes], { type: 'image/jpeg' });
const input = {
  template: 'family', selected: [0],
  customer: { name: '테스트 고객', phone: '010-5555-3827', email: 'private@example.test' },
  selections: { paper: papers[0].name, kelvin: '5000K', frame: mouldings[0].name, size: sizes[0].name, mat: mats[0].name },
  analysis: [{ label: '추천', group: 0, reason: '선명도·밝기·해상도 기준 충족' }],
  correction: [{ mode: 'auto', brightness: 3, contrast: 5 }],
  metrics: { analysisMs: 12, changedRecommendations: 0 },
  consent: { privacy: true }
};

function fakeBucket() {
  const objects = new Map();
  let etag = 0;
  return {
    objects,
    async put(key, value, options) {
      const current = objects.get(key);
      const condition = options?.onlyIf;
      if (condition?.etagDoesNotMatch === '*' && current) return null;
      if (condition?.etagMatches && condition.etagMatches !== current?.etag) return null;
      const blob = value instanceof Blob ? value : new Blob([value]);
      const object = {
        key, etag: String(++etag), customMetadata: options?.customMetadata,
        get body() { return blob.stream(); },
        async json() { return JSON.parse(await blob.text()); },
        arrayBuffer: () => blob.arrayBuffer()
      };
      objects.set(key, object);
      return object;
    },
    async get(key) { return objects.get(key) ?? null; },
    async delete(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
    },
    async list({ prefix }) {
      return { objects: [...objects.values()].filter(object => object.key.startsWith(prefix)), truncated: false };
    }
  };
}

const envFor = () => ({ ORDER_BUCKET: fakeBucket(), ADMIN_PASSWORD: 'test-password' });

function req(path, method, data, headers = {}) {
  return new Request(`https://example.test/api/${path}`, {
    method, headers: data instanceof FormData || data === undefined ? headers : {
      ...headers, 'Content-Type': 'application/json'
    },
    body: data instanceof FormData || data === undefined ? data : JSON.stringify(data)
  });
}

function admin(handler, env, path, method = 'GET', data) {
  const request = req(`admin/${path}`, method, data, {
    Authorization: 'Basic dGVzdA==',
    'X-Admin-Password': 'test-password'
  });
  return authenticate({ request, env, next: () => handler({ request, env }) });
}

function orderForm(payload, photos = [imageBlob]) {
  const form = new FormData();
  form.append('order', JSON.stringify(payload));
  for (const file of photos) form.append('photos', file, 'test.jpg');
  return form;
}

async function place(env, payload = input, address = '192.0.2.1') {
  const response = await order({
    env, request: req('order', 'POST', orderForm(payload), { 'CF-Connecting-IP': address })
  });
  assert.equal(response.status, 201);
  return (await response.json()).orderId;
}

const detail = async (env, id) => (await admin(orders, env, `orders?id=${id}`)).json();
const lookup = (env, orderId, lastFour = '3827', data = {}, address = '192.0.2.2') => status({
  env, request: req('status', 'POST', { orderId, lastFour, ...data }, { 'CF-Connecting-IP': address })
});

async function registerDraft(env, id, version) {
  const form = new FormData();
  form.append('orderId', id);
  form.append('version', version);
  form.append('image', imageBlob, 'draft.jpg');
  return admin(draft, env, 'images', 'POST', form);
}

test('접수 시 원본 바이트, 보정, 선별 및 성과를 저장한다', async () => {
  const env = envFor();
  const id = await place(env);
  assert.match(id, /^PT-\d{8}-[A-Z0-9]{4}$/);
  const record = await detail(env, id);
  assert.equal(record.status, '접수');
  assert.deepEqual(record.correction, input.correction);
  assert.deepEqual(record.analysis, input.analysis);
  assert.deepEqual(record.metrics, { ...input.metrics, photoCount: 1, totalBytes: 4 });
  assert.deepEqual(record.consent, { privacy: true, ai: false, retentionDays: 30 });
  const response = await admin(image, env, `images?id=${id}&photo=0`);
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
});

test('달력 주문은 액자·매트를 해당 없음으로 저장한다', async () => {
  const env = envFor();
  const photos = Array.from({ length: 12 }, () => imageBlob);
  const payload = {
    ...input, template: 'calendar', selected: Array.from({ length: 12 }, (_, index) => index),
    selections: { ...input.selections, frame: '해당 없음', mat: '해당 없음' },
    analysis: Array.from({ length: 12 }, () => input.analysis[0]),
    correction: Array.from({ length: 12 }, () => input.correction[0])
  };
  const response = await order({
    env, request: req('order', 'POST', orderForm(payload, photos), { 'CF-Connecting-IP': '192.0.2.9' })
  });
  assert.equal(response.status, 201);
  const record = await detail(env, (await response.json()).orderId);
  assert.equal(record.selections.frame, '해당 없음');
  assert.equal(record.selections.mat, '해당 없음');
  const framed = { ...input, selections: { ...input.selections, frame: '해당 없음' } };
  const rejected = await order({ env, request: req('order', 'POST', orderForm(framed), { 'CF-Connecting-IP': '192.0.2.9' }) });
  assert.equal(rejected.status, 400);
});

test('동의 누락, 필수 정보 누락, 사진 누락, honeypot, SVG를 거절한다', async () => {
  const env = envFor();
  for (const form of [
    orderForm({ ...input, consent: { privacy: false } }),
    orderForm({ ...input, customer: { name: '고객' } }),
    orderForm(input, []),
    orderForm({ ...input, honeypot: 'robot' }),
    orderForm(input, [new Blob(['<svg/>'], { type: 'image/svg+xml' })]),
    orderForm(input, [new Blob(['<svg/>'], { type: 'image/jpeg' })])
  ]) {
    assert.equal((await order({ env, request: req('order', 'POST', form) })).status, 400);
  }
  assert.equal(env.ORDER_BUCKET.objects.size, 0);
});

test('각 원본이 개별 한도여도 사진 총합 90MB 초과를 거절한다', async () => {
  const env = envFor();
  const large = new Blob([new Uint8Array(maxPhotoBytes)], { type: 'image/jpeg' });
  const response = await order({ env, request: req('order', 'POST', orderForm(input, Array(7).fill(large))) });
  assert.equal(response.status, 413);
  assert.match((await response.json()).message, /90MB/);
  assert.equal(env.ORDER_BUCKET.objects.size, 0);
});

test('IP별 하루 20건까지만 접수한다', async () => {
  const env = envFor();
  for (let i = 0; i < 20; i++) await place(env);
  const attempt = await order({
    env, request: req('order', 'POST', orderForm(input), { 'CF-Connecting-IP': '192.0.2.1' })
  });
  assert.equal(attempt.status, 429);
  await place(env, input, '192.0.2.3');
});

test('저장소가 없으면 503, 관리자 비밀값이나 전용 헤더가 없으면 401', async () => {
  assert.equal((await order({ request: req('order', 'POST', orderForm(input)), env: {} })).status, 503);
  const env = envFor();
  const next = () => assert.fail('인증을 통과하면 안 됩니다.');
  for (const headers of [{ Authorization: 'Bearer test-password' }, { 'X-Admin-Password': 'wrong' }]) {
    assert.equal((await authenticate({ request: req('admin/orders', 'GET', undefined, headers), env, next })).status, 401);
  }
  assert.equal((await admin(orders, { ...env, ADMIN_PASSWORD: '' }, 'orders')).status, 401);
});

test('시안 조회는 고객 정보를 제외하며 다른 연락처는 거절한다', async () => {
  const env = envFor();
  const id = await place(env);
  const response = await lookup(env, id);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { orderId: id, status: '접수', memo: '', hasDraft: false });
  const failure = await lookup(env, id, '9999');
  assert.equal(failure.status, 404);
  assert.doesNotMatch(await failure.text(), /private@example|010-|테스트 고객/);
});

test('시안 조회 실패를 접수번호별, IP별로 제한한다', async () => {
  const env = envFor();
  const id = await place(env);
  for (let i = 0; i < 5; i++) assert.equal((await lookup(env, id, '9999', {}, `192.0.2.${i + 10}`)).status, 404);
  assert.equal((await lookup(env, id, '9999', {}, '192.0.2.20')).status, 429);
  for (let i = 0; i < 20; i++) assert.equal((await lookup(env, `PT-20270101-${String(i).padStart(4, '0')}`)).status, 404);
  assert.equal((await lookup(env, 'PT-20270101-9999')).status, 429);
});

test('수정 요청 후 새 시안만 확정할 수 있다', async () => {
  const env = envFor();
  const id = await place(env);
  const initial = await detail(env, id);
  assert.equal((await registerDraft(env, id, initial.version)).status, 200);
  const first = await (await lookup(env, id)).json();
  assert.equal(first.status, '시안 도착');
  const picture = await lookup(env, id, '3827', { action: 'image', draftVersion: first.draftVersion });
  assert.equal(picture.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.deepEqual(new Uint8Array(await picture.arrayBuffer()), bytes);
  const revise = await lookup(env, id, '3827', { action: 'revise', notes: '밝기를 낮춰 주세요.', draftVersion: first.draftVersion });
  assert.equal((await revise.json()).status, '수정 요청');
  const changed = await detail(env, id);
  assert.equal(changed.revisionNotes, '밝기를 낮춰 주세요.');
  assert.equal((await registerDraft(env, id, changed.version)).status, 200);
  const second = await (await lookup(env, id)).json();
  assert.equal((await lookup(env, id, '3827', { action: 'confirm', draftVersion: first.draftVersion })).status, 409);
  const result = await lookup(env, id, '3827', { action: 'confirm', draftVersion: second.draftVersion });
  assert.equal((await result.json()).status, '확정');
});

test('설정은 HTTPS 링크만 저장하고 지정된 필드만 공개한다', async () => {
  const env = envFor();
  const config = { storeUrl: 'http://example.test/', kakaoUrl: '', email: 'help@example.test', phone: '', retentionDays: 60 };
  for (const storeUrl of [config.storeUrl, 'javascript:alert(1)', 'https://name:password@example.test']) {
    assert.equal((await admin(settings, env, 'settings', 'PUT', { ...config, storeUrl })).status, 400);
  }
  const valid = { ...config, storeUrl: 'https://example.test/' };
  assert.equal((await admin(settings, env, 'settings', 'PUT', { ...valid, ADMIN_PASSWORD: 'private' })).status, 200);
  assert.deepEqual(await (await publicSettings({ env })).json(), valid);
});

test('검수 성과 CSV는 개인정보와 수식 실행을 차단한다', async () => {
  const env = envFor();
  const id = await place(env);
  const { version } = await detail(env, id);
  assert.equal((await admin(review, env, 'orders', 'PATCH', {
    orderId: id, version, status: '검수 중', memo: '=2+2', manualMinutes: 10, reviewMinutes: 4.5, revisedCount: 1
  })).status, 200);
  const key = `orders/${id}.json`;
  const legacy = await (await env.ORDER_BUCKET.get(key)).json();
  legacy.metrics.manualMinutes = '\t=2+2';
  await env.ORDER_BUCKET.put(key, JSON.stringify(legacy));
  const csv = await (await admin(orders, env, 'orders?csv')).text();
  assert.doesNotMatch(csv, /테스트 고객|010-|private@example|PT-\d/);
  assert.match(csv, /"'\t=2\+2","4\.5","1"/);
});

test('주문 삭제 시 원본 및 현재·이전 시안까지 제거한다', async () => {
  const env = envFor();
  const id = await place(env);
  for (let i = 0; i < 2; i++) {
    const { version } = await detail(env, id);
    assert.equal((await registerDraft(env, id, version)).status, 200);
  }
  assert.equal((await admin(remove, env, `orders?id=${id}`, 'DELETE')).status, 200);
  assert.equal((await lookup(env, id)).status, 404);
  assert.equal((await admin(image, env, `images?id=${id}&photo=0`)).status, 404);
  assert.equal([...env.ORDER_BUCKET.objects.keys()].filter(key => /^(photos|orders)\//.test(key)).length, 0);
});

function previewForm(fields) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ template: 'family', style: 'paint', variant: 'oil', consent: 'true', ...fields })) {
    if (value !== undefined) form.set(key, value);
  }
  form.set('image', imageBlob, 'preview.jpg');
  return form;
}
const preview = (env, fields, address = '192.0.2.50') =>
  aiPreview({ env, request: req('ai-preview', 'POST', previewForm(fields), { 'CF-Connecting-IP': address }) });

test('AI 미리보기는 키·동의·스타일을 확인하고 하루 횟수를 제한한다', async t => {
  const env = envFor();
  const mockFetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(JSON.parse(options.body).contents[0].parts[1].text, /유화|한복/);
    return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/jpeg', data: Buffer.from(bytes).toString('base64') } }] } }] });
  });
  assert.equal((await preview(env)).status, 503);
  Object.assign(env, { GEMINI_API_KEY: 'mock-key', GEMINI_IMAGE_MODEL: 'mock-model' });
  assert.equal((await preview(env, { consent: 'false' })).status, 403);
  assert.equal((await preview(env, { style: 'attire', variant: 'suit' })).status, 400);  // 장수사진 전용
  assert.equal((await preview(env, { style: 'paint', variant: 'none' })).status, 400);
  assert.equal(mockFetch.mock.callCount(), 0);
  const ok = await preview(env);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('Content-Type'), 'image/jpeg');
  assert.equal((await preview(env, { template: 'longevity', style: 'attire', variant: 'hanbok' })).status, 200);
  for (let i = 2; i < PREVIEW_LIMIT; i++) assert.equal((await preview(env)).status, 200);
  assert.equal((await preview(env)).status, 429);
  assert.equal(mockFetch.mock.callCount(), PREVIEW_LIMIT);
});

test('AI 스타일 주문은 동의가 있어야 하고 사진별 스타일을 저장한다', async () => {
  const env = envFor();
  const styled = { ...input, ai: [{ style: 'paint', variant: 'watercolor' }] };
  const send = payload => order({ env, request: req('order', 'POST', orderForm(payload), { 'CF-Connecting-IP': '192.0.2.60' }) });
  assert.equal((await send(styled)).status, 400);
  assert.equal((await send({ ...styled, ai: [{ style: 'attire', variant: 'suit' }], consent: { privacy: true, ai: true } })).status, 400);
  const response = await send({ ...styled, consent: { privacy: true, ai: true } });
  assert.equal(response.status, 201);
  const record = await detail(env, (await response.json()).orderId);
  assert.deepEqual(record.ai, [{ style: 'paint', variant: 'watercolor' }]);
  assert.equal(record.consent.ai, true);
});

test('AI 미설정 및 동의 누락은 외부 호출 없이 중단한다', async t => {
  const mockFetch = t.mock.method(globalThis, 'fetch', () => assert.fail('외부 호출이 없어야 합니다.'));
  const env = envFor();
  const orderId = await place(env);
  const data = { orderId, photo: 0 };
  assert.equal((await admin(restore, env, 'restore', 'POST', data)).status, 503);
  Object.assign(env, { GEMINI_API_KEY: 'mock-key', GEMINI_IMAGE_MODEL: 'mock-model' });
  assert.equal((await admin(restore, env, 'restore', 'POST', data)).status, 403);
  assert.equal(mockFetch.mock.callCount(), 0);
});

test('동의한 복원 주문은 모의 Gemini 이미지를 비공개 시안 후보로 저장한다', async t => {
  const env = { ...envFor(), GEMINI_API_KEY: 'mock-key', GEMINI_IMAGE_MODEL: 'mock-model' };
  const orderId = await place(env, { ...input, template: 'restoration', consent: { privacy: true, ai: true } });
  const encoded = Buffer.from(bytes).toString('base64');
  const mockFetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/mock-model:generateContent');
    assert.equal(options.headers['x-goog-api-key'], 'mock-key');
    const [part, prompt] = JSON.parse(options.body).contents[0].parts;
    assert.equal(part.inlineData.data, encoded);
    assert.match(prompt.text, /얼굴 형태/);
    assert.match(JSON.parse(options.body).generationConfig.imageConfig.imageSize, /^(2K|4K)$/);
    return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/jpeg', data: encoded } }] } }] });
  });
  const response = await admin(restore, env, 'restore', 'POST', { orderId, photo: 0 });
  assert.equal(response.status, 201);
  const { candidate } = await response.json();
  assert.equal(mockFetch.mock.callCount(), 1);
  const publicOrder = await (await lookup(env, orderId)).json();
  assert.equal(publicOrder.hasDraft, false);
  const privateImage = await admin(image, env, `images?id=${orderId}&candidate=${candidate}`);
  assert.deepEqual(new Uint8Array(await privateImage.arrayBuffer()), bytes);
  assert.equal((await admin(remove, env, `orders?id=${orderId}`, 'DELETE')).status, 200);
  assert.equal([...env.ORDER_BUCKET.objects.keys()].some(key => key.startsWith('photos/')), false);
});

test('선별은 거리에 따라 묶고 인쇄 크기에 따른 DPI를 계산한다', () => {
  const sharp = { width: 2100, height: 1500, hash: '0'.repeat(64), sharpness: 250, mean: 130 };
  const blurred = { ...sharp, hash: '1' + '0'.repeat(63), sharpness: 20, mean: 50 };
  const different = { ...sharp, hash: '1'.repeat(64) };
  assert.equal(hamming(sharp.hash, blurred.hash), 1);
  assert.equal(dpi(sharp, [5, 7]), 300);
  const result = analyse([blurred, sharp, different, {}].map(stats => ({ stats: stats.hash ? stats : null })), [5, 7]);
  assert.equal(result.entries[0].label, '비슷한 사진');
  assert.match(result.entries[0].reason, /2번 사진 우선 추천.*흐림.*어두움/);
  assert.deepEqual(result.preferred.slice(0, 2), [1, 2]);
  assert.equal(analyse([{ stats: sharp }], [16, 20]).entries[0].label, '확인 필요');
});

test('2027년 달력은 월별 첫 요일과 말일을 계산한다', async () => {
  const { calendarMonth } = await import('../site/js/catalog.js');
  assert.deepEqual(Array.from({ length: 12 }, (_, month) => calendarMonth(2027, month).days),
    [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  assert.deepEqual(Array.from({ length: 12 }, (_, month) => calendarMonth(2027, month).offset),
    [5, 1, 1, 4, 6, 2, 4, 0, 3, 5, 1, 3]);
});

test('사진 삭제 중 장애가 나면 공개 접근을 막고 작업자가 재시도할 수 있다', async t => {
  const env = envFor();
  const id = await place(env);
  const deletion = t.mock.method(env.ORDER_BUCKET, 'delete', async () => { throw new Error('R2 failure'); });
  assert.equal((await admin(remove, env, `orders?id=${id}`, 'DELETE')).status, 503);
  assert.equal((await lookup(env, id)).status, 404);
  const list = await (await admin(orders, env, 'orders')).json();
  assert.equal(list[0].deleting, true);
  deletion.mock.restore();
  assert.equal((await admin(remove, env, `orders?id=${id}`, 'DELETE')).status, 200);
  assert.equal([...env.ORDER_BUCKET.objects.keys()].some(key => key.startsWith('photos/')), false);
});
