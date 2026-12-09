/**
 * Metadata rilis resmi Aplikasi Android Teras Sosial (dibangun dengan kunci rilis produksi).
 * File APK dilayani langsung dari `/downloads/` oleh Nginx produksi tanpa membebani Node.js.
 */
export const ANDROID_APP_RELEASE = {
  appName: "Teras Sosial",
  version: "1.4.0",
  versionCode: 11,
  minAndroid: "Android 7.0+",
  packageId: "id.my.ebrystore.mobile",
  releaseDate: "2026-12-09",
  signingCertSha256:
    "00:F2:CC:FD:0F:CF:1A:09:CB:C6:67:7D:39:F2:AA:01:07:AA:92:30:9D:D4:9C:67:57:EB:9E:F5:01:CD:6B:05",
  arm64: {
    label: "Android 64-bit (Rekomendasi)",
    abi: "arm64-v8a",
    fileName: "TerasSosial-v1.4.0-arm64.apk",
    href: "/downloads/TerasSosial-v1.4.0-arm64.apk",
    sizeLabel: "15,94 MB",
    sha256: "720600703d56fe2b8d3c96b31cccfe054a4acf53e34f6d86036f3e683fd282fe",
  },
  armeabiV7a: {
    label: "Android 32-bit (HP lama)",
    abi: "armeabi-v7a",
    fileName: "TerasSosial-v1.4.0-armeabi-v7a.apk",
    href: "/downloads/TerasSosial-v1.4.0-armeabi-v7a.apk",
    sizeLabel: "15,27 MB",
    sha256: "e039940088639937e4dbfe3a61da9bcba1c40aa9d45ecd71d417519933ce904a",
  },
} as const;
