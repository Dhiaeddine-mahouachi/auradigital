// Central capability map for the administration dashboard (Admin 2.0).
//
// The existing admin_users table only allows the roles owner, manager and
// viewer (CHECK constraint). New roles from the Admin 2.0 plan (sales,
// developer, finance manager, ...) are declared here as "planned" so the
// capability model can grow without a destructive migration. Every new
// Admin 2.0 endpoint checks capabilities server-side through can()/require().

import { ApiError } from "./http.js";

export const CAPABILITIES = Object.freeze([
  "dashboard.view",
  "finance.view",
  "finance.write",
  "finance.targets",
  "crm.view",
  "crm.write",
  "products.view",
  "products.write",
  "ops.view",
  "ops.write",
  "team.manage",
  "audit.view",
  "pricing.publish",
  "auri.use",
  "infrastructure.view",
]);

const ALL = new Set(CAPABILITIES);

// Roles that exist in the database today.
const ACTIVE_ROLES = {
  owner: ALL,
  manager: new Set([
    "dashboard.view", "finance.view", "finance.write", "crm.view", "crm.write",
    "products.view", "products.write", "ops.view", "ops.write", "auri.use",
    "infrastructure.view",
  ]),
  viewer: new Set(["dashboard.view", "crm.view", "products.view", "ops.view"]),
};

// Roles from the Admin 2.0 specification that need an additive schema change
// (admin_users.role CHECK) before they can be assigned. Kept here so the UI and
// documentation have one authoritative definition.
export const PLANNED_ROLES = Object.freeze({
  administrator: ["dashboard.view", "finance.view", "crm.view", "crm.write", "products.view", "products.write", "ops.view", "ops.write", "team.manage", "audit.view", "auri.use", "infrastructure.view"],
  sales: ["dashboard.view", "crm.view", "crm.write", "products.view", "ops.view", "auri.use"],
  developer: ["dashboard.view", "products.view", "products.write", "ops.view", "ops.write", "infrastructure.view"],
  designer: ["dashboard.view", "products.view", "ops.view", "ops.write"],
  marketing: ["dashboard.view", "crm.view", "products.view", "auri.use"],
  finance: ["dashboard.view", "finance.view", "finance.write", "crm.view"],
  support: ["dashboard.view", "crm.view", "products.view", "ops.view", "ops.write"],
});

export function capabilitiesFor(role) {
  return [...(ACTIVE_ROLES[role] || [])].sort();
}

export function can(admin, capability) {
  if (!admin || !admin.role) return false;
  const set = ACTIVE_ROLES[admin.role];
  return Boolean(set && set.has(capability));
}

export function requireCapability(admin, capability) {
  if (!admin) throw new ApiError(401, "Unauthorized.");
  if (!can(admin, capability)) throw new ApiError(403, "Your role does not allow this action.");
}
