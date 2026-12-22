import crypto from "crypto";
import type { Guestbook, GuestbookEntry, Reservation } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { customerUrl, homepageUrl } from "@/lib/records";

// QR 방명록 + 감사 인사 페이지 공용 로직 (서버 전용).
// 하객 화면(/g/<code>), 태블릿 화면(/g/<code>/tablet), 신랑신부 화면(축의 기록 주소의 "방명록" 메뉴),
// 감사 인사 화면(/t/<entry token 또는 code>)은 홈페이지에 있고, /api/public/guestbook/* 로 읽고 쓴다.

/** 동의 문구가 바뀌면 올린다 (하객이 동의한 문구 버전을 줄마다 남긴다) */
export const CONSENT_VERSION = "2026-12-19"; // 2026-12-19: 수집 항목에 하객이 올린 사진(선택) 추가 (2026-12-06b: 개인정보 동의 [필수])
/** 마케팅 동의가 없는 번호는 예식 30일 뒤 지운다 */
export const PHONE_RETENTION_DAYS = 30;
/** 하객이 올린 예식 사진: 한 사람 5장까지, 예식 180일 뒤 삭제 (루리 승인 2026-12-19) */
export const GUEST_PHOTO_MAX = 5;
export const GUEST_PHOTO_RETENTION_DAYS = 180;
/** 감사 인사 페이지는 예식 180일 뒤 닫는다 */
export const THANKS_PAGE_DAYS = 180;
export const MAX_PHOTOS = 5;
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
export const MESSAGE_MAX = 500;
export const GUEST_MESSAGE_MAX = 300;
export const PHOTO_BUCKET = "thanks-photos";

export const DEFAULT_THANKS_MESSAGE = [
  "바쁘신 중에도 귀한 걸음 해 주셔서",
  "저희의 시작이 더욱 따뜻했습니다.",
  "",
  "보내 주신 축하와 마음",
  "오래도록 간직하며",
  "서로 아끼며 예쁘게 살겠습니다.",
].join("\n");

// ---------- 표 만들기 ----------

const DDL = [
  `CREATE TABLE IF NOT EXISTS "Guestbook" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "reservationId" TEXT NOT NULL UNIQUE REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "code" TEXT NOT NULL UNIQUE,
  "setupToken" TEXT NOT NULL UNIQUE,
  "photos" TEXT NOT NULL DEFAULT '[]',
  "message" TEXT NOT NULL DEFAULT '',
  "groomName" TEXT NOT NULL DEFAULT '',
  "brideName" TEXT NOT NULL DEFAULT '',
  "setupNoticeAt" TIMESTAMP(3),
  "thanksSentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
  `CREATE TABLE IF NOT EXISTS "GuestbookEntry" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "guestbookId" TEXT NOT NULL REFERENCES "Guestbook"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "token" TEXT NOT NULL UNIQUE,
  "side" TEXT NOT NULL DEFAULT '',
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL DEFAULT '',
  "message" TEXT NOT NULL DEFAULT '',
  "privacyConsentAt" TIMESTAMP(3),
  "marketingConsentAt" TIMESTAMP(3),
  "consentVersion" TEXT NOT NULL DEFAULT '',
  "ipHash" TEXT NOT NULL DEFAULT '',
  "thanksStatus" TEXT NOT NULL DEFAULT '',
  "thanksAt" TIMESTAMP(3),
  "phoneDeletedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
  `CREATE INDEX IF NOT EXISTS "GuestbookEntry_guestbookId_createdAt_idx" ON "GuestbookEntry"("guestbookId", "createdAt")`,
  `CREATE TABLE IF NOT EXISTS "GuestbookAccess" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "guestbookId" TEXT NOT NULL REFERENCES "Guestbook"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "codeHash" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
  `CREATE INDEX IF NOT EXISTS "GuestbookAccess_guestbookId_createdAt_idx" ON "GuestbookAccess"("guestbookId", "createdAt")`,
  `CREATE TABLE IF NOT EXISTS "GuestbookThanksOrder" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "guestbookId" TEXT NOT NULL REFERENCES "Guestbook"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "paymentId" TEXT NOT NULL UNIQUE,
  "entryIds" TEXT NOT NULL DEFAULT '[]',
  "count" INTEGER NOT NULL,
  "amount" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "paidAt" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "result" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
  `CREATE INDEX IF NOT EXISTS "GuestbookThanksOrder_guestbookId_createdAt_idx" ON "GuestbookThanksOrder"("guestbookId", "createdAt")`,
  `ALTER TABLE "GuestbookEntry" ADD COLUMN IF NOT EXISTS "photos" TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE "Guestbook" ADD COLUMN IF NOT EXISTS "guestPhotosPurgedAt" TIMESTAMP(3)`,
  `ALTER TABLE "Guestbook" ADD COLUMN IF NOT EXISTS "handover" TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE "Guestbook" ADD COLUMN IF NOT EXISTS "handoverAt" TIMESTAMP(3)`,
];

