import assert from 'node:assert/strict';
import test from 'node:test';
import { onRequestPost } from '../functions/api/order.js';

const endpoint = 'https://example.test/api/order';
const order = {
  customer: { name: '테스트 고객', phone: '010-0000-0000' },
  selections: { paper: '포토 라그', kelvin: '5000K', frame: '우드' }
};

function fakeBucket() {
  const objects = new Map();
  return {
    objects,
    async put(key, value, options) {
      if (options?.onlyIf?.etagDoesNotMatch === '*' && objects.has(key)) return null;
      objects.set(key, value);
      return { key };
    },
    async delete(keys) {
      keys.forEach(key => objects.delete(key));
    }
  };
}

function jsonRequest(payload) {
  return new Request(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

test('multipart 주문과 사진을 R2에 저장하고 접수번호를 반환한다', async () => {
  const bucket = fakeBucket();
  const form = new FormData();
  form.append('order', JSON.stringify(order));
  const bytes = Uint8Array.of(255, 216, 255, 217);
  form.append('photos', new Blob([bytes], { type: 'image/jpeg' }), 'test.jpg');
  const request = new Request(endpoint, { method: 'POST', body: form });
  const response = await onRequestPost({ request, env: { ORDER_BUCKET: bucket } });

  assert.equal(response.status, 201);
  const { orderId } = await response.json();
  assert.match(orderId, /^PT-\d{8}-[A-Z0-9]{4}$/);
  const record = JSON.parse(bucket.objects.get(`orders/${orderId}.json`));
  assert.equal(record.orderId, orderId);
  assert.equal(record.customer.name, order.customer.name);
  assert.equal(record.customer.phone, order.customer.phone);
  assert.equal(record.selections.frame, order.selections.frame);
  assert.equal(record.photos.length, 1);
  assert.equal(record.photos[0].name, 'test.jpg');
  assert.deepEqual(new Uint8Array(await bucket.objects.get(record.photos[0].key).arrayBuffer()), bytes);
});

test('사진 없는 JSON 주문을 저장한다', async () => {
  const bucket = fakeBucket();
  const response = await onRequestPost({
    request: jsonRequest(order),
    env: { ORDER_BUCKET: bucket }
  });

  assert.equal(response.status, 201);
  const { orderId } = await response.json();
  assert.equal(bucket.objects.size, 1);
  assert.deepEqual(JSON.parse(bucket.objects.get(`orders/${orderId}.json`)).photos, []);
});

test('필수 고객 정보가 누락되면 저장 없이 400을 반환한다', async () => {
  const bucket = fakeBucket();
  const response = await onRequestPost({
    request: jsonRequest({ ...order, customer: { name: '테스트 고객' } }),
    env: { ORDER_BUCKET: bucket }
  });

  assert.equal(response.status, 400);
  assert.equal(bucket.objects.size, 0);
});

test('R2 바인딩이 없으면 503과 설정 안내를 반환한다', async () => {
  const response = await onRequestPost({ request: jsonRequest(order), env: {} });

  assert.equal(response.status, 503);
  assert.match((await response.json()).message, /ORDER_BUCKET/);
});
