// The main window, part 7: work handed to Mobius (tasks and code tasks), what waits for an answer, and the launcher's home.
import { deskOn } from './desk/desk-on';
import { useState, useEffect, useRef, type ReactNode, useCallback } from 'react';
import { botOfConversation, MAIN_BOT_ID, type UsageRow, type CodeCheck, isNotesFailure } from '@mobius/shared';
import { keepTurn } from '../review/ReviewStrip';
import { type AppId, appName } from '../apps';
import { doneText, type BackgroundDone, answerOf } from '../mobius/background';
import { useTaskProgress, progressText, STARTING } from '../apps/tasks/task-progress';
import type { CodeTaskRow } from '../apps/code/CodeTasks';
import { type CodeTask, codeTaskPrompt, CODE_TASK_ITEM, codeTaskOf, codeTaskStep, fixCiPrompt, codeTaskText } from '../apps/code/code-task';
import { readWidgets, onWidgetsChanged, type LauncherWidget, launcherWidgets } from '../launcher/launcher-widgets';
import { useSame } from './use-same';
import { dayOf } from '../settings/usage-data';
import type { OwnApp } from '../common/basics/Rail';
import { smartView } from '../common/time/tasks-view';
import type { WithLayout } from './useLayout';
import type { Later } from './later';
import { useDeskOn } from './desk/desk-on';

