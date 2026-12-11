#!/usr/bin/env bash
# 만든 macOS 앱을 실제로 띄워 보고 화면을 찍는다. 릴리스 워크플로가 올리기 전에 돌린다.
# 확인하는 것: 서명이 유효한지, 펫이 화면에 나오는지, 켜고 나서 나오기까지 몇 초인지(세 번 잰다).
# 화면 캡처(dist/smoke/screen.png)는 사람이 본다.
# 확인하지 못하는 것: 내려받은 파일에만 뜨는 Gatekeeper 경고와 그때의 첫 실행 검사 시간.
set -u

here="$(cd "$(dirname "$0")/.." && pwd)"
app="$(ls -d "$here"/dist/mac*/Deeri.app 2>/dev/null | grep -v -- '-temp/' | head -n 1)"
out="$here/dist/smoke"
mkdir -p "$out"

if [ -z "$app" ] || [ ! -d "$app" ]; then
  echo "[smoke] 앱이 없습니다: $here/dist/mac*/Deeri.app" >&2
  exit 1
fi
echo "[smoke] 앱: $app ($(du -sh "$app" | cut -f1))"

if ! codesign --verify --deep --strict "$app" 2> "$out/codesign.txt"; then
  echo "[smoke] 서명 확인 실패" >&2
  cat "$out/codesign.txt" >&2
  exit 1
fi
codesign -dv "$app" 2>> "$out/codesign.txt" || true
lipo -archs "$app/Contents/MacOS/Deeri" > "$out/archs.txt" 2>&1 || true
du -sk "$app" | cut -f1 > "$out/size-kb.txt"
# Gatekeeper가 이 앱을 받아들이는지(공증까지 됐는지). 참고용으로 적어 두고, 여기서 실패로 치지는 않는다.
{ spctl -a -vv "$app" 2>&1 || true; xcrun stapler validate "$app" 2>&1 || true; } > "$out/gatekeeper.txt"
echo "--- gatekeeper"; cat "$out/gatekeeper.txt"

now_ms() { perl -MTime::HiRes=time -e 'printf "%d\n", time * 1000'; }

# 한 번 띄워서 "[startup] pet-shown"이 찍힐 때까지의 시간을 잰다. 20초 안에 안 나오면 실패.
# 결과 줄: 회차, 실행 명령부터 펫까지(벽시계), 프로세스가 잰 시간
launch_once() {
  local round="$1" log="$out/app-$1.log" started waited=0
  started="$(now_ms)"
  DEERI_STARTUP_TIMING=1 "$app/Contents/MacOS/Deeri" > "$log" 2>&1 &
  pid=$!
  while ! grep -q "pet-shown" "$log" 2>/dev/null; do
    sleep 0.05
    waited=$((waited + 1))
    if [ "$waited" -ge 400 ] || ! kill -0 "$pid" 2>/dev/null; then
      echo "round=$round pet-shown=없음" >> "$out/timing.txt"
      return 1
    fi
  done
  echo "round=$round wall=$(( $(now_ms) - started ))ms process=$(grep -o "pet-shown [0-9]*ms" "$log" | head -n 1 | cut -d" " -f2)" >> "$out/timing.txt"
  return 0
}

# 앱을 끈다. 종료를 미루는 경우가 있어 5초 기다린 뒤에도 살아 있으면 강제로 끈다(wait로 기다리면 끝없이 멈출 수 있다).
stop_app() {
  local tries=0
  kill "$pid" 2>/dev/null || true
  while kill -0 "$pid" 2>/dev/null && [ "$tries" -lt 50 ]; do
    sleep 0.1
    tries=$((tries + 1))
  done
  kill -9 "$pid" 2>/dev/null || true
  pkill -9 -f "Deeri.app/Contents" 2>/dev/null || true
  sleep 2
}

: > "$out/timing.txt"
failed=0
for round in 1 2 3; do
  if ! launch_once "$round"; then failed=1; fi
  if [ "$round" -eq 3 ] && [ "$failed" -eq 0 ]; then
    sleep 3
    screencapture -x "$out/screen.png" 2> "$out/screencapture.txt" || echo "[smoke] 화면 캡처 실패 (앱 확인과는 별개)" >&2
  fi
  stop_app
done

echo "--- 켠 뒤 펫이 나오기까지"; cat "$out/timing.txt"
echo "--- archs: $(cat "$out/archs.txt")"
echo "--- app-3.log (끝 20줄)"; tail -n 20 "$out/app-3.log" || true

if [ "$failed" -ne 0 ]; then
  echo "[smoke] 펫이 20초 안에 나오지 않았거나 앱이 꺼졌습니다." >&2
  exit 1
fi
echo "[smoke] 통과"
