export type GamePhase =
  | 'TITLE'
  | 'PROLOGUE'
  | 'CHART'
  | 'SAILING'
  | 'CROSSING'
  | 'ISLAND'
  | 'TRANSFORM'
  | 'UNDERWATER'
  | 'SURFACING'
  | 'COMPOSING';

export type KeywordId = 'linli' | 'shuzhi' | 'pingtang';

export interface ChapterKeyword {
  id: KeywordId;
  text: string;
  phase: 'ISLAND' | 'UNDERWATER';
}

export interface ChapterHotspot {
  id: string;
  label: string;
  spriteId: string;
  dialogueId: string;
  required: boolean;
}

export interface DialogueLine {
  speaker: string;
  text: string;
  highlight?: string;
  unlockKeyword?: KeywordId;
}

export interface UnderwaterAnomaly {
  id: string;
  title: string;
  note: string;
}

export interface PoemSegment {
  text?: string;
  keyword?: KeywordId;
}

export interface PoemLine {
  pathSegment: number;
  segments: PoemSegment[];
}

export interface ChapterConfig {
  chapterId: string;
  order: number;
  title: string;
  subtitle: string;
  chartPosition: number[];
  law: {
    name: string;
    statement: string;
    footnote: string;
    shaderPreset: string;
    underwaterAnomaly: string;
  };
  crossing: {
    type: string;
    durationSec: number;
  };
  underwater: {
    verticalControl: boolean;
    anomalies: UnderwaterAnomaly[];
    revealRequires: number;
    revealKeyword: KeywordId;
  };
  keywords: ChapterKeyword[];
  hotspots: ChapterHotspot[];
  dialogues: Record<string, DialogueLine[]>;
  poem: {
    wakeSpline: string;
    lines: PoemLine[];
  };
}
