"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { loadTossPayments } from "@tosspayments/tosspayments-sdk";
import { Button } from "@/components/ui/button";
import { BEST_PRODUCT, PRODUCTS, type ProductKey } from "@/lib/domain";
import { readJsonError } from "@/lib/ndjson";
import { cn } from "@/lib/utils";

type Prepared = { orderId: string; orderName: string; amount: number; customerKey: string };

export function BuyButtons({ next }: { next: string }) {
  const [pending, setPending] = useState<ProductKey | null>(null);
  // 결제 전 구매조건 확인 동의 (전자상거래법 제8조: 결제 전에 주문 내용을 확인받는다)
  const [agreed, setAgreed] = useState(false);
  const agreeRef = useRef<HTMLInputElement>(null);
  const clientKey = process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY;

  async function buy(product: ProductKey) {
    if (!clientKey) {
      toast.error("결제 키(NEXT_PUBLIC_TOSS_CLIENT_KEY)가 설정되지 않았어요.");
      return;
    }
    if (!agreed) {
      toast.error("구매조건을 확인하고 결제 진행에 동의해 주세요.");
      agreeRef.current?.focus();
      return;
    }
    setPending(product);
    try {
      // 1) 서버에 주문 기록 (금액은 서버가 정함)
      const res = await fetch("/api/payments/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product }),
      });
      if (!res.ok) {
        toast.error((await readJsonError(res)).message);
        setPending(null);
        return;
      }
      const order = (await res.json()) as Prepared;

      // 2) 토스 결제창 열기 → 성공하면 successUrl 로 이동해 서버가 승인
      const toss = await loadTossPayments(clientKey);
      const payment = toss.payment({ customerKey: order.customerKey });
      const back = encodeURIComponent(next);
      await payment.requestPayment({
        method: "CARD",
        amount: { currency: "KRW", value: order.amount },
        orderId: order.orderId,
        orderName: order.orderName,
        successUrl: `${window.location.origin}/credits/success?next=${back}`,
        failUrl: `${window.location.origin}/credits/fail?next=${back}`,
        card: { useEscrow: false, flowMode: "DEFAULT", useCardPoint: false, useAppCardOnly: false },
      });
    } catch (err) {
      setPending(null);
      // 사용자가 결제창을 닫은 경우는 오류가 아니다
      const { code, message } = (err ?? {}) as { code?: string; message?: string };
      if (code === "USER_CANCEL") return;
      // 원인을 알 수 있게 전체 오류를 남기고, 토스트에도 코드와 내용을 보여 준다
      console.error("[payments] 결제 요청 실패", err);
      toast.error("결제를 시작하지 못했어요. 다시 시도해 주세요.", {
        description: `${code ?? "UNKNOWN"}: ${message ?? String(err)}`,
      });
    }
  }

  return (
    <div>
      {!clientKey && (
        <p className="mb-5 rounded-2xl border border-dashed border-line-strong px-4 py-3 text-sm text-ink-2">
          결제를 준비하고 있어요. 지금은 크레딧을 구매할 수 없어요.
        </p>
      )}
      <label className="mb-5 flex cursor-pointer items-start gap-3 rounded-2xl border px-4 py-3.5 text-sm has-checked:border-foreground">
        <input
          ref={agreeRef}
          type="checkbox"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          aria-label="구매조건 확인 및 결제 진행 동의 (필수)"
          className="peer sr-only"
        />
        <span className="mt-0.5 grid size-4 shrink-0 place-items-center border border-muted-foreground peer-checked:border-foreground peer-checked:bg-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-foreground/30">
          <Check className="size-3 text-background" strokeWidth={3} />
        </span>
        <span>
          <span className="font-medium">구매조건 확인 및 결제 진행 동의 (필수)</span>
          <span className="mt-1 block leading-6 text-muted-foreground">
            상품, 금액, 크레딧 사용 기한, 환불 조건을 확인했으며 결제 진행에 동의해요.{" "}
            <Link href="/pricing" target="_blank" className="whitespace-nowrap underline underline-offset-4 hover:text-foreground">
              요금 안내
            </Link>{" "}
            ·{" "}
            <Link href="/terms" target="_blank" className="whitespace-nowrap underline underline-offset-4 hover:text-foreground">
              이용약관
            </Link>{" "}
            ·{" "}
            <Link href="/refund" target="_blank" className="whitespace-nowrap underline underline-offset-4 hover:text-foreground">
              환불정책
            </Link>
          </span>
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        {(Object.keys(PRODUCTS) as ProductKey[]).map((key) => {
          const p = PRODUCTS[key];
          const best = key === BEST_PRODUCT;
          return (
            <div key={key} className={cn("relative rounded-[20px] border p-6", best && "border-foreground")}>
              {best && (
                <span className="mono-label absolute -top-2.5 right-5 rounded-full bg-foreground px-2.5 py-1 text-[10px] text-background">
                  건당 {Math.round(p.amount / p.credits).toLocaleString()}원
                </span>
              )}
              <p className="mono-label text-muted-foreground">{p.title} · 크레딧 {p.credits}건</p>
              <p className="mt-3 font-display text-4xl font-extralight tracking-[-0.04em]">{p.amount.toLocaleString()}원</p>
              <p className="mt-2 text-sm text-muted-foreground">프로젝트 {p.credits}개의 작업 단계 + CLAUDE.md 열기</p>
              {/* 서비스 제공기간은 상품 설명에서 바로 보여야 한다 (카드사 심사) */}
              <p className="mt-1 text-sm text-muted-foreground">사용 기한: 결제일로부터 12개월</p>
              <Button
                onClick={() => buy(key)}
                disabled={pending !== null || !clientKey}
                variant={best ? "default" : "outline"}
                size="lg"
                className="mt-6 w-full"
              >
                {pending === key && <Loader2 className="animate-spin" />}
                {clientKey ? `${p.credits}건 결제하기` : "결제 준비 중"}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
