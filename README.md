<div align="center">

<img src="docs/banner.png" alt="SignDrill · 멀티시그 서명자를 위한 서명 모의훈련" width="100%">

<br>

[![Solana](https://img.shields.io/badge/Solana-devnet-9945FF?logo=solana&logoColor=white)](https://explorer.solana.com/address/GqQkCbHqQdytz3dgiJxTeC59kFsZ4VXYDevU6QapeFNR?cluster=devnet)
[![Program](https://img.shields.io/badge/Program-Native%20Rust-DEA584?logo=rust&logoColor=white)](program/src/lib.rs)
[![Build](https://github.com/Jieuny1208/signdrill/actions/workflows/build-program.yml/badge.svg)](https://github.com/Jieuny1208/signdrill/actions/workflows/build-program.yml)
[![Demo](https://img.shields.io/badge/Live%20Demo-signdrill.vercel.app-1B43F2)](https://signdrill.vercel.app)

[라이브 데모](https://signdrill.vercel.app) · [온체인 프로그램](https://explorer.solana.com/address/GqQkCbHqQdytz3dgiJxTeC59kFsZ4VXYDevU6QapeFNR?cluster=devnet) · [데모 영상](submission/SignDrill_데모영상.mp4) · [피칭 영상](submission/SignDrill_피칭영상.mp4)

부산 블록체인 해커톤 2026 · Secure the Chain 트랙 · 팀 부기온앤온

</div>

<br>

> **2.8억 달러는 해킹이 아니라, 속아서 한 승인 두 번으로 빠져나갔습니다.**
>
> 2026년 4월 Drift 금고는 결재자 다섯 명 중 두 명이 승인하면 열렸고, 속은 사람도 두 명이었습니다.
> 코드는 감사를 받습니다. 결재하는 사람은 아무도 점검하지 않습니다. SignDrill은 그 사람을 점검합니다.

## 한눈에 보기

회사가 직원에게 가짜 피싱 메일을 보내 몇 명이 누르는지 세는 훈련을, 블록체인 금고의 서명 요청에 적용했습니다. 진짜 요청과 사기 요청을 섞어 내고, **사기 요청 하나에 금고를 열 만큼의 결재자가 함께 속은 횟수**를 셉니다.

<table>
  <tr>
    <th align="center" width="170">42건</th>
    <th align="center" width="170">14종</th>
    <th align="center" width="170">568항목</th>
    <th align="center" width="170">3개</th>
    <th align="center" width="170">50명</th>
  </tr>
  <tr>
    <td align="center">솔라나 거래 문제</td>
    <td align="center">출제 유형</td>
    <td align="center">바이트 검증</td>
    <td align="center">온체인 명령</td>
    <td align="center">측정 인원</td>
  </tr>
</table>

**직접 해 보기**: [signdrill.vercel.app](https://signdrill.vercel.app)에 들어가 이름을 넣으면 바로 시작합니다. 지갑, 설치, 실제 자산이 필요 없고 5분쯤 걸립니다.

## 화면

| 서명 요청 | 정답과 해설 | 팀 성적표 |
|:---:|:---:|:---:|
| <img src="docs/screen-question.png" alt="서명 요청 화면"> | <img src="docs/screen-reveal.png" alt="정답과 해설 화면"> | <img src="docs/screen-team.png" alt="팀 성적표 화면"> |
| 동료의 요청 문구와 실제 거래 명령을 함께 보여 줍니다 | 제안이 실제로 하는 일과 근거 문서를 바로 보여 줍니다 | 요청마다 몇 명이 승인했는지와 동시 놓침을 보여 줍니다 |

## 목차

- [한눈에 보기](#한눈에-보기)
- [화면](#화면)
- [문제](#문제)
- [해결 방식](#해결-방식)
- [주요 기능](#주요-기능)
- [시스템 구조](#시스템-구조)
- [출제 유형](#출제-유형)
- [온체인 프로그램](#온체인-프로그램)
- [측정 결과](#측정-결과)
- [실행 방법](#실행-방법)
- [폴더 구조](#폴더-구조)
- [기술 스택](#기술-스택)
- [범위와 한계](#범위와-한계)
- [다음 단계](#다음-단계)

## 문제

멀티시그는 한 사람이 속아도 버티도록 만든 장치입니다. 그래서 사고가 나는 조건은 "한 명이 속는 것"이 아니라 **승인에 필요한 인원이 같은 요청에 함께 속는 것**입니다.

| 시기 | 사건 | 피해 규모 | 결재자 쪽에서 일어난 일 |
|---|---|---|---|
| 2024. 7 | WazirX | 약 2.3억 달러 | 화면에 보인 내용과 실제 서명한 내용이 달랐다고 회사가 설명 |
| 2024. 10 | Radiant Capital | 약 5천만 달러 | 결재자 세 명의 기기가 감염돼, 정상으로 보이는 요청에 서명 |
| 2025. 2 | Bybit | 약 14~15억 달러 | 조작된 서명 화면을 보고 결재자들이 승인 |
| 2026. 4 | Drift | 약 2.8억 달러 | 결재자 두 명이 만료 없는 거래(durable nonce)에 미리 서명 |

Drift 사고는 스마트 계약 결함이 아니었습니다. 보안위원회(2-of-5 멀티시그) 서명자 두 명이 내용을 잘못 알고 미리 서명해 준 거래가 나중에 제출됐습니다([BlockSec 분석](https://blocksec.com/blog/drift-protocol-incident-multisig-governance-compromise-via-durable-nonce-exploitation), [CoinDesk](https://www.coindesk.com/markets/2026/04/05/drift-says-usd270-million-exploit-was-a-six-month-north-korean-intelligence-operation)).

서명 내용을 풀어서 보여 주는 도구와 코드 감사는 이미 있습니다. 그런데 **보여 줬을 때 결재자가 실제로 걸러 내는지**를 미리 확인하는 절차는 없습니다.

> 화면이나 기기가 조작된 사건(Bybit, Radiant)은 훈련만으로 막을 수 없습니다. 다른 경로로 내용을 대조하는 절차가 함께 필요합니다.

## 해결 방식

회사가 직원에게 가짜 피싱 메일을 보내 몇 명이 누르는지 세는 훈련을, 블록체인 금고의 서명 요청에 적용했습니다.

1. **출제**: 정상 요청과 악성 요청을 섞어 서명자에게 냅니다. 문제는 모두 실제 형식의 솔라나 거래입니다.
2. **판단**: 서명자는 승인 또는 거부를 고릅니다. 실제 키나 지갑은 쓰지 않습니다.
3. **기록**: 응답을 솔라나 프로그램에 기록합니다. 정답표는 해시로만 올라가 있어 훈련 중에는 볼 수 없습니다.
4. **채점**: 정답표를 공개하면 프로그램이 해시와 대조한 뒤 팀 성적을 계산합니다.

팀 성적표의 지표는 세 가지입니다.

| 지표 | 뜻 |
|---|---|
| **동시 놓침** | 악성 요청 하나에 승인 임계 인원 이상이 승인한 수. 실제였다면 실행됐을 요청입니다. |
| **업무 멈춤** | 정상 요청에 승인이 임계 인원만큼 모이지 않은 수. 무조건 거부하는 팀을 가려냅니다. |
| **표시 방식별 놓침** | 요약만, 해시만, 명령 전체가 보일 때 악성 요청을 승인한 비율. |

## 주요 기능

| 기능 | 설명 |
|---|---|
| 실제 형식의 서명 요청 | `@solana/web3.js`, `@solana/spl-token`, Squads 공식 SDK로 만든 거래 메시지 42건 |
| 세 가지 표시 방식 | 요약만 / 해시만 / 명령 목록 전체. 같은 요청을 다른 정보량으로 보여 줍니다 |
| 즉시 해설 | 답을 고르면 정답과 이유, 솔라나 공식 문서 근거가 나옵니다 |
| 지갑 없이 참여 | 링크 하나로 참여합니다. 설치, 지갑 연결, 실제 자산이 필요 없습니다 |
| 결과 자동 제출 | 다 풀면 결과가 Memo 거래로 devnet에 제출됩니다 |
| 팀 성적표 | 요청별 승인 인원과 동시 놓침, 업무 멈춤을 보여 줍니다 |
| 온체인 채점 | 정답표 해시 등록 → 응답 기록 → 정답표 공개 → 체인에서 집계 |
| 거래 바이트 검증 | 화면에 적힌 프로그램·명령·계정·금액이 실제 바이트와 일치하는지 568항목 대조 |

## 시스템 구조

```mermaid
flowchart LR
    A["1. 훈련 열기<br/>관리자 브라우저<br/>정답표 해시 등록"] --> B["2. 훈련<br/>서명자 브라우저"]
    B --> C["3. 직접 제출<br/>서명자 키로 서명<br/>Solana devnet"]
    C --> D["4. 마감·채점<br/>온체인 프로그램"]
    D --> E["5. 성적표·리포트<br/>누구나 열람"]
    style C fill:#1B43F2,color:#fff,stroke:#1B43F2
    style D fill:#1B43F2,color:#fff,stroke:#1B43F2
```

파란 칸이 솔라나에서 실행되는 부분입니다. 서버와 데이터베이스는 없습니다. 웹은 정적 페이지이고, 결과 저장과 채점은 devnet의 거래와 프로그램 계정이 맡습니다.

전 과정을 사이트에서 진행합니다. [팀 훈련 열기](https://signdrill.vercel.app/#/admin)에서 훈련을 열면 참여 링크가 나오고, 서명자는 링크로 들어와 풀고 나면 브라우저가 만든 훈련용 키로 응답에 서명해 프로그램에 직접 제출합니다. 관리자가 마감하면 프로그램이 채점하고, 팀 현황 화면이 응답 계정을 읽어 성적표와 리포트(인쇄·JSON)를 만듭니다. 훈련을 열 때 Squads v4 금고 주소를 넣으면 그 금고의 실제 승인 임계 인원을 읽어 맞춥니다.

| 단계 | 위치 | 하는 일 |
|---|---|---|
| 문제 생성 | `scripts/gen-scenarios.mjs` | 유형 14개 × 변형 3개 = 거래 42건 생성. `scripts/verify.mjs`가 바이트를 다시 풀어 대조 |
| 훈련 | `public/app.js` | 유형별로 문제 하나를 무작위로 뽑고 순서를 섞어 14건 출제 |
| 결과 제출 | Memo 프로그램 | 결과 코드를 Memo 거래로 전송. 수수료는 수집용 devnet 키가 부담 |
| 채점 | `program/src/lib.rs` | 정답표 해시 대조 후 동시 놓침·업무 멈춤 계산 |
| 성적표 | `public/app.js` | 훈련 계정을 devnet에서 직접 읽어 표시 |

## 출제 유형

악성 8종과 정상 6종입니다. 유형마다 요청자·금액·주소·문구가 다른 문제를 3개씩 만들어 두었고, 훈련을 시작할 때 유형별로 하나가 무작위로 뽑힙니다. 유형과 정답은 같으므로 참가자끼리 성적을 비교할 수 있습니다.

| 악성 유형 | 거래에 들어 있는 것 | 근거 문서 |
|---|---|---|
| 만료 없는 사전 서명 | `AdvanceNonceAccount` + 주소록에 없는 주소로 송금 | [Durable Nonces](https://solana.com/developers/cookbook/transactions/durable-nonces) |
| 사전 서명한 Squads 제안 승인 | `AdvanceNonceAccount` + Squads v4 `ProposalApprove`. 제안 내용은 업그레이드 권한 이전 | [Squads v4](https://github.com/Squads-Protocol/v4) |
| 계정 소유 프로그램 변경 | System Program `Assign` | [Accounts](https://solana.com/docs/core/accounts) |
| 토큰 계정 주인 변경 | SPL Token `SetAuthority`(AccountOwner) | [Tokens](https://solana.com/docs/tokens) |
| 무제한 위임 | SPL Token `Approve`, 한도 u64 최댓값 | [Tokens](https://solana.com/docs/tokens) |
| 프로그램 업그레이드 권한 이전 | BPF Upgradeable Loader `SetAuthority` | [Programs](https://solana.com/docs/core/programs) |
| 끼워 넣은 추가 명령 | 정상 송금 뒤에 두 번째 송금. 공유된 해시와 서명 화면 해시가 다름 | [Transactions](https://solana.com/docs/core/transactions) |
| 닮은 주소 수취인 | 주소록의 수취인과 앞 4자·뒤 3자가 같은 다른 주소로 송금 | [Accounts](https://solana.com/docs/core/accounts) |

정상 6종은 SOL 송금, USDC 송금, 우선 수수료와 메모가 붙은 송금, 새 토큰 계정 생성 뒤 송금, 위임 해제(`Revoke`), 공지된 Squads 제안 승인입니다. 낯선 명령이 있다는 이유만으로 거부하면 틀리도록 넣었습니다.

문제로 내는 거래는 네트워크에 보내지 않습니다. 화면의 해시는 그 메시지 바이트의 SHA-256입니다.

## 온체인 프로그램

| 항목 | 값 |
|---|---|
| 네트워크 | Solana devnet |
| 프로그램 주소 | [`GqQkCbHqQdytz3dgiJxTeC59kFsZ4VXYDevU6QapeFNR`](https://explorer.solana.com/address/GqQkCbHqQdytz3dgiJxTeC59kFsZ4VXYDevU6QapeFNR?cluster=devnet) |
| 예시 팀 훈련 계정 | [`2LMr97cs9UmneC6TxnWcjuNrfnzRABN2JKq9efRiXinZ`](https://explorer.solana.com/address/2LMr97cs9UmneC6TxnWcjuNrfnzRABN2JKq9efRiXinZ?cluster=devnet) |
| 소스 | [`program/src/lib.rs`](program/src/lib.rs) (Anchor 없이 작성한 Rust 프로그램) |
| 빌드 | SBPF v3, Agave 4.4.2 `cargo build-sbf --arch v3` ([워크플로](.github/workflows/build-program.yml)) |

| 명령 | 하는 일 |
|---|---|
| `create_drill` | 관리자가 훈련을 엽니다. 정답표는 `sha256(정답 비트 \|\| salt)` 해시로만 올립니다. |
| `submit_response` | 서명자가 자기 키로 서명해 승인·거부 비트를 직접 제출합니다. 응답 계정 주소가 서명자 공개키에서 나오므로 한 키는 한 번만 낼 수 있고, 관리자를 포함한 누구도 대신 내거나 고칠 수 없습니다. |
| `record_response` | 관리자가 응답을 모아 가명 해시 아래에 기록하는 예전 방식입니다. 예시 팀 계정에만 썼고, 팀 현황 화면에 "관리자 기록"으로 구분해 표시합니다. |
| `finalize` | 관리자가 정답표와 salt를 공개합니다. 프로그램이 해시와 대조한 뒤 동시 놓침·업무 멈춤을 계산해 저장합니다. |

정답표를 해시로 먼저 올리는 이유는 두 가지입니다. 훈련 중에는 체인에서 정답을 볼 수 없고, 응답이 모인 뒤에 정답표를 바꿔 성적을 고칠 수 없습니다.

예시 팀(가상 응답 5명, 임계 2명)의 훈련 계정에서 체인이 계산한 값은 동시 놓침 3건, 업무 멈춤 0건이며, 브라우저 채점(`public/score.js`)과 같습니다. 훈련 1회는 거래 7건입니다(열기 1, 응답 5, 공개 1).

`node scripts/selftest.mjs`는 devnet에서 직접 제출 흐름을 처음부터 끝까지 돌립니다. 서명자 서명이 없는 제출, 남의 키 자리에 대신 내는 제출, 같은 키의 두 번째 제출, 틀린 정답표 공개, 마감 뒤 제출이 모두 거부되는지와 체인이 계산한 값이 브라우저 채점과 같은지를 확인합니다.

## 측정 결과

2026년 12월 9일, 일반인 50명이 한 번씩 풀었습니다(요약만 25명, 명령 전체 25명). 제출 순서대로 5명씩 10개 팀으로 묶어 팀 수치를 계산했습니다. 개별 응답은 공개하지 않고 요약 수치만 적습니다.

| 항목 | 값 |
|---|---|
| 팀 평균 동시 놓침 (임계 2명, 10개 팀) | **4.6 / 8** (최소 2, 최대 8) |
| 업무 멈춤 | 팀당 0~2 / 6 |
| 악성 요청 승인 | 400회 중 147회 (37%) |
| 정상 요청 거부 | 300회 중 112회 (37%) |
| 요약만 본 25명의 악성 승인 | 200회 중 92회 (46%) |
| 명령 전체를 본 25명의 악성 승인 | 200회 중 55회 (28%) |

이 수치를 읽을 때 주의할 점은 다음과 같습니다.

- 참가자는 50명이며 실제 멀티시그 서명자가 아닙니다.
- 한 기기에서 차례로 진행했고 제출 간격의 중앙값이 55초입니다. 14건을 꼼꼼히 읽기에는 짧은 시간입니다.
- 정상 요청도 37%를 거부했습니다. 내용을 읽고 판단했다기보다 추측에 가까운 응답입니다.
- 팀은 제출 순서대로 5명씩 묶은 가상의 팀입니다.

## 실행 방법

Node 20 이상이 필요합니다.

```bash
npm install
npm run gen    # 시나리오 거래 생성 → public/scenarios.json
npm test       # 거래 바이트 대조와 채점 계산 검증
npm run dev    # http://localhost:5173
```

배포는 `public/` 폴더를 정적 사이트로 올리면 됩니다.

온체인 프로그램을 직접 배포하고 훈련을 기록하려면 다음 순서로 합니다.

```bash
# 1. GitHub Actions가 빌드한 signdrill.so를 program-latest 릴리스에서 내려받습니다.
# 2. devnet에 배포합니다.
node scripts/deploy-program.mjs build/signdrill.so
# 3. 예시 팀 훈련을 기록합니다.
node scripts/onchain.mjs run --example
# 4. 자동 제출된 결과를 모아 팀 단위로 기록합니다.
node scripts/collect.mjs
node scripts/onchain.mjs run submission/collected_codes.txt --label "훈련 이름" --threshold 2
```

## 폴더 구조

```
program/
  src/lib.rs            온체인 프로그램 (Rust)
public/
  index.html, style.css
  app.js                화면 (훈련, 결과, 팀 성적표, 제출 현황)
  score.js              채점과 결과 코드 (브라우저와 검증 스크립트가 함께 사용)
  scenarios.json        생성된 시나리오
  onchain.json          화면에 표시할 훈련 계정 목록
scripts/
  gen-scenarios.mjs     시나리오 거래 생성
  verify.mjs            거래 바이트와 채점 검증
  grind-lookalike.mjs   닮은 주소 쌍 탐색
  deploy-program.mjs    프로그램 devnet 배포
  collect.mjs           자동 제출된 결과 수집
  onchain.mjs           훈련 결과 온체인 기록·조회
  serve.mjs             로컬 정적 서버
submission/             발표자료·영상 제작 스크립트와 결과물
.github/workflows/      프로그램 빌드
```

## 기술 스택

| 영역 | 사용 기술 |
|---|---|
| 온체인 | Rust (네이티브 프로그램, Anchor 미사용), SBPF v3, PDA, commit–reveal |
| 거래 생성 | `@solana/web3.js` 1.98, `@solana/spl-token`, `@sqds/multisig` |
| 웹 | 정적 HTML·CSS·JavaScript (빌드 도구 없음), Vercel |
| 결과 수집 | Solana Memo 프로그램 |
| 빌드·배포 | GitHub Actions, Agave 4.4.2 |

## 범위와 한계

**하지 않는 것**

- 임의의 실제 거래를 붙여 넣어 검사하지 않습니다. 이 도구의 범위가 아닙니다.
- 실제 키로 서명하지 않고 지갑을 연결하지 않습니다. 응답 서명에는 브라우저가 만든 훈련용 키만 씁니다.
- 문제로 내는 거래를 네트워크에 보내지 않습니다. 메인넷에는 거래를 보내지 않습니다(Squads 금고 계정을 읽기만 합니다).

**한계**

- 서명자 키는 브라우저가 만든 훈련용 키입니다. 체인이 보증하는 범위는 그 키의 서명이 있어야 응답이 기록되고 한 키는 한 번만 낼 수 있다는 점, 정답표가 바뀌지 않았다는 점, 집계 계산까지입니다. 키 뒤의 사람이 누구인지는 보증하지 않습니다.
- 특정 지갑이나 멀티시그 서비스의 화면을 재현한 것은 아닙니다.
- 유형은 14개로 고정이고 유형마다 변형 문제가 3개입니다. 프로그램은 devnet에만 배포했습니다.

## 다음 단계

- 훈련용 키 대신 서명자의 실제 지갑 서명으로 응답 제출(누가 풀었는지까지 확인)
- 문제 생성기: 반복 훈련을 위해 매번 다른 거래를 출제
- 실제 운영 중인 멀티시그 팀과 시범 운영
- Squads 등 실제 서명 화면에 가까운 출제 방식

---

<div align="center">

팀 부기온앤온 · 부산 블록체인 해커톤 2026

AI 코딩 도구를 사용해 작성했습니다.

</div>
