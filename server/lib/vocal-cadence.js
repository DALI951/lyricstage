/**
 * Server-side Audio Vocal-Cadence Analyzer (FFmpeg PCM -> 20ms center-channel vocal prominence).
 *
 * Used automatically after multimodal line-level AI alignment (`ai-line` / `ai-youtube`) and via
 * `POST /api/songs/:id/audio-cadence` to bake smooth, real-audio vocal cadence `beats` directly
 * onto cues so BOTH PC and synced Android devices follow the singer's real tempo & pauses!
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { findFfmpegBinary } from './youtube-extractor.js';

const execFileAsync = promisify(execFile);
const HOP_MS = 20;
const TARGET_SR = 8000;

const NON_VOCAL_RE =
  /^[\s>♪♫🎵🎶\-–—]*(\[[^\]]+\]|\([^)]*(?:music|instrumental|applause|laughter|silence|cheering|موسيقى)[^)]*\))[\s>♪♫🎵🎶]*$/iu;

function estimateCueSyllables(text) {
  const clean = String(text || '')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0300-\u036F]/g, '')
    .replace(/[\p{P}\p{S}]/gu, ' ')
    .trim();
  if (!clean) return 1;
  const words = clean.split(/\s+/).filter(Boolean);
  let total = 0;
  for (const w of words) {
    if (/[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/.test(w)) {
      total += w.length;
    } else if (/[\u0590-\u08FF]/.test(w)) {
      const longs = (w.match(/[اويىآأإة]/g) || []).length;
      total += Math.max(1, Math.round(longs * 0.95 + Math.max(0, w.length - longs) * 0.42));
    } else {
      const v = (w.match(/[aeiouyà-öø-ÿāēīōūаеёиоуыэюяαεηιουω]+/gi) || []).length;
      total += Math.max(1, v);
    }
  }
  return Math.max(1, total);
}

/**
 * Decodes local audio file with FFmpeg into 8 kHz stereo 320–3200 Hz bandpassed PCM
 * and extracts a compact 20ms vocal prominence + onset-flux envelope.
 */
export async function extractAudioVocalEnvelope(audioPath) {
  if (!audioPath || !fs.existsSync(audioPath)) return null;
  const ffmpeg = findFfmpegBinary();
  if (!ffmpeg) return null;

  try {
    const { stdout } = await execFileAsync(
      ffmpeg,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        audioPath,
        '-af',
        'highpass=f=320,lowpass=f=3200',
        '-ar',
        String(TARGET_SR),
        '-ac',
        '2',
        '-f',
        's16le',
        'pipe:1',
      ],
      { encoding: 'buffer', maxBuffer: 96 * 1024 * 1024, timeout: 45000 }
    );
    if (!stdout || stdout.length < 1280) return null;

    const samples = new Int16Array(stdout.buffer, stdout.byteOffset, Math.floor(stdout.byteLength / 2));
    const hopSamples = Math.round((TARGET_SR * HOP_MS) / 1000);
    const nFrames = Math.floor(samples.length / 2 / hopSamples);
    if (nFrames < 5) return null;

    const vocal = new Float32Array(nFrames);
    const flux = new Float32Array(nFrames);
    let prevLog = 0;

    for (let f = 0; f < nFrames; f++) {
      let mSq = 0;
      let sSq = 0;
      const base = f * hopSamples * 2;
      for (let k = 0; k < hopSamples; k++) {
        const l = samples[base + k * 2] / 32768;
        const r = samples[base + k * 2 + 1] / 32768;
        const mid = 0.5 * (l + r);
        const side = 0.5 * (l - r);
        mSq += mid * mid;
        sSq += side * side;
      }
      const mRms = Math.sqrt(mSq / hopSamples);
      const sRms = Math.sqrt(sSq / hopSamples);
      const v = Math.max(mRms * 0.24, mRms - 0.52 * sRms);
      vocal[f] = v;
      const lg = Math.log1p(v * 34);
      flux[f] = f > 0 ? Math.max(0, lg - prevLog) : 0;
      prevLog = lg;
    }

    const sorted = Array.from(vocal).sort((a, b) => a - b);
    return {
      vocal,
      flux,
      hopMs: HOP_MS,
      nFrames,
      durationMs: nFrames * HOP_MS,
      globalP15: sorted[Math.floor(sorted.length * 0.15)] || 0,
      globalP50: sorted[Math.floor(sorted.length * 0.5)] || 0,
      globalP85: sorted[Math.floor(sorted.length * 0.85)] || 0.01,
    };
  } catch {
    return null;
  }
}

/**
 * Estimates a uniform global timing offset (in ms) between `cues` and the real audio vocal envelope.
 * Useful when studio-timed database LRC (LRCLIB / NetEase) is paired with a YouTube music video
 * that has a longer/shorter intro or slight trim offset!
 *
 * Positive `offsetMs` means the audio vocals happen LATER than the cue timestamps (cues must shift forward +offsetMs).
 * Negative `offsetMs` means the audio vocals happen EARLIER than the cue timestamps (cues must shift earlier -|offsetMs|).
 */
