# VCT Statics 매치 엔진 정리 (발로란트 매니저 게임 이식용)

이 문서는 VCT Statics(`engine/sim_core.js`, `tools/engine_cfg.json`, `tools/build_players.py`)의 매치 엔진과
가중치를 HTML 단일 파일 매니저 게임에 옮겨 쓰기 위한 참고 자료다. 수치는 모두 저장소의 현재 값이고,
2023~2026 vlr.gg 기록(1부 선수 399명, 8,546 선수-대회 기록)으로 맞춘 결과다.

Claude가 이 문서를 보고 게임 코드를 짤 때 지킬 점:

1. 수치는 이 문서의 값을 그대로 쓴다. 단위가 서로 묶여 있어서(예: duelScale 130과 powW) 하나만 바꾸면 보정이 깨진다.
2. 단순화가 필요하면 6장의 "빼도 되는 것" 목록 안에서만 뺀다.
3. 8장의 참조 구현은 실제 데이터로 돌려 검증한 코드다. 게임 코드는 이것에서 출발한다.

---

## 1. 전체 구조

```
선수 기록(vlr.gg)  ->  능력치 11개(0~100) + OVR + 실제 스탯(s)
                         |
팀(5명) + 요원 조합 + 맵  ->  simulateMap: 라운드 단위 시뮬레이션
                         |      - 경제(피스톨/에코/하프/풀)
                         |      - 라운드 안의 1대1 교전을 반복 (로지스틱 승률)
                         |      - 설치/해체, 세이브, 트레이드
                         |      - 선수별 박스 스코어 (K/D/A, ACS, ADR, KAST, HS%, FK/FD, 레이팅)
                         v
                  시리즈(Bo1/3/5)  ->  리그(풀리그 N회 반복)  ->  순위 확률
```

핵심은 "교전 하나의 승률"이다. 라운드 승패, 맵 승패, 개인 스탯은 모두 교전을 반복한 결과로 나온다.

---

## 2. 선수 데이터 모델

### 2.1 선수 객체

```js
{
  id: "f0rsaken", name: "f0rsakeN", role: "flex",   // duelist | initiator | controller | sentinel | flex
  ovr: 72,                                           // 종합 전투력 (아래 2.3)
  A: { aim:51, fire:61, frag:58, surv:22, entry:41, util:80, kast:58, cons:47, big:26, flex:100, exp:100 },
  s: { r:0.963, acs:201.8, kd:0.957, kast:71.5, adr:132.1, kpr:0.701, apr:0.345, fkfd:0.948, hs:27.7 },
  prof: [ ...30개 ],                                 // 요원별 숙련도 0~100, agents 배열 순서
  topag: ["Omen","Neon","Skye","Astra"],             // 많이 쓴 요원 순
  mapf: { Bind: 0.012, ... }                         // 선택: 맵별 레이팅 편차 (없으면 0)
}
```

- `s`가 없는 선수는 PRIOR 값을 쓴다:
  `{ r:0.97, acs:196, kd:0.98, kast:71, adr:129, kpr:0.69, apr:0.28, fkfd:1.0, hs:28 }`
- `A`에 빠진 능력치는 50으로 친다.
- 5명이 안 되는 팀은 대타를 채운다: OVR 68, 능력치 전부 45(exp 40).

### 2.2 능력치 11개 (각각 실제 기록 하나에서 나온다)

0과 100은 1부 평균 -/+ 2.2 표준편차이고, 50이 1부 평균 선수다. 공식: `A = 100 * (값 - lo) / (hi - lo)`, 0~100으로 자른다.

| 키 | 이름 | 원본 기록 | lo | hi | 비고 |
|---|---|---|---|---|---|
| aim | 에임 | HS% | 17.96 | 37.30 | |
| fire | 화력 | ADR | 110.2 | 146.0 | |
| frag | 킬 결정력 | KPR | 0.575 | 0.793 | |
| surv | 생존 | 라운드당 데스(DPR) | 0.640 | 0.759 | 뒤집음 (적을수록 높음) |
| entry | 진입 | FK/FD | 0.710 | 1.293 | |
| util | 유틸 | APR | 0.166 | 0.390 | |
| kast | KAST | KAST% | 67.21 | 74.64 | |
| cons | 안정성 | 대회별 레이팅 표준편차 | 0.039 | 0.103 | 뒤집음, 맵 5판 이상 대회만 |
| big | 큰 무대 | 국제전 레이팅 - 자기 리그 레이팅 | -0.124 | 0.002 | 국제전 기록이 없으면 50 |
| flex | 요원 폭 | exp(요원 비중 엔트로피) | 1.39 | 6.89 | 실제로 쓰는 요원 수 |
| exp | 경험 | 맵, 대회, 국제 대회 수 | | | `100*min(1, 0.15+0.007*맵+0.05*대회+0.1*국제)` |

