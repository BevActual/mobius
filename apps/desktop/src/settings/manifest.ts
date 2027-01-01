export type SectionId = 'connections' | 'general' | 'appearance' | 'model' | 'local' | 'voice' | 'providers' | 'safety' | 'memory' | 'privacy' | 'schedules' | 'foresight' | 'helpers' | 'browser' | 'mail' | 'calendar' | 'contacts' | 'messages' | 'apps' | 'launcher' | 'sync' | 'storage' | 'notifications' | 'sessions' | 'keyboard' | 'extensions' | 'usage' | 'advanced' | 'about';

import { appName, APPS, isInstalled, isListed } from '../apps';
import { APP_SETTINGS } from './app-settings';

export interface SettingRow {
  id: string;
  label: string;
  description: string;
  /** Other words someone might type to find it. */
  keywords: readonly string[];
}

export interface SettingsSubpage { id: string; label: string; rows: readonly SettingRow[]; /** Its rows need no heading: the page's own name says what they are. */ bare?: true; /** The page its heading opens, which then has no row among the links. */ leadsTo?: SectionId }

export interface SettingsSection {
  id: SectionId;
  label: string;
  description: string;
  subpages: readonly SettingsSubpage[];
  /** The group it stands in in the sidebar. A section with a parent has none. */
  group?: string;
  /** The section whose page leads to it: it is a row there, not in the sidebar. */
  parent?: SectionId;
  /** How many of its groups come before the rows that lead to other pages. All of them, unless said: a long list below would hide those rows. */
  linksAfter?: number;
  /** What those rows are, over them. */
  linksLabel?: string;
  /** Other names it is found by (Gateways was Providers). */
  keywords?: readonly string[];
}

const row = (id: string, label: string, description: string, ...keywords: string[]): SettingRow => ({ id, label, description, keywords });

/**
 * Every setting there is, in one place, so the page and the search cannot disagree. The shape follows Hermes's
 * settings: sections with subpages, and each row can be found by search. Only what Mobius really has is listed.
 */
