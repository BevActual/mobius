/** Code. */
import type { NotesFailure } from './notes';
import type { DbCell } from './sheets';

/** What a page of Code's preview reported (`code.onPreview`). Paths are the page's own, from the project's folder. */
export type CodePreviewReport = { project: string } & (
  | { kind: 'error'; message: string; source?: string; line?: number; column?: number; stack?: string }
  | { kind: 'pick'; selector?: string; tag?: string; text?: string; html?: string; path?: string }
  | { kind: 'pickCancelled' }
  | { kind: 'loaded'; path?: string; title?: string }
  /** Mobius looked at a page itself (`code.preview`): the preview's address, the page, and how many errors it saw. */
  | { kind: 'checked'; url: string; page: string; errors: number }
);
export interface CodeEntry { path: string; folder: boolean; depth: number }
/** What a notebook cell gave back when run. */
export interface CodeCellResult { ok: true; stdout: string; result: string | null; images: string[]; error: { ename: string; evalue: string; traceback: string } | null;
  /** The value as a table, when it is one (a pandas DataFrame, a list of records): at most 500 rows, of `total`. */
  table?: { columns: string[]; rows: DbCell[][]; total: number } | null }
/** Why a cell could not run: its kernel was stopped, or the language it is written in is not on this computer. */
export type CodeCellFailure = NotesFailure & { stopped?: true; missing?: 'python' | 'node' };
/** A Code project's own tool servers: the file they are listed in, whether the person allowed that file, and each one. */
export interface CodeProjectServers { ok: true; file?: string; trusted?: boolean; servers: { name: string; what: string; running: boolean; error?: string | null }[]; skipped?: { name: string; why: string }[] }
export interface CodeFile { project: string; path: string; text: string | null; why?: string; modified: number }
export interface CodeBranch { name: string; current: boolean; when: number }
export interface CodeCommit { id: string; when: number; author: string; subject: string; pushed: boolean; /** The commits it was made from: two or more for a merge. */ parents?: string[]; /** The branches and tags on it. */ refs?: CodeRef[] }
/** A name on a commit: a branch here, one on a remote, a tag, or HEAD when no branch is checked out. `here` is the one checked out. */
export interface CodeRef { name: string; kind: 'branch' | 'remote' | 'tag' | 'head'; here: boolean }
/** A failing test or error read out of a run's output: its name (none for an error in a file), place and message. */
export interface CodeTestFailure { name: string | null; file: string | null; line: number | null; message: string }
export interface CodeTestRun { ok: true; passed: boolean; code: number | null; output: string; seconds: number; timedOut: boolean; /** Stopped by the person's Stop. */ stopped?: boolean; /** What failed, read out of the output (cargo, Jest, Vitest, pytest, go, tsc, ESLint); empty when it passed or nothing was recognised. */ failures?: CodeTestFailure[] }

export interface CodeProcess { id: number; command: string; by: 'person' | 'assistant'; started: number; running: boolean; code: number | null; output: string }
/** A change's `staged`: some of it is in the next commit; `unstaged`: some of it is not yet (both, when partly staged). */
/** Changes put aside with git stash. */
export interface CodeStash { index: number; message: string; branch: string; when: string }
export type CodeGit = { repo: false } | { repo: true; branch: string; /** The last commit's id, when git has it at hand. */ head?: string | null; changes: { status: string; path: string; staged?: boolean; unstaged?: boolean }[]; ahead: number | null; /** Commits on the remote branch not yet here (as of the last fetch). */ behind?: number | null; /** What git is in the middle of, and what it brings in (a branch, or a commit's short id). */ doing?: { kind: 'merge' | 'rebase' | 'cherry-pick' | 'revert'; from: string | null } | null };
/** A search of a Code project's files: text, a whole word or a pattern, with or without case, in paths containing `include`. */
export interface CodeSearchQuery { query: string; regex?: boolean; caseSensitive?: boolean; wholeWord?: boolean; include?: string }
/** What a search found, file by file: each match's line (from 0), its UTF-16 columns and the line's text. */
/** A variable of a stopped program; `ref` above 0 opens to more (`code.debugVariables`). */
export interface CodeDebugVariable { name: string; value: string; type: string | null; ref: number }
/** A breakpoint as the debugger takes it, its line from 1. With a `condition` the program stops only when it holds; with
 * a `log` it prints that text instead of stopping, each `{expression}` in it worked out. */
