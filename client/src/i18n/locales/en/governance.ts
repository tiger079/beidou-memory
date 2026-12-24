export default {
  title: 'Governance',
  description:
    'Consolidation, consistency scan, contradiction rulings, and entity merge for {{bank}}; switch the memory bank at the top to handle another bank.',
  currentBank: 'Current bank',
  retry: 'Retry',
  overviewLoadFailed: 'Failed to load the global overview.',
  summary: {
    pendingContradictions: 'Pending contradictions',
    pendingContradictionsHint: 'pending contradiction pairs',
    invalidated: 'Invalidated memories',
    invalidatedHint: 'Archived items not restored',
    degradedOrFailed: 'Degraded or failed writes',
    degradedOrFailedHint: 'degraded {{degraded}} · failed {{failed}}',
    degradedOrFailedFallback: 'Write audit exceptions',
    skillCandidates: 'Skill card candidates',
    skillCandidatesHint: 'Pending candidates awaiting review',
  },
  noBank: {
    title: 'No memory banks yet — nothing to govern',
    description:
      'Consolidation, consistency scan, contradiction rulings, and entity merge run per bank: connect your first agent to create a bank automatically, then the four governance tabs become available.',
  },
  tabs: {
    consolidation: 'Consolidation',
    scan: 'Consistency scan',
    resolve: 'Contradiction rulings',
    merge: 'Entity merge',
  },
  contradictionStatus: {
    pending: 'Pending',
    keep_a: 'Keep A',
    keep_b: 'Keep B',
    dismissed: 'Not a contradiction',
  },
  consolidation: {
    invalidatedCount: 'Invalidated memories {{total}}',
    openInBank: 'Open in-bank consolidation',
    run: 'Run consolidation',
    running: 'Consolidating…',
    success:
      'Consolidation complete: {{candidates}} candidates, {{merged}} merged, {{invalidated}} invalidated.',
    failed: 'Consolidation run failed. Please try again.',
    runsLoadFailed: 'Failed to load consolidation runs.',
    empty:
      'No consolidation runs in this bank yet. After the first run, candidate, merged, and invalidated counts will appear here.',
    runRow: 'Candidates {{candidates}} · Merged {{merged}} · Invalidated {{invalidated}}',
  },
  scan: {
    description:
      'Prescreens facts within a 90-day window for similarity, then lets the model judge whether they conflict. A scan only adds candidates; it never deletes or rewrites memories.',
    viewAll: 'View all',
    run: 'Run scan now',
    running: 'Scanning…',
    skipped:
      'Scan skipped: candidate pool is too small; accumulate more facts before running.',
    success:
      'Scan complete: {{prescreened}} pairs prescreened, {{judged}} judged, {{found}} contradictions found.',
    failed: 'Scan failed. Please try again.',
    pairsLoadFailed: 'Failed to load contradiction pairs.',
    summary:
      '{{total}} pairs recorded for this bank; pending ones are under the "Contradiction rulings" tab.',
  },
  resolve: {
    success:
      'Ruling saved: the kept side is written to the belief ledger, and the other side is marked superseded.',
    failed: 'Ruling failed. Please try again.',
    pendingLoadFailed: 'Failed to load pending contradictions.',
    empty:
      'No pending contradiction pairs. Run a consistency scan first from the "Consistency scan" tab.',
    reason: 'Model reason: {{reason}}',
    keepA: 'Keep A',
    keepB: 'Keep B',
    dismiss: 'Not a contradiction',
    viewCompare: 'View comparison',
  },
  merge: {
    description:
      'Writes only do exact matching; variant clusters must be reviewed manually before merging. Merging rewrites relation endpoints and memory entity tags.',
    openWorkbench: 'Open entity merge workbench',
    previewLoadFailed: 'Failed to load entity merge candidates.',
    empty: 'No merge clusters pending.',
    clusterRow: '{{variants}} variants · {{rows}} rows',
  },
};
