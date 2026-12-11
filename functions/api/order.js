import { templates, sizes, papers, mouldings, mats, maxTotalBytes, maxPhotoBytes, aiChoiceValid } from '../../site/js/catalog.js';
import { counterKey, fail as errorResponse, ip, reserve, release, validPhoto, json, orderKey, writeRecord } from './_shared.js';
import { getSettings } from './settings.js';

const SELECTION_KEYS = ['engine', 'paper', 'kelvin', 'frame', 'resolution', 'warranty', 'platform'];

function readText(value, maxLength) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length <= maxLength ? trimmed : null;
}

function validateOrder(payload, photoCount) {
  const name = readText(payload?.customer?.name, 100);
  const phone = readText(payload?.customer?.phone, 40);
  const email = readText(payload?.customer?.email ?? '', 254);
  const notes = readText(payload?.customer?.notes ?? '', 2000);
  if (!name || !phone || !/^[0-9]+(?:-[0-9]+)*$/.test(phone) || phone.replaceAll('-', '').length < 4) return null;
  if (email === null || (email && !/^[^\s@]+@[^\s@]+$/.test(email)) || notes === null) return null;

  const selections = Object.fromEntries(
    SELECTION_KEYS.map(key => [key, readText(payload?.selections?.[key], 500)])
  );
  if (!selections.paper || !selections.kelvin) return null;
  const { template, analysis, correction, metrics, selected, consent } = payload;
  if (typeof template !== 'string' || !Object.hasOwn(templates, template)) return null;
  const [, min, max] = templates[template];
  if (selected?.length < min || selected?.length > max ||
      !Array.isArray(selected) || new Set(selected).size !== selected.length ||
      selected.some(index => !Number.isInteger(index) || index < 0 || index >= photoCount)) return null;

  for (const [key, choices] of Object.entries({ size: sizes, paper: papers, frame: mouldings, mat: mats })) {
    if (template === 'calendar' && (key === 'frame' || key === 'mat')) {
      selections[key] = '해당 없음';
      continue;
    }
    if (!choices.some(choice => choice.name === payload.selections[key])) return null;
    selections[key] = payload.selections[key];
  }
  for (const key of ['space', 'mood', 'caption']) {
    selections[key] = readText(payload.selections[key] ?? '', 150);
    if (selections[key] === null) return null;
  }
  if (template === 'event' && !selections.caption) return null;

  if (!Array.isArray(correction) || correction.length !== photoCount ||
      correction.some(item => !['original', 'auto', 'mono'].includes(item?.mode) ||
        !['brightness', 'contrast'].every(key => Number.isFinite(item[key]) && Math.abs(item[key]) <= 50))) return null;
  if (!Array.isArray(analysis) || analysis.length !== photoCount ||
      analysis.some(item => !['추천', '확인 필요', '비슷한 사진'].includes(item?.label) ||
        typeof item.reason !== 'string' || item.reason.length > 500 ||
        !Number.isInteger(item.group) || item.group < 0 || item.group >= photoCount)) return null;
  const ai = payload.ai ?? Array.from({ length: photoCount }, () => ({ style: 'original' }));
  if (!Array.isArray(ai) || ai.length !== photoCount || ai.some(choice => !aiChoiceValid(template, choice))) return null;
  const usesAi = ai.some(choice => choice.style !== 'original');
  if (usesAi && consent?.ai !== true) return null;
  if (!Number.isFinite(metrics?.analysisMs) || metrics.analysisMs < 0 ||
      !Number.isInteger(metrics.changedRecommendations) || metrics.changedRecommendations < 0 ||
      metrics.changedRecommendations > photoCount) return null;

  return {
    customer: { name, phone, email, notes }, template, selections, selected,
    analysis: analysis.map(({ label, reason, group }) => ({ label, reason, group })),
    correction: correction.map(({ mode, brightness, contrast }) => ({ mode, brightness, contrast })),
    metrics: { analysisMs: metrics.analysisMs, changedRecommendations: metrics.changedRecommendations },
    ai: ai.map(({ style, variant }) => (variant ? { style, variant } : { style })),
    consent: { privacy: true, ai: (template === 'restoration' || usesAi) && consent.ai === true },
    status: '접수'
  };
}

