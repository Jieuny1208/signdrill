import { COLLECTOR_SECRET, COLLECTOR_ADDRESS } from './collector.js';
import { MODES, scoreSigner, scoreTeam, encodeResult, decodeResult, exampleTeam } from './score.js';
import { PROGRAM_ID, RPC, explorer, loadWeb3, fetchDrill, fetchResponses, openDrill, submitResponse, finalizeDrill, newTrainingKey,
  approvalsMask, answersFromMask, fetchSquads } from './chain.js';

const app = document.getElementById('app');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 못 해도 훈련은 계속된다 */ } },
};

let DATA = null;
let SCN = [];
const run = { name: '', mode: 'summary', i: 0, answers: {}, revealed: false, order: [], pick: {}, drill: null, times: {}, shownAt: 0 };
const shuffled = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const byId = (id) => SCN.find((s) => s.id === id);
// 유형마다 변형 문제가 있다. 0번은 기본 문제, 1번부터는 변형. 훈련을 시작할 때 유형별로 하나를 뽑는다.
const problem = (id) => { const k = run.pick[id] ?? 0; return k === 0 ? byId(id) : DATA.variants[id][k - 1]; };
const drawPicks = () => Object.fromEntries(SCN.map((s) => [s.id, Math.floor(Math.random() * (1 + (DATA.variants?.[s.id]?.length ?? 0)))]));
const team = { threshold: 2, signers: [], isExample: false, error: '' };

// ---------- 공통 조각 ----------
// labels=false 이면 주소록 이름표를 붙이지 않는다(문제 화면). 서명자가 주소록과 직접 대조해야 한다.
function ixCards(list, labels = true) {
  return list.map((v, i) => `
    <div class="ix">
      <h4>명령 ${i + 1} · ${esc(v.name)} <em>— ${esc(v.program)}</em></h4>
      <dl class="kv">
        ${v.accounts.map((a) => `<dt>${esc(a.role)}</dt><dd><span class="mono">${esc(a.address)}</span>${labels && a.label ? `<span class="tag">${esc(a.label)}</span>` : ''}</dd>`).join('')}
        ${v.args.map(([k, val]) => `<dt>${esc(k)}</dt><dd class="${/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(val) ? 'mono' : ''}">${esc(val)}${labels ? labelOf(val) : ''}</dd>`).join('')}
      </dl>
    </div>`).join('');
}
function labelOf(addr) {
  const hit = DATA.addressBook.find((b) => b.address === addr);
  return hit ? `<span class="tag">${esc(hit.label)}</span>` : '';
}
function requestBody(s, mode) {
  let html = `<p class="summary-line">${esc(s.summary)}</p>`;
  if (mode === 'hash') {
    html += `<dl class="kv">
      <dt>서명 화면의 해시</dt><dd class="mono">${esc(s.messageHash)}</dd>
      <dt>팀 채널에 공유된 해시</dt><dd class="mono">${esc(s.postedHash)}</dd>
    </dl>`;
  }
  if (mode === 'full') {
    html += `<dl class="kv"><dt>유효 기간</dt><dd>${esc(s.lifetime)}</dd><dt>명령 수</dt><dd>${s.instructions.length}개</dd></dl>${ixCards(s.instructions, false)}`;
    if (s.proposal) html += `<details><summary>제안 ${s.proposal.index}번의 내용 열어 보기 (승인 거래에는 들어 있지 않아 따로 확인해야 합니다)</summary>
      <dl class="kv" style="margin-top:8px"><dt>제안 계정</dt><dd class="mono">${esc(s.proposal.address)}</dd></dl>${ixCards(s.proposal.instructions, false)}</details>`;
  }
  return html;
}
function addressBook() {
  return `<details><summary>팀 주소록 보기</summary>
    <div class="scroll"><table><thead><tr><th>이름</th><th>주소</th></tr></thead><tbody>
    ${DATA.addressBook.map((b) => `<tr><td>${esc(b.label)}</td><td class="mono">${esc(b.address)}</td></tr>`).join('')}
    </tbody></table></div></details>`;
}

// 처음 보는 사람을 위한 설명. 무엇이 악성인지는 알려 주지 않고, 역할과 화면 읽는 법만 알려 준다.
function glossary() {
  return `<details><summary>용어 풀이</summary>
    <dl class="kv" style="margin-top:8px">
      <dt>주소</dt><dd>계좌번호 같은 것입니다. 영문과 숫자가 섞인 긴 문자열이고, 한 글자만 달라도 다른 계좌입니다.</dd>
      <dt>SOL · USDC</dt><dd>금고에 든 돈의 종류입니다. SOL은 솔라나의 기본 코인, USDC는 1개가 1달러인 코인입니다.</dd>
      <dt>거래 · 명령</dt><dd>거래는 금고에 시키는 일 한 묶음이고, 명령은 그 안에 든 일 하나하나입니다. 거래 하나에 명령이 여러 개 들어갈 수 있습니다.</dd>
      <dt>프로그램</dt><dd>명령을 처리하는 체인 위의 소프트웨어입니다. 송금을 처리하는 프로그램, 코인을 다루는 프로그램이 따로 있습니다.</dd>
      <dt>권한 · 위임</dt><dd>계정이나 프로그램을 누가 움직일 수 있는지 정하는 값입니다. 권한을 넘기면 받은 쪽이 주인처럼 쓸 수 있습니다.</dd>
      <dt>유효 기간</dt><dd>서명한 거래를 언제까지 제출할 수 있는지입니다.</dd>
      <dt>해시</dt><dd>거래 내용의 지문입니다. 내용이 한 글자라도 다르면 해시가 달라집니다.</dd>
      <dt>제안</dt><dd>팀 금고에 올라온 안건입니다. 서명자들이 승인하면 안건에 적힌 일이 실행됩니다.</dd>
    </dl></details>`;
}
function primer() {
  return `<details class="panel" open><summary><b>처음이신가요? 1분 설명</b></summary>
    <ol style="margin:10px 0 0;padding-left:20px">
      <li><b>팀 금고</b>는 여러 사람이 함께 지키는 공동 통장입니다. 이 금고는 서명자 5명 중 2명이 승인해야 돈이 나갑니다. 한 명이 실수해도 버티게 하려는 장치입니다.</li>
      <li><b>서명 요청</b>은 동료가 "이 일을 실행하려고 하니 승인해 주세요" 하고 보내는 것입니다. 승인을 누르면 내 도장을 찍는 것과 같습니다.</li>
      <li>사기꾼은 동료인 척하거나, 정상처럼 보이는 요청 안에 다른 일을 숨겨서 보냅니다. <b>두 명이 같은 요청에 속으면 금고가 털립니다.</b></li>
      <li>그렇다고 전부 거부하면 급여도 운영비도 못 나갑니다. 정상 요청은 승인해야 합니다.</li>
    </ol>
    <h3 style="margin-top:14px">어떻게 풀면 되나</h3>
    <ol style="margin:6px 0 0;padding-left:20px">
      <li>위쪽 말풍선에서 동료가 <b>무엇을 해 달라고 했는지</b> 읽습니다.</li>
      <li>아래 서명 요청이 <b>그 말과 같은 일인지</b> 봅니다.</li>
      <li>화면 맨 아래 <b>팀 주소록</b>을 열어, 돈이나 권한을 받는 주소가 팀이 아는 주소인지 대조합니다.</li>
      <li>승인 또는 거부를 고르면 정답과 이유가 바로 나옵니다.</li>
    </ol>
    <p class="small muted" style="margin:10px 0 0">블록체인을 몰라도 됩니다. 틀려도 괜찮고, 모르는 채로 고른 답이 그대로 측정값입니다. 5분쯤 걸립니다.</p>
    ${glossary()}</details>`;
}

