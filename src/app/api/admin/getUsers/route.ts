import { createClient } from "../../../../../utils/supabase/server";
import { cookies } from "next/headers";

interface UserData {
  id: string;
  name: string;
  role: string;
  profilePicture: string;
  slack_userid: string;
}

export async function GET() {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);

    const { data, error } = await supabase
      .from('users')
      .select('uuid, name, role, pictureLink, slackUserId');

    if (error) {
      throw new Error(`Failed to fetch users: ${error.message}`);
    }

    const users: UserData[] = (data ?? []).map((row) => ({
      id: row.uuid,
      name: row.name,
      role: row.role,
      profilePicture: row.pictureLink ?? '',
      slack_userid: row.slackUserId ?? '',
    }));

    return Response.json(users);
  } catch (err) {
    console.error(err);
    return Response.json(
      { error: err instanceof Error ? err.message : 'Unknown error' },
      { status: 500 }
    );
  }
}