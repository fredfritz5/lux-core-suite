import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { LayoutTemplate, Loader2, Pencil, Plus, Trash2, Users } from "lucide-react";
import { Panel } from "@/components/ops/OpsShell";
import { RoleTemplatesDialog } from "@/components/management/RoleTemplatesDialog";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ApiError } from "@/lib/api/client";
import { createRole, deleteRole, getRoleCatalog, renameRole, setRoleResources, type RoleAuthorityEntry } from "@/lib/api/permissions";
import { CAPABILITIES_QUERY_KEY } from "@/hooks/use-capabilities";
import { businessUnitName } from "@/lib/business-unit-names";
import { roleKeyFromName } from "@/lib/role-admin";

// P1-A — the Owner's role list: every role (system and custom) with how
// many logins hold it, plus custom-role create / rename / delete.
//
// Server rules this UI mirrors (the server enforces them regardless):
//   * every write is Owner-only (requireRole("OWNER"));
//   * only custom roles can be renamed or deleted; the key never changes;
//   * a role still held by a login cannot be deleted (409);
//   * the WP-8A1 grant ceiling still governs who can GIVE a role to a login.
// Business-Unit-scoped roles are deliberately NOT offered: Role.scope /
// businessUnitId are stored but not enforced (PF-03), so a "Spa only" role
// would in fact apply to the whole branch. Existing roles created that way
// through the API are flagged.

const NONE = "__none__";

