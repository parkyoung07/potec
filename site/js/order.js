import { templates, sizes, papers, mouldings, mats, imageTypes, maxPhotoBytes, maxTotalBytes, calendarMonth, aiStyles, aiChoiceValid } from './catalog.js';
import { analyse, dpi, inspect, loadImage, original, renderCorrection } from './photo.js';
import { byId, button, contactLinks, download, element, request, selectOptions, working } from './ui.js';

const panels = [...document.querySelectorAll('[data-panel]')];
const indicators = [...document.querySelectorAll('[data-step]')];
const options = { size: sizes, paper: papers, frame: mouldings, mat: mats };
const photos = [];
let selected = [];
let template = 'family';
let step = 0;
let settings;
let analysis;
let analysisMs = 0;
let previewPage = 0;
let receivedId;
let uploading = false;
let submitting = false;
let printAdjusted = false;
let changedRecommendations = 0;

for (const [key, choices] of Object.entries(options)) selectOptions(byId(key), choices.map(choice => choice.name));
const choice = key => options[key][Number(byId(key).value)];
const selectionLimit = () => templates[template].slice(1, 3);
// 달력은 액자·매트 없이 제작하므로 해당 선택을 숨기고 '해당 없음'으로 접수한다.
const framed = () => template !== 'calendar';
const printKeys = () => framed() ? Object.keys(options) : ['size', 'paper'];
const choiceName = key => printKeys().includes(key) ? choice(key).name : '해당 없음';

for (const [key, [name, min, max, description]] of Object.entries(templates)) {
  const label = element('label');
  label.className = 'choice';
  const radio = element('input');
  radio.type = 'radio';
  radio.name = 'template';
  radio.value = key;
  radio.checked = template === key;
  const copy = element('span');
  copy.append(element('strong', name), element('p', `${min === max ? min : `${min}~${max}`}장 · ${description}`));
  label.append(radio, copy);
  byId('templates').append(label);
  radio.addEventListener('change', () => {
    template = key;
    byId('caption-field').hidden = key !== 'event';
    byId('frame-field').hidden = byId('mat-field').hidden = !framed();
    selected = selected.slice(0, max);
    previewPage = 0;
    printAdjusted = false;
    if (key !== 'restoration') byId('ai').checked = false;
  });
}

function runAnalysis() {
  const started = performance.now();
  analysis = analyse(photos, choice('size').inches);
  analysisMs += performance.now() - started;
}

// fill: '추천 사진으로 채우기'는 괜찮은 사진을 최대 장수까지 채운다.
// 기본(성과 측정 기준선)은 고객이 고른 장수와 같은 크기로 비교한다.
function recommendations(fill = false) {
  const [min, max] = selectionLimit();
  const good = analysis.entries.filter(entry => entry.label === '추천').map(entry => entry.index);
  const wanted = fill ? good.length : selected.length || analysis.preferred.length;
  const count = min === max ? max : Math.min(max, Math.max(min, wanted));
  return [...new Set([...good, ...analysis.preferred, ...analysis.ranked])]
    .slice(0, count).sort((a, b) => a - b);
}

