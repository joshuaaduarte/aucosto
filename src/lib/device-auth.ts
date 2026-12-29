// Who is calling an /api/device/* route: the iPhone app's native pieces
// (signed device token, see src/lib/device-token.ts) or the signed-in web
// view inside the app (session cookie). Every device route calls
// resolveDeviceViewer first; the proxy matcher skips /api, so nothing else
// guards these routes.

import "server-only";
import { auth } from "@/auth";
import { deviceTokenFromHeader, verifyDeviceToken } from "@/lib/device-token";
import { isDeviceLinked } from "@/lib/services/devices";
import { getViewerContextForUser, type ViewerContext } from "@/lib/viewer-context";

export type DeviceViewer = ViewerContext & {
  /** Set when the call came from a native piece with a device token. */
  deviceId: string | null;
  via: "device" | "session";
};

export async function resolveDeviceViewer(request: Request): Promise<DeviceViewer | null> {
  const token = deviceTokenFromHeader(request.headers.get("authorization"));
  if (token) {
    const payload = verifyDeviceToken(token, process.env.AUTH_SECRET?.trim());
    if (!payload) return null;
    // Together: the pause over Instagram waits on this.
    const [linked, context] = await Promise.all([
      isDeviceLinked(payload.userId, payload.deviceId),
      getViewerContextForUser(payload.userId),
    ]);
    if (!linked || !context || context.accessRemoved) return null;
    return { ...context, deviceId: payload.deviceId, via: "device" };
  }
  const session = await auth();
  if (!session?.user?.id) return null;
  const context = await getViewerContextForUser(session.user.id);
  if (!context || context.accessRemoved) return null;
  return { ...context, deviceId: null, via: "session" };
}

/** Personal tools (timer, tasks, habits, calendar, people) are the owner's. */
export function isOwnerViewer(viewer: DeviceViewer): boolean {
  return viewer.role === "owner";
}