async function readOrder(request) {
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (type === 'application/json') return { payload: await request.json(), photos: [] };
  if (type === 'multipart/form-data') {
    const form = await request.formData();
    return { payload: JSON.parse(form.get('order')), photos: form.getAll('photos') };
  }
  throw new Error('Unsupported content type');
}

function makeOrderId(timestamp) {
  const date = timestamp.slice(0, 10).replaceAll('-', '');
  const random = crypto.getRandomValues(new Uint32Array(1))[0];
  const suffix = (random % (36 ** 4)).toString(36).padStart(4, '0').toUpperCase();
  return `PT-${date}-${suffix}`;
}

async function saveOrder(bucket, order, photos) {
  const photoPrefix = `photos/${crypto.randomUUID()}`;
  const attachments = [];
  const receivedAt = new Date().toISOString();
  try {
    for (const photo of photos) {
      const key = `${photoPrefix}/${attachments.length + 1}`;
      const attachment = { key, name: photo.name, type: photo.type, size: photo.size };
      attachments.push(attachment);
      await bucket.put(key, photo, { httpMetadata: { contentType: photo.type } });
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      const orderId = makeOrderId(receivedAt);
      const saved = await writeRecord(bucket, orderKey(orderId), {
        orderId, receivedAt, ...order, photos: attachments
      });
      if (saved) return orderId;
    }
    throw new Error('Unable to allocate order ID');
  } catch (error) {
    if (attachments.length) {
      try {
        await bucket.delete(attachments.map(photo => photo.key));
      } catch {
        console.error('Order attachment cleanup failed');
      }
    }
    throw error;
  }
}

export async function onRequestPost({ request, env }) {
  const bucket = env.ORDER_BUCKET;
  if (!bucket) return errorResponse('주문 저장소(ORDER_BUCKET)가 연결되지 않았습니다.', 503);

  if (Number(request.headers.get('Content-Length')) > maxTotalBytes + 1024 * 1024) {
    return errorResponse('사진 총합은 90MB까지 첨부할 수 있습니다.', 413);
  }
  let data;
  try {
    data = await readOrder(request);
  } catch {
    return errorResponse('주문 데이터 형식을 확인해 주세요.', 400);
  }

  if (data.payload?.honeypot || data.payload?.consent?.privacy !== true) {
    return errorResponse('개인정보 및 사진 수집·이용 동의를 확인해 주세요.', 400);
  }
  const totalBytes = data.photos.reduce((total, photo) => total + (photo.size ?? 0), 0);
  if (totalBytes > maxTotalBytes) return errorResponse('사진 총합은 90MB까지 첨부할 수 있습니다.', 413);
  if (data.photos.length > 20 || data.photos.some(photo => photo.size > maxPhotoBytes)) {
    return errorResponse('사진은 최대 20장, 장당 15MB까지 첨부할 수 있습니다.', 413);
  }
  if ((await Promise.all(data.photos.map(validPhoto))).includes(false)) {
    return errorResponse('지원되는 이미지 파일을 첨부해 주세요.', 400);
  }

  const order = validateOrder(data.payload, data.photos.length);
  if (!order) return errorResponse('고객 정보와 주문 선택 항목을 확인해 주세요.', 400);
  Object.assign(order.metrics, { photoCount: data.photos.length, totalBytes });

  let orderId;
  let reservation;
  try {
    const key = await counterKey('orders', ip(request));
    if (!await reserve(bucket, key, 20)) return errorResponse('오늘 접수 한도에 도달했습니다.', 429);
    reservation = key;
    order.consent.retentionDays = (await getSettings(bucket)).retentionDays;
    orderId = await saveOrder(bucket, order, data.photos);
  } catch {
    if (reservation) await release(bucket, reservation).catch(() => console.error('Order quota release failed'));
    console.error('Order storage failed');
    return errorResponse('주문을 저장할 수 없습니다.', 503);
  }

  if (env.NOTIFY_WEBHOOK_URL) {
    const { name, phone } = order.customer;
    try {
      const response = await fetch(env.NOTIFY_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, name, phone }),
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) console.warn('Order notification failed', response.status);
    } catch {
      console.warn('Order notification failed');
    }
  }

  return json({ orderId }, 201);
}