let ready: Promise<void> | null = null;

/** Guestbook·GuestbookEntry·GuestbookAccess·GuestbookThanksOrder 표가 없으면 만든다 (prisma/migrations/20261206100000_guestbook, 20261206120000_guestbook_access, 20261206150000_guestbook_thanks_order, 20261219100000_guestbook_guest_photos, 20261222100000_guestbook_handover 와 같은 문장) */
export function ensureGuestbookTables(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      for (const stmt of DDL) await prisma.$executeRawUnsafe(stmt);
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

// ---------- 주소·토큰 ----------

const CODE_CHARS = "abcdefghjkmnpqrstuvwxyz23456789"; // 헷갈리는 글자(i, l, o, 0, 1) 제외

function randomCode(len: number) {
  const bytes = crypto.randomBytes(len);
  return Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
}

export const isGuestbookCode = (v: string) => /^[a-z2-9]{8}$/.test(v);
export const isSetupToken = (v: string) => /^[A-Za-z0-9_-]{24}$/.test(v);
export const isEntryToken = (v: string) => /^[A-Za-z0-9_-]{12}$/.test(v);

export const newEntryToken = () => crypto.randomBytes(9).toString("base64url");

export const guestUrl = (code: string) => `${homepageUrl()}/g/${code}`;
export const tabletUrl = (code: string) => `${homepageUrl()}/g/${code}/tablet`;
// 태블릿 이미지(가로·세로)를 브라우저에서 바로 보여 주는 화면. 그 화면의 [이미지로 저장]으로 PNG를 받는다
export const tabletImageUrl = (code: string, orientation: "landscape" | "portrait") => `${homepageUrl()}/g/${code}/tablet/preview?o=${orientation}`;
/** 신랑신부가 사진·감사 문구를 올리는 곳 = 축의 기록 주소(예약번호)의 "방명록" 메뉴 */
export const setupUrl = (reservationId: string) => customerUrl(reservationId);
export const thanksUrl = (token: string) => `${homepageUrl()}/t/${token}`;

// ---------- 이름·날짜 ----------

/** "박준호 · 이서연" / "박준호 이서연" → ["박준호", "이서연"]. 한 사람이면 ["박준호", ""] */
export function splitCouple(couple: string): [string, string] {
  let names = couple.split(/\s*[·,/&♥]\s*/).map((s) => s.trim()).filter(Boolean);
  if (names.length === 1 && names[0].split(/\s+/).length === 2) names = names[0].split(/\s+/);
  return [names[0] ?? "", names[1] ?? ""];
}

/** 한글 세 글자 이름은 성을 빼고 부른다: "이민준" → "민준" */
export function givenName(full: string) {
  const t = full.trim();
  return /^[가-힣]{3}$/.test(t) ? t.slice(1) : t;
}

/** 화면에 쓰는 두 사람 이름 (서명 칸이 비면 예약자 정보에서 가져온다) */
export function coupleNames(g: Pick<Guestbook, "groomName" | "brideName">, r: Pick<Reservation, "couple">) {
  const [a, b] = splitCouple(r.couple);
  return { groom: g.groomName.trim() || givenName(a), bride: g.brideName.trim() || givenName(b) };
}

export function coupleLabel(names: { groom: string; bride: string }, sep = " ♥ ") {
  return [names.groom, names.bride].filter(Boolean).join(sep);
}

const DAY = 24 * 60 * 60 * 1000;

/** 예식 날 0시(KST)의 시각. 날짜가 없으면 null */
function weddingDayStart(date: string): number | null {
  const m = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - 9 * 3600 * 1000;
}

export type WriteState = "open" | "before" | "closed";

/** 하객 방명록은 예식 전날 0시 ~ 예식 다음 날 24시(KST)에만 쓸 수 있다 */
export function writeState(r: Pick<Reservation, "status" | "confirmDate">, now = Date.now()): WriteState {
  if (r.status !== "확정") return "closed";
  const day = weddingDayStart(r.confirmDate);
  if (day == null) return "closed";
  if (now < day - DAY) return "before";
  if (now >= day + 2 * DAY) return "closed";
  return "open";
}

/** 예식이 시작됐는지 (신랑신부 화면에 축하 메시지를 보여 줄지) */
export function weddingStarted(r: Pick<Reservation, "confirmDate" | "confirmTime">, now = Date.now()) {
  const day = weddingDayStart(r.confirmDate);
  if (day == null) return false;
  const t = r.confirmTime.match(/^(\d{1,2}):(\d{2})$/);
  const at = day + (t ? (Number(t[1]) * 60 + Number(t[2])) * 60 * 1000 : 0);
  return now >= at;
}

/** 감사 인사 페이지가 열려 있는지 */
export function thanksOpen(r: Pick<Reservation, "status" | "confirmDate">, now = Date.now()) {
  if (r.status === "취소") return false;
  const day = weddingDayStart(r.confirmDate);
  return day == null || now < day + THANKS_PAGE_DAYS * DAY;
}

/** 신랑신부가 사진·문구를 고칠 수 있는지: 감사 알림톡을 보내기 전까지 */
export function setupEditable(g: Pick<Guestbook, "thanksSentAt">, r: Pick<Reservation, "status">) {
  return r.status === "확정" && !g.thanksSentAt;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** "2026. 12. 19. 토요일 오후 1:00" */
export function weddingLabel(date: string, time: string) {
  const m = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  const wd = WEEKDAYS[new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay()];
  const t = time.match(/^(\d{1,2}):(\d{2})$/);
  let timeText = "";
  if (t) {
    const h = Number(t[1]);
    timeText = ` ${h < 12 ? "오전" : "오후"} ${h % 12 === 0 ? 12 : h % 12}:${t[2]}`;
  }
  return `${m[1]}. ${m[2]}. ${m[3]}. ${wd}요일${timeText}`;
}

// ---------- 사진 ----------

export interface Photo {
  path: string;
}

const PHOTO_PATH = /^g\/[a-z0-9]{20,40}\/[a-f0-9]{24}\.(jpg|png|webp)$/;

export function parsePhotos(raw: string | null | undefined): Photo[] {
  try {
    const arr = JSON.parse(raw || "[]");
    if (!Array.isArray(arr)) return [];
    return arr.filter((p) => p && typeof p.path === "string" && PHOTO_PATH.test(p.path)).slice(0, MAX_PHOTOS).map((p) => ({ path: p.path }));
  } catch {
    return [];
  }
}

/** 이 방명록 폴더 안의 경로만 받는다 */
export function cleanPhotoPaths(guestbookId: string, paths: unknown): Photo[] {
  if (!Array.isArray(paths)) return [];
  const seen = new Set<string>();
  return paths
    .filter((p): p is string => typeof p === "string" && PHOTO_PATH.test(p) && p.startsWith(`g/${guestbookId.toLowerCase()}/`))
    .filter((p) => (seen.has(p) ? false : (seen.add(p), true)))
    .slice(0, MAX_PHOTOS)
    .map((p) => ({ path: p }));
}

function storageConfig() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) throw new Error("사진 저장소(Supabase) 설정이 없습니다. SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY 를 확인해 주세요.");
  return { url, key };
}