const SECTIONS: readonly SettingsSection[] = [
  {
    id: 'connections',
    label: 'Accounts',
    description: 'Every account Mobius signs in to, in one place. Each app keeps its own options.',
    keywords: ['connections', 'accounts', 'sign in', 'signed in', 'log in'],
    subpages: [
      { id: 'accounts', label: 'Accounts', rows: [
        row('connections', 'Accounts', 'Every account, one row each: Google and Microsoft signed in to once for Calendar and Files, mail, contacts, drives and chat. Which apps each is on for, which need you to sign in again, and Remove.', 'connections', 'accounts', 'google', 'microsoft', 'contacts', 'plans', 'connectors', 'internet accounts', 'gmail', 'outlook', 'icloud', 'fastmail', 'slack', 'teams', 'matrix', 'telegram', 'dropbox', 'onedrive', 'webdav', 's3', 'drive', 'disconnect', 'sign in again', 'connected'),
      ] },
      { id: 'plans', label: 'AI plans and keys', rows: [
        row('plans', 'Plans and keys', 'The AI plans you are signed in to and the services you keep a key for. Each opens in AI services.', 'plans', 'model plans', 'subscription', 'claude', 'chatgpt', 'copilot', 'keys', 'api keys', 'gateways'),
      ] },
      { id: 'connectors', label: 'Connectors', rows: [
        row('connectors', 'Your connectors', 'The connectors Mobius runs, and which need you to sign in again. Each opens in Store.', 'connectors', 'mcp', 'servers', 'store', 'extensions', 'sign in again'),
      ] },
    ],
  },
  {
    id: 'appearance',
    label: 'Appearance',
    description: 'How Mobius looks.',
    subpages: [
      { id: 'theme', label: 'Theme', rows: [row('theme', 'Theme', 'Follow the system (light by day, dark by night), or always use Light, Mid gray, Dark or Cool dark.', 'color', 'colour', 'mode', 'dark', 'light', 'night', 'grey', 'gray', 'mid', 'cool')] },
      { id: 'typography', label: 'Typography', rows: [
        row('ui-zoom', 'Interface zoom', 'Make everything in the window larger or smaller.', 'scale', 'zoom', 'bigger', 'smaller', 'size'),
        row('chat-text', 'Thread text size', 'The size of text in the Mobius panel.', 'conversation', 'font', 'chat', 'text', 'size', 'bigger', 'smaller'),
        row('chat-font', 'Thread font', 'The typeface used for messages.', 'conversation', 'font', 'typeface', 'serif', 'sans', 'monospace', 'mono', 'family'),
      ] },
      { id: 'layout', label: 'Layout', rows: [
        row('sidebar-apps', 'Pinned apps', 'The apps at the top when you press Ctrl+K, in order. Ctrl+1 to Ctrl+9 open the first nine.', 'pin', 'pinned', 'apps', 'go', 'launcher', 'reorder', 'order', 'hide', 'show', 'customise', 'customize', 'ctrl+1', 'shortcut'),
        row('right-sidebar', 'Mobius panel', 'Docked keeps it beside the page. Floating shows it over the page when you move to the edge, and hides it again.', 'floating', 'attached', 'auto hide', 'autohide', 'pinned', 'sidebar', 'overlay', 'right', 'chat panel', 'agent panel', 'docked'),
        row('sidebar-size', 'Mobius panel size', 'Drag the edge of the Mobius panel to resize it, or focus the edge and use the arrow keys. Double-click puts the usual width back.', 'width', 'resize', 'wider', 'narrower', 'reset size'),
        row('density', 'List density', 'How tightly tabs and threads are packed.', 'conversation', 'compact', 'comfortable', 'spacing', 'sidebar', 'dense'),
        row('panel-gaps', 'Panels on the frame', "Each panel is rounded and sits apart from the others on the window's frame. Off puts them flush, with one line between.", 'gaps', 'rounded', 'cards', 'flush', 'frame', 'panels'),
        row('key-hints', 'Key hints', 'A small bar under lists with their most useful keys. It hides itself once you use them.', 'keyboard', 'shortcuts', 'keys', 'hints', 'hint bar'),
      ] },
      { id: 'chat-display', label: 'Thread', rows: [
        row('text-direction', 'Text direction', 'Left to right, right to left, or decided by each message.', 'rtl', 'ltr', 'right to left', 'left to right', 'arabic', 'hebrew', 'bidi', 'direction'),
        row('tool-steps', 'Tool steps', 'Keep finished tool steps in the thread, or show only the ones that need you.', 'conversation', 'hide tool steps', 'tools', 'technical', 'details', 'clutter', 'compact'),
      ] },
    ],
  },
  {
    id: 'model',
    label: 'Models',
    description: 'Which model does which job, and where it runs.',
    keywords: ['ai model', 'ai', 'models', 'capabilities', 'defaults', 'models by task'],
    subpages: [
      { id: 'main', label: 'A model for each job', bare: true, rows: [
        row('chat-model', 'Talk and work', 'The one that answers you and does the work, from your AI services or this computer.', 'chat model', 'model', 'chat model', 'default model', 'which model', 'switch model', 'gpt', 'claude', 'qwen', 'llama'),
        row('quick-model', 'Quick jobs', 'A small, fast model for things like checking a step before it runs.', 'quick model', 'quick', 'fast model', 'small model', 'reviewer', 'smart approval', 'models by task', 'task model', 'cheap model'),
        row('images', 'Pictures', 'Makes pictures for Photo, Design and Slides when you ask.', 'images', 'image generation', 'pictures', 'dall-e', 'gpt image', 'flux', 'generate image', 'art', 'models by task', 'image model'),
        row('video-model', 'Video', 'Makes shots for Video when you ask.', 'video generation', 'generate video', 'shots', 'veo', 'seedance', 'wan', 'grok imagine', 'text to video', 'models by task', 'video model'),
        row('hearing', 'Hearing', 'Listens to recordings when Mobius needs to know how they feel. Off until you choose one.', 'audio understanding', 'listen to music', 'emotion', 'mood', 'gemini audio', 'gpt audio', 'models by task', 'hearing model'),
      ] },
      { id: 'jobs', label: 'Smaller jobs', rows: [
        row('mail-model', 'Sorting mail', 'Which group each mail goes in: with your main model, or one on this computer.', 'sort mail', 'triage', 'inbox', 'models by task', 'local', 'private', 'lab', 'test'),
        row('live-model', 'Live', 'Answers while you talk with Mobius Live. A quick one that can see pictures is best.', 'live model', 'talk', 'voice', 'conversation', 'models by task', 'fast model', 'screen'),
        row('foresight-uses', 'Foresight', 'The model that reads what comes in and writes what is ready.', 'foresight model', 'suggestions', 'models by task'),
      ] },
      { id: 'picks', label: 'How it picks', rows: [
        row('only-here', 'Only this computer', 'No AI model online is asked anything. Models on this computer answer, or Mobius says that none can.', 'local only', 'offline', 'private', 'privacy', 'on device', 'no cloud', 'cloud', 'never send', 'stay on this computer'),
        row('second-model', 'If it is unavailable', 'Another model answers when the first is busy, down or cannot be reached.', 'fallback', 'backup', 'failover', 'second model', 'outage', 'rate limit'),
        row('best-fit', 'Best fit for each question', 'Short questions go to the model for quick jobs, and everything else to the main one.', 'automatic', 'best fit', 'route', 'cheaper', 'faster'),
        row('effort', 'Effort', 'How hard the model is asked to think, if it can. Also in the message box. On Default, a model on this computer answers straight away.', 'reasoning', 'thinking', 'low', 'medium', 'high', 'effort'),
      ] },
      { id: 'here', label: 'Models on this computer', rows: [], leadsTo: 'local' },
    ],
  },
  {
    id: 'local',
    label: 'Models on this computer',
    description: 'Free and private: Mobius runs the model here, and nothing you ask leaves this computer.',
    keywords: ['models', 'free'],
    subpages: [
      { id: 'local', label: 'Models on this computer', rows: [
        row('quick-setup', 'Set up a local model', 'Install the engine, pick a model that fits, download it and start it, in one step.', 'quick', 'setup', 'easy', 'automatic', 'guided', 'wizard', 'local', 'offline', 'private'),
        row('hardware', 'Your computer', 'The graphics card and memory models have to fit in.', 'gpu', 'vram', 'graphics', 'memory', 'ram', 'nvidia'),
        row('engine', 'Engine', 'The program that runs models: llama.cpp, in the build for your graphics card.', 'llama.cpp', 'llama-server', 'cuda', 'vulkan', 'install', 'update', 'gpu', 'runtime'),
        row('running', 'Running now', 'The model running here now.', 'llama', 'llama.cpp', 'stop', 'server', 'local', 'runtime'),
        row('context-size', 'Context size', 'How much text a local model keeps in view. More uses more graphics memory.', 'context length', 'context window', 'tokens', 'ctx', 'memory', 'vram'),
        row('rest', 'Rest when unused', 'When a local model nobody uses frees the graphics memory. It loads again when you ask something.', 'unload', 'idle', 'keep loaded', 'vram', 'gpu', 'game', 'free memory'),
        row('local-models', 'On this computer', 'Models you have downloaded. Run one to use it for Mobius.', 'gguf', 'run', 'files', 'offline', 'private'),
        row('find-models', 'Find models', 'Search Hugging Face, or let Mobius suggest what will run well here, and download one.', 'download', 'search', 'recommend', 'suggest', 'huggingface', 'hugging face', 'gguf'),
      ] },
    ],
  },
  {
    id: 'voice',
    label: 'Voice',
    description: 'How Mobius hears you, and how it sounds.',
    keywords: ['models', 'speech', 'talk'],
    subpages: [
      { id: 'devices', label: 'Microphone and speaker', rows: [
        row('voice-microphone', 'Microphone', 'Used for talking, dictation, meetings and recordings.', 'mic', 'input', 'headset', 'device', 'microphone'),
        row('voice-speaker', 'Speaker', 'What Mobius\'s voice comes from.', 'output', 'headphones', 'device', 'speakers', 'earphones'),
      ] },
      { id: 'speaking', label: 'Speaking', rows: [
        row('speak-pick', 'Voice', 'Pick how Mobius sounds. Pressing a voice plays it.', 'voice', 'voices', 'speaker', 'narrator', 'man', 'woman', 'sample', 'my voices'),
        row('speak-new', 'New voice', 'Describe a voice, or copy one from a recording.', 'custom voice', 'make a voice', 'describe a voice', 'clone', 'copy', 'record', 'recording', 'character', 'villain'),
        row('speak-with', 'Speak with', 'Text to speech: Mobius\'s own voice on this computer for free, a speech server you run, ElevenLabs, or off.', 'text to speech', 'tts', 'kokoro', 'read aloud', 'voice', 'speak', 'elevenlabs', 'local', 'listen'),
        row('speak-device-model', 'Voice on this computer', 'Mobius\'s voice reads expressions and can be tuned; Supertonic is the lighter; Kokoro the plainest.', 'mobius voice', 'chatterbox', 'nano', 'expressive', 'supertonic', 'kokoro', 'voice', 'model', 'memory', 'languages'),
        row('speak-device', 'Voice on this computer, set up', 'Free and private: a one-time download, then nothing read aloud leaves this computer.', 'supertonic', 'kokoro', 'on device', 'offline', 'free', 'private', 'download', 'sherpa-onnx', 'local', 'remove', 'read aloud'),
        row('speak-studio', 'Studio voice on this computer', 'One natural voice, made for Mobius, on an NVIDIA card. It loads when first used and rests after two quiet minutes.', 'studio', 'moss', 'natural', 'realistic', 'high quality', 'nvidia', 'gpu', 'on device', 'free', 'private', 'download'),
        row('speak-tune', 'Voice box', 'Tune how Mobius\'s voice speaks and sounds: expression, pitch range, pauses, pitch, size, tone, breath, presence, room.', 'voice box', 'tune', 'pitch', 'tone', 'warm', 'bright', 'breath', 'breathy', 'expressive', 'expression', 'lively', 'monotone', 'animated', 'pauses', 'deep', 'size', 'reverb', 'room', 'broadcast', 'radio', 'customize', 'custom voice'),
        row('speak-check', 'Listen back before speaking', 'Mobius\'s voice listens to each line before playing it and reads it again if a word came out wrong.', 'listen back', 'check', 'mistakes', 'wrong words', 'mumble', 'slips', 'accuracy', 'clear'),
        row('speak-model', 'Voice model', 'The model asked for when speaking.', 'kokoro', 'model', 'tts model'),
        row('speak-voice', 'Voice name', 'The voice to speak with: one of Kokoro\'s on this computer, or a name the server knows.', 'british', 'american', 'accent'),
        row('speak-url', 'Speech server on this computer', 'Its address, in OpenAI\'s audio format, as Kokoro serves it.', 'url', 'address', 'kokoro', 'speech server'),
        row('speak-fallback', 'If that cannot speak', 'What to try next.', 'fallback', 'backup', 'second'),
        row('speak-speed', 'Speed', 'How fast the voice speaks, and Hear it to try the voice.', 'speed', 'pace', 'rate', 'faster', 'slower', 'preview', 'hear'),
        row('speak-say-as', 'Say words as', 'Names and words the voice gets wrong, with how to say them.', 'pronunciation', 'pronounce', 'say as', 'names', 'words', 'dictionary', 'lexicon'),
        row('read-aloud', 'Read replies aloud', 'Automatic speaks when you speak and stays quiet when you type; or always, or never.', 'speak out loud', 'be quiet', 'silent', 'mute', 'automatic', 'read aloud', 'speak replies', 'tts', 'voice', 'listen to replies'),
        row('speak-test', 'Try speaking', 'Ask the chosen server whether it answers.', 'test', 'check', 'try'),
      ] },
      { id: 'listening', label: 'Listening', rows: [
        row('listen-with', 'Listen with', 'Speech to text: Whisper on this computer for free, the chat model\'s server, a speech server you run, or ElevenLabs.', 'dictation', 'dictate', 'speech to text', 'stt', 'whisper', 'faster-whisper', 'transcribe', 'microphone', 'mic', 'elevenlabs', 'local'),
        row('listen-device', 'Listening on this computer', 'Free and private: a one-time download, then nothing you say leaves this computer.', 'moonshine', 'whisper', 'parakeet', 'on device', 'offline', 'free', 'private', 'download', 'sherpa-onnx', 'local', 'remove'),
        row('listen-accuracy', 'Accuracy', 'Moonshine is the quickest and lightest. Most accurate is Parakeet, with 25 languages.', 'moonshine', 'whisper', 'base', 'small', 'parakeet', 'model', 'meetings', 'quality', 'languages'),
        row('listen-speakers', 'Who spoke, in meeting notes', 'A meeting\'s transcript reads in turns, Speaker 1, Speaker 2 and on.', 'speakers', 'speaker labels', 'diarization', 'who said what', 'meeting', 'transcript', 'pyannote'),
        row('listen-model', 'Speech model', 'The model asked for when you dictate.', 'whisper', 'whisper-1', 'model', 'dictation model'),
        row('listen-url', 'Speech server on this computer', 'Its address, in OpenAI\'s audio format, as faster-whisper serves it.', 'url', 'address', 'faster-whisper', 'speech server'),
        row('listen-fallback', 'If that cannot listen', 'What to try next.', 'fallback', 'backup', 'second'),
        row('listen-test', 'Try listening', 'Ask the chosen server whether it answers.', 'test', 'check', 'try'),
        row('listen-start-word', 'Start Mobius Live by saying “Hey Mobius”', 'Mobius listens for its name while Live is off, on this computer only.', 'wake word', 'hey mobius', 'hands-free', 'hands free', 'start word', 'live', 'voice', 'always listening'),
      ] },
    ],
  },
  {
    id: 'providers',
    label: 'AI services',
    description: 'Sign in to a plan you have, or add a key for any service.',
    keywords: ['providers', 'provider', 'gateway', 'gateways', 'connect', 'elevenlabs'],
    subpages: [
      { id: 'keys', label: 'AI services', rows: [
        row('provider-keys', 'Your AI services', 'One key per service, kept in the system\'s secret store and never shown again. A key is only ever sent to its own service. Use a provider to switch Mobius to it.', 'keys', 'credentials', 'accounts', 'sign in', 'oauth', 'switch provider', 'services', 'claude', 'gpt', 'grok', 'openrouter', 'groq', 'mistral', 'deepseek', 'together', 'fireworks', 'hugging face', 'gemini', 'cerebras', 'perplexity', 'cohere', 'kimi', 'moonshot', 'qwen', 'glm', 'nvidia'),
        row('custom-server', 'Custom server', 'Any server that speaks the OpenAI chat format, at an address you give.', 'custom', 'server', 'address', 'url', 'endpoint', 'self hosted', 'openai compatible'),
        row('saved-servers', 'Saved servers', 'Keep model servers under a name and switch between them.', 'servers', 'switch', 'address', 'name'),
        row('provider', 'Service', 'Pick a service to fill in its server address.', 'openai', 'openrouter', 'anthropic', 'claude', 'gemini', 'google', 'groq', 'deepseek', 'mistral', 'ollama', 'lm studio', 'cloud', 'service', 'preset'),
        row('endpoint', 'Server address', 'Where the model is. Any server that speaks the OpenAI chat format works, including local ones.', 'url', 'endpoint', 'local', 'host'),
        row('model-name', 'Model', 'The model name to ask for.', 'name', 'qwen', 'gpt'),
        row('api-key', 'API key', 'Stored encrypted by your system when it can. It is never shown again.', 'key', 'secret', 'token', 'password', 'credential'),
        row('fallback', 'If a custom server is unavailable', 'A model at another address, for when your own server cannot be reached.', 'fallback', 'backup', 'failover', 'retry', 'second model', 'outage', 'rate limit'),
        row('instructions', 'Instructions', 'Extra instructions Mobius always follows.', 'system prompt', 'persona', 'personality'),
      ] },
    ],
  },
  {
    id: 'safety',
    label: 'What Mobius can do',
    description: 'How much Mobius does before it asks you, and a record of what it did.',
    keywords: ['approvals', 'safety', 'approvals and safety', 'permissions'],
    linksAfter: 2,
    linksLabel: 'On its own',
    subpages: [
      { id: 'approvals', label: 'Permission', rows: [
        row('approval-mode', 'Permission', 'How much Mobius does without asking: Ask me first, Show me first, Go ahead or Auto.', 'permission', 'ask me first', 'show me first', 'go ahead', 'ask each time', 'review changes', 'apply changes', 'auto', 'approval mode', 'smart approvals', 'manual', 'smart', 'off', 'yolo', 'permissions', 'prompts', 'confirm', 'ask', 'guardian', 'reviewer'),
      ] },
      { id: 'differs', label: 'Where it differs', rows: [
        row('app-access', 'What Mobius may do in each app', 'For the browser, notes and tasks: off, ask first, read without asking, or act without asking. Risky actions still ask.', 'per app', 'autonomy', 'access', 'permissions', 'browser', 'notes', 'tasks', 'off limits', 'read', 'act'),
        row('website-use', 'Fill in, tick and click on websites', 'Ask once for each site and job, or every time.', 'website', 'websites', 'web', 'forms', 'fill in', 'click', 'job', 'browser'),
        row('website-rules', 'Websites with their own rule', 'Ask every time on one website, or only let Mobius look at it.', 'website', 'bank', 'block a site', 'only look', 'site rule', 'never on'),
        row('computer-use', 'Other programs on this computer', 'Let Mobius read and use other programs\u2019 windows. Sending, paying and deleting still ask. Off until you turn it on, here or with the screen button beside the message box.', 'computer use', 'control the computer', 'other apps', 'programs', 'windows', 'desktop', 'skydive', 'operator'),
      ] },
      { id: 'kept', label: 'Always allowed and always asked', rows: [
        row('always-allowed', 'Always allowed', 'Actions you chose to always allow. Remove one to be asked again.', 'revoke', 'permissions', 'grants', 'remove', 'allow'),
        row('each-time', 'Asked every time', 'Some actions can only ever be allowed one use at a time.', 'once', 'command', 'delete', 'secrets', 'click', 'type'),
      ] },
      { id: 'activity', label: 'What it did', rows: [row('activity-log', 'Activity log', 'A record of what was asked, allowed and run. It never contains what was typed or read.', 'log', 'history', 'audit', 'events', 'record')] },
    ],
  },
  {
    id: 'browser',
    label: 'Browser',
    description: 'What Mobius may do in the browser.',
    subpages: [
      { id: 'general', label: 'General', rows: [
        row('default-browser', 'Default browser', 'Make Mobius the browser links from other programs open in.', 'default browser', 'default apps', 'open links', 'http', 'https', 'chrome', 'edge', 'replace chrome'),
        row('rest-tabs', 'Rest idle tabs', 'Pages you have not looked at for two hours give their memory back until you open them again.', 'memory', 'ram', 'sleeping tabs', 'memory saver', 'idle', 'unused tabs', 'discard', 'slow'),
        row('default-zoom', 'Page zoom', 'How big pages are shown, for sites you have not zoomed yourself.', 'zoom', 'page size', 'text size', 'magnify', 'bigger', 'smaller', 'percent'),
        row('spellcheck', 'Spelling', 'Underline misspelled words in what you type into web pages, in the languages you choose.', 'spell check', 'spellcheck', 'spelling', 'dictionary', 'languages', 'typos'),
      ] },
      { id: 'privacy', label: 'Privacy', rows: [
        row('block-ads', 'Block ads and trackers', 'Pages load without adverts and without what follows you from site to site.', 'ad blocker', 'adblock', 'adverts', 'advertising', 'trackers', 'tracking', 'easylist', 'ublock', 'pop-ups'),
        row('third-party-cookies', 'Block third-party cookies', 'Sites cannot use cookies inside other sites, which is how adverts follow you around the web.', 'cookies', 'third party', 'tracking', 'trackers', 'adverts', 'ads', 'cross-site'),
        row('https-only', 'Always use secure connections', 'Open every page over https, with a warning before a site that does not have it.', 'https only', 'https-first', 'secure', 'encryption', 'http', 'insecure', 'padlock'),
        row('clear-on-exit', 'Clear cookies and site data when Mobius closes', 'Sign out of every site and forget what sites stored each time you close Mobius.', 'clear on exit', 'delete cookies', 'forget', 'sign out', 'site data', 'on close'),
        row('clear-data', 'Clear browsing data', 'Remove cookies and site data, cached files, and the pages you visited.', 'clear browsing data', 'delete cookies', 'clear cache', 'cached files', 'site data', 'wipe', 'reset'),
      ] },
      { id: 'downloads', label: 'Downloads', rows: [
        row('download-folder', 'Save downloads in', 'The folder files from web pages go to.', 'downloads folder', 'download location', 'save to', 'where downloads go'),
        row('ask-where', 'Ask where to save each file', 'Choose the folder and name each time you download something.', 'save as', 'ask where', 'choose folder', 'download prompt'),
      ] },
      { id: 'sites', label: 'Sites', rows: [
        row('allowed-sites', 'Allowed sites', 'Sites Mobius may open without asking. Remove one to be asked again.', 'websites', 'domains', 'origins', 'navigate', 'revoke'),
        row('site-permissions', 'Camera, microphone and more', 'Sites you allowed on every visit to use your camera, microphone, screen, location or notifications.', 'camera', 'microphone', 'webcam', 'mic', 'screen sharing', 'location', 'notifications', 'site permissions', 'allow', 'block', 'forget'),
      ] },
      { id: 'network', label: 'Network', rows: [row('private-addresses', 'Local addresses', 'Let Mobius use addresses on this computer or your local network. Off by default, so a web page cannot steer it at your router or a local service.', 'local network', 'localhost', 'private', 'lan', 'intranet', '127.0.0.1', '192.168', 'router', 'ssrf', 'security')] },
      { id: 'bookmarks', label: 'Bookmarks', rows: [row('bring-over', 'Bring over from another browser', 'Copy bookmarks and history from Chrome, Edge or Brave on this computer.', 'import', 'chrome', 'edge', 'brave', 'switch browser', 'bring over', 'migrate', 'history'), row('saved-pages', 'Bookmarks', 'Pages you saved with the star next to the address, by folder, and the bookmarks bar.', 'bookmarks', 'favourites', 'favorites', 'saved pages', 'star', 'remove bookmark', 'bookmarks bar', 'bookmark folders', 'bookmarks manager', 'organize bookmarks')] },
      { id: 'history', label: 'History', rows: [
        row('keep-history', 'Keep browsing history', 'Remember the pages you visit, on this computer only.', 'browsing history', 'remember', 'pages visited', 'privacy', 'off'),
        row('history-list', 'Pages you visited', 'Search the pages you visited, remove one, or clear them all.', 'browsing history', 'clear history', 'search history', 'delete', 'visited'),
      ] },
    ],
  },
  // Apps: one page per app you added, with its own options (app-settings.ts) and what Mobius may do in it.
  {
    id: 'apps',
    label: 'Apps',
    description: 'Choose one for its options, its accounts and what Mobius may do in it.',
    keywords: ['app settings', 'app options', 'preferences', 'per app'],
    subpages: [
      { id: 'list', label: 'Apps', rows: [
        row('app-list', 'Apps', 'One page per app: its options, what Mobius may do in it, and where its accounts are.', 'apps', 'app settings', 'options', 'preferences', 'calendar', 'docs', 'notes', 'code', 'files', 'reader'),
      ] },
    ],
  },
  // Mail: its accounts live here, so the Mail app's sidebar holds only mail.
  {
    id: 'mail',
    label: 'Mail',
    description: 'The accounts Mail reads and sends from.',
    subpages: [
      { id: 'accounts', label: 'Accounts', rows: [row('mail-accounts', 'Mail accounts', 'Add a mail account, or remove one. Its mail stays with your provider.', 'email', 'imap', 'smtp', 'icloud', 'gmail', 'fastmail', 'yahoo', 'app password', 'add account', 'remove account')] },
    ],
  },
  // Calendar: its accounts live here, so the Calendar app's sidebar holds only calendars.
  {
    id: 'calendar',
    label: 'Calendar',
    description: 'The calendars Calendar reads from elsewhere.',
    subpages: [
      { id: 'accounts', label: 'Accounts', rows: [row('calendar-accounts', 'Calendar accounts', 'Subscribe to a calendar link, or connect iCloud, Fastmail or Nextcloud. Refresh or remove one.', 'calendar', 'caldav', 'subscribe', 'webcal', 'ics', 'icloud', 'fastmail', 'nextcloud', 'google calendar', 'outlook', 'add account', 'remove account', 'refresh')] },
    ],
  },
  // Contacts: address books on a CardDAV server (iCloud, Fastmail, Nextcloud), each kept in step with its folder.
  {
    id: 'contacts',
    label: 'Contacts',
    description: 'The address books Contacts keeps in step with a server.',
    subpages: [
      { id: 'accounts', label: 'Accounts', rows: [row('contacts-accounts', 'Contacts accounts', 'Connect iCloud, Fastmail or Nextcloud contacts with an app password, or remove an account. Its cards stay here and on the server.', 'contacts', 'address book', 'carddav', 'vcard', 'icloud', 'fastmail', 'nextcloud', 'people', 'add account', 'remove account')] },
    ],
  },
  // Sync: every app's files kept the same on every computer, by one switch (docs/design/one-switch.md) or through a
  // Mobius server someone runs (docs/design/mobius-server.md).
  {
    id: 'sync',
    label: 'Computers and phones',
    description: 'Your files the same on every computer you use, and the phones you connect.',
    keywords: ['sync', 'sync and backup', 'server', 'phone', 'devices', 'computers', 'mobius server', 'self-hosted', 'end-to-end', 'encrypted'],
    subpages: [
      { id: 'computers', label: 'Your computers', rows: [
        row('in-step', 'Keep my computers in step', 'Keep the same files on every computer you use, with no account and no server to set up. How it is going, Sync now and Pause.', 'sync', 'devices', 'computers', 'laptop', 'same files', 'pause', 'sync now', 'encrypted'),
        row('join', 'Join with a code', 'Type the code your other computer shows, so this one is kept in step too.', 'join', 'code', 'another computer', 'laptop'),
        row('computers', 'Your computers', 'The computers kept in step: when each was last here, and remove one or leave.', 'devices', 'list', 'remove', 'leave', 'disconnect'),
        row('add-computer', 'Add a computer', 'Show a code to type on another computer. It works once, for ten minutes.', 'pairing code', 'pair', 'add computer', 'another computer', 'laptop', 'link'),
        row('phones', 'Phones', 'Connect a phone to see what waits, ask Mobius and send it photos and voice notes, or remove one.', 'phone', 'mobile', 'iphone', 'android', 'qr', 'scan', 'code', 'camera', 'connect a phone', 'home screen'),
      ] },
      { id: 'server', label: 'Other people and servers', rows: [
        row('team', 'Team', 'Sign in to your team on its Mobius server with email and password, make a team, or join one from an invitation. Admins invite people, change who is an admin and remove people.', 'team', 'account', 'sign in', 'log in', 'email', 'password', 'organization', 'company', 'invite', 'admin', 'members', 'people', 'sign out'),
        row('shared-folders', 'Shared folders', 'Share a folder with other people through your Mobius server, invite them with a link, see who is in it, or join a folder from a link someone sent you.', 'share', 'sharing', 'shared folder', 'invite', 'link', 'collaborate', 'co-edit', 'people', 'join', 'leave'),
        row('server-sync', 'A server somewhere else', 'Sync through a Mobius server you or someone you trust runs: its address and an invite code on the first computer, a pairing code or the recovery key on the others.', 'mobius server', 'server', 'self-hosted', 'set up', 'pause', 'sync now', 'encrypted'),
        row('pair-computer', 'Add a computer through the server', 'Show a one-time pairing code to type on another computer so it syncs through the same server.', 'pairing code', 'pair'),
        row('recovery-key', 'Recovery key', 'The key that opens your synced files, to type on another computer or keep safe.', 'recovery', 'key', 'another computer', 'backup'),
        row('turn-off', 'Turn off sync', 'Stop syncing on this computer and forget the key. Files stay.', 'turn off', 'stop', 'disconnect', 'remove'),
      ] },
    ],
  },
  {
    id: 'storage',
    label: 'Storage and backup',
    description: 'What Mobius keeps on this computer, and a copy of it somewhere safe.',
    keywords: ['disk', 'space', 'backup', 'sync and backup'],
    subpages: [
      { id: 'space', label: 'What takes space', rows: [
        row('space-models', 'Models on this computer', 'How much of the disk the downloaded models take.', 'disk', 'size', 'free up space', 'full', 'download'),
        row('space-files', 'Your files', 'How much of the disk your files take, and the largest of them.', 'disk', 'size', 'free up space', 'largest', 'big files'),
        row('space-media', 'Recordings and renders', 'How much of the disk recordings, music and films take, and the largest of them.', 'disk', 'size', 'free up space', 'largest', 'video', 'audio'),
        row('space-web', 'Web pages and previews', 'Kept so pages open quickly. After clearing it you are still signed in.', 'disk', 'cache', 'clear cache', 'free up space'),
        row('space-trash', 'Trash', 'How much of the disk deleted files still take, and emptying it.', 'disk', 'empty trash', 'deleted', 'free up space'),
        row('space-other', 'Threads and earlier versions', 'How much of the disk threads, mail and earlier versions of files take.', 'disk', 'history', 'checkpoints', 'database'),
      ] },
      { id: 'everything', label: 'Backup', rows: [
        row('back-up-all', 'Back up everything', 'Files, threads, accounts\u2019 settings and what Mobius remembers, every night or every week. Never passwords or keys.', 'backup', 'back up', 'copy', 'nightly', 'safe', 'lost', 'disk'),
        row('back-up-to', 'Where', 'The drive or folder the backup is kept on.', 'backup drive', 'folder', 'external drive', 'usb', 'location'),
        row('go-back', 'Go back to a backup', 'See what is in it first. Nothing is replaced until you say so.', 'restore', 'recover', 'get back', 'undo', 'earlier', 'new computer', 'move to a new computer'),
      ] },
      { id: 'backup', label: 'Settings only', rows: [
        row('back-up', 'Backup file', 'Save everything set in Settings as one file in Files › Exports, or load one saved before. Keys and passwords are never in it.', 'backup', 'export', 'import', 'save settings', 'load settings', 'move to a new computer', 'sync'),
        row('reset-settings', 'Reset to defaults', 'Put every setting back as it came. Your files, threads, accounts, keys and mail signatures stay.', 'conversation', 'reset', 'defaults', 'factory', 'start over', 'restore defaults'),
      ] },
    ],
  },
  // Messages: the chat accounts it reads and sends through as you.
  {
    id: 'messages',
    label: 'Messages',
    description: 'The chat accounts Messages reads and sends through.',
    subpages: [
      { id: 'accounts', label: 'Accounts', rows: [row('messages-accounts', 'Message accounts', 'Sign in to Slack, or remove a workspace. Its messages stay on Slack.', 'slack', 'chat', 'workspace', 'sign in', 'add account', 'remove account')] },
    ],
  },
  {
    id: 'schedules',
    label: 'Schedules',
    description: 'Things to ask Mobius at a time of day.',
    subpages: [
      { id: 'scheduled', label: 'Scheduled', rows: [
        row('schedules', 'Scheduled requests', 'Ask Mobius something at a time of day, on the days you choose. Each run is a new thread, and it asks before acting as usual.', 'conversation', 'schedule', 'cron', 'every day', 'weekdays', 'morning brief', 'daily', 'recurring', 'automation', 'timer'),
      ] },
      { id: 'brief', label: 'Morning brief', rows: [
        row('morning-brief', 'Morning brief', 'Each morning after 5, Mobius writes what the day holds on the Desk: tasks due, events and mail waiting. It only reads to do it. Play reads it aloud.', 'brief', 'daily', 'digest', 'summary', 'today', 'inbox', 'check in', 'morning'),
      ] },
    ],
  },
  {
    id: 'helpers',
    label: 'Sorting and finding',
    description: 'Small helpers that run on this computer.',
    keywords: ['sort', 'inbox', 'small models', 'on this computer', 'private'],
    subpages: [
      { id: 'email', label: 'Email', rows: [
        row('sort-mail', 'Sort email as it arrives', 'What needs an answer comes first, in Mail and on the Desk. Nothing is archived, answered or deleted.', 'triage', 'inbox', 'needs an answer', 'automatic', 'priority'),
        row('sort-reader', 'Who reads the unsure ones', 'The model for sorting mail. One that runs online is sent those emails.', 'model', 'online', 'private'),
        row('sort-learn', 'Learn from what I move', 'What it learns stays on this computer, and can be cleared.', 'learning', 'forget', 'clear', 'consent'),
      ] },
      { id: 'finding', label: 'Finding', rows: [
        row('find-meaning', 'Documents and notes by meaning', 'Notes, documents and decks are found when they say it in other words. Read on this computer.', 'search', 'semantic', 'other words', 'similar'),
        row('find-photos', 'Photos by what is in them', 'Type what is in a photo, such as boats on the water. Looked at on this computer.', 'search', 'pictures', 'image search', 'things', 'places'),
      ] },
    ],
  },
  {
    id: 'foresight',
    label: 'Foresight',
    description: 'Mobius gets a few things ready before you ask. You edit, keep or discard them on the Desk.',
    keywords: ['proactive', 'suggestions', 'ahead', 'before you ask', 'ideas', 'check in'],
    subpages: [
      { id: 'foresight', label: 'Foresight', rows: [
        row('foresight', 'Get things ready', 'Looks each morning and when new mail comes, while Mobius is open. Never sends, pays or deletes.', 'on', 'off', 'automatic', 'turn off'),
        row('foresight-most', 'At most each day', 'Fewer when there is little worth it', 'how many', 'how often', 'number', 'limit'),
      ] },
      { id: 'looks', label: 'What it looks at', rows: [
        row('foresight-mail', 'Mail', 'Promises you made, and questions waiting for you', 'email', 'read'),
        row('foresight-calendar', 'Calendar', 'Meetings with nothing prepared', 'events', 'brief'),
        row('foresight-money', 'Finance', 'Bills that went up or were charged twice', 'money', 'subscriptions', 'price'),
        row('foresight-messages', 'Messages', 'Questions people asked you directly', 'chat', 'slack'),
        row('foresight-pages', 'Notes, Docs and Tasks', 'Read only to get something ready', 'documents', 'pages'),
      ] },
      { id: 'model', label: 'Which model', rows: [
        row('foresight-model', 'Which model', 'From any service you have or on this computer, and about what a month comes to.', 'provider', 'local', 'cost', 'price'),
        row('foresight-reads', 'Reads what comes in', 'Any model from any service you have.', 'small model', 'provider'),
        row('foresight-writes', 'Writes what is ready', 'A stronger one writes better.', 'writer', 'provider'),
        row('foresight-stop', 'Stop for the month at', 'The most it may spend in a month.', 'budget', 'cost', 'limit', 'dollars', 'spending'),
      ] },
      { id: 'learned', label: 'What it has learned to leave out', rows: [row('foresight-learned', 'What Foresight has learned', 'From what you discarded and changed, with a way to remove each.', 'discard', 'less', 'forget')] },
      { id: 'last', label: 'Last looked', rows: [row('foresight-last', 'When Foresight last looked', 'What it read, what came of it and what it cost, and Look now.', 'activity', 'history', 'look now')] },
      { id: 'once', label: 'Change it once', rows: [row('change-once', 'Change it once', 'When you change a date, a price or a name in Docs, Notes or Slides, Mobius offers the other places that still have the old one. It looks on this computer, without a model, and changes nothing until you keep it.', 'follow', 'same date', 'everywhere', 'update', 'places', 'proactive', 'suggestions')] },
      { id: 'second', label: 'Second look', rows: [row('second-look', 'Second look', 'Before a message is sent or a document is exported or printed, Mobius says what does not add up: a day, a number or an amount your own files have differently, a time you are busy, a missing attachment. It looks on this computer, without a model, and changes nothing until you press it.', 'before send', 'check', 'attachment', 'mistake', 'share', 'proactive', 'suggestions')] },
    ],
  },
  {
    id: 'notifications',
    label: 'Notifications',
    description: 'When Mobius may tell you something while you are in another window.',
    subpages: [
      { id: 'alerts', label: 'Alerts', rows: [
        row('notify-needs-you', 'When it needs you', 'Tell me when Mobius is waiting for my answer.', 'notify me', 'alerts', 'approval', 'waiting', 'banner', 'do not disturb'),
        row('notify-finished', 'When a request finishes', 'Tell me when Mobius has finished or has stopped because of a problem.', 'notify me', 'alerts', 'done', 'complete', 'failed', 'do not disturb'),
        row('quiet-hours', 'Quiet hours', 'No notifications between these times, except when Mobius is about to go ahead on its own.', 'do not disturb', 'focus', 'night', 'sleep', 'schedule', 'silence', 'quiet time'),
      ] },
      { id: 'by-app', label: 'By app', rows: [
        row('notify-calendar', 'Calendar', 'When an event’s alert comes, with a sound, without one or not at all.', 'alerts', 'events', 'reminder', 'notifications'),
        row('notify-mail', 'Mail', 'When mail comes, from people in your contacts or from everyone.', 'alerts', 'new mail', 'email', 'contacts', 'notifications'),
        row('notify-messages', 'Messages', 'When a message comes, in every conversation or only to you.', 'alerts', 'chat', 'mentions', 'direct', 'notifications'),
        row('notify-tasks', 'Tasks', 'When a task with a time is due.', 'alerts', 'reminder', 'due', 'notifications'),
        row('notify-downloads', 'Browser', 'When a download finishes.', 'alerts', 'downloads', 'file', 'do not disturb', 'notifications'),
        row('notify-money', 'Finance', 'When something you asked to be told about happens.', 'alerts', 'rules', 'prices', 'notifications'),
      ] },
      { id: 'sounds', label: 'Sounds', rows: [
        row('mute-sounds', 'Mute notification sounds', 'Notifications arrive without a sound.', 'mute sounds', 'silence', 'quiet', 'chime', 'audio'),
      ] },
    ],
  },
  {
    id: 'sessions',
    label: 'Threads',
    description: 'Your saved threads.',
    subpages: [
      { id: 'saved', label: 'Saved', rows: [
        row('saved-conversations', 'Saved threads', 'Open or delete earlier threads.', 'conversation', 'sessions', 'chats', 'history', 'delete conversation', 'remove'),
        row('data-location', 'Where they are kept', 'Threads are stored on this computer.', 'conversation', 'folder', 'storage', 'disk', 'path'),
      ] },
    ],
  },
  // The launcher (Ctrl+K, and from anywhere): its keys, clipboard history, and everything made in it.
  {
    id: 'launcher',
    label: 'Launcher',
    description: 'Find, open and ask anything with one key. Quicklinks, snippets, commands and aliases are made in the launcher; manage them here.',
    keywords: ['go', 'command bar', 'spotlight', 'alfred'],
    subpages: [
      { id: 'keys', label: 'Keys', rows: [row('launcher-keys', 'Keys', 'The keys that open the launcher, in Mobius and over any app.', 'ctrl+k', 'hotkey', 'open launcher')] },
      { id: 'widgets', label: 'Widgets', rows: [row('launcher-widgets', 'Widgets', 'Small cards at the top of the launcher while nothing is typed: the next event, tasks due today, unread mail and model usage. Turn each on or off and set the order.', 'widget', 'next event', 'agenda', 'due today', 'unread', 'usage', 'tokens', 'dashboard')] },
      { id: 'fallbacks', label: 'Fallbacks', rows: [
        row('launcher-fallbacks', 'When nothing matches', 'What the launcher offers when nothing in your apps matches what you typed: ask Mobius, search the web, or a quicklink. Turn each on or off and set the order; Enter runs the first.', 'launcher fallbacks', 'no results', 'web search', 'default action'),
        row('search-engine', 'Search engine', 'The engine Search the web uses.', 'google', 'duckduckgo', 'bing', 'brave', 'kagi', 'ecosia', 'web search'),
        row('address-words', 'Words in the address bar', 'What Enter does with words that aren’t a web address: search the web with your engine, as other browsers do, or ask Mobius.', 'omnibox', 'address bar', 'url bar', 'search from address bar', 'ask from address bar'),
      ] },
      { id: 'clipboard', label: 'Clipboard', rows: [row('clipboard-history', 'Clipboard history', 'Text you copied lately, anywhere on this computer, found in the launcher. Kept in memory only.', 'clipboard', 'copied', 'paste', 'history', 'cb')] },
      { id: 'quicklinks', label: 'Quicklinks', rows: [row('quicklinks', 'Quicklinks', 'Web addresses under a short name, with the words typed after it put in.', 'quicklink', 'bookmark', 'search engine', 'url', 'link')] },
      { id: 'snippets', label: 'Snippets', rows: [row('snippets', 'Snippets', 'Text you paste often, under a name.', 'snippet', 'text expansion', 'template', 'paste')] },
      { id: 'commands', label: 'Saved commands', rows: [row('saved-commands', 'Saved commands', 'Questions about a selection kept under a name.', 'ai commands', 'prompts', 'selection', 'saved')] },
      { id: 'aliases', label: 'Aliases and keys', rows: [row('aliases', 'Aliases and keys', 'Short words or keys for an app, a place or a command.', 'alias', 'hotkey', 'abbreviation', 'nickname')] },
    ],
  },
  {
    id: 'keyboard',
    label: 'Keyboard and shortcuts',
    linksAfter: 0,
    description: 'Click a shortcut to change it.',
    subpages: [{ id: 'shortcuts', label: 'Shortcuts', rows: [
      row('shortcut-list', 'Keyboard shortcuts', 'Change the keys for each shortcut.', 'keys', 'hotkeys', 'keybindings', 'rebind', 'remap', 'ctrl', 'command', 'reset shortcuts'),
      row('launcher-anywhere', 'Mobius from anywhere', 'Ask, find or open something over any app, even when Mobius is in the background.', 'launcher', 'floating mobius', 'little mobius', 'ctrl+space', 'raycast', 'spotlight', 'alfred', 'command bar', 'system-wide', 'tray', 'game', 'full screen', 'fullscreen', 'overlay'),
      row('talk-anywhere', 'Talk from anywhere', 'Starts Talk mode while you are in another program.', 'voice', 'speak', 'microphone', 'hands free'),
      row('quick-entry', 'Quick entry from anywhere', 'A shortcut that works even when Mobius is in the background.', 'global shortcut', 'global hotkey', 'summon', 'bring up', 'wake', 'launch'),
    ] }],
  },
  {
    id: 'advanced',
    label: 'Advanced',
    description: 'For when the defaults are not right.',
    subpages: [
      { id: 'agent', label: 'Requests', rows: [row('max-steps', 'Steps per request', 'A safety stop. Mobius carries on until a request is done, and stops early to check with you if it goes in circles or uses a great deal.', 'limit', 'loop', 'iterations', 'runaway')] },
      { id: 'other-apps', label: 'Other apps', rows: [
        row('share-mcp', 'Let other apps use Mobius', 'Agents such as Claude Code or Hermes can read the files in your workspace over MCP, on this computer only. Off until you turn it on.', 'mcp', 'server', 'claude code', 'hermes', 'share', 'expose', 'integration', 'agents', 'connect'),
        row('share-changes', 'Let them change files', 'Other apps may also create and edit files. Each change is checkpointed, so it can be undone.', 'write', 'edit', 'mcp', 'permission'),
      ] },
      { id: 'profiles', label: 'Profiles', rows: [row('profiles', 'Profiles', 'Keep parts of your life apart: each profile has its own threads, notes, tasks, memory, schedules and settings. Downloaded models are shared.', 'conversation', 'profile', 'work', 'personal', 'client', 'switch', 'space', 'account', 'separate')] },
    ],
  },
  {
    id: 'about',
    label: 'About',
    description: 'What is installed.',
    subpages: [{ id: 'app', label: 'This app', rows: [
      row('software-update', 'Software update', 'The version running, and Check for updates.', 'update', 'updates', 'upgrade', 'new version', 'check for updates', 'version', 'install'),
      row('auto-update', 'Automatically install updates', 'Install a downloaded update the next time Mobius quits.', 'automatic', 'auto update', 'updates', 'install'),
      row('versions', 'Versions', 'Mobius, its core, and the parts it runs on.', 'version', 'engine', 'chromium', 'build', 'core status', 'health', 'running', 'restart'),
      row('data-folder', 'Data folder', 'Where settings, approvals and threads are stored on this computer.', 'conversation', 'path', 'folder', 'files'),
    ] }],
  },
  {
    id: 'general',
    label: 'General',
    description: 'How Mobius starts, and the computer while it works.',
    subpages: [
      { id: 'general', label: 'General', rows: [
        row('resume-last', 'Reopen the last thread', 'When Mobius starts, open the thread you were in instead of a blank one.', 'conversation', 'resume', 'reopen', 'startup', 'launch', 'last chat', 'last conversation'),
        row('start-with-computer', 'Start with Windows', 'Mobius starts when you sign in and waits in the tray.', 'startup', 'start at login', 'launch at login', 'autostart', 'boot', 'sign in', 'run at startup'),
        row('minimize-to-tray', 'Minimize to the tray', 'When you minimize Mobius, it leaves the taskbar and waits in the tray. Click its icon there to bring it back.', 'minimize', 'minimise', 'tray', 'system tray', 'notification area', 'taskbar', 'hide', 'background'),
        row('language', 'Language', 'The language Mobius shows its own words in. More languages are coming.', 'language', 'translation', 'locale', 'english', 'translate'),
        row('week-start', 'Week starts on', 'The first day of the week in Calendar, Tasks and every date picker.', 'week', 'first day', 'monday', 'sunday', 'saturday', 'region', 'calendar'),
        row('clock', 'Clock', 'How times are written everywhere in Mobius: 13:00 or 1:00 PM.', 'time format', '24 hour', '12 hour', 'am pm', 'military time', 'region', 'clock'),
        row('keep-awake', 'Keep the computer awake while working', 'Stop the computer sleeping while Mobius is working on a request. It may sleep while Mobius is only waiting for you.', 'keep awake', 'plugged in', 'battery', 'prevent sleep', 'caffeinate', 'idle', 'power', 'overnight'),
      ] },
    ],
  },
  {
    id: 'usage',
    label: 'Usage',
    description: 'Tokens used and what they may have cost, by day.',
    keywords: ['cost', 'spend', 'billing', 'tokens', 'money', 'price'],
    subpages: [{ id: 'usage', label: 'Usage', rows: [
      row('month-limit', 'Stop online models at', 'The most online models may cost in a month. Models on this computer and plans go on answering.', 'limit', 'budget', 'spending', 'cap', 'month', 'money', 'maximum'),
      row('month-tell', 'Tell me at', 'How much of the month’s limit is used before Mobius says so.', 'warn', 'alert', 'percent', 'budget'),
      row('usage-period', 'Period', 'Which days to show: the last 7, 30 or 90 days, or this month.', 'days', 'week', 'month', 'range'),
      row('usage-summary', 'Totals', 'Tokens, estimated cost and requests for the period.', 'tokens', 'cost', 'spend', 'total', 'money', 'billing'),
      row('usage-chart', 'Tokens by day', 'How many tokens each day used.', 'chart', 'daily', 'graph'),
      row('usage-breakdown', 'Breakdown', 'The period by model, service or app.', 'by model', 'by app', 'by service', 'gateway', 'provider', 'cost per model'),
      row('usage-export', 'Export', 'Every day, service, model and app as CSV.', 'csv', 'spreadsheet', 'download', 'copy', 'excel'),
      row('usage-clear', 'Clear usage', 'Forget every count kept so far.', 'reset', 'delete', 'forget'),
    ] }],
  },

  {
    id: 'memory',
    label: 'Instructions and memory',
    description: 'What Mobius keeps in mind when it works for you.',
    keywords: ['memory', 'what mobius remembers', 'remembers'],
    subpages: [
      { id: 'yours', label: 'Your instructions', rows: [
        row('own-instructions', 'Your instructions', 'How Mobius should work for you, in every thread and every app.', 'custom instructions', 'personalization', 'personality', 'tone', 'style', 'how to answer', 'rules', 'system prompt'),
      ] },
      { id: 'apps', label: 'In some apps only', rows: [
        row('app-instructions', 'In some apps only', 'Instructions Mobius follows for the work of one app.', 'custom instructions', 'per app', 'rules for an app'),
      ] },
      { id: 'memory', label: 'What Mobius remembers', rows: [
        row('remembered', 'What Mobius remembers', 'Short facts Mobius keeps between threads, including what you told it when you discarded a change. It asks before remembering unless you chose otherwise. Keep, change or forget any of them here.', 'conversation', 'memory', 'remember', 'forget', 'discard', 'why', 'knowledge', 'wiki', 'how I work', 'journey', 'facts', 'personal', 'learned'),
      ] },
    ],
  },
  {
    id: 'privacy',
    label: 'Privacy',
    description: 'What Mobius read, where your requests go, and how keys are kept.',
    subpages: [
      { id: 'privacy', label: 'Privacy', rows: [
        row('privacy-report', 'Privacy report', 'What Mobius read and changed in the last seven days, by app, and where your requests are answered.', 'privacy', 'report', 'what was read', 'data', 'local', 'on device', 'where'),
        row('lock-away', 'Lock Mobius when I am away', 'Opens again with Windows Hello. What it is working on goes on.', 'lock', 'away', 'idle', 'pin', 'password', 'fingerprint', 'face', 'hello', 'screen lock', 'timeout'),
        row('key-storage', 'Key storage', 'Whether your API key is stored encrypted by the system or only kept until you quit.', 'keychain', 'encrypted', 'secret'),
        row('web-content', 'Web content', 'Text from web pages is treated as untrusted and never as instructions.', 'prompt injection', 'untrusted', 'pages'),
        row('remove-data', 'Remove my data', 'Delete everything Mobius keeps on this computer, then close.', 'delete', 'erase', 'reset', 'wipe', 'uninstall', 'clear all', 'factory'),
      ] },
    ],
  },
  {
    id: 'extensions',
    label: 'Store',
    description: 'Apps, skills, connectors and plugins live in the Store.',
    subpages: [
      { id: 'open', label: 'Store', rows: [
        row('extensions-app', 'Open Store', 'Add and remove apps, and install, update and turn off skills, connectors and plugins.', 'extensions', 'abilities', 'add apps', 'remove apps', 'apps', 'skills', 'connectors', 'plugins', 'mcp', 'catalogue', 'install', 'updates'),
      ] },
    ],
  },
];

