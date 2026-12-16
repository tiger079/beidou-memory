export default {
  about: {
    title: 'About Beidou',
    description: 'Knowledge, like stars, is connected',
    tagline: 'Knowledge, like stars, is connected.',
    positioningLabel: 'Positioning',
    positioningBody:
      'A single star has no bearing; only a constellation gives you a position. A single memory is not knowledge; only a network gives you navigation. Beidou links facts, experiences, observations and mental models into memory networks that agents can use across sessions.',
    mcpTitle: 'MCP access',
    mcpBody:
      'The access card is the source of truth for how to connect (OpenAPI channel or MCP channel): register an agent under agent management and you receive a card with the connection string and field specification.',
    mcpAction: 'Go to agent management',
    aboutProject: 'About this project',
    devLabel: 'Author',
    licenseLabel: 'License',
    licenseValue: 'MIT (https://github.com/tiger079/beidou-memory)',
    thirdPartyLabel: 'Third party',
    thirdParty:
      '@modelcontextprotocol/sdk (MIT), and the ph-graph icon from Phosphor Icons (MIT). Full texts are in THIRD-PARTY-NOTICES.md at the repository root.',
  },
  versionNotes: {
    title: 'Release notes',
    description: 'The upgrade record of every iteration: what changed, why, and where to find it',
    expandAria: 'Expand the details of version {{version}} {{title}}',
    historicalNote: 'Historical release notes are written in Chinese',
  },
  setupEntry: {
    statusLoadFailed: 'Unable to read the setup status',
    statusReadFailedTitle: 'Failed to read the setup status',
    redirecting: 'Setup is already complete, opening deployment health…',
  },
  setupFix: {
    title: 'Run "{{action}}"?',
    warning:
      'This action changes the schema and cannot be rolled back; make sure you have a backup. It can take minutes on large tables.',
    prompt: 'Type the action id to continue:',
    mismatch: 'Does not match the action id; cannot submit',
    confirm: 'Run action',
    busy: 'Submitting…',
    failed: 'Failed to start the repair action. Please try again later',
  },
  setupHosted: {
    title: 'Not available in the hosted build',
    body: 'Deployment health is only registered in the self-hosted build; `/api/setup/*` does not exist in the hosted build (404). The hosted database schema and indexes are maintained by the platform, so no local health checks or repairs are needed.',
  },
};
