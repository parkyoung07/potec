import { fail, json, readRecord, writeRecord } from '../_shared.js';
import { getSettings, validateSettings } from '../settings.js';

export async function onRequestGet({ env }) {
  return json(await getSettings(env.ORDER_BUCKET));
}

export async function onRequestPut({ request, env }) {
  const settings = validateSettings(await request.json().catch(() => null));
  if (!settings) return fail('HTTPS 링크, 연락처, 보관 기간을 확인해 주세요.', 400);
  const previous = await readRecord(env.ORDER_BUCKET, 'settings.json');
  if (!await writeRecord(env.ORDER_BUCKET, 'settings.json', settings, previous)) {
    return fail('설정이 변경되었습니다. 다시 시도해 주세요.', 409);
  }
  return json(settings);
}
