export function getSimilarityBand(score: number) {
  if (score <= 10) {
    return {
      label: 'Low Similarity',
      range: '0–10%',
      textClass: 'text-emerald-400',
      bgClass: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300',
      color: '#22c55e',
    };
  }
  if (score <= 25) {
    return {
      label: 'Moderate Similarity',
      range: '11–25%',
      textClass: 'text-amber-400',
      bgClass: 'bg-amber-500/15 border-amber-500/30 text-amber-300',
      color: '#f59e0b',
    };
  }
  if (score <= 50) {
    return {
      label: 'High Similarity',
      range: '26–50%',
      textClass: 'text-orange-400',
      bgClass: 'bg-orange-500/15 border-orange-500/30 text-orange-300',
      color: '#f97316',
    };
  }
  return {
    label: 'Very High Similarity',
    range: '51–100%',
    textClass: 'text-rose-400',
    bgClass: 'bg-rose-500/15 border-rose-500/30 text-rose-300',
    color: '#ef4444',
  };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function buildFlexiblePassageRegex(target: string): RegExp | null {
  const tokens = target
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((tok) => tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (tokens.length >= 3) {
    return new RegExp(tokens.join('\\s+'));
  }
  return null;
}

export function hasPassageInDraft(draft: string, target: string): boolean {
  if (!target) return false;
  if (draft.includes(target)) return true;
  const flexPattern = buildFlexiblePassageRegex(target);
  return flexPattern ? flexPattern.test(draft) : false;
}

export function replacePassageInDraft(draft: string, target: string, replacement: string): string {
  if (draft.includes(target)) {
    return draft.replace(target, () => replacement);
  }
  const flexPattern = buildFlexiblePassageRegex(target);
  if (flexPattern && flexPattern.test(draft)) {
    return draft.replace(flexPattern, () => replacement);
  }
  return `${draft}\n\n${replacement}`;
}

export function insertCitationInDraft(
  draft: string,
  passage: string,
  citation: string,
): { updated: string; inserted: boolean } {
  if (!passage || !citation) {
    return { updated: draft, inserted: false };
  }

  let matchIdx = -1;
  let matched = '';

  if (draft.includes(passage)) {
    matchIdx = draft.indexOf(passage);
    matched = passage;
  } else {
    const flexPattern = buildFlexiblePassageRegex(passage);
    const execMatch = flexPattern ? flexPattern.exec(draft) : null;
    if (execMatch) {
      matchIdx = execMatch.index;
      matched = execMatch[0];
    }
  }

  if (matchIdx === -1 || !matched) {
    return { updated: draft, inserted: false };
  }

  const trimmedMatched = matched.trimEnd();
  const trailingWs = matched.slice(trimmedMatched.length);
  const endsWithPunct = /[.!?]$/.test(trimmedMatched);
  const withCitation = endsWithPunct
    ? `${trimmedMatched.slice(0, -1)} ${citation}${trimmedMatched.slice(-1)}${trailingWs}`
    : `${trimmedMatched} ${citation}${trailingWs}`;

  return {
    updated: draft.slice(0, matchIdx) + withCitation + draft.slice(matchIdx + matched.length),
    inserted: true,
  };
}