export function photoUrl(p: string) {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  return url ? `${url}/storage/v1/object/public/${PHOTO_BUCKET}/${p}` : "";
}

async function storage(p: string, init: RequestInit = {}) {
  const { url, key } = storageConfig();
  return fetch(`${url}/storage/v1/${p}`, {
    ...init,
    cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...init.headers },
  });
}

let bucketReady: Promise<void> | null = null;

/** 공개 버킷이 없으면 만든다 (감사 인사 페이지는 누구나 볼 수 있다. 경로는 추측할 수 없는 랜덤 이름) */
function ensureBucket(): Promise<void> {
  if (!bucketReady) {
    bucketReady = (async () => {
      const got = await storage(`bucket/${PHOTO_BUCKET}`);
      if (got.ok) return;
      const made = await storage("bucket", {
        method: "POST",
        body: JSON.stringify({ id: PHOTO_BUCKET, name: PHOTO_BUCKET, public: true, file_size_limit: MAX_PHOTO_BYTES, allowed_mime_types: ["image/jpeg", "image/png", "image/webp"] }),
      });
      if (!made.ok) {
        const body = await made.text();
        if (!/already exists|Duplicate/i.test(body)) throw new Error(`사진 저장소를 만들지 못했습니다. (${made.status})`);
      }
    })().catch((e) => {
      bucketReady = null;
      throw e;
    });
  }
  return bucketReady;
}