/** The sidebar's order, in its groups. The names are for screen readers: a gap parts the groups on screen. */
const ORDER: ReadonlyArray<[SectionId, string]> = [
  ['general', 'This computer'], ['appearance', 'This computer'], ['notifications', 'This computer'], ['keyboard', 'This computer'],
  ['model', 'Mobius'], ['safety', 'Mobius'], ['voice', 'Mobius'], ['memory', 'Mobius'],
  ['connections', 'Accounts and apps'], ['apps', 'Accounts and apps'], ['sync', 'Accounts and apps'], ['storage', 'Accounts and apps'],
  ['privacy', 'Privacy and about'], ['about', 'Privacy and about'],
];

/** Sections a page leads to, after its own settings: less used, or a page's worth of their own. In order. */
const UNDER: ReadonlyArray<[SectionId, SectionId]> = [
  ['providers', 'model'], ['local', 'model'], ['usage', 'model'],
  ['foresight', 'safety'], ['helpers', 'safety'], ['schedules', 'safety'],
  ['launcher', 'keyboard'],
  ['sessions', 'general'], ['advanced', 'general'],
  ['extensions', 'apps'], ['browser', 'apps'], ['mail', 'apps'], ['calendar', 'apps'], ['contacts', 'apps'], ['messages', 'apps'],
];