function renderPhotos() {
  const [min, max] = selectionLimit();
  byId('required-count').textContent = `${templates[template][0]} · ${min === max ? min : `${min}~${max}`}장 선택`;
  byId('selected-count').textContent = `${selected.length}장 선택 / ${photos.length}장 업로드`;
  byId('fill').disabled = !photos.length || uploading;
  byId('photos').replaceChildren();
  analysis.entries.forEach(({ label, reason, index }) => {
    const photo = photos[index];
    const card = element('div');
    card.className = 'card photo-card';
    if (photo.image) {
      const img = element('img');
      img.src = photo.url;
      img.alt = '';
      card.append(img);
    }
    const field = element('label');
    field.className = 'check';
    const check = element('input');
    check.type = 'checkbox';
    check.checked = selected.includes(index);
    check.disabled = uploading;
    check.addEventListener('change', () => {
      if (check.checked && selected.length >= max) {
        if (max === 1) selected = [];
        else {
          check.checked = false;
          byId('upload-notice').textContent = `최대 ${max}장까지 선택할 수 있습니다.`;
          return;
        }
      }
      if (check.checked) selected.push(index);
      else selected = selected.filter(item => item !== index);
      byId('upload-notice').textContent = '';
      renderPhotos();
      byId('photos').children[index]?.querySelector('input')?.focus();
    });
    field.append(check, element('span', `${index + 1}. ${photo.file.name}`));
    const remove = button('파일 제거', () => {
      URL.revokeObjectURL(photo.url);
      photos.splice(index, 1);
      selected = selected.filter(item => item !== index).map(item => item > index ? item - 1 : item);
      runAnalysis();
      renderPhotos();
    });
    remove.disabled = uploading;
    card.append(field, element('strong', label), element('p', reason), remove);
    byId('photos').append(card);
  });

  byId('sequence').replaceChildren();
  if (!['album', 'calendar', 'gallery'].includes(template)) return;
  selected.forEach((index, position) => {
    const row = element('li');
    const title = template === 'calendar' ? `${position + 1}월` : `${position + 1}번째`;
    row.append(element('p', `${title} · ${photos[index].file.name}`));
    const controls = element('div');
    controls.className = 'row';
    for (const [text, direction] of [['앞으로', -1], ['뒤로', 1]]) {
      const target = position + direction;
      const move = button(text, () => {
        [selected[position], selected[target]] = [selected[target], selected[position]];
        renderPhotos();
        byId('sequence').children[target]?.querySelector('button:not(:disabled)')?.focus();
      });
      move.disabled = uploading || target < 0 || target >= selected.length;
      controls.append(move);
    }
    row.append(controls);
    byId('sequence').append(row);
  });
}

async function addPhotos(files) {
  if (uploading || !files.length) return;
  uploading = true;
  byId('next').disabled = true;
  byId('files').disabled = true;
  renderPhotos();
  byId('upload-notice').textContent = '사진을 확인하고 있습니다.';
  let total = photos.reduce((sum, { file }) => sum + file.size, 0);
  const errors = new Set();
  try {
    for (const file of files) {
      if (!file.size || !imageTypes.has(file.type)) {
        errors.add('지원되는 이미지 파일을 선택해 주세요.');
        continue;
      }
      if (photos.length >= 20 || file.size > maxPhotoBytes || total + file.size > maxTotalBytes) {
        errors.add('20장, 장당 15MB, 총합 90MB 제한을 확인해 주세요.');
        continue;
      }
      total += file.size;
      const photo = { file, url: URL.createObjectURL(file), correction: { ...original }, ai: { style: 'original' }, previews: {} };
      const start = performance.now();
      try {
        photo.image = await loadImage(photo.url);
        photo.stats = inspect(photo.image);
      } catch {
        photo.image = null;
      }
      analysisMs += performance.now() - start;
      photos.push(photo);
    }
  } finally {
    uploading = false;
    byId('files').disabled = false;
    byId('next').disabled = false;
    byId('upload-notice').textContent = [...errors].join(' ');
    runAnalysis();
    renderPhotos();
  }
}

const editing = () => photos[Number(byId('edit-photo').value)];
const aiKey = choice => choice.variant ? `${choice.style}:${choice.variant}` : choice.style;
const usesAi = () => selected.some(index => photos[index].ai.style !== 'original');
const aiLabel = choice => {
  const style = aiStyles[choice.style];
  return style.variants ? `${style.name} · ${style.variants[choice.variant][0]}` : style.name;
};