표본이 적으면 모집단 값으로 당긴다: cons는 `n/(n+3)`(대회 수), big은 `n/(n+15)`(국제전 맵 수),
flex는 `n/(n+10)`(맵 수). 모집단 값: 레이팅 분산 0.00541, big -0.0611, flex 4.02.

기록이 없는 선수(추정치 6개 aim, fire, entry, util, cons, exp)는 이렇게 11개로 편다:
`frag=(aim+fire)/2, surv=cons, kast=cons, big=cons, flex=util`.

### 2.3 OVR

OVR은 vlr.gg 레이팅을 그대로 옮긴 척도다. OVR 순서 = 레이팅 순서.

```
ovr = 70.25 + 7.47 * (r - 0.9757) / 0.0563 + 역할 보정
역할 보정(레이팅 점수): initiator +0.025, controller +0.015, sentinel +0.01, flex +0.01, duelist 0  (/0.0563 해서 z에 더함)
1부인데 기록 없는 선수: 최대 66.25 (평균 - 4)
쉰 해마다 -1.5, 범위 40~99
역변환(화면 표시용 레이팅): rt = 0.9757 + (ovr - 70.25) / 7.47 * 0.0563
```

1부 OVR 분포: 최소 44.7, 중앙 71.7, 최대 98.3. 평균 70.25, 표준편차 7.47.
레이팅 1점 차이가 OVR 약 133점이고, OVR 1점은 레이팅 약 0.0075다.

역할별 능력치 가중치(ROLEW)는 기록 없는 선수의 OVR 추정에만 쓴다:

| 역할 | aim | fire | frag | surv | entry | util | kast | cons | big | flex | exp |
|---|---|---|---|---|---|---|---|---|---|---|---|
| duelist | .10 | .14 | .16 | .06 | .20 | .02 | .08 | .08 | .04 | .04 | .08 |
| initiator | .07 | .09 | .08 | .08 | .06 | .22 | .14 | .10 | .04 | .04 | .08 |
| controller | .06 | .08 | .07 | .10 | .03 | .20 | .16 | .12 | .04 | .04 | .10 |
| sentinel | .09 | .10 | .10 | .14 | .05 | .10 | .12 | .12 | .04 | .04 | .10 |
| flex | .08 | .10 | .10 | .08 | .08 | .12 | .12 | .10 | .04 | .10 | .08 |

---

## 3. 교전 모델 (엔진의 핵심)

### 3.1 교전 전투력 pow

```
pow = 0.75 * ovr + sum(powW[k] * A[k])

powW = { aim:0.031, frag:0.165, fire:0.026, surv:0.017, entry:0.025,
         util:0.017, kast:0.013, cons:0.034, big:0.014, flex:0 }
```

powW는 보정 일정(1부 팀끼리 권역 안에서 맵 12판씩, 시드 3개)을 돌려 시뮬 스탯과 실제 스탯의 상관이
가장 높아지도록 좌표 탐색으로 맞춘 값이다. frag(KPR)가 가장 크고, flex는 교전이 아니라 요원 숙련도 패널티(3.3)에서 쓰인다.

### 3.2 교전 승률

공격 측 선수 pa, 수비 측 선수 pd가 붙을 때:

```
x = ( pow(pa) - pow(pd)
    + mapPow[pa] - mapPow[pd]          // 맵별 폼: mapf[map] * 77 (기록 있을 때만)
    + pa.agMod - pd.agMod              // 요원 숙련도 (3.3)
    + mod[atk] - mod[def]              // 경제, 수비 보너스 (3.4)
    + tacM                             // 전술 (5장, 빼도 됨)
    + num                              // 인원 차: (공격 생존 - 수비 생존) * 1.8, 1대다 상황이면 * 0.6
    + clutch                           // 1명 vs 2명 이상 (아래)
    + entry                            // 첫 교전만: (pa.A.entry - 50)*0.05 + (pa가 타격대면 1.5)
    + bigT                             // 국제전(두 팀 권역이 다를 때): (pa.A.big - pd.A.big) * 0.04
    + (설치 후면 2.5)
    + (rand - 0.5) * 6
    ) / 130                            // duelScale

P(공격 측 승) = 1 / (1 + exp(-x))
```

- 클러치: 혼자 남은 쪽 선수 q에 대해 `clu = (q.A.surv + q.A.big) / 2`, 공격 측이 혼자면 `+(clu - 55)/20`, 수비 측이 혼자면 `-(clu - 55)/20`.
- 첫 교전(측정 모드)은 위 식 대신 실제 FK/FD 비율로 정한다:
  `x = ln(max(0.3, pa.s.fkfd) / max(0.3, pd.s.fkfd)) + (mod[atk] - mod[def] + (rand-0.5)*6) / 130`
- duelScale이 130으로 큰 이유: 무작위 잡음 대신 교전 수와 경제가 라운드 결과를 만들도록 한 것이다. 원래 게임 값 12~15로 돌리면
  강팀과 약팀의 라운드 승률 차이가 실제보다 훨씬 커진다.

