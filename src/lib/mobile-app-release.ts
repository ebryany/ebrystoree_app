/**
 * Metadata rilis resmi Aplikasi Android Ebrystore (dibangun dengan kunci rilis produksi).
 * File APK dilayani langsung dari `/downloads/` oleh Nginx produksi tanpa membebani Node.js.
 */
export const ANDROID_APP_RELEASE = {
  version: "1.3.0",
  versionCode: 9,
  minAndroid: "Android 7.0+",
  packageId: "id.my.ebrystore.mobile",
  releaseDate: "2026-12-08",
  signingCertSha256:
    "00:F2:CC:FD:0F:CF:1A:09:CB:C6:67:7D:39:F2:AA:01:07:AA:92:30:9D:D4:9C:67:57:EB:9E:F5:01:CD:6B:05",
  arm64: {
    label: "Android 64-bit (Rekomendasi)",
    abi: "arm64-v8a",
    fileName: "Ebrystore-v1.3.0-arm64.apk",
    href: "/downloads/Ebrystore-v1.3.0-arm64.apk",
    sizeLabel: "15,94 MB",
    sha256: "e2a0d58e7b5f65947a1a057d9308c0f3db3cfeb73961b4100b64e02f607fccd6",
  },
  armeabiV7a: {
    label: "Android 32-bit (HP lama)",
    abi: "armeabi-v7a",
    fileName: "Ebrystore-v1.3.0-armeabi-v7a.apk",
    href: "/downloads/Ebrystore-v1.3.0-armeabi-v7a.apk",
    sizeLabel: "15,27 MB",
    sha256: "1e2bb4f13c58003fa03dac66deac84ce1c5a95016469130e7e0bc847bae5ac47",
  },
} as const;