// AI 스타일 카드(사진마다 하나). 템플릿에 맞지 않는 카드는 보이지 않는다.
function renderStyles() {
  const photo = editing();
  const container = byId('styles');
  container.replaceChildren();
  if (!photo) return;
  for (const [key, style] of Object.entries(aiStyles)) {
    if (style.templates && !style.templates.includes(template)) continue;
    const label = element('label');
    label.className = 'choice style-card';
    label.dataset.style = key;
    const radio = element('input');
    radio.type = 'radio';
    radio.name = 'style';
    radio.value = key;
    radio.checked = photo.ai.style === key;
    radio.disabled = !photo.image && key !== 'original';
    const copy = element('span');
    copy.append(element('strong', style.name), element('p', style.description));
    label.append(radio, copy);
    container.append(label);
    radio.addEventListener('change', () => {
      photo.ai = style.variants ? { style: key, variant: Object.keys(style.variants)[0] } : { style: key };
      byId('ai-notice').textContent = '';
      syncCorrection();
    });
  }
  const style = aiStyles[photo.ai.style];
  const variants = byId('variants');
  variants.hidden = !style.variants;
  variants.replaceChildren();
  for (const [key, [name]] of Object.entries(style.variants ?? {})) {
    const label = element('label');
    label.className = 'pill';
    const radio = element('input');
    radio.type = 'radio';
    radio.name = 'variant';
    radio.value = key;
    radio.checked = photo.ai.variant === key;
    radio.addEventListener('change', () => { photo.ai = { ...photo.ai, variant: key }; syncCorrection(); });
    label.append(radio, element('span', name));
    variants.append(label);
  }
  byId('ai-consent-field').hidden = photo.ai.style === 'original';
  byId('apply-all').hidden = selected.length < 2;
}

// 미리보기용으로 줄인 사진을 서버로 보내 AI 결과를 받고, 워터마크를 입혀 보관한다.
async function makePreview() {
  const photo = editing();
  if (!photo?.image || photo.ai.style === 'original') return;
  if (!byId('ai-consent').checked) throw new Error('AI 미리보기를 보려면 위의 Google AI 전송 동의에 체크해 주세요.');
  const key = aiKey(photo.ai);
  const small = renderCorrection(photo.image, original, 1024, photo.stats);
  const blob = await new Promise(resolve => small.toBlob(resolve, 'image/jpeg', 0.9));
  if (!blob) throw new Error('미리보기용 사진을 만들 수 없습니다.');
  const form = new FormData();
  form.set('template', template);
  form.set('style', photo.ai.style);
  form.set('variant', photo.ai.variant ?? '');
  form.set('consent', 'true');
  form.set('image', blob, 'preview.jpg');
  byId('ai-notice').textContent = 'AI가 미리보기를 만들고 있습니다. 20~40초쯤 걸립니다.';
  const response = await request('/api/ai-preview', { method: 'POST', body: form });
  const url = URL.createObjectURL(await response.blob());
  try {
    photo.previews[key] = watermark(await loadImage(url));
  } finally {
    URL.revokeObjectURL(url);
  }
  byId('ai-notice').textContent = '';
  if (aiKey(editing().ai) === key) comparison();
}

function watermark(image) {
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

function comparison() {
  const photo = editing();
  const container = byId('comparison');
  container.replaceChildren();
  if (!photo) return;
  const figure = (content, label) => {
    const node = element('figure');
    node.append(content, element('figcaption', label));
    container.append(node);
  };
  const unavailable = () => element('p', '이 브라우저에서 미리볼 수 없습니다.');
  figure(photo.image ? renderCorrection(photo.image, original, 850, photo.stats) : unavailable(), '원본');
  if (photo.ai.style === 'original') {
    figure(photo.image ? renderCorrection(photo.image, photo.correction, 850, photo.stats) : unavailable(), '인쇄될 사진');
    return;
  }
  const preview = photo.previews[aiKey(photo.ai)];
  if (preview) {
    figure(preview, `${aiLabel(photo.ai)} 미리보기`);
    return;
  }
  const placeholder = element('div');
  placeholder.className = 'ai-placeholder';
  placeholder.append(element('strong', aiLabel(photo.ai)), element('p', '버튼을 누르면 AI 결과를 미리 볼 수 있습니다.'));
  const make = button('AI 미리보기 만들기', () => working(make, byId('ai-notice'), makePreview));
  make.className = 'primary';
  placeholder.append(make);
  figure(placeholder, 'AI 결과');
}

function syncCorrection() {
  const photo = editing();
  if (!photo) return;
  renderStyles();
  for (const key of Object.keys(original)) {
    byId(key).value = photo.correction[key];
    byId(key).disabled = !photo.image;
    const output = byId(`${key}-value`);
    if (output) output.textContent = photo.correction[key];
  }
  byId('save-corrected').disabled = !photo.image;
  byId('save-notice').textContent = '';
  comparison();
}

async function saveCorrected() {
  const photo = photos[Number(byId('edit-photo').value)];
  if (!photo?.image) throw new Error('이 브라우저에서 열 수 없는 사진은 내려받을 수 없습니다.');
  const canvas = renderCorrection(photo.image, photo.correction, Infinity, photo.stats);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.95));
  if (!blob) throw new Error('보정 파일을 만들 수 없습니다.');
  download(blob, `${photo.file.name.replace(/\.[^.]+$/, '')}-보정.jpg`);
  byId('save-notice').textContent = '보정본을 내려받았습니다.';
}

