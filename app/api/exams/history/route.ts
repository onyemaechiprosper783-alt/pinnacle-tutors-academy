import { NextResponse } from 'next/server';
import { getCurrentProfile } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

export async function GET() {
  const caller = await getCurrentProfile();

  if (!caller) {
    return NextResponse.json(
      { error: 'Not authorized.' },
      { status: 401 }
    );
  }

  const admin = createAdminClient();

  const { data: attempts, error } = await admin
    .from('exam_attempts')
    .select(
      'id, mode, subject_ids, config, status, started_at, submitted_at, duration_seconds, time_used_seconds, total_questions, correct_count, incorrect_count, unanswered_count, score'
    )
    .eq('student_id', caller.id)
    .order('started_at', { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json(
      { error: 'Could not load exam history.' },
      { status: 500 }
    );
  }

  const rows = attempts ?? [];
  const challengeRoundIds = Array.from(new Set(rows
    .map((attempt) => { const config = attempt.config as { round_id?: string | null; challenge?: { round_id?: string | null } | null } | null; return config?.round_id ?? config?.challenge?.round_id; })
    .filter((id): id is string => Boolean(id))));

  const releasedRounds = new Set<string>();
  if (challengeRoundIds.length) {
    const { data: rounds, error: roundsError } = await admin
      .from('challenge_rounds')
      .select('id, results_released')
      .in('id', challengeRoundIds);
    if (roundsError) {
      console.error('Challenge result-release lookup failed:', roundsError);
      return NextResponse.json({ error: 'Could not verify result availability.' }, { status: 503 });
    }
    for (const round of rounds ?? []) {
      if (round.results_released) releasedRounds.add(round.id);
    }
  }

  const safeAttempts = rows.map(({ config, ...attempt }) => {
    const challengeConfig = config as { round_id?: string | null; challenge?: { round_id?: string | null } | null } | null;
    const roundId = challengeConfig?.round_id ?? challengeConfig?.challenge?.round_id;
    const hideResult = Boolean(roundId) && !releasedRounds.has(roundId!);
    return hideResult
      ? { ...attempt, score: null, correct_count: null, incorrect_count: null, unanswered_count: null }
      : attempt;
  });

  return NextResponse.json({ attempts: safeAttempts });
}
