import "server-only";
import { cache } from "react";
import { getRepo } from "../db";
import { isGoogleConfigured } from "../env";
import { realScope, type AdminInput } from "./model";

/**
 * Loads every company's records for the platform-admin dashboard. Callers
 * MUST have passed requirePlatformAdmin()/adminRoute() first; customer code
 * never uses this module.
 */
export const loadAdminInput = cache(async (): Promise<AdminInput> => {
  const repo = await getRepo();
  const [dataset, users, memberships, jobs, itemSales, identities] = await Promise.all([
    repo.adminDataset({ activityLimit: 2000 }),
    repo.selectRows("users"),
    repo.selectRows("memberships"),
    repo.selectRows("analysis_jobs"),
    repo.selectRows("item_sales"),
    isGoogleConfigured() ? repo.selectRows("external_identities") : [],
  ]);
  return { ...dataset, users, memberships, jobs, itemSales, googleUserIds: identities.map((i) => i.user_id) };
});

export const loadRealScope = cache(async () => {
  const input = await loadAdminInput();
  return { input, scope: realScope(input) };
});
