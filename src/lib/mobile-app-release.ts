/**
 * Metadata rilis resmi Aplikasi Android Teras Sosial (dibangun dengan kunci rilis produksi).
 * File APK dilayani langsung dari `/downloads/` oleh Nginx produksi tanpa membebani Node.js.
 */
export const ANDROID_APP_RELEASE = {
  appName: "Teras Sosial",
  version: "1.4.4",
  versionCode: 15,
  minAndroid: "Android 7.0+",
  packageId: "id.my.ebrystore.mobile",
  releaseDate: "2026-12-10",
  signingCertSha256:
    "00:F2:CC:FD:0F:CF:1A:09:CB:C6:67:7D:39:F2:AA:01:07:AA:92:30:9D:D4:9C:67:57:EB:9E:F5:01:CD:6B:05",
  arm64: {
    label: "Android 64-bit (Rekomendasi)",
    abi: "arm64-v8a",
    fileName: "TerasSosial-v1.4.4-arm64.apk",
    href: "/downloads/TerasSosial-v1.4.4-arm64.apk",
    sizeLabel: "16,07 MB",
    sha256: "6497bf903a46930f0be2b03adc9384e17965e6261b7be1807980551d02dbd13b",
  },
  armeabiV7a: {
    label: "Android 32-bit (HP lama)",
    abi: "armeabi-v7a",
    fileName: "TerasSosial-v1.4.4-armeabi-v7a.apk",
    href: "/downloads/TerasSosial-v1.4.4-armeabi-v7a.apk",
    sizeLabel: "15,40 MB",
    sha256: "4907381897189c5013e5496d21cee625bc1825a1e01376172e5a95c45f7fbce6",
  },
} as const;
