import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { findUsersByEmail } from "@/lib/admin-grants";
import { PRODUCTS } from "@/lib/domain";

// 개발자 도구 "결제 취소(환불)" 화면과 API 가 함께 쓰는 형태

export const ORDER_ID_RE = /^ord-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type AdminPaymentCancel = {
  id: string;
  createdAt: string;
  source: "admin" | "payapp";
  mode: "cancel" | "request";
  cancelPrice: number;
  creditsRevoked: number;
  memo: string | null;
  status: "pending" | "done" | "requested" | "failed";
  errorMessage: string | null;
};

export type AdminPayment = {
  orderId: string;
  email: string | null;
  product: string;
  amount: number;
  creditsAdded: number;
  status: string;
  createdAt: string;
  approvedAt: string | null;
  mulNo: number | null;
  // 이 결제로 받은 크레딧 묶음 (탈퇴했거나 지급 전이면 null)
  lot: { remaining: number; expired: number; expiresAt: string | null } | null;
  creditsUsed: number | null;
  // 이미 취소(요청)한 금액 합계 (실패 제외)
  canceledAmount: number;
  cancels: AdminPaymentCancel[];
  // 환불정책(/refund) 기준 제안 금액
  refund: { remainingAmount: number; within7: number; after7: number; daysSincePaid: number | null };
};

type PaymentRow = {
  id: string;
  user_id: string | null;
  order_id: string;
  product: string;
  amount: number;
  credits_added: number;
  status: string;
  created_at: string;
  approved_at: string | null;
  payapp_mul_no: number | null;
};

type LotRow = { source_id: string; remaining: number; expired: number; expires_at: string | null };

type CancelRow = {
  id: string;
  payment_id: string;
  created_at: string;
  source: AdminPaymentCancel["source"];
  mode: AdminPaymentCancel["mode"];
  cancel_price: number;
  credits_revoked: number;
  memo: string | null;
  status: AdminPaymentCancel["status"];
  error_message: string | null;
};

const PAYMENT_COLUMNS = "id, user_id, order_id, product, amount, credits_added, status, created_at, approved_at, payapp_mul_no";

// 한국 날짜 기준으로 결제일부터 며칠 지났는지
function daysSince(iso: string | null) {
  if (!iso) return null;
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d);
  return Math.round((Date.parse(day(new Date())) - Date.parse(day(new Date(iso)))) / 86_400_000);
}

// 이메일 또는 주문번호로 결제 찾기 (최근 20건)
export async function findPayments(query: string): Promise<AdminPayment[]> {
  const admin = createAdminClient();
  const q = query.trim();
  let rows: PaymentRow[] = [];
  const emails = new Map<string, string>();

  if (ORDER_ID_RE.test(q)) {
    const { data, error } = await admin.from("payments").select(PAYMENT_COLUMNS).eq("order_id", q).limit(1);
    if (error) throw error;
    rows = (data ?? []) as PaymentRow[];
    const userId = rows[0]?.user_id;
    if (userId) {
      const { data: u } = await admin.auth.admin.getUserById(userId);
      if (u.user?.email) emails.set(userId, u.user.email);
    }
  } else {
    const users = await findUsersByEmail(q);
    if (users.length === 0) return [];
    users.forEach((u) => emails.set(u.id, u.email));
    const { data, error } = await admin
      .from("payments")
      .select(PAYMENT_COLUMNS)
      .in("user_id", users.map((u) => u.id))
      .in("status", ["done", "partially_canceled", "canceled"])
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw error;
    rows = (data ?? []) as PaymentRow[];
  }
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id);
  const [{ data: lots, error: lotError }, { data: cancels, error: cancelError }] = await Promise.all([
    admin.from("credit_lots").select("source_id, remaining, expired, expires_at").eq("source", "payment").in("source_id", ids),
    admin
      .from("payment_cancels")
      .select("id, payment_id, created_at, source, mode, cancel_price, credits_revoked, memo, status, error_message")
      .in("payment_id", ids)
      .order("created_at", { ascending: false }),
  ]);
  if (lotError) throw lotError;
  if (cancelError) throw cancelError;

  const unitPrice = PRODUCTS.credit_1.amount; // 환불정책: 쓴 건수 × 1건 정가
  return rows.map((r) => {
    const lotRow = ((lots ?? []) as LotRow[]).find((l) => l.source_id === r.id) ?? null;
    const myCancels = ((cancels ?? []) as CancelRow[]).filter((c) => c.payment_id === r.id);
    const active = myCancels.filter((c) => c.status !== "failed");
    const canceledAmount = active.reduce((sum, c) => sum + c.cancel_price, 0);
    const revoked = active.reduce((sum, c) => sum + c.credits_revoked, 0);
    const creditsUsed = lotRow ? r.credits_added - lotRow.remaining - lotRow.expired - revoked : null;
    const expired = !!lotRow?.expires_at && Date.parse(lotRow.expires_at) <= Date.now();

    // 남은 금액: 한 건도 안 썼으면 결제 금액 전액, 일부 썼으면 결제 금액 − 쓴 건수 × 1건 정가. 기한이 지났으면 0.
    let remainingAmount = 0;
    if (lotRow && !expired && lotRow.remaining > 0) {
      remainingAmount = creditsUsed === 0 ? r.amount : Math.max(0, r.amount - (creditsUsed ?? 0) * unitPrice);
    }
    remainingAmount = Math.max(0, Math.min(remainingAmount, r.amount - canceledAmount));

    return {
      orderId: r.order_id,
      email: r.user_id ? (emails.get(r.user_id) ?? null) : null,
      product: r.product,
      amount: r.amount,
      creditsAdded: r.credits_added,
      status: r.status,
      createdAt: r.created_at,
      approvedAt: r.approved_at,
      mulNo: r.payapp_mul_no,
      lot: lotRow ? { remaining: lotRow.remaining, expired: lotRow.expired, expiresAt: lotRow.expires_at } : null,
      creditsUsed,
      canceledAmount,
      cancels: myCancels.map((c) => ({
        id: c.id,
        createdAt: c.created_at,
        source: c.source,
        mode: c.mode,
        cancelPrice: c.cancel_price,
        creditsRevoked: c.credits_revoked,
        memo: c.memo,
        status: c.status,
        errorMessage: c.error_message,
      })),
      refund: {
        remainingAmount,
        within7: remainingAmount,
        // 7일이 지난 뒤: 남은 금액에서 10% 수수료를 뺀다
        after7: Math.round((remainingAmount * 9) / 10),
        daysSincePaid: daysSince(r.approved_at),
      },
    };
  });
}
