# Mock backend and screenshots

For looking at the real app without a Supabase project.

    npm run mock            # fake Supabase on :54321, seeded with Greenfield Nursery and Primary School
    npm run dev             # .env: VITE_SUPABASE_URL=http://localhost:54321, VITE_SUPABASE_ANON_KEY=anything
    npm run shots -- out/   # screenshots every scene in shots.py; name scenes to take only some

Sign-in is faked by writing a session into localStorage (see `shots.py`), one per role. Parents and pupils see only their own children, like row-level security does. Reads are real; writes are accepted but not kept. Development only: nothing here runs in tests or production.
