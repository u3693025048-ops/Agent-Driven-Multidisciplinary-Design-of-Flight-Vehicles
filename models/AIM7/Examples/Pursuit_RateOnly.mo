within AIM7.Examples;
model Pursuit_RateOnly "pure pursuit + rate-only (redeclare at sub-assembly level)"
  extends AIM7.Mission(
    guidanceLoop(redeclare AIM7.Guidance.Pursuit guidance),
    controlLoop(redeclare AIM7.Autopilot.RateOnly autopilot));
end Pursuit_RateOnly;
