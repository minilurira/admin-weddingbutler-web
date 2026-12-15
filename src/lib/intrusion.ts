// 침입 징후 판정 (DB 없이 돌아가는 순수 함수). 검사: npx tsx src/lib/intrusion.check.ts

export interface LoginRow {
  username: string;
  ok: boolean;
  ip: string;
  ua: string;
  createdAt: Date;
}

export interface Alert {
  level: "위험" | "주의";
  title: string;
  detail: string;
  at: Date;
}

const HOUR = 3600 * 1000;

/** rows는 시각 오름차순 */
export function detect(rows: LoginRow[]): Alert[] {
  const alerts: Alert[] = [];
  const bursts = new Map<string, Alert>();
  const knownIps = new Map<string, Set<string>>();

  rows.forEach((r, i) => {
    const recentFails = rows.slice(0, i).filter((x) => !x.ok && r.createdAt.getTime() - x.createdAt.getTime() <= HOUR && (x.ip === r.ip || x.username === r.username));
    if (!r.ok) {
      const n = recentFails.filter((x) => x.ip === r.ip).length + 1;
      if (n >= 5) bursts.set(r.ip, { level: "주의", title: "로그인 반복 실패", detail: `${r.ip} 에서 1시간 안에 ${n}번 실패 (마지막 아이디: ${r.username})`, at: r.createdAt });
      return;
    }
    if (recentFails.length >= 3) alerts.push({ level: "위험", title: "실패 반복 뒤 로그인 성공", detail: `${r.username} · ${r.ip} · 직전 실패 ${recentFails.length}번`, at: r.createdAt });
    const known = knownIps.get(r.username);
    if (known && !known.has(r.ip)) alerts.push({ level: "주의", title: "처음 보는 위치에서 로그인", detail: `${r.username} · ${r.ip}`, at: r.createdAt });
    knownIps.set(r.username, (known ?? new Set()).add(r.ip));
    const kstHour = new Date(r.createdAt.getTime() + 9 * HOUR).getUTCHours();
    if (kstHour < 6) alerts.push({ level: "주의", title: "새벽(0~6시) 로그인", detail: `${r.username} · ${r.ip}`, at: r.createdAt });
  });

  return [...alerts, ...Array.from(bursts.values())].sort((a, b) => b.at.getTime() - a.at.getTime());
}
