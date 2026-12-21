# Recall

Joey's private practice app: study sets, quizzes, games, spaced repetition and results. Part of the Daylight / Shelf
family, on the shared Supabase project **main** (ref `pqnhcxtbaadzchtfufit`), same login.

Practice only. Recall never does graded work or submits anything to school systems. No camera, keylogging or screen recording.

## Database
- `supabase/migrations/` — every Recall object is named `recall_*`. RLS on every table: a user only sees their own rows.
  OAuth (MCP) tokens can't touch the tables directly; they go through `recall_mcp_tool()`, which re-checks the grant.
- `supabase/functions/recall-mcp/` — MCP server (create set, list sets, get set, get results, get weak spots, delete assistant-made set).

## Hosting

GitHub Pages serves the `main` branch root as is: https://joeynatale28-source.github.io/recall/ (the app also works at a domain root).
There is no build step. `config.js` holds only the public Supabase URL and publishable browser key; Row Level Security
protects the data. Never put a secret or service key in the repository. Run `node release.mjs` before a release to bump
the cache-busting stamp in `index.html`. The deploy copies `index.html` to `404.html`, so a refresh or deep link on any route opens the app at that page.
