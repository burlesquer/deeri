#!/usr/bin/env bash
# 앱 안 업데이트를 실제로 끝까지 시켜 본다(macOS). 릴리스 워크플로를 update_test로 돌릴 때만 쓴다.
# 옛 버전 번호(0.0.1)로 만든 서명된 앱을 /Applications에 놓고 띄우면, 릴리스 저장소의 최신 버전으로 스스로 업데이트해야 한다.
set -u

here="$(cd "$(dirname "$0")/.." && pwd)"
built="$(ls -d "$here"/dist/mac*/Deeri.app 2>/dev/null | grep -v -- '-temp/' | head -n 1)"
out="$here/dist/smoke"
target="/Applications/Deeri.app"
log="$out/update-selftest.log"
mkdir -p "$out"

version_of() { defaults read "$1/Contents/Info" CFBundleShortVersionString 2>/dev/null || echo "?"; }

pkill -9 -f "Deeri.app/Contents" 2>/dev/null || true
rm -rf "$target"
ditto "$built" "$target"
echo "[update-selftest] 설치해 둔 버전: $(version_of "$target")"

DEERI_UPDATE_SELFTEST=1 "$target/Contents/MacOS/Deeri" > "$log" 2>&1 &

# 받기와 Squirrel 확인까지 최대 4분
waited=0
until grep -qE "phase=(installing|failed)" "$log" 2>/dev/null || [ "$waited" -ge 240 ]; do
  sleep 1
  waited=$((waited + 1))
done
# 설치하고 다시 켜지는 시간
sleep 40

after="$(version_of "$target")"
echo "--- update-selftest.log"; cat "$log"
echo "[update-selftest] 끝난 뒤 버전: $after (${waited}초 뒤 판정)" | tee "$out/update-selftest-result.txt"
pgrep -fl "Deeri.app/Contents/MacOS/Deeri" | sed "s/^/[update-selftest] 실행 중: /" || true
pgrep -f "Deeri.app/Contents/MacOS/Deeri" > /dev/null || echo "[update-selftest] 실행 중인 앱 없음"
pkill -9 -f "Deeri.app/Contents" 2>/dev/null || true

if [ "$after" = "0.0.1" ] || [ "$after" = "?" ]; then
  echo "[update-selftest] 실패: 업데이트되지 않았습니다." >&2
  exit 1
fi
echo "[update-selftest] 통과"
