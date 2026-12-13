import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Save,
  Upload,
  Building2,
  ShieldCheck,
  Users,
  Bell,
  SlidersHorizontal,
  Info,
  Trash2,
  Sun,
  Moon,
  Monitor,
} from "lucide-react";
import PageHeader from "../components/ui/PageHeader";
import Card, { CardHeader } from "../components/ui/Card";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import Toggle from "../components/ui/Toggle";
import { Field, Input, Select } from "../components/ui/Field";
import { BrandMark } from "../components/layout/Sidebar";
import { useToast } from "../components/ui/Toast";
import { useSettings } from "../context/SettingsContext";
import { useTheme } from "../context/ThemeContext";
import { supabase } from "../lib/supabaseClient";
import { dbMessage } from "../lib/db";
import { securityScore } from "../lib/security";
import {
  CURRENCIES,
  DATE_FORMATS,
  EXPIRY_OPTIONS,
  TIMEOUT_OPTIONS,
  diffSettings,
  validateSettings,
} from "../lib/settingsValidation";
import { cn } from "../lib/cn";
import useQuery from "../hooks/useQuery";

const SECTIONS = [
  ["general", "General", Building2],
  ["appearance", "Appearance", Sun],
  ["security", "Security", ShieldCheck],
  ["roles", "Users & Roles", Users],
  ["notifications", "Notifications", Bell],
  ["preferences", "System Preferences", SlidersHorizontal],
];
const MAX_LOGO = 2 * 1024 * 1024;
const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];
const zones = () => {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return [
      "UTC",
      "America/Chicago",
      "America/New_York",
      "America/Los_Angeles",
      "Europe/London",
      "Europe/Paris",
      "Asia/Manila",
      "Asia/Tokyo",
      "Australia/Sydney",
    ];
  }
};
const Note = ({ children }) => (
  <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-surface px-3 py-2 text-[10px] text-ink-muted">
    <Info size={12} className="mt-px shrink-0" />
    {children}
  </p>
);

