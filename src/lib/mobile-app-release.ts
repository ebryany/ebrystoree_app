/**
 * Metadata rilis resmi Aplikasi Android Ebrystore (dibangun dengan kunci rilis produksi).
 * File APK dilayani langsung dari `/downloads/` oleh Nginx produksi tanpa membebani Node.js.
 */
export const ANDROID_APP_RELEASE = {
  version: "1.0.0",
  versionCode: 5,
  minAndroid: "Android 7.0+",
  packageId: "id.my.ebrystore.mobile",
  releaseDate: "2026-12-08",
  signingCertSha256:
    "00:F2:CC:FD:0F:CF:1A:09:CB:C6:67:7D:39:F2:AA:01:07:AA:92:30:9D:D4:9C:67:57:EB:9E:F5:01:CD:6B:05",
  arm64: {
    label: "Android 64-bit (Rekomendasi)",
    abi: "arm64-v8a",
    fileName: "Ebrystore-v1.0.0-arm64.apk",
    href: "/downloads/Ebrystore-v1.0.0-arm64.apk",
    sizeLabel: "13,75 MB",
    sha256: "341a7ce6a226127d1361954539a764049b566825b4040e5c510f07e9998128cb",
  },
  armeabiV7a: {
    label: "Android 32-bit (HP lama)",
    abi: "armeabi-v7a",
    fileName: "Ebrystore-v1.0.0-armeabi-v7a.apk",
    href: "/downloads/Ebrystore-v1.0.0-armeabi-v7a.apk",
    sizeLabel: "13,07 MB",
    sha256: "c70572bfbb6ddd75a670dd70f5f010f1e4c7734800afa2d7d16657990437d15a",
  },
} as const;
