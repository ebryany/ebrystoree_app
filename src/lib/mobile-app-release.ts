/**
 * Metadata rilis resmi Aplikasi Android Teras Sosial (dibangun dengan kunci rilis produksi).
 * File APK dilayani langsung dari `/downloads/` oleh Nginx produksi tanpa membebani Node.js.
 */
export const ANDROID_APP_RELEASE = {
  appName: "Teras Sosial",
  version: "1.4.2",
  versionCode: 13,
  minAndroid: "Android 7.0+",
  packageId: "id.my.ebrystore.mobile",
  releaseDate: "2026-12-09",
  signingCertSha256:
    "00:F2:CC:FD:0F:CF:1A:09:CB:C6:67:7D:39:F2:AA:01:07:AA:92:30:9D:D4:9C:67:57:EB:9E:F5:01:CD:6B:05",
  arm64: {
    label: "Android 64-bit (Rekomendasi)",
    abi: "arm64-v8a",
    fileName: "TerasSosial-v1.4.2-arm64.apk",
    href: "/downloads/TerasSosial-v1.4.2-arm64.apk",
    sizeLabel: "15,96 MB",
    sha256: "b9c05d0be86f8dfc79ea7fdb2e67af4553b119c65575065d5221c6230b75cf5d",
  },
  armeabiV7a: {
    label: "Android 32-bit (HP lama)",
    abi: "armeabi-v7a",
    fileName: "TerasSosial-v1.4.2-armeabi-v7a.apk",
    href: "/downloads/TerasSosial-v1.4.2-armeabi-v7a.apk",
    sizeLabel: "15,29 MB",
    sha256: "d47122c8bdbfc1e768f55c90fd14d152fe3afa6d1d185ff4fd2b7d6b7f92289e",
  },
} as const;
