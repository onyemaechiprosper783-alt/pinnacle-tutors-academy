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
