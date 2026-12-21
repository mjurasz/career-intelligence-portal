"use client";
import { useState } from "react";
import Link from "next/link";
import { Check, X, PencilLine, SkipForward } from "lucide-react";
import { Badge, Button, Textarea } from "@/components/ui/primitives";
import { ErrorText, useApi } from "@/components/ui/client";
import type { Dict } from "@/lib/i18n";

export interface QuestionView {
  id: string;
  question: string;
  skillName: string;
  requirementText: string;
  gapCategory: string;
  proposedCvText: string | null;
  status: string;
  answer: string | null;
  jobId: string | null;
  jobTitle?: string | null;
}

export function QuestionCard({ q, t, locale, showJob }: { q: QuestionView; t: Dict; locale: string; showJob?: boolean }) {
  const pl = locale === "pl";
  const { call, busy, error } = useApi();
  const [refining, setRefining] = useState(false);
  const [text, setText] = useState("");
  const answered = q.status !== "open";
  const answer = (action: "confirm" | "reject" | "refine" | "skip", answerText?: string) => call(`/api/v1/questions/${q.id}`, { json: { action, answer: answerText ?? null } });

  return (
    <div data-testid="question-card" className="rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Badge tone={q.gapCategory === "missing_in_cv" ? "blue" : "amber"}>{t.gap[q.gapCategory as keyof Dict["gap"]] ?? q.gapCategory}</Badge>
        <Badge tone="outline">{q.skillName}</Badge>
        {showJob && q.jobId && <Link className="text-muted-foreground hover:underline" href={`/jobs/${q.jobId}`}>{q.jobTitle ?? "offer"}</Link>}
      </div>
      <p className="mt-2 text-sm font-medium">{q.question}</p>
      <p className="mt-1 text-xs text-muted-foreground">{pl ? "Wymaganie" : "Requirement"}: „{q.requirementText}”</p>
      {q.proposedCvText && <p className="mt-1 text-xs text-muted-foreground">{pl ? "Proponowany zapis w CV (tylko po potwierdzeniu)" : "Proposed CV wording (only used after you confirm)"}: <em>{q.proposedCvText}</em></p>}
      {answered ? (
        <p className="mt-2 text-xs"><Badge tone={q.status === "confirmed" || q.status === "refined" ? "green" : q.status === "rejected" ? "red" : "outline"}>{q.status}</Badge> {q.answer}</p>
      ) : refining ? (
        <div className="mt-2 space-y-2">
          <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={pl ? "Opisz swoje rzeczywiste doświadczenie (gdzie, jak długo, w jakim zakresie)…" : "Describe your actual experience (where, how long, what scope)…"} />
          <div className="flex gap-2">
            <Button size="sm" disabled={busy || text.trim().length < 3} onClick={() => answer("refine", text)}>{t.common.save}</Button>
            <Button size="sm" variant="ghost" onClick={() => setRefining(false)}>{t.common.cancel}</Button>
          </div>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => answer("confirm")}><Check className="h-3.5 w-3.5" /> {pl ? "Tak, mam to" : "Yes, I have it"}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => answer("reject")}><X className="h-3.5 w-3.5" /> {pl ? "Nie mam" : "I don't"}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setRefining(true)}><PencilLine className="h-3.5 w-3.5" /> {t.common.refine}</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => answer("skip")}><SkipForward className="h-3.5 w-3.5" /> {t.common.skip}</Button>
        </div>
      )}
      <ErrorText error={error} />
    </div>
  );
}
