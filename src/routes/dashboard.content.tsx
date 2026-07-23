import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { useRequireAuth } from "@/hooks/use-auth";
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
import { getNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/content")({
  head: () => ({ meta: [{ title: "Content — Admin" }, { name: "robots", content: "noindex" }] }),
  component: ContentPage,
});

function ContentPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Property Admin · ${user!.email}`} items={getNavForRole(user!.role)}>
      <div className="flex items-center gap-3">
        <FileText className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Content</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Everything shown on your public site's homepage, policies, FAQ, and footer.</p>

      <div className="mt-8 grid gap-6">
        <HeroPanel />
        <PoliciesPanel />
        <FaqPanel />
        <FooterPanel />
      </div>
    </OpsShell>
  );
}

function HeroPanel() {
  const queryClient = useQueryClient();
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
    onSuccess: () => {
      toast.success("Homepage hero updated");
      queryClient.invalidateQueries({ queryKey: ["cms", "hero"] });
    },
    onError: () => toast.error("Could not save. Check the video URL is a valid link, if provided."),
  });

  return (
    <Panel title="Homepage hero">
      {hero.isLoading ? (
        <div className="grid h-32 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="p-6 grid gap-4 max-w-2xl">
          <p className="text-xs text-subtle -mt-2">Leave any field blank to use the built-in default copy.</p>
          <div>
            <Label>Headline</Label>
            <Input className="mt-1.5" value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="Where every stay unfolds like a private ritual." />
          </div>
          <div>
            <Label>Subheadline</Label>
            <Textarea className="mt-1.5" rows={2} value={subheadline} onChange={(e) => setSubheadline(e.target.value)} />
          </div>
          <div>
            <Label>Hero video URL (optional, replaces the hero image)</Label>
            <Input className="mt-1.5" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://.../hero.mp4" />
          </div>
          <div>
            <MediaUploader category="HERO" label="Hero image (used when no video is set)" />
          </div>
          <button onClick={() => save.mutate()} disabled={save.isPending} className="btn-primary mt-2 w-fit">
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save hero"}
          </button>
        </div>
      )}
    </Panel>
  );
}

function PoliciesPanel() {
  const queryClient = useQueryClient();
  const policies = useQuery({ queryKey: ["cms", "policies"], queryFn: listPolicies });
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["cms", "policies"] });
  const create = useMutation({
    mutationFn: () => createPolicy({ title, body, sortOrder: (policies.data?.length ?? 0) }),
    onSuccess: () => {
      toast.success("Policy added");
      setTitle("");
      setBody("");
      invalidate();
    },
    onError: () => toast.error("Could not add the policy."),
  });
  const remove = useMutation({
    mutationFn: deletePolicy,
    onSuccess: () => {
      toast.success("Policy removed");
      invalidate();
    },
    onError: () => toast.error("Could not remove the policy."),
  });

  return (
    <Panel title="Policies">
      {policies.isLoading ? (
        <div className="grid h-32 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="p-6 grid gap-6">
          {(policies.data ?? []).length === 0 ? (
            <p className="text-sm text-subtle">No policies published yet.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {(policies.data ?? []).map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-3 py-4">
                  <div className="min-w-0">
                    <div className="font-medium">{p.title}</div>
                    <p className="mt-1 text-sm text-subtle whitespace-pre-line">{p.body}</p>
                  </div>
                  <button onClick={() => remove.mutate(p.id)} className="p-1.5 text-subtle hover:text-destructive shrink-0">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-hairline pt-4 grid gap-3 max-w-xl">
            <div className="text-[10px] uppercase tracking-widest text-subtle">Add a policy</div>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Cancellation policy" />
            <Textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Full text guests will read…" />
            <button
              onClick={() => {
                if (!title.trim() || !body.trim()) {
                  toast.error("Title and body are both required.");
                  return;
                }
                create.mutate();
              }}
              disabled={create.isPending}
              className="btn-ghost text-xs w-fit"
            >
              {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              Add policy
            </button>
          </div>
        </div>
      )}
    </Panel>
  );
}

function FaqPanel() {
  const queryClient = useQueryClient();
  const faqs = useQuery({ queryKey: ["cms", "faq"], queryFn: listFaqs });
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["cms", "faq"] });
  const create = useMutation({
    mutationFn: () => createFaq({ question, answer, sortOrder: (faqs.data?.length ?? 0) }),
    onSuccess: () => {
      toast.success("Question added");
      setQuestion("");
      setAnswer("");
      invalidate();
    },
    onError: () => toast.error("Could not add the question."),
  });
  const remove = useMutation({
    mutationFn: deleteFaq,
    onSuccess: () => {
      toast.success("Question removed");
      invalidate();
    },
    onError: () => toast.error("Could not remove the question."),
  });

  return (
    <Panel title="FAQ">
      {faqs.isLoading ? (
        <div className="grid h-32 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="p-6 grid gap-6">
          {(faqs.data ?? []).length === 0 ? (
            <p className="text-sm text-subtle">No FAQ published yet.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {(faqs.data ?? []).map((f) => (
                <li key={f.id} className="flex items-start justify-between gap-3 py-4">
                  <div className="min-w-0">
                    <div className="font-medium">{f.question}</div>
                    <p className="mt-1 text-sm text-subtle whitespace-pre-line">{f.answer}</p>
                  </div>
                  <button onClick={() => remove.mutate(f.id)} className="p-1.5 text-subtle hover:text-destructive shrink-0">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-hairline pt-4 grid gap-3 max-w-xl">
            <div className="text-[10px] uppercase tracking-widest text-subtle">Add a question</div>
            <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="What time is check-in?" />
            <Textarea rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="The answer guests will read…" />
            <button
              onClick={() => {
                if (!question.trim() || !answer.trim()) {
                  toast.error("Question and answer are both required.");
                  return;
                }
                create.mutate();
              }}
              disabled={create.isPending}
              className="btn-ghost text-xs w-fit"
            >
              {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              Add question
            </button>
          </div>
        </div>
      )}
    </Panel>
  );
}

function FooterPanel() {
  const queryClient = useQueryClient();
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
    onSuccess: () => {
      toast.success("Footer updated");
      queryClient.invalidateQueries({ queryKey: ["cms", "footer"] });
    },
    onError: () => toast.error("Could not save. Check the email is valid, if provided."),
  });

  return (
    <Panel title="Footer">
      {footer.isLoading ? (
        <div className="grid h-32 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="p-6 grid gap-4 max-w-xl">
          <p className="text-xs text-subtle -mt-2">Leave blank to use the built-in default copy. Navigation links are fixed and not editable here.</p>
          <div>
            <Label>Tagline</Label>
            <Textarea className="mt-1.5" rows={2} value={tagline} onChange={(e) => setTagline(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Contact email</Label>
              <Input type="email" className="mt-1.5" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
            </div>
            <div>
              <Label>Contact phone</Label>
              <Input className="mt-1.5" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
            </div>
          </div>
          <button onClick={() => save.mutate()} disabled={save.isPending} className="btn-primary mt-2 w-fit">
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save footer"}
          </button>
        </div>
      )}
    </Panel>
  );
}
