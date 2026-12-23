let cachedToken = null;
let tokenExpiresAt = 0;
let tokenPromise = null;

const AUTH_URL = "https://oauth2.quran.foundation/oauth2/token";
const API_BASE = "https://apis.quran.foundation/content/api/v4";
const MUSHAF_ID = 5;
const MAX_PER_PAGE = 50;

async function getQuranToken(env) {
  if (!env.QF_CLIENT_ID || !env.QF_CLIENT_SECRET) {
    throw new Error("Quran Foundation credentials are missing.");
  }

  if (cachedToken && Date.now() < tokenExpiresAt - 60000) {
    return cachedToken;
  }

  if (tokenPromise) return tokenPromise;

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
      "Cache-Control": response.ok
        ? "public, max-age=1800"
        : "no-store",
      "Access-Control-Allow-Origin": "*"
    }
  });
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*"
    }
  });
}

function getLanguage(request) {
  const url = new URL(request.url);
  return url.searchParams.get("language") || "ar";
}

function copyPaginationParams(incomingUrl, apiUrl) {
  const page = Number(incomingUrl.searchParams.get("page") || 1);
  const requestedPerPage = Number(
    incomingUrl.searchParams.get("per_page") || MAX_PER_PAGE
  );

  apiUrl.searchParams.set(
    "page",
    String(Number.isInteger(page) && page > 0 ? page : 1)
  );

  apiUrl.searchParams.set(
    "per_page",
    String(
      Number.isInteger(requestedPerPage) && requestedPerPage > 0
        ? Math.min(requestedPerPage, MAX_PER_PAGE)
        : MAX_PER_PAGE
    )
  );

  const fields = incomingUrl.searchParams.get("fields");
  if (fields) apiUrl.searchParams.set("fields", fields);
}

/*
 * الحقول الإضافية ضرورية للتنقل:
 * page_number: بداية السورة والجزء والربع.
 * juz_number: معرفة الجزء الحالي.
 * rub_el_hizb_number: استخراج الأرباع.
 */
function setVerseParams(apiUrl, language) {
  apiUrl.searchParams.set("language", language);
  apiUrl.searchParams.set("mushaf", String(MUSHAF_ID));
  apiUrl.searchParams.set("words", "true");

  apiUrl.searchParams.set(
    "fields",
    [
      "text_uthmani",
      "page_number",
      "juz_number",
      "rub_el_hizb_number",
      "chapter_id",
      "verse_number",
      "verse_key"
    ].join(",")
  );

  apiUrl.searchParams.set(
    "word_fields",
    [
      "text_uthmani",
      "text_uthmani_tajweed",
      "text_qpc_hafs",
      "position",
      "page_number",
      "line_number",
      "verse_key",
      "char_type_name"
    ].join(",")
  );

  apiUrl.searchParams.set("per_page", String(MAX_PER_PAGE));
}

async function getChapters(request, env) {
  const apiUrl = new URL(`${API_BASE}/chapters`);
  apiUrl.searchParams.set("language", getLanguage(request));
  return callQuranAPI(apiUrl.toString(), env);
}

async function getVerses(request, env, chapterNumber) {
  const incomingUrl = new URL(request.url);
  const apiUrl = new URL(
    `${API_BASE}/verses/by_chapter/${chapterNumber}`
  );

  setVerseParams(apiUrl, getLanguage(request));
  copyPaginationParams(incomingUrl, apiUrl);

  return callQuranAPI(apiUrl.toString(), env);
}

async function getMushafPage(request, env, pageNumber) {
  const apiUrl = new URL(
    `${API_BASE}/verses/by_page/${pageNumber}`
  );

  setVerseParams(apiUrl, getLanguage(request));
  return callQuranAPI(apiUrl.toString(), env);
}

async function getTajweedPage(request, env, pageNumber) {
  const apiUrl = new URL(
    `${API_BASE}/quran/verses/uthmani_tajweed`
  );

  apiUrl.searchParams.set("page_number", String(pageNumber));
  apiUrl.searchParams.set("mushaf", String(MUSHAF_ID));

  return callQuranAPI(apiUrl.toString(), env);
}

async function getJuz(request, env, juzNumber) {
  const incomingUrl = new URL(request.url);
  const apiUrl = new URL(
    `${API_BASE}/verses/by_juz/${juzNumber}`
  );

  setVerseParams(apiUrl, getLanguage(request));
  copyPaginationParams(incomingUrl, apiUrl);

  return callQuranAPI(apiUrl.toString(), env);
}

async function getRub(request, env, rubNumber) {
  const incomingUrl = new URL(request.url);
  const apiUrl = new URL(
    `${API_BASE}/verses/by_rub_el_hizb/${rubNumber}`
  );

  setVerseParams(apiUrl, getLanguage(request));
  copyPaginationParams(incomingUrl, apiUrl);

  return callQuranAPI(apiUrl.toString(), env);
}

