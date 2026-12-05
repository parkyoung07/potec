import { statuses } from '../../../site/js/catalog.js';
import { fail, getOrder, idPattern, json, orderKey, readRecord, writeRecord } from '../_shared.js';
import { restoreConfigured } from './restore.js';

async function listOrders(bucket, status) {
  const orders = [];
  let cursor;
  do {
    const page = await bucket.list({ prefix: 'orders/', cursor, include: ['customMetadata'] });
    for (const object of page.objects) {
      const summary = object.customMetadata?.summary;
      const order = summary ? JSON.parse(summary) : (await readRecord(bucket, object.key))?.data;
      if (order && (order.deleting || !status || (order.status ?? '접수') === status)) orders.push(order);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return orders.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
}

const metricNames = ['photoCount', 'totalBytes', 'analysisMs', 'changedRecommendations', 'manualMinutes', 'reviewMinutes', 'revisedCount'];
function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^[\s\x00-\x1f]*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export async function onRequestGet({ request, env }) {
  const bucket = env.ORDER_BUCKET;
  const params = new URL(request.url).searchParams;
  const id = params.get('id');
  if (id) {
    const record = await getOrder(bucket, id);
    return record ? json({
      ...record.data, version: record.etag, restoreConfigured: restoreConfigured(env)
    }) : fail('주문을 찾을 수 없습니다.', 404);
  }
  const orders = await listOrders(bucket, params.get('status'));
  if (params.has('csv')) {
    const rows = [['receivedAt', 'template', 'status', ...metricNames]];
    for (const order of orders) {
      if (order.deleting) continue;
      rows.push([order.receivedAt, order.template, order.status ?? '접수',
        ...metricNames.map(key => order.metrics?.[key])]);
    }
    return new Response('\ufeff' + rows.map(row => row.map(csvCell).join(',')).join('\r\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'attachment; filename="metrics.csv"'
      }
    });
  }
  return json(orders.map(({ orderId, receivedAt, status, template, deleting }) => ({
    orderId, receivedAt, status: status ?? '접수', template, deleting
  })));
}

export async function onRequestPatch({ request, env }) {
  const body = await request.json().catch(() => null);
  const bucket = env.ORDER_BUCKET;
  const record = await getOrder(bucket, body?.orderId);
  if (!record) return fail('주문을 찾을 수 없습니다.', 404);
  const order = record.data;
  if (body.version !== record.etag) return fail('주문이 변경되었습니다. 다시 열어 주세요.', 409);
  if (!statuses.includes(body.status) || typeof body.memo !== 'string' || body.memo.length > 2000 ||
      (body.status === '시안 도착' && !order.draft)) return fail('상태, 시안 및 메모를 확인해 주세요.', 400);

  order.metrics ??= {};
  for (const key of metricNames.slice(4)) {
    const value = body[key];
    if (value === null) delete order.metrics[key];
    else if (Number.isFinite(value) && value >= 0 && (key !== 'revisedCount' || Number.isInteger(value))) {
      order.metrics[key] = value;
    } else return fail('성과 기록은 0 이상의 숫자로 입력해 주세요.', 400);
  }
  order.status = body.status;
  order.memo = body.memo.trim();
  if (!await writeRecord(bucket, orderKey(body.orderId), order, record)) {
    return fail('주문이 변경되었습니다. 다시 열어 주세요.', 409);
  }
  return json({ saved: true });
}

export async function onRequestDelete({ request, env }) {
  const id = new URL(request.url).searchParams.get('id');
  if (!idPattern.test(id ?? '')) return fail('접수번호를 확인해 주세요.', 400);
  const bucket = env.ORDER_BUCKET;
  const key = orderKey(id);
  const record = await readRecord(bucket, key);
  if (!record) return json({ deleted: true });
  const order = record.data;
  if (!order.deleting && !await writeRecord(bucket, key, { ...order, deleting: true }, record)) {
    return fail('주문이 변경되었습니다. 다시 시도해 주세요.', 409);
  }
  const images = [...(order.photos ?? []), ...Object.values(order.candidates ?? {}),
    order.draft, ...(order.previousDrafts ?? [])].filter(Boolean);
  const keys = [...new Set(images.map(image => image.key))];
  if (keys.length) await bucket.delete(keys);
  await bucket.delete(key);
  return json({ deleted: true });
}
