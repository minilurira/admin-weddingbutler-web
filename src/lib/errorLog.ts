// 서버 오류 기록. console.error처럼 쓰면 Vercel 로그에도 남고, 홈페이지 Supabase의 error_logs 표(source="admin")에도 저장돼
// 어드민 "오류 기록"에서 볼 수 있다. SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY 가 없거나 저장이 실패해도 원래 동작에는 영향이 없다.
//   logError("[alimtalk] send failed", err)
// 개인정보가 남지 않게 전화번호·이메일·키는 가리고, 같은 오류가 몰릴 때는 일부만 저장한다.

const recent = new Map<string, number>();
let windowStart = 0;
let windowCount = 0;

export function redact(text: string): string {
  return text
    .replace(/\b01[016789][-\s]?\d{3,4}[-\s]?\d{4}\b/g, "[전화번호]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[이메일]")
    .replace(/(Bearer|PortOne|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [키]")
    .replace(/\b(sk|pk|key|secret|token)[-_A-Za-z0-9]{12,}\b/gi, "[키]");
}

function describe(v: unknown): string {
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
}

function allowed(key: string): boolean {
  const now = Date.now();
  if (now - windowStart > 60_000) { windowStart = now; windowCount = 0; }
  if (windowCount >= 30) return false;
  const last = recent.get(key) ?? 0;
  if (now - last < 60_000) return false;
  recent.set(key, now);
  if (recent.size > 200) recent.clear();
  windowCount++;
  return true;
}

/** 알림이 필요 없는 소음: 메시지 화면의 템플릿 조회·결과 새로고침 실패 (고객 영향 없음) */
const NO_ALERT_SCOPES = new Set(["messageView", "messageResult"]);
const ALERT_COOLDOWN_MS = 30 * 60_000;

/** 오류 알림방 ID: 환경변수가 있으면 그것, 없으면 오류 기록 화면의 "알림방 만들기"로 저장한 값(FinanceSetting). 없으면 "" */
export async function errorRoomId(): Promise<string> {
  if (process.env.KAKAOWORK_ERROR_CONVERSATION_ID) return process.env.KAKAOWORK_ERROR_CONVERSATION_ID;
  try {
    const { prisma } = await import("@/lib/prisma");
    const rows = await prisma.$queryRawUnsafe<{ value: string }[]>(`SELECT "value" FROM "FinanceSetting" WHERE "key" = 'errorConversationId'`);
    return rows[0]?.value ?? "";
  } catch {
    return "";
  }
}

export interface ErrorRoomMessage {
  /** 정해 두지 않으면 errorRoomId()로 찾는다 */
  conversationId?: string;
  /** 알림 종류. 예: "서버 오류", "광고 꺼짐". 메시지 맨 위 색깔 제목과, 푸시 미리보기용 첫 줄 [종류]에 쓰인다 */
  tag: string;
  emoji: string;
  /** 어디서 생겼는지. 예: "어드민", "네이버 검색광고" */
  where: string;
  style: "red" | "yellow" | "blue";
  body: string;
  link?: { label: string; url: string };
  timeoutMs?: number;
}

/** 오류 알림방에 제목(header 블록)이 붙은 메시지를 보낸다. 블록이 거절되면 글자만 다시 보낸다. 보냈으면 true */
export async function sendErrorRoomMessage(m: ErrorRoomMessage): Promise<boolean> {
  const appKey = process.env.KAKAOWORK_APP_KEY;
  if (!appKey) return false;
  const conversationId = m.conversationId || (await errorRoomId());
  if (!conversationId) return false;
  const text = `${m.emoji} [${m.tag}] ${m.where}\n${m.body}${m.link ? `\n${m.link.label}: ${m.link.url}` : ""}`;
  // 카카오워크 제목 블록은 20자까지라, 넘치면 어디서(where)는 본문 첫 줄로 내린다
  const full = `${m.emoji} ${m.tag} · ${m.where}`;
  const fits = [...full].length <= 20;
  const blocks: unknown[] = [
    { type: "header", text: fits ? full : `${m.emoji} ${m.tag}`, style: m.style },
    ...(fits ? [] : [{ type: "text", text: m.where, markdown: false }]),
    { type: "text", text: m.body.slice(0, 1000), markdown: false },
  ];
  if (m.link) blocks.push({ type: "button", text: m.link.label, style: "default", action_type: "open_system_browser", value: m.link.url });
  // 응답을 받았는데 거절(success:false)일 때만 글자만으로 다시 보낸다. 시간 초과는 이미 갔을 수 있어 다시 보내지 않는다.
  const send = (payload: object): Promise<"ok" | "rejected" | "failed"> =>
    fetch("https://api.kakaowork.com/v1/messages.send", {
      method: "POST",
      headers: { Authorization: `Bearer ${appKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ conversation_id: conversationId, text, ...payload }),
      cache: "no-store",
      signal: AbortSignal.timeout(m.timeoutMs ?? 8000),
    })
      .then((r) => r.json() as Promise<{ success?: boolean }>)
      .then((r) => (r.success === true ? "ok" : "rejected"))
      .catch(() => "failed" as const);
  const first = await send({ blocks });
  if (first === "rejected") return (await send({})) === "ok";
  return first === "ok";
}

/** 같은 오류는 30분에 한 번만 오류 알림방에 알린다. 서버리스는 인스턴스가 바뀌므로 저장된 오류 기록(error_logs)에서 센다. 방금 저장한 1건뿐일 때만 보낸다. */
export async function notifyErrorRoom(source: string, scope: string, msg: string): Promise<void> {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const appKey = process.env.KAKAOWORK_APP_KEY;
  if (!url || !key || !appKey || NO_ALERT_SCOPES.has(scope)) return;
  try {
    const conversationId = await errorRoomId();
    if (!conversationId) return;
    const since = new Date(Date.now() - ALERT_COOLDOWN_MS).toISOString();
    const q = `source=eq.${encodeURIComponent(source)}&scope=eq.${encodeURIComponent(scope.slice(0, 80))}&message=eq.${encodeURIComponent(msg)}&created_at=gte.${encodeURIComponent(since)}&select=id&limit=2`;
    const res = await fetch(`${url}/rest/v1/error_logs?${q}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store", signal: AbortSignal.timeout(2500) });
    if (!res.ok || ((await res.json()) as unknown[]).length > 1) return;
    const where = source === "home" ? "홈페이지" : source === "browser" ? "고객 화면" : "어드민";
    await sendErrorRoomMessage({
      conversationId,
      tag: "서버 오류",
      emoji: "🚨",
      where,
      style: "red",
      body: `${scope ? `${scope}\n` : ""}${msg.slice(0, 300)}`,
      link: { label: "오류 기록 보기", url: "https://admin.weddingbutler.co.kr/errors" },
      timeoutMs: 3000,
    });
  } catch {
    // 알림 실패가 서비스에 영향을 주지 않게 한다
  }
}

export async function saveErrorLog(source: string, scope: string, message: string, detail = ""): Promise<void> {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) return;
  const msg = redact(message).slice(0, 500);
  if (!allowed(`${source}|${scope}|${msg}`)) return;
  try {
    const saved = await fetch(`${url}/rest/v1/error_logs`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ source, scope: scope.slice(0, 80), message: msg, detail: redact(detail).slice(0, 2000) }),
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (saved.ok) await notifyErrorRoom(source, scope, msg);
  } catch {
    // 기록 실패가 서비스에 영향을 주지 않게 한다
  }
}

function split(args: unknown[]): { scope: string; message: string; detail: string } {
  const first = typeof args[0] === "string" ? (args[0] as string) : describe(args[0]);
  const tag = /^\[([^\]]+)\]\s*([\s\S]*)$/.exec(first);
  const err = args.find((a) => a instanceof Error) as Error | undefined;
  return {
    scope: tag ? tag[1] : "",
    message: [tag ? tag[2] : first, ...args.slice(1).map(describe)].filter(Boolean).join(" · "),
    detail: err?.stack ?? "",
  };
}

/** console.error 대신 쓴다: Vercel 로그 + 오류 기록 표 */
export function logError(...args: unknown[]): void {
  console.error(...args);
  const { scope, message, detail } = split(args);
  void saveErrorLog("admin", scope, message, detail);
}

export interface ErrorLogRow { id: number; source: string; scope: string; message: string; detail: string; created_at: string }

/** 최근 오류 기록(어드민 화면용). 표가 없으면 null */
export async function listErrorLogs(source: string, limit = 200): Promise<ErrorLogRow[] | null> {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) return null;
  const filter = ["home", "admin", "browser"].includes(source) ? `&source=eq.${source}` : "";
  const res = await fetch(`${url}/rest/v1/error_logs?select=*&order=created_at.desc&limit=${limit}${filter}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    cache: "no-store",
  }).catch(() => null);
  if (!res || !res.ok) return null;
  return res.json();
}
