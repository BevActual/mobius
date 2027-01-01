import type { MobiusBridge } from '@mobius/shared';
import { inMobius } from './transport';
import { shellCalls } from './tauri/shell';
import { browserCalls } from './tauri/browser';
import { voiceCalls } from './tauri/voice';
import { modelsCalls } from './tauri/models';
import { settingsCalls } from './tauri/settings';
import { agentCalls } from './tauri/agent';
import { accountsCalls } from './tauri/accounts';
import { mailCalls } from './tauri/mail';
import { messagesCalls } from './tauri/messages';
import { calendarCalls } from './tauri/calendar';
import { filesCalls } from './tauri/files';
import { notesCalls } from './tauri/notes';
import { sheetsCalls } from './tauri/sheets';
import { labCalls } from './tauri/lab';
import { helpersCalls } from './tauri/helpers';
import { mediaCalls } from './tauri/media';
import { recorderCalls } from './tauri/recorder';
import { codeCalls } from './tauri/code';
import { projectsCalls } from './tauri/projects';
import { followCalls } from './tauri/follow';
import { foresightCalls } from './tauri/foresight';
import { phoneCalls } from './tauri/phone';
import { waysCalls } from './tauri/ways';
import { madeCalls } from './tauri/made';

/**
 * The interface's side of the Tauri shell. Every call goes through the one Rust command, `bridge`, which decides what
 * is allowed. When Rust says a call is "not available yet", the call gets the answer in `preview.ts` (an empty list,
 * the default settings, a plain refusal) so the rest of the interface still works. As each part moves to Rust, its
 * entry here is deleted. Nothing in this file holds state or makes a decision.
 */
export function createTauriBridge(): MobiusBridge {
  return {
    ...shellCalls(),
    ...browserCalls(),
    ...voiceCalls(),
    ...modelsCalls(),
    ...settingsCalls(),
    ...agentCalls(),
    ...accountsCalls(),
    ...mailCalls(),
    ...messagesCalls(),
    ...calendarCalls(),
    ...filesCalls(),
    ...notesCalls(),
    ...sheetsCalls(),
    ...labCalls(),
    ...helpersCalls(),
    ...mediaCalls(),
    ...recorderCalls(),
    ...codeCalls(),
    ...projectsCalls(),
    ...followCalls(),
    ...foresightCalls(),
    ...phoneCalls(),
    ...waysCalls(),
    ...madeCalls(),
  };
}

/** Installs the bridge when the page runs in a Mobius window and nothing else has provided one. */
export function installTauriBridge(): boolean {
  const w = window as unknown as { mobius?: MobiusBridge };
  if (w.mobius || !inMobius()) return false;
  w.mobius = createTauriBridge();
  return true;
}
