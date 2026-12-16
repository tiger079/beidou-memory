export default {
  breadcrumb: {
    label: 'Breadcrumb',
    console: 'Console',
  },
  globalOption: 'Global console',
  switchBank: 'Switch memory bank',
  loading: 'Loading banks…',
  empty: 'No banks yet',
  placeholder: 'Select a bank',
  reload: 'Reload bank list',
  loadFailed: 'Failed to load banks. Refresh and retry.',
  noBanksTitle:
    'No banks yet. Register an agent on the Agents page first — each agent owns one bank.',
  noBanksAction: 'Register an agent',
  unavailable: {
    title: {
      'not-found': 'Memory bank not found',
      forbidden: 'No access to this memory bank',
      deleted: 'Memory bank was deleted',
      error: 'Failed to load memory bank',
    },
    desc: {
      'not-found':
        'No bank matches the id in this link — the link may be mistyped, or the bank was deleted. If you pasted an agent ID, use its memory bank ID instead: open the Agents page and click Open bank. You can also pick another bank from the list.',
      forbidden:
        'This account has no access to this bank. Ask the app admin to check the access scope or your role, or switch to a bank you can access.',
      deleted:
        'This bank existed a moment ago and has now been deleted (cascaded from an agent, or deleted manually). Auto-refresh on this page has stopped.',
      error:
        'Reading the bank failed — the network or the server may be temporarily unavailable. Try again later.',
    },
    bankId: 'Bank id',
    backToList: 'Back to bank list',
  },
};
