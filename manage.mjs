// POTEC 사이트 관리 도구.  실행: 저장소 폴더에서 `.\potec` (Windows) 또는 `node manage.mjs`
// 비밀번호와 API 키는 이 파일이나 저장소에 저장하지 않고 Cloudflare에만 보냅니다.
import { execFileSync, execSync, spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const SITE = 'https://potecai.net';
const WORKER = 'curly-breeze-c7d8';
const ACCOUNT_ID = '68c5732dcdbf8f40e1caf25e52da0b55';
const WRANGLER = 'npx --yes wrangler@4.104.0';
const IMAGE_MODEL = 'gemini-3.1-flash-image';

const say = (text = '') => console.log(text);

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

// 입력한 글자가 화면에 보이지 않는 입력
function askHidden(question) {
  if (!process.stdin.isTTY) {
    throw new Error('숨김 입력을 할 수 없는 창입니다. Windows PowerShell 또는 명령 프롬프트에서 실행하세요.');
  }
  return new Promise((resolve, reject) => {
    process.stdout.write(question);
    let value = '';
    const done = () => {
      process.stdin.off('data', onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
    };
    const onData = chunk => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') { done(); return resolve(value); }
        if (char === '\u0003') { done(); return reject(new Error('취소했습니다.')); }
        if (char === '\u0008' || char === '\u007f') { value = value.slice(0, -1); continue; }
        if (char === '\u001b') return; // 화살표 키 등은 무시
        value += char;
      }
    };
    process.stdin.setEncoding('utf8');
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', onData);
  });
}

function run(command, { input } = {}) {
  return new Promise(resolve => {
    const child = spawn(command, {
      cwd: ROOT,
      shell: true,
      stdio: [input === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'],
      env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID }
    });
    if (input !== undefined) child.stdin.end(input);
    child.on('close', code => resolve(code === 0));
    child.on('error', () => resolve(false));
  });
}

const wrangler = (args, options) => run(`${WRANGLER} ${args}`, options);

function git(...args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

async function httpStatus(path, headers) {
  try {
    const response = await fetch(SITE + path, { headers, signal: AbortSignal.timeout(15000) });
    return response.status;
  } catch {
    return 0;
  }
}

async function login() {
  say('브라우저가 열리면 potecai.net을 관리하는 Cloudflare 계정으로 로그인하고 허용을 누르세요.');
  await wrangler('login');
  await wrangler('whoami');
}

async function status() {
  say(`\n[${SITE} 화면 확인]`);
  for (const [path, label] of [['/', '홈'], ['/order', '주문'], ['/ai', 'AI 사진 보정'], ['/status', '주문 조회'], ['/admin', '작업자 화면'], ['/api/settings', '연락처·설정']]) {
    const code = await httpStatus(path);
    say(`  ${code === 200 ? '정상' : '확인 필요'}  ${label} (${path}) ${code || '연결 실패'}`);
  }
  say('\n[비밀값 등록 여부] 값은 누구도 다시 볼 수 없습니다.');
  let names;
  try {
    const output = execSync(`${WRANGLER} secret list --name ${WORKER}`, {
      cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID }
    });
    names = JSON.parse(output.slice(output.indexOf('['))).map(item => item.name);
  } catch {
    return say('  목록을 가져오지 못했습니다. 메뉴 1번으로 로그인하세요.');
  }
  for (const [name, label, fix] of [['ADMIN_PASSWORD', '작업자 비밀번호', 3], ['GEMINI_API_KEY', 'AI 키', 4], ['GEMINI_IMAGE_MODEL', 'AI 모델 이름', 4]]) {
    say(names.includes(name) ? `  등록됨  ${label}` : `  없음    ${label} → 메뉴 ${fix}번`);
  }
}

async function setPassword() {
  say('\n작업자 화면(potecai.net/admin)의 비밀번호를 새로 정합니다.');
  say('10자 이상, 영문·숫자·기호만 사용합니다(한글 불가). 입력한 글자는 화면에 보이지 않습니다.');
  const first = await askHidden('새 비밀번호: ');
  if (!/^[\x21-\x7e]{10,100}$/.test(first)) return say('조건에 맞지 않습니다. 10자 이상, 공백과 한글 없이 입력하세요.');
  if (first !== await askHidden('한 번 더 입력: ')) return say('두 번 입력한 값이 다릅니다. 바꾸지 않았습니다.');
  if (!await wrangler(`secret put ADMIN_PASSWORD --name ${WORKER}`, { input: first })) {
    return say('저장하지 못했습니다. 메뉴 1번으로 로그인한 뒤 다시 시도하세요.');
  }
  say('저장했습니다. 실제 로그인이 되는지 확인합니다...');
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 3000));
    if (await httpStatus('/api/admin/orders', { 'X-Admin-Password': first }) === 200) {
      return say(`확인 완료. ${SITE}/admin 에서 새 비밀번호로 로그인하세요.`);
    }
  }
  say('아직 반영 전일 수 있습니다. 1분 뒤 작업자 화면에서 로그인해 보세요.');
}

