-- Business-date foundation follow-up (additive; ordered after 20261030130000_p2_business_date_foundation).
--
-- The runtime role (app_user) holds only SELECT + INSERT on the append-only ledger and cannot DELETE from it, so deleting an
-- entire tenant or property (offboarding, disposable test tenants) must be able to take these rows with it. Referential
-- cascade actions run with the owner's privileges and are not blocked by the append-only UPDATE trigger, so the two parents
-- cascade to the business-date tables. Nothing in the application deletes a tenant or a property that has any operating
-- history (other tables hold RESTRICT references to them), and no application role can remove a single ledger row.

ALTER TABLE "property_business_dates" DROP CONSTRAINT "property_business_dates_tenantId_fkey";
ALTER TABLE "property_business_dates" ADD CONSTRAINT "property_business_dates_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "property_business_dates" DROP CONSTRAINT "property_business_dates_propertyId_fkey";
ALTER TABLE "property_business_dates" ADD CONSTRAINT "property_business_dates_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "business_day_closures" DROP CONSTRAINT "business_day_closures_tenantId_fkey";
ALTER TABLE "business_day_closures" ADD CONSTRAINT "business_day_closures_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "business_day_closures" DROP CONSTRAINT "business_day_closures_propertyId_fkey";
ALTER TABLE "business_day_closures" ADD CONSTRAINT "business_day_closures_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
