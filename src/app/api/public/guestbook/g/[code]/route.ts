import { NextRequest, NextResponse } from "next/server";
import { requireRecordApiKey } from "@/lib/publicApi";
import { prisma } from "@/lib/prisma";
import {
  CONSENT_VERSION, GUEST_MESSAGE_MAX, GUEST_PHOTO_MAX, parseGuestPhotos, cleanText, digitsOnly, findByCode, hashIp, newEntryToken, publicInfo, validPhone, writeState,
} from "@/lib/guestbook";

export const dynamic = "force-dynamic";

// 하객 방명록 화면·태블릿 화면 (홈페이지 /g/<code>). 개인정보 없이 이름·날짜·사진과 작성 수만 돌려준다.
export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const g = await findByCode(params.code);
  if (!g || g.reservation.status === "취소") return NextResponse.json({ state: "not_found" }, { status: 404 });
  const count = await prisma.guestbookEntry.count({ where: { guestbookId: g.id } });
  return NextResponse.json({ state: "ok", write: writeState(g.reservation), count, ...publicInfo(g) });
}

const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_IP = 20;
const MAX_ENTRIES = 2000;

// 하객이 방명록을 남긴다. 같은 번호로 다시 남기면 그 줄을 고친다.
export async function POST(req: NextRequest, { params }: { params: { code: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const g = await findByCode(params.code);
  if (!g) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const state = writeState(g.reservation);
  if (state !== "open") return NextResponse.json({ error: state === "before" ? "before" : "closed" }, { status: 409 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const side = body.side === "신랑측" || body.side === "신부측" ? body.side : "";
  const name = cleanText(body.name, 20).replace(/\n/g, " ");
  const message = cleanText(body.message, GUEST_MESSAGE_MAX);
  const privacy = body.privacy === true;
  const marketing = body.marketing === true;
  const rawPhone = digitsOnly(String(body.phone ?? ""));
  if (!side) return NextResponse.json({ error: "side", message: "신랑측·신부측을 골라 주세요." }, { status: 400 });
  if (!name) return NextResponse.json({ error: "name", message: "이름을 적어 주세요." }, { status: 400 });
  // 개인정보 수집·이용 동의와 휴대폰 번호는 필수 (2026-12-06 루리 결정, 동의 문구 버전 2026-12-06b)
  if (!validPhone(rawPhone)) return NextResponse.json({ error: "phone", message: rawPhone ? "휴대폰 번호를 확인해 주세요." : "휴대폰 번호를 적어 주세요." }, { status: 400 });
  if (!privacy) return NextResponse.json({ error: "consent_required", message: "[필수] 개인정보 수집·이용에 동의해 주세요." }, { status: 400 });
  const phone = rawPhone;

  const ipHash = hashIp(String(body.ip ?? ""));
  const since = new Date(Date.now() - WINDOW_MS);
  if (ipHash && (await prisma.guestbookEntry.count({ where: { guestbookId: g.id, ipHash, createdAt: { gte: since } } })) >= MAX_PER_IP) {
    return NextResponse.json({ error: "rate", message: "잠시 후 다시 남겨 주세요." }, { status: 429 });
  }
  if ((await prisma.guestbookEntry.count({ where: { guestbookId: g.id } })) >= MAX_ENTRIES) {
    return NextResponse.json({ error: "full", message: "방명록이 가득 찼어요." }, { status: 409 });
  }

  const now = new Date();
  const data = {
    side, name, phone, message, ipHash,
    privacyConsentAt: privacy ? now : null,
    marketingConsentAt: marketing ? now : null,
    consentVersion: CONSENT_VERSION,
  };
  const existing = phone ? await prisma.guestbookEntry.findFirst({ where: { guestbookId: g.id, phone }, orderBy: { createdAt: "desc" } }) : null;
  let token: string;
  let photoCount = 0;
  if (existing) {
    token = existing.token;
    photoCount = parseGuestPhotos(existing.photos).length;
    await prisma.guestbookEntry.update({
      where: { id: existing.id },
      // 이미 받은 동의는 유지하고(철회는 따로), 새로 체크한 동의만 더한다
      data: { ...data, privacyConsentAt: existing.privacyConsentAt ?? data.privacyConsentAt, marketingConsentAt: existing.marketingConsentAt ?? data.marketingConsentAt },
    });
  } else {
    token = newEntryToken();
    await prisma.guestbookEntry.create({ data: { ...data, guestbookId: g.id, token } });
  }
  // token: 이어서 예식 사진을 올릴 때 쓴다 (하객 본인의 감사 페이지 주소와 같은 값)
  return NextResponse.json({ ok: true, name, token, photoCount, photoMax: GUEST_PHOTO_MAX });
}
