/**
 * Metadata rilis resmi Aplikasi Android Ebrystore (dibangun dengan kunci rilis produksi).
 * File APK dilayani langsung dari `/downloads/` oleh Nginx produksi tanpa membebani Node.js.
 */
export const ANDROID_APP_RELEASE = {
  version: "1.1.0",
  versionCode: 6,
  minAndroid: "Android 7.0+",
  packageId: "id.my.ebrystore.mobile",
  releaseDate: "2026-12-08",
  signingCertSha256:
    "00:F2:CC:FD:0F:CF:1A:09:CB:C6:67:7D:39:F2:AA:01:07:AA:92:30:9D:D4:9C:67:57:EB:9E:F5:01:CD:6B:05",
  arm64: {
    label: "Android 64-bit (Rekomendasi)",
    abi: "arm64-v8a",
    fileName: "Ebrystore-v1.1.0-arm64.apk",
    href: "/downloads/Ebrystore-v1.1.0-arm64.apk",
    sizeLabel: "15,63 MB",
    sha256: "a4ece80d5b92e8b5f6a9f5ce3be2a7d940ad269b25aab4830fb030f0e592e5a2",
  },
  armeabiV7a: {
    label: "Android 32-bit (HP lama)",
    abi: "armeabi-v7a",
    fileName: "Ebrystore-v1.1.0-armeabi-v7a.apk",
    href: "/downloads/Ebrystore-v1.1.0-armeabi-v7a.apk",
    sizeLabel: "14,95 MB",
    sha256: "5b8338b759e652a9d9f895f5bb958216a237443c25deff2d30d8d60a50990f96",
  },
} as const;
