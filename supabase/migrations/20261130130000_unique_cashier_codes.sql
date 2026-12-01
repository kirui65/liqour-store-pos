-- PIN sign-in uses usernames as short cashier codes, case-insensitively.
CREATE UNIQUE INDEX IF NOT EXISTS users_username_case_insensitive_key
    ON public.users (lower(username));
