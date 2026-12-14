#!/bin/bash
# Deeri 서버를 운영(EC2)에 배포한다. 저장소 루트에서, Git Bash로 실행한다:
#   bash deploy/deploy.sh
# 하는 일: 이미지 빌드 → ECR에 올림 → SSM으로 서버에 접속해 새 이미지로 교체 → https 주소에서 상태 확인.
# 서버에는 SSH가 열려 있지 않다. 접속은 모두 SSM(Systems Manager)으로 한다.
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."
source deploy/prod.conf

# aws라는 이름의 함수를 아래에서 만들기 때문에, 실행 파일은 전체 경로로 잡아 둔다(이름으로 부르면 함수가 자신을 다시 부른다).
AWS_BIN="$(command -v aws || true)"
[ -n "$AWS_BIN" ] || AWS_BIN="/c/Program Files/Amazon/AWSCLIV2/aws.exe"
if ! "$AWS_BIN" --version >/dev/null 2>&1; then
  echo "[deploy] AWS CLI를 찾지 못했습니다. Git Bash에서 실행했는지, AWS CLI가 설치돼 있는지 확인하세요." >&2
  exit 1
fi
aws() { "$AWS_BIN" --region "$AWS_REGION" "$@"; }

REGISTRY="$AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com"
TAG="$(date -u +%Y%m%d-%H%M%S)-$(git rev-parse --short HEAD 2>/dev/null || echo nogit)"
IMAGE="$REGISTRY/$ECR_REPOSITORY:$TAG"

echo "[deploy] 이미지 빌드: $IMAGE"
docker build --platform linux/amd64 -f apps/server/Dockerfile -t "$IMAGE" .

echo "[deploy] ECR에 올리는 중"
aws ecr get-login-password | docker login --username AWS --password-stdin "$REGISTRY" >/dev/null
docker push --quiet "$IMAGE"

echo "[deploy] 서버($INSTANCE_ID)에서 교체하는 중"
b64() { base64 -w0 "$1"; }
PARAMS=$(node -e '
  const [compose, caddy, remote, image, domain, region, prefix, extraDomain, operatorLoginId] = process.argv.slice(1);
  // 비어 있는 선택 값은 "-"로 보낸다: 자리가 밀리지 않게 한다. 운영자 아이디는 영문·숫자·밑줄만 받는다(명령에 그대로 들어간다).
  if (operatorLoginId && !/^[a-zA-Z0-9_]{4,20}$/.test(operatorLoginId)) throw new Error("OPERATOR_LOGIN_ID 형식이 올바르지 않습니다.");
  const put = (b64, path) => `echo ${b64} | base64 -d > ${path}`;
  console.log(JSON.stringify({ commands: [
    "set -eu",
    put(compose, "/opt/deeri/compose.yml"),
    put(caddy, "/opt/deeri/Caddyfile"),
    put(remote, "/opt/deeri/remote.sh"),
    `bash /opt/deeri/remote.sh ${image} ${domain} ${region} ${prefix} ${extraDomain || "-"} ${operatorLoginId || "-"}`,
  ], executionTimeout: ["600"] }));
' "$(b64 deploy/compose.yml)" "$(b64 deploy/Caddyfile)" "$(b64 deploy/remote.sh)" "$IMAGE" "$DEERI_DOMAIN" "$AWS_REGION" "$SSM_PREFIX" "${DEERI_EXTRA_DOMAIN:-}" "${OPERATOR_LOGIN_ID:-}")

COMMAND_ID=$(aws ssm send-command --instance-ids "$INSTANCE_ID" --document-name AWS-RunShellScript \
  --comment "deeri deploy $TAG" --parameters "$PARAMS" --query Command.CommandId --output text)

STATUS=Pending
while [[ "$STATUS" == "Pending" || "$STATUS" == "InProgress" || "$STATUS" == "Delayed" ]]; do
  sleep 5
  STATUS=$(aws ssm get-command-invocation --command-id "$COMMAND_ID" --instance-id "$INSTANCE_ID" --query Status --output text 2>/dev/null || echo Pending)
done
aws ssm get-command-invocation --command-id "$COMMAND_ID" --instance-id "$INSTANCE_ID" --query StandardOutputContent --output text
if [[ "$STATUS" != "Success" ]]; then
  echo "[deploy] 실패 ($STATUS). 서버 쪽 오류:" >&2
  aws ssm get-command-invocation --command-id "$COMMAND_ID" --instance-id "$INSTANCE_ID" --query StandardErrorContent --output text >&2
  exit 1
fi

echo "[deploy] https://$DEERI_DOMAIN/health 확인 중 (첫 배포는 인증서 발급에 잠깐 걸린다)"
for attempt in $(seq 1 30); do
  if curl -fsS -m 10 "https://$DEERI_DOMAIN/health" 2>/dev/null; then
    echo; echo "[deploy] 완료: https://$DEERI_DOMAIN ($TAG)"; exit 0
  fi
  sleep 5
done
echo "[deploy] 서버는 교체됐지만 https://$DEERI_DOMAIN/health 가 답하지 않습니다." >&2
exit 1
