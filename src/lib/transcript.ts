import { Chapter } from '../types/models';
import { parseTimestampToSec, uid } from './format';

export interface TranscriptCue {
  startSec: number;
  endSec?: number;
  text: string;
}

export interface TopicSegmentationOptions {
  totalDurationSec?: number;
  /** Minimum topic duration in minutes (soft constraint to avoid tiny slices). Default: 4 */
  minTopicMinutes?: number;
  /** Maximum topic duration in minutes (soft constraint to prevent giant blocks). Default: 24 */
  maxTopicMinutes?: number;
  /** Sensitivity 0.0 (fewer, broader topics) to 1.0 (more, finer topics). Default: 0.5 */
  sensitivity?: number;
}

export interface TranscriptAnalysisResult {
  cueCount: number;
  detectedDurationSec: number;
  chapters: Chapter[];
}

const STOPWORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'also', 'am', 'an', 'and', 'any', 'are',
  'as', 'at', 'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'by',
  'can', 'could', 'did', 'do', 'does', 'doing', 'done', 'down', 'during', 'each', 'few', 'for',
  'from', 'further', 'get', 'getting', 'give', 'go', 'going', 'gonna', 'got', 'great', 'guy', 'guys',
  'had', 'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'herself', 'him', 'himself', 'his',
  'how', 'however', 'if', 'in', 'into', 'is', 'it', 'its', 'itself', 'just', 'keep', 'kind', 'know',
  'let', 'lets', 'like', 'little', 'look', 'looking', 'lot', 'make', 'many', 'may', 'me', 'mean',
  'might', 'more', 'most', 'much', 'must', 'my', 'myself', 'need', 'new', 'next', 'no', 'nor', 'not',
  'now', 'of', 'off', 'okay', 'ok', 'on', 'once', 'one', 'only', 'or', 'other', 'our', 'ours', 'out',
  'over', 'own', 'part', 'people', 'please', 'put', 'really', 'right', 'said', 'same', 'say', 'saying',
  'see', 'she', 'should', 'show', 'since', 'so', 'some', 'something', 'still', 'such', 'sure', 'take',
  'tell', 'than', 'that', 'the', 'their', 'theirs', 'them', 'then', 'there', 'these', 'they', 'thing',
  'things', 'think', 'this', 'those', 'though', 'through', 'time', 'to', 'too', 'try', 'two', 'under',
  'up', 'us', 'use', 'used', 'using', 'very', 'video', 'want', 'wanted', 'was', 'way', 'we', 'well',
  'were', 'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why', 'will', 'with', 'without',
  'work', 'working', 'would', 'yeah', 'yes', 'you', 'your', 'yours', 'yourself', 'um', 'uh', 'alright',
  'actually', 'basically', 'literally', 'probably', 'maybe', 'simply', 'simply', 'first', 'second',
  'third', 'called', 'creates', 'create', 'talk', 'talking', 'talked', 'mention', 'start', 'back',
  'another', 'inside', 'every', 'always', 'never', 'even', 'already', 'always', 'music', 'applause',
]);

