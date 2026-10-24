// The header avatar used to show the first letter of the page's role label, so it
// changed from page to page (O, M, B, A). Role labels look like "Owner · person@example.com";
// the part after the separator is the signed-in account, which is the same on every page.
export function accountInitial(role: string): string {
  const account = role.includes(" · ") ? role.split(" · ").slice(1).join(" · ") : role;
  return account.trim().charAt(0).toUpperCase() || "A";
}
