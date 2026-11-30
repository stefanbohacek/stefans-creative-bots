import mastodonClient from "./../../modules/mastodon/index.js";
import { getUserbox } from "../../modules/wikipedia.js";
import renderHTML from "../../modules/renderHtml.js";
import getBotInfo from "./../../modules/getBotInfo.js";
import db from "./../../modules/db.js";
import randomFromArray from "../../modules/randomFromArray.js";
import sleep from "../../modules/sleep.js";

import { writeFile } from "fs/promises";

const { botID, getTempDirPath } = getBotInfo(import.meta.url);
const imagePath = getTempDirPath("png");

const pickTemplate = async () => {
  const [categoryRows] = await db.execute(
    /* sql */ `SELECT DISTINCT category FROM userboxes WHERE hidden = 0 AND last_posted_at IS NULL`,
  );

  if (!categoryRows.length) {
    throw new Error("no userboxes available to post");
  }

  const { category } = randomFromArray(categoryRows);

  const [userboxRows] = await db.execute(
    /* sql */ `SELECT id, template FROM userboxes WHERE category = ? AND hidden = 0 AND last_posted_at IS NULL ORDER BY RAND() LIMIT 1`,
    [category],
  );
  const { id, template } = userboxRows[0];

  await db.execute(
    /* sql */ `UPDATE userboxes SET last_posted_at = NOW() WHERE id = ?`,
    [id],
  );

  const [remainingRows] = await db.execute(
    /* sql */ `SELECT COUNT(*) AS remaining FROM userboxes WHERE category = ? AND hidden = 0 AND last_posted_at IS NULL`,
    [category],
  );

  if (remainingRows[0].remaining === 0) {
    await db.execute(
      /* sql */ `UPDATE userboxes SET last_posted_at = NULL WHERE category = ? AND id <> ?`,
      [category, id],
    );
  }

  return template;
};

const getValidUserbox = async () => {
  let userbox = null;

  while (!userbox) {
    const template = await pickTemplate();
    const { text, html } = await getUserbox(template);

    if (text && !text.includes("...") && !text.includes("{{{")) {
      userbox = { text, html };
    } else {
      await sleep(1000);
    }
  }

  return userbox;
};

const botScript = async () => {
  try {
    const mastodon = new mastodonClient({
      // access_token: process.env.MASTODON_TEST_TOKEN,
      access_token: process.env.WIKIPEDIA_USERBOXES_BOT_ACCESS_TOKEN_SECRET,
      api_url: process.env.MASTODON_API_URL,
    });

    const { text, html } = await getValidUserbox();

    const imageBuffer = await renderHTML({
      html,
      cssUrls: [
        "https://en.wikipedia.org/w/load.php?modules=site.styles&only=styles&skin=vector",
      ],
      cssInline: /* css */ `
        body {
          transform: scale(2);
          transform-origin: top left;
        }
      `,
    });

    await writeFile(imagePath, imageBuffer);

    await mastodon.postImage({
      status: `#wikipedia`,
      image: imagePath,
      alt_text: text,
    });
  } catch (error) {
    console.log(`${botID} error`, error);
  }
};

export default botScript;
