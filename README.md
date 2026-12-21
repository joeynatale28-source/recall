# Recall

Joey's private quiz place (a Google Forms quiz replacement with full results): quizzes, flashcards, notes and results. Part of the Daylight / Shelf
family, on the shared Supabase project **main** (ref `pqnhcxtbaadzchtfufit`), same login.

Practice only. Recall never does graded work or submits anything to school systems. No camera, keylogging or screen recording.

There is no AI inside Recall and no create form. All content (sets, quiz questions, flashcards, notes, images and video)
is written by Joey's assistant, Muse, through the MCP server below. The app takes quizzes (one question at a time,
feedback and explanation, optional timer, anti-cheat), flips flashcards, shows notes, and keeps full results; every quiz
saves a results PDF to Shelf › School › class › Results. Typed answers are graded in the browser.

## Database
- `supabase/migrations/` — every Recall object is named `recall_*`. RLS on every table: a user only sees their own rows.
  OAuth (MCP) tokens can't touch the tables directly; they go through `recall_mcp_tool()`, which re-checks the grant.
- `supabase/functions/recall-mcp/` — MCP server. Read: list_classes, list_sets, get_set, list_notes, get_note, get_results,
  get_attempt, get_weak_spots. Write: create_set, update_set, add_questions, add_flashcards, update_question, create_note,
  update_note, upload_media. Delete: delete_set, delete_question, delete_note. Same Allow access popup as Daylight.
- Images and video live in the private `recall-media` bucket (`<user id>/…`) and are referenced as `recall-media:<path>`.

## Hosting

GitHub Pages serves the `main` branch root as is: https://joeynatale28-source.github.io/recall/ (the app also works at a domain root).
There is no build step. `config.js` holds only the public Supabase URL and publishable browser key; Row Level Security
protects the data. Never put a secret or service key in the repository. Run `node release.mjs` before a release to bump
the cache-busting stamp in `index.html`. The deploy copies `index.html` to `404.html`, so a refresh or deep link on any route opens the app at that page.
