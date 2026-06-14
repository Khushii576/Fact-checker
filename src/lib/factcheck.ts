export type Verdict = "verified" | "inaccurate" | "false";

export type EvidenceHit = {
  title: string;
  url: string;
  snippet: string;
};

export type ClaimAnalysis = {
  id: string;
  text: string;
  category: string;
  verdict: Verdict;
  confidence: number;
  reason: string;
  query: string;
  evidence: EvidenceHit[];
};

export type FactCheckReport = {
  fileName: string;
  textLength: number;
  summary: {
    total: number;
    verified: number;
    inaccurate: number;
    false: number;
  };
  claims: ClaimAnalysis[];
  note: string;
};

type SearchResult = EvidenceHit;

const stopWords = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "has",
  "have",
  "in",
  "is",
  "it",
  "its",
  "of",
  "on",
  "our",
  "that",
  "the",
  "their",
  "this",
  "to",
  "was",
  "were",
  "with",
  "we",
  "will",
  "you",
  "your",
]);

const claimSignals = /(?:[$€£]\s?\d|\b\d{1,3}(?:,\d{3})*(?:\.\d+)?%?\b|\b20\d{2}\b|\b19\d{2}\b|\bQ[1-4]\b|\b(?:million|billion|trillion|thousand|percent|%|users?|customers?|downloads?|revenue|profit|growth|budget|cost|latency|speed|uptime)\b)/i;

export function extractClaims(text: string, limit = 10) {
  const normalized = normalizeText(text);
  const sentences = splitIntoSentences(normalized);
  const candidates = new Map<string, { id: string; text: string; category: string; query: string }>();

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (trimmed.length < 35 || trimmed.length > 260 || !claimSignals.test(trimmed)) {
      continue;
    }

    const category = determineCategory(trimmed);
    const query = buildQuery(trimmed);
    const key = trimmed.toLowerCase();

    if (!candidates.has(key)) {
      candidates.set(key, {
        id: `claim-${candidates.size + 1}`,
        text: trimmed,
        category,
        query,
      });
    }

    if (candidates.size >= limit) {
      break;
    }
  }

  return Array.from(candidates.values());
}

export async function verifyClaim(claim: { id: string; text: string; category: string; query: string }, searchLimit = 4): Promise<ClaimAnalysis> {
  const searchResults = await searchLiveWeb(claim.query, searchLimit);
  const claimNumbers = extractNumberTokens(claim.text);
  const claimWords = extractKeywordTokens(claim.text);
  const evidenceText = searchResults.map((result) => `${result.title} ${result.snippet}`).join(" ").toLowerCase();
  const matchedWords = claimWords.filter((word) => evidenceText.includes(word));
  const matchedNumbers = claimNumbers.filter((token) => evidenceText.includes(token));
  const hasRelevantEvidence = searchResults.length > 0 && matchedWords.length >= 2;

  let verdict: Verdict = "false";
  let confidence = 28;
  let reason = "No reliable evidence surfaced in live search results.";

  if (hasRelevantEvidence && claimNumbers.length > 0 && matchedNumbers.length === claimNumbers.length) {
    verdict = "verified";
    confidence = Math.min(96, 58 + matchedWords.length * 8 + matchedNumbers.length * 12);
    reason = `Live search snippets matched the key terms and all extracted numeric tokens: ${matchedNumbers.join(", ")}.`;
  } else if (searchResults.length > 0 && matchedWords.length >= 2) {
    verdict = claimNumbers.length > 0 ? "inaccurate" : "false";
    confidence = Math.min(90, 46 + matchedWords.length * 8);
    reason = claimNumbers.length > 0
      ? "Relevant sources were found, but the values in the snippets do not fully match the claim's figures or date."
      : "Relevant sources were found, but the claim does not present a specific numeric fact that can be verified directly.";
  }

  return {
    id: claim.id,
    text: claim.text,
    category: claim.category,
    verdict,
    confidence,
    reason,
    query: claim.query,
    evidence: searchResults,
  };
}

