import { createFileRoute } from "@tanstack/react-router";
import { StaffManagement } from "@/components/hospitality/staff-management";

export const Route = createFileRoute("/admin/settings")({
  component: () => <StaffManagement eyebrow="Setup" />,
});
