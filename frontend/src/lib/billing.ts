/**
 * Paying for the Gustlog plan online. The server picks the gateway (Razorpay, or a test gateway in
 * development) and the amount; the app only starts a payment and shows the result.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export type BillingInfo = {
  online: boolean;
  provider: "" | "test" | "razorpay";
  methods: string;
  amount: number; // paise per period
  months: number;
};

export type RazorpayOptions = {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  callback_url: string;
  redirect: boolean;
  prefill: Record<string, string>;
};

export type Checkout = {
  orderId: string;
  provider: "test" | "razorpay";
  checkoutPath?: string;
  razorpay?: RazorpayOptions;
};

export type PaymentOrder = {
  id: string;
  status: "created" | "paid" | "failed" | "expired";
  provider: string;
  amount: number;
  months: number;
  propertyName: string;
  plan: string;
  failureReason: string;
  createdAt: string;
  paidAt: string | null;
  receiptNo?: string;
  receiptUrl?: string;
  periodTo?: string;
};

export type PlanPayment = {
  id: string;
  amount: number;
  mode: "upi" | "bank" | "cash" | "other" | "online";
  paidOn: string;
  receiptNo: string;
  periodFrom: string;
  periodTo: string;
  voided: boolean;
  receiptUrl: string;
};

export const modeLabel: Record<PlanPayment["mode"], string> = {
  online: "Paid online",
  upi: "UPI",
  bank: "Bank transfer",
  cash: "Cash",
  other: "Other",
};

export function useBillingInfo(propertyId: string) {
  return useQuery({ queryKey: ["billing", propertyId], queryFn: () => api<BillingInfo>(`/properties/${propertyId}/billing`) });
}

export function usePlanPayments(propertyId: string) {
  return useQuery({
    queryKey: ["billing", propertyId, "payments"],
    queryFn: () => api<PlanPayment[]>(`/properties/${propertyId}/billing/payments`),
  });
}

export function startPayment(propertyId: string) {
  return api<Checkout>(`/properties/${propertyId}/billing/orders`, { method: "POST" });
}

export function getOrder(propertyId: string, orderId: string) {
  return api<PaymentOrder>(`/properties/${propertyId}/billing/orders/${orderId}`);
}

export function completeTestPayment(propertyId: string, orderId: string, outcome: "success" | "failure", sig: string) {
  return api<PaymentOrder>(`/properties/${propertyId}/billing/orders/${orderId}/test-complete`, {
    method: "POST",
    body: { outcome, sig },
  });
}

/** Opens Razorpay Standard Checkout. With redirect: true it leaves the app and Razorpay posts the result to our API. */
export async function openRazorpay(options: RazorpayOptions) {
  const w = window as unknown as { Razorpay?: new (o: RazorpayOptions) => { open(): void } };
  if (!w.Razorpay) {
    await new Promise<void>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://checkout.razorpay.com/v1/checkout.js";
      s.onload = () => resolve();
      s.onerror = () => reject(new Error("Couldn't load Razorpay. Check your internet connection and try again."));
      document.head.appendChild(s);
    });
  }
  new w.Razorpay!(options).open();
}

export function planName(plan: string, months: number) {
  if (plan === "annual" || months === 12) return "Annual plan";
  if (plan === "monthly" || months === 1) return "Monthly plan";
  return `${months}-month plan`;
}
