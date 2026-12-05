/**
 * The test gateway's checkout page. It stands in for Razorpay while there are no credentials: same steps
 * (order made, checkout, result), no money. The server only runs the test gateway outside production.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard, FlaskConical, Smartphone } from "lucide-react";
import { useState } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { LogoMark } from "../../components/brand/Logo";
import { Button, Card, ErrorNote, Spinner } from "../../components/ui";
import { completeTestPayment, getOrder, planName } from "../../lib/billing";
import { rupees } from "../../lib/format";
import { useCurrentProperty } from "../../lib/property";

export function TestCheckoutPage() {
  const property = useCurrentProperty();
  const { orderId = "" } = useParams();
  const [params] = useSearchParams();
  const sig = params.get("sig") ?? "";
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [method, setMethod] = useState<"upi" | "card">("upi");
  const [busy, setBusy] = useState<"success" | "failure" | null>(null);
  const [error, setError] = useState("");

  const q = useQuery({ queryKey: ["payment-order", orderId], queryFn: () => getOrder(property.id, orderId), retry: false });

  if (q.isPending) return <div className="py-16"><Spinner label="Loading payment" /></div>;
  if (q.isError) return <div className="mx-auto max-w-md py-10"><ErrorNote message={q.error.message} onRetry={() => q.refetch()} /></div>;
  const o = q.data;
  if (o.status === "paid") return <Navigate to={`/billing/result?order=${o.id}`} replace />;

  const finish = async (outcome: "success" | "failure") => {
    setBusy(outcome);
    setError("");
    try {
      const settled = await completeTestPayment(property.id, orderId, outcome, sig);
      qc.setQueryData(["payment-order", orderId], settled);
      if (settled.status === "paid") {
        qc.invalidateQueries({ queryKey: ["properties"] });
        qc.invalidateQueries({ queryKey: ["billing"] });
      }
      navigate(`/billing/result?order=${orderId}`, { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
      setBusy(null);
    }
  };

  const methods = [
    { id: "upi" as const, label: "UPI", icon: Smartphone },
    { id: "card" as const, label: "Card", icon: CreditCard },
  ];

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 py-2 sm:py-8">
      <p className="flex items-center gap-2 rounded-lg bg-accent-50 px-4 py-3 text-sm text-accent-700">
        <FlaskConical className="size-4 shrink-0" aria-hidden />
        Test payment: no money moves. Razorpay replaces this page once it’s set up.
      </p>

      <Card>
        <div className="flex items-center gap-3 border-b border-line/70 px-5 py-4">
          <LogoMark size={28} />
          <div className="min-w-0">
            <p className="font-display text-[15px] font-bold">Pay Gustlog</p>
            <p className="truncate text-[13px] text-muted">{planName(o.plan, o.months)} for {o.propertyName}</p>
          </div>
        </div>

        <div className="px-5 py-5">
          <p className="text-sm text-muted">Amount</p>
          <p className="tabular font-display text-3xl font-bold">{rupees(o.amount)}</p>

          <fieldset className="mt-5">
            <legend className="mb-2 text-sm font-medium">Pay with</legend>
            <div className="grid grid-cols-2 gap-2">
              {methods.map((m) => (
                <label
                  key={m.id}
                  className={clsx(
                    "pressable flex h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border text-sm font-semibold transition-colors",
                    method === m.id ? "border-ink bg-sand text-ink" : "border-line text-ink-soft hover:bg-sand",
                  )}
                >
                  <input type="radio" name="method" value={m.id} checked={method === m.id} onChange={() => setMethod(m.id)} className="sr-only" />
                  <m.icon className="size-4" aria-hidden />
                  {m.label}
                </label>
              ))}
            </div>
          </fieldset>

          {o.status === "failed" && !busy && (
            <p className="mt-4 text-sm text-danger">The last try didn’t go through: {o.failureReason}</p>
          )}
          {error && <p className="mt-4 text-sm text-danger" role="alert">{error}</p>}

          <Button className="mt-5 h-12 w-full text-base" loading={busy === "success"} disabled={!!busy} onClick={() => finish("success")}>
            Pay {rupees(o.amount)}
          </Button>
          <Button variant="ghost" className="mt-2 w-full" loading={busy === "failure"} disabled={!!busy} onClick={() => finish("failure")}>
            Simulate a failed payment
          </Button>
        </div>
      </Card>

      <button type="button" onClick={() => navigate("/settings/plan")} className="self-center text-sm font-semibold text-ink-soft hover:text-ink">
        Cancel and go back
      </button>
    </div>
  );
}
