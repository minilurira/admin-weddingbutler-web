// 손익관리 비용 증빙 파일(사진·PDF) 저장소: 홈페이지 Supabase Storage의 비공개 버킷.
// 파일은 브라우저가 서명된 업로드 주소로 Supabase에 바로 올리고(Vercel 요청 용량 제한을 피한다),
// DB(FinanceCost.receipts)에는 경로·이름·형식·크기만 JSON으로 저장한다. 볼 때는 1시간짜리 서명 주소를 만든다.
// DB 연결을 쓰지 않는다 — Supabase Storage REST만 호출한다.

export const RECEIPT_BUCKET = "finance-receipts";
export const RECEIPT_MAX_FILES = 5;
export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;

export interface Receipt {
  path: string;
  name: string;
  type: string;
  size: number;
}

/** 우리가 만든 경로만 받는다: costs/YYYYMM/<랜덤>.<확장자> */
export const RECEIPT_PATH = /^costs\/\d{6}\/[a-z0-9]{16,40}\.(jpg|jpeg|png|webp|gif|heic|heif|pdf)$/;

const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "image/heic": "heic", "image/heif": "heif", "application/pdf": "pdf",
};

/** 파일 이름·형식에서 저장할 확장자를 고른다. 사진·PDF가 아니면 null. */
export function receiptExt(name: string, type: string): string | null {
  const byType = EXT_BY_TYPE[type.toLowerCase()];
  if (byType) return byType;
  const m = /\.([a-z0-9]+)$/i.exec(name);
  const ext = m?.[1].toLowerCase() ?? "";
  return ["jpg", "jpeg", "png", "webp", "gif", "heic", "heif", "pdf"].includes(ext) ? (ext === "jpeg" ? "jpg" : ext) : null;
}

export function parseReceipts(raw: string | null | undefined): Receipt[] {
  try {
    const arr = JSON.parse(raw || "[]");
    if (!Array.isArray(arr)) return [];
    return arr.filter((r): r is Receipt => r && typeof r.path === "string" && RECEIPT_PATH.test(r.path))
      .map((r) => ({ path: r.path, name: String(r.name ?? "").slice(0, 120), type: String(r.type ?? ""), size: Number(r.size) || 0 }));
  } catch {
    return [];
  }
}

function config() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) throw new Error("증빙 저장소(Supabase) 설정이 없습니다. SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY 를 확인해 주세요.");
  return { url, key };
}

async function storage(path: string, init: RequestInit = {}) {
  const { url, key } = config();
  return fetch(`${url}/storage/v1/${path}`, {
    ...init,
    cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...init.headers },
  });
}

let bucketReady: Promise<void> | null = null;

/** 비공개 버킷이 없으면 만든다(처음 한 번). */
function ensureBucket(): Promise<void> {
  if (!bucketReady) {
    bucketReady = (async () => {
      const got = await storage(`bucket/${RECEIPT_BUCKET}`);
      if (got.ok) return;
      const made = await storage("bucket", {
        method: "POST",
        body: JSON.stringify({ id: RECEIPT_BUCKET, name: RECEIPT_BUCKET, public: false, file_size_limit: RECEIPT_MAX_BYTES }),
      });
      if (!made.ok) {
        const body = await made.text();
        if (!/already exists|Duplicate/i.test(body)) throw new Error(`증빙 저장소를 만들지 못했습니다. (${made.status})`);
      }
    })().catch((e) => {
      bucketReady = null;
      throw e;
    });
  }
  return bucketReady;
}

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");

/** 파일마다 새 경로와 서명된 업로드 주소를 만든다(2시간 유효). 브라우저는 그 주소로 PUT 한다. */
export async function createReceiptUploads(files: { name: string; type: string; size: number }[]) {
  await ensureBucket();
  const now = new Date(Date.now() + 9 * 3600 * 1000);
  const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const { url } = config();
  return Promise.all(files.map(async (f) => {
    const ext = receiptExt(f.name, f.type);
    if (!ext) throw new Error(`사진이나 PDF만 올릴 수 있습니다: ${f.name}`);
    if (!(f.size > 0) || f.size > RECEIPT_MAX_BYTES) throw new Error(`파일은 5MB까지 올릴 수 있습니다: ${f.name}`);
    const path = `costs/${ym}/${randomId()}.${ext}`;
    const res = await storage(`object/upload/sign/${RECEIPT_BUCKET}/${path}`, { method: "POST", body: "{}" });
    if (!res.ok) throw new Error(`업로드 주소를 만들지 못했습니다. (${res.status})`);
    const data = (await res.json()) as { url?: string };
    if (!data.url) throw new Error("업로드 주소를 만들지 못했습니다.");
    return { path, uploadUrl: `${url}/storage/v1${data.url}` };
  }));
}

/** 올라간 파일인지 확인한다(업로드 전에 저장하는 일을 막는다). */
export async function receiptExists(path: string): Promise<boolean> {
  const res = await storage(`object/info/authenticated/${RECEIPT_BUCKET}/${path}`);
  if (res.ok) return true;
  // 일부 Storage 버전은 info 경로가 없다 → 목록 조회로 확인
  const dir = path.slice(0, path.lastIndexOf("/"));
  const file = path.slice(path.lastIndexOf("/") + 1);
  const list = await storage(`object/list/${RECEIPT_BUCKET}`, { method: "POST", body: JSON.stringify({ prefix: dir, search: file, limit: 5 }) });
  if (!list.ok) return false;
  const rows = (await list.json()) as { name: string }[];
  return rows.some((r) => r.name === file);
}

/** 볼 수 있는 임시 주소(1시간). */
export async function signReceiptUrls(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { url } = config();
  const res = await storage(`object/sign/${RECEIPT_BUCKET}`, { method: "POST", body: JSON.stringify({ expiresIn: 3600, paths }) });
  if (!res.ok) throw new Error(`증빙 파일을 열지 못했습니다. (${res.status})`);
  const rows = (await res.json()) as { path: string; signedURL?: string | null }[];
  return Object.fromEntries(rows.filter((r) => r.signedURL).map((r) => [r.path, `${url}/storage/v1${r.signedURL}`]));
}

/** 파일을 지운다. 실패해도 비용 처리는 계속한다(남은 파일은 비공개라 노출되지 않는다). */
export async function removeReceipts(paths: string[]) {
  if (!paths.length) return;
  try {
    const res = await storage(`object/${RECEIPT_BUCKET}`, { method: "DELETE", body: JSON.stringify({ prefixes: paths }) });
    if (!res.ok) console.error("[receipts] remove failed", res.status, await res.text());
  } catch (e) {
    console.error("[receipts] remove failed", e);
  }
}
