import wtf from "wtf_wikipedia";
import { parse } from "node-html-parser";
import he from "he";
import randomFromArray from "./randomFromArray.js";
import sleep from "./sleep.js";
import getUserAgent from "./getSCBUserAgent.js";
import { json as fetchJSON } from "./fetch.js";

const WIKIPEDIA_API_URL = "https://en.wikipedia.org/w/api.php";
const headers = { "User-Agent": getUserAgent() };

export const getMainImage = async (wikipediaUrl) => {
  const pageTitle = wikipediaUrl.split("/wiki/")[1];
  try {
    const params = new URLSearchParams({
      action: "query",
      titles: decodeURIComponent(pageTitle),
      prop: "pageimages",
      pithumbsize: "1000",
      format: "json",
    });
    const data = await fetchJSON(`${WIKIPEDIA_API_URL}?${params}`, { headers });
    const page = Object.values(data.query.pages)[0];
    return page?.thumbnail?.source || null;
  } catch (err) {
    console.log("wikipedia:getMainImage:error", err);
    return null;
  }
};

export const getPageSummary = async (wikipediaUrl) => {
  const pageTitle = wikipediaUrl.split("/wiki/")[1];
  try {
    const resp = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${pageTitle}`,
      { headers },
    );
    if (
      !resp.ok ||
      !resp.headers.get("content-type")?.includes("application/json")
    ) {
      return {};
    }
    const { title, extract } = await resp.json();
    return { title, description: extract };
  } catch (error) {
    console.log("wikipedia:getPageSummary:error", error);
    return {};
  }
};

export const getWikipediaPage = async (title) => {
  try {
    const encodedTitle = encodeURIComponent(title);
    const url = `${WIKIPEDIA_API_URL}?action=query&titles=${encodedTitle}&format=json&formatversion=2`;
    const data = await fetchJSON(url, { headers });

    if (data.query.pages[0].missing !== true) {
      const pageTitle = data.query.pages[0].title;
      const encodedPageTitle = encodeURIComponent(pageTitle.replace(/ /g, "_"));
      return `https://en.wikipedia.org/wiki/${encodedPageTitle}`;
    }
    return null;
  } catch (error) {
    console.log("wikipedia:getWikipediaPage:error", error);
    return null;
  }
};

const getUserboxGalleries = async () => {
  const results = [];
  let cmcontinue = undefined;

  do {
    const params = {
      action: "query",
      list: "categorymembers",
      cmtitle: "Category:Userbox galleries",
      cmlimit: "500",
      cmtype: "page",
      format: "json",
    };
    if (cmcontinue) {
      params.cmcontinue = cmcontinue;
    }

    const { query, continue: cont } = await fetchJSON(
      `${WIKIPEDIA_API_URL}?${new URLSearchParams(params)}`,
      { headers },
    );

    results.push(...query.categorymembers);
    cmcontinue = cont?.cmcontinue;
    if (cmcontinue) {
      await sleep(1000);
    }
  } while (cmcontinue);

  return results.filter((g) => !g.title.includes("/Language/"));
};

const getGalleryUserboxes = async (galleryTitle) => {
  const maxAttempts = 6;
  let attempt = 0;
  let templates = null;

  while (templates === null) {
    try {
      const doc = await wtf.fetch(galleryTitle, {
        userAgent: headers["User-Agent"],
      });
      templates = doc
        .templates()
        .filter((t) => t.json().template === "yy")
        .map((t) => t.json().list[0]);
    } catch (err) {
      attempt++;
      if (attempt >= maxAttempts) {
        throw err;
      } else {
        const delay = 2000 * 2 ** attempt;
        console.log(
          `wikipedia:getAllUserboxes:retry ${galleryTitle} in ${delay}ms`,
          err.message,
        );
        await sleep(delay);
      }
    }
  }

  return templates;
};

export const getAllUserboxes = async () => {
  const galleries = await getUserboxGalleries();
  const userboxes = [];

  for (const gallery of galleries) {
    const templates = await getGalleryUserboxes(gallery.title);

    for (const template of templates) {
      userboxes.push({ galleryTitle: gallery.title, template });
    }

    await sleep(1000);
  }

  return userboxes;
};

const renderUserbox = async (template) => {
  const { parse: rendered } = await fetchJSON(WIKIPEDIA_API_URL, {
    method: "POST",
    headers,
    body: new URLSearchParams({
      action: "parse",
      prop: "text",
      text: `{{${template}}}`,
      contentmodel: "wikitext",
      format: "json",
    }),
  });
  const root = parse(rendered.text["*"]);
  const infoCell = root.querySelector(".userbox-info");
  infoCell?.querySelectorAll("sup").forEach((sup) => sup.remove());
  return he
    .decode(infoCell?.innerText ?? "")
    .replace(/\s+/g, " ")
    .trim();
};

export const renderUserboxHTML = async (template) => {
  const { parse: rendered } = await fetchJSON(WIKIPEDIA_API_URL, {
    method: "POST",
    headers,
    body: new URLSearchParams({
      action: "parse",
      prop: "text",
      text: `{{${template}}}`,
      contentmodel: "wikitext",
      format: "json",
    }),
  });
  return rendered.text["*"]
    .replace(/src="\/\//g, 'src="https://')
    .replace(/src="\//g, 'src="https://en.wikipedia.org/');
};

export const getUserboxCategory = (galleryTitle) => {
  return (
    galleryTitle.replace(/^Wikipedia:Userboxes\/?/, "").split("/")[0] || "Other"
  );
};

export const getUserbox = async (template) => {
  const html = await renderUserboxHTML(template);

  const root = parse(html);
  const infoCell = root.querySelector(".userbox-info");
  infoCell?.querySelectorAll("sup").forEach((sup) => sup.remove());
  const text = he
    .decode(infoCell?.innerText ?? "")
    .replace(/\s+/g, " ")
    .trim();

  return { text, html };
};

// export const getRandomUserbox = async () => {
//   const galleries = await getUserboxGalleries();
//   // console.log("galleries", galleries);
//   const gallery = randomFromArray(galleries);
//   const templates = await getGalleryUserboxes(gallery.title);
//   if (!templates.length) {
//     await sleep(1000);
//     return getRandomUserbox();
//   }

//   const text = await renderUserbox(randomFromArray(templates));
//   if (!text || text.includes("...") || text.includes("{{{")) {
//     await sleep(1000);
//     return getRandomUserbox();
//   }
//   return text;
// };
