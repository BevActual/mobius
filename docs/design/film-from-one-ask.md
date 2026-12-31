# A whole film from one ask

Andrew approved this on 2026-12-24, as drawn. "Make a 28 second film of the Cape trip" becomes a plan: each shot, the
song, what is read and the sounds, with who makes each and what it costs. Nothing is made and nothing is spent until
**Make it** is pressed. Then every part is made where it is made best and put in the film as it comes.

## How it goes

1. Mobius looks at the project's clips, builds what it wants to show from Motion or 3D with its file tools, and calls
   `video.plan_film` (`crates/mobius-host/src/apps/video/film_plan.rs`). That checks every clip and file is there, and keeps the
   plan as `.film-plan.json` in the project's folder. The film itself is not touched. It costs nothing, so it needs no
   approval; the paid step is the person's own press.
2. The window prices each part with what is connected and set up on this computer (`film-plan.ts`). Mobius gives no
   prices: they would be wrong as soon as someone connects another service.
3. The plan shows as a card in the chat and as dashed blocks over Video's timeline (`FilmPlan.tsx`). A part can be left
   out, opened in its app, or made another way: a scene as it is or made real, a new shot by another model.
4. **Make it** puts the film in the project, with a dashed card for each shot still to come, and `film-maker.ts` makes
   the parts. Each takes the place of its card.

| Part | Made by | Cost |
| --- | --- | --- |
| Footage | Cut from the project's clips | Free |
| Title | A title card in Video | Free |
| Picture | One from Photo, pushed in slowly | Free |
| Animation | One made in Motion, recorded | Free |
| Scene | A 3D scene through its camera, as it is | Free |
| Scene, made real | The cheapest connected model that can follow a film that long | By the second |
| New shot | The video model chosen in Settings, or this computer | By the second, or free |
| Song | This computer when it is set up, else the cheapest connected maker | Free, or a set price |
| Words | The voice chosen for Mobius | Free here; an account's own plan otherwise |
| Sound | This computer | Free |

## Choices

- **A new shot can join its neighbours.** It starts on the last picture of the shot before and ends on the first of the
  next, and waits for either when it is being made too.
- **What runs at once.** Shots asked of a service are made side by side. What is drawn here goes one at a time, and so do
  the song and the sounds, which share the graphics card.
- **Going to another app stops nothing.** The maker belongs to the window. If Mobius is closed, shots a service was making
  are found again by their id, and **Go on** makes the rest. A lock shared by Mobius's windows keeps two of them from
  making the same film.
- **One part that fails stops no other.** Its card stays in the film with the reason, and **Try again** asks for that part
  alone.
- **The film there was is kept** with the plan, for **Put the old film back**.
- A part that can't be made here is shown with what it needs, and left out.

## Not done

- Tried only with stand-ins for the services, never with a real one.
- Shots drawn frame by frame in Paint: Paint's animation came after this was written.
- A new shot asked for this way has no sound of its own.
- The chosen voice may not be downloaded yet: its line then fails and says so, rather than the plan saying it first.
