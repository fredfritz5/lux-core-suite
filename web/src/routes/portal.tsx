import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, Check, ChevronLeft, Loader2, Plus, RefreshCw, Trash2, UserPlus } from "lucide-react";
import heroLobby from "@/assets/hero-lobby.jpg";
import { useLogin } from "@/hooks/use-auth";
import { routeAfterAuth } from "@/lib/post-auth-routing";
import { registerTenant, type RegisterBranchInput } from "@/lib/api/tenants";
import { getBusinessUnitCatalog } from "@/lib/api/businessUnits";
import { listSubscriptionPlans } from "@/lib/api/subscriptions";
import { ApiError } from "@/lib/api/client";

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

interface BranchDraft {
  name: string;
  address: string;
  phone: string;
  email: string;
  // Subset of the org-wide selectedUnitIds this specific branch operates.
  // Starts as "every unit selected" — the common case — and can be
  // narrowed per branch.
  unitIds: string[];
}

function makeBranchDraft(defaultUnitIds: string[], name = ""): BranchDraft {
  return { name, address: "", phone: "", email: "", unitIds: [...defaultUnitIds] };
}

// A small, functional onboarding wizard — business units and plans are
// read from the live registry/database (never hardcoded here), a purely
// advisory plan recommendation the customer must still explicitly
// confirm, then branch configuration, account details, one review step,
// and a single POST /tenants call that provisions everything
// transactionally on the backend (Tenant, Owner, every branch, every
// branch's Business Unit installs, and the Subscription, all atomic).
const STEPS = ["units", "plan", "branches", "account", "review"] as const;
type Step = (typeof STEPS)[number];

interface SignupDraft {
  step: Step;
  selectedUnitIds: string[];
  planId: string;
  branches: BranchDraft[];
  orgName: string;
  email: string;
}

const SIGNUP_DRAFT_KEY = "razzo-stay-signup-draft";

function readSignupDraft(): SignupDraft | null {
  if (typeof window === "undefined") return null;

  try {
    const value = window.sessionStorage.getItem(SIGNUP_DRAFT_KEY);
    if (!value) return null;

    const draft = JSON.parse(value) as Partial<SignupDraft>;
    if (!draft.step || !STEPS.includes(draft.step)) return null;

    return {
      // Passwords are deliberately never persisted. A reload from the
      // review screen therefore returns to account details to collect them.
      step: draft.step === "review" ? "account" : draft.step,
      selectedUnitIds: Array.isArray(draft.selectedUnitIds) ? draft.selectedUnitIds : [],
      planId: typeof draft.planId === "string" ? draft.planId : "",
      branches: Array.isArray(draft.branches) ? draft.branches : [],
      orgName: typeof draft.orgName === "string" ? draft.orgName : "",
      email: typeof draft.email === "string" ? draft.email : "",
    };
  } catch {
    window.sessionStorage.removeItem(SIGNUP_DRAFT_KEY);
    return null;
  }
}

