// Data shapes for world.json, environment.json and play.json (written by tools/export-for-unity.mjs).
// JsonUtility needs public fields whose names match the JSON keys exactly, so do not rename them.
using System;
using UnityEngine;

namespace Kano
{
    [Serializable] public class RoadDef
    {
        public float width, laneWidth, shoulderWidth, shoulderX, kerbX, kerbStep, kerbLength, kerbHeight;
        public float dashX, dashStep, dashLength, dashWidth, dividerX, dividerPitch, pullOverOffset, keepInsideX;
        public string asphaltColor, groundColor, shoulderColor, kerbColor, dashColor, dividerColor;
    }
    [Serializable] public class BuildingsDef { public float spacingPhone, spacingHigh, firstZ, xBase, xStep, heightBase, heightStep; public string[] keys; }
    [Serializable] public class TreesDef { public string file; public float fitHeight, xBase, xAlt, spacingPhone, spacingHigh, firstZ, scaleBase, scaleStep; }
    [Serializable] public class PropsDef { public string[] types; public string[] stallKeys; public float xStallAndStop, xOther, firstZ, spacingPhone, spacingHigh, yawDegrees; }
    [Serializable] public class StreetLightsDef { public string key; public float x; public int perSidePhone, perSideHigh; public float loopLength, firstZ, height; }
    [Serializable] public class WorldDef
    {
        public RoadDef road; public BuildingsDef buildings; public TreesDef trees; public PropsDef props; public StreetLightsDef streetLights;
        public float chunkLength; public int chunksAhead, chunksBehind;
    }

    [Serializable] public class TimeProfile { public string id, background, fog, light; public float fogNear, fogFar, hemi, directional; }
    [Serializable] public class SeasonProfile { public string id, label, backgroundBlend, fogBlend; public float hemi, directional; }
    [Serializable] public class StreetEvent { public string id, message; }
    [Serializable] public class FogSet { public float clearNear, clearFar, harmattanNear, harmattanFar, rainNear, rainFar; }
    [Serializable] public class EnvironmentDef
    {
        public string skyDay, skyHarmattan, skyRain, skyNight, skyNightRain, fogNight, fogNightRain;
        public FogSet fogPhone, fogHigh;
        public string hemiSky, hemiGround, sun; public float hemiBase, sunBase; public float[] sunFrom;
        public int rainCountPhone, rainCountHigh; public string rainColor; public float rainOpacity, rainSpeedMin, rainSpeedMax, rainLengthMin, rainLengthMax;
        public int dustCountPhone, dustCountHigh; public string dustColor; public float dustOpacity;
        public float puddleLoop, puddleY; public string mudColor; public float mudOpacity;
        public float eventGapMin, eventGapMax, eventLengthMin, eventLengthMax, clockStartMinutes, clockMinutesPerSecond;
        public StreetEvent[] events; public TimeProfile[] times; public SeasonProfile[] seasons;
    }

    [Serializable] public class TypeValue { public string type; public float value; }
    [Serializable] public class PassengerNames { public string[] single, group, large; public string special; }
    [Serializable] public class TrafficRules
    {
        public string[] types, highTierExtra, heavy;
        public float[] sameDirectionSpeed, oncomingSpeed;
        public int initialCount; public float initialFirstDepth, initialDepthStep, spawnDepthMin, spawnDepthMax;
        public TypeValue[] halfLength, halfWidth;
    }
    [Serializable] public class PlayDef
    {
        public float metresPerDepth;
        public int initialZones; public float initialFirstDepth, initialDepthStep, spawnDepthMin, spawnDepthMax, removeBehindDepth, removeAheadDepth;
        public float interactNear, interactFar, approachFar, alignTolerance, potholeAlignTolerance;
        public float potholeImpactDepth, potholeContactMin, potholeContactMax;
        public float stopSpeed, hubStopSpeed, hubChance; public int baseCapacity; public float fuelRefill, refuelCooldown;
        public float playerHalfLength, playerHalfWidth;
        public string[] stopNames; public PassengerNames names; public TrafficRules traffic;
    }

    public static class Hex
    {
        // "#rrggbb" to a Color. Returns the fallback when the text is empty or not a colour.
        public static Color Parse(string hex, Color fallback)
        {
            if (!string.IsNullOrEmpty(hex) && ColorUtility.TryParseHtmlString(hex, out Color parsed)) return parsed;
            return fallback;
        }
        public static Color Parse(string hex) { return Parse(hex, Color.magenta); }
    }
}
