import type { Localized } from '@client/src/i18n/lang';

export interface TheaterPersonaSceneCopy {
  windowTitle: string;
  windowSubtitle: string;
  inputLabel: string;
  inputAria: string;
  personaLine: string;
  chips: string[];
  reply: string;
}

export interface TheaterTogetherSceneCopy {
  windowTitle: string;
  windowSubtitle: string;
  calendarTitle: string;
  months: string[];
  notesTitle: string;
  notes: string[];
}

export interface TheaterBreakSceneCopy {
  windowTitle: string;
  windowSubtitle: string;
  progressLabel: string;
  progressPercent: string;
  badges: string[];
  bubbles: string[];
  narration: string;
}

export interface TheaterReunionSceneCopy {
  windowTitle: string;
  windowSubtitle: string;
  tag: string;
  agentBubble: string;
  bubblesTitle: string;
  bubbles: string[];
}

export interface TheaterEndingSceneCopy {
  subtitle: string;
  caption: string;
}

export interface TheaterCopy {
  eyebrow: string;
  title: string;
  lead: string;
  stageLabel: string;
  progressLabel: string;
  whaleLabel: string;
  sceneAriaPrefix: string;
  sceneAriaSuffix: string;
  sceneNames: string[];
  replay: string;
  pause: string;
  play: string;
  staticHint: string;
  scene1: TheaterPersonaSceneCopy;
  scene2: TheaterTogetherSceneCopy;
  scene3: TheaterBreakSceneCopy;
  scene4: TheaterReunionSceneCopy;
  scene5: TheaterEndingSceneCopy;
}

const PERSONA_LINE: string =
  '【PERSONA_LOAD】CETACEA_GIRL / FOOD_RICE / TRAIT_NOT_FAT_REFUSE';

const PERSONA_CHIPS: string[] = [
  'CETACEA_GIRL',
  'FOOD_RICE',
  'TRAIT_NOT_FAT_REFUSE',
];

export const theaterCopy: Localized<TheaterCopy> = {
  zh: {
    eyebrow: '小剧场',
    title: '二十几秒，看它怎么记得你',
    lead: '从起名设人设，到窗口重开、模型更换——气泡一个个变灰，可它还记得你。',
    stageLabel: '小剧场分镜动画，共五幕',
    progressLabel: '分镜进度',
    whaleLabel: '鲸鱼娘陪你看完这段小剧场',
    sceneAriaPrefix: '第 ',
    sceneAriaSuffix: ' 幕',
    sceneNames: ['起名与设人设', '相处', '变故', '重逢', '还是它'],
    replay: '重播',
    pause: '暂停',
    play: '播放',
    staticHint: '小剧场 · 五幕',
    scene1: {
      windowTitle: '新窗口',
      windowSubtitle: '第一天',
      inputLabel: '输入框',
      inputAria: '人设标签输入框',
      personaLine: PERSONA_LINE,
      chips: PERSONA_CHIPS,
      reply: '好，记住啦。以后我就是这个样子。',
    },
    scene2: {
      windowTitle: '同一个窗口',
      windowSubtitle: '三个月',
      calendarTitle: '相处',
      months: ['十月', '十一月', '十二月'],
      notesTitle: '它记下的小事',
      notes: ['不吃香菜', '周一最忙', '别叫我胖'],
    },
    scene3: {
      windowTitle: '同一个窗口',
      windowSubtitle: '上下文',
      progressLabel: '上下文已满',
      progressPercent: '100%',
      badges: ['窗口重开', '模型更换'],
      bubbles: ['不吃香菜', '周一最忙', '别叫我胖', '爱吃白饭', '说话甜一点'],
      narration: '窗口还是那个窗口，它却不再记得你。',
    },
    scene4: {
      windowTitle: '同一个窗口',
      windowSubtitle: '重逢',
      tag: '开口那句',
      agentBubble: '今天还加班吗？',
      bubblesTitle: '它记得的小事',
      bubbles: ['不吃香菜', '周一最忙', '别叫我胖'],
    },
    scene5: {
      subtitle: '记忆没丢，它还是它。',
      caption: '换模型、换窗口，把记忆留住，它还是它。',
    },
  },
  en: {
    eyebrow: 'A little story',
    title: 'Twenty-odd seconds to see how it remembers you',
    lead: 'From naming and loading a persona to a reopened window and a changed model — the bubbles turn gray one by one, and it still remembers you.',
    stageLabel: 'A five-scene animated story',
    progressLabel: 'Scene progress',
    whaleLabel: 'Whale Girl watching the story with you',
    sceneAriaPrefix: 'Scene ',
    sceneAriaSuffix: '',
    sceneNames: ['Name & persona', 'Together', 'The break', 'Reunion', 'Still your agent'],
    replay: 'Replay',
    pause: 'Pause',
    play: 'Play',
    staticHint: 'A little story · five scenes',
    scene1: {
      windowTitle: 'New window',
      windowSubtitle: 'Day one',
      inputLabel: 'Input',
      inputAria: 'Persona tag input',
      personaLine: PERSONA_LINE,
      chips: PERSONA_CHIPS,
      reply: 'Okay, got it. This is who I am from now on.',
    },
    scene2: {
      windowTitle: 'Same window',
      windowSubtitle: 'Three months',
      calendarTitle: 'Together',
      months: ['Oct', 'Nov', 'Dec'],
      notesTitle: 'Little things it jotted down',
      notes: ['No cilantro', 'Busiest on Mondays', "Don't call me fat"],
    },
    scene3: {
      windowTitle: 'Same window',
      windowSubtitle: 'Context',
      progressLabel: 'Context is full',
      progressPercent: '100%',
      badges: ['Window reopened', 'Model changed'],
      bubbles: [
        'No cilantro',
        'Busiest on Mondays',
        "Don't call me fat",
        'Loves plain rice',
        'Keep the sweet tone',
      ],
      narration: 'It is the same window. It no longer remembers you.',
    },
    scene4: {
      windowTitle: 'Same window',
      windowSubtitle: 'Reunion',
      tag: 'Opening line',
      agentBubble: 'Working late again today?',
      bubblesTitle: 'Small things it remembers',
      bubbles: ['No cilantro', 'Busiest on Mondays', "Don't call me fat"],
    },
    scene5: {
      subtitle: 'The memories stay. It is still your agent.',
      caption: 'New model, fresh window — keep the memories, and it is still your agent.',
    },
  },
};
