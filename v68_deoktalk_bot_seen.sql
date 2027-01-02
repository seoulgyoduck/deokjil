-- v68 덕톡 봇 온라인 표시: 봇은 실시간 presence에 안 들어오니까, 봇 API를 부를 때마다(30초에 한 번) talk-bot이 seen_at을 적고
-- 화면은 90초 안에 부른 봇을 온라인으로 보여 줌(talk/app.js status, 1분마다 다시 읽음)
alter table tk_users add column if not exists seen_at timestamptz;