export function estimateGlobalVocalOffsetMs(
  cues,
  env,
  { maxShiftMs = 4500, stepMs = 40, minCues = 6 } = {}
) {
  const zero = { offsetMs: 0, confidence: 0, peakRatio: 0, applied: false };
  if (!Array.isArray(cues) || !env?.vocal || env.nFrames < 100) return zero;

  const hopMs = env.hopMs || HOP_MS;
  const realCues = cues
    .filter((c) => {
      if (!c || !Number.isFinite(Number(c.startMs))) return false;
      const t = String(c.text || '').trim();
      return Boolean(t && !NON_VOCAL_RE.test(t) && /[\p{L}\p{N}]/u.test(t));
    })
    .map((c) => ({
      startMs: Math.max(0, Math.round(Number(c.startMs))),
      endMs: Math.max(Math.round(Number(c.startMs)) + 300, Math.round(Number(c.endMs) || Number(c.startMs) + 2200)),
    }))
    .sort((a, b) => a.startMs - b.startMs);

  if (realCues.length < minCues) return zero;

  // Build smoothed vocal presence + onset rise signal over the whole song
  const n = env.nFrames;
  const vSmooth = new Float32Array(n);
  const half = 4; // 180ms smoothing
  for (let i = 0; i < n; i++) {
    let s = 0;
    let c = 0;
    for (let d = -half; d <= half; d++) {
      const k = i + d;
      if (k >= 0 && k < n) {
        s += env.vocal[k];
        c++;
      }
    }
    vSmooth[i] = s / (c || 1);
  }
  const vRange = Math.max(1e-4, (env.globalP85 || 0.05) - (env.globalP15 || 0));
  const vNorm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    vNorm[i] = Math.max(0, Math.min(1.5, (vSmooth[i] - env.globalP15) / vRange));
  }

  // Mark cues that begin after a noticeable pause (strongest onset anchors!)
  // AND collect genuine silent/instrumental gaps (intro, breaks >= 1.8s, outro)
  // so periodic beat-aliasing (+1 full bar = +3.7s) is heavily penalized when it
  // leaves real loud singing stranded inside supposed silent intros/breaks!
  const anchors = realCues.map((c, idx) => {
    const prevEnd = idx > 0 ? realCues[idx - 1].endMs : 0;
    const gapBefore = c.startMs - prevEnd;
    const nextStart = idx + 1 < realCues.length ? realCues[idx + 1].startMs : env.durationMs;
    const gapAfter = nextStart - c.endMs;
    return {
      startMs: c.startMs,
      endMs: c.endMs,
      midMs: Math.round(c.startMs + Math.min(1800, (c.endMs - c.startMs) * 0.45)),
      weight: idx === 0 || gapBefore >= 700 ? 1.85 : 1.0,
      hasPauseBefore: idx === 0 || gapBefore >= 500,
      hasPauseAfter: gapAfter >= 700,
    };
  });

  // Sample non-vocal silence check-points inside intro & long instrumental breaks (>= 2.0s)
  const silencePointsMs = [];
  if (realCues[0].startMs >= 2500) {
    const introStart = Math.max(400, realCues[0].startMs - 5500);
    for (let t = introStart; t <= realCues[0].startMs - 320; t += 400) {
      silencePointsMs.push(t);
    }
  }
  for (let i = 0; i < realCues.length - 1; i++) {
    const gStart = realCues[i].endMs + 350;
    const gEnd = realCues[i + 1].startMs - 350;
    if (gEnd - gStart >= 1500) {
      const step = Math.max(400, Math.floor((gEnd - gStart) / 6));
      for (let t = gStart; t <= gEnd; t += step) silencePointsMs.push(t);
    }
  }

  const scoreShift = (shiftMs) => {
    let total = 0;
    let totalW = 0;
    for (const a of anchors) {
      const sMs = a.startMs + shiftMs;
      const mMs = a.midMs + shiftMs;
      const eMs = a.endMs + shiftMs;
      const fStart = Math.round(sMs / hopMs);
      const fMid = Math.round(mMs / hopMs);
      const fEnd = Math.round(eMs / hopMs);
      if (fStart < 6 || fMid >= n - 6) continue;
      // Right at vocal entry: vocal rises from before (fStart - 5) to after (fStart + 3)
      const before = vNorm[fStart - 5];
      const atStart = vNorm[fStart + 2];
      const inside = vNorm[fMid];
      const rise = Math.max(-0.4, atStart - before);
      let lineScore = a.hasPauseBefore
        ? rise * 1.35 + inside * 0.72 - before * 0.5
        : rise * 0.72 + inside * 0.9;
      if (a.hasPauseAfter && fEnd < n - 6 && fEnd > 4) {
        const after = vNorm[fEnd + 4];
        const fall = Math.max(-0.35, vNorm[fEnd - 2] - after);
        lineScore += fall * 0.45 - after * 0.28;
      }
      total += lineScore * a.weight;
      totalW += a.weight;
    }
    if (totalW <= 0) return -999;
    let score = total / totalW;

    // Anti-aliasing silence check: if shifting puts loud singing inside supposed silent intro/breaks, penalize!
    if (silencePointsMs.length > 0) {
      let silEnergy = 0;
      let silCnt = 0;
      for (const sp of silencePointsMs) {
        const f = Math.round((sp + shiftMs) / hopMs);
        if (f >= 0 && f < n) {
          silEnergy += vNorm[f];
          silCnt++;
        }
      }
      if (silCnt > 0) {
        score -= (silEnergy / silCnt) * 0.78;
      }
    }

    // Mild proximity prior so exact-beat periodic harmonics (+3.7s) never beat the true close peak (+0.7s)
    score -= Math.abs(shiftMs) * 0.000028;
    return score;
  };

  const scores = [];
  let bestShift = 0;
  let bestScore = -Infinity;
  const zeroScore = scoreShift(0);

  for (let sh = -maxShiftMs; sh <= maxShiftMs; sh += stepMs) {
    const sc = scoreShift(sh);
    if (sc > -900) {
      scores.push(sc);
      if (sc > bestScore) {
        bestScore = sc;
        bestShift = sh;
      }
    }
  }

  // Fine 20ms refinement around the best coarse shift
  const fineStart = Math.max(-maxShiftMs, bestShift - stepMs);
  const fineEnd = Math.min(maxShiftMs, bestShift + stepMs);
  for (let sh = fineStart; sh <= fineEnd; sh += 20) {
    const sc = scoreShift(sh);
    if (sc > bestScore) {
      bestScore = sc;
      bestShift = sh;
    }
  }

  if (scores.length < 10) return zero;
  scores.sort((a, b) => a - b);
  const median = scores[Math.floor(scores.length * 0.5)];
  const p80 = scores[Math.floor(scores.length * 0.8)];
  const spread = Math.max(0.015, p80 - median);
  const peakRatio = (bestScore - median) / spread;
  const gainOverZero = bestScore - zeroScore;
  const confidence = Number(Math.max(0, Math.min(1, peakRatio / 3.2)).toFixed(3));

  const applied =
    Math.abs(bestShift) >= 140 &&
    peakRatio >= 1.35 &&
    gainOverZero >= Math.max(0.04, spread * 0.45);

  return {
    offsetMs: applied ? Math.round(bestShift) : 0,
    rawOffsetMs: Math.round(bestShift),
    confidence,
    peakRatio: Number(peakRatio.toFixed(2)),
    applied,
  };
}

/**
 * Uniformly shifts all cue timestamps, vocal bounds, per-word timestamps, and beat curves by `offsetMs`.
 */
export function applyGlobalOffsetToCues(cues, offsetMs, maxAudioMs = 0) {
  const delta = Math.round(Number(offsetMs) || 0);
  if (!Array.isArray(cues) || cues.length === 0 || delta === 0) return cues;
  const clamp = (ms) => {
    const v = Math.max(0, Math.round(ms));
    return maxAudioMs > 0 ? Math.min(maxAudioMs, v) : v;
  };
  return cues.map((c) => {
    const startMs = clamp((Number(c.startMs) || 0) + delta);
    const endMs = Math.max(startMs + 220, clamp((Number(c.endMs) || startMs + 2000) + delta));
    const vocalStartMs =
      typeof c.vocalStartMs === 'number'
        ? Math.max(startMs, Math.min(endMs - 100, clamp(c.vocalStartMs + delta)))
        : startMs;
    const vocalEndMs =
      typeof c.vocalEndMs === 'number'
        ? Math.max(vocalStartMs + 120, Math.min(endMs, clamp(c.vocalEndMs + delta)))
        : endMs;
    const words = Array.isArray(c.words)
      ? c.words.map((w) => {
          const ws = clamp((Number(w.startMs) || 0) + delta);
          const we = Math.max(ws + 40, clamp((Number(w.endMs) || ws + 120) + delta));
          return { ...w, startMs: ws, endMs: we };
        })
      : c.words;
    const beats = Array.isArray(c.beats)
      ? c.beats.map((b) => ({ ...b, timeMs: clamp((Number(b.timeMs) || 0) + delta) }))
      : c.beats;
    return { ...c, startMs, endMs, vocalStartMs, vocalEndMs, words, beats };
  });
}

