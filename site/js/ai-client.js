// 주문 페이지와 AI 보정 페이지가 함께 쓰는 AI 미리보기 도구.
import { aiStyles } from './catalog.js';
import { loadImage, original, renderCorrection } from './photo.js';
import { request } from './ui.js';

export const aiKey = choice => choice.variant ? `${choice.style}:${choice.variant}` : choice.style;
export const aiLabel = choice => {
  const style = aiStyles[choice.style];
  return style.variants ? `${style.name} · ${style.variants[choice.variant][0]}` : style.name;
};

// 장변 1024px로 줄인 사진을 서버로 보내고, 결과에 워터마크를 입힌 캔버스를 돌려준다.
export async function requestPreview(image, stats, template, choice) {
  const small = renderCorrection(image, original, 1024, stats);
  const blob = await new Promise(resolve => small.toBlob(resolve, 'image/jpeg', 0.9));
  if (!blob) throw new Error('미리보기용 사진을 만들 수 없습니다.');
  const form = new FormData();
  form.set('template', template);
  form.set('style', choice.style);
  form.set('variant', choice.variant ?? '');
  form.set('consent', 'true');
  form.set('image', blob, 'preview.jpg');
  const response = await request('/api/ai-preview', { method: 'POST', body: form });
  const url = URL.createObjectURL(await response.blob());
  try {
    return watermark(await loadImage(url));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function watermark(image) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 850 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  context.save();
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(-Math.PI / 7);
  context.font = `600 ${Math.round(canvas.width / 16)}px sans-serif`;
  context.textAlign = 'center';
  context.fillStyle = 'rgb(255 255 255 / .45)';
  context.strokeStyle = 'rgb(0 0 0 / .18)';
  for (let row = -2; row <= 2; row++) {
    context.fillText('POTEC 미리보기', 0, row * canvas.height / 3.2);
    context.strokeText('POTEC 미리보기', 0, row * canvas.height / 3.2);
  }
  context.restore();
  return canvas;
}

// AI 페이지 → 주문 페이지로 사진을 넘길 때 쓰는 임시 보관(IndexedDB, 이 브라우저 안에만 저장).
function store(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('potec', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('handoff');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('handoff', mode);
      const req = action(tx.objectStore('handoff'));
      tx.oncomplete = () => { open.result.close(); resolve(req?.result); };
      tx.onerror = () => reject(tx.error);
    };
  });
}
export const saveHandoff = data => store('readwrite', s => s.put(data, 'photo'));
export async function takeHandoff() {
  const data = await store('readonly', s => s.get('photo'));
  if (data) await store('readwrite', s => s.delete('photo'));
  return data;
}
