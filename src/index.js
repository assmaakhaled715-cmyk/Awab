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

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function getLanguage(request) {
  const url = new URL(request.url);
  return url.searchParams.get("language") || "ar";
}

function copyPaginationParams(incomingUrl, apiUrl) {
  for (const key of ["page", "per_page", "fields"]) {
    const value = incomingUrl.searchParams.get(key);
    if (value) apiUrl.searchParams.set(key, value);
  }
}

function setVerseParams(apiUrl, language) {
  apiUrl.searchParams.set("language", language);
  apiUrl.searchParams.set("mushaf", String(MUSHAF_ID));
  apiUrl.searchParams.set("words", "true");
  apiUrl.searchParams.set("fields", "text_uthmani");
  apiUrl.searchParams.set(
    "word_fields",
    "text_uthmani,position,page_number,line_number"
  );
  apiUrl.searchParams.set("per_page", "50");
}

async function getChapters(request, env) {
  const language = getLanguage(request);

  const apiUrl = new URL(`${API_BASE}/chapters`);
  apiUrl.searchParams.set("language", language);

  return callQuranAPI(apiUrl.toString(), env);
}

async function getVerses(request, env, chapterNumber) {
  const language = getLanguage(request);

  const apiUrl = new URL(
    `${API_BASE}/verses/by_chapter/${chapterNumber}`
  );

  apiUrl.searchParams.set("language", language);
  apiUrl.searchParams.set("fields", "text_uthmani");
  apiUrl.searchParams.set("per_page", "50");

  return callQuranAPI(apiUrl.toString(), env);
}

async function getMushafPage(request, env, pageNumber) {
  const language = getLanguage(request);

  const apiUrl = new URL(
    `${API_BASE}/verses/by_page/${pageNumber}`
  );

  setVerseParams(apiUrl, language);

  return callQuranAPI(apiUrl.toString(), env);
}

/*
  نص التجويد العثماني الملوّن.
  يرجع النص وفي داخله وسوم tajweed الرسمية التي تحدد أحكام التجويد.
*/
async function getTajweedPage(request, env, pageNumber) {
  const apiUrl = new URL(
    `${API_BASE}/quran/verses/uthmani_tajweed`
  );

  apiUrl.searchParams.set("page_number", String(pageNumber));

  return callQuranAPI(apiUrl.toString(), env);
}

/*
  جلب آيات جزء محدد.
*/
async function getJuz(request, env, juzNumber) {
  const incomingUrl = new URL(request.url);
  const apiUrl = new URL(
    `${API_BASE}/verses/by_juz/${juzNumber}`
  );

  setVerseParams(apiUrl, getLanguage(request));
  copyPaginationParams(incomingUrl, apiUrl);

  return callQuranAPI(apiUrl.toString(), env);
}

/*
  جلب آيات ربع محدد من الأرباع الـ240.
*/
async function getRub(request, env, rubNumber) {
  const incomingUrl = new URL(request.url);
  const apiUrl = new URL(
    `${API_BASE}/verses/by_rub_el_hizb/${rubNumber}`
  );

  setVerseParams(apiUrl, getLanguage(request));
  copyPaginationParams(incomingUrl, apiUrl);

  return callQuranAPI(apiUrl.toString(), env);
}

/*
  قائمة القراء المتاحين للتلاوة آية بآية.
*/
async function getRecitations(request, env) {
  const incomingUrl = new URL(request.url);
  const apiUrl = new URL(`${API_BASE}/resources/recitations`);

  apiUrl.searchParams.set(
    "language",
    incomingUrl.searchParams.get("language") || "ar"
  );

  return callQuranAPI(apiUrl.toString(), env);
}

/*
  ملفات تلاوة سورة محددة للقارئ المختار.
*/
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

  if (!apiUrl.searchParams.has("per_page")) {
    apiUrl.searchParams.set("per_page", "50");
  }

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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    const isChapters =
      path === "/api/quran/chapters";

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

    if (isQuranEndpoint && request.method !== "GET") {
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

      if (!isValidNumber(chapterNumber, 1, 114)) {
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

      if (!isValidNumber(pageNumber, 1, 604)) {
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

    if (tajweedMatch) {
      const pageNumber = Number(tajweedMatch[1]);

      if (!isValidNumber(pageNumber, 1, 604)) {
        return jsonResponse({
          error: "Page number must be between 1 and 604."
        }, 400);
      }

      try {
        return await getTajweedPage(
          request,
          env,
          pageNumber
        );
      } catch (error) {
        return jsonResponse({
          error: "Unable to fetch Tajweed text.",
          details: error.message
        }, 502);
      }
    }

    if (juzMatch) {
      const juzNumber = Number(juzMatch[1]);

      if (!isValidNumber(juzNumber, 1, 30)) {
        return jsonResponse({
          error: "Juz number must be between 1 and 30."
        }, 400);
      }

      try {
        return await getJuz(
          request,
          env,
          juzNumber
        );
      } catch (error) {
        return jsonResponse({
          error: "Unable to fetch Juz verses.",
          details: error.message
        }, 502);
      }
    }

    if (rubMatch) {
      const rubNumber = Number(rubMatch[1]);

      if (!isValidNumber(rubNumber, 1, 240)) {
        return jsonResponse({
          error: "Rub number must be between 1 and 240."
        }, 400);
      }

      try {
        return await getRub(
          request,
          env,
          rubNumber
        );
      } catch (error) {
        return jsonResponse({
          error: "Unable to fetch Rub verses.",
          details: error.message
        }, 502);
      }
    }

    if (recitationsMatch) {
      try {
        return await getRecitations(request, env);
      } catch (error) {
        return jsonResponse({
          error: "Unable to fetch recitations.",
          details: error.message
        }, 502);
      }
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

      try {
        return await getSurahRecitation(
          request,
          env,
          recitationId,
          chapterNumber
        );
      } catch (error) {
        return jsonResponse({
          error: "Unable to fetch Surah recitation.",
          details: error.message
        }, 502);
      }
    }

    return env.ASSETS.fetch(request);
  }
};
