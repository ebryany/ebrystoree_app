/**
 * Metadata rilis resmi Aplikasi Android Ebrystore (dibangun dengan kunci rilis produksi).
 * File APK dilayani langsung dari `/downloads/` oleh Nginx produksi tanpa membebani Node.js.
 */
export const ANDROID_APP_RELEASE = {
  version: "1.2.0",
  versionCode: 7,
  minAndroid: "Android 7.0+",
  packageId: "id.my.ebrystore.mobile",
  releaseDate: "2026-12-08",
  signingCertSha256:
    "00:F2:CC:FD:0F:CF:1A:09:CB:C6:67:7D:39:F2:AA:01:07:AA:92:30:9D:D4:9C:67:57:EB:9E:F5:01:CD:6B:05",
  arm64: {
    label: "Android 64-bit (Rekomendasi)",
    abi: "arm64-v8a",
    fileName: "Ebrystore-v1.2.0-arm64.apk",
    href: "/downloads/Ebrystore-v1.2.0-arm64.apk",
    sizeLabel: "15,76 MB",
    sha256: "43f4b19b5423427ba1eb69927fbcca1b9259d565a2122175d8200dc894cf41ad",
  },
  armeabiV7a: {
    label: "Android 32-bit (HP lama)",
    abi: "armeabi-v7a",
    fileName: "Ebrystore-v1.2.0-armeabi-v7a.apk",
    href: "/downloads/Ebrystore-v1.2.0-armeabi-v7a.apk",
    sizeLabel: "15,09 MB",
    sha256: "5c84164f102d45a79376c23f29a5fcec0ba226ede935d4cf2db918e8d836dc6d",
  },
} as const;
