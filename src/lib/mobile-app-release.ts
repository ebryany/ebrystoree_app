/**
 * Metadata rilis resmi Aplikasi Android Teras Sosial (dibangun dengan kunci rilis produksi).
 * File APK dilayani langsung dari `/downloads/` oleh Nginx produksi tanpa membebani Node.js.
 */
export const ANDROID_APP_RELEASE = {
  appName: "Teras Sosial",
  version: "1.4.1",
  versionCode: 12,
  minAndroid: "Android 7.0+",
  packageId: "id.my.ebrystore.mobile",
  releaseDate: "2026-12-09",
  signingCertSha256:
    "00:F2:CC:FD:0F:CF:1A:09:CB:C6:67:7D:39:F2:AA:01:07:AA:92:30:9D:D4:9C:67:57:EB:9E:F5:01:CD:6B:05",
  arm64: {
    label: "Android 64-bit (Rekomendasi)",
    abi: "arm64-v8a",
    fileName: "TerasSosial-v1.4.1-arm64.apk",
    href: "/downloads/TerasSosial-v1.4.1-arm64.apk",
    sizeLabel: "15,96 MB",
    sha256: "3de746432454eefe4757ea4d8de229303f08b9b40455327c8bd7d926a19e1c67",
  },
  armeabiV7a: {
    label: "Android 32-bit (HP lama)",
    abi: "armeabi-v7a",
    fileName: "TerasSosial-v1.4.1-armeabi-v7a.apk",
    href: "/downloads/TerasSosial-v1.4.1-armeabi-v7a.apk",
    sizeLabel: "15,28 MB",
    sha256: "bcfb3863d097ecf4775d911910d87f8db1a1da1b39dad4e564ad3975eec560b2",
  },
} as const;