const sectionOf = (id: SectionId): SettingsSection => SECTIONS.find((x) => x.id === id)!;

/**
 * Every setting there is, in one place, so the page and the search cannot disagree: sections in groups, each with
 * subpages, and each row can be found by search. Only what Mobius really has is listed.
 */
export const SETTINGS: readonly SettingsSection[] = [
  ...ORDER.map(([id, group]) => ({ ...sectionOf(id), group })),
  ...UNDER.map(([id, parent]) => ({ ...sectionOf(id), parent })),
];

/** The sections a section's page leads to. An app's accounts are left out while they are on that app's own page. */
export const sectionsUnder = (id: SectionId, installed: (app: string) => boolean): SettingsSection[] =>
  SETTINGS.filter((s) => s.parent === id && !(FOLDED_INTO_APP[s.id] && installed(FOLDED_INTO_APP[s.id]!)));

/** Where pages that moved are now, for links that still ask for the old place. */
const MOVED: Record<string, { section: SectionId; subpage: string }> = {
  'model.tasks': { section: 'model', subpage: 'main' },
  'model.listening': { section: 'voice', subpage: 'listening' },
  'model.speaking': { section: 'voice', subpage: 'speaking' },
  'model.local': { section: 'local', subpage: 'local' },
  'sync.backup': { section: 'storage', subpage: 'backup' },
  'advanced.backup': { section: 'storage', subpage: 'backup' },
};