/**
 * Estimates piecewise local timing offsets across sections of a song whose tempo
 * changes or whose subtitle clock drifts non-linearly over time (e.g. anime raps
 * switching between slow melodic intros, fast double-time verses, and dramatic bridges).
 *
 * Uses Viterbi / Dynamic Programming smoothness regularization over overlapping
 * cue blocks so every section locks cleanly onto real vocal rises while NEVER
 * jumping wildly or inverting chronological cue order!
 */
export function estimatePiecewiseVocalOffsets(
  cues,
  env,
  { maxLocalShiftMs = 1800, stepMs = 80, blockSize = 7, smoothnessPenalty = 0.00034 } = {}
) {
  if (!Array.isArray(cues) || cues.length < 10 || !env?.vocal || env.nFrames < 150) {
    return { offsets: new Array(cues?.length || 0).fill(0), applied: false, maxDriftMs: 0 };
  }

  const hopMs = env.hopMs || HOP_MS;
  const n = env.nFrames;
  const vSmooth = new Float32Array(n);
  const half = 4;
  for (let i = 0; i < n; i++) {
    let s = 0;
    let cnt = 0;
    for (let d = -half; d <= half; d++) {
      const k = i + d;
      if (k >= 0 && k < n) {
        s += env.vocal[k];
        cnt++;
      }
    }
    vSmooth[i] = s / (cnt || 1);
  }
  const vRange = Math.max(1e-4, (env.globalP85 || 0.05) - (env.globalP15 || 0));
  const vNorm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    vNorm[i] = Math.max(0, Math.min(1.5, (vSmooth[i] - env.globalP15) / vRange));
  }

  // Build vocal cue anchors
  const vocalIndices = [];
  for (let i = 0; i < cues.length; i++) {
    const t = String(cues[i]?.text || '').trim();
    if (t && !NON_VOCAL_RE.test(t) && /[\p{L}\p{N}]/u.test(t)) {
      vocalIndices.push(i);
    }
  }
  if (vocalIndices.length < blockSize * 2) {
    return { offsets: new Array(cues.length).fill(0), applied: false, maxDriftMs: 0 };
  }

  // Partition vocal cues into sequential section blocks
  const blocks = [];
  for (let start = 0; start < vocalIndices.length; start += blockSize) {
    let end = Math.min(vocalIndices.length, start + blockSize);
    if (vocalIndices.length - end < Math.floor(blockSize / 2)) {
      end = vocalIndices.length;
    }
    const idxs = vocalIndices.slice(start, end);
    const anchors = idxs.map((ci, k) => {
      const c = cues[ci];
      const sMs = Math.max(0, Math.round(Number(c.startMs) || 0));
      const eMs = Math.max(sMs + 300, Math.round(Number(c.endMs) || sMs + 2000));
      const prevEnd = ci > 0 ? Math.round(Number(cues[ci - 1]?.endMs) || 0) : 0;
      const gapBefore = sMs - prevEnd;
      return {
        startMs: sMs,
        midMs: Math.round(sMs + Math.min(1500, (eMs - sMs) * 0.45)),
        weight: k === 0 || gapBefore >= 600 ? 1.8 : 1.0,
        hasPauseBefore: k === 0 || gapBefore >= 450,
      };
    });
    blocks.push({
      centerCueIdx: idxs[Math.floor(idxs.length / 2)],
      firstCueIdx: idxs[0],
      lastCueIdx: idxs[idxs.length - 1],
      anchors,
    });
    if (end >= vocalIndices.length) break;
  }

  if (blocks.length < 2) {
    return { offsets: new Array(cues.length).fill(0), applied: false, maxDriftMs: 0 };
  }

  const shifts = [];
  for (let sh = -maxLocalShiftMs; sh <= maxLocalShiftMs; sh += stepMs) shifts.push(sh);
  const S = shifts.length;
  const zeroIdx = shifts.indexOf(0);

  const scoreBlock = (block, shiftMs) => {
    let total = 0;
    let totalW = 0;
    let insideSum = 0;
    let insideCnt = 0;
    for (const a of block.anchors) {
      const fStart = Math.round((a.startMs + shiftMs) / hopMs);
      const fMid = Math.round((a.midMs + shiftMs) / hopMs);
      if (fStart < 6 || fMid >= n - 6) continue;
      const before = vNorm[fStart - 5];
      const atStart = vNorm[fStart + 2];
      const inside = vNorm[fMid];
      const rise = Math.max(-0.4, atStart - before);
      const lineScore = a.hasPauseBefore
        ? rise * 1.25 + inside * 0.8 - before * 0.45
        : rise * 0.65 + inside * 1.0;
      total += lineScore * a.weight;
      totalW += a.weight;
      insideSum += inside;
      insideCnt++;
    }
    if (totalW <= 0) return -1.0;
    return total / totalW + (insideCnt > 0 ? (insideSum / insideCnt) * 0.12 : 0);
  };

  // Viterbi DP across blocks: maximize vocal-alignment score - smoothness penalty * |deltaShift|
  const B = blocks.length;
  const dp = Array.from({ length: B }, () => new Float32Array(S));
  const back = Array.from({ length: B }, () => new Int16Array(S));
  const rawBlockScores = Array.from({ length: B }, () => new Float32Array(S));

  let zeroTotalScore = 0;
  for (let b = 0; b < B; b++) {
    for (let si = 0; si < S; si++) {
      const sc = scoreBlock(blocks[b], shifts[si]);
      rawBlockScores[b][si] = sc;
      // Parsimony prior so already-synced sections stay cleanly locked at 0ms
      const prior = -Math.abs(shifts[si]) * 0.00009;
      if (b === 0) {
        dp[b][si] = sc + prior;
        back[b][si] = -1;
      } else {
        let bestVal = -Infinity;
        let bestPrev = zeroIdx >= 0 ? zeroIdx : 0;
        for (let pi = 0; pi < S; pi++) {
          const jump = Math.abs(shifts[si] - shifts[pi]);
          // Hard cap inter-block jump so tempo drift stays smooth and physical
          if (jump > 1100) continue;
          const val = dp[b - 1][pi] + sc + prior - jump * smoothnessPenalty;
          if (val > bestVal) {
            bestVal = val;
            bestPrev = pi;
          }
        }
        dp[b][si] = bestVal;
        back[b][si] = bestPrev;
      }
    }
    if (zeroIdx >= 0) zeroTotalScore += rawBlockScores[b][zeroIdx];
  }

  let bestEndIdx = zeroIdx >= 0 ? zeroIdx : 0;
  let bestEndVal = -Infinity;
  for (let si = 0; si < S; si++) {
    if (dp[B - 1][si] > bestEndVal) {
      bestEndVal = dp[B - 1][si];
      bestEndIdx = si;
    }
  }

  const blockShifts = new Array(B).fill(0);
  let cur = bestEndIdx;
  for (let b = B - 1; b >= 0; b--) {
    blockShifts[b] = shifts[cur];
    cur = back[b][cur];
    if (cur < 0) cur = zeroIdx >= 0 ? zeroIdx : 0;
  }

  let pathRawScore = 0;
  let maxDriftMs = 0;
  for (let b = 0; b < B; b++) {
    const si = shifts.indexOf(blockShifts[b]);
    pathRawScore += si >= 0 ? rawBlockScores[b][si] : 0;
    if (Math.abs(blockShifts[b]) > maxDriftMs) maxDriftMs = Math.abs(blockShifts[b]);
  }

  const avgGain = (pathRawScore - zeroTotalScore) / B;
  if (maxDriftMs < 160 || avgGain < 0.065) {
    return { offsets: new Array(cues.length).fill(0), applied: false, maxDriftMs: 0 };
  }

  // Linearly interpolate smooth per-cue offsets between block centers
  const offsets = new Array(cues.length).fill(0);
  for (let i = 0; i < cues.length; i++) {
    if (i <= blocks[0].centerCueIdx) {
      offsets[i] = blockShifts[0];
    } else if (i >= blocks[B - 1].centerCueIdx) {
      offsets[i] = blockShifts[B - 1];
    } else {
      for (let b = 0; b < B - 1; b++) {
        const c0 = blocks[b].centerCueIdx;
        const c1 = blocks[b + 1].centerCueIdx;
        if (i >= c0 && i <= c1) {
          const frac = c1 > c0 ? (i - c0) / (c1 - c0) : 0;
          offsets[i] = Math.round(blockShifts[b] + frac * (blockShifts[b + 1] - blockShifts[b]));
          break;
        }
      }
    }
  }

  return { offsets, applied: true, maxDriftMs, avgGain: Number(avgGain.toFixed(3)) };
}

