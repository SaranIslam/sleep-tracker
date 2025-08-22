# Sleep Tracker

A React Native/Expo app for iOS that records sleep data including audio, movement, and Health app video.

## Features

- **Audio Recording**: Records sleep audio with optimized compression (LOW_QUALITY preset)
- **Movement Tracking**: Records accelerometer data every 500ms
- **Background Recording**: **NEW** - Continues recording when screen is locked
- **Health Video Upload**: Allows uploading Health app screen recordings
- **File Sharing**: Share individual files or as a complete folder

## Background Recording

The app now supports background recording on iOS. When you start recording:

1. The app configures audio to stay active in the background
2. You can lock your screen and the recording will continue
3. The app shows a red indicator when recording in background
4. When you return to the app, it shows "back in foreground" status

### Testing Background Recording

1. Start recording in the app
2. Lock your screen (press power button or swipe up)
3. Wait a few minutes
4. Unlock and return to the app
5. Stop recording to see the captured data

## Setup

```bash
npm install
npx expo start
```

## iOS Configuration

The app includes the following iOS capabilities in `app.json`:

- `UIBackgroundModes`: `["audio", "background-processing"]`
- Microphone permissions
- Motion/accelerometer permissions
- File sharing enabled

## Usage

1. **Start Recording**: Tap "Start Recording" to begin capturing audio and movement
2. **Lock Screen**: You can now lock your screen and recording continues
3. **Stop Recording**: Return to app and tap "Stop" when done
4. **Upload Health Video**: Select your Health app screen recording
5. **Share Files**: Choose to share as folder or individual files

## File Structure

- `audio.m4a`: Compressed audio recording
- `accelerometer.csv`: Movement data in CSV format
- `health-video.mov`: Health app screen recording
- `README.txt`: Instructions for accessing files

## Technical Details

- Audio: LOW_QUALITY preset (~64kbps, optimized for size)
- Accelerometer: 500ms intervals
- Background: Uses `staysActiveInBackground: true`
- Storage: Files saved to app's documents directory
- Sharing: Supports AirDrop, Messages, Files app, etc.

## Development

Built with:
- Expo SDK
- React Native
- expo-av for audio recording
- expo-sensors for accelerometer
- expo-file-system for file operations
- expo-sharing for file sharing
