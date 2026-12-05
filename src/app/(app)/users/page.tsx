import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { clients, users } from "@/db/schema";
import { requireMenu } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { UserManager } from "@/components/admin";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const user = await requireMenu("users", ["SUPER_ADMIN", "CLIENT_ADMIN"]);
  const scope = user.role === "SUPER_ADMIN" ? null : user.clientId;

  const [rows, clientRows] = await Promise.all([
    db
      .select({ id: users.id, name: users.name, email: users.email, phone: users.phone, designation: users.designation, role: users.role, clientId: users.clientId, status: users.status, menuAccess: users.menuAccess, lastLoginAt: users.lastLoginAt })
      .from(users)
      .where(and(isNull(users.deletedAt), scope ? eq(users.clientId, scope) : undefined))
      .orderBy(users.name),
    db.select({ id: clients.id, name: clients.name }).from(clients).where(and(isNull(clients.deletedAt), scope ? eq(clients.id, scope) : undefined)).orderBy(clients.name),
  ]);

  return (
    <div className="animate-fade">
      <PageHeader
        title="Manage User Logins"
        description="Create client credentials with contact details and grant only the menu rights each login needs. Tenant isolation is enforced server-side on every request."
      />
      <UserManager users={rows} clients={clientRows} role={user.role} currentUserId={user.id} />
      <div className="mt-4 grid gap-3 md:grid-cols-4">
        {[
          { role: "Super Admin", text: "Full platform access, tenant creation, integrations, prompts and system settings." },
          { role: "Client Admin", text: "Own-tenant data, uploads, alert recipients, prompts, parameters and reports." },
          { role: "Quality Analyst", text: "Review calls, inspect transcripts, perform and override manual audits with reasons." },
          { role: "Viewer", text: "Read-only dashboards, calls and reports for authorised tenant data." },
        ].map((r) => (
          <div key={r.role} className="rounded-xl border border-line bg-surface p-3">
            <p className="text-[11px] font-semibold text-ink">{r.role}</p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-muted">{r.text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
