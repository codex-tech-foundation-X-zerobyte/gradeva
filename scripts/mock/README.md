# Mock backend and screenshots

For looking at the real app without a Supabase project.

    npm run mock            # fake Supabase on :54321, seeded with Greenfield Nursery and Primary School
    npm run dev             # .env: VITE_SUPABASE_URL=http://localhost:54321, VITE_SUPABASE_ANON_KEY=anything
    npm run shots -- out/   # screenshots every scene in shots.py; name scenes to take only some

Sign-in is faked by writing a session into localStorage (see `shots.py`), one per role. Parents and pupils see only their own children, like row-level security does. Reads are real; writes are accepted but not kept. Development only: nothing here runs in tests or production.

## Scenarios, brand colours and offline checks (added 16 Dec 2026)
- `MOCK_SCENARIO=stress` seeds a Primary 4 of 320 pupils, very long pupil and parent names, a 130-character email, a long school name and a long fee name. `MOCK_SCENARIO=empty` is a school that is set up but has nothing entered. Prefix any command, for example `MOCK_SCENARIO=stress python3 scripts/mock/audit.py /tmp/out teacher`. Both are applied to every role.
- `audit.py` also fails a screen that shows `NaN`, `undefined`, `null`, `Invalid Date` or `[object Object]` (`SHOWS ...` in the output). A full audit takes about 8 minutes: run it in chunks of two or three roles, each under 5 minutes.
- `brands.py <outdir> [#hex ...] [old]` swaps the school brand colour, measures the real painted contrast of the primary button and a brand link in light and dark, and exits 1 if any is below the bar. `old` also measures the behaviour from before `actionColours`.
- `offline.py` cuts the network in the browser, saves a register and scores, reconnects and checks the database got each exactly once (13 checks).
- `offline_shell.py` reopens the PRODUCTION build with the servers stopped, using the real service worker. Run `npx vite build` first. It starts `vite preview` itself only if port 5173 is free, so make sure no dev server is left running (it would be tested instead of the build).
- The mock now behaves like PostgREST for paging (`offset` and `limit`) and upsert (`on_conflict` with `Prefer: resolution=merge-duplicates`).
- The mock also answers `attendance_overview` (same result as the database function) and checks of the new phone cards are part of every audit (a table that still scrolls sideways on a 390px phone is reported as OVERFLOW).
