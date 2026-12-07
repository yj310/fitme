---
id: 옷-하나-불러오기-api
title: 옷 하나 불러오기 API
labels: [web]
priority: low
created: 2026-12-07
depends_on: []
---

옷 상세 페이지(/closet/[id])가 지금은 옷장 전체를 불러와 id로 찾음. `GET /items/{id}` 추가해서 하나만 불러오기.

- [ ] API `GET /api/v1/items/{id}` (RLS, 본인 옷만) + 테스트
- [ ] web 상세 페이지가 이 호출 사용