export interface CodeBreakpoint { line: number; condition?: string; log?: string }
/** A breakpoint as it was set; `problem` says why one could not be. */
export interface CodeBreakpointSet { line: number; verified: boolean; problem?: string }
/** Which errors stop a program: none, those nothing handles, or all. */
export type CodeDebugErrors = 'none' | 'uncaught' | 'all';
/** How a program is started: its arguments as typed, names added to its environment, a folder in the project to run in. */
export interface CodeDebugHow { args?: string; env?: Record<string, string>; cwd?: string; errors?: CodeDebugErrors }
/** One change of a file, for staging it alone: [first line, count] on each side, lines from 1 (with a count of 0, after that line). */
export interface CodePart { id: string; old: [number, number]; new: [number, number] }
/** A frame of a stopped program's stack: lines from 1; `path` is the project's own when the file is in it. */
export interface CodeDebugFrame { id: number; name: string; path: string | null; line: number; column: number }
/** A scope of a frame; the first one comes opened, with its variables. */
export interface CodeDebugScope { name: string; ref: number; variables?: CodeDebugVariable[] }
/** Where a program stopped and what it holds there. */
export interface CodeDebugStop { reason: string; description?: string | null; thread: number; frames: CodeDebugFrame[]; scopes: CodeDebugScope[] }
/** What happens while a Code project is debugged (`code.onDebug`). */
export type CodeDebugEvent = { project: string } & (
  | { kind: 'started'; adapter: string; file: string }
  | ({ kind: 'stopped' } & CodeDebugStop)
  | { kind: 'continued' }
  | { kind: 'output'; category: string; text: string }
  | { kind: 'breakpoint'; path: string; line: number; verified: boolean }
  | { kind: 'ended'; exitCode: number | null }
);
export type CodeDebugStep = 'continue' | 'next' | 'stepIn' | 'stepOut' | 'pause';
/** A built-in language tool, as found on this computer (`found` names the program, or null with what to install). */
export interface CodeToolRow { name: string; endings: string; uses: string; found: string | null; install: string }
/** A language server or debugger the person added for some file endings. */
export interface CodeOwnTool { kind: 'server' | 'debugger'; name: string; endings: string; command: string; languageId?: string | null; launch?: unknown; found: boolean }
export interface CodeTools { servers: CodeToolRow[]; debuggers: CodeToolRow[]; own: CodeOwnTool[]; /** Extensions installed from Open VSX. */ extensions?: CodeExtension[] }
/** An extension installed from Open VSX: only its snippets and file endings are taken; none of its code runs. */
export interface CodeExtension { id: string; name: string; version: string; description: string; /** What Code takes from it, in a line. */ summary: string }
/** What installed extensions bring for a file's language: a TextMate grammar (as its JSON file has it) and its comments. */
export interface CodeGrammar { language: string; scope?: string; extension?: string; grammar?: unknown; /** From the language's configuration. */ lineComment?: string | null; blockComment?: [string, string] | null }
/** An extension found on Open VSX. */
export interface CodeExtensionFound { id: string; name: string; description: string; version: string | null; downloads: number; installed: boolean }
/** A tool being added: endings as typed (".go .mod"), the command as typed, launch settings as JSON text. */
export interface CodeToolDraft { kind: 'server' | 'debugger'; name: string; extensions: string; command: string; languageId?: string; launch?: string }
/** A passage `code.find` matched: its file, lines (from 1) and code. */
export interface CodeFound { path: string; from: number; to: number; score: number; code: string }
export interface CodeSearchResult { files: { path: string; matches: { line: number; start: number; end: number; text: string }[] }[]; count: number; limited: boolean }
export interface CodeChanged { project: string | null; path: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }
/** A problem a language server found, at lines and UTF-16 columns (as JavaScript counts them). */
export interface CodeProblem { line: number; character: number; endLine: number; endCharacter: number; severity: 'error' | 'warning' | 'info' | 'hint'; message: string; source?: string | null; code?: string | number | null }
export interface CodeProblems { project: string; path: string; items: CodeProblem[] }
/** A completion: `insert` replaces from `from` (or the word before the cursor) to the cursor; `caret` is where the cursor lands in it. */
export interface CodeCompletion { label: string; kind: string; detail?: string | null; documentation?: string | null; insert: string; caret: number | null; filter: string; from: { line: number; character: number } | null }
export interface CodeTextEdit { line: number; character: number; endLine: number; endCharacter: number; text: string }
export interface CodePlace { path: string; line: number; character: number; /** The Code project it is in, when not the one asked about. */ project?: string }
/** What the Code editor asks its language server about a place. */
/** A suggestion as you type, or why there is none: no model running here, or one that cannot fill in code. */
export type CodeSuggestion = { ok: true; text: string } | { ok: false; reason: 'no-model' | 'no-fill' | 'failed'; message: string };
/** A file's blame: each line's commit (short id, "" for a line not committed yet) and each commit's author, time (seconds) and subject. */
export type CodeBlame = { ok: true; lines: string[]; commits: Record<string, { author: string; when: number; subject: string }> };
export interface CodePullSummary { number: number; title: string; author: { login: string }; headRefName: string; isDraft: boolean; updatedAt: string; reviewDecision: string }
export interface CodePull extends CodePullSummary {
  body: string; baseRefName: string; url: string; state: string; additions: number; deletions: number;
  comments: { author: { login: string }; body: string; createdAt: string }[];
  reviews: { author: { login: string }; body: string; state: string; submittedAt: string }[];
  lineComments: { id: number; path: string; line: number | null; body: string; author: string; when: string; replyTo: number | null }[];
  patch: string;
}
export type CodeAsk = 'complete' | 'hover' | 'signature' | 'highlights' | 'definition' | 'typeDefinition' | 'implementation' | 'references' | 'callers' | 'symbols' | 'actions' | 'rename' | 'format' | 'organize' | 'inlayHints' | 'semanticTokens';
/** A symbol found in the project (Go to symbol in project): its name, kind, what it is inside, and its place. */
export type CodeSymbol = CodePlace & { name: string; kind: string; container: string };
/** Which language server answers for a file: none for its language, or one that is not on this computer. */
/** `formatter`: the project's own formatter for the file (Prettier, Ruff, Black), which formats it with or without a server. */
export type CodeLanguage = ({ ok: true; server: string } | { ok: false; none: true } | { ok: false; missing: true; language: string; program: string | null } | { ok: false; failed: true; language: string; program: string; message: string } | NotesFailure) & { formatter?: string; /** Snippets from extensions are offered for this file. */ snippets?: boolean };
/** A quick fix or refactor a language server offers: its title and the changes it makes, file by file. */
export interface CodeAction { title: string; kind: string; preferred: boolean; files: { path: string; edits: CodeTextEdit[] }[] }
/** A call's signature: its label, each parameter as [start, end) in it, the current parameter, and their words. */
export interface CodeSignature { label: string; params: [number, number][]; parameter: number | null; doc: string; parameterDoc: string }
/** An inlay hint: text shown in the line before a place (lines and UTF-16 columns from 0); kind 1 a type, 2 a parameter's name. */
export interface CodeInlayHint { line: number; character: number; label: string; kind: number }
export type CodeAnswer = { ok: true; hints?: CodeInlayHint[]; /** Colours by meaning: [line, start, length (UTF-16), type, modifiers]. */ tokens?: [number, number, number, string, string[]][]; items?: CodeCompletion[]; symbols?: CodeSymbol[]; /** The call the caret is in: its signatures and which one is current; `more` past those listed. */ signatures?: CodeSignature[]; active?: number; more?: number; /** A symbol's uses in the file: [line, character, end line, end character, kind (1 text, 2 read, 3 write)]. */ ranges?: [number, number, number, number, number][]; text?: string; /** Places; for references, each with its line's text. */ places?: (CodePlace & { text?: string })[]; actions?: CodeAction[]; files?: { path: string; edits: CodeTextEdit[] }[]; edits?: CodeTextEdit[]; /** The project's formatter that made `edits`, when one did. */ by?: string } | { ok: false; message?: string; missing?: true; none?: true };
export interface CodeTestsEvent { project: string; running: boolean; result?: CodeTestRun; command?: string; /** The command as run, when a Run button narrowed it to one test. */ ran?: string; by: 'person' | 'assistant' }

