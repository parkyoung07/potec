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

// 접수 후 상담·결제로 이어지는 버튼 3개. 링크는 작업자 화면 '링크·안내 설정'에서 넣는다.
// 아직 넣지 않은 링크는 자리만 '연결 준비 중'으로 보인다.
export function contactLinks(container, settings, id, details = '') {
  container.replaceChildren();
  container.classList.add('contacts');
  const address = settings.email ? encodeURIComponent(settings.email).replace('%40', '@') : '';
  const body = [`접수번호: ${id}`, details, '', '문의 내용:'].filter(line => line !== null).join('\n');
  const slots = [
    ['store', '스마트스토어에서 결제하기', `결제할 때 배송 메모에 접수번호 ${id}를 적어 주세요.`,
      settings.storeUrl?.startsWith('https://') ? settings.storeUrl : ''],
    ['kakao', '카카오톡으로 상담하기', `오픈채팅방에 접수번호 ${id}를 보내 주세요.`,
      settings.kakaoUrl?.startsWith('https://') ? settings.kakaoUrl : ''],
    ['mail', '이메일로 문의하기', '접수번호와 주문 내용이 메일에 미리 적혀 있습니다.',
      address ? `mailto:${address}?subject=${encodeURIComponent(`포텍 주문 문의 ${id}`)}&body=${encodeURIComponent(body)}` : '']
  ];
  for (const [kind, title, hint, href] of slots) {
    const card = element(href ? 'a' : 'div');
    card.className = `contact contact-${kind}`;
    if (href) {
      card.href = href;
      if (href.startsWith('https://')) { card.target = '_blank'; card.rel = 'noopener'; }
    } else {
      card.setAttribute('aria-disabled', 'true');
    }
    card.append(element('strong', title), element('span', href ? hint : '연결 준비 중'));
    container.append(card);
  }
  if (settings.phone) container.append(element('p', `전화 문의 ${settings.phone}`));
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