### 3.3 요원 숙련도 패널티 agMod

```
d = prof[agent] - 60            // 숙련도 없으면 50
agMod = d >= 0 ? d / 12 : d * (1.2 - A.flex / 250) / 12
```

flex가 높은 선수(요원 폭이 넓은 선수)는 주력이 아닌 요원을 잡아도 덜 깎인다(flex 100이면 패널티 0.8배, 0이면 1.2배).
숙련도 분포: 1부 선수의 30개 요원 전체 중앙값 27, 주력 요원은 보통 75~90.

### 3.4 라운드 보정 mod (팀 단위, 그 라운드의 모든 교전에 적용)

```
mod[t] = buyMod[t] + (t가 수비면 defB[map]) + form[t] + streak 보정
buyMod: eco -10, half -3.5, full/pistol 0
form, streak: 측정 모드에서는 0 (게임에서는 넣어도 됨, 6장)
```

맵별 수비 보너스 defB(실제 공수 라운드 승률에서 역산, 2025-07 이후 경기):

| Bind | Haven | Lotus | Sunset | Abyss | Corrode | Summit | Ascent | Split | Icebox | Breeze | Fracture | Pearl |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 11.45 | 10.19 | 10.50 | 13.94 | 8.22 | 11.72 | 12.11 | 17.81 | 11.13 | 11.78 | 11.28 | 11.45 | 14.73 |

(전술 층을 빼고 쓸 때는 보정 전 값 Haven 11.44, Lotus 10.93, Sunset 14.84, Abyss 9.51, Corrode 12.72, Summit 12.64가 조금 더 맞다.
차이는 라운드 승률로 0.5%p 이하다.)

맵 풀(2026): Bind, Haven, Lotus, Sunset, Abyss, Corrode, Summit.

---

## 4. 라운드 진행

### 4.1 경제

```
시작 자금 800 (1라운드, 13라운드, 연장 첫 라운드)
구매: 1, 13라운드 = pistol(800 소비) / 연장 = full
      그 외 자금 >= 3400 full(최대 3900 소비) / >= 2000 half(자금의 80% 소비) / 그 아래 eco(최대 400 소비)
보상: 승리 +3000
      패배 +1900 + 500 * (연패 수 - 1), 연패는 최대 3
      킬 1개당 +200
      상한 9000
```

### 4.2 라운드 흐름

```
t = 13 + rand*12 (첫 교전 시각, 초)
설치 시각 plantAt = 46 + rand*10, 공격 생존 >= 수비 생존 - 1 이면 설치
반복:
  설치 전 t > 100           -> 수비 승 (시간)
  설치 전, t >= plantAt+12 이고 공격이 2명 이상 적으면 -> 공격 세이브, 수비 승
  설치 후 수비가 2명 이상 적으면 60% 확률로 세이브 -> 공격 승
  설치 후 45초              -> 공격 승 (폭발)
  양쪽에서 한 명씩 뽑아 교전(3.2)
  진 쪽 선수 사망, 한쪽 전멸이면 끝 (설치 후 공격 전멸이면 해체)
  45% 확률로 바로 트레이드 교전(방금 킨 선수가 다시 싸움, 0.5~3초 뒤)
  아니면 다음 교전까지 2.5 + rand*13초 (설치 후 2.5 + rand*6)
```

경기 종료: 13승 이상 그리고 2점 차. 12라운드에 공수 교대, 24라운드부터 한 라운드씩 교대. 60라운드 상한.

### 4.3 누가 교전에 나서는가

```
첫 교전 가중치 = A.entry + (타격대 요원이면 25) + s.fkfd * 20
이후 교전 가중치 = (s.kpr * (1 + 1/max(0.3, s.kd)))^2      // 실제 "라운드당 킬+데스" 관여도의 제곱
```

### 4.4 박스 스코어 규칙

| 항목 | 규칙 |
|---|---|
| 킬 점수 | 킬 당시 적 생존 수(5,4,3,2,1)에 따라 150/130/110/90/70, 여기에 0.72를 곱함 |
| 헤드샷 | 킬마다 `clamp(s.hs/100, 0.08, 0.6)` 확률 |
| 어시스트 | 킬마다 같은 팀 생존자 중 최대 2명, 각자 `0.40 * (0.12 + s.apr) * (0.9 + A.util/500)` 확률 |
| 트레이드 | 죽은 선수를 죽인 적이 4초 안에 죽으면 죽은 선수의 KAST 인정 |
| 피해량 | 라운드마다 `킬*(120~150) + 어시*(30~60) + chip*(0.3~1.7)`, chip = `max(8, adr - kpr*135 - apr*40)` |
| 멀티킬 보너스 | 라운드 킬 2/3/4/5개에 50/100/150/200 |
| 어시만 있는 라운드 | 어시 1개당 25 |
| ACS 보정 csOff | 선수별 상수: `s.acs - s.adr - (-5.5 + 95.8*kpr + 24.1*apr)` 을 매 라운드 점수에 더함 |
| KAST 보정 kastOff | 아래 |

