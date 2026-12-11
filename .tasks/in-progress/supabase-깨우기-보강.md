---
id: supabase-깨우기-보강
title: Supabase 깨우기 보강
labels: [infra, ci, security]
priority: medium
created: 2026-12-12
depends_on: [개발-supabase-깨우기]
---

개발 Supabase가 2026-12-05에 일시정지돼(호스트 NXDOMAIN) 사흘마다 깨우는 작업(`keep-dev-supabase-awake.yml`, 2026-12-06)을 만들었다. 이후 예약 실행은 모두 통과(12-07, 12-10). 남은 보강만 한다.

- [x] 프로젝트가 멈춰 DNS가 실패하면 curl 오류에 호스트 이름이 그대로 찍힌다(비밀값 전체가 아니라 일부라 GitHub가 가리지 못함) → `::add-mask::`로 URL과 호스트를 가린다
- [x] 왜 있는지 `docs/decisions.md`(결정 16)와 README '무료 호스팅 깨우기'에 적기
- [x] YAML 문법 확인(actionlint는 이 PC에 없음)
- [ ] (사용자) 운영 프로젝트도 깨울지 결정
- [ ] (사용자) push 허락 → main에서 수동 실행으로 통과 확인
