// AI 사진 보정 페이지: 사진 1장 → 효과 선택 → 미리보기 → 주문 화면으로 넘기기
import { aiStyles, imageTypes, maxPhotoBytes } from './catalog.js';
import { inspect, loadImage, original, renderCorrection } from './photo.js';
import { byId, element, working } from './ui.js';
import { aiKey, aiLabel, requestPreview, saveHandoff } from './ai-client.js';

let photo = null;          // { file, image, stats, url }
let choice = { style: 'sharpen' };
const previews = {};

// 효과별로 주문할 때 쓸 템플릿(의상은 장수사진, 컬러 복원은 옛 사진 복원)
const templateFor = style => style === 'attire' ? 'longevity' : style === 'restore' ? 'restoration' : 'family';

function renderStyles() {
  const container = byId('ai-styles');
  container.replaceChildren();
  for (const [key, style] of Object.entries(aiStyles)) {
    if (key === 'original') continue;
    const label = element('label');
    label.className = 'choice style-card';
    label.dataset.style = key;
    const radio = element('input');
    radio.type = 'radio';
    radio.name = 'ai-style';
    radio.checked = choice.style === key;
    radio.addEventListener('change', () => {
      choice = style.variants ? { style: key, variant: Object.keys(style.variants)[0] } : { style: key };
      byId('ai-notice').textContent = '';
      render();
    });
    const copy = element('span');
    copy.append(element('strong', style.name), element('p', style.description + (style.templates ? ' · 장수사진용' : '')));
    label.append(radio, copy);
    container.append(label);
  }
  const style = aiStyles[choice.style];
  const variants = byId('ai-variants');
  variants.hidden = !style.variants;
  variants.replaceChildren();
  for (const [key, [name]] of Object.entries(style.variants ?? {})) {
    const label = element('label');
    label.className = 'pill';
    const radio = element('input');
    radio.type = 'radio';
    radio.name = 'ai-variant';
    radio.checked = choice.variant === key;
    radio.addEventListener('change', () => { choice = { ...choice, variant: key }; render(); });
    label.append(radio, element('span', name));
    variants.append(label);
  }
}

function render() {
  renderStyles();
  const compare = byId('ai-compare');
  compare.replaceChildren();
  if (!photo) return;
  const figure = (content, caption) => {
    const node = element('figure');
    node.append(content, element('figcaption', caption));
    compare.append(node);
  };
  figure(renderCorrection(photo.image, original, 850, photo.stats), '원본');
  const preview = previews[aiKey(choice)];
  if (preview) {
    figure(preview, `${aiLabel(choice)} 미리보기`);
  } else {
    const placeholder = element('div');
    placeholder.className = 'ai-placeholder';
    placeholder.append(element('strong', aiLabel(choice)), element('p', '미리보기 만들기를 누르면 결과가 여기에 나타납니다.'));
    figure(placeholder, 'AI 결과');
  }
}

async function choose(file) {
  byId('ai-file-notice').textContent = '';
  if (!file?.size || !imageTypes.has(file.type)) throw new Error('지원되는 이미지 파일을 선택해 주세요.');
  if (file.size > maxPhotoBytes) throw new Error('사진은 15MB까지 올릴 수 있습니다.');
  const url = URL.createObjectURL(file);
  let image;
  try {
    image = await loadImage(url);
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('이 브라우저에서 열 수 없는 사진입니다. JPG나 PNG로 다시 올려 주세요.');
  }
  if (photo) URL.revokeObjectURL(photo.url);
  photo = { file, image, url, stats: inspect(image) };
  for (const key of Object.keys(previews)) delete previews[key];
  byId('ai-work').hidden = false;
  render();
}

async function run() {
  if (!photo) throw new Error('먼저 사진을 올려 주세요.');
  if (!byId('ai-consent').checked) throw new Error('AI 미리보기를 보려면 Google AI 전송 동의에 체크해 주세요.');
  const key = aiKey(choice);
  byId('ai-notice').textContent = 'AI가 미리보기를 만들고 있습니다. 20~40초쯤 걸립니다.';
  previews[key] = await requestPreview(photo.image, photo.stats, templateFor(choice.style), choice);
  byId('ai-notice').textContent = '';
  render();
}

async function order() {
  if (!photo) throw new Error('먼저 사진을 올려 주세요.');
  const canvas = previews[aiKey(choice)];
  const preview = canvas ? await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9)) : null;
  await saveHandoff({
    file: photo.file, template: templateFor(choice.style), ai: choice, preview,
    consent: byId('ai-consent').checked
  });
  location.href = '/order?from=ai';
}

const startStyle = new URLSearchParams(location.search).get('style');
if (startStyle && aiStyles[startStyle] && startStyle !== 'original') {
  const style = aiStyles[startStyle];
  choice = style.variants ? { style: startStyle, variant: Object.keys(style.variants)[0] } : { style: startStyle };
}

const input = byId('ai-file');
input.addEventListener('change', () => {
  void working(input, byId('ai-file-notice'), () => choose(input.files[0]));
  input.value = '';
});
const drop = byId('ai-drop');
drop.addEventListener('dragover', event => { event.preventDefault(); drop.dataset.active = ''; });
drop.addEventListener('dragleave', () => { delete drop.dataset.active; });
drop.addEventListener('drop', event => {
  event.preventDefault();
  delete drop.dataset.active;
  void working(input, byId('ai-file-notice'), () => choose(event.dataTransfer.files[0]));
});
byId('ai-run').addEventListener('click', () => working(byId('ai-run'), byId('ai-notice'), run));
byId('ai-order').addEventListener('click', () => working(byId('ai-order'), byId('ai-notice'), order));
