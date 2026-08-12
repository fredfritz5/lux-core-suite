import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Globe, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  createFaq,
  createPolicy,
  deleteFaq,
  deletePolicy,
  getFooter,
  getHero,
  listFaqs,
  listPolicies,
  updateFooter,
  updateHero,
} from "@/lib/api/cms";
import { useNavForRole } from "@/lib/role-nav";
import type { FaqEntry, PolicyEntry } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/website")({
  head: () => ({
    meta: [{ title: "Website Content — Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: WebsiteContentPage,
});

function WebsiteContentPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Website · ${user!.email}`} items={[]} navRole={user!.role}>
      <div className="flex items-center gap-3">
        <Globe className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Website Content</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        What appears on your public guest site's homepage, policies, FAQ and footer — and, from here
        on, in the Guest Portal too.
      </p>

      <div className="mt-8 grid gap-8">
        <HeroPanel />
        <PoliciesPanel />
        <FaqPanel />
        <FooterPanel />
      </div>
    </OpsShell>
  );
}

function HeroPanel() {
  const hero = useQuery({ queryKey: ["cms", "hero"], queryFn: getHero });
  const [headline, setHeadline] = useState("");
  const [subheadline, setSubheadline] = useState("");
  const [videoUrl, setVideoUrl] = useState("");

  useEffect(() => {
    if (hero.data) {
      setHeadline(hero.data.headline ?? "");
      setSubheadline(hero.data.subheadline ?? "");
      setVideoUrl(hero.data.videoUrl ?? "");
    }
  }, [hero.data]);

  const save = useMutation({
    mutationFn: () => updateHero({ headline, subheadline, videoUrl }),
    onSuccess: () => toast.success("Homepage updated"),
    onError: () => toast.error("Could not save the homepage content."),
  });

  return (
    <Panel title="Homepage">
      {hero.isLoading ? (
        <div className="grid h-32 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="p-6 grid gap-4 max-w-xl">
          <div>
            <Label>Headline</Label>
            <Input
              className="mt-1.5"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="A quiet corner of the coast."
            />
          </div>
          <div>
            <Label>Subheadline</Label>
            <Textarea
              className="mt-1.5"
              rows={2}
              value={subheadline}
              onChange={(e) => setSubheadline(e.target.value)}
            />
          </div>
          <div>
            <Label>Background video URL (optional)</Label>
            <Input
              className="mt-1.5"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://..."
            />
          </div>
          <button
            onClick={() => save.mutate()}
            disabled={save.isPending}
            className="btn-primary mt-2 justify-center self-start"
          >
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save homepage"}
          </button>
        </div>
      )}
    </Panel>
  );
}

function PoliciesPanel() {
  const queryClient = useQueryClient();
  const policies = useQuery({ queryKey: ["cms", "policies"], queryFn: listPolicies });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["cms", "policies"] });
  const doDelete = useMutation({
    mutationFn: deletePolicy,
    onSuccess: invalidate,
    onError: () => toast.error("Could not delete this policy."),
  });

  return (
    <Panel
      title={`Policies · ${(policies.data ?? []).length}`}
      action={<NewPolicyDialog onCreated={invalidate} />}
    >
      {policies.isLoading ? (
        <div className="grid h-32 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : (policies.data ?? []).length === 0 ? (
        <p className="p-6 text-sm text-subtle">
          No policies published yet — cancellation terms, house rules, check-in/out times.
        </p>
      ) : (
        <div className="divide-y divide-hairline">
          {(policies.data ?? []).map((p: PolicyEntry) => (
            <div key={p.id} className="flex items-start justify-between gap-4 p-4">
              <div className="min-w-0">
                <div className="text-sm font-medium">{p.title}</div>
                <p className="mt-1 text-xs text-subtle line-clamp-2">{p.body}</p>
              </div>
              <button
                onClick={() => doDelete.mutate(p.id)}
                className="shrink-0 text-subtle hover:text-destructive"
                aria-label="Delete policy"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function NewPolicyDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  const create = useMutation({
    mutationFn: () => createPolicy({ title, body }),
    onSuccess: () => {
      toast.success("Policy added");
      onCreated();
      setOpen(false);
      setTitle("");
      setBody("");
    },
    onError: () => toast.error("Could not add this policy."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-xs">
        <Plus className="h-3.5 w-3.5" /> Add policy
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Add a policy</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Title</Label>
            <Input
              className="mt-1.5"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Cancellation policy"
            />
          </div>
          <div>
            <Label>Details</Label>
            <Textarea
              className="mt-1.5"
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
          <button
            onClick={() => {
              if (!title.trim() || !body.trim()) {
                toast.error("Fill in both fields.");
                return;
              }
              create.mutate();
            }}
            disabled={create.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add policy"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function FaqPanel() {
  const queryClient = useQueryClient();
  const faqs = useQuery({ queryKey: ["cms", "faq"], queryFn: listFaqs });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["cms", "faq"] });
  const doDelete = useMutation({
    mutationFn: deleteFaq,
    onSuccess: invalidate,
    onError: () => toast.error("Could not delete this question."),
  });

  return (
    <Panel
      title={`FAQ · ${(faqs.data ?? []).length}`}
      action={<NewFaqDialog onCreated={invalidate} />}
    >
      {faqs.isLoading ? (
        <div className="grid h-32 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : (faqs.data ?? []).length === 0 ? (
        <p className="p-6 text-sm text-subtle">No questions published yet.</p>
      ) : (
        <div className="divide-y divide-hairline">
          {(faqs.data ?? []).map((f: FaqEntry) => (
            <div key={f.id} className="flex items-start justify-between gap-4 p-4">
              <div className="min-w-0">
                <div className="text-sm font-medium">{f.question}</div>
                <p className="mt-1 text-xs text-subtle line-clamp-2">{f.answer}</p>
              </div>
              <button
                onClick={() => doDelete.mutate(f.id)}
                className="shrink-0 text-subtle hover:text-destructive"
                aria-label="Delete question"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function NewFaqDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");

  const create = useMutation({
    mutationFn: () => createFaq({ question, answer }),
    onSuccess: () => {
      toast.success("Question added");
      onCreated();
      setOpen(false);
      setQuestion("");
      setAnswer("");
    },
    onError: () => toast.error("Could not add this question."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-xs">
        <Plus className="h-3.5 w-3.5" /> Add question
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Add a question</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Question</Label>
            <Input
              className="mt-1.5"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="What time is check-in?"
            />
          </div>
          <div>
            <Label>Answer</Label>
            <Textarea
              className="mt-1.5"
              rows={3}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
            />
          </div>
          <button
            onClick={() => {
              if (!question.trim() || !answer.trim()) {
                toast.error("Fill in both fields.");
                return;
              }
              create.mutate();
            }}
            disabled={create.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add question"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function FooterPanel() {
  const footer = useQuery({ queryKey: ["cms", "footer"], queryFn: getFooter });
  const [tagline, setTagline] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");

  useEffect(() => {
    if (footer.data) {
      setTagline(footer.data.tagline ?? "");
      setContactEmail(footer.data.contactEmail ?? "");
      setContactPhone(footer.data.contactPhone ?? "");
    }
  }, [footer.data]);

  const save = useMutation({
    mutationFn: () => updateFooter({ tagline, contactEmail, contactPhone }),
    onSuccess: () => toast.success("Footer updated"),
    onError: () => toast.error("Could not save the footer content."),
  });

  return (
    <Panel title="Footer & contact">
      {footer.isLoading ? (
        <div className="grid h-32 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="p-6 grid gap-4 max-w-xl">
          <div>
            <Label>Tagline</Label>
            <Textarea
              className="mt-1.5"
              rows={2}
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Contact email</Label>
              <Input
                className="mt-1.5"
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />
            </div>
            <div>
              <Label>Contact phone</Label>
              <Input
                className="mt-1.5"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
              />
            </div>
          </div>
          <button
            onClick={() => save.mutate()}
            disabled={save.isPending}
            className="btn-primary mt-2 justify-center self-start"
          >
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save footer"}
          </button>
        </div>
      )}
    </Panel>
  );
}
