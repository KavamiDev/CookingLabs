import { JwtService } from "@nestjs/jwt";
import { getThrottleTracker } from "./throttle-tracker.js";

describe("getThrottleTracker", () => {
  const jwtService = new JwtService({ secret: "secret-de-test" });

  it("counts a logged-in user by account, whatever the IP", async () => {
    const cookie = await jwtService.signAsync({
      sub: 7,
      email: "eleve@test.local",
      role: "student",
    });
    const tracker = await getThrottleTracker(
      { cookies: { access_token: cookie }, ip: "10.0.0.1" },
      jwtService,
    );
    expect(tracker).toBe("user-7");
  });

  it("counts a visitor by IP", async () => {
    expect(await getThrottleTracker({ ip: "10.0.0.1" }, jwtService)).toBe("ip-10.0.0.1");
  });

  it("counts a forged or expired cookie by IP: a fake account gives no new limit", async () => {
    const forged = await new JwtService({ secret: "autre-secret" }).signAsync({ sub: 7 });
    const expired = await jwtService.signAsync({ sub: 7 }, { expiresIn: -10 });
    for (const cookie of [forged, expired, "pas-un-jwt"]) {
      const tracker = await getThrottleTracker(
        { cookies: { access_token: cookie }, ip: "10.0.0.1" },
        jwtService,
      );
      expect(tracker).toBe("ip-10.0.0.1");
    }
  });

  it("counts an IPv6 address by its /64 block", async () => {
    const first = await getThrottleTracker({ ip: "2001:db8:1:2::1" }, jwtService);
    const second = await getThrottleTracker({ ip: "2001:db8:1:2::ffff" }, jwtService);
    expect(first).toBe(second);
  });
});