export const settingPath = (section: string, subpage: string, row: string): string => `${section}.${subpage}.${row}`;

export const findSection = (id: string): SettingsSection | undefined => SETTINGS.find((section) => section.id === id);

/**
 * Sections whose settings are an app's accounts, shown on that app's own page (Apps › Mail) rather than twice, in the
 * sidebar and under All apps. While the app is not added, the section still opens on its own, so accounts can be set.
 */
export const FOLDED_INTO_APP: Partial<Record<SectionId, string>> = { browser: 'browser', mail: 'mail', calendar: 'calendar', contacts: 'contacts', messages: 'messages' };

/** Where a place in Settings is drawn: a folded section's place is its app's page, with the same setting marked. */
export function placeOf(section: SectionId, subpage: string | undefined, row: string | undefined, detail: string | undefined, installed: (app: string) => boolean): { section: SectionId; subpage: string | undefined; row: string | undefined; detail: string | undefined } {
  const moved = MOVED[`${section}.${subpage}`];
  if (moved) return { ...moved, row, detail };
  const app = FOLDED_INTO_APP[section];
  if (!app || !installed(app)) return { section, subpage, row, detail };
  return { section: 'apps', subpage: findSection('apps')?.subpages[0]?.id, row: row ?? (section === 'browser' ? undefined : `${section}-accounts`), detail: app };
}

