-- Add indexes for foreign-key columns identified by Supabase's performance advisor.
-- This migration is additive and does not alter or delete existing data.
create index if not exists access_keys_created_by_idx on public.access_keys (created_by);
create index if not exists access_keys_used_by_idx on public.access_keys (used_by);
create index if not exists announcement_reads_user_id_idx on public.announcement_reads (user_id);
create index if not exists announcements_created_by_idx on public.announcements (created_by);
create index if not exists attempt_questions_question_id_idx on public.attempt_questions (question_id);
create index if not exists challenge_rounds_created_by_idx on public.challenge_rounds (created_by);
create index if not exists challenge_rounds_subject_id_idx on public.challenge_rounds (subject_id);
create index if not exists class_notes_created_by_idx on public.class_notes (created_by);
create index if not exists community_settings_updated_by_idx on public.community_settings (updated_by);
create index if not exists import_batches_admin_id_idx on public.import_batches (admin_id);
create index if not exists leaderboard_entries_attempt_id_idx on public.leaderboard_entries (attempt_id);
create index if not exists leaderboard_entries_student_id_idx on public.leaderboard_entries (student_id);
create index if not exists passages_subject_id_idx on public.passages (subject_id);
create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions (user_id);
create index if not exists questions_created_by_idx on public.questions (created_by);
create index if not exists questions_passage_id_idx on public.questions (passage_id);
create index if not exists student_access_access_key_id_idx on public.student_access (access_key_id);
create index if not exists utme_challenge_participants_exam_attempt_id_idx on public.utme_challenge_participants (exam_attempt_id);
create index if not exists utme_challenge_questions_question_id_idx on public.utme_challenge_questions (question_id);

-- Index the common question eligibility filters used when creating exams.
create index if not exists questions_modes_gin_idx
  on public.questions using gin (modes);
create index if not exists questions_active_subject_idx
  on public.questions (subject_id)
  where is_active = true;

-- Score an attempt and persist per-question correctness in one database round-trip.
-- This function is only executable by the trusted service role.
create or replace function public.score_exam_attempt(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_total integer := 0;
  v_correct integer := 0;
  v_incorrect integer := 0;
  v_unanswered integer := 0;
  v_score numeric := 0;
begin
  update public.attempt_questions aq
  set is_correct = case
    when aq.selected_answer is null then null
    else coalesce(
      upper(btrim(q.correct_answer)) = upper(btrim(aq.selected_answer)),
      false
    )
  end
  from public.questions q
  where aq.attempt_id = p_attempt_id
    and q.id = aq.question_id;

  select
    count(*)::integer,
    count(*) filter (where aq.is_correct is true)::integer,
    count(*) filter (where aq.selected_answer is null)::integer
  into v_total, v_correct, v_unanswered
  from public.attempt_questions aq
  where aq.attempt_id = p_attempt_id;

  v_incorrect := greatest(v_total - v_correct - v_unanswered, 0);
  if v_total > 0 then
    v_score := round((v_correct::numeric / v_total::numeric) * 10000) / 100;
  end if;

  return jsonb_build_object(
    'total_questions', v_total,
    'correct_count', v_correct,
    'incorrect_count', v_incorrect,
    'unanswered_count', v_unanswered,
    'score', v_score
  );
end;
$$;

revoke all on function public.score_exam_attempt(uuid) from public, anon, authenticated;
grant execute on function public.score_exam_attempt(uuid) to service_role;

-- Select only the requested question IDs in the database instead of transferring
-- the entire eligible question bank to a serverless function.
create or replace function public.select_random_question_ids(
  p_subject_ids uuid[],
  p_mode text,
  p_question_count integer,
  p_difficulty text default null,
  p_exam_type text default null,
  p_year integer default null,
  p_specific_subject_id uuid default null
)
returns table(question_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_total bigint;
  v_offset bigint;
begin
  if p_question_count is null or p_question_count < 1 then
    raise exception 'Question count must be positive';
  end if;

  select count(*)
  into v_total
  from public.questions q
  where q.is_active = true
    and q.modes @> array[p_mode]::text[]
    and q.subject_id = any(p_subject_ids)
    and (p_specific_subject_id is null or q.subject_id = p_specific_subject_id)
    and (p_difficulty is null or q.difficulty::text = p_difficulty)
    and (p_exam_type is null or q.exam_type::text = p_exam_type)
    and (p_year is null or q.year = p_year);

  if v_total = 0 then
    return;
  end if;

  v_offset := floor(random() * greatest(v_total - p_question_count + 1, 1));

  return query
  select q.id
  from public.questions q
  where q.is_active = true
    and q.modes @> array[p_mode]::text[]
    and q.subject_id = any(p_subject_ids)
    and (p_specific_subject_id is null or q.subject_id = p_specific_subject_id)
    and (p_difficulty is null or q.difficulty::text = p_difficulty)
    and (p_exam_type is null or q.exam_type::text = p_exam_type)
    and (p_year is null or q.year = p_year)
  order by q.id
  offset v_offset
  limit p_question_count;
end;
$$;

revoke all on function public.select_random_question_ids(uuid[], text, integer, text, text, integer, uuid) from public, anon, authenticated;
grant execute on function public.select_random_question_ids(uuid[], text, integer, text, text, integer, uuid) to service_role;

-- Align the challenge participant record with the fields used by the app.
alter table public.utme_challenge_participants
  add column if not exists status text not null default 'registered',
  add column if not exists submitted_at timestamptz,
  add column if not exists time_used_seconds integer;

-- Challenge marks are scaled to 400 and can contain fractional marks.
alter table public.utme_challenge_participants
  alter column score type numeric(6,2) using score::numeric(6,2);

-- Recover participant result fields from already-linked submitted attempts.
update public.utme_challenge_participants p
set
  status = case
    when e.status::text in ('submitted', 'auto_submitted') then 'submitted'
    when e.status::text = 'in_progress' then 'in_progress'
    else p.status
  end,
  submitted_at = coalesce(p.submitted_at, e.submitted_at),
  time_used_seconds = coalesce(p.time_used_seconds, e.time_used_seconds),
  score = case
    when e.score is not null then round(e.score::numeric, 2)
    else p.score
  end
from public.exam_attempts e
where p.exam_attempt_id = e.id;

-- Browser clients must use the authenticated API routes. Never expose answer
-- keys or allow client-side mutation of authoritative exam records.
revoke all on table public.questions from anon, authenticated;
revoke all on table public.questions_public from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger
  on table public.exam_attempts from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger
  on table public.attempt_questions from anon, authenticated;
revoke all on table public.leaderboard_entries from anon, authenticated;
revoke all on table public.utme_challenge_participants from anon, authenticated;
revoke all on table public.utme_challenge_questions from anon, authenticated;

-- Keep read-only access to a student's own attempt and answer rows under RLS.
grant select on table public.exam_attempts to authenticated;
grant select on table public.attempt_questions to authenticated;
-- Server-side API routes use service_role for the safe question view.
grant select on table public.questions_public to service_role;
