# Brief: guided speaking, review and redo

For `feature-orchestrator`. The approved reference is [wireframe/index.html](wireframe/index.html).

## What the user wants

- **Guided practice.** In a scenario, the app tells the learner in their native language what they want to
  say, and they work out how to say it. It makes beginners produce specific sentences, where in ordinary
  role-play they could answer yes or no. Help is available.
- **Review.** Speech recognition mishears, and today the text is sent as soon as recording stops. The
  learner should be able to check it first.
- **Redo.** The learner can redo the last thing they said, and only that. The conversation continues
  from that point as if the first version was never said.

## Scope

One feature, one spec, on branch `012-guided-speaking`. It replaces two drafts, which are still useful
for edge cases and success criteria:

- `specs/012-guided-speaking/spec.md`
- `git show 013-review-and-redo:specs/013-review-and-redo/spec.md`

Rewrite `spec.md` here to cover both. Leave the `013-review-and-redo` branch alone. Review and redo come
first in the build order, because guided practice uses the same review step.

## Decisions

Approved with the wireframe:

- Refresh moves above the scenario card to make room for Guided practice (H1).
- The goal stays pinned above the message box (G1).
- An attempt is not part of the dialogue until it is accepted or continued (G7, G8).
- Redo is offered in guided practice too, and brings the goal back (G11). The drafts did not include it.

Proposed by Claude and not objected to; name them in the final report:

- Continue is always available after a missed goal (G8).
- Review is on by default (S1).
- Review covers role-play, guided practice and podcasts. Redo does not cover podcasts.

## Facts to know

- The default model, `llama3.1:8b`, flags correct sentences in correction mode (003). Checking meaning
  will have the same weakness, so doubtful attempts are accepted. Measure goal quality and checking on a
  fixed set, as 003 and 011 did. If a target is missed, report it and propose the experimental label;
  the user decides.
- 003 withholds corrections when transcription confidence is low. Text the learner has reviewed is
  what they meant to say, so that rule needs a decision in the plan.
- Redo has to remove what was derived from the withdrawn turn, and the live conversation session must
  forget it too, not only the database. The saved Summary may cover the withdrawn turn.
- Playwright cannot download its browser on this Ubuntu version. `/snap/bin/chromium` works through
  `launchOptions.executablePath`. Add an opt-in setting to `frontend/playwright.config.ts`, such as an
  environment variable, that leaves other machines unchanged.
- The draft for 013 says "two billion" for "billones". It means trillion.
