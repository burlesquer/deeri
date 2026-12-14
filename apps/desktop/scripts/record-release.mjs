// 이번 버전의 패치노트(release-notes.md)를 릴리스 이력(release-history.json) 맨 위에 적는다.
// 앱 정보의 "지난 업데이트"가 이 이력을 읽는다. 릴리스 태그를 올리기 전에 돌리고, 바뀐 이력을 함께 커밋한다.
// 실행: npm run record-release -w @deeri/desktop   (같은 버전을 다시 돌리면 그 버전의 항목만 고쳐 쓴다)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordRelease, todayInSeoul } from './release-history.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const historyPath = join(root, 'release-history.json');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const notes = readFileSync(join(root, 'release-notes.md'), 'utf8').replace(/\r\n?/g, '\n').trim();

if (!notes) {
  process.stderr.write('[record-release] release-notes.md에 이번 버전의 바뀐 점을 먼저 적어 주세요.\n');
  process.exit(1);
}

let history = [];
try {
  history = JSON.parse(readFileSync(historyPath, 'utf8'));
} catch {
  // 처음이면 빈 이력에서 시작한다.
}

const next = recordRelease(history, { version, date: todayInSeoul(new Date()), notes });
writeFileSync(historyPath, `${JSON.stringify(next, null, 2)}\n`);
process.stdout.write(`[record-release] ${version}을 이력에 적었습니다 (모두 ${next.length}개).\n`);
