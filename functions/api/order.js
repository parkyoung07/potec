const MAX_PHOTOS = 20;
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const IMAGE_MIME_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
  'image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence',
  'image/tiff', 'image/bmp', 'image/x-ms-bmp'
]);
const SELECTION_KEYS = ['engine', 'paper', 'kelvin', 'frame', 'resolution', 'warranty', 'platform'];

function errorResponse(message, status) {
  return Response.json({ message }, { status });
}

function readText(value, maxLength) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length <= maxLength ? trimmed : null;
}

function validateOrder(payload) {
  const name = readText(payload?.customer?.name, 100);
  const phone = readText(payload?.customer?.phone, 40);
  const email = readText(payload?.customer?.email ?? '', 254);
  const notes = readText(payload?.customer?.notes ?? '', 2000);
  if (!name || !phone || !/^[0-9]+(?:-[0-9]+)*$/.test(phone)) return null;
  if (email === null || (email && !/^[^\s@]+@[^\s@]+$/.test(email)) || notes === null) return null;

  const selections = Object.fromEntries(
    SELECTION_KEYS.map(key => [key, readText(payload?.selections?.[key], 500)])
  );
  if (!selections.paper || !selections.kelvin || !selections.frame) return null;
  return { customer: { name, phone, email, notes }, selections };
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
      const saved = await bucket.put(
        `orders/${orderId}.json`,
        JSON.stringify({ orderId, receivedAt, ...order, photos: attachments }),
        {
          onlyIf: { etagDoesNotMatch: '*' },
          httpMetadata: { contentType: 'application/json' }
        }
      );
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

  let data;
  try {
    data = await readOrder(request);
  } catch {
    return errorResponse('주문 데이터 형식을 확인해 주세요.', 400);
  }

  const order = validateOrder(data.payload);
  if (!order) return errorResponse('고객 정보와 주문 선택 항목을 확인해 주세요.', 400);
  if (data.photos.length > MAX_PHOTOS || data.photos.some(photo => photo.size > MAX_PHOTO_BYTES)) {
    return errorResponse('사진은 최대 20장, 장당 15MB까지 첨부할 수 있습니다.', 413);
  }
  if (data.photos.some(photo => !(photo instanceof File) || !photo.size || !IMAGE_MIME_TYPES.has(photo.type))) {
    return errorResponse('지원되는 이미지 파일을 첨부해 주세요.', 400);
  }

  let orderId;
  try {
    orderId = await saveOrder(bucket, order, data.photos);
  } catch {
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

  return Response.json({ orderId }, { status: 201 });
}
