"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { readJsonError } from "@/lib/ndjson";
import { PRODUCTS, type ProductKey } from "@/lib/domain";
import type { AdminPayment } from "@/lib/admin-payments";

const STATUS: Record<string, string> = {
  done: "결제 완료",
  partially_canceled: "부분 취소",
  canceled: "취소됨",
  ready: "결제 대기",
  failed: "실패",
};
const CANCEL_STATUS: Record<string, string> = {
  pending: "진행 중",
  done: "취소됨",
  requested: "취소 요청 접수",
  failed: "실패",
};

function formatDate(iso: string | null) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }).format(
    new Date(iso),
  );
}

function won(n: number) {
  return `${n.toLocaleString()}원`;
}

// 개발자 도구: 페이앱 결제 취소(환불). 환불 금액은 환불정책(/refund) 기준으로 제안하고, 개발자가 확인해 고친다.
export function PaymentCancelTool() {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [payments, setPayments] = useState<AdminPayment[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<"cancel" | "request">("cancel");
  const [price, setPrice] = useState(0);
  const [credits, setCredits] = useState(0);
  const [memo, setMemo] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const selected = payments.find((p) => p.orderId === selectedId) ?? null;
  const cancelable = selected ? selected.amount - selected.canceledAmount : 0;
  const canCancel = !!selected && selected.mulNo !== null && ["done", "partially_canceled"].includes(selected.status);

  function select(p: AdminPayment) {
    setSelectedId(p.orderId);
    setMode("cancel");
    const within = p.refund.daysSincePaid !== null && p.refund.daysSincePaid <= 7;
    setPrice(within ? p.refund.within7 : p.refund.after7);
    setCredits(p.lot?.remaining ?? 0);
    setMemo("고객 요청 환불");
    setMessage(null);
  }

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setSearching(true);
    setSearchError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/payments?q=${encodeURIComponent(query.trim())}`);
      if (!res.ok) {
        setSearchError((await readJsonError(res)).message);
        setPayments([]);
        return;
      }
      const data = (await res.json()) as { payments: AdminPayment[] };
      setPayments(data.payments);
      setSelectedId(null);
      if (data.payments.length === 0) setSearchError("결제 내역이 없어요.");
      else if (data.payments.length === 1) select(data.payments[0]);
    } catch {
      setSearchError("찾지 못했어요. 다시 시도해 주세요.");
    } finally {
      setSearching(false);
    }
  }

  async function cancel() {
    if (!selected) return;
    const label = mode === "request" ? "취소 요청" : price === selected.amount ? "전체 취소" : "부분 취소";
    const ok = window.confirm(
      `${selected.email ?? "(탈퇴한 사용자)"} 의 결제 ${won(selected.amount)} 중 ${won(price)}을 ${label}하고 크레딧 ${credits}건을 회수할까요?\n카드 취소는 되돌릴 수 없어요.`,
    );
    if (!ok) return;
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/payments/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: selected.orderId, mode, cancelPrice: price, credits, memo: memo.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { payments?: AdminPayment[]; error?: string };
      if (data.payments) setPayments((list) => list.map((p) => data.payments!.find((n) => n.orderId === p.orderId) ?? p));
      if (!res.ok) {
        setMessage({ ok: false, text: data.error ?? (await readJsonError(res)).message });
        return;
      }
      setMessage({
        ok: true,
        text:
          mode === "request"
            ? `✓ 취소 요청을 접수했어요 (${won(price)}). 정산금을 돌려준 뒤 페이앱이 실제로 취소하면 결제 상태가 바뀌어요.`
            : `✓ ${won(price)}을 취소했어요. 크레딧 ${credits}건을 회수했어요.`,
      });
    } catch {
      setMessage({ ok: false, text: "요청이 끊겼어요. 결제를 다시 찾아 상태를 확인해 주세요." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <h2 className="mb-1.5 mt-12 font-display text-[26px] font-light tracking-[-0.03em]">결제 취소 (환불)</h2>
      <p className="text-sm text-muted-foreground">
        구매자 로그인 이메일이나 주문번호로 찾아요. 환불은 페이앱 판매자 사이트가 아니라 여기서 해야 크레딧이 함께 회수돼요.
      </p>

      <form onSubmit={search} className="mt-4 flex gap-2">
        <Input
          required
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="friend@gmail.com 또는 ord-…"
          aria-label="이메일 또는 주문번호"
          className="h-11 flex-1 rounded-xl px-3.5"
        />
        <Button type="submit" className="h-11 rounded-xl px-5" disabled={searching}>
          {searching && <Loader2 className="animate-spin" />}찾기
        </Button>
      </form>
      {searchError && <p className="mt-2.5 text-sm text-destructive">{searchError}</p>}

      {payments.length > 0 && (
        <ul className="mt-4 border-t text-sm">
          {payments.map((p) => {
            const product = PRODUCTS[p.product as ProductKey];
            return (
              <li key={p.orderId}>
                <button
                  type="button"
                  onClick={() => select(p)}
                  className={`grid w-full grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 border-b px-2 py-3 text-left hover:bg-muted/50 ${
                    p.orderId === selectedId ? "bg-muted" : ""
                  }`}
                >
                  <span className="min-w-0 truncate">
                    {formatDate(p.approvedAt ?? p.createdAt)} · {product?.title ?? p.product} {p.creditsAdded}건
                  </span>
                  <span className="font-mono">{won(p.amount)}</span>
                  <span className="min-w-0 truncate text-[12.5px] text-muted-foreground">{p.email ?? "(탈퇴한 사용자)"}</span>
                  <span className="text-[12.5px] text-muted-foreground">{STATUS[p.status] ?? p.status}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {selected && (
        <section className="mt-4 rounded-[20px] border p-6 text-sm">
          <dl className="grid grid-cols-[120px_1fr] gap-x-4 gap-y-1.5">
            <dt className="text-muted-foreground">주문번호</dt>
            <dd className="break-all font-mono text-[12.5px]">{selected.orderId}</dd>
            <dt className="text-muted-foreground">페이앱 결제요청번호</dt>
            <dd className="font-mono text-[12.5px]">{selected.mulNo ?? "— (페이앱 결제 아님)"}</dd>
            <dt className="text-muted-foreground">결제</dt>
            <dd>
              {won(selected.amount)} · {formatDate(selected.approvedAt)}
              {selected.refund.daysSincePaid !== null && ` (결제 후 ${selected.refund.daysSincePaid}일)`}
            </dd>
            <dt className="text-muted-foreground">크레딧</dt>
            <dd>
              {selected.lot
                ? `받은 ${selected.creditsAdded}건 · 쓴 ${selected.creditsUsed ?? "?"}건 · 남은 ${selected.lot.remaining}건${
                    selected.lot.expired ? ` · 기한 지남 ${selected.lot.expired}건` : ""
                  }`
                : "크레딧 묶음 없음 (탈퇴했거나 지급 전)"}
            </dd>
            <dt className="text-muted-foreground">이미 취소한 금액</dt>
            <dd>{won(selected.canceledAmount)}</dd>
          </dl>

          {selected.cancels.length > 0 && (
            <ul className="mt-4 space-y-1 border-t pt-3 text-[12.5px] text-muted-foreground">
              {selected.cancels.map((c) => (
                <li key={c.id}>
                  {formatDate(c.createdAt)} · {c.mode === "request" ? "취소 요청" : "취소"} {won(c.cancelPrice)} · 크레딧{" "}
                  {c.creditsRevoked}건 회수 · {CANCEL_STATUS[c.status] ?? c.status}
                  {c.source === "payapp" && " (페이앱에서 직접 취소)"}
                  {c.errorMessage && ` — ${c.errorMessage}`}
                </li>
              ))}
            </ul>
          )}

          {canCancel ? (
            <div className="mt-5 grid gap-4 border-t pt-5">
              <div>
                <p className="mb-2 text-[13px] font-semibold">환불정책 기준 제안</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setPrice(selected.refund.within7)}>
                    7일 이내 (수수료 없음) {won(selected.refund.within7)}
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setPrice(selected.refund.after7)}>
                    7일 지난 뒤 (10% 수수료) {won(selected.refund.after7)}
                  </Button>
                </div>
                <p className="mt-1.5 text-[12.5px] text-muted-foreground">
                  7일 이내인지는 환불 신청 메일이 도착한 날 기준이에요. 금액은 직접 고칠 수 있어요.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5">
                  <span className="text-[13px] font-semibold">취소 금액 (최대 {won(cancelable)})</span>
                  <Input
                    inputMode="numeric"
                    value={price}
                    onChange={(e) => setPrice(Math.max(0, parseInt(e.target.value.replace(/\D/g, "") || "0", 10)))}
                    className="h-11 rounded-xl px-3.5 font-mono"
                  />
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[13px] font-semibold">회수할 크레딧 (남은 {selected.lot?.remaining ?? 0}건 중)</span>
                  <Input
                    inputMode="numeric"
                    value={credits}
                    onChange={(e) => setCredits(Math.max(0, parseInt(e.target.value.replace(/\D/g, "") || "0", 10)))}
                    className="h-11 rounded-xl px-3.5 font-mono"
                  />
                </label>
              </div>
              <label className="grid gap-1.5">
                <span className="text-[13px] font-semibold">취소 사유 (페이앱에 함께 전달돼요)</span>
                <Input value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={100} className="h-11 rounded-xl px-3.5" />
              </label>
              <fieldset className="grid gap-1.5">
                <legend className="mb-1.5 text-[13px] font-semibold">취소 방식</legend>
                <label className="flex items-start gap-2">
                  <input type="radio" name="cancel-mode" checked={mode === "cancel"} onChange={() => setMode("cancel")} className="mt-1" />
                  <span>
                    결제 취소 <span className="text-muted-foreground">— 판매자 정산 전. 바로 카드 승인이 취소돼요.</span>
                  </span>
                </label>
                <label className="flex items-start gap-2">
                  <input type="radio" name="cancel-mode" checked={mode === "request"} onChange={() => setMode("request")} className="mt-1" />
                  <span>
                    취소 요청 (정산 후){" "}
                    <span className="text-muted-foreground">
                      — 판매자 정산이 끝난 결제. 페이앱에 정산금을 돌려준 뒤 취소돼요. 크레딧은 지금 회수돼요.
                    </span>
                  </span>
                </label>
              </fieldset>
              <div className="flex justify-end">
                <Button
                  className="h-11 rounded-xl px-5"
                  variant="destructive"
                  onClick={cancel}
                  disabled={submitting || price < 1 || price > cancelable || !memo.trim()}
                >
                  {submitting && <Loader2 className="animate-spin" />}
                  {won(price)} {mode === "request" ? "취소 요청" : "취소"}하기
                </Button>
              </div>
            </div>
          ) : (
            <p className="mt-5 border-t pt-4 text-muted-foreground">
              {selected.mulNo === null ? "페이앱 결제가 아니라서 취소할 수 없어요." : "더 취소할 수 없는 상태예요."}
            </p>
          )}
          {message && (
            <p className={`mt-4 rounded-xl px-3.5 py-3 ${message.ok ? "bg-muted" : "bg-destructive/10 text-destructive"}`}>
              {message.text}
            </p>
          )}
        </section>
      )}
    </>
  );
}
