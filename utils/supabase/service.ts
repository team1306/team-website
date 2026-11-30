//NEVER EVER EVER IMPORT INTO A CLIENT ACESSIBLE PLACE
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createLocalClient } from "../../src/lib/local-data";
import { isLocalMode } from "../../src/lib/local-mode";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;

export const createServiceClient = () => {
  if (isLocalMode()) return createLocalClient();

  return createSupabaseClient(supabaseUrl!, secretKey!, {
    auth: { persistSession: false },
  });
};