export default function Settings() {
  const toast = useToast();
  const { settings, save } = useSettings();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [draft, setDraft] = useState(settings);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [active, setActive] = useState("general");
  const fileRef = useRef(null);
  const refs = {
    general: useRef(null),
    appearance: useRef(null),
    security: useRef(null),
    roles: useRef(null),
    notifications: useRef(null),
    preferences: useRef(null),
  };

  useEffect(() => {
    setDraft(settings);
  }, [settings]);
  const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const flip = (k) => (v) => setDraft((d) => ({ ...d, [k]: v }));
  const changes = useMemo(
    () => diffSettings(settings, draft),
    [settings, draft],
  );
  const dirty = Object.keys(changes).length > 0;

  const hasTfa = useQuery(
    async () => (await supabase.auth.mfa.listFactors()).data?.totp?.length > 0,
    [],
  );
  const posture = securityScore(draft, Boolean(hasTfa.data));

  const go = (id) => {
    setActive(id);
    refs[id].current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const onSave = async () => {
    const er = validateSettings(draft);
    setErrors(er);
    if (Object.keys(er).length)
      return toast.error("Please fix the highlighted fields");
    setSaving(true);
    try {
      await save(changes);
      toast.success(
        "Settings saved",
        `${Object.keys(changes).length} setting${Object.keys(changes).length === 1 ? "" : "s"} updated and logged in the audit trail.`,
      );
    } catch (err) {
      toast.error("Couldn’t save settings", dbMessage(err));
    } finally {
      setSaving(false);
    }
  };
  const onDiscard = () => {
    setDraft(settings);
    setErrors({});
  };

  const uploadLogo = async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type))
      return toast.error("Unsupported file", "Use a PNG, JPG or WebP image.");
    if (file.size > MAX_LOGO)
      return toast.error("File too large", "The logo must be 2 MB or smaller.");
    setUploading(true);
    const ext =
      file.type === "image/png"
        ? "png"
        : file.type === "image/webp"
          ? "webp"
          : "jpg";
    const { error: upErr } = await supabase.storage
      .from("branding")
      .upload(`logo.${ext}`, file, { upsert: true, contentType: file.type });
    if (upErr) {
      setUploading(false);
      return toast.error("Upload failed", upErr.message);
    }
    const url = `${supabase.storage.from("branding").getPublicUrl(`logo.${ext}`).data.publicUrl}?v=${Date.now()}`;
    try {
      await save({ logo_url: url });
      toast.success("Logo updated");
    } catch (e) {
      toast.error("Couldn’t save the logo", dbMessage(e));
    } finally {
      setUploading(false);
    }
  };
  const removeLogo = async () => {
    try {
      await save({ logo_url: "" });
      toast.success("Logo removed");
    } catch (e) {
      toast.error("Couldn’t remove the logo", dbMessage(e));
    }
  };

  return (
    <>
      <PageHeader
        crumb="Administration / System Settings"
        title="System settings"
        description="Configure company identity, security controls, permissions, notifications, and regional preferences."
        actions={
          <>
            <Button onClick={onDiscard} disabled={!dirty}>
              Discard
            </Button>
            <Button
              variant="primary"
              icon={Save}
              loading={saving}
              disabled={!dirty}
              onClick={onSave}
            >
              Save changes
            </Button>
          </>
        }
      />

      <div
        role="tablist"
        className="flex gap-1 overflow-x-auto rounded-card border border-line bg-panel p-1.5 shadow-card"
      >
        {SECTIONS.map(([id, label, Icon]) => (
          <button
            key={id}
            role="tab"
            aria-selected={active === id}
            onClick={() => go(id)}
            className={cn(
              "flex h-9 min-w-[120px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 text-[11px]",
              active === id
                ? "bg-brand-soft font-semibold text-brand"
                : "text-ink-2 hover:bg-surface",
            )}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1.25fr_1fr]">
        <div className="flex flex-col gap-4">
          <Card ref={refs.general} className="scroll-mt-4 p-5" id="general">
            <CardHeader
              title="General"
              subtitle="Company identity and owner-facing contact details"
            />
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <BrandMark
                size={56}
                logoUrl={settings.logo_url}
                name={settings.company_name}
              />
              <div className="flex flex-col gap-1.5">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={uploadLogo}
                  aria-label="Logo file"
                />
                <div className="flex gap-2">
                  <Button
                    icon={Upload}
                    loading={uploading}
                    onClick={() => fileRef.current?.click()}
                  >
                    Upload logo
                  </Button>
                  {settings.logo_url && (
                    <Button variant="ghost" icon={Trash2} onClick={removeLogo}>
                      Remove
                    </Button>
                  )}
                </div>
                <p className="text-[10px] text-ink-faint">
                  PNG, JPG or WebP · max 2 MB. Saved immediately.
                </p>
              </div>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field
                  label="Company name"
                  htmlFor="s-name"
                  error={errors.company_name}
                >
                  <Input
                    id="s-name"
                    value={draft.company_name}
                    onChange={set("company_name")}
                    error={errors.company_name}
                  />
                </Field>
              </div>
              <Field
                label="Support email"
                htmlFor="s-email"
                error={errors.support_email}
              >
                <Input
                  id="s-email"
                  type="email"
                  value={draft.support_email}
                  onChange={set("support_email")}
                  error={errors.support_email}
                  placeholder="support@yourcompany.com"
                />
              </Field>
              <Field
                label="Contact phone"
                htmlFor="s-phone"
                error={errors.contact_phone}
              >
                <Input
                  id="s-phone"
                  value={draft.contact_phone}
                  onChange={set("contact_phone")}
                  error={errors.contact_phone}
                  placeholder="+1 312 555 0100"
                />
              </Field>
            </div>
          </Card>

          <Card ref={refs.roles} className="scroll-mt-4 p-5" id="roles">
            <CardHeader
              title="User & Roles"
              subtitle="Permission defaults and access control"
            />
            <div className="mt-2">
              <Toggle
                label="Require manager approval for staff changes"
                description="Super Admin approval remains required for managers."
                checked={draft.require_manager_approval}
                onChange={flip("require_manager_approval")}
              />
              <Toggle
                label="Restrict cross-organization data"
                description="Staff can only access their assigned organization."
                checked={draft.restrict_cross_org_data}
                onChange={flip("restrict_cross_org_data")}
              />
              <Toggle
                label="Quarterly access review"
                description="Prompt managers to certify staff permissions every 90 days."
                checked={draft.quarterly_access_review}
                onChange={flip("quarterly_access_review")}
              />
            </div>
            <Note>
              These policies are saved for when managers and staff get their own
              portal access. Today only the Super Admin can sign in, so the
              database already blocks everyone else from company data.
            </Note>
            <div className="mt-3 flex justify-end">
              <Link
                to="/users"
                className="inline-flex h-[38px] items-center rounded-lg border border-line-strong bg-panel px-3.5 text-[13px] text-ink-2 hover:bg-surface"
              >
                Manage role matrix
              </Link>
            </div>
          </Card>

          <Card
            ref={refs.preferences}
            className="scroll-mt-4 p-5"
            id="preferences"
          >
            <CardHeader
              title="System Preferences"
              subtitle="Defaults used across screens, exports and reports"
            />
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Field label="Currency" htmlFor="s-cur">
                <Select
                  id="s-cur"
                  value={draft.currency}
                  onChange={set("currency")}
                >
                  {CURRENCIES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Date format" htmlFor="s-df">
                <Select
                  id="s-df"
                  value={draft.date_format}
                  onChange={set("date_format")}
                >
                  {DATE_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Language" htmlFor="s-lang">
                <Select id="s-lang" value="en-US" disabled>
                  <option value="en-US">English (US)</option>
                </Select>
              </Field>
              <Field label="Time zone" htmlFor="s-tz">
                <Select
                  id="s-tz"
                  value={draft.timezone}
                  onChange={set("timezone")}
                >
                  {!zones().includes(draft.timezone) && (
                    <option value={draft.timezone}>{draft.timezone}</option>
                  )}
                  {zones().map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="sm:col-span-2">
                <Field
                  label="Default low-stock threshold for new products"
                  htmlFor="s-th"
                  error={errors.low_stock_default_threshold}
                >
                  <Input
                    id="s-th"
                    inputMode="numeric"
                    value={draft.low_stock_default_threshold}
                    onChange={set("low_stock_default_threshold")}
                    error={errors.low_stock_default_threshold}
                  />
                </Field>
              </div>
            </div>
            <Note>
              Currency, date format and time zone change how every screen shows
              money and dates. Amounts are not converted. Only English (US) is
              available for now.
            </Note>
          </Card>
        </div>

        <div className="flex flex-col gap-4">
          <Card
            ref={refs.appearance}
            className="scroll-mt-4 p-5"
            id="appearance"
          >
            <CardHeader
              title="Appearance"
              subtitle="Choose how the Super Admin workspace looks on this device"
            />
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                {
                  id: "light",
                  label: "Light",
                  description: "Bright and clear",
                  Icon: Sun,
                },
                {
                  id: "dark",
                  label: "Dark",
                  description: "Comfortable in low light",
                  Icon: Moon,
                },
                {
                  id: "system",
                  label: "System",
                  description: "Follow device settings",
                  Icon: Monitor,
                },
              ].map(({ id, label, description, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTheme(id)}
                  aria-pressed={theme === id}
                  className={cn(
                    "flex min-h-[92px] flex-col items-start gap-2 rounded-xl border p-3 text-left transition-all",
                    theme === id
                      ? "border-brand bg-brand-soft/60 ring-1 ring-brand/20"
                      : "border-line bg-panel hover:border-line-strong hover:bg-surface",
                  )}
                >
                  <span className="flex w-full items-center justify-between">
                    <Icon
                      size={17}
                      className={theme === id ? "text-brand" : "text-ink-muted"}
                    />
                    {theme === id && <Badge tone="info">Selected</Badge>}
                  </span>
                  <span>
                    <span className="block text-[12px] font-semibold text-ink">
                      {label}
                    </span>
                    <span className="block text-[10px] text-ink-muted">
                      {description}
                    </span>
                  </span>
                </button>
              ))}
            </div>
            <Note>
              Appearance is saved locally for this browser and does not change
              shared company settings. Current display:{" "}
              {resolvedTheme === "dark" ? "Dark" : "Light"}.
            </Note>
          </Card>

          <Card ref={refs.security} className="scroll-mt-4 p-5" id="security">
            <CardHeader
              title="Security"
              subtitle="Authentication and session controls"
            />
            <div
              className={cn(
                "mt-3 flex items-center justify-between rounded-lg px-3 py-2.5 text-[12px]",
                posture.score >= 85
                  ? "bg-success-soft text-success"
                  : posture.score >= 60
                    ? "bg-warning-soft text-warning"
                    : "bg-danger-soft text-danger",
              )}
            >
              <span className="flex items-center gap-2">
                <ShieldCheck size={15} /> Security posture
              </span>
              <b>
                {posture.label} · {posture.score}/100
              </b>
            </div>
            <div className="mt-2">
              <Toggle
                label="Require two-factor authentication"
                description="Reminds every Super Admin until 2FA is on. Turn it on in your Profile."
                checked={draft.require_2fa}
                onChange={flip("require_2fa")}
              />
              <Toggle
                label="Complex password policy"
                description="12+ characters, uppercase, number and symbol. Always enforced."
                checked
                locked
              />
            </div>
            <div className="mt-3 grid gap-3">
              <Field label="Session timeout" htmlFor="s-to">
                <Select
                  id="s-to"
                  value={draft.session_timeout_minutes}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      session_timeout_minutes: Number(e.target.value),
                    }))
                  }
                >
                  {TIMEOUT_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m >= 60
                        ? `${m / 60} hour${m > 60 ? "s" : ""}`
                        : `${m} minutes`}
                    </option>
                  ))}
                  {!TIMEOUT_OPTIONS.includes(
                    Number(draft.session_timeout_minutes),
                  ) && (
                    <option value={draft.session_timeout_minutes}>
                      {draft.session_timeout_minutes} minutes
                    </option>
                  )}
                </Select>
              </Field>
              <Field label="Password expiry" htmlFor="s-pe">
                <Select
                  id="s-pe"
                  value={draft.password_expiry_days}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      password_expiry_days: Number(e.target.value),
                    }))
                  }
                >
                  {EXPIRY_OPTIONS.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Note>
              Inactive people are signed out after the session timeout. When a
              password is older than the expiry, a reminder to change it appears
              at the top of every page.
            </Note>
            <div className="mt-3">
              <Link
                to="/logs?module=Authentication"
                className="inline-flex h-[38px] items-center gap-2 rounded-lg border border-line-strong bg-panel px-3.5 text-[13px] text-ink-2 hover:bg-surface"
              >
                <ShieldCheck size={15} /> Review security events
              </Link>
            </div>
          </Card>

          <Card
            ref={refs.notifications}
            className="scroll-mt-4 p-5"
            id="notifications"
          >
            <CardHeader
              title="Notifications"
              subtitle="Operational and security alerts"
            />
            <div className="mt-2">
              <Toggle
                label="Low stock alerts"
                description="Show products that cross their threshold in the bell menu."
                checked={draft.notify_low_stock}
                onChange={flip("notify_low_stock")}
              />
              <Toggle
                label="Transaction exceptions"
                description="Pending, canceled, and refunded transactions."
                checked={draft.notify_txn_exceptions}
                onChange={flip("notify_txn_exceptions")}
              />
              <Toggle
                label="Security alerts"
                description="Audit events (warnings and failures) waiting for review."
                checked={draft.notify_security_alerts}
                onChange={flip("notify_security_alerts")}
              />
              <Toggle
                label="Weekly executive summary"
                description="Preference saved. Email delivery isn’t set up yet."
                checked={draft.weekly_summary}
                onChange={flip("weekly_summary")}
              />
            </div>
            <div className="mt-3">
              <Field
                label="Delivery email"
                htmlFor="s-de"
                error={errors.delivery_email}
              >
                <Input
                  id="s-de"
                  type="email"
                  value={draft.delivery_email}
                  onChange={set("delivery_email")}
                  error={errors.delivery_email}
                  placeholder="you@yourcompany.com"
                />
              </Field>
            </div>
            <Note>
              Alerts appear in the app’s bell menu. Sending them by email needs
              an email service, which this version doesn’t include.
            </Note>
          </Card>
        </div>
      </div>
    </>
  );
}