KAST 보정: 엔진 자체 KAST는 `77.06 + 6.08*KPR + 22.28*APR - 22.35*DPR` (%)로 나온다. 목표 KAST는
실제 KAST를 1부 평균 70.85 쪽으로 17% 당긴 값(`kast - 0.17*(kast - 70.85)`)이다. 차이 ko(%)만큼 매 라운드
`ko > 0`이면 KAST 없는 라운드를 `ko/(1-base)` 확률로 인정, `ko < 0`이면 인정된 라운드를 `-ko/base` 확률로 취소
(base = 목표 KAST - ko, 0.3~0.97로 자름). 당기는 이유: 시뮬 라운드의 표본 잡음이 분산을 키우므로 실제 분산과 맞추려는 것.

레이팅(vlr.gg 레이팅을 회귀로 맞춘 식, R2 0.945, n 8,546):

```
rating = 0.9038 + 0.8207*KPR - 1.0153*DPR + 0.1502*ADR/100 - 0.061*KAST(0~1) + 0.283*APR + 0.0148*ln((FK+0.5)/(FD+0.5))
```

등급(맵 n판 평균 레이팅 r): `sd = sqrt(0.066^2 + 0.272^2/n)`, `z = (r - 0.995)/sd`,
z >= 1.5 S, >= 0.75 A, >= 0 B, >= -0.75 C, >= -1.5 D, 그 아래 F.

---

## 5. 전술 층 (선택)

맵 지점, 회전 시간, 요원 유틸을 교전 승률에 더한다. 기본 플레이(지점 고르게, default/hold)에서는 평균이 0이 되도록 만들어서
빼도 승률 균형은 유지된다. 게임에 "작전" 메뉴를 넣을 때 쓴다.

```
tacM(설치 전) = 22 * (5/지점수 - 공격 지점 수비 인원)
             + 1.5 * (그 지점 회전 시간 - 맵 평균 회전 시간) * rotK
             + 1.5 * (공격 실행 유틸 - 수비 홀드 유틸)        // 맵 프로 평균 대비
             + 3 * CMAT[공격 패턴][수비 패턴]
tacM(설치 후) = 1.5 * ((공격 포스트플랜트 유틸) - ppK * (수비 리테이크 유틸))   // 생존 인원 비율로 맵 평균을 깎음
```

스택: 지점 2개 맵은 한 지점에 3.5명, 3개 맵은 3명. 스택이 아닌 지점으로 오면 rotK 1.5배.

패턴 표 CMAT (공격 패턴 x 수비 패턴, 공격 측 보너스 단위, 3을 곱해 씀):

| 공격 \ 수비 | hold | retake | push | stack |
|---|---|---|---|---|
| default | 0 | 0.5 | -2.5 | 1.5 |
| rush | -0.5 | 1.5 | 2.5 | 0 |
| tail | 1.5 | -2 | -1 | 1 |
| split | 2.5 | -1.5 | 0 | 0 |
| contact | 1.5 | 0 | -3 | 0.5 |
| fake | 0.5 | -1.5 | -0.5 | 2.5 |

패턴별 수정: rush 실행 유틸 0.5배, 회전 1.5배 / split 수비 홀드 유틸 0.75배, 연막 상한 +1 (지점 2개 맵은 미드가 그 지점으로 이어져야 가능) /
tail 회전 1.3배 / contact 정보(recon) 가중 1.4배 / fake 실행 유틸 0.8배 / retake 수비 홀드 유틸 0.6배, 리테이크 유틸 1.3배.

유틸 가중치 (요원 스킬 태그 합에 곱함):

| 용도 | 가중치 |
|---|---|
| 실행 exec | smoke 1.0, flash 0.8, recon 0.7, nearsight 0.5, cc 0.5, damage 0.3, mobility 0.3 (smoke는 지점 진입로 수+1까지만) |
| 홀드 hold | trap 1.0, damage 0.6, cc 0.6, recon 0.5, wall 0.5, smoke 0.3, flash 0.3, nearsight 0.2 (상대 counter 1개당 trap 25% 감소, 최대 2) |
| 포스트플랜트 pp | damage 1.0, cc 0.6, trap 0.6, smoke 0.5, wall 0.4, nearsight 0.3 |
| 리테이크 retake | flash 0.8, recon 0.8, smoke 0.6, cc 0.5, heal 0.4, nearsight 0.4, mobility 0.3 |

자동 작전(AI 팀): 상대가 지금까지 보여 준 패턴 빈도(사전값 default 2, hold 2)로 각 패턴의 기대값을 CMAT에서 계산하고
softmax(tau 0.8)로 고른다. 실측 효과(4,000맵): 스택이 맞으면 공격 라운드 -6.3%p, 빗나가면 +9.0%p, 연막 없는 조합 -2.5%p.

