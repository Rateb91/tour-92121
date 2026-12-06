import { createClient } from "npm:@supabase/supabase-js@2";

const allowedTours = new Set(["92121", "92113", "H594"]);
const corsHeaders = {
  "Access-Control-Allow-Origin": "https://rateb91.github.io",
  "Access-Control-Allow-Headers": "content-type, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const origin = req.headers.get("origin");
  if (origin && origin !== "https://rateb91.github.io") {
    return json({ error: "Origin not allowed" }, 403);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const tourNumber =
    typeof body === "object" && body !== null && "tour_number" in body
      ? (body as { tour_number: unknown }).tour_number
      : null;

  if (typeof tourNumber !== "string" || !allowedTours.has(tourNumber)) {
    return json({ error: "Tour not available" }, 404);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
  const legacyServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  let secretKey = legacyServiceKey;

  if (secretKeysRaw) {
    try {
      secretKey = JSON.parse(secretKeysRaw).default ?? legacyServiceKey;
    } catch {
      return json({ error: "Server configuration error" }, 500);
    }
  }

  if (!supabaseUrl || !secretKey) {
    return json({ error: "Server configuration error" }, 500);
  }

  const admin = createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data, error } = await admin
    .from("route_pharmacy_overrides")
    .select("pharmacy_number, pharmacy_name, address")
    .eq("tour_number", tourNumber)
    .order("pharmacy_number", { ascending: true });

  if (error) {
    console.error("Route override lookup failed:", error.message);
    return json({ error: "Unable to load route updates" }, 500);
  }

  return json(data ?? []);
});
