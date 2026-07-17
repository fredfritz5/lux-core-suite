import { createFileRoute } from "@tanstack/react-router";
import { StaffManagement } from "@/components/hospitality/staff-management";

export const Route = createFileRoute("/owner/staff")({
  component: () => <StaffManagement eyebrow="People" />,
});