---

## 6. 게임으로 옮길 때

### 빼면 안 되는 것 (보정이 여기에 걸려 있음)

- pow 식과 powW, powO 0.75, duelScale 130
- 경제 규칙과 buyMod(-10, -3.5)
- 맵별 defB
- 인원 차 1.8, 설치 후 +2.5, 잡음 (rand-0.5)*6
- 교전 참가 가중치(4.3)와 세이브 규칙(측정 모드)

### 빼도 되는 것

- 전술 층(5장): 빼면 tacM = 0. 승률 균형은 그대로.
- mapf(맵별 폼): 빼면 0.
- csOff, kastOff: 승패에는 영향 없음, 개인 ACS/KAST가 실제 기록과 덜 맞게 될 뿐.
- 첫 교전 FK/FD 규칙: 빼면 일반 교전식에 entry 항을 더한 식으로 처리(원래 게임 방식).

### 게임용으로 켜도 되는 것 (측정 모드에서 꺼 둔 것)

| 항목 | 값 | 효과 |
|---|---|---|
| dayForm(그날 컨디션) | 팀마다 `gauss*2.4*0.35`, 강팀은 24% 확률로 `-min(7, 2.6+차이*0.45)*0.5` | 이변 |
| streakBonus | 연승 라운드당 0.25, 최대 1 | 흐름 |
| 코치 | `min(2, (코치 연차+국제 경험)/8)`을 팀 OVR에 | 코치 가치 |

### 빠른 AI 경기 (박스 스코어 필요 없을 때)

라운드 시뮬레이션 대신 맵 승률을 바로 쓴다. 현재 설정에서 측정한 기울기:

```
dPow = (A팀 5명 pow 평균) - (B팀 5명 pow 평균)
P(A 맵 승) = 1 / (1 + exp(-0.0789 * dPow))
```

1부 팀끼리 dPow 표준편차는 7.74다. 시리즈는 맵 승률로 Bo3/Bo5를 굴리면 된다.

권역 보정(국제전 실제 결과에서 잰 권역 전력, pow 단위): AM +3.36, PA +0.96, EM +0.63, CN -4.95.

### 성장과 노화 (시즌 넘길 때)

```
나이 +1
성장 = 2 * (나이<=21: 4, <=23: 3, <=25: 2, <=27: 1, 그 외 0), 단 잠재력까지만
노화 = 2 * (나이<=24: 0, <=26: 0.15, <=28: 0.6, <=30: 1.3, 그 외 2.0)
ovr = clamp(ovr + min(성장, 잠재력 - ovr) - 노화, 35, 105)
미래 능력치 = 현재 능력치 + (OVR 변화) * 1.2, 0~100
```

잠재력: `ovr + max(나이 여유, min(상한, (potUp + 성적) * 등급배수 * OVR배수 * 2))`.
성적 = `clamp((레이팅 - 1.0)*45, -3, 8)`, 나이 여유 = 2 * (<=20: 4, <=22: 3, <=24: 1.5, 그 외 0),
OVR배수 = 82 이상 0.45, 76 이상 0.75, 그 외 1. 1부 상한 99.

---

## 7. 검증 결과 (이 설정으로 시뮬 vs 실제, 1부 선수 238명)

| 스탯 | 실제 평균 | 시뮬 평균 | 실제 SD | 시뮬 SD | 상관 |
|---|---|---|---|---|---|
| 레이팅 | 0.986 | 0.997 | 0.058 | 0.057 | 0.90 |
| KPR | 0.692 | 0.689 | 0.054 | 0.065 | 0.89 |
| APR | 0.272 | 0.266 | 0.054 | 0.070 | 0.95 |
| ADR | 129.5 | 130.2 | 8.9 | 9.5 | 0.91 |
| ACS | 197.2 | 197.5 | 14.6 | 15.3 | 0.91 |
| KAST | 70.8 | 70.8 | 1.71 | 1.72 | 0.83 |
| HS% | 28.2 | 28.2 | 4.16 | 4.21 | 0.99 |
| K/D | 0.991 | 1.000 | | | 0.90 |
| FK/FD | | | | | 0.92 |

게임 코드를 바꾼 뒤에는 같은 비교(팀끼리 맵 수십 판, 선수별 평균 스탯 vs 입력 s)를 돌려서 평균과 상관이
이 표에서 크게 벗어나지 않는지 확인한다.

---

## 8. 참조 구현 (단일 파일용, 전술 층 제외)

아래 코드는 `engine/sim_core.js`에서 전술 층을 빼고 측정 모드 규칙만 남긴 것이다. 외부 의존 없이 브라우저와 Node에서 돈다.
선수 객체는 2.1 형식, 팀은 `{ name, region, pl: [선수 5명], ag: [요원 인덱스 5개] }`.

