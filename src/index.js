let cachedToken = null;
let tokenExpiresAt = 0;
let tokenPromise = null;

const AUTH_URL = "https://oauth2.quran.foundation/oauth2/token";
const API_BASE = "https://apis.quran.foundation/content/api/v4";

async function getQuranToken(env) {
  if (!env.QF_CLIENT_ID || !env.QF_CLIENT_SECRET) {
    throw new Error("Quran Foundation credentials are missing.");
  }

  // Reuse the token while it is still valid.
  if (cachedToken && Date.now() < tokenExpiresAt - 60000) {
    return cachedToken;
  }

  // Prevent simultaneous requests for multiple tokens.
  if (tokenPromise) {
    return tokenPromise;
  }

  tokenPromise = (async () => {
    const credentials = btoa(
      `${env.QF_CLIENT_ID}:${env.QF_CLIENT_SECRET}`
    );

    const body = new URLSearchParams({
      grant_type: "client_credentials",
      scope: "content.quran.read"
    });

    const response = await fetch(AUTH_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${credentials}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body
    });

    if (!response.ok) {
      throw new Error(
        `Quran authentication failed (${response.status}).`
      );
    }

    const data = await response.json();

    if (!data.access_token) {
      throw new Error("No access token was returned.");
    }

    cachedToken = data.access_token;
    tokenExpiresAt =
      Date.now() + (Number(data.expires_in) || 3600) * 1000;

    return cachedToken;
  })();

  try {
    return await tokenPromise;
  } finally {
    tokenPromise = null;
  }
}

async function getChapters(request, env) {
  const token = await getQuranToken(env);

  const incomingUrl = new URL(request.url);
  const language = incomingUrl.searchParams.get("language") || "ar";

  const apiUrl = new URL(`${API_BASE}/chapters`);
  apiUrl.searchParams.set("language", language);

  const response = await fetch(apiUrl.toString(), {
    method: "GET",
    headers: {
      "x-auth-token": token,
      "x-client-id": env.QF_CLIENT_ID
    }
  });

  const data = await response.text();

  return new Response(data, {
    status: response.status,
    headers: {
      "Content-Type":
        response.headers.get("Content-Type") || "application/json",
      "Cache-Control": "public, max-age=3600"
    }
  });
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/quran/chapters") {
      if (request.method !== "GET") {
        return jsonResponse(
          { error: "Method not allowed." },
          405
        );
      }

      try {
        return await getChapters(request, env);
      } catch (error) {
        // Do not expose credentials or access tokens.
        return jsonResponse(
          {
            error: "Unable to connect to Quran Foundation.",
            details: error.message
          },
          502
        );
      }
    }

    return env.ASSETS.fetch(request);
  }
};
