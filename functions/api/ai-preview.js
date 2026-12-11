import { counterKey, fail, ip, release, reserve, validPhoto } from './_shared.js';
import { aiConfigured, generateImage } from './_gemini.js';
import { aiPrompt, templates } from '../../site/js/catalog.js';

// 고객용 AI 미리보기. 브라우저가 줄인 사진(장변 1024px 안팎)만 받고, 결과는 저장하지 않고 바로 돌려준다.
// 워터마크는 브라우저가 입힌다. 원본 크기 결과는 주문 후 작업자가 만든다.
export const PREVIEW_LIMIT = 12;          // IP당 하루 미리보기 횟수
const MAX_BYTES = 3 * 1024 * 1024;

export async function onRequestPost({ request, env }) {
  if (!aiConfigured(env)) return fail('AI 미리보기를 준비하고 있습니다. 지금은 원본 그대로 또는 직접 조절을 이용해 주세요.', 503);
  const bucket = env.ORDER_BUCKET;
  if (!bucket) return fail('저장소가 연결되지 않았습니다.', 503);
  if (Number(request.headers.get('Content-Length')) > MAX_BYTES + 64 * 1024) return fail('미리보기 사진이 너무 큽니다.', 413);
  let form;
  try {
    form = await request.formData();
  } catch {
    return fail('요청 형식을 확인해 주세요.', 400);
  }
  if (form.get('consent') !== 'true') return fail('AI 미리보기 동의가 필요합니다.', 403);
  const template = form.get('template');
  const choice = { style: form.get('style'), variant: form.get('variant') || '' };
  const prompt = Object.hasOwn(templates, template) ? aiPrompt(template, choice) : null;
  if (!prompt) return fail('AI 스타일을 확인해 주세요.', 400);
  const image = form.get('image');
  if (!await validPhoto(image) || image.size > MAX_BYTES || !['image/jpeg', 'image/png', 'image/webp'].includes(image.type)) {
    return fail('미리보기용 사진을 확인해 주세요.', 400);
  }

  const key = await counterKey('ai-preview', ip(request));
  if (!await reserve(bucket, key, PREVIEW_LIMIT)) {
    return fail(`AI 미리보기는 하루 ${PREVIEW_LIMIT}번까지 이용할 수 있습니다. 주문하시면 작업자가 원본 크기로 만들어 드립니다.`, 429);
  }
  try {
    const result = await generateImage(env, new Uint8Array(await image.arrayBuffer()), image.type, prompt, 'AI 미리보기');
    return new Response(result, {
      headers: { 'Content-Type': result.type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
    });
  } catch {
    await release(bucket, key).catch(() => {});
    return fail('AI 미리보기를 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.', 502);
  }
}
