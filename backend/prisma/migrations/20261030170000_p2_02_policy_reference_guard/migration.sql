-- P2-02 follow-up (additive; ordered after 20261030160000_p2_02_approval_history_delete_guard).
--
-- An approval request records WHICH policy (and version) it was decided under. Deleting such a policy used to null that
-- reference, which both destroys the audit link and is (rightly) refused by the request's immutability trigger. A policy
-- that any request has used can no longer be deleted on its own: it is deactivated instead. Removing a whole tenant or
-- property still works - policies and requests then go in the same statement, so the (deferred-to-statement-end)
-- NO ACTION check passes.

ALTER TABLE "approval_requests" DROP CONSTRAINT "approval_requests_policyId_fkey";
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "approval_policies"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

ALTER TABLE "approval_policies" DROP CONSTRAINT "approval_policies_tenantId_fkey";
ALTER TABLE "approval_policies" ADD CONSTRAINT "approval_policies_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "approval_policies" DROP CONSTRAINT "approval_policies_propertyId_fkey";
ALTER TABLE "approval_policies" ADD CONSTRAINT "approval_policies_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
