import { createAdminClient } from '@/lib/supabase/admin';

export interface SelectQuestionsOptions {
  subjectIds: string[];
  mode: 'practice' | 'mock' | 'cbt' | 'utme_challenge' | 'millionaire';
  questionCount: number;
  difficulty?: 'easy' | 'medium' | 'hard';
  examType?: 'jamb' | 'waec' | 'utme' | 'general';
  year?: number;
  subjectQuestionCounts?: { subjectId: string; count: number }[];
}

function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

async function selectRandomIds(
  admin: ReturnType<typeof createAdminClient>,
  opts: SelectQuestionsOptions,
  count: number,
  specificSubjectId?: string,
  ignoreExamType = false,
): Promise<string[]> {
  const { data, error } = await admin.rpc('select_random_question_ids', {
    p_subject_ids: opts.subjectIds,
    p_mode: opts.mode,
    p_question_count: count,
    p_difficulty: opts.difficulty ?? null,
    p_exam_type: ignoreExamType ? null : (opts.examType ?? null),
    p_year: ignoreExamType ? null : (opts.year ?? null),
    p_specific_subject_id: specificSubjectId ?? null,
  });

  if (error) {
    console.error('Database question selection failed:', error);
    throw new Error('Could not load questions. Please try again.');
  }

  const rows = (data ?? []) as { question_id: string }[];
  return shuffle(rows.map((row) => row.question_id));
}

/**
 * Fetch only the requested question IDs. The database performs eligibility
 * filtering and sampling, avoiding a transfer of the full question bank.
 */
export async function selectQuestions(opts: SelectQuestionsOptions): Promise<string[]> {
  const admin = createAdminClient();

  if (opts.subjectQuestionCounts?.length) {
    const selectedIds: string[] = [];

    for (const item of opts.subjectQuestionCounts) {
      const pool = await selectRandomIds(
        admin,
        opts,
        item.count,
        item.subjectId,
        true,
      );

      if (pool.length < item.count) {
        throw new Error(
          `Not enough CBT questions for subject ${item.subjectId}. Required ${item.count}, but only ${pool.length} are available.`,
        );
      }
      selectedIds.push(...pool);
    }

    const requiredTotal = opts.subjectQuestionCounts.reduce(
      (total, item) => total + item.count,
      0,
    );
    if (selectedIds.length !== requiredTotal) {
      throw new Error(`Could not create the required CBT. Required ${requiredTotal}, but selected ${selectedIds.length}.`);
    }
    return shuffle(selectedIds);
  }

  const pool = await selectRandomIds(admin, opts, opts.questionCount);
  if (pool.length < opts.questionCount) {
    throw new Error(
      `Not enough questions available. Required ${opts.questionCount}, but only ${pool.length} are available.`,
    );
  }
  return pool;
}
