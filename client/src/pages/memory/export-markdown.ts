import dayjs from 'dayjs';
import i18n from '@client/src/i18n';
import type {
  BankExportResponse,
  Experience,
  MentalModel,
  Observation,
  SkillCardView,
  WorldFact,
} from '@shared/api.interface';

/** 导出是生成时定稿的产物，直接取当前语言文案即可，不做响应式 */
const t = (key: string, options?: Record<string, unknown>): string =>
  String(i18n.t(key, { ns: 'profile', ...(options ?? {}) }));

const fmt = (iso: string | null): string =>
  iso === null ? '—' : dayjs(iso).format('YYYY-MM-DD HH:mm');

const onOff = (on: boolean): string => (on ? t('exportMd.on') : t('exportMd.off'));

type TraitLevelKey = 'veryLow' | 'low' | 'neutral' | 'high' | 'veryHigh';

/** 档位边界与 utils/bank-trait 的 traitLevelLabel 一致：每 20 分一档 */
const traitLevelOf = (value: number): TraitLevelKey => {
  if (value <= 20) return 'veryLow';
  if (value <= 40) return 'low';
  if (value <= 60) return 'neutral';
  if (value <= 80) return 'high';
  return 'veryHigh';
};

const traitLevelName = (value: number): string =>
  t(`traitLevels.${traitLevelOf(value)}`);

const listSeparator = (): string => t('exportMd.listSeparator');

function renderProfile(data: BankExportResponse): string[] {
  const { bank } = data;
  return [
    `## ${t('exportMd.profile.heading')}`,
    '',
    t('exportMd.profile.name', { value: bank.name }),
    t('exportMd.profile.background', {
      value: bank.background === '' ? '—' : bank.background,
    }),
    t('exportMd.profile.skepticism', {
      level: traitLevelName(bank.skepticism),
      value: bank.skepticism,
    }),
    t('exportMd.profile.literalism', {
      level: traitLevelName(bank.literalism),
      value: bank.literalism,
    }),
    t('exportMd.profile.empathy', {
      level: traitLevelName(bank.empathy),
      value: bank.empathy,
    }),
    t('exportMd.profile.recallPrune', { value: onOff(bank.recallPruneEnabled) }),
    t('exportMd.profile.recallDedup', { value: onOff(bank.recallDedupEnabled) }),
    t('exportMd.profile.preferObservations', { value: onOff(bank.preferObservations) }),
    t('exportMd.profile.recallGate', {
      value: onOff(bank.recallGateEnabled),
      threshold:
        bank.recallMinScore === null
          ? t('exportMd.defaultThreshold')
          : String(bank.recallMinScore),
    }),
    t('exportMd.profile.skillGate', { value: onOff(bank.recallSkillGateEnabled) }),
    t('exportMd.profile.graphChannel', { value: onOff(bank.recallGraphEnabled) }),
    t('exportMd.profile.incrementalLinks', {
      value: onOff(bank.linkIncrementalOnRetain),
    }),
    t('exportMd.profile.shared', { value: onOff(bank.isShared) }),
    t('exportMd.profile.createdAt', { time: fmt(bank.createdAt) }),
    '',
  ];
}

function renderNetworks(data: BankExportResponse): string[] {
  const networks = data.networks;
  if (!networks) return [];
  const lines: string[] = [];
  lines.push(`## ${t('exportMd.networks.heading')}`, '');

  lines.push(
    `### ${t('exportMd.networks.worldFactsHeading', {
      count: networks.worldFacts.length,
    })}`,
    '',
  );
  for (const fact of networks.worldFacts as WorldFact[]) {
    lines.push(
      t('exportMd.networks.factLine', {
        time: fmt(fact.occurredAt),
        content: fact.content,
        source: fact.source,
        entities:
          fact.entities.length > 0 ? fact.entities.join(listSeparator()) : '—',
      }),
    );
  }
  lines.push('');

  lines.push(
    `### ${t('exportMd.networks.experiencesHeading', {
      count: networks.experiences.length,
    })}`,
    '',
  );
  for (const exp of networks.experiences as Experience[]) {
    lines.push(
      t('exportMd.networks.experienceLine', {
        time: fmt(exp.occurredAt),
        content: exp.content,
        agent: exp.agent,
        task: exp.taskId
          ? t('exportMd.networks.taskSuffix', { taskId: exp.taskId })
          : '',
      }),
    );
  }
  lines.push('');

  lines.push(
    `### ${t('exportMd.networks.observationsHeading', {
      count: networks.observations.length,
    })}`,
    '',
  );
  for (const obs of networks.observations as Observation[]) {
    lines.push(
      t('exportMd.networks.observationLine', {
        statement: obs.statement,
        confidence: obs.confidence.toFixed(2),
        proof: obs.proofCount,
        time: fmt(obs.occurredAt),
      }),
    );
  }
  lines.push('');

  lines.push(
    `### ${t('exportMd.networks.mentalModelsHeading', {
      count: networks.mentalModels.length,
    })}`,
    '',
  );
  for (const model of networks.mentalModels as MentalModel[]) {
    lines.push(`#### ${model.question}`, '');
    lines.push(
      model.answer === '' ? t('exportMd.networks.noAnswer') : model.answer,
      '',
    );
    lines.push(
      t('exportMd.networks.refreshedAt', { time: fmt(model.refreshedAt) }),
      '',
    );
  }
  return lines;
}

