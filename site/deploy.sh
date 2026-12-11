#!/usr/bin/env bash
# 다운로드 페이지(site/)를 릴리스 버킷에 올린다. 설치 파일과 같은 곳에 두어 latest.yml을 같은 출처에서 읽는다.
# 실행: bash site/deploy.sh
set -eu

here="$(cd "$(dirname "$0")" && pwd)"
bucket="s3://deeri-releases"
aws="${AWS_CLI:-aws}"
command -v "$aws" >/dev/null 2>&1 || aws="/c/Program Files/Amazon/AWSCLIV2/aws.exe"

# 글꼴과 캡처는 하루, 페이지와 스크립트는 매번 새로 받게 한다.
"$aws" s3 cp "$here/fonts" "$bucket/fonts" --recursive --content-type font/woff2 --cache-control "public, max-age=86400"
"$aws" s3 cp "$here/shots" "$bucket/shots" --recursive --content-type image/png --cache-control "public, max-age=86400"
"$aws" s3 cp "$here/latest.js" "$bucket/latest.js" --content-type "text/javascript; charset=utf-8" --cache-control "no-cache"
"$aws" s3 cp "$here/preview.js" "$bucket/preview.js" --content-type "text/javascript; charset=utf-8" --cache-control "no-cache"
"$aws" s3 cp "$here/index.html" "$bucket/index.html" --content-type "text/html; charset=utf-8" --cache-control "no-cache"

echo "https://deeri-releases.s3.ap-northeast-2.amazonaws.com/index.html"
