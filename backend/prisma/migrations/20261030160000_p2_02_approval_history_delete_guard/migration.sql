-- P2-02 follow-up (additive; ordered after 20261030150000_p2_business_date_ledger_delete_guard).
--
-- Same finding as the business-date ledger: the approval request row and its history could be deleted directly by the
-- runtime role, which would let a financial-control trail be erased. Direct deletes are now refused (privilege revoked +
-- trigger); rows still disappear with their tenant or property through a foreign-key cascade (trigger depth > 1), which is
-- how disposable test tenants and organization offboarding work.

ALTER TABLE "approval_requests" DROP CONSTRAINT "approval_requests_tenantId_fkey";
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "approval_requests" DROP CONSTRAINT "approval_requests_propertyId_fkey";
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "approval_events" DROP CONSTRAINT "approval_events_tenantId_fkey";
ALTER TABLE "approval_events" ADD CONSTRAINT "approval_events_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

REVOKE DELETE, TRUNCATE ON "approval_requests" FROM app_user;
REVOKE DELETE, TRUNCATE ON "approval_events" FROM app_user;

CREATE FUNCTION "approval_trail_no_direct_delete"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF pg_trigger_depth() <= 1 THEN
        RAISE EXCEPTION 'approval requests and their history cannot be deleted directly' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
END
$$;
CREATE TRIGGER "approval_requests_no_direct_delete"
    BEFORE DELETE ON "approval_requests"
    FOR EACH ROW EXECUTE FUNCTION "approval_trail_no_direct_delete"();
CREATE TRIGGER "approval_events_no_direct_delete"
    BEFORE DELETE ON "approval_events"
    FOR EACH ROW EXECUTE FUNCTION "approval_trail_no_direct_delete"();
