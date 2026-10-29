-- Business-date ledger follow-up (additive; ordered after 20261030140000_p2_business_date_teardown_cascade).
--
-- Finding from the tests: the runtime role could still DELETE ledger rows (default privileges on new tables are broad), so
-- "append-only" was not true for deletes. This closes it two ways:
--   1. the runtime role's DELETE / TRUNCATE privileges on the ledger are revoked;
--   2. a trigger rejects any DELETE issued directly against the table. Deletes that arrive through a foreign-key cascade
--      (whole tenant or property removed) fire the same trigger one level deeper (pg_trigger_depth() > 1) and are allowed.

REVOKE DELETE, TRUNCATE ON "business_day_closures" FROM app_user;

CREATE OR REPLACE FUNCTION "business_day_closures_no_update"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'the business-day ledger is append-only' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'DELETE' AND pg_trigger_depth() <= 1 THEN
        RAISE EXCEPTION 'the business-day ledger is append-only (rows can only disappear with their tenant or property)' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
END
$$;

DROP TRIGGER "business_day_closures_no_update" ON "business_day_closures";
CREATE TRIGGER "business_day_closures_no_update"
    BEFORE UPDATE OR DELETE ON "business_day_closures"
    FOR EACH ROW EXECUTE FUNCTION "business_day_closures_no_update"();