const EXT_BY_TYPE: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** 사진마다 새 경로와 서명된 업로드 주소(2시간)를 만든다. 브라우저가 그 주소로 바로 올린다. */
export async function createPhotoUploads(guestbookId: string, files: { type: string; size: number }[]) {
  return createUploadsIn(`g/${guestbookId.toLowerCase()}`, files, MAX_PHOTOS);
}

/** 같은 공개 버킷(thanks-photos)의 다른 폴더(prefix)에 올릴 업로드 주소를 만든다. 고객 후기 사진(rv/<예약>)도 쓴다 */
export async function createUploadsIn(prefix: string, files: { type: string; size: number }[], max: number) {
  if (!files.length || files.length > max) throw new Error(`사진은 ${max}장까지 올릴 수 있어요.`);
  await ensureBucket();
  const { url } = storageConfig();
  return Promise.all(files.map(async (f) => {
    const ext = EXT_BY_TYPE[String(f.type).toLowerCase()];
    if (!ext) throw new Error("JPG·PNG·WEBP 사진만 올릴 수 있어요.");
    if (!(f.size > 0) || f.size > MAX_PHOTO_BYTES) throw new Error("사진은 한 장에 8MB까지 올릴 수 있어요.");
    const p = `${prefix}/${crypto.randomBytes(12).toString("hex")}.${ext}`;
    const res = await storage(`object/upload/sign/${PHOTO_BUCKET}/${p}`, { method: "POST", body: "{}" });
    if (!res.ok) throw new Error(`업로드 주소를 만들지 못했어요. (${res.status})`);
    const data = (await res.json()) as { url?: string };
    if (!data.url) throw new Error("업로드 주소를 만들지 못했어요.");
    return { path: p, uploadUrl: `${url}/storage/v1${data.url}`, publicUrl: photoUrl(p) };
  }));
}

/** 빠진 사진 파일을 지운다. 실패해도 저장은 계속한다. */
export async function removePhotos(paths: string[]) {
  if (!paths.length) return;
  try {
    const res = await storage(`object/${PHOTO_BUCKET}`, { method: "DELETE", body: JSON.stringify({ prefixes: paths }) });
    if (!res.ok) console.error("[guestbook] photo remove failed", res.status, await res.text());
  } catch (e) {
    console.error("[guestbook] photo remove failed", e);
  }
}

// ---------- 하객이 올린 예식 사진 ----------

const GUEST_PHOTO_PATH = /^gp\/[a-z0-9]{20,40}\/[a-f0-9]{24}\.(jpg|png|webp)$/;

export function parseGuestPhotos(raw: string | null | undefined): Photo[] {
  try {
    const arr = JSON.parse(raw || "[]");
    if (!Array.isArray(arr)) return [];
    return arr.filter((p) => p && typeof p.path === "string" && GUEST_PHOTO_PATH.test(p.path)).slice(0, GUEST_PHOTO_MAX).map((p) => ({ path: p.path }));
  } catch {
    return [];
  }
}

/** 이 방명록의 하객 사진 폴더 안 경로만 받는다 */
export function cleanGuestPhotoPaths(guestbookId: string, paths: unknown): string[] {
  if (!Array.isArray(paths)) return [];
  const prefix = `gp/${guestbookId.toLowerCase()}/`;
  return Array.from(new Set(paths.filter((p): p is string => typeof p === "string" && GUEST_PHOTO_PATH.test(p) && p.startsWith(prefix))));
}

export async function createGuestPhotoUploads(guestbookId: string, files: { type: string; size: number }[], room: number) {
  return createUploadsIn(`gp/${guestbookId.toLowerCase()}`, files, room);
}

/** 폴더 안 파일을 모두 지운다 (Supabase Storage list → delete) */
async function removeFolder(prefix: string) {
  for (let round = 0; round < 50; round++) {
    const res = await storage(`object/list/${PHOTO_BUCKET}`, { method: "POST", body: JSON.stringify({ prefix, limit: 1000, offset: 0 }) });
    if (!res.ok) throw new Error(`사진 목록을 읽지 못했어요. (${res.status})`);
    const items = ((await res.json()) as { name: string; id?: string | null }[]).filter((i) => i.id !== null && i.name);
    if (!items.length) return;
    const del = await storage(`object/${PHOTO_BUCKET}`, { method: "DELETE", body: JSON.stringify({ prefixes: items.map((i) => `${prefix}/${i.name}`) }) });
    if (!del.ok) throw new Error(`사진을 지우지 못했어요. (${del.status})`);
  }
}

