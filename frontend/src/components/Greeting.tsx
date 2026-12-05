/**
 * The Today greeting: "Good morning, Alan" with the full date under it.
 *
 * Two weights carry it, no decoration: the salutation in a lighter weight and softer ink, the name heavy.
 * Manrope is set tight (-0.03em) at this size and on a 1.15 line height; the date is DM Sans, one step down,
 * 6px below. Time of day and the date follow the hotel's clock (India), not the device's.
 */
import clsx from "clsx";

const IST = "Asia/Kolkata";

function salutation(now = new Date()) {
  const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hourCycle: "h23", timeZone: IST }).format(now));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** "alan" → "Alan", "mary-ann" → "Mary-Ann". Only the first name, only for display. */
export function displayFirstName(name = "") {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return first.replace(/(^|[-'’])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toLocaleUpperCase("en-IN"));
}

function fullDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: IST }).format(now);
}

export function Greeting({ name, place, size = "phone" }: { name?: string; place?: string; size?: "phone" | "desktop" }) {
  const first = displayFirstName(name);
  return (
    <div className="min-w-0">
      <h1
        className={clsx(
          "font-display leading-[1.15] tracking-[-0.03em] text-balance",
          size === "phone" ? "text-[26px] min-[380px]:text-[28px]" : "text-[32px]",
        )}
      >
        <span className="font-semibold text-ink-soft">{salutation()}{first && ","}</span>
        {first && <> <span className="whitespace-nowrap font-extrabold text-ink">{first}</span></>}
      </h1>
      <p className={clsx("mt-1.5 text-muted", size === "phone" ? "text-[15px]" : "text-base")}>
        {fullDate()}
        {place && `, ${place}`}
      </p>
    </div>
  );
}