function renderGraph(data: BankExportResponse): string[] {
  const graph = data.graph;
  if (!graph) return [];
  const lines: string[] = [];
  lines.push(`## ${t('exportMd.graph.heading')}`, '');

  lines.push(
    `### ${t('exportMd.graph.entitiesHeading', { count: graph.entities.length })}`,
    '',
  );
  for (const entity of graph.entities) {
    lines.push(
      t('exportMd.graph.entityLine', {
        name: entity.name,
        refCount: entity.refCount,
        aliases:
          entity.aliases.length > 0
            ? t('exportMd.graph.aliasesSuffix', {
                aliases: entity.aliases.join(listSeparator()),
              })
            : '',
      }),
    );
  }
  lines.push('');

  lines.push(
    `### ${t('exportMd.graph.relationsHeading', { count: graph.relations.length })}`,
    '',
  );
  for (const rel of graph.relations) {
    lines.push(
      t('exportMd.graph.relationLine', {
        src: rel.src,
        relation: rel.relation,
        dst: rel.dst,
        time: fmt(rel.validFrom),
      }),
    );
  }
  lines.push('');
  return lines;
}

function renderSkills(data: BankExportResponse): string[] {
  const skills = data.skills;
  if (!skills) return [];
  const lines: string[] = [];
  lines.push(
    `## ${t('exportMd.skills.heading', { count: skills.cards.length })}`,
    '',
  );
  for (const card of skills.cards as SkillCardView[]) {
    lines.push(`### ${card.name}`, '');
    lines.push(
      t('exportMd.skills.status', {
        status: String(i18n.t(`skillCards:status.${card.status}`)),
        eta: card.eta.toFixed(2),
        passed: card.trialsPassed,
        attempted: card.trialsAttempted,
        version: card.version,
      }),
    );
    if (card.invocationGuide) {
      lines.push(
        t('exportMd.skills.invocationGuide', { guide: card.invocationGuide }),
      );
    }
    if (card.procedure.length > 0) {
      lines.push(t('exportMd.skills.steps'));
      for (const step of card.procedure) {
        lines.push(
          t('exportMd.skills.stepLine', {
            step: step.step,
            detail: step.detail
              ? t('exportMd.skills.stepDetail', { detail: step.detail })
              : '',
          }),
        );
      }
    }
    lines.push(
      t('exportMd.skills.times', {
        lastUsed: fmt(card.lastUsedAt),
        created: fmt(card.createdAt),
      }),
      '',
    );
  }

  lines.push(
    `## ${t('exportMd.skills.eventsHeading', { count: skills.events.length })}`,
    '',
  );
  for (const event of skills.events) {
    const payload =
      Object.keys(event.payload).length > 0
        ? ` ${JSON.stringify(event.payload)}`
        : '';
    lines.push(
      t('exportMd.skills.eventLine', {
        time: fmt(event.createdAt),
        type: String(
          i18n.t(`skillCards:eventType.${event.eventType}`, {
            defaultValue: event.eventType,
          }),
        ),
        skillId: event.skillId,
        payload,
      }),
    );
  }
  lines.push('');
  return lines;
}

export function buildExportMarkdown(data: BankExportResponse): string {
  const lines: string[] = [
    `# ${t('exportMd.heading', { name: data.bank.name })}`,
    '',
    t('exportMd.exportedAt', {
      time: dayjs(data.exportedAt).format('YYYY-MM-DD HH:mm'),
    }),
    t('exportMd.bankId', { id: data.bank.id }),
    t('exportMd.sections', {
      sections: data.sections
        .map((section: string) =>
          t(`exportMd.sectionLabels.${section}`, { defaultValue: section }),
        )
        .join(' / '),
    }),
    t('exportMd.counts', {
      facts: data.counts.worldFacts,
      experiences: data.counts.experiences,
      observations: data.counts.observations,
      models: data.counts.mentalModels,
      entities: data.counts.entities,
      relations: data.counts.relations,
      skillCards: data.counts.skillCards,
    }),
    '',
  ];
  if (data.sections.includes('profile')) lines.push(...renderProfile(data));
  if (data.sections.includes('networks')) lines.push(...renderNetworks(data));
  if (data.sections.includes('graph')) lines.push(...renderGraph(data));
  if (data.sections.includes('skills')) lines.push(...renderSkills(data));
  return lines.join('\n');
}
