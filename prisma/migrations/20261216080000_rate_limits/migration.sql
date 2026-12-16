-- Rate limits for the open endpoints: the contact form and ad view/click counts.
--
-- Fixed windows counted in a table, because the app runs on serverless
-- functions that share no memory. Keys hold hashed IPs only, and the daily
-- cron deletes rows older than two days.
CREATE TABLE "RateLimitCounter" (
    "key" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RateLimitCounter_pkey" PRIMARY KEY ("key","windowStart")
);

CREATE INDEX "RateLimitCounter_windowStart_idx" ON "RateLimitCounter"("windowStart");
