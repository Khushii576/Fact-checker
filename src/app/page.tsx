"use client";

import { FormEvent, useMemo, useState } from "react";

type Verdict = "verified" | "inaccurate" | "false";

type EvidenceHit = {
  title: string;
  url: string;
  snippet: string;
};

type ClaimResult = {
  id: string;
  text: string;
  category: string;
  verdict: Verdict;
  confidence: number;
  reason: string;
  query: string;
  evidence: EvidenceHit[];
};

type AnalysisResponse = {
  fileName: string;
  textLength: number;
  summary: {
    total: number;
    verified: number;
    inaccurate: number;
    false: number;
  };
  claims: ClaimResult[];
  note: string;
};

type PainPoint = {
  key: string;
  title: string;
  verdict: Verdict;
  category: string;
  count: number;
  example: string;
  summary: string;
};

const initialStats = [
  { label: "Upload", value: "PDF only" },
  { label: "Extract", value: "Claims + numbers" },
  { label: "Verify", value: "Live web search" },
];

function verdictLabel(verdict: Verdict) {
  switch (verdict) {
    case "verified":
      return "Verified";
    case "inaccurate":
      return "Inaccurate";
    default:
      return "False";
  }
}

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<AnalysisResponse | null>(null);

  const fileLabel = useMemo(() => {
    if (!file) {
      return "Drop a PDF here or click to browse";
    }

    return `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB`;
  }, [file]);

  const painPoints = useMemo(() => {
    if (!result) {
      return [];
    }

    const buckets = new Map<string, PainPoint>();

    for (const claim of result.claims) {
      const key = `${claim.verdict}:${claim.category}:${normalizeClaim(claim.text)}`;
      const existing = buckets.get(key);

      if (existing) {
        existing.count += 1;
        if (claim.text.length > existing.example.length) {
          existing.example = claim.text;
        }
        continue;
      }

      buckets.set(key, {
        key,
        title: summarizeClaim(claim.text),
        verdict: claim.verdict,
        category: claim.category,
        count: 1,
        example: claim.text,
        summary: buildPainPointSummary(claim),
      });
    }

    return Array.from(buckets.values())
      .sort((left, right) => {
        const verdictOrder = verdictRank(left.verdict) - verdictRank(right.verdict);
        if (verdictOrder !== 0) {
          return verdictOrder;
        }

        return right.count - left.count;
      })
      .slice(0, 6);
  }, [result]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");

    if (!file) {
      setError("Please upload a PDF before running fact-checking.");
      return;
    }

    const formData = new FormData();
    formData.append("file", file);

    setLoading(true);

    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        body: formData,
      });

      const payload = (await response.json()) as AnalysisResponse & { error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Unable to analyze that PDF.");
      }

      setResult(payload);
    } catch (submitError) {
      setResult(null);
      setError(submitError instanceof Error ? submitError.message : "Unexpected error occurred.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-transparent px-4 py-10 text-gray-900 sm:px-6 lg:px-8">
      <section className="mx-auto w-full max-w-6xl rounded-[28px] border border-white/70 bg-white/80 px-4 py-6 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur sm:px-6 lg:px-8">
        <div className="mb-6 border-b border-slate-200/80 pb-5">
          <p className="text-sm font-medium uppercase tracking-wide text-gray-500">Fact Checker Agent</p>
          <h1 className="mt-2 text-3xl font-bold">PDF Fact Checking Web App</h1>
          <p className="mt-2 max-w-2xl text-sm text-gray-600">
            Upload a PDF, extract factual claims, and check them against live web results.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-xl font-semibold">Upload PDF</h2>
            <p className="mt-2 text-sm text-gray-600">
              Simple upload box for checking marketing or report PDFs.
            </p>

            <form onSubmit={handleSubmit}>
              <label className="mt-4 block cursor-pointer rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center transition hover:border-slate-400 hover:bg-slate-100">
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
                <div className="text-sm font-medium text-slate-700">{fileLabel}</div>
                <div className="mt-1 text-xs text-gray-500">Click to choose a PDF</div>
              </label>

              {error ? (
                <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={loading}
                className="mt-4 w-full rounded-2xl bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-sm hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? "Analyzing..." : "Run Fact Check"}
              </button>
            </form>

            <div className="mt-4 grid gap-2 text-sm text-gray-600">
              {initialStats.map((item) => (
                <div key={item.label} className="flex justify-between border-b border-slate-200 pb-2">
                  <span>{item.label}</span>
                  <span className="font-medium text-gray-900">{item.value}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-xl font-semibold">Report Preview</h2>
            <p className="mt-2 text-sm text-gray-600">
              Results will appear here after the PDF is processed.
            </p>

            {result ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-2xl bg-slate-50 p-4">
                  <div className="text-sm font-medium text-gray-700">{result.fileName}</div>
                  <div className="mt-1 text-xs text-gray-500">{result.note}</div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                  <Metric label="Total" value={result.summary.total} />
                  <Metric label="Verified" value={result.summary.verified} />
                  <Metric label="Inaccurate" value={result.summary.inaccurate} />
                  <Metric label="False" value={result.summary.false} />
                </div>

                <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <h3 className="text-sm font-semibold text-gray-900">Pain Points</h3>
                  <p className="mt-1 text-sm text-gray-600">
                    Repeated or weakly supported claims are grouped here so the report stays short and readable.
                  </p>

                  {painPoints.length ? (
                    <div className="mt-4 space-y-3">
                      {painPoints.map((point) => (
                        <article key={point.key} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="rounded-full bg-slate-100 px-2 py-1 font-medium">
                              {verdictLabel(point.verdict)}
                            </span>
                            <span className="rounded-full bg-slate-100 px-2 py-1">{point.category}</span>
                            <span className="rounded-full bg-slate-100 px-2 py-1">x{point.count}</span>
                          </div>
                          <h4 className="mt-2 text-sm font-semibold text-gray-900">{point.title}</h4>
                          <p className="mt-1 text-sm text-gray-600">{point.summary}</p>
                          <p className="mt-1 text-xs text-gray-500">Example: {point.example}</p>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-gray-500">No pain points found yet.</p>
                  )}
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-4">
                  <h3 className="text-sm font-semibold text-gray-900">Full Findings</h3>
                  <p className="mt-1 text-xs text-gray-500">Use this only if you want the raw claim-by-claim results.</p>

                  <div className="mt-3 space-y-3">
                    {result.claims.map((claim) => (
                      <article key={claim.id} className="rounded-2xl border border-slate-200 p-4 shadow-sm">
                        <div className="flex flex-wrap gap-2 text-xs">
                          <span className="rounded-full bg-slate-100 px-2 py-1 font-medium">
                            {verdictLabel(claim.verdict)}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-1">{claim.category}</span>
                          <span className="rounded-full bg-slate-100 px-2 py-1">{claim.confidence}%</span>
                        </div>
                        <h3 className="mt-3 text-sm font-semibold text-gray-900">{claim.text}</h3>
                        <p className="mt-2 text-sm text-gray-600">{claim.reason}</p>
                        <p className="mt-2 text-xs text-gray-500">Query: {claim.query}</p>

                        {claim.evidence.length ? (
                          <div className="mt-3 space-y-2">
                            {claim.evidence.map((hit) => (
                              <a
                                key={`${claim.id}-${hit.url}`}
                                href={hit.url}
                                target="_blank"
                                rel="noreferrer"
                                className="block rounded-2xl bg-slate-50 p-3 text-sm transition hover:bg-slate-100"
                              >
                                <div className="font-medium text-gray-900">{hit.title}</div>
                                <div className="mt-1 text-xs text-gray-500">Source: {formatSourceLabel(hit.url)}</div>
                                <div className="mt-1 text-xs font-medium text-blue-700">Open source</div>
                                <div className="mt-1 text-gray-600">{hit.snippet}</div>
                              </a>
                            ))}
                          </div>
                        ) : null}
                      </article>
                    ))}
                  </div>
                </section>
              </div>
            ) : (
              <div className="mt-4 rounded-2xl border border-dashed border-slate-300 p-6 text-sm text-gray-500">
                No report yet. Upload a PDF and click Run Fact Check.
              </div>
            )}
          </section>
        </div>
      </section>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-center shadow-sm">
      <div className="text-xs text-gray-500">{label}</div>
      <div className="mt-1 text-lg font-semibold text-gray-900">{value}</div>
    </div>
  );
}

function normalizeClaim(text: string) {
  return text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\b\d+\b/g, "")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function summarizeClaim(text: string) {
  return text.length > 90 ? `${text.slice(0, 87)}...` : text;
}

function buildPainPointSummary(claim: ClaimResult) {
  if (claim.verdict === "false") {
    return "This point has weak live evidence, so it should be rewritten or removed.";
  }

  if (claim.verdict === "inaccurate") {
    return "The claim points to relevant sources, but the numbers or dates do not fully line up.";
  }

  return "The claim is supported by live sources, but keeping the wording shorter would reduce repetition.";
}

function verdictRank(verdict: Verdict) {
  switch (verdict) {
    case "false":
      return 0;
    case "inaccurate":
      return 1;
    case "verified":
      return 2;
  }
}

function formatSourceLabel(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return "source";
  }
}