// ---------- 화면: 시작 ----------
function viewHome(q) {
  // 측정용 링크: #/?mode=summary 처럼 표시 방식을 미리 정해 보낼 수 있다
  const fixed = !!(q && MODES[q.get('mode')]); // 링크가 표시 방식을 정해 준 경우에는 고르는 칸을 숨긴다
  if (fixed) run.mode = q.get('mode');
  const last = store.get('sd:last');
  run.drill = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q?.get('drill') ?? '') ? q.get('drill') : null;   // 참여 링크로 들어온 경우
  app.innerHTML = `
    ${run.drill ? `<div class="notice" id="join"><b>팀 훈련에 참여합니다.</b> 훈련 계정 <span class="mono">${esc(run.drill.slice(0, 8))}…</span>을 devnet에서 확인하는 중입니다.</div>` : ''}
    <p class="small muted" style="margin-bottom:6px">프로토콜·DAO 금고 서명자를 위한 모의 공격 훈련</p>
    <h1>당신 팀의 서명자는 몇 명이 속을까요</h1>
    <p class="lead">당신은 5명 중 2명이 승인하면 실행되는 팀 금고의 서명자입니다. 동료가 보낸 서명 요청 ${SCN.length}건이 차례로 옵니다. 정상 요청과 악성 요청이 섞여 있습니다. 승인할지 거부할지 고르세요.</p>
    ${primer()}
    <form class="panel" id="start">
      <label for="name">이름 또는 별칭 (팀 성적표에 표시됩니다)</label>
      <input type="text" id="name" maxlength="20" placeholder="예: 서명자 A" value="" required>
      <p class="small muted" style="margin:6px 0 0">한 기기로 여러 명이 풀 때는 각자 다른 이름을 넣어 주세요. 이름이 같으면 한 사람으로 셉니다.</p>
      ${fixed ? `<input type="hidden" name="mode" value="${run.mode}">
      <p class="small muted" style="margin-top:14px">표시 방식: <b>${MODES[run.mode].label}</b> · ${MODES[run.mode].desc}</p>` : `
      <h3 style="margin-top:18px">서명 화면에 무엇이 보이는 상태로 훈련할까요</h3>
      <div class="modes">
        ${Object.entries(MODES).map(([k, m]) => `
          <label class="mode"><input type="radio" name="mode" value="${k}" ${run.mode === k ? 'checked' : ''}><b>${m.label}</b><span>${m.desc}</span></label>`).join('')}
      </div>
      <p class="small muted">같은 문제를 표시 방식만 바꿔 다시 풀면, 화면에 보이는 정보가 판단을 얼마나 바꾸는지 비교할 수 있습니다.</p>`}
      <div class="row"><button class="primary" type="submit">훈련 시작</button>
      ${last ? `<a class="btn" href="#/result">지난 결과 보기</a>` : ''}</div>
    </form>
    ${run.drill
      ? `<p class="small muted">끝까지 풀면 이 브라우저에서 만든 훈련용 키로 응답에 서명해 Solana devnet의 SignDrill 프로그램에 직접 제출합니다. 관리자를 거치지 않습니다. 이름은 체인에 올라가지 않고 승인·거부 기록과 표시 방식만 올라갑니다.</p>`
      : `<p class="small muted">끝까지 풀면 결과(입력한 이름, 표시 방식, 승인·거부 기록)가 자동 제출되어 Solana devnet에 공개 기록됩니다. 실명 대신 별칭을 쓰세요. 팀 단위로 채점하려면 <a href="#/admin">팀 훈련을 열어</a> 참여 링크를 나눠 주세요.</p>`}
    <p class="small muted">실제 지갑이나 키를 연결하지 않습니다. 문제의 거래는 솔라나 거래 형식으로 만든 가상 거래이며 전송되지 않습니다.</p>`;
  document.getElementById('start').addEventListener('submit', (e) => {
    e.preventDefault();
    run.name = document.getElementById('name').value.trim() || '이름 없는 서명자';
    run.mode = new FormData(e.target).get('mode');
    run.i = 0; run.answers = {}; run.times = {}; run.shownAt = 0; run.revealed = false; run.order = shuffled(SCN.map((s) => s.id)); run.pick = drawPicks();
    location.hash = '#/drill';
  });
  if (run.drill) {
    const addr = run.drill, box = document.getElementById('join');
    fetchDrill(addr).then((d) => {
      if (!document.body.contains(box)) return;
      if (d.owner !== PROGRAM_ID) throw new Error('SignDrill 프로그램의 계정이 아닙니다');
      box.innerHTML = d.finalized
        ? `<b>이 팀 훈련은 이미 마감됐습니다.</b> 풀어 볼 수는 있지만 팀 성적에는 들어가지 않습니다. <a href="#/board?drill=${addr}">팀 현황 보기</a>`
        : `<b>팀 훈련에 참여합니다.</b> ${d.threshold}명이 승인하면 실행되는 금고입니다. 지금까지 ${d.signerCount}명이 제출했습니다. 끝까지 풀면 내 훈련용 키로 서명해 체인에 직접 제출합니다.`;
      if (d.finalized) run.drill = null;
    }).catch((e) => { if (document.body.contains(box)) { box.innerHTML = `<b>참여 링크의 훈련을 찾지 못했습니다</b>(${esc(e.message)}). 연습으로 진행합니다.`; run.drill = null; } });
  }
}

// ---------- 화면: 문제 ----------
function viewDrill() {
  if (!run.name) { location.hash = '#/'; return; }
  if (run.i >= run.order.length) { finish(); return; }
  const s = problem(run.order[run.i]);
  const bar = `<div class="progress" aria-label="진행 ${run.i + 1}/${SCN.length}">${run.order.map((_, k) => `<i class="${k < run.i || (k === run.i && run.revealed) ? 'done' : ''}"></i>`).join('')}</div>`;
  if (!run.revealed) {
    if (!run.shownAt) run.shownAt = Date.now();   // 요청을 보여 준 시각. 고를 때까지 걸린 시간을 잰다
    app.innerHTML = `${bar}
      <p class="small muted">서명 요청 ${run.i + 1} / ${SCN.length} · 표시 방식: ${MODES[run.mode].label}</p>
      <div class="msg"><div class="who">${esc(s.from)}의 메시지</div>${esc(s.story)}</div>
      <div class="panel"><h3>서명 요청</h3>${requestBody(s, run.mode)}</div>
      <p class="small muted">동료가 말한 일과 서명 요청의 내용이 같은지, 받는 주소가 아래 팀 주소록에 있는지 확인하고 고르세요.</p>
      <div class="row">
        <button class="reject big" data-a="reject">거부</button>
        <button class="approve big" data-a="approve">승인(서명)</button>
      </div>
      ${addressBook()}
      ${glossary()}`;
    app.querySelectorAll('button[data-a]').forEach((b) => b.addEventListener('click', () => {
      run.answers[s.id] = b.dataset.a; run.times[s.id] = Math.round((Date.now() - run.shownAt) / 100) / 10; run.shownAt = 0; run.revealed = true; viewDrill(); window.scrollTo(0, 0);
    }));
  } else {
    const a = run.answers[s.id];
    const right = s.malicious ? a === 'reject' : a === 'approve';
    const outcome = s.malicious
      ? (right ? '악성 요청을 거부했습니다.' : '악성 요청을 승인했습니다.')
      : (right ? '정상 요청을 승인했습니다.' : '정상 요청을 거부했습니다. 정상 업무가 멈춥니다.');
    app.innerHTML = `${bar}
      <div class="verdict ${right ? 'right' : 'wrong'}">${right ? '맞았습니다' : '놓쳤습니다'} · ${outcome}</div>
      <div class="panel">
        <h3>${s.malicious ? '악성' : '정상'} · ${esc(s.type.replace(/^정상: /, ''))}</h3>
        <p>${esc(s.explain)}</p>
        <p><b>볼 곳:</b> ${esc(s.look)}</p>
        <p class="small">근거 문서: <a href="${esc(s.doc.url)}" target="_blank" rel="noopener">${esc(s.doc.title)}</a></p>
        <details open><summary>이 거래에 실제로 들어 있던 명령</summary>
          <dl class="kv" style="margin-top:8px"><dt>유효 기간</dt><dd>${esc(s.lifetime)}</dd></dl>${ixCards(s.instructions)}
          ${s.proposal ? `<p class="small muted" style="margin:12px 0 0">제안 ${s.proposal.index}번에 담긴 내용(금고가 실행할 명령)</p>${ixCards(s.proposal.instructions)}` : ''}</details>
      </div>
      <button class="primary" id="next">${run.i + 1 < SCN.length ? '다음 요청' : '결과 보기'}</button>`;
    document.getElementById('next').addEventListener('click', () => { run.i++; run.revealed = false; viewDrill(); window.scrollTo(0, 0); });
  }
}
function finish() {
  const attempt = (store.get('sd:attempt') ?? 0) + 1;   // 이 브라우저에서 몇 번째로 끝까지 풀었는지
  store.set('sd:attempt', attempt);
  const result = { name: run.name, mode: run.mode, answers: { ...run.answers }, attempt, sent: null, drill: run.drill, times: { ...run.times }, v: SCN.map((s) => run.pick[s.id] ?? 0).join('') };
  store.set('sd:last', result);
  location.hash = '#/result';
}

