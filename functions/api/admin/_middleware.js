import { digest, fail } from '../_shared.js';

export async function onRequest({ request, env, next }) {
  const expected = env.ADMIN_PASSWORD;
  const supplied = request.headers.get('X-Admin-Password');
  if (!expected || !supplied) return fail('관리자 인증이 필요합니다.', 401);
  const [a, b] = await Promise.all([digest(expected), digest(supplied)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  if (difference) return fail('관리자 인증이 필요합니다.', 401);
  if (!env.ORDER_BUCKET) return fail('주문 저장소를 사용할 수 없습니다.', 503);
  try {
    return await next();
  } catch {
    return fail('저장소 작업에 실패했습니다. 다시 시도해 주세요.', 503);
  }
}
