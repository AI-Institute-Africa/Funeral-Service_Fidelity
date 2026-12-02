CREATE TABLE "funeral_livestreams" (
    "case_id" UUID NOT NULL,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_at" TIMESTAMP(3),
    "approved_by_user_id" UUID,
    "relay_input_id" TEXT,
    "facebook_video_id" TEXT,
    "youtube_broadcast_id" TEXT,
    "youtube_stream_id" TEXT,
    "facebook_watch_url" TEXT,
    "youtube_watch_url" TEXT,
    "live_at" TIMESTAMP(3),
    "ended_at" TIMESTAMP(3),
    "publish_deadline" TIMESTAMP(3),
    "publish_next_attempt_at" TIMESTAMP(3),
    "publish_error" TEXT,
    "notice_next_attempt_at" TIMESTAMP(3),
    "notice_sent_at" TIMESTAMP(3),
    "notice_error" TEXT,
    CONSTRAINT "funeral_livestreams_pkey" PRIMARY KEY ("case_id"),
    CONSTRAINT "funeral_livestreams_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "funeral_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "funeral_livestreams_publish_next_attempt_at_idx" ON "funeral_livestreams"("publish_next_attempt_at");
CREATE INDEX "funeral_livestreams_notice_next_attempt_at_idx" ON "funeral_livestreams"("notice_next_attempt_at");