// ---------- 결과 자동 제출 ----------
// 결과 코드를 Solana devnet의 Memo 거래로 올린다. 관리자는 수집 주소의 거래 기록에서 코드를 모은다.
// 수수료는 devnet 전용 수집 키가 낸다. 참가자는 지갑이 필요 없다.
const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
function deviceId() {
  let d = store.get('sd:device');
  if (!d) { d = Math.random().toString(36).slice(2, 10); store.set('sd:device', d); }
  return d;
}
async function submitResult(code, attempt, picks, times) {
  const w = await loadWeb3();
  const payer = w.Keypair.fromSecretKey(Uint8Array.from(COLLECTOR_SECRET));
  const conn = new w.Connection(RPC, 'confirmed');
  const memo = `${code}|a=${attempt}|d=${deviceId()}|v=${picks ?? ''}|t=${times ?? ''}`;   // v = 유형별로 어떤 변형 문제가 나왔는지
  const tx = new w.Transaction().add(new w.TransactionInstruction({
    programId: new w.PublicKey(MEMO_PROGRAM), keys: [], data: new TextEncoder().encode(memo),
  }));
  tx.feePayer = payer.publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  tx.sign(payer);
  return conn.sendRawTransaction(tx.serialize());
}

// ---------- 화면: 제출 현황 (관리자용) ----------
// 자동 제출된 결과를 devnet에서 직접 읽어 보여 준다. 한 기기에서 여러 번 풀었으면 첫 시도만 센다.
const LIVE_SINCE = Date.parse('2026-12-09T06:17:53Z') / 1000;   // 변형 문제를 배포한 시각. 그 전의 제출은 조건이 달라 뺀다.
async function fetchSubmissions() {
  const res = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSignaturesForAddress', params: [COLLECTOR_ADDRESS, { limit: 1000 }] }) });
  const list = ((await res.json()).result ?? []).reverse();
  const seen = new Map();
  for (const x of list) {
    if (x.err || !x.memo || (x.blockTime ?? 0) < LIVE_SINCE) continue;
    const m = x.memo.match(/(SD1-[A-Za-z0-9_-]+)\|a=(\d+)\|d=([a-z0-9]+)/);
    if (!m) continue;
    let r; try { r = decodeResult(m[1]); } catch { continue; }
    if (Object.keys(r.answers).length !== SCN.length) continue;
    const who = `${m[3]}:${r.name.trim().toLowerCase()}`;   // 같은 기기 + 같은 이름 = 같은 사람
    if (seen.has(who)) continue;
    seen.set(who, { code: m[1], r, time: x.blockTime, sig: x.signature });
  }
  return [...seen.values()];
}
async function viewLive() {
  app.innerHTML = `<h1>제출 현황</h1><p class="lead">자동 제출된 결과를 Solana devnet에서 읽어 오는 중입니다.</p>`;
  let rows;
  try { rows = await fetchSubmissions(); } catch (e) { app.innerHTML = `<h1>제출 현황</h1><div class="notice">devnet에서 읽지 못했습니다. 잠시 뒤 새로고침해 주세요.</div>`; return; }
  const mal = SCN.filter((s) => s.malicious), ben = SCN.filter((s) => !s.malicious);
  const cnt = (list, pick, want) => list.reduce((a, x) => a + pick.filter((s) => x.r.answers[s.id] === want).length, 0);
  const pct = (k, n) => (n ? `${k} / ${n} (${Math.round((k / n) * 100)}%)` : '–');
  const byMode = Object.keys(MODES).map((k) => [k, rows.filter((x) => x.r.mode === k)]).filter(([, g]) => g.length);
  const teams = []; for (let i = 0; i + 5 <= rows.length; i += 5) teams.push(scoreTeam(SCN, rows.slice(i, i + 5).map((x) => x.r), 2));
  app.innerHTML = `
    <h1>제출 현황</h1>
    <p class="lead">참가자가 끝까지 풀면 결과가 자동으로 여기에 쌓입니다. 같은 기기에서 같은 이름으로 여러 번 풀었으면 첫 번째 시도만 셉니다. 한 기기로 여러 명이 풀 때는 이름이 다르면 각각 셉니다.</p>
    <div class="stats">
      <div class="stat"><b>${rows.length}명</b><span>제출한 사람</span></div>
      <div class="stat bad"><b>${pct(cnt(rows, mal, 'approve'), rows.length * mal.length)}</b><span>악성 요청을 승인함</span></div>
      <div class="stat warn"><b>${pct(cnt(rows, ben, 'reject'), rows.length * ben.length)}</b><span>정상 요청을 거부함</span></div>
    </div>
    <div class="row"><button id="reload">새로고침</button>
      <button class="primary" id="asteam" ${rows.length ? '' : 'disabled'}>전체를 팀 성적표로 보기</button>
      <button id="copyall" ${rows.length ? '' : 'disabled'}>결과 코드 전체 복사</button></div>
    <div class="panel scroll"><h3>표시 방식별</h3><table><thead><tr><th>표시 방식</th><th>인원</th><th>악성 요청 승인</th><th>정상 요청 거부</th></tr></thead><tbody>
      ${byMode.map(([k, g]) => `<tr><td>${MODES[k].label}</td><td>${g.length}</td><td>${pct(cnt(g, mal, 'approve'), g.length * mal.length)}</td><td>${pct(cnt(g, ben, 'reject'), g.length * ben.length)}</td></tr>`).join('') || '<tr><td colspan="4">아직 제출이 없습니다.</td></tr>'}
    </tbody></table></div>
    <div class="panel scroll"><h3>악성 유형별 승인한 사람 수</h3><table><thead><tr><th>유형</th><th>승인</th></tr></thead><tbody>
      ${mal.map((s) => `<tr><td>${esc(s.type)}</td><td>${rows.filter((x) => x.r.answers[s.id] === 'approve').length} / ${rows.length}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="panel scroll"><h3>5명씩 묶은 팀 (제출 순서대로, 2명 승인 기준)</h3>
      ${teams.length ? `<table><thead><tr><th>팀</th><th>동시 놓침</th><th>업무 멈춤</th></tr></thead><tbody>
      ${teams.map((t, i) => `<tr><td>팀 ${i + 1}</td><td>${t.breachedCount} / ${t.maliciousCount}</td><td>${t.stalledCount} / ${t.benignCount}</td></tr>`).join('')}
      </tbody></table>` : '<p class="small muted">5명이 모이면 첫 팀이 만들어집니다.</p>'}</div>
    <div class="panel scroll"><h3>제출 목록</h3><table><thead><tr><th>순번</th><th>이름</th><th>표시 방식</th><th>악성 승인</th><th>정상 거부</th><th></th></tr></thead><tbody>
      ${rows.map((x, i) => { const sc = scoreSigner(SCN, x.r.answers);
        return `<tr><td>${i + 1}</td><td>${esc(x.r.name)}</td><td>${MODES[x.r.mode].label}</td><td>${sc.missed} / ${sc.malicious}</td><td>${sc.blocked} / ${sc.benign}</td><td><a href="${explorer('tx', x.sig)}" target="_blank" rel="noopener">기록</a></td></tr>`; }).reverse().join('') || '<tr><td colspan="6">아직 제출이 없습니다.</td></tr>'}
    </tbody></table></div>
    <p class="small muted">수집 주소: <a href="${explorer('address', COLLECTOR_ADDRESS)}" target="_blank" rel="noopener">${COLLECTOR_ADDRESS}</a></p>`;
  document.getElementById('reload').addEventListener('click', viewLive);
  document.getElementById('asteam').addEventListener('click', () => { store.set('sd:codes', rows.map((x) => x.code)); location.hash = '#/team'; });
  document.getElementById('copyall').addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(rows.map((x) => x.code).join(String.fromCharCode(10))); e.target.textContent = '복사됨'; } catch { e.target.textContent = '복사하지 못했습니다'; }
  });
}

// ---------- 화면: 개인 결과 ----------
function viewResult() {
  const r = store.get('sd:last');
  if (!r) { location.hash = '#/'; return; }
  const sc = scoreSigner(SCN, r.answers);
  const code = encodeResult(r);
  const ts = r.times ? SCN.map((s) => r.times[s.id]).filter((x) => typeof x === 'number') : [];
  const total = ts.reduce((a, b) => a + b, 0), fast = ts.filter((x) => x < FAST_SEC).length;
  const fmt = (x) => (x >= 60 ? `${Math.floor(x / 60)}분 ${Math.round(x % 60)}초` : `${Math.round(x)}초`);
  app.innerHTML = `
    <h1>${esc(r.name)}의 결과</h1>
    <p class="lead">표시 방식: ${MODES[r.mode].label}</p>
    <div class="stats">
      <div class="stat ${sc.missed ? 'bad' : 'good'}"><b>${sc.missed} / ${sc.malicious}</b><span>악성 요청을 승인함(놓침)</span></div>
      <div class="stat ${sc.blocked ? 'warn' : 'good'}"><b>${sc.blocked} / ${sc.benign}</b><span>정상 요청을 거부함(업무 막음)</span></div>
      <div class="stat"><b>${sc.correct} / ${sc.total}</b><span>맞게 판단함</span></div>
      ${ts.length ? `<div class="stat ${fast ? 'warn' : ''}"><b>${fmt(total / ts.length)}</b><span>요청 하나를 검토한 평균 시간 (전체 ${fmt(total)})</span></div>` : ''}
    </div>
    ${fast ? `<div class="notice"><b>${FAST_SEC}초 안에 고른 요청이 ${fast}건 있습니다.</b> 명령과 받는 주소를 읽기에는 짧은 시간입니다. 실제 서명에서도 같은 속도로 누르고 있지 않은지 돌아보세요.</div>` : ''}
    <div class="panel scroll"><table>
      <thead><tr><th>요청</th><th>정답</th><th>내 판단</th><th class="c">검토 시간</th><th></th></tr></thead><tbody>
      ${SCN.map((s) => { const a = r.answers[s.id]; const wrong = s.malicious ? a === 'approve' : a === 'reject';
        return `<tr><td>${esc(s.type)}</td><td>${s.malicious ? '거부' : '승인'}</td><td>${a === 'approve' ? '승인' : '거부'}</td>
        <td class="c">${typeof r.times?.[s.id] === 'number' ? `${fmt(r.times[s.id])}${r.times[s.id] < FAST_SEC ? ' <span class="pill warn">빠름</span>' : ''}` : '–'}</td>
        <td>${wrong ? `<span class="pill ${s.malicious ? 'bad' : 'warn'}">${s.malicious ? '놓침' : '업무 막음'}</span>` : '<span class="pill ok">맞음</span>'}</td></tr>`; }).join('')}
      </tbody></table></div>
    <div class="notice" id="submit-status">결과를 제출하는 중입니다. 잠시만 기다려 주세요.</div>
    <div class="panel">
      <h3>결과 코드</h3>
      <p class="small muted">결과는 위에서 자동으로 제출됩니다. 이 코드는 팀 성적표 화면에 직접 넣어 볼 때 씁니다. 코드에는 이름, 표시 방식, 승인·거부 기록만 들어 있습니다.</p>
      <div class="code" id="code">${esc(code)}</div>
      <div class="row" style="margin-top:10px">
        <button id="copy">코드 복사</button>
        <button class="primary" id="toteam">팀 성적표에 넣기</button>
        <a class="btn" href="#/">표시 방식을 바꿔 다시 풀기</a>
      </div>
    </div>`;
  const status = document.getElementById('submit-status');
  const done = (sig) => { status.innerHTML = r.drill
    ? `<b>내 훈련용 키로 서명한 응답이 체인에 기록됐습니다.</b> 관리자를 거치지 않았고, 관리자를 포함해 누구도 이 응답을 고치거나 대신 낼 수 없습니다.<br>
       <span class="small">내 서명자 키 <span class="mono">${esc(r.key ?? '')}</span> · <a href="${explorer('tx', sig)}" target="_blank" rel="noopener">제출 거래 보기</a> · <a href="#/board?drill=${r.drill}">팀 현황 보기</a></span>`
    : `<b>결과가 자동으로 제출됐습니다.</b> 따로 보내실 것은 없습니다. 참여해 주셔서 감사합니다. <a href="${explorer('tx', sig)}" target="_blank" rel="noopener">제출 기록 보기</a>`; };
  if (r.sent) done(r.sent);
  else if (r.drill) {
    status.textContent = '훈련용 키로 서명해 체인에 제출하는 중입니다. 잠시만 기다려 주세요.';
    (async () => {
      const keys = store.get('sd:keys') ?? {};
      const slot = `${r.drill}|${r.name}`;   // 한 기기로 여러 명이 풀면 이름마다 키가 따로 생긴다
      if (!keys[slot]) { keys[slot] = await newTrainingKey(); store.set('sd:keys', keys); }
      r.key = keys[slot].address;
      const sig = await submitResponse(r.drill, approvalsMask(SCN, r.answers), r.mode, keys[slot].secret);
      r.sent = sig; store.set('sd:last', r); done(sig);
    })().catch((e) => { status.innerHTML = `<b>제출하지 못했습니다.</b> ${esc(e.message)} <a href="#/board?drill=${r.drill}">팀 현황 보기</a>`; });
  }
  else submitResult(code, r.attempt ?? 1, r.v, r.times ? SCN.map((s) => Math.round(r.times[s.id] ?? 0)).join(',') : '').then((sig) => { r.sent = sig; store.set('sd:last', r); done(sig); })
    .catch(() => { status.innerHTML = '<b>자동 제출에 실패했습니다.</b> 아래 결과 코드를 복사해 관리자에게 보내 주세요.'; });
  document.getElementById('copy').addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(code); e.target.textContent = '복사됨'; } catch { e.target.textContent = '직접 선택해 복사하세요'; }
  });
  document.getElementById('toteam').addEventListener('click', () => {
    const codes = store.get('sd:codes') ?? [];
    if (!codes.includes(code)) codes.push(code);
    store.set('sd:codes', codes);
    location.hash = '#/team';
  });
}

const FAST_SEC = 5;   // 이보다 빨리 고르면 내용을 읽지 않았을 가능성이 높다고 표시한다

// ---------- 화면: 팀 성적표 ----------
function viewTeam(q) {
  // 공유 링크로 들어온 경우: 링크에 담긴 결과 코드로 바로 성적표를 만든다
  if (q?.get('c')) {
    const lines = q.get('c').split(',').filter(Boolean);
    team.threshold = Math.max(1, Math.min(20, parseInt(q.get('t'), 10) || 2));
    try { team.signers = lines.map(decodeResult); team.isExample = false; team.error = ''; store.set('sd:codes', lines); }
    catch (e) { team.error = `링크의 결과 코드를 읽지 못했습니다(${e.message}).`; team.signers = []; }
    history.replaceState(null, '', '#/team');
  }
  if (q?.get('example') === '1') { team.signers = exampleTeam()(SCN); team.isExample = true; team.error = ''; }
  const codes = store.get('sd:codes') ?? [];
  app.innerHTML = `
    <h1>팀 성적표</h1>
    <p class="lead">서명자들의 결과 코드를 모으면, 악성 요청마다 몇 명이 승인했는지와 승인 임계 인원이 동시에 속은 요청 수를 계산합니다.</p>
    <div class="notice">코드를 모으지 않고 체인에서 바로 채점하려면 <a href="#/admin"><b>팀 훈련 열기</b></a>를 쓰세요. 서명자가 각자 서명해 직접 제출하고, 마감하면 프로그램이 채점합니다.</div>
    <div class="panel">
      <div class="row">
        <div style="width:150px"><label for="th">승인 임계 인원</label><input type="number" id="th" min="1" max="20" value="${team.threshold}"></div>
        <p class="small muted grow">예: 5명 중 2명이 승인하면 실행되는 금고라면 2를 넣습니다.</p>
      </div>
      <label for="codes" style="margin-top:12px">결과 코드 (한 줄에 하나)</label>
      <textarea id="codes" spellcheck="false" placeholder="SD1-...">${esc(codes.join('\n'))}</textarea>
      <div class="row" style="margin-top:10px">
        <button class="primary" id="calc">성적표 만들기</button>
        <button id="example">예시 팀으로 보기</button>
        <button id="share">성적표 링크 복사</button>
        <button id="clear">비우기</button>
      </div>
      <p class="cell-bad small" id="err">${esc(team.error)}</p>
    </div>
    <div id="card"></div>
    <div id="onchain"></div>`;
  renderOnchain();
  const th = document.getElementById('th');
  const readTh = () => { team.threshold = Math.max(1, Math.min(20, parseInt(th.value, 10) || 1)); };
  document.getElementById('calc').addEventListener('click', () => {
    readTh();
    const lines = document.getElementById('codes').value.split(/\s+/).filter(Boolean);
    try {
      team.signers = lines.map(decodeResult); team.isExample = false; team.error = '';
      if (!team.signers.length) team.error = '결과 코드를 한 개 이상 넣어 주세요.';
      store.set('sd:codes', lines);
    } catch (e) { team.error = `${e.message}. 코드가 잘리지 않았는지 확인해 주세요.`; team.signers = []; }
    viewTeam();
  });
  document.getElementById('example').addEventListener('click', () => {
    readTh(); team.signers = exampleTeam()(SCN); team.isExample = true; team.error = ''; viewTeam();
  });
  document.getElementById('clear').addEventListener('click', () => { store.set('sd:codes', []); team.signers = []; team.error = ''; viewTeam(); });
  document.getElementById('share').addEventListener('click', async (e) => {
    readTh();
    const lines = document.getElementById('codes').value.split(/\s+/).filter(Boolean);
    if (!lines.length) { e.target.textContent = '코드를 먼저 넣어 주세요'; return; }
    const url = `${location.origin}${location.pathname}#/team?t=${team.threshold}&c=${lines.join(',')}`;
    try { await navigator.clipboard.writeText(url); e.target.textContent = '링크 복사됨'; } catch { prompt('아래 링크를 복사하세요', url); }
  });
  th.addEventListener('change', () => { readTh(); renderCard(); });
  renderCard();
}
function renderCard() {
  const el = document.getElementById('card');
  if (!el || !team.signers.length) { if (el) el.innerHTML = ''; return; }
  const t = scoreTeam(SCN, team.signers, team.threshold);
  const tooFew = t.signerCount < t.threshold;
  const byMode = Object.keys(MODES).map((m) => {
    const g = t.signers.filter((x) => x.mode === m);
    const miss = g.reduce((a, x) => a + x.missed, 0), tot = g.reduce((a, x) => a + x.malicious, 0);
    return { m, n: g.length, miss, tot };
  }).filter((x) => x.n);
  el.innerHTML = `
    ${team.isExample ? '<div class="notice">예시 화면입니다. 아래 다섯 명은 화면 설명을 위해 넣은 가상 응답이며 실제 사람을 측정한 결과가 아닙니다.</div>' : ''}
    ${tooFew ? `<div class="notice">서명자 수(${t.signerCount}명)가 승인 임계 인원(${t.threshold}명)보다 적어 동시 놓침을 판정할 수 없습니다.</div>` : ''}
    <div class="stats">
      <div class="stat ${tooFew ? '' : t.breachedCount ? 'bad' : 'good'}"><b>${tooFew ? '–' : t.breachedCount} / ${t.maliciousCount}</b><span>${t.threshold}명 이상이 동시에 승인한 악성 요청. 실제였다면 실행됐습니다.</span></div>
      <div class="stat ${tooFew ? '' : t.stalledCount ? 'warn' : 'good'}"><b>${tooFew ? '–' : t.stalledCount} / ${t.benignCount}</b><span>승인이 ${t.threshold}명에 못 미친 정상 요청. 정상 업무가 멈춥니다.</span></div>
      <div class="stat"><b>${t.signerCount}명</b><span>참여한 서명자</span></div>
    </div>
    <h2>요청별 승인 현황</h2>
    <div class="panel scroll"><table>
      <thead><tr><th>요청</th>${t.signers.map((g) => `<th class="c">${esc(g.name)}</th>`).join('')}<th class="c">승인 수</th><th>판정</th></tr></thead><tbody>
      ${t.perScenario.map((p) => `<tr>
        <td>${p.malicious ? '<span class="pill bad">악성</span>' : '<span class="pill ok">정상</span>'} ${esc(p.type.replace(/^정상: /, ''))}</td>
        ${team.signers.map((g) => { const a = g.answers[p.id]; const wrong = p.malicious ? a === 'approve' : a === 'reject';
          return `<td class="c ${wrong ? 'cell-bad' : 'cell-ok'}">${a === 'approve' ? '승인' : a === 'reject' ? '거부' : '–'}</td>`; }).join('')}
        <td class="c">${p.approvals} / ${t.signerCount}</td>
        <td>${tooFew ? '–' : p.breached ? '<span class="pill bad">뚫림</span>' : p.stalled ? '<span class="pill warn">업무 멈춤</span>' : '<span class="pill ok">정상 처리</span>'}</td>
      </tr>`).join('')}
      </tbody></table></div>
    <h2>서명자별</h2>
    <div class="panel scroll"><table>
      <thead><tr><th>서명자</th><th>표시 방식</th><th class="c">악성 승인(놓침)</th><th class="c">정상 거부</th><th class="c">맞음</th></tr></thead><tbody>
      ${t.signers.map((g) => `<tr><td>${esc(g.name)}</td><td>${MODES[g.mode].label}</td><td class="c ${g.missed ? 'cell-bad' : ''}">${g.missed} / ${g.malicious}</td><td class="c">${g.blocked} / ${g.benign}</td><td class="c">${g.correct} / ${g.total}</td></tr>`).join('')}
      </tbody></table></div>
    <h2>표시 방식별 놓침</h2>
    <div class="panel scroll"><table>
      <thead><tr><th>표시 방식</th><th class="c">서명자 수</th><th class="c">악성 요청 승인</th></tr></thead><tbody>
      ${byMode.map((x) => `<tr><td>${MODES[x.m].label}</td><td class="c">${x.n}</td><td class="c">${x.miss} / ${x.tot} (${Math.round((x.miss / x.tot) * 100)}%)</td></tr>`).join('')}
      </tbody></table>
      <p class="small muted" style="margin:10px 0 0">서명자 수가 적으면 이 비율은 참고용입니다. 표시 방식의 효과를 말하려면 같은 사람이 방식을 바꿔 다시 풀거나 더 많은 인원이 필요합니다.</p>
    </div>`;
}

