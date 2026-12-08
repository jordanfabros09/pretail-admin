import { supabase } from "./supabaseClient";

/** Read-only Organization 1 API. The browser sends only the Super Admin access token. */
export async function org1Api(resource, params = {}) {
  if (!supabase)
    throw new Error("Super Admin authentication is not configured.");
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error) throw error;
  if (!session?.access_token)
    throw new Error(
      "Your Super Admin session has expired. Please sign in again.",
    );
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "")
      search.set(key, String(value));
  }
  const response = await fetch(
    `/api/org1/${encodeURIComponent(resource)}?${search}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        Accept: "application/json",
      },
      credentials: "same-origin",
    },
  );
  const contentType = response.headers.get("content-type") || "";
  const body = contentType.includes("application/json")
    ? await response.json().catch(() => null)
    : null;
  if (!response.ok)
    throw new Error(
      body?.error || `Organization 1 request failed (${response.status}).`,
    );
  // A 200 that is not JSON means the request never reached the serverless function
  // (for example the SPA fallback served index.html because /api/org1 is not deployed).
  if (body === null)
    throw new Error(
      "Organization 1 API returned an unexpected response. Check that the /api/org1 serverless function is deployed.",
    );
  return body;
}
