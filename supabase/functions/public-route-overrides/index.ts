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

  // Use the secret key only as an apikey header. Modern sb_secret keys are not JWTs
  // and must not be sent as Authorization: Bearer tokens.
  const queryUrl = new URL("/rest/v1/route_pharmacy_overrides", supabaseUrl);
  queryUrl.searchParams.set("select", "pharmacy_number,pharmacy_name,address");
  queryUrl.searchParams.set("tour_number", `eq.${tourNumber}`);
  queryUrl.searchParams.set("order", "pharmacy_number.asc");

  const upstreamHeaders: Record<string, string> = { apikey: secretKey };
  // Legacy service_role keys are JWTs and also need the Bearer header.
  // Modern sb_secret keys are not JWTs and must only be sent as apikey.
  if (!secretKey.startsWith("sb_secret_")) {
    upstreamHeaders.Authorization = `Bearer ${secretKey}`;
  }

  let response: Response;
  try {
    response = await fetch(queryUrl, {
      method: "GET",
      headers: upstreamHeaders,
    });
  } catch (error) {
    console.error("Route override request failed:", error);
    return json({ error: "Unable to load route updates" }, 502);
  }

  if (!response.ok) {
    console.error("Route override lookup failed:", response.status);
    return json({ error: "Unable to load route updates" }, 500);
  }

  const rows = await response.json();
  if (!Array.isArray(rows)) {
    return json({ error: "Unexpected database response" }, 500);
  }

  // Re-project the response so no unexpected database columns can escape.
  const safeRows = rows.map((row: Record<string, unknown>) => ({
    pharmacy_number: row.pharmacy_number,
    pharmacy_name: row.pharmacy_name,
    address: row.address,
  }));

  return json(safeRows);
});