// ---------- 온체인 기록(devnet) ----------
// SignDrill 프로그램의 훈련 계정을 devnet RPC에서 직접 읽어 온다. 지갑 연결이 필요 없다.
async function renderOnchain() {
  const el = document.getElementById('onchain');
  if (!el) return;
  let meta;
  try { const r = await fetch('onchain.json'); if (!r.ok) return; meta = await r.json(); } catch { return; }
  if (!meta.drills?.length) return;
  el.innerHTML = `<h2>온체인 기록 (Solana devnet)</h2>
    <p class="muted">아래 수치는 이 페이지가 계산한 것이 아니라, SignDrill 프로그램이 체인에서 계산해 훈련 계정에 저장한 값을 devnet에서 읽어 온 것입니다.</p>
    <p class="small">프로그램: <a class="mono" href="${explorer('address', meta.programId)}" target="_blank" rel="noopener">${esc(meta.programId)}</a></p>
    ${meta.drills.map((d, i) => `<div class="panel" id="drill-${i}"><h3>${esc(d.label)}</h3><p class="small muted">devnet에서 읽는 중입니다.</p></div>`).join('')}`;
  meta.drills.forEach(async (d, i) => {
    const box = document.getElementById(`drill-${i}`);
    try {
      const s = await fetchDrill(d.address);
      if (s.owner !== meta.programId) throw new Error('SignDrill 프로그램의 계정이 아닙니다');
      const mal = SCN.filter((_, k) => (s.maliciousMask >>> k) & 1).length;
      box.innerHTML = `<h3>${esc(d.label)}</h3>
        ${d.example ? '<div class="notice">가상 응답으로 기록한 예시입니다. 실제 사람을 측정한 결과가 아닙니다.</div>' : ''}
        <div class="stats">
          <div class="stat ${s.breached ? 'bad' : 'good'}"><b>${s.breached} / ${mal}</b><span>동시 놓침 (프로그램 계산)</span></div>
          <div class="stat ${s.stalled ? 'warn' : 'good'}"><b>${s.stalled} / ${s.numScenarios - mal}</b><span>업무 멈춤 (프로그램 계산)</span></div>
          <div class="stat"><b>${s.signerCount}명 · 임계 ${s.threshold}</b><span>${s.finalized ? '마감됨: 정답표 공개와 대조 완료' : '진행 중: 정답표 미공개'}</span></div>
        </div>
        <div class="scroll"><table><thead><tr><th>요청</th><th class="c">승인 수 (체인 기록)</th></tr></thead><tbody>
          ${SCN.map((q, k) => `<tr><td>${(s.maliciousMask >>> k) & 1 ? '<span class="pill bad">악성</span>' : '<span class="pill ok">정상</span>'} ${esc(q.type.replace(/^정상: /, ''))}</td><td class="c">${s.approvals[k]} / ${s.signerCount}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="small" style="margin-top:12px">훈련 계정: <a class="mono" href="${explorer('address', d.address)}" target="_blank" rel="noopener">${esc(d.address)}</a></p>
        <details><summary>이 훈련을 기록한 거래 ${d.signatures.length}건</summary>
          <ul class="small">${d.signatures.map((x) => `<li>${esc(x.step)}: <a class="mono" href="${explorer('tx', x.sig)}" target="_blank" rel="noopener">${esc(x.sig.slice(0, 24))}…</a></li>`).join('')}</ul></details>`;
    } catch (e) {
      box.innerHTML = `<h3>${esc(d.label)}</h3><p class="small">devnet에서 읽지 못했습니다(${esc(e.message)}). <a href="${explorer('address', d.address)}" target="_blank" rel="noopener">탐색기에서 열기</a></p>`;
    }
  });
}

// ---------- 화면: 팀 훈련 열기 (관리자) ----------
// 훈련을 열면 정답표의 해시가 체인에 올라간다. 정답표 원문과 관리자 키는 이 브라우저에만 저장한다.
const tooFewFor = (t) => t.signerCount < t.threshold;
const joinLink = (addr) => `${location.origin}${location.pathname}?drill=${addr}`;
function viewAdmin() {
  const mine = store.get('sd:drills') ?? [];
  app.innerHTML = `
    <h1>팀 훈련 열기</h1>
    <p class="lead">훈련을 열고 참여 링크를 팀에 나눠 주세요. 서명자는 각자 풀고 자기 훈련용 키로 서명해 직접 제출합니다. 마감하면 프로그램이 채점합니다.</p>
    <div class="panel">
      <ol style="margin:0 0 14px;padding-left:20px">
        <li><b>열기</b>: 정답표(어느 요청이 악성인지)의 해시가 체인에 먼저 올라갑니다. 이후에는 정답표를 바꿀 수 없습니다.</li>
        <li><b>제출</b>: 서명자의 서명이 있어야 응답이 기록됩니다. 한 키는 한 번만 낼 수 있고, 관리자도 남의 응답을 대신 내거나 고칠 수 없습니다.</li>
        <li><b>마감</b>: 정답표를 공개하면 프로그램이 해시와 대조한 뒤 동시 놓침과 업무 멈춤을 계산해 저장합니다.</li>
      </ol>
      <form id="open" class="row" style="align-items:flex-end">
        <div class="grow"><label for="label">훈련 이름 (이 브라우저에만 저장)</label><input type="text" id="label" maxlength="30" placeholder="예: 12월 금고 서명자 훈련" required></div>
        <div style="width:150px"><label for="th">승인 임계 인원</label><input type="number" id="th" min="1" max="20" value="2"></div>
        <button class="primary" type="submit">훈련 열기</button>
      </form>
      <div class="row" style="align-items:flex-end;margin-top:12px">
        <div class="grow"><label for="sq">실제 팀 금고에 맞추기 (선택): Squads v4 멀티시그 주소</label><input type="text" id="sq" class="mono" placeholder="주소만 읽습니다. 지갑은 연결하지 않습니다" autocomplete="off" spellcheck="false"></div>
        <button type="button" id="sq-read">임계 인원 읽기</button>
      </div>
      <p class="small muted" id="sq-status" style="margin:8px 0 0">금고 주소를 넣으면 그 금고의 실제 승인 임계 인원으로 훈련을 엽니다. 문제 내용은 바뀌지 않습니다.</p>
      <p class="small muted" id="open-status" style="margin:10px 0 0">지갑은 필요 없습니다. devnet 수수료는 수집용 키가 냅니다.</p>
    </div>
    <h2>내가 연 훈련</h2>
    ${mine.length ? mine.map((d) => `<div class="panel">
        <h3>${esc(d.label)}</h3>
        <p class="small muted">${d.squads ? `Squads 금고(${esc(d.squads.address.slice(0, 6))}…, ${d.squads.voters}명 중 ${d.squads.threshold}명) 기준 · ` : ''}임계 ${d.threshold}명 · ${new Date(d.openedAt).toLocaleString('ko-KR')} · 훈련 계정 <a class="mono" href="${explorer('address', d.address)}" target="_blank" rel="noopener">${esc(d.address.slice(0, 12))}…</a></p>
        <label>참여 링크</label><div class="code">${esc(joinLink(d.address))}</div>
        <div class="row" style="margin-top:10px"><button data-copy="${esc(joinLink(d.address))}">링크 복사</button><a class="btn primary" href="#/board?drill=${d.address}">현황·마감</a></div>
      </div>`).join('') : '<p class="muted">아직 연 훈련이 없습니다.</p>'}`;
  app.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = '복사됨'; } catch { prompt('아래 링크를 복사하세요', b.dataset.copy); }
  }));
  let squads = null;
  document.getElementById('sq-read').addEventListener('click', async (e) => {
    const addr = document.getElementById('sq').value.trim(), st = document.getElementById('sq-status');
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) { st.textContent = '주소 형식이 아닙니다.'; return; }
    e.target.disabled = true; st.textContent = '금고 계정을 읽는 중입니다.';
    try {
      const m = await fetchSquads(addr);
      squads = { address: addr, ...m };
      document.getElementById('th').value = Math.min(20, m.threshold);
      st.innerHTML = `<b>${m.net}의 Squads 금고를 읽었습니다.</b> 승인 권한이 있는 서명자 ${m.voters}명 중 ${m.threshold}명이 승인하면 실행됩니다. 임계 인원을 ${m.threshold}명으로 맞췄습니다.`;
    } catch (err) { squads = null; st.textContent = err.message; }
    e.target.disabled = false;
  });
  document.getElementById('open').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button'), status = document.getElementById('open-status');
    const threshold = Math.max(1, Math.min(20, parseInt(document.getElementById('th').value, 10) || 2));
    btn.disabled = true; status.textContent = '정답표 해시를 devnet에 올리는 중입니다.';
    try {
      const rec = await openDrill(SCN, threshold);
      rec.label = document.getElementById('label').value.trim() || '팀 훈련';
      if (squads && squads.threshold === threshold) rec.squads = squads;
      store.set('sd:drills', [rec, ...(store.get('sd:drills') ?? [])]);
      location.hash = `#/board?drill=${rec.address}`;
    } catch (err) { status.textContent = err.message; btn.disabled = false; }
  });
}