export function useHandedWork(w: WithLayout, later: Later) {
  const {
    settingsOpen, app, sideMode, setSideMode, openApp, changed, needsYou, launcherOpen, conversation, botIds, bots,
    setSettingsSection, setSettingsOpen, calendar, tasks, mail, handoffs, settings, setToast, codeTasks, code,
  } = w;
  // Mobius's own apps: Agents and Activity (views of the Agent app), Abilities, and Settings.
  const ownApps: OwnApp[] = [
            { id: 'bots', name: 'Agents', current: !settingsOpen && app === 'agent' && sideMode === 'bots', run: () => { later.current.closeSettings(); setSideMode('bots'); openApp('agent'); } },
            { id: 'activity', name: 'Activity', current: !settingsOpen && app === 'agent' && sideMode === 'activity', run: () => { later.current.closeSettings(); setSideMode('activity'); openApp('agent'); } },
            { id: 'changes', name: 'Changes', current: !settingsOpen && app === 'agent' && sideMode === 'changes', run: () => { later.current.closeSettings(); setSideMode('changes'); openApp('agent'); } },
            { id: 'extensions', name: 'Store', current: !settingsOpen && app === 'skills', run: () => { later.current.closeSettings(); openApp('skills'); } },
            { id: 'settings', name: 'Settings', current: settingsOpen, run: () => (settingsOpen ? later.current.closeSettings() : later.current.openSettings()) },
  ];
  const ownApp = (id: OwnApp['id']) => () => ownApps.find((o) => o.id === id)?.run();
  // What waits, per app, for the launcher's dots and the Go button's: answers Mobius needs, and apps it changed.
  const waiting: Partial<Record<AppId, number>> = { ...Object.fromEntries([...changed].map((id) => [id, 1])), ...(needsYou > 0 ? { agent: needsYou } : {}) };
  // The empty launcher's home: what waits for an answer, and the named agents at work now.
  const launcherHome = launcherOpen ? {
    waiting: [
      ...conversation.list.filter((c) => c.waiting > 0).map((c) => ({ id: c.id, label: c.title || 'Untitled chat', detail: 'Needs your answer', app: 'agent' as AppId, run: () => { conversation.select(c.id); later.current.launch.openMobius(); } })),
      ...[...changed].map((a) => ({ id: `changed-${a}`, label: `Changes in ${appName(a)}`, detail: 'Not kept yet', app: a, run: () => later.current.launch.openApp(a) })),
    ],
    agents: conversation.list.filter((c) => c.activity === 'working' && botOfConversation(c.id, botIds) !== MAIN_BOT_ID).map((c) => {
      const bot = bots.bots.find((b) => b.id === botOfConversation(c.id, botIds));
      return { id: c.id, name: bot?.name ?? 'Agent', state: 'working' as const, detail: c.title || undefined, run: () => { later.current.closeSettings(); conversation.select(c.id); setSideMode('bots'); openApp('agent'); } };
    }),
  } : undefined;
  // The launcher's widgets (launcher-widgets.ts): chosen in Settings › Launcher, read from what the apps hold as it opens.
  const [widgetChoices, setWidgetChoices] = useState(readWidgets);
  useEffect(() => onWidgetsChanged(() => setWidgetChoices(readWidgets())), []);
  const [usageToday, setUsageToday] = useState<UsageRow[] | undefined>(undefined);
  // Today's model calls, read again as each one is recorded (for the launcher here and the one over other apps).
  const usageWidgetOn = widgetChoices.some((c) => c.id === 'usage' && c.on);
  useEffect(() => {
    const api = window.mobius.usage;
    if (!api || !usageWidgetOn) return undefined;
    let live = true;
    const load = () => { const day = dayOf(new Date()); void api.query({ from: day, to: day }).then((rows) => { if (live) setUsageToday(rows); }, () => undefined); };
    load();
    const off = api.onChange(load);
    return () => { live = false; off(); };
  }, [usageWidgetOn]);
  // What a widget or task row does when chosen, read at that moment: the rows themselves stay the same objects from
  // one draw to the next, since the launcher's list is worked out again whenever they change (an app switch draws the
  // shell many times while the launcher is still closing).
  const runWidget = useRef<(w: LauncherWidget) => void>(() => undefined);
  runWidget.current = (w) => { later.current.closeSettings(); if (w.id === 'usage') { setSettingsSection('usage'); setSettingsOpen(true); } else if (w.target) later.current.openTarget(w.target); else openApp(w.app); };
  const widgetRows = () => launcherWidgets(widgetChoices, { events: calendar.events.filter((e) => !calendar.hidden.has(e.calendar)), dueToday: smartView('today', tasks.all, new Date()), mail: mail.messages, unread: mail.counts.all, usage: usageToday }, new Date())
    .map((w) => ({ ...w, run: () => runWidget.current(w) }));
  const launcherWidgetRows = useSame(launcherOpen ? widgetRows() : undefined, (w) => [w.id, w.title, w.value, w.detail, w.quiet, w.target ? JSON.stringify(w.target) : '']);
  const widgetsForWindow = useRef(widgetRows);
  widgetsForWindow.current = widgetRows;
  // Tasks handed to Mobius in the background (Start a task in the launcher, Assign to Mobius): live progress for the
  // launcher's Tasks and the Inbox's Working rows. Briefs and the person's own agents are listed elsewhere.
  const taskRuns = handoffs.runs.filter((r) => !r.kind && botOfConversation(r.conversation, botIds) === MAIN_BOT_ID);
  const runningTasks = taskRuns.filter((r) => conversation.list.some((c) => c.id === r.conversation && (c.activity === 'working' || c.waiting > 0)));
  // The Desk lists everything Mobius is working on, wherever it was asked.
  const desk = useDeskOn();
  const taskProgress = useTaskProgress(desk ? conversation.list.filter((c) => c.activity === 'working' || c.waiting > 0).map((c) => c.id) : runningTasks.map((r) => r.conversation));
  const openTask = useRef<(id: string | null) => void>(() => undefined);
  openTask.current = (id) => { if (id === null) { later.current.launch.places.home(); return; } conversation.select(id); later.current.launch.openMobius(); };
  const launcherTasks = useSame(launcherOpen ? [
    // One waiting on an answer is already under Waiting for you.
    ...runningTasks.filter((r) => !conversation.list.some((c) => c.id === r.conversation && c.waiting > 0)).reverse().map((r) => {
      const c = conversation.list.find((x) => x.id === r.conversation);
      const needs = (c?.waiting ?? 0) > 0 || c?.activity === 'needs_you' || taskProgress[r.conversation]?.needsYou === true;
      return { id: r.conversation, label: r.ask, detail: needs ? 'Needs you' : progressText(taskProgress[r.conversation] ?? STARTING), state: needs ? 'needs-you' as const : 'working' as const, run: () => openTask.current(r.conversation) };
    }),
    ...handoffs.done.filter((d) => !d.kind && botOfConversation(d.conversation, botIds) === MAIN_BOT_ID).slice().reverse().map((d) => ({ id: d.conversation, label: d.ask, detail: doneText(d.files, d), state: d.failed || d.stopped ? 'failed' as const : 'done' as const, run: () => openTask.current(null) })),
  ] : undefined, (t) => [t.id, t.label, t.detail, t.state]);
  // Start a task from the launcher: its own chat, run in the background like Assign to Mobius; it lands in the Inbox.
  const startTask = (text: string) => {
    const ask = text.trim();
    if (!ask) return;
    if (!settings?.configured) { setToast('Choose a model in Settings first, then Mobius can take tasks.'); return; }
    const title = (ask.split('\n')[0] ?? ask).slice(0, 80);
    // In Code, with a project that is a repository open: the task gets a worktree of its own (code-task.ts).
    const base = taskInCode();
    if (base && window.mobius.code?.taskWorktree) {
      void (async () => {
        const made = await window.mobius.code!.taskWorktree!(base, title).catch((e: unknown) => ({ ok: false as const, message: String(e) }));
        if (!made.ok) { setToast(`Mobius could not make a worktree for it: ${made.message}`); return; }
        const task: CodeTask = { project: made.project, base, branch: made.branch, title };
        codeTasks.put(task);
        void code.reload();
        const result = await conversation.assign(codeTaskPrompt(ask, task), [], 'code');
        if ('error' in result) { setToast(`Mobius could not start it: ${result.error}`); return; }
        handoffs.start(result.id, title, undefined, `${CODE_TASK_ITEM}${task.project}`);
        setToast(`Started on ${task.branch}, in a worktree of ${base}. It will be on Home to review when done.`);
      })();
      return;
    }
    void conversation.assign(ask, [], 'home').then((result) => {
      if ('error' in result) { setToast(`Mobius could not start it: ${result.error}`); return; }
      handoffs.start(result.id, title);
      // Begun in a space, it is that space's, so what comes of it waits there.
      if (deskOn() && w.spaceChosen && w.projects.list.some((p) => p.id === w.spaceChosen)) void w.projects.addThread(w.spaceChosen, result.id);
      setToast(deskOn() ? 'Started. You can follow it on the Desk.' : 'Started. Its progress is in the launcher, and it will be on Home when done.');
    });
  };
  // The Code project a task started now works in: the open one, when it is a git repository and not a task's own worktree.
  const taskInCode = (): string | null => (app === 'code' && code.project && code.git?.repo && !codeTasks.tasks[code.project] ? code.project : null);
  // A code task's review in the Inbox: Commit (keeping what it changed), Open a PR, Fix CI, Remove.
  const [codeChecks, setCodeChecks] = useState<Record<string, CodeCheck[]>>({});
  const [codeBusy, setCodeBusy] = useState<string | null>(null);
  const codeReview = (run: BackgroundDone): { text: string; acts: ReactNode } | null => {
    const wt = codeTaskOf(run.item);
    const task = wt ? codeTasks.tasks[wt] : undefined;
    if (!task) return null;
    const unkept = run.files.length;
    const step = codeTaskStep(task, unkept);
    const checks = codeChecks[task.project];
    const busy = codeBusy === task.project;
    const act = (label: string, title: string, run: () => Promise<void>, primary = false, disabled = false) => (
      <button type="button" className="desk-act" data-primary={primary || undefined} disabled={busy || disabled} title={title} aria-label={`${label}: ${task.title}`}
        onClick={() => { setCodeBusy(task.project); void run().finally(() => setCodeBusy(null)); }}>{label}</button>
    );
    const say = (failed: { message: string } | null, ok: string) => setToast(failed ? failed.message : ok);
    const readChecks = async () => {
      const got = await window.mobius.code?.prChecks?.(task.project);
      if (got && !isNotesFailure(got)) setCodeChecks((was) => ({ ...was, [task.project]: got.checks }));
      else if (got) setToast(got.message);
    };
    const remove = act('Remove', 'Take the worktree away; what it committed stays on its branch', async () => {
      const gone = await window.mobius.code?.removeWorktree?.(task.project);
      if (gone && isNotesFailure(gone)) { setToast(gone.message); return; }
      codeTasks.forget(task.project);
      handoffs.drop(run.conversation);
      void code.reload();
    });
    const acts = step === 'commit'
      ? <>{act('Commit', `Keep what it changed and commit it on ${task.branch}`, async () => {
        if (run.turn) keepTurn(run.turn);
        const made = await window.mobius.code?.commit(task.project, task.title);
        if (!made) return;
        if (isNotesFailure(made)) { setToast(made.message); return; }
        // A fix for a pull request already open goes straight up to it, so its checks run again.
        if (task.pr) {
          const pushed = await window.mobius.code?.push(task.project);
          if (pushed && isNotesFailure(pushed)) { codeTasks.put({ ...task, commit: made.commit }); setToast(`Committed, but it could not be pushed: ${pushed.message}`); return; }
        }
        codeTasks.put({ ...task, commit: made.commit });
        setToast(task.pr ? `Committed ${made.commit} and pushed it to the pull request.` : `Committed ${made.commit} on ${task.branch}.`);
      }, true, unkept === 0 && !!task.commit)}{remove}</>
      : step === 'pr'
        ? <>{act('Open a PR', `Push ${task.branch} and open a pull request`, async () => {
          const text = await answerOf(run.conversation);
          const made = await window.mobius.code?.prCreate?.(task.project, task.title, `${text ? `${text}\n\n` : ''}Made by Mobius in the background from: “${run.ask}”.`);
          if (!made) return;
          if (isNotesFailure(made)) { setToast(made.message); return; }
          codeTasks.put({ ...task, pr: { number: made.number, url: made.url } });
          say(null, made.number ? `Pull request #${made.number} is open.` : 'The pull request is open.');
        }, true)}{remove}</>
        : <>
          {act('View PR', 'Open the pull request in the Browser', async () => { if (task.pr?.url) later.current.showPage(task.pr.url); })}
          {checks?.some((c) => c.state === 'fail')
            ? act('Fix CI', 'Ask Mobius to fix the failing checks, in the same worktree', async () => {
              const failing = checks.filter((c) => c.state === 'fail');
              const result = await conversation.assign(fixCiPrompt(task, failing), [], 'code');
              if ('error' in result) { setToast(`Mobius could not start it: ${result.error}`); return; }
              handoffs.drop(run.conversation);
              codeTasks.put({ ...task, commit: undefined, fixes: (task.fixes ?? 0) + 1 });
              setCodeChecks((was) => { const next = { ...was }; delete next[task.project]; return next; });
              handoffs.start(result.id, `Fix CI: ${task.title}`.slice(0, 80), undefined, run.item);
              setToast('Mobius is fixing the checks. It will be on Home to commit and push.');
            }, true)
            : act(checks ? 'Check again' : 'Checks', 'Read the pull request\'s checks', readChecks)}
          {remove}
        </>;
    return { text: codeTaskText(task, unkept, checks), acts };
  };
  // Code's Background tasks panel: the open project's tasks (or, in a task's worktree, its project's), side by side.
  const codeBase = code.project ? (codeTasks.tasks[code.project]?.base ?? code.project) : null;
  const codeTaskRows: CodeTaskRow[] = codeBase ? Object.values(codeTasks.tasks).filter((t) => t.base === codeBase).map((t): CodeTaskRow => {
    const run = [...handoffs.runs].reverse().find((r) => codeTaskOf(r.item) === t.project);
    const chat = conversation.list.find((c) => c.id === run?.conversation);
    const onChat = run ? () => openTask.current(run.conversation) : undefined;
    const base = { project: t.project, title: t.title, branch: t.branch, ...(onChat ? { onChat } : {}) };
    if (run && chat && (chat.activity === 'working' || chat.waiting > 0 || chat.activity === 'needs_you')) {
      const needs = chat.waiting > 0 || chat.activity === 'needs_you' || taskProgress[run.conversation]?.needsYou === true;
      return { ...base, state: needs ? 'needs-you' : 'working', detail: needs ? 'Needs you: open its chat' : progressText(taskProgress[run.conversation] ?? STARTING) };
    }
    const done = handoffs.done.find((d) => codeTaskOf(d.item) === t.project);
    const review = done ? codeReview(done) : null;
    return { ...base, state: done && (done.failed || done.stopped) ? 'failed' : 'done', detail: review?.text ?? codeTaskText(t, 0), ...(review ? { acts: review.acts } : {}) };
  }).reverse() : [];
  const codeTaskWhy = !code.project ? 'Open a project first.' : !code.git?.repo ? 'This project isn’t a Git repository, so a task can’t have a branch of its own.' : codeTasks.tasks[code.project] ? `This is a task’s worktree: start tasks from ${codeTasks.tasks[code.project]!.base}.` : undefined;
  const startTaskNow = useRef(startTask);
  startTaskNow.current = startTask;
  const onStartTask = useCallback((text: string) => startTaskNow.current(text), []);
  const waitingTotal = Object.values(waiting).reduce((sum, n) => sum + (n ?? 0), 0);
  return {
    ownApps, ownApp, waiting, launcherHome, launcherWidgetRows, widgetsForWindow, taskProgress, launcherTasks,
    taskInCode, codeReview, codeTaskRows, codeTaskWhy, startTaskNow, onStartTask, waitingTotal,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithHandedWork = WithLayout & ReturnType<typeof useHandedWork>;
