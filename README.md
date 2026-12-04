# VCT Statics

VCT 선수들의 2023~2026 실제 기록(vlr.gg, Liquipedia 공개 기록)으로 VCT 2027 Kickoff 예상 로스터의 시즌 성적과 개인 기록을 측정하는 정적 웹 페이지입니다. 빌드 과정 없이 GitHub Pages에서 바로 동작합니다.

## 기능
- **로스터 편집**: VCT 2027 Kickoff 4개 리그 48개 자리(TBD 자리는 팀 이름 입력 가능), VCT 2026 실제 로스터 48팀, 2부 팀 중 어느 팀이든 검색해 선수를 빼고 넣을 수 있습니다. 2026과 2027은 서로 다른 시즌이라 같은 선수가 양쪽에 있을 수 있고, 같은 시즌 안에서는 다른 팀 선수를 넣으면 원래 팀에서 빠집니다. 빈 자리는 평균 기록의 대체 선수로 채웁니다. 수정 내용은 브라우저에 저장되고 링크로 공유할 수 있습니다.
- **요원 조합**: 팀마다 모든 맵 공통 또는 맵별로 선수의 요원을 정합니다. 시즌 측정, 맞대결, 스크림에 그대로 쓰입니다.
- **시즌 측정**: 리그의 모든 팀 조합을 라운드 엔진으로 돌려 맵 승률을 재고, 그 승률로 리그를 20,000번 진행해 순위, 플레이오프, 우승 확률을 냅니다. 선수별 K/D/A, ACS, ADR, KAST, HS%, FK/FD, KPR, APR과 vlr.gg 기준 레이팅이 함께 나옵니다. 2027~2029 시즌은 나이 곡선을 적용합니다.
- **맞대결 / 스크림**: 두 팀 Bo1/3/5 1,000회 측정, 세트 스코어 분포, 경기 1회 예시(라운드별 결과). 스크림은 맵마다 20/100/300판을 공수 번갈아 돌려 맵별 승률, 공격/수비 라운드 승률, 사이트별 공격 결과, 선수 기록을 냅니다.
- **시뮬레이션 옵션**: 자동 / 요원 조합 지정 / 사이트 공격·수비 지정 / 둘 다. 팀마다, 모든 맵 공통 또는 맵별로 요원 조합, 공격 사이트 비율(A/B/C), 수비 배치(고르게 또는 한 지점 집중)를 정합니다. 공격 방식과 수비 방식은 자동으로 둘 수 있고, 그러면 상대가 그 맵 앞 라운드에 보인 방식과 사이트에 맞춰 라운드마다 고릅니다(상성표 기대값, 소프트맥스). 바이퍼는 감시자로 집계합니다.
- **결과 표시**: 측정과 스크림에 팀별 예상 평균 ACS(라운드 가중)와 팀 평균 레이팅을 보여 주고, 선수와 팀 평균에 S, A, B, C, D, F 등급을 붙입니다. 등급은 시뮬 레이팅을 같은 맵 수에서 나올 수 있는 분포(선수 수준 SD 0.066, 맵 1판 흔들림 SD 0.272, 엔진에서 잰 값)와 비교한 것으로, 대략 상위 7%가 S, 하위 7%가 F입니다.
- **맵별 조합 추천**: 맞대결 탭 아래 "맵별 조합 추천"은 무작위 요원 조합(서로 다른 요원 5개, 타격/감시/연막/척후 포지션마다 1~2명, 바이퍼는 감시. 2타격/1감시/1연막/1척후처럼 구성을 고정할 수도 있음)을 상대 팀과 스크림으로 붙여 맵마다 두 가지를 추천합니다. 익숙한 최적 조합은 모든 선수가 자기 숙련도 상위 4개 요원 안에서 고르고, 새로운 최적 조합은 1~3명(선택)이 숙련도 60 미만 요원을 씁니다. 익숙한 조합은 가능한 모든 조합을, 새로운 조합은 무작위 후보 600개를 엔진의 조합 점수(스크림 라운드 승률과 상관 0.94~0.97)로 거르고, 상위 몇 개를 같은 시드의 스크림으로 두 번 비교해 고른 뒤, 고른 조합과 현재 조합을 새 시드의 같은 맵으로 다시 재서 보여 줍니다. 결과에는 포지션 구성과 선수별 요원(숙련도)을 보여 주고, 적용을 누르면 그 맵의 요원 조합 설정으로 저장됩니다.
- **모바일 화면**: 화면 폭 640px 이하에서 자동으로 바뀝니다(탭 상단 고정, 넓은 표는 첫 열 고정 후 옆으로 스크롤, 입력칸과 버튼 크게, 터치로 설명 보기).
- **캐시**: index.html의 css, js, 데이터 링크에 버전(?v=)을 붙여, 업데이트 뒤 예전 파일이 남아 새 기능이 안 보이는 일을 막습니다. tools/stamp_version.py가 바꾸며 build_all.sh 마지막에 실행됩니다.
- **초기화**: 맞대결 탭의 "설정 초기화"(1,000회 측정 버튼 옆)는 두 팀의 요원 조합, 공격/수비 설정, 세트 맵 선택, 결과를 처음 상태로 되돌리고, 팀 이름 옆 "초기화"는 그 팀의 설정을 보고 있는 맵(또는 모든 맵)에서 지웁니다.
- **맵 특징과 요원 스킬**: 공식 맵 소개와 공식 한국어 요원 페이지의 스킬 설명(태그로 분류), vlr.gg 대회 요원 통계(2025년 이후 VCT)의 맵별 요원 선택률과 공격 라운드 승률. 엔진은 라운드마다 공격 지점의 수비 인원, 회전 시간, 양 팀 조합의 유틸(진입, 지점 유지, 설치 후, 리테이크)을 교전에 반영합니다.
- **선수 DB**: 2,344명 검색, 정렬. 선수 상세에 vlr.gg 팀 경력, 대회별 기록과 대회별 레이팅 그래프.

