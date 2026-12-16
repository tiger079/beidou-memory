export default {
  titleMemories: 'Memory Constellation',
  titleEntities: 'Relation Constellation',
  captionEntities: 'Force layout; entity relations default to the top {{limit}} by reference heat, max {{perNode}} per node; switch to view all',
  caption: 'Force layout, top 300 relation pairs per bank by reference heat; entities aggregated from relation endpoints',
  captionExtra: 'Skill cards always included and linked to source memories; ops entities keep 50 seats; top 60 memories per network',
  counts: {
    entities: 'Entities {{count}}',
    relations: 'Relations {{count}}',
    memories: 'Memories {{count}}',
  },
  legend: {
    entity: 'Entities',
    skill: 'Skill cards',
  },
  edges: {
    showAll: 'Show all links ({{count}})',
    showLimited: 'Show top {{count}} only',
  },
  emptyEntities: 'No entity relations in this bank yet',
  emptyMemories: 'No memories in this bank yet. Import documents or write via retain first',
  loadFailed: 'Failed to load constellation graph data, please retry later',
  aria: {
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    resetView: 'Reset view',
  },
  tooltip: {
    relation: 'Relation: {{relation}}',
    refCount: 'References {{count}}',
    skillPrefix: 'Skill card · ',
  },
};
