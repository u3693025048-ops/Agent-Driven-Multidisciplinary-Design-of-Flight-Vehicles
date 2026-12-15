within AIM7.Examples;
model Pursuit_RateOnly "pure pursuit + rate-only autopilot (replacement demo)"
  extends AIM7.Mission(
    redeclare AIM7.Guidance.Pursuit guidance,
    redeclare AIM7.Autopilot.RateOnly autopilot);
end Pursuit_RateOnly;