async function getRecitations(request, env) {
  const apiUrl = new URL(`${API_BASE}/resources/recitations`);
  apiUrl.searchParams.set("language", getLanguage(request));
  return callQuranAPI(apiUrl.toString(), env);
}

async function getSurahRecitation(
  request,
  env,
  recitationId,
  chapterNumber
) {
  const incomingUrl = new URL(request.url);

  const apiUrl = new URL(
    `${API_BASE}/recitations/${recitationId}/by_chapter/${chapterNumber}`
  );

  copyPaginationParams(incomingUrl, apiUrl);

  if (!apiUrl.searchParams.has("fields")) {
    apiUrl.searchParams.set(
      "fields",
      "chapter_id,verse_number,verse_key,page_number,url,duration"
    );
  }

  return callQuranAPI(apiUrl.toString(), env);
}

function isValidNumber(value, min, max) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max;
}

function errorDetails(error) {
  return error?.message || "Unknown error";
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    }

    const isChapters = path === "/api/quran/chapters";

    const versesMatch = path.match(
      /^\/api\/quran\/verses\/(\d+)$/
    );

    const pageMatch = path.match(
      /^\/api\/quran\/pages\/(\d+)$/
    );

    const tajweedMatch = path.match(
      /^\/api\/quran\/tajweed\/pages\/(\d+)$/
    );

    const juzMatch = path.match(
      /^\/api\/quran\/juz\/(\d+)$/
    );

    const rubMatch = path.match(
      /^\/api\/quran\/rub\/(\d+)$/
    );

    const recitationsMatch =
      path === "/api/quran/recitations";

    const surahRecitationMatch = path.match(
      /^\/api\/quran\/recitations\/(\d+)\/chapters\/(\d+)$/
    );

    const isQuranEndpoint =
      isChapters ||
      versesMatch ||
      pageMatch ||
      tajweedMatch ||
      juzMatch ||
      rubMatch ||
      recitationsMatch ||
      surahRecitationMatch;

    if (!isQuranEndpoint) {
      return env.ASSETS.fetch(request);
    }

    if (request.method !== "GET") {
      return jsonResponse(
        { error: "Method not allowed." },
        405
      );
    }

    try {
      if (isChapters) {
        return await getChapters(request, env);
      }

      if (versesMatch) {
        const chapterNumber = Number(versesMatch[1]);

        if (!isValidNumber(chapterNumber, 1, 114)) {
          return jsonResponse({
            error: "Chapter number must be between 1 and 114."
          }, 400);
        }

        return await getVerses(request, env, chapterNumber);
      }

      if (pageMatch) {
        const pageNumber = Number(pageMatch[1]);

        if (!isValidNumber(pageNumber, 1, 604)) {
          return jsonResponse({
            error: "Page number must be between 1 and 604."
          }, 400);
        }

        return await getMushafPage(request, env, pageNumber);
      }

      if (tajweedMatch) {
        const pageNumber = Number(tajweedMatch[1]);

        if (!isValidNumber(pageNumber, 1, 604)) {
          return jsonResponse({
            error: "Page number must be between 1 and 604."
          }, 400);
        }

        return await getTajweedPage(request, env, pageNumber);
      }

      if (juzMatch) {
        const juzNumber = Number(juzMatch[1]);

        if (!isValidNumber(juzNumber, 1, 30)) {
          return jsonResponse({
            error: "Juz number must be between 1 and 30."
          }, 400);
        }

        return await getJuz(request, env, juzNumber);
      }

      if (rubMatch) {
        const rubNumber = Number(rubMatch[1]);

        if (!isValidNumber(rubNumber, 1, 240)) {
          return jsonResponse({
            error: "Rub number must be between 1 and 240."
          }, 400);
        }

        return await getRub(request, env, rubNumber);
      }

      if (recitationsMatch) {
        return await getRecitations(request, env);
      }

      if (surahRecitationMatch) {
        const recitationId = Number(surahRecitationMatch[1]);
        const chapterNumber = Number(surahRecitationMatch[2]);

        if (!isValidNumber(recitationId, 1, 10000)) {
          return jsonResponse({
            error: "Invalid recitation ID."
          }, 400);
        }

        if (!isValidNumber(chapterNumber, 1, 114)) {
          return jsonResponse({
            error: "Chapter number must be between 1 and 114."
          }, 400);
        }

        return await getSurahRecitation(
          request,
          env,
          recitationId,
          chapterNumber
        );
      }
    } catch (error) {
      return jsonResponse({
        error: "Unable to connect to Quran Foundation.",
        details: errorDetails(error)
      }, 502);
    }

    return env.ASSETS.fetch(request);
  }
};