검증(1부 팀끼리 같은 권역 안에서 맵 12판씩, 시드 1개, 선수 230명): 평균은 레이팅 0.997(실제 0.985), KPR 0.690(0.691),
APR 0.266(0.273), ADR 130.2(129.4), ACS 197.5(197.0), KAST 70.8(70.8). 상관은 레이팅 0.86, KPR 0.85, APR 0.95,
ADR 0.88, ACS 0.87, KAST 0.81. 7장보다 상관이 조금 낮은 것은 시드가 1개라 표본이 적어서다.

```js
const CFG = {
  duelScale: 130, powO: 0.75,
  powW: { aim: 0.031, frag: 0.165, fire: 0.026, surv: 0.017, entry: 0.025, util: 0.017, kast: 0.013, cons: 0.034, big: 0.014, flex: 0 },
  bigK: 0.04, mapScale: 77, t0: 13, gapPre: 13, tradeWindow: 4, tradeRate: 0.45, killBonusScale: 0.72,
  saveRate: 0.6, saveGap: 1, apK: 0.40, pickInv: 2,
  csFit: [-5.5, 95.8, 24.1], kastFit: [77.06, 6.08, 22.28, -22.35], kastSq: [0.17, 70.85],
  ratingCoef: [0.9038, 0.8207, -1.0153, 0.1502, -0.061, 0.283, 0.0148],
  defB: { Bind: 11.45, Haven: 11.44, Lotus: 10.93, Sunset: 14.84, Abyss: 9.51, Corrode: 12.72, Summit: 12.64,
          Ascent: 17.81, Split: 11.13, Icebox: 11.78, Breeze: 11.28, Fracture: 11.45, Pearl: 14.73 }
};
const PRIOR = { r: 0.97, acs: 196, kd: 0.98, kast: 71, adr: 129, kpr: 0.69, apr: 0.28, fkfd: 1.0, hs: 28 };
const KB = [0, 150, 130, 110, 90, 70], MKB = [0, 0, 50, 100, 150, 200];

function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function makeEngine(seed, AGENTS /* [{en, ko, role}] */) {
  const R = mulberry32(seed);
  const val = (A, k) => (A && A[k] != null ? A[k] : 50);
  const pow = p => CFG.powO * p.ovr + Object.keys(CFG.powW).reduce((t, k) => t + CFG.powW[k] * val(p.A, k), 0);
  const S = p => Object.assign({}, PRIOR, p.s || {});
  function agMod(p, ag) { const d = ((p.prof && p.prof[ag]) || 50) - 60; return (d < 0 ? d * (1.2 - val(p.A, "flex") / 250) : d) / 12; }
  function csOff(s) { const C = CFG.csFit; return s.acs - s.adr - (C[0] + C[1] * s.kpr + C[2] * s.apr); }
  function kastOff(s) { const C = CFG.kastFit, Q = CFG.kastSq; return s.kast - Q[0] * (s.kast - Q[1]) - (C[0] + C[1] * s.kpr + C[2] * s.apr + C[3] * s.kpr / Math.max(0.3, s.kd)); }
  function newLine(p) { return { id: p.id, name: p.name, rounds: 0, k: 0, d: 0, a: 0, fk: 0, fd: 0, hs: 0, dmg: 0, cs: 0, kast: 0, mk: [0, 0, 0, 0, 0, 0] }; }

  function prep(T, map) {
    return T.pl.map((p, i) => {
      const s = S(p), ag = T.ag ? T.ag[i] : -1, role = AGENTS && AGENTS[ag] ? AGENTS[ag].role : p.role;
      return { p, s, A: p.A || {}, pow: pow(p) + (p.mapf && p.mapf[map] ? p.mapf[map] * CFG.mapScale : 0),
               agMod: ag >= 0 ? agMod(p, ag) : 0, duelist: role === "duelist", cso: csOff(s), ko: kastOff(s) / 100 };
    });
  }

  function simulateMap(A, B, map, startAtk) {
    if (startAtk == null) startAtk = R() < 0.5 ? 0 : 1;
    const T = [A, B], X = [prep(A, map), prep(B, map)], box = [A.pl.map(newLine), B.pl.map(newLine)];
    const intl = !!(A.region && B.region && A.region !== B.region), defB = CFG.defB[map] != null ? CFG.defB[map] : 11.5;
    const score = [0, 0], cash = [800, 800], lossN = [0, 0];
    let rn = 0;
    while (true) {
      const half = rn < 12 ? 0 : rn < 24 ? 1 : rn % 2, atk = half === 0 ? startAtk : 1 - startAtk, def = 1 - atk;
      if (rn === 12 || rn === 24) { cash[0] = cash[1] = 800; lossN[0] = lossN[1] = 0; }
      const buy = [0, 1].map(t => (rn === 0 || rn === 12) ? "pistol" : rn >= 24 ? "full" : cash[t] >= 3400 ? "full" : cash[t] >= 2000 ? "half" : "eco");
      [0, 1].forEach(t => { cash[t] = Math.max(0, cash[t] - (buy[t] === "pistol" ? 800 : buy[t] === "full" ? Math.min(cash[t], 3900) : buy[t] === "half" ? Math.round(cash[t] * 0.8) : Math.min(cash[t], 400))); });
      const mod = [0, 1].map(t => (buy[t] === "eco" ? -10 : buy[t] === "half" ? -3.5 : 0) + (t === def ? defB : 0));
      const alive = [[0, 1, 2, 3, 4], [0, 1, 2, 3, 4]], rk = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]], ra = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]], kastF = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
      const deaths = []; let t = CFG.t0 + R() * 12, plant = null, winner = -1, first = true, tradeNext = null;
      const plantAt = 46 + R() * 10;
      const pickW = (tm, isFirst) => {
        const a = alive[tm], w = a.map(i => { const q = X[tm][i]; return isFirst ? val(q.A, "entry") + (q.duelist ? 25 : 0) + q.s.fkfd * 20 : Math.pow(q.s.kpr * (1 + 1 / Math.max(0.3, q.s.kd)), CFG.pickInv); });
        let r = R() * w.reduce((x, y) => x + y, 0); for (let j = 0; j < a.length; j++) { r -= w[j]; if (r <= 0) return a[j]; } return a[a.length - 1];
      };
      while (winner < 0) {
        if (!plant && t >= plantAt && alive[atk].length >= Math.max(1, alive[def].length - 1)) plant = { t };
        if (!plant && t > 100) { winner = def; break; }
        const na = alive[atk].length, nd = alive[def].length;
        if (!plant && t >= plantAt + 12 && na <= nd - CFG.saveGap) { winner = def; break; }
        if (plant && nd <= na - CFG.saveGap && R() < CFG.saveRate) { winner = atk; break; }
        if (plant && t > plant.t + 45) { winner = atk; break; }
        let ia = pickW(atk, first), id = pickW(def, first);
        if (tradeNext) { if (tradeNext.tm === atk && alive[atk].includes(tradeNext.i)) ia = tradeNext.i; if (tradeNext.tm === def && alive[def].includes(tradeNext.i)) id = tradeNext.i; tradeNext = null; }
        const pa = X[atk][ia], pd = X[def][id];
        const lone = na === 1 && nd >= 2 ? 1 : nd === 1 && na >= 2 ? -1 : 0, num = (na - nd) * (lone ? 0.6 : 1.8);
        const clu = q => (val(q.A, "surv") + val(q.A, "big")) / 2;
        const clutch = lone === 1 ? (clu(pa) - 55) / 20 : lone === -1 ? -(clu(pd) - 55) / 20 : 0;
        const bigT = intl ? (val(pa.A, "big") - val(pd.A, "big")) * CFG.bigK : 0;
        const entry = first ? (val(pa.A, "entry") - 50) * 0.05 + (pa.duelist ? 1.5 : 0) : 0;
        const x = first
          ? Math.log(Math.max(0.3, pa.s.fkfd) / Math.max(0.3, pd.s.fkfd)) + (mod[atk] - mod[def] + (R() - 0.5) * 6) / CFG.duelScale
          : (pa.pow - pd.pow + pa.agMod - pd.agMod + mod[atk] - mod[def] + num + clutch + entry + bigT + (plant ? 2.5 : 0) + (R() - 0.5) * 6) / CFG.duelScale;
        const aWin = R() < 1 / (1 + Math.exp(-x)), kt = aWin ? atk : def, vt = 1 - kt, ki = aWin ? ia : id, vi = aWin ? id : ia;
        const enemiesAlive = alive[vt].length;
        alive[vt] = alive[vt].filter(i => i !== vi);
        const K = box[kt][ki], V = box[vt][vi], kq = X[kt][ki];
        K.k++; V.d++; rk[kt][ki]++; kastF[kt][ki] = 1; K.cs += (KB[enemiesAlive] || 70) * CFG.killBonusScale;
        if (R() < Math.max(0.08, Math.min(0.6, kq.s.hs / 100))) K.hs++;
        if (first) { K.fk++; V.fd++; first = false; }
        deaths.push({ tm: vt, i: vi, by: [kt, ki], t });
        deaths.forEach(d => { if (d.by[0] === vt && d.by[1] === vi && t - d.t <= CFG.tradeWindow) kastF[d.tm][d.i] = 1; });
        let n = 0;
        alive[kt].filter(i => i !== ki).forEach(m => { if (n >= 2) return; const q = X[kt][m]; if (R() < CFG.apK * (0.12 + q.s.apr) * (0.9 + val(q.A, "util") / 500)) { box[kt][m].a++; ra[kt][m]++; kastF[kt][m] = 1; n++; } });
        if (!alive[atk].length) { winner = def; break; }
        if (!alive[def].length) { winner = atk; break; }
        if (R() < CFG.tradeRate) { tradeNext = { tm: kt, i: ki }; t += 0.5 + R() * 2.5; } else t += 2.5 + R() * (plant ? 6 : CFG.gapPre);
      }
      [0, 1].forEach(tm => X[tm].forEach((q, i) => {
        const L = box[tm][i], k = rk[tm][i], a = ra[tm][i];
        const chip = Math.max(8, q.s.adr - q.s.kpr * 135 - q.s.apr * 40);
        const dmg = Math.round(k * (120 + R() * 30) + a * (30 + R() * 30) + chip * (0.3 + R() * 1.4));
        L.dmg += dmg; L.cs += dmg + MKB[Math.min(5, k)] + (a && !k ? 25 * a : 0) + q.cso; L.rounds++; L.mk[Math.min(5, k)]++;
        let kf = alive[tm].includes(i) || kastF[tm][i]; const ko = q.ko;
        if (ko) { const base = Math.min(0.97, Math.max(0.3, q.s.kast / 100 - ko)); if (!kf && ko > 0 && R() < ko / (1 - base)) kf = 1; else if (kf && ko < 0 && R() < -ko / base) kf = 0; }
        if (kf) L.kast++;
      }));
      score[winner]++;
      cash[winner] += 3000; lossN[winner] = 0; lossN[1 - winner] = Math.min(3, lossN[1 - winner] + 1);
      cash[1 - winner] += 1900 + 500 * (lossN[1 - winner] - 1);
      [0, 1].forEach(tm => { cash[tm] = Math.min(9000, cash[tm] + rk[tm].reduce((x, y) => x + y, 0) * 200); });
      rn++;
      if ((score[0] >= 13 || score[1] >= 13) && Math.abs(score[0] - score[1]) >= 2) break;
      if (rn > 60) break;
    }
    return { map, score, winner: score[0] > score[1] ? 0 : 1, box: box.map(side => side.map(finish)) };
  }

  function finish(L) {
    const r = Math.max(1, L.rounds), C = CFG.ratingCoef;
    const o = Object.assign({}, L, { acs: Math.round(L.cs / r), adr: Math.round(L.dmg / r), kpr: L.k / r, apr: L.a / r, kd: L.d ? L.k / L.d : L.k, kastPct: Math.round(L.kast / r * 100), hsPct: L.k ? Math.round(L.hs / L.k * 100) : 0 });
    o.rating = C[0] + C[1] * o.kpr + C[2] * (L.d / r) + C[3] * o.adr / 100 + C[4] * L.kast / r + C[5] * o.apr + C[6] * Math.log((L.fk + 0.5) / (L.fd + 0.5));
    return o;
  }

  /* fast map win probability without rounds (AI games) */
  const teamPow = T => T.pl.reduce((a, p) => a + pow(p), 0) / T.pl.length;
  const quickMapP = (A, B) => 1 / (1 + Math.exp(-0.0789 * (teamPow(A) - teamPow(B))));

  function simulateSeries(A, B, maps, bo) {
    const need = Math.ceil(bo / 2), w = [0, 0], res = [];
    for (const m of maps) { if (w[0] >= need || w[1] >= need) break; const r = simulateMap(A, B, m); res.push(r); w[r.winner]++; }
    return { series: w, winner: w[0] > w[1] ? 0 : 1, maps: res };
  }
  return { pow, simulateMap, simulateSeries, quickMapP, teamPow, rand: R };
}
```