## GitHub Pages 배포
1. 이 폴더 내용을 저장소 루트에 올립니다.
2. 저장소 Settings > Pages > Build and deployment > Source를 `Deploy from a branch`, Branch를 `main` / `/(root)`로 지정합니다.
3. 1~2분 뒤 `https://<계정>.github.io/<저장소>/`에서 열립니다.

로컬 실행은 파일을 직접 열면 데이터 로딩이 막히므로 간단한 서버를 씁니다.
```bash
python3 -m http.server 8000   # http://localhost:8000
```

## 구조
| 경로 | 내용 |
|---|---|
| `index.html`, `css/`, `js/app.js` | 화면 |
| `engine/sim_core.js` | 라운드 엔진 (Node, 브라우저 공용). 사이트는 `measure: true`, `dayForm: false`, `streakBonus: 0`, `useCoach: false`, `duelScale: 105`, 맵별 수비 보정(`data/mapmeta.json`)으로 씁니다. 도구 쪽 설정은 `tools/engine_cfg.json` |
| `data/` | 선수, 팀, 요원, 맵, 생년월일, 대회별 원본 기록, 보정 결과 |
| `tools/rosters2027.txt`, `tools/build_league2027.py` | 2027 Kickoff 예상 로스터 원본과 변환 |
| `tools/scrape_events.py`, `tools/scrape_mapstats.py`, `tools/scrape_teammaps.py` | vlr.gg 대회별 팀 전적, 맵별 선수 기록, 팀 맵 기록 수집 (`tools/cache/`에 캐시) |
| `tools/build_players.py` | 소속팀 성적 보정, 2부 -> 1부 환산(승격 선수 기준), 축소 추정, 지표 재계산 -> `data/players.json`, `data/build_report.json` |
| `tools/build_regions.py` | 국제전 결과로 권역 보정, 2부 출신 권역별 보정 -> `data/regions.json`, 선수 지표에 반영 |
| `tools/build_all.sh` | 위 빌드와 엔진 검증을 순서대로 실행 |
| `tools/fit_rating.py` | vlr.gg 레이팅을 기록(KPR, 데스, ADR, KAST, APR, FK/FD)으로 맞춘 식 -> `data/rating_formula.json` |
| `tools/scrape_careers.py`, `tools/search_players.py`, `tools/build_careers.py` | vlr.gg 선수 페이지의 팀 경력, 대회별 기록 -> `data/careers.json`, `data/events.json` |
| `tools/build_mapmeta.py` | 맵별 공수 균형, 팀 맵 강약 -> `data/mapmeta.json` |
| `tools/scrape_agent_skills.py` | 공식 한국어 요원 페이지(playvalorant.com/ko-kr/agents)의 스킬 이름과 설명 → `tools/raw/agent_skills_raw.json` |
| `tools/build_agent_skills.py` | 스킬 설명에 낱말 규칙으로 유틸 태그(연막, 섬광, 정찰, 설치형 감시 등)를 붙임 → `data/agent_skills.json` |
| `tools/map_sites.json` | 맵별 설치 지점, 특수 요소, 지점 진입로 수와 회전 시간(추정값) |
| `tools/build_map_profile.py` | vlr.gg 대회 요원 통계(2025년 이후 VCT)의 맵별 요원 선택률, 공격 라운드 승률, 팀당 평균 유틸 → `data/map_profile.json` |
| `tools/tactics_check.js` | 사이트 집중, 회전, 조합 유틸이 라운드 승률을 얼마나 바꾸는지, 기본 운영에서 맵별 공수 균형이 유지되는지 측정 → `data/tactics_check.json` |
| `tools/fetch_liquipedia.py` | Liquipedia 선수 페이지(생년월일, 팀 경력) 받기. Liquipedia가 클라우드 서버를 막으므로 개인 PC에서 실행하고 `tools/raw/liquipedia_raw.json`을 커밋 |
| `tools/merge_liquipedia.py` | Liquipedia 데이터를 vlr.gg 경력과 대조(겹치는 팀으로 동일인 확인)해 생년월일과 경력 날짜 병합, 불일치 목록은 `tools/liquipedia_review.txt` |
| `tools/career_util.py` | vlr.gg / Liquipedia 경력 항목 정규화와 병합 |
| `tools/calibrate.js` | 엔진 검증. `node tools/calibrate.js '{}' data/calibration.json` |

## 보정 결과 (1부 선수 238명, 같은 권역끼리 측정, 보정 후 기록 대비)
| 지표 | 실제 평균 | 측정 평균 | 실제 SD | 측정 SD | 상관 r |
|---|---|---|---|---|---|
| KPR | 0.692 | 0.690 | 0.054 | 0.057 | 0.87 |
| APR | 0.272 | 0.264 | 0.054 | 0.057 | 0.95 |
| ADR | 129.5 | 130.2 | 8.9 | 8.8 | 0.90 |
| ACS | 197.2 | 197.1 | 14.6 | 13.5 | 0.83 |
| KAST | 70.8 | 71.6 | 1.7 | 1.5 | 0.63 |
| HS% | 28.2 | 28.1 | 4.2 | 4.2 | 0.99 |
| K/D | 0.991 | 1.000 | 0.079 | 0.078 | 0.85 |
| FK/FD | 1.013 | 0.990 | 0.147 | 0.151 | 0.91 |

## 주의
선수 기록은 2026 Champions 종료 시점 기준입니다. 2027 로스터는 공식 발표가 아닌 예상 로스터입니다. 팬이 만든 비공식 도구이며, VALORANT와 VCT는 Riot Games의 상표입니다.