export async function analyzePdfText(text: string, fileName: string): Promise<FactCheckReport> {
  const claimSeeds = extractClaims(text, 12);
  const claims = await Promise.all(claimSeeds.map((claim) => verifyClaim(claim)));

  const summary = claims.reduce(
    (totals, claim) => {
      totals.total += 1;

      if (claim.verdict === "verified") {
        totals.verified += 1;
      } else if (claim.verdict === "inaccurate") {
        totals.inaccurate += 1;
      } else {
        totals.false += 1;
      }

      return totals;
    },
    {
      total: 0,
      verified: 0,
      inaccurate: 0,
      false: 0,
    },
  );

  return {
    fileName,
    textLength: text.length,
    summary,
    claims,
    note:
      "This report is generated from claim extraction plus live web snippets. Use it as an automated first-pass fact-check, then review important items manually.",
  };
}

function normalizeText(text: string) {
  return text
    .replace(/\u00ad/g, "")
    .replace(/-\s+\n/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitIntoSentences(text: string) {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'“”\(\[])/)
    .flatMap((chunk) => chunk.split(/\n+/))
    .map((chunk) => chunk.trim())
    .filter(Boolean);
}

function determineCategory(text: string) {
  const lowered = text.toLowerCase();

  if (/[$€£]|revenue|profit|budget|cost|funding|valuation|invoice|price/i.test(lowered)) {
    return "financial";
  }

  if (/\b20\d{2}\b|\b19\d{2}\b|\bjan(?:uary)?\b|\bfeb(?:ruary)?\b|\bmar(?:ch)?\b|\bapr(?:il)?\b|\bmay\b|\bjun(?:e)?\b|\bjul(?:y)?\b|\baug(?:ust)?\b|\bsep(?:t(?:ember)?)?\b|\boct(?:ober)?\b|\bnov(?:ember)?\b|\bdec(?:ember)?\b/.test(lowered)) {
    return "date";
  }

  if (/api|model|latency|encryption|bandwidth|processor|algorithm|cloud|server|software|platform|sdk|database|ai|machine learning/i.test(lowered)) {
    return "technical";
  }

  return "statistical";
}

function buildQuery(text: string) {
  const keywords = extractKeywordTokens(text).slice(0, 8);
  const numbers = extractNumberTokens(text).slice(0, 4);
  return Array.from(new Set([...keywords, ...numbers])).join(" ") || text.slice(0, 120);
}

function extractKeywordTokens(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9$%\s.-]/g, " ")
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 2 && !stopWords.has(word))
    .filter((word) => !/^\d/.test(word))
    .slice(0, 12);
}

function extractNumberTokens(text: string) {
  const matches = text.match(/[$€£]\s?\d{1,3}(?:,\d{3})*(?:\.\d+)?%?|\b\d{1,3}(?:,\d{3})*(?:\.\d+)?%?\b|\b20\d{2}\b|\b19\d{2}\b|\bQ[1-4]\b/g);
  return matches ? Array.from(new Set(matches.map((value) => value.toLowerCase().replace(/\s+/g, "")))) : [];
}

async function searchLiveWeb(query: string, limit: number): Promise<SearchResult[]> {
  const endpoint = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;

  try {
    const response = await fetch(endpoint, {
      headers: {
        "user-agent": "Mozilla/5.0 (Fact Checker Agent)",
        accept: "text/html,application/xhtml+xml",
      },
      cache: "no-store",
    });

    if (!response.ok) {
      return [];
    }

    const html = await response.text();
    return parseDuckDuckGoResults(html).slice(0, limit);
  } catch {
    return [];
  }
}

function parseDuckDuckGoResults(html: string): SearchResult[] {
  const results: SearchResult[] = [];
  const chunks = html.split(/<div class="result/i);

  for (const chunk of chunks.slice(1)) {
    const linkMatch = chunk.match(/class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    const snippetMatch = chunk.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/i);

    if (!linkMatch) {
      continue;
    }

    const url = normalizeSearchUrl(linkMatch[1]);
    const title = decodeHtml(stripTags(linkMatch[2]));
    const snippet = decodeHtml(stripTags(snippetMatch?.[1] ?? "")).trim();

    if (!title && !snippet) {
      continue;
    }

    results.push({
      title: title || url,
      url,
      snippet: snippet || "Live result found with no visible snippet.",
    });
  }

  return results;
}

function normalizeSearchUrl(url: string) {
  try {
    const parsed = new URL(url);
    const nestedUrl = parsed.searchParams.get("uddg");

    if (nestedUrl) {
      return decodeURIComponent(nestedUrl);
    }
  } catch {
    return url;
  }

  return url;
}

function stripTags(value: string) {
  return value.replace(/<[^>]+>/g, " ");
}

function decodeHtml(value: string) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)));
}