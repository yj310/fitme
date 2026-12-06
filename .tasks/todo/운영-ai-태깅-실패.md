---
id: 운영-ai-태깅-실패
title: 운영 AI 태깅 실패
labels: [api, prod, bug]
priority: high
created: 2026-12-07
depends_on: []
---

운영에서 옷 사진을 올리면 AI 태그가 매번 실패해 직접 입력 화면이 뜬다("AI 태그를 받지 못했어요"). 운영 대화·코디(Gemini)는 성공하고, 설정의 '옷 태깅 0/50장'도 그대로다.
같은 모델(gemini-3.5-flash-lite)·프롬프트·사진(jpeg·webp)으로 로컬 개발 키는 2~4초에 성공한다.

- [ ] (사용자) Render 로그에서 `llm tagging failed on` 줄 확인 — 실패 종류(auth/rate_limit/bad_request/bad_output 등)
- [ ] 원인 고치기
- [ ] 운영에서 사진 1장 올려 태그 확인
