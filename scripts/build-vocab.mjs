#!/usr/bin/env node
/**
 * One-time dataset pipeline for ZenLang.
 *
 * Downloads (if missing) and processes open-source Spanish linguistic data from
 * https://github.com/doozan/spanish_data (branch: master) into a compact,
 * frequency-ordered 5,000-word JSON file at `src/data/spanish-vocab.json`.
 *
 * Raw files are cached in `.tmp-data/` (gitignored).
 */

import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT_DIR = resolve(__dirname, '..');
const TMP_DIR = resolve(ROOT_DIR, '.tmp-data');
const OUT_FILE = resolve(ROOT_DIR, 'src/data/spanish-vocab.json');
const TARGET_COUNT = 5000;

const DATA_SOURCES = [
  {
    name: 'frequency.csv',
    url: 'https://raw.githubusercontent.com/doozan/spanish_data/master/frequency.csv',
  },
  {
    name: 'es-en.data',
    url: 'https://raw.githubusercontent.com/doozan/spanish_data/master/es-en.data',
  },
  {
    name: 'sentences.tsv',
    url: 'https://raw.githubusercontent.com/doozan/spanish_data/master/sentences.tsv',
  },
];

const SKIP_POS = new Set(['prop', 'letter', 'none', 'contraction', 'particle']);

const SKIP_GLOSS_PATTERNS = [
  /^(alternative|archaic|obsolete|dated|rare|misspelling|pronunciation|eye dialect)\b/i,
  /^(inflection|conjugation|declension|plural|singular|feminine|masculine|diminutive|augmentative|superlative|comparative|gerund|participle|first|second|third|ellipsis|clipping|apocopic|short|abbreviation|initialism|acronym|contraction)\b.*\bof\b/i,
  /^only used in\b/i,
  /^used in\b/i,
];

const BAD_QUALIFIER_RE = /\b(obsolete|archaic|dated|rare|vulgar|offensive|slur|derogatory)\b/i;

/**
 * Common Spanish feminine nouns starting with a stressed /a/ sound that take
 * the definite article "el" in the singular (e.g. "el agua", "el alma").
 */
const STRESSED_A_FEMININE_NOUNS = new Set([
  'agua',
  'alma',
  'arma',
  'aula',
  'ave',
  'hambre',
  'hacha',
  'alba',
  'ala',
  'alza',
  'ama',
  'ancla',
  'ansia',
  'arca',
  'arpa',
  'arte',
  'asa',
  'asma',
  'aspa',
  'asta',
  'habla',
  'hada',
  'área',
  'águila',
  'ánima',
  'ápice',
  'árbitro',
]);

