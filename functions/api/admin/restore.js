import { fail, getOrder, json, orderKey, storeImage, writeRecord } from '../_shared.js';
import { aiConfigured, generateImage } from '../_gemini.js';
import { aiPrompt, restorationPrompt, sizes } from '../../../site/js/catalog.js';

export const restoreConfigured = aiConfigured;

// 작업자가 원본 크기로 AI 결과(시안 후보)를 만든다.
// 고객이 고른 AI 스타일이 있으면 그 스타일, 옛 사진 복원 템플릿이면 복원 지시문을 쓴다.
export async function onRequestPost({ request, env }) {
  if (!aiConfigured(env)) return fail('GEMINI_API_KEY 및 GEMINI_IMAGE_MODEL 설정이 필요합니다.', 503);
  const body = await request.json().catch(() => null);
  const bucket = env.ORDER_BUCKET;
  const record = await getOrder(bucket, body?.orderId);
  if (!record) return fail('주문을 찾을 수 없습니다.', 404);
  const order = record.data;
  const photo = Number.isInteger(body.photo) && order.photos[body.photo];
  const prompt = photo && (aiPrompt(order.template, order.ai?.[body.photo]) ??
    (order.template === 'restoration' ? restorationPrompt : null));
  if (order.consent?.ai !== true || (photo && !prompt)) return fail('AI 처리 동의가 필요합니다.', 403);
  if (!photo || !['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(photo.type)) {
    return fail('JPEG, PNG, WebP, HEIC 또는 HEIF 원본을 선택해 주세요.', 400);
  }
  const object = await bucket.get(photo.key);
  if (!object) return fail('원본을 찾을 수 없습니다.', 404);
  // 인쇄용 후보: 긴 변이 10인치를 넘는 주문은 4K, 그 이하는 2K.
  const inches = sizes.find(size => size.name === order.selections?.size)?.inches;
  const imageSize = inches && Math.max(...inches) <= 10 ? '2K' : '4K';
  let file;
  try {
    file = await generateImage(env, new Uint8Array(await object.arrayBuffer()), photo.type, prompt, 'AI 후보', imageSize);
  } catch {
    return fail('AI 후보를 생성하지 못했습니다. 원본 형식과 모델 설정을 확인해 주세요.', 502);
  }
  const id = crypto.randomUUID();
  const attachment = await storeImage(bucket, file);
  order.candidates = { ...order.candidates, [id]: attachment };
  if (!await writeRecord(bucket, orderKey(body.orderId), order, record)) {
    await bucket.delete(attachment.key);
    return fail('주문이 변경되었습니다. 다시 시도해 주세요.', 409);
  }
  return json({ candidate: id }, 201);
}
