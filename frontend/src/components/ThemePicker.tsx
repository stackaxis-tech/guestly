import clsx from "clsx";
import { Check, Moon, Smartphone, Sun, type LucideIcon } from "lucide-react";
import { useThemeChoice, type ThemeChoice } from "../lib/theme";
import { haptic } from "../lib/native";

const options: { value: ThemeChoice; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Match device", icon: Smartphone },
];

/** Light / Dark / Match device. Saved on this phone or browser only. */
export function ThemePicker() {
  const [choice, setChoice] = useThemeChoice();
  return (
    <div>
      <div role="radiogroup" aria-label="Appearance" className="grid grid-cols-3 gap-2.5">
        {options.map((o) => {
          const on = o.value === choice;
          const Icon = o.icon;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => {
                if (!on) haptic();
                setChoice(o.value);
              }}
              className={clsx(
                "pressable relative flex flex-col items-center gap-2 rounded-xl border px-2 pt-4 pb-3 text-sm font-semibold transition-colors",
                on ? "border-brand-700 bg-brand-50 text-ink ring-1 ring-brand-700" : "border-line bg-paper text-ink-soft hover:border-line-strong hover:bg-sand",
              )}
            >
              <span className={clsx("flex size-10 items-center justify-center rounded-full", on ? "bg-paper text-brand-700" : "bg-sand text-ink-soft")}>
                <Icon className="size-5" strokeWidth={1.75} aria-hidden />
              </span>
              <span className="truncate">{o.label}</span>
              {on && (
                <span className="absolute top-2 right-2 flex size-4 items-center justify-center rounded-full bg-brand-700 text-white" aria-hidden>
                  <Check className="size-3" strokeWidth={3} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-sm text-muted">Match device follows your phone’s dark mode. Saved on this device only.</p>
    </div>
  );
}
