import AsyncStorage from "@react-native-async-storage/async-storage";
import { Audio } from "expo-av";
import { RecordingOptionsPresets } from "expo-av/build/Audio/RecordingConstants";
import * as FileSystem from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { EventSubscription } from "expo-modules-core";
import { Accelerometer, AccelerometerMeasurement } from "expo-sensors";

import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

const ACCEL_INTERVAL = 500; // ms
const ACCEL_FILE = "accelerometer.csv";
const AUDIO_FILE = "audio.m4a";

const STORAGE_KEYS = {
  audio: "sleeptracker_audio_uri",
  accel: "sleeptracker_accel_uri",
  video: "sleeptracker_video_uri",
  referenceData: "sleeptracker_reference_data_uris",
  isRecording: "sleeptracker_is_recording",
};

type AccelData = { timestamp: number; x: number; y: number; z: number };

type AppStateType =
  | "idle"
  | "recording"
  | "waiting_reference_data"
  | "ready_to_share"
  | "processing";

// Helper functions for media type detection
const getFileExtension = (uri: string): string => {
  return uri.toLowerCase().split(".").pop() || "";
};

const isVideoFile = (uri: string): boolean => {
  const extension = getFileExtension(uri);
  return ["mp4", "mov", "avi", "mkv"].includes(extension);
};

const getMediaTypeLabel = (uri: string): string => {
  return isVideoFile(uri) ? "Video" : "Media";
};

