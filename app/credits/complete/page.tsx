import Link from "next/link";
import { getViewer, safeNextPath } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { LoginButtons } from "@/components/login-buttons";
import { PaymentResult } from "@/components/credits/payment-result";
import { Button } from "@/components/ui/button";
import { PRIVATE_ROBOTS } from "@/lib/site";

export const metadata = { title: "결제 결과", robots: PRIVATE_ROBOTS };

const ORDER_RE = /^ord-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// 페이앱 결제 후 돌아오는 화면: ?order&next
// 서버에 저장된 주문 상태만 읽어 "완료" 또는 "대기"를 보여 준다. 크레딧 지급은 여기서 하지 않는다(결제통보에서만).
export default async function PaymentCompletePage(props: PageProps<"/credits/complete">) {
  const sp = await props.searchParams;
  const orderId = typeof sp.order === "string" && ORDER_RE.test(sp.order) ? sp.order : "";
  const next = safeNextPath(typeof sp.next === "string" ? sp.next : null, "/credits");
  const viewer = await getViewer();

  if (!viewer.userId) {
    const here = `/credits/complete?${new URLSearchParams({ ...(orderId ? { order: orderId } : {}), next }).toString()}`;
    return (
      <main className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="w-full max-w-sm rounded-[20px] border px-7 pb-7 pt-8 text-center">
          <p className="font-display text-2xl font-light tracking-[-0.03em]">결제 결과 확인</p>
          <p className="mt-2 text-sm text-muted-foreground">결제한 계정으로 로그인하면 결과를 볼 수 있어요.</p>
          <LoginButtons next={here} className="mt-6" />
        </div>
      </main>
    );
  }

  // 로그인한 사용자 본인의 주문만 읽힌다 (RLS: payments_select_own)
  const supabase = await createClient();
  const [{ data: order }, { data: profile }] = await Promise.all([
    orderId
      ? supabase.from("payments").select("status, credits_added").eq("order_id", orderId).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("profiles").select("credits").eq("id", viewer.userId).maybeSingle(),
  ]);

  if (!order) {
    return (
      <main className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="w-full max-w-sm rounded-[20px] border px-7 pb-7 pt-8 text-center">
          <p className="font-display text-2xl font-light tracking-[-0.03em]">주문을 찾을 수 없어요</p>
          <p className="mt-2 text-sm text-muted-foreground">결제한 계정으로 로그인했는지 확인해 주세요.</p>
          <Button asChild variant="outline" className="mt-6 w-full">
            <Link href={`/credits?next=${encodeURIComponent(next)}`}>크레딧 화면으로</Link>
          </Button>
        </div>
      </main>
    );
  }

  return (
    <PaymentResult
      done={order.status === "done"}
      creditsAdded={order.credits_added as number}
      credits={(profile?.credits as number | undefined) ?? 0}
      next={next}
    />
  );
}
