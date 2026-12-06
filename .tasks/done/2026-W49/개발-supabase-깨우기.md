---
id: 개발-supabase-깨우기
title: 개발 Supabase 깨우기
labels: [infra, ci]
priority: medium
created: 2026-12-06
depends_on: []
---

무료 Supabase 프로젝트는 약 7일 동안 쓰이지 않으면 일시정지된다. 개발 프로젝트가 멈추지 않게 사흘마다 가벼운 요청을 보낸다.

- [x] GitHub Actions 작업 `.github/workflows/keep-dev-supabase-awake.yml` — 사흘마다(UTC 03:17) auth 상태 확인 + DB 요청 1개, 수동 실행 가능, 권한 없음(`permissions: {}`)
- [x] anon 권한은 그대로(테이블 전부 revoke). DB가 42501로 거절해도 요청은 DB까지 가므로 깨어 있는 걸로 본다
- [x] 로컬에서 스크립트 확인 — 개발 Supabase 통과, 없는 프로젝트 실패(exit 6), 비밀 값 없음 실패
- [x] (사용자) GitHub 저장소 Secrets에 `DEV_SUPABASE_URL`, `DEV_SUPABASE_ANON_KEY` 등록 — service-role 키는 넣지 않기
- [x] push 후 수동 실행으로 통과 확인 — run 47661479657: auth 200, database 401(42501), "dev Supabase is awake". 로그에 키 노출 없음
