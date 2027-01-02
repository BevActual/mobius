# AI models and services

Mobius does not come with its own AI. You choose where its answers come from, and you can use a different model for
each job. All of it is in **Settings › Models**: a card for each job with the model that does it, how Mobius picks among them,
the models on this computer, and rows that lead to **AI services** and **Usage**.

## AI services

### Sign in to a plan you already have

| Plan | How it works |
| --- | --- |
| **ChatGPT** | **Sign in…** opens OpenAI's own "Sign in with ChatGPT" page in your browser. Mobius never sees your password; it keeps a token that refreshes itself. Use counts against your ChatGPT plan. |
| **Claude Pro or Max** | Uses the official **Claude Code** program, which must be installed. **Sign in…** opens Claude Code's own sign-in; come back and choose **Check again** when it is done. Use counts against your Claude plan's limits. Mobius keeps its own tools and approvals. |
| **GitHub Copilot** | Uses GitHub's official **Copilot CLI**, which must be installed (`winget install GitHub.Copilot`). **Sign in with GitHub** shows a short code: enter it on the GitHub page that opens and approve Mobius. Use counts against your Copilot plan's premium requests. Mobius keeps its own tools and approvals; the CLI's own tools are always switched off. |
| **Google Antigravity** | Uses Google's official **Antigravity CLI** (`agy`), which must be installed from [antigravity.google](https://antigravity.google/docs/install). **Sign in…** opens the CLI in a window so you can sign in with Google there; come back and choose **Check again**. Antigravity is a second agent rather than a model: it works in the Mobius panel with its own tools, in your Mobius workspace, and asks on Mobius's approval card before a step it may not take alone. It can also use Mobius's own tools (mail, tasks, calendar, notes and the rest), and Mobius asks you first by your own approval settings, as it would for itself. Each turn is a checkpoint you can review and undo like Mobius's own. Mobius's helpers (suggestions, summaries, the quick model) keep using your other model. |
| **OpenRouter** | **Sign in…** uses OpenRouter's own sign-in to create a key for Mobius, so you don't have to copy one. |

### Paste an API key

**Settings › Models › AI services** connects Mobius to a plan, a key or a server. It has a row for each service. Paste a key once; it is kept in the Windows credential
store, never shown again, and only ever sent to its own service.

Services with a ready-made entry: OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, Groq, Together AI, Mistral,
xAI, Fireworks AI, Hugging Face, Cerebras, Perplexity, Cohere, Moonshot AI (Kimi), Alibaba Cloud (Qwen), Z.ai (GLM) and
NVIDIA. Each row links to the page where you create a key. When a service does not list its own models, Mobius offers
the ones it knows for that service, and you can still type any other model name.

**Azure OpenAI** and **Amazon Bedrock** live at an address of your own: when you add the key, also give your Azure
resource name or your AWS region (such as `us-west-2`). Bedrock takes a Bedrock API key, made in the Bedrock console.

**Sign in instead of pasting a key.** OpenRouter and Hugging Face have a **Sign in…** button. OpenRouter opens its
page and hands Mobius a key. Hugging Face shows a short code: check it matches on Hugging Face's page and approve
Mobius. If Hugging Face later stops accepting the sign-in, remove the key and sign in again.

### A server on your computer, or any other server

- **Ollama**, **LM Studio** and **llama.cpp** each have an entry with their usual local address. No key is needed.
- **Custom server** takes any address that speaks the OpenAI chat format, and a model name.

### Instructions

**Instructions** in AI services adds text the agent always follows, for every model.

## A model for each job

**Settings › Models** has a card for each job (**Change** on it picks another model), and rows for how Mobius picks.
**Settings › Voice** has the last two:

