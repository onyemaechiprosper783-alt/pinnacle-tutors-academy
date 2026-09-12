import { NextResponse } from 'next/server';
import { getCurrentProfile } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

async function requireAdmin() {
  const caller = await getCurrentProfile();
  if (!caller || (caller.role !== 'admin' && caller.role !== 'super_admin')) return null;
  return caller;
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const caller = await requireAdmin();
  if (!caller) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body.is_published !== 'boolean') {
    return NextResponse.json({ error: 'Invalid class note update.' }, { status: 400 });
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('class_notes')
      .update({ is_published: body.is_published, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('id,is_published')
      .single();

    if (error || !data) return NextResponse.json({ error: error?.message || 'Could not update class note.' }, { status: 500 });
    return NextResponse.json({ note: data });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not update class note.' }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const caller = await requireAdmin();
  if (!caller) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const { id } = await params;

  try {
    const admin = createAdminClient();
    const { data: note, error: fetchError } = await admin
      .from('class_notes')
      .select('id,file_path')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });
    if (!note) return NextResponse.json({ error: 'Class note not found.' }, { status: 404 });

    const { data: deletedRows, error: deleteError } = await admin
      .from('class_notes')
      .delete()
      .eq('id', id)
      .select('id');

    if (deleteError) return NextResponse.json({ error: deleteError.message }, { status: 500 });
    if (!deletedRows?.length) return NextResponse.json({ error: 'No class note row was deleted.' }, { status: 409 });

    if (note.file_path) {
      const { error: storageError } = await admin.storage.from('class-notes').remove([note.file_path]);
      if (storageError) console.error('CLASS NOTE FILE CLEANUP ERROR:', storageError);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not delete class note.' }, { status: 500 });
  }
}