/**
 * Applies smooth per-cue local timing offsets while strictly preserving chronological order!
 */
export function applyPiecewiseOffsetsToCues(cues, offsets, maxAudioMs = 0) {
  if (!Array.isArray(cues) || cues.length === 0 || !Array.isArray(offsets)) return cues;
  const clamp = (ms) => {
    const v = Math.max(0, Math.round(ms));
    return maxAudioMs > 0 ? Math.min(maxAudioMs, v) : v;
  };
  const shifted = cues.map((c, i) => {
    const delta = Math.round(Number(offsets[i]) || 0);
    if (delta === 0) return { ...c };
    const startMs = clamp((Number(c.startMs) || 0) + delta);
    const endMs = Math.max(startMs + 220, clamp((Number(c.endMs) || startMs + 2000) + delta));
    const vocalStartMs =
      typeof c.vocalStartMs === 'number'
        ? Math.max(startMs, Math.min(endMs - 100, clamp(c.vocalStartMs + delta)))
        : startMs;
    const vocalEndMs =
      typeof c.vocalEndMs === 'number'
        ? Math.max(vocalStartMs + 120, Math.min(endMs, clamp(c.vocalEndMs + delta)))
        : endMs;
    const words = Array.isArray(c.words)
      ? c.words.map((w) => {
          const ws = clamp((Number(w.startMs) || 0) + delta);
          const we = Math.max(ws + 40, clamp((Number(w.endMs) || ws + 120) + delta));
          return { ...w, startMs: ws, endMs: we };
        })
      : c.words;
    const beats = Array.isArray(c.beats)
      ? c.beats.map((b) => ({ ...b, timeMs: clamp((Number(b.timeMs) || 0) + delta) }))
      : c.beats;
    return { ...c, startMs, endMs, vocalStartMs, vocalEndMs, words, beats };
  });

  // Enforce strict monotonicity & non-overlap
  for (let i = 1; i < shifted.length; i++) {
    const prev = shifted[i - 1];
    const cur = shifted[i];
    if (cur.startMs < prev.startMs + 140) {
      cur.startMs = prev.startMs + 160;
      if (cur.endMs < cur.startMs + 220) cur.endMs = cur.startMs + 240;
    }
    if (prev.endMs > cur.startMs) {
      prev.endMs = Math.max(prev.startMs + 180, cur.startMs);
      if (typeof prev.vocalEndMs === 'number') {
        prev.vocalEndMs = Math.min(prev.vocalEndMs, prev.endMs);
      }
    }
  }
  return shifted;
}

/**
 * Refines `cue.words` using the real 20ms audio vocal envelope:
 *  1) Trims dead breath/silence tails stretched onto a word's `endMs` by ASR models
 *     (e.g. `recognize,@49.280-50.800` when the singer stopped at 49.950 before breathing).
 *  2) Detects synthetic uniform char-proportional runs emitted by ASR on hard vocal sections
 *     (>=5 consecutive words with identical ms/char variance < 9%) and re-warps their internal
 *     word boundaries onto the real 20ms vocal & syllable-onset activity curve!
 */
