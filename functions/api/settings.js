import { fail, json, readRecord } from './_shared.js';

export const defaults = {
  storeUrl: '',
  kakaoUrl: 'https://open.kakao.com/o/sxibQ50i',
  email: 'framemaster1991@gmail.com',
  phone: '010-5343-7808',
  retentionDays: 30
};

export function validateSettings(input) {
  const output = {};
  for (const key of ['storeUrl', 'kakaoUrl', 'email', 'phone']) {
    if (typeof input?.[key] !== 'string' || input[key].length > 500) return null;
    output[key] = input[key].trim();
  }
  for (const key of ['storeUrl', 'kakaoUrl']) {
    if (!output[key]) continue;
    try {
      const url = new URL(output[key]);
      if (url.protocol !== 'https:' || url.username || url.password) return null;
      output[key] = url.href;
    } catch {
      return null;
    }
  }
  if (output.email && !/^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(output.email)) return null;
  if (output.phone && !/^[+\d][\d ()-]{2,39}$/.test(output.phone)) return null;
  if (!Number.isInteger(input.retentionDays) || input.retentionDays < 1 || input.retentionDays > 3650) return null;
  return { ...output, retentionDays: input.retentionDays };
}

export async function getSettings(bucket) {
  const record = await readRecord(bucket, 'settings.json');
  return validateSettings(record?.data) ?? { ...defaults };
}

export async function onRequestGet({ env }) {
  if (!env.ORDER_BUCKET) return fail('설정 저장소를 사용할 수 없습니다.', 503);
  return json(await getSettings(env.ORDER_BUCKET));
}