function SignupPage() {
  const navigate = useNavigate();
  const login = useLogin();

  const [restoredDraft] = useState(readSignupDraft);

  const [step, setStep] = useState<Step>(restoredDraft?.step ?? "units");
  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>(restoredDraft?.selectedUnitIds ?? []);
  const [planId, setPlanId] = useState<string>(restoredDraft?.planId ?? "");
  const [branches, setBranches] = useState<BranchDraft[]>(restoredDraft?.branches ?? []);
  const [orgName, setOrgName] = useState(restoredDraft?.orgName ?? "");
  const [email, setEmail] = useState(restoredDraft?.email ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const draft: SignupDraft = { step, selectedUnitIds, planId, branches, orgName, email };
    window.sessionStorage.setItem(SIGNUP_DRAFT_KEY, JSON.stringify(draft));
  }, [step, selectedUnitIds, planId, branches, orgName, email]);

  const catalog = useQuery({ queryKey: ["business-units", "catalog"], queryFn: getBusinessUnitCatalog });
  const plans = useQuery({ queryKey: ["subscription-plans"], queryFn: listSubscriptionPlans });

  const units = catalog.data ?? [];
  const planRows = plans.data ?? [];

  // Purely advisory — never auto-selects. The smallest plan whose
  // maxBusinessUnits comfortably fits the current selection, sorted by
  // displayOrder so "recommended" reads as the first plan that fits.
  const recommendedPlan = [...planRows]
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .find((p) => p.maxBusinessUnits === null || p.maxBusinessUnits >= selectedUnitIds.length);

  const selectedPlan = planRows.find((p) => p.id === planId);
  const branchLimit = selectedPlan?.maxProperties ?? null;
  const atBranchLimit = branchLimit !== null && branches.length >= branchLimit;

  const signup = useMutation({
    mutationFn: () =>
      registerTenant({
        onboarding: true,
        name: orgName,
        // The org's own contact email defaults to the owner's — they're
        // the same person/inbox for the overwhelming majority of
        // signups, and asking for it twice on this already-long wizard
        // isn't worth the friction it'd add.
        email,
        ownerEmail: email,
        ownerPassword: password,
        businessUnitIds: selectedUnitIds,
        planId: planId || undefined,
        properties: branches.map(
          (b): RegisterBranchInput => ({
            name: b.name,
            address: b.address || undefined,
            phone: b.phone || undefined,
            email: b.email,
            // Only sent when narrower than the full org-wide selection —
            // "every unit checked" is indistinguishable from "not specified"
            // on the backend, and both mean the same thing.
            businessUnitIds: b.unitIds.length === selectedUnitIds.length ? undefined : b.unitIds,
          }),
        ),
      }),
    onSuccess: () => {
      window.sessionStorage.removeItem(SIGNUP_DRAFT_KEY);
      // Sign them straight in rather than making them retype what they just
      // typed on a separate login screen.
      login.mutate(
        { email, password },
        {
          onSuccess: async (data) => {
            toast.success("Account created. Welcome in");
            navigate({ to: await routeAfterAuth() });
          },
          onError: () => {
            toast.success("Account created. Please sign in");
            navigate({ to: "/dashboard-login" });
          },
        },
      );
    },
    onError: (err: unknown) => setError(err instanceof ApiError ? err.message : "Could not create your account. Please try again."),
  });

  const busy = signup.isPending || login.isPending;

  const goNext = () => {
    setError(null);
    if (step === "units") {
      if (selectedUnitIds.length === 0) {
        setError("Choose at least one Business Unit. That's what you'll be able to operate.");
        return;
      }
      setStep("plan");
      return;
    }
    if (step === "plan") {
      if (!planId) {
        setError("Pick a plan to continue.");
        return;
      }
      // Entering the branches step for the first time — seed exactly one
      // branch, pre-filled with every selected unit, so the common
      // single-branch signup never has to touch a checkbox it doesn't need.
      setBranches((prev) => (prev.length === 0 ? [makeBranchDraft(selectedUnitIds)] : prev));
      setStep("branches");
      return;
    }
    if (step === "branches") {
      if (branches.length === 0) {
        setError("Add at least one branch.");
        return;
      }
      const unnamed = branches.findIndex((b) => !b.name.trim());
      if (unnamed !== -1) {
        setError(`Branch ${unnamed + 1} needs a name.`);
        return;
      }
      const noEmail = branches.findIndex((b) => !/.+@.+\..+/.test(b.email));
      if (noEmail !== -1) {
        setError(`Branch ${noEmail + 1} needs a valid email.`);
        return;
      }
      const empty = branches.findIndex((b) => b.unitIds.length === 0);
      if (empty !== -1) {
        setError(`Branch ${empty + 1} needs at least one Business Unit.`);
        return;
      }
      setStep("account");
      return;
    }
    if (step === "account") {
      if (!orgName.trim()) {
        setError("Enter your organization name.");
        return;
      }
      if (password.length < 8) {
        setError("Password must be at least 8 characters.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords don't match.");
        return;
      }
      setStep("review");
      return;
    }
  };

  const goBack = () => {
    setError(null);
    const idx = STEPS.indexOf(step);
    if (idx > 0) setStep(STEPS[idx - 1]);
  };

  const stepIndex = STEPS.indexOf(step);

  const addBranch = () => {
    if (atBranchLimit) return;
    setBranches((prev) => [...prev, makeBranchDraft(selectedUnitIds)]);
  };
  const removeBranch = (index: number) => setBranches((prev) => prev.filter((_, i) => i !== index));
  const updateBranch = (index: number, patch: Partial<BranchDraft>) =>
    setBranches((prev) => prev.map((b, i) => (i === index ? { ...b, ...patch } : b)));
  const toggleBranchUnit = (index: number, unitId: string) =>
    setBranches((prev) =>
      prev.map((b, i) =>
        i === index ? { ...b, unitIds: b.unitIds.includes(unitId) ? b.unitIds.filter((id) => id !== unitId) : [...b.unitIds, unitId] } : b,
      ),
    );

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="relative hidden lg:block">
        <img src={heroLobby} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-br from-black/60 to-black/30" />
        <div className="absolute inset-0 p-16 flex flex-col justify-between text-white">
          <Link to="/" className="font-display text-2xl">Razzo <span className="text-primary">Stay</span></Link>
          <div className="max-w-md">
            <div className="eyebrow !text-white/70">Get started</div>
            <h1 className="display-lg mt-4">Every part of your operation, on one platform.</h1>
            <p className="mt-4 text-white/70 leading-relaxed">
              A hotel, a standalone spa, a restaurant, a gym: choose what you actually run, across as many branches
              as your plan allows. Set up in minutes, ready for staff and guests alike.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-background flex items-center justify-center p-8">
        <div className="w-full max-w-md">
          <div className="lg:hidden mb-8 font-display text-2xl">Razzo <span className="text-primary">Stay</span></div>

          <div className="flex items-center gap-2 mb-8">
            {STEPS.map((s, i) => (
              <div key={s} className={`h-1 flex-1 rounded-full ${i <= stepIndex ? "bg-primary" : "bg-hairline"}`} />
            ))}
          </div>

          {step === "units" && (
            <div>
              <div className="eyebrow">Step 1 of {STEPS.length}</div>
              <h2 className="display-md mt-3">What do you operate?</h2>
              <p className="mt-3 text-subtle">Choose every Business Unit you run today. You can add more later.</p>

              {catalog.isLoading ? (
                <div className="mt-8 grid h-32 place-items-center">
                  <Loader2 className="h-6 w-6 animate-spin text-subtle" />
                </div>
              ) : catalog.isError ? (
                <div role="alert" className="mt-8 border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-800">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-medium">Business Units could not be loaded.</p>
                      <p className="mt-1 text-xs text-red-700">Check the connection and try again.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void catalog.refetch()}
                    className="mt-4 inline-flex items-center gap-2 border border-red-300 bg-white px-3 py-2 text-xs font-medium uppercase tracking-wide transition hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    Try again
                  </button>
                </div>
              ) : (
                <div className="mt-8 grid gap-2 max-h-80 overflow-y-auto">
                  {units.map((u) => {
                    const selected = selectedUnitIds.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() =>
                          setSelectedUnitIds((prev) => (selected ? prev.filter((id) => id !== u.id) : [...prev, u.id]))
                        }
                        className={`text-left border px-4 py-3 text-sm transition ${
                          selected ? "border-primary bg-primary/5" : "border-hairline hover:bg-stone/60"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <div className="font-medium">{u.name}</div>
                            <div className="mt-0.5 text-[11px] text-subtle">{u.description}</div>
                          </div>
                          {selected && <Check className="h-4 w-4 text-primary shrink-0" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {step === "plan" && (
            <div>
              <div className="eyebrow">Step 2 of {STEPS.length}</div>
              <h2 className="display-md mt-3">Choose your plan.</h2>
              <p className="mt-3 text-subtle">
                {selectedUnitIds.length} Business Unit{selectedUnitIds.length === 1 ? "" : "s"} selected.
                {recommendedPlan && ` Based on that, ${recommendedPlan.name} is the recommended plan.`}
              </p>

              {plans.isLoading ? (
                <div className="mt-8 grid h-32 place-items-center">
                  <Loader2 className="h-6 w-6 animate-spin text-subtle" />
                </div>
              ) : (
                <div className="mt-8 grid gap-3">
                  {[...planRows]
                    .sort((a, b) => a.displayOrder - b.displayOrder)
                    .map((p) => {
                      const selected = planId === p.id;
                      const fits = p.maxBusinessUnits === null || p.maxBusinessUnits >= selectedUnitIds.length;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setPlanId(p.id)}
                          className={`text-left border px-4 py-3 text-sm transition ${
                            selected ? "border-primary bg-primary/5" : "border-hairline hover:bg-stone/60"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2 font-medium">
                                {p.name}
                                {recommendedPlan?.id === p.id && (
                                  <span className="px-1.5 py-0.5 text-[9px] uppercase tracking-wide bg-primary/15 text-primary">Recommended</span>
                                )}
                              </div>
                              <div className="mt-0.5 text-[11px] text-subtle">
                                {p.maxBusinessUnits === null ? "Unlimited Business Units" : `Up to ${p.maxBusinessUnits} Business Unit(s)`}
                                {" · "}
                                {p.maxProperties === null ? "Unlimited branches" : `Up to ${p.maxProperties} branch${p.maxProperties === 1 ? "" : "es"}`}
                                {p.priceAmount ? ` · ${p.currency} ${Number(p.priceAmount).toLocaleString()}/mo` : " · Contact us"}
                                {!fits && " · not enough room for your selection"}
                              </div>
                            </div>
                            {selected && <Check className="h-4 w-4 text-primary shrink-0" />}
                          </div>
                        </button>
                      );
                    })}
                </div>
              )}
            </div>
          )}

          {step === "branches" && (
            <div>
              <div className="eyebrow">Step 3 of {STEPS.length}</div>
              <h2 className="display-md mt-3">Your branches.</h2>
              <p className="mt-3 text-subtle">
                Each branch is a physical location. Set its details and which of your selected Business Units it
                actually runs there. One branch covers most businesses; add more if you operate several locations.
              </p>

              <div className="mt-8 grid gap-5 max-h-[26rem] overflow-y-auto pr-1">
                {branches.map((branch, index) => (
                  <div key={index} className="border border-hairline p-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[11px] uppercase tracking-wide text-subtle">Branch {index + 1}</span>
                      {branches.length > 1 && (
                        <button type="button" onClick={() => removeBranch(index)} className="text-subtle hover:text-destructive">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="mt-3 grid gap-3">
                      <input
                        value={branch.name}
                        onChange={(e) => updateBranch(index, { name: e.target.value })}
                        placeholder={index === 0 ? "Baraka Suites, Nairobi" : "Branch name"}
                        className="border border-hairline bg-background px-3 py-2 text-sm"
                      />
                      <div className="grid grid-cols-2 gap-3">
                        <input
                          value={branch.address}
                          onChange={(e) => updateBranch(index, { address: e.target.value })}
                          placeholder="Address (optional)"
                          className="border border-hairline bg-background px-3 py-2 text-sm"
                        />
                        <input
                          value={branch.phone}
                          onChange={(e) => updateBranch(index, { phone: e.target.value })}
                          placeholder="Phone (optional)"
                          className="border border-hairline bg-background px-3 py-2 text-sm"
                        />
                      </div>
                      <input
                        type="email"
                        value={branch.email}
                        onChange={(e) => updateBranch(index, { email: e.target.value })}
                        placeholder="Branch email"
                        className="border border-hairline bg-background px-3 py-2 text-sm"
                      />
                      {selectedUnitIds.length > 1 && (
                        <div>
                          <span className="text-[11px] text-subtle">Business Units at this branch</span>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {units
                              .filter((u) => selectedUnitIds.includes(u.id))
                              .map((u) => {
                                const checked = branch.unitIds.includes(u.id);
                                return (
                                  <button
                                    key={u.id}
                                    type="button"
                                    onClick={() => toggleBranchUnit(index, u.id)}
                                    className={`px-2 py-1 text-[11px] border transition ${
                                      checked ? "border-primary bg-primary/5 text-foreground" : "border-hairline text-subtle"
                                    }`}
                                  >
                                    {u.name}
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={addBranch}
                disabled={atBranchLimit}
                className="btn-ghost mt-4 text-sm disabled:opacity-40"
                title={atBranchLimit ? `Your plan allows up to ${branchLimit} branch${branchLimit === 1 ? "" : "es"}` : undefined}
              >
                <Plus className="h-4 w-4" /> Add another branch
              </button>
              {atBranchLimit && (
                <p className="mt-2 text-xs text-subtle">
                  You've reached the branch limit for {selectedPlan?.name} ({branchLimit}). Choose a higher plan to add more.
                </p>
              )}
            </div>
          )}

          {step === "account" && (
            <div>
              <div className="eyebrow">Step 4 of {STEPS.length}</div>
              <h2 className="display-md mt-3">Your account.</h2>
              <p className="mt-3 text-subtle">You'll be the owner account. Add staff once you're in.</p>

              <div className="mt-8 grid gap-6">
                <label className="block border-b border-foreground/60 pb-2">
                  <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Organization name</span>
                  <input
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                    placeholder="Baraka Hospitality Group"
                  />
                </label>
                <label className="block border-b border-foreground/60 pb-2">
                  <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Your email</span>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                    placeholder="you@business.com"
                  />
                </label>
                <div className="grid grid-cols-2 gap-4">
                  <label className="block border-b border-foreground/60 pb-2">
                    <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Password</span>
                    <input
                      type="password"
                      required
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                      placeholder="••••••••"
                    />
                  </label>
                  <label className="block border-b border-foreground/60 pb-2">
                    <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Confirm</span>
                    <input
                      type="password"
                      required
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                      placeholder="••••••••"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {step === "review" && (
            <div>
              <div className="eyebrow">Step 5 of {STEPS.length}</div>
              <h2 className="display-md mt-3">Review &amp; create your account.</h2>

              <div className="mt-8 grid gap-4 text-sm max-h-[26rem] overflow-y-auto pr-1">
                <div className="border border-hairline p-4">
                  <div className="text-[11px] uppercase tracking-wide text-subtle">Organization</div>
                  <div className="mt-1">{orgName}</div>
                  <div className="text-xs text-subtle">{email}</div>
                </div>
                <div className="border border-hairline p-4">
                  <div className="text-[11px] uppercase tracking-wide text-subtle">Plan</div>
                  <div className="mt-1">{selectedPlan?.name}</div>
                </div>
                <div className="border border-hairline p-4">
                  <div className="text-[11px] uppercase tracking-wide text-subtle">
                    Branches ({branches.length}{branchLimit !== null ? ` / ${branchLimit}` : ""})
                  </div>
                  <div className="mt-2 grid gap-2">
                    {branches.map((b, i) => (
                      <div key={i}>
                        <div className="font-medium">{b.name || `Branch ${i + 1}`}</div>
                        <div className="text-xs text-subtle">
                          {units.filter((u) => b.unitIds.includes(u.id)).map((u) => u.name).join(", ")}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <p className="text-xs text-subtle">
                  This creates a {selectedPlan?.name} subscription in trial. No payment is taken today. A real
                  payment provider isn't connected yet in this environment.
                </p>
              </div>
            </div>
          )}

          {error && <p className="mt-6 text-sm text-destructive">{error}</p>}

          <div className="mt-8 flex items-center gap-3">
            {stepIndex > 0 && (
              <button type="button" onClick={goBack} className="btn-ghost" disabled={busy}>
                <ChevronLeft className="h-4 w-4" /> Back
              </button>
            )}
            {step === "review" ? (
              <button type="button" onClick={() => signup.mutate()} disabled={busy} className="btn-primary flex-1 justify-center disabled:opacity-50">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                Create account
              </button>
            ) : (
              <button type="button" onClick={goNext} className="btn-primary flex-1 justify-center">
                Continue
              </button>
            )}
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
