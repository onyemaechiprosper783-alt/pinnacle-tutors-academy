import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentProfile } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

const updateSchema = z.object({
  is_published: z.boolean().optional(),
});

async function requireAdmin() {
  const caller = await getCurrentProfile();
  if (!caller || (caller.role !== 'admin' && caller.role !== 'super_admin')) return null;
  return caller;
}

function getStoragePath(photoUrl: string | null) {
  if (!photoUrl) return null;
  try {
    const url = new URL(photoUrl);
    const marker = '/storage/v1/object/public/testimonial-photos/';
    const index = url.pathname.indexOf(marker);
    if (index === -1) return null;
    return decodeURIComponent(url.pathname.slice(index + marker.length));
  } catch {
    return null;
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const caller = await requireAdmin();
  if (!caller) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const { id } = await params;
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid testimonial update.' }, { status: 400 });

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from('testimonials').update(parsed.data).eq('id', id).select('*').single();
    if (error || !data) return NextResponse.json({ error: error?.message || 'Could not update testimonial.' }, { status: 500 });
    return NextResponse.json({ testimonial: data });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not update testimonial.' }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const caller = await requireAdmin();
  if (!caller) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const { id } = await params;

  try {
    const admin = createAdminClient();
    const { data: testimonial, error: fetchError } = await admin
      .from('testimonials')
      .select('id, photo_url')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });
    if (!testimonial) return NextResponse.json({ error: 'Testimonial not found.' }, { status: 404 });

    const { data: deletedRows, error: deleteError } = await admin
      .from('testimonials')
      .delete()
      .eq('id', id)
      .select('id');

    if (deleteError) return NextResponse.json({ error: deleteError.message }, { status: 500 });
    if (!deletedRows?.length) return NextResponse.json({ error: 'No testimonial row was deleted.' }, { status: 409 });

    const photoPath = getStoragePath(testimonial.photo_url);
    if (photoPath) await admin.storage.from('testimonial-photos').remove([photoPath]);

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not delete testimonial.' }, { status: 500 });
  }
}
