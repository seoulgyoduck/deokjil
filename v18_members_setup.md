# 덕질역 회원제 설정 (v18)

코드만 올려서는 가입이 안 돼요. 아래를 순서대로 한 번씩 해 주세요.
Supabase 대시보드: https://supabase.com/dashboard/project/hwkcgmressjfwlxbrkpk

## 1. SQL 실행
SQL Editor에 `v18_members.sql` 내용을 붙여 넣고 **Run**을 눌러요. 여러 번 실행해도 괜찮아요.

## 2. 네이버 메일 준비
1. 네이버 메일 → 환경설정 → **POP3/IMAP 설정** → IMAP/SMTP 사용을 **사용함**으로 바꾸고 저장해요.
2. 네이버 2단계 인증을 쓰고 있다면 네이버 내정보 → 보안설정 → **애플리케이션 비밀번호**를 하나 만들어요. 아래 Password 칸에는 이 비밀번호를 넣어요. 2단계 인증을 안 쓰면 네이버 비밀번호를 넣어요.

## 3. Supabase SMTP (Authentication → Emails → SMTP Settings)
**Enable Custom SMTP**를 켜고 아래처럼 넣어요.

| 칸 | 값 |
|---|---|
| Sender email | `네이버아이디@naver.com` (아래 Username과 같은 계정이어야 해요) |
| Sender name | `덕질역` |
| Host | `smtp.naver.com` |
| Port | `465` |
| Username | `네이버아이디` (@naver.com 없이) |
| Password | 2번에서 정한 비밀번호 |

저장한 뒤 같은 화면의 **Rate Limits**에서 시간당 메일 수를 필요한 만큼 올려 둬요. 기본값은 낮아요.

## 4. 이메일 인증 켜기 (Authentication → Sign In / Providers → Email)
- **Enable Email provider**: 켬
- **Confirm email**: **켬** (이게 꺼져 있으면 사이트가 대신 로그인 인증번호를 보내요)
- **Email OTP Length**: `6`

## 5. 메일 양식 (Authentication → Emails → Templates)
사이트는 메일 속 링크 대신 **인증번호**를 입력받아요. 두 양식 모두 `{{ .Token }}`이 들어가야 해요.

**Confirm signup** (가입 인증) — Subject: `[덕질역] 가입 인증번호`
```html
<h2>덕질역 가입 인증번호</h2>
<p>아래 인증번호를 가입 화면에 입력해 주세요.</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:6px">{{ .Token }}</p>
<p>1시간 동안 쓸 수 있어요. 직접 가입한 게 아니라면 이 메일은 무시해 주세요.</p>
```

**Magic Link** (Google·GitHub 가입 확인, 비밀번호 찾기) — Subject: `[덕질역] 인증번호`
```html
<h2>덕질역 인증번호</h2>
<p>아래 인증번호를 덕질역 화면에 입력해 주세요.</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:6px">{{ .Token }}</p>
<p>1시간 동안 쓸 수 있어요. 요청한 적이 없다면 이 메일은 무시해 주세요.</p>
```

## 6. 주소 설정 (Authentication → URL Configuration)
- **Site URL**: `https://deokjil.xyz`
- **Redirect URLs**에 추가: `https://deokjil.xyz/**`
  - 내 컴퓨터에서 시험할 때는 `http://localhost:8124/**`도 추가해요.

## 7. Google 로그인
1. https://console.cloud.google.com → 새 프로젝트를 만들어요.
2. **API 및 서비스 → OAuth 동의 화면**: 외부(External)로 만들고, 앱 이름 `덕질역`과 지원 이메일을 넣어요. 다 만든 뒤 **앱 게시**를 눌러 "프로덕션"으로 바꿔요. 테스트 상태면 등록한 사람만 로그인할 수 있어요.
3. **사용자 인증 정보 → 사용자 인증 정보 만들기 → OAuth 클라이언트 ID**
   - 애플리케이션 유형: 웹 애플리케이션
   - 승인된 리디렉션 URI: `https://hwkcgmressjfwlxbrkpk.supabase.co/auth/v1/callback`
4. 나온 **클라이언트 ID**와 **클라이언트 보안 비밀번호**를 Supabase → Authentication → Sign In / Providers → **Google**에 넣고 켜요.

