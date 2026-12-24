import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { getCurrentProfile } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SYSTEM_PROMPT = `You are Nia, the AI Tutor for Pinnacle Tutors Academy. You are a patient, intelligent teacher. Explain answers clearly and at an appropriate student level. Prefer step-by-step teaching, examples, and simple language. Help with school subjects, exam preparation, concepts, calculations, writing, study skills, and general educational questions. If a student asks for an answer, explain the reasoning so they learn it. Never claim certainty when you are unsure; say what you know and suggest how to verify uncertain facts. Do not help a student cheat on an active exam or challenge.`;

export async function POST(request: Request) {
  try {
    const profile = await getCurrentProfile();
    if (!profile) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await request.json();
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    if (!message) return NextResponse.json({ error: 'Message is required.' }, { status: 400 });
    if (message.length > 4000) return NextResponse.json({ error: 'Message is too long.' }, { status: 400 });

    // Enforce the exam restriction on the server. Never trust a client-supplied
    // activeAttempt flag because it can be omitted or edited by the browser.
    const admin = createAdminClient();
    const { data: activeAttempt, error: activeAttemptError } = await admin
      .from('exam_attempts')
      .select('id')
      .eq('student_id', profile.id)
      .eq('status', 'in_progress')
      .limit(1)
      .maybeSingle();

    if (activeAttemptError) {
      console.error('AI Tutor active-attempt check failed:', activeAttemptError);
      return NextResponse.json({ error: 'Could not verify exam status. Please try again.' }, { status: 503 });
    }
    if (activeAttempt) {
      return NextResponse.json({ error: 'Nia is unavailable while you are writing an exam or challenge.' }, { status: 403 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      console.error('AI Tutor configuration error: GEMINI_API_KEY is missing from this deployment.');
      return NextResponse.json({ error: 'AI Tutor is not configured yet. Please check the Vercel GEMINI_API_KEY setting and redeploy.' }, { status: 503 });
    }

    const ai = new GoogleGenAI({ apiKey });
    const chunks = await ai.models.generateContentStream({
      model: process.env.GEMINI_MODEL || 'gemini-3.6-flash',
      contents: message,
      config: {
        systemInstruction: SYSTEM_PROMPT,
        maxOutputTokens: 1200,
      },
    });

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const chunk of chunks) {
            if (request.signal.aborted) break;
            if (chunk.text) controller.enqueue(encoder.encode(chunk.text));
          }
          controller.close();
        } catch (error) {
          console.error('AI Tutor stream error:', error);
          controller.error(error);
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error('AI Tutor Gemini error:', error);
    return NextResponse.json({
      error: 'The AI Tutor could not answer right now. Please try again.',
    }, { status: 500 });
  }
}
