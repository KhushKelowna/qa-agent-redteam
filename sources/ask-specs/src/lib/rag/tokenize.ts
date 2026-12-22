// Stopwords and stemmer match qa-radar-mcp's duplicate search (src/lib/similarity.ts there).

const STOPWORDS = new Set(
  (
    "about above after again against all also am an and any are as at be because been before being below " +
    "between both but by can could did do does doing down during each few for from further had has have " +
    "having he her here hers him his how if in into is it its itself just me more most my no nor not of off " +
    "on once only or other our ours out over own same she should so some such than that the their theirs " +
    "them then there these they this those through to too under until up very was we were what when where " +
    "which while who whom why will with would you your yours instead even still usually sometimes"
  ).split(" "),
);

/** A light suffix stemmer, so "uploading", "loaded" and "results" match "upload", "load" and "result". */
export function stem(word: string): string {
  for (const suffix of ["ing", "ed", "es", "s"]) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 3 && !/(ss|us|is)$/.test(word)) {
      return word.slice(0, -suffix.length);
    }
  }
  return word;
}

/** Lowercase stemmed words and numbers, without common words or single letters (REQ-RAG-002). */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1 && !STOPWORDS.has(word))
    .map((word) => (/^\d+$/.test(word) ? word : stem(word)));
}
