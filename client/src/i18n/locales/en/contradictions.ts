export default {
  title: 'Consistency Check',
  description:
    'L5 contradiction detection: prescreens close fact pairs in the same bank, keeps the pairs that an LLM judges contradictory, and waits for a decision. A decision only writes to the belief ledger; no memory is deleted or modified.',
  status: {
    all: 'All statuses',
    pending: 'Pending',
    keep_a: 'Keep A',
    keep_b: 'Keep B',
    dismissed: 'Not a contradiction',
  },
  statusFilterAria: 'Filter by status',
  total: '{{count}} pairs',
  scan: 'Start scan',
  scanning: 'Scanning…',
  loadFailed: 'Failed to load contradiction pairs, please try again later',
  emptyTitle: 'No contradictions',
  emptyHint:
    'No contradictory memories found in this bank yet, click "Start scan" to scan again',
  columns: {
    pair: 'A / B statements',
    reason: 'LLM rationale',
    resolvedAt: 'Decided at',
  },
  resolved: 'Decided',
  network: {
    world_facts: 'Objective facts',
    experiences: 'Personal experience',
    observations: 'Observations',
  },
  scanSuccess:
    'Scan complete: {{pool}} candidate pairs, {{prescreened}} judged, {{found}} new contradictions',
  scanSuccessSkipped:
    'Scan complete (too few candidates or all already stored, LLM skipped): {{pool}} candidate pairs, {{prescreened}} judged, {{found}} new contradictions',
  scanSuccessTimeout:
    'Scan complete (truncated by timeout): {{pool}} candidate pairs, {{prescreened}} judged, {{found}} new contradictions',
  scanSuccessSkippedTimeout:
    'Scan complete (too few candidates or all already stored, LLM skipped; truncated by timeout): {{pool}} candidate pairs, {{prescreened}} judged, {{found}} new contradictions',
  scanFailed: 'Failed to start the contradiction scan, please try again later',
  resolveSuccess: 'Decision saved: {{status}}',
  resolveFailed: 'Decision failed, please try again later',
  viewBelief: 'View belief ledger',
  dialog: {
    title: 'Confirm decision',
    description:
      'A decision only writes to the belief ledger; no memory is deleted or modified. The superseded side will be marked as superseded in recall.',
    replaced: 'Will be superseded ({{side}})',
    confirm: 'Confirm decision',
  },
};
