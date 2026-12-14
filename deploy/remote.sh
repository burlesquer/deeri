#!/bin/bash
# 운영 서버(EC2) 안에서 도는 부분. deploy.sh 가 SSM으로 보내 실행한다.
#   remote.sh <이미지> <주소> <리전> <Parameter Store 경로> [함께 받을 옛 주소] [운영자 로그인 아이디]
# 없는 선택 값은 "-"로 받는다(자리가 밀리지 않게).
# 비밀 값은 이 서버의 역할로 Parameter Store에서 직접 읽어 server.env(0600)에 쓴다. 화면이나 로그에는 찍지 않는다.
set -euo pipefail
IMAGE="$1"; DOMAIN="$2"; REGION="$3"; PREFIX="$4"; EXTRA_DOMAIN="${5:-}"; OPERATOR_LOGIN_ID="${6:-}"
[ "$EXTRA_DOMAIN" = "-" ] && EXTRA_DOMAIN=""
[ "$OPERATOR_LOGIN_ID" = "-" ] && OPERATOR_LOGIN_ID=""
DIR=/opt/deeri
cd "$DIR"

test -f "$DIR/.host-ready" || { echo "호스트 준비(Docker 설치)가 아직 끝나지 않았습니다." >&2; exit 1; }

umask 077
: > server.env.new
for name in SLACK_BOT_TOKEN WELFARE_SECRET_KEY; do
  value=$(aws ssm get-parameter --region "$REGION" --name "$PREFIX/$name" --with-decryption --query Parameter.Value --output text)
  test -n "$value" || { echo "$PREFIX/$name 값이 비어 있습니다." >&2; exit 1; }
  printf '%s=%s\n' "$name" "$value" >> server.env.new
done
# 없어도 되는 값: 파라미터가 없거나 비어 있으면 그 줄을 쓰지 않고 넘어간다(서버는 그 기능을 끈 채로 뜬다).
#   HOLIDAY_API_KEY: 공공데이터포털 공휴일 키. 없으면 날짜가 고정된 공휴일만 내려 준다.
for name in HOLIDAY_API_KEY; do
  value=$(aws ssm get-parameter --region "$REGION" --name "$PREFIX/$name" --with-decryption --query Parameter.Value --output text 2>/dev/null) || value=""
  if test -n "$value"; then
    printf '%s=%s\n' "$name" "$value" >> server.env.new
  else
    echo "$PREFIX/$name 이 없어 건너뜁니다(선택 값)."
  fi
done
mv server.env.new server.env
# OPERATOR_LOGIN_ID는 비밀 값이 아니라 주소들과 함께 .env에 둔다. 비어 있으면 운영자가 없는 채로 뜬다.
printf 'DEERI_IMAGE=%s\nDEERI_DOMAIN=%s\nDEERI_EXTRA_DOMAIN=%s\nOPERATOR_LOGIN_ID=%s\n' "$IMAGE" "$DOMAIN" "$EXTRA_DOMAIN" "$OPERATOR_LOGIN_ID" > .env

aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "${IMAGE%%/*}" >/dev/null
docker compose pull --quiet
docker compose up -d --remove-orphans --wait --wait-timeout 180
docker compose ps --format 'table {{.Service}}\t{{.Status}}'
docker image prune -f >/dev/null
