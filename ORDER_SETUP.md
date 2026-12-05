# 사진 주문 설정

1. Cloudflare Pages의 빌드 출력 폴더를 `site`로 지정합니다. Pages Functions는 저장소 루트의 `functions/`를 사용합니다. Wrangler로 관리할 때는 `wrangler.toml.example`을 참고합니다.
2. 비공개 R2 버킷을 만들고 Pages 환경에 `ORDER_BUCKET`으로 연결합니다. 주문은 `orders/`, 사진과 시안은 `photos/`, 일별 한도 기록은 `limits/`에 저장됩니다.
3. Pages 환경 비밀값에 `ADMIN_PASSWORD`를 설정합니다. 시험 사이트의 Basic 인증과 작업자 로그인은 함께 사용할 수 있습니다. 작업자 인증에는 `X-Admin-Password` 헤더를 사용합니다.
4. `/admin.html`의 **링크·안내 설정**에서 스마트스토어와 카카오톡 HTTPS 주소, 문의 메일, 전화번호, 사진 보관 일수를 저장합니다. 삭제 요청을 받을 메일 또는 전화번호를 입력합니다. 설정은 R2의 `settings.json`에 저장됩니다. 초기 보관 기간은 30일입니다.
5. 옛 사진 AI 복원을 사용할 경우에만 `GEMINI_API_KEY`와 이미지 입력 및 출력을 지원하는 `GEMINI_IMAGE_MODEL`을 Pages 환경에 설정합니다. 모델 ID만 입력합니다. 고객이 별도로 동의한 주문에서 작업자가 선택한 원본 1장을 Google로 보내 후보를 생성합니다. [Google 이미지 생성 API 문서](https://ai.google.dev/gemini-api/docs/image-generation)
6. 기존 접수 웹훅을 사용하는 경우에만 `NOTIFY_WEBHOOK_URL`을 비밀값으로 설정합니다. 접수번호, 이름, 연락처가 지정된 주소로 전송됩니다.

사진은 최대 20장, 장당 15MB, 총합 90MB까지 접수합니다. 보관 기간 만료분은 [운영 매뉴얼](OPERATIONS.md)에 따라 작업자가 삭제합니다. 로컬 API 테스트는 `node --test test/*.test.mjs`로 실행합니다.
