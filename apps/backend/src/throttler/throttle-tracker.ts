import type { JwtService } from "@nestjs/jwt";
import { DEFAULT_IPV6_SUBNET_PREFIX, normalizeIp } from "@nestjs/throttler";
import { AUTH_COOKIE, type JwtPayload } from "../auth/auth.guard.js";

// Who is counted by the rate limiter (ThrottlerModule, see app.module.ts)?
//
// - A logged-in user: their account. The pages of the website are rendered by the Next server,
//   which calls the API itself: for the API, all those requests come from the IP of the Next
//   server. Counted by IP, every student would share the same 100 requests per minute, and the
//   pages would fail with a 429 as soon as a class uses the website.
//   The account is read from the signed JWT: a forged or expired cookie is not accepted.
// - A visitor (login, account activation): their IP, as before.
export async function getThrottleTracker(
  request: { cookies?: Record<string, string>; ip?: string },
  jwtService: JwtService,
): Promise<string> {
  const token = request.cookies?.[AUTH_COOKIE];
  if (token) {
    try {
      const user = await jwtService.verifyAsync<JwtPayload>(token);
      return `user-${user.sub}`;
    } catch {
      // Invalid cookie: counted like a visitor
    }
  }
  // Same as the default of @nestjs/throttler: an IPv6 address is counted by its /64 block,
  // so an attacker cannot get a new limit by changing the end of the address
  return `ip-${normalizeIp(request.ip ?? "unknown", DEFAULT_IPV6_SUBNET_PREFIX)}`;
}
