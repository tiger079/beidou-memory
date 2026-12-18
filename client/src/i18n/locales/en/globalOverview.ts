export default {
  title: 'Memory Console',
  description:
    'One agent, one memory bank: volume, governance backlog and write audit at a glance.',
  accessAction: 'Access',
  loadFailed: 'Failed to load the global overview.',
  kpi: {
    banks: {
      label: 'Memory Banks',
      hint: '{{count}} agents · one agent, one bank',
    },
    memoryTotal: {
      label: 'Total Memories',
      hint: 'World Facts {{facts}} · Experiences {{experiences}} · Observations {{observations}} · Mental Models {{models}}',
    },
    entities: {
      label: 'Entities',
      hint: '{{relations}} relations · {{documents}} documents',
    },
    skillCards: {
      label: 'Skill Cards',
      hint: '{{count}} candidates awaiting review',
    },
  },
  trend: {
    title: 'New Memories, Last 14 Days',
    caption: 'Cross-bank aggregate',
  },
  noBanks: {
    title: 'No agents or memory banks yet',
    description:
      'Register your first agent and a dedicated memory bank is created and bound automatically. Memory volume, governance backlog and write audit will appear here.',
  },
  agentsTable: {
    title: 'Agents & Memory Banks',
    description:
      'Each row shows agent status, its dedicated memory bank, memory volume and last write',
    allAgents: 'All Agents',
    empty:
      'No agents yet: a bank is created automatically on registration, and the list will appear here.',
    columns: {
      agent: 'Agent',
      status: 'Status',
      bank: 'Memory Bank',
      memory: 'Memories',
      entities: 'Entities',
      lastActivity: 'Last Activity',
    },
    status: {
      active: 'Running',
      pending: 'Pending',
      disabled: 'Disabled',
    },
    unknownBank: 'Bank name unavailable',
  },
  governance: {
    title: 'Governance Backlog',
    action: 'Handle',
    items: {
      contradictionsPending: 'Pending Contradictions',
      invalidatedActive: 'Stale Memories',
      degradedWrites: 'Degraded / Failed Writes',
      skillCandidates: 'Skill Card Candidates',
    },
  },
  system: {
    title: 'System Scope',
    networks: 'Memory Networks',
    networksValue: 'World Facts / Experiences / Observations',
    mentalModels: 'Mental Models',
    documents: 'Document Import',
    recentWrite: 'Last Write',
  },
  whereToLook: {
    title: 'Where to Look',
    agents: 'Agents & Access',
    entities: 'Entity Constellations',
    operations: 'Task Center',
    audit: 'Write Audit',
    governance: 'Governance',
  },
};
