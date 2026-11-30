import { CronJob } from "cron";
import cronSchedules from "../cronSchedules.js";
import db from "../db.js";
import { notifyAdmin } from "../email.js";
import { getAllUserboxes, getUserboxCategory } from "../wikipedia.js";

export default () => {
  const userboxesCronJob = new CronJob(
    cronSchedules.EVERY_WEEK,
    async () => {
      try {
        console.log("userboxes: starting...");

        const userboxes = await getAllUserboxes();
        let addedCount = 0;

        for (const { galleryTitle, template } of userboxes) {
          const [result] = await db.execute(
            /* sql */ `INSERT IGNORE INTO userboxes (template, gallery_title, category) VALUES (?, ?, ?)`,
            [template, galleryTitle, getUserboxCategory(galleryTitle)],
          );
          addedCount += result.affectedRows;
        }

        console.log(
          `userboxes: done: ${addedCount.toLocaleString()} new of ${userboxes.length.toLocaleString()} found`,
        );
      } catch (err) {
        console.log("userboxes cron error:", err);
        await notifyAdmin(
          "Userboxes cron error",
          `<pre>${err?.stack || err}</pre>`,
        );
      }
    },
    null,
    true,
  );

  return userboxesCronJob;
};
