import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, Check, ChevronLeft, Loader2, RefreshCw, UserPlus } from "lucide-react";
import heroLobby from "@/assets/hero-lobby.jpg";
import { useLogin } from "@/hooks/use-auth";
import { routeAfterAuth } from "@/lib/post-auth-routing";
import { registerTenant } from "@/lib/api/tenants";
import { getBusinessUnitCatalog } from "@/lib/api/businessUnits";
import { listSubscriptionPlans } from "@/lib/api/subscriptions";
import { ApiError } from "@/lib/api/client";
import { validateSignupStep, recommendPlan, orderBusinessUnits, type SignupValues } from "@/lib/signup";

export const Route = createFileRoute("/portal")({
  head: () => ({
    meta: [
      { title: "Create your account | Razzo Stay" },
      { name: "description", content: "Set up your business on Razzo Stay." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SignupPage,
});

// UX-3 — a three-step registration. The audit found five steps with the plan and its limits shown before
// the person even had an account, a required branch email that duplicated the owner's, and the business
// name asked after the branch. Now:
//
//   1  What business do you operate?   (Accommodation first, then any other service)
//   2  Your business and account       (name, your email, password)
//   3  Your first property             (name, optional address and phone)
//
// The plan is chosen for them by the same "smallest plan that fits" rule the old wizard only *suggested*,
// and the property's contact email defaults to the owner's. Everything the server enforces is unchanged:
// POST /tenants still validates the payload, applies the plan's entitlements and creates the tenant, the
// owner, the property and its subscription in one transaction. Passwords are never saved in the draft.
const STEPS = ["units", "account", "property"] as const;
type Step = (typeof STEPS)[number];

interface SignupDraft extends Omit<SignupValues, "password" | "confirmPassword"> {
  step: Step;
}

const SIGNUP_DRAFT_KEY = "razzo-stay-signup-draft-v2";

function readSignupDraft(): SignupDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(SIGNUP_DRAFT_KEY);
    if (!value) return null;
    const d = JSON.parse(value) as Partial<SignupDraft>;
    if (!d.step || !STEPS.includes(d.step)) return null;
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    return {
      step: d.step,
      selectedUnitIds: Array.isArray(d.selectedUnitIds) ? d.selectedUnitIds.filter((x) => typeof x === "string") : [],
      orgName: str(d.orgName),
      email: str(d.email),
      propertyName: str(d.propertyName),
      address: str(d.address),
      phone: str(d.phone),
    };
  } catch {
    window.localStorage.removeItem(SIGNUP_DRAFT_KEY);
    return null;
  }
}

function SignupPage() {
  const navigate = useNavigate();
  const login = useLogin();
  const [step, setStep] = useState<Step>("units");
  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>([]);
  const [orgName, setOrgName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [propertyName, setPropertyName] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [draftLoaded, setDraftLoaded] = useState(false);

  // Restore saved progress after the first render (reading it during render would not match the
  // server-rendered page and breaks hydration).
  useEffect(() => {
    const restored = readSignupDraft();
    if (restored) {
      setStep(restored.step);
      setSelectedUnitIds(restored.selectedUnitIds);
      setOrgName(restored.orgName);
      setEmail(restored.email);
      setPropertyName(restored.propertyName);
      setAddress(restored.address);
      setPhone(restored.phone);
    }
    setDraftLoaded(true);
  }, []);

  // Save progress (never the password) so closing the tab or refreshing does not lose it.
  useEffect(() => {
    if (!draftLoaded) return;
    const draft: SignupDraft = { step, selectedUnitIds, orgName, email, propertyName, address, phone };
    window.localStorage.setItem(SIGNUP_DRAFT_KEY, JSON.stringify(draft));
  }, [draftLoaded, step, selectedUnitIds, orgName, email, propertyName, address, phone]);

  const catalog = useQuery({ queryKey: ["business-units", "catalog"], queryFn: getBusinessUnitCatalog });
  const plans = useQuery({ queryKey: ["subscription-plans"], queryFn: listSubscriptionPlans });
  const units = useMemo(() => orderBusinessUnits(catalog.data ?? []), [catalog.data]);
  const plan = useMemo(() => recommendPlan(plans.data ?? [], selectedUnitIds.length), [plans.data, selectedUnitIds.length]);

  const values: SignupValues = { selectedUnitIds, orgName, email, password, confirmPassword, propertyName, address, phone };
  const stepIndex = STEPS.indexOf(step);

  const signup = useMutation({
    mutationFn: () => {
      if (!plan) throw new Error("Plans could not be loaded. Check your connection and try again.");
      return registerTenant({
        onboarding: true,
        name: orgName.trim(),
        email: email.trim(),
        ownerEmail: email.trim(),
        ownerPassword: password,
        businessUnitIds: selectedUnitIds,
        planId: plan.id,
        // The property's contact email is the owner's; they can change it later in property settings.
        properties: [{ name: propertyName.trim(), address: address.trim() || undefined, phone: phone.trim() || undefined, email: email.trim() }],
      });
    },
    onSuccess: () => {
      window.localStorage.removeItem(SIGNUP_DRAFT_KEY);
      const runsAccommodation = selectedUnitIds.includes("accommodation");
      // Sign them straight in, then go to the guided setup (for Accommodation) or their normal landing.
      login.mutate(
        { email: email.trim(), password },
        {
          onSuccess: async () => {
            toast.success("Your business is ready. Let's set it up");
            navigate({ to: runsAccommodation ? "/dashboard/setup" : await routeAfterAuth() });
          },
          onError: () => {
            toast.success("Account created. Please sign in");
            navigate({ to: "/dashboard-login" });
          },
        },
      );
    },
    onError: (err: unknown) => setError(err instanceof ApiError || err instanceof Error ? err.message : "Could not create your account. Please try again."),
  });

  const busy = signup.isPending || login.isPending;

  const goNext = () => {
    setError(null);
    const problem = validateSignupStep(step, values);
    if (problem) return setError(problem);
    if (step === "units") return setStep("account");
    if (step === "account") {
      // The property is usually named after the business; start there so most people just press Create.
      if (!propertyName.trim()) setPropertyName(orgName.trim());
      return setStep("property");
    }
    signup.mutate();
  };

  const goBack = () => {
    setError(null);
    if (stepIndex > 0) setStep(STEPS[stepIndex - 1]);
  };

  const field = "mt-2 w-full bg-transparent outline-none font-display text-xl";
  const label = "text-[11px] tracking-[0.2em] uppercase text-subtle";

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="relative hidden lg:block">
        <img src={heroLobby} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-br from-black/60 to-black/30" />
        <div className="absolute inset-0 p-16 flex flex-col justify-between text-white">
          <Link to="/" className="font-display text-2xl">Razzo <span className="text-primary">Stay</span></Link>
          <div className="max-w-md">
            <div className="eyebrow !text-white/70">Get started</div>
            <h1 className="display-lg mt-4">Set up your business in minutes.</h1>
            <p className="mt-4 text-white/70 leading-relaxed">
              Tell us what you run, create your account and add your first property. Then we guide you through the
              rest, one simple step at a time. Add more properties whenever you grow.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-background flex items-center justify-center p-6 sm:p-8">
        <div className="w-full max-w-md">
          <div className="lg:hidden mb-8 font-display text-2xl">Razzo <span className="text-primary">Stay</span></div>

          <div className="flex items-center gap-2 mb-8" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={stepIndex + 1} aria-label="Registration progress">
            {STEPS.map((s, i) => (
              <div key={s} className={`h-1 flex-1 rounded-full ${i <= stepIndex ? "bg-primary" : "bg-hairline"}`} />
            ))}
          </div>

          {step === "units" && (
            <div>
              <div className="eyebrow">Step 1 of {STEPS.length}</div>
              <h2 className="display-md mt-3">What business do you operate?</h2>
              <p className="mt-3 text-subtle">Choose Accommodation, or any other service you run. You can add more later.</p>

              {catalog.isLoading ? (
                <div className="mt-8 grid h-32 place-items-center" role="status"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>
              ) : catalog.isError ? (
                <div role="alert" className="mt-8 border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-800">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-medium">The list of services could not be loaded.</p>
                      <p className="mt-1 text-xs text-red-700">Check the connection and try again.</p>
                    </div>
                  </div>
                  <button type="button" onClick={() => void catalog.refetch()} className="mt-4 inline-flex items-center gap-2 border border-red-300 bg-white px-3 py-2 text-xs font-medium uppercase tracking-wide transition hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2">
                    <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
                  </button>
                </div>
              ) : (
                <div className="mt-8 grid gap-2 max-h-[22rem] overflow-y-auto pr-1" role="group" aria-label="Services you run">
                  {units.map((u) => {
                    const selected = selectedUnitIds.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSelectedUnitIds((prev) => (selected ? prev.filter((id) => id !== u.id) : [...prev, u.id]))}
                        className={`text-left border px-4 py-3 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selected ? "border-primary bg-primary/5" : "border-hairline hover:bg-stone/60"}`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-medium">{u.name}</div>
                            <div className="mt-0.5 text-[11px] text-subtle">{u.description}</div>
                          </div>
                          {selected && <Check className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {step === "account" && (
            <div>
              <div className="eyebrow">Step 2 of {STEPS.length}</div>
              <h2 className="display-md mt-3">Your business and account.</h2>
              <p className="mt-3 text-subtle">You'll be the owner of the account. You can add your team once you're in.</p>
              <div className="mt-8 grid gap-6">
                <label className="block border-b border-foreground/60 pb-2">
                  <span className={label}>Business name</span>
                  <input required autoComplete="organization" value={orgName} onChange={(e) => setOrgName(e.target.value)} className={field} placeholder="Baraka Hospitality" />
                </label>
                <label className="block border-b border-foreground/60 pb-2">
                  <span className={label}>Your email</span>
                  <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} placeholder="you@business.com" />
                </label>
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 sm:gap-4">
                  <label className="block border-b border-foreground/60 pb-2">
                    <span className={label}>Password</span>
                    <input type="password" required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={field} placeholder="At least 8 characters" />
                  </label>
                  <label className="block border-b border-foreground/60 pb-2">
                    <span className={label}>Confirm password</span>
                    <input type="password" required autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className={field} placeholder="Type it again" />
                  </label>
                </div>
              </div>
            </div>
          )}

          {step === "property" && (
            <div>
              <div className="eyebrow">Step 3 of {STEPS.length}</div>
              <h2 className="display-md mt-3">Your first property.</h2>
              <p className="mt-3 text-subtle">The place where you welcome guests. You can add more properties later if you grow.</p>
              <div className="mt-8 grid gap-6">
                <label className="block border-b border-foreground/60 pb-2">
                  <span className={label}>Property name</span>
                  <input required value={propertyName} onChange={(e) => setPropertyName(e.target.value)} className={field} placeholder="Baraka Suites, Nairobi" />
                </label>
                <label className="block border-b border-foreground/60 pb-2">
                  <span className={label}>Address or town <span className="normal-case tracking-normal">(optional)</span></span>
                  <input autoComplete="street-address" value={address} onChange={(e) => setAddress(e.target.value)} className={field} placeholder="Westlands, Nairobi" />
                </label>
                <label className="block border-b border-foreground/60 pb-2">
                  <span className={label}>Phone <span className="normal-case tracking-normal">(optional)</span></span>
                  <input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={field} placeholder="0700 000 000" />
                </label>
              </div>
              <p className="mt-6 text-xs text-subtle">Starts as a free trial. No payment is taken today.</p>
            </div>
          )}

          {error && <p role="alert" className="mt-6 text-sm text-destructive">{error}</p>}

          <div className="mt-8 flex items-center gap-3">
            {stepIndex > 0 && (
              <button type="button" onClick={goBack} className="btn-ghost" disabled={busy}>
                <ChevronLeft className="h-4 w-4" /> Back
              </button>
            )}
            <button type="button" onClick={goNext} disabled={busy} className="btn-primary flex-1 justify-center disabled:opacity-50">
              {step === "property" ? (busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />) : null}
              {step === "property" ? "Create my business" : "Continue"}
            </button>
          </div>

          <div className="mt-10 pt-6 border-t border-hairline text-sm text-subtle flex flex-wrap gap-4">
            <Link to="/dashboard-login" className="link-underline">Already have an account? Sign in</Link>
            <Link to="/" className="link-underline ml-auto">← Public site</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