/** One check on a pull request (CI), as a person reads it. */
export interface CodeCheck { name: string; state: 'pass' | 'fail' | 'pending'; link: string }

/** `gone` when the project it was for is no longer in its place. */
export interface CodeFailure extends NotesFailure { gone?: boolean }

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface CodeBridge {
  /** The Code app: projects are folders in `code/`; the test command of each is the person's. Only the Tauri shell has it. */
  code?: {
    /** `folder` is where a linked project lives: a folder elsewhere on the computer, opened where it is. */
    projects(): Promise<{ name: string; modified: number; folder?: string }[] | NotesFailure>;
    createProject(name: string): Promise<{ name: string } | NotesFailure>;
    /** Asks the person to choose a folder on this computer and opens it as a project, where it is. */
    openFolder?(): Promise<{ ok: true; name: string } | { ok: false; cancelled: true } | NotesFailure>;
    /** Asks the person where a project's folder is now, once it is gone from its place; `path` is a file it must hold. */
    folderIsAt?(project: string, path: string | null): Promise<{ ok: true; name: string } | { ok: false; cancelled: true } | NotesFailure>;
    /** Asks the person for a folder and writes what was typed in a project's files there, over nothing. */
    saveCopies?(project: string, files: { path: string; text: string }[]): Promise<{ ok: true; at: string; files: number } | { ok: false; cancelled: true } | NotesFailure>;
    /** Takes a linked folder off the list of projects; its files stay where they are. */
    forgetFolder?(project: string): Promise<{ name: string; removed: true } | NotesFailure>;
    /** Copies a repository from its address into a new project (the system's git). */
    clone?(url: string, name?: string): Promise<{ ok: true; name: string } | NotesFailure>;
    tree(project: string): Promise<{ project: string; entries: CodeEntry[]; truncated: boolean } | NotesFailure>;
    read(project: string, path: string): Promise<CodeFile | CodeFailure>;
    /** Refused with `conflict` when the file changed since `base`. */
    save(project: string, path: string, text: string, base: number | null): Promise<{ project: string; path: string; modified: number } | CodeFailure>;
    createFile(project: string, path: string): Promise<{ project: string; path: string; modified: number } | NotesFailure>;
    removeFile(project: string, path: string): Promise<{ project: string; path: string } | NotesFailure>;
    /** The project's folder served on this computer only, for its preview in the Browser beside Code. */
    preview?(project: string): Promise<{ url: string } | NotesFailure>;
    stopPreview?(project: string): Promise<{ ok: true } | NotesFailure>;
    /** Tells the preview's open pages to reload, or to let the person pick an element (`stopPick` ends that); `pages` heard it. */
    previewSay?(project: string, what: 'reload' | 'pick' | 'stopPick'): Promise<{ ok: true; pages: number } | NotesFailure>;
    /** What the preview's pages report: an error, the element picked, a pick given up, a page loaded. */
    onPreview?(listener: (report: CodePreviewReport) => void): () => void;
    testCommand(project: string): Promise<{ command: string | null; suggested: string | null } | NotesFailure>;
    setTestCommand(project: string, command: string): Promise<{ ok: true } | NotesFailure>;
    /** The project's test command; `only` is added to it to run one test (a Run button in the editor's margin). */
    runTests(project: string, only?: string): Promise<CodeTestRun | NotesFailure>;
    /** Stops the person's test run going in the project, with all it started. */
    stopTests?(project: string): Promise<{ ok: true; stopped: boolean } | NotesFailure>;
    /** A command the person typed in the console, run in the project's folder. */
    runCommand(project: string, command: string): Promise<CodeTestRun | NotesFailure>;
    /** Commands left running in the project (a server, a watcher), with what they printed last. */
    processes(project: string): Promise<CodeProcess[]>;
    start(project: string, command: string): Promise<{ id: number } | NotesFailure>;
    stopProcess(id: number): Promise<{ id: number } | NotesFailure>;
    onProcesses(listener: () => void): () => void;
    /** A command run in a project, by the person or (when allowed) by Mobius. */
    onConsole(listener: (event: { project: string; command: string; result: CodeTestRun; by: 'person' | 'assistant' }) => void): () => void;
    /** The project's git state, when it is a repository. */
    git(project: string): Promise<CodeGit | NotesFailure>;
    /** A file as the last commit has it (null when the commit does not have it), for the editor's change marks. */
    gitBase(project: string, path: string): Promise<{ repo: false } | { repo: true; text: string | null } | NotesFailure>;
    /** What changed since the last commit as one diff (new files whole), cut to 20 KB (what one attachment holds), for Review with Mobius. */
    gitDiff?(project: string): Promise<{ repo: false } | { repo: true; diff: string; truncated: boolean } | NotesFailure>;
    /** Local branches, the current one first. */
    branches?(project: string): Promise<{ branches: CodeBranch[] } | NotesFailure>;
    /** Switches to a branch, or starts one from here (`create`); what is not committed comes along, as with git switch.
     * `from` starts the new branch at that commit. */
    switchBranch?(project: string, name: string, create?: boolean, from?: string): Promise<{ ok: true; branch: string } | NotesFailure>;
    /** The branch's commits, newest first; with `path`, only those that changed that file (followed across renames); with
     * `branch`, that branch's commits which the current one does not have, or every branch's when it is `*`. */
    history?(project: string, path?: string, branch?: string): Promise<{ repo: false } | { repo: true; commits: CodeCommit[] } | NotesFailure>;
    /** Who last changed each line of a file as typed now: each line's commit id ("" when not committed yet), and each commit. */
    blame?(project: string, path: string, text: string): Promise<CodeBlame | NotesFailure>;
    showCommit?(project: string, id: string): Promise<{ id: string; message: string; files: { path: string; added: number | null; removed: number | null }[] } | NotesFailure>;
    /** Puts a file back as the last commit has it (a new file is removed). */
    discard?(project: string, path: string): Promise<{ ok: true; path: string } | NotesFailure>;
    /** Searches the project's own files (.gitignore followed). */
    search?(project: string, query: CodeSearchQuery): Promise<CodeSearchResult | NotesFailure>;
    /** Finds code by what it does, from words: the best passages first (no model; ranked on this computer). */
    find?(project: string, words: string, limit?: number): Promise<{ found: CodeFound[] } | NotesFailure>;
    /** Replaces every match in `files` (all the project's when not given): how many, and the files changed. */
    replace?(project: string, query: CodeSearchQuery, replacement: string, files?: string[]): Promise<{ ok: true; count: number; files: string[] } | NotesFailure>;
    /** Runs a notebook cell's code in the notebook's own Python kernel: what it printed, its last value, figures (PNG, base64), an error. */
    notebookRun?(project: string, path: string, code: string): Promise<CodeCellResult | CodeCellFailure>;
    /** Stops the notebook's kernel (and a cell running); the next run starts a new one. */
    notebookStop?(project: string, path: string): Promise<unknown>;
    /** The project's open pull requests, through the person's own GitHub CLI (`missing` when gh is not installed). */
    prList?(project: string): Promise<{ ok: true; prs: CodePullSummary[] } | (NotesFailure & { missing?: true; signedOut?: boolean })>;
    /** One pull request: description, conversation, reviews, line comments and its changes as a patch. */
    prView?(project: string, n: number): Promise<({ ok: true } & CodePull) | NotesFailure>;
    prCheckout?(project: string, n: number): Promise<{ ok: true } | NotesFailure>;
    /** A code task's own git worktree: branch `mobius/<words>` from what is checked out, in a project folder of its own beside this one. */
    taskWorktree?(project: string, words: string): Promise<{ ok: true; project: string; branch: string } | NotesFailure>;
    /** Takes a task's worktree away (only a worktree): what it committed stays on its branch. */
    removeWorktree?(project: string): Promise<{ ok: true } | NotesFailure>;
    /** Pushes the branch checked out and opens a pull request for it, through the person's own GitHub CLI. */
    prCreate?(project: string, title: string, body: string): Promise<{ ok: true; url: string; number: number | null; branch: string } | (NotesFailure & { missing?: true; signedOut?: boolean })>;
    /** The checks on the pull request of the branch checked out. */
    prChecks?(project: string): Promise<{ ok: true; number: number; url: string; state: string; checks: CodeCheck[] } | (NotesFailure & { missing?: true; signedOut?: boolean })>;
    /** A comment on its conversation, or (with `replyTo`) a reply on a line comment's thread. */
    prComment?(project: string, n: number, body: string, replyTo?: number): Promise<{ ok: true } | NotesFailure>;
    /** Local history: each saved version of a file kept on this computer, newest first (`when` in ms). */
    localHistory?(project: string, path: string): Promise<{ ok: true; versions: { when: number; size: number }[] } | NotesFailure>;
    /** One kept version's text. */
    localVersion?(project: string, path: string, when: number): Promise<{ ok: true; text: string } | NotesFailure>;
    /** The project's own tool servers (.vscode/mcp.json, .cursor/mcp.json or .mcp.json) and whether the person allowed them. */
    projectServers?(project: string): Promise<CodeProjectServers | NotesFailure>;
    /** Allows the project's tool servers (while its file stays the same) and starts them. */
    startProjectServers?(project: string): Promise<{ ok: true; started: { name: string; ok: boolean; error?: string }[] } | NotesFailure>;
    /** Stops them and takes the yes back. */
    stopProjectServers?(project: string): Promise<{ ok: true } | NotesFailure>;
    /** A picture in the project, as its type and base64 bytes (up to 20 MB). */
    readImage?(project: string, path: string): Promise<{ ok: true; mime: string; data: string; size: number } | NotesFailure>;
    /** Opens a folder on another machine (over SSH, or in WSL) as a project: copied here, its commands run there, saves written back. */
    remoteOpen?(name: string, kind: 'ssh' | 'wsl', target: string, path: string): Promise<{ ok: true; name: string; remote: string } | NotesFailure>;
    /** Copies a remote project's folder here again, over what is here. */
    remotePull?(project: string): Promise<{ ok: true } | NotesFailure>;
    /** Where a remote project lives (`remote` null for a project on this computer). */
    remoteInfo?(project: string): Promise<{ remote: { kind: string; target: string; path: string } | null; label?: string } | NotesFailure>;
    /** Debugging the project's program (JavaScript, TypeScript, Python, Rust, C, C++), with each file's breakpoints. */
    debugStart?(project: string, path: string, breakpoints: Record<string, CodeBreakpoint[]>, how?: CodeDebugHow): Promise<{ ok: true; adapter: string; breakpoints?: Record<string, CodeBreakpointSet[]> } | (NotesFailure & { missing?: boolean })>;
    /** Debugs a program already running on this computer: Node or Python by its debugger's port, a built program by its process id. */
    debugAttach?(project: string, kind: 'node' | 'python' | 'program', number: number, breakpoints: Record<string, CodeBreakpoint[]>, errors?: CodeDebugErrors): Promise<{ ok: true; adapter: string; breakpoints?: Record<string, CodeBreakpointSet[]> } | (NotesFailure & { missing?: boolean })>;
    /** Changes which errors stop the program being debugged. */
    debugErrors?(project: string, errors: CodeDebugErrors): Promise<{ ok: true } | NotesFailure>;
    debugBreakpoints?(project: string, path: string, breakpoints: CodeBreakpoint[]): Promise<{ ok: true; breakpoints: CodeBreakpointSet[] | null } | NotesFailure>;
    debugStep?(project: string, step: CodeDebugStep): Promise<{ ok: true } | NotesFailure>;
    debugFrame?(project: string, frame: number): Promise<{ ok: true; scopes: CodeDebugScope[] } | NotesFailure>;
    debugVariables?(project: string, ref: number): Promise<{ ok: true; variables: CodeDebugVariable[] } | NotesFailure>;
    debugEvaluate?(project: string, expression: string, frame?: number): Promise<{ ok: true; value: string; ref: number } | NotesFailure>;
    debugState?(project: string): Promise<{ running: false } | { running: true; adapter: string; stopped: CodeDebugStop | null }>;
    debugStop?(project: string): Promise<{ ok: true }>;
    onDebug?(listener: (event: CodeDebugEvent) => void): () => void;
    /** The language servers and debuggers Code uses, and the person's own (`code-tools.json` on this computer). */
    tools?(project: string | null): Promise<CodeTools | NotesFailure>;
    addTool?(tool: CodeToolDraft): Promise<{ ok: true } | NotesFailure>;
    removeTool?(kind: 'server' | 'debugger', name: string): Promise<{ ok: true } | NotesFailure>;
    /** Extensions on Open VSX matching words. */
    extSearch?(query: string): Promise<CodeExtensionFound[] | NotesFailure>;
    /** Downloads an extension (`namespace.name`) and keeps its snippets; none of its code runs. */
    extInstall?(id: string): Promise<{ ok: true; id: string; name: string } | NotesFailure>;
    extRemove?(id: string): Promise<{ ok: true } | NotesFailure>;
    /** The TextMate grammar an installed extension has for a file's language, or null. */
    grammar?(path: string): Promise<CodeGrammar | null | NotesFailure>;
    /** Merges a branch into the current one; with conflicts the merge stays open (`conflicts` files) to settle. */
    merge?(project: string, branch: string): Promise<{ ok: true; conflicts: number } | NotesFailure>;
    /** Finishes the merge (or rebase, cherry-pick) once nothing is in conflict, or gives it up. */
    mergeFinish?(project: string): Promise<{ ok: true; conflicts?: number } | NotesFailure>;
    mergeAbort?(project: string): Promise<{ ok: true } | NotesFailure>;
    /** Stages files for the next commit, as they are now; a commit then takes only what is staged. */
    stage?(project: string, paths: string[]): Promise<{ ok: true } | NotesFailure>;
    /** Takes files out of the next commit again; the files stay as they are. */
    unstage?(project: string, paths: string[]): Promise<{ ok: true } | NotesFailure>;
    /** A file's changes one by one: those that can still be staged, and those that are. */
    parts?(project: string, path: string): Promise<{ ok: true; unstaged: CodePart[]; staged: CodePart[] } | NotesFailure>;
    /** Stages some of a file's changes (`on`), or takes them out of the next commit; named as `parts` gave them. */
    stageParts?(project: string, path: string, ids: string[], on: boolean): Promise<{ ok: true } | NotesFailure>;
    /** Starts a rebase onto a branch, or a cherry-pick or revert of a commit; conflicts stay open to settle, as a merge's do. */
    gitBegin?(project: string, kind: 'rebase' | 'cherry-pick' | 'revert', target: string): Promise<{ ok: true; conflicts: number } | NotesFailure>;
    /** Commits what is staged, or everything changed when nothing is. `amend` adds what is staged to the last commit instead; an empty message then keeps its own. */
    commit(project: string, message: string, amend?: boolean): Promise<{ ok: true; commit: string } | NotesFailure>;
    push(project: string): Promise<{ ok: true; branch: string } | NotesFailure>;
    /** Asks the remote what is new (git fetch); then the branch's state. */
    fetch?(project: string): Promise<CodeGit | NotesFailure>;
    /** Brings in what is new on the remote branch (git pull, merging); conflicts stay open to settle. */
    pull?(project: string): Promise<{ ok: true; conflicts: number } | NotesFailure>;
    /** Puts uncommitted changes aside (git stash, new files too). */
    stash?(project: string, message: string): Promise<{ ok: true } | NotesFailure>;
    /** The changes put aside, newest first. */
    stashes?(project: string): Promise<{ stashes: CodeStash[] } | NotesFailure>;
    /** Brings changes put aside back: `keep` leaves them in the list too. */
    unstash?(project: string, index: number, keep: boolean): Promise<{ ok: true; conflicts: number } | NotesFailure>;
    /** Throws away changes put aside. */
    dropStash?(project: string, index: number): Promise<{ ok: true } | NotesFailure>;
    onChanged(listener: (change: CodeChanged) => void): () => void;
    onTests(listener: (event: CodeTestsEvent) => void): () => void;
    /** Language smarts from a language server on this computer: what a file holds now (opened the first time). */
    lspSync(project: string, path: string, text: string, again?: boolean): Promise<CodeLanguage>;
    /** Stops the project's language servers (another project was opened). */
    lspStop(project: string): Promise<unknown>;
    lspClose(project: string, path: string): Promise<unknown>;
    /** Every problem known in the project, file by file. */
    lspProblems(project: string): Promise<{ path: string; items: CodeProblem[] }[]>;
    lspAsk(project: string, path: string, kind: CodeAsk, line: number, character: number, extra?: string): Promise<CodeAnswer>;
    /** Suggestions as you type: the code the model running on this computer would write between `before` and `after`. */
    suggest(path: string, before: string, after: string): Promise<CodeSuggestion>;
    /** A rename's changes to other files, made on disk. */
    applyEdits(project: string, files: { path: string; edits: CodeTextEdit[] }[]): Promise<{ ok: true; changed: string[] } | NotesFailure>;
    onProblems(listener: (event: CodeProblems) => void): () => void;
  };
}