// `onShowHolders` (optional): when given, each role held by at least one
// login gets a "People" action — the Staff & Permissions workspace uses it
// to jump to the staff directory filtered to that role.
export function RoleManager({ onShowHolders }: { onShowHolders?: (roleKey: string) => void } = {}) {
  const queryClient = useQueryClient();
  const catalog = useQuery({ queryKey: ["role-catalog"], queryFn: getRoleCatalog });
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<RoleAuthorityEntry | null>(null);
  const [deleting, setDeleting] = useState<RoleAuthorityEntry | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["role-catalog"] });
    queryClient.invalidateQueries({ queryKey: ["roles"] });
    queryClient.invalidateQueries({ queryKey: CAPABILITIES_QUERY_KEY });
  };

  const remove = useMutation({
    mutationFn: (key: string) => deleteRole(key),
    onSuccess: () => {
      toast.success("Role deleted");
      refresh();
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not delete this role."),
  });

  const roles = catalog.data?.roles ?? [];

  return (
    <Panel
      title={`Roles · ${roles.length}`}
      action={
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-ghost text-xs" onClick={() => setTemplatesOpen(true)}>
            <LayoutTemplate className="h-3.5 w-3.5" /> Role templates
          </button>
          <button type="button" className="btn-primary text-xs" onClick={() => setCreating(true)}>
            <Plus className="h-3.5 w-3.5" /> New custom role
          </button>
        </div>
      }
    >
      <p className="border-b border-hairline px-5 py-3 text-xs leading-5 text-subtle">
        A role is a named set of permissions. Each login holds one role and works at one branch; the server confines it to that branch.
        A role applies to every Business Unit at that branch — limiting a role to a single Business Unit is not enforced yet, so it is
        not offered here.
      </p>
      {catalog.isLoading ? (
        <div className="grid h-32 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
      ) : catalog.isError ? (
        <p className="p-6 text-sm text-destructive">{catalog.error instanceof ApiError ? catalog.error.message : "Could not load roles."}</p>
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Roles</caption>
            <thead>
              <tr className="border-b border-hairline text-left text-[10px] uppercase tracking-widest text-subtle">
                <th scope="col" className="px-5 py-3">Role</th>
                <th scope="col" className="px-5 py-3">Type</th>
                <th scope="col" className="px-5 py-3 text-right">Logins</th>
                <th scope="col" className="px-5 py-3 text-right">Granted · effective</th>
                <th scope="col" className="px-5 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {roles.map((role) => {
                const held = role.assignedUsers ?? 0;
                return (
                  <tr key={role.key}>
                    <th scope="row" className="px-5 py-3 text-left font-normal">
                      <div className="font-medium">{role.name}</div>
                      <div className="font-mono text-[11px] text-subtle">{role.key}</div>
                      {role.scope === "BUSINESS_UNIT" && (
                        <div className="mt-1 text-[11px] font-medium text-warning">
                          Created as a {businessUnitName(role.businessUnitId)} role — not enforced: it applies to the whole branch.
                        </div>
                      )}
                    </th>
                    <td className="px-5 py-3"><Badge variant={role.isSystem ? "default" : "success"}>{role.isSystem ? "Built-in" : "Custom"}</Badge></td>
                    <td className="px-5 py-3 text-right tabular-nums">{held}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{role.explicit.length} · {role.effective.length}</td>
                    <td className="px-5 py-3 text-right">
                      <div className="flex justify-end gap-1">
                      {onShowHolders && held > 0 && (
                        <button type="button" className="btn-ghost px-2 py-1 text-[11px]" onClick={() => onShowHolders(role.key)} aria-label={`Show the people holding ${role.name}`}>
                          <Users className="h-3 w-3" /> People
                        </button>
                      )}
                      {!role.isSystem && (
                        <>
                          <button type="button" className="btn-ghost px-2 py-1 text-[11px]" onClick={() => setRenaming(role)} aria-label={`Rename ${role.name}`}>
                            <Pencil className="h-3 w-3" /> Rename
                          </button>
                          <button
                            type="button"
                            className="btn-ghost px-2 py-1 text-[11px] text-destructive disabled:opacity-50"
                            onClick={() => setDeleting(role)}
                            disabled={held > 0 || remove.isPending}
                            title={held > 0 ? "Move the people holding this role to another role first." : undefined}
                            aria-label={`Delete ${role.name}`}
                          >
                            <Trash2 className="h-3 w-3" /> Delete
                          </button>
                        </>
                      )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {creating && <CreateRoleDialog roles={roles} onClose={() => setCreating(false)} onCreated={refresh} />}
      {templatesOpen && (
        <RoleTemplatesDialog existingKeys={new Set(roles.map((r) => r.key))} onChanged={refresh} onClose={() => setTemplatesOpen(false)} />
      )}
      {renaming && <RenameRoleDialog role={renaming} onClose={() => setRenaming(null)} onSaved={refresh} />}
      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              The role and its {deleting?.explicit.length ?? 0} permission grant(s) are removed. No login holds it. This is recorded in the audit log and
              cannot be undone (you can create a new role with the same permissions).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleting) remove.mutate(deleting.key);
                setDeleting(null);
              }}
            >
              Delete role
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  );
}

function CreateRoleDialog({ roles, onClose, onCreated }: { roles: RoleAuthorityEntry[]; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const [copyFrom, setCopyFrom] = useState<string>(NONE);
  const effectiveKey = keyTouched ? key : roleKeyFromName(name);

  const create = useMutation({
    mutationFn: async () => {
      const role = await createRole({ key: effectiveKey, name: name.trim() });
      const source = roles.find((r) => r.key === copyFrom);
      if (source && source.explicit.length > 0) {
        try {
          await setRoleResources(role.key, source.explicit);
        } catch (error) {
          // The role exists; only the copy failed. Say exactly that.
          throw new Error(
            `The role was created, but copying permissions from ${source.name} failed${error instanceof ApiError ? `: ${error.message}` : ""}. Set them in the grid below.`,
          );
        }
      }
      return role;
    },
    onSuccess: () => {
      toast.success("Custom role created. Review its permissions below before granting it to anyone.");
      onCreated();
      onClose();
    },
    onError: (error: unknown) => {
      onCreated();
      toast.error(error instanceof Error ? error.message : "Could not create the role.");
    },
  });

  const submit = () => {
    if (!name.trim()) return void toast.error("Give the role a name.");
    if (!/^[A-Z0-9_]+$/.test(effectiveKey)) return void toast.error("The key may contain only capital letters, numbers and underscores.");
    if (roles.some((r) => r.key === effectiveKey)) return void toast.error(`A role with key ${effectiveKey} already exists.`);
    create.mutate();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">New custom role</DialogTitle>
          <DialogDescription>
            For example “Branch Manager”, “Therapist” or “Cashier”. Start from an existing role’s permissions or from none, then adjust them in
            the grid.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label htmlFor="role-name">Name</Label>
            <Input id="role-name" className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </div>
          <div>
            <Label htmlFor="role-key">Key (permanent)</Label>
            <Input
              id="role-key"
              className="mt-1.5 font-mono"
              value={effectiveKey}
              onChange={(e) => {
                setKeyTouched(true);
                setKey(e.target.value.toUpperCase());
              }}
            />
            <p className="mt-1 text-[11px] text-subtle">Stored on every login holding the role, so it can’t be changed later. The name can.</p>
          </div>
          <div>
            <Label>Start from</Label>
            <Select value={copyFrom} onValueChange={setCopyFrom}>
              <SelectTrigger className="mt-1.5" aria-label="Start from"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No permissions (add them in the grid)</SelectItem>
                {roles.map((r) => (
                  <SelectItem key={r.key} value={r.key}>
                    Copy {r.name} ({r.explicit.length} granted)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <p className="rounded-md bg-stone/50 p-3 text-[11px] leading-5 text-subtle">
            Scope: organization-wide role, applied at each holder’s own branch. Business-Unit-only roles are not available until the server
            enforces them.
          </p>
          <button type="button" onClick={submit} disabled={create.isPending} className="btn-primary justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create role"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RenameRoleDialog({ role, onClose, onSaved }: { role: RoleAuthorityEntry; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(role.name);
  const save = useMutation({
    mutationFn: () => renameRole(role.key, name.trim()),
    onSuccess: () => {
      toast.success("Role renamed");
      onSaved();
      onClose();
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not rename the role."),
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Rename role</DialogTitle>
          <DialogDescription>The key <span className="font-mono">{role.key}</span> stays the same.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label htmlFor="rename-role">Name</Label>
            <Input id="rename-role" className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </div>
          <button type="button" className="btn-primary justify-center" disabled={save.isPending || !name.trim()} onClick={() => save.mutate()}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
