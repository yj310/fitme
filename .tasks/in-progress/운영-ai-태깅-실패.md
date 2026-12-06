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

- [x] (사용자) Render 로그 확인 — `llm tagging failed on Route(gemini/gemini-3.5-flash-lite, free): bad_request (400 User location is not supported for the API use.)` (2026-12-06 15:08:51 UTC). Gemini가 Render 서버가 있는 지역에서 오는 요청을 거절함 → 대화·코디·추구미 분석 등 운영의 모든 Gemini 호출도 같을 가능성
- [x] (사용자) Render 서비스 지역 확인 → Singapore (Gemini 지원 지역). 나가는 IP 74.220.52.0/24(공개 DB: 싱가포르), 74.220.60.0/24(공개 DB: 미국/싱가포르로 엇갈림)
- [x] 운영 텍스트 호출 시험(추구미 '채우기', 저장 안 함) 2026-12-06 15:18:39~48 UTC: 4번 모두 "AI에 연결하지 못했어요" 1~2초 → 사진만이 아니라 운영의 모든 Gemini 호출이 실패. 사진 시험은 생략(이미 2/2 실패)
- [x] 해결 방법: Render 서비스를 미국 Oregon에 새로 만듦(`https://fitme-api-us.onrender.com`, 사용자) + Vercel `NEXT_PUBLIC_API_BASE_URL`을 새 주소로(Config 타입으로 다시 만듦) 바꾸고 재배포
- [x] 운영 확인(2026-12-06 UTC): 웹 번들이 새 주소를 씀, 추구미 채우기 2/2 성공(3~4초, 저장 안 함), 29CM 가져오기 → AI 태그 성공(신뢰도 90~95%, 업로드 포함 10초) → 테스트 옷 저장 후 삭제(0벌). 무신사 주소는 미국 서버에서도 막힘 → 담기 버튼으로
- [ ] (사용자) 며칠 문제없으면 싱가포르 서비스(fitme-ped3) Suspend → 삭제