async function setGeminiKey() {
  say('\nAI 보정에 쓰는 제미나이 API 키를 바꿉니다. 포텍 명의로 결제한 키만 사용하세요.');
  const key = await askHidden('새 API 키 붙여넣기(화면에 보이지 않음, 취소는 그냥 Enter): ');
  if (!key) return say('바꾸지 않았습니다.');
  if (!/^[A-Za-z0-9._-]{30,200}$/.test(key)) return say('키 형식이 아닙니다. 키 전체를 다시 복사해 주세요.');
  if (!await wrangler(`secret put GEMINI_API_KEY --name ${WORKER}`, { input: key })) return say('저장하지 못했습니다.');
  const model = await ask(`이미지 모델 이름 (그대로 두려면 Enter, 처음 설정이면 ${IMAGE_MODEL} 입력): `);
  if (model) {
    if (!/^[A-Za-z0-9._-]+$/.test(model)) return say('모델 이름 형식이 아닙니다.');
    await wrangler(`secret put GEMINI_IMAGE_MODEL --name ${WORKER}`, { input: model });
  }
  say(`저장했습니다. ${SITE}/ai 에서 사진 한 장으로 확인하세요.`);
}

async function openPage(path) {
  const url = SITE + path;
  say(url);
  const opener = process.platform === 'win32' ? 'start ""' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  await run(`${opener} "${url}"`);
}

async function deploy() {
  say('\n이 컴퓨터에 있는 파일 그대로 potecai.net에 올립니다. 고객에게 바로 보입니다.');
  git('fetch', '--quiet');
  const behind = git('rev-list', '--count', 'HEAD..@{u}');
  if (behind && behind !== '0') return say(`GitHub에 이 컴퓨터보다 새로운 변경이 ${behind}개 있습니다. 먼저 git pull 을 실행하세요.`);
  const dirty = git('status', '--porcelain');
  if (dirty) say(`주의: 아직 저장(커밋)하지 않은 변경이 있습니다.\n${dirty}`);
  say('\n최근 변경:\n' + (git('log', '-5', '--format=%ad %s', '--date=short') ?? '  (기록을 읽지 못함)'));
  if (await ask('\n올리려면 "배포"라고 입력하세요: ') !== '배포') return say('취소했습니다.');
  const tests = readdirSync(new URL('test/', import.meta.url)).filter(name => name.endsWith('.test.mjs'));
  if (!await run(`node --test ${tests.map(name => `test/${name}`).join(' ')}`)) return say('시험이 실패해 올리지 않았습니다.');
  if (!await wrangler('pages functions build --outdir=.wrangler/prod')) return say('빌드에 실패해 올리지 않았습니다.');
  if (!await wrangler('deploy -c wrangler.production.toml')) return say('배포에 실패했습니다.');
  await status();
}

async function rollback() {
  say('\n이전에 올린 버전으로 되돌립니다. 아래 목록에서 Version ID를 확인하세요.');
  if (!await wrangler(`deployments list --name ${WORKER}`)) return say('목록을 가져오지 못했습니다. 메뉴 1번으로 로그인하세요.');
  const id = await ask('되돌릴 Version ID (취소는 Enter): ');
  if (!id) return say('취소했습니다.');
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return say('Version ID 형식이 아닙니다.');
  await wrangler(`rollback ${id} --name ${WORKER}`);
  say('되돌린 뒤에는 메뉴 2번으로 상태를 확인하고, 로그인이 안 되면 3번으로 비밀번호를 다시 정하세요.');
}

function history() {
  say('\n[저장된 변경 기록]');
  say(git('log', '--format=%ad  %s', '--date=short') ?? 'git 기록을 읽지 못했습니다.');
}

function manual() {
  say(readFileSync(new URL('MANUAL.md', import.meta.url), 'utf8'));
}

const menu = [
  ['1', 'Cloudflare 로그인 (새 컴퓨터에서 처음 한 번)', login, 'login'],
  ['2', '사이트 상태 확인', status, 'status'],
  ['3', '작업자 비밀번호 설정·변경', setPassword, 'password'],
  ['4', 'AI(제미나이) API 키 교체', setGeminiKey, 'ai-key'],
  ['5', '작업자 화면 열기 (주문 관리, 연락처·링크·보관 일수 변경)', () => openPage('/admin'), 'admin'],
  ['6', '사용설명서 보기', manual, 'manual'],
  ['7', '작업 기록 보기', history, 'history'],
  ['8', '사이트에 새 화면 올리기 (배포)', deploy, 'deploy'],
  ['9', '이전 버전으로 되돌리기', rollback, 'rollback']
];

async function main() {
  const command = process.argv[2];
  if (command) {
    const item = menu.find(entry => entry[3] === command);
    if (!item) return say(`사용할 수 있는 명령: ${menu.map(entry => entry[3]).join(', ')}`);
    return item[2]();
  }
  for (;;) {
    say('\n===== POTEC 사이트 관리 =====');
    for (const [key, label] of menu) say(` ${key}. ${label}`);
    say(' 0. 끝내기');
    const choice = await ask('번호를 입력하세요: ');
    if (choice === '0') return;
    const item = menu.find(entry => entry[0] === choice);
    if (!item) continue;
    try {
      await item[2]();
    } catch (error) {
      say(error.message);
    }
  }
}

await main().catch(error => { say(error.message); process.exitCode = 1; });
