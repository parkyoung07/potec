export const byId = id => document.getElementById(id);

export function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(text, action) {
  const node = element('button', text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

export function link(text, href) {
  const anchor = element('a', text);
  anchor.href = href;
  return anchor;
}

export async function request(url, { data, ...options } = {}) {
  if (data !== undefined) {
    options.headers = { ...options.headers, 'Content-Type': 'application/json' };
    options.body = JSON.stringify(data);
  }
  const response = await fetch(url, options);
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw Object.assign(new Error(error.message ?? '요청을 처리하지 못했습니다.'), { status: response.status });
  }
  return response;
}

export function contactLinks(container, settings, id) {
  container.replaceChildren();
  for (const [title, key] of [['스마트스토어', 'storeUrl'], ['카카오톡 채팅', 'kakaoUrl']]) {
    if (settings[key]?.startsWith('https://')) container.append(link(title, settings[key]));
  }
  if (settings.email) {
    const address = encodeURIComponent(settings.email).replace('%40', '@');
    container.append(link('메일 문의', `mailto:${address}?subject=${encodeURIComponent(`포텍 주문 문의 ${id}`)}`));
  }
  if (!container.childElementCount) container.textContent = '연락처로 안내드립니다';
  if (settings.phone) container.append(element('p', `문의 전화 ${settings.phone}`));
}

export function selectOptions(select, values) {
  select.replaceChildren(...values.map((name, index) => new Option(name, index)));
}

export async function working(control, notice, action) {
  control.disabled = true;
  notice.textContent = '';
  try {
    await action();
  } catch (error) {
    notice.textContent = error.message || '다시 시도해 주세요.';
  } finally {
    control.disabled = false;
  }
}

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const anchor = link('', url);
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
