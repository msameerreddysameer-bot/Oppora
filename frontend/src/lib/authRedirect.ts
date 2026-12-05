const AUTH_ONLY_PATHS = [
  "/login",
  "/signup",
  "/register",
  "/forgot-password",
  "/verify-email",
  "/reset-password",
];

function isInternalNonAuthPath(candidate: string): boolean {
  if (!candidate.startsWith("/") || candidate.startsWith("//")) {
    return false;
  }
  return !AUTH_ONLY_PATHS.some(
    (authPath) =>
      candidate === authPath ||
      candidate.startsWith(`${authPath}?`) ||
      candidate.startsWith(`${authPath}#`)
  );
}

/**
 * Builds the /login URL while preserving the requested protected destination
 * so users arriving from email deep links return there immediately after login.
 */
export function buildLoginUrlWithRedirect(
  pathname: string,
  search = "",
  hash = ""
): string {
  const fullTarget = `${pathname}${search}${hash}`;
  if (!fullTarget || fullTarget === "/" || !isInternalNonAuthPath(fullTarget)) {
    return "/login";
  }
  return `/login?redirect=${encodeURIComponent(fullTarget)}`;
}

/**
 * Resolves and validates a post-login redirect path from URL query params
 * or router state while preventing open redirects and cross-role violations.
 */
export function getSafeRedirectPath(
  search: string,
  state: unknown,
  isAdmin: boolean
): string | null {
  const params = new URLSearchParams(search);
  const queryRedirect = params.get("redirect");
  const stateFrom =
    state && typeof state === "object" && "from" in state
      ? (state as { from?: unknown }).from
      : undefined;

  const candidate =
    typeof queryRedirect === "string" && queryRedirect.trim()
      ? queryRedirect.trim()
      : typeof stateFrom === "string" && stateFrom.trim()
        ? stateFrom.trim()
        : null;

  if (!candidate || !isInternalNonAuthPath(candidate)) {
    return null;
  }

  const isAdminRoute =
    candidate === "/admin" || candidate.startsWith("/admin/");
  if (isAdmin && !isAdminRoute) {
    return null;
  }
  if (!isAdmin && isAdminRoute) {
    return null;
  }

  return candidate;
}
