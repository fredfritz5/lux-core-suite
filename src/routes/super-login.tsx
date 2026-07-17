import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Loader2, ShieldAlert } from "lucide-react";
import { Atmosphere } from "@/components/hospitality/atmosphere";
import { BrandLockup } from "@/components/hospitality/brand-mark";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSuperLogin } from "@/hooks/use-super-auth";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/super-login")({
  head: () => ({
    meta: [{ title: "Platform sign in — Hospitality Core" }, { name: "robots", content: "noindex" }],
  }),
  component: SuperLoginPage,
});

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

type LoginForm = z.infer<typeof loginSchema>;

function SuperLoginPage() {
  const navigate = useNavigate();
  const login = useSuperLogin();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>({ resolver: zodResolver(loginSchema) });

  const onSubmit = (values: LoginForm) => {
    login.mutate(values, {
      onSuccess: () => navigate({ to: "/super" }),
      onError: (error) => {
        const message =
          error instanceof ApiError && error.status === 401
            ? "Invalid email or password"
            : "Something went wrong signing in. Please try again.";
        toast.error(message);
      },
    });
  };

  return (
    <div className="relative flex min-h-dvh items-center justify-center px-4">
      <Atmosphere variant="corridor" intensity={0.22} />

      <div className="relative z-10 w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <BrandLockup subtitle="Platform · Internal only" />
        </div>

        <GlassPanel strong className="p-8">
          <div className="mb-6 text-center">
            <div className="mb-3 flex justify-center">
              <ShieldAlert className="h-5 w-5 text-gold" />
            </div>
            <h1 className="font-display text-xl font-medium tracking-tight text-foreground">Operator sign in</h1>
            <p className="mt-1 text-sm text-muted-foreground">Cross-tenant access — internal use only.</p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" autoComplete="email" {...register("email")} />
              {errors.email && <p className="text-xs text-danger">{errors.email.message}</p>}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" autoComplete="current-password" {...register("password")} />
              {errors.password && <p className="text-xs text-danger">{errors.password.message}</p>}
            </div>

            <PrimaryButton type="submit" variant="emerald" className="w-full" disabled={login.isPending}>
              {login.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Sign in
            </PrimaryButton>
          </form>
        </GlassPanel>
      </div>
    </div>
  );
}
