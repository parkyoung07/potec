import { imageTypes, maxPhotoBytes } from '../../site/js/catalog.js';

export const json = (data, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store' }
});
export const fail = (message, status) => json({ message }, status);
export const idPattern = /^PT-\d{8}-[A-Z0-9]{4}$/;
export const orderKey = id => `orders/${id}.json`;
export const ip = request => request.headers.get('CF-Connecting-IP') || 'unknown';
export async function validPhoto(file) {
  if (!(file instanceof File) || !file.size || file.size > maxPhotoBytes ||
      !imageTypes.has(file.type) || /\.svgz?$/i.test(file.name)) return false;
  const bytes = new Uint8Array(await file.slice(0, 128).arrayBuffer());
  const text = new TextDecoder('latin1').decode(bytes);
  const startsWith = (...signature) => signature.every((byte, index) => bytes[index] === byte);
  switch (file.type) {
    case 'image/jpeg':
      return startsWith(0xff, 0xd8, 0xff);
    case 'image/png':
      return startsWith(137, 80, 78, 71, 13, 10, 26, 10);
    case 'image/gif':
      return /^GIF8[79]a/.test(text);
    case 'image/webp':
      return text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP';
    case 'image/tiff':
      return startsWith(73, 73, 42, 0) || startsWith(77, 77, 0, 42) ||
        startsWith(73, 73, 43, 0) || startsWith(77, 77, 0, 43);
    case 'image/bmp':
    case 'image/x-ms-bmp':
      return /^(BM|BA|CI|CP|IC|PT)/.test(text);
    default:
      // AVIF and HEIF containers declare their file type and compatible brands.
      return text.slice(4, 8) === 'ftyp' &&
        /avif|avis|heic|heix|hevc|hevx|heim|heis|hevm|hevs|mif1|msf1/.test(text.slice(8));
  }
}

export async function digest(value) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return new Uint8Array(hash);
}

export async function counterKey(scope, value) {
  const hash = await digest(value);
  const date = new Date().toISOString().slice(0, 10);
  return `limits/${scope}/${date}/${Array.from(hash, n => n.toString(16).padStart(2, '0')).join('')}`;
}

export async function readRecord(bucket, key) {
  const object = await bucket.get(key);
  return object ? { data: await object.json(), etag: object.etag } : null;
}

export function writeRecord(bucket, key, data, previous) {
  const customMetadata = key.startsWith('orders/') ? {
    summary: JSON.stringify({
      orderId: data.orderId, receivedAt: data.receivedAt, template: data.template,
      status: data.status, deleting: data.deleting, metrics: data.metrics
    })
  } : undefined;
  return bucket.put(key, JSON.stringify(data), {
    onlyIf: previous ? { etagMatches: previous.etag } : { etagDoesNotMatch: '*' },
    httpMetadata: { contentType: 'application/json' },
    customMetadata
  });
}

export async function reserve(bucket, key, limit) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const current = await readRecord(bucket, key);
    const count = current?.data.count ?? 0;
    if (count >= limit) return false;
    if (await writeRecord(bucket, key, { count: count + 1 }, current)) return true;
  }
  throw new Error('Counter contention');
}

export async function release(bucket, key) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const current = await readRecord(bucket, key);
    if (!current?.data.count) return;
    if (await writeRecord(bucket, key, { count: current.data.count - 1 }, current)) return;
  }
  throw new Error('Counter contention');
}

export async function getOrder(bucket, id) {
  if (typeof id !== 'string' || !idPattern.test(id)) return null;
  const record = await readRecord(bucket, orderKey(id));
  return record?.data.deleting ? null : record;
}

export async function storeImage(bucket, file, name = file.name) {
  const key = `photos/${crypto.randomUUID()}`;
  await bucket.put(key, file, { httpMetadata: { contentType: file.type } });
  return { key, name: name || '사진', type: file.type, size: file.size };
}

export async function imageResponse(bucket, attachment, download = false) {
  if (!attachment || !imageTypes.has(attachment.type)) return fail('이미지를 찾을 수 없습니다.', 404);
  const object = await bucket.get(attachment.key);
  if (!object) return fail('이미지를 찾을 수 없습니다.', 404);
  const headers = {
    'Content-Type': attachment.type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; sandbox"
  };
  if (download) headers['Content-Disposition'] = 'attachment';
  return new Response(object.body, { headers });
}
