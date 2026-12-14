export const sizes = [
  { name: '5x7인치 (13x18cm)', inches: [5, 7] },
  { name: '8x10인치 (20x25cm)', inches: [8, 10] },
  { name: '11x14인치 (28x35cm)', inches: [11, 14] },
  { name: '16x20인치 (40x50cm)', inches: [16, 20] },
  { name: '20x30인치 (50x75cm)', inches: [20, 30] },
  { name: 'A3 규격 (29.7x42cm)', inches: [29.7 / 2.54, 42 / 2.54] }
];
export const papers = [
  { name: '독일 하네뮬레 포토 라그 308g (100% Cotton)' },
  { name: '일포드 바리타 310g (ILFORD Gold Fibre Silk)' },
  { name: '아카이벌 뮤지엄 캔버스 380g (Museum Canvas)' }
];
export const mouldings = [
  { name: '라슨쥴 220940 매트 블랙', spec: '폭 15mm · 깊이 25mm', width: 15, color: '#303030' },
  { name: '라슨쥴 220941 갤러리 화이트', spec: '폭 15mm · 깊이 25mm', width: 15, color: '#fff' },
  { name: '라슨쥴 5245G 샴페인 골드', spec: '폭 22mm · 깊이 25mm', width: 22, color: '#b69e70' },
  { name: '예가 241-19 내추럴 원목', spec: '17×29T · 솔리드 우드', width: 17, color: '#a9835e' },
  { name: '성창 SC-M02 헤어라인 실버', spec: '폭 9mm · 깊이 25mm', width: 9, color: '#aaa' },
  { name: '하이우드 M102 클래식 월넛', spec: '폭 22mm · 깊이 28mm', width: 22, color: '#62483b' }
];
export const mats = [
  { name: '여백 없음', cm: 0 },
  { name: '2cm 슬림 매트', cm: 2 },
  { name: '4cm 와이드 매트', cm: 4 }
];
export const imageTypes = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
  'image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence',
  'image/tiff', 'image/bmp', 'image/x-ms-bmp'
]);

export const templates = {
  family: ['가족사진 액자', 1, 1, '가족사진 한 장을 담는 액자'],
  gallery: ['갤러리 액자 3장 구성', 3, 3, '세 장을 나란히 배치하는 구성'],
  restoration: ['옛 사진 복원 액자', 1, 1, '옛 사진 한 장의 복원 범위를 상담합니다'],
  longevity: ['장수사진 액자', 1, 1, '인물 사진 한 장을 담는 액자'],
  album: ['아이 성장앨범', 10, 20, '성장 사진을 순서대로 배치하는 앨범'],
  event: ['기념 액자', 1, 1, '대회·행사 문구와 사진을 담는 액자'],
  calendar: ['사진 달력', 12, 12, '2027년 1월부터 12월까지 월별 사진 한 장']
};

// AI 스타일: 고객은 카드 하나만 고른다. 프롬프트는 서버(Gemini 호출)에서만 쓰인다.
// 특정 회사·작가의 화풍 이름은 쓰지 않는다(저작권·브랜드 위험).
const keepIdentity = '인물의 얼굴 형태, 이목구비와 특징을 바꾸지 말고 원래 구도와 신원을 보존해 주세요.';
// 액자 상품이라 결과 그림 안에 액자나 테두리가 들어가면 안 된다.
const noFrame = '액자, 테두리, 여백, 서명, 글자를 그려 넣지 말고 화면 끝까지 채워 주세요.';
export const aiStyles = {
  original: { name: '원본 그대로', description: '손대지 않고 그대로 인쇄합니다' },
  sharpen: {
    name: 'AI 선명하게', description: '흐림과 노이즈를 줄여 큰 액자도 또렷하게',
    prompt: `이 사진의 흐림과 노이즈를 줄이고 디테일을 자연스럽게 살려 고해상도로 선명하게 만들어 주세요. 색감은 원본에 가깝게 유지하세요. ${keepIdentity}`
  },
  restore: {
    name: 'AI 컬러 복원', description: '흑백·바랜 사진을 컬러로, 긁힘과 얼룩 제거',
    prompt: `옛 사진의 얼룩, 긁힘과 색 바램을 자연스럽게 복원하고, 흑백이면 시대에 맞는 자연스러운 색으로 채색해 주세요. ${keepIdentity}`
  },
  paint: {
    name: 'AI 그림으로', description: '사진을 액자에 어울리는 그림으로',
    variants: {
      oil: ['유화', `이 사진을 붓 터치가 살아 있는 고전 유화 작품으로 바꿔 주세요. ${noFrame} ${keepIdentity}`],
      watercolor: ['수채화', `이 사진을 맑고 부드러운 수채화 작품으로 바꿔 주세요. ${noFrame} ${keepIdentity}`],
      pencil: ['연필 소묘', `이 사진을 섬세한 흑연 연필 소묘 작품으로 바꿔 주세요. 종이 가장자리나 원본 사진의 테두리가 보이지 않게, 연필 선이 네 변 끝까지 닿게 그려 주세요. ${noFrame} ${keepIdentity}`]
    }
  },
  attire: {
    name: 'AI 의상·배경 정돈', description: '단정한 정장·한복과 깔끔한 배경', templates: ['longevity'],
    variants: {
      suit: ['정장', `인물의 옷을 단정한 짙은 색 정장으로 바꾸고 배경을 부드러운 단색 스튜디오 배경으로 정리해 주세요. ${noFrame} ${keepIdentity}`],
      hanbok: ['한복', `인물의 옷을 단아한 전통 한복으로 바꾸고 배경을 부드러운 단색 스튜디오 배경으로 정리해 주세요. ${noFrame} ${keepIdentity}`]
    }
  }
};
export const restorationPrompt = `옛 사진의 얼룩, 긁힘과 색 바램을 자연스럽게 복원해 주세요. ${keepIdentity}`;

// 주어진 템플릿에서 고를 수 있는 스타일인지, 그리고 프롬프트를 돌려준다(없으면 null).
export function aiPrompt(template, choice) {
  const style = aiStyles[choice?.style];
  if (!style || choice.style === 'original') return null;
  if (style.templates && !style.templates.includes(template)) return null;
  if (style.variants) return style.variants[choice.variant]?.[1] ?? null;
  return choice.variant ? null : style.prompt;
}
export const aiChoiceValid = (template, choice) =>
  choice?.style === 'original' ? !choice.variant : aiPrompt(template, choice) !== null;

export const statuses =['접수', '검수 중', '시안 도착', '수정 요청', '확정', '제작 중', '발송 완료'];
export const maxPhotoBytes = 15 * 1024 * 1024;
export const maxTotalBytes = 90 * 1024 * 1024;

export function calendarMonth(year, month) {
  return {
    offset: new Date(Date.UTC(year, month, 1)).getUTCDay(),
    days: new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  };
}
