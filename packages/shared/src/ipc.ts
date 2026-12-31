import type { ShellBridge } from './ipc/shell';
import type { BrowserBridge } from './ipc/browser';
import type { VoiceBridge } from './ipc/voice';
import type { ModelsBridge } from './ipc/models';
import type { SettingsBridge } from './ipc/settings';
import type { AgentBridge } from './ipc/agent';
import type { AccountsBridge } from './ipc/accounts';
import type { MailBridge } from './ipc/mail';
import type { MessagesBridge } from './ipc/messages';
import type { CalendarBridge } from './ipc/calendar';
import type { FilesBridge } from './ipc/files';
import type { NotesBridge } from './ipc/notes';
import type { SheetsBridge } from './ipc/sheets';
import type { MediaBridge } from './ipc/media';
import type { RecorderBridge } from './ipc/recorder';
import type { CodeBridge } from './ipc/code';
import type { ProjectsBridge } from './ipc/projects';
import type { FollowBridge } from './ipc/follow';
import type { ForesightBridge } from './ipc/foresight';
import type { PhoneBridge } from './ipc/phone';
import type { WaysBridge } from './ipc/ways';
import type { MadeBridge } from './ipc/made';

/** Everything that crosses the renderer -> main boundary is validated here, one file for each area in `ipc/`. The renderer is untrusted input. */
export { isModelName, parsePatch } from './ipc/checks';
export * from './ipc/shell';
export * from './ipc/browser';
export * from './ipc/voice';
export * from './ipc/models';
export * from './ipc/settings';
export * from './ipc/agent';
export * from './ipc/accounts';
export * from './ipc/mail';
export * from './ipc/messages';
export * from './ipc/calendar';
export * from './ipc/files';
export * from './ipc/notes';
export * from './ipc/sheets';
export * from './ipc/media';
export * from './ipc/recorder';
export * from './ipc/code';
export * from './ipc/projects';
export * from './ipc/follow';
export * from './ipc/foresight';
export * from './ipc/phone';
export * from './ipc/ways';
export * from './ipc/made';

export interface MobiusBridge extends ShellBridge, BrowserBridge, VoiceBridge, ModelsBridge, SettingsBridge, AgentBridge, AccountsBridge, MailBridge, MessagesBridge, CalendarBridge, FilesBridge, NotesBridge, SheetsBridge, MediaBridge, RecorderBridge, CodeBridge, ProjectsBridge, ForesightBridge, PhoneBridge, FollowBridge, WaysBridge, MadeBridge {}
