import { createAdminClient } from '@/lib/supabase/admin';

export interface ScoreResult {
  total_questions: number;
  correct_count: number;
  incorrect_count: number;
  unanswered_count: number;
  score: number;
}

/**
 * Score an attempt and persist question-level correctness in a single
 * database function call. The function is restricted to service_role.
 */
export async function scoreAttempt(attemptId: string): Promise<ScoreResult> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc('score_exam_attempt', {
    p_attempt_id: attemptId,
  });

  if (error || !data || typeof data !== 'object') {
    console.error('Exam scoring RPC failed:', error);
    throw new Error('Could not score exam.');
  }

  const result = data as Record<string, unknown>;
  const fields = [
    'total_questions',
    'correct_count',
    'incorrect_count',
    'unanswered_count',
    'score',
  ] as const;

  for (const field of fields) {
    if (typeof result[field] !== 'number' || !Number.isFinite(result[field])) {
      throw new Error('The scoring service returned an invalid result.');
    }
  }

  return {
    total_questions: result.total_questions as number,
    correct_count: result.correct_count as number,
    incorrect_count: result.incorrect_count as number,
    unanswered_count: result.unanswered_count as number,
    score: result.score as number,
  };
}
