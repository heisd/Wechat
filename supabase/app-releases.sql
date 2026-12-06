-- Optional public bucket for application installers, never chat records.
-- Run in Supabase SQL Editor after schema.sql. Upload release files manually
-- through the project dashboard; clients receive no write policy here.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('app-releases', 'app-releases', true, 52428800,
        array['application/zip', 'application/octet-stream',
              'application/vnd.android.package-archive'])
on conflict (id) do nothing;