async function ensureRawFiles() {
  mkdirSync(TMP_DIR, { recursive: true });
  for (const source of DATA_SOURCES) {
    const dest = resolve(TMP_DIR, source.name);
    if (existsSync(dest)) {
      continue;
    }
    console.log(`Downloading ${source.name}...`);
    const response = await fetch(source.url);
    if (!response.ok) {
      throw new Error(`Failed to download ${source.url}: HTTP ${response.status}`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    writeFileSync(dest, buffer);
  }
}

/**
 * Parse frequency.csv into candidate lemmas ordered by descending frequency.
 */
async function loadFrequencyCandidates() {
  const candidates = [];
  const seen = new Set();
  const rl = createInterface({
    input: createReadStream(resolve(TMP_DIR, 'frequency.csv'), { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });

  let lineNum = 0;
  for await (const line of rl) {
    lineNum += 1;
    if (lineNum === 1 || !line) continue;

    // Only need the first 4 comma-separated columns: count,spanish,pos,flags
    const firstComma = line.indexOf(',');
    if (firstComma === -1) continue;
    const secondComma = line.indexOf(',', firstComma + 1);
    if (secondComma === -1) continue;
    const thirdComma = line.indexOf(',', secondComma + 1);
    if (thirdComma === -1) continue;
    const fourthComma = line.indexOf(',', thirdComma + 1);

    const word = line.slice(firstComma + 1, secondComma).trim();
    const pos = line.slice(secondComma + 1, thirdComma).trim();
    const flags =
      fourthComma === -1
        ? line.slice(thirdComma + 1).trim()
        : line.slice(thirdComma + 1, fourthComma).trim();

    if (!word || SKIP_POS.has(pos)) continue;
    if (flags.includes('DUPLICATE') || flags.includes('NOUSAGE')) continue;
    // Skip pure symbols, single non-word punctuation, or digits
    if (!/^[a-záéíóúüñ-]+$/i.test(word)) continue;
    if (word.length === 1 && !['y', 'o', 'e', 'u', 'a'].includes(word.toLowerCase())) continue;

    const lower = word.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);

    candidates.push({ lemma: word, pos });
    // Pull enough headroom to reliably fill TARGET_COUNT after dictionary + sentence filtering
    if (candidates.length >= 16000) break;
  }

  return candidates;
}

function cleanGlossText(raw) {
  let text = raw.trim();
  // Remove leading parenthetical domain/grammar qualifiers like "(meteorology) " or "(transitive) "
  while (/^\([^()]{1,50}\)\s*/.test(text)) {
    text = text.replace(/^\([^()]{1,50}\)\s*/, '').trim();
  }
  // Remove inline/trailing parenthetical explanations so glosses remain concise
  text = text.replace(/\s*\([^()]*\)/g, '').trim();
  // Remove bracketed grammar notes like "[+infinitive]"
  text = text.replace(/\s*\[[^\]]+\]/g, '').trim();
  // Collapse whitespace and stray punctuation
  text = text
    .replace(/\s+/g, ' ')
    .replace(/\s+([;,])/g, '$1')
    .trim();
  // Strip trailing punctuation
  text = text.replace(/[.,;:]+$/, '').trim();
  return text;
}

function summarizeGlosses(glosses) {
  const usable = glosses.filter((g) => {
    if (!g.text) return false;
    if (SKIP_GLOSS_PATTERNS.some((re) => re.test(g.text))) return false;
    if (g.qualifier && BAD_QUALIFIER_RE.test(g.qualifier)) return false;
    return true;
  });

  const pool =
    usable.length > 0
      ? usable
      : glosses.filter((g) => g.text && !SKIP_GLOSS_PATTERNS.some((re) => re.test(g.text)));
  if (pool.length === 0) return null;

  const picked = [];
  const seenParts = new Set();

  for (const item of pool) {
    const cleaned = cleanGlossText(item.text);
    if (!cleaned || cleaned.length < 2) continue;

    // Take up to first two comma/semicolon synonyms from a single gloss
    const subParts = cleaned
      .split(/[;,]/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0 && p.length <= 42);

    for (const part of subParts) {
      const key = part.toLowerCase();
      if (seenParts.has(key)) continue;
      const tentative = picked.length === 0 ? part : `${picked.join('; ')}; ${part}`;
      if (tentative.length > 56 && picked.length >= 1) break;
      seenParts.add(key);
      picked.push(part);
      if (picked.length >= 2) break;
    }

    if (picked.length >= 2) break;
  }

  if (picked.length === 0) {
    const fallback = cleanGlossText(pool[0].text);
    return fallback ? fallback.slice(0, 64).trim() : null;
  }

  return picked.join('; ');
}

function formatNounWithArticle(lemma, gender, usageNotes) {
  const lower = lemma.toLowerCase();
  const normalizedGender = (gender || '').trim().toLowerCase();

  if (normalizedGender.startsWith('m-p')) return `los ${lemma}`;
  if (normalizedGender.startsWith('f-p')) return `las ${lemma}`;
  if (
    normalizedGender === 'mf' ||
    normalizedGender === 'mfbysense' ||
    normalizedGender === 'mfequiv'
  ) {
    return `el/la ${lemma}`;
  }
  if (normalizedGender.startsWith('f')) {
    const takesEl =
      STRESSED_A_FEMININE_NOUNS.has(lower) ||
      /^h?á/i.test(lower) ||
      (usageNotes && /definite article el\b/i.test(usageNotes));
    return `${takesEl ? 'el' : 'la'} ${lemma}`;
  }
  if (normalizedGender.startsWith('m')) {
    return `el ${lemma}`;
  }

  // Fallback gender heuristic only if dictionary omitted `g:`
  if (
    /(ión|dad|tad|tud|umbre|ie|ez|za|a)$/i.test(lower) &&
    !/(ma|pa|ta|día|mapa|planeta)$/i.test(lower)
  ) {
    return `la ${lemma}`;
  }
  return `el ${lemma}`;
}

/**
 * Stream-parse `es-en.data` only for lemmas present in our candidate set.
 */
async function loadDictionary(candidateSet) {
  /** @type {Map<string, Map<string, { gender: string | null, usage: string, glosses: Array<{ text: string, qualifier: string }> }>>} */
  const dict = new Map();

  const rl = createInterface({
    input: createReadStream(resolve(TMP_DIR, 'es-en.data'), { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });

  let expectingHeadword = false;
  let currentWord = null;
  let keepCurrent = false;
  let currentBlock = null;
  let lastGloss = null;

  for await (const line of rl) {
    if (line === '_____') {
      expectingHeadword = true;
      currentWord = null;
      keepCurrent = false;
      currentBlock = null;
      lastGloss = null;
      continue;
    }

    if (expectingHeadword) {
      expectingHeadword = false;
      const hw = line.trim();
      if (candidateSet.has(hw)) {
        currentWord = hw;
        keepCurrent = true;
        if (!dict.has(hw)) {
          dict.set(hw, new Map());
        }
      }
      continue;
    }

    if (!keepCurrent || !currentWord) continue;

    if (line.startsWith('pos: ')) {
      const posName = line.slice(5).trim();
      const posMap = dict.get(currentWord);
      if (!posMap.has(posName)) {
        posMap.set(posName, { gender: null, usage: '', glosses: [] });
      }
      currentBlock = posMap.get(posName);
      lastGloss = null;
      continue;
    }

    if (!currentBlock) continue;

    if (line.startsWith('  g: ')) {
      if (!currentBlock.gender) {
        currentBlock.gender = line.slice(5).trim();
      }
    } else if (line.startsWith('  usage: ')) {
      currentBlock.usage += ` ${line.slice(9).trim()}`;
    } else if (line.startsWith('  gloss: ')) {
      const glossObj = { text: line.slice(9).trim(), qualifier: '' };
      currentBlock.glosses.push(glossObj);
      lastGloss = glossObj;
    } else if (line.startsWith('    q: ') && lastGloss) {
      lastGloss.qualifier = line.slice(7).trim();
    }
  }

  return dict;
}

/**
 * Score a candidate Tatoeba sentence pair for a given lemma.
 */
function scoreSentence(es, en, enScore, esScore, posMatched, lemma) {
  const len = es.length;
  // Filter out very short fragments or overly long sentences
  if (len < 12 || len > 92) return -1000;
  if (en.length < 6 || en.length > 105) return -1000;

  let score = (enScore + esScore) * 4;
  if (posMatched) score += 25;

  const lowerEs = es.toLowerCase();
  const lowerLemma = lemma.toLowerCase();
  if (lowerEs.includes(lowerLemma)) {
    score += 22;
  } else if (lowerLemma.length >= 4 && lowerEs.includes(lowerLemma.slice(0, 4))) {
    score += 12;
  }

  // Sweet spot for effortless 30s reading: 22–60 characters
  if (len >= 22 && len <= 60) {
    score += 20;
  } else if (len >= 16 && len <= 75) {
    score += 10;
  } else {
    score -= 10;
  }

  // Slight preference against repetitive Tatoeba names ("Tom", "Mary")
  if (/\b(Tom|Mary|Sami|Layla)\b/.test(en) || /\b(Tom|Mary|Sami|Layla)\b/.test(es)) {
    score -= 18;
  }

  // Prefer natural declarative/interrogative sentences over shouting
  if (/[¡!]/.test(es)) score -= 3;
  // Penalize sentences with digits or quotes/parentheses
  if (/[0-9"“”()[\]]/.test(es)) score -= 8;

  return score;
}

/**
 * Stream-parse `sentences.tsv` and retain the top few candidate sentences per target lemma.
 */
async function loadBestSentences(targetLemmaPosMap) {
  /** @type {Map<string, Array<{ es: string, en: string, score: number }>>} */
  const bestByLemma = new Map();

  const rl = createInterface({
    input: createReadStream(resolve(TMP_DIR, 'sentences.tsv'), { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });

  for await (const line of rl) {
    if (!line) continue;
    const cols = line.split('\t');
    if (cols.length < 6) continue;

    const en = cols[0].trim();
    const es = cols[1].trim();
    const enScore = Number.parseInt(cols[3], 10) || 0;
    const esScore = Number.parseInt(cols[4], 10) || 0;
    const tagStr = cols[5];

    if (es.length < 12 || es.length > 92 || !tagStr) continue;

    const tokens = tagStr.split(' ');
    const seenInSentence = new Set();

    for (const token of tokens) {
      if (!token.startsWith(':')) continue;
      const commaIdx = token.indexOf(',');
      if (commaIdx === -1) continue;

      const rawPos = token.slice(1, commaIdx);
      const cleanPos = rawPos.startsWith('phrase-') ? rawPos.slice(7) : rawPos;
      const items = token.slice(commaIdx + 1).split(',');

      for (const item of items) {
        const pipeIdx = item.indexOf('|');
        const lemma = pipeIdx === -1 ? item : item.slice(pipeIdx + 1);
        if (!targetLemmaPosMap.has(lemma) || seenInSentence.has(lemma)) continue;
        seenInSentence.add(lemma);

        const desiredPos = targetLemmaPosMap.get(lemma);
        const posMatched = cleanPos === desiredPos;
        const score = scoreSentence(es, en, enScore, esScore, posMatched, lemma);
        if (score < -500) continue;

        let bucket = bestByLemma.get(lemma);
        if (!bucket) {
          bucket = [];
          bestByLemma.set(lemma, bucket);
        }

        if (bucket.length < 5) {
          bucket.push({ es, en, score });
          bucket.sort((a, b) => b.score - a.score);
        } else if (score > bucket[bucket.length - 1].score) {
          bucket[bucket.length - 1] = { es, en, score };
          bucket.sort((a, b) => b.score - a.score);
        }
      }
    }
  }

  return bestByLemma;
}

async function main() {
  await ensureRawFiles();

  console.log('1/4 Reading frequency rankings...');
  const candidates = await loadFrequencyCandidates();
  console.log(`    Loaded ${candidates.length} frequency candidates.`);

  const candidateSet = new Set(candidates.map((c) => c.lemma));
  const candidatePosMap = new Map(candidates.map((c) => [c.lemma, c.pos]));

  console.log('2/4 Streaming Wiktionary definitions (es-en.data)...');
  const dictionary = await loadDictionary(candidateSet);
  console.log(`    Matched ${dictionary.size} dictionary entries.`);

  console.log('3/4 Streaming Tatoeba sentence pairs (sentences.tsv)...');
  const sentenceMap = await loadBestSentences(candidatePosMap);
  console.log(`    Matched sentences for ${sentenceMap.size} lemmas.`);

  console.log('4/4 Assembling top 5,000 frequency-ordered vocabulary...');
  const vocab = [];
  const usedSentences = new Set();

  for (const candidate of candidates) {
    if (vocab.length >= TARGET_COUNT) break;

    const posMap = dictionary.get(candidate.lemma);
    if (!posMap) continue;

    // Prefer exact POS match, otherwise fall back to first available POS with valid gloss
    let posKey = candidate.pos;
    let entry = posMap.get(posKey);
    if (!entry || !summarizeGlosses(entry.glosses)) {
      for (const [altPos, altEntry] of posMap.entries()) {
        if (SKIP_POS.has(altPos)) continue;
        if (summarizeGlosses(altEntry.glosses)) {
          posKey = altPos;
          entry = altEntry;
          break;
        }
      }
    }

    if (!entry) continue;
    const enGloss = summarizeGlosses(entry.glosses);
    if (!enGloss) continue;

    const sentenceChoices = sentenceMap.get(candidate.lemma);
    if (!sentenceChoices || sentenceChoices.length === 0) continue;

    // Prefer a sentence not already assigned to another word
    const chosenSentence =
      sentenceChoices.find((s) => !usedSentences.has(s.es)) ?? sentenceChoices[0];
    usedSentences.add(chosenSentence.es);

    const displayEs =
      posKey === 'n'
        ? formatNounWithArticle(candidate.lemma, entry.gender, entry.usage)
        : candidate.lemma;

    const rank = vocab.length + 1;
    vocab.push({
      id: `es-${String(rank).padStart(4, '0')}`,
      rank,
      es: displayEs,
      en: enGloss,
      exampleEs: chosenSentence.es,
      exampleEn: chosenSentence.en,
      pos: posKey,
    });
  }

  if (vocab.length < TARGET_COUNT) {
    throw new Error(`Only assembled ${vocab.length} entries; expected ${TARGET_COUNT}.`);
  }

  mkdirSync(dirname(OUT_FILE), { recursive: true });
  writeFileSync(OUT_FILE, JSON.stringify(vocab) + '\n', 'utf8');
  console.log(`Wrote ${vocab.length} entries to ${OUT_FILE}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
