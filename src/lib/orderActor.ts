import { NextResponse } from "next/server";
import type { createClient } from "../../utils/supabase/server";

export async function getOrderActor(supabase: ReturnType<typeof createClient>) {
  const { data, error } = await supabase.auth.getUser();
  const id = data?.user?.id;
  if (error || !id) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("role")
    .eq("user_id", id)
    .maybeSingle();
  if (profileError) {
    return NextResponse.json({ error: "Unable to verify role" }, { status: 500 });
  }
  if (!profile?.role) {
    return NextResponse.json({ error: "Missing user role" }, { status: 403 });
  }
  return { id, role: String(profile.role) };
}
