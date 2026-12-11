import { templates, aiStyles } from './catalog.js';
import { byId, element } from './ui.js';

// 포텍 작품 사진: 파일을 site/images/ 에 넣고 아래 목록에 적으면 홈에 나타난다.
// 비어 있으면 자리만 표시한다. hero 는 첫 화면 큰 액자 사진.
const hero = null;            // 예: { src: '/images/hero.jpg', alt: '거실에 걸린 원목 액자 가족사진' }
const samples = [];           // 예: { src: '/images/sample-1.jpg', alt: '...', caption: '가족사진 액자 · 원목' }
const placeholders = ['가족사진 액자', '옛 사진 복원', '장수사진', '갤러리 3장 구성', '사진 달력', '기념 액자'];

function picture({ src, alt }) {
  const img = element('img');
  img.src = src;
  img.alt = alt ?? '';
  img.loading = 'lazy';
  img.decoding = 'async';
  return img;
}

if (hero) byId('hero-sample').replaceWith(picture(hero));

const gallery = byId('samples');
const items = samples.length ? samples : placeholders.map(caption => ({ caption }));
for (const item of items) {
  const figure = element('figure');
  figure.className = 'sample';
  const frame = element('div');
  frame.className = 'sample-frame';
  frame.append(item.src ? picture(item) : Object.assign(element('div', '작품 사진 자리'), { className: 'sample-slot' }));
  figure.append(frame, element('figcaption', item.caption ?? ''));
  gallery.append(figure);
}

const feature = (href, title, text, mark) => {
  const card = element('a');
  card.className = 'feature';
  card.href = href;
  const badge = element('span', mark);
  badge.className = 'feature-mark';
  card.append(badge, element('strong', title), element('span', text));
  return card;
};

for (const [key, style] of Object.entries(aiStyles)) {
  if (key === 'original') continue;
  byId('ai-features').append(feature(`/ai?style=${key}`, style.name,
    style.description + (style.templates ? ' (장수사진)' : ''), '✦'));
}

for (const [key, [name, min, max, description]] of Object.entries(templates)) {
  byId('home-templates').append(feature(`/order?template=${key}`, name,
    `${min === max ? min : `${min}~${max}`}장 · ${description}`, '→'));
}
