#!/usr/bin/env bash
# 덕질역 안드로이드 앱 빌드: APK(사이트 배포용 download/deokjil.apk) + AAB(구글 플레이 업로드용)
#   필요: JDK 17+, gradle 8.9+, ANDROID_HOME(platforms;android-35, build-tools;35.0.0)
#   서명 키: DJ_KEYSTORE=키 파일 경로, DJ_KEY_PASS=비밀번호
#     (키는 Supabase 금고 'android_upload_jks'(base64)·'android_upload_pass'에 있음 — 저장소에 절대 넣지 않기)
#   버전 올리기: android/app/build.gradle 의 VC(+1)·VN 을 바꾸고 이 스크립트 실행 → data/app.json 도 자동으로 맞춤
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DJ_KEYSTORE:?서명 키 파일 경로(DJ_KEYSTORE)가 필요해요}"
: "${DJ_KEY_PASS:?서명 키 비밀번호(DJ_KEY_PASS)가 필요해요}"
(cd android && gradle --no-daemon -q assembleRelease bundleRelease)
cp android/app/build/outputs/apk/release/app-release.apk download/deokjil.apk
mkdir -p android/dist && cp android/app/build/outputs/bundle/release/app-release.aab android/dist/deokjil.aab
VC=$(sed -n "s/^def VC = \([0-9]*\).*/\1/p" android/app/build.gradle)
VN=$(sed -n "s/^def VN = '\(.*\)'.*/\1/p" android/app/build.gradle)
SZ=$(du -k download/deokjil.apk | cut -f1)
python3 - "$VC" "$VN" "$SZ" <<'PY'
import json, sys
p = 'data/app.json'; j = json.load(open(p))
a = j.setdefault('android', {}); a.update(code=int(sys.argv[1]), version=sys.argv[2], size=sys.argv[3] + 'KB', apk='download/deokjil.apk')
open(p, 'w').write(json.dumps(j, ensure_ascii=False, indent=2) + '\n')
PY
echo "완료: v$VN ($VC) · download/deokjil.apk ${SZ}KB · android/dist/deokjil.aab"
