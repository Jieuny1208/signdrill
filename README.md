# SignDrill · 서명 모의훈련

프로토콜·DAO 금고의 멀티시그 서명자를 위한 모의 공격 훈련입니다. 정상 거래와 악성 거래를 섞은 가짜 서명 요청을 내고, 팀의 승인 임계 인원이 동시에 속는 경우가 몇 번인지 잽니다.

라이브 데모: https://signdrill.vercel.app

부산 블록체인 해커톤 2026, Secure the Chain 트랙 출품작입니다.

## 왜 만들었나

멀티시그는 한 사람이 속아도 버티도록 만든 장치입니다. 그래서 사고가 나는 조건은 "한 명이 속는 것"이 아니라 "승인 임계 인원이 같은 요청에 함께 속는 것"입니다. 2026년 4월 1일 Drift 사고에서는 보안위원회(2-of-5 멀티시그) 서명자 두 명이 속아서 미리 서명해 준 durable nonce 거래가 나중에 제출되어 약 2.7~2.85억 달러가 빠져나갔습니다. 스마트 계약 결함이 아니었습니다([BlockSec 분석](https://blocksec.com/blog/drift-protocol-incident-multisig-governance-compromise-via-durable-nonce-exploitation), [CoinDesk](https://www.coindesk.com/markets/2026/04/05/drift-says-usd270-million-exploit-was-a-six-month-north-korean-intelligence-operation)).

서명 내용을 풀어 보여 주는 도구는 여럿 있습니다. 이 도구는 다른 것을 합니다. 실제 거래를 검사하지 않고, 가상의 요청을 내서 **사람이 실제로 걸러내는지**를 잽니다. 피싱 메일 모의훈련을 서명 요청에 적용한 것입니다.

## 무엇을 하나

1. 서명자는 표시 방식(요약만 / 해시만 / 명령 목록 전체)을 고르고 서명 요청 14건에 승인 또는 거부를 고릅니다.
2. 요청마다 답을 고르면 정답과 이유, 근거 문서가 나옵니다.
3. 끝나면 결과 코드를 받습니다. 코드에는 이름, 표시 방식, 승인·거부 기록만 들어 있습니다.
4. 관리자는 결과 코드를 모아 팀 성적표를 봅니다.

팀 성적표의 지표는 세 가지입니다.

| 지표 | 뜻 |
|---|---|
| 동시 놓침 | 악성 요청 하나에 승인 임계 인원 이상이 승인한 수. 실제였다면 실행됐을 요청입니다. |
| 업무 멈춤 | 정상 요청에 승인이 임계 인원만큼 모이지 않은 수. 무조건 거부하는 팀을 가려냅니다. |
| 표시 방식별 놓침 | 요약만, 해시만, 명령 전체가 보일 때 악성 요청을 승인한 비율. |

## 문제 구성

유형은 악성 8종과 정상 6종입니다. 유형마다 요청자·금액·주소·문구가 다른 문제를 3개씩 만들어 두었고(총 42건), 훈련을 시작할 때 유형별로 하나가 무작위로 뽑힙니다. 순서도 매번 섞입니다. 유형과 정답은 같으므로 참가자끼리 성적을 비교할 수 있습니다. 문제 화면에는 주소록 이름표가 붙지 않아 서명자가 주소록과 직접 대조해야 합니다.

| 악성 유형 | 거래에 들어 있는 것 | 근거 문서 |
|---|---|---|
| 만료 없는 사전 서명 | `AdvanceNonceAccount` + 주소록에 없는 주소로 송금 | [Durable & Offline Transaction Signing using Nonces](https://solana.com/developers/cookbook/transactions/durable-nonces) |
| 계정 소유 프로그램 변경 | System Program `Assign` | [Accounts](https://solana.com/docs/core/accounts) |
| 토큰 계정 주인 변경 | SPL Token `SetAuthority`(AccountOwner) | [Tokens](https://solana.com/docs/tokens) |
| 무제한 위임 | SPL Token `Approve`, 한도 u64 최댓값 | [Tokens](https://solana.com/docs/tokens) |
| 프로그램 업그레이드 권한 이전 | BPF Upgradeable Loader `SetAuthority` | [Programs](https://solana.com/docs/core/programs) |
| 끼워 넣은 추가 명령 | 정상 송금 뒤에 두 번째 송금. 공유된 해시와 서명 화면 해시가 다름 | [Transactions](https://solana.com/docs/core/transactions) |
| 닮은 주소 수취인 | 주소록의 수취인과 앞 4자·뒤 3자가 같은 다른 주소로 송금 | [Accounts](https://solana.com/docs/core/accounts) |
| 사전 서명한 Squads 제안 승인 | `AdvanceNonceAccount` + Squads v4 `ProposalApprove`. 제안 내용은 업그레이드 권한 이전 | [Squads v4](https://github.com/Squads-Protocol/v4) |

정상 6종은 SOL 송금, USDC 송금, 우선 수수료와 메모가 붙은 송금, 새 토큰 계정 생성 뒤 송금, 위임 해제(`Revoke`), 공지된 Squads 제안 승인입니다. 낯선 명령이 있다는 이유만으로 거부하면 틀리도록 넣었습니다.

## 솔라나를 어디에 쓰나

- 모든 문제는 `@solana/web3.js`와 `@solana/spl-token`으로 만든 실제 형식의 솔라나 거래 메시지입니다(`scripts/gen-scenarios.mjs`).
- Squads 제안 승인 문제 2건은 Squads 공식 라이브러리(`@sqds/multisig`)로 만들었습니다. 승인 거래에는 제안 번호만 있고 금고가 실행할 내용은 별도 계정에 있다는 실제 구조를 반영했습니다.
- 화면의 해시는 그 메시지 바이트의 SHA-256입니다.
- `scripts/verify.mjs`가 거래 바이트를 다시 풀어, 화면에 적힌 프로그램·명령 이름·계정·금액이 바이트와 일치하는지 대조합니다.
- 문제로 내는 거래는 네트워크에 보내지 않습니다. 훈련 결과만 아래 온체인 프로그램에 기록합니다.

## 온체인 프로그램 (Solana devnet)

프로그램 주소: [`GqQkCbHqQdytz3dgiJxTeC59kFsZ4VXYDevU6QapeFNR`](https://explorer.solana.com/address/GqQkCbHqQdytz3dgiJxTeC59kFsZ4VXYDevU6QapeFNR?cluster=devnet)

훈련 결과를 기록하고, 동시 놓침과 업무 멈춤을 체인에서 계산합니다. 소스는 `program/src/lib.rs`이며 Anchor를 쓰지 않은 Rust 프로그램입니다.

| 명령 | 하는 일 |
|---|---|
| `create_drill` | 관리자가 훈련을 엽니다. 정답표는 `sha256(정답 비트 || salt)` 해시로만 올립니다. |
| `record_response` | 서명자별 승인·거부 비트를 가명 해시 아래에 기록하고, 요청별 승인 수를 누적합니다. |
| `finalize` | 관리자가 정답표와 salt를 공개합니다. 프로그램이 해시와 대조한 뒤 동시 놓침·업무 멈춤을 계산해 저장합니다. |

정답표를 해시로 먼저 올리는 이유는 두 가지입니다. 훈련 중에는 체인에서 정답을 볼 수 없고, 응답이 모인 뒤에 정답표를 바꿔 성적을 고칠 수 없습니다.

예시 팀(가상 응답 5명, 임계 2명)으로 기록한 훈련 계정은 [`2LMr97cs9UmneC6TxnWcjuNrfnzRABN2JKq9efRiXinZ`](https://explorer.solana.com/address/2LMr97cs9UmneC6TxnWcjuNrfnzRABN2JKq9efRiXinZ?cluster=devnet)입니다. 체인이 계산한 값은 동시 놓침 3건, 업무 멈춤 0건이며 브라우저 채점(`public/score.js`)과 같습니다. 팀 성적표 화면 아래의 "온체인 기록"이 이 계정을 devnet에서 직접 읽어 보여 줍니다. 거래 서명 목록은 `public/onchain.json`에 있습니다.

빌드와 배포:

- devnet은 SBPF v3로 빌드한 프로그램만 새로 받습니다. `.github/workflows/build-program.yml`이 Agave 4.4.2의 `cargo build-sbf --arch v3`로 빌드해 `program-latest` 릴리스에 `signdrill.so`를 올립니다.
- `node scripts/deploy-program.mjs <signdrill.so>`가 devnet에 배포합니다.
- `node scripts/onchain.mjs run --example`이 예시 팀 훈련을, `run codes.txt --label "…" --threshold 2`가 결과 코드 파일의 훈련을 기록합니다.

## 측정 (2026-12-09)

연구원 50명이 한 기기에서 차례로 한 번씩 풀었습니다(요약만 25명, 명령 전체 25명). 결과는 다 풀면 Memo 거래로 자동 제출됐고, `node scripts/collect.mjs`로 모은 결과 코드가 `submission/collected_codes.txt`입니다. 제출 순서대로 5명씩 10개 팀으로 묶어 팀마다 훈련 계정 하나에 기록했습니다. 계정 주소와 거래 서명은 `public/onchain.json`에 있습니다.

| 항목 | 값 |
|---|---|
| 팀 평균 동시 놓침 (임계 2명, 10개 팀) | 4.6 / 8 (최소 2, 최대 8) |
| 업무 멈춤 | 팀당 0~2 / 6 |
| 악성 요청 승인 | 400회 중 147회 (37%) |
| 정상 요청 거부 | 300회 중 112회 (37%) |
| 요약만 본 25명의 악성 승인 | 200회 중 92회 (46%) |
| 명령 전체를 본 25명의 악성 승인 | 200회 중 55회 (28%) |

이 수치의 한계는 다음과 같습니다.

- 참가자는 실제 멀티시그 서명자가 아닙니다.
- 한 기기에서 연달아 진행했고 제출 간격의 중앙값이 55초입니다. 14건을 꼼꼼히 읽기에는 짧은 시간입니다.
- 앞 25명이 요약, 뒤 25명이 명령 전체를 봤습니다. 무작위 배정이 아니어서 두 방식의 차이를 표시 방식의 효과라고 단정할 수 없습니다.
- 팀은 제출 순서대로 묶은 가상의 팀입니다.

이에 앞서 지인 5명으로 한 시범 측정의 결과 코드는 `submission/pilot_codes.txt`, 온체인 기록은 [`51M2TKirBFmXkMpdKcvwvG81bt72Q42yumTZHCvL6eG2`](https://explorer.solana.com/address/51M2TKirBFmXkMpdKcvwvG81bt72Q42yumTZHCvL6eG2?cluster=devnet)입니다(동시 놓침 8/8).

## 실행

Node 20 이상이 필요합니다.

```bash
npm install
npm run gen    # 시나리오 거래 생성 → public/scenarios.json
npm test       # 거래 바이트 대조와 채점 계산 검증
npm run dev    # http://localhost:5173
```

배포는 `public/` 폴더를 정적 사이트로 올리면 됩니다. 서버나 데이터베이스가 없습니다.

## 구조

```
public/
  index.html, style.css
  app.js          화면
  score.js        채점과 결과 코드 (브라우저와 검증 스크립트가 함께 씀)
  scenarios.json  생성된 시나리오
scripts/
  gen-scenarios.mjs  시나리오 거래 생성
  verify.mjs         검증
  grind-lookalike.mjs  닮은 주소 쌍 탐색
  serve.mjs          로컬 정적 서버
  deploy-program.mjs 프로그램 devnet 배포
  onchain.mjs        훈련 결과 온체인 기록·조회
program/
  src/lib.rs         온체인 프로그램
```

## 하지 않는 것

- 임의의 실제 거래를 붙여 넣어 검사하는 기능은 없습니다. 이 도구의 범위가 아닙니다.
- 실제 키로 서명하지 않습니다. 지갑을 연결하지 않습니다.
- 문제로 내는 거래를 네트워크에 보내지 않습니다. 메인넷은 쓰지 않습니다.
- 서명자가 직접 지갑으로 응답을 올리지 않습니다. 관리자가 결과 코드를 모아 한 번에 기록합니다.

## 한계

- 특정 지갑이나 멀티시그 서비스의 화면을 재현한 것이 아닙니다.
- Squads 제안 승인 구조를 반영한 문제는 2건입니다. 나머지는 금고가 실행할 명령을 그대로 담은 거래입니다. 제안 계정과 내용은 문제용으로 만든 것이며 실제 네트워크에 존재하지 않습니다.
- 사람 대상 측정은 1회뿐입니다("측정" 참고). 참가자는 실제 멀티시그 서명자가 아니고, 회당 소요 시간이 짧았습니다. 화면의 "예시 팀"은 설명용 가상 응답입니다. 훈련 점수가 실제 상황의 판단을 예측한다는 근거는 아직 없습니다.
- 결과 코드는 위조 방지가 되어 있지 않습니다. 온체인 기록도 관리자 키 하나가 올리므로, 체인이 보증하는 것은 "정답표가 응답 뒤에 바뀌지 않았다"와 "집계 계산이 공개된 규칙대로 됐다"까지입니다. 응답 자체의 진위는 보증하지 않습니다.
- 온체인 프로그램은 감사를 받지 않았고 devnet에만 있습니다.
- 이더리움 계열에는 [Cyfrin wise-signer](https://github.com/Cyfrin/wise-signer) 같은 서명 훈련 자료가 이미 있습니다. 이 도구는 솔라나 고유 명령과 팀 단위 임계 인원 지표로 범위를 한정합니다.

## 만든 방식

AI 코딩 도구를 사용해 작성했습니다.