function suggestPrint() {
  const space = byId('space').value;
  const mood = byId('mood').value;
  const stats = selected.map(index => photos[index].stats).filter(Boolean);
  const ratio = stats.length ? stats.reduce((sum, photo) =>
    sum + Math.max(photo.width, photo.height) / Math.min(photo.width, photo.height), 0) / stats.length : 1.3;
  const large = space === '거실 벽' && !['album', 'gallery', 'calendar'].includes(template);
  const candidates = large ? [...sizes.keys()] : template === 'calendar' ? [0, 1, 2, 5] : [0, 1, 2];
  const target = large ? 16 : space === '책상·선반' ? 5 : 8;
  const rank = index => {
    const [short, long] = sizes[index].inches;
    return Math.abs(short - target) / target + Math.abs(long / short - ratio);
  };
  const adequate = candidates.filter(index => stats.length && stats.every(photo => dpi(photo, sizes[index].inches) >= 200));
  const size = adequate.length ? adequate.sort((a, b) => rank(a) - rank(b))[0] : 0;
  const frame = mood === '따뜻한' ? 3 : mood === '밝은' || template === 'gallery' ? 1
    : template === 'restoration' ? 5 : 0;
  const mat = ['calendar', 'album'].includes(template) ? 0 : large ? 2 : 1;
  const reason = adequate.length ? '사진 비율과 200 DPI 이상을 고려했습니다.'
    : '해상도 확인이 필요해 가장 작은 규격을 제안합니다.';
  return { size, frame, mat, reason: `${templates[template][0]} · ${space || '기본 설치 공간'} · ${mood || '기본 분위기'} 기준. ${reason}` };
}

function showRecommendation(apply) {
  const suggestion = suggestPrint();
  if (apply) {
    for (const key of ['size', 'frame', 'mat']) byId(key).value = suggestion[key];
    printAdjusted = true;
    runAnalysis();
  }
  byId('recommendation').textContent = '추천: ' + [
    sizes[suggestion.size].name,
    ...(framed() ? [mouldings[suggestion.frame].name, mats[suggestion.mat].name] : []),
    suggestion.reason
  ].join(' · ');
}

function previewPhoto(index, framed) {
  const photo = photos[index];
  const print = element('div');
  print.className = framed ? 'print' : '';
  const aiPreview = photo?.ai.style !== 'original' && photo?.previews[aiKey(photo.ai)];
  if (aiPreview) {
    const copy = document.createElement('canvas');
    copy.width = aiPreview.width;
    copy.height = aiPreview.height;
    copy.getContext('2d').drawImage(aiPreview, 0, 0);
    print.append(copy);
  } else {
    print.append(photo?.image ? renderCorrection(photo.image, photo.correction, 720, photo.stats)
      : element('p', '미리보기 없음'));
  }
  if (!framed) return print;
  const frame = element('div');
  frame.className = 'frame';
  const [short, long] = choice('size').inches;
  const portrait = photo?.stats?.height > photo?.stats?.width;
  const [width, height] = portrait ? [short, long] : [long, short];
  const moulding = choice('frame');
  const mat = choice('mat').cm / 2.54;
  frame.style.setProperty('--print-ratio', `${width} / ${height}`);
  frame.style.setProperty('--frame-color', moulding.color);
  frame.style.setProperty('--moulding-width', `${moulding.width * .6}px`);
  frame.style.setProperty('--mat', `${100 * mat / (width + 2 * mat)}%`);
  frame.append(print);
  return frame;
}