export function refineWordsWithAudioEnvelope(cues, env) {
  if (!Array.isArray(cues) || cues.length === 0 || !env?.vocal || env.nFrames < 50) return cues;
  const hopMs = env.hopMs || HOP_MS;
  const vRange = Math.max(1e-4, (env.globalP85 || 0.05) - (env.globalP15 || 0));
  const quietThresh = env.globalP15 + 0.18 * vRange;

  return cues.map((cue) => {
    if (!Array.isArray(cue?.words) || cue.words.length === 0) return cue;
    const words = cue.words.map((w) => ({ ...w }));

    // 1) Detect synthetic char-proportional linear run inside this cue
    if (words.length >= 5) {
      const mpcList = [];
      let contiguous = true;
      for (let i = 0; i < words.length; i++) {
        const chars = Math.max(1, String(words[i].text || '').replace(/[\p{P}\p{S}\s]/gu, '').length);
        const dur = Math.max(1, words[i].endMs - words[i].startMs);
        mpcList.push(dur / chars);
        if (i > 0 && Math.abs(words[i].startMs - words[i - 1].endMs) > 25) contiguous = false;
      }
      const mean = mpcList.reduce((a, b) => a + b, 0) / mpcList.length;
      const maxRelDev = mpcList.reduce((m, v) => Math.max(m, Math.abs(v - mean) / Math.max(1, mean)), 0);
      if (contiguous && maxRelDev < 0.09) {
        const spanStart = words[0].startMs;
        const spanEnd = words[words.length - 1].endMs;
        const f0 = Math.max(0, Math.floor(spanStart / hopMs));
        const f1 = Math.min(env.nFrames - 1, Math.ceil(spanEnd / hopMs));
        const len = f1 - f0 + 1;
        if (len >= 10) {
          let maxFl = 1e-4;
          for (let j = 0; j < len; j++) if (env.flux[f0 + j] > maxFl) maxFl = env.flux[f0 + j];
          const cum = new Float32Array(len);
          let acc = 0;
          for (let j = 0; j < len; j++) {
            const nv = Math.max(0, Math.min(1, (env.vocal[f0 + j] - env.globalP15) / vRange));
            const nf = Math.max(0, Math.min(1, env.flux[f0 + j] / maxFl));
            const rate = nv < 0.16 ? 0.16 : 0.45 + 0.55 * nv + 1.15 * nf;
            acc += rate;
            cum[j] = acc;
          }
          const total = acc || 1;
          const syllWeights = words.map((w) => {
            const syl = estimateCueSyllables(w.text);
            const pause = /[,،;؛:.!?؟…—–]+$/.test(w.text) ? 0.55 : 0;
            return { ww: 0.7 + syl * 2.0, pw: pause };
          });
          const sumW = syllWeights.reduce((s, x) => s + x.ww + x.pw, 0) || 1;
          const timeAtProg = (p) => {
            const target = p * total;
            for (let j = 0; j < len; j++) {
              if (cum[j] >= target) return spanStart + j * hopMs;
            }
            return spanEnd;
          };
          let cw = 0;
          for (let i = 0; i < words.length; i++) {
            const p0 = cw / sumW;
            const p1 = (cw + syllWeights[i].ww) / sumW;
            cw += syllWeights[i].ww + syllWeights[i].pw;
            words[i].startMs = Math.round(timeAtProg(p0));
            words[i].endMs = Math.max(words[i].startMs + 50, Math.round(timeAtProg(p1)));
          }
        }
      }
    }

    // 2) Trim dead trailing breath silence on stretched individual words (> 900ms)
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const dur = w.endMs - w.startMs;
      if (dur < 900) continue;
      const f0 = Math.max(0, Math.floor(w.startMs / hopMs));
      const f1 = Math.min(env.nFrames - 1, Math.ceil(w.endMs / hopMs));
      if (f1 - f0 < 20) continue;
      const minKeepFrame = f0 + Math.max(10, Math.floor((f1 - f0) * 0.3));
      let lastActive = f1;
      while (lastActive > minKeepFrame && env.vocal[lastActive] < quietThresh) {
        lastActive--;
      }
      const trimmedFrames = f1 - lastActive;
      if (trimmedFrames >= 12) {
        w.endMs = Math.max(w.startMs + 220, Math.min(w.endMs, (lastActive + 4) * hopMs));
      }
    }

    const lineStart = words[0].startMs;
    const vocalEnd = Math.max(lineStart + 250, words[words.length - 1].endMs);
    return {
      ...cue,
      vocalStartMs: lineStart,
      vocalEndMs: Math.min(cue.endMs, vocalEnd),
      words,
    };
  });
}

/**
 * Refines cue timing with real-audio vocal cadence `beats` (only on cues lacking verified
 * per-word timestamps, unless `overwriteExistingBeats: true`).
 * Supports BOTH global offset calibration (`autoCalibrateOffset`) AND piecewise variable-tempo
 * drift locking (`piecewiseTempoLock`) so songs whose speed/tempo changes stay locked from start to finish!
 */
