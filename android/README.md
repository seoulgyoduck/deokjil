# 덕질역 안드로이드 앱

크롬 **Trusted Web Activity(TWA)** 로 https://deokjil.xyz 를 주소창 없이 전체 화면으로 띄우는 앱이에요.

## 업데이트는 어떻게?
- **화면·기능**: 사이트 파일(`js/`, `css/`)을 고쳐 `main`에 올리면 앱에도 바로 바뀌어요. 스토어 재심사가 필요 없어요.
  - 앱에서 열면 주소에 `?app=android&v=버전`이 붙어요. `js/appshell.js`가 이걸 보고 `html.app`(설치한 앱)과 `html.mui`(모바일 화면)를 켜요.
  - 하단 플로팅바 메뉴는 `js/appshell.js`의 `TABS`, 모양은 `css/appshell.css`에서 고쳐요.
- **앱 껍데기**(아이콘·이름·권한·시작 주소): `app/build.gradle`의 `VC`(+1)와 `VN`을 바꾸고 `tools/build_android.sh`를 실행해요.
  - `data/app.json`의 `code`가 올라가면, 예전 앱 사용자에게 "앱 업데이트" 안내가 하루 한 번 떠요(`force: true`면 매번).
  - 구글 플레이에 올렸다면 `data/app.json`의 `play`에 스토어 주소를 넣어요.

## 빌드
```
export ANDROID_HOME=/opt/android-sdk
export DJ_KEYSTORE=/경로/deokjil-upload.jks DJ_KEY_PASS=비밀번호
tools/build_android.sh
```
- 결과: `download/deokjil.apk`(사이트에서 바로 받는 파일)와 `android/dist/deokjil.aab`(플레이 콘솔에 올리는 파일)
- 서명 키는 Supabase 금고에 있어요: `vault.decrypted_secrets`의 `android_upload_jks`(base64)와 `android_upload_pass`. 저장소에는 절대 넣지 않아요(`.gitignore`가 `*.jks`를 막아요).

## 도메인 인증(주소창 숨기기)
- `/.well-known/assetlinks.json`에 서명 키 SHA-256이 들어 있어야 주소창 없이 열려요.
  - Jekyll이 점(.) 폴더를 빼지 않도록 `_config.yml`의 `include`에 넣어 두었어요.
- **구글 플레이 앱 서명**을 쓰면 플레이 콘솔 → 앱 무결성 → '앱 서명 키 인증서'의 SHA-256을 `assetlinks.json` 배열에 **추가**해야 해요. 기존 지문은 지우지 말고 둘 다 둬요.

## 플레이 스토어 등록 정보
- 패키지 `xyz.deokjil.app` · 최소 안드로이드 5.0 · 대상 SDK 35
- 개인정보처리방침: https://deokjil.xyz/privacy.html
