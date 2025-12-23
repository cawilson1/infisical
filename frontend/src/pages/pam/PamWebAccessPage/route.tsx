import { createFileRoute } from "@tanstack/react-router";
import { zodValidator } from "@tanstack/zod-adapter";
import { z } from "zod";

import { PamWebAccessPage } from "./PamWebAccessPage";

const PamWebAccessPageQueryParamsSchema = z.object({
  accountPath: z.string(),
  projectId: z.string()
});

export const Route = createFileRoute(
  "/_authenticate/_inject-org-details/_org-layout/organizations/$orgId/projects/pam/$projectId/_pam-layout/web-access"
)({
  validateSearch: zodValidator(PamWebAccessPageQueryParamsSchema),
  component: PamWebAccessPage
});
