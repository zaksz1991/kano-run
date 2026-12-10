// Port of the fare roll in js/game.js (passenger creation).
using UnityEngine;

namespace Kano
{
    public static class FareCalculator
    {
        public static int Fare(RouteDef route, DriverDef driver, bool night, bool vip, bool hub, bool breakfastEaten, float fareMood, System.Random rng)
        {
            float roll = 1.0f + (float)rng.NextDouble() * 0.7f;                  // randomBetween(1.0, 1.7)
            float factor = roll
                * (night ? 1.25f : 1f)
                * (vip ? 1.45f : 1f)
                * (hub ? 1.15f : 1f)
                * (breakfastEaten ? 1.05f : 1f)
                * (fareMood > 0f ? fareMood : 1f);
            float driverMult = driver != null && driver.fareMult > 0f ? driver.fareMult : 1f;
            return Mathf.FloorToInt(route.baseFare * factor * driverMult);
        }

        // Is it night in game time? The web game uses 06:00 to 19:00 as day.
        public static bool IsNight(float gameClockMinutes)
        {
            return gameClockMinutes < 360f || gameClockMinutes >= 1140f;
        }
    }
}
