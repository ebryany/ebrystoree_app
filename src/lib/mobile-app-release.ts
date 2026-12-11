/**
 * Metadata rilis resmi Aplikasi Android Teras Sosial (dibangun dengan kunci rilis produksi).
 * File APK dilayani langsung dari `/downloads/` oleh Nginx produksi tanpa membebani Node.js.
 */
export const ANDROID_APP_RELEASE = {
  appName: "Teras Sosial",
  version: "1.5.0",
  versionCode: 16,
  minAndroid: "Android 7.0+",
  packageId: "id.my.ebrystore.mobile",
  releaseDate: "2026-12-11",
  signingCertSha256:
    "00:F2:CC:FD:0F:CF:1A:09:CB:C6:67:7D:39:F2:AA:01:07:AA:92:30:9D:D4:9C:67:57:EB:9E:F5:01:CD:6B:05",
  arm64: {
    label: "Android 64-bit (Rekomendasi)",
    abi: "arm64-v8a",
    fileName: "TerasSosial-v1.5.0-arm64.apk",
    href: "/downloads/TerasSosial-v1.5.0-arm64.apk",
    sizeLabel: "16,44 MB",
    sha256: "f8720989471c826ade22d6110a3dd20519ba21f30578a668613dd01629c3a074",
  },
  armeabiV7a: {
    label: "Android 32-bit (HP lama)",
    abi: "armeabi-v7a",
    fileName: "TerasSosial-v1.5.0-armeabi-v7a.apk",
    href: "/downloads/TerasSosial-v1.5.0-armeabi-v7a.apk",
    sizeLabel: "15,77 MB",
    sha256: "61a6577657c9c38b05110c629dde516d282e862edd7da9772bda2f338bc58ff9",
  },
} as const;
