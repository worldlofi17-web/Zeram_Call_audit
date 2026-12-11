import type { LucideIcon } from "lucide-react";
import {
  Activity,
  AudioLines,
  BellRing,
  Building2,
  Cog,
  FileSpreadsheet,
  FileText,
  Gauge,
  ListChecks,
  MessageSquareText,
  PhoneCall,
  Plug,
  Users,
  Wallet,
  Workflow,
} from "lucide-react";
import type { MenuKey, Role } from "@/db/schema";

export type NavItem = {
  key: MenuKey;
  href: string;
  label: string;
  icon: LucideIcon;
  roles: Role[];
  group: "Main" | "Admin";
};

export const MENU_CATALOG: NavItem[] = [
  { key: "dashboard", href: "/dashboard", label: "Overview", icon: Gauge, roles: ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST", "VIEWER"], group: "Main" },
  { key: "wallet", href: "/wallet", label: "Wallet", icon: Wallet, roles: ["SUPER_ADMIN", "CLIENT_ADMIN"], group: "Main" },
  { key: "upload", href: "/upload", label: "Upload Calls", icon: FileSpreadsheet, roles: ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST"], group: "Main" },
  { key: "calls", href: "/calls", label: "All Calls", icon: PhoneCall, roles: ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST", "VIEWER"], group: "Main" },
  { key: "queue", href: "/queue", label: "Processing Queue", icon: Workflow, roles: ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST", "VIEWER"], group: "Main" },
  { key: "reports", href: "/reports", label: "Reports", icon: FileText, roles: ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST", "VIEWER"], group: "Main" },
  { key: "alerts", href: "/alerts", label: "Alerts", icon: BellRing, roles: ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST", "VIEWER"], group: "Main" },
  { key: "clients", href: "/clients", label: "Clients", icon: Building2, roles: ["SUPER_ADMIN", "CLIENT_ADMIN"], group: "Admin" },
  { key: "users", href: "/users", label: "Users & Access", icon: Users, roles: ["SUPER_ADMIN", "CLIENT_ADMIN"], group: "Admin" },
  { key: "campaigns", href: "/campaigns", label: "Campaigns", icon: ListChecks, roles: ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST", "VIEWER"], group: "Admin" },
  { key: "prompts", href: "/prompts", label: "Prompts", icon: MessageSquareText, roles: ["SUPER_ADMIN", "CLIENT_ADMIN"], group: "Admin" },
  { key: "parameters", href: "/parameters", label: "Audit Parameters", icon: ListChecks, roles: ["SUPER_ADMIN", "CLIENT_ADMIN"], group: "Admin" },
  { key: "integrations", href: "/integrations", label: "Integrations", icon: Plug, roles: ["SUPER_ADMIN", "CLIENT_ADMIN"], group: "Admin" },
  { key: "activity", href: "/activity", label: "Activity Log", icon: Activity, roles: ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST", "VIEWER"], group: "Admin" },
  { key: "settings", href: "/settings", label: "Settings", icon: Cog, roles: ["SUPER_ADMIN", "CLIENT_ADMIN"], group: "Admin" },
  { key: "coaching", href: "/coaching", label: "Coaching", icon: ListChecks, roles: ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST"], group: "Main" },
  { key: "audits", href: "/audits", label: "Audits", icon: AudioLines, roles: ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST", "VIEWER"], group: "Main" },
  { key: "transcriptions", href: "/transcriptions", label: "Transcriptions", icon: AudioLines, roles: ["SUPER_ADMIN", "CLIENT_ADMIN", "QUALITY_ANALYST", "VIEWER"], group: "Main" },
];

export const MENU_KEYS = MENU_CATALOG.map((m) => m.key);

export function defaultMenuKeysForRole(role: Role): MenuKey[] {
  return MENU_CATALOG.filter((m) => m.roles.includes(role)).map((m) => m.key);
}

export function canAccessMenu(role: Role, menuAccess: MenuKey[] | null | undefined, key: MenuKey): boolean {
  if (role === "SUPER_ADMIN") return true;
  const item = MENU_CATALOG.find((m) => m.key === key);
  if (!item || !item.roles.includes(role)) return false;
  if (key === "wallet" && role === "CLIENT_ADMIN") return true;
  if (menuAccess === null || menuAccess === undefined) return true;
  return menuAccess.includes(key);
}

export function visibleMenu(role: Role, menuAccess: MenuKey[] | null | undefined) {
  return MENU_CATALOG.filter((m) => canAccessMenu(role, menuAccess, m.key));
}
