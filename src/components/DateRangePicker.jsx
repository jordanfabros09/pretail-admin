import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { CalendarDays, Check, ChevronDown } from "lucide-react";
import {
  PRESETS,
  dayCount,
  formatRange,
  isValidRange,
  localISO,
  presetRange,
  rangeLabel,
} from "../lib/dates";

const PANEL_WIDTH = 332;
const GAP = 8;

// Button showing the current range; opens a floating panel with flexible presets (Today … All time)
// and custom dates. The panel is rendered in a portal so cards/topbar can never cover or clip it.
export default function DateRangePicker({ value, onChange, align = "right" }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({
    top: 0,
    left: 0,
    width: PANEL_WIDTH,
    maxHeight: 480,
  });
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const today = localISO();
  const valid = isValidRange(value);
  const activeId =
    value.preset ||
    PRESETS.find((p) => {
      if (p.id === "all") return false;
      const r = p.range(new Date());
      return r.from === value.from && r.to === value.to;
    })?.id ||
    "custom";

  const place = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = Math.min(PANEL_WIDTH, window.innerWidth - GAP * 2);
    let left = align === "right" ? rect.right - width : rect.left;
    left = Math.max(GAP, Math.min(left, window.innerWidth - width - GAP));
    const top = rect.bottom + GAP;
    setPos({
      top,
      left,
      width,
      maxHeight: Math.max(240, window.innerHeight - top - GAP),
    });
  }, [align]);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (
        triggerRef.current?.contains(e.target) ||
        panelRef.current?.contains(e.target)
      )
        return;
      setOpen(false);
    };
    const esc = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place]);

  const pick = (id) => {
    onChange({ ...presetRange(id, new Date()), preset: id });
    setOpen(false);
  };
  const edit = (patch) => onChange({ ...value, ...patch, preset: "custom" });
  const label = valid
    ? rangeLabel({ ...value, preset: activeId })
    : "Select dates";

  return (
    <div ref={triggerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Date range: ${formatRange(value)}`}
        className={`inline-flex h-[38px] items-center gap-2 whitespace-nowrap rounded-lg border bg-panel px-3 text-[13px] text-ink-2 transition-colors hover:bg-surface ${open ? "border-brand ring-2 ring-brand/20" : "border-line-strong"}`}
      >
        <CalendarDays size={15} className="text-ink-muted" />
        <span className="font-medium text-ink">{label}</span>
        {valid && activeId !== "all" && activeId !== "custom" && (
          <span className="hidden text-[12px] text-ink-muted xl:inline">
            · {formatRange(value)}
          </span>
        )}
        <ChevronDown
          size={14}
          className={`text-ink-muted transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Choose a date range"
            style={{
              position: "fixed",
              top: pos.top,
              left: pos.left,
              width: pos.width,
              maxHeight: pos.maxHeight,
            }}
            className="z-[55] overflow-y-auto rounded-card border border-line bg-panel p-3 shadow-modal"
          >
            <p className="px-1 pb-2 text-[10px] font-semibold uppercase tracking-[.08em] text-ink-muted">
              Quick ranges
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {PRESETS.map((p) => {
                const active = activeId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => pick(p.id)}
                    aria-pressed={active}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[12px] transition-colors ${active ? "border-brand bg-brand-soft font-semibold text-brand" : "border-line text-ink-2 hover:bg-surface"}`}
                  >
                    <span className="truncate">{p.label}</span>
                    {active && <Check size={13} className="shrink-0" />}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 border-t border-line pt-3">
              <p className="px-1 pb-2 text-[10px] font-semibold uppercase tracking-[.08em] text-ink-muted">
                Custom range
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label
                  htmlFor="drp-from"
                  className="flex flex-col gap-1 text-[11px] text-ink-muted"
                >
                  From
                  <input
                    id="drp-from"
                    type="date"
                    value={activeId === "all" ? "" : value.from}
                    max={today}
                    onChange={(e) => edit({ from: e.target.value })}
                    className="h-9 rounded-lg border border-line-strong bg-panel px-2 text-[12px] text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                  />
                </label>
                <label
                  htmlFor="drp-to"
                  className="flex flex-col gap-1 text-[11px] text-ink-muted"
                >
                  To
                  <input
                    id="drp-to"
                    type="date"
                    value={value.to}
                    max={today}
                    onChange={(e) => edit({ to: e.target.value })}
                    className="h-9 rounded-lg border border-line-strong bg-panel px-2 text-[12px] text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                  />
                </label>
              </div>
              {!valid && (
                <p role="alert" className="mt-2 text-[11px] text-danger">
                  “From” must be on or before “To”.
                </p>
              )}
            </div>

            <div className="mt-3 flex items-center justify-between rounded-lg bg-surface px-3 py-2 text-[11px] text-ink-muted">
              <span>
                {valid
                  ? activeId === "all"
                    ? "Every recorded transaction"
                    : formatRange(value)
                  : "Select valid dates"}
              </span>
              {valid && activeId !== "all" && (
                <b className="text-ink-2">
                  {dayCount(value)} {dayCount(value) === 1 ? "day" : "days"}
                </b>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