export async function refineCuesWithAudioCadence(
  cues,
  audioPath,
  {
    overwriteExistingBeats = false,
    autoCalibrateOffset = false,
    piecewiseTempoLock = false,
    maxOffsetShiftMs = 4500,
    env: precomputedEnv = null,
  } = {}
) {
  if (!Array.isArray(cues) || cues.length === 0) {
    return { cues, refinedCount: 0, offsetAppliedMs: 0, offsetConfidence: 0, piecewiseApplied: false };
  }
  const env = precomputedEnv || (await extractAudioVocalEnvelope(audioPath));
  if (!env) {
    return { cues, refinedCount: 0, offsetAppliedMs: 0, offsetConfidence: 0, piecewiseApplied: false };
  }

  // Ensure cues are sorted chronologically before vocal-offset & piecewise analysis
  // (fixes legacy out-of-order chunked transcripts like Bring Me To Life!)
  let workingCues = [...cues]
    .sort((a, b) => (Number(a?.startMs) || 0) - (Number(b?.startMs) || 0))
    .map((c, idx) => ({ ...c, id: idx }));
  let offsetAppliedMs = 0;
  let offsetConfidence = 0;
  let piecewiseApplied = false;

  if (autoCalibrateOffset) {
    const cal = estimateGlobalVocalOffsetMs(workingCues, env, { maxShiftMs: maxOffsetShiftMs });
    offsetConfidence = cal.confidence;
    if (cal.applied && cal.offsetMs !== 0) {
      workingCues = applyGlobalOffsetToCues(workingCues, cal.offsetMs, env.durationMs);
      offsetAppliedMs = cal.offsetMs;
    }
  }

  if (piecewiseTempoLock) {
    const pw = estimatePiecewiseVocalOffsets(workingCues, env);
    if (pw.applied) {
      workingCues = applyPiecewiseOffsetsToCues(workingCues, pw.offsets, env.durationMs);
      piecewiseApplied = true;
    }
  }

  // Refine any per-word arrays against the real vocal envelope (trims breath silence + warps linear ASR runs)
  workingCues = refineWordsWithAudioEnvelope(workingCues, env);

  // Estimate per-cue local syllable pace using a ±4 sliding window so variable-tempo songs
  // (fast rap verses + slow dramatic choruses) adapt accurately per section!
  const cueMps = workingCues.map((c, i) => {
    if (!c || NON_VOCAL_RE.test(String(c.text || '').trim())) return null;
    const nextStart = i + 1 < workingCues.length ? workingCues[i + 1]?.startMs : null;
    const effEnd =
      typeof nextStart === 'number' && nextStart > c.startMs + 160
        ? Math.min(c.endMs, nextStart)
        : c.endMs;
    const dur = effEnd - c.startMs;
    if (dur < 280 || dur > 14000) return null;
    const sylls = estimateCueSyllables(c.text);
    const mps = dur / Math.max(1, sylls);
    return mps >= 65 && mps <= 950 ? mps : null;
  });
  const globalSamples = cueMps.filter((v) => v !== null).sort((a, b) => a - b);
  const globalMsPerSyll =
    globalSamples.length >= 3
      ? Math.max(95, Math.min(460, globalSamples[Math.floor(globalSamples.length * 0.5)]))
      : 215;

  const localMsPerSyllAt = (idx) => {
    const local = [];
    for (let k = Math.max(0, idx - 4); k <= Math.min(workingCues.length - 1, idx + 4); k++) {
      if (cueMps[k] !== null) local.push(cueMps[k]);
    }
    if (local.length < 2) return cueMps[idx] ?? globalMsPerSyll;
    local.sort((a, b) => a - b);
    const med = local[Math.floor(local.length * 0.5)];
    const own = cueMps[idx];
    const blended = own !== null ? med * 0.55 + own * 0.45 : med;
    return Math.max(85, Math.min(620, blended));
  };

  let refinedCount = 0;
  const out = workingCues.map((cue, i) => {
    const startMs = Math.max(0, Math.round(Number(cue.startMs) || 0));
    const rawEndMs = Math.max(startMs + 250, Math.round(Number(cue.endMs) || startMs + 2000));
    const nextStart = i + 1 < workingCues.length ? workingCues[i + 1]?.startMs : null;
    const effEndMs =
      typeof nextStart === 'number' && nextStart > startMs + 160
        ? Math.min(rawEndMs, Math.round(nextStart))
        : rawEndMs;

    const hasWords = Array.isArray(cue.words) && cue.words.length > 0;
    const hasBeats = Array.isArray(cue.beats) && cue.beats.length >= 2;
    if (hasWords || (hasBeats && !overwriteExistingBeats) || NON_VOCAL_RE.test(String(cue.text || '').trim())) {
      return effEndMs !== cue.endMs ? { ...cue, endMs: effEndMs } : cue;
    }

    const dur = effEndMs - startMs;
    if (dur < 650 || dur > 75000) {
      return effEndMs !== cue.endMs ? { ...cue, endMs: effEndMs } : cue;
    }

    const f0 = Math.max(0, Math.floor(startMs / env.hopMs));
    const f1 = Math.min(env.nFrames - 1, Math.ceil(effEndMs / env.hopMs));
    const len = f1 - f0 + 1;
    if (len < 10) return cue;

    // 220ms triangular moving average smooths percussion transients while preserving vocal phrases
    const vSmooth = new Float32Array(len);
    const flSmooth = new Float32Array(len);
    const halfWin = 5;
    for (let j = 0; j < len; j++) {
      let sv = 0;
      let sfl = 0;
      let sw = 0;
      for (let d = -halfWin; d <= halfWin; d++) {
        const idx = f0 + j + d;
        if (idx >= f0 && idx <= f1) {
          const w = halfWin + 1 - Math.abs(d);
          sv += env.vocal[idx] * w;
          sfl += env.flux[idx] * w;
          sw += w;
        }
      }
      vSmooth[j] = sv / (sw || 1);
      flSmooth[j] = sfl / (sw || 1);
    }

    const vSorted = Array.from(vSmooth).sort((a, b) => a - b);
    const flSorted = Array.from(flSmooth).sort((a, b) => a - b);
    const vLo = Math.min(vSorted[Math.floor(len * 0.12)] || 0, env.globalP15 * 1.35 + 1e-4);
    const vHi = Math.max(vLo + 1e-4, vSorted[Math.floor(len * 0.90)] || env.globalP85);
    const flHi = Math.max(1e-4, flSorted[Math.floor(len * 0.90)] || 0.01);
    const contrast = (vHi - vLo) / Math.max(1e-4, vHi);

    const sylls = estimateCueSyllables(cue.text);
    const msPerSyll = localMsPerSyllAt(i);
    const minVocalFrames = Math.min(
      len - 1,
      Math.max(10, Math.round((sylls * msPerSyll * 0.52) / env.hopMs))
    );

    let activeStart = 0;
    let activeEnd = len - 1;

    if (contrast >= 0.20) {
      const tailThresh = vLo + 0.24 * (vHi - vLo);
      let endIdx = len - 1;
      while (endIdx > minVocalFrames && vSmooth[endIdx] < tailThresh) endIdx--;
      if (len - 1 - endIdx >= 10) activeEnd = Math.min(len - 1, endIdx + 6);
    }
    if (contrast >= 0.22) {
      const headThresh = vLo + 0.19 * (vHi - vLo);
      const maxHeadSkip = Math.min(Math.floor(len * 0.36), Math.max(0, activeEnd - minVocalFrames));
      let startIdx = 0;
      while (startIdx < maxHeadSkip && vSmooth[startIdx] < headThresh) startIdx++;
      if (startIdx >= 8) activeStart = Math.max(0, startIdx - 3);
    }

    // Soft locally-adapted syllable-rate ceiling
    const capMsPerSyll = sylls <= 4 ? Math.max(msPerSyll, 420) : msPerSyll;
    const maxNaturalFrames = Math.round((sylls * capMsPerSyll * 1.75 + 500) / env.hopMs);
    if (activeEnd - activeStart > maxNaturalFrames && contrast >= 0.18) {
      const softTailThresh = vLo + 0.34 * (vHi - vLo);
      let endIdx = activeEnd;
      const minCap = Math.min(activeEnd, activeStart + maxNaturalFrames);
      while (endIdx > minCap && vSmooth[endIdx] < softTailThresh) endIdx--;
      if (activeEnd - endIdx >= 10) activeEnd = Math.min(activeEnd, endIdx + 5);
    }

    const activeLen = Math.max(4, activeEnd - activeStart + 1);
    const warpStrength = Math.max(0.24, Math.min(1.0, (contrast - 0.10) / 0.42));

    const mod = new Float32Array(activeLen);
    let modMax = 1e-4;
    for (let j = 0; j < activeLen; j++) {
      const fi = activeStart + j;
      const prev = fi > activeStart ? vSmooth[fi - 1] : vSmooth[fi];
      const prev2 = fi > activeStart + 2 ? vSmooth[fi - 3] : prev;
      const rise = Math.max(0, vSmooth[fi] - Math.min(prev, prev2));
      mod[j] = rise;
      if (rise > modMax) modMax = rise;
    }

    const cum = new Float32Array(activeLen);
    let acc = 0;
    for (let j = 0; j < activeLen; j++) {
      const fi = activeStart + j;
      const nv = Math.max(0, Math.min(1, (vSmooth[fi] - vLo) / (vHi - vLo)));
      const nf = Math.max(0, Math.min(1, flSmooth[fi] / flHi));
      const nm = Math.max(0, Math.min(1, mod[j] / modMax));
      const onset = Math.max(nf, nm * 0.85);

      let targetRate;
      if (nv < 0.16) {
        targetRate = 0.14 + nv * 0.8;
      } else if (nv >= 0.48 && onset < 0.18) {
        targetRate = 0.56 + onset * 1.4;
      } else {
        targetRate = 0.52 + 0.58 * nv + 1.25 * onset;
      }
      const rate = Math.max(0.12, Math.min(2.35, 1 + (targetRate - 1) * warpStrength));
      acc += rate;
      cum[j] = acc;
    }

    const total = acc || 1;
    const vocalStartMs = Math.min(effEndMs - 120, startMs + activeStart * env.hopMs);
    const vocalEndMs = Math.max(vocalStartMs + 140, Math.min(effEndMs, startMs + activeEnd * env.hopMs));
    const targetPoints = Math.min(24, Math.max(8, Math.round(activeLen / 10)));
    const beats = [{ timeMs: vocalStartMs, progress: 0 }];
    for (let s = 1; s <= targetPoints; s++) {
      const idx = Math.min(activeLen - 1, Math.round((s * (activeLen - 1)) / targetPoints));
      const t = Math.min(vocalEndMs, startMs + (activeStart + idx) * env.hopMs);
      const p = s === targetPoints ? 1 : Number((cum[idx] / total).toFixed(4));
      const prev = beats[beats.length - 1];
      if (t > prev.timeMs && p > prev.progress + 0.002) {
        beats.push({ timeMs: t, progress: p });
      }
    }
    if (beats.length < 2) {
      beats.push({ timeMs: vocalEndMs, progress: 1 });
    } else {
      beats[beats.length - 1].progress = 1;
      beats[beats.length - 1].timeMs = vocalEndMs;
    }

    refinedCount++;
    return {
      ...cue,
      endMs: effEndMs,
      vocalStartMs,
      vocalEndMs,
      beats,
      beatsOrigin: 'audio-cadence',
    };
  });

  return { cues: out, refinedCount, offsetAppliedMs, offsetConfidence, piecewiseApplied };
}