| Card or row | What it is for |
| --- | --- |
| **Talk and work** | The model Mobius talks to. Also switchable from the message box. |
| **Only this computer** | No AI model online is asked anything. See [Only this computer](#only-this-computer). |
| **If it is unavailable** | Asked when the first is busy, down or cannot be reached. |
| **Quick jobs** | Quick jobs, such as checking a step under the Auto permission before it runs, and short questions under **Best fit**. |
| **Pictures** | Makes pictures for Photo, Design and Slides when you ask, with a service or, for free, on this computer. Pictures are saved to Photo. |
| **Hearing** | Lets Mobius describe sound, such as a song or a recording, with a model that can listen: MOSS-Music on this computer (Windows, free, one download of about 7 GB, for music rather than speech), Gemini, GPT Audio, Qwen Omni, any model on OpenRouter or in a running llama.cpp server that takes sound, or another you name, on a service you have a key for or on your own server. **Try it** plays it three beeps and shows what it says it heard. Off until you choose one. |
| **Effort** | How hard a reasoning model is asked to think. Also in the message box. On **Default**, a model on this computer answers straight away, about twice as fast; choose Low, Medium or High to have it think first. |
| **Listen with** | Turns your speech into text when you dictate. See [Voice](voice.md). |
| **Speak with** | Reads replies aloud. See [Voice](voice.md). |

### Only this computer

Turn on **Only this computer** and Mobius asks no AI model online until you turn it off again: not for answers, not to
check a step or shorten a long thread, not for suggestions, agents or schedules, and not for pictures, shots, songs, hearing,
listening or speaking. It is kept by Mobius's engine, so it holds after a restart, and Mobius cannot turn it off for you.

- If your main model is online, the model you run on this computer answers in its place, and the thread says so. If that one
  is loading or resting, the question waits for it. If it no longer fits, a smaller one of yours answers.
- If nothing here can answer, Mobius says so and sends nothing.
- Pictures, shots, songs and voice are made here when you have set that up; otherwise Mobius says what to set up. A shot you
  had already paid for is still fetched.
- Your choices stay as they were, and are used again when you turn it off. **Run** under **Models on this computer** then
  only runs a model to stand in; your online main model stays chosen. With it off, **Run** makes that model your main
  model. A server of your own that it takes over from is kept, with its key, under **Saved servers**, and **Use … again**
  beside that model goes back to it, also while it is not running. Choosing a gateway or a plan keeps it there too.

A model on another computer in your home counts as not on this computer, and so does an Ollama cloud model. The switch is
about AI models: web search, web pages, mail, syncing, connected tools and downloads work as before. A program on this computer that
passes questions on to a service is one Mobius can't see through.

### Best fit

The model menu in the message box starts with **Best fit**: short questions go to your quick model, and everything
else to the chat model. Anything that asks for something to be done ("rename these photos") is not a short question,
nor is a question with a long page attached,
and a chat your chat model is in stays with it. If the quick model needs more than a few steps, or its steps fail, the
chat model takes over and the thread says so. It needs a quick model, so it is off until you choose one; the menu links to the setting.
App modes such as Triage always use the chat model. Each reply names the model that wrote it, under the reply.

### A quick model on this computer

**Quick jobs** also lists the models you have downloaded under **This computer**. Mobius runs the one you choose, starts
it again each time Mobius opens, and leaves your chat model as it is. While it loads and gets ready, or when a question is
too long for it, your chat model answers. It [rests when nobody uses it](#when-a-model-rests), and your chat model answers while
it loads again. Checking a step under Auto stays with your chat model. Only one model runs on this computer at a time, so if
your thread uses one too, both have to be the same one.

## What it costs

**Settings › Models › Usage** counts the tokens each model call uses and estimates what it cost, by day and by model, service or
app, with a CSV export. See [Settings › Models › Usage](settings.md#usage).

## Models on this computer

**Settings › Models › Models on this computer** runs models locally with [llama.cpp](https://github.com/ggml-org/llama.cpp), so
nothing you ask leaves your computer.

- **Set up a local model** does everything in one step: installs the engine in the build for your graphics card,
  picks a model that fits, downloads it and starts it.
- **Your computer** shows the graphics card and memory a model has to fit in.
- **Find models** searches Hugging Face, or lets Mobius suggest what will run well here.
- **On this computer** lists downloaded models. Run one to use it for the agent.
- **Context size** (search Settings for it) sets how much text a local model keeps in view. More uses more graphics memory.
  **Automatic** takes 32,768 tokens where your graphics card has room, and 16,384 otherwise.

- **Rest when unused** (search Settings for it) sets how soon a local model frees the graphics memory: after 10 minutes,
  after an hour, or never.

### When a model rests

A model on this computer holds several gigabytes of your graphics card's memory while it is loaded, so Mobius keeps it
loaded only while it is useful:

- **Nobody has used it for a while.** It rests, and loads again when you ask something. That takes a few seconds, longer
  for a large model.
- **Mobius needs the memory** to make a song or a sound, change a voice or listen to a recording. The local model rests
  for that long and comes back afterwards.
- **A game or another heavy program needs it.** On an NVIDIA card, Mobius notices that the card is nearly full and gives
  the memory up, then loads the model again once the program has closed.

A model that is answering, speaking or making something is never stopped. **Running now** says when a model is resting.

When a model doesn't fit even so, Mobius uses what does: your chat model instead of the quick one, your other voice
instead of the Studio voice, the processor instead of the graphics card (slower), or a smaller model you have downloaded
when the usual one can't load at all. Mobius reads how much memory is free on NVIDIA cards only. With any other card it
keeps one model loaded at a time instead.

The engine is the official llama.cpp release, checked against its published checksum before it is used. Downloaded
models are shared by all [profiles](privacy-and-profiles.md#profiles).

## Long conversations

When a conversation grows past what the model can hold, Mobius gives the model a shorter view: old tool output goes
first, then the middle is summarized, and the most recent part is kept word for word. Your transcript itself is never
changed.
