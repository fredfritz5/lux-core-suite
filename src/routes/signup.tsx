import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Atmosphere } from "@/components/hospitality/atmosphere";
import { BrandLockup } from "@/components/hospitality/brand-mark";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLogin } from "@/hooks/use-auth";
import { registerTenant } from "@/lib/api/tenants";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/signup")({
  head: () => ({
    meta: [
      { title: "Create your account — Hospitality Core" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SignupPage,
});

const schema = z
  .object({
    propertyName: z.string().min(1, "Enter your property or hotel name"),
    ownerEmail: z.string().email("Enter a valid email address"),
    ownerPassword: z.string().min(8, "At least 8 characters"),
    confirmPassword: z.string().min(1, "Confirm your password"),
  })
  .refine((data) => data.ownerPassword === data.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  });
type FormValues = z.infer<typeof schema>;

function SignupPage() {
  const navigate = useNavigate();
  const login = useLogin();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const signup = useMutation({
    mutationFn: (values: FormValues) =>
      registerTenant({
        name: values.propertyName,
        ownerEmail: values.ownerEmail,
        ownerPassword: values.ownerPassword,
      }),
    onSuccess: (_, values) => {
      // Sign them straight in rather than making them retype what they just
      // typed on a separate login screen.
      login.mutate(
        { email: values.ownerEmail, password: values.ownerPassword },
        {
          onSuccess: () => {
            toast.success("Account created — your public site is already live");
            // Property page shows the new site's real link right away —
            // the whole point is nothing here needed a separate setup step.
            navigate({ to: "/admin/property" });
          },
          onError: () => {
            toast.success("Account created — please sign in");
            navigate({ to: "/login" });
          },
        },
      );
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError
          ? error.message
          : "Could not create your account. Please try again.",
      );
    },
  });

  return (
    <div className="relative flex min-h-dvh items-center justify-center px-4 py-12">
      <Atmosphere variant="lobby" intensity={0.22} />

      <div className="relative z-10 w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <BrandLockup subtitle="Create your account" />
        </div>

        <GlassPanel strong className="p-8">
          <div className="mb-6 text-center">
            <h1 className="font-display text-xl font-medium tracking-tight text-foreground">
              Set up your property
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              You'll be the owner account — add staff and rooms once you're in.
            </p>
          </div>

          <form onSubmit={handleSubmit((v) => signup.mutate(v))} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="propertyName">Property / hotel name</Label>
              <Input id="propertyName" placeholder="Baraka Suites" {...register("propertyName")} />
              {errors.propertyName && (
                <p className="text-xs text-danger">{errors.propertyName.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ownerEmail">Your email</Label>
              <Input
                id="ownerEmail"
                type="email"
                autoComplete="email"
                placeholder="you@property.com"
                {...register("ownerEmail")}
              />
              {errors.ownerEmail && (
                <p className="text-xs text-danger">{errors.ownerEmail.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ownerPassword">Password</Label>
              <Input
                id="ownerPassword"
                type="password"
                autoComplete="new-password"
                placeholder="••••••••"
                {...register("ownerPassword")}
              />
              {errors.ownerPassword && (
                <p className="text-xs text-danger">{errors.ownerPassword.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="confirmPassword">Confirm password</Label>
              <Input
                id="confirmPassword"
                type="password"
                autoComplete="new-password"
                placeholder="••••••••"
                {...register("confirmPassword")}
              />
              {errors.confirmPassword && (
                <p className="text-xs text-danger">{errors.confirmPassword.message}</p>
              )}
            </div>

            <PrimaryButton
              type="submit"
              variant="emerald"
              className="w-full"
              disabled={signup.isPending || login.isPending}
            >
              {(signup.isPending || login.isPending) && <Loader2 className="h-4 w-4 animate-spin" />}
              Create account
            </PrimaryButton>
          </form>

          <p className="mt-6 text-center text-xs text-muted-foreground">
            Already have an account?{" "}
            <Link to="/login" className="text-emerald hover:underline">
              Sign in
            </Link>
          </p>
        </GlassPanel>
      </div>
    </div>
  );
}
