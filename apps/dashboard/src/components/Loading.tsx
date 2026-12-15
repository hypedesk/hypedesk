// SPDX-License-Identifier: AGPL-3.0-only
import { Skeleton } from "@hypedesk/ui";
import { useTranslation } from "react-i18next";

/** A skeleton for a panel still loading from the core, announced as "Loading…". */
export function Loading({ lines }: { lines?: number }) {
  const { t } = useTranslation();
  return <Skeleton label={t("action.loading")} lines={lines} />;
}
