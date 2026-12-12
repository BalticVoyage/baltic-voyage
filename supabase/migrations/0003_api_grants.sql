-- New Supabase projects do not expose tables to the Data API automatically.
-- Logged-in users get table access (row level security still decides which
-- rows); the server key gets full access. Logged-out visitors (anon) get none.

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on
  public.profiles, public.posts, public.media, public.comments, public.reactions
  to authenticated;
grant select on public.positions, public.post_translations to authenticated;

grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

grant execute on function public.track_points(timestamptz, int), public.latest_position() to authenticated;
grant execute on all functions in schema public to service_role;

revoke all on all tables in schema public from anon;
