import express from "express";
import db from "../modules/db.js";
import getMastodonClient from "../modules/getMastodonClient.js";
import mentionsStatus from "../modules/mentionsStatus.js";

const router = express.Router();
const COOKIE_NAME = "admin_access";

const getCookie = (req, name) => {
  const cookies = (req.headers.cookie || "").split(";");
  let value = null;

  for (const cookie of cookies) {
    const [key, ...rest] = cookie.trim().split("=");
    if (key === name) {
      value = decodeURIComponent(rest.join("="));
    }
  }

  return value;
};

const findMentionedBot = (req, mention) =>
  req.app
    .get("bots")
    .find((bot) => bot.about.fediverse_handle === mention.bot_handle);

router.use((req, res, next) => {
  const adminAccess = process.env.ADMIN_ACCESS;

  if (adminAccess && req.query.token === adminAccess) {
    res.cookie(COOKIE_NAME, adminAccess, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.ENVIRONMENT === "production",
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    res.redirect(req.baseUrl + req.path);
  } else if (adminAccess && getCookie(req, COOKIE_NAME) === adminAccess) {
    next();
  } else {
    res.status(401).send("Unauthorized");
  }
});

router.get("/dashboard", async (req, res) => {
  try {
    const bots = req.app.get("bots");
    const [rows] = await db.execute(
      /* sql */ `SELECT * FROM mentions WHERE cleared = 0 ORDER BY mentioned_at DESC`,
    );

    const mentions = rows.map((row) => {
      const bot = bots.find(
        (botInfo) => botInfo.about.fediverse_handle === row.bot_handle,
      );

      return {
        ...row,
        bot_name: bot ? bot.about.name : row.bot_handle,
        bridgy_respond_url:
          row.from_acct === "bsky.brid.gy@bsky.brid.gy"
            ? row.content?.match(/respond\s+\[(https?:\/\/[^\s\[\]]+)\]/)?.[1]
            : null,
        is_bridgy: row.from_acct === "bsky.brid.gy@bsky.brid.gy",
        status_url: row.status_url?.startsWith("https://")
          ? `https://stefanbohacek.online/authorize_interaction?uri=${encodeURIComponent(row.status_url)}`
          : null,
        mentioned_at: new Date(row.mentioned_at).toLocaleString("en-US", {
          timeZone: "America/New_York",
          timeZoneName: "short",
        }),
      };
    });

    res.render("admin-dashboard", {
      layout: false,
      mentions,
      mentions_summary: mentions.length
        ? `${mentions.length} ${mentions.length === 1 ? "reply" : "replies"}.`
        : "No mentions.",
      responded_count: mentions.filter((mention) => mention.responded).length,
      last_checked_at: mentionsStatus.lastCheckedAt
        ? new Date(mentionsStatus.lastCheckedAt).toISOString()
        : null,
    });
  } catch (err) {
    console.log("admin dashboard error:", err);
    res.status(500).send("Failed to load mentions");
  }
});

router.post("/dashboard/clear-:scope(responded|selected)", async (req, res) => {
  try {
    let result = { affectedRows: 0 };

    if (req.params.scope === "selected") {
      const ids = Array.isArray(req.body.ids)
        ? req.body.ids.map(Number).filter(Number.isInteger)
        : [];

      if (ids.length) {
        [result] = await db.query(
          /* sql */ `UPDATE mentions SET cleared = 1 WHERE id IN (?) AND cleared = 0`,
          [ids],
        );
      }
    } else {
      [result] = await db.execute(
        /* sql */ `UPDATE mentions SET cleared = 1 WHERE responded = 1 AND cleared = 0`,
      );
    }

    res.json({ cleared: result.affectedRows });
  } catch (err) {
    console.log(`clear ${req.params.scope} error:`, err);
    res.status(500).json({ error: err.message });
  }
});

router.post("/dashboard/like-and-clear-selected", async (req, res) => {
  try {
    const ids = Array.isArray(req.body.ids)
      ? req.body.ids.map(Number).filter(Number.isInteger)
      : [];
    const failures = [];
    let cleared = 0;

    for (const id of ids) {
      const [rows] = await db.execute(
        /* sql */ `SELECT * FROM mentions WHERE id = ? AND cleared = 0`,
        [id],
      );
      const mention = rows[0];

      if (mention) {
        try {
          if (!mention.favourited) {
            const bot = findMentionedBot(req, mention);
            const client = bot ? getMastodonClient(bot) : null;

            if (!client) {
              throw new Error("Bot token not found");
            }

            await client.favourite(mention.status_id);
          }

          await db.execute(
            /* sql */ `UPDATE mentions SET responded = 1, favourited = 1, cleared = 1 WHERE id = ?`,
            [mention.id],
          );
          cleared++;
        } catch (err) {
          console.log(`like and clear ${id} error:`, err);
          failures.push(`${mention.from_acct}: ${err.message}`);
        }
      }
    }

    res.json({ cleared, failures });
  } catch (err) {
    console.log("like and clear selected error:", err);
    res.status(500).json({ error: err.message });
  }
});

router.post("/dashboard/:action", async (req, res) => {
  const { action } = req.params;
  const { id, text, like, boost } = req.body;
  let step = null;
  let completedSteps = 0;

  try {
    const [rows] = await db.execute(
      /* sql */ `SELECT * FROM mentions WHERE id = ?`,
      [id],
    );
    const mention = rows[0];
    const bot = mention ? findMentionedBot(req, mention) : null;
    const client = bot ? getMastodonClient(bot) : null;

    if (!mention) {
      res.status(404).json({ error: "Mention not found" });
    } else if (action === "clear") {
      await db.execute(
        /* sql */ `UPDATE mentions SET cleared = 1 WHERE id = ?`,
        [mention.id],
      );
      res.json({ ok: true });
    } else if (!client) {
      res.status(404).json({ error: "Bot token not found" });
    } else if (action === "respond") {
      const replyText = text?.trim();
      const shouldBoost = boost && !mention.reblogged;
      const shouldLike = like && !mention.favourited;

      if (!replyText && !shouldBoost && !shouldLike) {
        res.status(400).json({ error: "Nothing to send" });
      } else {
        if (replyText) {
          step = "Reply";
          await client.post({
            status: `@${mention.from_acct} ${replyText}`,
            in_reply_to_id: mention.status_id,
            visibility: mention.visibility,
            spoiler_text: mention.spoiler_text,
          });
          await db.execute(
            /* sql */ `UPDATE mentions SET responded = 1 WHERE id = ?`,
            [mention.id],
          );
          completedSteps++;
        }

        if (shouldBoost) {
          step = "Boost";
          await client.boost(mention.status_id);
          await db.execute(
            /* sql */ `UPDATE mentions SET responded = 1, reblogged = 1 WHERE id = ?`,
            [mention.id],
          );
          completedSteps++;
        }

        if (shouldLike) {
          step = "Like";
          await client.favourite(mention.status_id);
          await db.execute(
            /* sql */ `UPDATE mentions SET responded = 1, favourited = 1 WHERE id = ?`,
            [mention.id],
          );
          completedSteps++;
        }

        res.json({ ok: true });
      }
    } else {
      res.status(400).json({ error: "Unknown action" });
    }
  } catch (err) {
    console.log(`admin ${action} error:`, err);
    res.status(500).json({
      error: step ? `${step} failed: ${err.message}` : err.message,
      partial: completedSteps > 0,
    });
  }
});

export default router;