function calendarGrid(year, month) {
  const { offset, days } = calendarMonth(year, month);
  const table = element('table');
  table.className = 'calendar';
  table.append(element('caption', `${year}년 ${month + 1}월`));
  const header = table.createTHead().insertRow();
  for (const weekday of '일월화수목금토') {
    const cell = element('th', weekday);
    cell.scope = 'col';
    header.append(cell);
  }
  const body = table.createTBody();
  for (let start = 0; start < days + offset; start += 7) {
    const row = body.insertRow();
    for (let column = 0; column < 7; column++) {
      const day = start + column - offset + 1;
      row.insertCell().textContent = day > 0 && day <= days ? String(day) : '';
    }
  }
  return table;
}

function renderPreview() {
  const container = byId('preview');
  container.replaceChildren();
  const pageCount = template === 'album' ? Math.ceil(selected.length / 2) : template === 'calendar' ? selected.length : 1;
  previewPage = Math.max(0, Math.min(previewPage, pageCount - 1));
  byId('preview-nav').hidden = pageCount <= 1;
  byId('preview-position').textContent = `${previewPage + 1} / ${pageCount}`;
  byId('prev-preview').disabled = previewPage === 0;
  byId('next-preview').disabled = previewPage >= pageCount - 1;
  if (template === 'gallery' || template === 'album') {
    const grid = element('div');
    grid.className = template === 'gallery' ? 'gallery' : 'spread';
    const indices = template === 'gallery' ? selected : selected.slice(previewPage * 2, previewPage * 2 + 2);
    grid.append(...indices.map(index => previewPhoto(index, template === 'gallery')));
    if (template === 'album' && indices.length === 1) grid.append(element('p', '빈 페이지'));
    container.append(grid);
  } else if (template === 'calendar') {
    container.append(previewPhoto(selected[previewPage], false), calendarGrid(2027, previewPage));
  } else {
    container.append(previewPhoto(selected[0], true));
    if (template === 'event') container.append(element('p', byId('caption').value.trim()));
  }
  const available = selected.map(index => dpi(photos[index].stats, choice('size').inches)).filter(Boolean);
  const lowest = available.length ? Math.min(...available) : null;
  const detail = available.length ? `선택 크기 기준 최저 ${Math.round(lowest)} DPI` : '인쇄 해상도를 확인할 수 없습니다.';
  const warning = lowest === null ? '' : lowest < 100
    ? ' · 경고: 이 크기로 인쇄하면 많이 흐려집니다. 더 작은 크기를 선택해 주세요.'
    : lowest < 200 ? ' · 주의: 인쇄 화질이 떨어질 수 있습니다. 더 작은 크기를 권장합니다.' : '';
  byId('resolution').textContent = (available.length < selected.length && available.length
    ? detail + ' · 일부 사진의 해상도 확인 필요' : detail) + warning;
  byId('resolution').classList.toggle('notice', Boolean(warning));
}

async function loadSettings() {
  settings = await (await request('/api/settings')).json();
  const help = settings.email || settings.phone ?
    `${[settings.email, settings.phone].filter(Boolean).join(' 또는 ')}로 접수번호를 알려 주세요.`
    : '접수 시 사용한 연락처와 접수번호를 준비해 주문 상담 채널로 요청해 주세요.';
  byId('privacy').textContent = `이름·연락처·이메일(입력 시)과 사진은 주문 상담·제작에 사용하며 접수일부터 ${settings.retentionDays}일간 보관합니다. 삭제 요청은 ${help}`;
}

function confirmation() {
  const summary = byId('summary');
  summary.replaceChildren();
  for (const [title, value] of [
    ['템플릿', templates[template][0]],
    ['인쇄 선택', printKeys().map(key => choice(key).name).join(' · ')],
    ['선택 사진', selected.map(index => photos[index].file.name +
      (photos[index].ai.style === 'original' ? '' : ` · ${aiLabel(photos[index].ai)}`)).join('\n')],
    ['첨부 원본', `${photos.length}장 · 선택 외 원본도 검수를 위해 첨부됩니다.`],
    ['가격', '가격은 시안과 함께 안내드립니다']
  ]) {
    const row = element('div');
    row.append(element('dt', title), element('dd', value));
    summary.append(row);
  }
  byId('ai-field').hidden = template !== 'restoration' && !usesAi();
  if (usesAi()) byId('ai').checked ||= byId('ai-consent').checked;
}