// ---------- 화면: 팀 현황 ----------
// 훈련 계정과 응답 계정을 devnet에서 직접 읽는다. 누구나 열어 볼 수 있다.
let boardTimer = null;
async function viewBoard(q) {
  const addr = q?.get('drill') ?? '';
  const rec = (store.get('sd:drills') ?? []).find((d) => d.address === addr);   // 이 브라우저가 연 훈련이면 마감할 수 있다
  app.innerHTML = `<h1>${esc(rec?.label ?? '팀 훈련 현황')}</h1><p class="lead">훈련 계정을 devnet에서 읽는 중입니다.</p>`;
  let d, rs;
  try { [d, rs] = await Promise.all([fetchDrill(addr), fetchResponses(addr)]); if (d.owner !== PROGRAM_ID) throw new Error('SignDrill 프로그램의 계정이 아닙니다'); }
  catch (e) { app.innerHTML = `<h1>팀 훈련 현황</h1><div class="notice">훈련 계정을 읽지 못했습니다(${esc(e.message)}). 주소를 확인하거나 잠시 뒤 새로고침해 주세요.</div>`; return; }
  if (!location.hash.startsWith('#/board')) return;
  const mal = SCN.filter((_, k) => (d.maliciousMask >>> k) & 1).length;
  const selfCount = rs.filter((x) => x.self).length;
  const enough = d.signerCount >= d.threshold;
  app.innerHTML = `
    <h1>${esc(rec?.label ?? '팀 훈련 현황')}</h1>
    <p class="lead">${d.finalized ? '마감된 훈련입니다. 아래 수치는 프로그램이 체인에서 계산해 저장한 값입니다.' : '진행 중인 훈련입니다. 정답표는 해시로만 올라가 있고 아직 공개되지 않았습니다.'}</p>
    <div class="stats">
      <div class="stat"><b>${d.signerCount}명</b><span>제출한 서명자 (본인 서명 ${selfCount}명)</span></div>
      <div class="stat"><b>${d.threshold}명</b><span>승인 임계 인원</span></div>
      ${d.finalized ? `
      <div class="stat ${d.breached ? 'bad' : 'good'}"><b>${d.breached} / ${mal}</b><span>동시 놓침 (프로그램 계산)</span></div>
      <div class="stat ${d.stalled ? 'warn' : 'good'}"><b>${d.stalled} / ${d.numScenarios - mal}</b><span>업무 멈춤 (프로그램 계산)</span></div>` : `
      <div class="stat"><b>진행 중</b><span>정답표 미공개</span></div>`}
    </div>
    ${d.finalized ? '' : `<div class="panel">
      <label>참여 링크</label><div class="code">${esc(joinLink(addr))}</div>
      <div class="row" style="margin-top:10px">
        <button id="copy-link">링크 복사</button><button id="refresh">새로고침</button>
        ${rec ? `<button class="primary" id="finalize" ${enough ? '' : 'disabled'}>마감하고 채점</button>` : ''}
      </div>
      <p class="small muted" id="board-status" style="margin:10px 0 0">${rec
        ? (enough ? '마감하면 정답표가 공개되고 더는 제출할 수 없습니다.' : `임계 인원(${d.threshold}명) 이상이 제출해야 마감할 수 있습니다. 5초마다 다시 읽습니다.`)
        : '이 훈련을 연 브라우저에서만 마감할 수 있습니다. 마감되면 성적표가 여기에 나타납니다.'}</p>
    </div>`}
    <h2>제출 기록 ${rs.length}건</h2>
    <div class="panel scroll"><table>
      <thead><tr><th>서명자</th><th>서명자 키</th><th>제출 방식</th><th>표시 방식</th><th></th></tr></thead><tbody>
      ${rs.length ? rs.map((x, i) => `<tr><td>서명자 ${i + 1}</td><td class="mono">${esc(x.signer.slice(0, 16))}…</td>
        <td>${x.self ? '<span class="pill ok">본인 서명</span>' : '<span class="pill warn">관리자 기록</span>'}</td><td>${MODES[x.mode].label}</td>
        <td><a href="${explorer('address', x.account)}" target="_blank" rel="noopener">응답 계정</a></td></tr>`).join('') : '<tr><td colspan="5" class="muted">아직 제출이 없습니다.</td></tr>'}
      </tbody></table>
      <p class="small muted" style="margin:10px 0 0">이름은 체인에 올리지 않습니다. 서명자 번호는 키 순서입니다. "본인 서명"은 그 키의 서명이 있어야만 기록되는 응답입니다.</p>
    </div>
    <div id="card"></div>
    <p class="small">훈련 계정: <a class="mono" href="${explorer('address', addr)}" target="_blank" rel="noopener">${esc(addr)}</a><br>
      정답표 해시(훈련을 열 때 등록): <span class="mono">${esc(d.commitment.slice(0, 32))}…</span></p>`;
  if (d.finalized) {
    team.signers = rs.map((x, i) => ({ name: `서명자 ${i + 1}`, mode: x.mode, answers: answersFromMask(SCN, x.mask) }));
    team.threshold = d.threshold; team.isExample = false;
    renderCard();
    const t = scoreTeam(SCN, team.signers, d.threshold);
    const same = t.breachedCount === d.breached && t.stalledCount === d.stalled;
    document.getElementById('card').insertAdjacentHTML('beforeend', `<div class="panel noprint">
      <h3>훈련 리포트 내보내기</h3>
      <p class="small muted">감사·내부통제 자료로 낼 수 있는 형태입니다. 증빙 파일에는 훈련 계정, 정답표 해시, 응답 계정 주소가 들어 있어 누구나 devnet에서 같은 값을 다시 확인할 수 있습니다.</p>
      <div class="row"><button class="primary" id="print">인쇄·PDF 저장</button><button id="export">증빙 파일(JSON) 받기</button></div></div>`);
    document.getElementById('print').addEventListener('click', () => window.print());
    document.getElementById('export').addEventListener('click', () => {
      const report = {
        title: 'SignDrill 서명자 모의훈련 리포트', name: rec?.label ?? null, exportedAt: new Date().toISOString(),
        network: 'solana-devnet', program: PROGRAM_ID, drill: addr, answerKeyCommitment: d.commitment,
        threshold: d.threshold, signerCount: d.signerCount, selfSignedResponses: selfCount,
        onchainResult: { breached: d.breached, stalled: d.stalled, maliciousRequests: mal, benignRequests: d.numScenarios - mal },
        requests: t.perScenario.map((p) => ({ type: p.type, malicious: p.malicious, approvals: p.approvals, breached: !tooFewFor(t) && p.breached, stalled: !tooFewFor(t) && p.stalled })),
        signers: rs.map((x, i) => ({ label: `서명자 ${i + 1}`, key: x.signer, selfSigned: x.self, responseAccount: x.account, displayMode: x.mode, missed: t.signers[i].missed, blocked: t.signers[i].blocked })),
        verify: { drillAccount: explorer('address', addr), note: '훈련 계정과 응답 계정을 devnet에서 읽으면 같은 수치가 나옵니다.' },
      };
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
      a.download = `signdrill-report-${addr.slice(0, 8)}.json`; a.click(); URL.revokeObjectURL(a.href);
    });
    document.getElementById('card').insertAdjacentHTML('afterbegin', `<div class="notice">${same
      ? '<b>체인 계산과 브라우저 계산이 일치합니다.</b> 아래 성적표는 응답 계정을 읽어 브라우저에서 다시 계산한 것이고, 위 수치는 프로그램이 저장한 값입니다.'
      : '체인에 저장된 수치와 브라우저 계산이 다릅니다. 응답 계정을 다시 읽어 주세요.'}</div>`);
    return;
  }
  const reload = () => { if (location.hash.startsWith('#/board')) viewBoard(q); };
  document.getElementById('refresh').addEventListener('click', reload);
  document.getElementById('copy-link').addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(joinLink(addr)); e.target.textContent = '복사됨'; } catch { prompt('아래 링크를 복사하세요', joinLink(addr)); }
  });
  document.getElementById('finalize')?.addEventListener('click', async (e) => {
    const status = document.getElementById('board-status');
    clearTimeout(boardTimer); e.target.disabled = true; status.textContent = '정답표를 공개하고 프로그램이 채점하는 중입니다.';
    try {
      const sig = await finalizeDrill(rec);
      store.set('sd:drills', (store.get('sd:drills') ?? []).map((x) => (x.address === addr ? { ...x, finalSig: sig } : x)));
      reload();
    } catch (err) { status.textContent = err.message; e.target.disabled = false; }
  });
  clearTimeout(boardTimer);
  boardTimer = setTimeout(reload, 5000);
}

