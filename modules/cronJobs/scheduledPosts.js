import { CronJob } from "cron";
import { dirname } from "path";
import { fileURLToPath } from "url";
import cronSchedules from "../cronSchedules.js";
import db from "../db.js";
import { notifyAdmin } from "../email.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

export default () => {
  const scheduledPostsCronJob = new CronJob(
    cronSchedules.EVERY_MINUTE,
    async () => {
      if (process.env.ENVIRONMENT !== "local") {
        try {
          const [scheduledPosts] = await db.execute(
            /* sql */ `SELECT id, bot_id FROM scheduled_posts WHERE status = 'scheduled' AND scheduled_time <= UTC_TIMESTAMP()`,
          );

          for (const scheduledPost of scheduledPosts) {
            await db.execute(
              /* sql */ `UPDATE scheduled_posts SET status = 'running' WHERE id = ?`,
              [scheduledPost.id],
            );
          }

          for (const scheduledPost of scheduledPosts) {
            const botID = scheduledPost.bot_id;

            try {
              console.log(`scheduled posts: running ${botID}...`);
              const botScript = await import(
                `${__dirname}/../../bots/${botID}/bot.js`
              );
              await botScript.default();
              await db.execute(
                /* sql */ `UPDATE scheduled_posts SET status = 'completed' WHERE id = ?`,
                [scheduledPost.id],
              );
              console.log(`scheduled posts: ${botID} completed`);
            } catch (err) {
              console.log(`scheduled posts: ${botID} error:`, err);
              await db.execute(
                /* sql */ `UPDATE scheduled_posts SET status = 'failed' WHERE id = ?`,
                [scheduledPost.id],
              );
              await notifyAdmin(
                `Scheduled post error: ${botID}`,
                `<pre>${err?.stack || err}</pre>`,
              );
            }
          }
        } catch (err) {
          console.log("scheduled posts cron error:", err);
          await notifyAdmin(
            "Scheduled posts cron error",
            `<pre>${err?.stack || err}</pre>`,
          );
        }
      }
    },
    null,
    true,
  );

  return scheduledPostsCronJob;
};
