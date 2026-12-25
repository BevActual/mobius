// What CodeText is given, and what one part of it needs from a part that comes after.
import type { MutableRefObject } from 'react';
import type { Breakpoint } from '../code-debug';
import type { Lang } from '../code-view';
import type { Step } from '../code-doc';
import type { CodeCompletion, CodeProblem } from '@mobius/shared';
import type { LanguageState } from '../code-lsp';
import type { CodeState, TestResult } from '../useCode';
import type { TestMark } from '../code-run';
import type { FileCoverage } from '../code-coverage';
import type { BarMode } from './parts';

export interface CodeTextGiven {
  code: CodeState;
  lang: Lang;
  bar: BarMode | null;
  setBar: (bar: BarMode | null) => void;
  jump: (MutableRefObject<((line: number) => void) | null>) | undefined;
  lsp: LanguageState | undefined;
  onShowProblems: (() => void) | undefined;
  onShowTools: (() => void) | undefined;
  base: string | undefined;
  runner: ({ results: ReadonlyMap<string, TestResult>; running: boolean; keyOf: (mark: TestMark) => string; run: (mark: TestMark) => void; label: (mark: TestMark) => string }) | undefined;
  onFix: ((problem: CodeProblem) => void) | undefined;
  debug: ({ breakpoints: readonly Breakpoint[]; at: number | null; toggle: (line: number) => void; /** Opens a breakpoint's condition and message (a right-click on the line's number). */ edit: (line: number) => void }) | undefined;
  canEdit: boolean;
  onHistory: ((commit?: string) => void) | undefined;
  onLocalHistory: (() => void) | undefined;
  coverage: FileCoverage | null | undefined;
}

/** Filled once every part has run, so it is only read by what happens after: a press, a key, an effect. */
export interface Later {
  apply: (step: Step | null, kind: string) => void;
  laterComplete: (trigger?: string) => void;
  laterSignature: (trigger?: string) => void;
  acceptCompletion: (item: CodeCompletion) => void;
  askSignature: (trigger?: string) => Promise<void>;
  askComplete: (trigger?: string) => Promise<void>;
  goDefinition: (at: number) => Promise<void>;
  peekDefinition: (at: number) => Promise<void>;
  findReferences: (at: number) => Promise<void>;
  goImplementation: (at: number) => Promise<void>;
  startRename: () => void;
  startInline: () => void;
  nextChange: (dir: 1 | -1) => void;
  nextProblem: (dir: 1 | -1) => void;
  quickFix: (at?: { x: number; y: number; }) => Promise<void>;
  format: (selectionOnly?: boolean) => Promise<void>;
  organize: () => Promise<void>;
  findCallers: (at: number) => Promise<void>;
  back: (run: () => void) => () => number;
}
