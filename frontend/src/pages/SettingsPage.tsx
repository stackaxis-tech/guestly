import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, BarChart3, BedDouble, Building2, Check, CreditCard, ImageIcon, MessageCircle, Pencil, Plus, Receipt, Search, SunMoon, UserCheck, UserCircle, Users, type LucideIcon } from "lucide-react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ListGroup, ListRow, SearchBar, SubPageHeader } from "../components/mobile";
import clsx from "clsx";
import { createContext, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button, Card, ErrorNote, Field, Input, PageHeader, Select, Sheet, Spinner, Textarea } from "../components/ui";
import { api, ApiError } from "../lib/api";
import { canManage, useAuth } from "../lib/auth";
import { clock12, rupees, toPaise } from "../lib/format";
import { useCurrentProperty, type Property } from "../lib/property";
import { LogoPicker } from "../components/PropertyLogo";
import { PoweredBy } from "../components/PoweredBy";
import { ThemePicker } from "../components/ThemePicker";
import { useRoomTypes, type RoomType } from "../lib/rooms";
import { modeLabel, openRazorpay, startPayment, useBillingInfo, usePlanPayments } from "../lib/billing";
import { isNative } from "../lib/platform";

/** The apps show the plan but don't sell it (store billing rules), so they don't mention paying. */
const planBlurb = isNative ? "Billed per property. Contact Gustlog with questions about your plan." : "Billed per property. Renew online here, or contact Gustlog to change your plan.";

type SectionId = "profile" | "logo" | "front-desk" | "messages" | "room-types" | "plan" | "appearance";

type SettingsRow = { id: string; label: string; hint: string; icon: LucideIcon; to: string; keywords?: string };

const settingsGroups: { title: string; rows: SettingsRow[] }[] = [
  {
    title: "Property",
    rows: [
      { id: "profile", label: "Property profile", hint: "Name, address, GSTIN, check-in times", icon: Building2, to: "/settings/profile", keywords: "address gstin invoice prefix review" },
      { id: "logo", label: "Logo", hint: "Shown in the app and on invoices", icon: ImageIcon, to: "/settings/logo" },
      { id: "front-desk", label: "Front desk, GST & stay rules", hint: "Checkout rule, WhatsApp number, tax slabs", icon: Receipt, to: "/settings/front-desk", keywords: "tax gst whatsapp checkout policy late early rules" },
    ],
  },
  {
    title: "Rooms & guests",
    rows: [
      { id: "room-types", label: "Room types & tariffs", hint: "Rates and occupancy per room type", icon: BedDouble, to: "/settings/room-types", keywords: "price rate tariff" },
      { id: "messages", label: "WhatsApp messages", hint: "Welcome, bill and review wording", icon: MessageCircle, to: "/settings/messages", keywords: "template sms" },
    ],
  },
  {
    title: "Team & reports",
    rows: [
      { id: "staff", label: "Staff & team", hint: "Logins and what each person can open", icon: Users, to: "/staff", keywords: "users team login roles" },
      { id: "attendance", label: "Attendance", hint: "Who clocked in, and when", icon: UserCheck, to: "/reports?tab=attendance", keywords: "clock in duty present" },
      { id: "reports", label: "Reports", hint: "Revenue, GST and payments", icon: BarChart3, to: "/reports", keywords: "revenue gst invoice money" },
    ],
  },
  {
    title: "Account",
    rows: [
      { id: "plan", label: "Gustlog plan", hint: "Your subscription and renewal date", icon: CreditCard, to: "/settings/plan", keywords: "subscription billing" },
      { id: "profile-me", label: "My profile & attendance", hint: "Clock in, clock out, history", icon: UserCircle, to: "/profile" },
      { id: "appearance", label: "Appearance", hint: "Light, dark, or match this device", icon: SunMoon, to: "/settings/appearance", keywords: "dark mode light theme night colour color" },
    ],
  },
];

const sections: Record<SectionId, { title: string; body: string; render: (readOnly: boolean) => React.ReactNode }> = {
  profile: { title: "Property profile", body: "Shown on GST invoices and the guest review page.", render: (ro) => <PropertyForm readOnly={ro} /> },
  logo: { title: "Logo", body: "Shown in your Gustlog app, on invoices, and on the guest review page.", render: (ro) => <LogoCard readOnly={ro} /> },
  "front-desk": { title: "Front desk, GST & stay rules", body: "Used in guest messages and on every bill.", render: (ro) => <FrontDeskCard readOnly={ro} /> },
  messages: { title: "WhatsApp messages", body: "The wording sent to guests. Staff always see a preview before WhatsApp opens.", render: (ro) => <MessagesCard readOnly={ro} /> },
  "room-types": { title: "Room types & tariffs", body: "Base nightly rates before GST. You can still adjust the rate at check-in.", render: (ro) => <RoomTypes readOnly={ro} /> },
  plan: { title: "Gustlog plan", body: planBlurb, render: () => <PlanCard /> },
  appearance: { title: "Appearance", body: "How Gustlog looks on this device.", render: () => <AppearanceCard /> },
};

function filterGroups(q: string) {
  const needle = q.trim().toLowerCase();
  return settingsGroups
    .map((g) => ({
      ...g,
      rows: g.rows.filter((r) => !needle || `${r.label} ${r.hint} ${r.keywords ?? ""}`.toLowerCase().includes(needle)),
    }))
    .filter((g) => g.rows.length > 0);
}