사용 예:

```js
const eng = makeEngine(42, AGENTS);
const r = eng.simulateMap(teamA, teamB, "Bind");
// r.score [13, 9], r.box[0][i] = { name, k, d, a, acs, adr, kastPct, hsPct, fk, fd, rating, mk:[...] }
const p = eng.quickMapP(teamA, teamB);   // 박스 스코어 없이 맵 승률만
```

---

## 9. 원본 파일 위치

| 내용 | 파일 |
|---|---|
| 엔진 전체 (전술 층, 시리즈, 리그, 성장 포함) | `engine/sim_core.js` |
| 현재 엔진 설정 | `tools/engine_cfg.json` (웹 앱의 `ENGINE_CFG`와 같음) |
| 능력치, OVR 생성 | `tools/build_players.py` |
| powW 맞추기 | `tools/fit_pow.js` |
| KAST 보정 맞추기 | `tools/fit_kast.js` |
| 맵 승률 기울기 측정 | `tools/engine_slope.js` |
| 보정 결과 | `data/calibration.json` |
| 선수 데이터 | `data/players.json` (2,344명, 1부 기록 보유 399명) |
| 요원, 요원 스킬 태그, 맵 구조 | `data/agents.json`, `data/agent_skills.json`, `data/map_profile.json` |
| 요원 역할 분류(1선/2선, 메인/서브 연막 등) | `data/agent_roles.json` |