/**
 * Attaches acoustic note-onset beat curves (`beats`) to `noteCues` using the real 20ms
 * audio flux envelope so musical staff playhead & active notehead step on real musical
 * attacks even when tempo speeds up or slows down!
 */
export function alignNoteCuesWithAudioOnsets(noteCues, env) {
  if (!Array.isArray(noteCues) || noteCues.length === 0 || !env?.flux || env.nFrames < 50) {
    return noteCues;
  }
  const hopMs = env.hopMs || HOP_MS;
  const vSpan = Math.max(1e-4, (env.globalP85 || 0.05) - (env.globalP15 || 0));

  return noteCues.map((nc) => {
    if (!nc || !Array.isArray(nc.notes) || nc.notes.length < 2) return nc;
    const startMs = Math.max(0, Math.round(Number(nc.startMs) || 0));
    const endMs = Math.max(startMs + 300, Math.round(Number(nc.endMs) || startMs + 2500));
    const f0 = Math.max(0, Math.floor(startMs / hopMs));
    const f1 = Math.min(env.nFrames - 1, Math.ceil(endMs / hopMs));
    const len = f1 - f0 + 1;
    if (len < 8) return nc;

    let maxFl = 1e-4;
    for (let j = 0; j < len; j++) if (env.flux[f0 + j] > maxFl) maxFl = env.flux[f0 + j];
    const cum = new Float32Array(len);
    let acc = 0;
    for (let j = 0; j < len; j++) {
      const nv = Math.max(0, Math.min(1, (env.vocal[f0 + j] - env.globalP15) / vSpan));
      const nf = Math.max(0, Math.min(1, env.flux[f0 + j] / maxFl));
      const rate = Math.max(0.28, Math.min(2.1, 0.48 + 0.42 * nv + 1.15 * nf));
      acc += rate;
      cum[j] = acc;
    }
    const total = acc || 1;
    const steps = Math.min(16, Math.max(nc.notes.length + 1, 6));
    const beats = [{ timeMs: startMs, progress: 0 }];
    for (let s = 1; s <= steps; s++) {
      const idx = Math.min(len - 1, Math.round((s * (len - 1)) / steps));
      const t = Math.min(endMs, startMs + idx * hopMs);
      const p = s === steps ? 1 : Number((cum[idx] / total).toFixed(4));
      if (t > beats[beats.length - 1].timeMs && p > beats[beats.length - 1].progress + 0.002) {
        beats.push({ timeMs: t, progress: p });
      }
    }
    if (beats.length < 2) return nc;
    beats[beats.length - 1].progress = 1;
    beats[beats.length - 1].timeMs = endMs;
    return { ...nc, beats };
  });
}

/**
 * Evaluates YouTube/caption quality against both text structure and optional audio vocal envelope.
 * Classifies captions as `'good'`, `'partial'` (some verses skipped -> fill missed vocal gaps!),
 * or `'poor'` (mostly `[Music]`, severely sparse, hallucinated loop, or <40% vocal coverage -> reject!).
 */
export function evaluateCaptionQuality(cues, env = null, durationSec = 0) {
  if (!Array.isArray(cues) || cues.length === 0) {
    return { quality: 'poor', reason: 'empty', realCount: 0, vocalCoverage: 0, missedGaps: [] };
  }
  const real = cues.filter((c) => {
    const t = String(c?.text || '').trim();
    if (!t || NON_VOCAL_RE.test(t)) return false;
    return /[\p{L}\p{N}]/u.test(t);
  });
  if (real.length === 0) {
    return { quality: 'poor', reason: 'non-vocal-only', realCount: 0, vocalCoverage: 0, missedGaps: [] };
  }
  // Reject captions where more than half of lines are [Music] / [Applause] tags
  if (cues.length >= 4 && real.length / cues.length < 0.45) {
    return { quality: 'poor', reason: 'mostly-music-tags', realCount: real.length, vocalCoverage: 0, missedGaps: [] };
  }
  if (durationSec >= 55 && real.length < 4) {
    return { quality: 'poor', reason: 'too-few-lines', realCount: real.length, vocalCoverage: 0, missedGaps: [] };
  }

  // Detect broken ASR phrase-loop hallucinations (same exact phrase repeated >65% of cues when >=8 lines)
  if (real.length >= 8) {
    const freq = new Map();
    let maxFreq = 0;
    for (const c of real) {
      const k = String(c.text || '').toLowerCase().replace(/\s+/g, ' ').trim();
      const cnt = (freq.get(k) || 0) + 1;
      freq.set(k, cnt);
      if (cnt > maxFreq) maxFreq = cnt;
    }
    if (maxFreq / real.length > 0.65) {
      return { quality: 'poor', reason: 'hallucinated-loop', realCount: real.length, vocalCoverage: 0, missedGaps: [] };
    }
  }

  const effDurSec = Math.max(durationSec || 0, env?.durationMs ? env.durationMs / 1000 : 0);
  if (effDurSec >= 90) {
    const firstStart = Number(real[0].startMs) || 0;
    const lastEnd = Number(real[real.length - 1].endMs) || firstStart;
    const coveredSpanSec = Math.max(0, (lastEnd - firstStart) / 1000);
    if (coveredSpanSec < effDurSec * 0.28 && real.length < 12) {
      return { quality: 'poor', reason: 'sparse-span', realCount: real.length, vocalCoverage: 0.2, missedGaps: [] };
    }
  }

  // When audio vocal envelope is available, measure true vocal coverage & find skipped verses!
  if (env && env.vocal && env.nFrames >= 50) {
    const missedGaps = detectMissedVocalGaps(real, env, effDurSec, {
      minGapMs: 7500,
      minVocalSec: 1.8,
      maxGaps: 6,
    });
    const missedVocalSec = missedGaps.reduce((s, g) => s + (g.vocalSec || 0), 0);
    const coveredSec = real.reduce(
      (s, c) => s + Math.max(0.3, ((Number(c.endMs) || Number(c.startMs) + 2000) - Number(c.startMs)) / 1000),
      0
    );
    const totalEstVocalSec = Math.max(1, coveredSec + missedVocalSec);
    const vocalCoverage = Number((coveredSec / totalEstVocalSec).toFixed(3));
    if (vocalCoverage < 0.42 || (missedGaps.length >= 3 && vocalCoverage < 0.55)) {
      return { quality: 'poor', reason: 'low-vocal-coverage', realCount: real.length, vocalCoverage, missedGaps };
    }
    if (missedGaps.length > 0 && (vocalCoverage < 0.80 || missedVocalSec >= 6)) {
      return { quality: 'partial', reason: 'missed-vocal-gaps', realCount: real.length, vocalCoverage, missedGaps };
    }
    return { quality: 'good', reason: 'verified-audio-coverage', realCount: real.length, vocalCoverage, missedGaps: [] };
  }

  return { quality: 'good', reason: 'structure-ok', realCount: real.length, vocalCoverage: 1, missedGaps: [] };
}

