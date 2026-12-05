import { fail, getOrder, imageResponse, json, orderKey, storeImage, validPhoto, writeRecord } from '../_shared.js';

export async function onRequestGet({ request, env }) {
  const params = new URL(request.url).searchParams;
  const record = await getOrder(env.ORDER_BUCKET, params.get('id'));
  if (!record) return fail('주문을 찾을 수 없습니다.', 404);
  const order = record.data;
  let attachment = order.draft;
  if (params.has('photo')) {
    const index = params.get('photo');
    attachment = /^\d+$/.test(index) ? order.photos[Number(index)] : null;
  }
  if (params.has('candidate')) {
    const id = params.get('candidate');
    attachment = Object.hasOwn(order.candidates ?? {}, id) ? order.candidates[id] : null;
  }
  return imageResponse(env.ORDER_BUCKET, attachment, params.has('download'));
}

export async function onRequestPost({ request, env }) {
  if (Number(request.headers.get('Content-Length')) > 16 * 1024 * 1024) {
    return fail('15MB 이하의 시안 이미지를 올려 주세요.', 413);
  }
  const form = await request.formData().catch(() => null);
  const id = form?.get('orderId');
  const bucket = env.ORDER_BUCKET;
  const record = await getOrder(bucket, id);
  if (!record) return fail('주문을 찾을 수 없습니다.', 404);
  if (form.get('version') !== record.etag) return fail('주문이 변경되었습니다. 다시 열어 주세요.', 409);
  const order = record.data;
  const candidate = form.get('candidate');
  let draft;
  let uploaded = false;
  if (typeof candidate === 'string' && Object.hasOwn(order.candidates ?? {}, candidate)) {
    draft = order.candidates[candidate];
  } else {
    const file = form.get('image');
    if (!await validPhoto(file) || !['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'].includes(file.type)) {
      return fail('15MB 이하의 JPEG, PNG, WebP, GIF 또는 AVIF 시안을 올려 주세요.', 400);
    }
    draft = await storeImage(bucket, file);
    uploaded = true;
  }
  if (order.draft && order.draft.key !== draft.key &&
      !Object.values(order.candidates ?? {}).some(image => image.key === order.draft.key)) {
    order.previousDrafts ??= [];
    order.previousDrafts.push(order.draft);
  }
  order.draft = { ...draft, version: crypto.randomUUID() };
  order.status = '시안 도착';
  if (!await writeRecord(bucket, orderKey(id), order, record)) {
    if (uploaded) await bucket.delete(draft.key);
    return fail('주문이 변경되었습니다. 다시 열어 주세요.', 409);
  }
  return json({ saved: true });
}