const TRANSITION_PATTERNS: Array<{ regex: RegExp; label: string; weight: number }> = [
  { regex: /\b(now let'?s (talk about|look at|move on|learn|dive into|explore|build|understand|discuss|cover|check out))\b/i, label: 'transition cue', weight: 1.0 },
  { regex: /\b(moving on to|next up|next let'?s|in the next section|our next topic)\b/i, label: 'section shift cue', weight: 1.0 },
  { regex: /\b(in this (section|part|chapter)|welcome back|to summarize|let'?s wrap up|that wraps up)\b/i, label: 'boundary cue', weight: 0.9 },
  { regex: /\b(another (important|key|great) (concept|topic|thing|feature|pattern)|the (second|third|fourth|final) (thing|part|concept|topic|step))\b/i, label: 'topic progression cue', weight: 0.7 },
  { regex: /\b(finally|lastly|before we finish|so far we'?ve)\b/i, label: 'closing/transition cue', weight: 0.6 },
];

/**
 * Parses YouTube "Show transcript" copy-paste text, inline timestamped lines,
 * or SRT/VTT caption files into ordered TranscriptCue items.
 */
export function parseTranscriptText(raw: string): TranscriptCue[] {
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .replace(/^WEBVTT.*$/im, '')
    .trim();
  if (!cleaned) return [];

  const lines = cleaned.split('\n');
  const cues: TranscriptCue[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i++;
      continue;
    }

    // Skip SRT numeric cue index line
    if (/^\d+$/.test(line) && i + 1 < lines.length && lines[i + 1].includes('-->')) {
      i++;
      continue;
    }

    // SRT / VTT range line: "00:01:02,500 --> 00:01:05,000"
    const rangeMatch = line.match(
      /^(\d{1,2}:\d{2}(?::\d{2})?)(?:[.,]\d{1,3})?\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?)(?:[.,]\d{1,3})?/
    );
    if (rangeMatch) {
      const startSec = parseTimestampToSec(rangeMatch[1]);
      const endSec = parseTimestampToSec(rangeMatch[2]);
      const textParts: string[] = [];
      i++;
      while (i < lines.length) {
        const next = lines[i].trim();
        if (!next || next.includes('-->') || /^\d+$/.test(next)) break;
        textParts.push(next.replace(/<[^>]+>/g, ''));
        i++;
      }
      if (startSec !== null && textParts.length > 0) {
        cues.push({
          startSec,
          endSec: endSec !== null ? endSec : undefined,
          text: textParts.join(' ').trim(),
        });
      }
      continue;
    }

    // YouTube Studio SBV range line: "0:00:00.000,0:00:04.200"
    const sbvMatch = line.match(
      /^(\d{1,2}:\d{2}:\d{2})(?:\.\d{1,3})?\s*,\s*(\d{1,2}:\d{2}:\d{2})(?:\.\d{1,3})?$/
    );
    if (sbvMatch) {
      const startSec = parseTimestampToSec(sbvMatch[1]);
      const endSec = parseTimestampToSec(sbvMatch[2]);
      const textParts: string[] = [];
      i++;
      while (i < lines.length) {
        const next = lines[i].trim();
        if (!next || /^\d{1,2}:\d{2}:\d{2}(?:\.\d{1,3})?\s*,\s*\d{1,2}:\d{2}:\d{2}/.test(next)) break;
        textParts.push(next.replace(/<[^>]+>/g, ''));
        i++;
      }
      if (startSec !== null && textParts.length > 0) {
        cues.push({
          startSec,
          endSec: endSec !== null ? endSec : undefined,
          text: textParts.join(' ').trim(),
        });
      }
      continue;
    }

    // Inline timestamp + text: "0:12 Welcome everyone" or "[01:02:03] Text"
    const inlineMatch = line.match(/^[\[(]?(\d{1,2}:\d{2}(?::\d{2})?)[\])]?\s*[-–—:|]?\s+(.+)$/);
    if (inlineMatch) {
      const startSec = parseTimestampToSec(inlineMatch[1]);
      const text = inlineMatch[2].replace(/<[^>]+>/g, '').trim();
      if (startSec !== null && text) {
        cues.push({ startSec, text });
        i++;
        continue;
      }
    }

    // Standalone timestamp line followed by text line(s) — YouTube "Show transcript" format
    const standaloneTs = line.match(/^[\[(]?(\d{1,2}:\d{2}(?::\d{2})?)[\])]?$/);
    if (standaloneTs) {
      const startSec = parseTimestampToSec(standaloneTs[1]);
      const textParts: string[] = [];
      i++;
      while (i < lines.length) {
        const next = lines[i].trim();
        if (!next) {
          i++;
          if (textParts.length > 0) break;
          continue;
        }
        if (/^[\[(]?\d{1,2}:\d{2}(?::\d{2})?[\])]?$/.test(next)) break;
        if (/^[\[(]?\d{1,2}:\d{2}(?::\d{2})?[\])]?\s+/.test(next)) break;
        textParts.push(next);
        i++;
      }
      if (startSec !== null && textParts.length > 0) {
        cues.push({ startSec, text: textParts.join(' ').trim() });
      }
      continue;
    }

    // Continuation text appended to previous cue if present
    if (cues.length > 0 && !/^\d+$/.test(line)) {
      cues[cues.length - 1].text = `${cues[cues.length - 1].text} ${line}`.trim();
    }
    i++;
  }

  // Sort & deduplicate identical start timestamps by merging text
  cues.sort((a, b) => a.startSec - b.startSec);
  const merged: TranscriptCue[] = [];
  for (const cue of cues) {
    const prev = merged[merged.length - 1];
    if (prev && prev.startSec === cue.startSec) {
      prev.text = `${prev.text} ${cue.text}`.trim();
      prev.endSec = cue.endSec ?? prev.endSec;
    } else {
      merged.push({ ...cue });
    }
  }
  return merged;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_+#.-]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[.-]+|[.-]+$/g, ''))
    .filter((w) => w.length >= 2 && !/^\d+$/.test(w) && !STOPWORDS.has(w));
}

function toFreqMap(tokens: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of tokens) {
    m.set(t, (m.get(t) ?? 0) + 1);
  }
  return m;
}

function cosineSimilarity(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [k, va] of a.entries()) {
    normA += va * va;
    const vb = b.get(k);
    if (vb) dot += va * vb;
  }
  for (const vb of b.values()) {
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function capitalizeWord(word: string): string {
  const known: Record<string, string> = {
    js: 'JS',
    ts: 'TS',
    css: 'CSS',
    html: 'HTML',
    api: 'API',
    apis: 'APIs',
    dom: 'DOM',
    sql: 'SQL',
    json: 'JSON',
    http: 'HTTP',
    url: 'URL',
    urls: 'URLs',
    ui: 'UI',
    ux: 'UX',
    ai: 'AI',
    llm: 'LLM',
    async: 'Async',
    await: 'Await',
    javascript: 'JavaScript',
    typescript: 'TypeScript',
    python: 'Python',
    react: 'React',
    node: 'Node.js',
    nodejs: 'Node.js',
  };
  if (known[word]) return known[word];
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function generateTopicTitle(
  segmentCues: TranscriptCue[],
  allDocFreq: Map<string, number>,
  totalSegments: number,
  index: number
): string {
  const text = segmentCues.map((c) => c.text).join(' ');
  const tokens = tokenize(text);
  if (tokens.length === 0) return `Topic ${index + 1}`;

  const tf = toFreqMap(tokens);
  const bigramCounts = new Map<string, number>();
  for (let i = 0; i < tokens.length - 1; i++) {
    const a = tokens[i];
    const b = tokens[i + 1];
    if (a === b) continue;
    const bg = `${a} ${b}`;
    bigramCounts.set(bg, (bigramCounts.get(bg) ?? 0) + 1);
  }

  // Score unigrams using TF-IDF across segments so shared course words don't dominate every title
  const scoredWords = Array.from(tf.entries())
    .map(([word, count]) => {
      const df = allDocFreq.get(word) ?? 1;
      const idf = Math.log((totalSegments + 1) / (df + 0.5)) + 1;
      return { word, score: count * idf, count };
    })
    .sort((a, b) => b.score - a.score);

  const topBigram = Array.from(bigramCounts.entries())
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])[0];

  const picked: string[] = [];
  if (topBigram) {
    picked.push(
      topBigram[0]
        .split(' ')
        .map(capitalizeWord)
        .join(' ')
    );
  }

  const usedWords = new Set(picked.join(' ').toLowerCase().split(/\s+/));
  for (const item of scoredWords) {
    if (picked.length >= 2) break;
    if (usedWords.has(item.word)) continue;
    if (item.word.length < 3 && !['js', 'ts', 'ui', 'ai', 'db'].includes(item.word)) continue;
    picked.push(capitalizeWord(item.word));
    usedWords.add(item.word);
  }

  if (picked.length === 0) return `Topic ${index + 1}`;
  if (picked.length === 1) return picked[0];
  return `${picked[0]} & ${picked[1]}`;
}

interface BoundaryCandidate {
  cueIndex: number;
  startSec: number;
  score: number;
  reason: string;
}

/**
 * Pure-code (zero AI) topic segmentation using TextTiling-style lexical shifts,
 * transition-phrase cues, and pause-gap detection with soft min/max bounds.
 */
export function segmentTranscriptToTopics(
  rawTranscript: string,
  options: TopicSegmentationOptions = {}
): TranscriptAnalysisResult {
  const cues = parseTranscriptText(rawTranscript);
  if (cues.length === 0) {
    return { cueCount: 0, detectedDurationSec: 0, chapters: [] };
  }

  const lastCue = cues[cues.length - 1];
  const inferredEnd = Math.max(
    lastCue.endSec ?? lastCue.startSec + 45,
    options.totalDurationSec ?? 0
  );
  const totalSec = Math.max(60, Math.floor(inferredEnd));

  const minTopicSec = Math.max(90, (options.minTopicMinutes ?? 4) * 60);
  const maxTopicSec = Math.max(minTopicSec + 180, (options.maxTopicMinutes ?? 24) * 60);
  const sensitivity = Math.min(1, Math.max(0, options.sensitivity ?? 0.5));

  // Very short transcript -> single topic
  if (totalSec <= minTopicSec * 1.6 || cues.length < 4) {
    const ch: Chapter = {
      id: uid('ch'),
      title: generateTopicTitle(cues, new Map(), 1, 0),
      startSec: cues[0].startSec,
      endSec: totalSec,
      completed: false,
      isAutoChunk: false,
      source: 'transcript',
      boundaryNote: 'Single cohesive topic detected',
    };
    return { cueCount: cues.length, detectedDurationSec: totalSec, chapters: [ch] };
  }

  // Group cues into ~60-90s blocks for smoother vocabulary comparison
  const cueTokens = cues.map((c) => tokenize(c.text));
  const gaps: number[] = [];
  for (let i = 1; i < cues.length; i++) {
    const prevEnd = cues[i - 1].endSec ?? cues[i - 1].startSec;
    gaps.push(Math.max(0, cues[i].startSec - prevEnd));
  }
  const sortedGaps = [...gaps].sort((a, b) => a - b);
  const medianGap = sortedGaps[Math.floor(sortedGaps.length / 2)] || 2;

  // Target window size scales subtly with total video length
  const windowSec = Math.min(150, Math.max(60, Math.round(totalSec / 18)));
  const candidates: BoundaryCandidate[] = [];

  for (let i = 1; i < cues.length; i++) {
    const t = cues[i].startSec;
    if (t < Math.min(minTopicSec * 0.6, 120) || totalSec - t < Math.min(minTopicSec * 0.5, 90)) {
      continue;
    }

    // Gather left & right token bags within windowSec
    const leftTokens: string[] = [];
    for (let j = i - 1; j >= 0 && t - cues[j].startSec <= windowSec; j--) {
      leftTokens.push(...cueTokens[j]);
    }
    const rightTokens: string[] = [];
    for (let j = i; j < cues.length && cues[j].startSec - t <= windowSec; j++) {
      rightTokens.push(...cueTokens[j]);
    }

    const sim = cosineSimilarity(toFreqMap(leftTokens), toFreqMap(rightTokens));
    const lexicalShift = 1 - sim; // 0 = identical vocab, 1 = completely new vocab

    // Transition phrase check on current cue
    let transitionBonus = 0;
    let cueReason = '';
    for (const pat of TRANSITION_PATTERNS) {
      if (pat.regex.test(cues[i].text)) {
        if (pat.weight > transitionBonus) {
          transitionBonus = pat.weight;
          cueReason = pat.label;
        }
      }
    }

    // Pause gap bonus
    const prevEnd = cues[i - 1].endSec ?? cues[i - 1].startSec;
    const gap = Math.max(0, cues[i].startSec - prevEnd);
    const pauseBonus = gap >= Math.max(6, medianGap * 2.4) ? Math.min(0.65, (gap - medianGap) / 20) : 0;

    const totalScore = lexicalShift * 1.15 + transitionBonus * 0.7 + pauseBonus;
    const reasons: string[] = [];
    if (lexicalShift >= 0.55) reasons.push('vocabulary shift');
    if (cueReason) reasons.push(cueReason);
    if (pauseBonus >= 0.25) reasons.push('pause break');

    candidates.push({
      cueIndex: i,
      startSec: t,
      score: totalScore,
      reason: reasons.length > 0 ? reasons.join(' + ') : 'topic shift',
    });
  }

  // Dynamic threshold from sensitivity & score distribution
  const scores = candidates.map((c) => c.score).sort((a, b) => a - b);
  const mean = scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : 1;
  const variance =
    scores.length > 0 ? scores.reduce((acc, s) => acc + (s - mean) ** 2, 0) / scores.length : 0;
  const stdDev = Math.sqrt(variance);

  // Higher sensitivity -> lower threshold -> more boundaries
  const zOffset = (0.5 - sensitivity) * 1.4;
  const threshold = Math.max(0.72, mean + stdDev * (0.35 + zOffset));

  // Non-maximum suppression: pick strongest boundaries honoring minTopicSec
  const picked: BoundaryCandidate[] = [];
  const ranked = [...candidates].sort((a, b) => b.score - a.score);
  for (const cand of ranked) {
    if (cand.score < threshold) continue;
    const tooClose = picked.some((p) => Math.abs(p.startSec - cand.startSec) < minTopicSec);
    if (tooClose) continue;
    picked.push(cand);
  }

  picked.sort((a, b) => a.startSec - b.startSec);

  // Safety pass: if any topic span exceeds maxTopicSec, insert best interior candidate
  const ensureMaxLength = (list: BoundaryCandidate[]): BoundaryCandidate[] => {
    const out: BoundaryCandidate[] = [];
    let prevStart = 0;
    const checkGap = (segStart: number, segEnd: number) => {
      if (segEnd - segStart <= maxTopicSec) return;
      const interior = candidates
        .filter((c) => c.startSec >= segStart + minTopicSec && c.startSec <= segEnd - minTopicSec)
        .sort((a, b) => b.score - a.score);
      if (interior.length > 0) {
        const best = interior[0];
        checkGap(segStart, best.startSec);
        out.push({ ...best, reason: `${best.reason} (split long section)` });
        checkGap(best.startSec, segEnd);
      }
    };

    for (const b of list) {
      checkGap(prevStart, b.startSec);
      out.push(b);
      prevStart = b.startSec;
    }
    checkGap(prevStart, totalSec);
    return out.sort((a, b) => a.startSec - b.startSec);
  };

  const finalBoundaries = ensureMaxLength(picked);

  // Build segment cue groups & compute DF across segments for clean TF-IDF titles
  const starts: Array<{ cueIndex: number; startSec: number; reason: string }> = [
    { cueIndex: 0, startSec: 0, reason: 'Opening topic' },
    ...finalBoundaries.map((b) => ({ cueIndex: b.cueIndex, startSec: b.startSec, reason: b.reason })),
  ];

  const segmentGroups: TranscriptCue[][] = starts.map((s, idx) => {
    const nextIdx = starts[idx + 1]?.cueIndex ?? cues.length;
    return cues.slice(s.cueIndex, Math.max(s.cueIndex + 1, nextIdx));
  });

  const docFreq = new Map<string, number>();
  for (const seg of segmentGroups) {
    const unique = new Set(tokenize(seg.map((c) => c.text).join(' ')));
    for (const w of unique) {
      docFreq.set(w, (docFreq.get(w) ?? 0) + 1);
    }
  }

  const chapters: Chapter[] = starts.map((s, idx) => {
    const endSec = starts[idx + 1]?.startSec ?? totalSec;
    return {
      id: uid('ch'),
      title: generateTopicTitle(segmentGroups[idx], docFreq, segmentGroups.length, idx),
      startSec: s.startSec,
      endSec: Math.max(s.startSec + 1, endSec),
      completed: false,
      isAutoChunk: false,
      source: 'transcript',
      boundaryNote: s.reason,
    };
  });

  return {
    cueCount: cues.length,
    detectedDurationSec: totalSec,
    chapters,
  };
}
