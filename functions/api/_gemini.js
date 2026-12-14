import { validPhoto } from './_shared.js';

export function aiConfigured(env) {
  return Boolean(env.GEMINI_API_KEY && /^[a-zA-Z0-9._-]+$/.test(env.GEMINI_IMAGE_MODEL ?? ''));
}

function base64(bytes) {
  const parts = [];
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 16384)));
  }
  return btoa(parts.join(''));
}

// 이미지 한 장과 지시문을 Gemini 이미지 모델에 보내 결과 이미지를 File로 돌려준다. 실패하면 예외.
// imageSize('2K'·'4K')를 주지 않으면 모델 기본 크기(1K)로 만든다. 큰 크기일수록 비용과 시간이 늘어난다.
export async function generateImage(env, bytes, mimeType, prompt, name = 'AI 결과', imageSize) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_IMAGE_MODEL}:generateContent`;
  const response = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(imageSize ? 150000 : 60000),
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ parts: [{ inlineData: { mimeType, data: base64(bytes) } }, { text: prompt }] }],
      generationConfig: { responseModalities: ['IMAGE'], ...(imageSize && { imageConfig: { imageSize } }) }
    })
  });
  if (!response.ok) {
    // 원인 확인용: 상태 코드와 Google의 오류 구분만 남긴다(키·사진은 남기지 않음).
    const detail = await response.json().catch(() => null);
    console.error('Gemini', response.status, detail?.error?.status, String(detail?.error?.message ?? '').slice(0, 300));
    throw new Error('Image generation failed');
  }
  const result = await response.json();
  const image = result.candidates?.flatMap(candidate => candidate.content?.parts ?? [])
    .find(part => part.inlineData)?.inlineData;
  if (!image || typeof image.data !== 'string' || image.data.length > 21 * 1024 * 1024) {
    throw new Error('Missing or oversized image');
  }
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[image.mimeType];
  if (!ext) throw new Error('Unsupported result');
  const output = Uint8Array.from(atob(image.data), char => char.charCodeAt(0));
  const file = new File([output], `${name}.${ext}`, { type: image.mimeType });
  if (!await validPhoto(file)) throw new Error('Invalid result');
  return file;
}