export default function Page() {
  const [appState, setAppState] = useState<AppStateType>("idle");
  const [status, setStatus] = useState("Idle");
  const [isProcessing, setIsProcessing] = useState(false);
  const [audioUri, setAudioUri] = useState<string | null>(null);
  const [accelUri, setAccelUri] = useState<string | null>(null);
  const [videoUri, setVideoUri] = useState<string | null>(null);
  const [referenceDataUris, setReferenceDataUris] = useState<string[]>([]);
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [isBackgroundRecording, setIsBackgroundRecording] = useState(false);
  const accelData = useRef<AccelData[]>([]);
  const accelSubscription = useRef<EventSubscription | null>(null);
  const accelInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const latestAccel = useRef<AccelerometerMeasurement>({
    x: 0,
    y: 0,
    z: 0,
    timestamp: 0,
  });
  const appStateRef = useRef<string>("active");

  // Handle app state changes (foreground/background)
  useEffect(() => {
    const handleAppStateChange = (nextAppState: string) => {
      appStateRef.current = nextAppState;

      if (nextAppState === "background" && recording) {
        setIsBackgroundRecording(true);
        setStatus("Recording in background... (screen can be locked)");
      } else if (nextAppState === "active" && isBackgroundRecording) {
        setIsBackgroundRecording(false);
        setStatus("Recording... (back in foreground)");
      }
    };

    const subscription = AppState.addEventListener(
      "change",
      handleAppStateChange
    );
    return () => subscription?.remove();
  }, [recording, isBackgroundRecording]);

  // Load any existing files from AsyncStorage on mount
  useEffect(() => {
    const loadState = async () => {
      const [audio, accel, video, referenceData, isRecording] =
        await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.audio),
          AsyncStorage.getItem(STORAGE_KEYS.accel),
          AsyncStorage.getItem(STORAGE_KEYS.video),
          AsyncStorage.getItem(STORAGE_KEYS.referenceData),
          AsyncStorage.getItem(STORAGE_KEYS.isRecording),
        ]);
      setAudioUri(audio);
      setAccelUri(accel);
      setVideoUri(video);

      // Load reference data array
      if (referenceData) {
        try {
          const parsedReferenceData = JSON.parse(referenceData);
          setReferenceDataUris(
            Array.isArray(parsedReferenceData) ? parsedReferenceData : []
          );
        } catch (e) {
          console.warn("Failed to parse reference data:", e);
          setReferenceDataUris([]);
        }
      }

      // Check if we were recording before
      if (isRecording === "true") {
        setAppState("recording");
        setStatus(
          "Recording session found. You can continue or stop recording."
        );
        // Note: We can't automatically resume recording due to iOS limitations
        // The user will need to manually start a new recording session
      } else if (audio && accel && (video || referenceData)) {
        setAppState("ready_to_share");
      } else if (audio && accel) {
        setAppState("waiting_reference_data");
      } else {
        setAppState("idle");
      }
    };
    loadState();
  }, []);

  // Start recording audio and accelerometer
  const startRecording = async () => {
    setStatus("Requesting microphone permission...");
    setIsProcessing(true);
    try {
      const { status: micStatus } = await Audio.requestPermissionsAsync();
      if (micStatus !== "granted") {
        setStatus("Microphone permission denied. Cannot record audio.");
        Alert.alert(
          "Permission required",
          "Audio recording permission is required."
        );
        setIsProcessing(false);
        return;
      }
      setStatus("Preparing audio recording...");

      // Configure audio for background recording
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
        staysActiveInBackground: true, // This is crucial for background recording
        shouldDuckAndroid: true,
        playThroughEarpieceAndroid: false,
      });

      const rec = new Audio.Recording();

      // Use LOW_QUALITY preset explicitly to reduce file size
      await rec.prepareToRecordAsync(RecordingOptionsPresets.LOW_QUALITY);

      await rec.startAsync();
      setRecording(rec);
      setStatus("Recording... (can lock screen)");
      setAppState("recording");
      setIsBackgroundRecording(false);
      accelData.current = [];
      setAudioUri(null);
      setAccelUri(null);
      setVideoUri(null);
      setReferenceDataUris([]);

      // Save recording state
      await AsyncStorage.setItem(STORAGE_KEYS.isRecording, "true");
      await AsyncStorage.multiRemove([
        STORAGE_KEYS.audio,
        STORAGE_KEYS.accel,
        STORAGE_KEYS.video,
        STORAGE_KEYS.referenceData,
      ]);

      // Accelerometer
      setStatus("Requesting accelerometer permission...");
      let accelAvailable = true;
      try {
        accelAvailable = await Accelerometer.isAvailableAsync();
      } catch (e) {
        accelAvailable = false;
      }
      if (!accelAvailable) {
        setStatus("Accelerometer not available on this device.");
        Alert.alert(
          "Accelerometer",
          "Accelerometer not available on this device."
        );
        setIsProcessing(false);
        return;
      }
      const accelPerm = await Accelerometer.requestPermissionsAsync();
      if (!accelPerm.granted) {
        setStatus("Accelerometer permission denied. Cannot record movement.");
        Alert.alert(
          "Permission required",
          "Accelerometer permission is required."
        );
        setIsProcessing(false);
        return;
      }
      accelSubscription.current = Accelerometer.addListener(
        (data: AccelerometerMeasurement) => {
          latestAccel.current = data;
        }
      );
      Accelerometer.setUpdateInterval(100);
      accelInterval.current = setInterval(() => {
        const now = Date.now();
        const { x, y, z } = latestAccel.current;
        accelData.current.push({ timestamp: now, x, y, z });
      }, ACCEL_INTERVAL);
      setStatus("Recording audio and movement... (can lock screen)");
    } catch (e) {
      setStatus("Error starting recording: " + ((e as Error).message || e));
      Alert.alert("Error", (e as Error).message || String(e));
      setIsProcessing(false);
      setAppState("idle");
    } finally {
      setIsProcessing(false);
    }
  };

  // Stop recording and save files to AsyncStorage
  const stopRecording = async () => {
    setStatus("Stopping recording...");
    setIsProcessing(true);
    try {
      // Stop audio
      let audioPath: string | null = null;
      if (recording) {
        await recording.stopAndUnloadAsync();
        audioPath = recording.getURI();
        setRecording(null);
      }
      // Stop accelerometer
      if (accelSubscription.current) {
        accelSubscription.current.remove();
        accelSubscription.current = null;
      }
      if (accelInterval.current) {
        clearInterval(accelInterval.current);
        accelInterval.current = null;
      }

      // Clear recording state
      await AsyncStorage.removeItem(STORAGE_KEYS.isRecording);
      setIsBackgroundRecording(false);

      // Save accelerometer data as CSV
      const csv =
        "timestamp,x,y,z\n" +
        accelData.current
          .map((d) => `${d.timestamp},${d.x},${d.y},${d.z}`)
          .join("\n");
      const accelPath = FileSystem.cacheDirectory + ACCEL_FILE;
      await FileSystem.writeAsStringAsync(accelPath, csv, {
        encoding: FileSystem.EncodingType.UTF8,
      });

      // Compress audio file if it exists
      let finalAudioPath = audioPath;
      if (audioPath) {
        setStatus("Compressing audio file...");
        try {
          // Get original file size
          const audioInfo = await FileSystem.getInfoAsync(audioPath, {
            size: true,
          });
          const originalSizeMB =
            (audioInfo.exists && "size" in audioInfo ? audioInfo.size : 0) /
            (1024 * 1024);

          // For now, we'll just copy the file since we can't compress it in Expo
          // In a real app, you'd use a native module for audio compression
          const compressedPath = audioPath.replace(".m4a", "_compressed.m4a");
          await FileSystem.copyAsync({ from: audioPath, to: compressedPath });
          finalAudioPath = compressedPath;

          setStatus(`Audio: ${originalSizeMB.toFixed(1)}MB`);
        } catch (e) {
          setStatus("Audio compression failed, using original file");
        }
      }

      // Save URIs to AsyncStorage
      if (finalAudioPath) {
        await AsyncStorage.setItem(STORAGE_KEYS.audio, finalAudioPath);
        setAudioUri(finalAudioPath);
      }
      await AsyncStorage.setItem(STORAGE_KEYS.accel, accelPath);
      setAccelUri(accelPath);
      setStatus("Recording stopped. Please upload your reference data.");
      setAppState("waiting_reference_data");
    } catch (e) {
      setStatus("Error stopping recording: " + ((e as Error).message || e));
      Alert.alert("Error", (e as Error).message || String(e));
      setAppState("idle");
    } finally {
      setIsProcessing(false);
    }
  };

  // Pick reference data (photo or video) and save URI to AsyncStorage
  const pickReferenceData = async () => {
    setStatus("Opening media picker...");
    setIsProcessing(true);
    try {
      // Request permissions
      setStatus("Requesting photo library permissions...");
      const { status } =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== "granted") {
        setStatus("Permission to access photos was denied.");
        Alert.alert(
          "Permission Required",
          "Please go to Settings > Privacy & Security > Photos and enable access for this app to upload reference data.",
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Open Settings",
              onPress: () => ImagePicker.requestMediaLibraryPermissionsAsync(),
            },
          ]
        );
        setIsProcessing(false);
        return;
      }

      setStatus("Opening photo library...");
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        allowsMultipleSelection: true,
        quality: 1,
        videoMaxDuration: 300, // 5 minutes max for videos
        allowsEditing: false,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        setStatus("Reference data selection canceled.");
        setIsProcessing(false);
        return;
      }

      const selectedAssets = result.assets;

      // Validate all selected files
      const validUris: string[] = [];
      for (const asset of selectedAssets) {
        if (!asset.uri) {
          console.warn("Skipping invalid asset:", asset);
          continue;
        }
        validUris.push(asset.uri);
      }

      if (validUris.length === 0) {
        setStatus("No valid files selected.");
        Alert.alert("Error", "No valid files were selected. Please try again.");
        setIsProcessing(false);
        return;
      }

      setStatus(`Saving ${validUris.length} reference file(s)...`);

      // Store the array of URIs
      await AsyncStorage.setItem(
        STORAGE_KEYS.referenceData,
        JSON.stringify(validUris)
      );
      setReferenceDataUris(validUris);

      // Keep backward compatibility - store first item as videoUri for existing code
      await AsyncStorage.setItem(STORAGE_KEYS.video, validUris[0]);
      setVideoUri(validUris[0]);

      const fileCount = validUris.length;
      setStatus(
        `${fileCount} reference file${
          fileCount > 1 ? "s" : ""
        } uploaded successfully. Ready to share!`
      );
      setAppState("ready_to_share");
    } catch (e) {
      const errorMessage = (e as Error).message || String(e);
      setStatus("Error picking reference data: " + errorMessage);
      console.error("ImagePicker error:", e);
      Alert.alert(
        "Upload Error",
        `Failed to upload media: ${errorMessage}\n\nPlease try again or contact support if the issue persists.`,
        [{ text: "OK", style: "default" }]
      );
    } finally {
      setIsProcessing(false);
    }
  };

  // Save files to user device under a folder
  const saveFilesToDevice = async () => {
    setStatus("Preparing files...");
    setIsProcessing(true);
    try {
      const hasReferenceData = referenceDataUris.length > 0 || videoUri;
      if (!audioUri || !accelUri || !hasReferenceData) {
        setStatus("Missing file(s) for saving.");
        setIsProcessing(false);
        return;
      }

      // Check file sizes for info
      setStatus("Checking file sizes...");
      const referenceFileForSize =
        referenceDataUris.length > 0 ? referenceDataUris[0] : videoUri;

      const [audioInfo, referenceInfo] = await Promise.all([
        FileSystem.getInfoAsync(audioUri!, { size: true }),
        referenceFileForSize
          ? FileSystem.getInfoAsync(referenceFileForSize, { size: true })
          : Promise.resolve({ exists: false }),
      ]);

      const audioSizeMB =
        (audioInfo.exists && "size" in audioInfo ? audioInfo.size : 0) /
        (1024 * 1024);
      const referenceSizeMB =
        (referenceInfo &&
        typeof referenceInfo === "object" &&
        "exists" in referenceInfo &&
        referenceInfo.exists &&
        "size" in referenceInfo
          ? (referenceInfo as any).size
          : 0) /
        (1024 * 1024);

      const mediaType = referenceFileForSize
        ? getMediaTypeLabel(referenceFileForSize)
        : "Media";
      const fileCount = referenceDataUris.length || 1;

      setStatus(
        `Saving files: Audio ${audioSizeMB.toFixed(
          1
        )}MB, ${fileCount} ${mediaType} file${
          fileCount > 1 ? "s" : ""
        } ${referenceSizeMB.toFixed(1)}MB+`
      );

      // Use the app's documents directory - this is what users can see in Files app
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const folderName = `SleepTracker_${timestamp}`;
      const documentsDir = FileSystem.documentDirectory;
      const sleepDataDir = documentsDir + folderName + "/";

      setStatus("Creating folder...");
      await FileSystem.makeDirectoryAsync(sleepDataDir, {
        intermediates: true,
      });

      // Copy files to the app's documents directory
      setStatus("Saving accelerometer data...");
      const accelDestPath = sleepDataDir + ACCEL_FILE;
      await FileSystem.copyAsync({ from: accelUri, to: accelDestPath });

      setStatus("Saving audio file...");
      const audioDestPath = sleepDataDir + AUDIO_FILE;
      await FileSystem.copyAsync({ from: audioUri, to: audioDestPath });

      // Save all reference data files
      setStatus("Saving reference data files...");
      const referenceDataToSave =
        referenceDataUris.length > 0
          ? referenceDataUris
          : videoUri
          ? [videoUri]
          : [];

      for (let i = 0; i < referenceDataToSave.length; i++) {
        const uri = referenceDataToSave[i];
        const originalExtension = getFileExtension(uri) || "mov";
        const isVideo = isVideoFile(uri);
        const fileType = isVideo ? "video" : "photo";
        const fileName =
          referenceDataToSave.length === 1
            ? `reference-${fileType}.${originalExtension}`
            : `reference-${fileType}-${i + 1}.${originalExtension}`;
        const destPath = sleepDataDir + fileName;

        setStatus(
          `Saving reference file ${i + 1} of ${referenceDataToSave.length}...`
        );
        await FileSystem.copyAsync({ from: uri, to: destPath });
      }

      setStatus("Files saved successfully!");

      // Show success message with instructions
      Alert.alert(
        "Files Saved Successfully!",
        `All files have been saved to your device!\n\nTo find them:\n1. Open Files app\n2. Tap Browse → On My iPhone\n3. Look for SleepTracker folder\n\nYou can now share individual files or the whole folder through the Files app.`,
        [
          {
            text: "OK",
            onPress: () => {
              setStatus("Files saved. Clearing app data...");
              clearAll();
            },
          },
        ]
      );
    } catch (e) {
      setStatus("Error saving files: " + ((e as Error).message || e));
      Alert.alert("Error", (e as Error).message || String(e));
    } finally {
      setIsProcessing(false);
    }
  };

  // Restart: clear all files and state
  const clearAll = async () => {
    setStatus("Clearing all files and state...");
    setIsProcessing(true);
    try {
      await AsyncStorage.multiRemove([
        STORAGE_KEYS.audio,
        STORAGE_KEYS.accel,
        STORAGE_KEYS.video,
        STORAGE_KEYS.referenceData,
        STORAGE_KEYS.isRecording,
      ]);
      setAudioUri(null);
      setAccelUri(null);
      setVideoUri(null);
      setReferenceDataUris([]);
      setAppState("idle");
      setStatus("Idle");
    } catch (e) {
      setStatus("Error clearing files: " + ((e as Error).message || e));
      Alert.alert("Error", (e as Error).message || String(e));
    } finally {
      setIsProcessing(false);
    }
  };

  // Back: remove reference data and go back to waiting_health_video
  const backToReferenceUpload = async () => {
    setStatus("Removing reference data...");
    setIsProcessing(true);
    try {
      await AsyncStorage.multiRemove([
        STORAGE_KEYS.video,
        STORAGE_KEYS.referenceData,
      ]);
      setVideoUri(null);
      setReferenceDataUris([]);
      setAppState("waiting_reference_data");
      setStatus("Reference data removed. Please upload the correct data.");
    } catch (e) {
      setStatus(
        "Error removing reference data: " + ((e as Error).message || e)
      );
      Alert.alert("Error", (e as Error).message || String(e));
    } finally {
      setIsProcessing(false);
    }
  };

  // UI rendering logic
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Sleep Tracker</Text>
      <Text style={styles.status}>{status}</Text>
      {appState === "idle" && (
        <TouchableOpacity
          style={[styles.button, styles.buttonStart]}
          onPress={startRecording}
          disabled={isProcessing}
        >
          <Text style={styles.buttonText}>Start Recording</Text>
        </TouchableOpacity>
      )}
      {appState === "recording" && (
        <TouchableOpacity
          style={[styles.button, styles.buttonStop]}
          onPress={stopRecording}
          disabled={isProcessing}
        >
          <Text style={styles.buttonText}>Stop</Text>
        </TouchableOpacity>
      )}
      {isBackgroundRecording && (
        <View style={styles.backgroundIndicator}>
          <Text style={styles.backgroundText}>🔴 Recording in Background</Text>
          <Text style={styles.backgroundSubtext}>Screen can be locked</Text>
        </View>
      )}
      {appState === "waiting_reference_data" && (
        <View style={{ width: "100%" }}>
          <TouchableOpacity
            style={[styles.button, styles.buttonRestart]}
            onPress={clearAll}
            disabled={isProcessing}
          >
            <Text style={styles.buttonText}>Restart</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.button, styles.buttonUpload]}
            onPress={pickReferenceData}
            disabled={isProcessing}
          >
            <Text style={styles.buttonText}>Upload Reference Data</Text>
          </TouchableOpacity>
        </View>
      )}
      {appState === "ready_to_share" && (
        <View style={{ width: "100%" }}>
          <TouchableOpacity
            style={[styles.button, styles.buttonUpload]}
            onPress={saveFilesToDevice}
            disabled={isProcessing}
          >
            <Text style={styles.buttonText}>Save to Device</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.button, styles.buttonRestart]}
            onPress={backToReferenceUpload}
            disabled={isProcessing}
          >
            <Text style={styles.buttonText}>Back</Text>
          </TouchableOpacity>
        </View>
      )}
      {isProcessing && (
        <ActivityIndicator
          size="large"
          color="#007AFF"
          style={{ marginTop: 20 }}
        />
      )}
      <View style={styles.infoBox}>
        <Text style={styles.infoText}>
          • iOS only: records audio, movement, and lets you upload reference
          data such as screenshots or recordings.
        </Text>
        <Text style={styles.infoText}>
          • Audio is optimized for size using LOW_QUALITY preset.
        </Text>
        <Text style={styles.infoText}>
          • Background recording enabled: You can lock your screen and the app
          will continue recording.
        </Text>
        <Text style={styles.infoText}>
          • After recording, upload your reference data (photo or video), then
          save files to device.
        </Text>
        <Text style={styles.infoText}>
          • Only one record at a time. Restart to clear and start over.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f8f8ff",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  title: {
    fontSize: 32,
    fontWeight: "bold",
    marginBottom: 16,
    color: "#22223b",
  },
  status: {
    fontSize: 18,
    marginBottom: 24,
    color: "#4a4e69",
  },
  button: {
    paddingVertical: 18,
    paddingHorizontal: 36,
    borderRadius: 12,
    marginBottom: 16,
    elevation: 2,
    width: "100%",
    alignItems: "center",
  },
  buttonStart: {
    backgroundColor: "#007AFF",
  },
  buttonStop: {
    backgroundColor: "#d7263d",
  },
  buttonRestart: {
    backgroundColor: "#6c757d",
  },
  buttonUpload: {
    backgroundColor: "#4e9a51",
  },

  buttonText: {
    color: "#fff",
    fontSize: 20,
    fontWeight: "bold",
  },
  infoBox: {
    marginTop: 32,
    backgroundColor: "#e9ecef",
    borderRadius: 10,
    padding: 16,
    width: "100%",
  },
  infoText: {
    fontSize: 15,
    color: "#22223b",
    marginBottom: 6,
  },
  backgroundIndicator: {
    backgroundColor: "#ffebe6",
    borderRadius: 10,
    padding: 16,
    marginTop: 16,
    alignItems: "center",
  },
  backgroundText: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#d7263d",
  },
  backgroundSubtext: {
    fontSize: 14,
    color: "#4a4e69",
    marginTop: 4,
  },
});
