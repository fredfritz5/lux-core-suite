import { api } from "./client";
import type { FaqEntry, FooterContent, HeroContent, PolicyEntry } from "./types";

export function getHero() {
  return api.get<HeroContent | null>("/cms/hero");
}

export function updateHero(input: { headline?: string; subheadline?: string; videoUrl?: string }) {
  return api.put<HeroContent>("/cms/hero", input);
}

export function listPolicies() {
  return api.get<PolicyEntry[]>("/cms/policies");
}

export function createPolicy(input: { title: string; body: string; sortOrder?: number }) {
  return api.post<PolicyEntry>("/cms/policies", input);
}

export function updatePolicy(
  id: string,
  input: { title?: string; body?: string; sortOrder?: number },
) {
  return api.patch<PolicyEntry>(`/cms/policies/${id}`, input);
}

export function deletePolicy(id: string) {
  return api.delete<void>(`/cms/policies/${id}`);
}

export function listFaqs() {
  return api.get<FaqEntry[]>("/cms/faq");
}

export function createFaq(input: { question: string; answer: string; sortOrder?: number }) {
  return api.post<FaqEntry>("/cms/faq", input);
}

export function updateFaq(
  id: string,
  input: { question?: string; answer?: string; sortOrder?: number },
) {
  return api.patch<FaqEntry>(`/cms/faq/${id}`, input);
}

export function deleteFaq(id: string) {
  return api.delete<void>(`/cms/faq/${id}`);
}

export function getFooter() {
  return api.get<FooterContent | null>("/cms/footer");
}

export function updateFooter(input: {
  tagline?: string;
  contactEmail?: string;
  contactPhone?: string;
}) {
  return api.put<FooterContent>("/cms/footer", input);
}
