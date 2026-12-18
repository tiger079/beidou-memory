export default {
  page: {
    title: 'Access',
    description:
      'One access surface per agent: view connection methods and access cards, then issue/disable credentials and inspect recent call logs below.',
    connected: 'Credentials & call logs are live',
    emptyAgents:
      'No registered agents yet: each agent binds to one memory bank, and its access card becomes available after registration.',
    credentialHint: 'Credentials are issued and disabled in the "Access credentials" section below',
    footerNote:
      'Access card content comes entirely from the access card API; MCP endpoints and Keys are subject to the actual response.',
  },
  actions: {
    registerAgent: 'Register agent',
    goRegister: 'Register an agent',
    viewCard: 'View access card',
    retry: 'Retry',
    cancel: 'Cancel',
    disable: 'Disable',
  },
  fields: {
    channel: 'Channel',
    bank: 'Bound memory bank',
    onboardedAt: 'Onboarded at',
    acceptance: 'Acceptance status',
  },
  channelNames: {
    A: 'Console',
    B: 'OpenAPI',
    C: 'MCP',
    D: 'Automation',
  },
  acceptance: {
    handshake: 'initialize handshake',
    toolsList: 'tools/list ≥13',
    recallSuccess: 'One successful recall',
    notRun: 'Not run',
    note: 'The acceptance API is not available yet; all three items show "Not run" instead of fake data.',
  },
  error: {
    cardLoadFailed: 'Failed to load access card. Close and retry.',
    agentsLoadFailed: 'Failed to load agents.',
    keysLoadFailed: 'Failed to load credentials.',
    logsLoadFailed: 'Failed to load call logs.',
  },
  toast: {
    copyFailed: 'Copy failed: clipboard permission denied. Select and copy the text manually.',
    plaintextCopyFailed:
      'Copy failed: clipboard permission denied. Select the text and copy it manually.',
    keyDisabled: 'Credential disabled; the holder’s next call will fail.',
    plaintextCopied: 'Credential copied. Save it in a secure place.',
  },
  keyStatus: {
    active: 'Active',
    disabled: 'Disabled',
  },
  channelLabel: {
    openapi: 'OpenAPI',
    mcp: 'MCP',
    console: 'Console',
    other: 'Other',
  },
  keys: {
    title: 'Access credentials',
    description:
      'Issue in-app Keys per agent: plaintext appears only once at issuance; the list keeps only the prefix. {{current}}',
    descriptionCurrent: 'Current agent {{name}}.',
    sign: 'Issue credential',
    envManaged:
      'Credentials in this deployment are managed by the environment variable (OPENAPI_API_KEYS); in-app issuance is disabled and the list may be empty.',
    cols: {
      name: 'Name',
      prefix: 'Prefix',
      status: 'Status',
      calls24h: '24h calls',
      lastUsed: 'Last used',
      createdAt: 'Created at',
      actions: 'Actions',
    },
    emptyNoAgent:
      'No registered agents yet: credentials are issued per agent. Register one on the Agents page and bind a memory bank first.',
    empty: '{{name}} has no credentials yet. Click "Issue credential" at the top right to create the first one.',
    neverUsed: 'Never used',
    disabledTitle: 'This credential is disabled',
    disableHint: 'Disabling takes effect for the holder immediately',
  },
  signDialog: {
    title: 'Issue access credential',
    description:
      'The credential is bound to the currently selected agent{{agent}}; plaintext is shown only once after issuance.',
    agent: ' ({{name}})',
    label: 'Credential name',
    labelPlaceholder: 'e.g. Firewall log expert · Production',
    labelHint: '1–100 characters, used to tell multiple credentials of the same agent apart.',
    labelRequired: 'Credential name is required (1–100 characters).',
    labelTooLong: 'Credential name cannot exceed {{max}} characters.',
    signFailed: 'Issuance failed. Please try again later.',
    signing: 'Issuing…',
    submit: 'Issue',
    plaintextWarning:
      'This plaintext cannot be viewed again after closing: the server stores only a hash. Copy and save it in a secure place now.',
    plaintextLabel: 'Credential plaintext (shown once)',
    savedClose: 'I saved it, close',
    copyKey: 'Copy credential',
  },
  disableDialog: {
    title: 'Disable this credential?',
    description:
      '{{label}} ({{prefix}}…) stops working immediately after disabling; the holder’s next call will be rejected. Disabling cannot be undone—you can only issue a new credential.',
    failed: 'Disable failed. Please try again later.',
    disabling: 'Disabling…',
    confirm: 'Disable credential',
  },
  logs: {
    title: 'Recent call logs',
    description:
      'OpenAPI / MCP / console calls aggregated per memory bank: one row per call, without content or keys.',
    last24h: 'Last 24 hours',
    total: 'Total {{total}}',
    filterAria: 'Filter call logs by channel',
    allChannels: 'All channels',
    cols: {
      time: 'Time',
      channel: 'Channel',
      operation: 'Operation',
      status: 'Status',
      latency: 'Latency',
      keyPrefix: 'Key prefix',
      agent: 'Agent',
    },
    totalCount: '{{total}} total',
    prev: 'Previous',
    next: 'Next',
    emptyNoAgent:
      'No agent or memory bank available: call logs are aggregated per bank. Register an agent and come back.',
    emptyFiltered:
      'No call logs match the current channel filter. Switch to "All channels" to see the full list.',
    empty:
      'No call logs yet: each OpenAPI or MCP call from a consumer appears here immediately.',
  },
  selector: {
    label: 'Agent',
    select: 'Select an agent',
    hint: 'Both sections below follow this selection: credentials are issued per agent, and call logs are aggregated for its memory bank.',
  },
  prompt: {
    title: 'Connect via AI Agent',
    badge: 'Copy & use',
    descriptionPrefix:
      'Copy the text below to your AI assistant (Claude Code, Codex, Cursor, Trae, etc.) and it will set up MCP and run recall and retain on its own. The prompt contains only the address and IDs, ',
    descriptionHighlight: 'no credentials',
    descriptionSuffix: ', so paste your credential in the conversation yourself.',
    selectAria: 'Select the agent to connect',
    selectPlaceholder: 'Select an agent',
    copy: 'Copy prompt',
    copied: 'Connection prompt copied—send it to your AI assistant',
    footer:
      'Full connection steps, error reference and reporting templates are in the repository doc docs/connect-with-agent.md; the prompt content is generated from the current deployment URL and selected agent.',
  },
};
