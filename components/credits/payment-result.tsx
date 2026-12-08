"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

// 결제 완료 알림(결제통보)은 화면이 열린 뒤에 도착할 수 있다.
// "대기"이면 3초마다 서버에 주문 상태를 다시 물어본다(최대 1분). 화면은 상태를 보여 주기만 한다.
const RETRY_MS = 3000;
const MAX_TRIES = 20;

export function PaymentResult({
  done,
  creditsAdded,
  credits,
  next,
}: {
  done: boolean;
  creditsAdded: number;
  credits: number;
  next: string;
}) {
  const router = useRouter();
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (done || tries >= MAX_TRIES) return;
    const timer = setTimeout(() => {
      router.refresh(); // 서버 화면(주문 상태·헤더 크레딧)을 다시 그린다
      setTries((n) => n + 1);
    }, RETRY_MS);
    return () => clearTimeout(timer);
  }, [done, tries, router]);

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="w-full max-w-sm rounded-[20px] border px-7 pb-7 pt-8 text-center" aria-live="polite">
        {done ? (
          <>
            <CircleCheck className="mx-auto size-9 text-foreground" />
            <p className="mt-4 font-display text-2xl font-light tracking-[-0.03em]">결제 완료</p>
            <p className="mt-1 text-sm text-muted-foreground">
              크레딧 {creditsAdded}건이 충전됐어요 · 남은 크레딧 {credits}건
            </p>
            <Button asChild className="mt-6 w-full">
              {/* 헤더의 크레딧 숫자도 새로 그리도록 전체 이동 */}
              <a href={next}>{next.startsWith("/p/") ? "프로젝트로 돌아가기" : "확인"}</a>
            </Button>
          </>
        ) : (
          <>
            <Loader2 className={tries < MAX_TRIES ? "mx-auto size-8 animate-spin" : "mx-auto size-8"} />
            <p className="mt-4 font-display text-2xl font-light tracking-[-0.03em]">결제 확인 대기</p>
            {tries < MAX_TRIES ? (
              <p className="mt-1 text-sm text-muted-foreground">
                페이앱에서 결제 완료 알림이 오면 크레딧이 자동으로 충전돼요. 이 화면은 저절로 새로 고쳐져요.
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                확인이 늦어지고 있어요. 결제를 마쳤다면 잠시 뒤 크레딧 화면에서 확인해 주세요. 결제하지 않았다면 크레딧은
                지급되지 않아요.
              </p>
            )}
            <div className="mt-6 grid gap-2">
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  setTries(0);
                  router.refresh();
                }}
              >
                다시 확인
              </Button>
              <Button asChild variant="ghost" className="w-full">
                <Link href={`/credits?next=${encodeURIComponent(next)}`}>크레딧 화면으로</Link>
              </Button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
