-- Phase 1 website design generations (AIWP 53). Extends transcript MVP schema.

create table if not exists public.website_designs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  meeting_id uuid references public.meetings (id) on delete set null,
  transcript_file_id text not null,
  transcript_file_name text,
  client_email text not null,
  drive_client_folder_id text not null,
  drive_generation_folder_id text,
  drive_design_folder_id text,
  drive_png_file_id text,
  drive_spec_file_id text,
  drive_html_file_id text,
  design_version_label text not null,
  version_number integer not null default 1,
  status text not null default 'generating'
    check (status in (
      'generating',
      'rendering',
      'awaiting_approval',
      'approved',
      'rejected',
      'failed'
    )),
  approval_status text not null default 'pending'
    check (approval_status in ('pending', 'approved', 'rejected')),
  title text,
  summary text,
  design_spec jsonb not null default '{}'::jsonb,
  prototype_html text,
  png_data_url text,
  render_mode text not null default 'stub'
    check (render_mode in ('live', 'stub', 'failed')),
  live_ai boolean not null default false,
  content_hash text,
  n8n_execution_id text,
  n8n_resume_url text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint website_designs_transcript_version_unique unique (transcript_file_id, version_number)
);

create index if not exists website_designs_client_id_idx on public.website_designs (client_id);
create index if not exists website_designs_status_idx on public.website_designs (status);
create index if not exists website_designs_client_email_idx on public.website_designs (client_email);

create unique index if not exists website_designs_active_transcript_unique
  on public.website_designs (transcript_file_id)
  where status in ('generating', 'rendering', 'awaiting_approval', 'approved');

drop trigger if exists website_designs_set_updated_at on public.website_designs;
create trigger website_designs_set_updated_at
  before update on public.website_designs
  for each row execute function public.set_updated_at();

alter table public.website_designs enable row level security;

alter table public.meetings drop constraint if exists meetings_status_check;
alter table public.meetings
  add constraint meetings_status_check
  check (status in (
    'processing',
    'transcript_saved',
    'ready_for_brief',
    'design_generating',
    'awaiting_approval',
    'failed',
    'needs_review'
  ));
