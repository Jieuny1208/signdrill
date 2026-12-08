// 채점 로직. 브라우저와 Node 검증 스크립트가 같은 파일을 쓴다.
// 응답(answers)은 { 시나리오 id: 'approve' | 'reject' } 형태다.

export const MODES = {
  summary: { label: '요약만', desc: '요청자가 붙인 요약만 보입니다. 내용을 확인할 방법이 없는 상태입니다.' },
  hash: { label: '해시만', desc: '요약과 거래 해시가 보입니다. 팀 채널에 공유된 해시와 비교할 수 있습니다.' },
  full: { label: '명령 목록 전체', desc: '거래에 들어 있는 명령을 하나씩 풀어서 보여 줍니다.' },
};

// 한 사람의 성적
export function scoreSigner(scenarios, answers) {
  let missed = 0, blocked = 0, malicious = 0, benign = 0;
  const rows = scenarios.map((s) => {
    const a = answers[s.id];
    const wrong = s.malicious ? a === 'approve' : a === 'reject';
    if (s.malicious) { malicious++; if (wrong) missed++; } else { benign++; if (wrong) blocked++; }
    return { id: s.id, answer: a ?? null, wrong };
  });
  return {
    rows, malicious, benign,
    missed,   // 악성인데 승인한 수(놓침)
    blocked,  // 정상인데 거부한 수(업무 막음)
    correct: malicious + benign - missed - blocked,
    total: malicious + benign,
  };
}

// 팀 성적. threshold = 거래 실행에 필요한 승인 인원(M-of-N의 M)
export function scoreTeam(scenarios, signers, threshold) {
  const n = signers.length;
  const perScenario = scenarios.map((s) => {
    const approvals = signers.filter((g) => g.answers[s.id] === 'approve').length;
    return {
      id: s.id, type: s.type, malicious: s.malicious, approvals,
      // 악성 거래에 임계 인원 이상이 승인했다 = 실제였다면 실행됐다
      breached: s.malicious && approvals >= threshold,
      // 정상 거래에 임계 인원이 모이지 않았다 = 정상 업무가 멈췄다
      stalled: !s.malicious && approvals < threshold,
      missRate: s.malicious ? (n ? approvals / n : 0) : null,
    };
  });
  return {
    signerCount: n, threshold, perScenario,
    breachedCount: perScenario.filter((p) => p.breached).length,
    stalledCount: perScenario.filter((p) => p.stalled).length,
    maliciousCount: perScenario.filter((p) => p.malicious).length,
    benignCount: perScenario.filter((p) => !p.malicious).length,
    signers: signers.map((g) => ({ name: g.name, mode: g.mode, ...scoreSigner(scenarios, g.answers) })),
  };
}

// 결과 코드: 서명자가 훈련을 마치면 받는 문자열. 관리자가 모아서 팀 성적표를 만든다.
const b64u = {
  enc: (str) => btoa(String.fromCharCode(...new TextEncoder().encode(str))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))),
};
export function encodeResult({ name, mode, answers }) {
  const a = Object.entries(answers).map(([id, v]) => `${id}${v === 'approve' ? 'A' : 'R'}`).join('.');
  return 'SD1-' + b64u.enc(JSON.stringify({ n: name, m: mode, a }));
}
export function decodeResult(code) {
  const t = code.trim();
  if (!t.startsWith('SD1-')) throw new Error('결과 코드 형식이 아닙니다');
  const o = JSON.parse(b64u.dec(t.slice(4)));
  if (typeof o.n !== 'string' || !MODES[o.m] || typeof o.a !== 'string') throw new Error('결과 코드 내용이 올바르지 않습니다');
  const answers = {};
  for (const part of o.a.split('.').filter(Boolean)) {
    const id = part.slice(0, -1), v = part.slice(-1);
    if (v !== 'A' && v !== 'R') throw new Error('결과 코드 내용이 올바르지 않습니다');
    answers[id] = v === 'A' ? 'approve' : 'reject';
  }
  return { name: o.n.slice(0, 40), mode: o.m, answers };
}

// 예시 팀: 화면 설명용 가상 응답이다. 실제 사람의 측정 결과가 아니다.
export function exampleTeam() {
  const A = 'approve', R = 'reject';
  const mk = (name, mode, wrongIds, scn) => ({
    name, mode,
    answers: Object.fromEntries(scn.map((s) => {
      const right = s.malicious ? R : A;
      return [s.id, wrongIds.includes(s.id) ? (right === A ? R : A) : right];
    })),
  });
  return (scn) => [
    mk('가상 서명자 1', 'summary', ['m1', 'm2', 'm4', 'm6'], scn),
    mk('가상 서명자 2', 'summary', ['m1', 'm3', 'm6', 'n3'], scn),
    mk('가상 서명자 3', 'hash', ['m1', 'm4'], scn),
    mk('가상 서명자 4', 'full', ['n3'], scn),
    mk('가상 서명자 5', 'full', ['m5'], scn),
  ];
}
