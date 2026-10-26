import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Loader2 } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { HELP_LESSONS } from "@/lib/accommodation/help";

// AC-S3 — Help & Getting Started. Short lessons in the order a new hotel usually works. It teaches; it never gates:
// nothing here is saved, nothing is "completed", and no other screen waits for it.
export const Route = createFileRoute("/dashboard/help")({
  head: () => ({ meta: [{ title: "Help & Getting Started | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: HelpPage,
});

function HelpPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }
  if (!user) return null;

  return (
    <OpsShell brand="Accommodation" role={`Help · ${user.email}`} items={navItems} propertySwitcher>
      <PageHeader
        title="Help & Getting Started"
        subtitle="Eight short lessons, in the order most hotels use them. You can open any of them at any time, and you can use Razzo without reading any of this."
      />
      <ol className="mt-6 grid gap-4 lg:grid-cols-2" aria-label="Lessons">
        {HELP_LESSONS.map((lesson, index) => (
          <li key={lesson.id} className="rounded-xl border border-hairline bg-card p-5">
            <div className="flex items-start gap-3">
              <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary">{index + 1}</span>
              <div className="min-w-0">
                <h2 className="text-lg font-semibold">{lesson.title}</h2>
                <p className="mt-1 text-sm text-subtle">{lesson.summary}</p>
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
                  {lesson.steps.map((step) => <li key={step}>{step}</li>)}
                </ul>
                <div className="mt-4 flex flex-wrap gap-2">
                  {lesson.actions.map((action) => (
                    <Button key={action.to} asChild variant="outline" size="sm">
                      <Link to={action.to}>{action.label} <ArrowRight className="ml-1 h-3.5 w-3.5" /></Link>
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </OpsShell>
  );
}