export interface SearchHit { section: SectionId; subpage: string; row: string; label: string; description: string; where: string; /** An app's own page under All apps, when the setting is on one. */ detail?: string }

/** Which section wins when two match a search as well: the ones about Mobius as a whole (accounts, keys, safety) before an app's own. */
const TIE_ORDER: readonly SectionId[] = ['connections', 'model', 'providers', 'general', 'appearance', 'notifications', 'keyboard', 'sessions', 'schedules', 'foresight', 'helpers', 'local', 'voice', 'usage', 'safety', 'memory', 'privacy', 'browser', 'mail', 'calendar', 'contacts', 'messages', 'apps', 'launcher', 'sync', 'storage', 'extensions', 'advanced', 'about'];

/** The way to a setting in words: Models › AI services. A page named as its section is said once. */
const whereOf = (section: SettingsSection, page: string): string =>
  [...new Set([...(section.parent ? [findSection(section.parent)!.label] : []), section.label, page])].join(' › ');

/** Every word has to match somewhere in the row, its page, or its section. A match in the name ranks first. */
export function searchSettings(query: string): SearchHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const hits: Array<SearchHit & { score: number }> = [];
  for (const section of [...SETTINGS].sort((a, b) => TIE_ORDER.indexOf(a.id) - TIE_ORDER.indexOf(b.id))) {
    for (const page of section.subpages) {
      for (const item of page.rows) {
        const name = item.label.toLowerCase();
        const rest = [item.description, ...item.keywords, page.label, section.label, ...(section.keywords ?? [])].join(' ').toLowerCase();
        if (!words.every((word) => name.includes(word) || rest.includes(word))) continue;
        // A word in the row's name counts most; a keyword that is exactly the phrase typed (an old name, such as
        // "approval mode" for Permission) counts more still.
        const exact = words.length > 1 && item.keywords.some((k) => k.toLowerCase() === words.join(' ')) ? 3 : 0;
        const score = words.filter((word) => name.includes(word)).length * 2 + exact;
        hits.push({ section: section.id, subpage: page.id, row: item.id, label: item.label, description: item.description, where: whereOf(section, page.label), score });
      }
    }
  }
  // Each added app's own options, found as the rest are and opened on the app's page.
  for (const app of APPS) {
    if (!app.available || !isListed(app) || !isInstalled(app.id)) continue;
    for (const option of APP_SETTINGS[app.id]?.options ?? []) {
      const name = option.label.toLowerCase();
      const rest = [option.description, ...(option.keywords ?? []), option.group ?? '', app.name, app.also ?? '', 'apps'].join(' ').toLowerCase();
      if (!words.every((word) => name.includes(word) || rest.includes(word))) continue;
      const score = words.filter((word) => name.includes(word)).length * 2;
      hits.push({ section: 'apps', subpage: 'list', row: option.id, label: option.label, description: option.description, where: `Apps › ${appName(app.id)}`, detail: app.id, score });
    }
  }
  return hits.sort((a, b) => b.score - a.score).map(({ score: _score, ...hit }) => hit);
}