/** 예식 180일이 지난 방명록의 하객 사진을 지운다 (매일 크론). 지운 방명록 수를 돌려준다 */
export async function purgeExpiredGuestPhotos(): Promise<number> {
  await ensureGuestbookTables();
  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(`
    SELECT g."id" FROM "Guestbook" g JOIN "Reservation" r ON r."id" = g."reservationId"
    WHERE g."guestPhotosPurgedAt" IS NULL
      AND r."confirmDate" ~ '^\\d{4}-\\d{2}-\\d{2}$'
      AND r."confirmDate"::date + ${GUEST_PHOTO_RETENTION_DAYS} < (NOW() AT TIME ZONE 'Asia/Seoul')::date
    LIMIT 50
  `);
  let done = 0;
  for (const { id } of rows) {
    try {
      await removeFolder(`gp/${id.toLowerCase()}`);
      await prisma.guestbookEntry.updateMany({ where: { guestbookId: id }, data: { photos: "[]" } });
      await prisma.guestbook.update({ where: { id }, data: { guestPhotosPurgedAt: new Date() } });
      done++;
    } catch (e) {
      console.error("[guestbook] guest photo purge failed", id, e);
    }
  }
  return done;
}

// ---------- 찾기·만들기 ----------

export type GuestbookWithReservation = Guestbook & { reservation: Reservation };

/** 예약의 방명록을 가져오고 없으면 만든다 */
export async function getOrCreateGuestbook(reservationId: string): Promise<GuestbookWithReservation> {
  await ensureGuestbookTables();
  const found = await prisma.guestbook.findUnique({ where: { reservationId }, include: { reservation: true } });
  if (found) return found;
  for (let i = 0; i < 5; i++) {
    try {
      return await prisma.guestbook.create({
        data: { reservationId, code: randomCode(8), setupToken: crypto.randomBytes(18).toString("base64url") },
        include: { reservation: true },
      });
    } catch (e) {
      // 코드가 겹치거나(아주 드묾) 동시에 만들어졌으면 다시 찾는다
      const again = await prisma.guestbook.findUnique({ where: { reservationId }, include: { reservation: true } });
      if (again) return again;
      if (i === 4) throw e;
    }
  }
  throw new Error("unreachable");
}

export async function findByCode(code: string) {
  if (!isGuestbookCode(code)) return null;
  await ensureGuestbookTables();
  return prisma.guestbook.findUnique({ where: { code }, include: { reservation: true } });
}

// ---------- 화면용 데이터 ----------

/** 하객·태블릿·감사 화면이 함께 쓰는 공개 정보 (개인정보 없음) */
export function publicInfo(g: GuestbookWithReservation) {
  const r = g.reservation;
  const names = coupleNames(g, r);
  const photos = parsePhotos(g.photos);
  return {
    groom: names.groom,
    bride: names.bride,
    weddingLabel: weddingLabel(r.confirmDate, r.confirmTime),
    venue: r.confirmVenue,
    photos: photos.map((p) => photoUrl(p.path)).filter(Boolean),
  };
}

export function entryView(e: GuestbookEntry) {
  return {
    id: e.id,
    side: e.side,
    name: e.name,
    message: e.message,
    createdAt: e.createdAt.toISOString(),
  };
}

// ---------- 하객 입력 검사 ----------

export function digitsOnly(v: string) {
  return v.replace(/[^0-9]/g, "");
}

export function validPhone(v: string) {
  return /^01[016789]\d{7,8}$/.test(v);
}

export function hashIp(ip: string) {
  return ip ? crypto.createHash("sha256").update(`guestbook:${ip}`).digest("hex").slice(0, 32) : "";
}

/** 줄바꿈은 살리고 앞뒤 공백·제어 문자를 정리한다 */
export function cleanText(v: unknown, max: number) {
  return String(v ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

// ---------- 번호 지우기 ----------

/** 마케팅 동의가 없는 번호를 예식 30일 뒤 지운다. 지운 줄 수를 돌려준다. */
export async function purgeExpiredPhones(): Promise<number> {
  await ensureGuestbookTables();
  return prisma.$executeRawUnsafe(`
    UPDATE "GuestbookEntry" e SET "phone" = '', "phoneDeletedAt" = NOW()
    FROM "Guestbook" g JOIN "Reservation" r ON r."id" = g."reservationId"
    WHERE e."guestbookId" = g."id" AND e."phone" <> '' AND e."marketingConsentAt" IS NULL
      AND r."confirmDate" ~ '^\\d{4}-\\d{2}-\\d{2}$'
      AND r."confirmDate"::date + ${PHONE_RETENTION_DAYS} < (NOW() AT TIME ZONE 'Asia/Seoul')::date
  `);
}