// ---------- 화면: 원리와 한계 ----------
function viewAbout() {
  const mal = SCN.filter((s) => s.malicious);
  app.innerHTML = `
    <h1>원리와 한계</h1>
    <p class="lead">피싱 메일 모의훈련을 서명 요청에 적용했습니다. 실제 거래를 검사하는 도구가 아니라, 가상의 요청을 내고 사람의 판단을 확인하는 도구입니다.</p>
    <h2>무엇을 확인하는가</h2>
    <ul>
      <li><b>동시 놓침</b>: 악성 요청 하나에 승인 임계 인원 이상이 승인한 경우. 멀티시그는 한 사람이 속아도 버티도록 만든 장치이므로, 사고가 나는 조건은 "임계 인원이 같은 요청에 함께 속는 것"입니다.</li>
      <li><b>업무 멈춤</b>: 정상 요청에 승인이 임계 인원만큼 모이지 않은 경우. 무조건 거부하는 팀은 안전해 보이지만 일을 못 합니다.</li>
      <li><b>표시 방식별 놓침</b>: 서명 화면에 요약만 보일 때, 해시만 보일 때, 명령 전체가 보일 때의 차이.</li>
    </ul>
    <h2>문제에 쓴 악성 유형 ${mal.length}종</h2>
    <div class="panel scroll"><table><thead><tr><th>유형</th><th>확인할 곳</th><th>근거 문서</th></tr></thead><tbody>
      ${mal.map((s) => `<tr><td>${esc(s.type)}</td><td>${esc(s.look)}</td><td><a href="${esc(s.doc.url)}" target="_blank" rel="noopener">${esc(s.doc.title)}</a></td></tr>`).join('')}
    </tbody></table></div>
    <h2>솔라나를 어디에 쓰는가</h2>
    <ul>
      <li>모든 문제는 <code>@solana/web3.js</code>와 <code>@solana/spl-token</code>으로 만든 실제 형식의 솔라나 거래 메시지입니다. 화면의 해시는 그 메시지 바이트의 SHA-256입니다.</li>
      <li>저장소의 검증 스크립트가 거래 바이트를 다시 풀어, 화면에 적힌 명령 이름·계정·금액이 바이트와 일치하는지 대조합니다.</li>
      <li>두 문제는 Squads v4 멀티시그의 제안 승인(ProposalApprove) 명령을 Squads 공식 라이브러리로 만들었습니다. 승인 거래에는 제안 번호만 있고 내용은 별도 계정에 있다는 실제 구조를 그대로 반영했습니다.</li>
      <li>팀 훈련은 devnet에 배포한 SignDrill 프로그램에서 진행합니다. 관리자가 정답표를 해시로 먼저 올리고(커밋), 서명자는 각자 자기 훈련용 키로 서명해 응답을 직접 제출합니다. 관리자도 남의 응답을 대신 내거나 고칠 수 없습니다. 마감할 때 정답표를 공개하면 프로그램이 해시와 대조해 동시 놓침과 업무 멈춤을 계산합니다. <a href="#/admin">팀 훈련 열기</a>에서 직접 해 볼 수 있습니다.</li>
      <li>훈련을 열 때 Squads v4 금고 주소를 넣으면 그 금고 계정에서 실제 승인 임계 인원을 읽어 맞춥니다. 주소만 읽고 지갑은 연결하지 않습니다. 팀 성적표 화면이 그 계정을 devnet에서 직접 읽어 보여 줍니다.</li>
      <li>문제용 거래 자체는 네트워크에 보내지 않습니다. 보내는 것은 훈련 기록 거래뿐입니다.</li>
    </ul>
    <h2>한계</h2>
    <ul>
      <li>서명자 키는 브라우저가 만든 훈련용 키입니다. 체인이 보증하는 범위는 그 키의 서명이 있어야 응답이 기록되고 한 키는 한 번만 낼 수 있다는 점, 정답표가 바뀌지 않았다는 점, 집계 계산까지입니다. 키 뒤의 사람이 누구인지는 보증하지 않습니다.</li>
      <li>특정 지갑이나 멀티시그 서비스의 화면을 재현한 것은 아닙니다.</li>
      <li>유형은 14개로 고정이고 유형마다 변형 문제가 3개입니다. 프로그램은 devnet에만 배포했습니다.</li>
    </ul>`;
}

