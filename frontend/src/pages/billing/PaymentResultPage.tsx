/**
 * Where a payment lands: after the test checkout, or after Razorpay redirects back through our API.
 * The gateway's word is checked on the server; this page only waits for the order to settle and shows it.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, Clock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button, Card, Spinner } from "../../components/ui";
import { getOrder, openRazorpay, planName, startPayment } from "../../lib/billing";
import { rupees } from "../../lib/format";
import { useCurrentProperty } from "../../lib/property";

const POLL_MS = 2000;
const GIVE_UP_MS = 60_000;

const day = (iso: string) => new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

export function PaymentResultPage() {
  const property = useCurrentProperty();
  const [params] = useSearchParams();
  const orderId = params.get("order") ?? "";
  const verifyFailed = params.get("error") === "verify";
  const qc = useQueryClient();
  const navigate = useNavigate();
  const started = useRef(Date.now());
  const [gaveUp, setGaveUp] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState("");

  const q = useQuery({
    queryKey: ["payment-order", orderId],
    queryFn: () => getOrder(property.id, orderId),
    enabled: !!orderId,
    retry: 1,
    refetchInterval: (query) => (query.state.data?.status === "created" && !gaveUp ? POLL_MS : false),
  });
  const status = q.data?.status;

  useEffect(() => {
    if (status !== "created") return;
    const t = setTimeout(() => setGaveUp(true), Math.max(0, GIVE_UP_MS - (Date.now() - started.current)));
    return () => clearTimeout(t);
  }, [status]);

  // Paid: the plan dates and banners change everywhere at once.
  useEffect(() => {
    if (status === "paid") {
      qc.invalidateQueries({ queryKey: ["properties"] });
      qc.invalidateQueries({ queryKey: ["billing"] });
    }
  }, [status, qc]);

  const retry = async () => {
    setRetrying(true);
    setRetryError("");
    try {
      const c = await startPayment(property.id);
      if (c.checkoutPath) navigate(c.checkoutPath, { replace: true });
      else if (c.razorpay) await openRazorpay(c.razorpay);
    } catch (e) {
      setRetryError(e instanceof Error ? e.message : "Couldn’t start the payment. Try again.");
    } finally {
      setRetrying(false);
    }
  };

  const o = q.data;
  let view: { icon: typeof CircleCheck; tone: string; title: string; body: string; ok?: boolean; waiting?: boolean; stuck?: boolean };
  if (!orderId || q.isError) {
    view = { icon: CircleAlert, tone: "text-danger", title: "We couldn’t find this payment", body: "If money left your account, it will show in your payment history within a few minutes. Otherwise, try again." };
  } else if (!o) {
    view = { icon: Clock, tone: "text-muted", title: "Checking your payment", body: "", waiting: true };
  } else if (o.status === "paid") {
    view = {
      icon: CircleCheck, tone: "text-ready", ok: true, title: "Payment received",
      body: `${planName(o.plan, o.months)} for ${o.propertyName} is paid${o.periodTo ? ` until ${day(o.periodTo)}` : ""}.`,
    };
  } else if (o.status === "failed") {
    view = { icon: CircleAlert, tone: "text-danger", title: "The payment didn’t go through", body: `${o.failureReason || "The payment was declined."} No money was taken. You can try again.` };
  } else if (verifyFailed || gaveUp) {
    view = {
      icon: Clock, tone: "text-accent-700", stuck: true, title: "We’re still waiting to hear from the bank",
      body: "This can take a few minutes. If the money left your account, your plan will update by itself; check the payment history in Settings.",
    };
  } else {
    view = { icon: Clock, tone: "text-muted", title: "Confirming your payment", body: "This usually takes a few seconds. Don’t close this page.", waiting: true };
  }

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 py-2 sm:py-10">
      <Card>
        <div className="flex flex-col items-center px-6 py-8 text-center" role="status" aria-live="polite">
          {view.waiting ? <Spinner label={view.title} /> : <view.icon className={`size-12 ${view.tone}`} strokeWidth={1.6} aria-hidden />}
          <h1 className="mt-4 font-display text-xl font-bold text-balance">{view.title}</h1>
          {view.body && <p className="mt-2 text-sm text-muted text-pretty">{view.body}</p>}
          {o && (
            <p className="mt-4 tabular font-display text-2xl font-bold">{rupees(o.amount)}</p>
          )}
          {view.ok && o?.receiptNo && <p className="mt-1 text-[13px] text-muted">Receipt {o.receiptNo}</p>}
        </div>
        <div className="flex flex-col gap-2 border-t border-line/70 px-5 py-4 sm:flex-row-reverse">
          {view.ok ? (
            <>
              <Link to="/settings/plan" className="pressable inline-flex h-11 w-full items-center sm:flex-1 justify-center rounded-lg bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800">
                Back to your plan
              </Link>
              {o?.receiptUrl && (
                <a href={o.receiptUrl} target="_blank" rel="noopener noreferrer" className="pressable inline-flex h-11 w-full items-center sm:flex-1 justify-center rounded-lg border border-line bg-paper px-4 text-sm font-semibold text-ink-soft hover:bg-sand">
                  View receipt
                </a>
              )}
            </>
          ) : view.waiting ? null : view.stuck ? (
            // Not "Try again": the first payment may still go through, and a second would charge twice.
            <Link to="/settings/plan" className="pressable inline-flex h-11 w-full items-center sm:flex-1 justify-center rounded-lg border border-line bg-paper px-4 text-sm font-semibold text-ink-soft hover:bg-sand">
              Back to your plan
            </Link>
          ) : (
            <>
              <Button className="h-11 w-full sm:flex-1" loading={retrying} onClick={retry}>Try again</Button>
              <Link to="/settings/plan" className="pressable inline-flex h-11 w-full items-center sm:flex-1 justify-center rounded-lg border border-line bg-paper px-4 text-sm font-semibold text-ink-soft hover:bg-sand">
                Back to your plan
              </Link>
            </>
          )}
        </div>
        {retryError && <p className="px-5 pb-4 text-sm text-danger" role="alert">{retryError}</p>}
      </Card>
    </div>
  );
}
