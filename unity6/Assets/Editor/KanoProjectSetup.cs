// Runs once when this project is opened in the Unity editor (and from the Kano menu):
//  1. copies the web game's GLB models from ../public/assets/models into Assets/StreamingAssets/Models, so the repo
//     holds only one copy of the models (the copy is git-ignored);
//  2. applies the Android player settings the README asks for (IL2CPP, ARM64, Vulkan then OpenGLES3).
// It lives in an Editor folder, so it is never part of a player build.
using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build;
using UnityEngine;
using UnityEngine.Rendering;

namespace Kano.EditorTools
{
    [InitializeOnLoad]
    public static class KanoProjectSetup
    {
        const string SessionKey = "Kano.ProjectSetup.ran";
        const string KekeProbe = "vehicles/keke/keke-3.glb";

        static KanoProjectSetup()
        {
            EditorApplication.delayCall += () =>
            {
                if (SessionState.GetBool(SessionKey, false)) return;
                SessionState.SetBool(SessionKey, true);
                try
                {
                    CopyModels(false);
                    ApplyAndroidSettings(false);
                }
                catch (Exception e)
                {
                    Debug.LogWarning("Kano: project setup stopped: " + e.Message + " (Kano menu > Copy models from the web game to try again)");
                }
            };
        }

        static string ModelsSource { get { return Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", "public", "assets", "models")); } }
        static string ModelsTarget { get { return Path.Combine(Application.dataPath, "StreamingAssets", "Models"); } }
        static string AndroidKey { get { return "Kano.AndroidSettings." + Application.dataPath.GetHashCode(); } }

        [MenuItem("Kano/Copy models from the web game")]
        static void CopyModelsMenu() { CopyModels(true); }

        [MenuItem("Kano/Apply Android settings")]
        static void ApplyAndroidMenu() { ApplyAndroidSettings(true); }

        static void CopyModels(bool force)
        {
            string source = ModelsSource, target = ModelsTarget;
            if (!force && File.Exists(Path.Combine(target, KekeProbe))) return;
            if (!Directory.Exists(source))
            {
                Debug.LogWarning("Kano: the web game's models were not found at " + source + ". This project expects to sit in the kano-run repo as the unity6 folder.");
                return;
            }
            string[] files = Directory.GetFiles(source, "*", SearchOption.AllDirectories);
            try
            {
                for (int i = 0; i < files.Length; i++)
                {
                    if (i % 10 == 0) EditorUtility.DisplayProgressBar("Kano Life", "Copying models from the web game", i / (float)files.Length);
                    string relative = files[i].Substring(source.Length).TrimStart(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                    string destination = Path.Combine(target, relative);
                    Directory.CreateDirectory(Path.GetDirectoryName(destination));
                    File.Copy(files[i], destination, true);
                }
            }
            finally
            {
                EditorUtility.ClearProgressBar();
            }
            AssetDatabase.Refresh();
            Debug.Log("Kano: copied " + files.Length + " model files into Assets/StreamingAssets/Models.");
        }

        static void ApplyAndroidSettings(bool force)
        {
            if (!force && EditorPrefs.GetBool(AndroidKey, false)) return;
            NamedBuildTarget android = NamedBuildTarget.Android;
            PlayerSettings.companyName = "Ruffneck Entertainment";
            PlayerSettings.productName = "Kano Life";
            PlayerSettings.SetApplicationIdentifier(android, "com.ruffneck.kanolife");
            PlayerSettings.SetScriptingBackend(android, ScriptingImplementation.IL2CPP);
            PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
            PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.Android, false);
            PlayerSettings.SetGraphicsAPIs(BuildTarget.Android, new[] { GraphicsDeviceType.Vulkan, GraphicsDeviceType.OpenGLES3 });
            EditorPrefs.SetBool(AndroidKey, true);
            Debug.Log("Kano: Android settings applied (IL2CPP, ARM64, Vulkan then OpenGLES3).");
        }
    }
}