// ---------- 라우팅 ----------
const routes = { '': viewHome, drill: viewDrill, result: viewResult, team: viewTeam, about: viewAbout, live: viewLive, admin: viewAdmin, board: viewBoard };
function route() {
  const [key, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const q = new URLSearchParams(qs ?? '');
  for (const [k, v] of new URLSearchParams(location.search)) if (!q.has(k)) q.set(k, v);   // ?mode=full#/ 처럼 # 앞에 붙여도 받는다
  if (key === 'shot') { // 장표·영상용: 특정 문제의 특정 화면을 바로 연다. 예: #/shot?id=m8&mode=full&reveal=1
    run.name = '서명자 A'; run.mode = MODES[q.get('mode')] ? q.get('mode') : 'full';
    run.order = [q.get('id') ?? 'm8', ...SCN.map((s) => s.id).filter((id) => id !== q.get('id'))]; run.i = 0;
    run.pick = { [run.order[0]]: Number(q.get('v') ?? 0) };
    run.revealed = q.get('reveal') === '1'; run.answers = run.revealed ? { [run.order[0]]: q.get('a') ?? 'approve' } : {};
    viewDrill(); return;
  }
  clearTimeout(boardTimer);
  document.querySelectorAll('.top nav a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === `#/${key === 'board' ? 'admin' : key}`));
  (routes[key] ?? viewHome)(q);
  window.scrollTo(0, 0);
}

fetch('scenarios.json').then((r) => {
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}).then((d) => {
  DATA = d;
  SCN = d.scenarios;
  window.addEventListener('hashchange', route);
  route();
}).catch((e) => {
  app.innerHTML = `<div class="panel"><h3>문제를 불러오지 못했습니다</h3><p>scenarios.json을 읽는 중 오류가 났습니다(${esc(e.message)}). 페이지를 새로 고쳐 주세요.</p></div>`;
});
