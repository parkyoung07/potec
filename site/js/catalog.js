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

export const statuses = ['접수', '검수 중', '시안 도착', '수정 요청', '확정', '제작 중', '발송 완료'];
export const maxPhotoBytes = 15 * 1024 * 1024;
export const maxTotalBytes = 90 * 1024 * 1024;

export function calendarMonth(year, month) {
  return {
    offset: new Date(Date.UTC(year, month, 1)).getUTCDay(),
    days: new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  };
}
