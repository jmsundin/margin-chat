import { useMemo } from "react";
import { useDesktopMode } from "./desktopMode";
import { GUEST_USER_ID } from "./guestMode";
import { accountPublicGraphTrail, localPublicGraphTrail, type PublicGraphTrail } from "./publicGraphApi";

/**
 * Where a person's history in the public graph is kept, like a browser's history: with their account, or on
 * this device on /try and in the desktop app's local mode, which reach the shared graph without an account.
 */
export function usePublicGraphTrail(userId: string | null | undefined): { trail: PublicGraphTrail; accountId: string | null } {
  const desktopMode = useDesktopMode();
  const accountId = userId && userId !== GUEST_USER_ID && desktopMode !== "local" ? userId : null;
  const trail = useMemo(() => accountId ? accountPublicGraphTrail() : localPublicGraphTrail(), [accountId]);
  return { trail, accountId };
}
