import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { KeyRound, Loader2, User } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import {
  useGuestChangePassword,
  useGuestUpdateProfile,
  useRequireGuestAuth,
} from "@/hooks/use-guest-auth";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/account/profile")({
  head: () => ({
    meta: [{ title: "Profile — Guest Portal" }, { name: "robots", content: "noindex" }],
  }),
  component: ProfilePage,
});

function ProfilePage() {
  const { guest, isLoading, isReady } = useRequireGuestAuth();

  if (isLoading || !isReady) {
    return (
      <SiteShell portal>
        <div className="grid h-screen place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      </SiteShell>
    );
  }

  return (
    <SiteShell portal>
      <div className="pt-32 pb-24 container-page max-w-xl">
        <div className="flex items-center gap-3">
          <User className="h-5 w-5 text-primary" />
          <div className="eyebrow">Profile</div>
        </div>
        <h1 className="display-lg mt-3">Your details.</h1>

        <div className="mt-12">
          <DetailsForm name={guest!.name} email={guest!.email ?? ""} phone={guest!.phone ?? ""} />
        </div>

        <div className="mt-16 pt-12 border-t border-hairline">
          <div className="eyebrow">Security</div>
          <h2 className="display-md mt-3">Change your password.</h2>
          {guest!.passwordIsTemporary && (
            <p className="mt-3 text-sm text-primary">
              You're still using the temporary password we emailed you — choose one of your own
              below.
            </p>
          )}
          <div className="mt-8">
            <ChangePasswordForm />
          </div>
        </div>
      </div>
    </SiteShell>
  );
}

function DetailsForm({ name, email, phone }: { name: string; email: string; phone: string }) {
  const update = useGuestUpdateProfile();
  const [form, setForm] = useState({ name, email, phone });

  // Reflects a fresh guest.* the moment it lands (e.g. right after this
  // same mutation succeeds) — fine to depend on the primitives here since
  // they only ever change when the underlying guest record actually does.
  useEffect(() => setForm({ name, email, phone }), [name, email, phone]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim() || !form.phone.trim()) {
      toast.error("Fill in your name, email, and phone.");
      return;
    }
    update.mutate(form, {
      onSuccess: () => toast.success("Details updated"),
      onError: (err) =>
        toast.error(err instanceof ApiError ? err.message : "Could not update your details."),
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-6">
      <label className="block border-b border-foreground/60 pb-2">
        <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Name</span>
        <input
          required
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          className="mt-2 w-full bg-transparent outline-none font-display text-xl"
        />
      </label>
      <label className="block border-b border-foreground/60 pb-2">
        <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Email</span>
        <input
          type="email"
          required
          value={form.email}
          onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
          className="mt-2 w-full bg-transparent outline-none font-display text-xl"
        />
      </label>
      <label className="block border-b border-foreground/60 pb-2">
        <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Phone</span>
        <input
          required
          value={form.phone}
          onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
          className="mt-2 w-full bg-transparent outline-none font-display text-xl"
        />
      </label>
      <button
        type="submit"
        disabled={update.isPending}
        className="btn-primary mt-2 disabled:opacity-50 justify-self-start"
      >
        {update.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save details"}
      </button>
    </form>
  );
}

function ChangePasswordForm() {
  const changePassword = useGuestChangePassword();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New passwords don't match.");
      return;
    }
    changePassword.mutate(
      { currentPassword, newPassword },
      {
        onSuccess: () => {
          toast.success("Password changed");
          setCurrentPassword("");
          setNewPassword("");
          setConfirmPassword("");
        },
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Could not change your password."),
      },
    );
  };

  return (
    <form onSubmit={submit} className="grid gap-6">
      <label className="block border-b border-foreground/60 pb-2">
        <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Current password</span>
        <input
          type="password"
          required
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          className="mt-2 w-full bg-transparent outline-none font-display text-xl"
          placeholder="••••••••"
        />
      </label>
      <label className="block border-b border-foreground/60 pb-2">
        <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">New password</span>
        <input
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          className="mt-2 w-full bg-transparent outline-none font-display text-xl"
          placeholder="••••••••"
        />
      </label>
      <label className="block border-b border-foreground/60 pb-2">
        <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">
          Confirm new password
        </span>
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
      {error && <p className="text-sm text-destructive">{error}</p>}
      <button
        type="submit"
        disabled={changePassword.isPending}
        className="btn-primary mt-2 disabled:opacity-50 justify-self-start"
      >
        {changePassword.isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <KeyRound className="h-4 w-4" />
        )}
        Change password
      </button>
    </form>
  );
}