/* Desktop (1024px and up) shows the list and the open section side by side; phones keep list → page. */
const desktopQuery = "(min-width: 1024px)";
function useIsDesktop() {
  const [desktop, setDesktop] = useState(() => window.matchMedia(desktopQuery).matches);
  useEffect(() => {
    const m = window.matchMedia(desktopQuery);
    const on = () => setDesktop(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return desktop;
}

/** Set inside the desktop pane, where the pane heading already names the section;
 *  holds the slot beside that heading where a section's action button goes. */
const InPane = createContext<{ actions: HTMLElement | null } | null>(null);

function SettingsDesktop({ active }: { active: SectionId }) {
  const { user } = useAuth();
  const [q, setQ] = useState("");
  const groups = filterGroups(q);
  const s = sections[active];
  const [actions, setActions] = useState<HTMLElement | null>(null);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [active]);

  return (
    <>
      <PageHeader title="Settings" description="Property details, rooms, team and reports." />
      <div className="grid grid-cols-[256px_minmax(0,1fr)] items-start gap-10">
        <nav aria-label="Settings sections" className="sticky top-24">
          <label className="mb-5 flex h-10 items-center gap-2 rounded-lg bg-paper px-3 shadow-[var(--shadow-card)] focus-within:ring-2 focus-within:ring-ink/10">
            <Search className="size-4 shrink-0 text-muted" aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search settings"
              aria-label="Search settings"
              className="h-full min-w-0 flex-1 bg-transparent text-sm placeholder:text-muted/70 focus:outline-none"
            />
          </label>
          {groups.length === 0 ? (
            <p className="px-3 text-sm text-muted">No settings match “{q}”.</p>
          ) : (
            <div className="flex flex-col gap-5">
              {groups.map((g) => (
                <div key={g.title}>
                  <h2 className="mb-1 px-3 text-[13px] font-semibold text-muted">{g.title}</h2>
                  <ul className="flex flex-col gap-0.5">
                    {g.rows.map((r) => {
                      const here = r.id === active;
                      const leaves = !r.to.startsWith("/settings/");
                      return (
                        <li key={r.id}>
                          <Link
                            to={r.to}
                            title={r.hint}
                            aria-current={here ? "page" : undefined}
                            className={clsx(
                              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                              here ? "bg-paper font-semibold text-ink shadow-[var(--shadow-card)]" : "text-ink-soft hover:bg-paper/70 hover:text-ink",
                            )}
                          >
                            <r.icon className={clsx("size-4 shrink-0", here ? "text-brand-700" : "text-muted")} aria-hidden />
                            <span className="min-w-0 flex-1 truncate">{r.label}</span>
                            {leaves && <ArrowUpRight className="size-3.5 shrink-0 text-muted" aria-label="Opens another page" />}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </nav>
        <section aria-labelledby="settings-pane-title" className="min-w-0">
          <div className="mb-4 flex items-end justify-between gap-4">
            <div>
              <h2 id="settings-pane-title" className="font-display text-xl font-bold">{s.title}</h2>
              <p className="mt-1 text-sm text-muted">{s.body}</p>
            </div>
            <div ref={setActions} className="shrink-0" />
          </div>
          <InPane.Provider value={{ actions }}>{s.render(!canManage(user?.role))}</InPane.Provider>
        </section>
      </div>
    </>
  );
}

/** Settings home: a searchable list; each row opens its own page. */
export function SettingsPage() {
  const desktop = useIsDesktop();
  const [q, setQ] = useState("");
  const groups = filterGroups(q);
  if (desktop) return <SettingsDesktop active="profile" />;

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Settings" description="Property details, rooms, team and reports." />
      <SearchBar value={q} onChange={setQ} placeholder="Search settings" className="mb-5" />
      {groups.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted">No settings match "{q}".</p>
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map((g) => (
            <ListGroup key={g.title} title={g.title}>
              {g.rows.map((r) => (
                <ListRow key={r.id} to={r.to} icon={r.icon} title={r.label} subtitle={r.hint} />
              ))}
            </ListGroup>
          ))}
        </div>
      )}
      <PoweredBy className="py-6" />
    </div>
  );
}

/** One settings section on its own page, with a back arrow to the list. */
export function SettingsSectionPage() {
  const { section } = useParams();
  const { user } = useAuth();
  const desktop = useIsDesktop();
  const s = sections[section as SectionId];
  if (!s) return <Navigate to="/settings" replace />;
  if (desktop) return <SettingsDesktop active={section as SectionId} />;
  return (
    <div className="mx-auto max-w-2xl">
      <SubPageHeader title={s.title} back="/settings" />
      {s.render(!canManage(user?.role))}
    </div>
  );
}

function SectionHeader({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  // On desktop the pane heading already says this, so keep only the action.
  const pane = useContext(InPane);
  if (pane) return action && pane.actions ? createPortal(action, pane.actions) : null;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="mt-0.5 text-sm text-muted">{body}</p>
      </div>
      {action}
    </div>
  );
}

const propertySchema = z.object({
  name: z.string().trim().min(1, "Enter the property name."),
  address: z.string(),
  city: z.string(),
  state: z.string(),
  pincode: z.string().trim().regex(/^([1-9][0-9]{5})?$/, "PIN code should be 6 digits."),
  phone: z.string(),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email.")]),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])?$/, "GSTIN should be 15 characters, like 29ABCDE1234F1Z5."),
  googleReviewUrl: z.union([z.literal(""), z.string().trim().url("Paste the full https:// link.")]),
  invoicePrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,10}$/, "Up to 10 letters, numbers, or dashes."),
  checkInTime: z.string(),
  checkOutTime: z.string(),
});
type PropertyValues = z.input<typeof propertySchema>;

function PropertyForm({ readOnly }: { readOnly: boolean }) {
  const property = useCurrentProperty();
  const qc = useQueryClient();
  const [saved, setSaved] = useState(false);
  const { id: _id, logoUrl: _l, subscription: _s, billing: _b, ...values } = property;
  const form = useForm<PropertyValues>({ resolver: zodResolver(propertySchema), mode: "onTouched", values });

  const save = useMutation({
    mutationFn: (v: z.output<typeof propertySchema>) => api<Property>(`/properties/${property.id}/`, { method: "PUT", body: v }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["properties"] });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.fields)
        for (const [k, v] of Object.entries(err.fields)) form.setError(k as keyof PropertyValues, { message: v });
    },
  });

  const e = form.formState.errors;
  const text = (name: keyof PropertyValues, label: string, opts: { optional?: boolean; hint?: string; placeholder?: string; type?: string; className?: string } = {}) => (
    <Field label={label} optional={opts.optional} hint={opts.hint} error={e[name]?.message} className={opts.className}>
      {(id, d) => (
        <Input id={id} aria-describedby={d} type={opts.type} placeholder={opts.placeholder} disabled={readOnly} invalid={!!e[name]} {...form.register(name)} />
      )}
    </Field>
  );

  return (
    <Card>
      <SectionHeader title="Property profile" body="Shown on GST invoices and the guest review page." />
      <form onSubmit={form.handleSubmit((v) => save.mutate(v as z.output<typeof propertySchema>))} noValidate>
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
          {text("name", "Property name", { className: "sm:col-span-2" })}
          <Field label="Address" optional className="sm:col-span-2">
            {(id, d) => <Textarea id={id} aria-describedby={d} disabled={readOnly} rows={2} {...form.register("address")} />}
          </Field>
          {text("city", "City", { optional: true })}
          {text("state", "State", { optional: true, hint: "Decides CGST + SGST or IGST on invoices." })}
          {text("pincode", "PIN code", { optional: true })}
          {text("phone", "Phone", { optional: true, type: "tel", placeholder: "+91 98xxx xxxxx" })}
          {text("email", "Email", { optional: true, type: "email" })}
          {text("gstin", "GSTIN", { optional: true, placeholder: "29ABCDE1234F1Z5" })}
          {text("invoicePrefix", "Invoice prefix", { hint: "Invoices will be numbered like HH/2026-27/0001." })}
          {text("googleReviewUrl", "Google review link", {
            optional: true,
            placeholder: "https://g.page/r/…/review",
            hint: "Happy guests (4 or 5 stars) are invited to post here.",
          })}
          {text("checkInTime", "Standard check-in", { type: "time" })}
          {text("checkOutTime", "Standard checkout", { type: "time" })}
        </div>
        {!readOnly && (
          <div className="flex items-center justify-end gap-3 border-t border-line px-5 py-4">
            {save.error && !(save.error instanceof ApiError && save.error.fields) && <ErrorNote message={save.error.message} />}
            {saved && (
              <span className="flex items-center gap-1.5 text-sm font-medium text-ready" role="status">
                <Check className="size-4" /> Saved
              </span>
            )}
            <Button type="submit" loading={save.isPending} disabled={!form.formState.isDirty}>
              Save profile
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}

function RoomTypes({ readOnly }: { readOnly: boolean }) {
  const property = useCurrentProperty();
  const types = useRoomTypes(property.id);
  const [editing, setEditing] = useState<RoomType | "new" | null>(null);

  return (
    <Card>
      <SectionHeader
        title="Room types"
        body="Base nightly rates before GST. You can still adjust the rate at check-in."
        action={!readOnly && <Button variant="secondary" size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>Add type</Button>}
      />
      {types.isLoading ? (
        <Spinner />
      ) : types.error ? (
        <div className="p-5"><ErrorNote message={types.error.message} onRetry={() => types.refetch()} /></div>
      ) : types.data!.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-muted">No room types yet. Add one, like “Deluxe, Queen bed”.</p>
      ) : (
        <ul className="divide-y divide-line">
          {types.data!.map((t) => (
            <li key={t.id} className="flex items-center gap-4 px-5 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{t.name}</p>
                <p className="text-sm text-muted">
                  {[t.bedType, `up to ${t.maxGuests} guests`, `${t.roomCount} ${t.roomCount === 1 ? "room" : "rooms"}`].filter(Boolean).join(", ")}
                </p>
              </div>
              <p className="tabular font-semibold">
                {rupees(t.baseRate)}
                <span className="text-sm font-normal text-muted"> /night</span>
              </p>
              {!readOnly && (
                <Button variant="ghost" size="sm" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}>
                  <Pencil className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <RoomTypeForm type={editing} propertyId={property.id} onClose={() => setEditing(null)} />
    </Card>
  );
}

const typeSchema = z.object({
  name: z.string().trim().min(1, "Enter a name, like Deluxe."),
  bedType: z.string().trim(),
  rate: z.string().refine((s) => toPaise(s) !== null, "Enter an amount, like 3500."),
  maxGuests: z.coerce.number().int().min(1, "At least 1.").max(20, "At most 20."),
});
type TypeValues = z.input<typeof typeSchema>;

function RoomTypeForm({ type, propertyId, onClose }: { type: RoomType | "new" | null; propertyId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const existing = type && type !== "new" ? type : null;
  const form = useForm<TypeValues>({
    resolver: zodResolver(typeSchema),
    mode: "onTouched",
    values: existing
      ? { name: existing.name, bedType: existing.bedType, rate: String(existing.baseRate / 100), maxGuests: existing.maxGuests }
      : { name: "", bedType: "", rate: "", maxGuests: 2 },
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["room-types", propertyId] });
    qc.invalidateQueries({ queryKey: ["rooms", propertyId] });
  };
  const save = useMutation({
    mutationFn: (v: z.output<typeof typeSchema>) => {
      const body = { name: v.name, bedType: v.bedType, baseRate: toPaise(v.rate)!, maxGuests: v.maxGuests };
      return existing
        ? api(`/properties/${propertyId}/room-types/${existing.id}`, { method: "PUT", body })
        : api(`/properties/${propertyId}/room-types`, { method: "POST", body });
    },
    onSuccess: () => {
      invalidate();
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.fields)
        for (const [k, v] of Object.entries(err.fields)) form.setError((k === "baseRate" ? "rate" : k) as keyof TypeValues, { message: v });
    },
  });
  const remove = useMutation({
    mutationFn: () => api(`/properties/${propertyId}/room-types/${existing!.id}`, { method: "DELETE" }),
    onSuccess: () => {
      invalidate();
      onClose();
    },
  });

  const e = form.formState.errors;
  return (
    <Sheet
      open={type !== null}
      onClose={onClose}
      title={existing ? `Edit ${existing.name}` : "Add a room type"}
      footer={
        <>
          {existing && (
            <Button
              variant="ghost"
              className="mr-auto text-danger hover:bg-danger-bg hover:text-danger"
              loading={remove.isPending}
              onClick={() => confirm(`Delete the “${existing.name}” room type?`) && remove.mutate()}
            >
              Delete {existing.name}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="type-form" loading={save.isPending}>
            {existing ? "Save changes" : "Add type"}
          </Button>
        </>
      }
    >
      <form id="type-form" onSubmit={form.handleSubmit((v) => save.mutate(v as z.output<typeof typeSchema>))} className="flex flex-col gap-4" noValidate>
        {remove.error && <ErrorNote message={remove.error.message} />}
        <Field label="Name" error={e.name?.message}>
          {(id, d) => <Input id={id} aria-describedby={d} placeholder="Deluxe" invalid={!!e.name} {...form.register("name")} />}
        </Field>
        <Field label="Bed" optional>
          {(id, d) => <Input id={id} aria-describedby={d} placeholder="Queen bed" {...form.register("bedType")} />}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Nightly rate" error={e.rate?.message}>
            {(id, d) => <Input id={id} aria-describedby={d} prefix="₹" inputMode="decimal" placeholder="3500" invalid={!!e.rate} {...form.register("rate")} />}
          </Field>
          <Field label="Max guests" error={e.maxGuests?.message}>
            {(id, d) => <Input id={id} aria-describedby={d} type="number" inputMode="numeric" invalid={!!e.maxGuests} {...form.register("maxGuests")} />}
          </Field>
        </div>
      </form>
    </Sheet>
  );
}

function PlanCard() {
  const property = useCurrentProperty();
  const s = property.subscription;
  const b = property.billing;
  if (!s || !b) return null;

  const day = (iso: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" }) =>
    new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString("en-IN", opts);
  const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  const name = s.isTrial ? "Free trial" : s.plan === "annual" ? "Annual plan" : s.plan === "monthly" ? "Monthly plan" : `${s.periodMonths}-month plan`;
  const per = s.plan === "annual" ? "a year" : s.plan === "monthly" ? "a month" : `every ${s.periodMonths} months`;

  const status: Record<typeof b.state, [string, string]> = {
    trial: ["Free trial", "bg-accent-50 text-accent-700"],
    active: ["Active", "bg-ready-bg text-ready"],
    grace: ["Renewal due", "bg-accent-50 text-accent-700"],
    expired: ["Read-only", "bg-danger-bg text-danger"],
  };
  const [statusText, statusTone] = status[b.state];

  // The bar shows how much of the paid period is left: full on day one, empty at the end.
  const start = new Date(s.startsOn.slice(0, 10) + "T00:00:00").getTime();
  const stop = new Date(s.endsOn.slice(0, 10) + "T00:00:00").getTime();
  const remaining = stop > start ? Math.min(1, Math.max(0, (stop - Date.now()) / (stop - start))) : 0;
  const barTone = b.state === "expired" ? "bg-danger" : b.state === "grace" || b.daysLeft <= 15 ? "bg-accent-500" : "bg-ready";

  const left =
    b.state === "expired"
      ? `Ended ${day(s.endsOn, { day: "numeric", month: "short" })}`
      : b.state === "grace"
        ? `${days(b.graceDaysLeft)} of full access left`
        : b.daysLeft === 0
          ? "Ends today"
          : `${days(b.daysLeft)} left`;

  const facts: [string, string][] = [
    ["Property", property.name],
    [s.isTrial ? "Trial period" : "Plan period", `${day(s.startsOn, { day: "numeric", month: "short", year: "numeric" })} to ${day(s.endsOn, { day: "numeric", month: "short", year: "numeric" })}`],
    ["Billed", "Per property"],
    ["After the end date", `${days(s.graceDays)} of full access, then read-only until renewed`],
  ];

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <SectionHeader title="Your Gustlog plan" body={planBlurb} />
        <div className="px-5 py-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-lg font-bold">{name}</h3>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusTone}`}>{statusText}</span>
              </div>
              <p className="mt-1 text-sm text-muted">
                {s.isTrial ? "Trial ends" : b.daysLeft < 0 ? "Ended on" : "Paid until"} {day(s.endsOn)}
              </p>
            </div>
            {!s.isTrial && (
              <p className="text-right">
                <span className="tabular font-display text-2xl font-bold">{rupees(s.amount)}</span>
                <span className="ml-1 text-sm text-muted">{per}</span>
              </p>
            )}
          </div>

          <div className="mt-5">
            <div className="h-2 overflow-hidden rounded-full bg-sand" role="progressbar" aria-label="Plan period left" aria-valuenow={Math.round(remaining * 100)} aria-valuemin={0} aria-valuemax={100}>
              <div className={`h-full w-full origin-left rounded-full ${barTone}`} style={{ transform: `scaleX(${remaining})` }} />
            </div>
            <div className="mt-2 flex justify-between text-[13px] text-muted">
              <span>{day(s.startsOn, { day: "numeric", month: "short" })}</span>
              <span className="font-semibold text-ink">{left}</span>
              <span>{day(s.endsOn, { day: "numeric", month: "short" })}</span>
            </div>
          </div>

          {b.state === "grace" && (
            <p className="mt-4 rounded-lg bg-accent-50 px-4 py-3 text-sm text-accent-700">
              Your plan ended on {day(s.endsOn)}. Renew within {days(b.graceDaysLeft)} to keep adding guests and bills.
            </p>
          )}
          {b.state === "expired" && (
            <p className="mt-4 rounded-lg bg-danger-bg px-4 py-3 text-sm text-danger">
              Gustlog is read-only. Your data is safe; renew and everything opens again.
            </p>
          )}

          {!isNative && <RenewAction propertyId={property.id} trial={s.isTrial} />}
        </div>
      </Card>

      <Card>
        <dl className="divide-y divide-line/70">
          {facts.map(([k, v]) => (
            <div key={k} className="flex flex-col gap-0.5 px-5 py-3.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
              <dt className="text-sm text-muted">{k}</dt>
              <dd className="text-sm font-medium sm:text-right">{v}</dd>
            </div>
          ))}
          {s.isTrial && property.entryUsage && (
            <div className="flex flex-col gap-0.5 px-5 py-3.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
              <dt className="text-sm text-muted">Free entries used</dt>
              <dd className="tabular text-sm font-medium sm:text-right">
                {property.entryUsage.total} of {property.entryUsage.limit}
              </dd>
            </div>
          )}
        </dl>
      </Card>

      <PaymentHistory propertyId={property.id} />
    </div>
  );
}

/** The one main action on the plan screen: pay online. The server decides the gateway and the amount. */
function RenewAction({ propertyId, trial }: { propertyId: string; trial: boolean }) {
  const info = useBillingInfo(propertyId);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (info.isPending) return null;
  const i = info.data;
  if (!i?.online) {
    return (
      <p className="mt-5 border-t border-line/70 pt-4 text-sm text-muted">
        Online payment is coming soon. To renew now, contact Gustlog.
      </p>
    );
  }
  const pay = async () => {
    setBusy(true);
    setError("");
    try {
      const c = await startPayment(propertyId);
      if (c.checkoutPath) navigate(c.checkoutPath);
      else if (c.razorpay) await openRazorpay(c.razorpay);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t start the payment. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-5 flex flex-col gap-3 border-t border-line/70 pt-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-muted">{i.methods}</p>
      <Button onClick={pay} loading={busy} className="w-full sm:w-auto">
        {trial ? "Subscribe" : "Renew"} for {rupees(i.amount)}
      </Button>
      {error && <p className="text-sm text-danger sm:basis-full" role="alert">{error}</p>}
    </div>
  );
}

function PaymentHistory({ propertyId }: { propertyId: string }) {
  const q = usePlanPayments(propertyId);
  const day = (iso: string) => new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  return (
    <Card>
      <div className="px-5 pb-1 pt-4">
        <h3 className="font-display text-[15px] font-bold">Payment history</h3>
      </div>
      {q.isPending ? (
        <div className="px-5 py-6"><Spinner label="Loading payments" /></div>
      ) : q.isError ? (
        <div className="px-5 py-4"><ErrorNote message="Couldn’t load your payments." onRetry={() => q.refetch()} /></div>
      ) : !q.data?.length ? (
        <p className="px-5 pb-5 pt-2 text-sm text-muted">No payments yet. Each payment you make gets a receipt link here.</p>
      ) : (
        <ul className="divide-y divide-line/70">
          {q.data.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  <span className={clsx("tabular", p.voided && "text-muted line-through")}>{rupees(p.amount)}</span>
                  <span className="ml-2 text-muted">{modeLabel[p.mode]}</span>
                  {p.voided && <span className="ml-2 rounded-full bg-sand px-2 py-0.5 text-xs font-semibold text-ink-soft">Void</span>}
                </p>
                <p className="mt-0.5 text-[13px] text-muted">
                  {day(p.paidOn)}, for {day(p.periodFrom)} to {day(p.periodTo)}
                </p>
              </div>
              <a href={p.receiptUrl} target="_blank" rel="noopener noreferrer" className="shrink-0 text-sm font-semibold text-ink-soft underline-offset-2 hover:text-ink hover:underline">
                Receipt
              </a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function AppearanceCard() {
  return (
    <Card>
      <SectionHeader title="Appearance" body="How Gustlog looks on this device." />
      <div className="px-5 py-5">
        <ThemePicker />
      </div>
    </Card>
  );
}

function LogoCard({ readOnly }: { readOnly: boolean }) {
  const property = useCurrentProperty();
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const done = () => {
    qc.invalidateQueries({ queryKey: ["properties"] });
    setFile(null);
  };
  const upload = useMutation({
    mutationFn: (f: File) => {
      const fd = new FormData();
      fd.append("logo", f);
      return api(`/properties/${property.id}/logo`, { method: "POST", form: fd });
    },
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: () => api(`/properties/${property.id}/logo`, { method: "DELETE" }),
    onSuccess: done,
  });
  const fieldError = upload.error instanceof ApiError ? upload.error.fields?.logo ?? upload.error.message : undefined;

  return (
    <Card>
      <SectionHeader title="Logo" body="Shown in your Gustlog app, on invoices, and on the guest review page." />
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-5">
        {readOnly ? (
          <p className="text-sm text-muted">Only owners and managers can change the logo.</p>
        ) : (
          <LogoPicker
            name={property.name}
            currentUrl={property.logoUrl || undefined}
            file={file}
            onChange={setFile}
            onRemove={() => remove.mutate()}
            error={fieldError}
            busy={upload.isPending || remove.isPending}
          />
        )}
        {file && (
          <Button loading={upload.isPending} onClick={() => upload.mutate(file)}>
            Save logo
          </Button>
        )}
      </div>
    </Card>
  );
}

const graceText = (m: number) => (m === 0 ? "a minute" : m < 60 ? `${m} minutes` : m === 60 ? "an hour" : `${m / 60} hours`);

function FrontDeskCard({ readOnly }: { readOnly: boolean }) {
  const property = useCurrentProperty();
  const qc = useQueryClient();
  const fd = property.frontDesk;
  const [v, setV] = useState({ ...fd, threshold: String(fd.roomGstThreshold / 100) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      api(`/properties/${property.id}/front-desk`, {
        method: "PUT",
        body: {
          whatsappNumber: v.whatsappNumber,
          whatsappOpenIn: v.whatsappOpenIn,
          wifiName: v.wifiName,
          wifiPassword: v.wifiPassword,
          gstRegistered: v.gstRegistered,
          roomGstThreshold: toPaise(v.threshold) ?? -1,
          roomGstLow: Number(v.roomGstLow),
          roomGstHigh: Number(v.roomGstHigh),
          serviceGstRate: Number(v.serviceGstRate),
          legalName: v.legalName,
          invoiceFooter: v.invoiceFooter,
          checkoutPolicy: v.checkoutPolicy,
          earlyArrivalCutoff: v.earlyArrivalCutoff,
          lateCheckoutGrace: Number(v.lateCheckoutGrace),
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["properties"] });
      setErrors({});
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    },
    onError: (err) => err instanceof ApiError && err.fields && setErrors(err.fields),
  });
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  // Say the slabs in rupees so nobody has to decode "≤" and ">".
  const limitPaise = toPaise(v.threshold);
  const limit = limitPaise !== null ? rupees(limitPaise) : "the limit";
  const rateSelect = (k: "roomGstLow" | "roomGstHigh" | "serviceGstRate", label: string, hint?: string) => (
    <Field label={label} error={errors[k]} hint={hint}>
      {(id, d) => (
        <Select id={id} aria-describedby={d} disabled={readOnly || !v.gstRegistered} value={String(v[k])} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })}>
          {[0, 5, 12, 18, 28].map((r) => (
            <option key={r} value={r}>
              {r}%
            </option>
          ))}
        </Select>
      )}
    </Field>
  );

  return (
    <Card>
      <SectionHeader title="Front desk, WhatsApp & GST" body="Used in guest messages and on every bill." />
      <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
        <Field label="Hotel WhatsApp number" optional hint="Shown to guests in messages.">
          {(id, d) => <Input id={id} aria-describedby={d} type="tel" disabled={readOnly} value={v.whatsappNumber} onChange={set("whatsappNumber")} />}
        </Field>
        <Field label="Open WhatsApp in" hint="Use WhatsApp Web if your front desk computer has it open.">
          {(id, d) => (
            <Select id={id} aria-describedby={d} disabled={readOnly} value={v.whatsappOpenIn} onChange={set("whatsappOpenIn")}>
              <option value="app">WhatsApp app</option>
              <option value="web">WhatsApp Web</option>
            </Select>
          )}
        </Field>
        <Field label="Wi-Fi name" optional>
          {(id, d) => <Input id={id} aria-describedby={d} disabled={readOnly} value={v.wifiName} onChange={set("wifiName")} />}
        </Field>
        <Field label="Wi-Fi password" optional>
          {(id, d) => <Input id={id} aria-describedby={d} disabled={readOnly} value={v.wifiPassword} onChange={set("wifiPassword")} />}
        </Field>
        <div className="flex flex-col gap-4 rounded-lg border border-line px-4 py-4 sm:col-span-2">
          <div>
            <p className="text-sm font-semibold">Check-in & checkout rules</p>
            <p className="text-sm text-muted">How nights are counted on bills. Guests already in-house keep the rules they checked in under.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Checkout rule" error={errors.checkoutPolicy}>
              {(id, d) => (
                <Select id={id} aria-describedby={d} disabled={readOnly} value={v.checkoutPolicy} onChange={(e) => setV({ ...v, checkoutPolicy: e.target.value as "fixed" | "24h" })}>
                  <option value="fixed">Fixed time ({clock12(property.checkOutTime)})</option>
                  <option value="24h">24 hours from check-in</option>
                </Select>
              )}
            </Field>
            {v.checkoutPolicy === "fixed" && (
              <Field label="Night arrivals before" error={errors.earlyArrivalCutoff} hint="Count as the previous night">
                {(id, d) => (
                  <Select id={id} aria-describedby={d} disabled={readOnly} value={v.earlyArrivalCutoff} onChange={set("earlyArrivalCutoff")}>
                    <option value="00:00">Off</option>
                    {["04:00", "05:00", "06:00", "07:00", "08:00"].map((t) => (
                      <option key={t} value={t}>
                        {clock12(t)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
            <Field label={v.checkoutPolicy === "fixed" ? "Late checkout after" : "Grace before next night"} error={errors.lateCheckoutGrace}>
              {(id, d) => (
                <Select id={id} aria-describedby={d} disabled={readOnly} value={String(v.lateCheckoutGrace)} onChange={(e) => setV({ ...v, lateCheckoutGrace: Number(e.target.value) })}>
                  {[0, 30, 60, 90, 120, 180].map((m) => (
                    <option key={m} value={m}>
                      {m === 0 ? "No grace" : m < 60 ? `${m} min` : `${m / 60} hour${m === 60 ? "" : "s"}`}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <p className="rounded-lg bg-sand px-4 py-3 text-sm text-ink-soft" role="status">
            {v.checkoutPolicy === "fixed" ? (
              <>
                Guests check in from <strong>{clock12(property.checkInTime)}</strong> and leave by <strong>{clock12(property.checkOutTime)}</strong>; one night per date.
                {v.earlyArrivalCutoff !== "00:00" && (
                  <> A walk-in before {clock12(v.earlyArrivalCutoff)} is billed from the previous night (e.g. arriving 2 AM on the 18th, the night of the 17th).</>
                )}{" "}
                Leaving more than {graceText(v.lateCheckoutGrace)} after {clock12(property.checkOutTime)} shows as a late checkout, with an option to add a half-day charge.
              </>
            ) : (
              <>
                One night per 24 hours from the check-in time: in at 7:40 PM, due out 7:40 PM. Staying more than {graceText(v.lateCheckoutGrace)} past that adds another night.
              </>
            )}
          </p>
        </div>
        <label className="flex items-start gap-3 rounded-lg border border-line px-4 py-3 sm:col-span-2">
          <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" disabled={readOnly} checked={v.gstRegistered} onChange={(e) => setV({ ...v, gstRegistered: e.target.checked })} />
          <span className="text-sm">
            <span className="font-semibold">GST registered: charge GST on bills</span>
            <span className="block text-muted">Room GST depends on the nightly rate. Confirm the rates with your CA.</span>
          </span>
        </label>
        <Field label="Room rate limit for GST (per night)" error={errors.roomGstThreshold} hint="The nightly room rate where the higher GST starts." className="sm:col-span-2">
          {(id, d) => <Input id={id} aria-describedby={d} prefix="₹" inputMode="decimal" disabled={readOnly || !v.gstRegistered} value={v.threshold} onChange={set("threshold")} />}
        </Field>
        <div className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
          {rateSelect("roomGstLow", `GST on rooms up to ${limit}`, `Rate of ${limit} or less per night`)}
          {rateSelect("roomGstHigh", `GST on rooms above ${limit}`, `Rate more than ${limit} per night`)}
          {rateSelect("serviceGstRate", "GST on other charges", "Food, laundry, extra bed…")}
        </div>
        {v.gstRegistered && limitPaise !== null && (
          <p className="rounded-lg bg-sand px-4 py-3 text-sm text-ink-soft sm:col-span-2" role="status">
            A room at <strong>{limit}</strong> or less per night is billed <strong>{v.roomGstLow}% GST</strong>. A room above {limit} is billed{" "}
            <strong>{v.roomGstHigh}% GST</strong>. Other charges are billed <strong>{v.serviceGstRate}% GST</strong>.
          </p>
        )}
      </div>
      <div className="grid gap-4 border-t border-line px-5 py-5">
        <div>
          <h3 className="text-sm font-semibold">Invoice</h3>
          <p className="text-sm text-muted">Printed on every guest invoice, next to your logo and GSTIN.</p>
        </div>
        <Field label="Name registered under GST" optional error={errors.legalName} hint="Leave empty to use the property name.">
          {(id, d) => <Input id={id} aria-describedby={d} disabled={readOnly} value={v.legalName} onChange={set("legalName")} invalid={!!errors.legalName} />}
        </Field>
        <Field label="Footer note" optional error={errors.invoiceFooter} hint="Terms or a thank-you line at the bottom of the invoice.">
          {(id, d) => <Textarea id={id} aria-describedby={d} rows={2} disabled={readOnly} value={v.invoiceFooter} onChange={set("invoiceFooter")} invalid={!!errors.invoiceFooter} />}
        </Field>
      </div>
      {!readOnly && (
        <div className="flex items-center justify-end gap-3 border-t border-line px-5 py-4">
          {save.error && !(save.error instanceof ApiError && save.error.fields) && <ErrorNote message={save.error.message} />}
          {saved && (
            <span className="flex items-center gap-1.5 text-sm font-medium text-ready" role="status">
              <Check className="size-4" /> Saved
            </span>
          )}
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </div>
      )}
    </Card>
  );
}

type Tpl = { kind: string; title: string; when: string; defaultBody: string; available: boolean; enabled: boolean; body: string; custom: boolean };
type TplResp = { templates: Tpl[]; variables: { name: string; sample: string }[] };

function MessagesCard({ readOnly }: { readOnly: boolean }) {
  const property = useCurrentProperty();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["templates", property.id], queryFn: () => api<TplResp>(`/properties/${property.id}/message-templates`) });
  const [editing, setEditing] = useState<Tpl | null>(null);

  return (
    <Card>
      <SectionHeader title="WhatsApp messages" body="The wording sent to guests. Staff always see a preview before WhatsApp opens." />
      {q.isLoading ? (
        <Spinner />
      ) : q.error ? (
        <div className="p-5"><ErrorNote message={q.error.message} /></div>
      ) : (
        <ul className="divide-y divide-line">
          {q.data!.templates.map((t) => (
            <li key={t.kind} className="flex items-center gap-3 px-5 py-3.5">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{t.title}</span>
                <span className="block text-sm text-muted">
                  {t.when}
                  {t.custom && ", customised"}
                </span>
              </span>
              {!t.available ? (
                <span className="rounded-full bg-sand px-2.5 py-0.5 text-xs font-semibold text-muted">Coming soon</span>
              ) : (
                <>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${t.enabled ? "bg-ready-bg text-ready" : "bg-sand text-muted"}`}>{t.enabled ? "On" : "Off"}</span>
                  {!readOnly && (
                    <Button size="sm" variant="ghost" aria-label={`Edit ${t.title}`} onClick={() => setEditing(t)}>
                      <Pencil className="size-4" />
                    </Button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && q.data && (
        <TemplateSheet
          tpl={editing}
          vars={q.data.variables}
          propertyId={property.id}
          onClose={() => setEditing(null)}
          onSaved={(r) => {
            qc.setQueryData(["templates", property.id], r);
            setEditing(null);
          }}
        />
      )}
    </Card>
  );
}

function renderSample(body: string, vars: { name: string; sample: string }[]) {
  const map = Object.fromEntries(vars.map((v) => [v.name, v.sample]));
  return body.replace(/\{([a-z_]+)\}/g, (m, k: string) => map[k] ?? m);
}

function TemplateSheet({ tpl, vars, propertyId, onClose, onSaved }: { tpl: Tpl; vars: { name: string; sample: string }[]; propertyId: string; onClose: () => void; onSaved: (r: TplResp) => void }) {
  const [body, setBody] = useState(tpl.body);
  const [enabled, setEnabled] = useState(tpl.enabled);
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api<TplResp>(`/properties/${propertyId}/message-templates/${tpl.kind}`, { method: "PUT", body: { enabled, body } }),
    onSuccess: onSaved,
    onError: (err) => setError(err instanceof ApiError ? err.fields?.body ?? err.message : "Couldn't save."),
  });
  const reset = useMutation({
    mutationFn: () => api<TplResp>(`/properties/${propertyId}/message-templates/${tpl.kind}`, { method: "DELETE" }),
    onSuccess: onSaved,
  });
  const insert = (name: string) => setBody((b) => `${b}{${name}}`);

  return (
    <Sheet
      open
      onClose={onClose}
      title={tpl.title}
      description={tpl.when}
      footer={
        <>
          {tpl.custom && (
            <Button variant="ghost" className="mr-auto" loading={reset.isPending} onClick={() => reset.mutate()}>
              Reset to default
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>Save message</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-brand-700" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Offer this message to staff
        </label>
        <Field label="Message" error={error}>
          {(id, d) => <Textarea id={id} aria-describedby={d} rows={10} value={body} onChange={(e) => setBody(e.target.value)} invalid={!!error} />}
        </Field>
        <div>
          <p className="mb-1.5 text-xs font-semibold text-muted">Tap to insert a field</p>
          <div className="flex flex-wrap gap-1.5">
            {vars.map((v) => (
              <button key={v.name} type="button" onClick={() => insert(v.name)} className="rounded-md border border-line-strong px-2 py-0.5 font-mono text-xs hover:bg-sand">
                {"{" + v.name + "}"}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-semibold text-muted">Preview with sample details</p>
          <div className="rounded-xl bg-chat p-3">
            <p className="max-w-[85%] rounded-lg rounded-tl-none bg-paper px-3 py-2 text-sm whitespace-pre-wrap shadow-sm">{renderSample(body, vars)}</p>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
