import { counterKey, fail, getOrder, idPattern, imageResponse, ip, json, orderKey, release, reserve, writeRecord } from './_shared.js';

export async function onRequestPost({ request, env }) {
  const bucket = env.ORDER_BUCKET;
  if (!bucket) return fail('조회 저장소를 사용할 수 없습니다.', 503);
  const body = await request.json().catch(() => null);
  const id = typeof body?.orderId === 'string' ? body.orderId.trim().toUpperCase() : '';
  if (!idPattern.test(id) || typeof body?.lastFour !== 'string' || !/^\d{4}$/.test(body.lastFour)) {
    return fail('접수번호와 연락처 뒤 4자리를 확인해 주세요.', 400);
  }
  const ipKey = await counterKey('status-ip', ip(request));
  const idKey = await counterKey('status-order', id);
  if (!await reserve(bucket, ipKey, 20)) return fail('오늘 조회 시도 한도에 도달했습니다.', 429);
  if (!await reserve(bucket, idKey, 5)) {
    await release(bucket, ipKey);
    return fail('오늘 조회 시도 한도에 도달했습니다.', 429);
  }
  const record = await getOrder(bucket, id);
  if (!record || record.data.customer.phone.replace(/\D/g, '').slice(-4) !== body.lastFour) {
    return fail('접수번호와 연락처가 일치하는 주문을 찾을 수 없습니다.', 404);
  }
  await Promise.all([release(bucket, ipKey), release(bucket, idKey)]);
  const order = record.data;
  if (body.action === 'image') {
    if (!order.draft || body.draftVersion !== order.draft.version) return fail('현재 시안을 다시 조회해 주세요.', 409);
    return imageResponse(bucket, order.draft);
  }
  if (body.action === 'confirm' || body.action === 'revise') {
    if (order.status !== '시안 도착' || !order.draft || body.draftVersion !== order.draft.version) {
      return fail('현재 시안을 다시 조회해 주세요.', 409);
    }
    if (body.action === 'revise') {
      if (typeof body.notes !== 'string' || !body.notes.trim() || body.notes.length > 2000) {
        return fail('수정 내용을 2,000자 이내로 입력해 주세요.', 400);
      }
      order.revisionNotes = body.notes.trim();
    }
    order.status = body.action === 'confirm' ? '확정' : '수정 요청';
    if (!await writeRecord(bucket, orderKey(id), order, record)) return fail('주문이 변경되었습니다. 다시 조회해 주세요.', 409);
  }
  return json({
    orderId: id, status: order.status ?? '접수',
    memo: order.memo ?? '', hasDraft: Boolean(order.draft), draftVersion: order.draft?.version
  });
}
