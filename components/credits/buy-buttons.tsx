"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BEST_PRODUCT, PRODUCTS, type ProductKey } from "@/lib/domain";
import { readJsonError } from "@/lib/ndjson";
import { formatPhone, normalizePhone } from "@/lib/phone";
import { cn } from "@/lib/utils";

// ready: 서버에 페이앱 연동 값이 모두 있는지 (없으면 "결제 준비 중")
export function BuyButtons({ next, ready }: { next: string; ready: boolean }) {
  const [pending, setPending] = useState<ProductKey | null>(null);
  // 결제 전 구매조건 확인 동의 (전자상거래법 제8조: 결제 전에 주문 내용을 확인받는다)
  const [agreed, setAgreed] = useState(false);
  const agreeRef = useRef<HTMLInputElement>(null);
  // 페이앱 결제 요청에 꼭 필요한 구매자 휴대폰 번호
  const [phone, setPhone] = useState("");
  const [phoneTouched, setPhoneTouched] = useState(false);
  const phoneRef = useRef<HTMLInputElement>(null);
  const phoneValid = normalizePhone(phone) !== null;
  const phoneError = phoneTouched && phone !== "" && !phoneValid;

  async function buy(product: ProductKey) {
    if (!phoneValid) {
      setPhoneTouched(true);
      toast.error("휴대폰 번호를 010-1234-5678 형식으로 입력해 주세요.");
      phoneRef.current?.focus();
      return;
    }
    if (!agreed) {
      toast.error("구매조건을 확인하고 결제 진행에 동의해 주세요.");
      agreeRef.current?.focus();
      return;
    }
    setPending(product);
    try {
      // 서버가 주문을 기록하고 페이앱에 결제를 요청한다 (금액은 서버가 정함) → 돌려받은 결제창 주소로 이동
      const res = await fetch("/api/payments/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product, phone, next }),
      });
      if (!res.ok) {
        const { message, code } = await readJsonError(res);
        console.error("[payments] 결제 요청 실패", code, message);
        toast.error(message);
        setPending(null);
        return;
      }
      const { payUrl } = (await res.json()) as { payUrl: string };
      window.location.assign(payUrl);
    } catch (err) {
      setPending(null);
      console.error("[payments] 결제 요청 실패", err);
      toast.error("결제를 시작하지 못했어요. 다시 시도해 주세요.");
    }
  }

  return (
    <div>
      {!ready && (
        <p className="mb-5 rounded-2xl border border-dashed border-line-strong px-4 py-3 text-sm text-ink-2">
          결제를 준비하고 있어요. 지금은 크레딧을 구매할 수 없어요.
        </p>
      )}
      <div className="mb-4 rounded-2xl border px-4 py-3.5">
        <label htmlFor="buyer-phone" className="text-sm font-medium">
          휴대폰 번호 (필수)
        </label>
        <Input
          ref={phoneRef}
          id="buyer-phone"
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          value={phone}
          onChange={(e) => setPhone(formatPhone(e.target.value))}
          onBlur={() => setPhoneTouched(true)}
          placeholder="010-1234-5678"
          aria-invalid={phoneError}
          aria-describedby="buyer-phone-help"
          className="mt-2 h-11 max-w-xs rounded-xl px-3.5"
        />
        {phoneError && <p className="mt-1.5 text-sm text-destructive">010-1234-5678 형식으로 입력해 주세요.</p>}
        <p id="buyer-phone-help" className="mt-2 text-[13px] leading-5 text-muted-foreground">
          수집 목적: 결제대행사 페이앱에 결제를 요청하고 결제창에서 결제를 확인하는 데 써요. 페이앱에만 전달하고 dot.PRD는
          저장하지 않아요.{" "}
          <Link href="/privacy" target="_blank" className="whitespace-nowrap underline underline-offset-4 hover:text-foreground">
            개인정보처리방침
          </Link>
        </p>
      </div>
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
                disabled={pending !== null || !ready}
                variant={best ? "default" : "outline"}
                size="lg"
                className="mt-6 w-full"
              >
                {pending === key && <Loader2 className="animate-spin" />}
                {ready ? `${p.credits}건 결제하기` : "결제 준비 중"}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
