let cachedToken = null;
let tokenExpiresAt = 0;
let tokenPromise = null;

const AUTH_URL = "https://oauth2.quran.foundation/oauth2/token";
const API_BASE = "https://apis.quran.foundation/content/api/v4";
const MUSHAF_ID = 5;

async function getQuranToken(env) {
  if (!env.QF_CLIENT_ID || !env.QF_CLIENT_SECRET) {
    throw new Error("Quran Foundation credentials are missing.");
  }

  if (cachedToken && Date.now() < tokenExpiresAt - 60000) {
    return cachedToken;
  }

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

async function callQuranAPI(apiUrl, env) {
  const token = await getQuranToken(env);

  const response = await fetch(apiUrl, {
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

async function getChapters(request, env) {
  const incomingUrl = new URL(request.url);
  const language = incomingUrl.searchParams.get("language") || "ar";

  const apiUrl = new URL(`${API_BASE}/chapters`);
  apiUrl.searchParams.set("language", language);

  return callQuranAPI(apiUrl.toString(), env);
}

async function getVerses(request, env, chapterNumber) {
  const incomingUrl = new URL(request.url);
  const language = incomingUrl.searchParams.get("language") || "ar";

  const apiUrl = new URL(
    `${API_BASE}/verses/by_chapter/${chapterNumber}`
  );

  apiUrl.searchParams.set("language", language);
  apiUrl.searchParams.set("fields", "text_uthmani");
  apiUrl.searchParams.set("per_page", "50");

  return callQuranAPI(apiUrl.toString(), env);
}

async function getMushafPage(request, env, pageNumber) {
  const incomingUrl = new URL(request.url);
  const language = incomingUrl.searchParams.get("language") || "ar";

  const apiUrl = new URL(
    `${API_BASE}/verses/by_page/${pageNumber}`
  );

  apiUrl.searchParams.set("language", language);
  apiUrl.searchParams.set("mushaf", String(MUSHAF_ID));
  apiUrl.searchParams.set("words", "true");
  apiUrl.searchParams.set("fields", "text_uthmani");
  apiUrl.searchParams.set(
    "word_fields",
    "text_uthmani,position,page_number,line_number"
  );
  apiUrl.searchParams.set("per_page", "50");

  return callQuranAPI(apiUrl.toString(), env);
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

    const isChapters =
      url.pathname === "/api/quran/chapters";

    const versesMatch = url.pathname.match(
      /^\/api\/quran\/verses\/(\d+)$/
    );

    const pageMatch = url.pathname.match(
      /^\/api\/quran\/pages\/(\d+)$/
    );

    const isQuranEndpoint =
      isChapters || versesMatch || pageMatch;

    if (request.method !== "GET" && isQuranEndpoint) {
      return jsonResponse(
        { error: "Method not allowed." },
        405
      );
    }

    if (isChapters) {
      try {
        return await getChapters(request, env);
      } catch (error) {
        return jsonResponse({
          error: "Unable to connect to Quran Foundation.",
          details: error.message
        }, 502);
      }
    }

    if (versesMatch) {
      const chapterNumber = Number(versesMatch[1]);

      if (chapterNumber < 1 || chapterNumber > 114) {
        return jsonResponse({
          error: "Chapter number must be between 1 and 114."
        }, 400);
      }

      try {
        return await getVerses(
          request,
          env,
          chapterNumber
        );
      } catch (error) {
        return jsonResponse({
          error: "Unable to fetch Quran verses.",
          details: error.message
        }, 502);
      }
    }

    if (pageMatch) {
      const pageNumber = Number(pageMatch[1]);

      if (pageNumber < 1 || pageNumber > 604) {
        return jsonResponse({
          error: "Page number must be between 1 and 604."
        }, 400);
      }

      try {
        return await getMushafPage(
          request,
          env,
          pageNumber
        );
      } catch (error) {
        return jsonResponse({
          error: "Unable to fetch Mushaf page.",
          details: error.message
        }, 502);
      }
    }

    return env.ASSETS.fetch(request);
  }
};
