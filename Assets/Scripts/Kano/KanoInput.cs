// Touch and keyboard input. Uses the Input System package (the Unity 6 default) when it is active,
// and falls back to the old Input class otherwise. Multi-touch matters: the driver holds GAS with one thumb
// and taps a lane with the other.
//   Bottom right quarter = GAS, bottom left quarter = BRAKE (and reverse), tap upper left / upper right = lane left / right.
//   Keyboard: W/Up = gas, S/Down/Space = brake, A/Left and D/Right = lane.
using UnityEngine;
#if ENABLE_INPUT_SYSTEM
using UnityEngine.InputSystem;
#endif

namespace Kano
{
    public class KanoInput : MonoBehaviour
    {
        public KekeDriver driver;

        void Update()
        {
            if (driver == null) return;
            bool gas = false, brake = false;
            int laneStep = 0;

#if ENABLE_INPUT_SYSTEM
            Keyboard kb = Keyboard.current;
            if (kb != null)
            {
                gas |= kb.wKey.isPressed || kb.upArrowKey.isPressed;
                brake |= kb.sKey.isPressed || kb.downArrowKey.isPressed || kb.spaceKey.isPressed;
                if (kb.aKey.wasPressedThisFrame || kb.leftArrowKey.wasPressedThisFrame) laneStep -= 1;
                if (kb.dKey.wasPressedThisFrame || kb.rightArrowKey.wasPressedThisFrame) laneStep += 1;
            }
            Touchscreen ts = Touchscreen.current;
            if (ts != null)
            {
                foreach (var touch in ts.touches)
                {
                    if (!touch.press.isPressed) continue;
                    Vector2 pos = touch.position.ReadValue();
                    Classify(pos, touch.press.wasPressedThisFrame, ref gas, ref brake, ref laneStep);
                }
            }
#else
            gas |= Input.GetKey(KeyCode.W) || Input.GetKey(KeyCode.UpArrow);
            brake |= Input.GetKey(KeyCode.S) || Input.GetKey(KeyCode.DownArrow) || Input.GetKey(KeyCode.Space);
            if (Input.GetKeyDown(KeyCode.A) || Input.GetKeyDown(KeyCode.LeftArrow)) laneStep -= 1;
            if (Input.GetKeyDown(KeyCode.D) || Input.GetKeyDown(KeyCode.RightArrow)) laneStep += 1;
            for (int i = 0; i < Input.touchCount; i++)
            {
                Touch t = Input.GetTouch(i);
                Classify(t.position, t.phase == TouchPhase.Began, ref gas, ref brake, ref laneStep);
            }
#endif
            driver.gas = gas;
            driver.brake = brake;
            if (laneStep != 0) driver.StepLane(laneStep > 0 ? 1 : -1);
        }

        static void Classify(Vector2 pos, bool justPressed, ref bool gas, ref bool brake, ref int laneStep)
        {
            float w = Screen.width, h = Screen.height;
            bool bottom = pos.y < h * 0.5f;
            if (bottom)
            {
                if (pos.x > w * 0.5f) gas = true; else brake = true;
            }
            else if (justPressed)
            {
                laneStep += pos.x > w * 0.5f ? 1 : -1;
            }
        }
    }
}