## 8. GitHub 로그인
1. GitHub → Settings → Developer settings → **OAuth Apps → New OAuth App**
   - Application name: `덕질역`
   - Homepage URL: `https://deokjil.xyz`
   - Authorization callback URL: `https://hwkcgmressjfwlxbrkpk.supabase.co/auth/v1/callback`
2. **Client ID**를 복사하고, **Generate a new client secret**으로 만든 값도 복사해요.
3. Supabase → Authentication → Sign In / Providers → **GitHub**에 넣고 켜요.

## 9. 계정 연동 허용
Authentication → Sign In / Providers 맨 위(또는 Advanced)에서 **Allow manual linking**을 켜요. 그래야 이메일로 가입한 사람이 내 정보에서 다른 이메일의 Google·GitHub 계정을 연동할 수 있어요. 이메일이 같은 계정은 이 설정 없이도 자동으로 연결돼요.

## 동작 요약
- **이메일 가입**: 이메일·닉네임(중복확인)·비밀번호·확인·동의 → 메일로 받은 인증번호 입력 → 회원
- **Google·GitHub로 처음 가입**: 계정 선택 → 그 이메일이 채워진 가입 양식(닉네임·비밀번호·동의) → 그 이메일로 받은 인증번호 입력 → 회원. 다음부터는 버튼만 누르면 바로 로그인돼요.
- **이메일로 가입한 뒤 연동**: 내 정보(`#/me`) → 로그인 연동 → Google·GitHub 연동하기
- **닉네임 규칙**: 회원은 댓글·랭킹·사진에 가입 닉네임, 비회원은 `익명 xxxx`
- **출사 사진**: 회원이 올리면 승인 대기 → 관리자 센터 📸 사진 승인에서 승인해야 공개돼요. 한 사람이 승인 대기 사진을 5개까지 올릴 수 있어요.
- **운영진 로그인**: 지금처럼 관리자 센터(비밀번호만 입력)에서 해요.

## 문제 해결: `Error sending magic link email` / `Error sending confirmation email`
Supabase가 메일을 보내다 실패했다는 뜻이에요. 사이트 코드가 아니라 메일 설정 문제예요.
1. **진짜 이유 보기**: 대시보드 → **Logs → Auth** 에서 그 시각의 오류를 열면 네이버가 돌려준 이유가 있어요.
   - `535` / `authentication failed` → 3번의 Username·Password가 틀림. 2단계 인증을 쓰면 **애플리케이션 비밀번호**여야 해요.
   - `553` / `sender` / `not owned` → **Sender email**이 Username과 같은 네이버 계정이 아님 (`아이디@naver.com`).
   - `connection refused` / `timeout` / `EOF` → Host `smtp.naver.com`, Port `465` 다시 확인. 네이버 메일 **IMAP/SMTP 사용함**인지도 확인.
   - `template` → 5번의 **Magic Link** 양식에 오타가 있음. `{{ .Token }}` 철자 그대로 다시 붙여 넣기.
   - `rate limit` / `554` / `spam` → 네이버 발송 한도. 잠시 뒤 다시 하거나 Rate Limits를 확인.
2. 가입 인증 메일(Confirm signup)은 오는데 Magic Link만 실패하면 거의 항상 **Magic Link 양식** 문제예요.
3. 고친 뒤에는 사이트 가입 화면의 **인증번호 다시 받기**를 누르면 이어서 가입할 수 있어요.

## 이메일 바꾸기 (내 정보 → 📧 이메일 바꾸기)
1. **Authentication → Emails → Templates → Change Email Address** — Subject: `[덕질역] 이메일 변경 인증번호`
```html
<h2>덕질역 이메일 변경 인증번호</h2>
<p>아래 인증번호를 내 정보 화면에 입력하면 로그인 이메일이 {{ .NewEmail }}(으)로 바뀌어요.</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:6px">{{ .Token }}</p>
<p>요청한 적이 없다면 이 메일은 무시해 주세요.</p>
```
2. **Authentication → Sign In / Providers → Email → Secure email change**: **끔** 을 추천해요.
   - 켜 두면 지금 이메일로도 번호가 가서 두 번 확인해요. 예전 닉네임 계정(…@deokjil.site)은 지금 이메일로 메일을 받을 수 없어서 바꿀 수 없어요.