function showStep(next) {
  step = next;
  panels.forEach((panel, index) => { panel.hidden = index !== step; });
  indicators.forEach((indicator, index) => {
    indicator.disabled = index >= step || step === 5;
    if (index === Math.min(step, 4)) indicator.setAttribute('aria-current', 'step');
    else indicator.removeAttribute('aria-current');
  });
  byId('navigation').hidden = step === 5;
  byId('back').hidden = step === 0;
  byId('next').hidden = step >= 4;
  byId('next').textContent = step === 3 ? '선택 확인' : '다음';
  byId('notice').textContent = '';
  if (step === 1) {
    runAnalysis();
    renderPhotos();
  }
  if (step === 2) {
    for (const photo of photos) if (!aiChoiceValid(template, photo.ai)) photo.ai = { style: 'original' };
    byId('edit-photo').replaceChildren(...selected.map(index => new Option(photos[index].file.name, index)));
    syncCorrection();
  }
  if (step === 3) {
    showRecommendation(!printAdjusted);
    renderPreview();
  }
  if (step === 4) confirmation();
  panels[step].querySelector('h1').focus();
}

byId('files').addEventListener('change', event => {
  void addPhotos([...event.target.files]);
  event.target.value = '';
});
const drop = byId('drop');
drop.addEventListener('dragover', event => { event.preventDefault(); drop.dataset.active = ''; });
drop.addEventListener('dragleave', () => { delete drop.dataset.active; });
drop.addEventListener('drop', event => {
  event.preventDefault();
  delete drop.dataset.active;
  void addPhotos([...event.dataTransfer.files]);
});
byId('fill').addEventListener('click', () => { selected = recommendations(true); renderPhotos(); });
byId('edit-photo').addEventListener('change', syncCorrection);
byId('ai-consent').addEventListener('change', () => { byId('ai').checked = byId('ai-consent').checked; });
byId('apply-all').addEventListener('click', () => {
  const { ai } = editing();
  for (const index of selected) if (photos[index].image) photos[index].ai = { ...ai };
  byId('ai-notice').textContent = `${aiLabel(ai)} 스타일을 고른 사진 ${selected.length}장에 적용했습니다.`;
});
byId('save-corrected').addEventListener('click', () => working(byId('save-corrected'), byId('save-notice'), saveCorrected));
for (const key of Object.keys(original)) {
  byId(key).addEventListener('input', () => {
    const photo = photos[Number(byId('edit-photo').value)];
    photo.correction[key] = key === 'mode' ? byId(key).value : Number(byId(key).value);
    syncCorrection();
  });
}
for (const key of Object.keys(options)) {
  byId(key).addEventListener('change', () => {
    if (key === 'size') runAnalysis();
    renderPreview();
  });
}
for (const key of ['space', 'mood']) byId(key).addEventListener('change', () => showRecommendation(false));
byId('recommend').addEventListener('click', () => { showRecommendation(true); renderPreview(); });
byId('prev-preview').addEventListener('click', () => { previewPage--; renderPreview(); });
byId('next-preview').addEventListener('click', () => { previewPage++; renderPreview(); });
byId('back').addEventListener('click', () => { if (!uploading && !submitting) showStep(step - 1); });
indicators.forEach((indicator, index) => indicator.addEventListener('click', () => {
  if (!uploading && !submitting) showStep(index);
}));
byId('next').addEventListener('click', () => working(byId('next'), byId('notice'), async () => {
  if (step === 0 && template === 'event' && !byId('caption').value.trim()) throw new Error('대회·행사 문구를 입력해 주세요.');
  if (step === 1) {
    const [min, max] = selectionLimit();
    if (selected.length < min || selected.length > max) {
      throw new Error(`사진을 ${min === max ? min : `${min}~${max}`}장 선택해 주세요.`);
    }
    const baseline = recommendations();
    changedRecommendations = Math.max(baseline.filter(index => !selected.includes(index)).length,
      selected.filter(index => !baseline.includes(index)).length);
  }
  if (step === 3) {
    byId('back').disabled = true;
    try {
      await loadSettings();
    } finally {
      byId('back').disabled = false;
    }
    if (step !== 3) return;
  }
  showStep(step + 1);
}));

