-- AI Website Production Platform — MVP schema
-- One permanent client identity + one Drive parent folder per client email.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- clients
-- ---------------------------------------------------------------------------
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  email_normalized text generated always as (lower(trim(email))) stored,
  display_name text,
  drive_folder_id text,
  drive_folder_name text,
  transcripts_folder_id text,
  brand_folder_id text,
  logos_folder_id text,
  testimonials_folder_id text,
  images_folder_id text,
  content_folder_id text,
  requirements_folder_id text,
  generations_folder_id text,
  revisions_folder_id text,
  status text not null default 'active'
    check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint clients_email_normalized_unique unique (email_normalized)
);

create index if not exists clients_drive_folder_id_idx
  on public.clients (drive_folder_id);

-- ---------------------------------------------------------------------------
-- meetings
-- ---------------------------------------------------------------------------
create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients (id) on delete cascade,
  calendar_event_id text,
  meet_code text,
  conference_record_name text,
  transcript_resource_name text,
  title text,
  started_at timestamptz,
  ended_at timestamptz,
  source text not null default 'google_meet'
    check (source in ('google_meet', 'manual_upload', 'zoom', 'teams')),
  status text not null default 'processing'
    check (status in (
      'processing',
      'transcript_saved',
      'ready_for_brief',
      'failed',
      'needs_review'
    )),
  ambiguity_note text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint meetings_calendar_event_id_unique unique (calendar_event_id)
);

create index if not exists meetings_client_id_idx on public.meetings (client_id);
create index if not exists meetings_status_idx on public.meetings (status);

-- ---------------------------------------------------------------------------
-- files
-- ---------------------------------------------------------------------------
create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  meeting_id uuid references public.meetings (id) on delete set null,
  drive_file_id text not null,
  drive_folder_id text,
  file_name text not null,
  mime_type text,
  category text not null default 'meeting_transcript'
    check (category in (
      'meeting_transcript',
      'brand_guideline',
      'logo',
      'testimonial',
      'image',
      'video',
      'website_content',
      'requirement',
      'website_generation',
      'revision',
      'other'
    )),
  source_document_id text,
  web_view_link text,
  created_at timestamptz not null default now(),
  constraint files_drive_file_id_unique unique (drive_file_id)
);

create index if not exists files_client_id_idx on public.files (client_id);
create index if not exists files_meeting_id_idx on public.files (meeting_id);
create index if not exists files_category_idx on public.files (category);

-- ---------------------------------------------------------------------------
-- updated_at helper
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists clients_set_updated_at on public.clients;
create trigger clients_set_updated_at
  before update on public.clients
  for each row execute function public.set_updated_at();

drop trigger if exists meetings_set_updated_at on public.meetings;
create trigger meetings_set_updated_at
  before update on public.meetings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Optional: service-role only access from n8n (disable anon for these tables)
-- ---------------------------------------------------------------------------
alter table public.clients enable row level security;
alter table public.meetings enable row level security;
alter table public.files enable row level security;

-- No anon policies on purpose. Use the Supabase service role key from n8n.

-- ---------------------------------------------------------------------------
-- Phase 1 (AIWP 53): run schema_phase1_website_designs.sql after this file
-- when using the transcript-only Supabase project. Prefer AIwebsite
-- migration 20261201210000_design_concepts_transcript_drive.sql when the
-- main dashboard database is shared.
-- ---------------------------------------------------------------------------
