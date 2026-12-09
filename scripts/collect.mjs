// 자동 제출된 훈련 결과를 devnet에서 모은다.
//
//   node scripts/collect.mjs                 수집 주소의 Memo 거래에서 결과 코드를 읽어 통계를 낸다
//   node scripts/collect.mjs --since 2026-12-09T04:00:00Z   이 시각 이후 제출만
//   node scripts/collect.mjs --out submission/collected_codes.txt
//
// 같은 기기에서 같은 이름으로 여러 번 풀었으면 첫 번째 시도만 쓴다. 이름이 다르면 다른 사람으로 센다.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Connection, PublicKey } from '@solana/web3.js';
import { decodeResult, scoreTeam } from '../public/score.js';
import { COLLECTOR_ADDRESS } from '../public/collector.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const since = Date.parse(opt('--since', '2026-12-09T04:49:08Z')) / 1000;   // 기본값: 변형 문제를 배포한 시각
const out = opt('--out', 'submission/collected_codes.txt');
const scenarios = JSON.parse(readFileSync(path.join(root, 'public', 'scenarios.json'), 'utf8')).scenarios;

const conn = new Connection(process.env.SOLANA_RPC ?? 'https://api.devnet.solana.com', 'confirmed');
const addr = new PublicKey(COLLECTOR_ADDRESS);
let all = [], before;
for (;;) {
  const page = await conn.getSignaturesForAddress(addr, { limit: 1000, before });
  all.push(...page);
  if (page.length < 1000) break;
  before = page.at(-1).signature;
}
all.reverse(); // 오래된 것부터

const seen = new Map(); // 기기+이름 → 첫 제출
let skipped = 0;
for (const s of all) {
  if (s.err || !s.memo || (s.blockTime ?? 0) < since) continue;
  const m = s.memo.match(/(SD1-[A-Za-z0-9_-]+)\|a=(\d+)\|d=([a-z0-9]+)/);
  if (!m) continue;
  const [, code, attempt, device] = m;
  let r; try { r = decodeResult(code); } catch { skipped++; continue; }
  if (Object.keys(r.answers).length !== scenarios.length) { skipped++; continue; }
  const who = `${device}:${r.name.trim().toLowerCase()}`;   // 같은 기기 + 같은 이름 = 같은 사람
  if (seen.has(who)) { skipped++; continue; }
  seen.set(who, { code, r, sig: s.signature, time: s.blockTime });
}
const rows = [...seen.values()];
writeFileSync(path.join(root, out), rows.map((x) => x.code).join('\n') + (rows.length ? '\n' : ''));

const mal = scenarios.filter((s) => s.malicious), ben = scenarios.filter((s) => !s.malicious);
const rate = (list, pick, want) => {
  const n = list.length * pick.length;
  const k = list.reduce((a, x) => a + pick.filter((s) => x.r.answers[s.id] === want).length, 0);
  return n ? `${k}/${n} (${Math.round((k / n) * 100)}%)` : '-';
};
console.log(`수집 주소 ${COLLECTOR_ADDRESS}`);
console.log(`유효 제출 ${rows.length}건 (재시도·형식 오류로 제외 ${skipped}건) → ${out}`);
for (const mode of ['summary', 'hash', 'full']) {
  const g = rows.filter((x) => x.r.mode === mode);
  if (g.length) console.log(`  ${mode}: ${g.length}명 · 악성 승인 ${rate(g, mal, 'approve')} · 정상 거부 ${rate(g, ben, 'reject')}`);
}
console.log(`  전체: 악성 승인 ${rate(rows, mal, 'approve')} · 정상 거부 ${rate(rows, ben, 'reject')}`);
console.log('악성 유형별 승인 수:');
for (const s of mal) console.log(`  ${rows.filter((x) => x.r.answers[s.id] === 'approve').length}/${rows.length}  ${s.type}`);

// 제출 순서대로 5명씩 팀으로 묶어 2명 승인 기준의 동시 놓침을 본다
const teams = [];
for (let i = 0; i + 5 <= rows.length; i += 5) teams.push(rows.slice(i, i + 5).map((x) => x.r));
if (teams.length) {
  const b = teams.map((t) => scoreTeam(scenarios, t, 2));
  console.log(`5명 팀 ${teams.length}개 (제출 순서대로 묶음, 임계 2명):`);
  b.forEach((t, i) => console.log(`  팀 ${i + 1}: 동시 놓침 ${t.breachedCount}/${t.maliciousCount}, 업무 멈춤 ${t.stalledCount}/${t.benignCount}`));
  console.log(`  평균 동시 놓침 ${(b.reduce((a, t) => a + t.breachedCount, 0) / b.length).toFixed(1)}/${mal.length}`);
}