// fetch는 업로드 진행률을 알 수 없어 XHR로 보내고 진행 막대를 갱신한다.
function sendOrder(form) {
  const status = byId('upload-status');
  const bar = byId('upload-progress');
  const text = byId('upload-text');
  const show = ratio => {
    const percent = Math.round(ratio * 100);
    bar.value = percent;
    text.textContent = percent < 100 ? `사진을 올리는 중입니다 ${percent}% · 창을 닫지 마세요.` : '접수를 처리하고 있습니다.';
  };
  status.hidden = false;
  show(0);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/order');
    xhr.responseType = 'json';
    xhr.upload.addEventListener('progress', event => { if (event.lengthComputable) show(event.loaded / event.total); });
    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response?.orderId) resolve(xhr.response);
      else reject(new Error(xhr.response?.message ?? '요청을 처리하지 못했습니다.'));
    });
    xhr.addEventListener('error', () => reject(new Error('네트워크 연결을 확인한 뒤 다시 시도해 주세요.')));
    xhr.addEventListener('timeout', () => reject(new Error('업로드 시간이 초과되었습니다. 다시 시도해 주세요.')));
    xhr.send(form);
  }).finally(() => { status.hidden = true; });
}

byId('order-form').addEventListener('submit', event => {
  event.preventDefault();
  if (submitting || receivedId) return;
  void working(byId('submit'), byId('notice'), async () => {
    submitting = true;
    try {
      if (byId('phone').value.replace(/\D/g, '').length < 4) throw new Error('연락처는 숫자 4자리 이상으로 입력해 주세요.');
      if (usesAi() && !byId('ai').checked) throw new Error('AI 스타일을 고른 사진이 있어 Google AI 처리 동의가 필요합니다.');
      const names = Object.fromEntries(Object.keys(options).map(key => [key, choiceName(key)]));
      const order = {
        template, selected,
        customer: Object.fromEntries(['name', 'phone', 'email', 'notes'].map(key => [key, byId(key).value.trim()])),
        selections: {
          ...names, kelvin: '5000K 표준', platform: 'potecai.net',
          space: byId('space').value, mood: byId('mood').value,
          caption: template === 'event' ? byId('caption').value.trim() : ''
        },
        analysis: analysis.entries.map(({ group, label, reason }) => ({ group, label, reason })),
        correction: photos.map(photo => photo.correction),
        metrics: {
          analysisMs: Math.round(analysisMs),
          changedRecommendations
        },
        ai: photos.map((photo, index) => selected.includes(index) ? photo.ai : { style: 'original' }),
        consent: { privacy: byId('consent').checked, ai: byId('ai').checked },
        honeypot: byId('honeypot').value
      };
      const form = new FormData();
      form.append('order', JSON.stringify(order));
      for (const { file } of photos) form.append('photos', file);
      ({ orderId: receivedId } = await sendOrder(form));
      byId('order-id').textContent = receivedId;
      byId('status-link').href = `/status.html?orderId=${encodeURIComponent(receivedId)}`;
      contactLinks(byId('contacts'), settings, receivedId,
        `${templates[template][0]} · ${printKeys().map(key => choice(key).name).join(' · ')} · 사진 ${selected.length}장`);
      for (const photo of photos) URL.revokeObjectURL(photo.url);
      showStep(5);
    } finally {
      submitting = false;
    }
  });
});

byId('copy').addEventListener('click', () => working(byId('copy'), byId('notice'), async () => {
  await navigator.clipboard.writeText(receivedId);
  byId('notice').textContent = '접수번호를 복사했습니다.';
}));
