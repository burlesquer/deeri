// 설치본을 만들어 릴리스 저장소(S3)에 올린다. 설치된 앱들이 이것을 보고 새 버전을 알린다.
// 실행: npm run release -w @deeri/desktop   (Windows에서는 Windows 설치본, Mac에서는 macOS 설치본)
// 하기 전에: package.json의 version을 올리고, release-notes.md에 이번 버전의 바뀐 점을 적는다.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BUCKET = 'deeri-releases';
const REGION = 'ap-northeast-2';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const force = process.argv.includes('--force');
// 만들기와 올리기를 나눠 돌릴 수 있다: 그 사이에 만든 앱을 실제로 띄워 보는 확인(scripts/smoke-mac.sh)을 넣기 위해서다.
const buildOnly = process.argv.includes('--build-only');
const uploadOnly = process.argv.includes('--upload-only');

const stop = (message) => {
  process.stderr.write(`[release] ${message}\n`);
  process.exit(1);
};
const say = (message) => process.stdout.write(`[release] ${message}\n`);

/** 설치 파일들과, 맨 마지막에 올릴 버전 정보 파일 */
function artifacts() {
  if (process.platform === 'win32') {
    const exe = `Deeri-Setup-${version}.exe`;
    return { script: 'dist', files: [exe, `${exe}.blockmap`], manifest: 'latest.yml' };
  }
  if (process.platform === 'darwin') {
    const base = `Deeri-${version}-arm64`;
    return {
      script: 'dist:mac',
      files: [`${base}.dmg`, `${base}.dmg.blockmap`, `${base}.zip`, `${base}.zip.blockmap`],
      manifest: 'latest-mac.yml',
    };
  }
  return stop('Windows나 macOS에서만 릴리스할 수 있습니다.');
}

const awsBin = (() => {
  const fallback = 'C:\\Program Files\\Amazon\\AWSCLIV2\\aws.exe';
  if (spawnSync('aws', ['--version'], { stdio: 'ignore' }).status === 0) return 'aws';
  return existsSync(fallback) ? fallback : stop('AWS CLI를 찾지 못했습니다.');
})();
const aws = (args, stdio = 'inherit') => execFileSync(awsBin, [...args, '--region', REGION], { stdio });
/** 이미 올라가 있는지. 없다(404)는 답이 아닌 실패(자격 증명 만료, 연결 끊김)는 "없다"로 보지 않고 멈춘다. */
const exists = (key) => {
  const head = spawnSync(awsBin, ['s3api', 'head-object', '--bucket', BUCKET, '--key', key, '--region', REGION], {
    encoding: 'utf8',
  });
  if (head.status === 0) return true;
  if (/\(404\)|Not Found/.test(head.stderr ?? '')) return false;
  return stop(`릴리스 저장소를 확인하지 못했습니다. AWS 자격 증명과 연결을 확인하세요.\n${(head.stderr ?? '').trim()}`);
};

const { script, files, manifest } = artifacts();

const notes = existsSync(join(root, 'release-notes.md')) ? readFileSync(join(root, 'release-notes.md'), 'utf8').trim() : '';
if (!notes) stop('release-notes.md에 이번 버전의 바뀐 점을 적어 주세요. 앱이 업데이트를 알릴 때 보여 줍니다.');

// 이미 올린 버전의 설치 파일을 바꾸면, 그 버전을 받던 앱의 검사값이 맞지 않게 된다.
if (!buildOnly && !force && exists(files[0])) {
  stop(`${version}은 이미 올라가 있습니다. package.json의 version을 올린 뒤 다시 실행하세요. (덮어쓰려면 --force)`);
}

if (!uploadOnly) {
  say(`${version} 설치본을 만듭니다.`);
  const built = spawnSync('npm', ['run', script], { cwd: root, stdio: 'inherit', shell: true });
  if (built.status !== 0) stop('설치본을 만들지 못했습니다.');
}

const missing = [...files, manifest].filter((name) => !existsSync(join(dist, name)));
if (missing.length > 0) stop(`만들어지지 않은 파일: ${missing.join(', ')}`);
if (buildOnly) {
  say(`${version} 설치본을 만들었습니다(올리지 않음).`);
  process.exit(0);
}

// 설치 파일을 먼저, 버전 정보를 마지막에 올린다: 버전 정보가 보이는 순간 설치 파일도 받을 수 있어야 한다.
for (const name of files) {
  say(`올리는 중: ${name}`);
  aws(['s3', 'cp', join(dist, name), `s3://${BUCKET}/${name}`, '--only-show-errors']);
}
say(`올리는 중: ${manifest}`);
aws(['s3', 'cp', join(dist, manifest), `s3://${BUCKET}/${manifest}`, '--only-show-errors', '--cache-control', 'no-cache']);

say(`완료: ${version}. 설치된 앱은 다음 확인 때(켤 때, 그리고 4시간마다) 새 버전을 알립니다.`);
say(`설치 파일: https://${BUCKET}.s3.${REGION}.amazonaws.com/${files[0]}`);
