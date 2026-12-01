// Decides how far the projection checkpoint may safely advance.
//
// Event sequence numbers are allocated BEFORE the event is inserted, so seq 5 can become
// visible after seq 6. The checkpoint must therefore only move through CONTIGUOUS numbers.
// A missing number is "pending" (a writer is still in flight) until it has been missing
// for timeoutMs, after which it is treated as lost (e.g. the insert failed after allocation).
//
//   lastSeq   current checkpoint
//   seqs      sequence numbers that were read AND projected successfully
//   gap       { seq, since } from the previous pass, or null
//   returns   { watermark, gap, skipped: [[from, to], ...] }
function advanceWatermark({ lastSeq, seqs, gap, now, timeoutMs }) {
  const sorted = [...seqs].sort((a, b) => a - b);
  let watermark = lastSeq;
  let nextGap = null;
  const skipped = [];

  for (const seq of sorted) {
    if (seq <= watermark) continue;
    if (seq === watermark + 1) { watermark = seq; continue; }
    const missing = watermark + 1;
    const since = gap && gap.seq === missing ? gap.since : now;
    if (now - since >= timeoutMs) {
      skipped.push([missing, seq - 1]);
      watermark = seq;
      continue;
    }
    nextGap = { seq: missing, since };
    break;
  }
  return { watermark, gap: nextGap, skipped };
}

module.exports = { advanceWatermark };
