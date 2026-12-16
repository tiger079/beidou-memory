export default {
  title: 'Consolidation',
  description:
    'Scans world facts for semantic duplicates and stale entries, then archives them after AI triage',
  noBank: 'Select a memory bank at the top first',
  tabs: {
    consolidation: 'Consolidation',
    belief: 'Belief Ledger',
  },
  trigger: {
    title: 'Run triage',
    description:
      'Takes the oldest world facts in the current bank as candidates and asks AI to judge duplicates and stale entries. Archived entries are removed from the network table and can be reviewed at any time. One run takes about 30-90 seconds.',
    limitLabel: 'Candidate limit',
    limitPlaceholder: '40 items',
    startAria: 'Start consolidation triage',
    start: 'Start triage',
    running: 'Triaging…',
    lastRun: 'Last run:',
    candidates: 'Candidates',
    merged: 'Duplicates archived',
    invalidated: 'Stale archived',
  },
  limits: {
    opt20: '20 items',
    opt40: '40 items (recommended)',
    opt60: '60 items',
    opt100: '100 items',
  },
  runs: {
    title: 'Run history',
    empty: 'No runs yet, start a triage first',
  },
  archives: {
    title: 'Archive',
    empty: 'No archived entries',
  },
  columns: {
    candidates: 'Candidates',
    merged: 'Duplicates archived',
    invalidated: 'Stale archived',
    detailSummary: 'Verdict summary',
    sourceTable: 'Source table',
    reason: 'Reason',
    content: 'Archived content',
    detail: 'Details',
    eventType: 'Type',
    subject: 'Subject',
    ids: 'Item flow',
    preimage: 'Preimage',
  },
  reason: {
    duplicate: 'Duplicate',
    stale: 'Stale',
    reflect: 'Reflect revision',
  },
  restore: {
    action: 'Restore',
    restored: 'Restored',
    pending: 'Restoring',
    aria: 'Restore archived item {{id}}',
    view: 'View',
    preimageAria: 'View preimage of {{subject}}',
    success: 'Memory restored, {{links}} links rebuilt',
    successDropped:
      'Memory restored, {{links}} links rebuilt ({{dropped}} dropped for missing endpoints)',
    failed: 'Restore failed, please try again later',
  },
  belief: {
    title: 'Belief Ledger',
    description:
      'Tamper-evident record of statements that were superseded or invalidated. Expand a "superseded" event to read the full preimage.',
    empty: 'No belief events',
    preimageTitle: 'Preimage before supersede',
    event: {
      supersede: 'Superseded',
      invalidate: 'Invalidated',
    },
  },
  loadFailed: 'Failed to load consolidation data, please try again later',
  loadFailedBelief: 'Failed to load belief ledger, please try again later',
  runSuccess: 'Triage complete: {{merged}} duplicates and {{invalidated}} stale entries archived',
  runFailed: 'Consolidation failed, please try again later',
};
