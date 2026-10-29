-- P2-05 operational notifications (2026-10-31) — additive only; ordered after 20261031100000_p2_04_receipts.
--
-- One row = one message to ONE employee (user) about work that matters. The pre-existing `notifications` table (property-wide
-- staff feed, guest messages, outbound email/SMS) is untouched; this is a separate, recipient-addressed inbox. Idempotent by
-- (recipient, dedupeKey). Bodies must not carry guest PII or payment secrets (enforced by the writers). Nothing is back-filled.

CREATE TABLE "operational_notifications" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "propertyId" TEXT,
  "businessUnitId" TEXT,
  "recipientUserId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "resourceType" TEXT,
  "resourceId" TEXT,
  "dedupeKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "readAt" TIMESTAMP(3),
  "acknowledgedAt" TIMESTAMP(3),
  CONSTRAINT "operational_notifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "operational_notifications_text_bounded" CHECK (length("title") <= 160 AND length("body") <= 500),
  CONSTRAINT "operational_notifications_ack_implies_read" CHECK ("acknowledgedAt" IS NULL OR "readAt" IS NOT NULL)
);
CREATE UNIQUE INDEX "operational_notifications_recipient_dedupe_key" ON "operational_notifications"("tenantId", "recipientUserId", "dedupeKey");
CREATE INDEX "operational_notifications_inbox_idx" ON "operational_notifications"("tenantId", "recipientUserId", "createdAt");
CREATE INDEX "operational_notifications_unread_idx" ON "operational_notifications"("tenantId", "recipientUserId") WHERE "readAt" IS NULL;
ALTER TABLE "operational_notifications" ADD CONSTRAINT "operational_notifications_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "operational_notifications" ADD CONSTRAINT "operational_notifications_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "operational_notifications" ADD CONSTRAINT "operational_notifications_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "operational_notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "operational_notifications" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "operational_notifications" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE ON "operational_notifications" TO app_user;
REVOKE DELETE, TRUNCATE ON "operational_notifications" FROM app_user;

-- The message and its addressing never change after creation; only the recipient's read / acknowledged marks move (once,
-- forward only). No direct delete (rows go with their tenant / property / user by cascade).
CREATE FUNCTION "operational_notifications_guard"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF pg_trigger_depth() <= 1 THEN
            RAISE EXCEPTION 'notifications cannot be deleted directly' USING ERRCODE = '42501';
        END IF;
        RETURN OLD;
    END IF;
    IF NEW."tenantId" IS DISTINCT FROM OLD."tenantId" OR NEW."propertyId" IS DISTINCT FROM OLD."propertyId"
       OR NEW."businessUnitId" IS DISTINCT FROM OLD."businessUnitId" OR NEW."recipientUserId" IS DISTINCT FROM OLD."recipientUserId"
       OR NEW."type" IS DISTINCT FROM OLD."type" OR NEW."title" IS DISTINCT FROM OLD."title" OR NEW."body" IS DISTINCT FROM OLD."body"
       OR NEW."resourceType" IS DISTINCT FROM OLD."resourceType" OR NEW."resourceId" IS DISTINCT FROM OLD."resourceId"
       OR NEW."dedupeKey" IS DISTINCT FROM OLD."dedupeKey" OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
        RAISE EXCEPTION 'a notification''s content and addressing are immutable' USING ERRCODE = '42501';
    END IF;
    IF OLD."readAt" IS NOT NULL AND NEW."readAt" IS DISTINCT FROM OLD."readAt" THEN
        RAISE EXCEPTION 'readAt is write-once' USING ERRCODE = '42501';
    END IF;
    IF OLD."acknowledgedAt" IS NOT NULL AND NEW."acknowledgedAt" IS DISTINCT FROM OLD."acknowledgedAt" THEN
        RAISE EXCEPTION 'acknowledgedAt is write-once' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER "operational_notifications_guard"
    BEFORE UPDATE OR DELETE ON "operational_notifications"
    FOR EACH ROW EXECUTE FUNCTION "operational_notifications_guard"();
