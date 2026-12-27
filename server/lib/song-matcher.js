/**
 * Smart fuzzy song duplicate detection for LyricStage.
 * Catches exact source IDs as well as renamed uploads, "Original" vs "Edit" /
 * "Slowed + Reverb" / "Sped Up" / "Nightcore" / "Remix" / "Lyrics" / "Official Audio" /
 * "TikTok Edit" / "Acoustic" / "Live" / "Clean" / "Explicit" / re-uploads under
 * different channels, without false-matching genuinely different songs.
 */

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const YT_ID_RE =
  /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i;

// Words that indicate an edit/version/upload decoration rather than part of the song's core name
const EDITION_KEYWORDS_RE =
  /(?:\b(?:official|music\s*video|lyric\s*video|lyrics?|video|mv|m\s*v|audio|karaoke|hd|uhd|hq|4k|1080p|remaster(?:ed)?|edit(?:ed)?|radio\s*edit|tiktok(?:\s*version)?|viral|original|orig|version|ver\.?|v\d+|mix|remix|vip|bootleg|rework|flip|mashup|slowed|reverb|reverbed|sped\s*up|speed\s*up|nightcore|daycore|8d|bass\s*boost(?:ed)?|boosted|acoustic|live|unplugged|cover|instrumental|inst|acapella|a\s*cappella|clean|explicit|dirty|censored|uncensored|extended|full(?:\s*version|\s*song)?|short(?:\s*version)?|cut|clip|teaser|demo|studio|session|visuali[sz]er|performance|amv|loop|1\s*hour|sub(?:bed|titles)?|trad(?:uccion|uction)?|english|esp|fr|ar|arabic|prod\.?|feat\.?|ft\.?|featuring|with|new|best|hd\s*audio|high\s*quality|20\d{2})\b|النسخ[ةه]|نسخ[ةه]|الاصلي[ةه]|الأصلي[ةه]|ريمكس|كلمات|فيديو|كليب|مسرع|بطيء|تعديل|معدل)/i;

const TRAILING_NOISE_PHRASES = [
  'official music video',
  'official lyric video',
  'official video',
  'official audio',
  'official visualizer',
  'official visualiser',
  'lyric video',
  'music video',
  'slowed and reverb',
  'slowed reverb',
  'slowed down',
  'sped up',
  'speed up',
  'tiktok edit',
  'tiktok version',
  'tiktok remix',
  'edit audio',
  'radio edit',
  'bass boosted',
  'full version',
  'full song',
  'original version',
  'original mix',
  'extended mix',
  'extended version',
  'clean version',
  'explicit version',
  'acoustic version',
  'live performance',
  'live version',
  'karaoke version',
  '8d audio',
  'high quality',
  '1 hour',
];

const TRAILING_NOISE_WORDS = new Set([
  'official',
  'video',
  'mv',
  'audio',
  'lyric',
  'lyrics',
  'karaoke',
  'hd',
  'hq',
  '4k',
  'remaster',
  'remastered',
  'edit',
  'edited',
  'edits',
  'tiktok',
  'viral',
  'original',
  'orig',
  'version',
  'ver',
  'mix',
  'remix',
  'vip',
  'bootleg',
  'rework',
  'flip',
  'slowed',
  'reverb',
  'reverbed',
  'sped',
  'spedup',
  'nightcore',
  'daycore',
  '8d',
  'boosted',
  'acoustic',
  'live',
  'unplugged',
  'cover',
  'instrumental',
  'acapella',
  'clean',
  'explicit',
  'extended',
  'full',
  'short',
  'visualizer',
  'visualiser',
  'amv',
  'sub',
  'subbed',
  'v1',
  'v2',
  'v3',
  'v4',
  'and',
  'the',
]);

// Generic upload/edit/lyrics channels whose artist name should NOT block a title match
const GENERIC_CHANNEL_RE =
  /\b(?:lyrics?|edits?|aesthetic|vibes?|slowed|reverb|nightcore|sped\s*up|music|songs?|tracks?|hits?|tiktok|viral|chill|beats?|mix(?:es)?|playlist|radio|fm|tv|channel|official|records?|entertainment|media|archive|vault|daily|club|nation|sounds?|audio|hd|4k|topic|vevo|unknown|various|suno|dj)\b/i;