/**
 * Checks whether a caption/lyric cue list is empty, pure `[Music]`/`[Applause]` noise,
 * or severely sparse relative to the song's duration (common with YouTube auto-ASR on music).
 */
export function isSparseOrNonVocalCaptions(cues, durationSec = 0, env = null) {
  const report = evaluateCaptionQuality(cues, env, durationSec);
  return report.quality === 'poor';
}

/**
 * Scans an extracted 20ms vocal prominence envelope against transcribed `cues` to locate
 * uncovered time windows (>= `minGapMs`) where real singing vocals are present in the audio
 * (big skips where lyrics are heard in the song but were missed by transcription!).
 *
 * Returns sorted `[{ startMs, endMs, vocalSec, activeFrac }]` windows ready for targeted
 * segment recovery transcription.
 */
export function detectMissedVocalGaps(
  cues,
  env,
  durationSec = 0,
  {
    minGapMs = 7500,
    minVocalSec = 1.8,
    padMs = 1500,
    maxWindowMs = 60000,
    maxGaps = 6,
  } = {}
) {
  if (!env || !env.vocal || env.nFrames < 50) return [];

  const totalMs = Math.max(
    env.durationMs || 0,
    durationSec > 0 ? Math.round(durationSec * 1000) : 0
  );
  if (totalMs < minGapMs) return [];

  const realCues = (Array.isArray(cues) ? cues : [])
    .filter((c) => c && Number.isFinite(Number(c.startMs)) && !NON_VOCAL_RE.test(String(c.text || '').trim()))
    .map((c) => ({
      startMs: Math.max(0, Math.round(Number(c.startMs))),
      endMs: Math.max(Math.round(Number(c.startMs)) + 300, Math.round(Number(c.endMs) || Number(c.startMs) + 2000)),
    }))
    .sort((a, b) => a.startMs - b.startMs);

  // Merge overlapping/adjacent covered intervals (treat <= 1.2s between lines as covered)
  const covered = [];
  for (const c of realCues) {
    const prev = covered[covered.length - 1];
    if (prev && c.startMs <= prev.endMs + 1200) {
      prev.endMs = Math.max(prev.endMs, c.endMs);
    } else {
      covered.push({ startMs: c.startMs, endMs: c.endMs });
    }
  }

  // Calibrate vocal threshold from existing sung cues when available, blended with global floor
  const sungSamples = [];
  for (const seg of covered) {
    const f0 = Math.max(0, Math.floor(seg.startMs / env.hopMs));
    const f1 = Math.min(env.nFrames - 1, Math.ceil(seg.endMs / env.hopMs));
    for (let f = f0; f <= f1; f += 2) sungSamples.push(env.vocal[f]);
  }
  let vocalThresh = Math.max(
    env.globalP15 + 0.34 * Math.max(1e-4, env.globalP85 - env.globalP15),
    env.globalP50 * 0.92
  );
  if (sungSamples.length >= 40) {
    sungSamples.sort((a, b) => a - b);
    const cueP35 = sungSamples[Math.floor(sungSamples.length * 0.35)] || 0;
    const cueP65 = sungSamples[Math.floor(sungSamples.length * 0.65)] || 0;
    if (cueP65 > env.globalP15 * 1.4) {
      vocalThresh = Math.max(env.globalP15 * 1.35, Math.min(vocalThresh, cueP35 * 0.92));
    }
  }
  vocalThresh = Math.max(0.008, vocalThresh);

  // Build candidate uncovered intervals across [0, totalMs]
  const rawGaps = [];
  let cursor = 0;
  for (const seg of covered) {
    if (seg.startMs - cursor >= minGapMs) {
      rawGaps.push({ startMs: cursor, endMs: seg.startMs });
    }
    cursor = Math.max(cursor, seg.endMs);
  }
  if (totalMs - cursor >= minGapMs) {
    rawGaps.push({ startMs: cursor, endMs: totalMs });
  }

  const missed = [];
  for (const gap of rawGaps) {
    const f0 = Math.max(0, Math.floor(gap.startMs / env.hopMs));
    const f1 = Math.min(env.nFrames - 1, Math.ceil(gap.endMs / env.hopMs));
    const len = f1 - f0 + 1;
    if (len < 30) continue;

    // 180ms moving average to ignore isolated drum hits / snare transients
    let activeFrames = 0;
    let firstActive = -1;
    let lastActive = -1;
    const half = 4;
    for (let f = f0; f <= f1; f++) {
      let sum = 0;
      let cnt = 0;
      for (let d = -half; d <= half; d++) {
        const k = f + d;
        if (k >= f0 && k <= f1) {
          sum += env.vocal[k];
          cnt++;
        }
      }
      if (sum / (cnt || 1) >= vocalThresh) {
        activeFrames++;
        if (firstActive === -1) firstActive = f;
        lastActive = f;
      }
    }

    const vocalSec = (activeFrames * env.hopMs) / 1000;
    const activeFrac = activeFrames / len;
    if (vocalSec < minVocalSec || (activeFrac < 0.16 && vocalSec < 3.6)) continue;

    const spanStart = Math.max(gap.startMs, Math.max(0, firstActive * env.hopMs - padMs));
    const spanEnd = Math.min(gap.endMs, Math.min(totalMs, lastActive * env.hopMs + padMs));
    if (spanEnd - spanStart < 4000) continue;

    // Split huge uncovered vocal spans (> maxWindowMs) into clean overlapping chunks
    if (spanEnd - spanStart > maxWindowMs) {
      const step = maxWindowMs - 4000;
      for (let s = spanStart; s < spanEnd; s += step) {
        const e = Math.min(spanEnd, s + maxWindowMs);
        missed.push({
          startMs: s,
          endMs: e,
          vocalSec: Number(vocalSec.toFixed(1)),
          activeFrac: Number(activeFrac.toFixed(2)),
        });
        if (e >= spanEnd) break;
      }
    } else {
      missed.push({
        startMs: spanStart,
        endMs: spanEnd,
        vocalSec: Number(vocalSec.toFixed(1)),
        activeFrac: Number(activeFrac.toFixed(2)),
      });
    }
  }

  // Prioritize the largest vocal gaps if more than maxGaps
  if (missed.length > maxGaps) {
    missed.sort((a, b) => b.vocalSec - a.vocalSec);
    return missed.slice(0, maxGaps).sort((a, b) => a.startMs - b.startMs);
  }
  return missed.sort((a, b) => a.startMs - b.startMs);
}
