// Keke handling rules ported from js/game.js (update loop). Speeds are km/h exactly as in the web game;
// the world moves at speed / 3.6 metres per second. Lanes are -1, 0, +1 and sit 3 m apart.
// Not ported yet: engine temperature, puncture risk, fatigue and hunger, weather caps beyond the three below.
using UnityEngine;

namespace Kano
{
    public enum KekeMode { Career, TimeAttack, Fuel, MatchDrop, Potholes, FreeRoam }
    public enum RoadEnvironment { Clear, Muddy, RainPuddles, SchoolGate, MosqueJunction }

    public class KekeDriver : MonoBehaviour
    {
        const float ReverseMaxSpeed = 20f;
        const float ReverseEngageSpeed = 1.5f;
        const float LaneWidth = 3f;

        [Header("Setup")]
        public KekeMode mode = KekeMode.Career;
        public DriverDef driver;
        public RoadEnvironment environment = RoadEnvironment.Clear;

        [Header("Condition (0-100)")]
        public float engine = 100f;
        public float tyres = 100f;
        public float condition = 100f;
        public float fuel = 100f;

        [Header("Load")]
        public int seatsLoaded;                      // sum of passenger seats, capped at 4 for physics
        public int Capacity { get { return 5 + (driver != null ? driver.capacityMod : 0); } }

        [Header("Input (set by KanoInput)")]
        public bool gas;
        public bool brake;
        public int targetLane;                       // -1, 0, +1

        [Header("State (read only)")]
        public float speed;                          // km/h, never negative
        public bool reverse;
        public bool reverseToForward;
        public float steer;                          // smoothed lane position, -1..1
        public float pullOverSide;                   // -1..1, eases toward pullOverTarget; the keke slides 2.35 m toward the kerb
        public float pullOverTarget;                 // set by PlaySession while stopping at a roadside stop
        public float distanceKm;
        public float brakeHold;
        public float MaxSpeed { get; private set; }
        public bool TankEmpty { get { return fuel <= 0f; } }

        public float SignedSpeed { get { return reverse ? -speed : speed; } }

        public void SetLane(int lane) { targetLane = Mathf.Clamp(lane, -1, 1); }
        public void StepLane(int delta) { SetLane(targetLane + delta); }

        void Update() { Tick(Time.deltaTime); }

        public void Tick(float dt)
        {
            float engineHealth = Mathf.Clamp01(engine / 100f);
            float vehicleCondition = Mathf.Clamp01(condition / 100f);
            float speedMod = driver != null && driver.speedMod > 0f ? driver.speedMod : 1f;

            float modeSpeed = mode == KekeMode.TimeAttack ? 150f : mode == KekeMode.FreeRoam ? 125f : 118f;
            float mechanicalPower = 0.58f + 0.42f * engineHealth;
            float conditionPower = 0.82f + 0.18f * vehicleCondition;
            MaxSpeed = modeSpeed * speedMod * mechanicalPower * conditionPower;

            int seats = Mathf.Clamp(seatsLoaded, 0, 4);
            float loadPull = 1f - 0.055f * seats;
            float loadBrake = 1f / (1f + 0.04f * seats);
            float engineResponse = 0.62f + 0.38f * engineHealth;

            // Reverse is the brake pedal held at a standstill for 0.3 s.
            if (reverseToForward)
            {
                if (!reverse) reverseToForward = false;
                else
                {
                    speed = Mathf.Max(0f, speed - 45f * dt);
                    if (speed <= ReverseEngageSpeed) { speed = 0f; reverse = false; reverseToForward = false; gas = true; }
                }
            }
            if (!reverse && brake && !gas && speed <= ReverseEngageSpeed)
            {
                brakeHold += dt;
                if (brakeHold >= 0.3f) { reverse = true; speed = 0f; brakeHold = 0f; }
            }
            else brakeHold = 0f;
            if (reverse && gas && !brake) reverseToForward = true;

            if (reverse)
            {
                float reverseMax = Mathf.Min(ReverseMaxSpeed * (0.75f + 0.25f * engineHealth), ReverseMaxSpeed);
                if (fuel > 0f && brake) speed += (reverseMax - speed) * Mathf.Min(1f, 4.2f * dt);
                else speed = Mathf.Max(0f, speed - 8.5f * dt);
                speed = Mathf.Min(speed, reverseMax);
            }
            else
            {
                bool driving = gas && fuel > 0f;
                float desired = driving ? MaxSpeed : 0f;
                float accel = brake ? 5.8f : driving ? (mode == KekeMode.TimeAttack ? 1.8f : 2.5f) : 1.6f;
                speed += (desired - speed) * Mathf.Min(1f, accel * engineResponse * loadPull * dt);
                if (brake) speed = Mathf.Max(0f, speed - 31f * loadBrake * dt);
            }

            // Steering eases to the target lane. Wet and muddy roads answer the wheel more slowly.
            float tyreHandling = 0.48f + 0.52f * Mathf.Clamp01(tyres / 100f);
            float rate = environment == RoadEnvironment.Muddy ? 4.1f : environment == RoadEnvironment.RainPuddles ? 5.2f : 6.6f;
            steer += (targetLane - steer) * Mathf.Min(1f, dt * rate * tyreHandling);

            if (!reverse)
            {
                if (environment == RoadEnvironment.Muddy) speed = Mathf.Min(speed, 36f * speedMod);
                if (environment == RoadEnvironment.RainPuddles) speed = Mathf.Min(speed, 38f * speedMod);
                if (environment == RoadEnvironment.SchoolGate || environment == RoadEnvironment.MosqueJunction) speed = Mathf.Min(speed, 28f * speedMod);
                distanceKm += speed / 3600f * dt;
            }

            // Fuel burn per second. Fuel mode is the lean setting.
            float baseBurn = mode == KekeMode.Fuel ? 0.045f : 0.095f;
            float burn = baseBurn + speed / 1650f + seatsLoaded * 0.007f + ((gas || (reverse && brake)) ? 0.035f : 0f);
            fuel = Mathf.Max(0f, fuel - dt * burn);
            if (fuel <= 0f) speed = Mathf.Max(0f, speed - 28f * dt);

            // Move. Forward is +Z in Unity.
            // Same formula as js/game.js: lane position plus the pull-over slide, kept inside +-4.5 m.
            pullOverSide += (pullOverTarget - pullOverSide) * Mathf.Min(1f, dt * 5.8f);
            Vector3 p = transform.position;
            p.x = Mathf.Clamp(steer * LaneWidth + pullOverSide * 2.35f, -4.5f, 4.5f);
            p.z += SignedSpeed / 3.6f * dt;
            transform.position = p;
        }

        public void Refuel() { fuel = 100f; }
    }
}
