import { fail, getOrder, json, orderKey, storeImage, validPhoto, writeRecord } from '../_shared.js';

export function restoreConfigured(env) {
  return Boolean(env.GEMINI_API_KEY && /^[a-zA-Z0-9._-]+$/.test(env.GEMINI_IMAGE_MODEL ?? ''));
}

function base64(bytes) {
  const parts = [];
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 16384)));
  }
  return btoa(parts.join(''));
}

export async function onRequestPost({ request, env }) {
  if (!restoreConfigured(env)) return fail('GEMINI_API_KEY 및 GEMINI_IMAGE_MODEL 설정이 필요합니다.', 503);
  const body = await request.json().catch(() => null);
  const bucket = env.ORDER_BUCKET;
  const record = await getOrder(bucket, body?.orderId);
  if (!record) return fail('주문을 찾을 수 없습니다.', 404);
  const order = record.data;
  if (order.template !== 'restoration' || order.consent?.ai !== true) return fail('AI 처리 동의가 필요합니다.', 403);
  const photo = Number.isInteger(body.photo) && order.photos[body.photo];
  if (!photo || !['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(photo.type)) {
    return fail('JPEG, PNG, WebP, HEIC 또는 HEIF 원본을 선택해 주세요.', 400);
  }
  const object = await bucket.get(photo.key);
  if (!object) return fail('원본을 찾을 수 없습니다.', 404);
  let file;
  try {
    const data = base64(new Uint8Array(await object.arrayBuffer()));
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_IMAGE_MODEL}:generateContent`;
    const response = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(60000),
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ parts: [
          { inlineData: { mimeType: photo.type, data } },
          { text: '옛 사진의 얼룩, 긁힘과 색 바램을 자연스럽게 복원해 주세요. 인물의 얼굴 형태, 이목구비와 특징을 바꾸지 말고 원래 구도와 신원을 보존해 주세요.' }
        ] }],
        generationConfig: { responseModalities: ['IMAGE'] }
      })
    });
    if (!response.ok) throw new Error('Image generation failed');
    const result = await response.json();
    const image = result.candidates?.flatMap(candidate => candidate.content?.parts ?? [])
      .find(part => part.inlineData)?.inlineData;
    if (!image || typeof image.data !== 'string' || image.data.length > 21 * 1024 * 1024) {
      throw new Error('Missing or oversized image');
    }
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[image.mimeType];
    if (!ext) throw new Error('Unsupported result');
    const bytes = Uint8Array.from(atob(image.data), char => char.charCodeAt(0));
    file = new File([bytes], `복원 후보.${ext}`, { type: image.mimeType });
    if (!await validPhoto(file)) throw new Error('Invalid result');
  } catch {
    return fail('복원 후보를 생성하지 못했습니다. 원본 형식과 모델 설정을 확인해 주세요.', 502);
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