const PART_NUMBER_RE = /\b(?:part|pt|vol|volume|chapter|ch|act|episode|ep)\s*\.?\s*(\d+|[ivx]{1,4})\b/i;

export function extractCanonicalExternalId(url = '', fallbackKind = '') {
  const raw = String(url || '').trim();
  if (!raw) return { source: '', externalId: '' };

  const ytMatch = raw.match(YT_ID_RE);
  if (ytMatch) {
    return { source: 'youtube', externalId: ytMatch[1] };
  }

  if (/suno\.(?:com|ai)/i.test(raw) || fallbackKind === 'suno') {
    const uuidMatch = raw.match(UUID_RE);
    if (uuidMatch) {
      return { source: 'suno', externalId: uuidMatch[0].toLowerCase() };
    }
  }

  return { source: fallbackKind || '', externalId: '' };
}

export function foldUnicode(str) {
  return String(str || '')
    .normalize('NFKD')
    // Strip combining marks (Latin accents + Arabic tashkeel/harakat)
    .replace(/[\u0300-\u036f\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    // Normalize Arabic letter variants
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ـ/g, '')
    .toLowerCase();
}

function cleanSpaces(str) {
  return String(str || '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeArtistText(artist) {
  let s = foldUnicode(artist);
  s = s
    .replace(/\s*[-–—]\s*topic\b/gi, '')
    .replace(/\bvevo\b/gi, '')
    .replace(/\bofficial(?:\s+(?:channel|music|artist))?\b/gi, '')
    .replace(/\b(?:feat\.?|ft\.?|featuring|with|prod\.?)\b.*$/i, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ');
  return cleanSpaces(s);
}

function stripBracketedNoise(str) {
  // Remove (...), [...], 【...】, {...} when they contain edition/noise keywords OR feat/prod/year
  return String(str || '')
    .replace(/\(([^()]*)\)/g, (full, inner) => (EDITION_KEYWORDS_RE.test(inner) ? ' ' : full))
    .replace(/\[([^\[\]]*)\]/g, (full, inner) => (EDITION_KEYWORDS_RE.test(inner) ? ' ' : full))
    .replace(/【([^】]*)】/g, (full, inner) => (EDITION_KEYWORDS_RE.test(inner) ? ' ' : full))
    .replace(/\{([^{}]*)\}/g, (full, inner) => (EDITION_KEYWORDS_RE.test(inner) ? ' ' : full));
}

function stripTrailingNoise(str) {
  let s = String(str || '').trim();
  // Remove trailing "feat. X" / "ft. X" / "prod. X"
  s = s.replace(/\s+(?:feat\.?|ft\.?|featuring|prod\.?\s*by|prod\.?)\s+.+$/i, '').trim();
  // Remove trailing "| ..." or "// ..." suffixes when they look like channel/edition noise
  s = s.replace(/\s*(?:\||\/\/)\s*[^|/]+$/g, (m) => (EDITION_KEYWORDS_RE.test(m) || m.length < 36 ? '' : m)).trim();

  // Strip known trailing multi-word phrases repeatedly
  let changed = true;
  while (changed) {
    changed = false;
    const folded = cleanSpaces(foldUnicode(s));
    for (const phrase of TRAILING_NOISE_PHRASES) {
      if (folded.length > phrase.length + 2 && folded.endsWith(' ' + phrase)) {
        const wordsToCut = phrase.split(' ').length;
        const parts = folded.split(' ');
        s = parts.slice(0, parts.length - wordsToCut).join(' ');
        changed = true;
        break;
      }
    }
  }

  // Strip trailing single edition/noise words (preserving at least 1 meaningful word)
  const tokens = cleanSpaces(foldUnicode(s)).split(' ').filter(Boolean);
  while (tokens.length > 1) {
    const last = tokens[tokens.length - 1];
    if (TRAILING_NOISE_WORDS.has(last) || /^20\d{2}$/.test(last)) {
      tokens.pop();
    } else {
      break;
    }
  }
  return tokens.join(' ');
}

function splitArtistTitle(rawTitle, normalizedArtist) {
  const cleaned = stripBracketedNoise(rawTitle)
    .replace(/\s*[-–—]\s*YouTube(?:\s+Music)?\s*$/i, '')
    .replace(/\s*\|\s*Suno\s*$/i, '')
    .trim();

  // Split on spaced dashes: "Artist - Title", "Title - Edit", "Artist — Title"
  const parts = cleaned
    .split(/\s+[-–—|]\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length < 2) {
    return { titlePart: cleaned, inferredArtist: normalizedArtist };
  }

  // Drop segments that are pure edition/version noise (e.g. "Blinding Lights - Slowed + Reverb")
  const nonNoiseParts = [];
  for (const part of parts) {
    const afterStrip = stripTrailingNoise(part);
    const partWords = cleanSpaces(foldUnicode(part)).split(' ').filter(Boolean);
    const allNoise =
      partWords.length > 0 &&
      partWords.every((w) => TRAILING_NOISE_WORDS.has(w) || EDITION_KEYWORDS_RE.test(w));
    if (!allNoise && afterStrip) {
      nonNoiseParts.push(part);
    }
  }

  const effective = nonNoiseParts.length > 0 ? nonNoiseParts : parts;
  if (effective.length === 1) {
    return { titlePart: effective[0], inferredArtist: normalizedArtist };
  }

  const firstNorm = normalizeArtistText(effective[0]);
  const lastNorm = normalizeArtistText(effective[effective.length - 1]);

  if (normalizedArtist) {
    if (
      firstNorm &&
      (firstNorm === normalizedArtist ||
        firstNorm.includes(normalizedArtist) ||
        normalizedArtist.includes(firstNorm))
    ) {
      return {
        titlePart: effective.slice(1).join(' '),
        inferredArtist: normalizedArtist,
      };
    }
    if (
      lastNorm &&
      (lastNorm === normalizedArtist ||
        lastNorm.includes(normalizedArtist) ||
        normalizedArtist.includes(lastNorm))
    ) {
      return {
        titlePart: effective.slice(0, -1).join(' '),
        inferredArtist: normalizedArtist,
      };
    }
  }

  // Standard "Artist - Song Title" convention: when a third-party channel uploads "Artist - Song",
  // the prefix before " - " is the real song artist rather than the uploader channel name.
  if (effective.length === 2 && firstNorm.length >= 2 && firstNorm.length <= 36) {
    return {
      titlePart: effective[1],
      inferredArtist: firstNorm,
    };
  }

  return { titlePart: effective.join(' '), inferredArtist: normalizedArtist };
}

function extractPartTag(str) {
  const m = foldUnicode(str).match(PART_NUMBER_RE);
  return m ? m[1].toLowerCase() : '';
}

export function canonicalizeSongMetadata({ title = '', artist = '' } = {}) {
  const normArtist = normalizeArtistText(artist);
  const { titlePart, inferredArtist } = splitArtistTitle(title, normArtist);
  const coreArtist = inferredArtist || normArtist;

  let coreTitle = stripTrailingNoise(stripBracketedNoise(titlePart));
  // If stripping everything emptied the title (e.g. a song literally titled "Original"), fall back cleanly
  if (!coreTitle) {
    coreTitle = cleanSpaces(foldUnicode(title));
  }

  const titleTokens = coreTitle.split(' ').filter(Boolean);
  const artistTokens = coreArtist ? coreArtist.split(' ').filter(Boolean) : [];
  const combinedTokens = Array.from(new Set([...titleTokens, ...artistTokens]));

  return {
    coreTitle,
    coreArtist,
    rawTitleNorm: cleanSpaces(foldUnicode(title)),
    titleTokens,
    artistTokens,
    combinedTokens,
    partTag: extractPartTag(title),
    isGenericArtist: !coreArtist || GENERIC_CHANNEL_RE.test(coreArtist),
  };
}

function levenshteinSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  const maxLen = Math.max(m, n);
  if (maxLen === 0) return 1;
  if (Math.abs(m - n) / maxLen > 0.45) return 0;

  let prev = new Array(n + 1);
  let curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return Math.max(0, 1 - prev[n] / maxLen);
}

function diceBigramSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ca = a.replace(/\s+/g, '');
  const cb = b.replace(/\s+/g, '');
  if (ca.length < 2 || cb.length < 2) return ca === cb ? 1 : 0;
  const map = new Map();
  for (let i = 0; i < ca.length - 1; i++) {
    const bg = ca.slice(i, i + 2);
    map.set(bg, (map.get(bg) || 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < cb.length - 1; i++) {
    const bg = cb.slice(i, i + 2);
    const cnt = map.get(bg) || 0;
    if (cnt > 0) {
      map.set(bg, cnt - 1);
      hits++;
    }
  }
  return (2 * hits) / (ca.length - 1 + (cb.length - 1));
}

function tokenF1(tokensA, tokensB) {
  if (!tokensA.length || !tokensB.length) return 0;
  const setB = new Set(tokensB);
  let shared = 0;
  for (const t of new Set(tokensA)) {
    if (setB.has(t)) shared++;
  }
  const uniqueA = new Set(tokensA).size;
  const uniqueB = setB.size;
  return (2 * shared) / (uniqueA + uniqueB);
}

function stripOtherArtistTokens(title, otherArtistTokens) {
  if (!title || !otherArtistTokens.length) return title;
  const artistSet = new Set(otherArtistTokens.filter((t) => t.length >= 2));
  if (!artistSet.size) return title;
  const remaining = title.split(' ').filter((t) => !artistSet.has(t));
  return remaining.length > 0 ? remaining.join(' ') : title;
}

function compareArtists(metaA, metaB) {
  if (metaA.isGenericArtist || metaB.isGenericArtist) return 'neutral';
  const a = metaA.coreArtist;
  const b = metaB.coreArtist;
  if (!a || !b) return 'neutral';
  if (a === b || a.includes(b) || b.includes(a)) return 'same';
  const sim = Math.max(levenshteinSimilarity(a, b), tokenF1(metaA.artistTokens, metaB.artistTokens));
  if (sim >= 0.72) return 'same';
  return 'different';
}

export function scoreSongMatch(candidateMeta, existingMeta) {
  if (!candidateMeta.coreTitle || !existingMeta.coreTitle) return null;

  // Never collapse distinct numbered parts (e.g. "Part 1" vs "Part 2")
  if (candidateMeta.partTag && existingMeta.partTag && candidateMeta.partTag !== existingMeta.partTag) {
    return null;
  }

  const artistCompat = compareArtists(candidateMeta, existingMeta);

  // Also test artist-stripped title variants (handles "Eminem Lose Yourself" vs "Lose Yourself" by Eminem)
  const candVariants = Array.from(
    new Set(
      [
        candidateMeta.coreTitle,
        stripOtherArtistTokens(candidateMeta.coreTitle, existingMeta.artistTokens),
        stripOtherArtistTokens(candidateMeta.coreTitle, candidateMeta.artistTokens),
      ].filter(Boolean)
    )
  );
  const exVariants = Array.from(
    new Set(
      [
        existingMeta.coreTitle,
        stripOtherArtistTokens(existingMeta.coreTitle, candidateMeta.artistTokens),
        stripOtherArtistTokens(existingMeta.coreTitle, existingMeta.artistTokens),
      ].filter(Boolean)
    )
  );

  let best = null;
  const consider = (score, reason) => {
    if (!best || score > best.score) best = { score, reason };
  };

  for (const tA of candVariants) {
    const tokA = tA.split(' ').filter(Boolean);
    for (const tB of exVariants) {
      const tokB = tB.split(' ').filter(Boolean);
      const minLen = Math.min(tA.length, tB.length);
      if (minLen < 3) continue;

      // 1. Exact canonical core title match (catches original vs edit/remix/slowed/reverb/lyrics/v2!)
      if (tA === tB) {
        if (artistCompat === 'same') {
          consider(0.99, 'Same song & artist');
        } else if (artistCompat === 'neutral' || minLen >= 6 || tokA.length >= 2) {
          consider(0.95, 'Same song name (edit / version match)');
        }
        continue;
      }

      const lev = levenshteinSimilarity(tA, tB);
      const dice = diceBigramSimilarity(tA, tB);
      const f1 = tokenF1(tokA, tokB);
      const charSim = Math.max(lev, dice);

      // 2. High fuzzy title similarity (catches typos, pluralization, slight renames)
      if (artistCompat === 'same' && minLen >= 4 && (charSim >= 0.78 || f1 >= 0.8)) {
        consider(Math.max(charSim, f1), 'Similar song title by same artist');
      } else if (
        artistCompat === 'neutral' &&
        minLen >= 5 &&
        (charSim >= 0.84 || (f1 >= 0.85 && Math.min(tokA.length, tokB.length) >= 2))
      ) {
        consider(Math.max(charSim, f1), 'Similar song name / edit');
      } else if (
        artistCompat === 'different' &&
        minLen >= 7 &&
        Math.min(tokA.length, tokB.length) >= 2 &&
        charSim >= 0.88 &&
        f1 >= 0.8
      ) {
        consider(charSim * 0.96, 'Very similar title (likely edit / reupload)');
      }

      // 3. Full token containment (e.g. "Midnight Rain" inside "Midnight Rain Taylor Swift" or extra subtitle)
      const [smallToks, bigToks] = tokA.length <= tokB.length ? [tokA, tokB] : [tokB, tokA];
      const smallStr = smallToks.join(' ');
      if (smallToks.length >= 2 && smallStr.length >= 7) {
        const bigSet = new Set(bigToks);
        const allContained = smallToks.every((t) => bigSet.has(t));
        const extraCount = bigToks.length - smallToks.length;
        if (allContained && extraCount <= 3) {
          if (artistCompat !== 'different' || extraCount <= 2) {
            consider(0.86, 'Matching song title variant');
          }
        }
      }
    }
  }

  return best;
}

/**
 * Finds the strongest matching duplicate in `songs` for an incoming candidate
 * (`{ url, externalId, source, kind, title, artist, titleHint, artistHint }`).
 */
export function findDuplicateSong(songs = [], candidate = {}) {
  const list = Array.isArray(songs) ? songs : [];
  if (list.length === 0) return null;

  const url = String(candidate.url || candidate.sourceUrl || '').trim();
  const kind = String(candidate.source || candidate.kind || '').trim().toLowerCase();
  const extracted = extractCanonicalExternalId(url, kind);
  const candExtId = String(candidate.externalId || candidate.youtubeId || extracted.externalId || '').trim();
  const candSource = extracted.source || kind;

  // 1. Exact external ID / source URL match (fast path)
  for (const s of list) {
    if (!s) continue;
    if (candExtId) {
      if (
        (s.externalId && String(s.externalId).toLowerCase() === candExtId.toLowerCase()) ||
        (s.youtubeId && String(s.youtubeId).toLowerCase() === candExtId.toLowerCase())
      ) {
        if (!candSource || !s.source || s.source === candSource || (candSource === 'youtube' && s.youtubeId)) {
          return { song: s, reason: 'Exact same song already in library', score: 1.0 };
        }
      }
    }
    if (url && s.sourceUrl && String(s.sourceUrl).trim().toLowerCase() === url.toLowerCase()) {
      return { song: s, reason: 'Exact same URL already in library', score: 1.0 };
    }
  }

  // 2. Smart fuzzy canonical title & artist match
  const candTitle = String(candidate.title || candidate.titleHint || '').trim();
  const candArtist = String(candidate.artist || candidate.artistHint || '').trim();
  if (!candTitle) return null;

  const candMeta = canonicalizeSongMetadata({ title: candTitle, artist: candArtist });
  let bestMatch = null;

  for (const s of list) {
    if (!s || !s.title) continue;
    const exMeta = canonicalizeSongMetadata({ title: s.title, artist: s.artist || '' });
    const scored = scoreSongMatch(candMeta, exMeta);
    if (scored && (!bestMatch || scored.score > bestMatch.score)) {
      bestMatch = { song: s, reason: scored.reason, score: scored.score };
    }
  }

  return bestMatch;
}
